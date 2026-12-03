import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

const repository = 'wccontabilidade/wca-homologacao-cloud';
const branch = 'evidencias-continuidade';
const digest = value => createHash('sha256').update(value).digest('hex');

export function backend() {
  if (process.env.GITHUB_REPOSITORY !== repository || process.env.GITHUB_ACTIONS !== 'true') {
    throw Error('Backend restrito ao repositório fictício em GitHub Actions.');
  }
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw Error('Token efêmero não disponível.');
  async function api(route, method = 'GET', body) {
    const response = await fetch('https://api.github.com/repos/' + repository + '/' + route, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    if (method === 'GET' && response.status === 404) return null;
    if (!response.ok) throw Error('GitHub HTTP ' + response.status + ' em ' + route);
    return response.json();
  }
  async function head() {
    return (await api('git/ref/heads/' + branch))?.object.sha || null;
  }
  async function json(path, ref) {
    if (!['checkpoint.json', 'ledger.json'].includes(path)) throw Error('Leitura fora da continuidade.');
    const result = await api('contents/' + path + '?ref=' + encodeURIComponent(ref));
    if (!result) throw Error('Arquivo ausente: ' + path);
    return { value: JSON.parse(Buffer.from(result.content, 'base64').toString('utf8')), blob: result.sha };
  }
  async function commit(expectedHead, entries, message) {
    if ((await head()) !== expectedHead) throw Error('Checkpoint concorrente mudou; não sobrescrever.');
    const old = expectedHead ? await api('git/commits/' + expectedHead) : null;
    const treeEntries = [];
    for (const entry of entries) {
      if (!/^(checkpoint\.json|ledger\.json|REPORT\.md|proof\.json|images\/DOC-00[12]-pagina-[12]\.png)$/.test(entry.path)) {
        throw Error('Destino fora do ensaio: ' + entry.path);
      }
      const bytes = Buffer.isBuffer(entry.bytes) ? entry.bytes : Buffer.from(entry.bytes);
      if (bytes.length > 1000000) throw Error('Evidência grande demais.');
      const blob = await api('git/blobs', 'POST', { content: bytes.toString('base64'), encoding: 'base64' });
      treeEntries.push({ path: entry.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const tree = await api('git/trees', 'POST', { ...(old ? { base_tree: old.tree.sha } : {}), tree: treeEntries });
    const created = await api('git/commits', 'POST', {
      message: message + ' [skip ci]',
      tree: tree.sha,
      parents: [expectedHead || process.env.GITHUB_SHA]
    });
    if (expectedHead) await api('git/refs/heads/' + branch, 'PATCH', { sha: created.sha, force: false });
    else await api('git/refs', 'POST', { ref: 'refs/heads/' + branch, sha: created.sha });
    if ((await head()) !== created.sha) throw Error('Não foi possível confirmar o commit publicado.');
    return created.sha;
  }
  return { head, json, commit, commitInfo: sha => api('git/commits/' + sha) };
}

export const jsonEntry = (path, value) => ({ path, bytes: JSON.stringify(value, null, 2) + '\n' });
export const imageEntry = async (path, disk) => ({ path, bytes: await fs.readFile(disk) });
export const jsonHash = value => digest(JSON.stringify(value));
