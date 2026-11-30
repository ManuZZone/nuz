"""Read-only repository information for the Studio workspace header."""
import re
import subprocess
from pathlib import Path


def action(payload):
    slug = payload.get('slug')
    if not isinstance(slug, str) or not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_-]{0,80}', slug):
        raise ValueError('Invalid workspace.')
    from terminal import workspace
    root = workspace(slug)
    return {'repositories': repositories(root)}


def repositories(root):
    root = Path(root)
    candidates = [root] if (root / '.git').exists() else sorted(p for p in root.iterdir() if p.is_dir() and (p / '.git').exists())
    result = []
    for directory in candidates[:50]:
        def git(*args):
            run = subprocess.run(['git','-C',str(directory),*args], capture_output=True, text=True, timeout=3)
            return run.stdout.strip() if run.returncode == 0 else ''
        try:
            branch = git('symbolic-ref','--short','HEAD') or git('rev-parse','--short','HEAD')
            if branch:
                result.append({'name': directory.name, 'branch':branch})
        except (OSError, subprocess.TimeoutExpired):
            continue
    return result
