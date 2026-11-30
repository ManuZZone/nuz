import {lstat,readdir,realpath,open,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve,sep,extname,basename} from 'node:path';
import {Readable} from 'node:stream';
import {botDirectory,readBot} from './bot-storage.js';

const images={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'};
const textExtensions=new Set(['.txt','.md','.json','.csv','.tsv','.log','.yaml','.yml','.toml','.xml','.html','.css','.js','.mjs','.ts','.tsx','.jsx','.py','.sh','.sql','.svg']);
async function target(botId,path=''){
  await readBot(botId);
  if(typeof path!=='string'||path.includes('\0')||path.includes('\\')||path.split('/').some(part=>part==='..'||part==='.')||path.startsWith('/'))throw Error('Invalid file path.');
  if((await lstat(botDirectory(botId))).isSymbolicLink())throw Error('The bot directory cannot be a symbolic link.');
  const root=resolve(botDirectory(botId),'files');
  if((await lstat(root)).isSymbolicLink())throw Error('The bot files directory cannot be a symbolic link.');
  let current=root;
  for(const part of path.split('/').filter(Boolean)){
    current=resolve(current,part);
    if((await lstat(current)).isSymbolicLink())throw Error('Symbolic links cannot be opened from the bot file browser.');
  }
  const [canonicalRoot,file]=await Promise.all([realpath(root),realpath(current)]);
  if(file!==canonicalRoot&&!file.startsWith(canonicalRoot+sep))throw Error('File is outside this bot’s directory.');
  return file;
}
export async function listBotFiles(botId,path=''){
  const directory=await target(botId,path);if(!(await lstat(directory)).isDirectory())throw Error('Not a directory.');
  const entries=await readdir(directory,{withFileTypes:true});
  const files=await Promise.all(entries.map(async entry=>{
    const stats=await lstat(resolve(directory,entry.name));
    return {name:entry.name,path:[path,entry.name].filter(Boolean).join('/'),kind:stats.isSymbolicLink()?'link':stats.isDirectory()?'directory':stats.isFile()?'file':'other',size:stats.size,modifiedAt:stats.mtimeMs,image:stats.isFile()?images[extname(entry.name).toLowerCase()]||null:null};
  }));
  return {path,files:files.sort((a,b)=>(a.kind==='directory'?0:1)-(b.kind==='directory'?0:1)||a.name.localeCompare(b.name))};
}
export async function deleteBotFile(botId,path){
  const file=await target(botId,path);
  if(!(await lstat(file)).isFile())throw Error('Only regular files can be deleted.');
  await unlink(file);
}
export async function botFileResponse(botId,path,mode){
  const file=await target(botId,path);
  if(!(await lstat(file)).isFile())throw Error('Not a regular file.');
  const handle=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  let streaming=false;
  try{
    const stats=await handle.stat();if(!stats.isFile())throw Error('Not a regular file.');
    const extension=extname(file).toLowerCase(),image=images[extension];
    const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"};
    if(mode==='preview'&&!image){
      if(!textExtensions.has(extension))return Response.json({kind:'download',size:stats.size},{headers});
      const bytes=Buffer.alloc(Math.min(stats.size,65536));const {bytesRead}=await handle.read(bytes,0,bytes.length,0);
      return Response.json({kind:'text',text:bytes.subarray(0,bytesRead).toString('utf8'),truncated:stats.size>bytesRead,size:stats.size},{headers});
    }
    headers['Content-Type']=image||'application/octet-stream';
    headers['Content-Disposition']=(mode==='preview'&&image?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(basename(file));
    const stream=handle.createReadStream();
    const response=new Response(Readable.toWeb(stream),{headers});streaming=true;return response;
  }finally{if(!streaming)await handle.close();}
}
