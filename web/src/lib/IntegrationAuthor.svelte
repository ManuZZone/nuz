<script>
  import {onMount, tick, untrack} from 'svelte';
  import {Button, Textarea} from 'flowbite-svelte';
  import ChatContent from './ChatContent.svelte';
  import BranchSelect from './BranchSelect.svelte';
  import OperationalSkillEditor from './OperationalSkillEditor.svelte';
  import Icon from './Icon.svelte';
  import ChatResizeHandle from './ChatResizeHandle.svelte';
  import {settingsAutosave} from './settings-autosave.svelte.js';
  let chatWidth=$state(null);
  import ChatMessage from './ChatMessage.svelte';
  import ChatOperation from './ChatOperation.svelte';
  import ChatActivity from './ChatActivity.svelte';
  let {target = null, applied, saveDefinition, icon, onIconSaved} = $props();
  let iconPicker, savingIcon=$state(false), iconError=$state('');
  async function uploadIcon(event){
    const input=event.currentTarget,file=input.files?.[0],id=target?.id;
    input.value='';
    if(!file||!id||savingIcon)return;
    savingIcon=true;iconError='';
    try{
      const image=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(Error('Could not read the image.'));
        reader.readAsDataURL(file);
      });
      const response=await fetch('/settings/stacks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save-icon',id,icon:image})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error);
      onIconSaved?.(result.id,result.icon);
    }catch(failure){iconError=failure.message;}
    finally{savingIcon=false;}
  }
  let editable=$state(untrack(()=>target?structuredClone($state.snapshot(target)):null));
  let branchOptions=$state({}),loadingBranches=$state({});
  const autosave=settingsAutosave(value=>saveDefinition(value));
  untrack(()=>autosave.initialize(editable));
  const savedChanges=$derived(autosave.pending||autosave.saving||!!autosave.error);
  $effect(()=>{autosave.update(editable&&!draft&&!restoring?editable:null);});
  const preview=$derived(proposal || editable);
  function branchFor(path){return draft?.context.branches?.[path] || proposal?.projects.find(project=>project.path===path)?.branch || editable?.projects.find(project=>project.path===path)?.branch || '';}
  let initialBranches=$state({});
  async function loadBranches(path){
    if(branchOptions[path]||loadingBranches[path])return;
    loadingBranches[path]=true;repositoryError='';
    try{const response=await fetch('/settings/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'branches',path})});const data=await response.json();if(!response.ok)throw Error(data.error);branchOptions[path]=data.branches;}
    catch(failure){repositoryError=failure.message;}finally{loadingBranches[path]=false;}
  }
  async function changeBranch(path,branch){
    if(draft){
      updatingRepositories=true;repositoryRevision++;repositoryError='';
      try{receive(await api({action:'branch',id:draft.id,path,branch}));}catch(failure){repositoryError=failure.message;}finally{updatingRepositories=false;}
    }else{
      initialBranches[path]=branch;
      const project=editable?.projects.find(project=>project.path===path);if(project)project.branch=branch;
    }
  }
  const uid = $props.id();
  let paths = $state(untrack(() => (target?.projects || []).map(project => project.path).join('\n')));
  let message = $state(''), draft = $state(null), busy = $state(false), restoring = $state(true), error = $state('');
  let feed;
  let follow = true;
  let canScrollDown = $state(false);
  function measureFeed(){if(feed){canScrollDown=feed.scrollHeight-feed.scrollTop-feed.clientHeight>60;follow=!canScrollDown;}}
  function scrollToLatest(){if(feed){follow=true;feed.scrollTop=feed.scrollHeight;canScrollDown=false;}}
  let pendingMessage = $state('');
  let picking=$state(false),updatingRepositories=$state(false),repositoryError=$state('');
  let repositoryRevision=0;
  const repositoryPaths=$derived(draft ? (draft.pending_repositories || draft.context.repositories).map(repository=>repository.path) : paths.split('\n').filter(Boolean));
  async function chooseRepositories(){
    if(busy||picking||updatingRepositories||restoring)return;
    repositoryError='';
    if(!window.desktop?.chooseRepositories){repositoryError='Open or restart NuZ Dev to choose local folders.';return;}
    picking=true;
    try{const selected=await window.desktop.chooseRepositories();if(selected.length)await updateRepositories([...new Set([...repositoryPaths,...selected])]);}
    catch(error){repositoryError=error.message;}finally{picking=false;}
  }
  async function updateRepositories(next){
    if(busy||updatingRepositories||restoring)return;
    repositoryError='';
    if(!next.length){repositoryError='Keep at least one repository selected.';return;}
    if(!draft){paths=next.join('\n');return;}
    updatingRepositories=true;repositoryRevision++;
    try{receive(await api({action:'repositories',id:draft.id,paths:next}));}
    catch(failure){repositoryError=failure.message;}finally{updatingRepositories=false;}
  }
  const key = $derived(`workspace.integration-draft.${draft?.applied || target?.id || 'new'}`);
  const running = $derived(draft?.status === 'running');
  const needsConsent = $derived(draft?.status === 'review-files' || (!!draft?.pending_repositories && !running));
  const proposal = $derived(draft?.proposal?.definition);
  const transcriptSize = $derived((draft?.messages || []).reduce((size, entry) => size + (entry.text?.length || 0) + 1, 0));
  const statusLabels = {'review-files':'Waiting for inspection permission',running:'Agent is working…',approved:'Saved · you can keep chatting',ready:'Proposal ready to save',blocked:'Continue the conversation',failed:'Reply interrupted'};

  $effect(() => {
    if (transcriptSize && follow) void tick().then(scrollToLatest);
  });
  async function api(payload) {
    const response = await fetch('/settings/integrations', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
    const value = await response.json(); if (!response.ok) throw Error(value.error); return value;
  }
  function receive(value) {
    const previousKey = key;
    draft = value;
    localStorage.setItem(key, value.id);
    if (previousKey !== key) localStorage.removeItem(previousKey);
  }
  async function send() {
    const text = message.trim();
    if (!text || busy || updatingRepositories || picking || restoring || running || needsConsent || (!draft && savedChanges)) return;
    busy = true; error = ''; pendingMessage = text; follow = true;
    try {
      receive(await api(draft
        ? {action:'generate',id:draft.id,confirmation:true,feedback:text}
        : {action:'inspect',paths:paths.split('\n').map(path=>path.trim()).filter(Boolean),request:text,target:target?.id,branches:Object.fromEntries(repositoryPaths.map(path=>[path,initialBranches[path] || branchFor(path)]).filter(([,branch])=>branch))}));
      message = '';
    } catch (failure) {error = failure.message;} finally {busy = false; pendingMessage = '';}
  }
  async function act(action) {
    if (busy || updatingRepositories || picking || !draft) return;
    busy = true; error = '';
    try {
      const value = await api({action,id:draft.id,confirmation:true});
      receive(value);
      if (action === 'approve') {
        window.dispatchEvent(new CustomEvent('workspace:stack-settings', {detail:value.settings}));
        await applied(value.applied);
      }
    } catch (failure) {error = failure.message;} finally {busy = false;}
  }
  function newConversation() {
    if (draft) paths = repositoryPaths.join('\n');
    draft = null; message = ''; error = ''; localStorage.removeItem(key);
    editable=target?structuredClone($state.snapshot(target)):null;autosave.initialize(editable);initialBranches={};
  }
  onMount(() => {
    let stopped = false, timer;
    async function poll() {
      try {
        const id = draft?.id || localStorage.getItem(key);
        if (id && !updatingRepositories && (!draft || draft.status === 'running')) {
          const revision=repositoryRevision;
          const value = await api({action:'read',id});
          if (!stopped && revision===repositoryRevision && !updatingRepositories && localStorage.getItem(key) === id && (!draft || draft.status === 'running')) receive(value);
        }
      } catch (failure) {if (!stopped) error = failure.message;}
      finally {
        if (!stopped) {restoring = false; timer = setTimeout(poll,1500);}
      }
    }
    void poll(); return () => {stopped = true; clearTimeout(timer);};
  });
</script>

<section class="integration-author" aria-label="Integration conversation">

      <div class="repository-toolbar" aria-label="Selected repositories">
        <div class="repository-chips">
          {#each repositoryPaths as path (path)}<span class="repository-chip" title={path}><span>{path.split('/').filter(Boolean).at(-1)}</span><div class="chip-branch" onfocusin={()=>loadBranches(path)} onpointerenter={()=>loadBranches(path)}><BranchSelect value={draft ? branchFor(path) : initialBranches[path] || branchFor(path)} options={[...new Set([branchFor(path),initialBranches[path],...(branchOptions[path] || [])].filter(Boolean))]} loading={loadingBranches[path]} disabled={busy || restoring || updatingRepositories || running || !!draft?.pending_repositories} label={'Base branch for '+path.split('/').filter(Boolean).at(-1)} onchange={branch=>changeBranch(path,branch)}/></div><button type="button" aria-label={'Remove '+path} disabled={busy || picking || restoring || updatingRepositories || repositoryPaths.length===1} onclick={()=>updateRepositories(repositoryPaths.filter(item=>item!==path))}><Icon name="close" size={12}/></button></span>{:else}<span class="repository-placeholder">Select repositories</span>{/each}
        </div>
        <button type="button" class="add-repository" aria-label="Choose repository folders" title="Choose repository folders" disabled={busy || restoring || picking || updatingRepositories} onclick={chooseRepositories}><Icon name="plus" size={18}/></button>
      </div>

  <div class="author-layout" style:--chat-width={chatWidth}>
    <ChatResizeHandle bind:width={chatWidth}/>
    <aside class="proposal-panel" data-page-find aria-label="Integration context and proposal">
      {#if draft?.pending_repositories}<p class="repository-notice" role="status">{running ? 'Repository changes queued. The current reply keeps its original access; confirm the new selection when it finishes.' : 'Repository selection changed. Confirm inspection in the chat to update the proposal.'}</p>{/if}
      {#if repositoryError}<p class="repository-error" role="alert">{repositoryError}</p>{/if}
      {#if preview}
          <div class="integration-icon-row">
            {#if icon}<img src={icon} alt="" width="24" height="24"/>{/if}
            <div class="proposal-identity"><strong class="proposal-name">{preview.name}</strong><span>{running && proposal ? 'Updating…' : proposal ? 'Current proposal' : savedChanges && !draft ? 'Integration settings' : 'Saved integration'}</span></div>
            {#if target}
              <input type="file" accept="image/png,image/jpeg,image/webp" bind:this={iconPicker} onchange={uploadIcon} hidden/>
              <Button type="button" color="alternative" size="sm" disabled={savingIcon} onclick={()=>iconPicker?.click()}>{savingIcon?'Uploading…':icon?'Change icon':'Upload icon'}</Button>
            {/if}
          </div>
          {#if iconError}<p role="alert">{iconError}</p>{/if}
      {/if}
      <section class="proposal-section" class:empty-proposal={!preview}>
        {#if !preview}<h4>Setup instructions</h4>{/if}
        {#if preview}
          {#if preview.skill}
            {@const frontmatter = preview.skill.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)}
            {#if frontmatter}<details class="skill-metadata"><summary>Skill metadata</summary><pre>{frontmatter[1]}</pre></details>{/if}
            <div class="skill-preview"><ChatContent text={frontmatter ? preview.skill.slice(frontmatter[0].length) : preview.skill}/></div>
          {/if}
          <section class="skill-preview" aria-label="Saved preparation"><h4>Saved preparation</h4>{#if preview.preparation}<ChatContent text={preview.preparation}/>{:else}<p>Not configured yet. The first preparation records reusable resource references and policies here for future workspaces.</p>{/if}</section>
          {#if editable && !draft}<details><summary>Advanced · edit configuration manually</summary><label class="integration-name">Integration name<input bind:value={editable.name} disabled={busy}/></label><OperationalSkillEditor bind:definition={editable} disabled={busy}/></details>{/if}
          <details><summary>Full configuration</summary><pre>{JSON.stringify(preview,null,2)}</pre></details>
        {:else}
          <p>Ask the agent to prepare an integration. Its setup instructions will appear here for your approval. Choose base branches in the repository chips above.</p>
        {/if}
      </section>
      <div class="proposal-actions">
        {#if editable && !draft}
          {#if autosave.error}<p role="alert">{autosave.error}</p>
          {:else}<p role="status">{autosave.pending||autosave.saving?'Saving…':'Changes save automatically'}</p>{/if}
        {/if}
        <p>Saving does not start a workspace. You can keep chatting and save another revision.</p>
        {#if !editable || draft}
          <div class="proposal-approval"><button type="button" class="collection-primary" disabled={busy || picking || updatingRepositories || restoring || !!draft?.pending_repositories || draft?.status!=='ready'} onclick={()=>act('approve')}><Icon name="check" size={16}/>{draft?.status==='approved' ? 'Integration saved' : 'Approve and save integration'}</button></div>
        {/if}
      </div>
    </aside>
    <div class="conversation">
      <header class="conversation-header"><h3><Icon name="chat" size={16}/> Integration agent</h3><Button color="alternative" disabled={busy || picking || updatingRepositories || running || restoring || (!draft && savedChanges)} onclick={newConversation}><Icon name="plus" size={14}/> New conversation</Button></header>
      <div class="conversation-feed-shell"><div class="conversation-feed" data-page-find class:empty={!draft && !pendingMessage} bind:this={feed} onscroll={measureFeed} role="log" aria-label="Integration conversation" aria-live="polite" aria-busy={restoring || busy || running}>
        {#if restoring}
          <p class="conversation-notice" role="status">Loading conversation…</p>
        {:else if !draft}
          <div class="conversation-empty"><Icon name="workflow" size={28}/><strong>How should this project run?</strong><p>{target ? 'Ask the agent to explore the repositories and discuss changes to this integration.' : 'Select repository folders, then ask the agent to explore how the project runs.'}</p></div>
        {:else}
          {#each draft.messages as entry (entry.id)}
            {#if entry.role === 'system'}
              <p class="conversation-notice" role="status"><Icon name="check" size={14}/>{entry.text}</p>
            {:else if entry.role === 'tool'}
              <ChatOperation command={entry.text} status={entry.status} output={entry.output || (entry.status === 'completed' ? 'Inspection completed. The result was returned to the agent.' : '')}/>
            {:else}
              <ChatMessage text={entry.text} user={entry.role === 'user'}>
                {#if entry.questions?.length}<div class="reply-questions"><h4>To continue</h4><ul>{#each entry.questions as question}<li>{question}</li>{/each}</ul></div>{/if}
                {#if entry.unsupported?.length}<div class="reply-questions"><h4>Setup limitations</h4><ul>{#each entry.unsupported as limitation}<li>{limitation}</li>{/each}</ul></div>{/if}
              </ChatMessage>
            {/if}
          {/each}
          {#if needsConsent}
            <div class="conversation-consent"><h4>{draft.pending_repositories ? 'Confirm updated repositories' : 'Allow repository inspection'}</h4><p>The agent will choose which files to read in the selected folders. File contents it reads are sent to your configured model. It can run fixed Git queries, but cannot change files, install dependencies or start services.</p><Button disabled={busy || picking || updatingRepositories} onclick={()=>act('generate')}>{busy ? 'Starting agent…' : 'Allow inspection and continue'}</Button></div>
          {/if}
          {#if running}<ChatActivity phase={draft.activity === 'Thinking' ? 'thinking' : draft.activity === 'Replying' ? 'writing' : 'working'} label={draft.activity || 'Starting agent…'}/>{/if}
          {#if draft.error}<div class="conversation-error" role="alert"><p>{draft.error}</p><Button color="alternative" disabled={busy || picking || updatingRepositories} onclick={()=>act('generate')}>Retry reply</Button></div>{/if}
        {/if}
        {#if pendingMessage}<ChatMessage text={pendingMessage} user/><ChatActivity label="Checking selected folders…"/>{:else if busy && needsConsent}<ChatActivity label="Starting agent…"/>{/if}
      </div>{#if canScrollDown}<Button color="alternative" class="scroll-latest" aria-label="Scroll to latest message" onclick={scrollToLatest}><Icon name="chevron-down" size={18}/></Button>{/if}</div>
      {#if error}<p class="request-error" role="alert">{error}</p>{/if}
      {#if !draft && savedChanges}<p class="conversation-notice">{autosave.error?'Resolve the settings error before continuing the conversation.':'Waiting for integration changes to save…'}</p>{/if}
      <div class="conversation-controls"><span>Repository inspection only</span><span role="status">{pendingMessage ? 'Checking selected folders…' : running ? draft.activity || statusLabels.running : draft ? statusLabels[draft.status] : 'Plan the setup together'}</span></div>
      <form class="chat-composer" onsubmit={event=>{event.preventDefault();send();}}>
        <Textarea id={uid+'-message'} aria-label="Message the integration agent" classes={{div:'chat-input-wrap'}} rows={1} maxlength={12000} bind:value={message} disabled={busy || picking || updatingRepositories || restoring || running || needsConsent} placeholder={needsConsent ? 'Allow inspection to continue…' : 'Ask about this integration…'} onkeydown={event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();send();}}}/>
        <span class="composer-hint">Enter to send · Shift+Enter for a new line</span>
        {#if running}<Button color="alternative" class="chat-send" aria-label="Stop reply" title="Stop reply" disabled={busy || picking || updatingRepositories} onclick={()=>act('cancel')}><Icon name="stop" size={16}/></Button>{:else}<Button class="chat-send" type="submit" aria-label="Send message" title="Send message" disabled={busy || picking || updatingRepositories || restoring || needsConsent || (!draft && savedChanges) || !message.trim() || (!draft && !paths.trim())}><Icon name="arrow-up" size={19}/></Button>{/if}
      </form>
    </div>

  </div>
</section>

<style>
.integration-author{display:flex;flex-direction:column;width:100%;flex:1;min-height:380px;border:0;border-radius:0;background:var(--surface,var(--surface));overflow:hidden;color:var(--ink)}

.author-layout{position:relative;--chat-default-width:max(340px,34%);display:grid;grid-template-columns:minmax(0,1fr) clamp(280px,var(--chat-width,var(--chat-default-width)),calc(100% - 240px));flex:1;min-height:0;min-width:0}.conversation{display:flex;flex-direction:column;min-width:0;min-height:0;border-left:1px solid var(--line)}
.conversation-feed{flex:1;min-height:0;padding:16px 18px;overflow:auto;overscroll-behavior:contain}.conversation-feed.empty{display:flex;align-items:center;justify-content:center}.conversation-empty{display:flex;align-items:center;justify-content:center;flex-direction:column;gap:8px;padding:12px;text-align:center;color:var(--muted)}.conversation-empty strong{color:var(--ink);font:600 13px/20px var(--ui-font)}.conversation-empty p{margin:0;max-width:500px;font:12px/20px var(--ui-font)}

.reply-questions{margin-top:14px}.reply-questions h4{font-size:12px}.reply-questions ul{margin:6px 0;padding-left:20px;list-style:disc}.reply-questions li{margin:5px 0}
.conversation-notice{display:flex;align-items:center;justify-content:center;gap:6px;margin:18px 0;font:11px/18px var(--ui-font);color:var(--muted)}.conversation-consent{margin:20px 0;padding-top:16px;border-top:1px solid var(--line)}.conversation-consent p{max-width:58ch}.conversation-consent :global(button){margin-top:8px}
.conversation-error{padding-top:12px;border-top:1px solid var(--line)}.conversation-error p,.request-error{color:var(--danger)}.request-error{margin:0;padding:8px 16px;font:12px/18px var(--ui-font)}
.repository-toolbar{display:flex;align-items:center;gap:12px;flex-shrink:0;min-height:56px;padding:8px 24px;border-bottom:1px solid var(--line);background:var(--surface)}.repository-chips{display:flex;align-items:center;flex-wrap:wrap;gap:8px;flex:1;min-width:0}.repository-chip{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:6px 8px;border:1px solid var(--line);border-radius:var(--ui-radius-badge);font:500 12px/18px var(--ui-font)}.repository-chip>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.repository-chip button{display:grid;place-items:center;padding:2px;border:0;background:transparent;color:var(--muted)}.add-repository{display:grid;place-items:center;flex-shrink:0;width:32px;height:32px;padding:6px;border:1px solid var(--line);border-radius:var(--ui-radius-icon);background:transparent;color:var(--ink)}.add-repository:hover:not(:disabled){background:var(--surface-raised)}.repository-placeholder{font:12px/18px var(--ui-font);color:var(--muted)}.repository-error,.repository-notice{padding:0 24px}.repository-error{color:var(--danger)}
.conversation-header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex:none;height:64px;min-height:64px;padding:8px 16px;border-bottom:1px solid var(--line)}.conversation-header h3{display:flex;align-items:center;gap:8px;margin:0;font:500 12px/18px var(--ui-font);white-space:nowrap}.conversation-header h3 :global(svg){color:var(--muted)}.conversation-header :global(button){display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:28px;padding:4px 6px;border:0;background:transparent;color:var(--muted);font:500 11px/18px var(--ui-font)}.conversation-header :global(button:hover:not(:disabled)){background:var(--surface-raised);color:var(--ink)}.conversation-controls{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;padding:10px 16px;font:11px/18px var(--ui-font);color:var(--muted)}.composer-hint{grid-row:2;grid-column:1/5;align-self:center;color:var(--muted);font:11px/16px var(--ui-font)}
.conversation-feed-shell{position:relative;display:flex;flex:1;min-width:0;min-height:0;flex-direction:column}.conversation-feed-shell :global(.scroll-latest){position:absolute;bottom:12px;left:50%;transform:translateX(-50%);display:grid;place-items:center;width:34px;height:34px;padding:0;border:1px solid var(--line);border-radius:50%;background:var(--surface);color:var(--color-primary);box-shadow:0 3px 12px #0002}
.integration-icon-row{display:flex;align-items:center;gap:12px;flex:none;min-height:64px;margin:0;padding:8px 24px;border-bottom:1px solid var(--line);background:var(--surface)}.proposal-identity{display:flex;flex:1;min-width:0;flex-direction:column;gap:4px}.proposal-identity>span{font:12px/18px var(--ui-font);color:var(--muted)}.integration-icon-row img{flex:none;object-fit:contain}.integration-icon-row strong{min-width:0;overflow-wrap:anywhere}.integration-icon-row :global(button){min-height:32px;padding:6px 10px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--ink);font:500 12px/18px var(--ui-font)}.integration-icon-row :global(button:hover:not(:disabled)){background:var(--surface-raised)}
.proposal-panel{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;background:var(--canvas)}.proposal-section{flex:1;min-width:0;min-height:0;overflow:auto;overscroll-behavior:contain;padding:24px clamp(24px,4cqw,56px) 40px}.proposal-section>*{max-width:76ch;margin-inline:auto}.empty-proposal{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}.empty-proposal p{max-width:48ch}h4{margin:0 0 8px;font:600 13px/20px var(--ui-font)}p{margin:8px 0;font:12px/20px var(--ui-font);color:var(--muted)}
.chip-branch{min-width:0;max-width:200px}.chip-branch :global(.branch-trigger){min-height:24px;padding:2px 6px;font-size:11px;border:0;background:transparent}.integration-name{display:grid;gap:8px;margin-top:16px;font:500 12px/18px var(--ui-font)}.integration-name input{min-width:0;padding:8px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface);color:var(--ink)}
details{min-width:0;margin:12px 0 0}summary{cursor:pointer;color:var(--ink);font:500 11px/18px var(--ui-font);overflow-wrap:anywhere}pre{margin:8px 0 0;padding:10px;border:1px solid var(--line);border-radius:var(--ui-radius-panel);background:var(--surface,var(--surface));white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto;font:11px/18px ui-monospace,monospace}.proposal-name{display:block;margin:0;font:600 14px/20px var(--ui-font);letter-spacing:0;overflow-wrap:anywhere}.skill-preview{margin-top:24px;font:13px/1.8 var(--ui-font)}.skill-preview :global(.chat-rich){line-height:1.8}.skill-preview :global(.chat-rich h1){font-size:18px;margin:24px 0 12px}.skill-preview :global(.chat-rich h2){font-size:15px;margin:28px 0 10px}.skill-preview :global(.chat-rich p){margin-bottom:16px}.proposal-section>details{border:1px solid var(--line);border-radius:var(--ui-radius-control);overflow:hidden;}
.proposal-section>details>summary{padding:10px 12px;font:500 12px/18px var(--ui-font);background:var(--surface);}
.proposal-section>details>pre{margin:0;border:0;border-top:1px solid var(--line);border-radius:0;}
.proposal-section>details[open]:has(.integration-name){padding:0 12px 12px;}
.skill-metadata{margin-top:0}.skill-metadata summary{color:var(--muted)}.proposal-actions{flex-shrink:0;margin-top:auto;padding:12px 24px 16px;border-top:1px solid var(--line);background:var(--canvas)}.proposal-approval{display:flex;justify-content:flex-end;margin-top:12px}.proposal-approval button{max-width:100%;flex-shrink:1;}.proposal-actions p{margin:8px 0 0;font:11px/18px var(--ui-font)}
.integration-author{container-type:inline-size}
@container (max-width:900px){.repository-toolbar{min-height:56px;padding:10px 16px;gap:8px}.repository-chips{gap:6px}.repository-chip{padding:3px 6px}.author-layout{--chat-default-width:300px}.conversation-feed{padding:16px}.proposal-section{padding:16px}.integration-icon-row{padding-inline:16px}.composer-hint{display:none}}
@container (max-width:560px){.author-layout :global(.chat-resize-handle){display:none}.author-layout{display:flex;flex-direction:column;overflow:auto}.conversation{min-height:440px;border-left:0;border-bottom:1px solid var(--line);flex:0 0 65%}.proposal-panel{overflow:visible;flex:none}.proposal-section{overflow:visible;flex:none}.conversation-empty{padding:12px}}
</style>
