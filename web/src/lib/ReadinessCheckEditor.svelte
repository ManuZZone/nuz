<script>
  import {Button, Input, Select, Textarea} from 'flowbite-svelte';
  let {definition=$bindable(),disabled=false}=$props();
  function addCheck() {
    let n=1;while(definition.checks.some(check=>check.id==='check-'+n))n++;
    definition.checks.push({id:'check-'+n,project:definition.projects[0]?.id || '',cwd:'.',command:[]});
  }
</script>
{#if definition.skill!==undefined}
<h4>Readiness check definitions</h4>
<p>These are the technical definitions behind the readiness summary. Changing them affects future workspaces only.</p>
    {#each definition.checks as check,i}
      <div class="skill-check">
        <label>Check ID<Input bind:value={check.id} {disabled}/></label>
        <label>Check type<Select value={'command' in check?'command':'http'} {disabled} onchange={event=>{definition.checks[i]=event.currentTarget.value==='command'?{id:check.id,project:definition.projects[0]?.id||'',cwd:'.',command:[]}:{id:check.id,service:definition.services.find(service=>service.port)?.id||'',path:'/'};}}><option value="command">Command exit status</option><option value="http">HTTP response</option></Select></label>
        {#if 'command' in check}
          <label>Project<Select bind:value={check.project} {disabled}>{#each definition.projects as project}<option value={project.id}>{project.id}</option>{/each}</Select></label>
          <label>Working directory<Input bind:value={check.cwd} {disabled}/></label>
          <label>Verification command · one argument per line<Textarea rows={4} value={check.command.join('\n')} {disabled} oninput={event=>check.command=event.currentTarget.value.split('\n')}/></label>
        {:else}
          <label>Required service ID<Input bind:value={check.service} {disabled}/></label>
          <label>HTTP path<Input bind:value={check.path} {disabled}/></label>
        {/if}
        <Button color="alternative" {disabled} onclick={()=>definition.checks.splice(i,1)}>Remove check</Button>
      </div>
    {/each}
    <Button color="alternative" {disabled} onclick={addCheck}>Add required check</Button>
    {#if !definition.checks.length}<p role="alert">Add at least one concrete readiness check before saving.</p>{/if}

{/if}
<style>
h4{font:600 14px/20px var(--ui-font);margin:24px 0 12px}p{font:12px/1.6 var(--ui-font);color:var(--muted)}label{display:grid;gap:8px;margin:12px 0;font:500 12px/18px var(--ui-font)}label :global(div),label :global(textarea){width:100%;min-width:0}.skill-check{margin:16px 0;padding:16px;border:1px solid var(--line);border-radius:var(--ui-radius-panel);background:var(--surface)}[role=alert]{color:var(--danger)}
</style>
