<script>
  import { Button, Dropdown, DropdownItem } from 'flowbite-svelte';
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';
  let { slug, options, value, disabled, change } = $props();
  let open = $state(false), restoring = false;
  function restoreFocus(){restoring=true;document.getElementById(id)?.focus({preventScroll:true});queueMicrotask(()=>restoring=false);}
  const uid=$props.id();
  const id = 'workspace-view-' + uid.replaceAll(':','');
  const label = $derived(options.find(v => v.id === value)?.label || 'Workspace view');
  async function keyboard(event) {
    if (event.key==='Escape') {
      event.preventDefault();event.stopPropagation();
      restoreFocus();open=false;
    } else if (['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
      event.preventDefault();open=true;await tick();
      const items=[...document.querySelectorAll('#'+id+'-menu [role=menuitemradio]')];
      const current=items.indexOf(document.activeElement);
      const index=event.key==='Home'?0:event.key==='End'?items.length-1:(current+(event.key==='ArrowUp'?-1:1)+items.length)%items.length;
      items[index]?.focus();
    }
  }
  function choose(view) {change(view);restoreFocus();open=false;}
</script>
<div class="workspace-view-control" onfocusincapture={event=>{if(restoring)event.stopPropagation();}}>
<Button {id} color="alternative" size="xs" class="view-toggle button" aria-label={'Workspace view '+slug} title={label} aria-haspopup="menu" aria-expanded={open} {disabled} onkeydown={keyboard}><Icon name="app" /></Button>
<Dropdown id={id+'-menu'} triggeredBy={'#'+id} bind:isOpen={open} triggerDelay={0} placement="bottom-end" strategy="fixed" offset={8} role="menu" class="menu workspace-view-menu" aria-label={'Views for '+slug} onkeydown={keyboard}>
  <div class="menu-label">Workspace view</div>
  <ul class="menu-list">
    {#each options as option}
      <DropdownItem class="menu-item" role="menuitemradio" aria-checked={value===option.id} onclick={()=>choose(option.id)}>
        <Icon name="app" />
        <span>{option.label}</span>{#if value===option.id}<Icon name="check" size={15} />{/if}
      </DropdownItem>
    {/each}
  </ul>
</Dropdown>

</div>
