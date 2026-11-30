import {packageDesktop, run} from './package-desktop.mjs';
import {randomUUID} from 'node:crypto';
import {stopRuntime, toolchainPath} from '../desktop/runtime-process.js';
import {readFile, writeFile, mkdir, access, chmod} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {homedir} from 'node:os';
import {createInterface} from 'node:readline/promises';

const project = resolve(process.argv[2]);
const brand = JSON.parse(await readFile(join(project, 'brand.json'), 'utf8'));
const data = join(homedir(), 'Library/Application Support', brand.dataDirectory);
const destination = join(homedir(), 'Applications', brand.name + '.app');
const launcher = join(homedir(), '.local/bin', brand.command);
try {
  const existing = await readFile(launcher, 'utf8');
  if (!existing.includes('# Managed desktop application launcher')) throw Error('Existing command is not owned by this installer: ' + launcher);
} catch (error) {if (error.code !== 'ENOENT') throw error;}
function executable(name) {
  const result = run('/bin/sh', ['-c', 'command -v "$1"', 'sh', name], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']});
  return result.stdout.trim();
}
let exists = false;
try {await access(destination); exists = true;} catch (error) {if (error.code !== 'ENOENT') throw error;}
if (exists) {
  const prompt = createInterface({input: process.stdin, output: process.stdout});
  const answer = await prompt.question(`Close this application and stop its workspace services before updating. Replace only ${destination}? Type replace to approve: `);
  prompt.close();
  if (answer !== 'replace') throw Error('Installation cancelled; the existing application was retained.');
}
await stopRuntime(data);
await mkdir(data, {recursive: true, mode: 0o700});
try {
  await writeFile(join(data, 'brand.json'), JSON.stringify({resource_prefix: brand.resourcePrefix, installation: data}), {flag: 'wx', mode: 0o600});
} catch (error) {if (error.code !== 'EEXIST') throw error;}
try {
  await writeFile(join(data, 'installation.json'), JSON.stringify({schema_version: 1, id: randomUUID().replaceAll('-', ''), dashboard_mode: 'generic'}), {flag: 'wx', mode: 0o600});
} catch (error) {if (error.code !== 'EEXIST') throw error;}
const pythonHome = join(data, 'python');
run(executable('python3.13'), ['-m', 'venv', pythonHome]);
const python = join(pythonHome, 'bin/python');
run(python, ['-m', 'pip', 'install', '-r', join(project, 'backend/requirements.txt')]);
const toolchain = {python, node: process.execPath,
  path: toolchainPath(data, process.env.PATH)};
await writeFile(join(data, 'toolchain.json'), JSON.stringify(toolchain, null, 2) + '\n', {mode: 0o600});
const {stage, built} = await packageDesktop(project);
if (exists) run('/bin/rm', ['-rf', '--', destination]);
await mkdir(join(homedir(), 'Applications'), {recursive: true});
run('/usr/bin/ditto', [built, destination]);
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
await mkdir(join(homedir(), '.local/bin'), {recursive: true});
await writeFile(launcher, '#!/bin/sh\n# Managed desktop application launcher\nexec ' + quote(toolchain.node) + ' ' + quote(join(destination, 'Contents/Resources/app/cli.js')) + ' "$@"\n');
await chmod(launcher, 0o755);
console.log('Installed ' + destination);
console.log('Application data: ' + data);
console.log('CLI: ' + launcher + ' (add ~/.local/bin to PATH)');
run('/bin/rm', ['-rf', '--', stage]);
console.log('Install coding agents separately and select their executables in Settings → Harness. No existing workspaces were imported or started.');
