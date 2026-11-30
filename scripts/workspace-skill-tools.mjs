import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Type} from 'typebox';

async function workspaceAction(params, signal) {
      let result;
      if (process.env.WORKSPACE_RUNTIME_URL) {
        const response = await fetch(process.env.WORKSPACE_RUNTIME_URL + '/api/workspace-tools', {
          method:'POST', signal,
          headers:{'Content-Type':'application/json','Authorization':'Bearer '+process.env.NUZ_SKILL_TOKEN,'X-Workspace':process.env.NUZ_SKILL_WORKSPACE},
          body:JSON.stringify(params),
        });
        result = await response.json();
        if (!response.ok) throw Error(result.error || 'NuZ workspace API rejected the operation.');
      } else result = await new Promise((resolve,reject) => {
        const child = spawn(process.env.WORKSPACE_PYTHON, ['-m','skill_execution'], {
          cwd:fileURLToPath(new URL('../backend/',import.meta.url)), env:process.env, stdio:['pipe','pipe','pipe'], signal,
        });
        let output='';
        child.stdout.setEncoding('utf8');
        child.stdout.on('data',chunk=>output+=chunk);
        child.stderr.resume();
        child.on('error',reject);
        child.on('close',code=>{
          if(code) return reject(Error('NuZ tool execution failed. Inspect the workspace logs.'));
          try {const value=JSON.parse(output);if(value.error)throw Error(value.error);resolve(value);}catch(error){reject(error);}
        });
        child.stdin.on('error',()=>{});
        child.stdin.end(JSON.stringify(params));
      });
  return result;
}

export default function workspaceTools(pi) {
  pi.on('agent_before_settle', async event => {
    const state = await workspaceAction({action:'inspect'});
    if(!state.preparation_active || state.ready || state.blocker)return;
    return {entries:[...event.entries,{type:'custom_message',customType:'workspace-preparation',display:true,
      content:'Workspace preparation is still active; a final summary does not complete it. Continue implementing the integration through workspace-owned scripts and nuz_workspace configure, resource, step, start and verify. Missing scripts or checks are your work, not a blocker. Reuse the saved integration preparation and the user approvals already received. Diagnose failed operations and change the approach rather than repeating them blindly. If genuinely blocked by unavailable credentials, denied permission or an exhausted safe repair path, call nuz_workspace block with the concrete evidence and next input needed. Never weaken checks or invoke legacy orchestration. Current host evidence: '+JSON.stringify({missing:state.missing,checks:state.checks,runtime:state.runtime})}],continue:true};
  });
  pi.registerTool({
    name: 'nuz_workspace',
    label: 'NuZ workspace operation',
    description: 'Inspect this workspace, configure its execution plan (services/steps/resources/views, optional status_provider linking a collector service to workspace-local .nuz JSON, and initial readiness checks derived from the actual skill and repositories; checks cannot change after configuration), run a declared preparation step or resource operation, execute diagnostic/repair argv in a workspace project with exec, start/stop owned services, read logs, or verify all mandatory checks. Exec retains host access outside the application source-write protection on macOS; do not operate on other workspaces or perform unapproved destructive actions. Use infrastructure to request NuZ-owned shared services and private allocations; runtime to prepare external source copies; routes to register nginx routing without editing application configuration. Run installs/builds/apps with the {runtime}, {build} and {setup} paths returned by inspect. Never patch application code for preparation, including runtime copies. Inspect also returns live integration preparation context and its revision. Use save_preparation with preparation text and expected_revision to persist non-secret resource references and agreed policies for subsequent workspaces; never store passwords, tokens or workspace-specific allocations. Output is limited to 50 KB. During preparation, continue until verify succeeds; use block with a concrete reason and required input only for a genuine blocker or declined permission, never for scripts or checks you have not implemented yet. No operation can mark a check passed without executing it.',
    executionMode: 'sequential',
    parameters: Type.Object({action: Type.String({enum:['inspect','infrastructure','runtime','routes','save_preparation','block','configure','step','resource','exec','start','stop','logs','verify']}), infrastructure: Type.Optional(Type.Object({databases: Type.Optional(Type.Array(Type.Object({id:Type.String(),extensions:Type.Optional(Type.Array(Type.String()))}))),redis:Type.Optional(Type.Array(Type.String()))})), routing: Type.Optional(Type.Object({routes:Type.Optional(Type.Array(Type.Object({view:Type.String(),path:Type.String(),service:Type.String(),strip_prefix:Type.Optional(Type.Boolean())})))})), reason: Type.Optional(Type.String()), preparation: Type.Optional(Type.String()), expected_revision: Type.Optional(Type.String()), id: Type.Optional(Type.String()), project: Type.Optional(Type.String()), cwd: Type.Optional(Type.String()), command: Type.Optional(Type.Array(Type.String())), plan: Type.Optional(Type.Object({services:Type.Array(Type.Record(Type.String(),Type.Unknown())),steps:Type.Array(Type.Record(Type.String(),Type.Unknown())),resources:Type.Array(Type.Record(Type.String(),Type.Unknown())),views:Type.Array(Type.Record(Type.String(),Type.Unknown())),checks:Type.Optional(Type.Array(Type.Record(Type.String(),Type.Unknown()))),status_provider:Type.Optional(Type.Object({service:Type.String(),path:Type.String()}))}))}),
    async execute(_id, params, signal, _update, ctx) {
      if(params.action==='resource'){
        const context=await workspaceAction({action:'inspect'},signal);
        const resource=context.definition.resources.find(item=>item.id===params.id);
        if(resource&&resource.ownership!=='workspace'){
          const confirmed=await ctx.ui.confirm('Shared resource operation', 'Allow the operation on '+resource.name+'? It may affect other workspaces.');
          if(!confirmed)return {content:[{type:'text',text:'Shared resource operation declined. Nothing was executed.'}],isError:true};
        }
      }
      const result=await workspaceAction(params,signal);
      const text=JSON.stringify(result);
      return {content:[{type:'text',text:text.length>50000?text.slice(0,50000)+'\n[Truncated; inspect individual logs.]':text}],details:{ok:result.ok},isError:result.ok===false};
    },
  });
}
