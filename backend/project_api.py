"""Repository metadata and adapter-owned project settings."""
from typing import Any, Dict


def action(payload: Dict[str, Any]) -> Dict[str, Any]:
    if payload.get("action") == "branches":
        from repositories import branches
        return branches(payload.get("path"))
    from adapter_registry import default_adapter, get_adapter
    identifier = payload.get("adapter") or default_adapter()
    return get_adapter(identifier).project_action(payload)
