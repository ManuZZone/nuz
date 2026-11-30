<script>
  import Icon from '$lib/Icon.svelte';
  import PageSearch from './PageSearch.svelte';
  import {matchesPageSearch} from './page-search.js';

  let { environments, integrations, selected, connected, cleaning, request, openWorkspace, openRemove, removing, searchQuery = $bindable('') } = $props();
  const matches = $derived(environments.filter(env => matchesPageSearch(searchQuery, env.slug, status(env), ...(env.projects ?? []).flatMap(project => [project.name, project.path]))));
  let summaries = $state({});
  let expanded = $state({});

  async function readRepositories(event, env) {
    if (!event.currentTarget.open || cleaning(env.slug) || !env.projects?.length) return;
    summaries[env.slug] = { loading: true, repositories: [], error: '' };
    try {
      const data = await request('/settings/workspace', { slug: env.slug });
      summaries[env.slug] = { loading: false, repositories: data.repositories, error: '' };
    } catch (error) {
      summaries[env.slug] = { loading: false, repositories: [], error: error.message };
    }
  }

  function status(env) {
    if (cleaning(env.slug)) return 'Cleaning up';
    if (env.start_pending) return 'Starting';
    if (env.creation_message) return env.status === 'failed' ? 'Preparation failed' : 'Preparing';
    if (env.ready) return 'Ready';
    return env.status || 'Unavailable';
  }

  function branch(slug, project) {
    const summary = summaries[slug];
    if (summary?.loading) return 'Reading…';
    const directory = project.path.split('/').filter(Boolean).at(-1);
    return summary?.repositories.find(repo => repo.name === directory)?.branch || 'Unavailable';
  }
</script>

<section class="workspaces-page" aria-labelledby="workspaces-heading">
  <h1 id="workspaces-heading" class="sr-only">Workspaces</h1>
  <div class="collection-toolbar"><PageSearch bind:query={searchQuery} label="Search workspaces"/><p>{matches.length} {matches.length === 1 ? 'workspace' : 'workspaces'}</p></div>
  {#if !connected}<p class="workspaces-connection" role="status">Connecting to NuZ. Workspace status may be out of date.</p>{/if}
  <div class="workspaces-list">
    <div class="workspace-columns" aria-hidden="true"><span></span><span>Workspace</span><span>Integration</span><span>Status</span><span class="actions-label">Actions</span><span></span></div>
    {#each matches as env (env.slug)}
      {@const integration = integrations.find(item => item.id === env.integration_id)}
      <details class="workspace-group" open={expanded[env.slug] ?? (env.slug === selected)} ontoggle={event => {expanded[env.slug] = event.currentTarget.open; readRepositories(event, env);}}>
        <summary>
          <span class="workspace-group-chevron"><Icon name="chevron-right" size={18}/></span>
          <span class="workspace-group-name">
            <strong>{env.slug}</strong>
            <span class="workspace-context">
              {#if env.projects?.length}<span>{env.projects.length} {env.projects.length === 1 ? 'repository' : 'repositories'}</span>{/if}
              {#if env.services?.length}<span>{env.services.length} {env.services.length === 1 ? 'service' : 'services'}</span>{/if}
            </span>
          </span>
          <span class="workspace-integration">{integration?.name || ''}</span>
          <span class="workspace-group-status" class:running={env.ready && !cleaning(env.slug)} class:failed={env.status === 'failed'}>{status(env)}</span>
          <div class="workspace-actions"><button type="button" class="workspace-open" aria-label={'Open workspace '+env.slug} disabled={cleaning(env.slug)} onclick={event => {event.preventDefault(); event.stopPropagation(); openWorkspace(env.slug);}}>Open workspace <Icon name="forward" size={16}/></button>
          {#if env.removable}
            <button type="button" class="workspace-delete" aria-label={'Delete workspace ' + env.slug} title="Delete workspace" disabled={removing || cleaning(env.slug)} onclick={event => {event.preventDefault(); event.stopPropagation(); openRemove(env.slug);}}><Icon name="trash" size={16}/></button>
          {/if}</div>
        </summary>
        <div class="workspace-group-body">
          <div class="workspace-result" aria-label="Preparation result">
            {#if env.creation_message || (!env.ready && env.start_message)}
              <p class="workspace-result-message" role="status">{env.creation_message || env.start_message}</p>
            {/if}
            <div class="workspace-result-overview">
              <span>Environment checks: <strong>{env.ready ? 'Passed' : 'Not yet passed'}</strong></span>
              {#if env.services?.length}<span>{env.services.length} {env.services.length === 1 ? 'service' : 'services'}</span>{/if}
              {#if env.resources?.length}<span>{env.resources.length} {env.resources.length === 1 ? 'resource' : 'resources'}</span>{/if}
            </div>
            {#if env.analysis_message || env.services?.length || env.resources?.length || env.views?.length}
              <details class="workspace-result-details">
                <summary>More details</summary>
                <div class="workspace-result-list" role="region" aria-label={'Preparation details for ' + env.slug} tabindex="0">
                  {#if env.analysis_message}<p><strong>Initial analysis:</strong> {env.analysis_message}</p>{/if}
                  {#if env.services?.length}<h4>Services</h4><ul>{#each env.services as service}<li><strong>{service.name || service.id}</strong> — {service.status}</li>{/each}</ul>{/if}
                  {#if env.resources?.length}<h4>Resources</h4><ul>{#each env.resources as resource}<li><strong>{resource.name || resource.id}</strong> — {resource.kind} · {resource.ownership}</li>{/each}</ul>{/if}
                  {#if env.views?.length}<p><strong>Preview:</strong> {env.views.map(view=>view.label).join(', ')}{env.ready ? '' : ' · waiting for readiness'}</p>{/if}
                </div>
              </details>
            {/if}
          </div>
          {#if cleaning(env.slug)}
            <p class="workspace-group-message">Cleanup is in progress. This workspace cannot be opened.</p>
          {:else}
            {#if summaries[env.slug]?.error}<p class="workspace-group-error" role="alert">{summaries[env.slug].error}</p>{/if}
            {#if env.projects?.length}
              <div class="workspace-repositories" aria-busy={summaries[env.slug]?.loading === true}>
                <table>
                  <caption class="sr-only">Repositories in {env.slug}</caption>
                  <thead><tr><th scope="col">Repository</th><th scope="col">Branch / revision</th><th scope="col">Working directory</th></tr></thead>
                  <tbody>
                    {#each env.projects as project (project.id)}
                      <tr><th scope="row">{project.name}</th><td><span class="workspace-branch"><Icon name="branch" size={14}/><code>{branch(env.slug, project)}</code></span></td><td><code class="workspace-directory">{project.path}</code></td></tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            {:else}
              <p class="workspace-group-message">No repositories are available for this workspace yet.</p>
            {/if}
          {/if}
        </div>
      </details>
    {:else}
      {#if searchQuery.trim() && connected}
        <p class="page-search-empty" role="status">No matching workspaces.</p>
      {:else}
        <div class="workspaces-empty"><Icon name="layers" size={32}/><h2>{connected ? 'No workspaces yet' : 'Loading workspaces…'}</h2><p>{connected ? 'Choose New workspace, select an integration and name your workspace.' : 'Waiting for NuZ to connect.'}</p></div>
      {/if}
    {/each}
  </div>
</section>
<style>
.workspaces-page{container-type:inline-size;}
.workspaces-list{padding-bottom:0;}
.workspace-group{border:0;border-top:1px solid var(--line);border-radius:0;background:transparent;}
.workspace-group:first-child,.workspace-group:last-child,.workspace-group:only-child{border-radius:0;}
.workspace-group:last-child{border-bottom:1px solid var(--line);}
.workspace-group[open]{background:transparent;}
.workspaces-list{border:1px solid var(--line);border-radius:var(--ui-radius-control);overflow:hidden;}
.workspace-columns,.workspace-group > summary{display:grid;grid-template-columns:18px minmax(160px,1fr) minmax(100px,.55fr) 150px 148px 30px;gap:12px;align-items:center;padding:10px 16px;}
.workspace-columns{min-height:36px;background:var(--canvas);color:var(--muted);font:500 12px/18px var(--ui-font);}
.actions-label{text-align:right;}
.workspace-group > summary{min-height:64px;}
.workspace-integration{min-width:0;overflow-wrap:anywhere;color:var(--muted);font:12px/20px var(--ui-font);}
.workspace-group-status{justify-self:start;}
.workspace-actions{grid-column:5/7;display:flex;align-items:center;justify-content:flex-end;gap:12px;}
.workspace-group:last-child{border-bottom:0;}
.workspace-group-chevron{width:18px;}
.workspace-group > summary:hover{background:var(--canvas);}
.workspace-group-body{margin:0 0 20px 28px;border:0;border-top:1px solid var(--line);border-radius:0;overflow:hidden;background:var(--canvas);}
.workspace-group-status{white-space:nowrap;text-transform:none;}
.workspace-group-name strong{font-size:14px;line-height:22px;}
.workspace-context{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:4px;color:var(--muted);font:12px/18px var(--ui-font);}
.workspace-context:empty{display:none;}
.workspace-open{display:inline-flex;align-items:center;justify-content:center;gap:8px;flex:none;min-height:32px;padding:5px 10px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:transparent;color:var(--ink);font:500 12px/20px var(--ui-font);}
.workspace-open:hover:not(:disabled){background:var(--surface-raised);border-color:#666;}
@container(max-width:820px){.workspace-columns{display:none;}.workspace-group:first-of-type{border-top:0;}.workspace-group > summary{grid-template-columns:18px minmax(0,1fr) auto;gap:8px 12px;}.workspace-group-name{grid-column:2;grid-row:1;}.workspace-integration{grid-column:2;grid-row:2;}.workspace-group-status{grid-column:3;grid-row:1;justify-self:end;}.workspace-actions{grid-column:3;grid-row:2;}}
@container(max-width:480px){.workspace-group-status{grid-column:2;grid-row:2;justify-self:start;}.workspace-integration{grid-column:2;grid-row:3;}.workspace-actions{grid-column:2;grid-row:4;justify-content:flex-start;}}
.workspace-delete{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;box-sizing:border-box;width:30px;height:30px;margin-left:0;padding:0;border:0;border-radius:var(--ui-radius-icon);background:transparent;color:var(--muted);overflow:hidden;opacity:0;pointer-events:none;transition:opacity 120ms ease;cursor:pointer}
.workspace-delete :global(svg){flex-shrink:0}
.workspace-group:hover .workspace-delete,.workspace-group:focus-within .workspace-delete{opacity:1;pointer-events:auto}
.workspace-delete:hover:not(:disabled){background:var(--danger-surface);color:var(--danger)}
.workspace-delete:disabled{cursor:not-allowed;color:var(--muted)}
@media(hover:none){.workspace-delete{width:30px;margin-left:0;opacity:1;pointer-events:auto}}
@media(prefers-reduced-motion:reduce){.workspace-delete{transition:none}}
.workspace-result{padding:12px 16px;border-bottom:1px solid var(--line);font:12px/20px var(--ui-font)}
.workspace-result-message{margin:0 0 4px;color:var(--muted);overflow-wrap:anywhere}
.workspace-result-overview{display:flex;flex-wrap:wrap;gap:0 12px;color:var(--muted)}
.workspace-result-overview strong{color:var(--ink)}
.workspace-result-details{margin-top:4px}
.workspace-result-details>summary{width:fit-content;color:var(--color-primary);cursor:pointer}
.workspace-result-details>summary:hover{text-decoration:underline}
.workspace-result-details>summary:focus-visible,.workspace-result-list:focus-visible{outline:2px solid var(--color-primary);outline-offset:2px}
.workspace-result-list{max-height:min(14rem,32vh);margin-top:4px;padding:8px 8px 4px 0;overflow:auto;border-top:1px solid var(--line);overflow-wrap:anywhere}
.workspace-result-list p,.workspace-result-list h4{margin:8px 0 4px}
.workspace-result-list :first-child{margin-top:0}
.workspace-result-list h4{font-weight:600}
.workspace-result-list ul{margin:0;padding-left:18px;list-style:disc}
@container(max-width:720px){
 .workspace-repositories table,.workspace-repositories tbody{display:block;}
 .workspace-repositories thead{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}
 .workspace-repositories tr{display:grid;grid-template-columns:100px minmax(0,1fr);padding:10px 0;border-bottom:1px solid var(--line);}
 .workspace-repositories tr:last-child{border-bottom:0;}
 .workspace-repositories th,.workspace-repositories td{min-width:0;padding:4px 16px;border:0;}
 .workspace-repositories td:last-child{grid-column:1/-1;}
 .workspace-branch{overflow:auto;}
 .workspace-branch code{white-space:nowrap;overflow-wrap:normal;}
 .workspace-directory{min-width:0;white-space:nowrap;overflow:auto;overflow-wrap:normal;}
}
@media(max-width:760px){.workspace-result{padding:12px}.workspace-group-body{margin:0 0 16px;}.workspace-group > summary{padding:12px 0;}}
</style>
