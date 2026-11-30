"""Read bounded, declarative status published by a workspace-owned service."""
import json
import math
import os
from pathlib import Path
import stat
import time
from typing import Any, Dict


def snapshot(stack: Dict[str, Any]) -> Dict[str, Any] | None:
    provider = stack['definition'].get('status_provider')
    if not provider:
        return None
    from command_runtime import alive, process_state
    running = alive(process_state(stack).get('processes', {}).get(provider['service']))
    result: Dict[str, Any] = {'items': [], 'stale': True, 'error': '', 'observed_at': None, 'valid_until': None}
    try:
        root = Path(stack['worktree']).resolve()
        path = root / provider['path']
        if root not in path.resolve().parents:
            raise ValueError('Status path escapes the workspace.')
        descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(descriptor, 'rb') as source:
            if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
                raise ValueError('Status must be a regular file.')
            content = source.read(16385)
        if len(content) > 16384:
            raise ValueError('Status output exceeds 16 KB.')
        value = json.loads(content)
        if not isinstance(value, dict) or set(value) != {'observed_at', 'valid_until', 'items'}:
            raise ValueError('Invalid status document.')
        observed, valid = value['observed_at'], value['valid_until']
        if any(type(number) not in (int, float) or not math.isfinite(number) for number in (observed, valid)) or not 0 < observed <= time.time() or valid <= observed:
            raise ValueError('Invalid status observation timestamps.')
        items = value['items']
        if not isinstance(items, list) or len(items) > 8:
            raise ValueError('Status supports up to eight items.')
        ids = set()
        for item in items:
            if not isinstance(item, dict) or set(item) - {'id', 'label', 'value', 'state', 'expires_at'} or not {'id', 'label', 'state'} <= set(item):
                raise ValueError('Invalid status item.')
            if any(not isinstance(item.get(key), str) or not item[key].strip() or len(item[key]) > 80 for key in ('id', 'label')) or item['id'] in ids:
                raise ValueError('Status items need unique IDs and labels.')
            ids.add(item['id'])
            if item['state'] not in ('ok', 'warning', 'error', 'unknown'):
                raise ValueError('Invalid status state.')
            if ('value' in item) == ('expires_at' in item):
                raise ValueError('Provide either a status value or an expiry.')
            if 'value' in item and (not isinstance(item['value'], str) or len(item['value']) > 160):
                raise ValueError('Invalid status value.')
            if 'expires_at' in item and (type(item['expires_at']) not in (int, float) or not math.isfinite(item['expires_at']) or item['expires_at'] <= 0):
                raise ValueError('Invalid status expiry.')
        result.update(items=items, observed_at=observed, valid_until=valid, stale=not running or time.time() >= valid,
                      error='' if running else 'Status collector is stopped.')
    except FileNotFoundError:
        result['error'] = 'Waiting for workspace status.' if running else 'Status collector is stopped.'
    except (OSError, ValueError, TypeError, OverflowError, RecursionError):
        result['error'] = 'Workspace status is unavailable or invalid. Inspect the collector log.'
    return result
