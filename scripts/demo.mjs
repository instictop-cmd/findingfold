import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const probe=createServer();
probe.listen(0,'127.0.0.1');
await once(probe,'listening');
const port=probe.address().port;
await new Promise((resolve,reject)=>probe.close(error=>error?reject(error):resolve()));
const temp=await mkdtemp(join(tmpdir(),'findingfold-demo-'));
const origin='http://127.0.0.1:'+port;
const setupKey=randomBytes(24).toString('hex');
const pass='example-only-3915';
const child=spawn(process.execPath,['server.mjs'],{
  cwd:root, env:{...process.env,NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),APP_ORIGIN:origin,DB_PATH:join(temp,'demo.sqlite'),SETUP_KEY:setupKey},
  stdio:['ignore','inherit','inherit']
});

function client() {
  let cookie='';
  return async (path,body,method) => {
    const headers={origin};
    if (cookie) headers.cookie=cookie;
    if (body!==undefined) headers['content-type']='application/json';
    const res=await fetch(origin+path,{method:method??(body===undefined?'GET':'POST'),headers,body:body===undefined?undefined:JSON.stringify(body)});
    const fresh=res.headers.get('set-cookie');
    if (fresh) cookie=fresh.split(';')[0];
    const json=await res.json();
    if (!res.ok) throw new Error(path+' ('+res.status+'): '+String(json.error??'Request failed'));
    return json;
  };
}
let stopping=false;
function stop(){if(!stopping){stopping=true;child.kill('SIGTERM')}}
process.once('SIGINT',stop);process.once('SIGTERM',stop);
const done=once(child,'exit').catch(()=>[]);
try {
  let ready=false;
  for(let i=0;i<60;i++){
    if(child.exitCode!==null || stopping) break;
    try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}
    await sleep(75);
  }
  if(!ready) throw new Error('Local demo server did not become ready.');
  const lead=client(), partner=client(), reader=client();
  await lead('/api/auth/setup',{name:'Maya Sen',email:'maya@example.test',password:pass,setupKey});
  const invited=await lead('/api/auth/invite',{email:'leo@example.test'});
  await partner('/api/auth/register',{name:'Leo Raman',email:'leo@example.test',password:pass,token:invited.token});
  const outside=await lead('/api/auth/invite',{email:'sam@example.test'});
  await reader('/api/auth/register',{name:'Sam Noor',email:'sam@example.test',password:pass,token:outside.token});
  const {project}=await lead('/api/projects',{
    title:'The shaded walk',
    question:'How much cooler is a shaded campus walking route in the afternoon?',
    description:'An illustrative field study using synthetic measurements only. We are checking whether short-distance pedestrian shade changes perceived comfort, and documenting what a second observer would need to repeat the work.'
  });
  const u='/api/projects/'+project.id;
  await lead(u+'/members',{email:'leo@example.test',role:'editor'});
  await lead(u,{title:project.title,question:project.question,description:'Illustrative field study with synthetic measurements. Repeat a paired walk to separate shade effects from wind and time of day.',stage:'researching'},'PATCH');
  const {document}=await lead(u+'/documents',{title:'Walk protocol',body:'Purpose\nCompare a shaded and an exposed route on the same afternoon.\n\nCollect\n1. Walk both routes twice, reversing starting order.\n2. Record shade, cloud cover, and air temperature at each stop.\n3. Note wind changes rather than attributing all differences to trees.\n\nThese are demo instructions; no observations in this workspace are real.'});
  await partner(u+'/documents/'+document.id,{title:'Walk protocol',body:'Purpose\nCompare a shaded and an exposed route on the same afternoon.\n\nCollect\n1. Walk both routes twice, reversing starting order.\n2. Record shade, cloud cover, and air temperature at each stop.\n3. Note wind changes rather than attributing all differences to trees.\n4. Timestamp each reading and record whether the instrument was in direct sun.\n\nThese are demo instructions; no observations in this workspace are real.',baseRevision:document.revision,summary:'Record instrument exposure and measurement time.'},'PATCH');
  await lead(u+'/documents',{title:'Open interpretation',body:'The apparent shade effect might be an instrument artifact. Do not cite the demo values. Recheck the sensor setup before reporting any difference.'});
  await partner(u+'/evidence',{title:'Example evidence entry',url:'https://example.com/',note:'Placeholder link for the synthetic demo. In real projects, attach a source and explain which finding it supports or challenges.'});
  const threadResult=await lead(u+'/threads',{title:'What would disconfirm the shade effect?',body:'Repeat the route with instruments shielded on both paths. If the contrast disappears, revise the interpretation.'});
  if(threadResult.thread?.id) await partner(u+'/threads/'+threadResult.thread.id+'/comments',{body:'Agreed. We should also reverse the order, since direct sun and time of day both matter.'});
  await lead(u+'/tasks',{title:'Run a second observer through the protocol'});
  await lead(u+'/tasks',{title:'Check how instrument exposure changes the result'});
  const {snapshot}=await lead(u+'/snapshots',{title:'A protocol for checking shade',summary:'A synthetic demo release illustrating what a citation-ready project snapshot might contain. This is not a research finding.',documentIds:[document.id],documentRevisions:{[document.id]:document.revision+1},evidenceIds:[],nextCheck:'Have a second observer repeat both routes in reverse order and check whether sensor exposure changes the apparent difference.',confirmPublic:true});
  await reader('/api/snapshots/'+snapshot.id+'/proposals',{body:'Repeat the same walking route at two matched times and log whether each sensor was shielded. I would compare the paired evidence before claiming a shade effect.',confirmShare:true});
  console.log('\nFindingfold sample workspace');
  console.log(origin);
  console.log('Sign in as maya@example.test (owner), leo@example.test (editor), or sam@example.test (reader).');
  console.log('Demo password: '+pass);
  console.log('The synthetic workspace is discarded when you stop this process.\n');
  await done;
} catch(error){
  console.error(error.message);
  process.exitCode=1;
  stop();
  await done;
} finally{
  await rm(temp,{recursive:true,force:true});
}
