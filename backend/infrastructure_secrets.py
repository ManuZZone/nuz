"""Private named secrets; agent context exposes references, not values."""
import fcntl
import json
from pathlib import Path
import re
from typing import Any, Dict, List

from common import load, save
from shared_infrastructure import directory

def local_path() -> Path:
    return directory() / 'infra/secrets/values.json'


def local_values() -> Dict[str, str]:
    path = local_path()
    try:
        return load(path) if path.exists() else {}
    except json.JSONDecodeError:
        raise ValueError('Private secrets file is invalid; its contents are withheld.') from None


def catalog() -> List[Dict[str, Any]]:
    return [{'name': name, 'configured': bool(value), 'reference': '{secret:' + name + '}'}
            for name, value in sorted(local_values().items())]


def snapshot() -> Dict[str, Any]:
    return {'secrets': catalog()}


def resolve(name: str) -> str:
    value = local_values().get(name)
    if not isinstance(value, str) or not value or '\0' in value:
        raise ValueError('Secret is missing or invalid: ' + name + '. Configure it in Infrastructure → Secrets.')
    return value


def environment_value(value: str) -> str:
    return re.sub(r'\{secret:([A-Za-z_][A-Za-z0-9_]*)\}', lambda match: resolve(match.group(1)), value)


def action(payload: Dict[str, Any]) -> Dict[str, Any]:
    name = payload.get('name')
    if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', name):
        raise ValueError('Secret names use letters, digits and underscores, and cannot start with a digit.')
    operation = payload.get('action')
    if operation == 'reveal':
        return {'value': resolve(name)}
    if operation not in ('save', 'remove'):
        raise ValueError('Unsupported secret operation.')
    value = payload.get('value')
    if operation == 'save' and (not isinstance(value, str) or not value or '\0' in value):
        raise ValueError('Enter a nonempty secret value without null characters.')
    if operation == 'remove' and payload.get('confirmation') is not True:
        raise ValueError('Confirm removing this secret.')
    folder = local_path().parent
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (folder / 'operation.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        values = local_values()
        if operation == 'remove':
            values.pop(name, None)
        else:
            values[name] = value
        save(local_path(), values)
    return snapshot()
