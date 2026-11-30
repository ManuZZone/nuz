"""Adapter-neutral diagnostic dispatch; never starts a workspace."""
import json
import logging
import os
import subprocess
import sys
from typing import List, Optional


def probe(argv: List[str], timeout: int = 8) -> Optional[subprocess.CompletedProcess]:
    try:
        return subprocess.run(argv, capture_output=True, text=True, timeout=timeout,
                              env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'})
    except (OSError, subprocess.TimeoutExpired):
        return None


def checks() -> list:
    from stack_settings import read
    from adapter_registry import default_adapter, get_adapter
    settings = read()
    definition = next((item for item in settings['definitions'] if item['id'] == settings['default']), None)
    return get_adapter(default_adapter()).diagnostics(definition or {'projects': [], 'services': []})


def main(as_json: bool = False) -> int:
    rows = checks()
    if as_json:
        output = logging.getLogger('diagnostic-output')
        output.propagate = False
        handler = logging.StreamHandler(sys.stdout)
        output.addHandler(handler)
        output.setLevel(logging.INFO)
        try:
            output.info(json.dumps({'schema_version': 1, 'checks': rows}, indent=2))
        finally:
            output.removeHandler(handler)
    else:
        for row in rows:
            logging.info('%s %s: %s', row['status'].upper(), row['name'], row['message'])
    return int(any(row['status'] == 'error' for row in rows))
