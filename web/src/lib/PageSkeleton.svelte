<script>
  let {label, layout, chatWidth = null, content} = $props();
  let editorToolbarHeight = $state(null);
  $effect(() => {
    if (layout !== 'editor' || !content) return;
    const resize = new ResizeObserver(() => measure());
    let toolbar;
    function measure() {
      const current = content.querySelector('.repository-toolbar');
      if (current !== toolbar) {
        if (toolbar) resize.unobserve(toolbar);
        toolbar = current;
        if (toolbar) resize.observe(toolbar);
      }
      editorToolbarHeight = toolbar ? `${toolbar.getBoundingClientRect().height}px` : null;
    }
    const changes = new MutationObserver(measure);
    changes.observe(content, {childList:true, subtree:true});
    measure();
    return () => {resize.disconnect(); changes.disconnect();};
  });
  const working = $derived(['split', 'editor', 'chat', 'bot-chat', 'terminal'].includes(layout));
</script>

<div class="page-skeleton" class:working role="status" style:--chat-width={chatWidth}>
  <span class="sr-only">Loading {label}…</span>
  <div class={`placeholder ${layout}`} aria-hidden="true">
    {#if working}
      {#if layout !== 'bot-chat'}<div class="work-toolbar" style:height={layout === 'editor' ? editorToolbarHeight : null}><i></i><i></i></div>{/if}
      {#if layout === 'split' || layout === 'editor'}
        <div class="panes">
          <div class="main-pane">{#if layout === 'editor'}<div class="document-header"><i></i><i></i></div><div class="document"><i></i><i></i><i></i></div><div class="proposal-footer"><i></i><i></i></div>{/if}</div>
          <div class="conversation"><div class="conversation-title"><i></i></div><div class="messages"><i></i><i></i></div><div class="composer"><i></i><span></span></div></div>
        </div>
      {:else if layout === 'bot-chat'}
        <div class="bot-split"><div class="bot-chat-placeholder"><div class="bot-chat-heading"><i></i></div><div class="messages"><i></i><i></i></div><div class="composer"><i></i><span></span></div></div><div class="bot-details-placeholder"><div class="bot-identity-placeholder"><span></span><div><i></i><i></i></div></div>{#each [1,2,3,4] as section}<div class="bot-section-placeholder"><i></i><i></i><i></i></div>{/each}</div></div>
      {:else if layout === 'chat'}
        <div class="messages"><i></i><i></i></div><div class="composer"><i></i><span></span></div>
      {:else}
        <div class="terminal-content"><i></i></div>
      {/if}
    {:else if layout === 'bot-form'}
      <div class="bot-form-fields"><div class="bot-form-intro"><i></i><i></i></div><div class="bot-avatar-field"><span></span><i></i></div><div class="bot-field-pair"><span></span><span></span></div><span class="bot-instructions-field"></span><i></i><div class="bot-form-actions"><span></span></div></div>
    {:else}
      <div class="collection">
        {#if layout === 'services'}<div class="service-tabs"><i></i><i></i></div>{/if}
        <div class="collection-tools">{#if layout !== 'settings'}<div><div class="count-slot"><i></i></div></div>{/if}<span></span></div>
        {#if layout === 'harness'}<div class="harness-note"><i></i></div>{/if}
        {#if layout === 'settings'}
          {#each [1, 2] as row}<div class="setting-row"><div class="setting-info"><div class="title-slot"><i></i></div><div class="description-slot"><i></i></div><div class="switch-slot"><i></i><span></span></div></div><div class="setting-controls"><div class="label-slot"><i></i></div><span class="field-slot"></span>{#if row === 2}<div class="level-slot"><div class="label-slot"><i></i></div><div class="range-slot"><i></i></div></div>{/if}</div></div>{/each}
        {:else if layout === 'harness'}
          {#each [1, 2] as row}<div class="setting-row"><div><i></i><i></i></div><div class="fields"><div><div class="label-slot"><i></i></div><span></span></div></div></div>{/each}
        {:else if layout === 'bots'}
          <div class="bot-placeholder-list">{#each [1, 2, 3] as row}<div class="bot-placeholder-row"><span></span><div><i></i><i></i></div><i></i><i></i></div>{/each}</div>
        {:else if layout === 'list'}
          <div class="workspace-ledger"><div class="workspace-labels"><i></i><i></i><i></i></div>{#each [1, 2, 3] as row}<div class="workspace-placeholder-row"><div><i></i><i></i></div><i></i><i></i><span></span></div>{/each}</div>
        {:else if layout === 'activity'}
          <div class="activity-skeleton-list">{#each [1, 2, 3] as row}<div class="activity-placeholder-row"><span></span><div><i></i><i></i></div><i></i></div>{/each}</div>
        {:else if layout === 'services'}
          <div class="list-heading"><i></i><i></i><i></i><i></i><i></i></div>
          {#each [1, 2, 3, 4] as row}<div class="service-row"><div class="service-identity"><i></i><i></i><i></i></div><div class="service-state"><i></i><i></i></div><div class="service-health"><i></i><i></i></div><div class="service-ports"><i></i><i></i></div><div class="service-actions"><span></span><span></span><span></span></div></div>{/each}
        {:else}
          {#if layout === 'integrations'}<div class="list-heading"><i></i><i></i></div>{/if}
          {#each [1, 2, 3] as row}<div class="list-row"><div><i></i><i></i></div><span></span></div>{/each}
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
.page-skeleton{position:absolute;inset:0;z-index:1;overflow:hidden;background:var(--surface);container-type:inline-size;}
.placeholder{display:flex;flex-direction:column;height:100%;min-width:0;min-height:0;}
.bot-split{display:flex;flex:1;min-height:0;}.bot-chat-placeholder{display:flex;flex:1;flex-direction:column;min-width:0;}.bot-chat-heading{height:48px;flex:none;padding:18px 24px;border-bottom:1px solid var(--line);}.bot-chat-placeholder>.messages{flex:1;width:min(840px,100%);margin:auto;}.bot-chat-placeholder>.composer{width:calc(100% - 48px);max-width:808px;align-self:center;margin:16px 24px 24px;min-height:112px;}.bot-details-placeholder{flex:none;width:320px;padding:20px 16px;border-left:1px solid var(--line);background:var(--canvas);}.bot-identity-placeholder{display:flex;align-items:center;gap:10px;margin-bottom:20px;}.bot-identity-placeholder>span{width:40px;height:40px;}.bot-section-placeholder{border-top:1px solid var(--line);padding:20px 0;min-height:96px;}.bot-section-placeholder>i:first-child{margin-bottom:16px;}@container(max-width:820px){.bot-details-placeholder{width:280px;padding:16px 12px;}}@container(max-width:620px){.bot-split{flex-direction:column;}.bot-chat-placeholder{min-height:280px;}.bot-details-placeholder{width:100%;max-height:45%;border-left:0;border-top:1px solid var(--line);}}.bot-form-fields{width:calc(100% - 48px);max-width:760px;margin:24px auto;}.bot-form-intro{height:70px;}.bot-avatar-field{display:flex;align-items:center;gap:16px;height:100px;}.bot-avatar-field>span{width:64px;height:64px;}.bot-field-pair{display:flex;gap:16px;margin:24px 0;}.bot-field-pair>span{flex:1;height:42px;}.bot-instructions-field{height:200px;margin-bottom:24px;}.bot-form-actions{display:flex;justify-content:flex-end;margin-top:24px;}.bot-form-actions>span{width:100px;height:34px;}.bots .collection{max-width:none;margin-top:16px;}.bots .collection-tools>div{order:2;}.bots .collection-tools>span{width:320px;max-width:60%;order:1;}.bot-placeholder-list{border:1px solid var(--line);border-radius:var(--ui-radius-control);padding-top:42px;}.bot-placeholder-row{display:grid;grid-template-columns:36px minmax(0,1fr) minmax(0,1fr) 150px;align-items:center;gap:20px;padding:12px 16px;min-height:76px;border-top:1px solid var(--line);}.bot-placeholder-row>span{width:36px;height:36px;}.bot-placeholder-row>i{width:90px;margin:0;}@container(max-width:720px){.bot-placeholder-list{padding-top:0;}.bot-placeholder-row{grid-template-columns:36px minmax(0,1fr) 100px;gap:12px;}.bot-placeholder-row>i:last-child{display:none;}}
i{display:block;width:120px;max-width:100%;height:10px;border-radius:3px;background:var(--line);}
i+i{width:70%;margin-top:8px;}
span:not(.sr-only){display:block;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--canvas);}
.collection{container-type:inline-size;width:calc(100% - 48px);max-width:960px;margin:24px auto 0;}
.collection-tools{display:flex;align-items:center;justify-content:space-between;height:36px;margin-bottom:12px;}
.collection-tools span{width:120px;height:36px;}
:is(.list,.integrations,.activity,.services,.settings,.harness) .collection{max-width:none;margin-top:16px;}
:is(.list,.integrations,.activity,.settings,.harness) .collection-tools>div{order:2;}
:is(.list,.integrations,.activity,.settings,.harness) .collection-tools>span{width:320px;max-width:60%;order:1;}
.workspace-ledger{border:1px solid var(--line);border-radius:var(--ui-radius-control);overflow:hidden;}
.workspace-labels,.workspace-placeholder-row{display:grid;grid-template-columns:minmax(160px,1fr) minmax(100px,.55fr) 150px 148px;gap:12px;align-items:center;padding:10px 58px 10px 46px;}
.workspace-labels{height:38px;background:var(--canvas);}
.workspace-labels i+i,.workspace-placeholder-row>i{margin:0;max-width:80px;}
.workspace-placeholder-row{min-height:68px;border-top:1px solid var(--line);}
.workspace-placeholder-row>span{height:32px;}
@container(max-width:820px){.workspace-labels{display:none;}.workspace-placeholder-row{grid-template-columns:minmax(0,1fr) 150px;min-height:108px;padding:12px 16px 12px 46px;}.workspace-placeholder-row>div{grid-column:1;grid-row:1;}.workspace-placeholder-row>i:nth-child(2){grid-column:1;grid-row:2;}.workspace-placeholder-row>i:nth-child(3){grid-column:2;grid-row:1;}.workspace-placeholder-row>span{grid-column:2;grid-row:2;}}
.list-row{display:flex;align-items:center;justify-content:space-between;gap:24px;min-height:56px;padding:8px 0;border-top:1px solid var(--line);}
.list-row>div{flex:1;min-width:0;}
.list-row i+i{width:180px;max-width:70%;}
.list-row>span{width:100px;height:32px;}
.activity-skeleton-list{border:1px solid var(--line);border-radius:var(--ui-radius-control);overflow:hidden;}
.activity-placeholder-row{display:grid;grid-template-columns:28px minmax(0,1fr) 100px;align-items:center;gap:12px;min-height:68px;padding:12px 16px;}
.activity-placeholder-row+.activity-placeholder-row{border-top:1px solid var(--line);}
.activity-placeholder-row>span{width:28px;height:28px;}
.activity-placeholder-row>i{width:80px;justify-self:end;}
@container(max-width:520px){.activity-placeholder-row{grid-template-columns:28px minmax(0,1fr);}.activity-placeholder-row>i{grid-column:2;justify-self:start;}}
.integrations .list-row{min-height:76px;}
.list-heading{display:flex;align-items:center;justify-content:space-between;height:42px;border-top:1px solid var(--line);}
.list-heading i+i{margin:0;width:80px;}
@container(max-width:720px){.integrations .list-heading{display:none;}.integrations .list-row{min-height:148px;}}
.services .collection-tools{margin-bottom:15px;}
.services .collection-tools>div{display:flex;align-items:center;width:320px;max-width:60%;height:36px;padding:0 12px;border:1px solid var(--line);border-radius:var(--ui-radius-control);}
.services .service-row{border-inline:1px solid var(--line);}
.services .service-row:last-child{border-bottom:1px solid var(--line);}
.service-row,.services .list-heading{display:grid;grid-template-columns:27% 14% 12% 25% 22%;align-items:center;gap:0;}
.services .list-heading{height:46px;padding:0 12px;}
.service-row{min-height:88px;padding:10px 12px;border-top:1px solid var(--line);}
.service-row>div{min-width:0;}
.service-row>div:not(.service-actions){padding-right:12px;}
.service-actions{display:flex;gap:6px;}
.service-actions span{width:44px;height:32px;}
.service-tabs{display:flex;align-items:center;gap:16px;height:36px;margin-bottom:16px;border-bottom:1px solid var(--line);}
.service-tabs i{width:60px;margin:0;}
.setting-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;padding:16px;border:1px solid var(--line);}
.setting-row+.setting-row{border-top:0;}
.setting-info{display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:start;column-gap:12px;}
.setting-info>.switch-slot{grid-column:2;grid-row:1/3;margin-top:0;}
.setting-info>.description-slot{grid-column:1;}
@container(max-width:760px){.setting-info{display:block;}.setting-info>.switch-slot{margin-top:8px;}}
.title-slot,.description-slot,.label-slot{display:flex;align-items:center;}
.title-slot{height:22px;}.description-slot{height:21px;margin-top:4px;}.description-slot i{width:70%;}
.switch-slot{display:flex;align-items:center;gap:10px;height:24px;margin-top:8px;}.switch-slot i{width:48px;}.switch-slot span{width:38px;height:24px;border-radius:999px;}
.label-slot{height:18px;}.field-slot{height:36px;margin-top:4px;}
.level-slot{margin-top:12px;}.range-slot{display:flex;align-items:center;height:24px;margin-top:4px;}.range-slot i{width:100%;height:4px;}
.fields span{height:36px;margin-top:4px;}
.harness .fields{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;}
.harness-note{display:flex;align-items:center;height:20px;margin-bottom:12px;}
.count-slot{display:flex;align-items:center;height:20px;}
.count-slot+.count-slot{margin-top:4px;}
.harness .setting-row{grid-template-columns:160px minmax(0,1fr);padding:16px;}
.work-toolbar{display:flex;align-items:center;justify-content:space-between;flex:none;height:48px;padding:8px 24px;border-bottom:1px solid var(--line);}
.work-toolbar i:last-child{width:80px;margin:0;}
.editor .work-toolbar{height:56px;}
.panes{--chat-default-width:max(340px,34%);display:grid;grid-template-columns:minmax(0,1fr) clamp(280px,var(--chat-width,var(--chat-default-width)),calc(100% - 240px));flex:1;min-height:0;}
.main-pane{display:flex;flex-direction:column;min-width:0;min-height:0;background:var(--canvas);}
.proposal-footer{flex:none;min-height:96px;padding:24px 16px;border-top:1px solid var(--line);}
.document-header{display:flex;flex:none;align-items:center;justify-content:space-between;height:64px;padding:8px 24px;border-bottom:1px solid var(--line);background:var(--surface);}
.document-header i+i{width:80px;margin:0;}
.editor .conversation-title{height:64px;}
.document{flex:1;min-height:0;overflow:hidden;padding:24px clamp(24px,4cqw,56px);}
.document i:first-child{height:20px;width:140px;}
.document i+i{margin-top:24px;}
.conversation{display:flex;flex-direction:column;min-width:0;min-height:0;border-left:1px solid var(--line);}
.conversation-title{display:flex;align-items:center;height:48px;flex:none;padding:0 16px;border-bottom:1px solid var(--line);}
.messages{flex:1;min-height:0;padding:24px 18px;}
.messages i+i{margin-top:24px;max-width:320px;}
.composer{position:relative;flex:none;min-height:108px;margin:0 12px 12px;padding:14px;border:1px solid var(--line);border-radius:var(--ui-radius-panel);background:var(--canvas);}
.split .composer{min-height:148px;}
.composer>span{position:absolute;bottom:8px;right:8px;width:28px;height:28px;background:var(--line);}
.chat .messages{width:calc(100% - 48px);max-width:840px;margin-inline:auto;padding:24px 0;}
.chat .composer{width:calc(100% - 48px);max-width:840px;min-height:140px;margin:0 auto 24px;border-radius:12px;}
.terminal-content{flex:1;padding:12px 16px;}
@container(max-width:900px){.services .list-heading{display:none;}.editor .panes{--chat-default-width:300px;}.document{padding:16px;}.service-row{grid-template-columns:minmax(0,1fr) minmax(120px,.6fr);gap:8px 16px;padding:12px 16px;}.service-identity{grid-column:1;grid-row:1;height:67px;}.service-state{grid-column:2;grid-row:1;align-self:start;}.service-ports{grid-column:1;grid-row:2;height:43px;}.service-health{grid-column:2;grid-row:2;align-self:start;}.service-actions{grid-column:1/-1;grid-row:3;justify-content:flex-end;}}
@container(max-width:560px){.editor .panes{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) minmax(0,1fr);}.harness .setting-row{grid-template-columns:120px minmax(0,1fr);}.harness .fields{grid-template-columns:minmax(0,1fr);gap:16px;}}
@container(max-width:480px){.setting-row,.harness .setting-row{grid-template-columns:minmax(0,1fr);gap:12px;}.collection{width:calc(100% - 32px);}}
</style>
