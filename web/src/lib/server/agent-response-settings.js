import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {runtimePath,runtimeDirectory} from './paths.js';

const file=runtimePath('agent-response-settings.json');
export async function readAgentResponseSettings(){
  try{return JSON.parse(await readFile(file,'utf8'));}
  catch(error){if(error.code==='ENOENT')return {simpleResponses:true};throw error;}
}
export async function saveAgentResponseSettings(value){
  if(typeof value?.simpleResponses!=='boolean')throw Error('Choose whether to use simple responses.');
  const settings={simpleResponses:value.simpleResponses};
  await mkdir(runtimeDirectory,{recursive:true,mode:0o700});
  const temporary=file+'.'+crypto.randomUUID()+'.tmp';
  await writeFile(temporary,JSON.stringify(settings),{mode:0o600});await rename(temporary,file);
  return settings;
}
