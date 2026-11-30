<script>
  import { Button, Dropdown, DropdownItem, Input } from 'flowbite-svelte';
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';
  let { value=$bindable(''), options=[], disabled=false, loading=false, label='Base branch', onchange }=$props();
  let query=$state(''),open=$state(false),search=$state(null);
  const uid=$props.id();
  const id='branch-'+uid.replaceAll(':','');
  let restoring=false;
  function restoreFocus(){restoring=true;document.getElementById(id)?.focus({preventScroll:true});queueMicrotask(()=>restoring=false);}
  const filtered=$derived(options.filter(option=>option.toLowerCase().includes(query.trim().toLowerCase())));
  $effect(()=>{if(open){query='';tick().then(()=>search?.focus());}});
  function choose(option){if(onchange)onchange(option);else value=option;restoreFocus();open=false;}
  function keyboard(event) {
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();restoreFocus();open=false;}
    else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key) && event.target!==search){
      event.preventDefault();const items=[...document.querySelectorAll('#'+id+'-options [role=option]')],index=items.indexOf(document.activeElement);
      items[event.key==='Home'?0:event.key==='End'?items.length-1:(index+(event.key==='ArrowUp'?-1:1)+items.length)%items.length]?.focus();
    }
  }
</script>
<div class="branch-select" onfocusincapture={event=>{if(restoring)event.stopPropagation();}}>
  <Button {id} color="alternative" size="sm" class="branch-trigger button" {disabled} aria-label={label} aria-haspopup="listbox" aria-expanded={open} onkeydown={event=>{if(event.key==='ArrowDown'){event.preventDefault();open=true;}}}>
    <Icon name="branch" size={15}/><span>{loading?'Loading branches…':value||'Select a branch'}</span><Icon name="chevron-down" size={14}/>
  </Button>
  <Dropdown triggeredBy={'#'+id} bind:isOpen={open} triggerDelay={0} placement="bottom-start" strategy="fixed" offset={6} role="region" class="menu branch-menu" aria-label={'Choose '+label} onkeydown={keyboard}>
    <Input type="search" bind:elementRef={search} bind:value={query} size="sm" aria-label={'Search '+label} placeholder="Search branches…" autocomplete="off" onkeydown={event=>{keyboard(event);if(event.key==='ArrowDown'){event.preventDefault();document.querySelector('#'+id+'-options [role=option]')?.focus();}else if(event.key==='Enter' && filtered.length){event.preventDefault();choose(filtered[0]);}}}/>
    <div class="menu-label">Branches <span>{filtered.length}</span></div>
    <ul id={id+'-options'} class="option-list" role="listbox" aria-label={label}>
      {#each filtered as option}
        <DropdownItem role="option" aria-selected={value===option} class="menu-item" onclick={()=>choose(option)}><span>{option}</span>{#if option===value}<Icon name="check" size={14}/>{/if}</DropdownItem>
      {:else}<li class="menu-empty">No matching branches.</li>{/each}
    </ul>
  </Dropdown>
</div>
