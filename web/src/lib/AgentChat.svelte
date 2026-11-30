<script>
  import {Button,Textarea,Modal} from 'flowbite-svelte';
  import {tick,untrack} from 'svelte';
  import Icon from './Icon.svelte';
  import ThinkingOrb from './ThinkingOrb.svelte';
  import ChatContent from './ChatContent.svelte';
  import ChatMessage from './ChatMessage.svelte';
  import ChatOperation from './ChatOperation.svelte';
  import ChatActivity from './ChatActivity.svelte';
  import ChatChip from './ChatChip.svelte';
  import BotRequest from './BotRequest.svelte';
  import RegionCapture from './RegionCapture.svelte';
  let regionCapture=$state();
  const general=$derived(slug==='@global');
  let {slug,session,openTerminal,revealChat,standalone=false,bot=null,chatId=$bindable('default')}=$props();
  let attachments=$state([]),captures=$state([]),uploading=$state(false),uploadError=$state(''),picker=$state();
  let imagePreview=$state(null),imageDialog=$state();
  async function previewImage(file){imagePreview=file;await tick();imageDialog.showModal();}
  const draftKey=(workspace,id)=>'application.chat-draft.'+workspace+':'+id;
  function remember(){
    const key=draftKey(slug,chatId);
    if(draft||attachments.length||captures.length)localStorage.setItem(key,JSON.stringify({draft,attachments,captures}));
    else localStorage.removeItem(key);
  }
  const pendingCaptures=$derived(captures.filter(file=>!file.sent));
  function updateCapture(id,captureComment){captures=captures.map(file=>file.id===id?{...file,captureComment,sent:false}:file);remember();}
  function removeCapture(id){captures=captures.filter(file=>file.id!==id);remember();}
  async function upload(files,captureComment,region){
    if(general||bot||uploading||busy)return false;
    const target=slug,id=chatId,version=generation;uploading=true;uploadError='';
    try{for(const file of files){if((captureComment!==undefined?pendingCaptures:attachments).length>=8)throw Error('Use up to 8 attachments per message.');if(file.size>20*1024*1024)throw Error(file.name+' exceeds 20 MB.');
      const form=new FormData();form.set('slug',target);form.set('chatId',id);form.set('file',file);
      const response=await fetch('/settings/chat/attachments',{method:'POST',body:form});const result=await response.json();if(!response.ok)throw Error(result.error);
      if(version!==generation)return false;
      if(captureComment!==undefined)captures=[...captures,{...result,captureComment,region,sent:false}];
      else attachments=[...attachments,result];
      remember();
    }return true;}catch(e){if(version===generation)uploadError=e.message;return false;}finally{if(version===generation)uploading=false;}
  }
  let switching=false;
  async function switchChat(id){
    if(id===chatId||switching)return;switching=true;remember();
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try{if(feed&&!reduced)await feed.animate([{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(-6px)'}],{duration:120,fill:'forwards'}).finished;
      chatId=id;await tick();
      if(feed){feed.getAnimations().forEach(a=>a.cancel());if(!reduced)feed.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'translateY(0)'}],{duration:180});}
    }finally{switching=false;}
  }
  let deleteTarget=$state(null),deletingChat=$state(false),deleteError=$state('');
  async function deleteConversation(){
    if(!deleteTarget||deletingChat)return;deletingChat=true;deleteError='';
    const target=deleteTarget;
    try{
      const result=await session.perform('delete',{chatId:target.id,confirm:true});
      if(!result)throw Error(session.error||'Could not delete chat.');
      localStorage.removeItem(draftKey(slug,target.id));
      if(chatId===target.id){draft='';attachments=[];captures=[];chatId=result.chats[0].id;}
      deleteTarget=null;
    }catch(e){deleteError=e.message;}finally{deletingChat=false;}
  }
  let newSessionOpen=$state(false),creationError=$state(''),creating=$state(false);
  function newChat(){creationError='';newSessionOpen=true;}
  async function createSession(){
    if(creating)return;creating=true;creationError='';
    try{const result=await session.perform('create',{});if(!result)throw Error(session.error||'Could not create session.');await switchChat(result.chat.id);newSessionOpen=false;await tick();if(result.chat.harness==='command')await openTerminal();}
    catch(e){creationError=e.message;}finally{creating=false;}
  }
  const data=$derived(session.data),error=$derived(session.error),busy=$derived(session.busy);
  const sending=$derived(['send','queue-add','respond'].includes(session.pendingAction));
  const botRequest=$derived(bot?data?.requests?.[0]:null);
  const replyQuestion=$derived(botRequest?.kind==='input'?botRequest.questions?.[0]:null);
  const replyInComposer=$derived(!!replyQuestion&&!replyQuestion.optionsOnly);
  const outbox=$derived(data?.outbox);
  const waitingMessages=$derived(outbox?.waiting||[]);
  const hasQueue=$derived(!!(waitingMessages.length||outbox?.sending));
  let corrections=$state([]);
  const shownCorrections=$derived(outbox?.corrections?.length?outbox.corrections:corrections);
  const chats=$derived(session.chats||[]);
  const systemChat=$derived(chats.find(chat=>chat.operator));
  const personalChats=$derived(chats.filter(chat=>!chat.operator));
  const visibleChat=$derived(personalChats.find(chat=>chat.id===chatId)?.id);
  let chatStrip=$state();
  $effect(()=>{
    if(chatStrip&&visibleChat)chatStrip.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  });
  let draft=$state(''),model=$state(''),effort=$state('low'),feed=$state();
  let generation=0, follow=true;
  let composerInput=$state(),skillMode=$state(''),skills=$state([]),skillLoading=$state(false),skillError=$state(false);
  let activeSkill=$state(-1),shortcut=$state(''),skillRequest=0;
  const componentId=$props.id();
  const skillListId=componentId+'-skills';
  const shortcutKey=$derived(!general&&data?.chatId===chatId&&data.harness?.id==='pi'?'application.chat-skill.'+data.harness.id:'');
  const slashQuery=$derived(/^\/[^\s]*$/.test(draft)?draft.slice(1).toLowerCase():null);
  const shownSkills=$derived(skillMode==='slash'?skills.filter(skill=>skill.name.includes(slashQuery??'')||skill.description?.toLowerCase().includes(slashQuery??'')):skills);
  $effect(()=>{shortcut=shortcutKey?localStorage.getItem(shortcutKey)||'':'';});
  function closeSkills(){++skillRequest;skillMode='';activeSkill=-1;}
  function focusComposer(){composerInput?.focus({preventScroll:true});}
  async function openSkills(mode){
    if(!shortcutKey)return;
    const request=++skillRequest,scope=session.generation;
    skillMode=mode;skills=[];activeSkill=-1;skillLoading=true;skillError=false;
    if(mode!=='slash')focusComposer();
    try{
      const result=await session.request('skills');
      if(request!==skillRequest||scope!==session.generation)return;
      skills=result.skills;
      if(mode==='shortcut'){
        const saved=skills.find(skill=>skill.name===shortcut);
        if(saved)insertSkill(saved);
        else skillMode='configure';
      }
    }catch{if(request===skillRequest&&scope===session.generation){skillError=true;if(mode==='shortcut')skillMode='configure';}}
    finally{if(request===skillRequest&&scope===session.generation)skillLoading=false;}
  }
  async function insertSkill(skill){
    if(skillMode==='configure'){
      localStorage.setItem(shortcutKey,skill.name);shortcut=skill.name;
    }
    const rest=slashQuery===null?draft.replace(/^\/skill:[^\s]+\s*/, ''):'';
    const prefix='/'+skill.name+' ';
    const version=generation;
    draft=prefix+rest;remember();closeSkills();await tick();
    if(version===generation){focusComposer();composerInput?.setSelectionRange(prefix.length,prefix.length);}
  }
  function changeDraft(event){
    const value=event.currentTarget.value;
    draft=value;remember();activeSkill=-1;
    if(shortcutKey&&/^\/[^\s]*$/.test(value)){
      if(skillMode!=='slash')void openSkills('slash');
    }else if(skillMode)closeSkills();
  }
  function dismissSkills(event){
    if(event.key!=='Escape'||!skillMode||event.isComposing)return false;
    event.preventDefault();event.stopPropagation();focusComposer();closeSkills();return true;
  }
  async function composerKey(event){
    if(event.isComposing||dismissSkills(event))return;
    if(skillMode){
      if(!event.shiftKey&&event.key==='Enter'){
        event.preventDefault();
        const skill=shownSkills[Math.max(0,activeSkill)];if(skill)void insertSkill(skill);
        return;
      }
      if(shownSkills.length&&['ArrowDown','ArrowUp'].includes(event.key)){
        event.preventDefault();
        const count=shownSkills.length,step=event.key==='ArrowDown'?1:-1;
        activeSkill=activeSkill<0?(step===1?0:count-1):(activeSkill+step+count)%count;
        await tick();document.getElementById(skillListId+'-'+activeSkill)?.scrollIntoView({block:'nearest'});return;
      }
    }
    if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();send();}
  }
  let canScrollDown=$state(false);
  function measureScroll(){if(feed?.clientHeight)canScrollDown=feed.scrollHeight-feed.scrollTop-feed.clientHeight>60;}
  function handleFeedScroll(){
    follow=feed.scrollHeight-feed.scrollTop-feed.clientHeight<60;
    measureScroll();
  }
  async function followLatest(){
    if(!follow)return;
    await tick();
    if(follow&&feed){feed.scrollTop=feed.scrollHeight;measureScroll();}
  }
  function scrollToLatest(){
    if(!feed)return;
    follow=true;
    feed.scrollTo({top:feed.scrollHeight,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  $effect(()=>{
    const element=feed;if(!element)return;
    const observer=new ResizeObserver(measureScroll);observer.observe(element);
    return ()=>observer.disconnect();
  });
  const harness='Agent';
  const activity=$derived(error||data?.error||data?.status==='disconnected'?'error':data?.requests?.length||data?.status==='approval'?'waiting':data?.status==='connecting'?'connecting':data?.status==='running'?(data.activity&&data.activity!=='idle'?data.activity:'working'):'idle');
  const welcome=$derived(!data?.items?.length&&!data?.diff&&activity==='idle'&&data?.capabilities?.chat!==false);
  const activityLabel=$derived(({thinking:'Thinking',working:'Working',writing:'Writing',executing:'Running tools',compacting:'Compacting context',waiting:'Waiting for your response',connecting:'Connecting',idle:'Ready'})[activity]||'Working');
  const transcript=$derived.by(()=>{
    const entries=[];
    for(const item of data?.items||[]){
      if(['commandExecution','fileChange','mcpToolCall'].includes(item.type)){
        // Keep the first tool's key as calls arrive so an expanded group stays open.
        let group=entries.at(-1);
        if(!group?.tools){
          group={id:item.id,tools:[],running:0,failed:0};
          entries.push(group);
        }
        group.tools.push(item);
        if(item.status==='inProgress'||item.status==='running')group.running++;
        if(item.status==='failed')group.failed++;
      }else if((item.type==='userMessage'||item.type==='agentMessage')&&(messageText(item).trim()||item.attachments?.length)){
        entries.push({id:item.id,item});
      }
    }
    return entries;
  });
  const showActivity=$derived(activity!=='idle'&&activity!=='error');
  const liveToolGroup=$derived(showActivity&&transcript.at(-1)?.tools?transcript.at(-1).id:null);
  const collapsedPreview=$derived.by(()=>{
    if(activity==='idle'||activity==='error')return '';
    const item=[...(data?.items||[])].reverse().find(entry=>['agentMessage','commandExecution','mcpToolCall','fileChange','userMessage'].includes(entry.type));
    let detail='';
    if(item?.type==='agentMessage')detail=messageText(item);
    else if(item?.type==='commandExecution')detail=item.command||'';
    else if(item?.type==='mcpToolCall')detail=[item.server,item.tool].filter(Boolean).join(' · ');
    else if(item?.type==='fileChange')detail=item.changes?.map(change=>change.path).join(', ')||'';
    return activityLabel+(detail?' · '+detail.replace(/\s+/g,' ').trim():'…');
  });
  const running=$derived(data&&['running','approval'].includes(data.status));
  const selectedModel=$derived(data?.models?.find(m=>m.model===model||m.id===model));
  const efforts=$derived(selectedModel?.supportedReasoningEfforts?.map(e=>e.reasoningEffort)||['low','medium','high']);
  const draftScope=$derived(draftKey(slug,chatId));
  $effect(()=>{
    const key=draftScope;++generation;
    const saved=JSON.parse(localStorage.getItem(key)||'null');model='';draft=saved?.draft||'';
    attachments=(saved?.attachments||[]).filter(file=>file.captureComment===undefined);
    captures=[...(saved?.captures||[]),...(saved?.attachments||[]).filter(file=>file.captureComment!==undefined)].filter(file=>!file.sent);
    uploading=false;uploadError='';corrections=[];follow=true;closeSkills();
  });
  let modelInstance;
  $effect(()=>{
    const snapshot=data;
    untrack(()=>{if(snapshot&&(!model||modelInstance!==snapshot.instance)){model=snapshot.model;effort=snapshot.effort;modelInstance=snapshot.instance;}
      void followLatest();});
  });
  async function action(name,extra={}){return !!await session.perform(name,extra);}
  async function send(){
    if(botRequest){
      if(busy||!replyInComposer||!draft.trim())return;
      const text=draft,version=generation;
      const result=await session.perform('respond',{instance:data.instance,id:botRequest.id,answers:{[replyQuestion.id]:text}});
      if(result&&version===generation&&draft===text){draft='';remember();}
      return;
    }
    if(busy||uploading||!data||(bot&&data.integrationReady!==true)||data.status==='disconnected'||(!draft.trim()&&!attachments.length))return;
    const text=draft,files=attachments,version=generation;
    const queued=running||hasQueue;
    if(!queued)follow=true;
    corrections=[];
    const result=await session.perform(queued?'queue-add':'send',{text,model,effort,attachments:files.map(a=>a.id)});
    if(result&&version===generation){
      corrections=result.corrections||[];
      if(draft===text)draft='';
      const sentIds=new Set(files.map(file=>file.id));
      attachments=attachments.filter(file=>!sentIds.has(file.id));
      remember();
    }
  }
  async function sendCaptures(){
    if(busy||uploading||running||hasQueue||!data||data.status==='disconnected'||!pendingCaptures.length)return;
    const batch=[...pendingCaptures],version=generation;
    const text='Screenshot comments (each filename identifies its attached image):\n\n'+batch.map((file,index)=>`${index+1}. ${file.name}\n${file.captureComment}`).join('\n\n');
    follow=true;corrections=[];
    const result=await session.perform('send',{text,model,effort,attachments:batch.map(file=>file.id)});
    if(result&&version===generation){
      corrections=result.corrections||[];
      captures=captures.filter(file=>!batch.some(sent=>sent.id===file.id&&sent.captureComment===file.captureComment));remember();
    }
  }
  function messageText(item){return item.text||item.content?.filter(c=>c.type==='text').map(c=>c.text).join('\n')||'';}
</script>

{#snippet modelControls()}
    {#if data?.capabilities?.chat!==false}<div class="chat-models"><ChatChip label="Model" placement={standalone ? 'top-start' : undefined} options={(data?.models||[]).map(m=>({id:m.model||m.id,label:m.displayName||m.model||m.id}))} value={model} disabled={!data||running||busy} change={id=>{model=id;const m=data.models.find(m=>(m.model||m.id)===id);effort=m?.defaultReasoningEffort||m?.supportedReasoningEfforts?.[0]?.reasoningEffort||'low';}}/><ChatChip label="Reasoning effort" placement={standalone ? 'top-start' : undefined} options={efforts.map(e=>({id:e,label:e.charAt(0).toUpperCase()+e.slice(1)}))} value={effort} disabled={!data||running||busy} change={value=>{effort=value;}}/></div>{/if}
    {#if data?.requests?.length}<Button type="button" color="alternative" size="xs" aria-label="Review agent request" title="Review agent request" onclick={()=>session.review()}><Icon name="warning" size={16}/></Button>
    {:else if data?.status==='disconnected'||error||data?.error}<span class="chat-status" role="status" aria-label="Chat error" title={error||data?.error||'Disconnected'}><Icon name="warning" size={16}/></span>{/if}
{/snippet}

{#snippet chatControls()}
  <div class="chat-controls" data-harness={harness}>
    {#if !standalone}{@render modelControls()}{/if}
    {#if general}
      <div class="chat-switcher">
        {#if !standalone}<Button color="alternative" size="sm" aria-label="New chat" onclick={newChat} disabled={busy||uploading}>＋</Button>{/if}
        <ChatChip label="Select conversation" placement={standalone ? 'bottom-end' : undefined} options={(session.chats||[{id:chatId,title:'Chat 1'}]).map(c=>({id:c.id,label:c.title,removable:!c.operator}))} value={chatId} disabled={busy||uploading} change={switchChat} remove={option=>{deleteError='';deleteTarget={...option};}}/>
        {#if standalone}<Button color="alternative" class="new-chat-control" title="New chat" aria-label="New chat" onclick={newChat} disabled={busy||uploading}><Icon name="pen" size={18}/><span>New chat</span></Button>{/if}
      </div>
    {/if}
  </div>
{/snippet}

<div class="codex-chat" class:standalone-chat={standalone} class:welcome-chat={standalone&&welcome}>
  {#if standalone&&!bot}{@render chatControls()}{/if}
  {#if !general&&!bot}
    <div class="session-tabs" role="group" aria-label="Workspace conversations">
      {#if systemChat}
        <button type="button" class="session-tab-label system-conversation" aria-pressed={chatId===systemChat.id} title="System chat · workspace preparation and health" disabled={busy||uploading} onclick={()=>switchChat(systemChat.id)}>Workspace agent</button>
      {/if}
      <div class="session-tab-list" bind:this={chatStrip}>
        {#each personalChats as chat (chat.id)}
          <div class="session-tab" class:selected={chatId===chat.id}>
            <button type="button" class="session-tab-label" aria-pressed={chatId===chat.id} title={chat.title} disabled={busy||uploading} onclick={()=>switchChat(chat.id)}><span>{chat.title}</span></button>
            <button type="button" class="session-tab-remove" aria-label={'Delete '+chat.title} title={'Delete '+chat.title} disabled={busy||uploading} onclick={()=>{deleteError='';deleteTarget={id:chat.id,label:chat.title};}}><Icon name="trash" size={13}/></button>
          </div>
        {/each}
      </div>
      <button type="button" class="session-tab-add" aria-label="New chat" title="New chat" disabled={busy||uploading} onclick={newChat}><span aria-hidden="true">+</span></button>
    </div>
  {/if}
  {#if data?.capabilities?.chat===false}
  <div class="chat-feed empty"><div class="chat-empty"><Icon name="terminal" size={24}/><strong>{harness}</strong><p>This harness runs in its integrated terminal.</p><Button color="alternative" onclick={openTerminal} disabled={busy}>Open terminal</Button></div></div>
  {:else}
  <div class="chat-feed-shell">
  <div class="chat-feed" data-page-find class:empty={!data?.items?.length} bind:this={feed} onscroll={handleFeedScroll} aria-label="Conversation" role="log">
    {#if !data?.items?.length&&activity==='idle'}
      {#if standalone}
        {#if welcome}<div class="chat-empty chat-welcome"><h2>{bot ? 'Give '+bot.name+' a task' : 'What can I help with?'}</h2><p>{bot ? 'Describe the result you need. Your bot works in the background and notifies you when it needs a response or finishes.' : 'This chat runs without access to workspace repositories or tools.'}</p></div>{/if}
      {:else}
        <div class="chat-empty"><ThinkingOrb size={28} label={harness}/><strong>What would you like to build?</strong><p>{general ? 'Talk with the agent. No repository is selected and tools are disabled.' : 'Ask the agent to explore or change this workspace. Requests for input or approval open in a confirmation dialog.'}</p></div>
      {/if}
    {/if}
    {#each transcript as entry (entry.id)}
      {#if entry.tools}
        {@const live=entry.id===liveToolGroup}
        <details class="tool-group" ontoggle={handleFeedScroll} ontransitionend={measureScroll}>
          <summary>
            {#if live}<span aria-hidden="true"><ThinkingOrb phase={activity} size={18} label={activityLabel}/></span>
            {:else}<Icon name="terminal" size={18}/>{/if}
            <span class="tool-group-label">
              {#if live}<span class="tool-phase" role="status">{activityLabel}</span>{/if}
              <span class="tool-count">{entry.tools.length} {entry.tools.length===1?'tool call':'tool calls'}</span>
              {#if live&&entry.running}<span class="tool-count">· {entry.running} running</span>{/if}
              {#if entry.failed}<span class="tool-count tool-failure">· {entry.failed} failed</span>{/if}
            </span>
            <span class="tool-chevron"><Icon name="chevron-right" size={14}/></span>
          </summary>
          <div class="tool-group-list">
            {#each entry.tools as item (item.id)}
              {#if item.type==='commandExecution'}<ChatOperation command={item.command} status={item.status} output={item.aggregatedOutput}/>
              {:else if item.type==='fileChange'}<details class="chat-operation"><summary><Icon name="editor" size={14}/>{item.changes?.length||0} files changed</summary>{#each item.changes||[] as change}<strong>{change.path}</strong><ChatContent text={change.diff||change.kind?.type||''} format="code" language="diff"/>{/each}</details>
              {:else if item.type==='mcpToolCall'}<details class="chat-operation"><summary><Icon name="process" size={14}/>{item.server} · {item.tool} · {item.status}</summary><ChatContent text={JSON.stringify(item.result||item.error||{},null,2)} format="code" language="json"/></details>{/if}
            {/each}
          </div>
        </details>
      {:else}
        {@const item=entry.item}
        <ChatMessage text={messageText(item)} user={item.type==='userMessage'} failed={item.status==='failed'} streaming={item.type==='agentMessage'&&item.status==='inProgress'&&running} onreveal={followLatest}>
          {#if item.attachments?.length}
            <div class="message-attachments">
              {#each item.attachments as file}
                {#if file.mime.startsWith('image/')}
                  <button type="button" class="message-file image-preview-trigger" aria-label={'Preview '+file.name} aria-haspopup="dialog" onclick={()=>previewImage(file)}>
                    <img src={file.url} alt=""/>
                    <span class="image-filename" aria-hidden="true">{file.name}</span>
                  </button>
                {:else}
                  <a href={file.url} target="_blank" rel="noopener" class="message-file"><span>{file.name}</span></a>
                {/if}
              {/each}
            </div>
          {/if}
        </ChatMessage>
      {/if}
    {/each}
    {#if botRequest}<BotRequest {session} focusReply={focusComposer}/>{/if}
    {#if showActivity&&liveToolGroup===null&&!botRequest}<ChatActivity phase={activity} label={activityLabel}/>{/if}
    {#if data?.diff}<details class="chat-operation"><summary><Icon name="editor" size={14}/>Review changes</summary><ChatContent text={data.diff} format="code" language="diff"/></details>{/if}

  </div>
  {#if canScrollDown}<Button color="alternative" class="chat-scroll-bottom" aria-label="Scroll to latest message" title="Scroll to latest message" onclick={scrollToLatest}>{#if standalone}<Icon name="arrow-down" size={18}/>{:else}<span aria-hidden="true">↓</span>{/if}</Button>{/if}
  </div>
  {#if error||data?.error}<div class="chat-error" role="alert">{error||data.error}{#if data?.status==='disconnected'}<Button size="xs" onclick={()=>action('reconnect')}>Reconnect</Button>{/if}</div>{/if}
  {#if data?.terminalError}<div class="chat-error" role="status">integrated terminal link unavailable: {data.terminalError}. Use the terminal button to retry.</div>{/if}
  {#if shownCorrections.length}
    <div class="chat-corrections" role="status">
      <strong>Corrected before sending</strong>
      <ul>{#each shownCorrections as correction}<li><del>{correction.before}</del> → {correction.after || 'Removed'}</li>{/each}</ul>
    </div>
  {/if}
  {#if attachments.length||uploading||uploadError}<div class="chat-attachments">{#each attachments as file}<div class="attachment-chip">{#if file.mime.startsWith('image/')}<img src={file.url} alt=""/>{:else}<Icon name="attachment" size={16}/>{/if}<span title={file.name}>{file.name}</span><Button color="alternative" size="xs" aria-label={'Remove '+file.name} onclick={()=>{attachments=attachments.filter(a=>a.id!==file.id);remember();}}>×</Button></div>{/each}{#if uploading}<span role="status">Uploading…</span>{/if}{#if uploadError}<span role="alert">{uploadError}</span>{/if}</div>{/if}
  {/if}
  {#if !standalone && (general || data?.capabilities?.chat === false)}{@render chatControls()}{/if}
  {#if hasQueue&&!bot}
    <section class="chat-queue" aria-label="Message queue">
      <div class="chat-queue-head">
        <span role="status"><strong>{waitingMessages.length} queued</strong>{#if outbox.sending} · Sending…{:else if outbox.paused} · Paused{/if}</span>
        {#if outbox.paused&&waitingMessages.length}<button type="button" class="queue-resume" disabled={busy||data.status==='disconnected'} onclick={()=>action('queue-resume')}>Resume</button>{/if}
      </div>
      {#if outbox.error}<p class="queue-error" role="alert">{outbox.error}</p>{/if}
      {#if waitingMessages.length}
        <ol class="chat-queue-list" aria-label="Messages in sending order">
          {#each waitingMessages as message,index (message.id)}
            {@const attachmentLabel=message.attachments.length?`${message.attachments.length} ${message.attachments.length===1?'attachment':'attachments'}`:''}
            <li>
              <div class="queue-message">
                <span class="queue-preview" title={message.text||attachmentLabel}>{message.text.trim()||attachmentLabel}</span>
                {#if message.text.trim()&&attachmentLabel}<span class="queue-attachments" title={attachmentLabel}><Icon name="attachment" size={13}/><span class="sr-only">{attachmentLabel}</span></span>{/if}
              </div>
              <div class="queue-actions">
                <button type="button" title="Move up" aria-label={'Move queued message '+(index+1)+' up'} disabled={busy||index===0} onclick={()=>action('queue-move',{id:message.id,direction:-1})}><Icon name="arrow-up" size={14}/></button>
                <button type="button" title="Move down" aria-label={'Move queued message '+(index+1)+' down'} disabled={busy||index===waitingMessages.length-1} onclick={()=>action('queue-move',{id:message.id,direction:1})}><Icon name="arrow-down" size={14}/></button>
                <button type="button" title="Remove from queue" aria-label={'Remove queued message '+(index+1)} disabled={busy} onclick={()=>action('queue-remove',{id:message.id})}><Icon name="trash" size={14}/></button>
              </div>
            </li>
          {/each}
        </ol>
      {/if}
    </section>
  {/if}
  {#if data?.capabilities?.chat!==false}<form class="chat-composer" class:with-skills={!!shortcutKey} class:has-preview={!!collapsedPreview&&!draft} onfocusout={event=>{if(skillMode&&!event.currentTarget.contains(event.relatedTarget))closeSkills();}} ondragover={event=>event.preventDefault()} ondrop={event=>{event.preventDefault();if(!uploading)upload([...event.dataTransfer.files]);}} onsubmit={event=>{event.preventDefault();closeSkills();send();}}>

    {#if !general&&!bot}<input class="file-picker" type="file" bind:this={picker} multiple aria-label="Upload attachments" onchange={event=>{const files=[...event.currentTarget.files];upload(files).finally(()=>{if(picker)picker.value='';});}}/>

    <Button color="alternative" class="attach-button" aria-label="Attach files" title="Attach images or files · 20 MB each" disabled={uploading||busy} type="button" onclick={()=>{if(picker){picker.value="";picker.click();}}}><Icon name="attachment" size={20}/></Button>
    <Button color="alternative" class="attach-button" aria-label="Capture region with comment" title="Capture region with comment · Ctrl+Shift+4" disabled={!slug||uploading||busy||pendingCaptures.length>=8} type="button" onclick={()=>regionCapture.start()}><Icon name="pen" size={20}/></Button>{/if}
    {#if data?.status==='running'&&activity!=='error'}<span class="composer-activity"><ThinkingOrb size={20} phase={activity} label={`${harness} · ${activityLabel}`}/></span>{/if}
    <Textarea classes={{div:'chat-input-wrap'}} aria-label="Message the agent" aria-autocomplete={shortcutKey?'list':undefined} aria-controls={skillMode?skillListId:undefined} aria-activedescendant={skillMode&&activeSkill>=0?skillListId+'-'+activeSkill:undefined} bind:elementRef={composerInput} bind:value={draft} rows={1} placeholder={botRequest ? replyInComposer ? replyQuestion.placeholder||'Reply to '+bot.name+'…' : 'Choose an option in the conversation above…' : bot ? 'Assign a task or reply to '+bot.name+'…' : general ? 'Ask a question…' : 'Ask for a change to this workspace…'} disabled={!slug||!!botRequest&&!replyInComposer} maxlength={replyInComposer?12000:undefined} oninput={changeDraft} onpaste={event=>{const files=[...event.clipboardData.files];if(files.length){event.preventDefault();upload(files);}}} onkeydown={composerKey}/>
    {#if skillMode&&shortcutKey}
      <div class="skill-picker">
        <div class="skill-heading">{skillMode==='configure'?'Choose a skill shortcut':'Skills'}</div>
        <div class="skill-list" id={skillListId} role="listbox" aria-label="Available skills" aria-busy={skillLoading}>
          {#each shownSkills as skill,index (skill.name)}
            <button type="button" id={skillListId+'-'+index} class="skill-option" role="option" aria-selected={activeSkill===index} onkeydown={dismissSkills} onmousedown={event=>event.preventDefault()} onclick={()=>insertSkill(skill)}>
              <code>/{skill.name}</code>
              {#if skill.description}<span>{skill.description}</span>{/if}
            </button>
          {/each}
        </div>
        {#if !shownSkills.length}
          <p role="status">{skillLoading?'Loading skills…':skillError?'Could not load skills. Close the list and try again.':skills.length?'No matching skills.':'No skills are enabled in this chat.'}</p>
        {/if}
        {#if skillMode==='slash'&&shortcut&&skills.length}<button type="button" class="skill-change" onkeydown={dismissSkills} onclick={()=>{skillMode='configure';activeSkill=-1;focusComposer();}}>Change shortcut</button>{/if}
      </div>
    {/if}
    {#if collapsedPreview&&!draft}<div class="chat-collapsed-preview" title={collapsedPreview}><span>{collapsedPreview}</span></div>{/if}
    {#if standalone || !general}<div class="chat-controls composer-controls" data-harness={harness}>{@render modelControls()}</div>{/if}
    <div class="chat-send-actions">
      {#if pendingCaptures.length}<Button class="send-captures" type="button" title={hasQueue?'Wait for the message queue to finish':'Invia '+pendingCaptures.length+' annotazioni'} aria-label={'Send '+pendingCaptures.length+' annotations'} disabled={busy||uploading||running||hasQueue||!data||data.status==='disconnected'} onclick={sendCaptures}><Icon name="pen" size={16}/><span>{pendingCaptures.length}</span></Button>{/if}
      {#if running}<Button color="alternative" class="chat-send chat-stop" aria-label="Stop reply" title="Stop reply and pause queue" type="button" disabled={busy} onclick={()=>action('stop')}><Icon name="stop" size={15}/></Button>{/if}
      {#if !running||draft.trim()||attachments.length||sending}
        {@const sendLabel=replyInComposer?'Send answer':running||hasQueue?'Queue message':'Send message'}
        <Button class="chat-send" title={sendLabel} aria-label={sendLabel} aria-busy={sending} type="submit" disabled={busy||uploading||!data||(!botRequest&&bot&&data.integrationReady!==true)||!!botRequest&&!replyInComposer||data.status==='disconnected'||(!draft.trim()&&!attachments.length)}>
          {#if sending}<span class="send-spinner" aria-hidden="true"></span>{:else}<Icon name="arrow-up" size={19}/>{/if}
        </Button>
      {/if}
    </div>
  </form>{:else}{#if standalone}<div class="chat-controls" data-harness={harness}>{@render modelControls()}</div>{/if}<div class="chat-composer"><Button color="alternative" onclick={openTerminal} disabled={busy}>Open {harness} terminal</Button></div>{/if}
</div>
<RegionCapture bind:this={regionCapture} enabled={!general&&!bot&&!!slug&&data?.capabilities?.chat!==false&&!uploading&&!busy&&pendingCaptures.length<8} context={slug+':'+chatId} number={captures.length+1} {captures} onedit={updateCapture} onremove={removeCapture} onopen={revealChat} oncapture={(file,comment,region)=>upload([file],comment,region)}/>
<dialog class="image-lightbox" bind:this={imageDialog} closedby="any" aria-label={imagePreview?.name||'Image preview'} onclose={()=>imagePreview=null}>
  {#if imagePreview}
    <div class="image-lightbox-header"><span>{imagePreview.name}</span><button type="button" aria-label="Close image preview" onclick={()=>imageDialog.close()}>×</button></div>
    <img src={imagePreview.url} alt={imagePreview.name}/>
  {/if}
</dialog>
<Modal open={!!deleteTarget} outsideclose={!deletingChat} onclose={()=>{if(!deletingChat)deleteTarget=null;}} dismissable={false} size="xs" aria-label="Delete chat" class="modal delete-chat-modal" classes={{body:'delete-chat-body'}}>
  <h2>Delete {deleteTarget?.label}?</h2>
  <p>The conversation and its attachments will be deleted.</p>
  {#if deleteError}<p role="alert">{deleteError}</p>{/if}
  <div class="new-session-actions"><Button color="alternative" size="sm" disabled={deletingChat} onclick={()=>deleteTarget=null}>Cancel</Button><Button color="red" data-tone="danger" size="sm" disabled={deletingChat} onclick={deleteConversation}>{deletingChat?'Deleting…':'Delete chat'}</Button></div>
</Modal>
<Modal bind:open={newSessionOpen} size="md" outsideclose={!creating} dismissable={false} aria-label="New session" class="modal new-session-modal" classes={{body:'new-session-body'}}>
 <h2>New session</h2><p>{general ? 'General chat runs without workspace tools or a terminal.' : 'Uses the default selected in Agent profiles. The session includes chat and terminal.'}</p>
 {#if creationError}<p role="alert">{creationError}</p>{/if}
 <div class="new-session-actions"><Button color="alternative" disabled={creating} onclick={()=>newSessionOpen=false}>Cancel</Button><Button data-tone="primary" disabled={creating} onclick={createSession}>{creating?'Creating…':'Create session'}</Button></div>
</Modal>
<style>
.chat-collapsed-preview{position:absolute;left:88px;right:64px;top:50%;transform:translateY(-50%);pointer-events:none;display:none;align-items:center;min-width:0;color:var(--muted);font:500 12px/18px var(--ui-font);}
.chat-collapsed-preview span{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.codex-chat{display:flex;flex:1;min-width:0;min-height:0;flex-direction:column;color:var(--ink);background:var(--surface);font:13px/1.5 var(--ui-font)}
.system-conversation{flex:none}

.chat-feed-shell{position:relative;display:flex;flex:1;min-width:0;min-height:0;flex-direction:column}
.chat-feed-shell :global(.chat-scroll-bottom){position:absolute;bottom:12px;left:50%;transform:translateX(-50%);display:grid;place-items:center;width:34px;height:34px;min-width:34px;padding:0;border:1px solid var(--line);border-radius:50%;background:var(--surface);color:var(--color-primary);box-shadow:0 3px 12px #0002;z-index:2}
.chat-feed-shell :global(.chat-scroll-bottom:hover){background:var(--surface-raised)}
.chat-feed-shell :global(.chat-scroll-bottom span){font-size:20px;line-height:1;animation:scroll-hint 1.8s ease-in-out infinite}
@keyframes scroll-hint{0%,100%{transform:translateY(-2px)}50%{transform:translateY(2px)}}
@media(prefers-reduced-motion:reduce){.chat-feed-shell :global(.chat-scroll-bottom span){animation:none}}
.chat-feed{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:4px 22px 12px}.chat-feed.empty{display:flex;align-items:center;justify-content:center}.chat-feed.empty .chat-empty{flex:1}.chat-empty{display:flex;align-items:center;justify-content:center;flex-direction:column;padding:12px;gap:8px;text-align:center;color:var(--muted)}.chat-empty p{margin:0;max-width:500px;font-size:12px}.chat-empty strong{color:var(--ink)}

.chat-operation{margin:10px 0;font-size:11px;color:var(--muted)}.chat-operation summary{display:flex;align-items:center;gap:8px;cursor:pointer;padding:6px 10px;border:1px solid var(--line);border-radius:8px}.chat-operation code{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:65%}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--surface-raised);padding:10px;border-radius:6px;font:11px/1.5 ui-monospace,monospace;max-height:280px;overflow:auto}

.chat-error{padding:8px 18px;color:var(--danger);font-size:12px;max-height:90px;overflow:auto}
.chat-corrections{padding:8px 18px;max-height:90px;overflow:auto;color:var(--muted);font:12px/18px var(--ui-font);overflow-wrap:anywhere}
.chat-corrections strong{color:var(--ink);font-weight:600}
.chat-corrections ul{margin:2px 0 0;padding-inline-start:16px;list-style:disc}

.chat-controls{display:flex;flex-wrap:wrap;align-items:center;gap:10px;flex-shrink:0;padding:10px 16px;border-bottom:1px solid var(--line)}
.chat-switcher{display:flex;align-items:center;gap:10px;width:190px;min-width:0;margin-right:16px}.chat-switcher :global(>div){flex:1;min-width:0}.chat-switcher :global(button){padding:6px 10px;border:0;background:transparent;font-size:18px}
.chat-models{display:flex;gap:8px;min-width:0;flex:1}.chat-models :global(>div:first-child){flex:1;min-width:0}.chat-models :global(>div:last-child){width:96px;flex-shrink:0}
.chat-status{display:inline-flex;align-items:center;color:#d9b37b}
.composer-activity{display:none}
.send-spinner{width:14px;height:14px;border:2px solid currentColor;border-inline-end-color:transparent;border-radius:50%}
@keyframes chat-send-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:no-preference){.send-spinner{animation:chat-send-spin .7s linear infinite}}
.chat-composer{position:relative;display:flex;align-items:center;flex-shrink:0;gap:8px;margin:0;padding:12px 16px;height:72px;box-sizing:border-box;background:transparent;border:0;border-top:1px solid var(--line);border-radius:0}
.chat-composer :global(.chat-input-wrap){flex:1;min-width:0}.chat-composer :global(textarea){display:block;box-sizing:border-box;width:100%;height:44px;min-height:44px;max-height:44px;padding:12px 0;border:0;resize:none;background:transparent;font:13px/20px var(--ui-font);color:var(--ink);box-shadow:none;outline:none}
.chat-composer :global(textarea:focus-visible){outline:2px solid #9cabbc;outline-offset:2px}
.chat-composer :global(.chat-send),.chat-composer :global(.attach-button){display:grid;place-items:center;flex-shrink:0;width:40px;height:40px;padding:0;border:0;border-radius:var(--ui-radius-control)}.chat-composer :global(.chat-send){background:var(--color-primary);color:#fff}.chat-composer :global(.attach-button){background:transparent;color:var(--muted)}.chat-composer :global(.attach-button:hover){background:var(--surface-raised)}.chat-composer :global(button:disabled){opacity:.45}.file-picker{position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none}
.skill-picker{position:absolute;z-index:3;inset:auto 0 calc(100% + 6px);padding:4px;border:1px solid var(--line);border-radius:var(--ui-radius-panel);background:var(--surface);color:var(--ink);box-shadow:0 8px 24px #49372b12,0 2px 4px #49372b08;font:12px/18px var(--ui-font)}
.skill-heading{padding:4px 8px;font-weight:600}
.skill-list{max-height:min(208px,28dvh);overflow:auto;overscroll-behavior:contain}
.skill-option,.skill-change{display:block;width:100%;padding:6px 8px;border:0;border-radius:var(--ui-radius-control);background:transparent;color:inherit;text-align:left;cursor:pointer}
.skill-option code,.skill-option span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.skill-option span,.skill-picker p{color:var(--muted)}.skill-picker p{margin:0;padding:6px 8px}
.skill-option:hover,.skill-option[aria-selected='true'],.skill-change:hover{background:var(--surface-raised)}
.skill-option:focus-visible,.skill-change:focus-visible{outline:2px solid var(--color-primary);outline-offset:-2px}
.skill-change{margin-top:4px;border-top:1px solid var(--line);border-radius:0;font-weight:500}
.chat-attachments{display:flex;gap:8px;flex-wrap:wrap;padding:8px 16px;font-size:11px;max-height:90px;overflow:auto}.attachment-chip{display:flex;gap:6px;align-items:center;padding:4px 6px;border:1px solid var(--line);border-radius:var(--ui-radius-badge);max-width:220px}.attachment-chip>span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.attachment-chip img{width:28px;height:28px;object-fit:cover;border-radius:var(--ui-radius-badge)}.attachment-chip :global(button){padding:0 5px;border:0;border-radius:var(--ui-radius-icon);background:transparent}.message-attachments{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.message-file{display:flex;flex-direction:column;gap:4px;font-size:11px;max-width:180px;overflow-wrap:anywhere;color:inherit}.message-file img{width:120px;max-width:100%;max-height:110px;object-fit:cover;border-radius:var(--ui-radius-panel)}
@media(max-width:760px){.chat-controls{flex-wrap:wrap;gap:8px;padding:8px 12px}.chat-switcher{width:160px;margin-right:8px}.chat-models{min-width:0;max-width:100%}.chat-feed{padding:4px 16px}.chat-composer{padding:12px;}.chat-operation{margin-left:0}}

.chat-controls :global(select){background-color:transparent!important;border:0!important;box-shadow:none!important;color:var(--ink);height:36px;padding-top:0;padding-bottom:0;font-size:13px!important;font-weight:600!important;line-height:20px}
.chat-controls :global(select:focus-visible){outline:2px solid var(--line);outline-offset:1px}
.chat-feed :global(*){min-width:0;box-sizing:border-box}

.chat-operation summary{flex-wrap:wrap;align-items:center;line-height:1.6;padding:10px 0;border:0;border-bottom:1px solid var(--line);border-radius:0}
.chat-operation summary :global(svg){flex-shrink:0}
.chat-operation summary code{flex:1 1 180px;max-width:100%;padding:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

.chat-operation>strong{display:block;overflow-wrap:anywhere;margin-top:10px}

.tool-group{inline-size:100%;margin:8px 0;color:var(--muted);font:500 12px/18px var(--ui-font)}
.tool-group>summary{display:flex;inline-size:fit-content;max-inline-size:100%;align-items:center;gap:8px;min-height:32px;padding:5px 0;border-radius:var(--ui-radius-control);cursor:pointer}
.tool-group>summary::-webkit-details-marker{display:none}
.tool-group>summary:hover,.tool-group[open]>summary{background:var(--canvas);color:var(--ink)}
.tool-group>summary:focus-visible{outline:2px solid var(--color-primary);outline-offset:-2px}
.tool-group>summary> :global(svg),.tool-chevron{flex:none}
.tool-group-label{display:flex;flex:1;min-width:0;flex-wrap:wrap;align-items:baseline;gap:0 6px}
.tool-phase{color:var(--ink);font-weight:600;margin-inline-end:2px}
.tool-count{white-space:nowrap;font-variant-numeric:tabular-nums}
.tool-failure{color:var(--danger,var(--danger))}
.tool-chevron{display:flex}
.tool-group[open]>summary .tool-chevron{transform:rotate(90deg)}
.tool-group-list{margin-inline-start:16px;padding-inline-start:12px;border-inline-start:1px solid var(--line)}

@media(prefers-reduced-motion:no-preference){
  .tool-group{--tool-group-duration:200ms;--tool-group-ease:cubic-bezier(.2,.8,.2,1)}
  .tool-chevron{transition:transform var(--tool-group-duration) var(--tool-group-ease)}
  .tool-group::details-content{
    block-size:0;
    overflow:clip;
    interpolate-size:allow-keywords;
    transition:block-size var(--tool-group-duration) var(--tool-group-ease),content-visibility var(--tool-group-duration) allow-discrete;
  }
  .tool-group[open]::details-content{block-size:auto}
}

.chat-queue{flex:none;margin:0 12px 8px;color:var(--muted);font:12px/18px var(--ui-font)}
.chat-queue-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding-inline:8px}
.chat-queue-head strong{color:var(--ink);font-weight:600}
.chat-queue-list{max-height:min(136px,22dvh);overflow:auto;overscroll-behavior:contain;margin:0;padding:0;list-style:none;border:1px solid var(--line);border-radius:var(--ui-radius-control)}
.chat-queue-list li{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px;padding:2px 4px 2px 8px}
.chat-queue-list li+li{border-top:1px solid var(--line)}
.queue-message{display:flex;align-items:center;gap:6px;min-width:0;color:var(--ink)}
.queue-preview{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.queue-attachments,.queue-actions{display:flex;align-items:center;flex:none;color:var(--muted)}
.chat-queue button{display:inline-grid;place-items:center;min-width:28px;min-height:28px;padding:4px;border:0;border-radius:var(--ui-radius-icon);background:transparent;color:inherit;cursor:pointer}
.chat-queue button:hover:not(:disabled){background:var(--canvas);color:var(--ink)}
.chat-queue button:focus-visible{outline:2px solid var(--color-primary);outline-offset:-2px}
.chat-queue button:disabled{opacity:.45;cursor:default}
.chat-queue .queue-resume{padding-inline:8px;color:var(--color-primary);font-weight:600}
.queue-error{margin:0 8px 6px;color:var(--danger);overflow-wrap:anywhere}
.chat-send-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px;grid-area:2 / -4 / auto / -1;min-width:0}
.chat-composer .chat-send-actions :global(.chat-stop:has(+.chat-send)),
:global(.studio-workspace #terminal-pane) .chat-send-actions :global(.chat-stop:has(+.chat-send)){background:transparent;color:var(--ink)}
.chat-send-actions :global(.chat-stop:hover:not(:disabled):has(+.chat-send)){outline:1px solid var(--line);outline-offset:-1px}
/* The standalone conversation fills the page; only its reading column is bounded. */
.standalone-chat {
  --chat-measure: 840px;
  --chat-gutter: clamp(16px, 4cqi, 40px);
  --chat-soft: var(--surface-raised);
  background: var(--surface);
}
.standalone-chat .chat-controls {
  gap: var(--page-gap);
  padding: 8px 24px;
  border: 0;
  border-bottom:1px solid var(--line);
}
.standalone-chat .chat-models { flex: 0 1 auto; max-inline-size: min(100%, 360px); }
.standalone-chat .composer-controls{grid-column:1;grid-row:2;min-width:0;margin:0;padding:0;border:0;gap:8px;}
.standalone-chat .chat-models :global(> div:last-child) { width: auto; max-inline-size: 120px; }
.standalone-chat .chat-switcher {
  flex: 1;
  width: auto;
  max-inline-size: 100%;
  margin: 0;
  gap: 6px;
}
.standalone-chat .chat-controls :global(.chat-chip),
.standalone-chat .chat-switcher :global(.new-chat-control) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-block-size: 32px;
  max-inline-size: 100%;
  padding: 6px 10px;
  border: 0;
  border-radius: var(--ui-radius-control);
  background: transparent;
  color: var(--ink);
  font: 500 13px/20px var(--ui-font);
  box-shadow: none;
}
.standalone-chat .composer-controls :global(.chat-chip){min-block-size:30px;padding:4px 8px;font-size:12px;color:var(--muted);}
.standalone-chat .chat-controls :global(.chat-chip svg),
.standalone-chat .chat-switcher :global(.new-chat-control) { flex-shrink: 0; }
.standalone-chat .chat-switcher :global(.new-chat-control) { white-space: nowrap; }
.standalone-chat .chat-controls :global(.chat-chip > span) { min-inline-size: 0; }
.standalone-chat .chat-controls :global(button:is(.chat-chip, .new-chat-control):hover:not(:disabled)),
.standalone-chat .chat-controls :global(.chat-chip[aria-expanded='true']) { background: var(--chat-soft); }
.standalone-chat .chat-controls :global(button:focus-visible),
.standalone-chat .chat-composer :global(button:focus-visible) { outline: 2px solid var(--color-primary); outline-offset: 2px; }

.standalone-chat .chat-feed { padding: 16px var(--chat-gutter) 24px; scrollbar-width: thin; }
.standalone-chat .chat-feed-shell .chat-feed.empty { display: block; }
.standalone-chat .chat-feed > :global(*) { max-inline-size: var(--chat-measure); margin-inline: auto; }
.standalone-chat .chat-feed :global(.chat-message) { margin-block: 0 24px; font: 15px/1.6 var(--ui-font); }
.standalone-chat .chat-feed :global(.chat-message.user > div) {
  max-inline-size: 88%;
  padding: 10px 16px;
  border-radius: 8px;
  background: var(--chat-soft);
}
.standalone-chat .chat-feed-shell :global(.chat-scroll-bottom) { bottom: 8px; color: var(--ink); }
.standalone-chat .chat-feed-shell :global(.chat-scroll-bottom:hover) { background: var(--chat-soft); }

.standalone-chat.welcome-chat .chat-feed-shell { flex: 0 1 auto; margin-block-start: auto; }
.standalone-chat .chat-welcome { gap: 10px; padding: 0; }
.standalone-chat .chat-welcome h2 {
  margin: 0;
  color: var(--ink);
  font: 600 clamp(24px, 4.5cqi, 32px)/1.25 var(--ui-font);
  letter-spacing: -.03em;
  text-wrap: balance;
}
.standalone-chat .chat-welcome p { font-size: 14px; text-wrap: balance; }
.standalone-chat :is(.chat-composer, .chat-error, .chat-corrections, .chat-attachments, .chat-queue) {
  inline-size: min(var(--chat-measure), calc(100% - 2 * var(--chat-gutter)));
  margin-inline: auto;
}
.standalone-chat .chat-composer {
  display:grid;
  grid-template-columns:minmax(0,1fr) auto;
  height: auto;
  min-block-size: 100px;
  align-items: flex-end;
  gap: 10px;
  margin-block: 12px 24px;
  padding: 16px;
  border: 1px solid #3a3a3a;
  border-radius: 12px;
  background: var(--canvas);
  box-shadow: none;
}
.standalone-chat .chat-composer :global(.chat-input-wrap){grid-column:1/-1;grid-row:1;}
.standalone-chat .chat-composer .chat-send-actions{grid-column:2;grid-row:2;}
.standalone-chat.welcome-chat .chat-composer { margin-block-end: auto; }
.standalone-chat .chat-composer:focus-within { border-color: #9cabbc; }
.standalone-chat .chat-composer:not(form) { justify-content: center; align-items: center; }
.standalone-chat .chat-composer :global(textarea) {
  field-sizing: content;
  height: auto;
  min-height: 64px;
  max-height: min(160px, 28dvh);
  padding: 10px 0;
  font: 15px/22px var(--ui-font);
  caret-color: var(--color-primary);
}
.standalone-chat .chat-composer :global(textarea::placeholder) { color: var(--muted); opacity: 1; }
.standalone-chat .chat-composer :global(textarea:focus-visible) { outline: 0; }
.standalone-chat .chat-composer :global(.chat-send) {
  width: 32px;
  height: 32px;
  border-radius: 6px;
  background: var(--ink);
  color: var(--surface);
  box-shadow: none;
}
.standalone-chat .chat-composer :global(.chat-send:hover:not(:disabled)) { background: var(--color-primary); }
.standalone-chat .chat-composer :global(.chat-send:disabled:not([aria-busy='true'])) {
  opacity: 1;
  background: var(--chat-soft);
  color: var(--muted);
}
.standalone-chat :global(::selection) { background: #3e4853; color: var(--ink); }
@container agent-dock (max-width: 520px) {
  .standalone-chat .chat-controls { justify-content: space-between; }
  .standalone-chat .chat-models { max-inline-size: 100%; }
  .standalone-chat .chat-switcher { max-inline-size: 100%; }
  .standalone-chat .chat-switcher :global(.new-chat-control > span) { display: none; }
}
@media (max-height: 440px) {
  .standalone-chat.welcome-chat .chat-composer { margin-block-end: 12px; }
}

:global(.new-session-body){padding:20px}:global(.new-session-body h2){font-size:18px;font-weight:600}:global(.new-session-body p){margin:12px 0;font-size:12px}:global(.new-session-body pre){white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;background:var(--surface-raised)}:global(.new-session-actions){display:flex;justify-content:flex-end;gap:8px;margin-top:20px}

:global(dialog.delete-chat-modal){width:min(380px,calc(100vw - 32px));max-width:380px;padding:0!important;border:1px solid var(--line);border-radius:var(--ui-radius-dialog);background:var(--surface);color:var(--ink)}
:global(dialog.delete-chat-modal .delete-chat-body){padding:16px!important;display:flex;flex-direction:column;gap:10px}
:global(dialog.delete-chat-modal .delete-chat-body > *){margin:0!important}
:global(dialog.delete-chat-modal h2){font:600 15px/20px var(--ui-font);letter-spacing:normal}
:global(dialog.delete-chat-modal p){font:400 12px/18px var(--ui-font);color:var(--muted)}
:global(dialog.delete-chat-modal .new-session-actions){gap:8px;padding-top:2px}
:global(dialog.delete-chat-modal button){min-height:32px;padding:6px 10px;border-radius:var(--ui-radius-control);font:500 12px/18px var(--ui-font);box-shadow:none}
:global(dialog.delete-chat-modal button:focus){box-shadow:none}
:global(dialog.delete-chat-modal button:focus-visible){outline:2px solid var(--color-primary);outline-offset:2px}
 .image-preview-trigger{position:relative;align-self:flex-start;max-width:100%;padding:0;border:0;border-radius:var(--ui-radius-panel);overflow:hidden;background:transparent;text-align:left;cursor:zoom-in}
 .image-preview-trigger:focus-visible{outline:2px solid var(--color-primary);outline-offset:2px}
 .image-filename{position:absolute;inset:auto 0 0;max-height:100%;overflow:hidden;padding:5px 7px;background:rgb(41 39 37 / 90%);color:#fff;font:500 11px/15px var(--ui-font);overflow-wrap:anywhere;visibility:hidden;pointer-events:none}
 .image-preview-trigger:focus-visible .image-filename{visibility:visible}
 @media(hover:hover){.image-preview-trigger:hover .image-filename{visibility:visible}}
 dialog.image-lightbox{inset:0;margin:auto;width:fit-content;max-width:calc(100vw - 48px);max-height:calc(100dvh - 48px);padding:12px;border:1px solid var(--line);border-radius:var(--ui-radius-dialog);background:var(--surface);color:var(--ink);overflow:auto}
 .image-lightbox[open]{animation:lightbox-open 220ms cubic-bezier(.16,1,.3,1)}
 .image-lightbox::backdrop{background:rgb(0 0 0 / 75%);animation:lightbox-fade 160ms ease-out}
 @keyframes lightbox-open{from{opacity:0;transform:scale(.94)}to{opacity:1;transform:scale(1)}}
 @keyframes lightbox-fade{from{opacity:0}to{opacity:1}}
 @media(prefers-reduced-motion:reduce){.image-lightbox[open]{animation:lightbox-fade 120ms ease-out}}
 .image-lightbox-header{display:flex;align-items:center;justify-content:space-between;gap:24px;margin-bottom:12px;font:13px/20px var(--ui-font)}
 .image-lightbox-header span{min-width:0;overflow-wrap:anywhere}
 .image-lightbox-header button{flex-shrink:0;width:32px;height:32px;border:0;border-radius:var(--ui-radius-icon);background:transparent;color:inherit;font:24px/32px var(--ui-font);cursor:pointer}
 .image-lightbox-header button:hover{background:var(--surface-raised)}
 .image-lightbox>img{display:block;width:auto;height:auto;max-width:100%;max-height:calc(100dvh - 128px);margin:auto;object-fit:contain;border-radius:var(--ui-radius-panel)}
 .chat-composer :global(.send-captures){position:relative;display:flex;align-items:center;justify-content:center;gap:2px;flex-shrink:0;width:40px;height:40px;padding:0;border:0;border-radius:var(--ui-radius-control);background:#315b47;color:#fff;font:600 12px/18px var(--ui-font)}
</style>
