<script>
  import {untrack} from 'svelte';
  import AgentChat from './AgentChat.svelte';
  import BotDetails from './BotDetails.svelte';
  import {AgentSession} from './agent-session.svelte.js';
  let {bot,reviewVersion=0}=$props();
  const session=new AgentSession('/settings/bots/session');
  const botId=$derived(bot.id);
  $effect(()=>{const id=botId;return untrack(()=>session.connect(id,'default'));});
  $effect(()=>{reviewVersion;untrack(()=>session.review());});
</script>
<div class="bot-work-area">
  <section class="bot-conversation" aria-label={bot.name+' conversation'}>
    {#if session.data&&session.data.integrationReady!==true}<div class="integration-warning" role="alert"><p>{session.data.integrationError||'NuZ integration needs reconnecting.'}</p><button type="button" disabled={session.busy||['running','approval','connecting'].includes(session.data.status)} onclick={()=>session.perform('refresh-runtime')}>Reconnect bot runtime</button><small>The conversation is preserved. Stop active work and clear the message queue first.</small></div>{/if}
    {#if session.data?.notificationError}<p class="bot-save-error" role="alert">{session.data.notificationError}</p>{/if}
    <AgentChat slug={bot.id} {session} {bot} standalone revealChat={()=>{}}/>
  </section>
  <BotDetails {bot} {session}/>
</div>
<style>
.bot-work-area{container-type:inline-size;display:flex;flex:1;min-width:0;min-height:0;width:100%;height:100%;overflow:hidden;}
.bot-conversation{display:flex;flex:1;flex-direction:column;min-width:0;min-height:0;overflow:hidden;}
.integration-warning{padding:12px 24px;border-bottom:1px solid var(--line);font:12px/18px var(--ui-font);color:#d9b37b;}.integration-warning p{margin:0 0 8px;}.integration-warning button{padding:6px 10px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface-raised);color:var(--ink);cursor:pointer;}.integration-warning small{display:block;margin-top:8px;color:var(--muted);}
.bot-save-error{padding:8px 24px;margin:0;color:var(--danger);}
@container(max-width:620px){.bot-work-area{flex-direction:column;}.bot-conversation{min-height:280px;}}
</style>
