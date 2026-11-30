import {json} from '@sveltejs/kit';
import {sessionAction} from '$lib/server/agent-sessions.js';
export async function POST({request,url}){
  if(request.headers.get('origin')!==url.origin)return json({error:'Invalid origin.'},{status:403});
  const raw=await request.text();if(Buffer.byteLength(raw)>100000)return json({error:'Request too large.'},{status:413});
  try{return json(await sessionAction(JSON.parse(raw)),{headers:{'Cache-Control':'no-store'}});}
  catch(error){return json({error:error.message||'Session unavailable.'},{status:400});}
}
