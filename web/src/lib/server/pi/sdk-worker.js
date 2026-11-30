import {createDesktopAgent} from './sdk-session.js';

let host,opening,closing=false;
const publish=event=>{if(process.connected)process.send({kind:'event',event});if(event.type==='shutdown_requested')void close();};
async function close(){
  if(closing)return;closing=true;
  try{await opening;await host?.close();}finally{process.exit(0);}
}
process.stdin.resume();process.stdin.on('end',()=>void close());
process.on('disconnect',()=>void close());
process.on('SIGTERM',()=>void close());
process.on('SIGINT',()=>void close());
async function prompt(payload){
  const {session}=host;
  if(!session.isIdle)throw Error('Wait for the current turn or stop it first.');
  return new Promise((resolve,reject)=>{
    let accepted=false;
    const unsubscribe=session.subscribe(event=>{
      if(event.type==='agent_start'&&!accepted){accepted=true;unsubscribe();resolve({disposition:'started'});}
    });
    void session.prompt(payload.message,{images:payload.images}).then(()=>{
      unsubscribe();if(!accepted)resolve({disposition:'handled'});
    },error=>{
      unsubscribe();
      if(!accepted)reject(error);
      else publish({type:'session_error',message:error.message});
    });
  });
}
async function perform(action,payload){
  if(action==='initialize'){
    if(opening)throw Error('Agent already initialized.');
    opening=createDesktopAgent({...payload,emit:publish});host=await opening;return state();
  }
  await opening;if(!host||closing)throw Error('Agent is not connected.');
  const {session,modelRuntime,loader}=host;
  switch(action){
    case 'state':return state();
    case 'messages':return {messages:session.messages};
    case 'models':return {models:await modelRuntime.getAvailable()};
    case 'thinking-levels':return {levels:session.getAvailableThinkingLevels()};
    case 'set-model':{
      const model=modelRuntime.getModel(payload.provider,payload.modelId);if(!model)throw Error('The selected model is unavailable.');
      await session.setModel(model);return {model:session.model};
    }
    case 'set-thinking':session.setThinkingLevel(payload.level);return {level:session.thinkingLevel};
    case 'prompt':return prompt(payload);
    case 'abort':await session.abort();return {};
    case 'clear-queue':return session.clearQueue();
    case 'respond':host.respond(payload);return {};
    case 'set-name':session.setSessionName(payload.name);return {};
    case 'commands':{
      const commands=[];
      for(const extension of loader.getExtensions().extensions)for(const [name,command] of extension.commands)commands.push({name,description:command.description,source:'extension',sourceInfo:{path:extension.resolvedPath||extension.path}});
      for(const skill of loader.getSkills().skills)commands.push({name:'skill:'+skill.name,description:skill.description,source:'skill',sourceInfo:{path:skill.filePath}});
      for(const template of session.promptTemplates)commands.push({name:template.name,description:template.description,source:'prompt',sourceInfo:template.sourceInfo});
      return {commands};
    }
    default:throw Error('Unknown agent operation.');
  }
}
function state(){const s=host.session;return {model:s.model,thinkingLevel:s.thinkingLevel,isStreaming:s.isStreaming,sessionId:s.sessionId,sessionFile:s.sessionFile,sessionName:s.sessionName};}
process.on('message',message=>{
  if(message?.kind!=='request')return;
  void perform(message.action,message.payload||{}).then(data=>{
    if(process.connected)process.send({kind:'response',id:message.id,data});
  },error=>{if(process.connected)process.send({kind:'response',id:message.id,error:error.message});});
});
