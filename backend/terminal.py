"""Application-owned PTYs. Browser disconnects do not close shells."""
import argparse
import base64
import fcntl
import os
from pathlib import Path
import secrets
import shlex
import signal
import struct
import subprocess
import sys
import termios
import threading
from typing import Any, Dict, List

from brand import RESOURCE_PREFIX

LIMIT = 2 * 1024 * 1024
sessions: Dict[str, 'Session'] = {}
selected: Dict[str, str] = {}
lock = threading.RLock()


def workspace(slug: str) -> Path:
    if slug == '@development':
        if os.environ.get('WORKSPACE_DEVELOPMENT') != '1':
            raise ValueError('The development terminal is only available in NuZ Dev.')
        from brand import PROJECT
        return PROJECT.resolve()
    from stack_contract import load_stack, adapter_for
    stack = load_stack(slug)
    directory = adapter_for(stack).workspace_directory(stack)
    if not directory.is_dir():
        raise ValueError('Worktree is not ready yet.')
    return directory


class Session:
    def __init__(self, slug: str, cwd: Path, title: str = 'Shell') -> None:
        self.id = secrets.token_urlsafe(32)
        self.slug = slug
        self.cwd = str(cwd)
        self.title = title
        command = [sys.executable, str(Path(__file__).resolve()), '--shell', str(cwd)]
        if slug == '@development':
            from harness_settings import development_terminal_command
            name, agent_argv = development_terminal_command()
            self.title = name + ' · NuZ'
            command += ['--agent', *agent_argv]
        self.command_sent = False
        self.data = bytearray()
        self.offset = 0
        self.condition = threading.Condition()
        self.closed = False
        self.dismissed = False
        self.master, slave = os.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
        env = os.environ.copy()
        env.update(TERM='xterm-256color', COLORTERM='truecolor', WORKSPACE_NAME=slug)
        for key in ('NO_COLOR', 'CLICOLOR', 'VIRTUAL_ENV', 'PYTHONPATH'):
            env.pop(key, None)
        try:
            self.process = subprocess.Popen(
                command,
                stdin=slave, stdout=slave, stderr=slave, start_new_session=True,
                cwd=cwd, env=env)
        except Exception:
            os.close(self.master)
            raise
        finally:
            os.close(slave)
        threading.Thread(target=self.reader, daemon=True).start()

    def public(self) -> Dict[str, Any]:
        return {'pane_id': self.id, 'tab_id': self.id, 'workspace_id': self.slug,
                'cwd': self.cwd, 'label': self.title, 'closed': self.closed}

    def reader(self) -> None:
        try:
            while True:
                chunk = os.read(self.master, 65536)
                if not chunk:
                    break
                with self.condition:
                    self.data.extend(chunk)
                    extra = len(self.data) - LIMIT
                    if extra > 0:
                        del self.data[:extra]
                        self.offset += extra
                    self.condition.notify_all()
        except OSError:
            pass
        finally:
            with self.condition:
                self.closed = True
                self.condition.notify_all()
            self.process.wait()
            try:
                os.close(self.master)
            except OSError:
                pass

    def read(self, cursor: int) -> Dict[str, Any]:
        with self.condition:
            end = self.offset + len(self.data)
            if cursor >= end:
                self.condition.wait(timeout=0.2)
                end = self.offset + len(self.data)
            start = max(self.offset, min(cursor, end))
            return {'data': base64.b64encode(self.data[start-self.offset:]).decode(),
                    'cursor': end, 'truncated': cursor < self.offset, 'closed': self.closed}

    def input(self, data: str) -> None:
        if self.closed:
            raise ValueError('This shell has exited. Open a new terminal.')
        raw = data.encode()
        if len(raw) > 65536:
            raise ValueError('Terminal input is too large.')
        view = memoryview(raw)
        while view:
            view = view[os.write(self.master, view):]

    def resize(self, cols: int, rows: int) -> None:
        if not self.closed:
            fcntl.ioctl(self.master, termios.TIOCSWINSZ,
                        struct.pack('HHHH', max(2, min(200, rows)), max(10, min(500, cols)), 0, 0))

    def close(self) -> None:
        if self.closed or self.process.poll() is not None:
            return
        try:
            foreground = os.tcgetpgrp(self.master)
            if foreground > 1 and foreground != self.process.pid and os.getsid(foreground) == self.process.pid:
                os.killpg(foreground, signal.SIGHUP)
            os.killpg(self.process.pid, signal.SIGHUP)
        except ProcessLookupError:
            pass


def panes(slug: str) -> List[Dict[str, Any]]:
    return [session.public() for session in sessions.values() if session.slug == slug and not session.dismissed]


def open_session(slug: str, title: str = 'Shell') -> Session:
    for identifier in [key for key, existing in sessions.items() if existing.closed and existing.dismissed]:
        del sessions[identifier]
    session = Session(slug, workspace(slug), title)
    sessions[session.id] = session
    selected[slug] = session.id
    return session


def control(name: str, arguments: List[str]) -> Dict[str, Any]:
    prefix = RESOURCE_PREFIX + '-'
    slug = name[len(prefix):] if name.startswith(prefix) else name
    workspace(slug)
    if len(arguments) < 2:
        raise ValueError('A terminal operation is required.')
    kind, operation, *args = arguments
    with lock:
        if kind == 'pane' and operation == 'list':
            if not panes(slug):
                open_session(slug)
            return {'panes': panes(slug)}
        if kind == 'workspace' and operation == 'list':
            return {'workspaces': [{'workspace_id': slug}]}
        if kind == 'tab' and operation == 'create':
            parser = argparse.ArgumentParser(add_help=False)
            parser.add_argument('--workspace', required=True)
            parser.add_argument('--cwd', required=True)
            parser.add_argument('--label', default='Shell')
            parser.add_argument('--focus', action='store_true')
            options = parser.parse_args(args)
            if options.workspace != slug or Path(options.cwd).resolve() != workspace(slug):
                raise ValueError('Terminal does not belong to this workspace.')
            previous = selected.get(slug)
            session = open_session(slug, options.label)
            if not options.focus and previous:
                selected[slug] = previous
            return {'root_pane': session.public()}
        session = sessions.get(args[0] if args else '')
        if session is None or session.slug != slug or session.closed:
            raise ValueError('Terminal is no longer available.')
        if kind == 'tab' and operation == 'focus':
            selected[slug] = session.id
        elif kind in ('tab', 'pane') and operation == 'close':
            session.close()
            session.dismissed = True
        elif kind == 'pane' and operation == 'run' and len(args) == 2:
            if session.command_sent:
                raise ValueError('A command was already sent to this terminal.')
            session.command_sent = True
            session.input(args[1] + '\n')
        else:
            raise ValueError('Unsupported terminal operation.')
        return {}


def action(payload: Dict[str, Any]) -> Dict[str, Any]:
    operation = payload.get('action')
    if operation == 'control':
        return control(payload['name'], payload['arguments'])
    with lock:
        if operation == 'close-workspace':
            slug = payload['slug']
            from stack_contract import load_stack
            directory = Path(load_stack(slug)['worktree']).resolve()
            owned = [session for session in sessions.values() if session.slug == slug]
            if any(Path(session.cwd).resolve() != directory for session in owned):
                raise ValueError('Terminal workspace ownership changed.')
            for session in owned:
                session.close()
            selected.pop(slug, None)
            return {'ok': True}
        if operation == 'open':
            slug = payload['slug']
            workspace(slug)
            session = sessions.get(selected.get(slug))
            if session is None or session.dismissed:
                session = next((s for s in sessions.values() if s.slug == slug and not s.dismissed), None)
                session = session or open_session(slug)
                selected[slug] = session.id
            return {'id': session.id, 'cwd': session.cwd, 'panes': panes(slug), 'selected': session.id}
        if operation == 'create':
            session = open_session(payload['slug'])
            return {'id': session.id}
        session = sessions.get(payload.get('id'))
        if session is None:
            raise ValueError('Terminal is no longer available.')
        if operation == 'focus':
            selected[session.slug] = session.id
        elif operation == 'input':
            session.input(payload['data'])
        elif operation == 'resize':
            session.resize(int(payload['cols']), int(payload['rows']))
        elif operation == 'close':
            session.close()
            session.dismissed = True
        else:
            raise ValueError('Unsupported terminal operation.')
        return {'ok': True}


def read(session_id: str, cursor: int) -> Dict[str, Any]:
    with lock:
        session = sessions.get(session_id)
    if session is None:
        raise ValueError('Terminal is no longer available.')
    return session.read(max(0, int(cursor)))


def close_all() -> None:
    with lock:
        for session in sessions.values():
            session.close()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--shell', type=Path, required=True)
    parser.add_argument('--agent', nargs=argparse.REMAINDER)
    args = parser.parse_args()
    fcntl.ioctl(0, termios.TIOCSCTTY, 0)
    os.chdir(args.shell)
    from config import shell_argv
    command = args.agent if args.agent else shell_argv()
    os.execvp(command[0], command)


if __name__ == '__main__':
    main()
