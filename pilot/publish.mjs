import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
const repo=process.env.GITHUB_REPOSITORY;
if(repo!=='wccontabilidade/wca-homologacao-cloud'||process.env.GITHUB_ACTIONS!=='true')throw Error('Destino fora da homologação.');
const token=process.env.GITHUB_TOKEN;if(!token)throw Error('Token efêmero ausente');
async function api(route,method='GET',body){
 const r=await fetch('https://api.github.com/repos/'+repo+'/'+route,{method,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(r.status===404&&method==='GET')return null;
 if(!r.ok)throw Error('GitHub HTTP '+r.status+' em '+route);
 return await r.json();
}
const branch='evidencias-homologacao';
const previous=await api('git/ref/heads/'+branch);
const actual=previous?.object.sha||'';
if(actual!==(process.env.EVIDENCE_COMMIT||''))throw Error('Evidência mudou; não sobrescrever.');
const parent=actual||process.env.GITHUB_SHA;
const oldCommit=actual?await api('git/commits/'+actual):null;
const paths=['state.json','report.json','proof.json','events.jsonl','mock-ged-report.json','REPORT.md'];
for(const name of await fs.readdir('output/files')){if(!/^DOC-FICTICIO-00[12]\.pdf$/.test(name))throw Error('Arquivo fora do ensaio');paths.push('files/'+name);}
for(const name of await fs.readdir('output/images')){if(!/^DOC-00[12]-pagina-[12]\.png$/.test(name))throw Error('Imagem fora do ensaio');paths.push('images/'+name);}
const entries=[];const run='runs/'+process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT;
const manifest=[];
for(const p of paths){
 const data=await fs.readFile('output/'+p);if(data.length>1_000_000)throw Error('Artefato excede limite');
 const blob=await api('git/blobs','POST',{content:data.toString('base64'),encoding:'base64'});
 manifest.push({path:p,sha256:createHash('sha256').update(data).digest('hex'),bytes:data.length});
 for(const prefix of ['latest',run])entries.push({path:prefix+'/'+p,mode:'100644',type:'blob',sha:blob.sha});
}
const blob=await api('git/blobs','POST',{content:JSON.stringify({synthetic_only:true,run,source_commit:process.env.GITHUB_SHA,files:manifest},null,2),encoding:'utf-8'});
for(const prefix of ['latest',run])entries.push({path:prefix+'/manifest.json',mode:'100644',type:'blob',sha:blob.sha});
const tree=await api('git/trees','POST',{...(oldCommit?{base_tree:oldCommit.tree.sha}:{}),tree:entries});
const commit=await api('git/commits','POST',{message:'Evidências fictícias '+process.env.GITHUB_RUN_ID+' [skip ci]',tree:tree.sha,parents:[parent]});
if(previous)await api('git/refs/heads/'+branch,'PATCH',{sha:commit.sha,force:false});
else await api('git/refs','POST',{ref:'refs/heads/'+branch,sha:commit.sha});
console.log(JSON.stringify({evidence_commit:commit.sha,url:'https://github.com/'+repo+'/tree/'+commit.sha+'/latest'}));
