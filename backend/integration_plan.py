import copy
import json
import re
from typing import Any, Dict, List, Mapping

from brand import PROJECT


def interpolate(value: str, bindings: Mapping[str, str]) -> str:
    return re.sub(r'\{([^{}]+)\}', lambda match: bindings.get(match.group(1), match.group(0)), value)


def validate(plan: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(plan, dict) or plan.get('schema_version') != 1:
        raise ValueError('Unsupported integration plan version.')
    if not isinstance(plan.get('id'), str) or not re.fullmatch(r'[a-z][a-z0-9_-]*', plan['id']):
        raise ValueError('Invalid integration ID.')
    if not isinstance(plan.get('projects'), dict) or not plan['projects']:
        raise ValueError('An integration must declare its projects.')
    for project_id, project in plan['projects'].items():
        if not re.fullmatch(r'[a-z][a-z0-9_-]*', project_id) or not isinstance(project, dict):
            raise ValueError('Invalid integration project.')
        for rule in project.get('commands', []):
            if not isinstance(rule.get('command'), list) or not rule['command'] or any(not isinstance(arg, str) for arg in rule['command']):
                raise ValueError('Integration commands must be argument arrays.')
            match = rule.get('match', {})
            if set(match) - {'names', 'environment', 'normalized_environment', 'command_prefix'}:
                raise ValueError('Unknown integration command selector.')
            if 'names' in match and (not isinstance(match['names'], list) or any(not isinstance(name, str) for name in match['names'])):
                raise ValueError('Command names must be strings.')
            for selector in ('environment', 'normalized_environment'):
                if selector in match and (not isinstance(match[selector], dict) or any(not isinstance(key, str) or not isinstance(values, list) or any(not isinstance(value, str) for value in values) for key, values in match[selector].items())):
                    raise ValueError('Command environment selectors must be string lists.')
            if 'command_prefix' in match and (not isinstance(match['command_prefix'], list) or any(not isinstance(arg, str) for arg in match['command_prefix'])):
                raise ValueError('Command prefix must be an argument array.')
            if 'source_arguments' in rule:
                source = rule['source_arguments']
                replacements = source.get('replace_prefix', {})
                if type(source.get('skip')) is not int or source['skip'] < 0 or not isinstance(replacements, dict) or any(not isinstance(key, str) or not isinstance(value, str) for key, value in replacements.items()) or 'command_prefix' not in match:
                    raise ValueError('Invalid source command arguments.')
            if not isinstance(rule.get('append', []), list) or any(not isinstance(arg, str) for arg in rule.get('append', [])):
                raise ValueError('Appended command arguments must be strings.')
        environment = project.get('environment', {})
        if not isinstance(environment, dict) or any(not isinstance(key, str) or not isinstance(value, str) for key, value in environment.items()):
            raise ValueError('Integration environment values must be strings.')
    environment = plan.get('environment', {})
    if not isinstance(environment, dict) or any(not isinstance(key, str) or not isinstance(value, str) for key, value in environment.items()):
        raise ValueError('Integration environment values must be strings.')
    for step in plan.get('startup', []):
        if step.get('project') not in plan['projects'] or not isinstance(step.get('command'), list) or not step['command'] or any(not isinstance(arg, str) for arg in step['command']):
            raise ValueError('Invalid integration startup step.')
        if set(step) - {'id', 'project', 'command', 'unless'} or not isinstance(step.get('id'), str):
            raise ValueError('Invalid integration startup fields.')
        if 'unless' in step and (not isinstance(step['unless'], list) or any(not isinstance(key, str) for key in step['unless'])):
            raise ValueError('A startup condition must be a state key path.')
    ports = plan.get('ports', [])
    if not isinstance(ports, list) or any(not isinstance(port, str) or not re.fullmatch(r'[a-z][a-z0-9_-]*', port) for port in ports) or len(ports) != len(set(ports)):
        raise ValueError('Invalid integration port names.')
    resources = plan.get('resources', {})
    if not isinstance(resources, dict) or set(resources) - {'databases', 'redis'}:
        raise ValueError('Invalid integration resource declarations.')
    database_ids = set()
    for database in resources.get('databases', []):
        identifier = database.get('id')
        if not isinstance(identifier, str) or not re.fullmatch(r'[a-z][a-z0-9_]*', identifier) or identifier in database_ids:
            raise ValueError('Invalid integration database ID.')
        database_ids.add(identifier)
        extensions = database.get('extensions')
        if not isinstance(extensions, list) or any(not isinstance(extension, str) or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_-]*', extension) for extension in extensions):
            raise ValueError('Invalid integration database extensions.')
    redis_ids = resources.get('redis', [])
    if not isinstance(redis_ids, list) or any(not isinstance(identifier, str) or not re.fullmatch(r'[a-z][a-z0-9_-]*', identifier) for identifier in redis_ids) or len(redis_ids) != len(set(redis_ids)):
        raise ValueError('Invalid integration Redis allocation IDs.')
    order = plan.get('application_order', [])
    if not isinstance(order, list) or any(not isinstance(project, str) or project not in plan['projects'] for project in order) or len(order) != len(set(order)):
        raise ValueError('Invalid integration application order.')
    foreground = plan.get('foreground_services', [])
    if not isinstance(foreground, list) or any(not isinstance(name, str) for name in foreground):
        raise ValueError('Invalid integration foreground service names.')
    return copy.deepcopy(plan)


def load(identifier: str) -> Dict[str, Any]:
    if not isinstance(identifier, str) or not re.fullmatch(r'[a-z][a-z0-9_-]*', identifier):
        raise ValueError('Invalid integration ID.')
    path = PROJECT / 'integrations' / (identifier + '.json')
    plan = validate(json.loads(path.read_text()))
    if plan['id'] != identifier:
        raise ValueError('Integration ID does not match its file.')
    return plan


def matches(rule: Dict[str, Any], name: str, service: Dict[str, Any]) -> bool:
    match = rule.get('match', {})
    if 'names' in match and name not in match['names']:
        return False
    for key, values in match.get('environment', {}).items():
        if service.get('environment', {}).get(key) not in values:
            return False
    for key, values in match.get('normalized_environment', {}).items():
        if str(service.get('environment', {}).get(key, '')).strip().lower() not in values:
            return False
    if 'command_prefix' in match:
        command = service.get('command')
        prefix = match['command_prefix']
        if not isinstance(command, list) or command[:len(prefix)] != prefix:
            return False
    return True


def service_command(plan: Dict[str, Any], project: str, name: str,
                    service: Dict[str, Any], bindings: Mapping[str, str]) -> List[str]:
    for rule in plan['projects'][project].get('commands', []):
        if not matches(rule, name, service):
            continue
        args = list(rule['command'])
        if 'source_arguments' in rule:
            source = rule['source_arguments']
            for argument in service['command'][source['skip']:]:
                replacement = next((value for prefix, value in source.get('replace_prefix', {}).items() if argument.startswith(prefix)), argument)
                args.append(replacement)
        args.extend(rule.get('append', []))
        return [interpolate(argument, bindings) for argument in args]
    raise ValueError('Unsupported ' + project + ' service: ' + name)


def environment(plan: Dict[str, Any], project: str,
                bindings: Mapping[str, str]) -> Dict[str, str]:
    values = {**plan.get('environment', {}), **plan['projects'][project].get('environment', {})}
    return {key: interpolate(value, bindings) for key, value in values.items()}


def startup_steps(plan: Dict[str, Any], state: Dict[str, Any]) -> List[Dict[str, Any]]:
    steps = []
    for step in plan.get('startup', []):
        value: Any = state
        for key in step.get('unless', []):
            value = value.get(key) if isinstance(value, dict) else None
        if step.get('unless') and value:
            continue
        steps.append(copy.deepcopy(step))
    return steps
