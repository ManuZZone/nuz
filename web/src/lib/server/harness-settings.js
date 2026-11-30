import {runtimeDirectory, runtimePath, directoryPath} from './paths.js';
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';

export const HARNESS_FILE=runtimePath('harness-settings.json');
const LEGACY_CODEX={id:'codex',name:'Codex',kind:'codex',command:'codex',executable:'codex',profile:'',builtin:true};
export const PI_BUILTIN={id:'pi',name:'Agent',kind:'pi',command:'sdk',executable:'pi',builtin:true};
const availableHarnesses=[PI_BUILTIN];
const settingsVersion=1;
async function storedSettings(){
 try{return JSON.parse(await readFile(HARNESS_FILE,'utf8'));}
 catch(error){if(error.code==='ENOENT')return {harnesses:[]};throw error;}
}
export function harnessExecutable(kind,executable){
 const roots=basename(runtimeDirectory)==='development'?[runtimeDirectory,dirname(runtimeDirectory)]:[runtimeDirectory];
 return !executable||roots.some(root=>executable===join(root,'agents','node_modules','.bin',kind))?kind:executable;
}
function validateHarness(builtin,input){
 const configured=input.executable??builtin.executable;
 if(typeof configured!=='string'||!configured.trim()||/[\0\r\n]/.test(configured)||configured.length>500)throw Error('Enter a valid harness executable.');
 const executable=harnessExecutable(builtin.kind,configured);
 const args=input.args??[];
 if(!Array.isArray(args)||args.some(arg=>typeof arg!=='string'||!arg.trim()||/[\0\r\n]/.test(arg)))throw Error('Enter valid launch arguments.');
 if(builtin.kind==='pi'){
  if(args.some(arg=>/^(?:--(?:mode|session|session-id|no-session|fork|resume|continue|print)(?:=|$)|-[crp]$|--$)/.test(arg)))throw Error('NuZ manages the agent runtime and session. Remove those options.');
  return {...builtin,executable,command:'sdk',args};
 }
 if(args.some(arg=>/^(?:--listen(?:=|$)|--stdio$|--ws-|--$)/.test(arg)))throw Error('NuZ manages the Codex app-server connection. Remove transport options.');
 return {...builtin,executable,args,profile:input.profile??builtin.profile,permissions:input.permissions==='full'?'full':builtin.permissions};
}
export function validateSettings(value){
 if(!value||!Array.isArray(value.harnesses))throw Error('Invalid harness settings.');
 const harnesses=availableHarnesses.map(builtin=>validateHarness(builtin,value.harnesses.find(h=>h.id===builtin.id)||{}));
 for(const input of value.harnesses.filter(h=>typeof h.id==='string'&&h.id.startsWith('profile-'))){
  const builtin=availableHarnesses.find(h=>h.kind===input.kind);
  if(!builtin||harnesses.some(h=>h.id===input.id))throw Error('Invalid harness profile.');
  if(typeof input.name!=='string'||!input.name.trim())throw Error('Enter a name for each harness.');
  harnesses.push({...validateHarness(builtin,input),id:input.id,name:input.name,builtin:false});
 }
 const defaultId=value.defaultId??availableHarnesses[0].id;
 if(!harnesses.some(h=>h.id===defaultId))throw Error('Choose an available default harness.');
 return {defaultId,harnesses};
}
export async function readHarnessSettings(){
 const stored=await storedSettings();
 const requested=stored.defaultProfileId??stored.defaultId;
 const harnesses=(stored.harnesses||[]).filter(item=>item.id==='pi'||item.kind==='pi');
 const defaultId=requested==='pi'||harnesses.some(item=>item.id===requested)?requested:'pi';
 return validateSettings({...stored,harnesses,defaultId});
}
export async function saveHarnessSettings(value){
 const settings=validateSettings(value),previous=await storedSettings();
 const selected=settings.harnesses.find(h=>h.id===settings.defaultId);
 const stored={...settings,defaultId:selected.kind,defaultProfileId:selected.builtin?undefined:selected.id,version:settingsVersion,legacyCodex:historicalCodex(previous),harnesses:[...settings.harnesses,...previous.harnesses.filter(h=>!settings.harnesses.some(current=>current.id===h.id))]};
 await mkdir(directoryPath(runtimeDirectory),{recursive:true,mode:0o700});
 const temp=HARNESS_FILE+'.'+crypto.randomUUID()+'.tmp';
 await writeFile(temp,JSON.stringify(stored,null,2),{mode:0o600});await rename(temp,HARNESS_FILE);
 return settings;
}
export async function selectedHarness({piOnly=false}={}){
 const settings=await readHarnessSettings();
 return settings.harnesses.find(h=>h.id===(piOnly?'pi':settings.defaultId));
}
function historicalCodex(stored){
 return stored.legacyCodex??{...LEGACY_CODEX,...stored.harnesses.find(h=>h.id==='codex')};
}
export async function legacyCodexHarness(){
 return historicalCodex(await storedSettings());
}
