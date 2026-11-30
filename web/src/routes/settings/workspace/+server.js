import {projectDirectory, backendDirectory, runtimeDirectory, pythonExecutable, nodeExecutable, resourcePath, runtimePath, directoryPath} from '$lib/server/paths.js';
import { json } from '@sveltejs/kit';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const backend = backendDirectory;
export async function POST({ request, url }) {
  if (request.headers.get('origin') !== url.origin) return json({error:'Invalid origin.'}, {status:403});
  const body = await request.text();
  if (Buffer.byteLength(body) > 60000) return json({error:'Request too large.'}, {status:413});
  try {
    const result = await new Promise((resolve, reject) => {
      const child = spawn(pythonExecutable, ['-c', 'import json,sys\nfrom workspace_summary import action\ntry:\n print(json.dumps(action(json.load(sys.stdin))))\nexcept (ValueError,OSError) as e:\n print(json.dumps({"error":str(e)}))'], {cwd:backend, stdio:['pipe','pipe','ignore']});
      let output = '';
      const timer = setTimeout(() => { child.kill(); reject(Error('Workspace summary timed out.')); }, 20000);
      child.stdout.on('data', chunk => output += chunk);
      child.on('error', error => {clearTimeout(timer);reject(error);});
      child.on('close', code => {clearTimeout(timer);if(code) reject(Error('Workspace summary unavailable.'));else {try {resolve(JSON.parse(output));} catch {reject(Error('Invalid settings response.'));}}});
      child.stdin.on('error', () => {});
      child.stdin.end(body);
    });
    return json(result, {status:result.error ? 400 : 200, headers:{'Cache-Control':'no-store'}});
  } catch { return json({error:'Workspace summary unavailable.'}, {status:500}); }
}
