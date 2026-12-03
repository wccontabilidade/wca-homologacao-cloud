import fs from 'node:fs/promises';
import os from 'node:os';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fixtures, startServer, hash, fieldHash, canonical } from '../pilot/server.mjs';
import { backend, jsonEntry, imageEntry, jsonHash } from './git.mjs';

const phase = process.argv[2];
const config = JSON.parse(await fs.readFile('continuity/instruction.json', 'utf8'));
assert.equal(config.synthetic_only, true);
assert.ok(['pause', 'boundary', 'recover'].includes(phase));
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(os.platform(), 'linux');
assert.equal(config.target_branch, 'evidencias-continuidade');
const remote = backend();
const original = JSON.parse(await fs.readFile('previous-source/latest/state.json', 'utf8'));
assert.equal(original.synthetic_only, true);
const approved = config.approved_document;
const pending = config.pending_document;
for (const allowed of [approved, pending]) {
  const item = original.items.find(row => row.id === allowed.id);
  assert.ok(item);
  assert.equal(item.pdf_sha256, allowed.pdf_sha256);
  assert.equal(fieldHash(item.fields), allowed.fields_sha256);
  assert.equal(item.pages, 2);
}
assert.equal(original.items.find(row => row.id === pending.id).status, 'pending');
await fs.mkdir('output/files', { recursive: true });
await fs.mkdir('output/images', { recursive: true });
for (const fixture of fixtures) {
  const bytes = await fs.readFile('previous-source/latest/files/' + fixture.name);
  assert.equal(hash(bytes), original.items.find(item => item.id === fixture.id).pdf_sha256);
  await fs.writeFile('output/files/' + fixture.name, bytes);
}
const identity = {
  provider: 'GitHub Actions', run_id: process.env.GITHUB_RUN_ID,
  run_attempt: process.env.GITHUB_RUN_ATTEMPT, job: process.env.GITHUB_JOB,
  source_commit: process.env.GITHUB_SHA, runner_environment: process.env.RUNNER_ENVIRONMENT,
  runner_os: process.env.RUNNER_OS, runner_arch: process.env.RUNNER_ARCH, runner_name: process.env.RUNNER_NAME,
  platform: os.platform(), node_version: process.version,
  phase, at: new Date().toISOString()
};
const serverInstruction = { action: 'finalize', reviews: [], approvals: [approved] };
let currentHead = await remote.head();
let state;
let checkpoint;
let ledger;
const checks = [];
if (phase === 'pause') {
  assert.equal(currentHead, null, 'Este cenário já existe; não reiniciar ou apagar evidências.');
  ledger = { schema_version: 1, synthetic_only: true, scenario_id: config.scenario_id, sandbox_id: config.scenario_id, records: [], events: [] };
  currentHead = await remote.commit(null, [jsonEntry('ledger.json', ledger)], 'Inicializar alvo fictício de continuidade vazio');
  state = structuredClone(original);
  state.mock_ged = [];
  state.paused = false;
  state.events = [];
  state.continuity_scenario = config.scenario_id;
  state.sandbox_id = config.scenario_id;
  const first = state.items.find(item => item.id === approved.id);
  first.status = 'awaiting_final_visual_review';
  delete first.mock_record_id;
} else {
  assert.ok(currentHead, 'Falta cenário de continuidade publicado.');
  checkpoint = (await remote.json('checkpoint.json', currentHead)).value;
  ledger = (await remote.json('ledger.json', currentHead)).value;
  assert.equal(checkpoint.scenario_id, config.scenario_id);
  assert.equal(ledger.scenario_id, config.scenario_id);
  assert.equal(checkpoint.synthetic_only, true);
  assert.equal(checkpoint.source_evidence_commit, config.source_evidence_commit);
  assert.equal(checkpoint.identity.source_commit, process.env.GITHUB_SHA, 'Jobs devem usar exatamente a mesma fonte.');
  state = structuredClone(checkpoint.state);
  for (const allowed of [approved, pending]) {
    const item = state.items.find(row => row.id === allowed.id);
    assert.equal(item.pdf_sha256, allowed.pdf_sha256);
    assert.equal(fieldHash(item.fields), allowed.fields_sha256);
  }
}
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1360, height: 1280 }, deviceScaleFactor: 1 });
await context.route('**/*', route => {
  const url = new URL(route.request().url());
  return url.protocol === 'http:' && url.hostname === '127.0.0.1' ? route.continue() : route.abort('blockedbyclient');
});
identity.browser_version = browser.version();
const page = await context.newPage();
let service;
let sendingCommit;
let durableLedgerCommit;
let reconciliationBeforeReplay = null;

const event = (type, data = {}) => state.events.push({ at: new Date().toISOString(), type, ...data });
function central(phaseName) {
  return { schema_version: 1, synthetic_only: true, scenario_id: config.scenario_id,
    source_evidence_commit: config.source_evidence_commit, phase: phaseName,
    previous_checkpoint: currentHead, identity, state: structuredClone(state) };
}
async function screenshotAll() {
  const entries = [];
  for (const fixture of fixtures) {
    await page.goto(service.base + '/?id=' + fixture.id);
    await page.waitForFunction(() => window.__pdfDone === true && window.__renderedPages === 2);
    for (let number = 1; number <= 2; number++) {
      await page.locator('canvas[data-page="' + number + '"]').scrollIntoViewIfNeeded();
      const name = fixture.id + '-pagina-' + number + '.png';
      const disk = 'output/images/' + name;
      await page.screenshot({ path: disk });
      entries.push(await imageEntry('images/' + name, disk));
    }
  }
  return entries;
}
async function pausedWriteChecks() {
  const before = state.mock_ged.length;
  const response = await fetch(service.base + '/api/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: approved.id, fields: state.items.find(item => item.id === approved.id).fields }) });
  assert.equal(response.status, 423);
  const upload = await fetch(service.base + '/api/upload?id=' + approved.id, { method: 'POST', body: await fs.readFile('output/files/' + fixtures[0].name) });
  assert.equal(upload.status, 423);
  assert.equal(state.mock_ged.length, before);
}

try {
  if (phase === 'recover') {
    assert.equal(checkpoint.phase, 'result_uncertain');
    assert.equal(checkpoint.inflight.id, approved.id);
    assert.equal(checkpoint.inflight.pdf_sha256, approved.pdf_sha256);
    assert.equal(checkpoint.inflight.fields_sha256, approved.fields_sha256);
    assert.equal(state.items.find(item => item.id === approved.id).status, 'result_uncertain');
    assert.equal(state.mock_ged.length, 0, 'Checkpoint central deve anteceder confirmação.');
    assert.equal(ledger.records.length, 1, 'O alvo independente deve ter exatamente um registro.');
    const record = ledger.records[0];
    assert.equal(record.source_id, approved.id);
    assert.equal(record.pdf_sha256, approved.pdf_sha256);
    assert.equal(record.fields_sha256, approved.fields_sha256);
    assert.equal(canonical(record.fields), canonical(state.items.find(item => item.id === approved.id).fields));
    assert.equal(record.checkpoint_before_save, ledger.events.find(e => e.type === 'durable_save').checkpoint_before_save);
    const commitInfo = await remote.commitInfo(currentHead);
    assert.equal(commitInfo.parents.length, 1);
    assert.equal(commitInfo.parents[0].sha, record.checkpoint_before_save, 'Ledger deve ser commit posterior e separado do checkpoint incerto.');
    const beforeCheckpoint = (await remote.json('checkpoint.json', record.checkpoint_before_save)).value;
    assert.equal(jsonHash(beforeCheckpoint.state), jsonHash(checkpoint.state), 'Ledger não pode ter atualizado a fila central.');
    reconciliationBeforeReplay = { queried_before_retry: true, record_id: record.record_id, source_id: record.source_id,
      pdf_sha256: record.pdf_sha256, fields_sha256: record.fields_sha256,
      checkpoint_before_save: record.checkpoint_before_save, durable_ledger_commit: currentHead,
      ledger_job: record.persisted_by, recovery_job: identity };
    const item = state.items.find(row => row.id === approved.id);
    item.status = 'confirmed_mock';
    item.mock_record_id = record.record_id;
    state.mock_ged = [structuredClone(record)];
    event('reconciled_before_retry', reconciliationBeforeReplay);
    checks.push({ name: 'cloud_ledger_survived_process_exit', passed: true }, { name: 'central_result_uncertain_reconciled_before_retry', passed: true });
  }
  const hooks = phase === 'boundary' ? {
    persistRecord: async record => {
      assert.equal((await remote.head()), sendingCommit);
      const stored = (await remote.json('ledger.json', sendingCommit)).value;
      assert.equal(stored.records.length, 0);
      const durable = { ...record, sandbox_id: config.scenario_id, checkpoint_before_save: sendingCommit, persisted_by: identity };
      stored.records.push(durable);
      stored.events.push({ type: 'durable_save', checkpoint_before_save: sendingCommit, record_id: record.record_id, identity });
      durableLedgerCommit = await remote.commit(sendingCommit, [jsonEntry('ledger.json', stored)], 'Persistir registro fictício antes de perder resposta HTTP');
    },
    afterDurableSave: async () => {
      assert.ok(durableLedgerCommit);
      await new Promise(() => process.stdout.write(JSON.stringify({ marker: 'DURABLE_BOUNDARY_EXIT_EXPECTED', exit_code: config.expected_process_exit, checkpoint_before_save: sendingCommit, durable_ledger_commit: durableLedgerCommit }) + '\n', () => process.exit(config.expected_process_exit)));
    }
  } : { persistRecord: async () => { throw Error('Novo salvamento proibido neste job.'); } };
  service = await startServer(state, serverInstruction, hooks);
  await page.goto(service.base + '/?id=' + approved.id);
  await page.waitForFunction(() => window.__pdfDone === true && window.__renderedPages === 2);

  if (phase === 'pause') {
    assert.equal(state.mock_ged.length, 0);
    await page.click('#pause');
    await page.waitForFunction(() => document.querySelector('#pause').textContent === 'Retomar central');
    assert.equal(state.paused, true);
    await pausedWriteChecks();
    checks.push({ name: 'paused_save_and_upload_rejected', passed: true });
    const images = await screenshotAll();
    const proof = { ...identity, synthetic_only: true, checks, next_phase: 'boundary', completed_at: new Date().toISOString() };
    currentHead = await remote.commit(currentHead, [jsonEntry('checkpoint.json', central('paused')), jsonEntry('proof.json', proof), ...images], 'Publicar pausa durável para próximo executor cloud');
    console.log(JSON.stringify({ phase, checkpoint_commit: currentHead, paused: state.paused }));
  }
  if (phase === 'boundary') {
    assert.equal(checkpoint.phase, 'paused');
    assert.equal(state.paused, true, 'Pausa precisa sobreviver ao término do job anterior.');
    assert.equal(ledger.records.length, 0);
    await pausedWriteChecks();
    event('pause_restored_in_new_cloud_job', { previous_job: checkpoint.identity });
    await page.click('#pause');
    await page.waitForFunction(() => document.querySelector('#pause').textContent === 'Pausar central');
    assert.equal(state.paused, false);
    const uncertain = central('result_uncertain');
    uncertain.state.items.find(item => item.id === approved.id).status = 'result_uncertain';
    uncertain.inflight = { operation: 'save', id: approved.id, pdf_sha256: approved.pdf_sha256, fields_sha256: approved.fields_sha256, status_before: 'awaiting_final_visual_review' };
    sendingCommit = await remote.commit(currentHead, [jsonEntry('checkpoint.json', uncertain)], 'Persistir intenção incerta antes do salvamento fictício');
    await page.click('#save');
    await page.waitForFunction(() => window.__saved || window.__error);
    throw Error('O processo deveria ter terminado com código ' + config.expected_process_exit + ' antes da resposta HTTP.');
  }
  if (phase === 'recover') {
    const beforeLedger = await remote.json('ledger.json', currentHead);
    const item = state.items.find(row => row.id === approved.id);
    const duplicate = await fetch(service.base + '/api/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: item.id, fields: item.fields }) });
    assert.equal(duplicate.status, 200);
    const reply = await duplicate.json();
    assert.equal(reply.duplicate, true);
    assert.equal(reply.record_id, item.mock_record_id);
    assert.equal(state.mock_ged.length, 1);
    const refused = await fetch(service.base + '/api/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: pending.id, fields: state.items.find(row => row.id === pending.id).fields }) });
    assert.equal(refused.status, 403);
    await page.click('#pause');
    await page.waitForFunction(() => document.querySelector('#pause').textContent === 'Retomar central');
    assert.equal(state.paused, true);
    await pausedWriteChecks();
    assert.equal(await remote.head(), currentHead, 'Replay não pode criar commit remoto.');
    const afterLedger = await remote.json('ledger.json', currentHead);
    assert.equal(beforeLedger.blob, afterLedger.blob, 'Replay não pode alterar o ledger cloud.');
    assert.equal(state.items.length, 2);
    assert.equal(state.items.find(row => row.id === pending.id).status, 'pending');
    assert.equal(state.items.filter(row => row.status === 'confirmed_mock').length, 1);
    checks.push({ name: 'replay_keeps_same_record_id_and_count', passed: true }, { name: 'pending_document_cannot_be_saved', passed: true }, { name: 'final_pause_blocks_all_writes', passed: true }, { name: 'two_received_equal_one_confirmed_plus_one_pending', passed: true });
    const images = await screenshotAll();
    const proof = { ...identity, synthetic_only: true, scenario_id: config.scenario_id, checks,
      reconciliation_before_replay: reconciliationBeforeReplay, ledger_blob_unchanged: afterLedger.blob,
      final_paused: true, totals: { received: 2, confirmed_mock: 1, pending: 1 },
      limitation: 'Jobs independentes com sessões reconstruídas. Não comprova sessão contínua, PC pessoal desligado ou compatibilidade com o GED real.',
      completed_at: new Date().toISOString() };
    const report = '# Continuidade em nuvem — dados fictícios\n\nNovo alvo fictício separado do ensaio anterior e do GED real.\n\n| Pasta | Recebidos | Confirmados fictícios | Pendentes |\n|---|---:|---:|---:|\n| LOTE-FICTICIO/PASTA-A | 1 | 1 | 0 |\n| LOTE-FICTICIO/PASTA-B | 1 | 0 | 1 |\n\nO processo do job boundary terminou realmente com código 73 depois de persistir o ledger remoto e antes de responder ao navegador. O job recover consultou esse ledger antes de repetir e manteve o mesmo registro fictício sem duplicação.\n\nCheckpoint anterior à gravação: ' + reconciliationBeforeReplay.checkpoint_before_save + '.\nLedger persistido antes da queda: ' + reconciliationBeforeReplay.durable_ledger_commit + '.\n\nPausa restaurada entre jobs e pausa final ativada. DOC-002 permanece pendente por ausência de RG.\n\nLimite: sessões reconstruídas em jobs separados; não foi demonstrada sessão contínua, desligamento do PC pessoal ou compatibilidade com homologação do GED real.\n';
    currentHead = await remote.commit(currentHead, [jsonEntry('checkpoint.json', central('completed_paused')), jsonEntry('proof.json', proof), { path: 'REPORT.md', bytes: report }, ...images], 'Conciliar recuperação cloud e encerrar com pausa durável');
    console.log(JSON.stringify({ phase, checkpoint_commit: currentHead, totals: proof.totals, paused: true }));
  }
} finally {
  await browser.close();
  if (service) await new Promise(resolve => service.server.close(resolve));
}
