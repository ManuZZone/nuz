"""Private workspace filesystem and subprocess primitives."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

from brand import ROOT

def fail(message):
    raise RuntimeError(message)

def load(path):
    return json.loads(Path(path).read_text())

def save(path, obj):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    os.chmod(path.parent, 0o700)
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix='.' + path.name)
    try:
        with os.fdopen(fd, 'w') as stream:
            json.dump(obj, stream, indent=2)
            stream.write('\n')
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)

def run(args, cwd=None, env=None, input=None, check=True):
    result = subprocess.run([str(a) for a in args], cwd=cwd, env=env,
                            input=input, text=True, capture_output=True)
    if check and result.returncode:
        save(ROOT/'last-error.json', {'program':Path(str(args[0])).name,'returncode':result.returncode,'stdout':result.stdout,'stderr':result.stderr})
        # Tool output may contain secrets, SQL passwords or rendered Compose env.
        fail(f'{Path(str(args[0])).name} {str(args[1]) if len(args)>1 else ""} failed (exit {result.returncode}); output withheld to protect credentials')
    return result

def compose(path, *args):
    return run(['docker', 'compose', '-f', str(path), *args])
