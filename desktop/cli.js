import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {loadToolchain, readRuntime, inspectRuntime, stopRuntime, toolchainPath} from './runtime-process.js';

const directory = dirname(fileURLToPath(import.meta.url));
const project = resolve(directory, '../application');
const brand = JSON.parse(await readFile(join(project, 'brand.json'), 'utf8'));
const data = process.env.WORKSPACE_DATA_DIRECTORY || join(homedir(), 'Library/Application Support', brand.dataDirectory);
const toolchain = await loadToolchain(project, data);
const connection = await readRuntime(data);
const args = process.argv.slice(2);
if (args[0] === 'desktop' && args[1] === 'stop') {
  await stopRuntime(data);
} else if (args[0] === 'desktop' && args[1] === 'status') {
  console.log(JSON.stringify({running: !!(connection && await inspectRuntime(connection)), url: connection?.url || null}));
} else {
  const child = spawn(toolchain.python, [join(project, 'backend/application.py'), ...args], {
    stdio: 'inherit', env: {...process.env, PATH: toolchainPath(data, toolchain.path),
      WORKSPACE_PROJECT_DIRECTORY: project, WORKSPACE_DATA_DIRECTORY: data,
      WORKSPACE_NODE: toolchain.node, WORKSPACE_PYTHON: toolchain.python,
      ...(connection ? {WORKSPACE_RUNTIME_URL: connection.runtime, WORKSPACE_RUNTIME_TOKEN: connection.token,
        WORKSPACE_WEB_ORIGIN: connection.url} : {})},
  });
  child.once('error', error => {console.error(error.message); process.exitCode = 1;});
  child.once('exit', code => {process.exitCode = code || 0;});
}
