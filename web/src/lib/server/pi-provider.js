import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';

export async function restrictedPiProvider(){
  const directory=process.env.PI_CODING_AGENT_DIR||join(homedir(),'.pi','agent');
  let settings;
  try {settings=JSON.parse(await readFile(join(directory,'settings.json'),'utf8'));}
  catch(error){if(error.code==='ENOENT')return {args:[]};throw error;}
  const args=[];
  if(settings.defaultProvider&&settings.defaultModel)args.push('--provider',settings.defaultProvider);
  if(settings.defaultModel)args.push('--model',settings.defaultModel);
  return {args,provider:settings.defaultProvider,model:settings.defaultModel};
}
