"""Adapter-neutral command-line entry point."""
import argparse
import logging
from typing import List, Optional
from brand import COMMAND


def main(argv: Optional[List[str]] = None) -> int:
    from admin import COMMANDS, main as admin_main
    parser = argparse.ArgumentParser(prog=COMMAND)
    parser.add_argument('command', choices=sorted(COMMANDS | {'start', 'stop', 'restart', 'status', 'destroy'}))
    options, remaining = parser.parse_known_args(argv)
    if options.command in COMMANDS:
        return admin_main([options.command, *remaining])
    operation = argparse.ArgumentParser(prog=COMMAND + ' ' + options.command)
    operation.add_argument('slug')
    if options.command == 'destroy':
        operation.add_argument('--confirmation', required=True, help='Exact workspace name authorizing deletion.')
    arguments = operation.parse_args(remaining)
    arguments.command = options.command
    from stack_contract import load_stack, execute_stack
    execute_stack(arguments, load_stack(arguments.slug))
    return 0


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO, format='%(message)s')
    raise SystemExit(main())
