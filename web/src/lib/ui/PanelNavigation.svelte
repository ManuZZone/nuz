<script>
  import { Button } from 'flowbite-svelte';
  import Icon from '../Icon.svelte';
  let { label, items, value = $bindable(), change } = $props();
</script>
<nav class="panel-navigation" aria-label={label}>
  {#each items as item}
    <Button color="alternative" size="sm" type="button" class={`nav-item ${value===item.id?'active':''}`} aria-current={value===item.id?'page':undefined} onclick={() => {value=item.id;change?.(item.id);}}>
      <Icon name={item.icon || 'app'} size={17} /><span>{item.label}</span>
    </Button>
  {/each}

</nav>
