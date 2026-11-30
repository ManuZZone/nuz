"""Root dotenv editing and startup snapshots shared by related Git worktrees."""
import hashlib
import io
import os
from pathlib import Path
import re
import sys
import tempfile
from config import PROJECT
sys.path.insert(0, str(PROJECT / 'vendor/python'))
from dotenv import dotenv_values
from dotenv.parser import parse_stream

LIMIT = 256 * 1024

def parse(content):
    if not isinstance(content, str) or '\0' in content or len(content.encode()) > LIMIT:
        raise ValueError('Invalid .env content (maximum 256 KB).')
    for binding in parse_stream(io.StringIO(content)):
        if binding.error or (binding.key is not None and not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', binding.key)):
            raise ValueError(f'Invalid .env syntax on line {binding.original.line}.')
    # Preserve literals; never source a file or expand shell commands/host secrets.
    return {k:v for k,v in dotenv_values(stream=io.StringIO(content), interpolate=False).items() if v is not None}

def env_path(project):
    root = Path(project['path']).resolve()
    env = root / '.env'
    if env.is_symlink() or (env.exists() and not env.is_file()):
        raise ValueError('The .env must be a regular file, not a symlink.')
    if not root.is_dir():
        raise ValueError('Project root is unavailable.')
    return env

def read_env(project):
    path = env_path(project)
    exists = path.exists()
    with path.open('rb') if exists else io.BytesIO() as stream:
        raw = stream.read(LIMIT + 1)
    if len(raw) > LIMIT:raise ValueError('The .env file exceeds 256 KB.')
    return {'path':str(path),'exists':exists,'content':raw.decode('utf-8'),
            'revision':hashlib.sha256((b'present:' if exists else b'missing:')+raw).hexdigest()}

def write_env(project, payload):
    if payload.get('confirmation') is not True:raise ValueError('Confirm writing the project .env.')
    content=payload.get('content');parse(content)
    current=read_env(project)
    if payload.get('revision') != current['revision']:raise ValueError('The .env changed on disk. Reload it before saving.')
    path=env_path(project)
    fd, temporary=tempfile.mkstemp(dir=path.parent,prefix='.env-')
    try:
        with os.fdopen(fd,'w') as stream:stream.write(content)
        os.replace(temporary,path)
    finally:
        if os.path.exists(temporary):os.unlink(temporary)
    return {**read_env(project),'message':'Saved to the project .env. Restart affected stacks to apply; preview builds need a rebuild.'}
