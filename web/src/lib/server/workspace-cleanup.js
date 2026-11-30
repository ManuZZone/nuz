/** Workspace teardown shares the live registry; it never touches other threads. */
import {closePiTerminal} from './pi-terminal.js';
import {access,readFile} from 'node:fs/promises';
import {runtimePath} from './paths.js';
export const cleaningWorkspaces=globalThis[Symbol.for('application.cleaning-workspaces')] ||= new Set();
const operations=globalThis[Symbol.for('application.workspace.operations')] ||= new Map();
export async function withWorkspaceOperation(slug,action){
 if(cleaningWorkspaces.has(slug)){
  let job;
  try{job=JSON.parse(await readFile(runtimePath('command-jobs',slug+'.json'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
  if(job?.operation==='create'){
   try{await access(runtimePath('stacks',slug,'deleting.json'));}catch(error){
    if(error.code!=='ENOENT')throw error;
    cleaningWorkspaces.delete(slug);
   }
  }
 }
 if(cleaningWorkspaces.has(slug))throw Error('Workspace cleanup is in progress.');
 const pending=operations.get(slug)||new Set();operations.set(slug,pending);
 let release;const done=new Promise(resolve=>release=resolve);pending.add(done);
 try{return await action();}finally{pending.delete(done);release();if(!pending.size)operations.delete(slug);}
}
export async function closeWorkspaceAgents(slug,sessions=globalThis[Symbol.for('application.codex-chat.v2')] ||= new Map()){
 if(typeof slug!=='string'||!/^[a-z][a-z0-9-]{0,27}$/.test(slug))throw Error('Invalid workspace.');
 cleaningWorkspaces.add(slug);
 const operatorEntry=sessions.get(slug),operator=operatorEntry?await operatorEntry.catch(()=>null):null;
 if(operator?.operatorTask)await operator.stop();
 await Promise.all([...(operations.get(slug)||[])]);
 for(const [key,entry] of [...sessions]){
  // A workspace slug may itself contain '--'; only UUID chat suffixes belong here.
  if(key!==slug&&!(key.startsWith(slug+'--')&&/^[a-f0-9-]{36}$/.test(key.slice(slug.length+2))))continue;
  const session=await entry.catch(()=>null);
  if(session){
   await session.attaching?.catch(()=>{});
   clearTimeout(session.saveTimer);
   await session.persist?.();
   await session.saveChain;
   session.deleted=true;clearTimeout(session.saveTimer);
   session.socket?.close();closePiTerminal(session);
   if(session.child&&session.child.exitCode===null){
    await new Promise((resolve,reject)=>{
     const child=session.child;
     const signal=(kind='SIGTERM')=>{
      if(session.agentRecord&&session.agentOwnership?.pid===child.pid&&session.agentOwnership?.group===child.pid){
       try{process.kill(-child.pid,kind);}catch(error){if(error.code!=='ESRCH')throw error;}
      }else child.kill(kind);
     };
     const kill=setTimeout(()=>signal('SIGKILL'),2000);
     const timeout=setTimeout(()=>{clearTimeout(kill);reject(Error('Could not stop workspace agent.'));},5000);
     child.once('exit',()=>{clearTimeout(kill);clearTimeout(timeout);resolve();});signal();
    });
   }
   await session.saveChain;
  }
  sessions.delete(key);
 }
}
