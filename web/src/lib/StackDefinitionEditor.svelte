<script>
  import {Button,Input} from 'flowbite-svelte';
  import OperationalSkillEditor from './OperationalSkillEditor.svelte';
  import BranchSelect from './BranchSelect.svelte';
  let {definition=$bindable(),disabled=false}=$props();
  let branches=$state({}),error=$state('');
  async function loadBranches(project){
    error='';try{const response=await fetch('/settings/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'branches',path:project.path})});const data=await response.json();if(!response.ok)throw Error(data.error);branches[project.id]=data.branches;if(!data.branches.includes(project.branch))project.branch=data.default;}catch(e){error=e.message;}
  }
</script>
<label>Integration name<Input bind:value={definition.name} {disabled}/></label>
<h4>Repositories</h4>
<p>Choose local Git repositories and the base branches for new worktrees.</p>
{#each definition.projects as project,i}
<div class="stack-record"><div class="stack-fields"><label>Local repository folder<Input bind:value={project.path} {disabled}/></label><label>Base branch<BranchSelect bind:value={project.branch} options={branches[project.id]||[project.branch]} {disabled} label={'Repository '+(i+1)+' base branch'}/></label></div><div class="stack-buttons"><Button color="alternative" {disabled} onclick={()=>loadBranches(project)}>Load branches</Button><Button color="alternative" {disabled} onclick={()=>definition.projects.splice(i,1)}>Remove from integration</Button></div></div>
{/each}
<Button color="alternative" {disabled} onclick={()=>definition.projects.push({id:'project-'+(definition.projects.length+1),path:'',branch:'main'})}>Add repository</Button>
<OperationalSkillEditor bind:definition {disabled}/>
{#if error}<p role="alert">{error}</p>{/if}
<style>
.stack-buttons{flex-wrap:wrap}
.stack-fields{display:grid;grid-template-columns:minmax(0,1fr) minmax(140px,180px);gap:12px}.stack-fields>label{min-width:0}.stack-record{padding:16px 0;border-bottom:1px solid var(--line);display:grid;gap:8px;margin-bottom:16px}label{display:grid;gap:6px;margin:0;font:500 12px/18px var(--ui-font)}h4{font:600 14px/20px var(--ui-font);margin:24px 0 8px}.stack-buttons{display:flex;gap:8px}p{margin:0 0 8px;font:12px/20px var(--ui-font);color:var(--muted)}
.stack-buttons :global(button){padding:4px 7px!important;min-height:28px;border-color:transparent!important;background:transparent!important;color:var(--muted)!important;font-size:11px!important}.stack-buttons :global(button:hover:not(:disabled)){background:var(--surface-raised)!important;color:var(--ink)!important}
@container(max-width:460px){.stack-fields{grid-template-columns:1fr}}
</style>
