/** Track protocol activity, never private reasoning text. */
export function updateActivity(state,event,harness){
 const type=harness==='pi'?event.type:event.method;
 const p=event.params||{};
 let phase;
 if(harness==='pi'){
  if(type==='agent_start'||type==='turn_start')phase='working';
  if(type==='message_update'){
   if(event.assistantMessageEvent?.type?.startsWith('thinking_'))phase='thinking';
   if(event.assistantMessageEvent?.type?.startsWith('text_'))phase='writing';
  }
  if(type==='tool_execution_start')state.activeTools=[...new Set([...(state.activeTools||[]),event.toolCallId])];
  if(type==='tool_execution_end'){state.activeTools=(state.activeTools||[]).filter(id=>id!==event.toolCallId);phase='working';}
  if(type==='compaction_start')phase='compacting';
  if(type==='compaction_end')phase='working';
  if(type==='agent_settled'){state.activeTools=[];phase='idle';}
 }else{
  if(type==='turn/started')phase='working';
  if(type?.startsWith('item/reasoning/'))phase='thinking';
  if(type==='item/agentMessage/delta')phase='writing';
  if(type==='item/started'){
   if(p.item?.type==='reasoning')phase='thinking';
   if(['commandExecution','mcpToolCall','fileChange','webSearch'].includes(p.item?.type))state.activeTools=[...new Set([...(state.activeTools||[]),p.item.id])];
  }
  if(type==='item/completed'){state.activeTools=(state.activeTools||[]).filter(id=>id!==p.item?.id);phase='working';}
  if(type==='turn/completed'){state.activeTools=[];phase='idle';}
 }
 if(phase)state.activity=phase;
 if(state.activeTools?.length)state.activity='executing';
}
