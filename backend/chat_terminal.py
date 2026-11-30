"""Attach a application terminal tab to the chat's live Codex server and exact thread."""
import shlex
from pathlib import Path
from brand import RESOURCE_PREFIX
from terminal import workspace
from terminal_client import control


def open_chat(slug, socket_path, thread_id, existing_pane='', title='Chat 1', focus='1', executable='codex'):
    cwd = workspace(slug)
    socket = Path(socket_path)
    if not socket.is_socket():
        raise ValueError('The chat connection is no longer available. Reconnect the chat.')
    name = RESOURCE_PREFIX + '-' + slug
    panes = control(name, 'pane', 'list')['panes']
    if existing_pane and any(p['pane_id'] == existing_pane for p in panes):
        pane = next(p for p in panes if p['pane_id'] == existing_pane)
        if focus == '1':
            control(name, 'tab', 'focus', pane['tab_id'])
        return {'pane_id':existing_pane,'thread_id':thread_id}
    matches = [p for p in panes if Path(p.get('cwd', '')).resolve() == cwd]
    if not matches:
        raise ValueError('Open the workspace Terminal once, then retry.')
    workspace_id = matches[0]['workspace_id']
    label = title[:80] + ' · ' + slug
    args = ['tab', 'create', '--workspace', workspace_id, '--cwd', str(cwd), '--label', label]
    if focus == '1':
        args.append('--focus')
    created = control(name, *args)
    pane_id = created['root_pane']['pane_id']
    # Attach to the same server and thread with the configured executable.
    command = shlex.join([executable, 'resume', thread_id, '--remote', 'unix://' + str(socket)])
    control(name, 'pane', 'run', pane_id, command)
    return {'pane_id':pane_id,'thread_id':thread_id}


def open_command(slug, command, existing_pane='', title='Harness', focus='1'):
    """Execute an explicitly configured shell command once in a workspace application terminal tab."""
    cwd = workspace(slug)
    name = RESOURCE_PREFIX + '-' + slug
    panes = control(name, 'pane', 'list')['panes']
    if existing_pane:
        pane = next((p for p in panes if p['pane_id'] == existing_pane), None)
        if pane:
            if focus == '1':
                control(name, 'tab', 'focus', pane['tab_id'])
            return {'pane_id': existing_pane}
        # A lost tab is never automatically recreated: the command may have side effects.
        raise ValueError('The harness tab was closed. Create a new session to run the command again.')
    matches = [p for p in panes if Path(p.get('cwd', '')).resolve() == cwd]
    if not matches:
        raise ValueError('Workspace terminal is not ready yet. Retry in a moment.')
    args = ['tab', 'create', '--workspace', matches[0]['workspace_id'], '--cwd', str(cwd), '--label', title[:80] + ' · ' + slug]
    if focus == '1':
        args.append('--focus')
    created = control(name, *args)
    pane_id = created['root_pane']['pane_id']
    try:
        # application terminal sends this exact command to its interactive shell, with aliases supported.
        control(name, 'pane', 'run', pane_id, command)
    except Exception as error:
        # Return the allocated pane so a retry cannot execute the command twice.
        return {'pane_id': pane_id, 'error': str(error)}
    return {'pane_id': pane_id}


def close_chat_pane(slug, pane_id):
    """Close only the stored conversation pane, after verifying its workspace."""
    if not pane_id:
        return
    cwd = workspace(slug)
    name = RESOURCE_PREFIX + '-' + slug
    panes = control(name, 'pane', 'list')['panes']
    pane = next((p for p in panes if p['pane_id'] == pane_id), None)
    if not pane:
        return
    if Path(pane.get('cwd', '')).resolve() != cwd:
        raise ValueError('The chat terminal no longer belongs to this workspace.')
    control(name, 'pane', 'close', pane_id)
