"""Private API process owned by the desktop application."""
import json
import logging
import os
import select
import signal
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict
from urllib.parse import parse_qs, urlsplit

from adapter_registry import default_adapter, get_adapter
from common import ROOT
from terminal import action as terminal_action, read as terminal_read, close_all

background_adapters = set()
background_lock = threading.Lock()


def configured_adapters() -> dict:
    adapter = get_adapter(default_adapter())
    return {adapter.id: adapter}


def activate_adapter(adapter: Any) -> None:
    with background_lock:
        if adapter.id not in background_adapters:
            adapter.start_background()
            background_adapters.add(adapter.id)


def snapshot() -> Dict[str, Any]:
    result: Dict[str, Any] = {'environments': [], 'cleanups': [], 'updated_at': time.time()}
    for adapter in configured_adapters().values():
        state = adapter.dashboard_snapshot()
        result['environments'].extend({**row, 'adapter': adapter.id} for row in state['environments'])
        result['cleanups'].extend(state.get('cleanups', []))
    return result


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return

    def authorized(self) -> bool:
        return self.headers.get('Authorization') == 'Bearer ' + os.environ['WORKSPACE_RUNTIME_TOKEN']

    def reply(self, status: int, value: Dict[str, Any]) -> None:
        body = json.dumps(value).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def workspace_request_cancelled(self) -> bool:
        # The body has already been consumed. Peek for EOF without consuming any data.
        poller = select.poll()
        poller.register(self.connection, select.POLLIN)
        if not poller.poll(0):
            return False
        try:
            return not self.connection.recv(1, socket.MSG_PEEK)
        except ConnectionError:
            return True

    def do_GET(self) -> None:
        if not self.authorized():
            self.reply(403, {'error': 'Private application endpoint.'})
            return
        try:
            parsed = urlsplit(self.path)
            if parsed.path == '/health':
                self.reply(200, {'service': 'desktop-runtime'})
            elif parsed.path == '/api/environments':
                from workspace_monitor import summary
                result = snapshot()
                for row in result['environments']:
                    row['workspace_health'] = summary(row['slug'])
                self.reply(200, result)
            elif parsed.path == '/api/workspace-health':
                from workspace_monitor import detail
                slug = parse_qs(parsed.query).get('slug', [''])[0]
                self.reply(200, detail(slug))
            elif parsed.path == '/api/infrastructure':
                from shared_infrastructure import snapshot as infrastructure_snapshot
                self.reply(200, infrastructure_snapshot())
            elif parsed.path == '/api/infrastructure/secrets':
                from infrastructure_secrets import snapshot as secrets_snapshot
                self.reply(200, secrets_snapshot())
            elif parsed.path == '/api/terminal/output':
                cursor = int(parse_qs(parsed.query).get('cursor', ['0'])[0])
                self.reply(200, terminal_read(self.headers.get('X-Terminal-Id', ''), cursor))
            else:
                self.reply(404, {'error': 'Unknown endpoint.'})
        except (ValueError, KeyError, OSError) as error:
            self.reply(400, {'error': str(error)})

    def do_POST(self) -> None:
        scoped_workspace = self.path == '/api/workspace-tools'
        if not scoped_workspace and not self.authorized():
            self.reply(403, {'error': 'Private application endpoint.'})
            return
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if self.headers.get('Content-Type') != 'application/json' or not 0 < size <= 60000:
                raise ValueError('Invalid request body.')
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                raise ValueError('A JSON object is required.')
            if scoped_workspace:
                from workspace_api import action as workspace_action
                authorization = self.headers.get('Authorization', '')
                if not authorization.startswith('Bearer '):
                    raise ValueError('Workspace capability required.')
                result = workspace_action(payload, self.headers.get('X-Workspace', ''), authorization[7:],
                                          cancelled=self.workspace_request_cancelled)
            elif self.path == '/api/infrastructure':
                from shared_infrastructure import control as infrastructure_control
                result = infrastructure_control(payload)
            elif self.path == '/api/infrastructure/secrets':
                from infrastructure_secrets import action as secrets_action
                result = secrets_action(payload)
            elif self.path == '/api/terminal':
                result = terminal_action(payload)
            else:
                from stack_settings import freeze
                identifier = payload.get('adapter')
                if payload.get('stack'):
                    identifier = freeze(payload['stack'])['definition']['adapter']
                elif not identifier and payload.get('slug') and payload.get('action') != 'create':
                    from stack_contract import load_stack, adapter_for
                    identifier = adapter_for(load_stack(payload['slug'])).id
                elif not identifier:
                    identifier = default_adapter()
                adapter = get_adapter(identifier)
                activate_adapter(adapter)
                result = adapter.workspace_action(payload) if self.path == '/api/workspaces/action' else adapter.api_action(self.path, payload)
            self.reply(200, result)
        except (ValueError, TypeError, KeyError, OSError) as error:
            self.reply(400, {'error': str(error)})
        except Exception:
            logging.exception('Runtime operation failed')
            self.reply(500, {'error': 'Operation failed. Inspect the application log.'})


def main() -> None:
    ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    logging.basicConfig(level=logging.INFO, stream=sys.stderr)
    from shared_infrastructure import bootstrap
    threading.Thread(target=bootstrap, daemon=True).start()
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    server.daemon_threads = True
    monitor_stop = threading.Event()
    os.environ['WORKSPACE_RUNTIME_URL'] = 'http://127.0.0.1:' + str(server.server_port)
    def stop(signum: int, frame: Any) -> None:
        monitor_stop.set()
        close_all()
        threading.Thread(target=server.shutdown, daemon=True).start()
    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)
    def owner_closed() -> None:
        while os.read(0, 4096):
            pass
        os.kill(os.getpid(), signal.SIGTERM)
    threading.Thread(target=owner_closed, daemon=True).start()
    readiness = logging.getLogger('readiness')
    readiness.propagate = False
    readiness.addHandler(logging.StreamHandler(sys.stdout))
    for adapter in configured_adapters().values():
        activate_adapter(adapter)
    from workspace_monitor import run as monitor_workspaces
    threading.Thread(target=monitor_workspaces, args=(snapshot, monitor_stop), daemon=True).start()
    readiness.warning(json.dumps({'port': server.server_port}))
    try:
        server.serve_forever()
    finally:
        monitor_stop.set()
        server.server_close()
        close_all()


if __name__ == '__main__':
    main()
