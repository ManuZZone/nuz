import argparse
import contextlib
import fcntl
import json
import logging
import os
from pathlib import Path
import secrets
import signal
import subprocess
import sys
import time
from typing import Any, Callable, Dict, Optional
import urllib.request

from common import ROOT, load, save
from brand import PROJECT
from stack_settings import revision


class ToolInterrupted(ValueError):
    pass


def journal_path(stack: Dict[str, Any]) -> Path:
    return Path(stack['directory']) / 'skill-execution.json'


def journal(stack: Dict[str, Any]) -> Dict[str, Any]:
    path = journal_path(stack)
    return load(path) if path.exists() else {}


def approved_ready(stack: Dict[str, Any], processes: Dict[str, Any]) -> bool:
    if 'skill' not in stack['definition']:
        return True
    record = journal(stack)
    return bool(record.get('status') == 'ready' and record.get('revision') == stack['revision']
                and record.get('plan_revision') == revision(stack['definition'])
                and record.get('supervisor') == processes.get('supervisor'))


def wait_for_command(child: subprocess.Popen, remaining: Callable[[], float]) -> int:
    while True:
        try:
            return child.wait(timeout=min(.2, remaining()))
        except subprocess.TimeoutExpired:
            continue


def command(stack: Dict[str, Any], spec: Dict[str, Any], category: str,
            remaining: Callable[[], float]) -> Dict[str, Any]:
    from command_runtime import cwd, environment, expanded
    directory = Path(stack['directory']) / 'logs'
    directory.mkdir(exist_ok=True)
    log = directory / (category + '-' + spec['id'] + '.log')
    with log.open('ab') as output:
        argv = [expanded(stack, spec, arg) for arg in spec['command']]
        if journal(stack).get('preparation_active'):
            from workspace_runtime import protected_command
            argv = protected_command(stack, argv)
        remaining()
        child = subprocess.Popen(argv, cwd=cwd(stack, spec),
                                 env=environment(stack, spec), stdout=output, stderr=output,
                                 stdin=subprocess.DEVNULL, start_new_session=True)
        try:
            code = wait_for_command(child, remaining)
        except ToolInterrupted as error:
            raise ValueError(f'{error} See workspace log {log.name}.') from error
        finally:
            if child.returncode is None:
                with contextlib.suppress(ProcessLookupError):
                    os.killpg(child.pid, signal.SIGTERM)
                    # Keep the group leader unreaped until we have signaled any remaining children.
                    time.sleep(1)
                    os.killpg(child.pid, signal.SIGKILL)
                child.wait()
    return {'ok': code == 0, 'exit_code': code, 'log': log.name}


def prerequisites(stack: Dict[str, Any], record: Dict[str, Any]) -> list[str]:
    missing = []
    if not stack['definition'].get('checks'):
        missing.append('checks:not-configured')
    for check in stack['definition'].get('checks', []):
        if 'service' in check and not any(service['id'] == check['service'] and 'port' in service for service in stack['definition']['services']):
            missing.append('check-service:' + check['service'])
    for step in stack['definition'].get('steps', []):
        if record.get('steps', {}).get(step['id']) != revision(step):
            missing.append('step:' + step['id'])
    for resource in stack['definition'].get('resources', []):
        if 'ensure' in resource and record.get('resources', {}).get(resource['id']) != revision(resource):
            missing.append('resource:' + resource['id'])
    return missing


def tool(stack: Dict[str, Any], record: Dict[str, Any], payload: Dict[str, Any],
         remaining: Callable[[], float]) -> Dict[str, Any]:
    from command_runtime import start, stop, process_state, alive
    action = payload.get('action')
    definition = stack['definition']
    if action == 'infrastructure':
        from shared_infrastructure import call
        return call(stack, payload.get('infrastructure', {}))
    if action == 'runtime':
        from workspace_runtime import prepare
        return prepare(stack)
    if action == 'routes':
        from shared_routes import register
        if alive(process_state(stack).get('supervisor')):
            raise ValueError('Stop workspace services before changing routing.')
        return register(stack, payload.get('routing', {}))
    if action == 'block':
        reason = payload.get('reason')
        if not isinstance(reason, str) or not reason.strip():
            raise ValueError('Describe the concrete blocker and the input needed to proceed.')
        record.update(status='blocked', preparation_active=False, blocker=reason)
        record.pop('supervisor', None)
        return {'ok': True, 'blocked': reason}
    if action == 'save_preparation':
        from integration_preparation import update
        return {'ok': True, 'preparation': update(stack, payload.get('preparation'), payload.get('expected_revision'))}
    if action == 'inspect':
        from integration_preparation import context
        from infrastructure_secrets import catalog
        return {'slug': stack['slug'], 'workspace': stack['worktree'], 'definition': definition, 'sources': stack['sources'], 'branches': stack['branches'], 'ports': stack['ports'],
                'preparation': context(stack), 'preparation_active': record.get('preparation_active', False),
                'ready': approved_ready(stack, process_state(stack)), 'blocker': record.get('blocker', ''), 'status': record['status'], 'missing': prerequisites(stack, record), 'checks': record.get('checks', {}),
                'configuration_schema': Path(__file__).with_name('command_schema.py').read_text(),
                'secrets': catalog(),
                'host_capabilities': {'infrastructure': 'NuZ owns shared PostgreSQL, Redis, SMTP and nginx. Request databases [{id, extensions}] and redis [id] via infrastructure; credentials are returned as a private file path, never inline. Use the returned host gateway command for Redis and database 0 in application URLs. Named secrets are listed separately without values; use {secret:NAME} in declared service/step/resource env values, never argv. NuZ resolves only explicitly referenced secrets at process startup. External storage is managed by the integration through its approved provider CLI, not by this capability. Follow the integration preparation context and shared-resource confirmation policy.',
                                      'runtime': 'Call runtime to create external application copies. Use {runtime}, {build}, {setup}, {directory} in argv, cwd and env_files. Install/build/run only outside source repositories. Application source must not be patched for preparation.',
                                      'routes': 'After configure, call routes with routing: {routes: [{view, path, service, strip_prefix}], storage: boolean}. NuZ registers nginx URLs for each view and preserves existing workspaces. path is a prefix ending with /. Storage uses the existing shared storage relay. Do not edit application routing.',
                                      'urls': stack.get('shared_routes', {}).get('urls', {})},
                'log_files': sorted(path.name for path in (Path(stack['directory']) / 'logs').glob('*.log') if path.is_file() and not path.is_symlink()),
                'runtime': {'running': alive(process_state(stack).get('supervisor')), 'error': process_state(stack).get('error', '')},
                'status_contract': {'plan': {'status_provider': {'service': 'registered-service-id', 'path': '.nuz/status.json'}},
                                    'document': {'observed_at': 'Unix seconds', 'valid_until': 'Unix seconds, later than observed_at',
                                                 'items': [{'id': 'unique ID', 'label': 'Label', 'state': 'ok|warning|error|unknown',
                                                            'value': 'Plain text OR replace value with numeric expires_at (Unix seconds)'}]},
                                    'limits': '8 items, 16 KB; labels/IDs 80 characters, text values 160 characters',
                                    'ownership': 'A supervised read-only collector publishes JSON atomically in this workspace. Never publish credentials or modify/renew resources while collecting status.'}}
    if action == 'configure':
        from command_schema import validate
        from command_runtime import allocate_ports
        if alive(process_state(stack).get('supervisor')):
            raise ValueError('Stop workspace services before changing the execution plan.')
        plan = payload.get('plan')
        required = {'services', 'steps', 'resources', 'views'}
        if not isinstance(plan, dict) or not required <= set(plan) or set(plan) - (required | {'checks', 'status_provider'}):
            raise ValueError('Configure services, steps, resources, views and readiness checks. Repositories and skill cannot be changed.')
        updated = validate({**definition, **plan})
        if not updated['checks']:
            raise ValueError('Derive concrete readiness checks from the skill and repositories before preparation.')
        if definition.get('checks') and updated['checks'] != definition['checks']:
            raise ValueError('Readiness checks are already frozen for this workspace. Repair the failure without weakening the checks.')
        previous_resources = {item['id']: item for item in definition.get('resources', [])}
        journal_file = Path(stack['directory']) / 'resources.json'
        attempted = load(journal_file).get('attempted', []) if journal_file.exists() else []
        for identifier in attempted:
            before = previous_resources.get(identifier)
            after = next((item for item in updated['resources'] if item['id'] == identifier), None)
            if before != after:
                raise ValueError('Cannot replace or remove an already provisioned resource. Explicit migration is required.')
        with (ROOT / 'command-allocation.lock').open('a') as allocation:
            fcntl.flock(allocation, fcntl.LOCK_EX)
            ports, views = allocate_ports(updated, stack['slug'])
            state_path = Path(stack['directory']) / 'state.json'
            state = load(state_path)
            state.update(execution_plan={key: updated[key] for key in required | {'checks', 'status_provider'} if key in updated}, ports=ports, view_ports=views)
            save(state_path, state)
        record.update(status='preparing', steps={}, resources={}, checks={})
        record.pop('supervisor', None)
        record.pop('plan_revision', None)
        return {'ok': True, 'ports': ports, 'message': 'Execution plan configured. Run all prerequisites again.'}
    if action == 'logs':
        name = payload.get('id')
        if not isinstance(name, str) or Path(name).name != name:
            raise ValueError('Use a log filename returned by a NuZ tool.')
        path = Path(stack['directory']) / 'logs' / name
        if path.is_symlink():
            raise ValueError('Log symlinks are not allowed.')
        with path.open('rb') as source:
            source.seek(0, os.SEEK_END)
            size = source.tell()
            source.seek(max(0, size - 50000))
            return {'text': source.read().decode(errors='replace'), 'truncated': size > 50000}
    if action == 'exec':
        from stack_settings import command as validate_command, relative
        project = payload.get('project')
        if project not in stack['sources']:
            raise ValueError('Choose a project owned by this workspace.')
        argv = payload.get('command')
        validate_command(argv)
        working = payload.get('cwd', '.')
        relative(working)
        record['status'] = 'preparing'
        record.pop('supervisor', None)
        save(journal_path(stack), record)
        spec = {'id': secrets.token_hex(8), 'project': project, 'cwd': working, 'command': argv, 'env_files': ['.env'], 'env': {}}
        return command(stack, spec, 'agent', remaining)
    if action in ('step', 'resource'):
        if alive(process_state(stack).get('supervisor')):
            raise ValueError('Stop workspace services before changing preparation or resources.')
        record['status'] = 'preparing'
        record.pop('supervisor', None)
        key = 'steps' if action == 'step' else 'resources'
        spec = next((item for item in definition.get(key, []) if item['id'] == payload.get('id')), None)
        if spec is None:
            raise ValueError('Unknown declared ' + action)
        record.setdefault(key, {}).pop(spec['id'], None)
        save(journal_path(stack), record)
        if action == 'step':
            result = command(stack, spec, 'step', remaining)
        else:
            from command_resources import ensure_resources
            selected = {**stack, 'definition': {**definition, 'resources': [spec]}}
            ensure_resources(ROOT, selected)
            result = {'ok': True}
        if result['ok']:
            record[key][spec['id']] = revision(spec)
        return result
    if action == 'start':
        missing = prerequisites(stack, record)
        if missing:
            return {'ok': False, 'missing': missing}
        record['status'] = 'verifying'
        record.pop('supervisor', None)
        save(journal_path(stack), record)
        start(stack)
        return {'ok': True, 'message': 'Services starting. Call verify; the workspace is not ready yet.'}
    if action == 'stop':
        record['status'] = 'preparing'
        record.pop('supervisor', None)
        save(journal_path(stack), record)
        stop(stack)
        return {'ok': True}
    if action == 'verify':
        from workspace_runtime import source_integrity
        integrity = source_integrity(stack)
        if not integrity['ok']:
            record.update(status='verifying', checks={'source-integrity': integrity})
            return {'ok': False, 'checks': record['checks'], 'message': 'Runtime application source differs from the worktree. Preparation must not patch application code.'}
        missing = prerequisites(stack, record)
        state = process_state(stack)
        running = alive(state.get('supervisor')) and state.get('ready')
        for service in definition['services']:
            if not alive(state.get('processes', {}).get(service['id'])):
                missing.append('service:' + service['id'])
        for service in ({} if stack.get('shared_routes') else stack.get('view_ports', {})):
            if not alive(state.get('processes', {}).get('__view_' + service)):
                missing.append('preview:' + service)
        if not running or missing:
            record['status'] = 'verifying'
            return {'ok': False, 'missing': missing, 'runtime_error': state.get('error', ''), 'message': 'Services or prerequisites are not ready.'}
        checks = {}
        for spec in definition['checks']:
            remaining()
            if 'command' in spec:
                checks[spec['id']] = command(stack, spec, 'check', remaining)
            else:
                port = stack['ports'][spec['service']]
                url = 'http://127.0.0.1:' + str(port) + spec['path']
                try:
                    with urllib.request.urlopen(url, timeout=5) as response:
                        checks[spec['id']] = {'ok': 200 <= response.status < 400, 'http_status': response.status}
                except (OSError, ValueError) as error:
                    checks[spec['id']] = {'ok': False, 'error': str(error)}
        checks['source-integrity'] = source_integrity(stack)
        after = process_state(stack)
        unchanged = after.get('supervisor') == state.get('supervisor') and alive(after.get('supervisor')) and after.get('ready')
        unchanged = unchanged and all(alive(after.get('processes', {}).get(service['id'])) for service in definition['services'])
        complete = bool(unchanged and all(item['ok'] for item in checks.values()))
        record.update(status='ready' if complete else 'verifying', checks=checks)
        if complete:
            record['preparation_active'] = False
            record.pop('blocker', None)
            record['supervisor'] = state['supervisor']
            record['plan_revision'] = revision(definition)
        else:
            record.pop('supervisor', None)
        return {'ok': complete, 'checks': checks, 'message': 'Workspace ready.' if complete else 'Required verification failed.'}
    raise ValueError('Unsupported workspace skill operation.')


def action(payload: Dict[str, Any], workspace: Optional[str] = None, capability: Optional[str] = None,
           cancelled: Optional[Callable[[], bool]] = None) -> Dict[str, Any]:
    from command_runtime import get, alive
    # Leave time for process cleanup and the response before Pi's five-minute HTTP timeout.
    deadline = time.monotonic() + 290

    def remaining() -> float:
        if cancelled is not None and cancelled():
            raise ToolInterrupted('Workspace tool request was cancelled.')
        left = deadline - time.monotonic()
        if left <= 0:
            raise ToolInterrupted('Workspace tool request timed out.')
        return left

    slug = workspace if workspace is not None else os.environ['NUZ_SKILL_WORKSPACE']
    token = capability if capability is not None else os.environ.get('NUZ_SKILL_TOKEN', '')
    stack = get(slug)
    with (Path(stack['directory']) / 'skill-tools.lock').open('a') as lock:
        while True:
            remaining()
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                time.sleep(min(.2, remaining()))
        remaining()
        record = journal(stack)
        if not secrets.compare_digest(record.get('token', ''), token) or not record.get('token'):
            raise ValueError('Workspace skill capability is no longer valid.')
        if not alive(record.get('owner')):
            raise ValueError('Workspace skill execution has ended; its capability is revoked.')
        if record.get('revision') != stack['revision']:
            raise ValueError('Workspace definition changed during skill execution.')
        result = tool(stack, record, payload, remaining)
        save(journal_path(stack), record)
        return result


def run(stack: Dict[str, Any]) -> None:
    from command_runtime import alive, process_state, get
    directory = Path(stack['directory'])
    origin = os.environ.get('WORKSPACE_WEB_ORIGIN')
    runtime_token = os.environ.get('WORKSPACE_RUNTIME_TOKEN')
    if not origin or not runtime_token:
        raise ValueError('Open NuZ to prepare this workspace with its persistent workspace agent.')
    with (directory / 'skill-run.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise ValueError('A workspace preparation is already running.') from error
        if alive(process_state(stack).get('supervisor')):
            if approved_ready(stack, process_state(stack)):
                return
            raise ValueError('Stop workspace services before preparing the workspace.')
        request = urllib.request.Request(origin + '/__workspace/operator',
                                         data=json.dumps({'action': 'prepare', 'slug': stack['slug']}).encode(),
                                         headers={'Content-Type': 'application/json', 'Origin': origin,
                                                  'Authorization': 'Bearer ' + runtime_token}, method='POST')
        try:
            with urllib.request.urlopen(request) as response:
                result = json.load(response)
            current = get(stack['slug'])
            if result.get('ok'):
                action({'action': 'verify'}, workspace=stack['slug'], capability=journal(current).get('token', ''))
            if not result.get('ok') or not approved_ready(current, process_state(current)):
                raise ValueError(journal(current).get('blocker') or 'The workspace agent has not satisfied all required checks. Continue in its chat.')
        except urllib.error.HTTPError as error:
            detail = error.read().decode('utf-8', errors='replace')
            raise ValueError(f'Workspace agent preparation failed (HTTP {error.code}): {detail}') from error


def main() -> None:
    argparse.ArgumentParser().parse_args()
    logger = logging.getLogger('skill-tool')
    logger.setLevel(logging.INFO)
    logger.propagate = False
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter('%(message)s'))
    logger.addHandler(handler)
    cancelled = False

    def cancel(_signum: int, _frame: Any) -> None:
        nonlocal cancelled
        cancelled = True

    signal.signal(signal.SIGTERM, cancel)
    signal.signal(signal.SIGINT, cancel)
    try:
        result = action(json.load(sys.stdin), cancelled=lambda: cancelled)
    except (ValueError, OSError, KeyError) as error:
        result = {'error': str(error)}
    logger.info(json.dumps(result))


if __name__ == '__main__':
    main()
