<script>
  import { Button, Input, Select } from 'flowbite-svelte';
  import { onMount } from 'svelte';
  import {settingsAutosave} from './settings-autosave.svelte.js';
  import Icon from './Icon.svelte';
  let { close, adapter, embedded=false } = $props();
  let kind = $state('backend');
  let rows = $state({backend:[], compute:[], webapp:[]});
  let revision = $state(''), busy = $state(true), message = $state(''), error = $state('');
  async function request(payload) {
    const r = await fetch('/api/environment', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({...payload,adapter})});
    const data = await r.json();
    if (!r.ok) throw Error(data.error || 'Could not update environment.');
    return data;
  }
  const autosave=settingsAutosave(async values=>{
    const data=await request({action:'save',values,revision});
    revision=data.revision;message=data.message;
  });
  onMount(() => {
    request({action:'read'}).then(data => {
      autosave.initialize(data.values);
      revision = data.revision;
      for (const k of Object.keys(rows)) rows[k] = Object.entries(data.values[k]).map(([key,value]) => ({key,value,show:false}));
    }).catch(e => error = e.message).finally(() => busy = false);
  });
  const form=$derived.by(()=>{
    const values={};
    for(const k of Object.keys(rows)){
      const entries=new Map();
      for(const row of rows[k]){
        const key=row.key.trim();
        if(!key)return {error:'Enter a name for each variable or remove the empty row.'};
        if(entries.has(key))return {error:'Duplicate variable: '+key};
        entries.set(key,row.value);
      }
      values[k]=Object.fromEntries(entries);
    }
    return {values};
  });
  $effect(()=>{autosave.update(!busy&&revision&&!form.error?form.values:null);});
</script>
<div class="environment-settings">

{#if !embedded}<div class="header-menu-heading"><strong>Global environment</strong><Button color="alternative" size="sm" class="button" aria-label="Close environment" onclick={close}>×</Button></div>{/if}
<div class="env-body">
  <p>Shared defaults for all workspaces. Changes save automatically without restarting running stacks.</p>
  <label>Service <Select bind:value={kind} disabled={busy}><option value="backend">Backend</option><option value="compute">Compute</option><option value="webapp">Webapp</option></Select></label>
  {#if kind === 'webapp'}<p>NEXT_PUBLIC_ values are visible in the browser. Never use them for secrets.</p>{/if}
  <p>Ports, databases and infrastructure credentials are managed automatically.</p>
  <div class="env-rows">
  {#each rows[kind] as row, i}
    <div class="env-row">
      <Input aria-label="Variable name" placeholder="VARIABLE_NAME" bind:value={row.key} disabled={busy} spellcheck="false" autocomplete="off" />
      <div class="env-value"><Input aria-label={`Value for ${row.key || 'variable'}`} type={row.show ? 'text' : 'password'} bind:value={row.value} disabled={busy} autocomplete="off" /><Button color="alternative" size="sm" class="button" disabled={busy} onclick={() => row.show = !row.show}>{row.show ? 'Hide' : 'Show'}</Button><Button color="alternative" size="sm" class="button" aria-label={`Remove ${row.key || 'variable'}`} disabled={busy} onclick={() => rows[kind].splice(i,1)}>×</Button></div>
    </div>
  {/each}
  </div>
  {#if embedded}<div class="page-fab-dock"><button type="button" class="page-fab" disabled={busy} onclick={() => rows[kind].push({key:'',value:'',show:false})}><Icon name="plus" size={18}/> Add variable</button></div>
  {:else}<div class="env-actions"><Button color="alternative" size="sm" class="button" disabled={busy} onclick={() => rows[kind].push({key:'',value:'',show:false})}>+ Variable</Button></div>{/if}
  {#if error||form.error||autosave.error}<p role="alert">{error||form.error||autosave.error}</p>
  {:else if busy||autosave.pending||autosave.saving||message}<p role="status">{busy?'Loading…':autosave.pending||autosave.saving?'Saving…':message}</p>{/if}
</div>


</div>
