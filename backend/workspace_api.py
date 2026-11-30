from typing import Any, Callable, Dict, Optional


def action(payload: Dict[str, Any], workspace: str, capability: str,
           cancelled: Optional[Callable[[], bool]] = None) -> Dict[str, Any]:
    from skill_execution import action as skill_action
    return skill_action(payload, workspace=workspace, capability=capability, cancelled=cancelled)
