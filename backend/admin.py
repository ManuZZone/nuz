"""Bootstrap commands dispatched before importing runtime/application adapters."""
import argparse
import json
from pathlib import Path
import sys
import subprocess
import tarfile

COMMANDS = {'setup', 'doctor', 'config', 'export', 'import', 'backup', 'stack', 'desktop'}


def main(argv=None):
    from brand import COMMAND
    from adapter_registry import descriptors
    parser=argparse.ArgumentParser(prog=COMMAND)
    subs=parser.add_subparsers(dest='command', required=True)
    p=subs.add_parser('setup');p.add_argument('--adapter',choices=[entry['id'] for entry in descriptors()]);p.add_argument('--check',action='store_true');p.add_argument('--links-only',action='store_true',help='Repair own links/config only; does not install dependencies.')
    p=subs.add_parser('doctor');p.add_argument('--json',action='store_true')
    p=subs.add_parser('config');p.add_argument('action',choices=['validate','init'])
    p=subs.add_parser('export');p.add_argument('archive')
    p=subs.add_parser('import');p.add_argument('archive');p.add_argument('destination');p.add_argument('--apply',action='store_true',help='Extract to a new directory; default is validation only.')
    p=subs.add_parser('backup');p.add_argument('slug');p.add_argument('destination');p.add_argument('--apply',action='store_true',help='Write private database dumps and working files; default previews the backup.')
    p=subs.add_parser('stack',help='Configure and run integrations')
    p.add_argument('action',choices=['list','validate','save','create','start','stop','restart','status'])
    p.add_argument('target',nargs='?')
    p.add_argument('--definition',help='Stack definition ID; default comes from Settings')
    subs.add_parser('desktop', help='Open the installed desktop application')
    args=parser.parse_args(argv)
    try:
        if args.command == 'desktop':
            from brand import BRAND
            subprocess.run(['open', str(Path.home() / 'Applications' / (BRAND + '.app'))], check=True)
            return 0
        if args.command=='stack':
            from stack_settings import read,action,freeze
            from stack_contract import adapter_for
            if args.action=='list':print(json.dumps(read(),indent=2))
            elif args.action in ('validate','save'):
                if not args.target:raise ValueError('Provide a settings JSON file.')
                print(json.dumps(action({'action':args.action,'settings':json.loads(Path(args.target).read_text())}),indent=2))
            elif args.action=='create':
                if not args.target:raise ValueError('Provide a workspace name.')
                args.slug=args.target;args.stack=args.definition or read()['default']
                adapter=adapter_for({'adapter':freeze(args.stack)['definition']['adapter']})
                from adapter_registry import descriptor
                if descriptor(adapter.id)['creation'] != 'configured':raise ValueError('Create this adapter’s workspace through its application form.')
                print(json.dumps(adapter.prepare(args),indent=2))
            else:
                if not args.target:raise ValueError('Provide a workspace name.')
                from stack_contract import load_stack
                stack=load_stack(args.target);args.command=args.action
                adapter_for(stack).execute(args,stack)
            return 0
        elif args.command=='doctor':
            from doctor import main as doctor
            return doctor(args.json)
        if args.command=='setup':
            from setup import setup
            setup(args.check,args.links_only,args.adapter)
        elif args.command=='config':
            from config import CONFIG, DEFAULTS, read
            if args.action=='init':
                if CONFIG.exists():raise ValueError('Configuration already exists; it was not overwritten.')
                from common import save
                save(CONFIG,DEFAULTS)
                print('Created workspace.local.json; configure repository paths and accesses.')
            else:
                read();print('Configuration valid. No files changed.')
        elif args.command=='backup':
            from stack_contract import load_stack, adapter_for
            adapter = adapter_for(load_stack(args.slug))
            print(json.dumps(adapter.backup(args.slug,args.destination,args.apply),indent=2))
        else:
            from transfer import export_bundle, import_bundle
            result=export_bundle(args.archive) if args.command=='export' else import_bundle(args.archive,args.destination,args.apply)
            print(json.dumps(result,indent=2))
        return 0
    except (ValueError,RuntimeError,OSError,subprocess.CalledProcessError,tarfile.TarError) as error:
        # Do not echo arbitrary subprocess output or malformed configuration values.
        if isinstance(error,(ValueError,RuntimeError)) and not isinstance(error,json.JSONDecodeError):
            print('workspace: '+str(error),file=sys.stderr)
        else:print('workspace: could not read/write configuration or files; check paths and permissions.',file=sys.stderr)
        return 1
