import {readBot,updateBot} from './bot-storage.js';

export const botTimeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
export function nextOccurrence(schedule,after){
  if(schedule.repeat==='once')return null;
  if(schedule.repeat==='interval'){
    const step=schedule.intervalSeconds!==undefined?schedule.intervalSeconds*1000:schedule.intervalHours*3600000;
    return schedule.nextAt+Math.max(1,Math.floor((after-schedule.nextAt)/step)+1)*step;
  }
  const date=new Date(schedule.nextAt),days=schedule.repeat==='daily'?1:7;
  do{date.setDate(date.getDate()+days);}while(date.getTime()<=after);
  return date.getTime();
}
function scheduleFields(input,previous){
  const fields={};
  for(const [key,max] of [['title',180],['prompt',12000]]){
    const value=input[key]??previous?.[key];
    if(typeof value!=='string'||!value.trim()||value.length>max)throw Error(`Enter ${key} up to ${max} characters.`);
    fields[key]=value.trim();
  }
  fields.repeat=input.repeat??previous?.repeat;
  if(!['once','daily','weekly','interval'].includes(fields.repeat))throw Error('Choose once, daily, weekly or an interval.');
  if(fields.repeat==='interval'){
    if(input.intervalSeconds!==undefined||(input.intervalHours===undefined&&previous?.intervalSeconds!==undefined)){
      fields.intervalSeconds=input.intervalSeconds??previous?.intervalSeconds;
      if(!Number.isSafeInteger(fields.intervalSeconds)||fields.intervalSeconds<1||!Number.isSafeInteger(fields.intervalSeconds*1000))throw Error('Enter a positive whole number of seconds.');
    }else{
      fields.intervalHours=input.intervalHours??previous?.intervalHours;
      if(!Number.isSafeInteger(fields.intervalHours)||fields.intervalHours<1||!Number.isSafeInteger(fields.intervalHours*3600000))throw Error('Enter a positive whole number of hours.');
    }
  }
  fields.nextAt=previous?.nextAt;
  if(input.nextAt!==undefined||!previous){
    if(typeof input.nextAt!=='string'||!/(Z|[+-]\d\d:\d\d)$/.test(input.nextAt))throw Error('Use an ISO date and time with a timezone.');
    fields.nextAt=Date.parse(input.nextAt);
    if(!Number.isFinite(fields.nextAt)||fields.nextAt<=Date.now())throw Error('Choose a future date and time.');
  }
  return fields;
}
export async function scheduleAction(botId,input){
  if(input.operation==='list')return {schedules:(await readBot(botId)).schedules,timeZone:botTimeZone()};
  const bot=await updateBot(botId,bot=>{
    const now=Date.now();
    if(input.operation==='create'){
      const schedule={id:crypto.randomUUID(),...scheduleFields(input),enabled:true,createdAt:now,lastOutcome:null};
      return {...bot,schedules:[...bot.schedules,schedule]};
    }
    const schedule=bot.schedules.find(item=>item.id===input.scheduleId);
    if(!schedule)throw Error('Schedule not found.');
    if(input.operation==='run'){
      if(bot.runs.some(run=>run.scheduleId===schedule.id&&['queued','working','waiting','paused'].includes(run.status)))throw Error('This task is already active.');
      return {...bot,runs:[...bot.runs,{id:crypto.randomUUID(),scheduleId:schedule.id,title:schedule.title,prompt:schedule.prompt,source:'schedule',scheduledAt:now,status:'queued'}]};
    }
    if(input.operation==='update'){
      const {intervalHours,intervalSeconds,...previous}=schedule;
      const updated={...previous,...scheduleFields(input,schedule)};
      return {...bot,schedules:bot.schedules.map(item=>item.id===schedule.id?updated:item),runs:bot.runs.map(run=>run.scheduleId===schedule.id&&['queued','paused'].includes(run.status)?{...run,title:updated.title,prompt:updated.prompt}:run)};
    }
    if(input.operation==='delete')return {...bot,schedules:bot.schedules.filter(item=>item.id!==schedule.id),runs:bot.runs.map(run=>run.scheduleId===schedule.id&&['queued','paused'].includes(run.status)?{...run,status:'cancelled',finishedAt:now}:run)};
    if(input.operation==='pause')return {...bot,schedules:bot.schedules.map(item=>item.id===schedule.id?{...item,enabled:false}:item),runs:bot.runs.map(run=>run.scheduleId===schedule.id&&run.status==='queued'?{...run,status:'paused'}:run)};
    if(input.operation==='resume'){
      let nextAt=schedule.nextAt;
      if(!nextAt||nextAt<=now)nextAt=nextOccurrence(schedule,now);
      if(!nextAt)throw Error('This one-time schedule has elapsed. Update its nextAt to a future time before resuming.');
      return {...bot,schedules:bot.schedules.map(item=>item.id===schedule.id?{...item,nextAt,enabled:true}:item)};
    }
    throw Error('Unknown schedule operation.');
  });
  return {schedules:bot.schedules,timeZone:botTimeZone()};
}
export async function claimSchedules(botId,now,startup=false){
  const bot=await readBot(botId);
  if(!bot.schedules.some(item=>item.enabled&&item.nextAt<=now))return;
  await updateBot(botId,current=>{
    const runs=[...current.runs],notifications=[...current.notifications];
    const schedules=current.schedules.map(schedule=>{
      if(!schedule.enabled||schedule.nextAt>now)return schedule;
      const nextAt=nextOccurrence(schedule,now);
      if(startup){
        runs.push({id:crypto.randomUUID(),scheduleId:schedule.id,title:schedule.title,prompt:schedule.prompt,source:'schedule',scheduledAt:schedule.nextAt,status:'missed',finishedAt:now});
        notifications.push({id:crypto.randomUUID(),createdAt:now,kind:'notice',message:`Skipped “${schedule.title}”: it was due while the NuZ scheduler was offline.`});
      }else runs.push({id:crypto.randomUUID(),scheduleId:schedule.id,title:schedule.title,prompt:schedule.prompt,source:'schedule',scheduledAt:schedule.nextAt,status:'queued'});
      return {...schedule,nextAt,enabled:nextAt!==null,lastOutcome:startup?'missed':'queued'};
    });
    return {...current,schedules,runs,notifications};
  });
}
