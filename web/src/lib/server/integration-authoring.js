import {execFile} from 'node:child_process';
import {startAgentProcess} from './pi/sdk-process.js';
import {backendDirectory, pythonExecutable, runtimePath, resourcePath} from './paths.js';
import {selectedHarness} from './harness-settings.js';
import {restrictedPiProvider} from './pi-provider.js';

export function backendAction(payload) {
  return new Promise((resolve, reject) => {
    const child = execFile(pythonExecutable, ['-m', 'integration_authoring'], {cwd: backendDirectory, timeout: 20000, maxBuffer: 524288}, (error, stdout) => {
      if (error) return reject(Error('Integration operation failed. No workspace was started.'));
      try {const value = JSON.parse(stdout); if (value.error && !value.id) throw Error(value.error); resolve(value);}
      catch (error) {reject(error);}
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload));
  });
}
const textOf=message=>(message?.content||[]).filter(part=>part.type==='text').map(part=>part.text).join('\n');
export const authorArgs = id => ['--session',runtimePath('integration-drafts',id,'conversation.jsonl'),'--no-extensions','--no-mcp','--no-skills','--no-prompt-templates','--no-context-files','--no-themes','--no-approve','--extension',resourcePath('scripts','integration-author-tools.mjs'),'--tools','inspect_repository,propose_integration','--system-prompt',resourcePath('skills','nuz-integration-author','SKILL.md')];

export function createIntegrationAuthor({backend=backendAction,harness=selectedHarness,execute=startAgentProcess,jobs=new Map(),sessions=new Map()}={}) {
  const children=new Set();
  let closing=false;
  function receive(job,event){
    if(event.type==='agent_start'){job.activity='Thinking';job.error='';}
    if(event.type==='message_start'&&event.message?.role==='assistant'){
      job.assistant={id:crypto.randomUUID(),role:'assistant',text:''};job.messages.push(job.assistant);
    }
    if(event.type==='message_update'){
      const update=event.assistantMessageEvent;
      if(update?.type==='text_delta'&&job.assistant){job.assistant.text+=update.delta;job.activity='Replying';}
      if(update?.type==='thinking_delta')job.activity='Thinking';
    }
    if(event.type==='message_end'&&event.message?.role==='assistant'){
      if(job.assistant)job.assistant.text=textOf(event.message);
      if(event.message.errorMessage)job.error=event.message.errorMessage;
      job.assistant=null;
    }
    if(event.type==='tool_execution_start'){
      job.messages.push({id:crypto.randomUUID(),callId:event.toolCallId,role:'tool',text:event.toolName==='inspect_repository'?`${event.args.operation} · ${event.args.repository}${event.args.path?' / '+event.args.path:''}`:'Updating integration proposal',status:'running'});
      job.activity=event.toolName==='inspect_repository'?'Inspecting repositories':'Preparing proposal';
    }
    if(event.type==='tool_execution_end'){
      const item=job.messages.findLast(item=>item.callId===event.toolCallId);
      if(item){item.status=event.isError?'failed':'completed';if(event.isError)item.output=textOf(event.result);}
      if(event.toolName==='propose_integration'&&!event.isError)job.proposal=event.result?.details?.proposal;
      job.activity='Thinking';
    }
    if(event.type==='auto_retry_start')job.activity='Retrying provider connection';
    if(event.type==='auto_retry_end')job.error=event.success?'':event.finalError||'The provider could not complete the reply.';
    if(event.type==='compaction_start')job.activity='Summarizing conversation';
  }
  function finish(job,error=''){
    if(job.finishing)return job.completion;
    job.finishing=true;
    void (async()=>{
      const messages=job.messages.filter(item=>item.role!=='assistant'||item.text);
      for(const item of messages)if(item.status==='running')item.status='interrupted';
      try{
        if(!job.runId)return;
        const failure=job.cancelled?'Reply stopped. Nothing was saved.':error||job.error;
        if(failure)await backend({action:'fail',id:job.id,run_id:job.runId,messages,error:failure});
        else await backend({action:job.proposal?'propose':'reply',id:job.id,run_id:job.runId,proposal:job.proposal,messages});
      }catch(failure){
        if(job.runId)await backend({action:'fail',id:job.id,run_id:job.runId,messages,error:failure.message}).catch(()=>{});
      }finally{if(jobs.get(job.id)===job)jobs.delete(job.id);job.resolve();}
    })();
    return job.completion;
  }
  function breakSession(session,error){session.error=error.message;session.child.kill('SIGTERM');}
  function rpc(session,type,extra={}){
    const actions={get_state:'state',prompt:'prompt',clear_queue:'clear-queue',abort:'abort'};
    if(session.closed)throw Error('Integration agent disconnected. Retry to resume this conversation.');
    return session.transport.request(actions[type],extra);
  }
  async function openSession(id){
    const existing=sessions.get(id);if(existing)return existing;
    const entry=(async()=>{
      await harness({piOnly:true});
      const provider=await restrictedPiProvider();
      let session;
      const transport=execute({cwd:runtimePath('integration-drafts',id),args:[...authorArgs(id),...provider.args],env:{...Object.fromEntries(Object.entries(process.env).filter(([key])=>key!=='WORKSPACE_RUNTIME_TOKEN')),NUZ_INTEGRATION_DRAFT:runtimePath('integration-drafts',id,'draft.json')},onEvent:event=>{
        const job=jobs.get(id);
        if(job?.session===session&&!job.finishing){
          receive(job,event);
          if(event.type==='session_error')void finish(job,event.message);
          else if(event.type==='agent_settled')void finish(job);
        }
      }});
      const child=transport.child;children.add(child);
      session={child,transport,closed:false,error:''};
      session.completion=new Promise(resolve=>session.resolve=resolve);
      child.on('error',error=>breakSession(session,error));
      child.once('close',()=>{
        children.delete(child);session.closed=true;
        if(sessions.get(id)===entry)sessions.delete(id);
        const job=jobs.get(id);
        if(job?.session===session)void finish(job,session.error||'The agent stopped before completing its reply.');
        session.resolve();
      });
      try{await transport.ready;return session;}
      catch(error){breakSession(session,error);throw error;}
    })();
    sessions.set(id,entry);
    entry.catch(()=>{if(sessions.get(id)===entry)sessions.delete(id);});
    return entry;
  }
  function publicRecord(record){
    const job=jobs.get(record.id);
    if(record.status!=='running'||!job||job.runId!==record.run_id)return record;
    return {...record,messages:[...record.messages,...job.messages],activity:job.activity};
  }
  async function cancel(job){
    job.cancelled=true;
    if(job.session&&job.prompt){
      try{
        await job.prompt;
        if(!job.finishing){await rpc(job.session,'clear_queue');await rpc(job.session,'abort');await finish(job);}
      }catch(error){breakSession(job.session,error);}
    }
    await job.completion;
  }
  async function perform(payload){
    if(closing)throw Error('The integration runtime is shutting down. Reopen NuZ to continue.');
    if(!['inspect','generate','read','cancel','approve'].includes(payload?.action))throw Error('Unknown integration action.');
    const id=payload.id;
    if(payload.action==='generate'){
      if(jobs.has(id))throw Error('The agent is already replying.');
      const job={id,session:null,cancelled:false,messages:[],activity:'Starting agent',error:''};
      job.completion=new Promise(resolve=>job.resolve=resolve);jobs.set(id,job);
      try{
        const context=await backend({...payload,action:'generate'});job.runId=context.run_id;
        if(!job.cancelled)job.session=await openSession(id);
        if(job.cancelled){await finish(job);return backend({action:'read',id});}
        job.prompt=rpc(job.session,'prompt',{message:JSON.stringify(context)});
        const result=await job.prompt;
        if(result.disposition==='handled')await finish(job);
        return publicRecord(await backend({action:'read',id}));
      }catch(error){
        if(job.session)breakSession(job.session,error);
        await finish(job,error.message);
        if(job.runId)return backend({action:'read',id});
        throw error;
      }
    }
    if(payload.action==='cancel'){
      const job=jobs.get(id);if(job)await cancel(job);
      const record=await backend({action:'read',id});
      return record.status==='running'?backend({action:'fail',id,run_id:record.run_id,error:'Reply stopped. Nothing was saved.'}):record;
    }
    const result=await backend(payload);
    if(payload.action==='read'&&result.status==='running'&&!jobs.has(id))return backend({action:'fail',id,run_id:result.run_id,error:'The agent was interrupted by a runtime restart. Retry to continue the conversation.'});
    return publicRecord(result);
  }
  return {
    action:perform,
    async close(){
      closing=true;
      await Promise.allSettled([...jobs.values()].map(cancel));
      const active=await Promise.all([...sessions.values()].map(entry=>entry.catch(()=>null)));
      for(const session of active)if(session&&!session.closed)session.child.stdin.end();
      await Promise.all(active.filter(Boolean).map(session=>session.completion));
    },
    terminate(){closing=true;for(const child of children)child.kill('SIGTERM');},
  };
}
const author=globalThis[Symbol.for('application.integration-author.stream.v1')] ||= createIntegrationAuthor();
process.once('exit',()=>author.terminate?.());
export const integrationAction=async payload=>{
  if(['repositories','branch'].includes(payload?.action)){
    await backendAction(payload);
    return author.action({action:'read',id:payload.id});
  }
  return author.action(payload);
};
