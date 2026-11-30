<script>
  import {page} from '$app/state';
  import {onMount} from 'svelte';
  import Icon from '../Icon.svelte';
  let previousEntry=$state(null);
  onMount(()=>{
    const navigation=window.navigation;
    if(!navigation)return;
    const update=()=>{const previous=navigation.entries()[navigation.currentEntry.index-1];previousEntry=previous?.url&&new URL(previous.url).origin===location.origin?previous.key:null;};
    update();navigation.addEventListener('currententrychange',update);
    return ()=>navigation.removeEventListener('currententrychange',update);
  });
</script>
<button type="button" class="app-back" aria-label="Back to previous NuZ page" title="Back" disabled={!previousEntry && !(page.state.nuzDepth > 0)} onclick={()=>previousEntry ? window.navigation.traverseTo(previousEntry) : history.back()}><Icon name="back" size={18}/></button>
<style>
.app-back{display:grid;place-items:center;flex-shrink:0;width:30px;height:30px;padding:5px;border:0;border-radius:var(--ui-radius-icon);background:transparent;color:var(--muted);box-shadow:none}.app-back:hover:not(:disabled){background:var(--surface-raised);color:var(--ink)}.app-back:disabled{opacity:.45}
</style>
