<script>
  import {untrack,tick} from 'svelte';
  import Icon from './Icon.svelte';
  let {session,focusReply}=$props();
  const request=$derived(session.data?.requests?.[0]);
  const question=$derived(request?.questions?.[0]);
  let element=$state(),reviewed=0;
  $effect(()=>{
    const version=session.reviewVersion,current=request;
    untrack(()=>{
      if(version===reviewed||!current)return;reviewed=version;
      void tick().then(()=>{element?.scrollIntoView({block:'nearest',behavior:'instant'});if(request?.kind==='input'&&!question?.optionsOnly)focusReply();});
    });
  });
  async function respond(decision,value){
    if(!request||session.busy)return;
    await session.perform('respond',{instance:session.data.instance,id:request.id,decision,answers:value===undefined?{}:{[question.id]:value}});
  }
</script>
{#if request}
  <section class="bot-request" bind:this={element} aria-label={request.kind==='input'?'Bot question':'Approval request'}>
    <div class="request-heading"><Icon name={request.kind==='input'?'chat':'warning'} size={18}/><h3>{request.title}</h3></div>
    {#if request.reason}<p>{request.reason}</p>{/if}
    {#if request.details}<pre>{request.details}</pre>{/if}
    {#if request.kind==='input'}
      {#if question?.question!==request.title}<p>{question?.question}</p>{/if}
      {#if question?.options?.length}<div class="request-options">{#each question.options as option}<button type="button" title={option.description||''} disabled={session.busy} onclick={()=>respond(undefined,option.label)}>{option.label}</button>{/each}</div>{/if}
      <p class="hint">{question?.optionsOnly?'Choose a response above.':'Reply using the message box below.'}</p>
    {:else}
      <p class="hint">This operation waits for your explicit approval.</p>
      <div class="request-options"><button type="button" disabled={session.busy} onclick={()=>respond('decline')}>Decline</button><button type="button" class="approve" disabled={session.busy} onclick={()=>respond('accept')}>Allow once</button></div>
    {/if}
    {#if request.cancellable}<button type="button" class="cancel-request" disabled={session.busy} onclick={()=>respond('cancel')}>Cancel request</button>{/if}
  </section>
{/if}
<style>
.bot-request{margin:16px 0;padding:16px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--canvas);font:13px/1.6 var(--ui-font);color:var(--ink);}.request-heading{display:flex;align-items:center;gap:8px;}.request-heading :global(svg){flex:none;color:#d9b37b;}h3{margin:0;font:600 13px/20px var(--ui-font);}p{margin:8px 0;overflow-wrap:anywhere;}pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:240px;overflow:auto;margin:12px 0;font:12px/1.6 ui-monospace,monospace;}.hint{color:var(--muted);font-size:12px;}.request-options{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0;}button{padding:6px 10px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface);color:var(--ink);font:500 12px/18px var(--ui-font);cursor:pointer;}button:hover{background:var(--surface-raised);}button:focus-visible{outline:2px solid var(--color-primary);outline-offset:2px;}button:disabled{opacity:.5;cursor:default;}.approve{background:var(--ink);color:var(--canvas);}.approve:hover{opacity:.85;background:var(--ink);}.cancel-request{padding:2px 0;border:0;background:transparent;color:var(--muted);}
</style>
