import {mkdir} from 'node:fs/promises';
import {resourcePath} from './paths.js';
import {scheduleAction,claimSchedules,botTimeZone} from './bot-schedules.js';
import {connectBotTools,closeBotTools} from './bot-tools.js';
import {createSessionService} from './agent-sessions.js';
import {PiSession,piAdapter} from './pi-session.js';
import {botDirectory,readBot,listBots,createBot,editBot,updateBot,publicBot,recordBotEvent} from './bot-storage.js';

const sessions=globalThis[Symbol.for('application.bot.sessions')] ||= new Map();
const actions=globalThis[Symbol.for('application.bot.actions')] ||= new Map();
const scheduler=globalThis[Symbol.for('application.bot.scheduler')] ||= {started:false,stopping:false,error:'',timer:null,running:null};
class BotSession extends PiSession {
  file(){return botDirectory(this.slug)+'/conversation.pi.jsonl';}
  async start(){
    const stored=await readBot(this.slug);
    this.outcome=['completed','stopped'].includes(stored.status)?stored.status:null;
    if(['connecting','working','waiting'].includes(stored.status))await interruptBot(this.slug);
    try{this.botTools=await connectBotTools(this.slug,wakeBotScheduler);await super.start();this.integrationVersion=3;await this.verifyIntegration();return this;}
    catch(error){this.startupError=error.message;this.child?.kill();this.disconnected();return this;}
  }
  disconnected(){this.botTools?.close();this.finishRun('interrupted',this.startupError||'Pi disconnected.');super.disconnected();if(this.startupError){this.state.error=this.startupError;this.changed();}}
  persistChange(change){
    if(this.deleted)return;
    this.persistence=(this.persistence||Promise.resolve()).catch(()=>{}).then(()=>updateBot(this.slug,change)).catch(error=>{
      this.notificationError='Could not save bot activity: '+error.message;this.version++;
    });
  }
  persistEvent(status,event){this.persistChange(bot=>({...bot,status:status||bot.status,notifications:event?[...bot.notifications,{id:crypto.randomUUID(),createdAt:Date.now(),...event}]:bot.notifications}));}
  finishRun(status,error=''){
    const id=this.activeRun;if(!id)return;this.activeRun=null;
    const summary=this.state.items.slice(this.runMessageStart).findLast(item=>item.type==='agentMessage')?.text||'';
    this.persistChange(bot=>{
      const run=bot.runs.find(run=>run.id===id);
      return {...bot,runs:bot.runs.map(run=>run.id===id?{...run,status,summary,error,finishedAt:Date.now()}:run),schedules:bot.schedules.map(schedule=>schedule.id===run?.scheduleId?{...schedule,lastOutcome:status}:schedule)};
    });
    void this.persistence?.then(wakeBotScheduler);
  }
  async verifyIntegration(){
    try{
      if(this.integrationVersion!==3||!this.botTools?.beginCheck)throw Error('This Pi process predates the NuZ bot integration. Reconnect the bot runtime.');
      this.botTools.beginCheck();
      const {commands}=await this.rpc('get_commands');
      if(!commands?.some(command=>command.name==='nuz-check'&&command.source==='extension'&&command.sourceInfo?.path===resourcePath('web','src','lib','server','pi','bot-schedules.mjs')))throw Error('The NuZ bot extension is not loaded. Reconnect the bot runtime.');
      await this.rpc('prompt',{message:'/nuz-check'});
      if(!this.botTools.isReady())throw Error('The NuZ bot connection was not confirmed.');
      this.integrationError='';this.version++;
    }catch(error){this.integrationError=error.message;this.version++;throw error;}
  }
  async send(text,model,effort,ids=[]){
    if(this.activeRun||this.busy||['running','approval'].includes(this.state.status))throw Error('The bot is already working.');
    await this.verifyIntegration();
    const scheduled=this.scheduledRun;this.scheduledRun=null;
    const run=scheduled||{id:crypto.randomUUID(),title:text.split('\n')[0],prompt:text,source:'chat'};
    await this.persistence;
    await updateBot(this.slug,bot=>{
      if(scheduled&&!bot.runs.some(item=>item.id===run.id&&item.status==='queued'))throw Error('This scheduled task is no longer queued.');
      const active={...run,status:'working',startedAt:Date.now()};
      return {...bot,runs:scheduled?bot.runs.map(item=>item.id===run.id?active:item):[...bot.runs,active],schedules:bot.schedules.map(schedule=>schedule.id===run.scheduleId?{...schedule,lastOutcome:'working'}:schedule)};
    });
    this.activeRun=run.id;this.runMessageStart=this.state.items.length;
    try{await super.send(text,model,effort,ids);if(this.state.status==='idle'&&this.activeRun){this.finishRun('completed');this.outcome='completed';this.changed();this.persistEvent('completed',{kind:'completed',message:'The bot handled your request.'});}}
    catch(error){this.finishRun('failed',error.message);throw error;}
    finally{wakeBotScheduler();}
  }
  public(){const ready=this.integrationVersion===3&&!!this.botTools?.isReady?.()&&!this.integrationError;return {...super.public(),integrationReady:ready,integrationError:this.integrationError||(!ready?'NuZ tools and context need updating. Reconnect the bot runtime to enable the current capabilities.':''),notificationError:this.notificationError||''};}
  changed(){
    super.changed();
    const status=({connecting:'connecting',running:'working',approval:'waiting',idle:this.outcome||'ready',error:'failed',disconnected:'interrupted'})[this.state.status];
    if(status&&status!==this.savedStatus){
      this.savedStatus=status;
      const runId=this.activeRun;
      if(runId&&['working','waiting'].includes(status))this.persistChange(bot=>({...bot,runs:bot.runs.map(run=>run.id===runId?{...run,status}:run)}));
      this.persistEvent(status,!this.stopRequested&&['failed','interrupted'].includes(status)?{kind:'error',message:this.state.error||'The bot was interrupted. Open its conversation to reconnect.'}:null);
    }
  }
  uiRequest(event){
    super.uiRequest(event);
    if(['confirm','input','editor','select'].includes(event.method))this.persistEvent('waiting',{kind:'question',message:event.title||'Your response is needed.',requestId:event.id});
    if(event.method==='notify')this.persistEvent(null,{kind:event.notifyType==='error'?'error':'notice',message:event.message||'Bot update.'});
  }
  resolveRequests(ids){
    if(!ids.length||this.deleted)return;
    this.persistChange(bot=>({...bot,notifications:bot.notifications.map(event=>ids.includes(event.requestId)?{...event,resolved:true}:event)}));
  }
  removeRequest(id){super.removeRequest(id);this.resolveRequests([id]);}
  clearRequests(){const ids=this.state.requests.map(request=>request.id);super.clearRequests();this.resolveRequests(ids);}
  receive(event){
    if(event.type==='agent_start'){this.outcome=null;this.stopRequested=false;}
    if(event.type==='agent_settled'){this.outcome=this.stopRequested?'stopped':this.state.error?'failed':'completed';this.finishRun(this.outcome,this.state.error);}
    super.receive(event);
    if(event.type==='agent_settled'&&!this.stopRequested&&!this.state.error)this.persistEvent('completed',{kind:'completed',message:'The bot finished its reply. Open the conversation to review the result.'});
  }
  async stop(){
    this.stopRequested=true;
    try{await super.stop();this.outcome='stopped';this.finishRun('stopped');this.changed();this.persistChange(bot=>({...bot,runs:bot.runs.map(run=>run.status==='queued'?{...run,status:'paused'}:run)}));this.persistEvent('stopped',{kind:'stopped',message:'Stopped by you.'});await this.persistence;}
    catch(error){this.stopRequested=false;throw error;}
  }
}
const adapter={...piAdapter,capabilities:{...piAdapter.capabilities,terminal:false,attachments:false},create:async(slug,scope,chat)=>new BotSession(slug,scope,chat),adopt:session=>{if(session.sdkTransport)Object.setPrototypeOf(session,BotSession.prototype);}};
const chats=async slug=>{const bot=await readBot(slug);return [{id:'default',title:bot.name,createdAt:bot.createdAt,harness:'pi',harnessConfig:bot.harnessConfig}];};
const sessionAction=createSessionService({
  adapters:new Map([['pi',adapter]]),sessions,
  resolveScope:async slug=>{const bot=await readBot(slug),cwd=botDirectory(slug)+'/files';await mkdir(cwd,{recursive:true,mode:0o700});return {cwd,bot};},
  storage:{chatIdentity:(slug,id='default')=>{botDirectory(slug);if(id!=='default')throw Error('A bot owns one persistent conversation.');return slug;},chatList:chats,requireChat:async(slug,id='default')=>{if(id!=='default')throw Error('Invalid bot conversation.');return (await chats(slug))[0];}},
});
async function exclusive(id,action){
  botDirectory(id);
  const previous=actions.get(id)||Promise.resolve(),task=previous.catch(()=>{}).then(action);actions.set(id,task);
  try{return await task;}finally{if(actions.get(id)===task)actions.delete(id);}
}
export async function botSessionAction(payload){
  if(!['list','read','send','stop','respond','reconnect','refresh-runtime','skills','queue-add','queue-remove','queue-move','queue-resume'].includes(payload?.action))throw Error('Unknown bot action.');
  if(payload.attachments?.length)throw Error('Bot attachments are not supported.');
  if(scheduler.stopping)throw Error('NuZ is shutting down.');
  return exclusive(payload.slug,async()=>{
    if(payload.action==='refresh-runtime'){
      const old=await sessions.get(payload.slug);
      if(old){
        if(old.busy||old.promptCheckPending||old.activeRun||['running','approval','connecting'].includes(old.state.status)||old.outbox?.waiting.length||old.outbox?.sending)throw Error('Stop the bot and clear its message queue before reconnecting.');
        old.deleted=true;old.botTools?.close();await old.persistence;
        const child=old.child;
        if(child&&child.exitCode===null&&child.signalCode===null)await new Promise(resolve=>{
          const kill=setTimeout(()=>child.kill('SIGKILL'),2000);child.once('exit',()=>{clearTimeout(kill);resolve();});child.stdin.end();child.kill('SIGTERM');
        });
        sessions.delete(payload.slug);
      }
      return sessionAction({slug:payload.slug,chatId:'default',action:'read'});
    }
    if(payload.action==='reconnect'){
      const old=await sessions.get(payload.slug);
      if(old?.state.status==='disconnected')old.deleted=true;
    }
    if(['send','queue-add','queue-resume'].includes(payload.action)){
      const current=await sessionAction({slug:payload.slug,chatId:'default',action:'read'});
      if(current.integrationReady!==true)throw Error(current.integrationError||'Reconnect the bot runtime before submitting work.');
    }
    try{return await sessionAction({...payload,scope:undefined,chatId:'default'});}
    finally{if(!['list','read','skills'].includes(payload.action))wakeBotScheduler();}
  });
}
export async function botsAction(payload){
  if(scheduler.stopping)throw Error('NuZ is shutting down.');
  if(payload?.action==='schedule'){const result=await scheduleAction(payload.id,payload);wakeBotScheduler();return result;}
  if(['resume-task','cancel-task'].includes(payload?.action)){
    await updateBot(payload.id,bot=>{
      const run=bot.runs.find(run=>run.id===payload.runId);
      if(!run||!['paused','queued'].includes(run.status))throw Error('This task is no longer waiting.');
      return {...bot,runs:bot.runs.map(item=>item.id===run.id?{...item,status:payload.action==='resume-task'?'queued':'cancelled',finishedAt:payload.action==='cancel-task'?Date.now():undefined}:item)};
    });wakeBotScheduler();return {ok:true};
  }
  if(payload?.action==='create')return {bot:publicBot(await createBot(payload))};
  if(payload?.action==='edit')return exclusive(payload.id,async()=>{
    const session=await sessions.get(payload.id);
    if(session&&(session.busy||session.promptCheckPending||['running','approval','connecting'].includes(session.state.status)||session.outbox?.waiting.length||session.outbox?.sending))throw Error('Stop the bot and clear its queue before changing its instructions.');
    if((await readBot(payload.id)).runs.some(run=>['queued','paused','working','waiting'].includes(run.status)))throw Error('Finish or cancel pending tasks before changing bot instructions.');
    const bot=await editBot(payload.id,payload);
    if(session){session.deleted=true;session.botTools?.close();session.child?.stdin.end();sessions.delete(payload.id);}
    return {bot:publicBot(bot)};
  });
  if(payload?.action==='dismiss'){
    const ids=payload.ids;
    if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'))throw Error('Invalid notification selection.');
    await updateBot(payload.id,bot=>({...bot,notifications:bot.notifications.map(event=>ids.includes(event.id)?{...event,read:true}:event)}));
    return {ok:true};
  }
  throw Error('Unknown bot action.');
}
function interruptBot(id){
  return updateBot(id,record=>({...record,status:'interrupted',schedules:record.schedules.map(schedule=>record.runs.some(run=>run.scheduleId===schedule.id&&['queued','working','waiting'].includes(run.status))?{...schedule,lastOutcome:'interrupted'}:schedule),runs:record.runs.map(run=>['queued','working','waiting'].includes(run.status)?{...run,status:'interrupted',finishedAt:Date.now(),error:'NuZ runtime stopped. This task was not restarted.'}:run),notifications:[...record.notifications.map(event=>event.kind==='question'?{...event,resolved:true}:event),{id:crypto.randomUUID(),createdAt:Date.now(),kind:'error',message:'NuZ restarted before this task finished. Open the bot to resume; no task was restarted automatically.'}]}));
}
export async function botsOverview(){
  const bots=await listBots();
  const records=await Promise.all(bots.map(bot=>sessions.has(bot.id)?readBot(bot.id):exclusive(bot.id,async()=>{
    const current=await readBot(bot.id);
    if(!sessions.has(bot.id)&&['connecting','working','waiting'].includes(current.status))return interruptBot(bot.id);
    return current;
  })));
  return {bots:records.map(publicBot).sort((a,b)=>a.createdAt-b.createdAt),notifications:records.flatMap(bot=>bot.notifications.filter(event=>!event.read&&!event.resolved).map(event=>({...event,botId:bot.id,name:bot.name,avatar:bot.avatar}))).sort((a,b)=>b.createdAt-a.createdAt)};
}
export async function botDetails(id){
  const bot=await readBot(id);
  return {runs:bot.runs,schedules:bot.schedules,activity:[...bot.notifications].reverse(),timeZone:botTimeZone(),schedulerError:scheduler.error};
}
async function dispatchScheduled(id){
  const bot=await readBot(id),run=bot.runs.find(run=>run.status==='queued');
  if(!run||scheduler.stopping)return;
  let session=await sessions.get(id);
  if(session&&(session.busy||session.activeRun||session.promptCheckPending||session.outbox?.waiting.length||session.outbox?.sending||session.state.status!=='idle'))return;
  try{
    if(!session){await sessionAction({slug:id,chatId:'default',action:'read'});session=await sessions.get(id);}
    if(scheduler.stopping)return;
    if(session.state.status==='disconnected')throw Error(session.state.error||'Pi could not start.');
    adapter.adopt(session);
    await session.verifyIntegration();
    session.scheduledRun=run;
    await sessionAction({slug:id,chatId:'default',action:'send',text:run.prompt,model:session.state.model,effort:session.state.effort});
  }catch(error){
    if(session)session.scheduledRun=null;
    if(['paused','cancelled'].includes((await readBot(id)).runs.find(item=>item.id===run.id)?.status))return;
    await updateBot(id,bot=>({...bot,runs:bot.runs.map(item=>item.id===run.id&&item.status==='queued'?{...item,status:'failed',finishedAt:Date.now(),error:error.message}:item),schedules:bot.schedules.map(schedule=>schedule.id===run.scheduleId?{...schedule,lastOutcome:'failed'}:schedule)}));
    await recordBotEvent(id,null,{kind:'error',message:`Scheduled task “${run.title}” could not start: ${error.message}`});
  }
}
async function pumpScheduler(){
  if(scheduler.stopping)return;
  if(scheduler.running){scheduler.again=true;return;}
  clearTimeout(scheduler.timer);
  scheduler.running=(async()=>{
    const bots=await listBots();
    await Promise.all(bots.map(bot=>exclusive(bot.id,async()=>{await claimSchedules(bot.id,Date.now());await dispatchScheduled(bot.id);})));
    scheduler.error='';
    const next=(await listBots()).flatMap(bot=>bot.schedules.filter(schedule=>schedule.enabled).map(schedule=>schedule.nextAt));
    if(next.length&&!scheduler.stopping)scheduler.timer=setTimeout(()=>void pumpScheduler(),Math.min(2147483647,Math.max(0,Math.min(...next)-Date.now())));
    scheduler.timer?.unref();
  })().catch(error=>{scheduler.error='Scheduler unavailable: '+error.message;}).finally(()=>{
    scheduler.running=null;
    if(scheduler.again&&!scheduler.stopping){scheduler.again=false;wakeBotScheduler();}
  });
  await scheduler.running;
}
export function wakeBotScheduler(){
  if(!scheduler.started||scheduler.stopping)return;
  if(scheduler.running){scheduler.again=true;return;}
  clearTimeout(scheduler.timer);scheduler.timer=setTimeout(()=>void pumpScheduler(),0);scheduler.timer.unref();
}
export async function startBotScheduler(){
  scheduler.shutdown=stopBotScheduler;
  if(scheduler.started)return scheduler.ready;
  scheduler.started=true;scheduler.stopping=false;
  const startedAt=Date.now();
  scheduler.ready=(async()=>{
    for(const bot of await listBots()){
      if(!sessions.has(bot.id)&&(['connecting','working','waiting'].includes(bot.status)||bot.runs.some(run=>['queued','working','waiting'].includes(run.status))))await interruptBot(bot.id);
      await claimSchedules(bot.id,startedAt,true);
    }
    wakeBotScheduler();
  })().catch(error=>{scheduler.error='Scheduler initialization failed: '+error.message;});
  return scheduler.ready;
}
export async function stopBotScheduler(){
  scheduler.stopping=true;clearTimeout(scheduler.timer);closeBotTools();
  for(const entry of sessions.values()){
    const session=await entry.catch(()=>null);if(!session)continue;
    session.finishRun?.('interrupted','NuZ runtime stopped.');session.deleted=true;session.botTools?.close();
    const child=session.child;
    if(child&&child.exitCode===null&&child.signalCode===null)await new Promise(resolve=>{
      const kill=setTimeout(()=>child.kill('SIGKILL'),2000);
      child.once('exit',()=>{clearTimeout(kill);resolve();});child.stdin.end();child.kill('SIGTERM');
    });
    await session.persistence;
  }
  await scheduler.running;
  for(const bot of await listBots())if(['connecting','working','waiting'].includes(bot.status)||bot.runs.some(run=>['queued','working','waiting'].includes(run.status)))await interruptBot(bot.id);
  sessions.clear();
}
