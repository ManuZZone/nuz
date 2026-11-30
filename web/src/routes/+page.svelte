<script>
  import brand from '$lib/brand.js';
  import {page as appPage} from '$app/state';
  import PageSkeleton from '$lib/PageSkeleton.svelte';
  let pageContent = $state();
  let integrationSettings = $state();
  let harnessSettings = $state();
  let pageLoading = $state(false);
  import {navigate,routeFor} from '$lib/app-navigation.js';
  import AppBack from '$lib/ui/AppBack.svelte';
  import AppSearch from '$lib/AppSearch.svelte';
  import PageSearch from '$lib/PageSearch.svelte';
  let pageQuery = $state('');
  let appSearch;
  let searchText = $state('');
  function submitSearch(event) {
    event.preventDefault();
    closeHeader();
    void appSearch?.open(searchText);
  }
  import ChatResizeHandle from '$lib/ChatResizeHandle.svelte';
  let chatWidth=$state(null);
  const appUrl=$derived(new URL(appPage.state.nuzPath||appPage.url.href,appPage.url));
  const developmentTerminal=$derived(appPage.data.developmentTerminal===true);
  let openInstaller = $state(null), installerOpening = $state(false);
  onMount(() => {openInstaller = window.desktop?.openInstaller ?? null;});
  async function showInstaller() {
    closeHeader();
    installerOpening = true;
    try {await openInstaller();}
    finally {installerOpening = false;}
  }
  const route=$derived(routeFor(appUrl,developmentTerminal));
  import HeaderPopover from '$lib/ui/HeaderPopover.svelte';
  import AppModal from '$lib/ui/AppModal.svelte';
  import { Button, Input, Textarea, Select, Range, Tooltip } from 'flowbite-svelte';
  import AnnotationOverlay from '$lib/AnnotationOverlay.svelte';
  let annotation;
  let sidebarCollapsed = $state(false);
  const sidebarCompact = $derived(sidebarCollapsed);
  async function toggleSidebar() {
    closeHeader();
    sidebarCollapsed = !sidebarCollapsed;
    await tick();
    window.dispatchEvent(new Event('resize'));
  }
  const page=$derived(route.page);
  const development=$derived(page==='development');
  const pagePath=$derived(appUrl.pathname);
  const findPageText=$derived(page==='adapters' && route.author);
  const skeletonLayout = $derived(page === 'studio' ? (route.workspace ? 'split' : 'chat')
    : development ? 'terminal' : page === 'adapters' ? (route.author ? 'editor' : 'integrations')
    : page === 'settings' ? (route.section === 'harnesses' ? 'harness' : 'settings')
    : page === 'bots' ? (route.bot === 'new' || route.editing ? 'bot-form' : route.bot ? 'bot-chat' : 'bots')
    : page === 'infrastructure' ? 'services' : page === 'monitoring' ? 'activity' : 'list');
  $effect.pre(() => {
    pagePath;
    pageQuery = '';
    pageLoading = true;
    const timer = setTimeout(() => { pageLoading = false; }, 400);
    return () => clearTimeout(timer);
  });
  $effect(()=>{if(route.page==='studio'){selected=route.workspace||null;if(route.workspace){const view=appUrl.searchParams.get('view');if(view)views[route.workspace]=view;else delete views[route.workspace];}}});
  async function openWorkspace(slug) {
    select(slug);
    closeHeader();
    await tick();
    window.dispatchEvent(new Event('resize'));
  }
  const environmentLabel = $derived(!current ? 'No workspace' : current.start_pending || current.status==='starting' ? 'Starting' : current.status==='failed' ? 'Failed' : current.ready ? 'Running' : current.running ? 'Verification required' : 'Stopped');
  import { onMount, tick } from 'svelte';
  import WorkspaceViewMenu from '$lib/WorkspaceViewMenu.svelte';
  import WorkspacesPage from '$lib/WorkspacesPage.svelte';
  import BotsPage from '$lib/BotsPage.svelte';
  import InfrastructurePage from '$lib/InfrastructurePage.svelte';
  import StackSettings from '$lib/StackSettings.svelte';
  import HarnessSettings from '$lib/HarnessSettings.svelte';
  import AgentToolsSettings from '$lib/AgentToolsSettings.svelte';
  import Monitoring from '$lib/Monitoring.svelte';
  import Icon from '$lib/Icon.svelte';
  import TerminalPane from '$lib/TerminalPane.svelte';
  import WorkspaceStatus from '$lib/WorkspaceStatus.svelte';
  import WorkspaceHealth from '$lib/WorkspaceHealth.svelte';
  import ThinkingOrb from '$lib/ThinkingOrb.svelte';
  let uiScale = $state(100), terminalScale = $state(100), linkedZoom = $state(true);
  const clampZoom = (value) => Math.max(50, Math.min(150, Math.round((Number(value) || 100) / 10) * 10));
  function applyZoom() {
    document.documentElement.style.setProperty('--panel-scale', String(uiScale / 100));
    document.documentElement.style.setProperty('--terminal-scale', String(terminalScale / 100));
    localStorage.setItem('workspace.panel-scale', String(uiScale));
    localStorage.setItem('workspace.terminal-scale', String(terminalScale));
    localStorage.setItem('workspace.zoom-linked', String(linkedZoom));
    window.dispatchEvent(new Event('workspace:scale'));
  }
  function setUiScale(value) {
    uiScale = clampZoom(value);
    if (linkedZoom) terminalScale = uiScale;
    applyZoom();
  }
  function setTerminalScale(value) {
    terminalScale = clampZoom(value);
    applyZoom();
  }
  function setLinkedZoom(value) {
    linkedZoom = value;
    if (linkedZoom) terminalScale = uiScale;
    applyZoom();
  }
  let brandMessageIndex = $state(0);
  let environments = $state([]),
    selected = $state(null);
  let connected = $state(false);
  let workingChats = $state(new Set());
  let cleanups = $state([]);
  let bots = $state(null), botNotifications = $state([]), botLoadError = $state(''), botNotificationError = $state(''), botReviewVersion = $state(0);
  const activeBot = $derived(bots?.find(bot=>bot.id===route.bot));
  const notificationCount = $derived(notifications.length + botNotifications.length);
  function botChanged(bot){bots=[...(bots||[]).filter(item=>item.id!==bot.id),bot];}
  async function dismissBotNotifications(events){
    botNotificationError='';
    try{
      await Promise.all([...new Set(events.map(event=>event.botId))].map(async id=>{
        const ids=events.filter(event=>event.botId===id).map(event=>event.id);
        await request('/settings/bots',{action:'dismiss',id,ids});
        botNotifications=botNotifications.filter(event=>!ids.includes(event.id));
      }));
    }catch(error){botNotificationError=error.message;}
  }
  function clearNotifications(){dismissNotifications(notifications);void dismissBotNotifications(botNotifications);}
  let dismissedNotifications=$state([]);
  const notificationKey=job=>JSON.stringify([job.slug,job.created_at||job.started_at||job.id||'',job.status,job.message]);
  const notifications=$derived(cleanups.filter(job=>!dismissedNotifications.includes(notificationKey(job))));
  function dismissNotifications(jobs){dismissedNotifications=[...new Set([...dismissedNotifications,...jobs.map(notificationKey)])].slice(-2000);localStorage.setItem('application.dismissed-notifications',JSON.stringify(dismissedNotifications));}
  let dismissedActivity=$state([]);
  const visibleActivity=$derived(cleanups.filter(job=>!dismissedActivity.includes(notificationKey(job))));
  function clearActivity(){
    dismissedActivity=[...dismissedActivity,...visibleActivity.map(notificationKey)];
    localStorage.setItem('application.dismissed-activity',JSON.stringify(dismissedActivity));
  }

  let headerMenu = $state(null);
  let menuTrigger;
  const activities = $derived(headerMenu === 'activity');
  function toggleHeader(name, event) {
    menuTrigger = event.currentTarget;
    headerMenu = headerMenu === name ? null : name;
  }
  function closeHeader(restore = false) {
    headerMenu = null;
    if (restore) menuTrigger?.focus();
  }
  const cleaning = (slug) => cleanups.some(job => job.slug === slug && ['queued', 'running'].includes(job.status));
  let starting = $state(false),
    startMessage = $state(''),
    startSlug = $state(null);
  let newDialog, removeDialog;
  let terminal = $state();
  function openNewWorkspace(definitionId) {
    if(typeof definitionId==='string')stackDefinition=definitionId;
    closeHeader();
    formError = '';
    navigate('/workspaces/new'+(typeof definitionId==='string'?'?integration='+encodeURIComponent(definitionId):''));
  }
  $effect(()=>{const creatingRoute=route.create;const integration=appUrl.searchParams.get('integration');if(integration)stackDefinition=integration;void tick().then(()=>{if(creatingRoute)newDialog?.showModal();else newDialog?.close();});});
  function closeNewWorkspace(){if(route.create){if(appPage.state.nuzDepth>0)history.back();else navigate('/workspaces',{replace:true});}}
  let workspaceName = $state(''),
    prompt = $state(''),
    creating = $state(false),
    formError = $state('');
  let removal = $state(null),
    confirmation = $state(''),
    removing = $state(false),
    checkingRemoval = $state(false),
    removalCheck = $state(null),
    removeError = $state('');
  let removalCheckId = 0;
  let versions = $state({});
  let navigation = $state({});
  let views = $state({});
  function openMonitoring(section='activity'){closeHeader();navigate('/monitoring/'+section);}

  let stackDefinitions=$state([]),stackAdapters=$state([]),stackDefinition=$state('');
  let integrationIcons=$state({});
  function integrationIconSaved(id,icon){integrationIcons[id]=icon;}
  let workbenchFilter = $state(null);
  const workbenchIntegration = $derived(stackDefinitions.find(definition => definition.id === workbenchFilter));
  const selectedIntegration = $derived(stackDefinitions.find(definition => definition.id === stackDefinition));
  const workbenchWorkspaces = $derived(workbenchIntegration
    ? environments.filter(env => env.integration_id === workbenchIntegration.id)
    : environments);
  onMount(()=>{window.addEventListener('workspace:stack-settings',stackSettingsChanged);return ()=>window.removeEventListener('workspace:stack-settings',stackSettingsChanged);});
  function stackSettingsChanged(event){stackDefinitions=event.detail.definitions;stackDefinition=event.detail.default;stackAdapters=event.detail.adapters;}
  const descriptorFor = id => stackAdapters.find(adapter => adapter.id === id);
  const activityControl={page:'monitoring',section:'activity',label:'Activity',icon:'clock'};
  const sidebarControls=$derived([
    {page:'settings',section:'tools',label:'Settings',icon:'settings'},
    {page:'settings',section:'harnesses',label:'Agent profiles',icon:'bolt'}
  ]);
  const controlTitle=$derived([activityControl,...sidebarControls].find(item=>item.page===page && item.section===route.section)?.label || (page==='settings'?'Settings':'Monitoring'));
  const pageTitle=$derived.by(()=>{
    switch(page){
      case 'workspaces': return 'Workspaces';
      case 'bots': return route.bot==='new' ? 'Create bot' : route.editing ? 'Edit bot' : activeBot?.name || 'Bots';
      case 'infrastructure': return 'Infrastructure';
      case 'adapters': return route.author ? route.integration ? 'Edit integration' : 'Create integration' : 'Integrations';
      case 'settings':
      case 'monitoring': return controlTitle;
      case 'development': return 'Terminal';
      default: return selected || 'Chat';
    }
  });
  const configured = env => descriptorFor(env?.adapter)?.creation === 'configured';
  const searchWorkspaces=$derived(environments.filter(env=>!cleaning(env.slug)).map(env=>({slug:env.slug,operator:configured(env)})));
  const searchEntries=$derived([
    {label:'Workspaces',category:'Page',href:'/workspaces'},
    {label:'Bots',category:'Page',href:'/bots'},
    ...(bots||[]).map(bot=>({label:bot.name,category:'Bot',detail:bot.specialty,href:'/bots/'+bot.id})),
    {label:'Infrastructure',category:'Page',href:'/infrastructure'},
    {label:'Integrations',category:'Page',href:'/integrations'},
    ...(developmentTerminal?[{label:'Terminal',category:'Page',href:'/terminal'}]:[]),
    ...[activityControl,...sidebarControls].map(({page,section,label})=>({label,category:page==='settings'?'Setting':'Page',href:'/'+page+'/'+section})),
    ...searchWorkspaces.map(({slug})=>({label:slug,category:'Workspace',slug})),
    ...stackDefinitions.map(item=>({label:item.name,category:'Integration',href:item.adapter==='command'?'/integrations/'+encodeURIComponent(item.id)+'/edit':'/integrations'})),
    ...visibleActivity.map(job=>({label:job.slug,category:'Activity',detail:job.status,href:'/monitoring/activity'})),
  ]);
  async function openSearchResult(result){
    if(result.slug){
      await openWorkspace(result.slug==='@global'?null:result.slug);
      if(result.chatId)terminal?.showChat(result.chatId);
    }else navigate(result.href);
  }
  const optionsFor = env => env?.views || [];
  let openedViews = $state({});
  const viewOf = (slug) => {const options=optionsFor(environments.find(e=>e.slug===slug));return options.some(v=>v.id===views[slug])?views[slug]:options[0]?.id;};
  const viewKey = (slug, view = viewOf(slug)) => `${slug}:${view}`;
  const viewUrl = (env, view = viewOf(env.slug)) => (optionsFor(env).find(v => v.id === view)?.url || '{app_url}').replaceAll('{slug}',env.slug).replaceAll('{app_url}',env.url);
  function frameFor(slug, view = viewOf(slug)) {return [...document.querySelectorAll('iframe')].find(frame => frame.dataset.workspace === slug && frame.dataset.view === view)}
  function toggleView(slug, view) {
    selected=slug;
    navigate('/workspace/'+encodeURIComponent(slug)+'?view='+encodeURIComponent(view));
    openedViews[viewKey(slug)] = true;
    views[slug] = view;
    openedViews[viewKey(slug,view)] = true;
  }

  function frameCommand(type) {
    if(!current)return;
    const frame=frameFor(selected);if(!frame)return;
    if(type==='workspace:reload'&&!navigation[viewKey(selected)]){
      // Cross-origin apps without the navigation bridge still support reloading.
      frame.src=viewUrl(current);return;
    }
    frame.contentWindow?.postMessage({type},new URL(viewUrl(current)).origin);
  }
  function frameLoaded(event,env,view){
    delete navigation[viewKey(env.slug,view)];
    event.currentTarget.contentWindow?.postMessage({type:'workspace:query'},new URL(viewUrl(env,view)).origin);
  }
  function frameMessage(event) {
    if (event.data?.type !== 'workspace:navigation') return;
    for (const env of environments) for (const view of optionsFor(env).map(v=>v.id)) {
      const frame = frameFor(env.slug, view);
      if (!frame || frame.contentWindow !== event.source || new URL(viewUrl(env,view)).origin !== event.origin) continue;
      try {const url=new URL(event.data.url);if(url.origin!==event.origin)return;navigation[viewKey(env.slug,view)]={url:url.href,canGoBack:event.data.canGoBack===true,canGoForward:event.data.canGoForward===true}}catch{}
      return;
    }
  }
  const current = $derived(environments.find((e) => e.slug === selected));
  function canPreview(env) {
    return !!(env?.ready || (env?.running && env.views?.length && env.services?.length &&
      env.services.every(service => service.status === 'running')));
  }
  const active = $derived(environments.filter((e) => canPreview(e) && !cleaning(e.slug)));
  const previewAvailable = $derived(canPreview(current));
  const brandMessages = $derived.by(() => {
    const messages = [];
    for (const job of cleanups.filter(job => ['queued', 'running'].includes(job.status)))
      messages.push(`Cleaning up ${job.slug}`);
    if (creating) messages.push('Creating your workspace');
    if (starting) messages.push(`Starting ${startSlug}`);
    for (const env of environments) {
      if (cleaning(env.slug)) continue;
      if (env.status === 'failed') messages.push(`${env.slug} needs attention`);
      else if (env.status === 'degraded') messages.push(`${env.slug} is partially running`);
      else if (env.start_pending || env.status === 'starting') messages.push(`Starting ${env.slug}`);
      else if (env.creation_message) messages.push(`Preparing ${env.slug}`);
    }
    if (current && !cleaning(current.slug))
      messages.push(`${current.views?.find(view=>view.id===viewOf(current.slug))?.label || 'Workspace'} · ${current.slug}`);
    if (active.length) messages.push(`${active.length} workspace${active.length === 1 ? '' : 's'} running`);
    if (!messages.length) messages.push('Your local workspaces', 'Ready for your next workspace');
    return [...new Set(messages)];
  });
  const brandMessage = $derived(brandMessages[brandMessageIndex % brandMessages.length]);
  function select(slug) {
    selected = slug;
    navigate(slug?'/workspace/'+encodeURIComponent(slug):'/bots');
    startMessage = '';
  }
  async function request(path, payload) {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Operation failed');
    return data;
  }
  async function start() {
    const slug = selected;
    if (starting || !slug) return;
    starting = true;
    startSlug = slug;
    startMessage = 'Starting…';
    try {
      const result = await request('/api/workspaces/action',{action:'start',slug,adapter:environments.find(e=>e.slug===slug)?.adapter});
      startMessage = result.message;
      terminal?.focus();
    } catch (error) {
      startMessage = error.message;
    } finally {
      starting = false;
    }
  }
  async function create(event) {
    event.preventDefault();
    creating = true;
    formError = '';
    const integrationId = stackDefinition;
    try {
      const result = await request('/api/workspaces/action',{action:'create',slug:workspaceName,stack:integrationId,...(selectedIntegration?.skill && prompt.trim() ? {prompt} : {})});
      environments = [
        ...environments,
        {
          slug: result.slug,
          adapter: result.adapter,
          integration_id: integrationId,
          views: [],
          url: 'http://' + result.slug + '.workspace.localhost',
          ready: false,
          status: result.phase,
          creation_message: result.message,
          analysis_agent: result.analysis_agent,
          processes: [],
          bucket: '',
          removable: true,
        },
      ];
      await openWorkspace(result.slug);
      newDialog.close();
      workspaceName = '';
      prompt = '';
    } catch (error) {
      formError = error.message;
    } finally {
      creating = false;
    }
  }
  function openRemove(slug) {
    removal = slug;
    confirmation = '';
    removeDialog.showModal();
    void checkRemoval();
  }
  async function checkRemoval() {
    const slug = removal;
    const checkId = ++removalCheckId;
    checkingRemoval = true;
    removalCheck = null;
    removeError = '';
    try {
      const result = await request('/api/workspaces/action',{action:'check-destroy',slug,confirmation:slug,adapter:environments.find(e=>e.slug===slug)?.adapter});
      if (checkId === removalCheckId) removalCheck = result;
    } catch (error) {
      if (checkId === removalCheckId) removeError = error.message;
    } finally {
      if (checkId === removalCheckId) checkingRemoval = false;
    }
  }
  async function remove(event) {
    event.preventDefault();
    if (removing || checkingRemoval || confirmation !== removal || !(removalCheck?.valid || removalCheck?.approval)) return;
    removing = true;
    removeError = '';
    try {
      const result = await request('/api/workspaces/action',{action:'destroy',slug:removal,confirmation,adapter:environments.find(e=>e.slug===removal)?.adapter,...(removalCheck.approval ? {branch_approval:removalCheck.approval} : {})});
      cleanups = [result, ...cleanups.filter(job => job.slug !== removal)];
      headerMenu = 'activity';
      terminal?.forget(removal);
      if (selected === removal) select(environments.find(e => e.slug !== removal && !cleaning(e.slug))?.slug || null);
      removeDialog.close();
    } catch (error) {
      removalCheck = null;
      confirmation = '';
      removeError = error.message;
    } finally {
      removing = false;
    }
  }
  onMount(() => {
    try{const saved=JSON.parse(localStorage.getItem('application.dismissed-notifications')||'[]');if(Array.isArray(saved))dismissedNotifications=saved.filter(v=>typeof v==='string');}catch{}
    try{const saved=JSON.parse(localStorage.getItem('application.dismissed-activity')||'[]');if(Array.isArray(saved))dismissedActivity=saved.filter(v=>typeof v==='string');}catch{}

    request('/settings/stacks',{action:'read'}).then(data=>{stackDefinitions=data.definitions;stackDefinition=appUrl.searchParams.get('integration')||data.default;stackAdapters=data.adapters;}).catch(()=>{});
    request('/settings/stacks',{action:'icons'}).then(data=>{integrationIcons={...data.icons,...integrationIcons};}).catch(()=>{});

    linkedZoom = localStorage.getItem('workspace.zoom-linked') !== 'false';
    uiScale = clampZoom(localStorage.getItem('workspace.panel-scale'));
    terminalScale = linkedZoom ? uiScale : clampZoom(localStorage.getItem('workspace.terminal-scale') ?? uiScale);
    applyZoom();
    let stopped = false,
      timer;
    const abort = new AbortController();
    async function poll() {
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(5000)]);
      const botActivity = fetch('/settings/bots', {signal,cache:'no-store'}).then(async response=>{
        const data=await response.json();if(!response.ok)throw Error(data.error||'Bots unavailable.');
        if(!stopped){bots=data.bots;botNotifications=data.notifications;botLoadError='';}
      }).catch(error=>{if(!stopped)botLoadError='Could not refresh bots. '+error.message;});
      const activity = fetch('/settings/chat/activity', {signal}).then(async response => {
        if (!response.ok) throw Error();
        const {workspaces} = await response.json();
        if (!stopped) workingChats = new Set(workspaces);
      }).catch(() => {if (!stopped) workingChats = new Set();});
      try {
        const response = await fetch('/api/environments', {cache: 'no-store', signal});
        if (!response.ok) throw Error();
        const data = await response.json();
        if (data.error) throw Error();
        if (stopped) return;
        const pending = environments.filter(
          (e) =>
            e.status === 'queued' &&
            !data.environments.some((n) => n.slug === e.slug),
        );
        environments = [...data.environments, ...pending];
        const startedEnvironment = environments.find(env => env.slug === startSlug);
        if (!starting && startedEnvironment?.ready && !startedEnvironment.start_pending) {
          startMessage = '';
          startSlug = null;
        }
        const incoming = data.cleanups || [];
        cleanups = [...incoming, ...cleanups.filter(job => !incoming.some(next => next.slug === job.slug) && ['queued','running'].includes(job.status))];

        connected = true;
      } catch {
        if (!stopped) connected = false;
      } finally {
        await Promise.all([activity,botActivity]);
        if (!stopped) timer = setTimeout(poll, 3000);
      }
    }
    poll();
    const brandTimer = setInterval(() => brandMessageIndex += 1, 6000);
    let clock;
    function tick() {
      clock = requestAnimationFrame(tick);
    }
    clock = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(clock);
      clearInterval(brandTimer);
      document.documentElement.style.removeProperty('--panel-scale');
      document.documentElement.style.removeProperty('--terminal-scale');
      stopped = true;
      clearTimeout(timer);
      abort.abort();
    };
  });
</script>

<svelte:head
  ><title>{brand.name}</title><link rel="icon" href={brand.logo}/><script
    src="/__workspace/react-grab.js"
  ></script></svelte:head
>
<svelte:window
  onclick={(event) => { if (headerMenu && !event.composedPath().some(node => node instanceof Element && node.matches('.studio-sidebar, .header-menu, #view-toggle, dialog'))) closeHeader(); }}
  onmessage={frameMessage}
  onkeydown={(event) => {
    if (event.key === 'Escape' && headerMenu) { event.preventDefault(); closeHeader(true); }
  }}
/>
<AppSearch bind:this={appSearch} entries={searchEntries} workspaces={searchWorkspaces} choose={openSearchResult}/>
{#snippet sidebarTooltip(label)}
  <Tooltip placement="right" strategy="fixed" arrow={false} type="light" class="sidebar-tooltip">{label}</Tooltip>
{/snippet}
<div class="studio-shell" class:sidebar-collapsed={sidebarCompact}>
  <nav id="studio-navigation" class="studio-sidebar" aria-label="Main navigation">
    <div class="navigation-mark"><img src={brand.logo} alt="" width="28" height="28"/><strong>{brand.name}</strong></div>
    <Button color="alternative" class="sidebar-action" aria-label="Search NuZ" aria-haspopup="dialog" onclick={()=>{closeHeader();void appSearch?.open(searchText);}}><Icon name="search" size={18}/><span class="sidebar-label">Search</span></Button>
    {@render sidebarTooltip('Search NuZ')}
    <form class="sidebar-search workbench-search" role="search" onsubmit={submitSearch}>
      <button type="submit" aria-label="Open search" aria-haspopup="dialog" title="Search"><Icon name="search" size={16}/></button>
      <input type="search" bind:value={searchText} aria-label="Search" aria-haspopup="dialog" placeholder="Search anything…" autocomplete="off"/>
    </form>
    <div class="sidebar-section" role="group" aria-labelledby="sidebar-overview-title">
      <h2 id="sidebar-overview-title" class="sidebar-section-title">Overview</h2>
      <Button color="alternative" class="sidebar-action" onclick={() => {closeHeader();navigate('/workspaces');}} aria-label="Workspaces" aria-current={page==='workspaces' ? 'page' : undefined}>
        <Icon name="layers" size={18}/><span class="sidebar-label">Workspaces</span>
      </Button>
      {@render sidebarTooltip('Workspaces')}
      <Button color="alternative" class="sidebar-action" onclick={()=>{closeHeader();navigate('/bots');}} aria-label="Bots" aria-current={page==='bots' ? 'page' : undefined}><Icon name="bot" size={18}/><span class="sidebar-label">Bots</span></Button>
      {@render sidebarTooltip('Bots')}
      {#if bots?.length}
        <div class="sidebar-bots" aria-label="Your bots">
          {#each bots as bot (bot.id)}
            <a class="sidebar-bot" href={'/bots/'+bot.id} title={bot.name} aria-current={page==='bots'&&route.bot===bot.id?'page':undefined} onclick={event=>{if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();closeHeader();navigate('/bots/'+bot.id);}}>
              <img src={bot.avatar} alt="" width="20" height="20"/>
              <span class="sidebar-label">{bot.name}</span>
              {#if ['working','connecting'].includes(bot.status)}<span class="sidebar-bot-spinner" role="status" aria-label={bot.status==='working'?'Working':'Connecting'}></span>{:else if ['waiting','failed','interrupted'].includes(bot.status)}<span class="sidebar-bot-attention" role="status" aria-label={bot.status==='waiting'?'Needs your response':bot.status==='failed'?'Failed':'Interrupted'}><Icon name="warning" size={14}/></span>{/if}
            </a>
          {/each}
        </div>
      {/if}
      <Button color="alternative" class="sidebar-action" onclick={()=>openMonitoring(activityControl.section)} aria-label={activityControl.label} aria-current={page===activityControl.page && route.section===activityControl.section ? 'page' : undefined}><Icon name={activityControl.icon} size={18}/><span class="sidebar-label">{activityControl.label}</span></Button>
      {@render sidebarTooltip(activityControl.label)}
    </div>
  <section id="workbench-workspaces" class="workbench-rail" aria-label="Workbench workspaces">
    <div class="sidebar-section" role="group" aria-label="Workbench">
      <h2 class="sidebar-section-title">Integrations</h2>
      {#each stackDefinitions as integration (integration.id)}
        <Button color="alternative" class="sidebar-action" aria-label={integration.name} aria-pressed={workbenchIntegration?.id === integration.id} aria-controls="workbench-workspaces" title={integration.name} onclick={() => {closeHeader();workbenchFilter = workbenchIntegration?.id === integration.id ? null : integration.id;}}>
          {#if integrationIcons[integration.id]}<img class="workbench-icon" src={integrationIcons[integration.id]} alt="" width="16" height="16"/>{/if}
          <span class="sidebar-label workbench-label">{integration.name}</span>
        </Button>
      {/each}
    </div>

      <div class="workbench-list-heading"><h2>Workspaces <span>{workbenchWorkspaces.length}</span></h2><button type="button" class="workbench-create" aria-label="New workspace" title="New workspace" onclick={openNewWorkspace}><Icon name="plus" size={18}/></button></div>
      <div class="workbench-rail-list">
      {#each workbenchWorkspaces as env (env.slug)}
        {@const status = cleaning(env.slug) ? 'Cleaning…' : env.status === 'failed' ? 'Failed' : env.start_pending ? 'Starting' : env.creation_message ? 'Preparing…' : env.ready ? 'Running' : env.running ? 'Verification required' : env.status}
        {@const chatWorking = workingChats.has(env.slug)}
        <div class="sidebar-workspace-row">
          <button type="button" class="sidebar-workspace" title={chatWorking ? env.slug+' · Chat in progress' : env.slug} aria-label={'Open workspace '+env.slug+(status === 'Running' ? ', Running' : '')+(chatWorking ? ', chat in progress' : '')} aria-current={page==='studio' && selected===env.slug ? 'page' : undefined} disabled={cleaning(env.slug)} onclick={()=>openWorkspace(env.slug)}>
            <span class="workspace-indicator" aria-hidden="true">
              {#if chatWorking}<ThinkingOrb phase="working" size={14} label="Chat in progress"/>
              {:else}
                <span class="workbench-compact-orb"><ThinkingOrb size={14} label={status}/></span>
                <span class="workspace-dot" class:running={env.ready} class:failed={env.status==='failed'}></span>
              {/if}
            </span>
            <span class="workspace-label"><strong>{env.slug}</strong>{#if status !== 'Running'}<small>{status}</small>{/if}</span>
          </button>
          {#if env.removable}
            <button type="button" class="sidebar-workspace-delete" aria-label={'Delete workspace '+env.slug} title="Delete workspace" disabled={removing || cleaning(env.slug)} onclick={()=>{closeHeader();openRemove(env.slug);}}><Icon name="trash" size={15}/></button>
          {/if}
        </div>
      {:else}
        <p class="workbench-empty" role="status">{!connected ? 'Loading…' : workbenchIntegration ? 'No workspaces for this integration' : 'No workspaces yet'}</p>
      {/each}
      </div>
  </section>
    <div class="sidebar-section" role="group" aria-labelledby="sidebar-tools-title">
      <h2 id="sidebar-tools-title" class="sidebar-section-title">Tools</h2>
      {#if developmentTerminal}
        <Button color="alternative" class="sidebar-action" onclick={()=>{closeHeader();navigate('/terminal');}} aria-label="Terminal" aria-current={development ? 'page' : undefined}><Icon name="terminal" size={18}/><span class="sidebar-label">Terminal</span></Button>
        {@render sidebarTooltip('Terminal')}
        {#if openInstaller}
          <Button color="alternative" class="sidebar-action" onclick={showInstaller} disabled={installerOpening} aria-label={installerOpening ? 'Opening installer' : 'Installer'}><Icon name="download" size={18}/><span class="sidebar-label">{installerOpening ? 'Opening installer…' : 'Installer'}</span></Button>
          {@render sidebarTooltip('Open macOS installer')}
        {/if}
      {/if}
      <Button color="alternative" class="sidebar-action" onclick={() => {closeHeader();navigate('/integrations');}} aria-label="Integrations" aria-current={page==='adapters' ? 'page' : undefined}>
        <Icon name="workflow" size={18}/><span class="sidebar-label">Integrations</span>
      </Button>
      {@render sidebarTooltip('Integrations')}
      <Button color="alternative" class="sidebar-action" onclick={()=>{closeHeader();navigate('/infrastructure');}} aria-label="Infrastructure" aria-current={page==='infrastructure' ? 'page' : undefined}><Icon name="server" size={18}/><span class="sidebar-label">Infrastructure</span></Button>
      {@render sidebarTooltip('Infrastructure')}
    </div>
    <div class="sidebar-section" role="group" aria-labelledby="sidebar-management-title">
      <h2 id="sidebar-management-title" class="sidebar-section-title">Management</h2>
      {#each sidebarControls as control}
        <Button color="alternative" class="sidebar-action" aria-label={control.label} aria-current={page===control.page && route.section===control.section ? 'page' : undefined} onclick={()=>{closeHeader();navigate('/'+control.page+'/'+control.section);}}><Icon name={control.icon} size={18}/><span class="sidebar-label">{control.label}</span></Button>
        {@render sidebarTooltip(control.label)}
      {/each}
    </div>
    <div class="sidebar-utilities">
      <Button color="alternative" id="activity-toggle" class="sidebar-action" aria-label={notificationCount ? 'Notifications, '+notificationCount+' pending' : 'Notifications'} aria-expanded={activities} aria-controls="activities" onclick={event=>toggleHeader('activity',event)}><Icon name="bell" size={18}/><span class="sidebar-label">Notifications</span>{#if notificationCount}<small class="sidebar-notification-badge" aria-hidden="true">{notificationCount}</small>{/if}</Button>
      {#if !activities}{@render sidebarTooltip('Notifications')}{/if}
      <Button color="alternative" class="sidebar-action sidebar-collapse" aria-label={sidebarCollapsed ? 'Show workspaces' : 'Hide workspaces'} aria-expanded={!sidebarCompact} aria-controls="workbench-workspaces" onclick={toggleSidebar}><Icon name="panel-left" size={18}/><span class="sidebar-label">Workspaces panel</span></Button>
      {@render sidebarTooltip(sidebarCollapsed ? 'Show workspaces' : 'Hide workspaces')}
    </div>
  </nav>
  {#if startMessage}<span class="studio-toast" role="status">{startMessage}</span>{/if}
  <div class="studio-page">
  <div class="page-toolbar">
    <div class="page-identity"><AppBack/><span class="page-title-text">{pageTitle}</span></div>
    {#if page === 'workspaces'}
      <button type="button" class="collection-primary" onclick={openNewWorkspace}><Icon name="plus" size={16}/> New workspace</button>
    {:else if page === 'bots'}
      {#if !route.bot}<button type="button" class="collection-primary" onclick={()=>navigate('/bots/new')}><Icon name="plus" size={16}/> Create bot</button>
      {:else if activeBot&&!route.editing}<button type="button" class="activity-clear" disabled={['connecting','working','waiting'].includes(activeBot.status)} onclick={()=>navigate('/bots/'+activeBot.id+'/edit')}><Icon name="settings" size={16}/> Edit bot</button>{/if}
    {:else if page === 'adapters' && !route.author}
      <button type="button" class="collection-primary" disabled={!integrationSettings || integrationSettings.creationDisabled()} onclick={()=>integrationSettings.openCreate()}><Icon name="plus" size={16}/> Create integration</button>
    {:else if page === 'monitoring'}
      <button type="button" class="activity-clear" disabled={!visibleActivity.length} onclick={clearActivity}><Icon name="trash" size={16}/> Clear all</button>
    {:else if page === 'settings' && route.section === 'harnesses'}
      <button type="button" class="collection-primary" disabled={!harnessSettings?.canAddRow()} onclick={()=>harnessSettings.addRow()}><Icon name="plus" size={16}/> Add row</button>
    {:else if page !== 'studio' && page !== 'infrastructure' && page !== 'settings' && !development}
      <PageSearch bind:query={pageQuery} label={findPageText ? 'Find in this view' : 'Search this page'} scope={pageContent} findText={findPageText}/>
    {/if}
  </div>
  <div class="page-body">
  <div class="page-content" bind:this={pageContent} inert={pageLoading}>
  {#if page==='workspaces'}
    <WorkspacesPage {environments} integrations={stackDefinitions} {selected} {connected} {cleaning} {request} {openWorkspace} {openRemove} {removing} bind:searchQuery={pageQuery}/>
  {:else if page==='bots'}
    {#key (route.bot||'list')+':'+!!route.editing}<BotsPage {bots} reviewVersion={botReviewVersion} loadError={botLoadError} botId={route.bot} editing={route.editing} onChanged={botChanged} bind:searchQuery={pageQuery}/>{/key}
  {:else if page==='infrastructure'}
    <InfrastructurePage bind:searchQuery={pageQuery}/>
  {:else if page==='adapters'}
    <section class="adapters-page" aria-labelledby="adapters-heading">
      <h1 id="adapters-heading" class="sr-only">{pageTitle}</h1>
      <div class="adapters-editor" class:author-page={route.author}><StackSettings bind:this={integrationSettings} prepareWorkspace={openNewWorkspace} routeId={route.integration} author={route.author} {integrationIcons} onIconSaved={integrationIconSaved} bind:searchQuery={pageQuery}/></div>
    </section>
  {:else if page==='settings'||page==='monitoring'}
    <section class="settings-surface" aria-label={controlTitle}>
      <h1 class="sr-only">{controlTitle}</h1>
      <div class="settings-content">
        {#if page==='settings'&&route.section==='tools'}<AgentToolsSettings bind:searchQuery={pageQuery}/>
        {:else if page==='settings'}
          <div class="panel-layout direct-navigation">
            <section aria-labelledby="harness-settings-heading"><HarnessSettings bind:this={harnessSettings} bind:searchQuery={pageQuery}/></section>
          </div>
        {:else}<Monitoring cleanups={visibleActivity} {connected} bind:searchQuery={pageQuery}/>{/if}
      </div>
    </section>
  {/if}
<section class="workspace studio-workspace" class:development-workspace={development} class:general-chat={page==='studio'&&!route.workspace} hidden={page!=='studio'&&!development} aria-label={development ? 'Terminal' : route.workspace ? 'Workspace' : 'Chat'}>
  <h1 class="sr-only">{selected && !development ? selected : pageTitle}</h1>
  <div class="toolbar-reveal">
    <div class="toolbar-summary">
    <Button color="alternative" size="sm" class="toolbar-edge" title="Hover to show navigation" aria-label="Show navigation toolbar" onclick={event => event.currentTarget.closest(".toolbar-reveal").querySelector("#url")?.focus()}><span aria-hidden="true"><i></i><i></i><i></i></span></Button>


    </div>
  <div id="toolbar">
    <div class="toolbar-zoom" role="group" aria-label="Zoom">
      <Button color="alternative" class="zoom-step" aria-label="Zoom out" title="Zoom out" disabled={uiScale<=50} onclick={()=>setUiScale(uiScale-10)}>−</Button>
      <Button color="alternative" id="view-toggle" aria-label="View and zoom settings" title="View and zoom settings" aria-expanded={headerMenu==='view'} aria-controls="view-menu" onclick={event=>toggleHeader('view',event)}>{uiScale}%</Button>
      <Button color="alternative" class="zoom-step" aria-label="Zoom in" title="Zoom in" disabled={uiScale>=150} onclick={()=>setUiScale(uiScale+10)}>+</Button>
    </div>
    <div class="location">
      <Button color="alternative" size="sm" id="back" aria-label="Previous preview page" title="Previous preview page" disabled={!previewAvailable||!navigation[viewKey(selected)]?.canGoBack} onclick={()=>frameCommand('workspace:back')}><Icon name="back" /></Button><Button color="alternative" size="sm" id="forward" aria-label="Next preview page" title="Next preview page" disabled={!previewAvailable||!navigation[viewKey(selected)]?.canGoForward} onclick={()=>frameCommand('workspace:forward')}><Icon name="forward" /></Button><Icon name="monitor" />      <Button color="alternative" size="sm"
        id="reload"
        disabled={!previewAvailable}
        aria-label="Reload app"
        title="Reload app"
        onclick={() => frameCommand('workspace:reload')}
        ><Icon name="refresh" /></Button
      ><a
        id="url"
        href={previewAvailable ? navigation[viewKey(selected)]?.url||viewUrl(current) : undefined}
        target="_blank"
        rel="noopener"
        title="Open app in a new tab"
        >{navigation[viewKey(selected)]?.url || (current ? viewUrl(current) : 'Select a workspace to open its preview.')}</a
      >

    </div>

    {#if current && !cleaning(selected)}<WorkspaceStatus status={current.custom_status}/>{/if}
    <div class="tools">
      <Button color="alternative" id="annotate-toggle" aria-label="Annotate dashboard" title="Draw and capture screenshot" onclick={()=>annotation.start()}><Icon name="pen" size={16}/></Button>
      {#if current && optionsFor(current).length>1}{#key current.slug}<WorkspaceViewMenu slug={current.slug} options={optionsFor(current)} value={viewOf(current.slug)} disabled={!previewAvailable || cleaning(current.slug)} change={(view) => toggleView(current.slug,view)} />{/key}{/if}
      {#if selected}<button type="button" class="workspace-view-trigger" title="Double-click to switch between chat and terminal" aria-label={selected + ' · Switch between chat and terminal'} aria-controls="terminal-pane" disabled={!current || cleaning(selected)} ondblclick={()=>terminal?.toggleView()} onclick={event=>{if(event.detail===0)terminal?.toggleView();}}><Icon name="terminal" size={16}/></button>{/if}
      {#if current?.removable}<Button color="alternative" class="workspace-delete" aria-label={'Delete workspace '+current.slug} title="Delete workspace" disabled={removing || cleaning(current.slug)} onclick={()=>openRemove(current.slug)}><Icon name="trash" size={16}/></Button>{/if}
      {#if current && !cleaning(selected)}{#key current.slug}<WorkspaceHealth slug={current.slug} status={current.workspace_health} workspace={current} {previewAvailable} open={headerMenu==='workspace-health'} toggle={event=>toggleHeader('workspace-health',event)} close={restore=>{if(headerMenu==='workspace-health')closeHeader(restore);}} showAgent={()=>terminal?.showWorkspaceAgent()}/>{/key}{/if}
    </div>
  </div>
  </div>

  <div id="split-layout">
    <div id="scaled-panels" style:--chat-width={chatWidth}>
    {#if !development&&route.workspace}<ChatResizeHandle bind:width={chatWidth}/>{/if}
    <main>
      <div id="frames">
        {#each active as env (env.slug)}{#key versions[env.slug] || 0}
        {#each optionsFor(env) as option (option.id + option.url)}
          {#if option.id === viewOf(env.slug) || openedViews[viewKey(env.slug,option.id)]}
            <iframe onload={event=>frameLoaded(event,env,option.id)} src={viewUrl(env,option.id)} data-workspace={env.slug} data-view={option.id} title={option.label + ' ' + env.slug} hidden={env.slug !== selected || viewOf(env.slug) !== option.id} allow="clipboard-read; clipboard-write; camera; microphone"></iframe>
          {/if}
        {/each}
      {/key}{/each}
      </div>
      {#if !previewAvailable}<div id="empty" class:failed={current?.status==='failed'}>
          <h2 class="empty-title"><span>{current ? current.slug + ' · ' + current.status : 'No workspace selected'}</span></h2>
          <span
            >{current
              ? startSlug === selected && startMessage
                ? startMessage
                : current.creation_message ||
                  current.start_message ||
                  current.running ? 'Waiting for the preview service. Open Health for current process and verification status.' : 'Workspace services are stopped. Open Health for details.'
              : 'Open Workspaces to select or create a workspace.'}</span
          >
        </div>{/if}
      {#if current && !current.ready && !current.running && !current.creation_message}
        <div class="preview-fab-dock"><button type="button" class="page-fab" disabled={starting || current.start_pending} onclick={start}><Icon name="forward" size={18}/> Start workspace</button></div>
      {/if}
    </main>
    <TerminalPane bind:this={terminal} {development} standalone={page==='studio'&&!route.workspace} adapter={development ? undefined : current?.adapter} slug={development ? '@development' : current && !cleaning(selected) ? selected : null} />
    </div>
  </div>

</section>
  </div>
  {#if pageLoading}<PageSkeleton label={pageTitle} layout={skeletonLayout} chatWidth={skeletonLayout === 'split' ? chatWidth : null} content={pageContent}/>{/if}
  </div>
  </div>
</div>
{#if headerMenu === 'view'}
  <HeaderPopover id="view-menu" placement="bottom-start" trigger="#view-toggle" close={restore=>{if(headerMenu==='view')closeHeader(restore);}} aria-label="View settings">
    <div class="header-menu-heading"><strong>View</strong><Button color="alternative" size="sm" aria-label="Close view settings" onclick={() => closeHeader(true)}>×</Button></div>
    <p>Scale the app and terminal without changing the dashboard.</p>
    <div class="zoom-mode" role="group" aria-label="Zoom mode">
      <Button color="alternative" size="sm" aria-pressed={linkedZoom} onclick={() => setLinkedZoom(true)}>Together</Button>
      <Button color="alternative" size="sm" aria-pressed={!linkedZoom} onclick={() => setLinkedZoom(false)}>Separate</Button>
    </div>
    <label for="scale-slider">{linkedZoom ? 'App & terminal' : 'App'}</label>
    <div class="scale-controls" role="group" aria-label="Panel size">
      <Range id="scale-slider" min="50" max="150" step="10" value={uiScale} aria-label={linkedZoom ? "Panel zoom" : "App zoom"} aria-valuetext={`${uiScale}%`} oninput={(event) => setUiScale(event.currentTarget.value)} />
      <Button color="alternative" size="sm" id="scale-reset" aria-label={`Zoom ${uiScale}%, reset to 100%`} title="Reset to 100%" onclick={() => setUiScale(100)}>{uiScale}%</Button>
    </div>
    {#if !linkedZoom}
      <label for="terminal-scale-slider">Terminal</label>
      <div class="scale-controls" role="group" aria-label="Terminal size">
        <Range id="terminal-scale-slider" min="50" max="150" step="10" value={terminalScale} aria-label="Terminal zoom" aria-valuetext={`${terminalScale}%`} oninput={(event) => setTerminalScale(event.currentTarget.value)} />
        <Button color="alternative" size="sm" id="terminal-scale-reset" aria-label={`Terminal zoom ${terminalScale}%, reset to 100%`} title="Reset to 100%" onclick={() => setTerminalScale(100)}>{terminalScale}%</Button>
      </div>
      <p>Switching to Together uses the app’s zoom for both panels.</p>
    {/if}
  </HeaderPopover>
{/if}

<AppModal class="confirm-dialog "
  bind:this={newDialog}
  id="newworkspace"
  onclose={closeNewWorkspace}
  aria-labelledby="modal-title"
  oncancel={(e) => {
    if (creating) e.preventDefault();
  }}
>
  <form id="workspaceform" class="creation-form" onsubmit={create}>
    <h2 id="modal-title">New workspace</h2>
    <label for="stack-definition">Integration</label><Select id="stack-definition" bind:value={stackDefinition}>{#each stackDefinitions as definition}<option value={definition.id}>{definition.name}</option>{/each}</Select>
    <label for="workspace-name">Workspace name</label><Input
      id="workspace-name"
      bind:value={workspaceName}
      placeholder="preview-layout"
      pattern="[a-z][a-z0-9\-]{0,27}"
      maxlength={28}
      required
      autocomplete="off"
    />{#if selectedIntegration?.skill}<label for="prompt">Initial instructions (optional)</label><Textarea
      id="prompt"
      bind:value={prompt}
      placeholder="What should the agent look into after setup?"
      maxlength="12000"></Textarea>{/if}
    {#if !selectedIntegration?.projects?.length}<p>Choose an integration with at least one repository. You can configure one in Integrations.</p>{/if}
    <div id="formerror" role="alert">{formError}</div>
    <div class="modal-actions">
      <Button color="alternative" size="sm"
        id="cancel"
        type="button"
        disabled={creating}
        onclick={closeNewWorkspace}>Cancel</Button
      ><Button color="alternative" size="sm" id="create" type="submit" disabled={creating || !selectedIntegration?.projects?.length}
        >{creating ? 'Submitting request…' : 'Create workspace'}</Button
      >
    </div>
  </form>
</AppModal>
<AppModal class="confirm-dialog "
  bind:this={removeDialog}
  id="remove-workspace"
  aria-labelledby="remove-title"
  oncancel={(e) => {
    if (removing) e.preventDefault();
  }}
>
  <form id="remove-form" onsubmit={remove}>
    <h2 id="remove-title">Delete {removal}</h2>
    <p>This stops this workspace’s services and terminal, then deletes its registered worktrees, local changes, branches and private runtime files. Source repositories and external services are preserved. This cannot be undone.</p>
    {#if checkingRemoval}
      <p role="status">Checking workspace worktrees…</p>
    {:else if removalCheck?.approval}
      <p role="status"><strong>Some worktrees are on a different branch:</strong></p>
      <ul class="remove-branch-conflicts">
        {#each removalCheck.conflicts as conflict (conflict.project)}
          <li><strong>{conflict.project}:</strong> <code>{conflict.current}</code> (expected <code>{conflict.expected}</code>)</li>
        {/each}
      </ul>
      <p>Force deletion removes these worktrees and discards their local changes, but keeps the alternative branches.</p>
    {/if}
    <label for="remove-confirmation">Type {removal} to confirm</label
    ><Input
      id="remove-confirmation"
      bind:value={confirmation}
      disabled={removing}
      autocomplete="off"
      required
    />
    {#if removing}<p role="status">Requesting deletion…</p>{/if}
    <p id="remove-error" role="alert">{removeError}</p>
    <div class="modal-actions">
      <Button color="alternative" size="sm"
        type="button"
        id="remove-cancel"
        disabled={removing}
        onclick={() => removeDialog.close()}>Cancel</Button
      >
      {#if removeError && !removalCheck}
        <Button color="alternative" size="sm" type="button" onclick={checkRemoval}>Check again</Button>
      {:else}
        <Button color="alternative" size="sm"
          id="remove-submit"
          type="submit"
          disabled={removing || checkingRemoval || confirmation !== removal || !(removalCheck?.valid || removalCheck?.approval)}
          >{removalCheck?.approval ? 'Force delete workspace' : 'Delete permanently'}</Button
        >
      {/if}
    </div>
  </form>
</AppModal>




{#if activities}
  <HeaderPopover id="activities" placement="right-end" trigger="#activity-toggle" close={restore=>{if(headerMenu==='activity')closeHeader(restore);}} aria-label="Notifications">
    <div class="header-menu-heading"><strong>Notifications <small class="notification-count">{notificationCount}</small></strong><div class="notification-heading-actions"><Button color="alternative" class="dismiss-all" disabled={!notificationCount} onclick={clearNotifications}>Clear all</Button><Button color="alternative" size="sm" aria-label="Close notifications" onclick={() => closeHeader(true)}><Icon name="close" size={16}/></Button></div></div>
    <div class="notification-list">
    {#if botNotificationError}<p role="alert">{botNotificationError}</p>{/if}
    {#each botNotifications as notice (notice.id)}
      <section class="cleanup-job">
        <img src={notice.avatar} alt="" width="28" height="28" style="border-radius:6px;object-fit:cover;flex:none"/>
        <div class="notification-body"><div class="notification-card-heading"><strong>{notice.name}</strong><span class="notification-state" class:failed={notice.kind==='error'} class:complete={notice.kind==='completed'}>{notice.kind==='question'?'Needs you':notice.kind==='completed'?'Completed':notice.kind==='error'?'Error':notice.kind==='stopped'?'Stopped':'Update'}</span></div><p>{notice.message}</p><div class="notification-actions"><button type="button" class="notification-download" onclick={()=>{closeHeader();navigate('/bots/'+notice.botId);if(notice.kind==='question')botReviewVersion++;}}>{notice.kind==='question'?'Review request':'Open conversation'}<Icon name="forward" size={14}/></button></div></div>
        <Button color="alternative" class="notification-dismiss" aria-label={'Dismiss notification from '+notice.name} title="Dismiss notification" onclick={()=>dismissBotNotifications([notice])}><Icon name="close" size={14}/></Button>
      </section>
    {/each}
    {#each notifications as job (job.slug)}
      <section class="cleanup-job">
        <span class="operation-state-icon" class:failed={job.status==='failed'} class:complete={job.status==='complete'} aria-hidden="true"><Icon name={job.status==='complete'?'check':job.status==='failed'?'warning':'clock'} size={16}/></span>
        <div class="notification-body">
          <div class="notification-card-heading"><strong>{job.slug}</strong><span class="notification-state" class:failed={job.status==='failed'} class:complete={job.status==='complete'}>{job.status === 'complete' ? 'Completed' : job.status === 'failed' ? 'Error' : 'Cleaning up'}</span></div>
          <p role="status">{job.message}</p>
          <div class="notification-actions"><a class="notification-download" download={`${job.slug}-progress.log`} href={'data:text/plain;charset=utf-8,'+encodeURIComponent((job.events||[]).map(event=>event.message).join('\n'))}><Icon name="download" size={14}/>Download log</a>
            {#if job.status === 'failed'}<Button color="alternative" size="sm" onclick={() => openRemove(job.slug)}>Retry cleanup…</Button>{/if}
          </div>
        </div>
        <Button color="alternative" class="notification-dismiss" aria-label={'Dismiss notification '+job.slug} title="Dismiss notification" onclick={()=>dismissNotifications([job])}><Icon name="close" size={14}/></Button>
      </section>
    {/each}
    {#if !notificationCount}<div class="notification-empty"><Icon name="bell" size={24}/><p>No notifications</p></div>{/if}
    </div>
  </HeaderPopover>
{/if}



<AnnotationOverlay bind:this={annotation} />
<style>
:global(dialog.dashboard-settings){width:min(1180px,calc(100vw - 32px));max-width:none;padding:0;}
.prepare-summary{margin-top:16px;padding:14px;border-radius:10px;background:#edf4ef;font:12px/20px var(--ui-font)}.prepare-summary ul{padding-left:20px;list-style:disc}.prepare-summary li::first-letter{text-transform:uppercase}

</style>
