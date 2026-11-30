import {json} from '@sveltejs/kit';
import {botDetails} from '$lib/server/bots.js';
export async function GET({request,url}){
  if(request.headers.get('sec-fetch-site')==='cross-site')return json({error:'Invalid origin.'},{status:403});
  try{return json(await botDetails(url.searchParams.get('id')),{headers:{'Cache-Control':'no-store'}});}
  catch(error){return json({error:error.message},{status:400});}
}
