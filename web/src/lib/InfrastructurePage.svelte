<script>
  import {onMount} from 'svelte';
  import {Tabs, TabItem} from 'flowbite-svelte';
  import Icon from './Icon.svelte';
  import PageSearch from './PageSearch.svelte';
  import InfrastructureSecrets from './InfrastructureSecrets.svelte';
  import AppModal from './ui/AppModal.svelte';
  import {matchesPageSearch} from './page-search.js';
  let {searchQuery = $bindable('')} = $props();
  let confirmation, pending = $state(null), operating = $state(null), actionError = $state('');
  const actions = [
    {id:'start', label:'Start', progress:'Starting', states:['created','exited']},
    {id:'stop', label:'Stop', progress:'Stopping', states:['running']},
    {id:'restart', label:'Restart', progress:'Restarting', states:['running']},
  ];
  let snapshot = $state(null), busy = $state(true), error = $state(''), updated = $state(null);
  let controller;
  const labels = {'not-created':'Not created', running:'Running', exited:'Stopped', created:'Created', restarting:'Restarting', paused:'Paused', dead:'Dead', removing:'Removing'};
  const matches = $derived(snapshot?.services.filter(service => matchesPageSearch(searchQuery, service.name, service.container, service.image, labels[service.status] || service.status, service.health, ...service.ports.map(port => `${port.host}:${port.port} ${port.target}`))) ?? []);
  async function refresh() {
    controller = new AbortController();
    busy = true;
    error = '';
    try {
      const response = await fetch('/api/infrastructure', {cache:'no-store', signal:controller.signal});
      if (!response.ok) throw Error('Could not read shared infrastructure. Check that Docker and NuZ are running, then refresh.');
      snapshot = await response.json();
      updated = new Date().toLocaleTimeString();
    } catch (failure) {
      if (failure.name !== 'AbortError') {error = failure.message; snapshot = null;}
    } finally {busy = false;}
  }
  async function operate(service, action, confirm = false) {
    operating = {service, action};
    actionError = '';
    try {
      const response = await fetch('/api/infrastructure', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:action.id, containerId:service.id, confirm}),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw Error(result.error || 'The shared service operation failed.');
      await refresh();
    } catch (failure) {actionError = `${service.name}: ${failure.message}`;}
    finally {operating = null;}
  }
  function requestAction(service, action) {
    if (action.id === 'start') {void operate(service, action); return;}
    pending = {service, action};
    confirmation.showModal();
  }
  function confirmAction() {
    const {service, action} = pending;
    confirmation.close();
    void operate(service, action, true);
  }
  onMount(() => {void refresh(); return () => controller?.abort();});
</script>

{#snippet services()}
  <div>
    <div class="collection-toolbar"><PageSearch bind:query={searchQuery} label="Search services"/><div class="service-tools"><p role="status">{operating ? operating.action.progress+' '+operating.service.name+'…' : busy ? 'Reading container status…' : updated && !error ? 'Last read at '+updated : ''}</p><button class="infrastructure-refresh" type="button" disabled={busy || !!operating} onclick={refresh}><Icon name="refresh" size={16}/>{busy ? 'Reading…' : 'Refresh'}</button></div></div>
    <div class="read-progress" class:reading={busy} aria-hidden="true"></div>
    <div class="infrastructure-content" aria-busy={busy}>
      {#if error}
        <p class="error" role="alert">{error}</p>
      {:else if busy && !snapshot}
        <div class="loading-table" aria-hidden="true">
          <div class="loading-heading"><span></span></div>
          {#each [1,2,3,4] as row}
            <div class="loading-row"><div><span></span><span class="detail"></span></div><span></span><span></span><span></span></div>
          {/each}
        </div>
      {:else if snapshot}
        <div class="service-table" tabindex="0" role="region" aria-label="Shared services">
          <table>
            <caption class="sr-only">Shared Docker services</caption>
            <thead><tr><th scope="col">Service</th><th scope="col">Container state</th><th scope="col">Healthcheck</th><th scope="col">Published ports</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {#each matches as service (service.id)}
                <tr>
                  <th scope="row"><strong>{service.name}</strong><code>{service.container || 'No container found'}</code>{#if service.image}<small>{service.image}</small>{/if}</th>
                  <td class="service-state"><span class="compact-label">Container state</span><span class="state" class:running={service.status==='running'} class:failed={['dead','exited'].includes(service.status)}>{labels[service.status] || service.status}</span></td>
                  <td class="service-health"><span class="compact-label">Healthcheck</span><span class:healthy={service.health==='healthy'} class:error={service.health==='unhealthy'}>{service.health || (service.container ? 'Not configured' : 'Not available')}</span></td>
                  <td class="service-ports"><span class="compact-label">Published ports</span>{#each service.ports as port}<code>{port.host.includes(':') ? `[${port.host}]` : port.host}:{port.port} → {port.target}</code>{:else}<span class="muted">None published</span>{/each}</td>
                  <td class="service-operations">
                    <div class="service-actions">
                      {#each actions as action (action.id)}
                        <button type="button" aria-label={action.label+' '+service.name} disabled={busy || !!operating || !service.container || !action.states.includes(service.status)} onclick={()=>requestAction(service, action)}>{action.label}</button>
                      {/each}
                    </div>
                  </td>
                </tr>
              {:else}
                <tr><td colspan="5" class="modal-empty" role="status">{searchQuery.trim() ? 'No matching services.' : 'No services configured.'}</td></tr>
              {/each}
            </tbody>
          </table>
        </div>
        <div class="installation"><span>Shared installation</span><code>{snapshot.directory}</code></div>
      {/if}
    </div>
    {#if actionError}<p class="error" role="alert">{actionError}</p>{/if}
  </div>
{/snippet}

<section class="settings-surface infrastructure-page" aria-labelledby="infrastructure-heading">
  <h1 id="infrastructure-heading" class="sr-only">Infrastructure</h1>
  <div class="settings-content infrastructure-body">
    <Tabs class="infrastructure-tabs" classes={{content:'infrastructure-tab-content'}} divider={false} aria-label="Infrastructure">
      <TabItem title="Services" open>{@render services()}</TabItem>
      <TabItem title="Secrets"><InfrastructureSecrets bind:searchQuery/></TabItem>
    </Tabs>
  </div>
</section>

<AppModal bind:this={confirmation} class="confirm-dialog" aria-labelledby="service-confirmation-title" onclose={()=>{pending=null;}}>
  {#if pending}
    <h2 id="service-confirmation-title">{pending.action.label} {pending.service.name}?</h2>
    <p>This service is shared. Workspaces that depend on it may be interrupted.</p>
    <div class="modal-actions service-actions">
      <button type="button" onclick={()=>confirmation.close()}>Cancel</button>
      <button type="button" class="confirm-operation" onclick={confirmAction}>{pending.action.label}</button>
    </div>
  {/if}
</AppModal>

<style>
  .infrastructure-page {container-type:inline-size;max-width:none;margin:0;width:100%;}
  .infrastructure-body {gap:var(--page-gap);}
  .compact-label {display:none;}
  .infrastructure-page :global(.infrastructure-tabs) {align-self:stretch;flex:none;gap:16px;margin:0;padding:0;border-bottom:1px solid var(--line);list-style:none;}
  .infrastructure-page :global(.infrastructure-tabs li) {list-style:none;}
  .infrastructure-page :global(.infrastructure-tabs button) {min-height:36px;padding:6px 2px;border:0;border-bottom:2px solid transparent;border-radius:0;background:transparent;color:var(--muted);font:500 13px/20px var(--ui-font);}
  .infrastructure-page :global(.infrastructure-tabs button:hover) {background:var(--surface-raised);color:var(--ink);}
  .infrastructure-page :global(.infrastructure-tabs button[aria-selected=true]) {border-bottom-color:var(--ink);background:transparent;color:var(--ink);}
  .infrastructure-page :global(.infrastructure-tab-content) {flex:none;min-width:0;margin:0;padding:0;border-radius:0;background:transparent;}
  .read-progress {height:3px;flex-shrink:0;overflow:hidden;opacity:0;}
  .read-progress.reading {opacity:1;}
  .read-progress:not(.reading)::after {animation-play-state:paused;}
  .loading-table {border:1px solid var(--line);border-radius:var(--ui-radius-panel);overflow:hidden;}
  .loading-heading {padding:16px;}
  .loading-heading span {max-width:160px;}
  .loading-row {display:grid;grid-template-columns:2fr 1fr 1fr 1.5fr;gap:32px;padding:24px 16px;border-top:1px solid var(--line);}
  .loading-table span {display:block;height:12px;border-radius:4px;background:var(--line);animation:loading-pulse 1.4s ease-in-out infinite alternate;}
  .loading-row .detail {margin-top:12px;width:75%;height:8px;}
  @keyframes loading-pulse {to {opacity:.4;}}
  @media(prefers-reduced-motion:reduce) {.loading-table span {animation:none;}}
  .infrastructure-content {font:13px/20px var(--ui-font);}
  .service-tools{display:flex;align-items:center;justify-content:flex-end;gap:12px;min-width:0;}
  .service-tools p{font:12px/18px var(--ui-font);}
  .collection-toolbar{flex-wrap:wrap;}
  .infrastructure-refresh{display:inline-flex;align-items:center;gap:8px;min-height:36px;padding:7px 12px;border:1px solid #444;border-radius:6px;background:transparent;color:var(--ink);font:500 12px/20px var(--ui-font);}
  .infrastructure-refresh:hover:not(:disabled){background:var(--surface-raised);}
  p {margin:0;color:var(--muted);max-width:75ch;}
  .muted {color:var(--muted);}
  .service-table {overflow:auto;border:1px solid var(--line);border-radius:var(--ui-radius-control);}
  .service-actions {display:flex;gap:6px;}
  .service-actions button {min-height:32px;padding:5px 8px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface);color:var(--ink);font:500 12px/18px var(--ui-font);}
  .service-actions button:hover:not(:disabled) {background:var(--surface-raised);}
  .service-actions button:disabled {opacity:.5;}
  .service-actions button.confirm-operation {background:#873c39;border-color:var(--danger);color:#fff;}
  .service-actions button.confirm-operation:hover {background:#873c39;}
  table {width:100%;border-collapse:collapse;text-align:left;font-size:12px;}
  caption {text-align:left;padding:12px 16px;font-size:14px;font-weight:600;}
  th,td {padding:10px 12px;vertical-align:middle;border-top:1px solid var(--line);}
  thead th {padding-block:12px;background:var(--canvas);color:var(--muted);font-weight:500;white-space:nowrap;}
  tbody tr:hover{background:var(--canvas);}
  tbody th {min-width:180px;font-weight:400;}
  strong {font-size:14px;line-height:22px;font-weight:600;color:var(--ink);}
  code {display:block;background:transparent;padding:0;border:0;color:var(--muted);font:11px/19px ui-monospace,monospace;overflow-wrap:anywhere;}
  td code {white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--ink);}
  small {display:block;color:var(--muted);font-size:11px;overflow-wrap:anywhere;}
  .state {display:inline-block;border-radius:var(--ui-radius-badge);padding:2px 7px;background:var(--surface-raised);color:var(--ink);white-space:nowrap;}
  .state.running {background:var(--success-surface);color:var(--success);}
  .state.failed {background:var(--danger-surface);color:var(--danger);}
  .healthy {color:var(--success);}
  .error {color:var(--danger);}
  .installation {display:flex;flex-wrap:wrap;gap:8px 24px;margin-top:24px;color:var(--muted);font-size:12px;}
  @container(max-width:900px) {
    .service-table table,.service-table tbody {display:block;}
    .service-table thead {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}
    .service-table tr {display:grid;grid-template-columns:minmax(0,1fr) minmax(120px,.6fr);gap:8px 16px;padding:12px 16px;border-top:1px solid var(--line);}
    .service-table tr:first-child {border-top:0;}
    .service-table th,.service-table td {min-width:0;padding:0;border:0;}
    .service-table th {grid-column:1;grid-row:1;}
    .service-state {grid-column:2;grid-row:1;}
    .service-ports {grid-column:1;grid-row:2;overflow:auto;}
    .service-health {grid-column:2;grid-row:2;}
    .service-operations {grid-column:1/-1;grid-row:3;}
    .service-operations .service-actions {justify-content:flex-end;}
    .compact-label {display:block;margin-bottom:2px;color:var(--muted);font:12px/18px var(--ui-font);}
    .service-table .modal-empty {grid-column:1/-1;}
    .installation {gap:8px;}
  }
  @container(max-width:440px) {
    .service-table tr {grid-template-columns:minmax(0,1fr);}
    .service-table th,.service-state,.service-health,.service-ports,.service-operations {grid-column:1;grid-row:auto;}
    .service-operations .service-actions {justify-content:flex-start;}
  }
  @media(max-width:700px) {.infrastructure-body {padding:16px;}}
</style>
