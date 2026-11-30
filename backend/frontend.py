"""Private webapp snapshot, build, and foreground runner support."""
from __future__ import annotations
from brand import RESOURCE_PREFIX

import hashlib
import os
import shutil
import signal
import subprocess
import threading
import time
from pathlib import Path
from typing import Any

from common import fail, run

_EXCLUDED_DIRS = {
    ".git",
    ".next",
    ".venv",
    ".turbo",
    ".cache",
    ".parcel-cache",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    ".swc",
    "__pycache__",
}
_DEPENDENCY_DIRS = {"node_modules"}
_INSTALL_MARKER = f".{RESOURCE_PREFIX}-bun-lock.sha256"
_GENERATED_MIRROR_FILES = {"next-env.d.ts", "tsconfig.tsbuildinfo", _INSTALL_MARKER}
_POLL_SECONDS = 0.4


def _is_secret_name(name: str) -> bool:
    lower = name.lower()
    return (
        lower == ".env"
        or lower.startswith(".env.")
        or lower in {"secrets.env", "secret.env", "credentials.env"}
    )


def _excluded(rel: Path, include_dependencies: bool, mirror: bool = False) -> bool:
    parts = rel.parts
    if any(part in _EXCLUDED_DIRS for part in parts):
        return True
    if not include_dependencies and any(part in _DEPENDENCY_DIRS for part in parts):
        return True
    if any(_is_secret_name(part) for part in parts):
        return True
    if mirror and rel.name in _GENERATED_MIRROR_FILES:
        return True
    return False


def _safe_link_target(source_root: Path, link: Path) -> bool:
    try:
        target = (link.parent / os.readlink(link)).resolve(strict=False)
        target.relative_to(source_root.resolve())
        return True
    except (OSError, RuntimeError, ValueError):
        return False
def _snapshot_link_target(source_root: Path, src: Path, dst: Path) -> str:
    raw = os.readlink(src)
    if not os.path.isabs(raw):
        return raw
    resolved = Path(raw).resolve(strict=False)
    relative_target = resolved.relative_to(source_root.resolve())
    destination_root = dst.parents[len(src.relative_to(source_root).parts) - 1]
    mapped_target = destination_root / relative_target
    return os.path.relpath(mapped_target, dst.parent)



def _copy_entry(source_root: Path, src: Path, dst: Path) -> None:
    if src.is_symlink():
        if not _safe_link_target(source_root, src):
            fail(f"refusing unsafe symlink in webapp source: {src.relative_to(source_root)}")
        dst.parent.mkdir(parents=True, exist_ok=True)
        target = _snapshot_link_target(source_root, src, dst)
        if dst.is_symlink() and os.readlink(dst) == target:
            return
        _remove_runtime_entry(dst)
        dst.symlink_to(target, target_is_directory=src.resolve().is_dir())
        return
    if src.is_dir():
        if dst.exists() and not dst.is_dir() or dst.is_symlink():
            _remove_runtime_entry(dst)
        dst.mkdir(parents=True, exist_ok=True)
        shutil.copystat(src, dst, follow_symlinks=False)
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() and not dst.is_file() or dst.is_symlink():
        _remove_runtime_entry(dst)
    shutil.copy2(src, dst, follow_symlinks=False)


def _scan(source: Path, include_dependencies: bool, mirror: bool = False) -> dict[Path, tuple[Any, ...]]:
    entries: dict[Path, tuple[Any, ...]] = {}
    for base, dirs, files in os.walk(source, topdown=True, followlinks=False):
        base_path = Path(base)
        rel_base = base_path.relative_to(source)
        kept_dirs = []
        for name in dirs:
            rel = rel_base / name
            if _excluded(rel, include_dependencies, mirror):
                continue
            path = base_path / name
            stat = path.lstat()
            if path.is_symlink():
                if not _safe_link_target(source, path):
                    fail(f"refusing unsafe symlink in webapp source: {rel}")
                entries[rel] = ("link", os.readlink(path))
            else:
                entries[rel] = ("dir", stat.st_mtime_ns, stat.st_mode)
                kept_dirs.append(name)
        dirs[:] = kept_dirs
        for name in files:
            rel = rel_base / name
            if _excluded(rel, include_dependencies, mirror):
                continue
            path = base_path / name
            stat = path.lstat()
            if path.is_symlink():
                if not _safe_link_target(source, path):
                    fail(f"refusing unsafe symlink in webapp source: {rel}")
                entries[rel] = ("link", os.readlink(path))
            else:
                entries[rel] = ("file", stat.st_mtime_ns, stat.st_size, stat.st_mode)
    return entries


def snapshot(source: str | Path, destination: str | Path, include_dependencies: bool = False) -> Path:
    """Copy a worktree, including dirty files, without writing to or linking into it."""
    src = Path(source).expanduser().resolve()
    dst = Path(destination).expanduser()
    resolved=dst.resolve()
    if resolved==src or src in resolved.parents:
        fail('Snapshot destination must be outside the source tree')
    if not src.is_dir():
        fail(f"webapp source is not a directory: {src}")
    if dst.exists() or dst.is_symlink():
        fail(f"snapshot destination already exists: {dst}")
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.mkdir(mode=0o700)
    try:
        manifest = _scan(src, include_dependencies)
        for rel in sorted(manifest, key=lambda item: (len(item.parts), str(item))):
            _copy_entry(src, src / rel, dst / rel)
    except BaseException:
        shutil.rmtree(dst, ignore_errors=True)
        raise
    return dst


def _stack_directory(stack: dict[str, Any]) -> Path:
    directory = Path(stack["directory"]).expanduser().resolve()
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _runtime_path(stack: dict[str, Any]) -> Path:
    return (_stack_directory(stack) / "runtime" / "webapp").resolve()


def _source_path(stack: dict[str, Any]) -> Path:
    source = Path(stack["sources"]["webapp"]).expanduser().resolve()
    if not source.is_dir():
        fail(f"webapp source is not a directory: {source}")
    return source


def _bun() -> str:
    executable = shutil.which("bun")
    if not executable:
        fail("bun is required to prepare and run the webapp")
    return executable


def _lock_digest(runtime: Path) -> str:
    for name in ("bun.lock", "bun.lockb"):
        path = runtime / name
        if path.is_file():
            return hashlib.sha256(path.read_bytes()).hexdigest()
    fail(f"webapp snapshot has no Bun lockfile: {runtime}")
    raise AssertionError("unreachable")


def _install_if_needed(runtime: Path, env: dict[str, str]) -> None:
    digest = _lock_digest(runtime)
    marker = runtime / _INSTALL_MARKER
    installed = runtime / "node_modules"
    if installed.is_dir() and marker.is_file() and marker.read_text().strip() == digest:
        return
    run([_bun(), "install", "--frozen-lockfile"], cwd=runtime, env=env)
    marker.write_text(digest + "\n")
    marker.chmod(0o600)


def webapp_env(stack: dict[str, Any]) -> dict[str, str]:
    """Return the exact public build/runtime environment for this stack."""
    mode = stack.get("mode", "dev")
    urls = stack["urls"]
    webapp_url = str(urls["webapp"]).rstrip("/")
    backend_url = str(urls["backend"]).rstrip("/")
    public_url = webapp_url + '/__workspace/media' if stack.get('runtime') == 'native' else str(stack["storage"]["public_url"]).rstrip("/")
    return {
        **stack.get("project_environment", {}).get("webapp", {}),
        **stack.get("global_environment", {}).get("webapp", {}),
        "NODE_ENV": "development" if mode == "dev" else "production",
        "PORT": str(stack["ports"]["webapp"]),
        "HOSTNAME": "0.0.0.0",
        "NEXT_PUBLIC_APP_URL": webapp_url,
        "NEXT_PUBLIC_BACKEND_API_URL": backend_url,
        "NEXT_PUBLIC_CAPTURE_JOIN_ORIGIN": webapp_url,
        "NEXT_PUBLIC_CDN_URL": public_url,
        "NEXT_PUBLIC_ENVIRONMENT": "local",
        "NEXT_PUBLIC_USE_MSW": "false",
    }


def _isolated_env(stack: dict[str, Any]) -> dict[str, str]:
    env = {key:value for key,value in os.environ.items() if key in {'PATH','HOME','LANG','LC_ALL','SHELL','TERM','USER'}}
    private = _stack_directory(stack)
    cache = private / "cache"
    temporary = private / "tmp"
    cache.mkdir(parents=True, exist_ok=True)
    temporary.mkdir(parents=True, exist_ok=True)
    env.update(webapp_env(stack))
    env.update({
        "NEXT_TELEMETRY_DISABLED": "1",
        "BUN_INSTALL_CACHE_DIR": str(cache / "bun"),
        "XDG_CACHE_HOME": str(cache),
        "TMPDIR": str(temporary),
    })
    return env


def prepare_webapp(stack: dict[str, Any]) -> Path:
    """Prepare a private dev snapshot or atomically replace a preview build."""
    source = _source_path(stack)
    runtime = _runtime_path(stack)
    env = _isolated_env(stack)
    mode = stack.get("mode", "dev")
    if mode not in {"dev", "preview"}:
        fail(f"unsupported webapp mode: {mode}")

    if mode == "dev":
        if not runtime.exists():
            snapshot(source, runtime)
        else:
            _mirror_once(source, runtime, _scan(runtime, include_dependencies=False, mirror=True))
        _install_if_needed(runtime, env)
        return runtime

    staging = runtime.with_name(f"{runtime.name}.building-{os.getpid()}")
    backup = runtime.with_name(f"{runtime.name}.previous-{os.getpid()}")
    shutil.rmtree(staging, ignore_errors=True)
    shutil.rmtree(backup, ignore_errors=True)
    try:
        snapshot(source, staging)
        _install_if_needed(staging, env)
        build_env = dict(env)
        build_env["NODE_OPTIONS"] = "--max-old-space-size=3072"
        build_env["NEXT_PRIVATE_BUILD_WORKER"] = "1"
        run([_bun(), "run", "build"], cwd=staging, env=build_env)
        if not (staging / ".next").is_dir():
            fail("webapp build completed without producing .next")
        standalone=staging/'.next'/'standalone'
        if (standalone/'server.js').is_file():
            if (staging/'public').is_dir(): shutil.copytree(staging/'public',standalone/'public',dirs_exist_ok=True)
            shutil.copytree(staging/'.next'/'static',standalone/'.next'/'static',dirs_exist_ok=True)
        if runtime.exists():
            runtime.rename(backup)
        staging.rename(runtime)
        shutil.rmtree(backup, ignore_errors=True)
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        if backup.exists() and not runtime.exists():
            backup.rename(runtime)
        raise
    return runtime


def _remove_runtime_entry(path: Path) -> None:
    if path.is_dir() and not path.is_symlink():
        shutil.rmtree(path, ignore_errors=True)
    else:
        try:
            path.unlink()
        except FileNotFoundError:
            pass


def _mirror_once(source: Path, runtime: Path, previous: dict[Path, tuple[Any, ...]]) -> dict[Path, tuple[Any, ...]]:
    current = _scan(source, include_dependencies=False, mirror=True)
    removed = sorted(set(previous) - set(current), key=lambda item: len(item.parts), reverse=True)
    for rel in removed:
        _remove_runtime_entry(runtime / rel)
    for rel, stamp in sorted(current.items(), key=lambda item: (len(item[0].parts), str(item[0]))):
        if previous.get(rel) != stamp:
            _copy_entry(source, source / rel, runtime / rel)
    return current


def run_webapp(stack: dict[str, Any]) -> int:
    """Run the private webapp in the foreground and forward termination signals."""
    source = _source_path(stack)
    runtime = _runtime_path(stack)
    mode = stack.get("mode", "dev")
    if not runtime.is_dir():
        fail("webapp is not prepared; call prepare_webapp first")
    if mode == "preview" and not (runtime / ".next").is_dir():
        fail("preview webapp has no completed build; call prepare_webapp first")

    stop = threading.Event()
    mirror_error: list[BaseException] = []
    mirror_thread: threading.Thread | None = None
    if mode == "dev":
        initial = _scan(runtime, include_dependencies=False, mirror=True)

        def mirror_loop() -> None:
            manifest = initial
            while not stop.wait(_POLL_SECONDS):
                try:
                    current=_scan(source,include_dependencies=False,mirror=True)
                    for name in ['package.json','bun.lock','bun.lockb']:
                        if current.get(Path(name)) != manifest.get(Path(name)):
                            original, copied = source / name, runtime / name
                            if original.exists() != copied.exists() or (original.exists() and original.read_bytes() != copied.read_bytes()):
                                fail('Frontend dependencies changed: stop and rebuild this workspace stack')
                    manifest = _mirror_once(source, runtime, manifest)
                except BaseException as exc:
                    mirror_error.append(exc)
                    stop.set()
                    return

        mirror_thread = threading.Thread(target=mirror_loop, name=f"{RESOURCE_PREFIX}-webapp-sync", daemon=True)
        mirror_thread.start()

    command = [
        _bun(),
        "run",
        "dev" if mode == "dev" else "start",
        "--",
        "--hostname",
        "0.0.0.0",
        "--port",
        str(stack["ports"]["webapp"]),
    ]
    if mode=='preview' and (runtime/'.next'/'standalone'/'server.js').is_file():
        command=[shutil.which('node') or 'node',str(runtime/'.next'/'standalone'/'server.js')]
    proc = subprocess.Popen(command, cwd=runtime, env=_isolated_env(stack), start_new_session=True)
    old_handlers: dict[int, Any] = {}

    def forward(signum: int, _frame: Any) -> None:
        stop.set()
        if proc.poll() is None:
            try:
                os.killpg(proc.pid, signum)
            except ProcessLookupError:
                pass

    try:
        for signum in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            old_handlers[signum] = signal.signal(signum, forward)
        while proc.poll() is None:
            if stop.is_set():
                try:
                    proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(proc.pid, signal.SIGKILL)
                break
            if mirror_error:
                forward(signal.SIGTERM, None)
                break
            time.sleep(0.2)
        returncode = proc.wait()
        if mirror_error:
            raise RuntimeError(f"webapp source mirror failed: {mirror_error[0]}") from mirror_error[0]
        return returncode
    finally:
        stop.set()
        if proc.poll() is None:
            forward(signal.SIGTERM, None)
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                proc.wait()
        if mirror_thread is not None:
            mirror_thread.join(timeout=2)
        for signum, handler in old_handlers.items():
            signal.signal(signum, handler)
