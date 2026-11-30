"""Bind the persistent workspace conversation to scoped lifecycle tools."""
import argparse
import fcntl
import json
import logging
from pathlib import Path
import secrets
import sys
from typing import Any, Dict

from common import load, save
from command_runtime import get, alive, identity, process_state
from skill_execution import journal, journal_path


def context(slug: str) -> Dict[str, Any] | None:
    from stack_contract import load_stack
    stack = load_stack(slug)
    if stack.get('adapter') != 'command' or not stack.get('definition', {}).get('skill'):
        return None
    from integration_preparation import prompt
    return {'skill': stack['definition']['skill'], 'directory': stack['directory'], 'preparation_prompt': prompt(stack)}


def action(payload: Dict[str, Any]) -> Dict[str, Any]:
    stack = get(payload['slug'])
    pid, token = payload['pid'], payload['token']
    if type(pid) is not int or not isinstance(token, str) or len(token) != 64:
        raise ValueError('Invalid workspace operator ownership.')
    owner = {'pid': pid, 'identity': identity(pid)}
    if not alive(owner):
        raise ValueError('Workspace operator is not running.')
    with (Path(stack['directory']) / 'skill-tools.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        record = journal(stack)
        if payload['action'] == 'register':
            if record.get('token') and alive(record.get('owner')) and record['owner'] != owner:
                raise ValueError('Another agent already owns this workspace.')
            record.update(owner=owner, token=token, revision=stack['revision'])
            record.setdefault('status', 'blocked')
            for key in ('steps', 'resources', 'checks'):
                record.setdefault(key, {})
        elif payload['action'] in ('prepare', 'pause'):
            if record.get('owner') != owner or not secrets.compare_digest(record.get('token', ''), token):
                raise ValueError('Workspace operator ownership changed.')
            if payload['action'] == 'pause':
                record['preparation_active'] = False
                save(journal_path(stack), record)
                return {'ok': True}
            if alive(process_state(stack).get('supervisor')):
                raise ValueError('Stop workspace services before preparation.')
            record.update(status='preparing', preparation_active=True, steps={}, checks={})
            record.pop('blocker', None)
            record.pop('supervisor', None)
            record.pop('plan_revision', None)
        else:
            raise ValueError('Unknown workspace operator operation.')
        save(journal_path(stack), record)
    return {'ok': True}


def main() -> None:
    argparse.ArgumentParser().parse_args()
    logger = logging.getLogger('workspace-operator')
    logger.setLevel(logging.INFO)
    logger.propagate = False
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter('%(message)s'))
    logger.addHandler(handler)
    try:
        result = action(json.load(sys.stdin))
    except (ValueError, KeyError, TypeError, OSError) as error:
        result = {'error': str(error)}
    logger.info(json.dumps(result))


if __name__ == '__main__':
    main()
