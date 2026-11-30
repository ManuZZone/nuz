import {json} from '@sveltejs/kit';
import {readAgentResponseSettings,saveAgentResponseSettings} from '$lib/server/agent-response-settings.js';
export async function POST({request,url}){
  if(request.headers.get('origin')!==url.origin)return json({error:'Invalid origin.'},{status:403});
  try{
    const payload=await request.json();
    if(!['read','save'].includes(payload.action))throw Error('Invalid action.');
    return json(payload.action==='read'?await readAgentResponseSettings():await saveAgentResponseSettings(payload.settings),{headers:{'Cache-Control':'no-store'}});
  }catch(error){return json({error:error.message},{status:400});}
}
