import {createServer, request as httpRequest} from 'node:http';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {randomBytes} from 'node:crypto';
import {readFile, writeFile, rename} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {attachTerminals} from './terminal-gateway.js';

delete process.env.WORKSPACE_DEVELOPMENT;
const project = process.env.WORKSPACE_PROJECT_DIRECTORY;
const token = randomBytes(32).toString('hex');
let runtime, handler, closeTerminals, python, stopping = false, announced = false;
process.on('disconnect', () => {if (!announced) requestShutdown();});
const server = createServer(async (request, response) => {
  if (![new URL(process.env.WORKSPACE_WEB_ORIGIN).host, `127.0.0.1:${server.address().port}`].includes(request.headers.host)) {
    response.writeHead(403).end(); return;
  }
  const pathname = new URL(request.url, process.env.WORKSPACE_WEB_ORIGIN).pathname;
  if (pathname.startsWith('/__runtime/')) {
    if (request.headers.authorization !== `Bearer ${token}`) {response.writeHead(403).end(); return;}
    if (pathname === '/__runtime/health' && request.method === 'GET') {
      response.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({pid: process.pid, project, stopping}));
    } else if (pathname === '/__runtime/shutdown' && request.method === 'POST') {
      try {await shutdown(response);} catch (error) {
        stopping = false;
        response.writeHead(500, {'Content-Type': 'application/json'}).end(JSON.stringify({error: error.message}));
      }
    } else response.writeHead(404).end();
    return;
  }
  if (!runtime || !handler) {response.writeHead(503).end('Application is starting.'); return;}
  if (pathname.startsWith('/api/')) {
    if (request.method !== 'GET' && request.headers.origin !== process.env.WORKSPACE_WEB_ORIGIN) {
      response.writeHead(403).end(); return;
    }
    if (pathname.startsWith('/api/terminal') && request.headers.origin !== process.env.WORKSPACE_WEB_ORIGIN) {
      response.writeHead(403).end(); return;
    }
    const target = new URL(request.url, runtime);
    const proxy = httpRequest(target, {method: request.method, headers: {
      ...request.headers, host: target.host, authorization: `Bearer ${token}`,
    }}, upstream => {
      response.writeHead(upstream.statusCode, upstream.headers);
      upstream.pipe(response);
    });
    proxy.on('error', () => {if (!response.headersSent) response.writeHead(502); response.end();});
    request.on('aborted', () => proxy.destroy());
    request.pipe(proxy);
    return;
  }
  const assets = {
    '/__workspace/frame-navigation.js': 'web/static/frame-navigation.js',
    '/__workspace/react-grab.js': 'vendor/react-grab/index.global.js',
  };
  if (assets[pathname]) {
    try {
      const data = await readFile(join(project, assets[pathname]));
      response.writeHead(200, {'Content-Type': 'application/javascript', 'X-Content-Type-Options': 'nosniff'});
      response.end(data);
    } catch {response.writeHead(404).end();}
    return;
  }
  handler(request, response);
});
const endpointFile = join(process.env.WORKSPACE_DATA_DIRECTORY, 'web-endpoint.json');
let port = 0;
try {port = JSON.parse(await readFile(endpointFile, 'utf8')).port;} catch (error) {if (error.code !== 'ENOENT') throw error;}
await new Promise((resolve, reject) => {server.once('error', reject); server.listen(port, '127.0.0.1', resolve);});
if (port === 0) {
  await writeFile(endpointFile + '.tmp', JSON.stringify({port: server.address().port}), {mode: 0o600});
  await rename(endpointFile + '.tmp', endpointFile);
}
process.env.WORKSPACE_WEB_ORIGIN = `http://application.workspace.localhost:${server.address().port}`;
process.env.ORIGIN = process.env.WORKSPACE_WEB_ORIGIN;
process.env.WORKSPACE_RUNTIME_TOKEN = token;
python = spawn(process.env.WORKSPACE_PYTHON, [join(project, 'backend/desktop_runtime.py')], {
  cwd: join(project, 'backend'), env: process.env, stdio: ['pipe', 'pipe', 'inherit'],
});
python.on('exit', (code, signal) => {
  if (!stopping) {process.send?.({type: 'failed', message: `Application runtime exited (${signal || code}).`}); process.exit(1);}
});
const lines = createInterface({input: python.stdout});
try {
  const ready = await new Promise((resolve, reject) => {
    const failed = () => reject(Error('Application runtime exited before becoming ready.'));
    python.once('error', reject);
    python.once('exit', failed);
    lines.once('line', line => {
      try {resolve(JSON.parse(line));} catch {reject(Error('Invalid application runtime response.'));}
      python.removeListener('exit', failed);
    });
  });
  runtime = `http://127.0.0.1:${ready.port}`;
  process.env.WORKSPACE_RUNTIME_URL = runtime;
  const {MAX_ATTACHMENT_BYTES} = await import(pathToFileURL(join(project, 'web/src/lib/server/chat-storage.js')).href);
  process.env.BODY_SIZE_LIMIT = String(MAX_ATTACHMENT_BYTES + 65536);
  ({handler} = await import(pathToFileURL(join(project, 'web/build/handler.js')).href));
  closeTerminals = attachTerminals(server, {project, origin: process.env.WORKSPACE_WEB_ORIGIN, runtime, token});
  const connection = {pid: process.pid, url: `http://127.0.0.1:${server.address().port}`, browserUrl: process.env.WORKSPACE_WEB_ORIGIN, runtime, token, project};
  const connectionFile = join(process.env.WORKSPACE_DATA_DIRECTORY, 'runtime-connection.json');
  await writeFile(connectionFile + '.tmp', JSON.stringify(connection), {mode: 0o600});
  await rename(connectionFile + '.tmp', connectionFile);
  announced = true;
  process.send?.({type: 'ready', connection});
} catch (error) {
  python.kill('SIGTERM');
  server.close();
  process.send?.({type: 'failed', message: error.message});
  process.exitCode = 1;
}
async function shutdown(response) {
  if (stopping) throw Error('Shutdown is already in progress.');
  stopping = true;
  await globalThis[Symbol.for('application.bot.scheduler')]?.shutdown();
  await globalThis[Symbol.for('application.integration-author.stream.v1')]?.close();
  const registry = globalThis[Symbol.for('application.codex-chat.v2')];
  if (registry?.size) {
    const {closeWorkspaceAgents} = await import(pathToFileURL(join(project, 'web/src/lib/server/workspace-cleanup.js')).href);
    const sessions = await Promise.all([...registry.values()].map(entry => entry.catch(() => null)));
    for (const slug of new Set(sessions.filter(Boolean).map(session => session.slug))) await closeWorkspaceAgents(slug);
  }
  closeTerminals?.();
  if (python && python.exitCode === null && python.signalCode === null) {
    const exited = new Promise(resolve => python.once('exit', resolve));
    python.kill('SIGTERM');
    await exited;
  }
  const exit = () => {server.closeAllConnections(); server.close(); process.exit(0);};
  if (response) response.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({stopped: true}), exit);
  else exit();
}
function requestShutdown() {
  void shutdown().catch(error => {
    stopping = false;
    console.error('Runtime shutdown failed:', error.message);
  });
}
process.on('message', message => {if (message?.type === 'shutdown') requestShutdown();});
process.on('SIGTERM', requestShutdown);
process.on('SIGINT', requestShutdown);
