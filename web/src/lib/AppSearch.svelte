<script>
  import Icon from './Icon.svelte';
  import AppModal from './ui/AppModal.svelte';
  let { entries, workspaces, choose } = $props();
  let modal, controller;
  const categoryIcons = {Page:'app', Setting:'settings', Workspace:'layers', Integration:'workflow', Activity:'clock', Chat:'chat'};
  let query = $state(''), chats = $state([]), loading = $state(false), error = $state('');
  const results = $derived.by(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return [...entries, ...chats].filter(({label,category,detail}) => {
      const text = [label,category,detail].join(' ').toLowerCase();
      return terms.every(term => text.includes(term));
    });
  });

  export async function open(initialQuery = '') {
    controller?.abort();
    const request = new AbortController();
    controller = request;
    query = initialQuery; chats = []; error = ''; loading = true;
    modal.showModal();
    try {
      const response = await fetch('/settings/chat/titles', {
        method:'POST', headers:{'Content-Type':'application/json'}, signal:request.signal,
        body:JSON.stringify({slugs:workspaces.map(workspace => workspace.slug)}),
      });
      if (!response.ok) throw Error('Chat titles are unavailable.');
      const {titles} = await response.json();
      if (controller !== request) return;
      chats = titles.map(({slug,id,title}) => ({
        label: id === 'default' && workspaces.find(workspace => workspace.slug === slug)?.operator ? 'Workspace agent' : title,
        category:'Chat', detail:slug, slug, chatId:id,
      }));
    } catch (failure) {
      if (controller === request && failure.name !== 'AbortError') error = failure.message;
    } finally {
      if (controller === request) loading = false;
    }
  }

  function close() { controller?.abort(); }
  function go(result) { modal.close(); choose(result); }
</script>

<AppModal bind:this={modal} class="app-search-dialog" aria-labelledby="app-search-title" onclose={close}>
  <form class="search-bar" onsubmit={event=>{event.preventDefault();if(results[0])go(results[0]);}}>
    <h2 id="app-search-title" class="sr-only">Search</h2>
    <span class="search-symbol"><Icon name="search" size={20}/></span>
    <input type="search" bind:value={query} aria-label="Search" placeholder="Search NuZ…" autocomplete="off"/>
    <button type="button" class="icon-button" aria-label="Close search" onclick={()=>modal.close()}><Icon name="close" size={16}/></button>
  </form>
  <div class="search-results">
    {#if !query.trim()}
      <div class="search-empty"><p>Search pages, settings, workspaces, integrations, activity and chat titles.</p></div>
    {:else if !results.length && !loading}
      <div class="search-empty" role="status"><strong>No matching results</strong><p>Try a different name or a shorter search.</p></div>
    {/if}
    {#if results.length}
      <ul aria-label="Search results">
        {#each results as result}
          <li>
            <button type="button" class="search-result" onclick={()=>go(result)}>
              <span class="result-icon"><Icon name={categoryIcons[result.category]} size={16}/></span>
              <span class="result-copy"><strong>{result.label}</strong>{#if result.detail}<small>{result.detail}</small>{/if}</span>
              <small class="result-category">{result.category}</small>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    {#if query.trim() && loading}<p class="search-status" role="status">Loading chat titles…</p>{/if}
    {#if error}<p class="search-status search-error" role="status">{error}</p>{/if}
  </div>
</AppModal>

<style>
  :global(dialog.app-search-dialog) {width:min(640px,calc(100vw - 32px));max-width:none;max-height:calc(100dvh - 32px);overflow:hidden;}
  :global(dialog.app-search-dialog .modal-body) {padding:0;}
  .search-bar {display:flex;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid var(--line);}
  .search-symbol {display:grid;place-items:center;flex:none;color:var(--overlay-accent);}
  :global(dialog.app-search-dialog) .search-bar input {flex:1;min-height:32px;padding:4px;border:0;background:transparent;color:var(--ink);font:500 14px/20px var(--ui-font);}
  .search-bar input::placeholder {color:var(--muted);}
  .search-bar button {flex:none;}
  .search-results {max-height:min(440px,calc(100dvh - 112px));overflow:auto;overscroll-behavior:contain;padding:8px;}
  .search-results ul {display:grid;gap:2px;margin:0;padding:0;list-style:none;}
  :global(dialog.app-search-dialog) .search-results li > button.search-result {display:grid;grid-template-columns:28px minmax(0,1fr) auto;align-items:center;gap:10px;width:100%;min-height:44px;padding:6px 10px;border:0;background:transparent;text-align:left;color:var(--ink);}
  :global(dialog.app-search-dialog) .search-results li > button.search-result:is(:hover,:focus-visible) {background:var(--overlay-accent-soft);}
  .result-icon {display:grid;place-items:center;width:28px;height:28px;border-radius:var(--ui-radius-icon);background:transparent;color:var(--muted);}
  .result-copy {min-width:0;overflow-wrap:anywhere;}
  .result-copy strong {display:block;font:500 13px/20px var(--ui-font);}
  .search-result small {display:block;color:var(--muted);font:11px/16px var(--ui-font);}
  .result-category {white-space:nowrap;}
  .search-empty {padding:14px 12px 16px;}
  .search-empty strong {display:block;margin-bottom:4px;font-weight:600;}
  .search-empty p,.search-status {margin:0;color:var(--muted);}
  .search-status {padding:8px 12px;font:12px/18px var(--ui-font);}
  .search-error {color:var(--overlay-danger);}
</style>
