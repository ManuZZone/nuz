<script>
  import {onMount} from 'svelte';
  let {status}=$props();
  let now=$state(Date.now());
  onMount(()=>{const timer=setInterval(()=>now=Date.now(),1000);return()=>clearInterval(timer);});
  function remaining(expiry){
    const seconds=Math.ceil(expiry-now/1000);
    if(seconds<=0)return 'Expired';
    const minutes=Math.ceil(seconds/60),hours=Math.floor(minutes/60);
    return hours ? `${hours}h ${minutes%60}m` : `${minutes}m`;
  }
  const stale=$derived(status?.stale || !status?.valid_until || now/1000>=status.valid_until);
  const observation=$derived(status?.observed_at ? 'Observed '+new Date(status.observed_at*1000).toLocaleString() : 'No observation yet');
</script>
{#if status && (status.items?.length || status.error || stale)}
  <div class="workspace-status" aria-label="Workspace status">
    <div class="status-items" tabindex="0" role="group" aria-label="Integration status data">
      {#each status.items || [] as item (item.id)}
        <span class="status-chip" class:stale={stale} data-state={stale ? 'unknown' : item.expires_at && item.expires_at<=now/1000 ? 'error' : item.state} title={observation+(item.expires_at ? ' · Expires '+new Date(item.expires_at*1000).toLocaleString() : '')}>
          <span>{item.label}</span><strong>{item.expires_at ? remaining(item.expires_at) : item.value}</strong>
        </span>
      {/each}
    </div>
    {#if status.error || stale}<p role="status" title={observation}>{status.error || 'Outdated data · waiting for the collector'}</p>{/if}
  </div>
{/if}
<style>
.workspace-status{flex:1;min-width:0;margin-left:auto;overflow:hidden;font:11px/18px var(--ui-font)}.status-items{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none}.status-items::-webkit-scrollbar{display:none}.status-items:empty{display:none}.status-chip:first-child{margin-left:auto}.status-chip{display:inline-flex;align-items:center;gap:6px;flex-shrink:0;padding:3px 7px;border:1px solid var(--line);border-radius:var(--ui-radius-badge);color:var(--muted)}.status-chip strong{font-weight:500;color:var(--ink);white-space:nowrap;font-variant-numeric:tabular-nums}.status-chip[data-state=ok] strong{color:var(--success)}.status-chip[data-state=warning] strong{color:#8a590d}.status-chip[data-state=error] strong{color:var(--danger)}.status-chip.stale strong{color:var(--muted)}p{margin:4px 0 0;color:var(--muted)}
</style>
