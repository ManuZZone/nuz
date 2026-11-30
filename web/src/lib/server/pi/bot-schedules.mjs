export default function(pi){
  async function request(payload,signal){
    const response=await fetch(process.env.NUZ_BOT_SCHEDULE_URL,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.NUZ_BOT_TOKEN},body:JSON.stringify(payload),signal});
    const result=await response.json();if(!response.ok)throw Error(result.error||'NuZ bot connection failed.');return result;
  }
  pi.registerCommand('nuz-check',{description:'Verify the NuZ bot connection without starting a model turn.',handler:async(_args,ctx)=>{
    const tools=pi.getActiveTools();
    if(!tools.includes('nuz_schedule')||!tools.includes('ask_user')||!ctx.getSystemPrompt().includes('NuZ bot contract v3'))throw Error('NuZ bot tools or context are missing. Reconnect the bot runtime.');
    await request({operation:'handshake',version:3});
  }});
  pi.registerTool({
    name:'nuz_schedule',label:'Bot schedules',
    description:'Manage this bot’s schedules: list, create, update, pause, resume and delete. Act on the user’s request without asking for duplicate confirmation. Use list to find schedule IDs; update accepts only the fields to change. Delete removes the schedule and cancels its waiting tasks, preserving completed history and already-running work. To remove multiple schedules, list and delete each requested ID. Times are ISO timestamps with timezone; daily/weekly use the Mac local clock. Every N seconds uses repeat="interval", intervalSeconds=N (positive whole seconds, e.g. 10). Hours remain supported with intervalHours=N. Supply only one interval unit; intervals are anchored to nextAt. Runs require the NuZ runtime; missed offline runs are skipped. Pausing holds queued tasks; resuming enables future occurrences. Updating changes waiting task instructions, not an already-running task. Updating an elapsed one-time schedule requires nextAt and then resume.',
    parameters:{type:'object',properties:{operation:{type:'string',enum:['list','create','update','pause','resume','delete']},scheduleId:{type:'string'},title:{type:'string'},prompt:{type:'string'},nextAt:{type:'string',description:'First execution as an ISO date with timezone, e.g. 2026-12-20T09:00:00+01:00.'},repeat:{type:'string',enum:['once','daily','weekly','interval']},intervalSeconds:{type:'integer',minimum:1,description:'Elapsed seconds between executions for interval recurrence. Use this or intervalHours.'},intervalHours:{type:'integer',minimum:1,description:'Elapsed hours between executions for interval recurrence. Use this or intervalSeconds.'}},required:['operation']},
    async execute(_id,params,signal){
      if(signal?.aborted)return {content:[{type:'text',text:'Cancelled. No schedule was changed.'}]};
      const result=await request(params,signal);
      return {content:[{type:'text',text:JSON.stringify(result)}],details:result};
    },
  });
}
