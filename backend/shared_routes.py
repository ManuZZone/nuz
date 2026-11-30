"""Register command-workspace routes in NuZ's existing shared nginx."""
import fcntl
import hashlib
import os
from pathlib import Path
import re
import subprocess
from typing import Any, Dict
from urllib.parse import urlsplit

from common import load, save
from proxy_health import WORKSPACE_ROUTES
from shared_infrastructure import directory


def register(stack: Dict[str, Any], request: Dict[str, Any]) -> Dict[str, Any]:
    if request.get('storage'):
        raise ValueError('Configure external storage in the integration, not in shared routing.')
    root = directory()
    proxy = root / 'proxy'
    cfg = load(root / 'infra/settings.json')['native']
    spec = proxy / 'compose.json'
    configuration = proxy / 'nginx.conf'
    if not spec.exists() or not configuration.exists():
        raise ValueError('NuZ shared nginx must be initialized before registering workspace routes.')
    from brand import CONFIGURATION
    identity_file = root / 'brand.json'
    brand = load(identity_file) if identity_file.is_file() else {'resource_prefix': CONFIGURATION['resourcePrefix'], 'installation': str(root)}
    compose = load(spec)
    containers = subprocess.run(['docker', 'ps', '-aq', '--filter', 'label=com.docker.compose.project=' + compose['name']], capture_output=True, text=True, check=True).stdout.split()
    if not containers:
        raise ValueError('NuZ shared nginx is not running.')
    import json
    details = json.loads(subprocess.run(['docker', 'inspect', *containers], capture_output=True, text=True, check=True).stdout)
    if any(item['Config']['Labels'].get('io.' + brand['resource_prefix'] + '.owner') != brand['installation'] for item in details):
        raise ValueError('Shared nginx ownership mismatch.')
    origin = os.environ['WORKSPACE_WEB_ORIGIN']
    parsed_origin = urlsplit(origin)
    if parsed_origin.scheme not in ('http', 'https') or not re.fullmatch(r'[A-Za-z0-9.:-]+', parsed_origin.netloc) or parsed_origin.path:
        raise ValueError('Invalid NuZ browser origin.')
    key = hashlib.sha256(stack['directory'].encode()).hexdigest()[:12]
    ports = stack['ports']
    urls: Dict[str, str] = {view['id']: 'http://' + hashlib.sha256((stack['directory'] + '\0' + view['id']).encode()).hexdigest()[:12] + '.workspace.localhost:' + str(cfg['proxy']) + view['path']
                            for view in stack['definition']['views']}
    servers = []
    for view in stack['definition']['views']:
        service = view['service']
        hostname = urlsplit(urls[view['id']]).hostname
        port = ports[service]
        if type(port) is not int or not 1024 <= port <= 65535:
            raise ValueError('Invalid workspace upstream port.')
        locations = []
        for route in request.get('routes', []):
            if route['view'] != view['id']:
                continue
            prefix = route['path']
            if not isinstance(prefix, str) or not re.fullmatch(r'/[A-Za-z0-9_./-]+/', prefix) or '..' in prefix:
                raise ValueError('Route prefixes must be absolute paths ending in /.')
            target = ports.get(route['service'])
            if type(target) is not int or not 1024 <= target <= 65535:
                raise ValueError('Route target must have an allocated service port.')
            suffix = '/' if route.get('strip_prefix', False) else ''
            locations.append('location ^~ ' + prefix + ' { proxy_pass http://host.docker.internal:' + str(target) + suffix + '; }')
        injection = 'sub_filter_types application/json; sub_filter_once off; sub_filter \"</head>\" \'<script src="' + origin + '/__workspace/frame-navigation.js"></script></head>\';'
        servers.append('server { listen 80; server_name ' + hostname + '; client_max_body_size 1g; '
                       'proxy_http_version 1.1; proxy_set_header Host $http_host; proxy_set_header X-Forwarded-Host $http_host; '
                       'proxy_set_header X-Forwarded-Proto $scheme; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; '
                       'proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection $connection_upgrade; '
                       'proxy_buffering off; proxy_read_timeout 3600s; proxy_set_header Accept-Encoding ""; '
                       + injection + ' ' + ' '.join(locations) + ' location / { proxy_pass http://host.docker.internal:' + str(port) + '; } }')
    known_views = {view['id'] for view in stack['definition']['views']}
    if any(route['view'] not in known_views for route in request.get('routes', [])):
        raise ValueError('Unknown routing view.')
    with (proxy / 'routes.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        folder = proxy / 'workspaces'
        folder.mkdir(mode=0o700, exist_ok=True)
        target = folder / (key + '.conf')
        previous = target.read_text() if target.exists() else ''
        original = configuration.read_text()
        if WORKSPACE_ROUTES not in original:
            if 'http {' not in original:
                raise ValueError('Unexpected NuZ nginx configuration.')
            configuration.write_text(original.replace('http {', 'http { ' + WORKSPACE_ROUTES, 1))
        target.write_text('\n'.join(servers) + '\n')
        command = ['docker', 'compose', '-f', str(spec), 'exec', '-T', 'proxy', 'nginx']
        result = subprocess.run(command + ['-t'], capture_output=True, text=True)
        if result.returncode:
            target.write_text(previous)
            configuration.write_text(original)
            raise ValueError('Nginx rejected the routes; the previous configuration was retained. ' + result.stderr.strip())
        result = subprocess.run(command + ['-s', 'reload'], capture_output=True, text=True)
        if result.returncode:
            target.write_text(previous)
            configuration.write_text(original)
            raise ValueError('Nginx reload failed; previous configuration restored on disk. ' + result.stderr.strip())
        state = load(Path(stack['directory']) / 'state.json')
        state['shared_routes'] = {'request': request, 'urls': urls, 'file': str(target)}
        save(Path(stack['directory']) / 'state.json', state)
    return {'ok': True, 'urls': urls, 'owner': 'NuZ shared nginx'}
