import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const fieldKeys = ['orgao','exercicio','numero','rg','valor','historico'];
export const canonical = fields => JSON.stringify(Object.fromEntries(fieldKeys.map(k=>[k,String(fields[k] ?? '')])));
export const fieldHash = fields => hash(canonical(fields));
export const fixtures = [
 {id:'DOC-001',folder:'LOTE-FICTICIO/PASTA-A',name:'DOC-FICTICIO-001.pdf',
 source:{orgao:'ÓRGÃO FICTÍCIO ALFA',exercicio:'2099',numero:'00007',rg:'RG-FIC-7001',valor:'1.234,56',historico:'Aquisição fictícia de materiais para ensaio em nuvem. Continuação: entrega fictícia em duas parcelas, sem operação real.'},
 extracted:{orgao:'ÓRGÃO FICTÍCIO BETA',exercicio:'2098',numero:'0007',rg:'RG-FIC-700',valor:'123,45',historico:'Aquisição fictícia.'}},
 {id:'DOC-002',folder:'LOTE-FICTICIO/PASTA-B',name:'DOC-FICTICIO-002.pdf',
 source:{orgao:'ÓRGÃO FICTÍCIO ALFA',exercicio:'2099',numero:'00008',rg:'NÃO CONSTA NA PEÇA',valor:'80,00',historico:'Despesa inteiramente fictícia sem identificação RG. Deve permanecer pendente.'},
 extracted:{orgao:'ÓRGÃO FICTÍCIO ALFA',exercicio:'2099',numero:'00008',rg:'',valor:'80,00',historico:'Despesa fictícia.'}}
];
export async function startServer(state, instruction, hooks = {}) {
 const events = state.events;
 const log = (type,data={})=>events.push({at:new Date().toISOString(),type,...data});
 const files = new Map();
 for (const f of fixtures) { try {files.set(f.id,await fs.readFile('output/files/'+f.name));} catch {} }
 const json = (res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
 const body = async req=>{const chunks=[];let size=0;for await (const chunk of req){size+=chunk.length;if(size>2_000_000)throw Error('Arquivo excede limite fictício');chunks.push(chunk);}return Buffer.concat(chunks);};
 const server=http.createServer(async(req,res)=>{
  try {
   const url=new URL(req.url,'http://127.0.0.1');
   if(req.method==='GET' && url.pathname==='/') {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(await fs.readFile('pilot/index.html'));}
   if(req.method==='GET' && ['/vendor/pdf.mjs','/vendor/pdf.worker.mjs'].includes(url.pathname)){
    res.writeHead(200,{'Content-Type':'text/javascript'});return res.end(await fs.readFile('node_modules/pdfjs-dist/build/'+path.basename(url.pathname)));
   }
   if(req.method==='GET' && url.pathname==='/api/state')return json(res,200,{...state,phase:instruction.action});
   if(req.method==='GET' && url.pathname==='/api/pdf'){
    const bytes=files.get(url.searchParams.get('id'));if(!bytes)return json(res,404,{error:'PDF fictício não enviado'});
    res.writeHead(200,{'Content-Type':'application/pdf'});return res.end(bytes);
   }
   if(req.method==='POST' && url.pathname==='/api/pause'){
    const data=JSON.parse((await body(req)).toString());state.paused=data.paused===true;log(state.paused?'paused':'resumed');return json(res,200,{paused:state.paused});
   }
   if(req.method==='POST' && state.paused){log('blocked_by_pause',{path:url.pathname});return json(res,423,{error:'Central pausada'});}
   if(req.method==='POST' && url.pathname==='/api/upload'){
    const id=url.searchParams.get('id');const fixture=fixtures.find(f=>f.id===id);if(!fixture)return json(res,400,{error:'Somente IDs fictícios'});
    const bytes=await body(req);if(bytes.subarray(0,5).toString()!=='%PDF-')return json(res,415,{error:'PDF inválido'});
    const digest=hash(bytes);const old=state.items.find(i=>i.id===id);
    if(old){if(old.pdf_sha256!==digest)return json(res,409,{error:'Origem mudou; conciliar antes de repetir'});log('duplicate_upload_prevented',{id});return json(res,200,{duplicate:true,id});}
    files.set(id,bytes);await fs.writeFile('output/files/'+fixture.name,bytes);
    state.items.push({id,folder:fixture.folder,name:fixture.name,pdf_sha256:digest,fields:{...fixture.extracted},status:'awaiting_visual_review',pages:null,reason:null,corrections:[]});
    log('uploaded',{id,sha256:digest,bytes:bytes.length});return json(res,201,{id,duplicate:false});
   }
   if(req.method==='POST' && url.pathname==='/api/draft'){
    if(instruction.action!=='correct')return json(res,403,{error:'Fase não permite correção'});
    const data=JSON.parse((await body(req)).toString());const item=state.items.find(i=>i.id===data.id);
    const review=instruction.reviews.find(i=>i.id===data.id);
    if(!item || !review || review.pdf_sha256!==item.pdf_sha256 || canonical(data.fields)!==canonical(review.fields))return json(res,409,{error:'Revisão não corresponde à instrução e ao PDF'});
    for(const key of fieldKeys)if(item.fields[key]!==data.fields[key])item.corrections.push({field:key,before:item.fields[key],after:data.fields[key],source:'ChatGPT: conferência das imagens do PDF fictício'});
    item.fields=JSON.parse(canonical(data.fields));item.fields_sha256=fieldHash(item.fields);item.status='awaiting_final_visual_review';log('draft_corrected',{id:item.id,fields_sha256:item.fields_sha256});return json(res,200,{id:item.id});
   }
   if(req.method==='POST' && url.pathname==='/api/save'){
    const data=JSON.parse((await body(req)).toString());const item=state.items.find(i=>i.id===data.id);
    const approval=instruction.approvals.find(i=>i.id===data.id);
    if(instruction.action!=='finalize' || !item || !approval){log('premature_save_blocked',{id:data.id});return json(res,403,{error:'Gravação depende da conferência visual final'});}
    if(approval.pdf_sha256!==item.pdf_sha256 || approval.fields_sha256!==fieldHash(data.fields) || canonical(data.fields)!==canonical(item.fields) || !['awaiting_final_visual_review','confirmed_mock'].includes(item.status))return json(res,409,{error:'Aprovação invalidada: PDF ou campos divergentes'});
    const existing=state.mock_ged.find(i=>i.source_id===item.id);
    if(existing){log('duplicate_save_prevented',{id:item.id});return json(res,200,{record_id:existing.record_id,duplicate:true});}
    const record={record_id:'MOCK-'+String(state.mock_ged.length+1).padStart(4,'0'),source_id:item.id,pdf_sha256:item.pdf_sha256,fields:{...item.fields},fields_sha256:fieldHash(item.fields)};
    await hooks.persistRecord?.(record);
    state.mock_ged.push(record);item.status='confirmed_mock';item.mock_record_id=record.record_id;log('mock_saved_confirmed',{id:item.id,record_id:record.record_id});
    await hooks.afterDurableSave?.(record);
    return json(res,201,record);
   }
   return json(res,404,{error:'Rota fora do ensaio'});
  }catch(error){return json(res,500,{error:String(error.message)});}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return {server,base:'http://127.0.0.1:'+server.address().port,log};
}
