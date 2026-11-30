"""Coordinate command workspace teardown with its dashboard agent owners."""
import json
import socket
from pathlib import Path
from common import load,save


def close_agents(root,stack,alive):
    marker=Path(stack['directory'])/'deleting.json'
    save(marker,{'slug':stack['slug'],'revision':stack['revision']})
    directory=root/'agent-owners'/stack['slug']
    for path in directory.glob('*.json'):
        owner=load(path)
        if not alive(owner):
            recover_owner(root,stack,owner,alive)
            continue
        address=owner.get('socket','')
        if not address.startswith('/tmp/owner-') or not address.endswith('.sock'):raise ValueError('Invalid agent owner socket.')
        with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as connection:
            connection.settimeout(35)
            try:
                connection.connect(address)
                connection.sendall((json.dumps({'action':'close','slug':stack['slug']})+'\n').encode())
                data=b''
                while b'\n' not in data and len(data)<4096:
                    chunk=connection.recv(4096)
                    if not chunk:break
                    data+=chunk
                if json.loads(data).get('closed') is not True:raise ValueError('Agent owner could not close workspace sessions.')
            except (OSError,json.JSONDecodeError) as error:
                raise ValueError('Agent cleanup was not confirmed. Workspace files preserved.') from error



def remove_chat_files(root,slug):
    """Exact workspace + UUID chat identities only; never a loose slug prefix."""
    import re
    import shutil
    key=re.escape(slug)+r'(?:--[a-f0-9-]{36})?'
    files=re.compile(key+r'\.(?:json|jsonl|pi\.jsonl|terminal\.json|chats\.json)(?:\.(?:[a-f0-9-]{36}\.)?tmp)?$')
    uploads=re.compile(key+r'$')
    chat=root/'chat'
    for path in chat.glob('*'):
        if files.fullmatch(path.name) and (path.is_file() or path.is_symlink()):path.unlink()
    for path in (chat/'uploads').glob('*'):
        if uploads.fullmatch(path.name):
            if path.is_symlink():path.unlink()
            elif path.is_dir():shutil.rmtree(path)


def release_agents(root,stack):
    """Release agent owners after cleanup completes or fails."""
    marker=Path(stack['directory'])/'deleting.json'
    marker.unlink(missing_ok=True)
    for path in (root/'agent-owners'/stack['slug']).glob('*.json'):
        owner=load(path)
        try:
            with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as connection:
                connection.settimeout(2);connection.connect(owner['socket'])
                connection.sendall((json.dumps({'action':'release','slug':stack['slug']})+'\n').encode());connection.recv(4096)
        except (OSError,KeyError):pass


def recover_owner(root,stack,owner,alive):
    """Recover only journaled processes with matching OS identity and workspace."""
    import os
    import signal
    import time
    if owner.get('version')!=2:raise ValueError('Legacy agent owner requires explicit session recovery.')
    records=[load(path) for path in (root/'agent-owners'/stack['slug']/str(owner['pid'])).glob('*.json')]
    for record in records:
        if record.get('slug')!=stack['slug'] or record.get('revision')!=stack['revision'] or record.get('owner')!=owner['pid']:raise ValueError('Agent ownership mismatch; workspace preserved.')
        if record.get('status')!='started':raise ValueError('Agent registration was interrupted; inspect its process before cleanup.')
        if record.get('group')!=record.get('pid') or type(record.get('pid')) is not int or record['pid']<=1:raise ValueError('Invalid agent process group.')
    for record in records:
        if not alive(record):continue
        os.killpg(record['group'],signal.SIGTERM)
        deadline=time.monotonic()+3
        while alive(record) and time.monotonic()<deadline:time.sleep(.05)
        if alive(record):os.killpg(record['group'],signal.SIGKILL)
        deadline=time.monotonic()+3
        while alive(record) and time.monotonic()<deadline:time.sleep(.05)
        if alive(record):raise ValueError('Orphan agent did not stop; workspace preserved.')
