import {json} from '@sveltejs/kit';
import {listBotFiles,botFileResponse,deleteBotFile} from '$lib/server/bot-files.js';
export async function DELETE({request,url}){
  if(request.headers.get('origin')!==url.origin)return json({error:'Invalid origin.'},{status:403});
  try{
    await deleteBotFile(url.searchParams.get('id'),url.searchParams.get('path'));
    return json({ok:true});
  }catch(error){return json({error:error.message||'Could not delete file.'},{status:400});}
}
export async function GET({request,url}){
  if(request.headers.get('sec-fetch-site')==='cross-site')return json({error:'Invalid origin.'},{status:403});
  const id=url.searchParams.get('id'),path=url.searchParams.get('path')||'',mode=url.searchParams.get('mode');
  try{
    if(mode==='preview'||mode==='download')return await botFileResponse(id,path,mode);
    return json(await listBotFiles(id,path),{headers:{'Cache-Control':'private, no-store'}});
  }catch(error){return json({error:error.message||'File unavailable.'},{status:400});}
}
