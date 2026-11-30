import {withWorkspaceOperation} from '$lib/server/workspace-cleanup.js';
import {json} from '@sveltejs/kit';
import {readFile} from 'node:fs/promises';
import {workspaceScope} from '$lib/server/codex-chat.js';
import {storeAttachment,readAttachment,MAX_ATTACHMENT_BYTES} from '$lib/server/chat-storage.js';
export async function POST({request,url}){
  if(request.headers.get('origin')!==url.origin)return json({error:'Invalid origin.'},{status:403});
  try{
    const declared=Number(request.headers.get('content-length')||0);if(declared>MAX_ATTACHMENT_BYTES+65536)throw Error('Attachment exceeds 20 MB.');
    const reader=request.body.getReader();let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_ATTACHMENT_BYTES+65536){await reader.cancel();throw Error('Attachment exceeds 20 MB.');}chunks.push(value);}
    const form=await new Response(Buffer.concat(chunks),{headers:{'Content-Type':request.headers.get('content-type')||''}}).formData();
    const slug=String(form.get('slug')||''),chatId=String(form.get('chatId')||'default');
    return await withWorkspaceOperation(slug,async()=>{const scope=await workspaceScope(slug);
    const file=form.get('file');if(!file||typeof file==='string')throw Error('Choose a file.');
    return json(await storeAttachment(slug,chatId,file.name,Buffer.from(await file.arrayBuffer()),scope),{headers:{'Cache-Control':'no-store'}});
    });
  }catch(e){return json({error:e.message},{status:400});}
}
export async function GET({request,url}){
  if(request.headers.get('sec-fetch-site')==='cross-site')return new Response(null,{status:403});
  try{const slug=url.searchParams.get('slug'),chatId=url.searchParams.get('chatId')||'default';const scope=await workspaceScope(slug);const a=await readAttachment(slug,chatId,url.searchParams.get('id'),scope);
    return new Response(await readFile(a.file),{headers:{'Content-Type':a.mime,'Content-Disposition':(a.mime.startsWith('image/')?'inline':'attachment')+`; filename*=UTF-8''${encodeURIComponent(a.name)}`,'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; sandbox"}});
  }catch{return new Response('Attachment unavailable',{status:404});}
}
