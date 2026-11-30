"""Load installed adapters from the installation manifest, never from workspace input."""
import importlib
import json
from functools import lru_cache
from typing import Any, Dict, List
from brand import PROJECT


@lru_cache(maxsize=1)
def manifest() -> Dict[str, Any]:
    return json.loads((PROJECT / 'adapters.json').read_text())


def descriptors() -> List[Dict[str, Any]]:
    return manifest()['adapters']


def descriptor(identifier: str) -> Dict[str, Any]:
    for entry in descriptors():
        if entry['id'] == identifier:
            return entry
    raise ValueError('Unsupported stack adapter: ' + str(identifier))


@lru_cache(maxsize=None)
def get_adapter(identifier: str) -> Any:
    entry = descriptor(identifier)
    module, factory = entry['factory'].split(':')
    return getattr(importlib.import_module(module), factory)()


def default_adapter() -> str:
    return manifest()['default']


def resolve(stack: Dict[str, Any]) -> Any:
    identifier = stack.get('adapter')
    if not identifier or identifier not in {entry['id'] for entry in descriptors()}:
        raise ValueError('This workspace belongs to an unsupported runtime. Its files were not changed.')
    return get_adapter(identifier)
