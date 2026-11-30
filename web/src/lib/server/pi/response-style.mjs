import {readAgentResponseSettings} from '../agent-response-settings.js';

export default function(pi){
  pi.on('before_agent_start',async event=>{
    if(!(await readAgentResponseSettings()).simpleResponses)return;
    return {systemPrompt:event.systemPrompt+'\n\nNuZ global response preference: keep user-facing replies simple, direct and concise, in the user’s language. Lead with the answer or outcome. Use everyday words and short paragraphs; avoid jargon, repeated explanations, elaborate formatting and long lists unless requested. Include essential results, failures, uncertainty and any necessary question. Give more detail when the user asks for it or it is needed for correctness. This changes presentation only, not execution, permissions or verification. Preserve explicitly required structured formats, code and tool arguments. Do not reduce answers to booleans.'};
  });
}
