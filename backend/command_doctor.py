"""Diagnostics owned by the foreground-service adapter."""
import shutil
from pathlib import Path
from doctor import probe


def command_checks(definition):
    """Generic checks do not invoke shared infrastructure or application commands."""
    rows=[]
    def add(name,status,message):rows.append(dict(name=name,status=status,message=message))
    git = shutil.which('git')
    add('git','ok' if git else 'error','Available.' if git else 'Install Git.')
    for project in definition['projects']:
        root=Path(project['path']).expanduser()
        result=probe(['git','-C',str(root),'rev-parse','--show-toplevel'])
        valid=bool(result and result.returncode==0 and Path(result.stdout.strip()).resolve()==root.resolve())
        add('project:'+project['id'],'ok' if valid else 'error','Repository available.' if valid else 'Choose an existing repository root.')
    for service in definition['services']:
        executable=service['command'][0]
        if '/' not in executable:
            add('service:'+service['id'],'ok' if shutil.which(executable) else 'warning',
                'Executable available.' if shutil.which(executable) else 'Executable not on PATH; it may be provided by preparation steps.')
        else:add('service:'+service['id'],'info','Project executable will be checked when preparing the workspace.')
    add('stack-adapter','ok','Command adapter: tools and infrastructure are determined by the selected integration.')
    return rows
