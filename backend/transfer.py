from brand import RESOURCE_PREFIX
"""Portable source bundles: no runtime, credentials, application code or Git actions."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import tarfile
import tempfile
from brand import PROJECT

SKIP = {'.git', '.codex', '.env', '__pycache__', 'node_modules', '.svelte-kit', 'build', 'dist', '.DS_Store', '.pytest_cache', 'agents'}


def sources(root):
    entries = json.loads((root / 'distribution.json').read_text())
    for name in entries:
        entry = root / name
        if entry.is_symlink():
            continue
        if entry.is_file():
            yield entry
            continue
        for parent, dirs, files in os.walk(entry, followlinks=False):
            dirs[:] = sorted(d for d in dirs if d not in SKIP and not (Path(parent)/d).is_symlink())
            for name in sorted(files):
                file = Path(parent)/name
                if file.is_symlink() or name in SKIP or name.startswith('.env') or name.endswith(('.log', '.pyc', '.pem', '.key', '.pre-setup')):
                    continue
                yield file


def export_bundle(destination):
    destination = Path(destination).expanduser().absolute()
    if destination.exists():
        raise ValueError('Destination already exists; choose a new archive path.')
    files = list(sources(PROJECT))
    with tempfile.TemporaryDirectory(prefix=f'{RESOURCE_PREFIX}-export-') as temp:
        stage = Path(temp)
        hashes = {}
        for source in files:
            relative = source.relative_to(PROJECT)
            target = stage/relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
            target.chmod(0o755 if source.stat().st_mode & 0o111 else 0o644)
        for file in stage.rglob('*'):
            if file.is_file():
                hashes[file.relative_to(stage).as_posix()] = hashlib.sha256(file.read_bytes()).hexdigest()
        (stage/'bundle.json').write_text(json.dumps({'schema_version':1,'type':'project','files':hashes,
            'excluded':['runtime','credentials','application repositories','worktrees','databases','R2 objects'],
            'platform':'macOS; other platforms not certified'},indent=2))
        destination.parent.mkdir(parents=True,exist_ok=True)
        try:
            with destination.open('xb') as output:
                os.chmod(destination,0o600)
                with tarfile.open(fileobj=output,mode='w:gz') as archive:
                    for file in sorted(stage.rglob('*')):
                        if file.is_file():archive.add(file,arcname=file.relative_to(stage).as_posix(),recursive=False)
        except Exception:
            destination.unlink(missing_ok=True)
            raise
    return {'archive':str(destination),'files':len(hashes),'credentials_included':False}


def inspect_bundle(archive):
    with tarfile.open(archive, 'r:gz') as tar:
        members = tar.getmembers()
        seen = set(); total = 0
        for member in members:
            p = PurePosixPath(member.name)
            if not member.isfile() or p.is_absolute() or '..' in p.parts or '\\' in member.name or member.name in seen or p.as_posix() != member.name or not p.parts:
                raise ValueError('Unsafe or duplicate archive entry.')
            if member.size > 64*1024*1024:
                raise ValueError('Archive member exceeds source-bundle limit.')
            total += member.size
            if total > 256*1024*1024 or len(members) > 20000:
                raise ValueError('Archive exceeds source-bundle limits.')
            seen.add(member.name)
        if 'bundle.json' not in seen:
            raise ValueError('Not an workspace project bundle.')
        manifest = json.load(tar.extractfile('bundle.json'))
        if manifest.get('schema_version') != 1 or manifest.get('type') not in ('project', 'workspace-project', 'workspace-project'):
            raise ValueError('Unsupported project bundle.')
        if set(manifest.get('files',{})) != seen-{'bundle.json'}:
            raise ValueError('Archive manifest does not match its contents.')
        for name, digest in manifest['files'].items():
            if hashlib.sha256(tar.extractfile(name).read()).hexdigest() != digest:
                raise ValueError('Archive checksum mismatch.')
        return manifest


def _import_bundle(archive, destination, apply=False):
    archive = Path(archive).expanduser()
    destination = Path(destination).expanduser().absolute()
    manifest = inspect_bundle(archive)
    if destination.exists() or destination.is_symlink():
        raise ValueError('Import requires a new destination directory; existing files are never overwritten.')
    result = {'destination':str(destination),'files':len(manifest['files']),'applied':False,
              'next':'Review the bundle source, then follow README.md to build or install. Configure project paths and credentials separately.'}
    if apply:
        destination.parent.mkdir(parents=True,exist_ok=True)
        stage = Path(tempfile.mkdtemp(prefix='.import-',dir=destination.parent))
        try:
            with tarfile.open(archive,'r:gz') as tar:
                for member in tar.getmembers():
                    file = stage/member.name
                    file.parent.mkdir(parents=True,exist_ok=True)
                    with tar.extractfile(member) as source, file.open('xb') as target:
                        shutil.copyfileobj(source,target)
                    file.chmod(0o755 if member.mode & 0o111 else 0o600)
            # Revalidate copied content in case the input archive changed during import.
            for name, digest in manifest['files'].items():
                if hashlib.sha256((stage/name).read_bytes()).hexdigest()!=digest:
                    raise ValueError('Archive changed during import.')
            if destination.exists():raise ValueError('Destination appeared during import.')
            stage.rename(destination)
        finally:
            if stage.exists():shutil.rmtree(stage)
        result['applied']=True
    return result


def import_bundle(archive, destination, apply=False):
    # Work from a private snapshot: the caller may replace the original archive
    # between validation and extraction. Never reopen unvalidated input.
    archive = Path(archive).expanduser()
    if archive.stat().st_size > 256*1024*1024:
        raise ValueError('Archive exceeds source-bundle limits.')
    with tempfile.TemporaryDirectory(prefix=f'{RESOURCE_PREFIX}-import-check-') as tmp:
        frozen = Path(tmp)/'bundle.tar.gz'
        shutil.copyfile(archive, frozen)
        return _import_bundle(frozen, destination, apply)
