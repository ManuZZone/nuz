<script>
  import {onMount} from 'svelte';
  import {Button, Modal} from 'flowbite-svelte';
  import {navigate} from './app-navigation.js';
  import Icon from './Icon.svelte';
  import PageSearch from './PageSearch.svelte';
  import IntegrationAuthor from './IntegrationAuthor.svelte';
  import {matchesPageSearch} from './page-search.js';
  let {prepareWorkspace,routeId=null,author=false,integrationIcons={},onIconSaved,searchQuery=$bindable('')}=$props();
  let createOpen=$state(false),creating=$state(false),newName=$state(''),createError=$state('');
  const uid=$props.id();
  export function creationDisabled(){return busy || !settings || manualChanges;}
  export function openCreate(){newName='';createError='';createOpen=true;}
  async function createIntegration(){
    if(creating || !newName.trim())return;
    creating=true;createError='';
    try{
      const response=await fetch('/settings/stacks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create',name:newName.trim()})});
      const result=await response.json();if(!response.ok)throw Error(result.error);
      settings=result.settings;savedContent=JSON.stringify(settings);createOpen=false;
      window.dispatchEvent(new CustomEvent('workspace:stack-settings',{detail:settings}));
      navigate('/integrations/'+encodeURIComponent(result.id)+'/edit');
    }catch(failure){createError=failure.message;}finally{creating=false;}
  }
  const authorOpen=$derived(author);
  const authorTarget=$derived(routeId?settings?.definitions.find(item=>item.id===routeId):null);
  async function saveDefinition(value){
    const response=await fetch('/settings/stacks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save',settings:{...settings,definitions:settings.definitions.map(item=>item.id===value.id?value:item)}})});
    const result=await response.json();if(!response.ok)throw Error(result.error);settings=result;savedContent=JSON.stringify(result);window.dispatchEvent(new CustomEvent('workspace:stack-settings',{detail:result}));
  }
  async function authorApplied(id){await request('read');navigate('/integrations/'+encodeURIComponent(id)+'/edit',{replace:true});}
  let settings=$state(null);
  let savedContent=$state(''),busy=$state(true),error=$state(''),notice=$state('');
  const manualChanges=$derived(!!settings && JSON.stringify(settings)!==savedContent);
  async function request(action){
    busy=true;error='';notice='';
    try{
      const body={action};if(action!=='read')body.settings=settings;
      const response=await fetch('/settings/stacks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const result=await response.json();if(!response.ok)throw Error(result.error||'The integration request failed. Try again.');
      settings=result;
      if(action==='read'||action==='save')savedContent=JSON.stringify(result);
      if(action==='save'){notice='Integration changes saved. Existing workspaces are unchanged.';window.dispatchEvent(new CustomEvent('workspace:stack-settings',{detail:result}));}
      if(action==='validate')notice='Definition valid. No commands were executed.';
    }catch(e){error=e.message;}finally{busy=false;}
  }
  onMount(()=>{void request('read');});
  const matches=$derived(settings?.definitions.filter(item => matchesPageSearch(searchQuery, item.name, ...(item.projects ?? []).flatMap(project => [project.name, project.path]))) ?? []);
</script>
{#if !authorOpen}
<div class="collection-toolbar"><PageSearch bind:query={searchQuery} label="Search integrations"/><p>{settings ? `${matches.length} ${matches.length === 1 ? 'integration' : 'integrations'}` : 'Loading integrations…'}</p></div>
<Modal bind:open={createOpen} outsideclose={!creating} dismissable={false} size="sm" aria-label="Create integration" class="modal">
  <form class="creation-form" onsubmit={event=>{event.preventDefault();createIntegration();}}>
    <h3>Create integration</h3>
    <label for={uid+'-name'}>Name</label><input id={uid+'-name'} bind:value={newName} required disabled={creating} autocomplete="off" placeholder="Integration name"/>
    {#if createError}<p role="alert">{createError}</p>{/if}
    <div class="modal-actions"><Button color="alternative" disabled={creating} onclick={()=>createOpen=false}>Cancel</Button><Button id="create-integration-submit" type="submit" disabled={creating || !newName.trim()}>{creating ? 'Creating…' : 'Create integration'}</Button></div>
  </form>
</Modal>
{#if manualChanges}<p>Wait for changes to save before asking the agent to create or revise an integration.</p>{/if}
{/if}
{#if authorOpen}
  {#if settings && (!routeId || authorTarget)}{#key routeId || 'new'}<IntegrationAuthor target={authorTarget} applied={authorApplied} {saveDefinition} icon={integrationIcons[routeId]} {onIconSaved}/>{/key}
  {:else if settings}<p role="alert">Integration not found.</p>{:else}<p role="status">Loading integration…</p>{/if}
{:else}
  {#if settings}
  <div class="integration-ledger" aria-label="Integrations">
    <div class="integration-columns" aria-hidden="true"><span>Integration</span><span>Repositories</span><span>Actions</span></div>
    {#each matches as item (item.id)}
      <article class="integration-row">
        <div class="integration-identity">
          <div class="integration-name">{#if integrationIcons[item.id]}<img src={integrationIcons[item.id]} alt="" width="24" height="24"/>{:else}<Icon name="workflow" size={22}/>{/if}<h2>{item.name}</h2></div>
          <div class="integration-meta"><span>{item.projects?.length || 0} {item.projects?.length===1 ? 'repository' : 'repositories'}</span>{#if item.id===settings.default}<span class="default-badge">Default</span>{/if}</div>
        </div>
        <ul class="integration-repositories" aria-label={'Repositories for '+item.name}>
          {#each item.projects || [] as project}<li title={project.path}><Icon name="branch" size={14}/><span>{project.path.split('/').filter(Boolean).at(-1)}</span></li>{:else}<li class="repositories-empty">No repositories configured</li>{/each}
        </ul>
        <div class="integration-card-actions">
          {#if item.adapter==='command'}<Button color="alternative" class="integration-edit" disabled={busy || manualChanges} onclick={()=>navigate('/integrations/'+encodeURIComponent(item.id)+'/edit')}><Icon name="pen" size={14}/>Edit integration</Button>{/if}
          {#if prepareWorkspace}<Button class="integration-open" disabled={busy || manualChanges || !item.projects?.length} onclick={()=>prepareWorkspace(item.id)}><Icon name="plus" size={14}/>New workspace…</Button>{/if}
        </div>
      </article>
    {:else}<p class="page-search-empty" role="status">{searchQuery.trim() ? 'No matching integrations.' : 'No integrations yet. Create one to connect your repositories and define how to run them.'}</p>{/each}
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if notice}<p role="status">{notice}</p>{/if}
  {:else if error}<p role="alert">{error}</p>{/if}
{/if}
<style>
.integration-ledger{border:1px solid var(--line);border-radius:var(--ui-radius-control);overflow:hidden;}
.integration-columns,.integration-row{display:grid;grid-template-columns:minmax(180px,1fr) minmax(180px,1fr) 280px;gap:24px;align-items:center;}
.integration-columns{padding:10px 16px;background:var(--canvas);color:var(--muted);font:12px/18px var(--ui-font);}
.integration-columns span:last-child{text-align:right;}
.integration-row{padding:8px 16px;border-top:1px solid var(--line);min-width:0;}
.integration-row:hover{background:var(--canvas);}
.integration-identity{min-width:0;}.integration-name{display:flex;align-items:center;gap:10px;}.integration-name h2{margin:0;font:600 14px/22px var(--ui-font);overflow-wrap:anywhere;}.integration-name img,.integration-name :global(svg){flex:none;object-fit:contain;color:var(--muted);}
.integration-meta{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin:8px 0 0 32px;color:var(--muted);font:12px/18px var(--ui-font);}.default-badge{padding:1px 6px;border:1px solid var(--line);border-radius:4px;font-size:11px;}
.integration-repositories{display:flex;flex-direction:column;gap:4px;min-width:0;margin:0;padding:0;list-style:none;}.integration-repositories li{display:flex;align-items:center;gap:8px;font:12px/20px var(--ui-font);color:var(--muted);min-width:0;}.integration-repositories span{overflow-wrap:anywhere;}.integration-repositories :global(svg){flex:none;color:var(--muted);}.repositories-empty{color:var(--muted);}
.integration-card-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;}
.integration-card-actions :global(button){display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap;min-height:34px;padding:6px 10px;border:1px solid var(--line);background:transparent;color:var(--ink);font-size:12px;box-shadow:none;}
.integration-card-actions :global(button:hover:not(:disabled)){background:var(--surface-raised);border-color:#555;}
.integration-card-actions :global(button:focus-visible){outline:2px solid #9cabbc;outline-offset:2px;}
.integration-card-actions :global(.integration-edit){border-color:transparent;color:var(--muted);}
.integration-card-actions :global(.integration-open){background:var(--surface-raised);} 
@container(max-width:720px){.integration-columns{display:none;}.integration-row{grid-template-columns:minmax(0,1fr) auto;gap:16px;}.integration-repositories{grid-column:1;}.integration-card-actions{grid-column:2;grid-row:1/3;align-items:flex-end;flex-direction:column;}}
@container(max-width:520px){.integration-row{grid-template-columns:minmax(0,1fr);padding:16px;}.integration-card-actions{grid-column:1;grid-row:auto;justify-content:flex-start;flex-direction:row;flex-wrap:wrap;}.integration-meta{margin-left:0;}}
p{font:12px/20px var(--ui-font);color:var(--muted)}p[role=alert]{color:var(--danger)}

</style>
