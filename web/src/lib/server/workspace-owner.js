import {runtimeDirectory, directoryPath} from './paths.js';
/** Local teardown endpoint for CLI/background jobs. One owner per web process. */
import net from 'node:net';
import {mkdir,readFile,writeFile,rename,chmod,access} from 'node:fs/promises';

import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {closeWorkspaceAgents,cleaningWorkspaces} from './workspace-cleanup.js';
const root=directoryPath(runtimeDirectory);
const run=promisify(execFile);
const state=globalThis[Symbol.for('application.workspace-owner')] ||= {};
async function server(){
 if(state.ready)return state.ready;
 state.ready=(async()=>{
  const directory='/tmp/owner-'+process.getuid();await mkdir(directory,{recursive:true,mode:0o700});
  const key=createHash('sha256').update(root).digest('hex').slice(0,16);
  const socket=directory+'/'+key+'-'+process.pid+'-'+crypto.randomUUID().slice(0,8)+'.sock';
  const listener=net.createServer(client=>{
   client.setTimeout(30000,()=>client.destroy());let input='';
   client.on('error',()=>{});
   client.on('data',chunk=>{
    input+=chunk;if(input.length>1024){client.destroy();return;}
    if(!input.includes('\n'))return;client.removeAllListeners('data');
    (async()=>{
     const request=JSON.parse(input);
     if(!['close','release'].includes(request.action)||!/^[a-z][a-z0-9-]{0,27}$/.test(request.slug))throw Error('Invalid cleanup request.');
     if(request.action==='release'){
      try{await access(root+'stacks/'+request.slug+'/deleting.json');throw Error('Cleanup still active.');}catch(e){if(e.code!=='ENOENT')throw e;}
      cleaningWorkspaces.delete(request.slug);return {released:true};
     }
     // Only a backend deletion holding a durable marker can close agents here.
     await access(root+'stacks/'+request.slug+'/deleting.json');
     await closeWorkspaceAgents(request.slug);
     return {closed:true};
    })().then(result=>client.end(JSON.stringify(result)+'\n'),()=>client.end(JSON.stringify({error:'Agent cleanup could not complete.'})+'\n'));
   });
  });
  await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(socket,resolve);});
  await chmod(socket,0o600);listener.unref();state.listener=listener;
  const {stdout}=await run('ps',['-p',String(process.pid),'-o','lstart=,pgid=,uid=']);
  return {version:2,pid:process.pid,identity:createHash('sha256').update(stdout).digest('hex'),socket};
 })().catch(error=>{state.ready=null;throw error;});
 return state.ready;
}
export async function registerWorkspaceOwner(slug){
 // Legacy workspaces retain their current path; only command workspaces opt in.
 let stack;try{stack=JSON.parse(await readFile(root+'stacks/'+slug+'/state.json','utf8'));}catch(e){if(e.code==='ENOENT')return;throw e;}
 if(stack.adapter!=='command')return;
 const owner=await server();const directory=root+'agent-owners/'+slug;
 await mkdir(directory,{recursive:true,mode:0o700});
 const file=directory+'/'+owner.pid+'.json',temp=file+'.'+crypto.randomUUID()+'.tmp';
 await writeFile(temp,JSON.stringify(owner),{mode:0o600});await rename(temp,file);
 const current=JSON.parse(await readFile(root+'stacks/'+slug+'/state.json','utf8'));
 if(current.revision!==stack.revision)throw Error('Workspace identity changed.');
 try{await access(root+'stacks/'+slug+'/deleting.json');cleaningWorkspaces.add(slug);throw Error('Workspace cleanup is in progress.');}catch(e){if(e.code!=='ENOENT')throw e;}
}

async function atomic(file,record){const temp=file+'.'+crypto.randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(record),{mode:0o600});await rename(temp,file);}
export async function prepareAgentRecord(session){
 let stack;try{stack=JSON.parse(await readFile(root+'stacks/'+session.slug+'/state.json','utf8'));}catch(e){if(e.code==='ENOENT')return;throw e;}
 if(stack.adapter!=='command')return;
 const directory=root+'agent-owners/'+session.slug+'/'+process.pid;
 await mkdir(directory,{recursive:true,mode:0o700});
 session.agentRecord=directory+'/'+session.instance+'.json';
 session.agentOwnership={slug:session.slug,revision:stack.revision,status:'pending',owner:process.pid};
 await atomic(session.agentRecord,session.agentOwnership);
}
export async function recordAgentProcess(session){
 if(!session.agentRecord)return;
 try{
  const {stdout}=await run('ps',['-p',String(session.child.pid),'-o','lstart=,pgid=,uid=']);
  if(!stdout.trim())throw Error('Agent process disappeared before registration.');
  session.agentOwnership={...session.agentOwnership,status:'started',pid:session.child.pid,identity:createHash('sha256').update(stdout).digest('hex'),group:session.child.pid};
  await atomic(session.agentRecord,session.agentOwnership);
 }catch(error){session.child?.kill();throw error;}
}
