<script>
  import { Badge } from 'flowbite-svelte';
  import Icon from './Icon.svelte';
  import PageSearch from './PageSearch.svelte';
  import {matchesPageSearch} from './page-search.js';
  let {cleanups = [], connected, searchQuery = $bindable('')} = $props();
  const matches = $derived(cleanups.filter(job => matchesPageSearch(searchQuery, job.slug, job.message, job.status, ...(job.events ?? []).map(event => event.message))));
</script>
<div class="layout panel-layout direct-navigation">
  <section class="activity-page" aria-label="Activity">
    <div class="collection-toolbar"><PageSearch bind:query={searchQuery} label="Search activity"/><p>{matches.length} {matches.length === 1 ? 'activity' : 'activities'}</p></div>
      <ul class="activity-feed" aria-label="Workspace activity">
        {#each matches as job}
          <li class="activity-entry">
            <details class="activity-log"><summary><span class="operation-state-icon" class:complete={job.status === 'complete'} class:failed={job.status === 'failed'}><Icon name={job.status === 'complete' ? 'check' : job.status === 'failed' ? 'warning' : 'clock'} size={16}/></span><span class="activity-content"><span class="activity-identity"><strong>{job.slug}</strong><Badge color={job.status==='complete'?'green':job.status==='failed'?'red':'dark'} class={`modal-state ${job.status==='complete'?'healthy':job.status==='failed'?'failed':''}`}>{job.status}</Badge></span><span class="activity-message">{job.message}</span></span><span class="activity-log-label">Progress log<Icon name="chevron-right" size={14}/></span></summary><div class="activity-events">{#each job.events || [] as event}<p>{event.message}</p>{/each}</div></details>
          </li>
        {:else}<li class="activity-empty">{searchQuery.trim() ? 'No matching activity.' : 'No activity to show.'}</li>{/each}
      </ul>
    {#if !connected}<span class="connection-pill"><i></i>Offline</span>{/if}
  </section>
</div>
<style>
.activity-feed{margin:0;padding:0;border:1px solid var(--line);border-radius:var(--ui-radius-control);overflow:hidden;list-style:none;}
.activity-content{display:flex;flex-direction:column;gap:2px;min-width:0;}
.activity-page{container-type:inline-size;}
.activity-entry{min-width:0;}
.activity-entry+.activity-entry{border-top:1px solid var(--line);}
.activity-identity{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;min-width:0;}
.activity-identity strong{font:600 13px/20px var(--ui-font);color:var(--ink);overflow-wrap:anywhere;}
.activity-feed :global(.modal-state){flex:none;white-space:nowrap;}
.activity-feed :global(.modal-state.healthy){background:var(--success-surface);color:var(--success);}
.activity-feed :global(.modal-state.failed){background:var(--danger-surface);color:var(--danger);}
.activity-message{min-width:0;color:var(--muted);font:13px/21px var(--ui-font);overflow-wrap:anywhere;}
.activity-log summary{display:grid;grid-template-columns:28px minmax(0,1fr) auto;align-items:start;gap:12px;min-height:68px;padding:12px 16px;list-style:none;color:var(--muted);cursor:pointer;font:12px/20px var(--ui-font);}
.activity-log summary:hover{background:var(--canvas);}
.activity-log-label{display:flex;align-items:center;gap:6px;align-self:center;white-space:nowrap;}
@container(max-width:520px){.activity-log summary{grid-template-columns:28px minmax(0,1fr);}.activity-log-label{grid-column:2;justify-self:start;}}
.activity-log summary::-webkit-details-marker{display:none;}
.activity-log summary:hover{color:var(--ink);}
.activity-log[open] .activity-log-label :global(svg){transform:rotate(90deg);}
.activity-events{max-height:320px;overflow:auto;margin:0 16px 16px 56px;padding:4px 12px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--canvas);}
.activity-events p{margin:8px 0;color:var(--ink);font:12px/20px var(--ui-font);overflow-wrap:anywhere;}
.activity-empty{padding:32px 0;color:var(--muted);font:13px/21px var(--ui-font);}
</style>
