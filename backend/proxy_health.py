"""HTTP healthcheck for the shared proxy, independent of workspace upstreams."""
from pathlib import Path

from common import load, save

WORKSPACE_ROUTES = 'include /etc/nginx/workspaces/*.conf;'
HEALTH_SERVER = 'server { listen 127.0.0.1:8080; location = /healthz { access_log off; return 200 "ok"; } location / { return 404; } }'
HEALTHCHECK = {'test': ['CMD', 'wget', '-q', '-O', '/dev/null', 'http://127.0.0.1:8080/healthz']}


def configure(directory: Path) -> bool:
    configuration = directory / 'nginx.conf'
    original = configuration.read_text()
    if 'http {' not in original:
        raise ValueError('Unexpected shared nginx configuration.')
    spec = load(directory / 'compose.json')
    directives = [entry for entry in (WORKSPACE_ROUTES, HEALTH_SERVER) if entry not in original]
    changed = bool(directives) or spec['services']['proxy'].get('healthcheck') != HEALTHCHECK
    if directives:
        configuration.write_text(original.replace('http {', 'http { ' + ' '.join(directives), 1))
    if spec['services']['proxy'].get('healthcheck') != HEALTHCHECK:
        spec['services']['proxy']['healthcheck'] = HEALTHCHECK
        save(directory / 'compose.json', spec)
    return changed
