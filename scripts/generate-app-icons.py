"""Render NuZ's vector icon to the PNG sizes used by the desktop app and PWA."""
import argparse
import logging
import subprocess
from pathlib import Path


def main() -> None:
    argparse.ArgumentParser(description=__doc__).parse_args()
    icons = Path(__file__).resolve().parents[1] / 'web/static/icons'
    master = icons / 'workspace-1024.png'
    subprocess.run(
        ['sips', '-s', 'format', 'png', str(icons / 'workbench-mascots.svg'), '--out', str(master)],
        check=True,
        stdout=subprocess.DEVNULL,
    )
    logging.info('Generated %s', master)
    for size in (512, 192, 180, 32):
        destination = icons / f'workspace-{size}.png'
        subprocess.run(
            ['sips', '-z', str(size), str(size), str(master), '--out', str(destination)],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        logging.info('Generated %s', destination)


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    main()
