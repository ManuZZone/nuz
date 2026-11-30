import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createRequire} from 'node:module';
import {openSync,closeSync} from 'node:fs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {readRuntime,inspectRuntime,stopRuntime,ensureRuntime,toolchainPath} from '../desktop/runtime-process.js';

const file=fileURLToPath(import.meta.url);
const project=resolve(dirname(file),'..');
const brand=JSON.parse(await readFile(join(project,'brand.json'),'utf8'));
const data=join(homedir(),'Library/Application Support',brand.dataDirectory,'development');
const statusFile=join(data,'restart-status.json');
const logFile=join(data,'logs/restart.log');
const toolchain=JSON.parse(await readFile(join(data,'toolchain.json'),'utf8'));
toolchain.path=toolchainPath(data,toolchain.path);
if(process.argv[2]!=='--worker'){
  await mkdir(join(data,'logs'),{recursive:true,mode:0o700});
  const log=openSync(logFile,'a',0o600);
  let child;
  try{
    child=spawn(toolchain.node,[file,'--worker'],{cwd:project,detached:true,stdio:['ignore',log,log],env:{...process.env,PATH:toolchain.path}});
  }finally{closeSync(log);}
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
  child.unref();
  console.log('NuZ Dev restart handed to an independent process. This terminal will close. Status: '+statusFile);
}else{
  const record=async(status,details={})=>writeFile(statusFile,JSON.stringify({status,updatedAt:new Date().toISOString(),...details},null,2)+'\n',{mode:0o600});
  try{
    const previous=await readRuntime(data);
    if(previous&&previous.project!==project)throw Error('The recorded runtime belongs to another project. Nothing was stopped.');
    await record('stopping');
    const electron=createRequire(join(project,'desktop/package.json'))('electron');
    const desktop=join(project,'desktop');
    const {stdout}=await promisify(execFile)('ps',['-axo','pid=,command=']);
    const desktopPids=stdout.split('\n').map(line=>line.trim().match(/^(\d+)\s+(.+)$/)).filter(match=>match&&match[2]===`${electron} ${desktop} --dev-ui`).map(match=>Number(match[1]));
    for(const pid of desktopPids)process.kill(pid,'SIGTERM');
    for(const pid of desktopPids){
      const deadline=Date.now()+60000;
      while(true){
        try{process.kill(pid,0);}catch(error){if(error.code==='ESRCH')break;throw error;}
        if(Date.now()>=deadline)throw Error('NuZ Dev Electron did not exit; restart stopped.');
        await delay(200);
      }
    }
    if(previous){
      const state=await inspectRuntime(previous);
      if(state&&!state.stopping){
        try{await stopRuntime(data);}catch(error){
          if(!['ECONNRESET','ECONNREFUSED','UND_ERR_SOCKET'].includes(error.cause?.code))throw error;
        }
      }
      const deadline=Date.now()+60000;
      while(state){
        let running=true;
        try{process.kill(previous.pid,0);}catch(error){if(error.code==='ESRCH')running=false;else throw error;}
        if(!running)break;
        if(Date.now()>=deadline)throw Error('NuZ Dev did not exit within 60 seconds; no second runtime was started.');
        await delay(200);
      }
    }
    await record('starting');
    const connection=await ensureRuntime({data,project,toolchain,serverFile:join(project,'desktop/dev-runtime.js')});
    await record('starting-electron',{pid:connection.pid,url:connection.browserUrl});
    const env={...process.env,PATH:toolchain.path};
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.WORKSPACE_DATA_DIRECTORY;
    const child=spawn(electron,[desktop,'--dev-ui'],{cwd:project,detached:true,stdio:['ignore','inherit','inherit','ipc'],env});
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Electron did not report its window ready within 60 seconds.')),60000);
      child.once('error',error=>{clearTimeout(timer);reject(error);});
      child.once('exit',code=>{clearTimeout(timer);reject(Error('Electron exited before its window was ready ('+code+').'));});
      child.on('message',message=>{if(message.type==='desktop-ready'){clearTimeout(timer);resolve();}});
    });
    child.disconnect();child.unref();
    await record('ready',{pid:connection.pid,electronPid:child.pid,url:connection.browserUrl});
    console.log('NuZ Dev Electron window ready: '+connection.browserUrl);
  }catch(error){
    await record('failed',{error:error.message});
    console.error(error);
    process.exitCode=1;
  }
}
