import {fork} from 'node:child_process';
import {closeSync, openSync} from 'node:fs';
import {access, readFile, mkdir} from 'node:fs/promises';
import {basename, delimiter, dirname, join, resolve} from 'node:path';

export function toolchainPath(data, path) {
  const roots = basename(data) === 'development' ? [data, dirname(data)] : [data];
  const previousBins = roots.map(root => resolve(root, 'agents', 'node_modules', '.bin'));
  return path.split(delimiter).filter(entry => !previousBins.includes(resolve(entry))).join(delimiter);
}

export async function loadToolchain(project, data) {
  const bin = join(project, 'toolchain', 'bin');
  const node = join(bin, 'node');
  try {await access(node);}
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return JSON.parse(await readFile(join(data, 'toolchain.json'), 'utf8'));
  }
  return {
    node, python: join(project, 'toolchain', 'python', 'bin', 'python3.13'),
    path: [bin, process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].filter(Boolean).join(delimiter),
  };
}

export async function readRuntime(data) {
  try {return JSON.parse(await readFile(join(data, 'runtime-connection.json'), 'utf8'));}
  catch (error) {if (error.code === 'ENOENT') return null; throw error;}
}

export async function inspectRuntime(connection) {
  try {
    const response = await fetch(connection.url + '/__runtime/health', {
      headers: {Authorization: `Bearer ${connection.token}`}, signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw Error('The recorded runtime did not accept this installation’s credentials.');
    const state = await response.json();
    if (state.pid !== connection.pid || state.project !== connection.project) throw Error('Runtime ownership changed.');
    return state;
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return null;
    throw error;
  }
}

export async function stopRuntime(data) {
  const connection = await readRuntime(data);
  if (!connection || !await inspectRuntime(connection)) return;
  const response = await fetch(connection.url + '/__runtime/shutdown', {
    method: 'POST', headers: {Authorization: `Bearer ${connection.token}`},
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'The application runtime could not stop.');
}

export async function ensureRuntime({data, project, toolchain, serverFile}) {
  const previous = await readRuntime(data);
  const state = previous ? await inspectRuntime(previous) : null;
  if (state) {
    if (previous.project !== project) throw Error('Another application build owns the running sessions. Stop that runtime before switching builds.');
    if (state.stopping) throw Error('The application runtime is still shutting down. Complete its shutdown before reopening the application.');
    return previous;
  }
  await mkdir(join(data, 'logs'), {recursive: true, mode: 0o700});
  const log = openSync(join(data, 'logs', 'desktop.log'), 'a', 0o600);
  let child;
  try {
    child = fork(serverFile, [], {
      execPath: toolchain.node, execArgv: [], cwd: project, detached: true,
      stdio: ['ignore', log, log, 'ipc'],
      env: {...process.env, PATH: toolchainPath(data, toolchain.path), WORKSPACE_PROJECT_DIRECTORY: project,
        WORKSPACE_DATA_DIRECTORY: data, WORKSPACE_PYTHON: toolchain.python,
        WORKSPACE_NODE: toolchain.node, PYTHONDONTWRITEBYTECODE: '1'},
    });
  } finally {closeSync(log);}
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => reject(Error(`Application runtime exited before it was ready (${code}). Inspect desktop.log.`)));
    child.on('message', message => {
      if (message.type === 'ready') {
        child.disconnect();
        child.unref();
        resolve(message.connection);
      } else if (message.type === 'failed') reject(Error(message.message));
    });
  });
}
