<script>
  import {Button, Textarea} from 'flowbite-svelte';
  let {definition=$bindable(),disabled=false}=$props();
  function enable() {
    definition.skill = '# Prepare this workspace\n\nUse nuz_workspace inspect and exec to read the selected repositories and their development documentation. Determine the preparation steps, resources, services, previews and meaningful readiness checks needed for this project. Do not assume a framework or service topology. Configure the plan and checks, run each required resource and step, start the workspace supervisor, then verify. Diagnose and repair failures without weakening checks. Do not modify other workspaces or perform destructive changes without authorization. If requirements or credentials are missing, stop and report the blocker. Only NuZ verification can mark the workspace ready.';
    definition.checks = [];
  }
</script>
<section class="operational-skill">
  <h4>Workspace setup</h4>
  <p>The skill is the set of instructions the agent follows to prepare this project. Describe the setup steps and how to confirm the environment is ready.</p>
  {#if definition.skill===undefined}
    <Button color="alternative" {disabled} onclick={enable}>Add setup instructions</Button>
  {:else}
    <label>Setup instructions (skill)<Textarea rows={12} bind:value={definition.skill} {disabled}/></label>
    <p>The workspace agent runs these instructions with your host permissions during workspace preparation. Saving them does not change existing workspaces.</p>
    <label>Saved preparation<Textarea rows={10} value={definition.preparation || ''} oninput={event=>definition.preparation=event.currentTarget.value} {disabled}/></label>
    <p>Reusable resource references, private configuration-file paths and preparation policies. Never enter secret values. The workspace agent reads the latest saved context on preparation and resume; it reuses existing resources and records new references here.</p>
    <div class="readiness-summary" aria-label="Readiness requirements">
      <h4>When a workspace is ready</h4>
      <p>The workspace agent determines the setup and checks from these instructions and the actual repositories when preparing a workspace.</p>
      <p>NuZ runs the checks before marking the workspace ready. The workspace agent must fix failed checks, not remove them.</p>
    </div>
  {/if}
</section>
<style>
label :global(div){width:100%;min-width:0}label :global(textarea){display:block;width:100%;min-width:0;box-sizing:border-box;font:12px/20px ui-monospace,monospace}
.operational-skill{margin-top:24px;padding:24px 0 0;border:0;border-top:1px solid var(--line);border-radius:0;background:transparent}h4{margin:0 0 8px;font:600 14px/20px var(--ui-font)}p{margin:12px 0;font:12px/20px var(--ui-font);color:var(--muted)}label{display:grid;gap:8px;margin:12px 0;font:500 12px/18px var(--ui-font)}.readiness-summary{margin-top:24px;padding:16px;border:1px solid var(--success-border);border-radius:var(--ui-radius-panel);background:var(--success-surface)}.readiness-summary ul{margin:0;padding-left:20px;list-style:disc;font:13px/22px var(--ui-font)}.readiness-summary li::first-letter{text-transform:uppercase}[role=alert]{color:var(--danger)}
</style>
