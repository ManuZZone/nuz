<script>
  import Icon from './Icon.svelte';
  import ChatContent from './ChatContent.svelte';
  let {command, status, output = ''} = $props();
  const label = $derived(({completed:'Finished',failed:'Failed',interrupted:'Stopped'})[status] || 'Running');
</script>
<details class="chat-operation">
  <summary><Icon name="terminal" size={14}/><span>{label}</span><code title={command}>{command}</code></summary>
  <ChatContent text={output || (status === 'running' || status === 'inProgress' ? 'Waiting for output…' : 'No output recorded.')} format="code" language="text"/>
</details>
<style>
.chat-operation{margin:10px 0;font:11px/1.6 var(--ui-font);color:var(--muted)}summary{display:flex;flex-wrap:wrap;align-items:center;gap:8px;cursor:pointer;padding:10px 0;border-bottom:1px solid var(--line)}summary :global(svg){flex-shrink:0}code{flex:1 1 180px;min-width:0;max-width:100%;padding:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
</style>
