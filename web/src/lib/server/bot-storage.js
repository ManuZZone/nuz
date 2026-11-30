import {mkdir,readFile,readdir,writeFile,rename} from 'node:fs/promises';
import {runtimePath} from './paths.js';
import {readHarnessSettings} from './harness-settings.js';
import {botAvatars} from '../bot-avatars.js';

const writes=globalThis[Symbol.for('application.bots.writes')] ||= new Map();
export function botDirectory(id){
  if(typeof id!=='string'||!/^bot-[a-f0-9-]{36}$/.test(id))throw Error('Invalid bot.');
  return runtimePath('bots',id);
}
export async function readBot(id){
  try{return {runs:[],schedules:[],...JSON.parse(await readFile(botDirectory(id)+'/bot.json','utf8'))};}
  catch(error){if(error.code==='ENOENT')throw Error('Bot not found.');throw error;}
}
export async function updateBot(id,change){
  const previous=writes.get(id)||Promise.resolve();
  const task=previous.catch(()=>{}).then(async()=>{
    const bot=change(await readBot(id));
    const file=botDirectory(id)+'/bot.json',temp=file+'.'+crypto.randomUUID()+'.tmp';
    await writeFile(temp,JSON.stringify(bot),{mode:0o600});await rename(temp,file);
    return bot;
  });
  writes.set(id,task);
  try{return await task;}finally{if(writes.get(id)===task)writes.delete(id);}
}
export async function listBots(){
  let entries;try{entries=await readdir(runtimePath('bots'),{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return [];throw error;}
  return Promise.all(entries.filter(entry=>entry.isDirectory()&&/^bot-[a-f0-9-]{36}$/.test(entry.name)).map(entry=>readBot(entry.name)));
}
function profile(input){
  const result={};
  for(const [key,max] of [['name',80],['specialty',180],['instructions',12000]]){
    if(typeof input[key]!=='string'||!input[key].trim()||input[key].length>max)throw Error(`Enter ${key} (up to ${max} characters).`);
    result[key]=input[key].trim();
  }
  const avatar=input.avatar;
  if(!botAvatars.some(item=>item.src===avatar)){
    if(typeof avatar!=='string'||avatar.length>2800000)throw Error('Choose an avatar image up to 2 MB.');
    const match=/^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(avatar);
    if(!match)throw Error('Use a PNG, JPEG, GIF or WebP image.');
    const bytes=Buffer.from(match[2],'base64');
    const mime=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'png':bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'jpeg':/^GIF8[79]a/.test(bytes.subarray(0,6).toString())?'gif':bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'?'webp':null;
    if(mime!==match[1]||bytes.length>2*1024*1024)throw Error('Use a valid image up to 2 MB.');
  }
  result.avatar=avatar;
  return result;
}
export async function createBot(input){
  const fields=profile(input),settings=await readHarnessSettings();
  const selected=settings.harnesses.find(item=>item.id===settings.defaultId);
  const harnessConfig=selected?.kind==='pi'?selected:settings.harnesses.find(item=>item.id==='pi');
  const id='bot-'+crypto.randomUUID();
  const bot={id,...fields,harnessConfig,createdAt:Date.now(),status:'ready',notifications:[],runs:[],schedules:[]};
  await mkdir(botDirectory(id)+'/files',{recursive:true,mode:0o700});
  await writeFile(botDirectory(id)+'/bot.json',JSON.stringify(bot),{mode:0o600,flag:'wx'});
  return bot;
}
export const editBot=(id,input)=>{const fields=profile(input);return updateBot(id,bot=>({...bot,...fields}));};
export function publicBot(bot){const {harnessConfig,notifications,runs,schedules,...record}=bot;return {...record,harness:harnessConfig.id==='pi'?'Agent':harnessConfig.name};}
export function recordBotEvent(id,status,event){
  return updateBot(id,bot=>({...bot,status:status||bot.status,notifications:event?[...bot.notifications,{id:crypto.randomUUID(),createdAt:Date.now(),...event}]:bot.notifications}));
}
