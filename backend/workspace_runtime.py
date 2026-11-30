"""External application runtimes; source repositories are read-only inputs."""
from pathlib import Path
import threading
import json
import hashlib
import subprocess
import sys
from typing import Any, Dict

from common import load, save
from frontend import snapshot, _mirror_once, _POLL_SECONDS, _excluded


def paths(stack: Dict[str, Any], project: str) -> Dict[str, Path]:
    directory = Path(stack['directory']).resolve()
    return {'runtime': directory / 'runtime' / project, 'build': directory / 'build' / project,
            'setup': Path(stack['worktree']).resolve() / '.nuz', 'directory': directory}


def prepare(stack: Dict[str, Any]) -> Dict[str, Any]:
    from command_runtime import alive, process_state
    if alive(process_state(stack).get('supervisor')):
        raise ValueError('Stop workspace services before preparing runtime copies.')
    manifest_path = Path(stack['directory']) / 'runtime-sources.json'
    manifests = load(manifest_path) if manifest_path.exists() else {}
    result = {}
    for project, source_path in stack['sources'].items():
        source = Path(source_path)
        target = paths(stack, project)['runtime']
        if not target.exists():
            snapshot(source, target)
        previous = {Path(key): tuple(value) for key, value in manifests.get(project, {}).items()}
        current = _mirror_once(source, target, previous)
        manifests[project] = {str(key): value for key, value in current.items()}
        result[project] = {key: str(value) for key, value in paths(stack, project).items()}
    save(manifest_path, manifests)
    return {'ok': True, 'paths': result, 'policy': 'Run dependency installation, builds, migrations and applications in runtime/build paths. Never patch application source as part of preparation.'}


def protected_command(stack: Dict[str, Any], argv: list[str]) -> list[str]:
    if sys.platform != 'darwin':
        return argv
    rules = ['(version 1)', '(allow default)']
    for project in stack['definition']['projects']:
        for root in (Path(project['path']).expanduser().resolve(), Path(stack['sources'][project['id']]).resolve()):
            rules.append('(deny file-write* (subpath ' + json.dumps(str(root)) + '))')
    profile = Path(stack['directory']) / 'source-protection.sb'
    profile.write_text('\n'.join(rules) + '\n')
    profile.chmod(0o600)
    return ['/usr/bin/sandbox-exec', '-f', str(profile), *argv]


def source_integrity(stack: Dict[str, Any]) -> Dict[str, Any]:
    if not (Path(stack['directory']) / 'runtime-sources.json').exists():
        return {'ok': True}
    modified = []
    for project, source_path in stack['sources'].items():
        source = Path(source_path)
        runtime = paths(stack, project)['runtime']
        tracked = subprocess.run(['git', '-C', str(source), 'ls-files', '-z'], capture_output=True, text=True, check=True).stdout
        for name in filter(None, tracked.split('\0')):
            if _excluded(Path(name), include_dependencies=False, mirror=True):
                continue
            original, copied = source / name, runtime / name
            if original.exists() != copied.exists():
                modified.append(project + '/' + name)
            elif original.is_file() and (not copied.is_file() or hashlib.sha256(original.read_bytes()).digest() != hashlib.sha256(copied.read_bytes()).digest()):
                modified.append(project + '/' + name)
    return {'ok': not modified, 'modified': modified}


def follow(stack: Dict[str, Any], stop: threading.Event, errors: list[Exception]) -> None:
    manifest_path = Path(stack['directory']) / 'runtime-sources.json'
    if not manifest_path.exists():
        return
    manifests = load(manifest_path)
    previous = {project: {Path(key): tuple(value) for key, value in files.items()} for project, files in manifests.items()}
    while not stop.wait(_POLL_SECONDS):
        try:
            for project, manifest in previous.items():
                previous[project] = _mirror_once(Path(stack['sources'][project]), paths(stack, project)['runtime'], manifest)
        except (OSError, ValueError, RuntimeError) as error:
            errors.append(error)
            return
    save(manifest_path, {project: {str(key): value for key, value in files.items()} for project, files in previous.items()})
