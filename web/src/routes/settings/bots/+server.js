import {json} from '@sveltejs/kit';
import {botsAction,botsOverview} from '$lib/server/bots.js';
export async function GET(){
  try{return json(await botsOverview(),{headers:{'Cache-Control':'no-store'}});}
  catch(error){return json({error:error.message||'Bots unavailable.'},{status:400});}
}
export async function POST({request,url}){
  if(request.headers.get('origin')!==url.origin)return json({error:'Invalid origin.'},{status:403});
  const raw=await request.text();if(Buffer.byteLength(raw)>3000000)return json({error:'Request too large.'},{status:413});
  try{return json(await botsAction(JSON.parse(raw)),{headers:{'Cache-Control':'no-store'}});}
  catch(error){return json({error:error.message||'Bot unavailable.'},{status:400});}
}
