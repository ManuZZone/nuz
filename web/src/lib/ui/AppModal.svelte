<script>
  import { Modal } from 'flowbite-svelte';
  import { fade } from 'svelte/transition';
  let { children, class: className = '', onclose, ...props } = $props();
  let open = $state(false);
  export function showModal() { open = true; }
  export function close() { open = false; }
  function motion(node, options) {
    return fade(node, {...options, duration:window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:140});
  }
</script>
<Modal bind:open dismissable={false} outsideclose transition={motion} {onclose} {...props} class={'modal '+className} classes={{body:'modal-body'}}>
  {@render children?.()}
</Modal>
