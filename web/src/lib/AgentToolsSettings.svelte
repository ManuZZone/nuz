<script>
  import {Button} from 'flowbite-svelte';
  import {onMount} from 'svelte';
  import PageSearch from './PageSearch.svelte';
  import {matchesPageSearch} from './page-search.js';
  let {searchQuery = $bindable('')} = $props();

  let settings = $state(null), models = $state([]), harness = $state(null);
  let loading = $state(true), loadingModels = $state(false), saving = $state(false);
  let error = $state(''), modelError = $state('');
  let draftLevel = $state(null), queuedLevel;
  let responseSettings=$state(null),responseSaving=$state(false),responseError=$state('');
  const responseMatches=$derived(matchesPageSearch(searchQuery,'Simple responses','Global','Short clear answers for all agents'));
  async function responseRequest(action,settings){
    const response=await fetch('/settings/agent-response',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,settings})});
    const result=await response.json();if(!response.ok)throw Error(result.error);return result;
  }
  async function saveResponseStyle(){
    if(responseSaving||!responseSettings)return;
    responseSaving=true;responseError='';
    try{responseSettings=await responseRequest('save',{simpleResponses:!responseSettings.simpleResponses});}
    catch(error){responseError=error.message;}finally{responseSaving=false;}
  }
  const tools = [
    {key:'promptClarity', label:'Prompt clarity check', description:'Blocks vague prompts. Checks text only.'},
    {key:'promptProofreading', label:'Proofread messages', description:'Fix wording only, or also clarify the request for the agent before sending.'},
  ];
  const proofreadingLevels = ['Proofread only', 'Clarify', 'Engineer prompt', 'Over-engineer'];

  const matches = $derived(tools.filter(tool => matchesPageSearch(searchQuery, tool.label, tool.description,
    settings?.[tool.key]?.model || 'Use chat model', ...(tool.key === 'promptProofreading' ? ['Prompt engineering', ...proofreadingLevels] : []))));

  async function request(action, extra = {}) {
    const response = await fetch('/settings/agent-tools', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action,harnessId:harness?.id,...extra}),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Tool settings unavailable.');
    return result;
  }

  async function loadModels() {
    loadingModels = true;
    modelError = '';
    try {
      const catalog = await request('models');
      models = catalog.models;
    } catch (e) { models = []; modelError = e.message; }
    finally { loadingModels = false; }
  }

  onMount(() => {
    responseRequest('read').then(result=>responseSettings=result).catch(error=>responseError=error.message);
    request('read').then(result => { settings = result.tools; harness = result.harness; void loadModels(); })
      .catch(e => error = e.message).finally(() => loading = false);
  });

  async function save(key, enabled, model, level = settings[key].level) {
    const previous = settings;
    const update = {[key]:{enabled,model,...(key === 'promptProofreading' ? {level} : {})}};
    settings = {...settings, ...update};
    saving = true;
    error = '';
    try { settings = (await request('save', {settings:update})).tools; }
    catch (e) { settings = previous; error = e.message; }
    finally {
      saving = false;
      if (queuedLevel !== undefined) {
        const next = queuedLevel;
        queuedLevel = undefined;
        void saveLevel(next);
      }
    }
  }

  async function saveLevel(level) {
    if (saving) { queuedLevel = level; return; }
    const tool = settings.promptProofreading;
    if (tool.level !== level) await save('promptProofreading', tool.enabled, tool.model, level);
    if (!saving && draftLevel === level) draftLevel = null;
  }
</script>

<div class="panel-layout direct-navigation">
  <section aria-labelledby="agent-tools-heading">
    <h3 id="agent-tools-heading" class="sr-only">Tools</h3>
    <div class="collection-toolbar"><PageSearch bind:query={searchQuery} label="Search settings"/></div>
    {#if loading}
      <p role="status">Loading tool settings…</p>
    {:else if settings}
      <div class="tool-settings-list">
        {#if responseMatches}
          <section class="tool-setting" aria-labelledby="simple-responses-heading">
            <div class="tool-heading"><div class="tool-description"><h2 id="simple-responses-heading">Simple responses</h2><p id="simple-responses-description">Short, clear answers across chats and bots. More detail when you ask for it.</p></div><div class="tool-enabled"><span>{responseSettings?.simpleResponses?'Enabled':'Disabled'}</span><button type="button" class="tool-toggle" role="switch" aria-label="Simple responses" aria-describedby="simple-responses-description" aria-checked={responseSettings?.simpleResponses||false} disabled={!responseSettings||responseSaving} onclick={saveResponseStyle}></button></div></div>
            <div class="tool-controls"><p>Global preference. Changes the wording, not what the agent can do. Important errors and questions are still included.</p></div>
          </section>
        {/if}
        {#each matches as {key,label,description} (key)}
          {@const tool = settings[key]}
          {@const modelAvailable = models.some(option => option.value === tool.model)}
          <section class="tool-setting" aria-labelledby={key+'-heading'}>
            <div class="tool-heading">
              <div class="tool-description"><h2 id={key+'-heading'}>{label}</h2><p id={key+'-description'}>{description}</p></div>
              <div class="tool-enabled"><span>{tool.enabled ? 'Enabled' : 'Disabled'}</span><button type="button" class="tool-toggle" role="switch" aria-label={label} aria-describedby={key+'-description'} aria-checked={tool.enabled} disabled={saving || (!tool.enabled && !!tool.model && !modelAvailable)} onclick={() => save(key, !tool.enabled, tool.model)}></button></div>
            </div>
            <div class="tool-controls">
              <label class="tool-model"><span>Model</span><select aria-label={label+' model'} value={tool.model} disabled={saving} onchange={event => save(key, tool.enabled, event.currentTarget.value)}>
                <option value="">Use chat model</option>
                {#if tool.model && !modelAvailable}<option value={tool.model}>{tool.model} (unavailable)</option>{/if}
                {#each models as option (option.value)}<option value={option.value}>{option.label} · {option.provider}</option>{/each}
              </select></label>
              {#if key === 'promptProofreading'}
                {@const level = draftLevel ?? tool.level}
                <div class="tool-level"><div class="tool-level-label"><label for="prompt-engineering-level">Prompt engineering</label><span>{level} · {proofreadingLevels[level]}</span></div>
                  <input id="prompt-engineering-level" type="range" min="0" max={proofreadingLevels.length - 1} step="1" value={level} aria-valuetext={proofreadingLevels[level]} oninput={event => draftLevel = event.currentTarget.valueAsNumber} onchange={event => saveLevel(event.currentTarget.valueAsNumber)}/>
                </div>
              {/if}
            </div>
          </section>
        {:else}{#if !responseMatches}<p role="status">No matching settings.</p>{/if}{/each}
      </div>
    {/if}
    {#if responseError}<p role="alert">{responseError}</p>{/if}
    {#if modelError}<p role="status">Could not load models for {harness?.name}. <Button type="button" color="alternative" size="xs" disabled={saving || loadingModels} onclick={loadModels}>Retry</Button></p>{/if}
    {#if error}<p role="alert">{error}</p>{/if}
  </section>
</div>

<style>
  .tool-settings-list{container-type:inline-size;width:100%;margin:0;border:1px solid var(--line);border-radius:var(--ui-radius-control);overflow:hidden;}
  .tool-setting{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;padding:16px;border-bottom:1px solid var(--line);}
  .tool-setting:last-child{border-bottom:0;}
  .tool-heading{display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:start;align-items:start;gap:12px;}
  .tool-description{min-width:0;}
  .tool-description h2{margin:0 0 4px;font:600 14px/22px var(--ui-font);color:var(--ink);}
  .tool-description p{margin:0;max-width:64ch;line-height:21px;}
  .tool-controls{display:flex;flex-direction:column;gap:12px;min-width:0;}
  .tool-enabled{display:flex;align-items:center;flex:none;gap:10px;font:12px/24px var(--ui-font);color:var(--muted);}
  .tool-model{display:flex;flex-direction:column;gap:4px;font:500 12px/18px var(--ui-font);color:var(--muted);}
  .tool-settings-list .tool-model select{width:100%;min-width:0;min-height:36px;appearance:auto;background:var(--canvas);padding-right:10px;}
  .tool-level{display:flex;flex-direction:column;gap:4px;}
  .tool-level-label{display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;color:var(--muted);font:12px/18px var(--ui-font);}
  .tool-level-label span{color:var(--ink);font-variant-numeric:tabular-nums;}
  .tool-level input{display:block;appearance:none;width:100%;height:24px;margin:0;padding:0;border:0;background:transparent;accent-color:var(--ink);cursor:pointer;}
  .tool-level input::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:var(--line);}
  .tool-level input::-webkit-slider-thumb{appearance:none;width:16px;height:16px;margin-top:-6px;border:2px solid var(--surface);border-radius:50%;background:var(--ink);}
  .tool-level input::-moz-range-track{height:4px;border-radius:2px;background:var(--line);}
  .tool-level input::-moz-range-thumb{width:12px;height:12px;border:2px solid var(--surface);border-radius:50%;background:var(--ink);}
  .tool-toggle{display:inline-flex;align-items:center;flex:none;width:38px;height:24px;padding:3px;border:1px solid #555;border-radius:999px;background:#333;cursor:pointer;}
  .tool-toggle::before{content:"";width:16px;height:16px;border-radius:50%;background:var(--ink);}
  .tool-toggle[aria-checked=true]{justify-content:flex-end;background:var(--ink);border-color:var(--ink);}
  .tool-toggle[aria-checked=true]::before{background:var(--canvas);}
  .tool-toggle:disabled{opacity:.55;cursor:not-allowed;}
  @container(max-width:760px){.tool-heading{grid-template-columns:minmax(0,1fr);gap:8px;}}
  @container(max-width:480px){.tool-setting{grid-template-columns:minmax(0,1fr);gap:12px;}}
</style>
