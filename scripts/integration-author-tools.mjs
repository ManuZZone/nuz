import {Type} from 'typebox';
import {readFile,realpath,readdir,open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve,relative,isAbsolute,sep} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const execute=promisify(execFile);
const text=value=>({content:[{type:'text',text:typeof value==='string'?value:JSON.stringify(value)}],details:{}});
const protectedPath=path=>path.split(/[\\/]/).some(part=>part==='.git'||part==='.env'||part.startsWith('.env.')||/\.(pem|key|p12|pfx)$/i.test(part));
export default function(pi){
 const draftPath=process.env.NUZ_INTEGRATION_DRAFT;
 const tools=['inspect_repository','propose_integration'];
 pi.on('session_start',()=>pi.setActiveTools(tools));
 pi.on('tool_call',event=>{if(!tools.includes(event.toolName))return {block:true,reason:'Integration authoring allows only repository inspection and proposals.'};});
 pi.on('user_bash',()=>({result:{output:'Shell execution is unavailable in integration authoring.',exitCode:1,cancelled:false,truncated:false}}));
 pi.registerTool({
  name:'inspect_repository',label:'Inspect repository',
  description:'Read-only inspection of a selected repository. list/read access local files; status/files/history execute fixed Git queries without shell, hooks, external diffs or filesystem monitoring. No arbitrary command execution. Environment files, private keys and Git internals are excluded. Report problems to the user, never repair them.',
  parameters:Type.Object({repository:Type.String({description:'Exact selected repository path'}),operation:Type.Union(['list','read','status','files','history'].map(v=>Type.Literal(v))),path:Type.Optional(Type.String({description:'Relative file or directory for list/read'})),offset:Type.Optional(Type.Integer({minimum:1}))}),
  async execute(_id,params,signal){
   const draft=JSON.parse(await readFile(draftPath,'utf8'));
   const roots=draft.context.repositories.map(r=>r.path);
   if(!roots.includes(params.repository))throw Error('Choose one of the selected repository paths.');
   const root=await realpath(params.repository);
   if(root!==params.repository)throw Error('Repository location changed. Start a new conversation.');
   if(['status','files','history'].includes(params.operation)){
    const commands={status:['status','--porcelain=v1','--branch','--untracked-files=no'],files:['ls-files'],history:['log','-10','--format=%h %s','--no-decorate']};
    const {stdout}=await execute('/usr/bin/git',['--no-pager','--no-optional-locks','-c','core.fsmonitor=false','-c','core.hooksPath=/dev/null','-c','core.untrackedCache=false','-C',root,...commands[params.operation]],{env:{PATH:'/usr/bin:/bin',HOME:process.env.HOME,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1'},signal,timeout:20000,maxBuffer:1048576});
    return text(stdout);
   }
   const requested=params.path||'.';
   if(isAbsolute(requested)||protectedPath(requested))throw Error('Use a relative, non-secret repository path.');
   const path=await realpath(resolve(root,requested)),rel=relative(root,path);
   if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)||protectedPath(rel))throw Error('Path is outside the selected repository or protected.');
   if(params.operation==='list')return text((await readdir(path,{withFileTypes:true})).filter(e=>!protectedPath(e.name)).map(e=>({name:e.name,type:e.isSymbolicLink()?'symlink':e.isDirectory()?'directory':'file'})));
   const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
   try{
    if(!(await file.stat()).isFile())throw Error('Choose a regular file.');
    const data=Buffer.alloc(50000),{bytesRead}=await file.read(data,0,data.length,0);
    if(data.subarray(0,bytesRead).includes(0))throw Error('Binary files are not supported.');
    const lines=data.subarray(0,bytesRead).toString('utf8').split('\n'),start=(params.offset||1)-1;
    return text({path:rel,offset:start+1,content:lines.slice(start,start+300).join('\n'),truncated:bytesRead===data.length||lines.length>start+300});
   }finally{await file.close();}
  }
 });
 pi.registerTool({
  name:'propose_integration',label:'Propose integration',
  description:'Publish a complete proposed integration for host validation and explicit user approval. Does not save settings or modify repositories. Continue replying in normal prose.',
  parameters:Type.Object({summary:Type.String(),questions:Type.Array(Type.String()),unsupported:Type.Array(Type.String()),definition:Type.Union([Type.Record(Type.String(),Type.Unknown()),Type.Null()])}),
  async execute(_id,proposal){return {content:[{type:'text',text:'Proposal submitted for host validation. Not saved or executed.'}],details:{proposal}};}
 });
}
