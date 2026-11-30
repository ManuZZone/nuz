<script module>
  const segmenter = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
</script>

<script>
  import {untrack} from 'svelte';
  import ChatContent from './ChatContent.svelte';

  let {text = '', user = false, failed = false, children, streaming = false, onreveal} = $props();
  let visibleText = $state('');
  let wasStreaming = false;

  $effect(() => {
    if (user) return;
    const target = text;
    const animate = streaming || wasStreaming;
    wasStreaming = streaming;
    const prefix = untrack(() => visibleText);
    if (!animate || target === prefix || !target.startsWith(prefix)) {
      visibleText = target;
      return;
    }
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches || document.hidden) {
      visibleText = target;
      return;
    }

    const pending = [...segmenter.segment(target.slice(prefix.length))];
    // Spread each burst across at most one active poll interval without rerendering Markdown on every frame.
    const stepMs = 32;
    const duration = Math.min(pending.length * stepMs, 320);
    const start = performance.now();
    function cleanup() {
      clearInterval(timer);
      motion.removeEventListener('change', flushIfInactive);
      document.removeEventListener('visibilitychange', flushIfInactive);
    }
    function flushIfInactive() {
      if (!motion.matches && !document.hidden) return;
      cleanup();
      visibleText = target;
      onreveal?.();
    }
    const timer = setInterval(() => {
      const count = Math.min(pending.length, Math.ceil(pending.length * (performance.now() - start) / duration));
      const last = pending[count - 1];
      visibleText = target.slice(0, prefix.length + last.index + last.segment.length);
      onreveal?.();
      if (count === pending.length) cleanup();
    }, stepMs);
    motion.addEventListener('change', flushIfInactive);
    document.addEventListener('visibilitychange', flushIfInactive);
    return cleanup;
  });
</script>
<article class="chat-message" class:user aria-label={user ? 'Your message' : 'Agent reply'}>
  <div>
    {#if user}<div class="chat-text">{text}</div>{:else}<ChatContent text={visibleText}/>{/if}
    {@render children?.()}
    {#if failed}<small>Not delivered. Check the error below before trying again.</small>{/if}
  </div>
</article>
<style>
.chat-message{display:flex;margin:12px 0;font:13px/1.5 var(--ui-font)}.chat-message.user{justify-content:flex-end}.chat-message.user>div{flex:0 1 auto;max-width:90%;padding:8px 12px;border-radius:var(--ui-radius-panel);background:var(--surface-raised)}.chat-message:not(.user)>div{padding:0}.chat-message>div{min-width:0;flex:1}.chat-text{white-space:pre-wrap;overflow-wrap:anywhere}.chat-message small{color:var(--danger)}
</style>
