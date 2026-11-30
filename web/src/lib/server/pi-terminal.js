import {backendDirectory, pythonExecutable, nodeExecutable, resourcePath} from './paths.js';
/** A private local terminal connection to the same Pi instance used by chat. */
import {createServer} from 'node:net';
import {mkdtemp,chmod,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const run=promisify(execFile);
export async function startPiTerminal(session){
 if(session.terminalServer)return;
 session.socketDirectory=await mkdtemp(join(tmpdir(),'pi-'));
 session.socketPath=join(session.socketDirectory,'rpc.sock');session.terminalClients=new Set();
 const server=createServer(socket=>{
  session.terminalClients.add(socket);socket.setEncoding('utf8');let buffer='';
  socket.on('error',()=>{});socket.on('close',()=>session.terminalClients.delete(socket));
  const reply=value=>{if(!socket.destroyed)socket.write(JSON.stringify(value)+'\n');};
  reply({type:'state',state:session.public()});
  socket.on('data',chunk=>{buffer+=chunk;if(Buffer.byteLength(buffer)>100000){socket.destroy();return;}let end;while((end=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,end);buffer=buffer.slice(end+1);void (async()=>{try{
   const message=JSON.parse(line);
   if(message.instance!==session.instance)throw Error('Session changed. Reopen its terminal.');
   if(message.action==='send')await session.send(message.text,session.state.model,session.state.effort);
   else if(message.action==='respond')await session.respond(message.id,message.decision,message.answers);
   else if(message.action==='stop')await session.stop();
   else throw Error('Unsupported terminal action.');
   reply({type:'result',id:message.seq});
  }catch(error){reply({type:'error',message:error.message});}})();}});
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(session.socketPath,resolve);});
 await chmod(session.socketPath,0o600);session.terminalServer=server;
 server.on('error',()=>{session.terminalError='Pi terminal connection unavailable.';});
}
export function broadcastPiTerminal(session){
 if(!session.terminalClients?.size)return;
 const message=JSON.stringify({type:'state',state:session.public()})+'\n';
 for(const socket of session.terminalClients){if(socket.writableLength>2*1024*1024)socket.destroy();else socket.write(message);}
}
export function closePiTerminal(session){
 for(const socket of session.terminalClients||[])socket.end();
 session.terminalClients?.clear();session.terminalServer?.close();session.terminalServer=null;
 if(session.socketPath)void unlink(session.socketPath).then(()=>rmdir(session.socketDirectory)).catch(()=>{});
}
export async function attachPiTerminal(session,focus=true){
 if(session.attaching){await session.attaching;if(!focus)return;}
 session.attaching=(async()=>{
  await startPiTerminal(session);
  const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
  const client=resourcePath('scripts', 'pi-terminal.mjs');
  const command=[nodeExecutable,client,session.socketPath].map(quote).join(' ');
  const {stdout}=await run(pythonExecutable,['-c','import sys,json\nfrom chat_terminal import open_command\nprint(json.dumps(open_command(*sys.argv[1:])))',session.slug,command,session.terminalPane||'',session.title+' · Agent',focus?'1':'0'],{cwd:backendDirectory,timeout:30000,maxBuffer:100000});
  const result=JSON.parse(stdout);session.terminalPane=result.pane_id;session.terminalError=result.error||'';session.changed();
 })();try{await session.attaching;}finally{session.attaching=null;}
}
