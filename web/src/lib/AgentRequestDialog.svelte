<script>
  import {Modal, Button, Textarea} from 'flowbite-svelte';
  import {untrack} from 'svelte';
  import Icon from './Icon.svelte';
  let {session,slug,chatId}=$props();
  let open=$state(false),answers=$state({});
  const request=$derived(session.data?.requests?.[0]);
  const requestKey=$derived(request ? JSON.stringify([slug,chatId,session.data.instance,request.id]) : '');
  const dialogTitle=$derived(request?.kind==='input'?'Agent question':request?.title||'Agent request');
  const harness=$derived(session.data?.harness?.label||'Agent');
  const valid=$derived(request?.kind!=='input'||request.questions.every(q=>q.required===false||answers[q.id]?.trim()));
  $effect(()=>{
    const key=requestKey,review=session.reviewVersion;
    untrack(()=>{open=!!key;answers=Object.fromEntries((request?.questions||[]).map(q=>[q.id,q.prefill||'']));});
  });
  async function respond(decision){
    if(!request||session.busy||(decision!=='cancel'&&!valid))return;
    await session.perform('respond',{instance:session.data.instance,id:request.id,decision,answers:$state.snapshot(answers)});
  }
</script>
<Modal bind:open outsideclose dismissable={false} size="md" aria-label={dialogTitle} class="modal agent-request-dialog" classes={{body:'agent-request-body'}}>
  {#if request}
    <header class="agent-request-heading"><div><h2>{dialogTitle}</h2><p>{slug?.toUpperCase()} · {session.data.title} · {harness}</p></div><Button color="alternative" aria-label="Review request later" title="Review later" onclick={()=>open=false}><Icon name="close" size={18}/></Button></header>
    <div class="agent-request-content">
      {#if request.reason}<p>{request.reason}</p>{/if}
      {#if request.details}<pre>{request.details}</pre>{/if}
      {#if request.kind==='input'}
        {#each request.questions as q}
          <label><span>{q.question}</span>{#if !q.optionsOnly}<Textarea rows={2} aria-label={q.question} placeholder={q.placeholder||''} bind:value={answers[q.id]}/>{/if}</label>
          {#if q.options?.length}<div class="agent-request-options">{#each q.options as option}<Button color="alternative" size="sm" title={option.description||''} aria-pressed={answers[q.id]===option.label} onclick={()=>answers[q.id]=option.label}>{option.label}</Button>{/each}</div>{/if}
        {/each}
      {:else}<p class="request-hint">This action is waiting for your decision. Closing this dialog does not approve it.</p>{/if}
      {#if session.error}<p role="alert">{session.error}</p>{/if}
    </div>
    <footer class="agent-request-actions"><Button color="alternative" size="sm" onclick={()=>open=false}>Later</Button>
      {#if request.cancellable}<Button color="alternative" size="sm" disabled={session.busy} onclick={()=>respond('cancel')}>Cancel request</Button>{/if}
      {#if request.kind==='input'}<Button size="sm" disabled={session.busy||!valid} onclick={()=>respond()}>Send answers</Button>
      {:else}<Button color="alternative" size="sm" disabled={session.busy} onclick={()=>respond('decline')}>Decline</Button><Button size="sm" disabled={session.busy} onclick={()=>respond('accept')}>Allow once</Button>{/if}
    </footer>
  {/if}
</Modal>
