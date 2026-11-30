"""Control the PTY owner started by the desktop runtime."""
import json
import os
from typing import Any, Dict
from urllib.request import Request, urlopen


def action(payload: Dict[str, Any]) -> Dict[str, Any]:
    request = Request(os.environ['WORKSPACE_RUNTIME_URL'] + '/api/terminal',
                      data=json.dumps(payload).encode(),
                      headers={'Content-Type': 'application/json',
                               'Authorization': 'Bearer ' + os.environ['WORKSPACE_RUNTIME_TOKEN']})
    with urlopen(request, timeout=15) as response:
        return json.load(response)


def control(name: str, *arguments: str) -> Dict[str, Any]:
    return action({'action': 'control', 'name': name, 'arguments': list(arguments)})
