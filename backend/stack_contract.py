"""Stack-neutral read contract. No provisioning, imports of runtimes, or writes.

Adapters return public metadata only: commands, environment values, credentials
and raw state never belong in a dashboard snapshot.
"""
from dataclasses import dataclass, field
from typing import Any, Dict, List, Protocol
from pathlib import Path


@dataclass
class StackSnapshot:
    slug: str
    adapter: str
    status: str
    running: bool
    ready: bool
    url: str
    projects: List[Dict[str, Any]] = field(default_factory=list)
    services: List[Dict[str, Any]] = field(default_factory=list)
    views: List[Dict[str, str]] = field(default_factory=list)
    actions: List[str] = field(default_factory=list)
    resources: List[Dict[str, str]] = field(default_factory=list)
    error: str = ''
    # Compatibility projection while existing dashboard consumers migrate.
    legacy_processes: List[Dict[str, Any]] = field(default_factory=list)
    bucket: str = ''

    def dashboard_row(self):
        return {'slug': self.slug, 'adapter': self.adapter, 'url': self.url,
                'status': self.status, 'running': self.running, 'ready': self.ready,
                'processes': self.legacy_processes, 'bucket': self.bucket,
                'projects': self.projects, 'services': self.services,
                'views': self.views, 'actions': self.actions, 'resources': self.resources}


class StackAdapter(Protocol):
    id: str

    def inspect(self, stack: dict) -> StackSnapshot: ...
    def log_paths(self, stack: dict) -> list: ...
    def execute(self, args, stack: dict): ...
    def prepare(self, args): ...
    def load(self, slug: str) -> dict: ...
    def validate_definition(self, definition: dict) -> dict: ...
    def workspace_directory(self, stack: dict) -> Path: ...
    def dashboard_snapshot(self) -> dict: ...
    def workspace_action(self, payload: dict) -> dict: ...
    def project_action(self, payload: dict) -> dict: ...
    def api_action(self, path: str, payload: dict) -> dict: ...
    def diagnostics(self, definition: dict) -> list: ...
    def start_background(self) -> None: ...
    def backup(self, slug: str, destination: str, apply: bool) -> dict: ...


def adapter_for(stack):
    from adapter_registry import resolve
    return resolve(stack)


def inspect_stack(stack):
    return adapter_for(stack).inspect(stack)


def execute_stack(args, stack):
    return adapter_for(stack).execute(args, stack)


def prepare_stack(args, adapter=None):
    from adapter_registry import default_adapter, get_adapter
    return get_adapter(adapter or default_adapter()).prepare(args)


def load_stack(slug):
    import re
    from common import ROOT, load
    if not isinstance(slug, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,80}', slug):
        raise ValueError('Invalid workspace.')
    state = load(ROOT / 'stacks' / slug / 'state.json')
    return adapter_for(state).load(slug)
