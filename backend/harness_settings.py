"""Resolve the shared harness selection for new agent work."""
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from common import ROOT, load

HARNESS_FILE = ROOT / 'harness-settings.json'


def harness_executable(kind: str, executable: Optional[str]) -> str:
    roots = (ROOT, ROOT.parent) if ROOT.name == 'development' else (ROOT,)
    if not executable or any(Path(executable) == root / 'agents/node_modules/.bin' / kind for root in roots):
        return kind
    return executable


def selected_harness() -> Dict[str, Any]:
    settings = load(HARNESS_FILE) if HARNESS_FILE.exists() else {}
    identifier = settings.get('defaultId', 'pi')
    if identifier == 'codex':
        identifier = 'pi'
    available = {'pi': {'id': 'pi', 'kind': 'pi'}}
    if identifier not in available:
        raise ValueError('The selected harness adapter is not available. Check Harness settings.')
    stored = next((item for item in settings.get('harnesses', []) if item.get('id') == identifier), {})
    return {**available[identifier], 'executable': harness_executable(identifier, stored.get('executable'))}

def development_terminal_command() -> Tuple[str, List[str]]:
    settings = load(HARNESS_FILE) if HARNESS_FILE.exists() else {}
    default_id = settings.get('defaultId', 'pi')
    if not settings.get('version') and default_id == 'codex':
        default_id = 'pi'
    identifier = settings.get('defaultProfileId', default_id)
    profile = next((item for item in settings.get('harnesses', []) if item['id'] == identifier), {})
    kind = profile.get('kind', identifier)
    if kind != 'pi':
        profile = next((item for item in settings.get('harnesses', []) if item.get('id') == 'pi'), {})
        kind = 'pi'
    executable = harness_executable(kind, profile.get('executable'))
    name = 'Agent' if profile.get('id', 'pi') == 'pi' else profile.get('name') or 'Agent'
    return name, [executable, *profile.get('args', [])]
