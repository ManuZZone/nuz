<script>
 import {Input} from 'flowbite-svelte';
 import PageSearch from './PageSearch.svelte';
 import {onMount,tick} from 'svelte';
 import {settingsAutosave} from './settings-autosave.svelte.js';
 import {matchesPageSearch} from './page-search.js';
 let {searchQuery = $bindable('')} = $props();
 let settings=$state(null),argsText=$state({}),loadError=$state('');
 const uid=$props.id();
 const matches=$derived(settings?.harnesses.filter(h => matchesPageSearch(searchQuery, h.name, h.kind, h.executable, h.id === settings.defaultId ? 'Default' : '')) ?? []);
 const incomplete=$derived(settings?.harnesses.some(h=>!h.name.trim()));
 async function request(action,value){
  const response=await fetch('/settings/harness',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,settings:value})});
  const data=await response.json();if(!response.ok)throw Error(data.error);return data;
 }
 function formatArgs(args){
  return args.map(arg=>/^[^\s'"\\]+$/.test(arg)?arg:`'${arg.replaceAll("'","'\\''")}'`).join(' ');
 }
 function parseArgs(text){
  const args=[];
  let word=null;
  // Group quoted arguments without shell expansion or execution.
  for(const [part,single,double,escaped,bare,space] of text.matchAll(/'([^']*)'|"((?:[^"\\]|\\.)*)"|\\(.)|([^\s'"\\]+)|(\s+)|./g)){
   if(space){if(word!==null)args.push(word);word=null;continue;}
   const value=single??double?.replace(/\\(["\\])/g,'$1')??escaped??bare;
   if(value===undefined)throw Error(part==='\\'?'Finish the escape in the launch arguments.':'Close the quotes in the launch arguments.');
   word=(word??'')+value;
  }
  if(word!==null)args.push(word);
  return args;
 }
 function snapshot(){
  return {defaultId:settings.defaultId,harnesses:settings.harnesses.map(h=>({...h,args:parseArgs(argsText[h.id])}))};
 }
 const form=$derived.by(()=>{
  if(!settings||incomplete)return {value:null};
  try{return {value:snapshot()};}catch(error){return {value:null,error:error.message};}
 });
 const autosave=settingsAutosave(value=>request('save',value));
 onMount(()=>{request('read').then(data=>{
  argsText=Object.fromEntries(data.harnesses.map(h=>[h.id,formatArgs(h.args)]));
  settings=data;autosave.initialize(snapshot());
 }).catch(error=>loadError=error.message);});
 $effect(()=>{autosave.update(form.value);});
 export function canAddRow(){return !!settings;}
 export async function addRow(){
  searchQuery = '';
  const id='profile-'+crypto.randomUUID();
  argsText[id]='';
  settings.harnesses.push({id,name:'',kind:'pi',executable:'pi',builtin:false});
  await tick();document.getElementById(uid+'-name-'+id)?.focus();
 }
</script>
<section class="harness-settings" aria-labelledby="harness-settings-heading">
<h3 id="harness-settings-heading" class="sr-only">Agent profiles</h3>
{#if settings}
 <div class="collection-toolbar"><PageSearch bind:query={searchQuery} label="Search agent profiles"/><p>{matches.length} {matches.length === 1 ? 'profile' : 'profiles'}</p></div>
 <p class="harness-description">The default applies to new workspace chats.</p>
 <div class="harness-profiles">
  {#each matches as h (h.id)}
   <section class="harness-profile" aria-label={h.name || 'New profile'}>
    <div class="harness-identity">
     {#if h.builtin}<h4>{h.name}</h4>{:else}
      <Input id={uid+'-name-'+h.id} aria-label="Profile name" placeholder="Profile name" bind:value={h.name} required/>
     {/if}
     <label class="harness-default"><input type="radio" name={uid+'-default'} aria-label={'Use '+h.name+' as default'} checked={settings.defaultId===h.id} onchange={()=>settings.defaultId=h.id}/>Default</label>
    </div>
    <div class="harness-fields">
     <label>Agent options<Input class="font-mono" aria-label={'Agent options for '+h.name} bind:value={argsText[h.id]} placeholder="Optional flags" spellcheck="false"/></label>
    </div>
   </section>
  {:else}
   <p class="modal-empty" role="status">No matching agent profiles.</p>
  {/each}
 </div>
 {#if incomplete}<p role="status">Enter a name for each agent profile.</p>
 {:else if form.error||autosave.error}<p role="alert">{form.error||autosave.error}</p>
 {:else if autosave.pending||autosave.saving}<p role="status">Saving…</p>{/if}
{:else if loadError}<p role="alert">{loadError}</p>
{:else}<p role="status">Loading agent profiles…</p>{/if}
</section>
<style>
.harness-settings{container-type:inline-size;width:100%;max-width:none;margin:0;min-width:0}
.harness-description{margin:0 0 12px;font:12px/20px var(--ui-font);color:var(--muted)}
.harness-profiles{border:1px solid var(--line);border-radius:var(--ui-radius-control);overflow:hidden}
.harness-profile{display:grid;grid-template-columns:160px minmax(0,1fr);gap:24px;padding:16px}
.harness-profile+.harness-profile{border-top:1px solid var(--line)}
.harness-identity{display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0}
h4{margin:0;font:600 14px/20px var(--ui-font)}
.harness-default{display:flex;align-items:center;gap:8px;font:12px/20px var(--ui-font);color:var(--muted);cursor:pointer}
.harness-default:has(:checked){color:var(--ink)}
.harness-fields{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-width:0}
.harness-fields>label{display:flex;flex-direction:column;gap:4px;min-width:0;font:500 12px/18px var(--ui-font);color:var(--muted)}
.harness-settings .harness-fields :global(input){min-height:36px;color:var(--ink);background:var(--canvas);font:12px/20px ui-monospace,monospace}
input[type=radio]{appearance:none;flex:none;margin:0;width:14px;height:14px;border:1px solid var(--muted);border-radius:50%;background:var(--surface);cursor:pointer}
input[type=radio]:checked{border:4px solid var(--ink)}
.harness-kind{display:block;width:100%;padding:6px 8px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface);color:var(--ink);font:12px/18px var(--ui-font)}
[role=alert]{color:var(--danger)}
@container(max-width:560px){.harness-profile{grid-template-columns:120px minmax(0,1fr);gap:24px}.harness-fields{grid-template-columns:minmax(0,1fr)}}
@container(max-width:480px){.harness-profile{grid-template-columns:minmax(0,1fr);gap:20px}.harness-identity{flex-direction:row;align-items:center;flex-wrap:wrap;gap:12px}.harness-default{margin-left:auto}}
</style>
