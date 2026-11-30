import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {access, cp, mkdir, mkdtemp, readFile, readdir, rename, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function run(command, args, options = {}) {
  const result = spawnSync(command, args, {stdio: 'inherit', ...options});
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(`${command} did not complete successfully.`);
  return result;
}

const nodeVersion = '22.23.5';
const pythonVersion = '3.13.15';
const bunVersion = '1.4.5';
const downloads = {
  arm64: {
    node: 'e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d',
    bun: ['aarch64', '4MIFXHmctH2EhAxLXm2/qxNtv17dFtLJylvaOCsrgq6KSqHTs6eW5YSrJjRbJxYUJaR901fsN8JfZOa+CsWpWQ=='],
  },
  x64: {
    node: 'c53383238206b9ae4db23c5d8a63645e2e753bec8ab51a49cc81939aa64e9422',
    bun: ['x64-baseline', 'zqfLA5A4B+hYMh5WYzYSot3uZ06FzhdP0OEwQisEzdirYtXGj5cQFlfy31BGfNsAsk1Gd/w/OxJ/jqqJ3cMclw=='],
  },
};

async function download(url, file, algorithm, encoding, checksum) {
  run('/usr/bin/curl', ['--fail', '--silent', '--show-error', '--location', '--output', file, url]);
  if (createHash(algorithm).update(await readFile(file)).digest(encoding) !== checksum) {
    throw Error('Checksum mismatch for ' + url);
  }
}

async function stageToolchain(stage) {
  const toolchain = join(stage, 'toolchain');
  const bin = join(toolchain, 'bin');
  await mkdir(bin, {recursive: true});
  const spec = downloads[process.arch];
  const nodeName = `node-v${nodeVersion}-darwin-${process.arch}`;
  const nodeArchive = join(stage, 'node.tar.gz');
  await download(`https://nodejs.org/dist/v${nodeVersion}/${nodeName}.tar.gz`, nodeArchive, 'sha256', 'hex', spec.node);
  run('/usr/bin/tar', ['-xf', nodeArchive, '-C', stage, nodeName + '/bin/node', nodeName + '/LICENSE']);
  await rename(join(stage, nodeName, 'bin/node'), join(bin, 'node'));
  await rename(join(stage, nodeName, 'LICENSE'), join(toolchain, 'LICENSE.node'));

  const [bunArch, bunChecksum] = spec.bun;
  const bunArchive = join(stage, 'bun.tgz');
  const bunName = 'bun-darwin-' + bunArch;
  await download(`https://registry.npmjs.org/@oven/${bunName}/-/${bunName}-${bunVersion}.tgz`, bunArchive, 'sha512', 'base64', bunChecksum);
  run('/usr/bin/tar', ['-xf', bunArchive, '-C', bin, '--strip-components=2', 'package/bin/bun']);
  run('/usr/bin/curl', ['--fail', '--silent', '--show-error', '--location', '--output', join(toolchain, 'LICENSE.bun.md'),
    `https://raw.githubusercontent.com/oven-sh/bun/bun-v${bunVersion}/LICENSE.md`]);

  const pythonRoot = join(stage, 'managed-python');
  const uv = ['--no-config', '--no-cache'];
  run('uv', [...uv, 'python', 'install', '--install-dir', pythonRoot, '--no-bin', pythonVersion]);
  const python = join(toolchain, 'python');
  const installed = (await readdir(pythonRoot)).find(name => name.startsWith(`cpython-${pythonVersion}-`));
  if (!installed) throw Error('The managed Python installation was not found.');
  await rename(join(pythonRoot, installed), python);
  run('uv', [...uv, 'pip', 'install', '--python', join(python, 'bin/python3.13'), '--target',
    join(python, 'lib/python3.13/site-packages'), '-r', join(stage, 'backend/requirements.txt')]);
}

export async function packageDesktop(project, {bundled = false} = {}) {
  const brand = JSON.parse(await readFile(join(project, 'brand.json'), 'utf8'));
  const stage = await mkdtemp(join(tmpdir(), 'desktop-build-'));
  console.log('Building in ' + stage);
  const sources = JSON.parse(await readFile(join(project, 'distribution.json'), 'utf8'));
  for (const name of sources) {
    await cp(join(project, name), join(stage, name), {recursive: true, filter: source =>
      !source.slice(project.length + 1).split('/').some(part => ['agents', 'node_modules', '.svelte-kit', 'build', 'dist', '__pycache__', '.DS_Store'].includes(part) || part === '.env' || part.startsWith('.env.'))});
  }
  await cp(join(stage, 'desktop'), join(stage, 'desktop-source'), {recursive: true});
  if (bundled) await stageToolchain(stage);
  const web = {cwd: join(stage, 'web')};
  const desktop = {cwd: join(stage, 'desktop')};
  run('npm', ['ci'], web);
  run('npm', ['run', 'build'], web);
  run('npm', ['prune', '--omit=dev'], web);
  run('npm', ['ci'], desktop);
  run('npx', ['--no-install', 'install-electron'], {
    ...desktop, env: {...process.env, npm_config_arch: process.arch},
  });
  run('npm', ['run', 'package', '--', '--mac', '--dir', '--' + process.arch], {
    ...desktop, env: {...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false'},
  });
  const built = join(stage, 'desktop/dist', process.arch === 'arm64' ? 'mac-arm64' : 'mac', brand.name + '.app');
  await access(built);
  return {stage, built};
}

async function buildDiskImage(project) {
  if (process.platform !== 'darwin' || !downloads[process.arch]) throw Error('This installer requires macOS on ARM64 or x64.');
  const brand = JSON.parse(await readFile(join(project, 'brand.json'), 'utf8'));
  const {stage, built} = await packageDesktop(project, {bundled: true});
  const contents = join(stage, 'disk-image');
  await mkdir(contents);
  await rename(built, join(contents, brand.name + '.app'));
  await symlink('/Applications', join(contents, 'Applications'));
  const filename = `${brand.name}-${process.arch}.dmg`;
  const image = join(stage, filename);
  run('/usr/bin/hdiutil', ['create', '-srcfolder', contents, '-volname', brand.name, '-format', 'UDZO', image]);
  const output = join(project, 'desktop/dist');
  await mkdir(output, {recursive: true});
  await rename(image, join(output, filename));
  console.log('Installer: ' + join(output, filename));
}

const file = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === file) {
  await buildDiskImage(resolve(dirname(file), '..'));
}
