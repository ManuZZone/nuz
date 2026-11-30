"""Application settings independent of any stack adapter."""
import json
import os
from pathlib import Path
import shutil
import subprocess
from typing import Any, Dict, List, Optional
from brand import PROJECT, ROOT

CONFIG = ROOT / 'settings.json'
DEFAULTS = {'schema_version': 1, 'shell': '/bin/zsh'}


def read(path: Optional[Path] = None) -> Dict[str, Any]:
    source = path or CONFIG
    values = {**DEFAULTS, **(json.loads(source.read_text()) if source.exists() else {})}
    if not isinstance(values['shell'], str) or not values['shell']:
        raise ValueError('Configure a shell executable.')
    return values


def path(value: str) -> Path:
    result = Path(value).expanduser()
    return (result if result.is_absolute() else PROJECT / result).resolve()


def shell_argv(command: Optional[str] = None) -> List[str]:
    executable = shutil.which(read()['shell'])
    if not executable:
        raise ValueError('Configured shell is unavailable.')
    return [executable, '-ilc', command] if command is not None else [executable, '-il']


def worktree_git_directories(workspace: Path, repositories: Dict[str, str]) -> List[str]:
    """Resolve only Git metadata belonging to the configured workspace repos."""
    directories = []
    for name in repositories.values():
        repo = Path(workspace).resolve() / name
        if not (repo / '.git').exists():
            continue
        try:
            result = subprocess.run(
                ['git', '-C', str(repo), 'rev-parse', '--path-format=absolute',
                 '--git-dir', '--git-common-dir'],
                check=True, capture_output=True, text=True, timeout=10,
            )
        except (OSError, subprocess.SubprocessError) as exc:
            raise ValueError('Cannot resolve workspace Git metadata directories.') from exc
        for line in result.stdout.splitlines():
            directory = str(Path(line).resolve())
            if directory not in directories:
                directories.append(directory)
    return directories



def portable(data: Dict[str, Any]) -> Dict[str, Any]:
    return {key: data[key] for key in DEFAULTS}
