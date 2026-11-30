<script>
  import { Button } from 'flowbite-svelte';
  import { onMount } from 'svelte';
  let { slug } = $props();
  let url = $state(''), error = $state(''), busy = $state(false);
  async function open() {
    busy = true; error = '';
    try {
      const response = await fetch('/api/editor/open', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({slug}) });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Unable to start editor.');
      url = data.url;
    } catch (e) { error = e.message; }
    finally { busy = false; }
  }
  onMount(() => { void open(); });
</script>
<div class="ide">
  {#if url}<iframe src={url} title={`VS Code — ${slug}`} allow="clipboard-read; clipboard-write"></iframe>
  {:else}<div class="status" role="status">{error || 'Starting VS Code…'}{#if error}<Button color="alternative" size="sm" disabled={busy} onclick={open}>Retry</Button>{/if}</div>{/if}
</div>
<style>
  .ide {position:relative;width:100%;height:100%;min-height:0;background:#1f1f1f}
  iframe {position:absolute;inset:0;width:100%;height:100%;border:0}
  .status {padding:20px;color:#aaa;font-size:12px;display:flex;gap:12px;align-items:center}
</style>
