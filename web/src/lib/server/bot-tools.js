import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {scheduleAction} from './bot-schedules.js';

const bridge=globalThis[Symbol.for('application.bot.tools')] ||= {tokens:new Map()};
async function handleRequest(request,response){
  const capability=bridge.tokens.get(request.headers.authorization?.replace(/^Bearer /,''));
  response.setHeader('Content-Type','application/json');response.setHeader('Cache-Control','no-store');
  if(!capability||request.method!=='POST'||request.url!=='/schedule'||request.headers.origin){response.writeHead(403);response.end(JSON.stringify({error:'Invalid bot capability.'}));return;}
  try{
    request.setEncoding('utf8');let body='',size=0;
    for await(const chunk of request){size+=Buffer.byteLength(chunk);if(size>100000)throw Error('Request too large.');body+=chunk;}
    const input=JSON.parse(body);
    const result=input.operation==='handshake'&&input.version===3?(capability.ready=3,{ready:true}):await scheduleAction(capability.botId,input);
    capability.onChange();response.end(JSON.stringify(result));
  }catch(error){response.writeHead(400);response.end(JSON.stringify({error:error.message}));}
}
function bindHandler(){
  bridge.server.removeAllListeners('request');
  bridge.server.on('request',handleRequest);
}
export async function connectBotTools(botId,onChange){
  if(!bridge.ready)bridge.ready=(async()=>{
    const server=createServer();
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    server.unref();bridge.server=server;
    return 'http://127.0.0.1:'+server.address().port+'/schedule';
  })().catch(error=>{bridge.ready=null;throw error;});
  const endpoint=await bridge.ready,token=randomBytes(32).toString('hex');
  bindHandler();
  const capability={botId,onChange,ready:false};bridge.tokens.set(token,capability);
  return {beginCheck:()=>{capability.ready=false;},isReady:()=>capability.ready===3,env:{NUZ_BOT_SCHEDULE_URL:endpoint,NUZ_BOT_TOKEN:token},close:()=>bridge.tokens.delete(token)};
}
export function closeBotTools(){bridge.tokens.clear();bridge.server?.close();bridge.ready=null;}
