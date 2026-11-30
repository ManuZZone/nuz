import {createRequire} from 'node:module';
import {join} from 'node:path';

export function attachTerminals(server, {project, origin, runtime, token}) {
  const {WebSocketServer} = createRequire(join(project, 'web', 'package.json'))('ws');
  const gateway = new WebSocketServer({noServer: true, maxPayload: 65536});
  const headers = {'Content-Type': 'application/json', Authorization: `Bearer ${token}`};
  async function action(payload, signal) {
    const response = await fetch(runtime + '/api/terminal', {
      method: 'POST', headers, body: JSON.stringify(payload), signal,
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Terminal operation failed.');
    return result;
  }
  server.on('upgrade', (request, socket, head) => {
    if (request.headers['sec-websocket-protocol'] === 'vite-hmr') return;
    const url = new URL(request.url, origin);
    if (url.pathname !== '/api/terminal/ws'
      || request.headers.origin !== origin || request.headers.host !== new URL(origin).host
      || !(/^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/.test(url.searchParams.get('slug') || '')
        || url.searchParams.get('slug') === '@development')) {
      socket.destroy();
      return;
    }
    gateway.handleUpgrade(request, socket, head, ws => gateway.emit('connection', ws, url));
  });
  gateway.on('connection', (ws, url) => {
    const abort = new AbortController();
    const state = {
      slug: url.searchParams.get('slug'), id: null, cursor: 0,
      cols: Math.max(10, Math.min(500, Number(url.searchParams.get('cols')) || 80)),
      rows: Math.max(2, Math.min(200, Number(url.searchParams.get('rows')) || 24)),
      awaiting: null, queue: Promise.resolve(), tabs: '', panes: [], pendingBytes: 0, closed: false,
    };
    const send = value => {if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(value));};
    const fail = error => {send({type: 'error', message: error.message}); ws.close(1011, 'Terminal operation failed');};
    const resize = () => action({action: 'resize', id: state.id, cols: state.cols, rows: state.rows}, abort.signal);
    ws.on('error', () => {});
    ws.on('close', () => {abort.abort(); state.awaiting?.();});
    ws.on('message', raw => {
      let message;
      try {message = JSON.parse(String(raw));} catch {ws.close(1008, 'Invalid JSON'); return;}
      if (message.type === 'ack') {state.awaiting?.(); state.awaiting = null; return;}
      if (message.type === 'ping') {send({type: 'pong'}); return;}
      if (!state.id) {ws.close(1008, 'Terminal is not ready'); return;}
      let payload;
      if (message.type === 'input' && typeof message.data === 'string') {
        const bytes = Buffer.byteLength(message.data);
        state.pendingBytes += bytes;
        if (state.pendingBytes > 131072) {ws.close(1008, 'Input buffer full'); return;}
        payload = {action: 'input', id: state.id, data: message.data};
        state.queue = state.queue.then(async () => {
          await action(payload, abort.signal);
          state.pendingBytes -= bytes;
          send({type: 'input-ack', sequence: message.sequence});
        }).catch(fail);
        return;
      }
      if (message.type === 'resize' && Number.isInteger(message.cols) && Number.isInteger(message.rows)) {
        state.cols = Math.max(10, Math.min(500, message.cols));
        state.rows = Math.max(2, Math.min(200, message.rows));
        state.queue = state.queue.then(resize).catch(fail);
        return;
      }
      if (message.type === 'create') payload = {action: 'create', slug: state.slug};
      else if (['focus', 'close'].includes(message.type) && state.panes.some(p => p.pane_id === message.id))
        payload = {action: message.type, id: message.id};
      else {ws.close(1008, 'Invalid message'); return;}
      state.queue = state.queue.then(() => action(payload, abort.signal)).catch(fail);
    });
    void (async () => {
      while (!abort.signal.aborted) {
        const current = await action({action: 'open', slug: state.slug}, abort.signal);
        if (current.id !== state.id) {
          state.id = current.id;
          state.cursor = 0;
          state.closed = false;
          send({type: 'ready', cwd: current.cwd, session: current.id});
          await resize();
        }
        const tabs = JSON.stringify({panes: current.panes, selected: current.id});
        if (tabs !== state.tabs) {
          state.tabs = tabs;
          state.panes = current.panes;
          send({type: 'panes', panes: current.panes, selected: current.id});
        }
        const response = await fetch(runtime + '/api/terminal/output?cursor=' + state.cursor, {
          headers: {...headers, 'X-Terminal-Id': state.id}, signal: abort.signal,
        });
        const output = await response.json();
        if (!response.ok) throw Error(output.error || 'Terminal output unavailable.');
        state.cursor = output.cursor;
        if (output.truncated) send({type: 'reset'});
        const bytes = Buffer.from(output.data, 'base64');
        for (let offset = 0; offset < bytes.length && !abort.signal.aborted; offset += 32768) {
          const rendered = new Promise(resolve => {state.awaiting = resolve;});
          send({type: 'output', data: bytes.subarray(offset, offset + 32768).toString('base64')});
          await rendered;
        }
        if (output.closed && !state.closed) {
          state.closed = true;
          send({type: 'exited'});
        }
      }
    })().catch(error => {if (!abort.signal.aborted) fail(error);});
  });
  return () => {for (const client of gateway.clients) client.close(); gateway.close();};
}
