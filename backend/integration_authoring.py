import argparse
import fcntl
import json
import logging
from pathlib import Path
import re
import subprocess
import sys
from typing import Any, Dict, List
import uuid

from common import ROOT, load, save
from stack_settings import action as stack_action, read as read_settings, revision, validate

DIRECTORY = ROOT / 'integration-drafts'


def inspect_repository(value: str) -> Dict[str, Any]:
    path = Path(value).expanduser().resolve()
    if not path.is_dir():
        raise ValueError('Repository directory does not exist: ' + str(path))
    result = subprocess.run(['git', '-C', str(path), 'rev-parse', '--show-toplevel'], capture_output=True, text=True, check=True)
    if Path(result.stdout.strip()).resolve() != path:
        raise ValueError('Select a repository root, not a subdirectory: ' + str(path))
    return {'path': str(path)}


def inspect_repositories(paths: List[str]) -> List[Dict[str, Any]]:
    repositories = []
    for path in paths:
        repository = inspect_repository(path)
        if any(item['path'] == repository['path'] for item in repositories):
            raise ValueError('Select each repository only once.')
        repositories.append(repository)
    return repositories


def selected_branches(value: Any, repositories: List[Dict[str, Any]]) -> Dict[str, str]:
    if not isinstance(value, dict) or any(path not in {item['path'] for item in repositories} or not isinstance(branch, str) or not branch.strip() for path, branch in value.items()):
        raise ValueError('Choose a base branch for a selected repository.')
    return value


def draft_path(identifier: str) -> Path:
    if not isinstance(identifier, str) or not re.fullmatch(r'[a-f0-9-]{36}', identifier):
        raise ValueError('Invalid integration draft.')
    return DIRECTORY / identifier / 'draft.json'


def read_draft(identifier: str) -> Dict[str, Any]:
    record = load(draft_path(identifier))
    record['context']['repositories'] = [{'path': item['path']} for item in record['context']['repositories']]
    if 'messages' not in record:
        record['messages'] = [{'id': 'initial', 'role': 'user', 'text': record['context']['request']}]
        if record.get('feedback'):
            record['messages'].append({'id': 'previous-feedback', 'role': 'user', 'text': record['feedback']})
        if record.get('proposal'):
            proposal = record['proposal']
            record['messages'].append({'id': 'previous-reply', 'role': 'assistant', 'text': proposal['summary'],
                                       'questions': proposal['questions'], 'unsupported': proposal['unsupported']})
    return record


def public(record: Dict[str, Any]) -> Dict[str, Any]:
    return {key: record[key] for key in ('id', 'status', 'context', 'proposal', 'error', 'applied', 'run_id', 'messages', 'pending_repositories') if key in record}


def action(payload: Dict[str, Any]) -> Dict[str, Any]:
    if payload.get('action') == 'inspect':
        return _action(payload)
    path = draft_path(payload.get('id'))
    with (path.parent / 'draft.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        return _action(payload)


def _action(payload: Dict[str, Any]) -> Dict[str, Any]:
    operation = payload.get('action')
    if operation == 'inspect':
        paths = payload.get('paths')
        request = payload.get('request', '')
        if not isinstance(paths, list) or not paths or len(paths) > 50 or any(not isinstance(path, str) or not Path(path).expanduser().is_absolute() for path in paths):
            raise ValueError('Select absolute local repository paths.')
        if not isinstance(request, str) or not request.strip() or len(request) > 12000:
            raise ValueError('Describe the environment you want, using up to 12,000 characters.')
        settings = read_settings()
        target = payload.get('target')
        previous = next((item for item in settings['definitions'] if item['id'] == target), None) if target else None
        if target and (not previous or previous['adapter'] != 'command'):
            raise ValueError('This assisted flow updates generic configurations only. Specialized integrations must not be replaced with a reduced recipe.')
        repositories = inspect_repositories(paths)
        record = {'id': str(uuid.uuid4()), 'status': 'review-files', 'base_revision': revision(settings), 'target': target,
                  'context': {'request': request, 'repositories': repositories, 'previous': previous,
                              'branches': selected_branches(payload.get('branches', {}), repositories)}, 'error': '',
                  'messages': [{'id': str(uuid.uuid4()), 'role': 'user', 'text': request.strip()}]}
        save(draft_path(record['id']), record)
        return public(record)
    record = read_draft(payload.get('id'))
    if operation == 'read':
        return public(record)
    if operation == 'branch':
        if record['status'] == 'running' or record.get('pending_repositories'):
            raise ValueError('Finish the reply and confirm repository changes before choosing a branch.')
        branches = selected_branches({payload.get('path'): payload.get('branch')}, record['context']['repositories'])
        if record['status'] == 'approved':
            settings = read_settings()
            current = next((item for item in settings['definitions'] if item['id'] == record['applied']), None)
            if current is None or validate(current) != record['proposal']['definition']:
                raise ValueError('The saved integration changed. Start a new conversation with its current settings.')
            record.update(target=record['applied'], base_revision=revision(settings), status='ready')
            record['context']['previous'] = current
        record['context'].setdefault('branches', {}).update(branches)
        definition = (record.get('proposal') or {}).get('definition')
        if definition:
            for project in definition['projects']:
                if project['path'] in branches:
                    project['branch'] = branches[project['path']]
            record['proposal']['definition'] = validate(definition)
        save(draft_path(record['id']), record)
        return public(record)
    if operation == 'repositories':
        paths = payload.get('paths')
        if not isinstance(paths, list) or not paths or len(paths) > 50 or any(not isinstance(path, str) or not Path(path).expanduser().is_absolute() for path in paths):
            raise ValueError('Select between 1 and 50 absolute repository paths.')
        repositories = inspect_repositories(paths)
        if repositories == record.get('pending_repositories', record['context']['repositories']):
            return public(record)
        if record['status'] == 'approved':
            settings = read_settings()
            current = next((item for item in settings['definitions'] if item['id'] == record['applied']), None)
            if current is None or validate(current) != record['proposal']['definition']:
                raise ValueError('The saved integration changed. Start a new conversation with its current settings.')
            record.update(target=record['applied'], base_revision=revision(settings))
            record['context']['previous'] = current
        record['pending_repositories'] = repositories
        record['proposal'] = None
        if record['status'] != 'running':
            record.update(status='review-files', error='')
        save(draft_path(record['id']), record)
        return public(record)
    if operation == 'generate':
        if payload.get('confirmation') is not True:
            raise ValueError('Confirm repository inspection with the configured harness.')
        if record['status'] == 'running':
            raise ValueError('Wait for the agent to finish replying, or stop its current reply.')
        feedback = payload.get('feedback', '')
        if not isinstance(feedback, str) or len(feedback) > 12000:
            raise ValueError('Use up to 12,000 characters per message.')
        if record['status'] == 'approved':
            if not feedback.strip():
                raise ValueError('Send a message to revise the saved integration.')
            settings = read_settings()
            current = next((item for item in settings['definitions'] if item['id'] == record['applied']), None)
            if current is None or validate(current) != record['proposal']['definition']:
                raise ValueError('The saved integration changed. Start a new conversation with its current settings.')
            record.update(target=record['applied'], base_revision=revision(settings))
            record['context']['previous'] = current
        accumulated_feedback = '\n'.join(filter(None, [record.get('feedback', ''), feedback]))
        if len(accumulated_feedback) > 50000:
            raise ValueError('Start a new conversation with a summary of your requirements before continuing.')
        if record.get('pending_repositories'):
            record['context']['repositories'] = record.pop('pending_repositories')
            record['context']['branches'] = {path: branch for path, branch in record['context'].get('branches', {}).items() if path in {item['path'] for item in record['context']['repositories']}}
            record['proposal'] = None
            record['messages'].append({'id': str(uuid.uuid4()), 'role': 'user',
                                       'text': 'Use this updated repository selection from now on: ' + ', '.join(item['path'] for item in record['context']['repositories']) + '. Inspect the added repositories and revise the integration proposal. Removed repositories must not be read again; their prior contents may remain in history.'})
        previous_proposal = record.get('proposal')
        if feedback.strip():
            record['messages'].append({'id': str(uuid.uuid4()), 'role': 'user', 'text': feedback.strip()})
        record['context']['repositories'] = inspect_repositories([item['path'] for item in record['context']['repositories']])
        record.update(status='running', error='', feedback=accumulated_feedback, run_id=str(uuid.uuid4()))
        save(draft_path(record['id']), record)
        schema = Path(__file__).with_name('command_schema.py').read_text()
        from infrastructure_secrets import catalog
        return {'id': record['id'], 'run_id': record['run_id'], 'context': {**record['context'], 'secrets': catalog()}, 'previous_proposal': previous_proposal, 'feedback': feedback, 'messages': record['messages'], 'schema': schema}
    if operation == 'reply':
        if record['status'] != 'running' or payload.get('run_id') != record.get('run_id'):
            raise ValueError('This reply is no longer active.')
        record['messages'].extend(payload.get('messages', []))
        record.update(status='blocked', error='')
        save(draft_path(record['id']), record)
        return public(record)
    if operation == 'fail':
        if record['status'] == 'running' and payload.get('run_id') == record.get('run_id'):
            record['messages'].extend(payload.get('messages', []))
            record.update(status='failed', error=str(payload.get('error', 'Analysis interrupted.')))
            save(draft_path(record['id']), record)
        return public(record)
    if operation == 'propose':
        if record['status'] != 'running' or payload.get('run_id') != record.get('run_id'):
            raise ValueError('This analysis is no longer active.')
        if record.get('pending_repositories'):
            record['messages'].extend(payload.get('messages', []))
            record.update(status='review-files', proposal=None, error='')
            save(draft_path(record['id']), record)
            return public(record)
        proposal = payload.get('proposal')
        if not isinstance(proposal, dict) or set(proposal) != {'summary', 'questions', 'unsupported', 'definition'} or not isinstance(proposal['summary'], str):
            raise ValueError('The agent did not return the required proposal object.')
        for key in ('questions', 'unsupported'):
            if not isinstance(proposal[key], list) or any(not isinstance(item, str) for item in proposal[key]):
                raise ValueError('Invalid proposal questions or limitations.')
        if proposal['questions'] or proposal['unsupported'] or proposal['definition'] is None:
            record.update(status='blocked', proposal=proposal)
        else:
            definition = validate(proposal['definition'])
            for project in definition['projects']:
                if project['path'] in record['context'].get('branches', {}):
                    project['branch'] = record['context']['branches'][project['path']]
            definition = validate(definition)
            if definition['adapter'] != 'command':
                raise ValueError('The authoring agent may only propose a generic command configuration.')
            selected = {repository['path'] for repository in record['context']['repositories']}
            declared = [str(Path(project['path']).expanduser().resolve()) for project in definition['projects']]
            if set(declared) != selected or len(declared) != len(selected):
                raise ValueError('The proposal must use exactly the selected repositories, once each.')
            if record['target'] and definition['id'] != record['target']:
                raise ValueError('An update must preserve the configuration ID.')
            proposal['definition'] = definition
            record.update(status='ready', proposal=proposal)
        record['messages'].extend(payload.get('messages', []))
        if not any(item.get('role') == 'assistant' and item.get('text') for item in payload.get('messages', [])):
            record['messages'].append({'id': str(uuid.uuid4()), 'role': 'assistant', 'text': proposal['summary']})
        if proposal['questions'] or proposal['unsupported']:
            record['messages'].append({'id': str(uuid.uuid4()), 'role': 'assistant', 'text': '',
                                       'questions': proposal['questions'], 'unsupported': proposal['unsupported']})
        save(draft_path(record['id']), record)
        return public(record)
    if operation == 'approve':
        if payload.get('confirmation') is not True or record['status'] != 'ready' or record.get('pending_repositories'):
            raise ValueError('Review and explicitly approve a validated proposal first.')
        previous = record['context']['repositories']
        if inspect_repositories([repository['path'] for repository in previous]) != previous:
            raise ValueError('Repository locations changed. Start a new conversation before approving.')
        settings = read_settings()
        definition = record['proposal']['definition']
        if not record['target'] and any(item['id'] == definition['id'] for item in settings['definitions']):
            raise ValueError('A configuration already uses this ID. Generate a different ID or update that configuration.')
        definitions = [definition if item['id'] == record['target'] else item for item in settings['definitions']]
        if not record['target']:
            definitions.append(definition)
        result = stack_action({'action': 'save', 'expected_revision': record['base_revision'], 'settings': {**settings, 'definitions': definitions}})
        record.update(status='approved', applied=definition['id'])
        record['messages'].append({'id': str(uuid.uuid4()), 'role': 'system',
                                   'text': 'Integration saved. No workspace or service was started.'})
        save(draft_path(record['id']), record)
        return {**public(record), 'settings': result}
    raise ValueError('Unknown integration authoring action.')


def main() -> None:
    argparse.ArgumentParser().parse_args()
    logger = logging.getLogger('integration-authoring')
    logger.setLevel(logging.INFO)
    logger.propagate = False
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter('%(message)s'))
    logger.addHandler(handler)
    try:
        result = action(json.load(sys.stdin))
    except (ValueError, OSError, KeyError, TypeError, subprocess.SubprocessError) as error:
        result = {'error': str(error)}
    logger.info(json.dumps(result))


if __name__ == '__main__':
    main()
