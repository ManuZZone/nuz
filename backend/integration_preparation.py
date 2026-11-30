"""Reusable, non-secret preparation context owned by an integration."""
import fcntl
from typing import Any, Dict

from common import ROOT, save
from stack_settings import STORE, read, revision


def context(stack: Dict[str, Any]) -> Dict[str, str]:
    identifier = stack['definition']['id']
    definition = next((item for item in read()['definitions'] if item['id'] == identifier), None)
    if definition is None:
        raise ValueError('The workspace integration no longer exists.')
    content = definition.get('preparation', '')
    return {'integration': identifier, 'content': content, 'revision': revision(content)}


def update(stack: Dict[str, Any], content: str, expected_revision: str) -> Dict[str, str]:
    if not isinstance(content, str) or not content.strip():
        raise ValueError('Provide preparation references and policies, not secret values.')
    with (ROOT / 'stack-definitions.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        current = context(stack)
        if current['revision'] != expected_revision:
            raise ValueError('Integration preparation changed. Inspect it again before saving.')
        settings = read()
        definition = next(item for item in settings['definitions'] if item['id'] == current['integration'])
        definition['preparation'] = content
        save(STORE, settings)
    return {'integration': current['integration'], 'content': content, 'revision': revision(content)}


def prompt(stack: Dict[str, Any]) -> str:
    saved = context(stack)
    return ('\n\n## Persistent integration preparation\n'
            'Use the current integration preparation returned by nuz_workspace inspect before preparing or restoring this workspace. '
            'NuZ host capabilities infrastructure, runtime and routes own shared Docker services, isolated allocations, source copies and nginx routing. Use these capabilities instead of reproducing infrastructure implementations in generated scripts. Dependencies, builds and application execution belong in {runtime}/{build}; generated integration scripts and private environment files belong in {setup}. During preparation never modify application source in the repositories or in runtime copies, never patch next.config, and never patch platform-specific readiness code. Use supported environment switches and external routing; if an application truly cannot run unmodified, report that concrete blocker. '
            'It is shared configuration, not a readiness receipt. It supplements the frozen skill with approved references and policies. '
            'Read the explicitly referenced configuration privately; never print credentials, private file contents or secret URLs into chat or logs. '
            'Verify ownership and actual state, reuse existing shared resources, and resume this workspace using its recorded private resources. '
            'Do not recreate resources, rotate credentials, re-import seed data or reset users merely because preparation is retried. '
            'Other workspaces remain off limits. Shared-resource changes still require confirmation. '
            'On first preparation, discover existing configuration and create only missing authorized resources through the declared operations. '
            'Persist reusable non-secret references, resource ownership and seed/admin policies with nuz_workspace save_preparation, '
            'using preparation.revision from inspect as expected_revision. Keep workspace-specific passwords and allocation receipts private to the workspace, '
            'not in this shared context. Preserve existing references when adding discoveries. '
            'When the user tunes these settings, save the agreed changes to the integration rather than only mentioning them in chat. '
            'If a referenced resource is missing, repair it according to its saved policy; ask only for genuinely new authority or unavailable inputs.\n\n'
            + (saved['content'] or 'No preparation context saved yet. Establish it once from repository evidence and authorized configuration, then persist it for subsequent workspaces.'))
