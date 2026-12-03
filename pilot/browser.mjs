import fs from 'node:fs/promises';
import os from 'node:os';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fixtures,startServer,hash,fieldKeys,fieldHash,canonical} from './server.mjs';

if(process.env.GITHUB_ACTIONS!=='true'||os.platform()!=='linux')throw Error('Executar somente em GitHub Actions Linux.');
const instruction=JSON.parse(await fs.readFile('pilot/instruction.json','utf8'));
if(instruction.synthetic_only!==true||!['capture','correct','finalize'].includes(instruction.action))throw Error('Fora do escopo fictício.');
await fs.mkdir('output/files',{recursive:true});await fs.mkdir('output/images',{recursive:true});
let state={schema_version:1,synthetic_only:true,paused:false,items:[],mock_ged:[],events:[]};
let previous=null;
try{previous=JSON.parse(await fs.readFile('previous/latest/state.json','utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
if(instruction.action==='capture'){if(previous)throw Error('Captura inicial já existe; não reiniciar por suposição.');}
else {
 assert.ok(previous,'Etapa requer estado anterior');
 assert.equal(instruction.expected_evidence_commit,process.env.EVIDENCE_COMMIT,'Evidências mudaram');
 state=structuredClone(previous);
 for(const f of fixtures){
  const bytes=await fs.readFile('previous/latest/files/'+f.name);
  assert.equal(hash(bytes),state.items.find(i=>i.id===f.id).pdf_sha256,'Original fictício mudou');
  await fs.writeFile('output/files/'+f.name,bytes);
 }
}
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1360,height:1280},deviceScaleFactor:1});
await context.route('**/*',route=>{
 const u=new URL(route.request().url());
 return u.protocol==='http:'&&u.hostname==='127.0.0.1'?route.continue():route.abort('blockedbyclient');
});
const proof={synthetic_only:true,provider:'GitHub Actions',run_id:process.env.GITHUB_RUN_ID,run_attempt:process.env.GITHUB_RUN_ATTEMPT,
 source_commit:process.env.GITHUB_SHA,previous_evidence_commit:process.env.EVIDENCE_COMMIT||null,
 runner_environment:process.env.RUNNER_ENVIRONMENT||null,runner_os:process.env.RUNNER_OS,platform:os.platform(),
 browser_version:browser.version(),playwright_version:JSON.parse(await fs.readFile('node_modules/playwright/package.json','utf8')).version,
 phase:instruction.action,started_at:new Date().toISOString(),external_browser_requests_allowed:false,
 mode:'Etapas com sessões reconstruídas; não é sessão contínua do GED.',screenshots:[],checks:[]};
const page=await context.newPage();let service;
try {
 if(instruction.action==='capture'){
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  for(const f of fixtures){
   const source=f.source;const split=source.historico.split(' Continuação:');
   const second=split[1]?'Continuação:'+split[1]:'Registro complementar fictício: não há RG em nenhuma página.';
   await page.setContent('<!doctype html><meta charset="utf-8"><style>body{font:19px Arial;color:#142438}h1{font-size:28px}p{line-height:1.7}.warning{background:#fff0bd;padding:16px;font-weight:bold}.sheet{break-after:page;padding:24px}.sheet:last-child{break-after:auto}b{display:inline-block;min-width:170px}</style><div class="sheet"><div class="warning">DOCUMENTO INTEIRAMENTE FICTÍCIO — HOMOLOGAÇÃO</div><h1>NOTA DE EMPENHO FICTÍCIA</h1><p><b>Município:</b> MUNICÍPIO FICTÍCIO</p>'+fieldKeys.filter(k=>k!=='historico').map(k=>'<p><b>'+esc({orgao:'Órgão',exercicio:'Exercício',numero:'Número literal',rg:'RG documental',valor:'Valor R$'}[k])+':</b> '+esc(source[k])+'</p>').join('')+'<h2>Histórico</h2><p>'+esc(split[0])+'</p><p>Peça fictícia '+f.id+' — página 1 de 2.</p></div><div class="sheet"><div class="warning">DOCUMENTO FICTÍCIO — SEM VALIDADE</div><h1>Continuação da peça '+f.id+'</h1><p>'+esc(second)+'</p><p>Nenhum dado representa pessoa, município, fornecedor ou operação real.</p><p>Página 2 de 2.</p></div>');
   await page.pdf({path:'output/files/'+f.name,format:'A4',printBackground:true,margin:{top:'15mm',bottom:'15mm',left:'12mm',right:'12mm'}});
  }
 }
 service=await startServer(state,instruction);
 if(instruction.action==='capture'){
  await page.goto(service.base+'/?id=DOC-001');await page.waitForFunction(()=>window.__ready);
  await page.click('#pause');await page.waitForFunction(()=>document.querySelector('#pause').textContent==='Retomar central');assert.equal(state.paused,true);
  const blocked=await fetch(service.base+'/api/upload?id=DOC-001',{method:'POST',body:await fs.readFile('output/files/'+fixtures[0].name)});
  assert.equal(blocked.status,423);assert.equal(state.items.length,0);
  await page.click('#pause');await page.waitForFunction(()=>document.querySelector('#pause').textContent==='Pausar central');assert.equal(state.paused,false);
  proof.checks.push({check:'pause_blocks_upload_on_server',passed:true});
 }
 for(const f of fixtures){
  await page.goto(service.base+'/?id='+f.id);await page.waitForFunction(()=>window.__ready);
  if(instruction.action==='capture')await page.locator('#upload').setInputFiles({name:f.name,mimeType:'application/pdf',buffer:await fs.readFile('output/files/'+f.name)});
  await page.waitForFunction(()=>window.__pdfDone===true&&window.__renderedPages===2);
  const item=state.items.find(i=>i.id===f.id);assert.ok(item);item.pages=2;
  if(instruction.action==='capture'){
   const duplicate=await fetch(service.base+'/api/upload?id='+item.id,{method:'POST',body:await fs.readFile('output/files/'+f.name)});
   assert.equal((await duplicate.json()).duplicate,true);assert.equal(state.items.filter(i=>i.id===item.id).length,1);
  }
  if(instruction.action==='correct'){
   const review=instruction.reviews.find(r=>r.id===item.id);assert.ok(review,'Falta decisão visual');assert.equal(review.pdf_sha256,item.pdf_sha256);
   if(review.decision==='pending'){
    assert.ok(review.reason?.trim());item.status='pending';item.reason=review.reason;service.log('pending_document',{id:item.id,reason:item.reason});
    await page.reload();await page.waitForFunction(()=>window.__pdfDone===true);
   }else{
    assert.equal(review.decision,'correct');
    for(const key of fieldKeys){assert.equal(typeof review.fields[key],'string');await page.locator('#'+key).fill(review.fields[key]);}
    await page.click('#draft');await page.waitForFunction(()=>window.__draftDone||window.__error);
    assert.equal(await page.evaluate(()=>window.__error||null),null);assert.equal(item.status,'awaiting_final_visual_review');
   }
  }
  if(instruction.action==='finalize' && item.status!=='pending'){
   assert.equal(item.status,'awaiting_final_visual_review');
   const approval=instruction.approvals.find(a=>a.id===item.id);assert.ok(approval);assert.equal(approval.pdf_sha256,item.pdf_sha256);assert.equal(approval.fields_sha256,fieldHash(item.fields));
   const changed={...item.fields,valor:item.fields.valor+'0'};
   const bad=await fetch(service.base+'/api/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:item.id,fields:changed})});assert.equal(bad.status,409);
   const before=state.mock_ged.length;await page.click('#save');await page.waitForFunction(()=>window.__saved||window.__error);
   assert.equal(await page.evaluate(()=>window.__error||null),null);assert.equal(state.mock_ged.length,before+1);
   const duplicate=await fetch(service.base+'/api/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:item.id,fields:item.fields})});
   assert.equal((await duplicate.json()).duplicate,true);assert.equal(state.mock_ged.length,before+1);
   proof.checks.push({check:'changed_fields_invalidate_approval',id:item.id,passed:true},{check:'idempotent_save',id:item.id,passed:true});
  }else if(instruction.action==='finalize' && item.status==='pending'){
   const refused=await fetch(service.base+'/api/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:item.id,fields:item.fields})});assert.equal(refused.status,403);assert.equal(state.mock_ged.filter(r=>r.source_id===item.id).length,0);proof.checks.push({check:'pending_document_cannot_be_saved',id:item.id,passed:true});
  }else if(instruction.action!=='finalize'){
   const premature=await fetch(service.base+'/api/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:item.id,fields:item.fields})});
   assert.equal(premature.status,403);assert.equal(state.mock_ged.length,0);
  }
  for(let n=1;n<=2;n++){
   await page.locator('canvas[data-page="'+n+'"]').scrollIntoViewIfNeeded();
   const name=item.id+'-pagina-'+n+'.png';await page.screenshot({path:'output/images/'+name});
   proof.screenshots.push({id:item.id,page:n,path:'images/'+name,pdf_sha256:item.pdf_sha256,fields_sha256:fieldHash(item.fields),status:item.status});
  }
  item.fields_sha256=fieldHash(item.fields);
 }
 assert.equal(state.items.length,2);
 if(instruction.action==='capture'){
  proof.checks.push({check:'browser_file_input_uploaded_two_pdfs',passed:true},{check:'duplicate_uploads_prevented',passed:true},{check:'premature_save_blocked_on_server',passed:true});
  service.log('awaiting_chatgpt_visual_review');
 }
 const grouped={};for(const item of state.items)(grouped[item.folder]??=[]).push(item);
 const folders=Object.entries(grouped).map(([folder,items])=>({folder,received:items.length,confirmed_mock:items.filter(i=>i.status==='confirmed_mock').length,pending:items.filter(i=>i.status==='pending').length,awaiting_review:items.filter(i=>i.status.startsWith('awaiting_')).length,files:items.map(i=>({id:i.id,name:i.name,status:i.status,reason:i.reason,record_id:i.mock_record_id||null}))}));
 let matched=0;
 for(const record of state.mock_ged){const item=state.items.find(i=>i.id===record.source_id);assert.ok(item);assert.equal(item.pdf_sha256,record.pdf_sha256);assert.equal(canonical(item.fields),canonical(record.fields));assert.equal(item.status,'confirmed_mock');matched++;}
 const totals={received:state.items.length,confirmed_mock:matched,pending:state.items.filter(i=>i.status==='pending').length,awaiting_review:state.items.filter(i=>i.status.startsWith('awaiting_')).length};
 assert.equal(totals.received,totals.confirmed_mock+totals.pending+totals.awaiting_review);
 const report={synthetic_only:true,phase:instruction.action,totals,folders,reconciliation:{mock_ged_records:state.mock_ged.length,matched,unexplained:0},production_ged_accessed:false,completed_at:new Date().toISOString()};
 for(const [name,value] of Object.entries({'state.json':state,'report.json':report,'mock-ged-report.json':{synthetic_only:true,records:state.mock_ged}}))await fs.writeFile('output/'+name,JSON.stringify(value,null,2));
 await fs.writeFile('output/events.jsonl',state.events.map(e=>JSON.stringify(e)).join('\n')+'\n');
 proof.completed_at=new Date().toISOString();proof.checks.push({check:'received_equals_confirmed_plus_pending_plus_awaiting_review',passed:true});
 await fs.writeFile('output/proof.json',JSON.stringify(proof,null,2));
 const md='# Homologação fictícia em nuvem\n\nNão é produção. Nenhuma conexão ao GED.\n\nFase: '+instruction.action+'\n\n| Pasta | Recebidos | Confirmados no GED fictício | Pendentes | Aguardando revisão |\n|---|---:|---:|---:|---:|\n'+folders.map(f=>'| '+f.folder+' | '+f.received+' | '+f.confirmed_mock+' | '+f.pending+' | '+f.awaiting_review+' |').join('\n')+'\n\n'+state.items.map(i=>'- '+i.name+': '+i.status+(i.reason?' — '+i.reason:'')).join('\n')+'\n\nConciliação: '+totals.received+' = '+totals.confirmed_mock+' confirmados + '+totals.pending+' pendentes + '+totals.awaiting_review+' aguardando revisão.\n\nExecução GitHub Actions: '+process.env.GITHUB_RUN_ID+'. Chromium '+browser.version()+'.\n\nSessões reconstruídas entre etapas. Não comprova sessão contínua ou PC pessoal desligado.\n';
 await fs.writeFile('output/REPORT.md',md);console.log(JSON.stringify({phase:instruction.action,totals,checks:proof.checks}));
}finally{await browser.close();if(service)await new Promise(resolve=>service.server.close(resolve));}
