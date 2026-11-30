import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {runtimePath} from './paths.js';
import {harnessExecutable} from './harness-settings.js';
import {profileConfig, overrides} from './codex-chat.js';

// Match Codex's isolated temporary structured requests: disable extension and built-in tools.
const disabled = Object.fromEntries([
  ...['apps','code_mode','code_mode_only','context_management','current_time_reminder','deferred_executor','enable_fanout','goals','hooks','image_generation','memories','multi_agent','multi_agent_v2','plugins','request_permissions_tool','shell_snapshot','shell_tool','standalone_web_search','token_budget','tool_suggest','unified_exec','view_image'].map(name => 'features.'+name),
  'cloud.skills.enabled','skills.include_instructions','tools.experimental_request_user_input.enabled','tools.update_plan.enabled',
].map(key => [key, false]));

export async function runCodexReviewer(harness, model, message, instructions, readAnswer) {
  const reviewing = message !== undefined;
  const cwd = runtimePath('prompt-clarity');
  await mkdir(cwd, {recursive:true, mode:0o700});
  const profile = await profileConfig(harness);
  const provider = harness.modelProvider || profile.model_provider;
  const env = {...process.env};
  delete env.WORKSPACE_RUNTIME_TOKEN;
  const child = spawn(harnessExecutable('codex', harness.executable), [
    'app-server','--listen','stdio://',...overrides(profile),
    '-c','approval_policy="never"','-c','sandbox_mode="read-only"',
  ], {cwd, env, stdio:['pipe','pipe','pipe']});
  child.stderr.resume();
  try {
    return await new Promise((resolve, reject) => {
      let buffer = '', threadId, answer;
      const timer = setTimeout(() => fail(Error('Codex did not reply in time.')), reviewing ? 45000 : 10000);
      const fail = error => { clearTimeout(timer); reject(error); };
      const done = result => { clearTimeout(timer); resolve(result); };
      function command(id, method, params) {
        child.stdin.write(JSON.stringify({...(id ? {id} : {}),method,params})+'\n');
      }
      child.on('error', () => fail(Error('Could not launch the selected Codex harness.')));
      child.on('exit', () => fail(Error('Codex exited before replying.')));
      child.stdin.on('error', () => fail(Error('Could not send the check to Codex.')));
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', chunk => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, end).trim();
          buffer = buffer.slice(end+1);
          if (!line) continue;
          try {
            const {id,method,params,result,error} = JSON.parse(line);
            if (id !== undefined && method) throw Error('Codex requested an action during a text-only check.');
            if (error) throw Error('The selected Codex harness rejected the tool request.');
            if (id === 'initialize') {
              command(null,'initialized');
              if (reviewing) command('config','config/read',{cwd,includeLayers:false});
              else command('models','model/list',{limit:100});
            } else if (id === 'models') {
              const models = (result.data || []).filter(entry => !entry.hidden && (!entry.inputModalities || entry.inputModalities.includes('text')))
                .map(entry => ({value:entry.model,label:entry.displayName || entry.model}));
              if (profile.model && !models.some(entry => entry.value === profile.model)) models.unshift({value:profile.model,label:profile.model});
              done({models});
            } else if (id === 'config') {
              if (!result?.config) throw Error('Could not read the Codex tool configuration.');
              const mcp_servers = Object.fromEntries(Object.keys(result.config.mcp_servers || {}).map(name => [name,{enabled:false}]));
              command('thread','thread/start',{
                cwd,model,modelProvider:provider,
                ephemeral:true,approvalPolicy:'never',sandbox:'read-only',baseInstructions:instructions,
                runtimeWorkspaceRoots:[],environments:[],dynamicTools:[],selectedCapabilityRoots:[],
                config:{...disabled,web_search:'disabled',default_permissions:':read-only',project_doc_max_bytes:0,mcp_servers},
              });
            } else if (id === 'thread') {
              if (result.sandbox?.type !== 'readOnly' || result.approvalPolicy !== 'never' || result.instructionSources?.length) {
                throw Error('Codex could not start the check in restricted mode.');
              }
              if (result.model !== model || (provider && result.modelProvider !== provider)) throw Error('Codex could not use the selected chat tool model and provider.');
              threadId = result.thread.id;
              command('turn','turn/start',{threadId,input:[{type:'text',text:JSON.stringify({message}),text_elements:[]}]});
            } else if (threadId && params?.threadId === threadId) {
              if (method === 'item/completed' && params.item.type === 'agentMessage') answer = params.item.text;
              if (method === 'turn/completed') {
                if (params.turn.status !== 'completed' || typeof answer !== 'string') throw Error('Codex did not complete the check.');
                done(readAnswer(answer.trim()));
              }
            }
          } catch (failure) { fail(failure); return; }
        }
      });
      command('initialize','initialize',{clientInfo:{name:'nuz-reviewer',title:'NuZ prompt review',version:'1.0.0'},capabilities:{experimentalApi:true}});
    });
  } finally {
    child.stdin.end();
    child.kill('SIGTERM');
  }
}
