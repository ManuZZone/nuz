import {projectDirectory, backendDirectory, runtimeDirectory, pythonExecutable, nodeExecutable, resourcePath, runtimePath, directoryPath} from '$lib/server/paths.js';
import {cleaningWorkspaces} from '$lib/server/workspace-cleanup.js';
import { json } from '@sveltejs/kit';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const backend = backendDirectory;
async function runAction(payload) {
  return await new Promise((resolve, reject) => {
      const child = spawn(pythonExecutable, ['-c', 'import json,sys\nfrom command_workspaces import action\ntry:\n print(json.dumps(action(json.load(sys.stdin))))\nexcept (ValueError,OSError) as e:\n print(json.dumps({"error":str(e)}))'], {cwd:backend, stdio:['pipe','pipe','ignore']});
      let output = '';
      const timer = setTimeout(() => { child.kill(); reject(Error('Stack settings timed out.')); }, 10000);
      child.stdout.on('data', chunk => output += chunk);
      child.on('error', error => {clearTimeout(timer);reject(error);});
      child.on('close', code => {clearTimeout(timer);if(code) reject(Error('Stack settings unavailable.'));else {try {resolve(JSON.parse(output));} catch {reject(Error('Invalid settings response.'));}}});
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(payload));
    });
}
export async function POST({ request, url }) {
  if (request.headers.get('origin') !== url.origin) return json({error:'Invalid origin.'}, {status:403});
  const body = await request.text();
  if (Buffer.byteLength(body) > 524288) return json({error:'Request too large.'}, {status:413});
  let cleanupSlug;
  try {
    const payload=JSON.parse(body);
    if(payload.action==='destroy'){
      if(payload.confirmation!==payload.slug)throw Error('Confirm workspace removal.');
      const preflight=await runAction({...payload,action:'check-destroy'});
      if(preflight.error)return json(preflight,{status:400});
      if((payload.branch_approval ?? null)!==(preflight.approval ?? null))return json({error:'The worktree branches need confirmation. Check them again before deleting.'},{status:409});
      cleanupSlug=payload.slug;cleaningWorkspaces.add(cleanupSlug);
    }
    if(payload.action==='create')cleaningWorkspaces.delete(payload.slug);
    const result = await runAction(payload);
    if(result.error&&cleanupSlug)cleaningWorkspaces.delete(cleanupSlug);
    if(payload.action==='read')for(const job of result.cleanups||[])if(['complete','failed'].includes(job.status))cleaningWorkspaces.delete(job.slug);
    return json(result, {status:result.error ? 400 : 200, headers:{'Cache-Control':'no-store'}});
  } catch { if(cleanupSlug)cleaningWorkspaces.delete(cleanupSlug);return json({error:'Stack settings unavailable.'}, {status:500}); }
}
