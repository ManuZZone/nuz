"""NuZ-owned infrastructure capabilities, independent of application orchestration."""
import argparse
import asyncio
from contextlib import nullcontext
import fcntl
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
from typing import Any, Dict, List

from common import ROOT, load, save

SERVICES = (
    ('_infra', (('postgres', 'PostgreSQL'), ('redis', 'Redis'), ('mailpit', 'SMTP · Mailpit'))),
    ('_proxy', (('proxy', 'Nginx'),)),
)


def directory() -> Path:
    reference = ROOT / 'infrastructure.json'
    return Path(load(reference)['directory']).expanduser().resolve() if reference.exists() else ROOT.resolve()


def call(stack: Dict[str, Any], request: Dict[str, Any]) -> Dict[str, Any]:
    payload = {'workspace': stack['directory'], 'slug': stack['slug'], 'request': request}
    result = subprocess.run([sys.executable, str(Path(__file__).resolve())], input=json.dumps(payload),
                            capture_output=True, text=True,
                            env={**os.environ, 'WORKSPACE_DATA_DIRECTORY': str(directory())})
    if result.returncode:
        raise ValueError('NuZ infrastructure operation failed; shared resources were not replaced.')
    response = json.loads(result.stdout)
    if response.get('error'):
        raise ValueError(response['error'])
    return response


def snapshot() -> Dict[str, Any]:
    result = subprocess.run([sys.executable, str(Path(__file__).resolve()), 'status'], capture_output=True, text=True,
                            env={**os.environ, 'WORKSPACE_DATA_DIRECTORY': str(directory())})
    if result.returncode:
        raise ValueError('Shared infrastructure status is unavailable. Check Docker and refresh.')
    return json.loads(result.stdout)


def control(payload: Dict[str, Any]) -> Dict[str, Any]:
    result = subprocess.run([sys.executable, str(Path(__file__).resolve()), 'control'],
                            input=json.dumps(payload), capture_output=True, text=True,
                            env={**os.environ, 'WORKSPACE_DATA_DIRECTORY': str(directory())})
    if result.returncode:
        raise ValueError('Shared infrastructure operation is unavailable. Check Docker and refresh.')
    response = json.loads(result.stdout)
    if response.get('error'):
        raise ValueError(response['error'])
    return response


def control_service(payload: Dict[str, Any]) -> Dict[str, Any]:
    from brand import RESOURCE_PREFIX
    from common import run
    from docker_infrastructure import owned_containers

    operation, identifier = payload.get('action'), payload.get('containerId')
    if operation not in ('start', 'stop', 'restart'):
        raise ValueError('Unknown shared infrastructure action.')
    if not isinstance(identifier, str) or not re.fullmatch(r'[a-f0-9]{64}', identifier):
        raise ValueError('Select an existing shared container.')
    if operation != 'start' and payload.get('confirm') is not True:
        raise ValueError('Confirm the shared service interruption first.')

    with (ROOT / 'operation.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for slug, services in SERVICES:
            names = {service for service, _ in services}
            for item in owned_containers(slug):
                labels = item['Config']['Labels']
                if (item['Id'] != identifier or labels.get('com.docker.compose.service') not in names
                        or labels.get('com.docker.compose.project') != RESOURCE_PREFIX + '-' + slug[1:]):
                    continue
                allowed = ('created', 'exited') if operation == 'start' else ('running',)
                if item['State']['Status'] not in allowed:
                    raise ValueError('The container state changed. Refresh and try again.')
                routes = (ROOT / 'proxy/routes.lock').open('a') if slug == '_proxy' else nullcontext()
                with routes as route_lock:
                    if route_lock is not None:
                        fcntl.flock(route_lock, fcntl.LOCK_EX)
                    run(['docker', 'container', operation, item['Id']])
                return {'ok': True}
    raise ValueError('The container is no longer part of this installation’s shared infrastructure. Refresh and try again.')


def status() -> Dict[str, Any]:
    from brand import RESOURCE_PREFIX, INSTALLATION
    services = []
    for slug, names in SERVICES:
        result = subprocess.run(['docker', 'ps', '-aq', '--filter', f'label=io.{RESOURCE_PREFIX}.owner={INSTALLATION}',
                                 '--filter', f'label=io.{RESOURCE_PREFIX}.stack={slug}'], capture_output=True, text=True)
        if result.returncode:
            raise ValueError('Docker status is unavailable.')
        ids = result.stdout.split()
        containers = []
        if ids:
            result = subprocess.run(['docker', 'inspect', *ids], capture_output=True, text=True)
            if result.returncode:
                raise ValueError('Container status is unavailable.')
            containers = json.loads(result.stdout)
        for service, label in names:
            matches = [item for item in containers if item['Config']['Labels'].get('com.docker.compose.service') == service]
            for item in matches or [None]:
                state = item['State'] if item else {}
                ports = []
                for target, bindings in (item['NetworkSettings'].get('Ports') or {}).items() if item else []:
                    for binding in bindings or []:
                        ports.append({'host': binding['HostIp'], 'port': binding['HostPort'], 'target': target})
                services.append({'id': item['Id'] if item else slug + ':' + service, 'name': label,
                                 'container': item['Name'].lstrip('/') if item else None,
                                 'image': item['Config']['Image'] if item else None,
                                 'status': state.get('Status', 'not-created'),
                                 'health': state.get('Health', {}).get('Status'), 'ports': ports})
    workspaces = []
    for path in sorted((ROOT / 'infra/consumers').glob('*.json')):
        consumer = load(path)
        state_file = Path(consumer['directory']) / 'state.json'
        if state_file.exists():
            state = load(state_file)
            if state.get('directory') == consumer['directory'] and state.get('slug') == consumer['slug']:
                workspaces.append({'slug': consumer['slug'], 'directory': consumer['directory']})
    return {'services': services, 'workspaces': workspaces, 'directory': str(ROOT)}


def bootstrap() -> None:
    result = subprocess.run([sys.executable, str(Path(__file__).resolve()), 'ensure'], capture_output=True, text=True,
                            env={**os.environ, 'WORKSPACE_DATA_DIRECTORY': str(directory())})
    if result.returncode:
        logging.error('NuZ shared infrastructure could not start. Existing resources were retained; use the infrastructure capability for diagnostics.')


def ensure() -> Dict[str, Any]:
    from docker_infrastructure import assert_project, owned_containers
    from brand import RESOURCE_PREFIX
    settings_file = ROOT / 'infra/settings.json'
    containers = owned_containers('_infra')
    assert_project(RESOURCE_PREFIX + '-infra', '_infra')
    services = {item['Config']['Labels'].get('com.docker.compose.service'): item for item in containers}
    if containers and not settings_file.exists():
        raise ValueError('Shared infrastructure settings are missing; refusing to replace existing credentials.')
    if not settings_file.exists() or not (ROOT / 'infra/compose.json').exists():
        from docker_infrastructure import ensure_infra
        ensure_infra()
    elif not all(services.get(name, {}).get('State', {}).get('Running') for name in ('postgres', 'redis', 'mailpit')):
        from common import compose
        compose(ROOT / 'infra/compose.json', 'up', '-d', '--wait', '--wait-timeout', '120')
    cfg = load(settings_file)
    proxy = ROOT / 'proxy'
    if not (proxy / 'compose.json').exists():
        from docker_infrastructure import labels
        from common import compose
        proxy.mkdir(mode=0o700, exist_ok=True)
        (proxy / 'workspaces').mkdir(mode=0o700, exist_ok=True)
        (proxy / 'nginx.conf').write_text('events {}\nhttp { resolver 127.0.0.11 valid=5s ipv6=off; map $http_upgrade $connection_upgrade { default upgrade; \"\" \"\"; } server { listen 80 default_server; return 404; } include /etc/nginx/workspaces/*.conf; }\n')
        save(proxy / 'compose.json', {'name': RESOURCE_PREFIX + '-proxy', 'services': {'proxy': {
            'image': 'nginx:1.29.5-alpine3.23', 'labels': labels('_proxy'),
            'ports': [f'127.0.0.1:{cfg["native"]["proxy"]}:80'],
            'volumes': [str(proxy) + ':/etc/nginx:ro'], 'restart': 'no'}}})
        assert_project(RESOURCE_PREFIX + '-proxy', '_proxy')
        compose(proxy / 'compose.json', 'up', '-d')
    elif not all(item['State']['Running'] for item in owned_containers('_proxy')) or not owned_containers('_proxy'):
        from common import compose
        assert_project(RESOURCE_PREFIX + '-proxy', '_proxy')
        compose(proxy / 'compose.json', 'up', '-d')
    from proxy_health import configure
    with (proxy / 'routes.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        assert_project(RESOURCE_PREFIX + '-proxy', '_proxy')
        if configure(proxy):
            from common import compose
            compose(proxy / 'compose.json', 'up', '-d', '--wait', '--no-deps', 'proxy')
            compose(proxy / 'compose.json', 'exec', '-T', 'proxy', 'nginx', '-s', 'reload')
    return cfg


def owner_file(workspace: Path) -> Path:
    key = hashlib.sha256(str(workspace).encode()).hexdigest()
    return ROOT / 'infra/allocations' / (key + '.json')


def allocation(workspace: Path) -> Dict[str, Any]:
    path = owner_file(workspace)
    record = load(path) if path.exists() else {'workspace': str(workspace), 'databases': {}, 'redis': {}}
    if record['workspace'] != str(workspace):
        raise ValueError('Infrastructure allocation ownership changed.')
    return record


def persist(workspace: Path, record: Dict[str, Any]) -> None:
    save(owner_file(workspace), record)
    save(workspace / 'infrastructure-resources.json', record)


def database(workspace: Path, identifier: str, extensions: List[str]) -> None:
    from docker_infrastructure import pg
    from brand import INSTALLATION
    record = allocation(workspace)
    key = hashlib.sha256(str(workspace).encode()).hexdigest()[:12]
    entry = record['databases'].get(identifier)
    if entry is None:
        entry = {'name': 'nuz_' + key + '_' + identifier, 'password': secrets.token_hex(24),
                 'marker': INSTALLATION + ':' + str(workspace) + ':' + identifier}
        record['databases'][identifier] = entry
        persist(workspace, record)
    name, marker = entry['name'], entry['marker']
    if not re.fullmatch(r'[a-z0-9_]+', name):
        raise ValueError('Invalid allocated PostgreSQL name.')
    quoted_marker = marker.replace("'", "''")
    for catalog, column, kind in [('pg_roles', 'rolname', 'role'), ('pg_database', 'datname', 'database')]:
        exists = pg(f"SELECT 1 FROM {catalog} WHERE {column}='{name}'")
        if exists:
            owner_catalog = 'pg_authid' if kind == 'role' else catalog
            actual = pg(f"SELECT shobj_description(oid,'{owner_catalog}') FROM {catalog} WHERE {column}='{name}'")
            if actual != marker:
                raise ValueError('Existing PostgreSQL ' + kind + ' belongs to another owner.')
        elif kind == 'role':
            password = entry['password'].replace("'", "''")
            pg(f"BEGIN; CREATE ROLE {name} LOGIN PASSWORD '{password}'; COMMENT ON ROLE {name} IS '{quoted_marker}'; COMMIT;")
        else:
            pg(f'CREATE DATABASE {name} OWNER {name}')
            pg(f"COMMENT ON DATABASE {name} IS '{quoted_marker}'")
    if pg(f"SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname='{name}'") != name:
        raise ValueError('Allocated database role ownership changed.')
    pg(f'REVOKE ALL ON DATABASE {name} FROM PUBLIC')
    for extension in extensions:
        if not isinstance(extension, str) or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_-]*', extension):
            raise ValueError('Invalid PostgreSQL extension.')
        pg('CREATE EXTENSION IF NOT EXISTS "' + extension + '"', name)


async def redis_allocation(workspace: Path, identifier: str, cfg: Dict[str, Any]) -> None:
    from redis import command
    record = allocation(workspace)
    reader, writer = await asyncio.open_connection('127.0.0.1', cfg['native']['redis'])
    try:
        await command(reader, writer, 'AUTH', cfg['native']['redis_password'])
        entry = record['redis'].get(identifier)
        if entry is None:
            key = hashlib.sha256(str(workspace).encode()).hexdigest()[:12]
            username = 'nuz_' + key + '_' + identifier
            if await command(reader, writer, 'ACL', 'GETUSER', username) is not None:
                raise ValueError('Redis user already exists without an owned allocation.')
            used = {0}
            for path in (ROOT / 'stacks').glob('*/state.json'):
                used.update(load(path).get('redis_databases', {}).values())
            for path in (ROOT / 'infra/allocations').glob('*.json'):
                used.update(item['database'] for item in load(path)['redis'].values())
            info = (await command(reader, writer, 'INFO', 'keyspace')).decode()
            used.update(int(value) for value in re.findall(r'^db(\d+):', info, re.M))
            clients = (await command(reader, writer, 'CLIENT', 'LIST')).decode()
            used.update(int(value) for value in re.findall(r'\bdb=(\d+)', clients))
            for slot in range(1, 256):
                if slot not in used and await command(reader, writer, 'SET', 'nuz:redis-allocation:' + str(slot), str(workspace) + ':' + identifier, 'NX') is not None:
                    break
            else:
                raise ValueError('Shared Redis has no available private database.')
            entry = {'database': slot, 'username': username, 'password': secrets.token_hex(24),
                     'prefix': 'nuz:' + key + ':' + identifier + ':', 'owner': str(workspace)}
            record['redis'][identifier] = entry
            persist(workspace, record)
        if entry['owner'] != str(workspace):
            raise ValueError('Redis allocation belongs to another workspace.')
        existing = await command(reader, writer, 'ACL', 'GETUSER', entry['username'])
        if existing is not None:
            values = dict(zip(existing[::2], existing[1::2]))
            expected = hashlib.sha256(entry['password'].encode()).hexdigest().encode()
            if expected not in values.get(b'passwords', []):
                raise ValueError('Redis credentials changed; coordinated recovery is required.')
        credentials = [] if existing is not None else ['reset', '>' + entry['password']]
        await command(reader, writer, 'ACL', 'SETUSER', entry['username'], *credentials, 'on',
                      '~*', '&' + entry['prefix'] + '*', '+@read', '+@write', '+@transaction', '+@scripting', '+@pubsub',
                      '+ping', '+echo', '+auth', '+quit', '+client|setname', '+client|getname', '+client|setinfo',
                      '-select', '-flushall', '-flushdb', '-swapdb', '-move', '-copy', '-migrate',
                      '-restore', '-restore-asking', '-sort', '-sort_ro', '-pubsub')
    finally:
        writer.close()
        await writer.wait_closed()


def gateway(workspace: Path, identifier: str, port: int) -> None:
    from redis import serve
    cfg = load(ROOT / 'infra/settings.json')['native']
    entry = allocation(workspace)['redis'][identifier]
    asyncio.run(serve([{'port': port, 'upstream_port': cfg['redis'], 'admin_password': cfg['redis_password'],
                        'database': entry['database'], 'username': entry['username'],
                        'password': entry['password'], 'prefix': entry['prefix']}]))


def action(payload: Dict[str, Any]) -> Dict[str, Any]:
    workspace = Path(payload['workspace']).resolve()
    state = load(workspace / 'state.json')
    if state['directory'] != str(workspace) or state['slug'] != payload['slug'] or state['adapter'] != 'command':
        raise ValueError('Invalid infrastructure consumer.')
    request = payload['request']
    ROOT.mkdir(parents=True, exist_ok=True)
    with (ROOT / 'operation.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        cfg = ensure()
        for item in request.get('databases', []):
            identifier = item['id']
            if not isinstance(identifier, str) or not re.fullmatch(r'[a-z][a-z0-9_]{0,39}', identifier):
                raise ValueError('Database IDs use up to 40 lowercase letters, digits and underscores.')
            database(workspace, identifier, item.get('extensions', []))
        for identifier in request.get('redis', []):
            if not isinstance(identifier, str) or not re.fullmatch(r'[a-z][a-z0-9_]{0,39}', identifier):
                raise ValueError('Redis IDs use up to 40 lowercase letters, digits and underscores.')
            asyncio.run(redis_allocation(workspace, identifier, cfg))
        record = allocation(workspace)
        persist(workspace, record)
        save(ROOT / 'infra/consumers' / (owner_file(workspace).stem + '.json'),
             {'directory': str(workspace), 'slug': state['slug']})
    return {'ok': True, 'directory': str(ROOT), 'credentials_file': str(workspace / 'infrastructure-resources.json'),
            'postgres': {'host': '127.0.0.1', 'port': cfg['native']['postgres'],
                         'databases': {key: value['name'] for key, value in record['databases'].items()}},
            'redis': {'allocations': list(record['redis']), 'database_for_applications': 0,
                      'gateway_command': [sys.executable, str(Path(__file__).resolve()), 'gateway', '--infrastructure', str(ROOT),
                                          '--workspace', str(workspace), '--id', '<allocation-id>', '--port', '<service-port>']},
            'smtp': {'host': '127.0.0.1', 'port': cfg['native']['smtp']},
            'ownership': 'Shared containers survive workspace stop and removal. Application credentials remain in the private credentials_file.'}


def main() -> None:
    global ROOT
    parser = argparse.ArgumentParser()
    parser.add_argument('operation', nargs='?', choices=['gateway', 'ensure', 'status', 'control'])
    parser.add_argument('--infrastructure')
    parser.add_argument('--workspace')
    parser.add_argument('--id')
    parser.add_argument('--port', type=int)
    args = parser.parse_args()
    if args.operation == 'status':
        logger = logging.getLogger('infrastructure-status')
        logger.setLevel(logging.INFO)
        logger.propagate = False
        logger.addHandler(logging.StreamHandler(sys.stdout))
        try:
            logger.info(json.dumps(status()))
        except (ValueError, KeyError, OSError):
            sys.exit(1)
        return
    if args.operation == 'ensure':
        ROOT.mkdir(parents=True, exist_ok=True)
        with (ROOT / 'operation.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            ensure()
        return
    if args.operation == 'gateway':
        if not args.infrastructure or not args.workspace or not args.id or not args.port:
            parser.error('Gateway requires infrastructure, workspace, id and port.')
        os.environ['WORKSPACE_DATA_DIRECTORY'] = args.infrastructure
        ROOT = Path(args.infrastructure).resolve()
        gateway(Path(args.workspace).resolve(), args.id, args.port)
        return
    logger = logging.getLogger('infrastructure')
    logger.setLevel(logging.INFO)
    logger.propagate = False
    logger.addHandler(logging.StreamHandler(sys.stdout))
    try:
        payload = json.load(sys.stdin)
        result = control_service(payload) if args.operation == 'control' else action(payload)
    except (ValueError, KeyError, OSError, RuntimeError) as error:
        result = {'error': str(error)}
    logger.info(json.dumps(result))


if __name__ == '__main__':
    main()
