import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {randomBytes} from 'node:crypto';
import {writeFile, rename} from 'node:fs/promises';
import {join} from 'node:path';
import {startDevUI} from './dev-ui.js';

const project=process.env.WORKSPACE_PROJECT_DIRECTORY;
const data=process.env.WORKSPACE_DATA_DIRECTORY;
const token=randomBytes(32).toString('hex');
process.env.WORKSPACE_WEB_ORIGIN='http://development.workspace.localhost:18082';
process.env.ORIGIN=process.env.WORKSPACE_WEB_ORIGIN;
process.env.WORKSPACE_RUNTIME_TOKEN=token;
process.env.WORKSPACE_DEVELOPMENT='1';
let python,ui,stopping=false,announced=false;
const control=createServer(async(request,response)=>{
  if(request.headers.authorization!==`Bearer ${token}`){response.writeHead(403).end();return;}
  if(request.url==='/__runtime/health'&&request.method==='GET'){
    response.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({pid:process.pid,project,stopping}));
  }else if(request.url==='/__runtime/shutdown'&&request.method==='POST'){
    try{await shutdown();response.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({stopped:true}),()=>process.exit(0));}
    catch(error){stopping=false;response.writeHead(500,{'Content-Type':'application/json'}).end(JSON.stringify({error:error.message}));}
  }else response.writeHead(404).end();
});
async function shutdown(){
  if(stopping)return;
  stopping=true;
  await globalThis[Symbol.for('application.bot.scheduler')]?.shutdown();
  const author=globalThis[Symbol.for('application.integration-author.stream.v1')];await author?.close();
  const registry=globalThis[Symbol.for('application.codex-chat.v2')];
  if(registry){for(const entry of registry.values()){const session=await entry.catch(()=>null);session?.child?.kill('SIGTERM');}}
  await ui?.close();
  if(python&&python.exitCode===null){const exited=new Promise(resolve=>python.once('exit',resolve));python.stdin.end();await exited;}
}
for(const event of ['SIGTERM','SIGINT'])process.on(event,()=>{void shutdown().finally(()=>process.exit(0));});
process.on('disconnect',()=>{if(!announced)void shutdown().finally(()=>process.exit(1));});
try{
  python=spawn(process.env.WORKSPACE_PYTHON,[join(project,'backend/desktop_runtime.py')],{cwd:join(project,'backend'),env:process.env,stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:python.stdout});
  const ready=await new Promise((resolve,reject)=>{lines.once('line',line=>{try{resolve(JSON.parse(line));}catch(error){reject(error);}});python.once('error',reject);python.once('exit',()=>reject(Error('Development API exited before readiness.')));});
  python.on('exit',()=>{if(!stopping)void shutdown().finally(()=>process.exit(1));});
  const runtime=`http://127.0.0.1:${ready.port}`;
  process.env.WORKSPACE_RUNTIME_URL=runtime;
  ui=await startDevUI(project,{url:runtime,token});
  await new Promise((resolve,reject)=>{control.once('error',reject);control.listen(0,'127.0.0.1',resolve);});
  const connection={pid:process.pid,url:`http://127.0.0.1:${control.address().port}`,browserUrl:ui.url,runtime,token,project};
  const file=join(data,'runtime-connection.json');
  await writeFile(file+'.tmp',JSON.stringify(connection),{mode:0o600});await rename(file+'.tmp',file);
  announced=true;process.send?.({type:'ready',connection});
}catch(error){process.send?.({type:'failed',message:error.message});await shutdown();control.close();process.exitCode=1;}
