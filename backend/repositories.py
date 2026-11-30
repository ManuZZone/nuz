"""Read repository metadata without loading a stack-specific configuration."""
from pathlib import Path


def branches(root: str) -> dict:
    import subprocess
    if not isinstance(root,str) or not root.strip():raise ValueError('Enter a repository path.')
    path=Path(root).expanduser()
    if not path.is_absolute() or not path.is_dir():raise ValueError('Choose an existing absolute repository path.')
    try:
        check=subprocess.run(['git','-C',str(path),'rev-parse','--show-toplevel'],capture_output=True,text=True,timeout=5)
        if check.returncode or Path(check.stdout.strip()).resolve()!=path.resolve():
            raise ValueError('Choose the root of a Git repository.')
        result=subprocess.run(['git','-C',str(path),'for-each-ref','--format=%(refname) %(symref)','refs/heads/','refs/remotes/origin/'],capture_output=True,text=True,timeout=5)
    except subprocess.TimeoutExpired:
        raise ValueError('Git branch lookup timed out.')
    if result.returncode:raise ValueError('Could not read repository branches.')
    names=set()
    for line in result.stdout.splitlines():
        ref,_,symbolic=line.partition(' ')
        if symbolic:continue
        for prefix in ('refs/heads/','refs/remotes/origin/'):
            if ref.startswith(prefix):names.add(ref[len(prefix):])
    values=sorted(names)
    return {'branches':values,'default':'dev' if 'dev' in names else (values[0] if values else '')}

