import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
export const terminalSessions = new Map();
export let terminalSelected = null;
const termEl = (id) => document.getElementById(id);
const terminalFontSize = () => 12 * (Number(document.documentElement.style.getPropertyValue('--terminal-scale') || document.documentElement.style.getPropertyValue('--panel-scale')) || 1);
function terminalStatus(text) {
  const el = termEl('terminal-status');
  if (el) {el.textContent = text;el.hidden = !text;}
}
function status(s, text) {
  s.state = text;
  if (terminalSelected === s.slug) terminalStatus(text);
}
export function bindTerminalPointer(term, box) {
  box.addEventListener(
    'contextmenu',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      term.focus();
    },
    true,
  );
}
function send(s, message) {
  if (s.socket?.readyState === WebSocket.OPEN)
    s.socket.send(JSON.stringify(message));
}
function renderTabs(s) {
  if (terminalSelected !== s.slug) return;
  const container = termEl('terminal-tabs');
  if (!container) return;
  container.replaceChildren();
  for (const [index, pane] of (s.panes || []).entries()) {
    const group = document.createElement('div');
    const selected = pane.pane_id === s.selectedPane;
    group.className = 'session-tab';
    group.classList.toggle('selected', selected);
    group.setAttribute('role', 'presentation');
    const label = `${pane.label} ${index + 1}`;
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(selected));
    button.className = 'session-tab-label';
    const title = document.createElement('span');
    title.textContent = label;
    button.append(title);
    button.title = label;
    button.onclick = () => send(s, {type: 'focus', id: pane.pane_id});
    group.append(button);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'session-tab-remove';
    close.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16m-10 4v6m4-6v6M9 7V4h6v3m-9 0 1 13h10l1-13"/></svg>';
    close.setAttribute('aria-label', 'Close ' + label);
    close.title = 'Close ' + label;
    close.onclick = () => send(s, {type: 'close', id: pane.pane_id});
    group.append(close);
    container.append(group);
  }
  if (s.slug === '@development') return;
  const create = document.createElement('button');
  create.type = 'button';
  create.className = 'session-tab-add';
  create.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  create.setAttribute('aria-label', 'New terminal');
  create.title = 'New terminal';
  create.onclick = () => send(s, {type: 'create'});
  container.append(create);
}
function fitTerminal(s) {
  if (!s || s.box.hidden || !s.active) return;
  try {
    s.fit.fit();
    const size = `${s.term.cols}x${s.term.rows}`;
    if (s.ready && s.sentSize !== size) {
      s.sentSize = size;
      send(s, { type: 'resize', cols: s.term.cols, rows: s.term.rows });
    }
  } catch {}
}
export function disconnect(s) {
  s.ready = false;
  s.term.options.disableStdin = true;
  clearTimeout(s.reconnectTimer);
  clearTimeout(s.inputTimer);
  clearInterval(s.heartbeat);
  s.inputTimer = null;
  s.pendingInput = '';
  s.unconfirmed = s.unconfirmed || s.inflight.size > 0;
  s.inflight.clear();
  const socket = s.socket;
  s.socket = null;
  socket?.close();
}
function connect(s) {
  if (!s.active || s.box.hidden || s.socket) return;
  status(s, 'Connecting…');
  s.term.options.disableStdin = true;
  const socket = new WebSocket(
    `${s.websocket || (location.protocol === 'https:' ? 'wss:' : 'ws:')+'//'+location.host+'/api/terminal/ws'}?slug=${encodeURIComponent(s.slug)}&cols=${s.term.cols}&rows=${s.term.rows}`,
  );
  s.socket = socket;
  s.lastResponse = Date.now();
  socket.onmessage = (event) => {
    if (s.socket !== socket || !s.active) return;
    s.lastResponse = Date.now();
    const data = JSON.parse(event.data);
    if (data.type === 'ready') {
      s.term.reset();
      s.ready = true;
      s.term.options.disableStdin = false;
      s.cwd = data.cwd;
      s.sentSize = `${s.term.cols}x${s.term.rows}`;
      status(
        s,
        s.unconfirmed ? 'Last input was not acknowledged: check before resending.' : '',
      );
      if (terminalSelected === s.slug) {
        termEl('terminal-path').textContent = s.cwd;
        if (sessionStorage.getItem('workspace.terminal-focus') === s.slug)
          s.term.focus();
      }
    } else if (data.type === 'output') {
      const bytes = Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0));
      s.term.write(bytes, () => {
        if (s.socket === socket) send(s, { type: 'ack' });
      });
    } else if (data.type === 'reset') {
      s.term.reset();
    } else if (data.type === 'panes') {
      s.panes = data.panes;
      s.selectedPane = data.selected;
      renderTabs(s);
    } else if (data.type === 'input-ack') {
      s.inflight.delete(data.sequence);
    } else if (data.type === 'exited') {
      s.ready = false;
      s.term.options.disableStdin = true;
      status(s, 'Process exited. Open a new terminal to start again.');
    } else if (data.type === 'error') {
      status(s, data.message);
    }
  };
  socket.onopen = () => {
    s.heartbeat = setInterval(() => {
      if (Date.now() - s.lastResponse > 15000) {
        socket.close();
        return;
      }
      send(s, { type: 'ping' });
    }, 5000);
  };
  socket.onclose = () => {
    if (s.socket !== socket) return;
    disconnect(s);
    status(s, 'Connection lost · reconnecting…');
    if (s.active && !s.box.hidden)
      s.reconnectTimer = setTimeout(() => connect(s), 1000);
  };
  socket.onerror = () => socket.close();
}
export async function showTerminal(slug, adapter) {
  terminalSelected = slug;
  for (const [key, s] of terminalSessions) {
    s.box.hidden = key !== slug;
    if (key !== slug) disconnect(s);
  }
  if (!slug) return;
  let s = terminalSessions.get(slug);
  if (s) {
    renderTabs(s);
    terminalStatus(s.state);
    termEl('terminal-path').textContent = s.cwd || '';
    fitTerminal(s);
    connect(s);
    return;
  }
  const websocket = (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/api/terminal/ws';
  const box = document.createElement('div');
  box.className = 'terminal-instance';
  termEl('terminal-sessions').append(box);
  const term = new Terminal({
    cursorBlink: true,
    fontSize: terminalFontSize(),
    fontFamily: '"SFMono-Regular", Menlo, monospace',
    scrollback: 8000,
    disableStdin: true,
    theme: {
      background: '#171923',
      foreground: '#d5d7e5',
      cursor: '#bba5ff',
      selectionBackground: '#514573',
      black: '#272936',
      red: '#ef8f9b',
      green: '#92cdb3',
      yellow: '#e4cc8c',
      blue: '#93b8f0',
      magenta: '#baa2ed',
      cyan: '#93cfda',
      white: '#e4e5ef',
    },
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(box);
  if (slug === '@development') {
    term.parser.registerCsiHandler({final: 'J'}, params => params.length === 1 && params[0] === 3);
  }
  bindTerminalPointer(term, box);
  s = {
    slug,
    websocket,
    adapter,
    box,
    term,
    fit,
    active: true,
    ready: false,
    state: 'Connecting…',
    pendingInput: '',
    inflight: new Map(),
    sequence: 0,
  };
  terminalSessions.set(slug, s);
  term.onData((data) => {
    if (!s.ready) return;
    s.pendingInput += data;
    if (s.inputTimer) return;
    s.inputTimer = setTimeout(() => {
      s.inputTimer = null;
      if (!s.ready) return;
      while (s.pendingInput) {
        const data = s.pendingInput.slice(0, 4096);
        s.pendingInput = s.pendingInput.slice(data.length);
        const sequence = ++s.sequence;
        s.inflight.set(sequence, true);
        send(s, { type: 'input', data, sequence });
      }
    }, 8);
  });
  fitTerminal(s);
  connect(s);
}
export function createTerminal() {
  const s = terminalSessions.get(terminalSelected);
  if (s) send(s, { type: 'create' });
}
export function clearTerminal() {
  terminalSessions.get(terminalSelected)?.term.clear();
}
export function reconnectTerminal() {
  const s = terminalSessions.get(terminalSelected);
  if (s) {
    s.active = false;
    disconnect(s);
    clearTimeout(s.inputTimer);
    s.term.dispose();
    s.box.remove();
    terminalSessions.delete(terminalSelected);
  }
  showTerminal(terminalSelected, s?.adapter).then(() =>
    terminalSessions.get(terminalSelected)?.term.focus(),
  );
}
export function initializeTerminal() {
  // Grab's fullscreen picker overlays even ignored DOM subtrees while active.
  // Leave selection mode when the pointer enters the terminal's bounds.
  function releasePicker(event) {
    const pane = termEl('terminal-pane');
    const grab = window.__REACT_GRAB__;
    if (!pane || !grab?.isActive()) return;
    const rect = pane.getBoundingClientRect();
    if (
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    )
      grab.deactivate();
  }
  // Configure Grab's activation predicate, not only its pointer overlay: holding
  // the copy shortcut while typing must never put the terminal in picker mode.
  const grab = window.__REACT_GRAB__;
  grab?.setOptions({
    activationKey: (event) => {
      const pane = termEl('terminal-pane');
      if (
        pane?.contains(event.target) ||
        pane?.contains(document.activeElement)
      )
        return false;
      return (
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c'
      );
    },
  });
  function focusTerminal(event) {
    if (termEl('terminal-pane')?.contains(event.target)) {
      window.__REACT_GRAB__?.deactivate();
      if (terminalSelected)
        sessionStorage.setItem('workspace.terminal-focus', terminalSelected);
    } else sessionStorage.removeItem('workspace.terminal-focus');
  }
  window.addEventListener('focusin', focusTerminal, true);
  window.addEventListener('pointermove', releasePicker, true);
  window.addEventListener('pointerdown', releasePicker, true);

  const observer = new ResizeObserver(() =>
    fitTerminal(terminalSessions.get(terminalSelected)),
  );
  observer.observe(termEl('terminal-sessions'));
  function scaleTerminal() {
    for (const s of terminalSessions.values()) s.term.options.fontSize = terminalFontSize();
    requestAnimationFrame(() => fitTerminal(terminalSessions.get(terminalSelected)));
  }
  window.addEventListener('workspace:scale', scaleTerminal);
  return () => {
    window.removeEventListener('focusin', focusTerminal, true);
    window.removeEventListener('pointermove', releasePicker, true);
    window.removeEventListener('pointerdown', releasePicker, true);
    observer.disconnect();
    window.removeEventListener('workspace:scale', scaleTerminal);
    for (const s of terminalSessions.values()) {
      s.active = false;
      disconnect(s);
      clearTimeout(s.inputTimer);
      s.term.dispose();
      s.box.remove();
    }
    terminalSessions.clear();
    terminalSelected = null;
  };
}
