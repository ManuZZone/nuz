<script>
  import ThinkingOrb from './ThinkingOrb.svelte';
  let {phase = 'working', label = 'Working'} = $props();
</script>
<div class="agent-activity" role="status" aria-live="polite"><ThinkingOrb size={18} {phase} {label}/><span>{label}</span></div>
<style>
.agent-activity{display:flex;align-items:center;gap:8px;min-height:28px;padding:8px 0;color:var(--muted);font:500 12px/18px var(--ui-font)}
</style>
