import {projectDirectory, pythonExecutable, runtimePath, directoryPath} from './paths.js';
import {prepareAgentRecord,recordAgentProcess} from './workspace-owner.js';
import {registerWorkspaceOwner} from './workspace-owner.js';
import {updateActivity} from './agent-activity.js';
import {harnessExecutable} from './harness-settings.js';
import {chatIdentity,attachmentInput} from './chat-storage.js';
import {spawn, execFile} from 'node:child_process';
import {promisify} from 'node:util';
import WebSocket from 'ws';
import {readFile, mkdir, writeFile, rename} from 'node:fs/promises';
import {homedir} from 'node:os';

import {parse, stringify} from 'smol-toml';

const project=directoryPath(projectDirectory);
const storage=runtimePath('chat');
const run=promisify(execFile);
const profileName='';

export async function workspaceScope(slug){
  if(typeof slug!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,80}$/.test(slug)||slug==='dashboard-agent')throw Error('Invalid workspace.');
  const script=`import json,sys\nfrom terminal import workspace\nfrom config import worktree_git_directories\nfrom workspace_operator import context\np=workspace(sys.argv[1])\nrepos={d.name:d.name for d in p.iterdir() if d.is_dir() and (d/'.git').exists()}\nprint(json.dumps({'cwd':str(p),'gitDirs':[str(d) for d in worktree_git_directories(p,repos)],'operator':context(sys.argv[1])}))`;
  const {stdout}=await run(pythonExecutable,['-c',script,slug],{cwd:project+'backend',timeout:10000,maxBuffer:100000});
  await registerWorkspaceOwner(slug);
  return JSON.parse(stdout);
}
export async function profileConfig(harness={}){
  const home=process.env.CODEX_HOME||homedir()+'/.codex';
  const name=harness.profile===undefined?profileName:harness.profile;
  let config;
  if(name){
    try{config=parse(await readFile(home+'/'+name+'.config.toml','utf8'));}
    catch(error){if(error.code!=='ENOENT')throw error;const root=parse(await readFile(home+'/config.toml','utf8'));if(!root.profiles?.[name])throw Error('Codex profile not found: '+name);config={...root,...root.profiles[name]};}
  }else{
    try{config=parse(await readFile(home+'/config.toml','utf8'));}catch(error){if(error.code!=='ENOENT')throw error;config={};}
  }
  const selected={};
  for(const key of ['model','model_provider','model_reasoning_effort','model_providers','model_context_window','model_auto_compact_token_limit'])if(config[key]!==undefined)selected[key]=config[key];
  return selected;
}
export function overrides(config,prefix=''){
  return Object.entries(config).flatMap(([key,value])=>{
    const path=prefix+key;
    if(value && typeof value==='object'&&!Array.isArray(value))return overrides(value,path+'.');
    return ['-c',path+'='+stringify({value}).trim().replace(/^value\s*=\s*/, '')];
  });
}
export class ChatSession {
  constructor(slug,scope,config,chatId='default',title='Chat 1',harness={}){this.harness=harness;this.chatId=chatId;this.title=title;this.instance=crypto.randomUUID();this.slug=slug;this.scope=scope;this.config=config;this.state={threadId:null,items:[],approvals:[],models:[],model:config.model||'',effort:config.model_reasoning_effort||'low',status:'connecting',error:'',diff:''};this.pending=new Map();this.seq=0;this.saveChain=Promise.resolve();this.version=0;}
  file(){return storage+'/'+chatIdentity(this.slug,this.chatId)+'.json';}
  public(){return {...this.state,chatId:this.chatId,title:this.title,terminalLinked:!!this.terminalPane,terminalError:this.terminalError||'',profile:this.harness?.profile??profileName,cwd:this.scope.cwd,version:this.version,instance:this.instance};}
  changed(){if(this.deleted)return;this.version++;this.scheduleOutbox?.();clearTimeout(this.saveTimer);this.saveTimer=setTimeout(()=>this.persist(),150);}
  persist(){if(this.deleted)return this.saveChain;const data=JSON.stringify({...this.state,approvals:[],models:[],cwd:this.scope.cwd});this.saveChain=this.saveChain.then(async()=>{await mkdir(storage,{recursive:true,mode:0o700});await writeFile(this.file()+'.tmp',data,{mode:0o600});await rename(this.file()+'.tmp',this.file());}).catch(()=>{this.state.error='Could not persist chat history.';});return this.saveChain;}
  write(message){if(!this.child||this.child.exitCode!==null)throw Error('Codex disconnected. Reconnect to continue.');if(this.socket?.readyState!==WebSocket.OPEN)throw Error('Codex connection is not ready.');this.socket.send(JSON.stringify(message));}
  rpc(method,params){return new Promise((resolve,reject)=>{const id=++this.seq;const timer=setTimeout(()=>{this.pending.delete(id);reject(Error(method+' timed out.'));},60000);this.pending.set(id,{resolve,reject,timer});try{this.write({id,method,params});}catch(e){clearTimeout(timer);this.pending.delete(id);reject(e);}});}
  async start(){
    try{const saved=JSON.parse(await readFile(this.file(),'utf8'));if(saved.cwd===this.scope.cwd)this.state={...this.state,threadId:saved.threadId,items:saved.items||[],model:saved.model||this.state.model,effort:saved.effort||this.state.effort,diff:saved.diff||''};}catch(e){if(e.code!=='ENOENT' && !(e instanceof SyntaxError))throw e;}
    this.socketDir='/tmp/chat-'+process.getuid();await mkdir(this.socketDir,{recursive:true,mode:0o700});
    this.socketPath=this.socketDir+'/'+this.instance+'.sock';
    await prepareAgentRecord(this);
    this.child=spawn(harnessExecutable('codex',this.harness?.executable),['app-server','--listen','unix://'+this.socketPath,...overrides(this.config),...(this.harness?.argsEnabled===false?[]:this.harness?.args||[]),'-c','approval_policy='+JSON.stringify(this.harness?.permissions==='workspace'?'on-request':'never'),'-c','sandbox_mode='+JSON.stringify(this.harness?.permissions==='workspace'?'workspace-write':'danger-full-access')],{cwd:this.scope.cwd,detached:!!this.agentRecord,stdio:['pipe','pipe','pipe']});
    this.child.stderr.on('data',()=>{}); // Never expose config/auth diagnostics to the browser.
    this.child.stdin.on('error',()=>{});
    this.child.on('error',()=>this.disconnected());this.child.on('exit',()=>this.disconnected());
    this.child.stdout.resume();
    await new Promise((resolve,reject)=>{
      this.child.once('spawn',resolve);
      this.child.once('error',()=>reject(Error('Could not launch Codex. Check the executable in Harness.')));
    });
    await recordAgentProcess(this);
    for(let attempt=0;attempt<100;attempt++){
      try{this.socket=await new Promise((resolve,reject)=>{const ws=new WebSocket('ws+unix://'+this.socketPath+':/');ws.once('open',()=>resolve(ws));ws.once('error',reject);});break;}
      catch{if(this.child.exitCode!==null||this.child.signalCode)throw Error('Codex app-server could not start. Check its launch arguments in Harness.');await new Promise(r=>setTimeout(r,100));}
    }
    if(!this.socket)throw Error('Codex socket was not ready.');
    this.socket.on('message',line=>{try{this.receive(JSON.parse(line.toString()));}catch{}});
    this.socket.on('close',()=>this.disconnected());
    await this.rpc('initialize',{clientInfo:{name:'workspace',title:'Workspace',version:'1.0.0'},capabilities:{experimentalApi:true}});
    this.write({method:'initialized',params:{}});
    const response=await this.rpc('model/list',{limit:100});this.state.models=response.data||[];
    const params={cwd:this.scope.cwd,approvalPolicy:this.harness?.permissions==='workspace'?'on-request':'never',approvalsReviewer:'user',sandbox:this.harness?.permissions==='workspace'?'workspace-write':'danger-full-access'};
    let thread,resumed=false;
    if(this.state.threadId){
      try{thread=await this.rpc('thread/resume',{...params,threadId:this.state.threadId,model:this.state.model||null});resumed=true;}
      catch(error){if(this.state.items.length||!/no rollout found|thread not found/i.test(error.message))throw error;}
    }
    // Let app-server resolve the initial model and effort, including CLI overrides.
    thread??=await this.rpc('thread/start',params);
    this.modelProvider=thread.modelProvider;
    this.state.model=thread.model||this.state.model||this.state.models.find(m=>m.isDefault)?.model||this.state.models[0]?.model||'';
    const model=this.state.models.find(m=>m.model===this.state.model||m.id===this.state.model);
    if(!resumed)this.state.effort=thread.reasoningEffort??model?.defaultReasoningEffort??this.state.effort;
    if(this.state.model&&!model)this.state.models.unshift({id:this.state.model,model:this.state.model});
    this.state.threadId=thread.thread.id;this.state.status='idle';this.state.error='';this.changed();return this;
  }
  disconnected(){this.state.status='disconnected';this.state.error='Codex disconnected. Your conversation is saved; reconnect to resume.';this.state.approvals=[];for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(Error('Codex disconnected.'));}this.pending.clear();this.changed();}
  item(id,type='agentMessage'){let item=this.state.items.find(i=>i.id===id);if(!item){item={id,type,text:'',status:'inProgress'};this.state.items.push(item);}return item;}
  receive(message){
    updateActivity(this.state,message,'codex');
    if(message.id!==undefined&&!message.method){const p=this.pending.get(message.id);if(p){clearTimeout(p.timer);this.pending.delete(message.id);message.error?p.reject(Error(message.error.message)):p.resolve(message.result);}return;}
    const p=message.params||{},method=message.method;
    if(message.id!==undefined){
      if(['item/commandExecution/requestApproval','item/fileChange/requestApproval','item/tool/requestUserInput'].includes(method)){
        this.state.approvals.push({id:message.id,method,...p});this.state.status='approval';
      }else this.write({id:message.id,error:{code:-32601,message:'This request is not supported by Workspace. No action was approved.'}});
    }else if(method==='turn/started'){this.turnId=p.turn.id;this.state.status='running';}
    else if(method==='turn/completed'){this.turnId=null;this.state.status=p.turn.status==='failed'?'error':'idle';this.state.error=p.turn.error?.message||'';this.state.approvals=[];}
    else if(method==='item/started'||method==='item/completed'){
      const item=p.item;if(item?.type==='userMessage'){
        const text=item.content?.filter(c=>c.type==='text').map(c=>c.text).join('\n')||'';
        const local=[...this.state.items].reverse().find(i=>i.type==='userMessage'&&i.status==='submitted');
        if(local)Object.assign(local,item,{text:local.text});else{const existing=this.state.items.find(i=>i.id===item.id);Object.assign(this.item(item.id,'userMessage'),item,{text:existing?.attachments?.length?existing.text:text});}
      }
      else if(item){Object.assign(this.item(item.id,item.type),item);if(method==='item/completed')this.item(item.id).status='completed';}
    }else if(method==='item/agentMessage/delta'){this.item(p.itemId).text+=p.delta;}
    else if(method==='item/commandExecution/outputDelta'){const item=this.item(p.itemId,'commandExecution');item.aggregatedOutput=((item.aggregatedOutput||'')+p.delta).slice(-100000);}
    else if(method==='turn/diff/updated'){this.state.diff=p.diff;}
    else if(method==='error'){this.state.error=p.error?.message||'Codex reported an error.';}
    else if(method==='serverRequest/resolved'){this.state.approvals=this.state.approvals.filter(a=>a.id!==p.requestId);}
    this.changed();
  }
  async send(text,model,effort,attachmentIds=[]){
    if(this.busy||this.turnId||['running','approval'].includes(this.state.status))throw Error('Wait for the current turn or stop it first.');
    if(typeof text!=='string'||(!text.trim()&&!attachmentIds.length)||text.length>50000)throw Error('Enter a message of up to 50,000 characters.');
    const known=this.state.models.find(m=>m.model===model||m.id===model);
    if(model!==this.config.model&&!known)throw Error('Model is not available in this profile.');
    const allowed=known?.supportedReasoningEfforts?.map(e=>e.reasoningEffort)||['none','minimal','low','medium','high','xhigh'];
    if(!allowed.includes(effort))throw Error('Reasoning effort is not supported.');
    this.busy=true;let uploaded;try{uploaded=attachmentIds.length?await attachmentInput(this.slug,this.chatId||'default',attachmentIds):{input:[],attachments:[]};}catch(error){this.busy=false;throw error;}this.state.error='';this.state.model=model;this.state.effort=effort;this.state.status='running';this.state.activity='working';
    const item={id:crypto.randomUUID(),type:'userMessage',text:text.trim(),attachments:uploaded.attachments,status:'submitted'};this.state.items.push(item);this.changed();
    try{const result=await this.rpc('turn/start',{threadId:this.state.threadId,input:[...(text.trim()?[{type:'text',text:text.trim()}]:[]),...uploaded.input],model,effort,cwd:this.scope.cwd,approvalPolicy:this.harness?.permissions==='workspace'?'on-request':'never',approvalsReviewer:'user',sandboxPolicy:this.harness?.permissions==='workspace'?{type:'workspaceWrite',writableRoots:[this.scope.cwd,...this.scope.gitDirs],networkAccess:false}:{type:'dangerFullAccess'}});if(result.turn.status==='inProgress')this.turnId=result.turn.id;}
    catch(error){item.status='failed';this.state.status='error';this.state.error=error.message;throw error;}
    finally{this.busy=false;this.changed();}
  }
  async stop(){if(this.turnId)await this.rpc('turn/interrupt',{threadId:this.state.threadId,turnId:this.turnId});}
  respond(id,decision,answers){
    const approval=this.state.approvals.find(a=>a.id===id);if(!approval)throw Error('Approval expired.');
    let result;
    if(approval.method==='item/tool/requestUserInput'){
      result={answers:{}};for(const q of approval.questions||[]){const text=answers?.[q.id];if(typeof text!=='string'||text.length>12000)throw Error('Answer all questions.');result.answers[q.id]={answers:[text]};}
    }else{if(!['accept','decline','cancel'].includes(decision))throw Error('Invalid decision.');result={decision};}
    this.write({id,result});this.state.approvals=this.state.approvals.filter(a=>a.id!==id);this.state.status=this.state.approvals.length?'approval':'running';this.changed();
  }
}
export async function attachTerminal(session,focus=true){
  if(session.attaching){await session.attaching;if(!focus)return;}
  session.attaching=(async()=>{
    const attached=await run(pythonExecutable,['-c','import sys,json\nfrom chat_terminal import open_chat\nprint(json.dumps(open_chat(*sys.argv[1:])))',session.slug,session.socketPath,session.state.threadId,session.terminalPane||'',session.title,focus?'1':'0',session.harness?.executable||'codex'],{cwd:project+'backend',timeout:30000,maxBuffer:100000});
    session.terminalPane=JSON.parse(attached.stdout).pane_id;session.terminalError='';session.changed();
  })();try{await session.attaching;}finally{session.attaching=null;}
}
// Compatibility for existing integrations; new clients use /settings/session.
export async function chatAction(payload){return (await import('./agent-sessions.js')).sessionAction(payload);}
