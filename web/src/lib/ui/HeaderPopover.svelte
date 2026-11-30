<script>
  import { onMount } from 'svelte';
  import { Popover } from 'flowbite-svelte';
  import { fade } from 'svelte/transition';
  let { children, trigger, close, placement = 'bottom-end', ...props } = $props();
  let open=$state(false);
  onMount(()=>{open=true;});
  function motion(node, options) {
    return fade(node, {...options,duration:window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:120});
  }
</script>
<Popover {...props} bind:isOpen={open} triggeredBy={trigger} trigger="click" triggerDelay={0} arrow={false} {placement} strategy="fixed" offset={10} class="header-menu menu" classes={{content:'popover-body'}} role="region" transition={motion} onkeydown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true);}}} onclose={()=>close(false)}>
  {@render children?.()}
</Popover>
