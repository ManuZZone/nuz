<script>
  import {onMount} from 'svelte';
  import {Button} from 'flowbite-svelte';
  import Icon from '$lib/Icon.svelte';
  import HeaderPopover from '$lib/ui/HeaderPopover.svelte';

  let {slug, status, workspace, previewAvailable, open, toggle, close, showAgent} = $props();
  const storageKey = $derived('application.workspace-health.dismissed.' + slug);
  let dismissed = $state(''), report = $state(null), loading = $state(false);
  let loadError = $state(''), actionError = $state(''), asking = $state(false);
  onMount(() => { dismissed = localStorage.getItem(storageKey) || ''; });
  const incident = $derived(status?.incident);
  const observationTime = $derived(status?.latest?.at || '');
  const stoppedServices = $derived((workspace?.services || []).filter(service => service.status !== 'running'));
  const verificationPending = $derived(!!workspace?.running && !workspace?.ready);
  const processProblem = $derived(workspace?.status === 'failed' || (!!workspace?.running && stoppedServices.length > 0));
  const warning = $derived(processProblem || verificationPending || (!!incident && dismissed !== incident.id));
  const dateFormat = new Intl.DateTimeFormat(undefined, {dateStyle: 'short', timeStyle: 'short'});
  const labels = {ok: 'No issues found', warning: 'Needs attention', paused: 'Workspace stopped'};

  $effect(() => {
    if (!open) return;
    // Use the observation timestamp, not the whole dashboard object, as the refresh key.
    const query = new URLSearchParams({slug, observation: observationTime});
    const controller = new AbortController();
    loading = true;
    loadError = '';
    fetch('/api/workspace-health?' + query, {cache: 'no-store', signal: controller.signal})
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw Error(data.error || 'Could not load workspace health.');
        if (!controller.signal.aborted) report = data;
      })
      .catch(error => { if (!controller.signal.aborted) loadError = error.message; })
      .finally(() => { if (!controller.signal.aborted) loading = false; });
    return () => controller.abort();
  });
  function dismiss() {
    dismissed = incident.id;
    localStorage.setItem(storageKey, dismissed);
    close(true);
  }
  async function diagnose() {
    asking = true;
    actionError = '';
    try {
      const response = await fetch('/settings/session', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: 'operator-health', slug, chatId: 'default', incidentId: incident.id}),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || 'Could not reach the Workspace agent.');
      if (open) { showAgent(); close(false); }
    } catch (error) { actionError = error.message; }
    finally { asking = false; }
  }
</script>

<button type="button" id="workspace-health-toggle" class="health-trigger" class:warning aria-expanded={open} aria-controls={open ? 'workspace-health-menu' : undefined} onclick={toggle}>
  <Icon name={warning ? 'warning' : 'clock'} size={15}/><span>{processProblem ? 'Service issue' : verificationPending ? 'Verification required' : warning ? 'Needs attention' : 'Health'}</span>
</button>
{#if open}
  <HeaderPopover id="workspace-health-menu" trigger="#workspace-health-toggle" placement="bottom-end" {close} aria-label="Workspace health">
    <div class="health-panel">
      <div class="health-heading"><strong>Workspace health</strong><span>Probes every 5 min</span></div>
      <div class="health-log" aria-label="Current workspace state">
        <strong>Current workspace state</strong>
        <p>{workspace?.running ? 'Supervisor is running.' : 'Supervisor is stopped.'}</p>
        {#if stoppedServices.length}<p role="status">Services not running: {stoppedServices.map(service => service.name || service.id).join(', ')}.</p>{/if}
        <p>{workspace?.ready ? 'Integration verification is valid.' : 'Integration verification is not current. This does not mean the application is offline.'}</p>
        {#if previewAvailable}<p>Preview service processes are running. Reachability is reported by the periodic probes below.</p>{/if}
        {#if observationTime}<p>Last periodic observation: {dateFormat.format(new Date(observationTime))}. It may predate the current state.</p>{:else}<p>No periodic observation yet.</p>{/if}
      </div>
      {#if incident}
        <div class="health-incident" aria-label="Current warnings">
          {#each incident.warnings as item}
            <p><strong>{item.label}</strong><br/>{item.message}</p>
          {/each}
          <div class="health-actions">
            {#if status?.operator}<Button color="alternative" size="sm" disabled={asking} onclick={diagnose}>{asking ? 'Sending…' : 'Ask Workspace agent'}</Button>{/if}
            <Button color="alternative" size="sm" disabled={dismissed === incident.id || asking} onclick={dismiss}>{dismissed !== incident.id ? 'Dismiss warning' : 'Dismissed'}</Button>
          </div>
          {#if actionError}<p role="alert">{actionError}</p>{/if}
        </div>
      {/if}
      <div class="health-log" aria-label="Observation log" aria-busy={loading}>
        <strong>Observation log</strong>
        {#if loadError}<p role="alert">{loadError}</p>
        {:else if !report?.history?.length}<p role="status">{loading ? 'Loading…' : 'Waiting for the first observation.'}</p>
        {:else}
          {#each report.history as entry (entry.at)}
            <details>
              <summary><span>{labels[entry.state]}</span><time datetime={entry.at}>{dateFormat.format(new Date(entry.at))}</time></summary>
              {#if entry.checks.length}
                <ul>{#each entry.checks as item}<li><strong>{item.label}:</strong> {item.message}</li>{/each}</ul>
              {:else}<p>No service checks were run.</p>{/if}
            </details>
          {/each}
        {/if}
      </div>
    </div>
  </HeaderPopover>
{/if}

<style>
  .health-trigger{display:inline-flex;align-items:center;gap:5px;flex:none;padding:4px 7px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface);color:var(--ink);font:500 12px/18px var(--ui-font);cursor:pointer}
  .health-trigger:hover,.health-trigger[aria-expanded='true']{border-color:var(--muted)}
  .health-trigger:focus-visible,summary:focus-visible{outline:2px solid var(--color-primary);outline-offset:2px}
  .health-trigger.warning{border-color:#66502e;background:#302718;color:#e8c581}
  .health-panel{width:min(360px,calc(100vw - 24px));color:var(--ink);font:12px/18px var(--ui-font)}
  .health-heading,.health-incident,.health-log{padding:10px 14px}
  .health-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid var(--line)}
  .health-heading span,time{color:var(--muted)}
  .health-incident{max-height:32vh;overflow:auto;background:#302718;color:#e8c581;border-bottom:1px solid #66502e}
  .health-incident p+p{margin-top:8px}
  .health-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
  .health-log{max-height:min(36vh,290px);overflow:auto}
  .health-log>strong{display:block;margin-bottom:5px}
  .health-log p{color:var(--muted)}
  details{padding:6px 0;border-top:1px solid var(--line)}
  summary{cursor:pointer}
  time{float:right;font-variant-numeric:tabular-nums}
  ul{margin:5px 0 0;padding-left:18px}
</style>
