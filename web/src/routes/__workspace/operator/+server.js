import {json} from '@sveltejs/kit';
import {timingSafeEqual} from 'node:crypto';
import {sessionAction} from '$lib/server/agent-sessions.js';

export async function POST({request}){
  const expected=process.env.WORKSPACE_RUNTIME_TOKEN;
  const supplied=request.headers.get('authorization')||'';
  const token=Buffer.from('Bearer '+expected),provided=Buffer.from(supplied);
  if(!expected||provided.length!==token.length||!timingSafeEqual(provided,token))return json({error:'Private workspace operator endpoint.'},{status:403});
  try{
    const payload=await request.json();
    if(payload.action==='prepare'){
      await sessionAction({action:'operator-prepare',slug:payload.slug,chatId:'default'});
      return json({ok:true});
    }
    if(payload.action==='analysis'){
      await sessionAction({action:'operator-analysis',slug:payload.slug,chatId:'default',text:payload.prompt});
      return json({ok:true});
    }
    // A Dev launcher already running before this update may still call reconcile.
    if(payload.action==='reconcile')return json({ok:true});
    throw Error('Unknown operator operation.');
  }catch(error){return json({error:error.message},{status:400});}
}
