"""Read-only workspace observations owned by the desktop runtime."""
from datetime import datetime, timezone
from http.client import HTTPConnection, HTTPException
import json
import logging
import os
from pathlib import Path
import re
import socket
from tempfile import NamedTemporaryFile
from threading import Event
import time
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import urlsplit

from common import ROOT, load
from proxy_health import WORKSPACE_ROUTES
from shared_infrastructure import directory as infrastructure_directory

INTERVAL = 300
History = Dict[str, Any]
Check = Dict[str, str]
summaries: Dict[str, History] = {}


def summary(slug: str) -> Optional[History]:
    return summaries.get(slug)


def history_path(slug: str) -> Path:
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,80}', slug):
        raise ValueError('Invalid workspace.')
    folder = ROOT / 'stacks' / slug
    if folder.is_symlink() or not (folder / 'state.json').is_file():
        raise ValueError('Workspace does not exist.')
    return folder / 'workspace-health.json'


def detail(slug: str) -> History:
    path = history_path(slug)
    return load(path) if path.is_file() else {'latest': None, 'incident': None, 'history': []}


def check(label: str, ok: bool, passed: str, failed: str) -> Check:
    return {'label': label, 'state': 'ok' if ok else 'warning', 'message': passed if ok else failed}


def read_preview(url: str) -> Optional[int]:
    target = urlsplit(url)
    host = target.hostname or ''
    if target.scheme != 'http' or not (host == '127.0.0.1' or host.endswith('.localhost')) or target.username or target.password:
        return None
    connection = HTTPConnection('127.0.0.1', target.port or 80, timeout=3)
    try:
        # Connect only to loopback, preserve the virtual host and never follow redirects.
        connection.request('GET', target.path or '/', headers={'Host': target.netloc})
        return connection.getresponse().status
    except (OSError, HTTPException):
        return None
    finally:
        connection.close()


def listener(port: int) -> bool:
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=1):
            return True
    except OSError:
        return False


def workspace_checks(row: Dict[str, Any], state: Dict[str, Any], folder: Path,
                     shared: Path, ports: Dict[str, bool]) -> List[Check]:
    checks = [check('Integration readiness', row['ready'], 'The adapter reports ready.', 'The adapter has not reported readiness for the current runtime.')]
    stopped = [service['id'] for service in row.get('services', []) if service['status'] != 'running']
    checks.append(check('Workspace services', not stopped, 'Configured services are running.', 'Not running: ' + ', '.join(stopped)))
    allocation = folder / 'infrastructure-resources.json'
    if allocation.is_file():
        resource = load(allocation)
        if resource.get('workspace') != str(folder):
            checks.append(check('Infrastructure allocation', False, '', 'The allocation record does not belong to this workspace.'))
        for key, label, used in [('postgres', 'PostgreSQL', resource.get('databases')), ('redis', 'Redis', resource.get('redis'))]:
            if not used:
                continue
            if key not in ports:
                settings = shared / 'infra/settings.json'
                port = load(settings).get('native', {}).get(key) if settings.is_file() else None
                ports[key] = type(port) is int and listener(port)
            checks.append(check(label, ports[key], 'Shared listener is reachable.', 'Shared listener is not reachable.'))
    routes = state.get('shared_routes', {}).get('urls', {})
    if routes:
        config = shared / 'proxy/nginx.conf'
        included = config.is_file() and WORKSPACE_ROUTES in config.read_text()
        checks.append(check('Nginx', included, 'Shared configuration includes workspace routes.', 'Shared nginx.conf is missing the include for workspace routes.'))
    else:
        included = True
    if included and row.get('running'):
        for view in row.get('views', []):
            if not view.get('url'):
                continue
            code = read_preview(view['url'])
            reached = code is not None and (200 <= code < 400 or code in (401, 403))
            label = 'Preview · ' + view['label']
            checks.append(check(label, reached, f'Route responded with HTTP {code}.', 'Route did not respond.' if code is None else f'Route returned HTTP {code}.'))
    status = row.get('custom_status')
    if status:
        checks.append(check('Integration collector', not status['stale'], 'Status is current.', 'Integration status is stale or unavailable.'))
        for item in status.get('items', []):
            expired = item.get('expires_at', float('inf')) <= time.time()
            if expired or item['state'] != 'ok':
                checks.append(check(item['label'], False, '', 'Reported lease or credentials have expired.' if expired else f'Collector reports {item["state"]}.'))
    return checks


def record(slug: str, state: str, checks: List[Check], operator: bool) -> None:
    path = history_path(slug)
    previous = detail(slug)
    latest = {'at': datetime.now(timezone.utc).isoformat(), 'state': state, 'checks': checks}
    warnings = [item for item in checks if item['state'] == 'warning']
    incident = previous['incident']
    if not warnings:
        incident = None
    elif not incident or incident['warnings'] != warnings:
        incident = {'id': latest['at'], 'warnings': warnings}
    status = {'latest': latest, 'incident': incident, 'operator': operator}
    # Do not recreate a workspace directory if it was removed during this observation.
    with NamedTemporaryFile(mode='w', dir=path.parent, prefix='.workspace-health.', delete=False) as stream:
        temporary = Path(stream.name)
        try:
            json.dump({**status, 'history': [latest, *previous['history']][:288]}, stream)
            stream.flush()
            os.replace(temporary, path)
        finally:
            temporary.unlink(missing_ok=True)
    summaries[slug] = status


def scan(rows: List[Dict[str, Any]]) -> None:
    shared = infrastructure_directory()
    ports: Dict[str, bool] = {}
    for slug in summaries.keys() - {row['slug'] for row in rows}:
        summaries.pop(slug, None)
    for row in rows:
        slug = row['slug']
        if (row.get('creation_message') and row.get('status') != 'failed') or row.get('start_pending') or row.get('cleaning'):
            continue
        try:
            path = history_path(slug).parent
            state = load(path / 'state.json')
            command_workspace = row['adapter'] == 'command'
            operator = command_workspace and bool(state.get('definition', {}).get('skill'))
            processes = path / 'processes.json'
            unclean_exit = command_workspace and not row.get('running') and processes.is_file() and load(processes).get('ready')
            if not row.get('running') and not unclean_exit and row.get('status') not in ('failed', 'degraded'):
                record(slug, 'paused', [], operator)
                continue
            checks = workspace_checks(row, state, path, shared, ports)
            record(slug, 'warning' if any(item['state'] == 'warning' for item in checks) else 'ok', checks, operator)
        except (OSError, ValueError, KeyError, TypeError):
            # A workspace may disappear or change while the dashboard snapshot is being read.
            logging.warning('Workspace health observation unavailable for %s.', slug)


def run(snapshot: Callable[[], Dict[str, Any]], stopped: Event) -> None:
    while not stopped.is_set():
        started = time.monotonic()
        try:
            scan(snapshot()['environments'])
        except (OSError, RuntimeError, ValueError, KeyError):
            logging.exception('Workspace health observation failed.')
        stopped.wait(max(0, INTERVAL - (time.monotonic() - started)))
