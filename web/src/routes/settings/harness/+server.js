import {json} from '@sveltejs/kit';
import {readHarnessSettings,saveHarnessSettings} from '$lib/server/harness-settings.js';
export async function POST({request,url}){
 if(request.headers.get('origin')!==url.origin)return json({error:'Invalid origin.'},{status:403});
 try{const raw=await request.text();if(raw.length>600000)throw Error('Settings too large.');const p=JSON.parse(raw);if(!['read','save'].includes(p.action))throw Error('Invalid action.');return json(p.action==='save'?await saveHarnessSettings(p.settings):await readHarnessSettings(),{headers:{'Cache-Control':'no-store'}});}catch(e){return json({error:e.message},{status:400});}
}
