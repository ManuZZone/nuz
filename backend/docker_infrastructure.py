"""Ownership and Compose setup for NuZ's optional shared infrastructure."""
import json
import secrets
import socket

from brand import INSTALLATION, RESOURCE_PREFIX
from common import ROOT, compose, fail, load, run, save

OWNER = f'io.{RESOURCE_PREFIX}.owner'
INSTALL = INSTALLATION


def settings() -> dict:
    path = ROOT / 'infra/settings.json'
    cfg = load(path) if path.exists() else {'password': secrets.token_hex(24)}
    # Keep the existing on-disk key so prior infrastructure is not recreated.
    native = cfg.setdefault('native', {'redis_password': secrets.token_hex(24)})
    changed = False
    reserved = []
    try:
        for key in ('postgres', 'redis', 'smtp', 'mail', 'proxy'):
            if key not in native:
                probe = socket.socket()
                reserved.append(probe)
                probe.bind(('127.0.0.1', 0))
                native[key] = probe.getsockname()[1]
                changed = True
        if changed:
            save(path, cfg)
    finally:
        for probe in reserved:
            probe.close()
    return cfg


def augment(spec: dict, cfg: dict) -> None:
    ports = cfg['native']
    spec['services']['postgres']['ports'] = [f'127.0.0.1:{ports["postgres"]}:5432']
    for name, image, command_args, bindings in [
        ('redis', 'redis:7.4-alpine', ['redis-server', '--appendonly', 'yes', '--databases', '256', '--requirepass', ports['redis_password']], [('redis', 6379)]),
        ('mailpit', 'axllent/mailpit:v1.29', [], [('smtp', 1025), ('mail', 8025)]),
    ]:
        service = {'image': image, 'labels': labels('_infra'), 'restart': 'no',
                   'networks': ['infra'], 'volumes': [name + '-data:/data'],
                   'ports': [f'127.0.0.1:{ports[key]}:{target}' for key, target in bindings]}
        if command_args:
            service['command'] = command_args
        if name == 'redis':
            service['environment'] = {'REDISCLI_AUTH': ports['redis_password']}
            service['healthcheck'] = {'test': ['CMD', 'redis-cli', 'ping'], 'interval': '3s', 'timeout': '3s', 'retries': 30}
        if name == 'mailpit':
            service['environment'] = {'MP_DATABASE': '/data/mailpit.db', 'MP_MAX_MESSAGES': '500'}
        spec['services'][name] = service
        spec['volumes'][name + '-data'] = {'labels': labels('_infra')}


def labels(slug: str) -> dict:
    return {OWNER: INSTALL, f'io.{RESOURCE_PREFIX}.stack': slug}

def owned_containers(slug: str | None = None, all_states: bool = True) -> list:
    args=['docker','ps','-aq' if all_states else '-q','--filter',f'label={OWNER}={INSTALL}']
    if slug: args += ['--filter',f'label=io.{RESOURCE_PREFIX}.stack={slug}']
    ids=run(args).stdout.split()
    return json.loads(run(['docker','inspect',*ids]).stdout) if ids else []

def assert_project(project: str, slug: str) -> None:
    ids=run(['docker','ps','-aq','--filter',f'label=com.docker.compose.project={project}']).stdout.split()
    for c in json.loads(run(['docker','inspect',*ids]).stdout) if ids else []:
        ls=c['Config']['Labels']
        if ls.get(OWNER)!=INSTALL or ls.get(f'io.{RESOURCE_PREFIX}.stack')!=slug:
            fail(f'Refusing foreign container in project {project}')
    for resource in ['network','volume']:
        names=run(['docker',resource,'ls','-q','--filter',f'label=com.docker.compose.project={project}']).stdout.split()
        for obj in json.loads(run(['docker',resource,'inspect',*names]).stdout) if names else []:
            ls=obj.get('Labels') or {}
            if ls.get(OWNER)!=INSTALL or ls.get(f'io.{RESOURCE_PREFIX}.stack')!=slug:
                fail(f'Refusing foreign {resource} in project {project}')

def ensure_infra() -> dict:
    directory=ROOT/'infra'; directory.mkdir(exist_ok=True)
    cfg = settings()
    network=f'{RESOURCE_PREFIX}-infra'
    probe=run(['docker','network','inspect',network],check=False)
    if probe.returncode==0:
        if json.loads(probe.stdout)[0].get('Labels',{}).get(OWNER)!=INSTALL: fail('Foreign infra network')
    else: run(['docker','network','create','--label',f'{OWNER}={INSTALL}',network])
    volume=f'{RESOURCE_PREFIX}-postgres-data'
    probe=run(['docker','volume','inspect',volume],check=False)
    if probe.returncode==0 and json.loads(probe.stdout)[0].get('Labels',{}).get(OWNER)!=INSTALL: fail('Foreign PostgreSQL volume')
    spec={'name':f'{RESOURCE_PREFIX}-infra','services':{'postgres':{
        'image':'pgvector/pgvector:0.8.6-pg17-trixie','labels':labels('_infra'),
        'environment':{'POSTGRES_PASSWORD':cfg['password'],'POSTGRES_USER':'postgres','POSTGRES_DB':'postgres'},
        'command':['postgres','-c','shared_buffers=256MB','-c','max_connections=400','-c','statement_timeout=30000'],
        'volumes':['pgdata:/var/lib/postgresql/data'],
        'networks':{'infra':{'aliases':[f'{RESOURCE_PREFIX}-postgres']}},
        'healthcheck':{'test':['CMD-SHELL','pg_isready -U postgres'],'interval':'3s','timeout':'5s','retries':30},
        'restart':'no'}},'networks':{'infra':{'external':True,'name':network}},
        'volumes':{'pgdata':{'name':volume,'labels':labels('_infra')}}}
    augment(spec, cfg)
    save(directory/'compose.json',spec)
    assert_project(f'{RESOURCE_PREFIX}-infra','_infra')
    compose(directory/'compose.json','up','-d','--wait','--wait-timeout','120')
    return cfg

def pg(sql: str, database: str = 'postgres') -> str:
    return compose(ROOT/'infra/compose.json','exec','-T','postgres','psql','-U','postgres','-d',database,'-v','ON_ERROR_STOP=1','-At','-c',sql).stdout.strip()
