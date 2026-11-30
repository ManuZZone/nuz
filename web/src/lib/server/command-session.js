import {backendDirectory, pythonExecutable} from './paths.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,rename} from 'node:fs/promises';

import {CHAT_STORAGE,chatIdentity} from './chat-storage.js';
const run=promisify(execFile),backend=backendDirectory;
export class CommandSession{
 constructor(slug,scope,chat){this.slug=slug;this.scope=scope;this.chat=chat;this.chatId=chat.id;this.title=chat.title;this.instance=crypto.randomUUID();this.version=1;this.state={items:[],approvals:[],models:[],status:'idle',error:''};}
 file(){return CHAT_STORAGE+chatIdentity(this.slug,this.chatId)+'.terminal.json';}
 async start(){try{const saved=JSON.parse(await readFile(this.file(),'utf8'));if(saved.cwd!==this.scope.cwd)throw Error('Workspace path changed. Create a new session.');this.terminalPane=saved.pane;this.state.error=saved.error||'';}catch(e){if(e.code!=='ENOENT')throw e;}return this;}
 public(){return {...this.state,chatId:this.chatId,title:this.title,instance:this.instance,version:this.version,cwd:this.scope.cwd,terminalLinked:!!this.terminalPane};}
 changed(){this.version++;}
 async terminal(focus){
  if(this.attaching){await this.attaching;return;}
  this.attaching=(async()=>{
   const {stdout}=await run(pythonExecutable,['-c','import sys,json\nfrom chat_terminal import open_command\nprint(json.dumps(open_command(*sys.argv[1:])))',this.slug,this.chat.harnessConfig.command,this.terminalPane||'',this.title,focus?'1':'0'],{cwd:backend,timeout:30000,maxBuffer:100000});
   const result=JSON.parse(stdout);this.terminalPane=result.pane_id;this.state.error=result.error||'';
   const temp=this.file()+'.tmp';await writeFile(temp,JSON.stringify({cwd:this.scope.cwd,pane:this.terminalPane,error:this.state.error}),{mode:0o600});await rename(temp,this.file());this.changed();
  })();try{await this.attaching;}finally{this.attaching=null;}
 }
 async send(){throw Error('This harness uses the terminal.');}
 async stop(){throw Error('Use the terminal to interrupt this harness.');}
 respond(){throw Error('This harness handles requests in its terminal.');}
}
export const commandAdapter={id:'command',label:'Terminal harness',terminalManager:'pty',capabilities:{chat:false,terminal:true,attachments:false,models:false,effort:false,approvals:false},create:async(slug,scope,chat)=>new CommandSession(slug,scope,chat),adopt:s=>Object.setPrototypeOf(s,CommandSession.prototype),terminal:(s,focus)=>s.terminal(focus),requests:()=>[]};
