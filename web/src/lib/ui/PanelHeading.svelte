<script>
  import { Button } from 'flowbite-svelte';
  import Icon from '../Icon.svelte';
  let { title, description, icon = 'settings', close } = $props();
</script>
<div class="panel-heading">
  <div class="panel-emblem"><Icon name={icon} size={21} /></div>
  <div class="panel-titles"><h2>{title}</h2></div>
  <Button color="alternative" size="sm" type="button" class="icon-button" aria-label={'Close ' + title.toLowerCase()} onclick={close}><Icon name="close" size={18} /></Button>
</div>
