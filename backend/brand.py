"""Display identity comes from configuration; resource identity belongs to an installation."""
import json
import os
from pathlib import Path
from typing import Tuple

PROJECT = Path(__file__).resolve().parents[1]
CONFIGURATION = json.loads((PROJECT / 'brand.json').read_text())
BRAND = CONFIGURATION['name']
COMMAND = CONFIGURATION['command']
ROOT = Path(os.environ.get('WORKSPACE_DATA_DIRECTORY', str(PROJECT / 'runtime'))).expanduser()


def identity(project: Path = PROJECT) -> Tuple[str, str]:
    directory = ROOT if Path(project) == PROJECT else Path(project) / 'runtime'
    record = directory / 'brand.json'
    if record.exists():
        data = json.loads(record.read_text())
        return data['resource_prefix'], data['installation']
    return CONFIGURATION['resourcePrefix'], str(directory)


RESOURCE_PREFIX, INSTALLATION = identity()
