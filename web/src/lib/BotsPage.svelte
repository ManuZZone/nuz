<script>
  import {untrack} from 'svelte';
  import Icon from './Icon.svelte';
  import PageSearch from './PageSearch.svelte';
  import BotConversation from './BotConversation.svelte';
  import {botAvatars,botStatusLabel} from './bot-avatars.js';
  import {navigate} from './app-navigation.js';
  import {matchesPageSearch} from './page-search.js';
  let {bots,loadError='',botId=null,editing=false,reviewVersion=0,onChanged,searchQuery=$bindable('')}=$props();
  const bot=$derived(bots?.find(item=>item.id===botId));
  const creating=$derived(botId==='new');
  const matches=$derived((bots||[]).filter(item=>matchesPageSearch(searchQuery,item.name,item.specialty,botStatusLabel(item.status))));
  let name=$state(''),specialty=$state(''),instructions=$state(''),avatar=$state(botAvatars[0].src);
  let initialized=$state(false),saving=$state(false),error=$state(''),readingImage=$state(false);
  $effect(()=>{
    if(!initialized&&bot&&editing){
      untrack(()=>{name=bot.name;specialty=bot.specialty;instructions=bot.instructions;avatar=bot.avatar;initialized=true;});
    }
  });
  async function chooseImage(event){
    const file=event.currentTarget.files[0];if(!file)return;
    error='';readingImage=true;
    try{
      if(!['image/png','image/jpeg','image/gif','image/webp'].includes(file.type)||file.size>2*1024*1024)throw Error('Choose a PNG, JPEG, GIF or WebP image up to 2 MB.');
      avatar=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Could not read this image.'));reader.readAsDataURL(file);});
    }catch(failure){error=failure.message;}finally{readingImage=false;event.target.value='';}
  }
  async function save(event){
    event.preventDefault();if(saving||readingImage)return;saving=true;error='';
    try{
      const response=await fetch('/settings/bots',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:creating?'create':'edit',id:botId,name,specialty,instructions,avatar})});
      const data=await response.json();if(!response.ok)throw Error(data.error||'Could not save bot.');
      onChanged(data.bot);navigate('/bots/'+data.bot.id);
    }catch(failure){error=failure.message;}finally{saving=false;}
  }
</script>
<div class="bots-surface">
{#if loadError}<p class="bots-error" role="alert">{loadError}</p>{/if}
{#if creating || (editing&&bot)}
  <section class="bot-profile" aria-labelledby="bot-profile-heading">
    <h1 id="bot-profile-heading" class="sr-only">{creating?'Create bot':'Edit '+bot.name}</h1>
    <form onsubmit={save}>
      <div class="profile-intro"><h2>{creating?'Define your specialist':'Bot profile'}</h2><p>Give your bot a clear specialty and instructions. Each bot has its own persistent conversation.</p></div>
      <fieldset disabled={saving||readingImage}>
        <legend>Identity</legend>
        <div class="avatar-field"><img class="avatar-preview" src={avatar} alt="Selected bot avatar" width="64" height="64"/><div><div class="avatar-options" role="group" aria-label="Bot avatar">{#each botAvatars as option}<button type="button" aria-label={option.name+' avatar'} aria-pressed={avatar===option.src} onclick={()=>avatar=option.src}><img src={option.src} alt="" width="36" height="36"/></button>{/each}</div><label class="image-upload">Upload image<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onchange={chooseImage}/></label><span class="field-help">PNG, JPEG, GIF or WebP · up to 2 MB</span></div></div>
        <div class="profile-fields"><label>Name<input required maxlength="80" bind:value={name} placeholder="Research assistant" autocomplete="off"/></label><label>Specialty<input required maxlength="180" bind:value={specialty} placeholder="Technical research and source analysis" autocomplete="off"/></label></div>
        <label class="instructions">Instructions<textarea required maxlength="12000" rows="9" bind:value={instructions} placeholder="Describe what this bot knows, how it should work, and what a good result looks like."></textarea></label>
      </fieldset>
      <div class="scope-note"><Icon name="bolt" size={18}/><div><strong>Global · {bot?.harness||'Your configured agent'}</strong><p>Can use your tools, files and commands outside workspaces. This is not a sandbox. Your requests authorize the work they describe, without duplicate confirmations. The bot asks when information is missing or a destructive operation falls outside your request. Tools retain your configured permissions. Work continues while the NuZ runtime is open; interrupted tasks do not restart automatically.</p></div></div>
      {#if error}<p class="bots-error" role="alert">{error}</p>{/if}
      <footer><button type="button" class="secondary" disabled={saving} onclick={()=>navigate(creating?'/bots':'/bots/'+botId)}>Cancel</button><button class="primary" type="submit" disabled={saving||readingImage}>{saving?'Saving…':creating?'Create bot':'Save changes'}</button></footer>
    </form>
  </section>
{:else if botId}
  {#if bot}<BotConversation {bot} {reviewVersion}/>{:else if bots}<div class="bots-empty"><h1>Bot not found</h1><p>This bot is not available in this NuZ profile.</p><a href="/bots" onclick={event=>{event.preventDefault();navigate('/bots');}}>Back to Bots</a></div>{:else}<p class="bots-loading" role="status">Loading bot…</p>{/if}
{:else}
  <section class="bots-page" aria-labelledby="bots-heading">
    <h1 id="bots-heading" class="sr-only">Bots</h1>
    <div class="collection-toolbar"><PageSearch bind:query={searchQuery} label="Search bots"/><p>{matches.length} {matches.length===1?'bot':'bots'}</p></div>
    {#if !bots}<p role="status">Loading bots…</p>
    {:else if bots.length}
      <div class="bots-list"><div class="bot-columns" aria-hidden="true"><span>Bot</span><span>Specialty</span><span>Status</span><span></span></div>
      {#each matches as item (item.id)}<a class="bot-row" href={'/bots/'+item.id} onclick={event=>{event.preventDefault();navigate('/bots/'+item.id);}}><span class="bot-identity"><img src={item.avatar} alt="" width="36" height="36"/><span><strong>{item.name}</strong><small>Global · {item.harness}</small></span></span><span class="bot-specialty">{item.specialty}</span><span class="bot-state" class:waiting={item.status==='waiting'} class:failed={['failed','interrupted'].includes(item.status)}>{botStatusLabel(item.status)}</span><Icon name="chevron-right" size={16}/></a>{:else}<p class="no-matches">No bots match your search.</p>{/each}
      </div>
    {:else}<div class="bots-empty"><Icon name="bot" size={32}/><h2>Your specialists, ready for a task</h2><p>Create a bot with its own expertise and instructions. Assign work, carry on elsewhere in NuZ, and receive a notification when it needs you or finishes.</p><button class="primary" type="button" onclick={()=>navigate('/bots/new')}><Icon name="plus" size={16}/> Create bot</button></div>{/if}
  </section>
{/if}
</div>
<style>
.bots-surface{container-type:inline-size;display:flex;flex:1;flex-direction:column;min-width:0;min-height:0;width:100%;overflow:hidden;}.bots-page,.bot-profile{flex:1;min-height:0;box-sizing:border-box;}
.bots-page{width:100%;padding:16px 24px;overflow:auto;container-type:inline-size;}.collection-toolbar{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:12px;}.collection-toolbar p{margin:0;color:var(--muted);font-size:12px;}.bots-list{border:1px solid var(--line);border-radius:var(--ui-radius-control);overflow:hidden;}.bot-columns,.bot-row{display:grid;grid-template-columns:minmax(180px,1fr) minmax(140px,1fr) 150px 16px;align-items:center;gap:20px;padding:12px 16px;}.bot-columns{background:var(--canvas);color:var(--muted);font-size:12px;}.bot-row{min-height:76px;border-top:1px solid var(--line);color:var(--ink);text-decoration:none;}.bot-row:hover{background:var(--surface-raised);}.bot-identity{display:flex;align-items:center;gap:12px;min-width:0;}.bot-identity img{flex:none;border-radius:var(--ui-radius-control);object-fit:cover;}.bot-identity strong,.bot-identity small{display:block;overflow-wrap:anywhere;}.bot-identity strong{font-size:13px;font-weight:600;}.bot-identity small,.bot-specialty,.bot-state{font-size:12px;color:var(--muted);}.bot-specialty{overflow-wrap:anywhere;}.waiting{color:#d9b37b;}.failed,.bots-error{color:var(--danger);}.bots-error,.bots-loading{padding:12px 24px;margin:0;}.bots-empty{display:flex;flex-direction:column;align-items:flex-start;gap:16px;max-width:560px;margin:48px auto;padding:24px;}.bots-empty h1,.bots-empty h2{margin:0;font-size:20px;font-weight:600;}.bots-empty p{margin:0;color:var(--muted);font-size:13px;line-height:1.7;}.no-matches{padding:24px;color:var(--muted);}.bot-profile{width:100%;overflow:auto;padding:24px;}.bot-profile form{max-width:760px;margin:0 auto;}.profile-intro{margin-bottom:24px;}.profile-intro h2{font-size:16px;margin:0 0 8px;}.profile-intro p,.field-help{color:var(--muted);font-size:12px;line-height:1.6;}.profile-intro p{margin:0;}fieldset{margin:0;padding:0;border:0;}legend{font-size:13px;font-weight:600;margin-bottom:12px;}.avatar-field{display:flex;gap:16px;align-items:center;margin-bottom:24px;}.avatar-preview{object-fit:cover;border-radius:12px;flex:none;}.avatar-options{display:flex;gap:8px;margin-bottom:8px;}.avatar-options button{padding:3px;border:1px solid transparent;border-radius:var(--ui-radius-control);background:transparent;cursor:pointer;}.avatar-options button[aria-pressed=true]{border-color:var(--ink);}.avatar-options img{border-radius:6px;}.image-upload{position:relative;display:inline-block;font-size:12px;text-decoration:underline;text-underline-offset:3px;cursor:pointer;}.image-upload input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;}.image-upload:focus-within{outline:2px solid var(--color-primary);outline-offset:3px;}.field-help{display:block;margin-top:4px;}.profile-fields{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px;}.profile-fields label,.instructions{display:flex;flex-direction:column;gap:8px;font-size:13px;font-weight:500;}input:not([type=file]),textarea{width:100%;box-sizing:border-box;background:var(--canvas);color:var(--ink);border:1px solid var(--line);border-radius:var(--ui-radius-control);font:13px/20px var(--ui-font);padding:10px 12px;}textarea{resize:vertical;min-height:160px;}.scope-note{display:flex;gap:12px;padding:16px 0;margin-top:12px;}.scope-note :global(svg){flex:none;margin-top:3px;color:var(--muted);}.scope-note strong{font-size:12px;font-weight:600;}.scope-note p{margin:4px 0 0;font-size:12px;line-height:1.6;color:var(--muted);}footer{display:flex;justify-content:flex-end;gap:8px;padding-top:16px;border-top:1px solid var(--line);}.primary,.secondary{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:34px;padding:6px 12px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface);color:var(--ink);font:500 12px/20px var(--ui-font);cursor:pointer;}.primary{background:var(--ink);color:var(--canvas);border-color:var(--ink);}.primary:hover{opacity:.85;}.secondary:hover{background:var(--surface-raised);}button:disabled{opacity:.5;cursor:default;}button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid var(--color-primary);outline-offset:2px;}
@container(max-width:720px){.bot-columns{display:none;}.bot-row{grid-template-columns:minmax(0,1fr) auto 16px;gap:8px 12px;}.bot-identity{grid-column:1;grid-row:1;}.bot-state{grid-column:2;grid-row:1;}.bot-row>:global(svg){grid-column:3;grid-row:1;}.bot-specialty{grid-column:1/-1;padding-left:48px;}.bot-row:first-of-type{border-top:0;}}
@media(max-width:760px){.bots-page,.bot-profile{padding:16px;}.profile-fields{grid-template-columns:1fr;}.bots-empty{margin:24px auto;padding:16px;}}
</style>
