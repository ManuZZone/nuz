import {backendDirectory, pythonExecutable, runtimePath} from './paths.js';
import {cleaningWorkspaces,withWorkspaceOperation} from './workspace-cleanup.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,mkdir} from 'node:fs/promises';

import {diagnoseHealth} from './workspace-operator.js';
import {closePiTerminal} from './pi-terminal.js';
/** Workspace sessions own their harness; chat and terminal are views of this object. */
import {legacyCodexHarness} from './harness-settings.js';
import {prepareAgentPrompt} from './agent-tool-settings.js';
import {piAdapter} from './pi-session.js';
import {commandAdapter} from './command-session.js';
import {ChatSession, profileConfig, workspaceScope, attachTerminal} from './codex-chat.js';
import {chatIdentity, chatList, requireChat, createChat, deleteChat, CHAT_STORAGE} from './chat-storage.js';

export function codexRequests(approvals = []) {
  return approvals.map(a => ({
    id: a.id,
    kind: a.method === 'item/tool/requestUserInput' ? 'input' : 'approval',
    title: a.method === 'item/tool/requestUserInput' ? 'Input required' : 'Approval required',
    reason: a.reason || '',
    details: a.command || (a.changes || a.grantRoot ? JSON.stringify(a.changes || a.grantRoot, null, 2) : ''),
    questions: a.questions || [],
    choices: a.method === 'item/tool/requestUserInput' ? [] : ['decline', 'accept'],
  }));
}

const codex = {
  id: 'codex', label: 'Codex', profile: '', terminalManager: 'pty',
  capabilities: {chat: true, terminal: true, attachments: true, models: true, effort: true, approvals: true},
  async create(slug, scope, chat) {
    const harness=chat.harnessConfig||await legacyCodexHarness();
    return new ChatSession(slug, scope, await profileConfig(harness), chat.id, chat.title, harness);
  },
  adopt(session) { Object.setPrototypeOf(session, ChatSession.prototype); },
  async terminal(session, focus) { await attachTerminal(session, focus); },
  requests(session) { return codexRequests(session.state.approvals); },
};

export function createSessionService({
  adapters = new Map([['codex', codex],['command',commandAdapter],['pi',piAdapter]]),
  resolveScope = workspaceScope,
  storage = {chatIdentity, chatList, requireChat, createChat, deleteChat, CHAT_STORAGE},
  // Preserve existing conversations and live app-servers across the refactor/HMR.
  sessions = globalThis[Symbol.for('application.codex-chat.v2')] ||= new Map(),
} = {}) {
  const deleting=new Set();
  const canUseSession=session=>!session.deleted&&!deleting.has(storage.chatIdentity(session.slug,session.chatId))&&!cleaningWorkspaces.has(session.slug);
  async function sendMessage(session,adapter,capabilities,payload,canSend=()=>true) {
    if (!capabilities.chat) throw Error('This harness uses the terminal.');
    if (session.promptCheckPending) throw Error('A message is already being checked for this chat.');
    session.promptCheckPending=true;
    try {
      const reviewHarness={...session.harness,kind:adapter.id,id:session.harness?.id||adapter.id,modelProvider:session.modelProvider};
      const chatModel=session.state.models?.some(entry=>(entry.model||entry.id)===payload.model)?payload.model:session.state.model;
      const prompt=await prepareAgentPrompt(payload.text,reviewHarness,chatModel);
      if(!canUseSession(session))throw Error('This chat is being deleted.');
      if(!canSend())return null;
      await session.send(prompt.text,payload.model,payload.effort,payload.attachments||[]);
      if(capabilities.terminal&&!session.terminalPane)void adapter.terminal(session,false).catch(error=>{
        session.terminalError=error.message;session.changed();
      });
      return prompt.corrections||[];
    } finally {
      session.promptCheckPending=false;
      session.scheduleOutbox?.();
    }
  }
  function watchOutbox(session,adapter,capabilities) {
    const outbox=session.outbox ||= {waiting:[],sending:null,paused:false,error:'',corrections:[]};
    const available=()=>canUseSession(session);
    const ready=()=>available()&&!outbox.paused&&!outbox.sending&&outbox.waiting.length&&!session.busy&&!session.promptCheckPending&&!session.repairPending&&
      (session.state.status==='idle'||(session.state.status==='error'&&outbox.resumeAfterError));
    const schedule=()=>{
      if(!available()||outbox.scheduled||outbox.sending||!outbox.waiting.length)return;
      if(session.state.status==='error'&&!outbox.paused&&!outbox.resumeAfterError){
        outbox.paused=true;
        outbox.error=session.state.error||'The last reply failed.';
        session.version++;
        return;
      }
      if(!ready())return;
      outbox.scheduled=true;
      setImmediate(()=>{
        outbox.scheduled=false;
        if(!ready())return;
        const message=outbox.waiting.shift();
        outbox.sending=message;
        outbox.corrections=[];
        session.version++;
        const send=()=>sendMessage(session,adapter,capabilities,message,()=>!outbox.paused);
        void (session.scope.global?send():withWorkspaceOperation(session.slug,send)).then(result=>{
          if(result===null)outbox.waiting.unshift(message);
          else{outbox.corrections=result;outbox.resumeAfterError=false;}
        }).catch(error=>{
          outbox.waiting.unshift(message);
          outbox.paused=true;
          outbox.resumeAfterError=false;
          outbox.error=error.message;
        }).finally(()=>{
          outbox.sending=null;
          session.version++;
          schedule();
        });
      });
    };
    session.scheduleOutbox=schedule;
    return outbox;
  }
  async function perform(payload) {
    if (!payload || typeof payload !== 'object') throw Error('Invalid session request.');
    if(cleaningWorkspaces.has(payload.slug))throw Error('Workspace cleanup is in progress.');
    const global=payload.scope==='global';
    if(global){
      if(['repair','terminal','respond'].includes(payload.action)||payload.attachments?.length)throw Error('General chat has no workspace tools, terminal or attachments.');
      payload={...payload,slug:'@global'};
    }
    const scope=global?{global:true,cwd:runtimePath('global-chat')}:await resolveScope(payload.slug);
    if(global)await mkdir(scope.cwd,{recursive:true,mode:0o700});
    if(payload.action==='operator-health'&&(!scope.operator||(payload.chatId||'default')!=='default'))throw Error('Open the default Workspace agent to diagnose this observation.');
    if(cleaningWorkspaces.has(payload.slug))throw Error('Workspace cleanup is in progress.');
    const orderedChats = chats => {
      const system = scope.operator && chats.find(chat => chat.id === 'default');
      return system ? [{...system, title:'Workspace agent', operator:true}, ...chats.filter(chat => chat.id !== 'default')] : chats;
    };
    const listChats = async () => orderedChats(await storage.chatList(payload.slug,scope));
    if (payload.action === 'list') return {chats: await listChats()};
    if (payload.action === 'create') {
      const chat = await storage.createChat(payload.slug,scope);
      return {chat, chats: await listChats()};
    }
    const targetKey=storage.chatIdentity(payload.slug,payload.chatId||'default');
    if(deleting.has(targetKey))throw Error('This chat is being deleted.');
    if (payload.action === 'delete') {
      if(scope.operator && (payload.chatId||'default')==='default')throw Error('The workspace agent belongs to this workspace. Its conversation is retained until workspace removal.');
      if(payload.confirm!==true)throw Error('Confirm chat deletion first.');
      const id=payload.chatId||'default';await storage.requireChat(payload.slug,id,scope);
      deleting.add(targetKey);
      try {
        const entry=sessions.get(targetKey),session=entry?await entry.catch(()=>null):null;
        if(session){
          session.deleted=true;clearTimeout(session.saveTimer);
          await session.attaching?.catch(()=>{});
          session.socket?.close();closePiTerminal(session);
          if(session.child&&session.child.exitCode===null){
            await new Promise((resolve,reject)=>{
              const timer=setTimeout(()=>{session.child.kill('SIGKILL');},2000);
              const limit=setTimeout(()=>reject(Error('Could not stop this chat. Retry deletion.')),5000);
              session.child.once('exit',()=>{clearTimeout(timer);clearTimeout(limit);resolve();});
              session.child.kill();
            });
          }
          await session.saveChain;
        }
        let pane=session?.terminalPane;
        if(!global&&!pane){try{pane=JSON.parse(await readFile(CHAT_STORAGE+targetKey+'.terminal.json','utf8')).pane;}catch(e){if(e.code!=='ENOENT')throw e;}}
        if(!global&&pane)await promisify(execFile)(pythonExecutable,['-c','import sys\nfrom chat_terminal import close_chat_pane\nclose_chat_pane(*sys.argv[1:])',payload.slug,pane],{cwd:backendDirectory,timeout:10000});
        const chats=await storage.deleteChat(payload.slug,id,scope);sessions.delete(targetKey);
        return {deleted:id,chats:orderedChats(chats)};
      }finally{deleting.delete(targetKey);}
    }
    const chatId = payload.chatId || 'default';
    const chat = await storage.requireChat(payload.slug, chatId, scope);
    let adapter = adapters.get(chat.harness || 'codex');
    if (!adapter) throw Error('This conversation’s harness is not installed.');
    if(global&&adapter.id!=='pi')throw Error('This harness does not support general chat without tools.');
    if(cleaningWorkspaces.has(payload.slug))throw Error('Workspace cleanup is in progress.');
    const sessionKey = storage.chatIdentity(payload.slug, chatId);
    let entry = sessions.get(sessionKey), disconnected;
    if ((payload.action === 'reconnect' || payload.action.startsWith('operator-')) && entry) {
      const session = await entry.catch(() => null);
      if (session && session.state.status !== 'disconnected') {
        if(payload.action==='reconnect')throw Error('Session is already connected.');
      }else{
        if(session?.outbox?.sending)throw Error('Wait for the current send to finish before reconnecting.');
        disconnected=session;
        session?.child?.kill();
        sessions.delete(sessionKey); entry = null;
      }
    }
    if (!entry) {
      entry = (async () => {
        const session = await adapter.create(payload.slug, scope, chat);
        try {
          const started=await session.start();
          if(disconnected?.outbox)started.outbox=disconnected.outbox;
          return started;
        } catch (error) { session.child?.kill(); throw error; }
      })();
      sessions.set(sessionKey, entry);
      entry.catch(() => {
        if(sessions.get(sessionKey)!==entry)return;
        if(disconnected?.outbox?.waiting.length)sessions.set(sessionKey,Promise.resolve(disconnected));
        else sessions.delete(sessionKey);
      });
    }
    const session = await entry;
    adapter = adapters.get(session.harness?.kind || chat.harness || 'codex');
    if(cleaningWorkspaces.has(payload.slug)||session.deleted||deleting.has(sessionKey))throw Error('This chat is being deleted.');
    if (session.scope.cwd !== scope.cwd) throw Error('Workspace path changed. Reopen the dashboard.');
    adapter.adopt?.(session); session.chatId = chatId; session.title = chat.title;
    if(payload.action==='skills')return {skills:adapter.skills?await adapter.skills(session):[]};
    const capabilities=global?{...adapter.capabilities,terminal:false,attachments:false,approvals:false}:adapter.capabilities;
    const outbox=capabilities.chat?watchOutbox(session,adapter,capabilities):null;
    if(payload.action.startsWith('operator-')&&payload.action!=='operator-analysis'&&!session.operator)throw Error('The workspace operator requires its default Pi conversation; existing historical conversations are not replaced.');
    let corrections;
    if(payload.action==='operator-prepare'){
      await session.runOperatorTask('Prepare or resume this workspace following its integration instructions. Preserve any user revisions actually present in the conversation; a new conversation may have none. Empty services, checks or missing .nuz scripts are the normal initial state, not missing user configuration. On first preparation, inspect the repositories, create the necessary scripts and configure the complete plan including checks yourself. Checks become immutable only after that first configuration. Inspect the current schema and expected workspace branches first. Configure the required plan if needed, start through nuz_workspace and verify all frozen readiness checks. Diagnose and repair failures without weakening checks. You are the same persistent agent that will handle subsequent chat and repairs. If blocked by missing permissions or shared-resource changes, ask_user rather than assuming approval.'+scope.operator.preparation_prompt,{prepare:true});
    }else if(payload.action==='operator-analysis'){
      if(adapter.id!=='pi')throw Error('Initial instructions require a Pi RPC conversation. Historical conversations are not replaced.');
      await session.send(payload.text+'\nUse this same workspace conversation. If you use exec, finish by running nuz_workspace verify; inspect/logs do not invalidate readiness.',session.state.model,session.state.effort,[]);
    }else if(payload.action==='operator-health'){
      await diagnoseHealth(session,payload.incidentId);
    }else if (payload.action === 'repair') {
      if(!adapter.capabilities.chat)throw Error('Select an agent conversation to diagnose this workspace.');
      if(session.busy||['running','approval'].includes(session.state.status))throw Error('The current agent is busy. Finish or stop its task before requesting a repair.');
      if(session.repairPending)throw Error('A repair request is already being prepared.');
      session.repairPending=true;
      try {
        const {stdout}=await promisify(execFile)(pythonExecutable,['-c','import json,sys\nfrom repair_context import collect\nprint(json.dumps(collect(sys.argv[1], scoped_tools=sys.argv[2]=="true")))',payload.slug,String(!!session.operator)],{cwd:backendDirectory,timeout:20000,maxBuffer:300000});
        if(session.deleted)throw Error('This chat was deleted.');
        await session.send(JSON.parse(stdout),session.state.model,session.state.effort,[]);
        if(capabilities.terminal)await adapter.terminal(session,true).catch(error=>{session.terminalError=error.message;session.changed();});
      }finally{session.repairPending=false;session.scheduleOutbox?.();}
    } else if (payload.action === 'terminal') {
      if (!capabilities.terminal) throw Error('This harness is available in chat only.');
      await adapter.terminal(session, true);
    } else if (payload.action === 'send') {
      if(outbox?.waiting.length||outbox?.sending)throw Error('This chat has queued messages.');
      if(outbox)outbox.corrections=[];
      corrections=await sendMessage(session,adapter,capabilities,payload);
    } else if (payload.action.startsWith('queue-')) {
      if(!outbox)throw Error('This harness uses the terminal.');
      const index=outbox.waiting.findIndex(message=>message.id===payload.id);
      if(payload.action==='queue-add'){
        const {text,model,effort,attachments=[]}=payload;
        if(typeof text!=='string'||text.length>50000||!Array.isArray(attachments)||(!text.trim()&&!attachments.length))throw Error('Enter a message of up to 50,000 characters.');
        outbox.waiting.push({id:crypto.randomUUID(),text,model,effort,attachments});
      }else if(payload.action==='queue-resume'){
        outbox.paused=false;outbox.error='';outbox.resumeAfterError=session.state.status==='error';
      }else if(payload.action==='queue-move'||payload.action==='queue-remove'){
        if(index<0)throw Error('That message is no longer waiting.');
        if(payload.action==='queue-remove')outbox.waiting.splice(index,1);
        else{
          if(payload.direction!==-1&&payload.direction!==1)throw Error('Invalid move direction.');
          const next=index+payload.direction;
          if(next>=0&&next<outbox.waiting.length)[outbox.waiting[index],outbox.waiting[next]]=[outbox.waiting[next],outbox.waiting[index]];
        }
        if(!outbox.waiting.length&&!outbox.sending){outbox.paused=false;outbox.error='';outbox.resumeAfterError=false;}
      }else throw Error('Unknown queue action.');
      session.version++;
    } else if (payload.action === 'stop') {
      if(outbox&&(outbox.waiting.length||outbox.sending)){
        outbox.paused=true;outbox.resumeAfterError=false;session.version++;
      }
      await session.stop();
    } else if (payload.action === 'respond') {
      // A restarted harness may reuse request IDs. Never approve from a stale dialog.
      if (payload.instance !== session.instance) throw Error('This request belongs to a previous session. Refresh and review it again.');
      await session.respond(payload.id, payload.decision, payload.answers);
    } else if (!['read', 'reconnect'].includes(payload.action)) throw Error('Unknown session action.');
    session.scheduleOutbox?.();
    const chats=await listChats();
    return {
      ...session.public(),
      ...(corrections?.length ? {corrections} : {}),
      ...(outbox ? {outbox:{waiting:outbox.waiting.slice(),sending:outbox.sending,paused:outbox.paused,error:outbox.error,corrections:outbox.corrections}} : {}),
      sessionId: sessionKey,
      harness: {id: adapter.id, label: adapter.id==='pi'&&(!session.harness?.id||session.harness.id==='pi')?'Agent':session.harness?.name||chat.harnessConfig?.name||adapter.label, profile: session.harness?.profile??adapter.profile, terminalManager: adapter.terminalManager},
      capabilities: capabilities,
      requests: adapter.requests(session),
      terminal: {available: !!capabilities.terminal, linked: !!session.terminalPane},
      chats,
    };
  };
  return payload=>payload?.scope==='global'?perform(payload):withWorkspaceOperation(payload?.slug,()=>perform(payload));
}
export const sessionAction = createSessionService();
