import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {attachTerminals} from './terminal-gateway.js';

export async function startDevUI(project, connection) {
  const web = join(project, 'web');
  process.chdir(web);
  const require = createRequire(join(web, 'package.json'));
  const {createServer} = await import(pathToFileURL(require.resolve('vite')).href);
  const {default: config} = await import(pathToFileURL(join(web, 'vite.config.js')).href);
  const upstream = new URL(connection.url);
  const routes = '^/(?:api|settings|__workspace)(?:/|$)';
  const isRuntimeRequest = request => new RegExp(routes).test(request.url);
  let server;
  const localOrigin = () => `http://development.workspace.localhost:${server.httpServer.address().port}`;
  function forwardHeaders(outgoing, request) {
    if (request.headers.host !== new URL(localOrigin()).host ||
        (request.headers.origin && request.headers.origin !== localOrigin()) ||
        request.headers['sec-fetch-site'] === 'cross-site') {
      outgoing.destroy();
      return;
    }
    outgoing.setHeader('host', upstream.host);
    outgoing.setHeader('origin', localOrigin());
    outgoing.setHeader('authorization', `Bearer ${connection.token}`);
  }
  server = await createServer({
    ...config,
    configFile: false,
    root: web,
    plugins: [...config.plugins, {
      name: 'desktop-runtime-origin',
      configureServer(vite) {
        vite.middlewares.use(async (request, response, next) => {
          if (isRuntimeRequest(request) &&
              (request.headers.host !== new URL(localOrigin()).host ||
               request.headers['sec-fetch-site'] === 'cross-site' ||
               (request.headers.origin && request.headers.origin !== localOrigin()) ||
               (!['GET', 'HEAD'].includes(request.method) && request.headers.origin !== localOrigin()))) {
            response.writeHead(403).end();
            return;
          }
          if (['GET', 'HEAD'].includes(request.method) && request.url.split('?', 1)[0] === '/__workspace/frame-navigation.js') {
            try {
              const data = await readFile(join(web, 'static/frame-navigation.js'));
              response.writeHead(200, {'Content-Type': 'application/javascript', 'X-Content-Type-Options': 'nosniff'});
              response.end(request.method === 'HEAD' ? undefined : data);
            } catch {response.writeHead(404).end();}
            return;
          }
          next();
        });
      },
    }],
    server: {
      ...config.server,
      host: '127.0.0.1',
      port: 18082,
      strictPort: true,
      allowedHosts: ['development.workspace.localhost'],
      hmr: {host: 'development.workspace.localhost', clientPort: 18082},
      cors: false,
      fs: {allow: [web, join(project, 'brand.json')]},
      proxy: {
        '^/api/(?!terminal/ws(?:[?]|$))': {
          target: connection.url,
          ws: true,
          configure(proxy) {
            proxy.on('proxyReq', forwardHeaders);
            proxy.on('proxyReqWs', (outgoing, request) => {
              if (request.headers.origin !== localOrigin()) {outgoing.destroy(); return;}
              forwardHeaders(outgoing, request);
            });
          },
        },
      },
    },
  });
  await server.listen();
  const {startBotScheduler}=await server.ssrLoadModule('/src/lib/server/bots.js');
  await startBotScheduler();
  const closeTerminals=attachTerminals(server.httpServer,{project,origin:localOrigin(),runtime:connection.url,token:connection.token});
  return {url: localOrigin(), close: async () => {closeTerminals();await server.close();}};
}
