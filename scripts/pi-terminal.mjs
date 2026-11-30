#!/usr/bin/env node
/** Terminal view of Workspace's live Pi RPC session. Never starts another agent. */
import {connect} from 'node:net';
import readline from 'node:readline';
const socket=connect(process.argv[2]);socket.setEncoding('utf8');
const rl=readline.createInterface({input:process.stdin,output:process.stdout});
let state,buffer='',seq=0,requestId,lastStatus;const rendered=new Map();
const safe=s=>String(s??'').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/[\x00-\x08\x0b-\x1f\x7f]/g,'');
function output(text){if(process.stdout.isTTY){readline.clearLine(process.stdout,0);readline.cursorTo(process.stdout,0);}console.log(safe(text));rl.prompt(true);}
function send(action,extra={}){if(!state)return;socket.write(JSON.stringify({instance:state.instance,seq:++seq,action,...extra})+'\n');}
rl.setPrompt('Pi › ');
output('Workspace · Pi — same conversation as the web chat\nWrite a message, /stop, /allow, /decline, /cancel or /answer text. /quit closes this view only.');
socket.on('data',chunk=>{buffer+=chunk;let end;while((end=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,end);buffer=buffer.slice(end+1);let event;try{event=JSON.parse(line);}catch{continue;}
 if(event.type==='error'){output('Error: '+event.message);continue;}if(event.type!=='state')continue;state=event.state;
 for(const item of state.items||[]){if(item.type!=='userMessage'&&!['completed','failed'].includes(item.status))continue;const text=item.text||item.aggregatedOutput||'';if(!text)continue;const previous=rendered.get(item.id)||'';if(text!==previous){const delta=text.startsWith(previous)?text.slice(previous.length):text;rendered.set(item.id,text);output((previous?'':item.type==='userMessage'?'You: ':item.type==='agentMessage'?'Pi: ':'Tool: ')+delta);}}
 if(state.status!==lastStatus){lastStatus=state.status;if(state.status==='running')output('Working…');if(state.error)output(state.error);}
 const request=state.requests?.[0];if(request?.id!==requestId){requestId=request?.id;if(request){output(request.title+'\n'+(request.details||''));if(request.kind==='approval')output('/allow or /decline (or /cancel)');else for(const q of request.questions||[]){output(q.question);for(const option of q.options||[])output('  • '+option.label);if(q.prefill)output('Current text: '+q.prefill);output('/answer your response (or /cancel)');}}}
}});
rl.on('line',text=>{
 if(text==='/quit'){socket.end();rl.close();return;}
 if(text==='/stop'){send('stop');return;}
 const request=state?.requests?.[0];
 if(['/allow','/decline','/cancel'].includes(text)||text.startsWith('/answer ')){
  if(!request){output('No pending request.');return;}
  if(text.startsWith('/answer '))send('respond',{id:request.id,answers:{value:text.slice(8)}});
  else send('respond',{id:request.id,decision:{'/allow':'accept','/decline':'decline','/cancel':'cancel'}[text]});return;
 }
 if(text.trim())send('send',{text});rl.prompt();
});
rl.on('SIGINT',()=>send('stop'));rl.on('close',()=>socket.end());
socket.on('error',()=>{output('Pi connection unavailable. Reopen the terminal from Workspace.');rl.close();});
socket.on('close',()=>{output('Terminal disconnected; the chat history is saved.');rl.close();});
