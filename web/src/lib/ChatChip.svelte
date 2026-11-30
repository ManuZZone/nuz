<script>
  import { Button, Dropdown, DropdownItem } from 'flowbite-svelte';
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';
  let { label, options, value, disabled, change, remove, placement = 'top-end' } = $props();
  let open = $state(false), restoring = false;
  function restoreFocus(){restoring=true;document.getElementById(id)?.focus({preventScroll:true});queueMicrotask(()=>restoring=false);}
  const uid=$props.id();
  const id = 'chat-chip-' + uid.replaceAll(':','');
  const selectedLabel = $derived(options.find(v => v.id === value)?.label || label);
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
  function removeOption(event, option){event.preventDefault();event.stopPropagation();open=false;remove?.(option);}
</script>
<div class="chat-chip-control" onfocusincapture={event=>{if(restoring)event.stopPropagation();}}>
<Button {id} type="button" color="alternative" size="xs" class="chat-chip" aria-label={label} title={selectedLabel} aria-haspopup="menu" aria-expanded={open} {disabled} onkeydown={keyboard}><span>{selectedLabel}</span><Icon name="chevron-down" size={12}/></Button>
<Dropdown id={id+'-menu'} triggeredBy={'#'+id} bind:isOpen={open} triggerDelay={0} {placement} strategy="fixed" offset={8} role="menu" class="menu chat-chip-menu" aria-label={label+' options'} onkeydown={keyboard}>
  <div class="menu-label">{label}</div>
  <ul class="menu-list">
    {#each options as option}
      {#if remove}
      <li class="chat-option-row">
        <button type="button" class="menu-item chat-option-select" role="menuitemradio" aria-checked={value===option.id} onclick={()=>choose(option.id)}><span>{option.label}</span>{#if value===option.id}<Icon name="check" size={15}/>{/if}</button>
        {#if option.removable!==false}<button type="button" class="chat-option-remove" aria-label={`Delete ${option.label}`} title={`Delete ${option.label}`} onclick={event=>removeOption(event,option)}><Icon name="trash" size={14}/></button>{/if}
      </li>
      {:else}
      <DropdownItem class="menu-item" role="menuitemradio" aria-checked={value===option.id} onclick={()=>choose(option.id)}><span>{option.label}</span>{#if value===option.id}<Icon name="check" size={15}/>{/if}</DropdownItem>
      {/if}
    {/each}
  </ul>
</Dropdown>

</div>
<style>.chat-option-row{display:flex;align-items:center;gap:8px}.chat-option-select{flex:1;min-width:0;display:flex;justify-content:space-between;gap:12px}.chat-option-select>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.chat-option-remove{display:inline-grid;place-items:center;padding:3px;border:0;border-radius:var(--ui-radius-icon);background:transparent;color:var(--danger);cursor:pointer}.chat-option-remove:hover{background:var(--danger-surface)}.chat-option-remove:focus-visible{outline:2px solid var(--danger);outline-offset:1px}</style>