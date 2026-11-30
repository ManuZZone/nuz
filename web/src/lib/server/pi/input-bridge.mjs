/** RPC-safe question tool; no dependency on a user's terminal-only UI extension. */
export default function(pi) {
 pi.registerTool({
  name:'ask_user',label:'Ask user',description:'Ask the user a question in the Workspace chat, with suggested options and a free-text alternative. Use this instead of terminal-only question tools.',
  parameters:{type:'object',properties:{question:{type:'string'},options:{type:'array',items:{type:'object',properties:{label:{type:'string'},description:{type:'string'}},required:['label']}}},required:['question','options']},
  async execute(_id,params,signal,_update,ctx){
   if(signal?.aborted)return {content:[{type:'text',text:'Question cancelled.'}]};
   let answer;
   if(params.options.length){
    let custom='Write another answer…';while(params.options.some(o=>o.label===custom))custom+='…';
    const choice=await ctx.ui.select(params.question,[...params.options.map(o=>o.label),custom]);
    if(choice!==undefined&&!signal?.aborted)answer=choice===custom?await ctx.ui.input(params.question):choice;
   }else answer=await ctx.ui.input(params.question);
   return {content:[{type:'text',text:answer===undefined?'User cancelled the question.':`User answered: ${answer}`}],details:{question:params.question,answer:answer??null}};
  }
 });
 pi.on('session_start',async(_event,ctx)=>{if(ctx.mode==='rpc')pi.setActiveTools(pi.getActiveTools().filter(name=>name!=='question'));});
 pi.on('before_agent_start',async(event,ctx)=>ctx.mode==='rpc'?{systemPrompt:event.systemPrompt+'\nIn Workspace, ask the user using ask_user. Terminal-only question UI is unavailable. Respect cancellations and never infer approval.'}:undefined);
}
