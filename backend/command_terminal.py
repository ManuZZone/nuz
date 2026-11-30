"""Resolve the terminal transport owned by the desktop application."""
import os
from typing import Dict
from command_runtime import get


def ensure(slug: str) -> Dict[str, str]:
    get(slug)
    origin = os.environ['WORKSPACE_WEB_ORIGIN']
    return {'websocket': origin.replace('http://', 'ws://', 1) + '/api/terminal/ws'}
