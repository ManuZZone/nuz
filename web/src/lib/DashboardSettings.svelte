<script>
  import Icon from './Icon.svelte';
  import StackSettings from './StackSettings.svelte';
  import HarnessSettings from './HarnessSettings.svelte';
  import EnvironmentSettings from './EnvironmentSettings.svelte';
  import { Button, Input } from 'flowbite-svelte';
  import PanelHeading from './ui/PanelHeading.svelte';
  import PanelNavigation from './ui/PanelNavigation.svelte';
  import BranchSelect from './BranchSelect.svelte';
  import EnvTextEditor from './EnvTextEditor.svelte';
  import { onMount } from 'svelte';
  import {settingsAutosave} from './settings-autosave.svelte.js';
  let { close, saved, preview, embedded=false, section, changeSection } = $props();
  let genericOnly=$state(false),providerConfigDirectory=$state('');

  let page = $state('environment'), projects = $state([]), environments = $state({}), removing = $state(null);
  $effect(()=>{if(section)page=section;});
  let branchOptions=$state({}),branchErrors=$state({}),branchLoading=$state({});
  const branchRequests={},branchTimers={};
  async function loadBranches(project, reset=false){
    const id=project.id,path=project.path,version=(branchRequests[id]||0)+1;branchRequests[id]=version;
    branchLoading[id]=true;branchErrors[id]='';
    try{
      const data=await projectRequest({action:'branches',path});
      if(branchRequests[id]!==version || project.path!==path)return;
      branchOptions[id]=data.branches;
      if(reset)project.base_branch=data.default;
      if(!data.branches.length)branchErrors[id]='No branches found in this repository.';
    }catch(e){if(branchRequests[id]===version && project.path===path){branchOptions[id]=[];branchErrors[id]=e.message;}}
    finally{if(branchRequests[id]===version)branchLoading[id]=false;}
  }
  function pathChanged(project){
    clearTimeout(branchTimers[project.id]);branchRequests[project.id]=(branchRequests[project.id]||0)+1;
    branchOptions[project.id]=[];branchLoading[project.id]=true;
    project.base_branch='';delete environments[project.id];
    branchTimers[project.id]=setTimeout(()=>loadBranches(project,true),400);
  }
  async function projectRequest(payload) {
    const r = await fetch('/settings/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,adapter:settingsAdapter})});
    const data = await r.json(); if(!r.ok) throw Error(data.error); return data;
  }
  async function inspect(project) {
    if(environments[project.id])return;
    error='';
    try {environments[project.id]=await projectRequest({action:'environment',id:project.id});}
    catch(e){error=e.message;}
  }
  let views = $state([]), busy = $state(true), error = $state(''),settingsAdapter=$state(null);
  async function request(payload) {
    const r = await fetch('/api/view-settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,adapter:settingsAdapter})});
    const data = await r.json(); if (!r.ok) throw Error(data.error || 'Settings unavailable'); return data;
  }
  const projectAutosave=settingsAutosave(value=>projectRequest({action:'save',...value}));
  const viewAutosave=settingsAutosave(async views=>{const data=await request({action:'save',views});saved?.(data.views);});
  const projectsIncomplete=$derived(projects.some(project=>!project.name.trim()||!project.path.trim()||!project.base_branch.trim()||branchLoading[project.id]));
  const viewsIncomplete=$derived(views.some(view=>!view.label.trim()||!view.url.trim()));
  const canInspect=$derived(!busy&&!projectsIncomplete&&!projectAutosave.pending&&!projectAutosave.saving&&!projectAutosave.error);
  let loaded=$state(false);
  $effect(()=>{projectAutosave.update(loaded&&!projectsIncomplete?{projects,providerConfigDirectory}:null);});
  $effect(()=>{viewAutosave.update(loaded&&!viewsIncomplete?views:null);});
  onMount(() => {
    (async()=>{
      const response=await fetch('/settings/stacks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'read'})});
      const config=await response.json();if(!response.ok)throw Error(config.error||'Stack settings unavailable');
      settingsAdapter=config.definitions.find(d=>config.adapters.find(a=>a.id===d.adapter)?.settings.includes('views'))?.adapter;
      genericOnly=!settingsAdapter;
      if(genericOnly){if(!section)page='stacks';return;}
      const [v,p]=await Promise.all([request({action:'read'}),projectRequest({action:'read'})]);
      views=v.views;projects=p.projects;providerConfigDirectory=p.providerConfigDirectory||'';
      projectAutosave.initialize({projects,providerConfigDirectory});viewAutosave.initialize(views);loaded=true;
      for(const project of projects)void loadBranches(project);
    })().catch(e=>error=e.message).finally(()=>busy=false);
  });
</script>
{#if !embedded}<PanelHeading title="Settings" description="Projects, environment variables and workspace destinations." {close} />{/if}
<div class="settings-layout panel-layout" class:direct-navigation={embedded}>
  {#if !embedded}<PanelNavigation label="Settings sections" bind:value={page} change={changeSection} items={[{id:'stacks',label:'Integrations',icon:'layers'},...(!genericOnly?[{id:'environment',label:'Environment',icon:'terminal'}]:[]),...(!genericOnly?[{id:'views',label:'Workspace views',icon:'app'}]:[]),...(!genericOnly?[{id:'overrides',label:'Stack variables',icon:'terminal'}]:[]),{id:'harnesses',label:'Harness',icon:'terminal'}]} />{/if}
  <section aria-label={page==='environment'?'Environment settings':page==='harnesses'?'Harness settings':page==='stacks'?'Integration settings':'Workspace views settings'}>
    {#if genericOnly && ['environment','views','overrides'].includes(page)}<p role="status">This section is not available for the configured integrations.</p>
    {:else if page==='stacks'}<StackSettings/>
    {:else if page==='harnesses'}<HarnessSettings/>
    {:else if page==='overrides'}<EnvironmentSettings adapter={settingsAdapter} {embedded} close={()=>page='environment'}/>
    {:else if page==='environment'}
    <h3 class="sr-only">Projects &amp; environment</h3>
    <p>Edit the .env in each project root. Related worktree stacks load these defaults at their next start or rebuild. Edits save automatically after typing. Running stacks are not restarted.</p>
    <div class="settings-records">
    {#each projects as project,i (project.id)}
      <article class="settings-record"><div class="record-heading"><span class="record-icon"><Icon name="branch" size={18}/></span><strong>{project.name || 'New project'}</strong><span class="record-index">{String(i+1).padStart(2,'0')}</span></div><div class="record-fields">
        <label>Name<Input disabled={busy} aria-label={`Project ${i+1} name`} bind:value={project.name} /></label>
        <label>Root<Input disabled={busy} aria-label={`Project ${i+1} root`} bind:value={project.path} oninput={() => pathChanged(project)} spellcheck="false" /></label>
        <div class="branch-field"><span>Branch</span><BranchSelect bind:value={project.base_branch} options={branchOptions[project.id] || []} loading={branchLoading[project.id]} disabled={busy || branchLoading[project.id] || !branchOptions[project.id]?.length} label={`Project ${i+1} base branch`} /></div>
        {#if branchErrors[project.id]}<small role="alert">{branchErrors[project.id]}</small>{/if}
        </div><small class="record-source">{project.path || 'Project root'}/.env</small>
        <div class="project-actions"><Button color="alternative" size="sm" class="button" disabled={!canInspect || !!environments[project.id]} onclick={() => inspect(project)}>{environments[project.id]?'Environment open':'Load .env'}</Button><Button color="alternative" size="sm" class="button" disabled={busy} onclick={() => removing=project.id}>Remove project</Button></div>
        {#if removing===project.id}<div class="remove-confirm"><p>Remove {project.name} from Settings? Its files and running stacks will be kept.</p><div class="project-actions"><Button color="alternative" size="sm" class="button" onclick={() => removing=null}>Keep project</Button><Button color="alternative" size="sm" class="button" onclick={() => {projects.splice(i,1);removing=null;}}>Confirm removal</Button></div></div>{/if}
        {#if environments[project.id]}<EnvTextEditor {project} initial={environments[project.id]} context={{adapter:settingsAdapter}} />{/if}
      </article>
    {:else}<div class="modal-empty">{#if busy}<div role="status" aria-label="Loading projects"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>{:else}No projects configured. Add a project to inspect its environment.{/if}</div>{/each}
    </div>
    <div class="page-fab-dock"><button type="button" class="page-fab" disabled={busy || projects.length>=50} onclick={() => projects.push({id:crypto.randomUUID(),name:'New project',path:'',base_branch:''})}><Icon name="plus" size={18}/> Add project</button></div>
    <label class="provider-directory">Storage provider configuration directory<Input bind:value={providerConfigDirectory} disabled={busy} placeholder="/absolute/path/to/provider/config" /></label>
    <p class="hint">Repository roots and base branches save automatically for new workspaces. The current native adapter still requires backend, compute and webapp under one parent. Existing workspaces keep their saved configuration.</p>
    {:else}
    <h3 class="sr-only">Workspace views</h3>
    <p>Destinations in each workspace’s view menu. Changes apply to the dashboard without restarting stacks.</p>
    <p>Use <code>{'{slug}'}</code> for the issue and <code>{'{app_url}'}</code> for its app URL. Current destinations are supplied by default.</p>
    <div class="settings-records">
    {#each views as view,i (view.id)}
      <article class="settings-record"><div class="record-heading"><span class="record-icon"><Icon name="app" size={18}/></span><strong>{view.label || 'New view'}</strong><span class="record-index">{String(i+1).padStart(2,'0')}</span></div><div class="record-fields">
        <label>Name<Input disabled={busy} aria-label={`View ${i+1} name`} bind:value={view.label} /></label>
        <label>URL<Input disabled={busy} aria-label={`View ${i+1} URL`} bind:value={view.url} spellcheck="false" /></label>
        {#if preview}<small>Preview: {view.url.replaceAll('{slug}',preview.slug).replaceAll('{app_url}',preview.url)}</small>{/if}
      </div><div class="project-actions"><Button color="alternative" size="sm" class="button" disabled={busy || views.length===1} onclick={() => views.splice(i,1)}>Remove view</Button></div></article>
    {/each}
    </div>
    <div class="page-fab-dock"><button type="button" class="page-fab" disabled={busy || views.length>=20} onclick={() => views.push({id:'view-'+crypto.randomUUID().slice(0,8),label:'New view',url:'{app_url}'})}><Icon name="plus" size={18}/> Add view</button></div>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    {#if loaded&&page==='environment'}
      {#if projectAutosave.error}<p role="alert">{projectAutosave.error}</p>
      {:else}<p role="status">{projectsIncomplete?'Complete the project settings to save':projectAutosave.pending||projectAutosave.saving?'Saving…':'Changes save automatically'}</p>{/if}
    {:else if loaded&&page==='views'}
      {#if viewAutosave.error}<p role="alert">{viewAutosave.error}</p>
      {:else}<p role="status">{viewsIncomplete?'Complete each view to save':viewAutosave.pending||viewAutosave.saving?'Saving…':'Changes save automatically'}</p>{/if}
    {/if}
  </section>
</div>
<style>
label {display:grid;gap:8px;margin:0;font:500 12px/1.5 var(--ui-font);}
.branch-field {display:grid;gap:8px;font:500 12px/1.5 var(--ui-font);}
.project-actions {display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:16px;}
.hint {margin-top:16px;}
.provider-directory {margin-top:24px;}
</style>
