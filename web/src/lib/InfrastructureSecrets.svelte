<script>
  import {onMount} from 'svelte';
  import PageSearch from './PageSearch.svelte';
  import {matchesPageSearch} from './page-search.js';
  let {searchQuery = $bindable('')} = $props();
  let secrets = $state(null), busy = $state(true), error = $state(''), notice = $state('');
  let name = $state(''), value = $state(''), editing = $state(null), removing = $state(null);
  let revealed = $state({});
  const matches = $derived(secrets?.filter(secret => matchesPageSearch(searchQuery, secret.name, secret.reference, secret.configured ? 'Configured' : 'Missing value')) ?? []);
  async function toggleValue(secret) {
    if (revealed[secret.name] !== undefined) {delete revealed[secret.name]; return;}
    busy = true; error = '';
    try {
      const response = await fetch('/api/infrastructure/secrets', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'reveal',name:secret.name}), cache:'no-store'
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || 'Could not reveal secret.');
      revealed[secret.name] = result.value;
    } catch (failure) {error = failure.message;}
    finally {busy = false;}
  }
  function reset() {name = ''; value = ''; editing = null;}
  function edit(secret) {editing = secret; name = secret.name; value = ''; notice = '';}
  async function request(payload) {
    busy = true; error = ''; notice = ''; revealed = {};
    try {
      const response = await fetch('/api/infrastructure/secrets', payload ? {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)
      } : {cache:'no-store'});
      const result = await response.json();
      if (!response.ok) throw Error(result.error || 'Could not update secrets.');
      secrets = result.secrets;
      if (payload) {reset(); removing = null; notice = payload.action === 'remove' ? 'Secret removed.' : 'Secret saved. Restart affected services to use the new value.';}
    } catch (failure) {error = failure.message;}
    finally {busy = false;}
  }
  onMount(() => {void request();});
</script>

<section class="secrets" aria-labelledby="secrets-heading" aria-busy={busy}>
  <h2 id="secrets-heading" class="sr-only">Secrets</h2>
  <div class="collection-toolbar"><PageSearch bind:query={searchQuery} label="Search secrets"/><button disabled={busy} onclick={()=>request()}>Refresh</button></div>
  <p>Private values for integrations. Only names and references are shared with agents.</p>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if notice}<p role="status">{notice}</p>{/if}
  {#if busy && !secrets}<p role="status">Reading secret names…</p>{/if}
  {#if secrets}
    <div class="secret-list">
      {#if matches.length}<div class="secret-columns" aria-hidden="true"><span>Name / reference</span><span>Status</span><span>Value</span><span>Actions</span></div>{/if}
      {#each matches as secret (secret.name)}
        <div class="secret-row">
          <div class="identity"><strong>{secret.name}</strong><code>{secret.reference}</code></div><span class="secret-state">{secret.configured ? 'Configured' : 'Missing value'}</span>
            {#if secret.configured}<div class="secret-value"><code aria-label={`Value of ${secret.name}`}>{revealed[secret.name] ?? '********'}</code><button disabled={busy} aria-label={`${revealed[secret.name] !== undefined ? 'Hide' : 'Show'} ${secret.name}`} aria-pressed={revealed[secret.name] !== undefined} onclick={()=>toggleValue(secret)}>{revealed[secret.name] !== undefined ? 'Hide' : 'Show'}</button></div>{:else}<span class="secret-state">—</span>{/if}
          <div class="actions"><button disabled={busy} onclick={()=>edit(secret)}>Replace</button><button disabled={busy} onclick={()=>removing=secret.name}>Remove</button></div>
          {#if removing === secret.name}<div class="removal"><p>Remove this secret? Integrations referencing it will fail until it is configured again.</p><div class="actions"><button disabled={busy} onclick={()=>removing=null}>Cancel</button><button class="danger" disabled={busy} onclick={()=>request({action:'remove',name:secret.name,confirmation:true})}>Confirm removal</button></div></div>{/if}
        </div>
      {:else}<p role="status">{searchQuery.trim() ? 'No matching secrets.' : 'No secrets configured. Add one below.'}</p>{/each}
    </div>
    <form onsubmit={event=>{event.preventDefault();request({action:'save',name,value});}}>
      <h3>{editing ? 'Replace secret' : 'Add secret'}</h3>
      <label>Name<input required pattern="[A-Za-z_][A-Za-z0-9_]*" bind:value={name} disabled={busy || !!editing} autocomplete="off" placeholder="MY_API_TOKEN"/></label>
      <label>{editing ? 'New value' : 'Value'}<input type="password" required bind:value autocomplete="new-password" disabled={busy} placeholder="Secret value"/></label>
      <p>Stored in a private file on this Mac, not encrypted. Values stay hidden until you choose Show.</p>
      <div class="actions">{#if editing}<button type="button" disabled={busy} onclick={reset}>Cancel</button>{/if}<button class="primary" disabled={busy} type="submit">{busy ? 'Saving…' : 'Save secret'}</button></div>
    </form>
  {/if}
</section>

<style>
  .secrets{font:13px/20px var(--ui-font)}
  .secrets{container-type:inline-size;}
  h2,h3{margin:0;font:600 14px/20px var(--ui-font)}
  p{margin:8px 0 12px;color:var(--muted);max-width:75ch}.error{color:var(--danger)}
  .secret-list{border:1px solid var(--line);border-radius:var(--ui-radius-control);overflow:hidden}.secret-list>p{padding:12px 16px}
  .secret-columns,.secret-row{display:grid;grid-template-columns:minmax(0,1.2fr) 110px minmax(0,1fr) auto;gap:16px;align-items:center;padding:12px 16px}
  .secret-columns{background:var(--canvas);color:var(--muted);font:500 12px/18px var(--ui-font);border-bottom:1px solid var(--line)}.secret-columns>span:last-child{text-align:right}
  .secret-state{color:var(--muted);font-size:12px}
  .secret-row+.secret-row{border-top:1px solid var(--line)}
  .identity{display:grid;gap:2px;min-width:0;flex:1}.identity strong,.identity code{overflow-wrap:anywhere}.identity span{font-size:12px;color:var(--muted)}
  .secret-value{display:flex;align-items:flex-start;gap:12px;min-width:0}.secret-value code{flex:1;min-width:0;white-space:pre-wrap;user-select:text}
  code{font:12px/20px ui-monospace,monospace;background:transparent;padding:0}
  button{padding:7px 12px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface);color:var(--ink);font:500 12px/18px var(--ui-font);white-space:nowrap}
  button:hover:not(:disabled){background:var(--surface-raised)}button:disabled{opacity:.6}
  button.primary{background:var(--ink);color:var(--canvas);border-color:var(--ink)}button.primary:hover:not(:disabled){background:#d0d0d0;border-color:#d0d0d0}button.danger{color:var(--danger)}
  form{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;max-width:800px;margin-top:24px}form h3,form p,form .actions{grid-column:1/-1}form p{margin:0;font-size:12px}
  label{display:grid;gap:8px;font-size:12px}
  input{width:100%;min-width:0;box-sizing:border-box;padding:8px 10px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface);color:var(--ink);font:13px/20px var(--ui-font)}
  .actions{display:flex;gap:8px;justify-content:flex-end}.removal{grid-column:1/-1}
  @container(max-width:760px){.secret-columns{display:none}.secret-row{grid-template-columns:minmax(0,1fr) auto;gap:8px 12px}.secret-value{grid-column:1}.secret-row>.actions{grid-column:2}.secret-state{justify-self:end}}
  @container(max-width:520px){form{grid-template-columns:minmax(0,1fr)}}
</style>
