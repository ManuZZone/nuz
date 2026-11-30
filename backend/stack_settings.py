"""Versioned stack definitions; saving never changes existing workspaces.

Secrets belong in local env files, referenced by relative path, not definitions.
"""
import base64
import copy
import fcntl
import hashlib
import json
import re
import uuid
from pathlib import Path
from typing import Any, Dict
from common import ROOT, load, save

STORE = ROOT / 'stack-definitions.json'
ICON_STORE = ROOT / 'integration-icons.json'
IDENTIFIER = re.compile(r'^[a-z][a-z0-9_-]{0,59}$')


def identifier(value):
    if not isinstance(value, str) or not IDENTIFIER.fullmatch(value):
        raise ValueError('Use a lowercase ID with letters, digits, hyphens or underscores.')
    return value


def relative(value):
    if not isinstance(value, str) or not value or Path(value).is_absolute() or '..' in Path(value).parts:
        raise ValueError('Use a relative path inside the project.')
    return value


def fields(obj, allowed, required):
    if not isinstance(obj, dict) or set(obj) - set(allowed) or set(required) - set(obj):
        raise ValueError('Invalid stack definition fields.')


def command(argv):
    if not isinstance(argv, list) or not argv or any(not isinstance(v,str) or not v or '\0' in v for v in argv):
        raise ValueError('A command must be a nonempty argument list.')
    return argv


def validate(definition, *, allow_empty: bool = False):
    from adapter_registry import get_adapter
    if not isinstance(definition, dict):
        raise ValueError('A stack definition must be an object.')
    if allow_empty and definition.get('adapter') == 'command' and definition.get('projects') == []:
        fields(definition, ['id', 'name', 'adapter', 'projects', 'services', 'steps', 'views', 'resources'], ['id', 'name', 'adapter', 'projects'])
        identifier(definition['id'])
        if not isinstance(definition['name'], str) or not definition['name'].strip():
            raise ValueError('Enter an integration name.')
        if any(definition.get(key, []) != [] for key in ('services', 'steps', 'views', 'resources')):
            raise ValueError('Add repositories before configuring the integration.')
        return copy.deepcopy(definition)
    return get_adapter(definition.get('adapter')).validate_definition(definition)

def revision(definition):
    return hashlib.sha256(json.dumps(definition,sort_keys=True).encode()).hexdigest()


def read():
    if not STORE.exists():
        return {'schema_version': 1, 'default': None, 'definitions': []}
    from adapter_registry import descriptors
    available = {entry['id'] for entry in descriptors()}
    stored = load(STORE)
    definitions = [definition for definition in stored['definitions'] if definition['adapter'] in available]
    default = stored['default'] if any(d['id'] == stored['default'] for d in definitions) else (definitions[0]['id'] if definitions else None)
    return {**stored, 'default': default, 'definitions': definitions}

def action(payload: Dict[str, Any]) -> Dict[str, Any]:
    if payload.get('action') not in ('save', 'create', 'save-icon'):
        return _action(payload)
    ROOT.mkdir(parents=True, exist_ok=True)
    with (ROOT / 'stack-definitions.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if 'expected_revision' in payload and payload['expected_revision'] != revision(read()):
            raise ValueError('Configurations changed after this proposal was started. Inspect again before approving.')
        return _action(payload)


def _action(payload: Dict[str, Any]) -> Dict[str, Any]:
    if payload.get('action') in ('icons', 'save-icon'):
        icons = load(ICON_STORE) if ICON_STORE.exists() else {}
        if payload['action'] == 'icons':
            return {'icons': icons}
        integration = identifier(payload.get('id'))
        if not any(definition['id'] == integration for definition in read()['definitions']):
            raise ValueError('Integration not found.')
        icon = payload.get('icon')
        if not isinstance(icon, str):
            raise ValueError('Choose a PNG, JPEG or WebP image.')
        header, _, encoded = icon.partition(',')
        data = base64.b64decode(encoded, validate=True)
        if not (
            (header == 'data:image/png;base64' and data.startswith(b'\x89PNG\r\n\x1a\n')) or
            (header == 'data:image/jpeg;base64' and data.startswith(b'\xff\xd8\xff')) or
            (header == 'data:image/webp;base64' and data[:4] == b'RIFF' and data[8:12] == b'WEBP')
        ):
            raise ValueError('Choose a PNG, JPEG or WebP image.')
        icons[integration] = icon
        save(ICON_STORE, icons)
        return {'id': integration, 'icon': icon}
    if payload.get('action') == 'create':
        name = payload.get('name')
        if not isinstance(name, str) or not name.strip():
            raise ValueError('Enter an integration name.')
        settings = read()
        definition = {'id': 'integration-' + uuid.uuid4().hex, 'name': name.strip(), 'adapter': 'command',
                      'projects': [], 'services': [], 'steps': [], 'views': [], 'resources': []}
        result = _action({'action': 'save', 'settings': {**settings, 'default': settings['default'] or definition['id'], 'definitions': [*settings['definitions'], definition]}})
        return {'settings': result, 'id': definition['id']}
    if payload.get('action') in ('environment','save-environment'):
        from project_env import read_env,write_env
        import fcntl
        definition=freeze(payload.get('stack'))['definition']
        project=next((p for p in definition.get('projects',[]) if p['id']==payload.get('id')),None)
        if project is None:raise ValueError('Save the stack definition before editing its environment.')
        if payload['action']=='environment':return read_env(project)
        locks=ROOT/'environment-locks';locks.mkdir(parents=True,exist_ok=True)
        key=hashlib.sha256(str(Path(project['path']).expanduser().resolve()).encode()).hexdigest()
        with (locks/(key+'.lock')).open('a') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX)
            return write_env(project,payload)
    if payload.get('action')=='read':return public_settings(read())
    if payload.get('action') not in ('save','validate'):raise ValueError('Unknown stack settings action.')
    value=payload.get('settings')
    fields(value,['schema_version','default','definitions','adapters'],['schema_version','default','definitions'])
    if value['schema_version'] != 1 or not isinstance(value['definitions'], list):
        raise ValueError('Invalid integration settings version or definitions.')
    definitions = [validate(d, allow_empty=True) for d in value['definitions']]
    ids = [d['id'] for d in definitions]
    if len(set(ids)) != len(ids) or value['default'] not in (ids or [None]):
        raise ValueError('Choose a unique default integration.')
    result = {'schema_version': 1, 'default': value['default'], 'definitions': definitions}
    if payload['action'] == 'save':
        from adapter_registry import descriptors
        available = {entry['id'] for entry in descriptors()}
        preserved = [d for d in load(STORE)['definitions'] if d['adapter'] not in available] if STORE.exists() else []
        if any(d['id'] in ids for d in preserved):
            raise ValueError('An unsupported integration already uses this ID.')
        save(STORE, {**result, 'definitions': [*definitions, *preserved]})
    return public_settings(result)


def public_settings(settings: dict) -> dict:
    from adapter_registry import descriptors
    return {**settings, 'adapters': [{key: entry[key] for key in ('id', 'name', 'creation', 'settings')} for entry in descriptors() if entry.get('creation') != 'legacy']}


def freeze(stack_id=None):
    settings=read();stack_id=stack_id or settings['default']
    definition=next((d for d in settings['definitions'] if d['id']==stack_id),None)
    if definition is None:raise ValueError('Choose a configured integration first.')
    definition=validate(definition)
    return {'definition':definition,'revision':revision(definition)}
