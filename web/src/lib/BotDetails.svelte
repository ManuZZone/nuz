<script>
  import {onMount,tick} from 'svelte';
  import Icon from './Icon.svelte';
  import {botStatusLabel} from './bot-avatars.js';
  let {bot,session}=$props();
  let details=$state(null),error=$state(''),actionError=$state(''),pending=$state(false);
  let directory=$state(''),files=$state([]),filesLoading=$state(true),fileError=$state('');
  let scheduleInfo=$state(null),fileSearch=$state(''),deletingFile=$state(null);
  const matchingFiles=$derived(files.filter(file=>file.name.toLowerCase().includes(fileSearch.trim().toLowerCase())));
  let preview=$state(null),previewLoading=$state(false),previewError=$state(''),dialog=$state();
  const controller=new AbortController();let disposed=false,fileGeneration=0,previewGeneration=0;
  const tasks=$derived((details?.runs||[]).filter(run=>['working','waiting','queued','paused'].includes(run.status)));
  const outbox=$derived(session.data?.outbox);
  const waiting=$derived(outbox?.waiting||[]);
  const sendingTask=$derived(outbox?.sending&&!tasks.some(task=>['working','waiting'].includes(task.status))?outbox.sending:null);
  const liveStatus=$derived(({running:'working',approval:'waiting',connecting:'connecting',error:'failed',disconnected:'interrupted'})[session.data?.status]||bot.status);
  const time=value=>value?new Date(value).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}):'—';
  const statusLabel=status=>({queued:'Queued',paused:'Paused',cancelled:'Cancelled',missed:'Missed'})[status]||botStatusLabel(status);
  const fileUrl=(file,mode)=>'/settings/bots/files?'+new URLSearchParams({id:bot.id,path:file.path,mode});
  function size(bytes){return bytes<1024?bytes+' B':bytes<1048576?(bytes/1024).toFixed(1)+' KB':(bytes/1048576).toFixed(1)+' MB';}
  async function refreshDetails(){
    try{const response=await fetch('/settings/bots/details?'+new URLSearchParams({id:bot.id}),{signal:controller.signal});const data=await response.json();if(!response.ok)throw Error(data.error);if(!disposed){details=data;error='';}}
    catch(failure){if(!disposed)error=failure.message;}
  }
  async function loadFiles(path=directory){
    const generation=++fileGeneration;directory=path;filesLoading=true;fileError='';
    try{const response=await fetch('/settings/bots/files?'+new URLSearchParams({id:bot.id,path}),{signal:controller.signal});const data=await response.json();if(!response.ok)throw Error(data.error);if(!disposed&&generation===fileGeneration)files=data.files;}
    catch(failure){if(!disposed&&generation===fileGeneration)fileError=failure.message;}
    finally{if(!disposed&&generation===fileGeneration)filesLoading=false;}
  }
  onMount(()=>{
    let timer;
    const poll=async()=>{await Promise.all([refreshDetails(),loadFiles()]);if(!disposed)timer=setTimeout(poll,3000);};
    void poll();
    return ()=>{disposed=true;controller.abort();clearTimeout(timer);};
  });
  async function action(payload){
    if(pending)return false;pending=true;actionError='';
    try{const response=await fetch('/settings/bots',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:bot.id,...payload}),signal:controller.signal});const result=await response.json();if(!response.ok)throw Error(result.error);await refreshDetails();return true;}
    catch(failure){if(!disposed)actionError=failure.message;return false;}finally{pending=false;}
  }
  async function removeFile(file){
    if(deletingFile||!confirm('Delete “'+file.name+'”? This cannot be undone.'))return;
    deletingFile=file.path;fileError='';
    try{const response=await fetch(fileUrl(file,'delete'),{method:'DELETE',signal:controller.signal});const data=await response.json();if(!response.ok)throw Error(data.error);await loadFiles();}
    catch(failure){if(!disposed)fileError=failure.message;}
    finally{deletingFile=null;}
  }
  async function openFile(file){
    if(file.kind==='directory'){files=[];return loadFiles(file.path);}
    const generation=++previewGeneration;preview={file};previewError='';previewLoading=!file.image;await tick();dialog.showModal();
    if(file.image)return;
    try{const response=await fetch(fileUrl(file,'preview'),{signal:controller.signal});const data=await response.json();if(!response.ok)throw Error(data.error);if(!disposed&&previewGeneration===generation)preview={file,...data};}
    catch(failure){if(!disposed&&previewGeneration===generation)previewError=failure.message;}
    finally{if(previewGeneration===generation)previewLoading=false;}
  }
</script>
<aside class="bot-details" aria-label="Bot details">
  <div class="bot-identity"><img src={bot.avatar} alt="" width="40" height="40"/><div><h2>{bot.name}</h2><p>{bot.specialty}</p></div></div>
  {#if liveStatus!=='completed'||(session.data&&session.data.integrationReady!==true)}
  <div class="identity-meta"><span class:waiting={liveStatus==='waiting'} class:failed={['failed','interrupted'].includes(liveStatus)} role="status">{session.data&&session.data.integrationReady!==true?'Needs reconnect':botStatusLabel(liveStatus)}</span></div>
  {/if}
  {#if error}<p class="error" role="alert">Details could not refresh: {error}</p>{/if}
  {#if details?.schedulerError}<p class="error" role="alert">{details.schedulerError}</p>{/if}
  {#if actionError}<p class="error" role="alert">{actionError}</p>{/if}
  {#if session.data?.requests?.length}
    <section class="attention" aria-labelledby="bot-attention"><h3 id="bot-attention">Needs your response</h3>{#each session.data.requests as request (request.id)}<p>{request.title}</p>{/each}<button type="button" class="secondary" onclick={()=>session.review()}>Review request<Icon name="forward" size={14}/></button></section>
  {/if}
  <details class="section" open><summary><span>Tasks <small>{tasks.length+waiting.length+(sendingTask?1:0)}</small></span><Icon name="chevron-down" size={14}/></summary>
    <div class="section-body">
      {#each tasks as task (task.id)}<div class="task-row tile"><div class="task-heading"><p class="task-title" title={task.prompt}>{task.title}</p><span class="schedule-meta">{statusLabel(task.status)}{task.source==='schedule'?' · Scheduled':''}</span></div><div class="row-actions">{#if ['working','waiting'].includes(task.status)}<button type="button" class="icon-action" aria-label={'Stop '+task.title} title="Stop" disabled={session.busy||!['running','approval'].includes(session.data?.status)} onclick={()=>session.perform('stop')}><Icon name="stop" size={16}/></button>{:else}{#if task.status==='paused'}<button type="button" class="icon-action" aria-label={'Resume '+task.title} title="Resume" disabled={pending} onclick={()=>action({action:'resume-task',runId:task.id})}><Icon name="play" size={16}/></button>{/if}<button type="button" class="icon-action delete-file" aria-label={'Cancel '+task.title} title="Cancel task" disabled={pending} onclick={()=>action({action:'cancel-task',runId:task.id})}><Icon name="trash" size={16}/></button>{/if}</div></div>{/each}
      {#if sendingTask}<div class="task-row tile"><div class="task-heading"><p class="task-title">{sendingTask.text}</p><span class="hint" role="status">Preparing message…</span></div></div>{/if}
      {#each waiting as message,index (message.id)}<div class="task-row tile"><div class="task-heading"><p class="task-title" title={message.text}>{message.text}</p><span class="schedule-meta">{outbox.paused?'Paused':'Queued'} · Chat</span></div><div class="row-actions"><button type="button" class="icon-action" aria-label="Move task up" disabled={session.busy||index===0} onclick={()=>session.perform('queue-move',{id:message.id,direction:-1})}><Icon name="arrow-up" size={13}/></button><button type="button" class="icon-action" aria-label="Move task down" disabled={session.busy||index===waiting.length-1} onclick={()=>session.perform('queue-move',{id:message.id,direction:1})}><Icon name="arrow-down" size={13}/></button><button type="button" class="icon-action delete-file" aria-label="Remove queued task" title="Remove queued task" disabled={session.busy} onclick={()=>session.perform('queue-remove',{id:message.id})}><Icon name="trash" size={16}/></button></div></div>{/each}
      {#if outbox?.error}<p class="error">{outbox.error}</p>{/if}
      {#if outbox?.paused&&waiting.length}<button type="button" class="text-action" disabled={session.busy||session.data?.status==='disconnected'} onclick={()=>session.perform('queue-resume')}>Resume message queue</button>{/if}
      {#if !tasks.length&&!waiting.length&&!sendingTask}<p class="empty">No active tasks. Assign one in the conversation.</p>{/if}
    </div>
  </details>
  <details class="section" open><summary><span>Schedules <small>{details?.schedules?.length||0}</small></span><Icon name="chevron-down" size={14}/></summary>
    <div class="section-body">
      {#each details?.schedules||[] as schedule (schedule.id)}
        <div class="schedule-row tile">
          <div class="schedule-heading"><strong>{schedule.title}</strong><span class="schedule-meta">{schedule.repeat==='interval'?'Every '+(schedule.intervalSeconds!==undefined?schedule.intervalSeconds+' seconds':schedule.intervalHours+' hours'):schedule.repeat==='once'?'Once':schedule.repeat==='daily'?'Daily':'Weekly'} · {schedule.enabled?'Active':schedule.nextAt?'Paused':statusLabel(schedule.lastOutcome)}</span></div>
          <div class="row-actions">
            <button type="button" class="icon-action" aria-label={'Run '+schedule.title+' now'} title="Run now" disabled={pending||tasks.some(task=>task.scheduleId===schedule.id)} onclick={()=>action({action:'schedule',operation:'run',scheduleId:schedule.id})}><Icon name="play" size={16}/></button>
            <button type="button" class="icon-action" aria-label={'Details for '+schedule.title} title="Details" aria-expanded={scheduleInfo===schedule.id} onclick={()=>scheduleInfo=scheduleInfo===schedule.id?null:schedule.id}><Icon name="info" size={16}/></button>
            {#if schedule.enabled||schedule.nextAt||schedule.repeat!=='once'}<button type="button" class="icon-action" aria-label={(schedule.enabled?'Pause ':'Resume ')+schedule.title} title={schedule.enabled?'Pause schedule':'Resume schedule'} disabled={pending} onclick={()=>action({action:'schedule',operation:schedule.enabled?'pause':'resume',scheduleId:schedule.id})}><Icon name={schedule.enabled?'pause':'clock'} size={16}/></button>{/if}
            <button type="button" class="icon-action delete-file" aria-label={'Delete '+schedule.title} title="Delete schedule" disabled={pending} onclick={()=>{if(confirm('Delete “'+schedule.title+'”? Queued runs will be cancelled; running work will continue.'))void action({action:'schedule',operation:'delete',scheduleId:schedule.id});}}><Icon name="trash" size={16}/></button>
          </div>
          {#if scheduleInfo===schedule.id}<div class="schedule-info"><p>{schedule.prompt}</p>{#if schedule.nextAt}<p class="schedule-meta">Next: {time(schedule.nextAt)}</p>{/if}</div>{/if}
        </div>
      {/each}
      {#if !details?.schedules?.length}<p class="empty">Ask the bot to schedule a task.</p>{/if}
    </div>
  </details>
  <details class="section" open><summary><span>Files <small>{matchingFiles.length}</small></span><input class="file-search" type="search" aria-label="Search files in this folder" placeholder="Search…" bind:value={fileSearch}/><Icon name="chevron-down" size={14}/></summary>
    <div class="section-body">
      {#if directory}<div class="file-toolbar"><button type="button" class="text-action" onclick={()=>{files=[];void loadFiles(directory.split('/').slice(0,-1).join('/'));}}><Icon name="back" size={14}/>Up</button></div>{/if}
      {#if directory}<p class="file-path">{directory}</p>{/if}
      {#if fileError}<p class="error" role="alert">{fileError}</p>{/if}
      <div class="file-list" aria-busy={filesLoading}>{#each matchingFiles as file (file.path)}<div class="file-tile tile"><button type="button" class="file-row" disabled={!['file','directory'].includes(file.kind)} onclick={()=>openFile(file)}>{#if file.image}<img src={fileUrl(file,'preview')} alt="" loading="lazy" width="30" height="30"/>{:else}<Icon name={file.kind==='directory'?'folder':'file'} size={20}/>{/if}<span><strong>{file.name}</strong><small>{file.kind==='file'?size(file.size):file.kind==='directory'?'Folder':file.kind==='link'?'Symbolic link · not opened':'Not a regular file'}</small></span>{#if file.kind==='directory'}<Icon name="chevron-right" size={14}/>{/if}</button>{#if file.kind==='file'}<button type="button" class="icon-action delete-file" aria-label={'Delete '+file.name} title="Delete file" disabled={deletingFile!==null} onclick={()=>removeFile(file)}><Icon name="trash" size={16}/></button>{/if}</div>{/each}</div>
      {#if files.length&&!matchingFiles.length}<p class="empty">No matching files.</p>{/if}
      {#if !files.length&&!fileError}<p class="empty">{filesLoading?'Loading files…':directory?'This folder is empty.':'Deliverables saved by the bot appear here.'}</p>{/if}
    </div>
  </details>

</aside>
<dialog class="bot-file-preview" bind:this={dialog} aria-label={preview?.file.name||'File preview'} onclose={()=>{preview=null;++previewGeneration;}}>
  {#if preview}<header><strong>{preview.file.name}</strong><a href={fileUrl(preview.file,'download')} download><Icon name="download" size={16}/>Download</a><button type="button" class="icon-action" aria-label="Close file preview" onclick={()=>dialog.close()}><Icon name="close" size={18}/></button></header><div class="preview-body">{#if previewLoading}<p role="status">Loading preview…</p>{:else if previewError}<p role="alert">{previewError}</p>{:else if preview.file.image}<img src={fileUrl(preview.file,'preview')} alt={preview.file.name} onerror={()=>previewError='This image could not be displayed. You can still download it.'}/>{:else if preview.kind==='text'}{#if preview.truncated}<p class="hint">Preview shows the first 64 KB. Download the file for its full contents.</p>{/if}<pre>{preview.text}</pre>{:else}<p>No inline preview for this file type. Download it to open it.</p>{/if}</div>{/if}
</dialog>
<style>
.bot-details{box-sizing:border-box;flex:none;width:320px;height:100%;min-height:0;overflow:auto;overscroll-behavior:contain;border-left:1px solid var(--line);background:var(--canvas);padding:20px 16px;color:var(--ink);font:12px/1.5 var(--ui-font);}
.bot-identity{display:flex;align-items:center;gap:10px;}.bot-identity>img{flex:none;object-fit:cover;border-radius:var(--ui-radius-control);}.bot-identity>div{min-width:0;}h2{margin:0;font-size:14px;font-weight:600;overflow-wrap:anywhere;}.bot-identity p{margin:2px 0 0;color:var(--muted);overflow-wrap:anywhere;}.identity-meta{display:flex;flex-wrap:wrap;gap:4px 12px;margin:12px 0 20px;color:var(--muted);}.identity-meta>span:first-child{color:var(--ink);}.waiting{color:#d9b37b!important;}.failed,.error{color:var(--danger)!important;}.error{margin:8px 0;overflow-wrap:anywhere;}.section>summary{display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;list-style:none;}.section>summary::-webkit-details-marker{display:none;}.section>summary{padding:14px 0;font-weight:600;}.section>summary small{margin-left:5px;font-weight:400;color:var(--muted);}.section>summary :global(svg){flex:none;transition:transform 120ms ease;}.section:not([open])>summary :global(svg){transform:rotate(-90deg);}.section-body{padding-bottom:16px;}.empty,.hint{margin:0;color:var(--muted);}.hint{font-size:11px;margin-top:12px;}.attention{padding:12px 0 16px;border-top:1px solid #665633;}.attention h3{margin:0;color:#d9b37b;font-size:12px;font-weight:600;}.attention p{margin:8px 0;}.task-row{display:flex;align-items:center;gap:8px;margin-bottom:8px;}.task-row:last-child{margin-bottom:0;}.task-heading{flex:1;min-width:0;}.task-row .row-actions{gap:2px;}.task-title{margin:0 0 4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;}.row-actions{display:flex;align-items:center;gap:8px;}.text-action,.icon-action{display:inline-flex;align-items:center;gap:5px;padding:2px 0;border:0;background:transparent;color:var(--ink);font:inherit;cursor:pointer;}.text-action:hover{text-decoration:underline;text-underline-offset:3px;}.icon-action{justify-content:center;width:26px;height:26px;padding:4px;border-radius:var(--ui-radius-control);}.icon-action:hover{background:var(--surface-raised);}.secondary{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;padding:5px 10px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface);color:var(--ink);font:500 12px/20px var(--ui-font);cursor:pointer;}.secondary:hover{background:var(--surface-raised);}button:disabled{opacity:.45;cursor:default;}.schedule-row strong{display:block;font-weight:500;overflow-wrap:anywhere;}.schedule-heading{flex:1;min-width:0;}.schedule-meta{display:block;margin-top:3px;color:var(--muted);font-size:11px;}.tile{box-sizing:border-box;width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface);}.schedule-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:8px;}.schedule-row:last-child{margin-bottom:0;}.schedule-row .row-actions{gap:2px;}.schedule-info{flex-basis:100%;min-width:0;}.schedule-info p{margin:4px 0;color:var(--muted);white-space:pre-wrap;overflow-wrap:anywhere;}.file-toolbar{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;}.file-path{overflow-wrap:anywhere;color:var(--muted);margin:0 0 8px;}.file-search{box-sizing:border-box;width:88px;min-width:0;margin-left:auto;padding:3px 6px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:transparent;color:var(--ink);font:400 11px/18px var(--ui-font);}.file-search::placeholder{color:var(--muted);}.file-tile{display:flex;align-items:center;gap:8px;}.file-tile:hover{background:var(--surface-raised);}.delete-file:hover{color:var(--danger);}.file-row{display:flex;flex:1;min-width:0;align-items:center;gap:10px;padding:0;border:0;background:transparent;text-align:left;color:var(--ink);font:inherit;cursor:pointer;}.file-row:hover{background:var(--surface-raised);}.file-row>img{flex:none;object-fit:cover;border-radius:4px;}.file-row>:global(svg){flex:none;color:var(--muted);}.file-row>span{flex:1;min-width:0;}.file-row strong{display:block;font-weight:500;overflow-wrap:anywhere;}.file-row small{display:block;color:var(--muted);font-size:11px;}.file-list{display:flex;flex-direction:column;gap:8px;max-height:320px;overflow:auto;}.bot-file-preview{width:min(900px,calc(100vw - 48px));max-height:85dvh;padding:0;border:1px solid var(--line);border-radius:var(--ui-radius-dialog);background:var(--surface);color:var(--ink);box-shadow:var(--shadow);}.bot-file-preview::backdrop{background:#0009;}.bot-file-preview header{display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--line);}.bot-file-preview header strong{flex:1;min-width:0;overflow-wrap:anywhere;font:600 13px/20px var(--ui-font);}.bot-file-preview header a{display:flex;align-items:center;gap:6px;color:var(--ink);font-size:12px;}.preview-body{padding:16px;overflow:auto;max-height:calc(85dvh - 64px);}.preview-body>img{display:block;max-width:100%;max-height:65dvh;object-fit:contain;margin:auto;}.preview-body pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.6 ui-monospace,monospace;}.preview-body .hint{margin:0 0 12px;}:is(button,summary,a,input,select,textarea):focus-visible{outline:2px solid var(--color-primary);outline-offset:2px;}
@container(max-width:820px){.bot-details{width:280px;padding:16px 12px;}}
@container(max-width:620px){.bot-details{width:100%;height:auto;max-height:45%;border-left:0;border-top:1px solid var(--line);}}
@media(prefers-reduced-motion:reduce){.section>summary :global(svg){transition:none;}}
</style>
