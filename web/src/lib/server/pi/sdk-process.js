import {fork} from 'node:child_process';
import {resourcePath,nodeExecutable} from '../paths.js';

export function startAgentProcess({cwd,args,env=process.env,detached=false,onEvent}){
  const child=fork(resourcePath('web','src','lib','server','pi','sdk-worker.js'),[],{cwd,env,detached,execPath:nodeExecutable,execArgv:[],stdio:['pipe','pipe','pipe','ipc']});
  child.stdout.resume();child.stderr.resume();
  let sequence=0;const pending=new Map();
  function fail(error){for(const request of pending.values()){clearTimeout(request.timer);request.reject(error);}pending.clear();}
  child.on('error',fail);child.on('exit',()=>fail(Error('Agent disconnected. Reconnect to continue.')));
  child.on('message',message=>{
    if(message?.kind==='event'){onEvent?.(message.event);return;}
    if(message?.kind!=='response')return;
    const request=pending.get(message.id);if(!request)return;
    pending.delete(message.id);clearTimeout(request.timer);
    message.error?request.reject(Error(message.error)):request.resolve(message.data);
  });
  function request(action,payload={}){
    return new Promise((resolve,reject)=>{
      if(!child.connected){reject(Error('Agent disconnected.'));return;}
      const id=String(++sequence),timer=setTimeout(()=>{pending.delete(id);reject(Error('Agent '+action+' timed out.'));},60000);
      pending.set(id,{resolve,reject,timer});
      child.send({kind:'request',id,action,payload},error=>{if(error){clearTimeout(timer);pending.delete(id);reject(error);}});
    });
  }
  const ready=request('initialize',{cwd,args});ready.catch(()=>{});
  return {child,ready,request};
}
