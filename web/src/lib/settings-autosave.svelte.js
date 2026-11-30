import {onDestroy} from 'svelte';

// Save the latest complete snapshot after typing, one request at a time.
export function settingsAutosave(persist){
 let saved=null,desired=null,timer,writing=false;
 let pending=$state(false),saving=$state(false),error=$state('');
 function initialize(value){
  clearTimeout(timer);timer=undefined;
  saved=desired=JSON.stringify(value);pending=false;error='';
 }
 function update(value){
  const next=value===null?null:JSON.stringify(value);
  if(next===desired)return;
  desired=next;error='';
  clearTimeout(timer);timer=undefined;
  pending=desired!==null&&(desired!==saved||writing);
  if(pending)timer=setTimeout(flush,500);
 }
 async function flush(){
  clearTimeout(timer);timer=undefined;
  if(writing||error||desired===null)return;
  if(desired===saved){pending=false;return;}
  const submitted=desired;
  writing=true;saving=true;pending=false;
  try{await persist(JSON.parse(submitted));saved=submitted;}
  catch(failure){if(desired===submitted)error=failure.message;}
  finally{
   writing=false;saving=false;
   if(!timer&&desired!==submitted)void flush();
  }
 }
 onDestroy(()=>{void flush();});
 return {initialize,update,flush,get pending(){return pending;},get saving(){return saving;},get error(){return error;}};
}
