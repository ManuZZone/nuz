"""Configuration schema owned by the foreground-service adapter."""
import copy
import re
from pathlib import Path
from stack_settings import fields, identifier, relative, command


def validate(definition):
    d = copy.deepcopy(definition)
    fields(d, ['id','name','adapter','projects','services','steps','views','resources','skill','checks','status_provider','preparation'], ['id','name','adapter'])
    if 'preparation' in d and not isinstance(d['preparation'], str):
        raise ValueError('Preparation must contain non-secret references and policies as text.')
    identifier(d['id'])
    if not isinstance(d['name'], str) or not d['name'].strip():
        raise ValueError('Enter a stack name.')
    if not isinstance(d.get('projects'),list) or not d['projects']:
        raise ValueError('Add at least one project.')
    projects = set()
    for p in d['projects']:
        fields(p, ['id','path','branch'], ['id','path','branch'])
        identifier(p['id'])
        if p['id'] in projects: raise ValueError('Duplicate project ID.')
        projects.add(p['id'])
        if not isinstance(p['path'],str) or not Path(p['path']).expanduser().is_absolute():
            raise ValueError('Project path must be absolute.')
        if not isinstance(p['branch'],str) or not p['branch'].strip():raise ValueError('Choose a base branch.')
        import subprocess
        if subprocess.run(['git','check-ref-format','--branch',p['branch']],capture_output=True).returncode:raise ValueError('Choose a valid base branch.')
    if not isinstance(d.setdefault('services',[]),list) or (not d['services'] and not d.get('skill')):raise ValueError('Add at least one service.')
    services = set()
    for s in d['services']:
        fields(s,['id','project','cwd','command','env_files','env','port','health','depends_on'],['id','project','command'])
        identifier(s['id'])
        if s['id'] in services:raise ValueError('Duplicate service ID.')
        services.add(s['id'])
        if s['project'] not in projects:raise ValueError('Service references an unknown project.')
        command(s['command']);relative(s.setdefault('cwd','.'))
        if not isinstance(s.setdefault('env_files',[]),list):raise ValueError('env_files must be a list.')
        for f in s['env_files']:relative(f)
        if not isinstance(s.setdefault('env',{}),dict) or any(not isinstance(k,str) or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*',k) or not isinstance(v,str) for k,v in s['env'].items()):raise ValueError('Invalid environment mapping.')
        if 'port' in s and (type(s['port']) is not int or not 1024<=s['port']<=65535):raise ValueError('Port must be between 1024 and 65535.')
        if not isinstance(s.setdefault('depends_on',[]),list):raise ValueError('depends_on must be a list.')
        if 'health' in s:
            fields(s['health'],['path','timeout'],['path'])
            if not isinstance(s['health']['path'],str) or not s['health']['path'].startswith('/') or 'port' not in s:raise ValueError('HTTP health requires a port and a path beginning with /.')
            timeout=s['health'].setdefault('timeout',60)
            if type(timeout) is not int or not 1<=timeout<=600:raise ValueError('Health timeout must be 1–600 seconds.')
    order=[];pending={s['id']:s['depends_on'] for s in d['services']}
    if any(not isinstance(dep,str) or dep not in services for deps in pending.values() for dep in deps):raise ValueError('Unknown service dependency.')
    while pending:
        ready=[key for key,deps in pending.items() if all(dep in order for dep in deps)]
        if not ready:raise ValueError('Service dependencies contain a cycle.')
        for key in ready:order.append(key);del pending[key]
    if not isinstance(d.setdefault('steps',[]),list):raise ValueError('steps must be a list.')
    step_ids=set()
    for step in d['steps']:
        fields(step,['id','project','cwd','command','env_files','env'],['id','project','command']);identifier(step['id'])
        if not isinstance(step.setdefault('env_files',[]),list):raise ValueError('Step environment files must be a list.')
        for name in step['env_files']:relative(name)
        if not isinstance(step.setdefault('env',{}),dict) or any(not isinstance(k,str) or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*',k) or not isinstance(v,str) for k,v in step['env'].items()):raise ValueError('Invalid step environment mapping.')
        if step['id'] in step_ids or step['id'] in services:raise ValueError('Step IDs must be unique and distinct from services.')
        step_ids.add(step['id'])
        if step['project'] not in projects:raise ValueError('Step references an unknown project.')
        relative(step.setdefault('cwd','.'));command(step['command'])
    if not isinstance(d.setdefault('views',[]),list):raise ValueError('views must be a list.')
    views=set()
    for view in d['views']:
        fields(view,['id','label','service','path','navigation'],['id','label','service']);identifier(view['id'])
        if view['id'] in views:raise ValueError('Duplicate view ID.')
        views.add(view['id'])
        if type(view.setdefault('navigation',True)) is not bool:raise ValueError('View navigation must be true or false.')
        if not isinstance(view['label'],str) or not view['label'].strip():raise ValueError('Enter a view label.')
        target=next((s for s in d['services'] if s['id']==view['service']),None)
        if not target or 'port' not in target:raise ValueError('A view needs a service with a port.')
        if not isinstance(view.setdefault('path','/'),str) or not view['path'].startswith('/'):raise ValueError('View path must begin with /.')
    if not isinstance(d.setdefault('resources',[]),list):raise ValueError('resources must be a list.')
    resources=set()
    for resource in d['resources']:
        fields(resource,['id','name','kind','ownership','project','cwd','env_files','env','ensure','destroy','timeout'],['id','name','kind','ownership'])
        identifier(resource['id'])
        if resource['id'] in resources:raise ValueError('Duplicate resource ID.')
        resources.add(resource['id'])
        if any(not isinstance(resource[k],str) or not resource[k].strip() for k in ('name','kind')):raise ValueError('Resource name and kind are required.')
        if resource['ownership'] not in ('shared','workspace','external'):raise ValueError('Choose shared, workspace or external resource ownership.')
        if resource['ownership']!='workspace' and 'destroy' in resource:raise ValueError('Only workspace resources can have a destroy command.')
        if 'destroy' in resource and 'ensure' not in resource:raise ValueError('A resource destroy command requires an ensure command.')
        if resource['ownership']=='external' and 'ensure' in resource:raise ValueError('External resources are managed outside Workspace.')
        managed=any(k in resource for k in ('ensure','destroy'))
        if managed and resource.get('project') not in projects:raise ValueError('Managed resource needs a configured project.')
        relative(resource.setdefault('cwd','.'))
        if not isinstance(resource.setdefault('env_files',[]),list):raise ValueError('Resource env_files must be a list.')
        for path in resource['env_files']:relative(path)
        if not isinstance(resource.setdefault('env',{}),dict) or any(not isinstance(k,str) or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*',k) or not isinstance(v,str) for k,v in resource['env'].items()):raise ValueError('Invalid resource environment.')
        timeout=resource.setdefault('timeout',120)
        if type(timeout) is not int or not 1<=timeout<=600:raise ValueError('Resource timeout must be 1–600 seconds.')
        for key in ('ensure','destroy'):
            if key in resource:command(resource[key])
        if resource['ownership']=='shared':
            values=resource.get('ensure',[])+list(resource['env'].values())
            if any(any(token in value for token in ('{workspace}','{slug}','{port')) for value in values):raise ValueError('Shared resources cannot depend on workspace-specific placeholders.')
    if 'skill' in d:
        if not isinstance(d['skill'], str) or not d['skill'].strip():
            raise ValueError('An operational integration needs skill instructions.')
        if not isinstance(d.setdefault('checks', []), list):
            raise ValueError('Readiness checks must be a list.')
        checks = set()
        for check in d['checks']:
            identifier(check.get('id'))
            if check['id'] in checks:
                raise ValueError('Duplicate readiness check ID.')
            checks.add(check['id'])
            if 'command' in check:
                fields(check, ['id','project','cwd','command','env_files','env'], ['id','project','command'])
                if check['project'] not in projects:
                    raise ValueError('Readiness check references an unknown project.')
                command(check['command']); relative(check.setdefault('cwd','.'))
                if not isinstance(check.setdefault('env_files',[]),list):
                    raise ValueError('Check environment files must be a list.')
                for file in check['env_files']: relative(file)
                if not isinstance(check.setdefault('env',{}),dict) or any(not isinstance(key,str) or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*',key) or not isinstance(value,str) for key,value in check['env'].items()):
                    raise ValueError('Invalid check environment.')
            else:
                fields(check, ['id','service','path'], ['id','service','path'])
                service = next((item for item in d['services'] if item['id']==check['service']),None)
                if (service is not None and 'port' not in service) or not isinstance(check['service'],str) or not re.fullmatch(r'[a-z][a-z0-9_-]*',check['service']) or not isinstance(check['path'],str) or not check['path'].startswith('/'):
                    raise ValueError('HTTP readiness check requires a service port and path.')
    elif 'checks' in d:
        raise ValueError('Readiness checks require an operational skill.')
    if 'status_provider' in d:
        provider = d['status_provider']
        fields(provider, ['service', 'path'], ['service', 'path'])
        if provider['service'] not in services:
            raise ValueError('Status provider must reference a workspace service.')
        relative(provider['path'])
        if not provider['path'].startswith('.nuz/'):
            raise ValueError('Publish workspace status under .nuz/.')
    return d

