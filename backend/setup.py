"""Install the desktop application and its local toolchain."""
import logging
from pathlib import Path
import shutil
import subprocess
import sys
from typing import Optional
from brand import PROJECT


def setup(check: bool = False, links_only: bool = False, adapter: Optional[str] = None) -> None:
    if sys.platform != 'darwin':
        raise ValueError('The desktop installer currently supports macOS only.')
    if links_only:
        raise ValueError('Desktop installation does not use runtime source links. Run setup without --links-only.')
    if adapter is not None:
        from adapter_registry import descriptor
        descriptor(adapter)
    if check:
        logging.info('Platform: macOS. The installer provisions Homebrew, Git, Python, Node and Bun. Coding agents are optional and installed separately.')
        logging.info('Homebrew currently available: %s', bool(shutil.which('brew')))
        return
    subprocess.run(['/bin/bash', str(PROJECT / 'scripts/install-desktop.sh')], check=True)
