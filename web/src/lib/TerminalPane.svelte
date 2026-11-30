<script>
  import { Button } from 'flowbite-svelte';
  import { onMount, tick, untrack } from 'svelte';
  import Icon from './Icon.svelte';
  import AgentChat from './AgentChat.svelte';
  import AgentRequestDialog from './AgentRequestDialog.svelte';
  import {AgentSession} from './agent-session.svelte.js';
  const session=new AgentSession();
  let activeChat=$state('default');
  const terminalAvailable=$derived(session.data?.terminal?.available||false);
  $effect(()=>{const target=slug||'@global';activeChat=localStorage.getItem('application.chat.'+target)||'default';});
  function rememberChat(id){localStorage.setItem('application.chat.'+(slug||'@global'),id);}
  let expanded=$state(false);
  function enterDock(){expanded=true;}
  function leaveDock(){expanded=false;}
  let chatVisible=$state(true),attachError=$state(''),attaching=$state(false);
  async function openChatTerminal(){
    if(!terminalAvailable){chatVisible=false;expanded=true;await tick();window.dispatchEvent(new Event('resize'));return;}
    if(attaching)return;attaching=true;attachError='';
    const result=await session.perform('terminal');
    if(result){chatVisible=false;expanded=true;await tick();window.dispatchEvent(new Event('resize'));}
    else attachError=session.error;
    attaching=false;
  }
  let repairing=$state(false),repairNotice=$state('');
  async function repairWorkspace(){
    if(repairing)return;repairing=true;repairNotice='';attachError='';
    const target=slug,id=activeChat;
    try{
      const result=await session.perform('repair');
      if(target!==slug||id!==activeChat)return;
      if(!result){attachError=session.error||'Could not send the repair request.';return;}
      repairNotice='Logs sent to the current agent.';
      if(result.terminal?.linked){chatVisible=false;expanded=true;await tick();window.dispatchEvent(new Event('resize'));}
      else {chatVisible=true;expanded=true;}
    }finally{repairing=false;}
  }
  import '@xterm/xterm/css/xterm.css';
  let { slug, adapter, development = false, standalone = false } = $props();
  let terminal = $state(null);
  $effect(()=>{const target=development ? null : slug,id=activeChat;return untrack(()=>session.connect(target,id));});
  $effect(()=>{if(activeChat)rememberChat(activeChat);});
  $effect(()=>{const target=slug;if(activeChat){chatVisible=!development;attachError='';repairNotice='';}});
  onMount(() => {
    let disposed = false,
      cleanup;
    import('./terminal.js').then((module) => {
      if (disposed) return;
      cleanup = module.initializeTerminal();
      terminal = module;
    });
    return () => {
      disposed = true;
      cleanup?.();
    };
  });
  $effect(() => {
    if (terminal && terminal.terminalSelected !== slug)
      terminal.showTerminal(slug, adapter);
  });
  export function showChat(id) {
    activeChat=id;
    chatVisible=true;
  }
  export function showWorkspaceAgent() { showChat('default'); }
  export function getSearchTerminal() {
    return chatVisible ? undefined : terminal?.terminalSessions.get(slug)?.term;
  }
  export function toggleView() {
    if(development||!slug||attaching)return;
    if(chatVisible)return openChatTerminal();
    chatVisible=true;
  }
  export function focus() {
    chatVisible=false;
    requestAnimationFrame(()=>terminal?.terminalSessions.get(slug)?.term.focus());
  }
  export function forget(name) {
    const s = terminal?.terminalSessions.get(name);
    if (s) {
      s.active = false;
      terminal.disconnect(s);
      clearTimeout(s.inputTimer);
      s.term.dispose();
      s.box.remove();
      terminal.terminalSessions.delete(name);
    }
  }
</script>

<aside onmouseenter={enterDock} onmouseleave={leaveDock} class:agent-expanded={expanded} data-react-grab-ignore id="terminal-pane" aria-label={development ? 'Terminal' : slug ? 'Workspace agent and terminal' : 'General chat'} class:chat-mode={chatVisible}>
  {#if repairNotice}<p class="repair-notice" role="status">{repairNotice}</p>{/if}
  {#if attachError}<p class="attach-error" role="alert">{attachError}</p>{/if}
  {#if !development}<div class="chat-host" hidden={!chatVisible}><AgentChat slug={slug || '@global'} {session} {standalone} openTerminal={openChatTerminal} revealChat={()=>{chatVisible=true;expanded=true;}} bind:chatId={activeChat}/></div>{/if}
  <div class="terminal-content" class:editor-hidden={chatVisible}>
    {#if !development&&!chatVisible&&session.data?.error}<p class="attach-error" role="alert">{session.data.error}</p>{/if}
    <div class="session-tabs">
      <div id="terminal-tabs" class="session-tab-list" role="tablist" aria-label={development ? 'Terminals' : 'Workspace terminals'}></div>
      {#if development}
        <button type="button" class="session-tab-action" onclick={()=>terminal?.createTerminal()}><Icon name="plus" size={16}/> New terminal</button>
        <button type="button" class="session-tab-action terminal-utility" title="Clear screen" onclick={()=>terminal?.clearTerminal()}>Clear</button>
        <button type="button" class="session-tab-action terminal-utility" title="Reconnect to session" onclick={()=>terminal?.reconnectTerminal()}>Reconnect</button>
      {:else}
        <div class="terminal-actions">
          <Button color="alternative" size="sm" aria-label="Diagnose and fix workspace" title="Send service logs to the current agent to diagnose, fix and start this workspace" disabled={!slug||repairing||session.busy} aria-busy={repairing} onclick={repairWorkspace}><Icon name="wrench" size={16}/></Button>
          {#if session.data?.requests?.length}<Button color="alternative" size="sm" aria-label="Review pending request" title="Review pending request" onclick={()=>session.review()}><Icon name="warning" size={16}/></Button>{/if}
          <Button color="alternative" size="sm" title="Clear screen" onclick={()=>terminal?.clearTerminal()}>Clear</Button>
          <Button color="alternative" size="sm" title="Reconnect to session" onclick={()=>terminal?.reconnectTerminal()}>Reconnect</Button>
        </div>
      {/if}
    </div>
    <div id="terminal-status" role="status">Select a workspace</div>
    <div id="terminal-sessions"></div>
    <div id="terminal-path">Local shell · no container</div>
  </div>

</aside>
{#if !development}<AgentRequestDialog {session} {slug} chatId={activeChat}/>{/if}

<style>
.session-tab-action{display:inline-flex;flex:none;align-items:center;justify-content:center;gap:6px;padding:0 8px}
.session-tabs .terminal-utility{border-color:transparent;color:var(--muted);}
.repair-notice{margin:0;padding:6px 16px;font:12px/18px var(--ui-font);color:var(--muted)}.chat-host{display:flex;flex:1;min-height:0;flex-direction:column}.chat-host[hidden]{display:none}.attach-error{padding:8px 16px;margin:0;color:var(--danger);font-size:12px}</style>
