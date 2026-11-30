"""Command-stack supervisor, independent of Native stack dependencies.

One process group per service; workspaces retain their frozen definition.
No shell interpolation: argv placeholders are replaced as literal arguments.
"""
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import time
import threading
from functools import wraps
from typing import Any, Dict, Optional, Tuple
import urllib.request
from common import ROOT, load, save
from stack_settings import identifier
from integration_plan import interpolate


_operation_state=threading.local()

def serialized(fn):
    @wraps(fn)
    def wrapped(first,*args,**kwargs):
        slug=first['slug'] if isinstance(first,dict) else first
        identifier(slug)
        held=getattr(_operation_state,'held',set())
        if slug in held:return fn(first,*args,**kwargs)
        folder=ROOT/'command-locks';folder.mkdir(parents=True,exist_ok=True)
        with (folder/(slug+'.lock')).open('a') as lock:
            try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:raise ValueError('Another operation is running for this workspace.')
            _operation_state.held=held|{slug}
            try:return fn(first,*args,**kwargs)
            finally:_operation_state.held=held
    return wrapped


def identity(pid):
    r=subprocess.run(['ps','-p',str(pid),'-o','lstart=,pgid=,uid='],capture_output=True,text=True)
    return hashlib.sha256(r.stdout.encode()).hexdigest() if r.returncode==0 and r.stdout.strip() else None


def state_path(slug):
    identifier(slug)
    return ROOT/'stacks'/slug/'state.json'


def get(slug):
    path=state_path(slug);s=load(path)
    if s.get('adapter')!='command' or s.get('slug')!=slug or path.is_symlink() or path.parent.is_symlink() or Path(s['directory']).resolve()!=path.parent.resolve():raise ValueError('Invalid command workspace ownership.')
    if 'execution_plan' in s:
        s['definition'] = {**s['definition'], **s['execution_plan']}
    return s


def process_state(stack):
    path=Path(stack['directory'])/'processes.json'
    return load(path) if path.exists() else {}


def alive(record):
    return bool(record and record.get('identity') and identity(record['pid'])==record['identity'])


def execution_path(stack: Dict[str, Any], spec: Dict[str, Any], value: str) -> Tuple[Path, str]:
    from workspace_runtime import paths
    for name, root in paths(stack, spec['project']).items():
        token = '{' + name + '}'
        if value == token or value.startswith(token + '/'):
            return root.resolve(), value[len(token):].lstrip('/') or '.'
    return Path(stack['sources'][spec['project']]).resolve(), value


def cwd(stack,spec):
    root, working = execution_path(stack, spec, spec.get('cwd', '.'))
    result=(root/working).resolve()
    if result!=root and root not in result.parents:raise ValueError('Service directory escapes its worktree.')
    if not result.is_dir():raise ValueError('Service working directory does not exist.')
    return result


def expanded(stack,spec,value):
    replacements={'workspace':stack['worktree'],'project':stack['sources'][spec['project']],
                  'port':str(stack['ports'].get(spec['id'],'')),'slug':stack['slug']}
    from workspace_runtime import paths
    replacements.update({key: str(path) for key, path in paths(stack, spec['project']).items()})
    for key,port in stack['ports'].items():replacements['port:'+key]=str(port)
    return interpolate(value, replacements)


def environment(stack,spec):
    from project_env import parse
    env={key:value for key,value in os.environ.items() if not key.startswith('NUZ_SKILL_') and key != 'WORKSPACE_RUNTIME_TOKEN'}
    root=Path(stack['sources'][spec['project']]).resolve()
    # Defaults come from the configured root repository, then workspace .env files.
    project=next(p for p in stack['definition']['projects'] if p['id']==spec['project'])
    source=Path(project['path']).expanduser().resolve()
    for name in spec.get('env_files',[]):
        generated, relative_name = execution_path(stack, spec, name)
        bases = [generated] if relative_name != name else [source, root]
        for base in bases:
            path=base/relative_name
            if path.is_symlink():raise ValueError('Environment files must not be symlinks.')
            resolved=path.resolve()
            if base not in resolved.parents:raise ValueError('Environment path escapes its project.')
            if path.exists():env.update(parse(path.read_text()))
    from infrastructure_secrets import environment_value
    env.update({k:environment_value(expanded(stack,spec,v)) for k,v in spec.get('env',{}).items()})
    env['WORKSPACE_WORKSPACE']=stack['worktree'];env['WORKSPACE_WORKSPACE_SLUG']=stack['slug']
    if spec['id'] in stack['ports']:env['PORT']=str(stack['ports'][spec['id']])
    return env


def allocate_ports(definition: Dict[str, Any], exclude_slug: Optional[str] = None) -> Tuple[Dict[str, int], Dict[str, int]]:
    used = {port for path in (ROOT / 'stacks').glob('*/state.json')
            if path.parent.name != exclude_slug
            for port in [*load(path).get('ports', {}).values(), *load(path).get('view_ports', {}).values()]}
    ports, view_ports = {}, {}
    requests = [(service['id'], service['port'], ports) for service in definition['services'] if 'port' in service]
    requests += [(service, 20000, view_ports) for service in dict.fromkeys(view['service'] for view in definition.get('views', []) if view.get('navigation', True))]
    for name, preferred, target in requests:
        for port in range(preferred, 65536):
            if port in used:
                continue
            with socket.socket() as probe:
                try:
                    probe.bind(('127.0.0.1', port))
                except OSError:
                    continue
            target[name] = port
            used.add(port)
            break
        else:
            raise ValueError('No available workspace port.')
    return ports, view_ports


@serialized
def prepare(slug: str, frozen: Dict[str, Any], task: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    directory=state_path(slug).parent
    if directory.exists():raise ValueError('Workspace already exists; no resources were changed.')
    # Global allocation lock prevents two creations selecting the same ports.
    ROOT.mkdir(parents=True,exist_ok=True)
    with (ROOT/'command-allocation.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        ports, view_ports = allocate_ports(frozen['definition'])
        directory.mkdir(parents=True,mode=0o700)
        stack={'adapter':'command','runtime':'command','slug':slug,'directory':str(directory),
               'worktree':str(directory/'worktree'),'sources':{},'branches':{},'ports':ports,'view_ports':view_ports,
               'status':'preparing','definition':frozen['definition'],'revision':frozen['revision']}
        if task is not None:
            stack['task'] = task
        save(directory/'state.json',stack)
    return finish_prepare(stack)


@serialized
def finish_prepare(stack: Dict[str, Any]) -> Dict[str, Any]:
    directory=Path(stack['directory']);slug=stack['slug']
    try:
        for project in stack['definition']['projects']:
            expected_branch = stack.get('task', {}).get('branch') or slug + '/' + project['id']
            source=Path(project['path']).expanduser().resolve()
            existing=stack['sources'].get(project['id'])
            if existing:
                if Path(existing).resolve()!=Path(stack['worktree']).resolve()/project['id'] or not Path(existing).is_dir():raise ValueError('Prepared worktree is missing or moved: '+project['id'])
                continue
            reservation=stack.get('reservations',{}).get(project['id'])
            if reservation:
                target=Path(reservation['path']);branch=reservation['branch']
                if target.resolve()!=Path(stack['worktree']).resolve()/project['id'] or branch!=expected_branch or not reservation['ref'].startswith('refs/owners/'):raise ValueError('Invalid worktree reservation.')
                owner=subprocess.run(['git','-C',str(source),'rev-parse','--verify',reservation['ref']],capture_output=True,text=True)
                if owner.returncode==0:
                    if owner.stdout.strip()!=reservation['commit']:raise ValueError('Worktree reservation changed.')
                    listing=subprocess.run(['git','-C',str(source),'worktree','list','--porcelain'],capture_output=True,text=True,check=True).stdout
                    matches=[block for block in listing.split('\n\n') if any(line.startswith('worktree ') and Path(line[9:]).resolve()==target.resolve() for line in block.splitlines())]
                    if matches:
                        if 'branch refs/heads/'+branch not in matches[0].splitlines() or not target.is_dir():raise ValueError('Reserved worktree is inconsistent; inspect before resuming.')
                    else:
                        if target.exists():raise ValueError('Unregistered target exists; inspect before resuming.')
                        subprocess.run(['git','-C',str(source),'worktree','add',str(target),branch],capture_output=True,check=True)
                    stack['sources'][project['id']]=str(target);stack['branches'][project['id']]=branch;save(directory/'state.json',stack)
                    continue
                if target.exists():raise ValueError('Unowned worktree target exists; inspect before resuming.')
            ref=project['branch']
            remote=subprocess.run(['git','-C',str(source),'remote','get-url','origin'],capture_output=True)
            if remote.returncode==0:
                temporary_ref='refs/base/'+slug+'/'+project['id']
                result=subprocess.run(['git','-C',str(source),'fetch','--no-write-fetch-head','--no-tags','origin','+refs/heads/'+ref+':'+temporary_ref],capture_output=True)
                if result.returncode:raise ValueError('Could not fetch base branch for '+project['id'])
                resolved=subprocess.run(['git','-C',str(source),'rev-parse','--verify',temporary_ref+'^{commit}'],capture_output=True,text=True,check=True)
                ref=resolved.stdout.strip()
                subprocess.run(['git','-C',str(source),'update-ref','-d',temporary_ref],check=True,capture_output=True)
            target=Path(stack['worktree'])/project['id'];target.parent.mkdir(parents=True,exist_ok=True)
            import uuid
            commit=subprocess.run(['git','-C',str(source),'rev-parse','--verify',ref+'^{commit}'],capture_output=True,text=True,check=True).stdout.strip()
            branch=expected_branch;owner_ref='refs/owners/'+uuid.uuid4().hex
            # Journal intent before the atomic branch + ownership reservation.
            stack.setdefault('reservations',{})[project['id']]={'path':str(target),'branch':branch,'ref':owner_ref,'commit':commit}
            save(directory/'state.json',stack)
            transaction='start\ncreate refs/heads/'+branch+' '+commit+'\ncreate '+owner_ref+' '+commit+'\nprepare\ncommit\n'
            reserved=subprocess.run(['git','-C',str(source),'update-ref','--stdin'],input=transaction,capture_output=True,text=True)
            if reserved.returncode:raise ValueError('Could not reserve branch for '+project['id']+'; existing branches preserved.')
            result=subprocess.run(['git','-C',str(source),'worktree','add',str(target),branch],capture_output=True)
            if result.returncode:raise ValueError('Could not create worktree for '+project['id']+'; existing resources preserved.')
            stack['sources'][project['id']]=str(target);stack['branches'][project['id']]=branch;save(directory/'state.json',stack)
        stack['status']='prepared';save(directory/'state.json',stack)
        return stack
    except Exception:
        stack['status']='failed';save(directory/'state.json',stack);raise


@serialized
def start(stack):
    root=Path(stack['directory'])
    with (root/'lifecycle.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        if alive(process_state(stack).get('supervisor')):return
        if len(stack['sources'])!=len(stack['definition']['projects']):finish_prepare(stack)
        with (root/'runtime.log').open('ab') as output:
            child=subprocess.Popen([sys.executable,str(Path(__file__).resolve()),'serve',stack['slug']],
                cwd=root,stdin=subprocess.DEVNULL,stdout=output,stderr=subprocess.STDOUT,start_new_session=True,
                env={**os.environ,'WORKSPACE_COMMAND_ROOT':str(ROOT)})
        threading.Thread(target=child.wait,daemon=True).start()
        deadline=time.monotonic()+5
        while time.monotonic()<deadline:
            state=process_state(stack)
            if state.get('supervisor',{}).get('pid')==child.pid:return
            if child.poll() is not None:raise ValueError('Supervisor exited; inspect runtime.log.')
            time.sleep(.05)
        raise ValueError('Supervisor startup not confirmed; inspect status before retrying.')


@serialized
def stop(stack):
    root=Path(stack['directory'])
    with (root/'lifecycle.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        record=process_state(stack).get('supervisor')
        if not alive(record):return
        os.kill(record['pid'],signal.SIGTERM)
        deadline=time.monotonic()+15
        while alive(record) and time.monotonic()<deadline:time.sleep(.1)
        if alive(record):raise ValueError('Supervisor still stopping; no unrelated process was killed.')


def serve(stack):
    root=Path(stack['directory']);(root/'logs').mkdir(exist_ok=True)
    children={};outputs=[];stopping=False
    mirror_stop = threading.Event()
    mirror_errors = []
    from workspace_runtime import follow
    mirror = threading.Thread(target=follow, args=(stack, mirror_stop, mirror_errors), daemon=True)
    mirror.start()
    state={'supervisor':{'pid':os.getpid(),'identity':identity(os.getpid())},'processes':{},'ready':False,'error':''}
    def record():save(root/'processes.json',state)
    def shutdown(*_):
        nonlocal stopping
        stopping=True
    signal.signal(signal.SIGTERM,shutdown);signal.signal(signal.SIGINT,shutdown)
    record()
    def launch(spec):
        output=(root/'logs'/(spec['id']+'.log')).open('ab');outputs.append(output)
        argv = [expanded(stack,spec,arg) for arg in spec['command']]
        if (root / 'runtime-sources.json').exists():
            from workspace_runtime import protected_command
            argv = protected_command(stack, argv)
        child=subprocess.Popen(argv,cwd=cwd(stack,spec),
            env=environment(stack,spec),stdin=subprocess.DEVNULL,stdout=output,stderr=subprocess.STDOUT,start_new_session=True)
        children[spec['id']]=child
        state['processes'][spec['id']]={'pid':child.pid,'identity':identity(child.pid)};record()
        return child
    try:
        from command_resources import ensure_resources
        if 'skill' in stack['definition']:
            from skill_execution import journal, prerequisites
            preparation = journal(stack)
            if preparation.get('revision') != stack['revision'] or prerequisites(stack, preparation):
                raise ValueError('Operational skill has not completed required preparation.')
        else:
            ensure_resources(ROOT,stack,lambda:stopping)
        for step in ([] if 'skill' in stack['definition'] else stack['definition'].get('steps',[])):
            if stopping:return
            child=launch(step)
            while child.poll() is None and not stopping:time.sleep(.1)
            if stopping:return
            if child.returncode:raise ValueError('Preparation step failed: '+step['id'])
            state['processes'].pop(step['id'],None);record()
        pending=list(stack['definition']['services']);ready=set()
        while pending and not stopping:
            spec=next(s for s in pending if set(s['depends_on'])<=ready);pending.remove(spec)
            child=launch(spec)
            if spec.get('health'):
                deadline=time.monotonic()+spec['health']['timeout']
                while not stopping:
                    if child.poll() is not None:raise ValueError('Service exited: '+spec['id'])
                    try:
                        with urllib.request.urlopen('http://127.0.0.1:'+str(stack['ports'][spec['id']])+spec['health']['path'],timeout=1) as response:
                            if 200<=response.status<400:break
                    except Exception:pass
                    if time.monotonic()>deadline:raise ValueError('Health check timed out: '+spec['id'])
                    time.sleep(.1)
            ready.add(spec['id'])
        for service,port in ({} if stack.get('shared_routes') else stack.get('view_ports',{})).items():
            if stopping:return
            original=next(s for s in stack['definition']['services'] if s['id']==service)
            proxy={'id':'__view_'+service,'project':original['project'],'cwd':'.','env_files':[],'env':{},'command':['bun',str(Path(__file__).resolve().parent/'command_view_proxy.mjs'),str(port),str(stack['ports'][service])]}
            child=launch(proxy)
            deadline=time.monotonic()+5
            while True:
                if stopping:return
                if child.poll() is not None:raise ValueError('Navigation proxy exited: '+service)
                try:
                    with urllib.request.urlopen('http://127.0.0.1:'+str(port)+'/__workspace/health',timeout=.5) as response:
                        if response.status==200:break
                except Exception:pass
                if time.monotonic()>deadline:raise ValueError('Navigation proxy startup timed out: '+service)
                time.sleep(.05)
        state['ready']=not stopping;record()
        while not stopping:
            if mirror_errors:
                raise ValueError('Runtime source synchronization failed: ' + str(mirror_errors[0]))
            for name,process in children.items():
                if name.startswith('__view_') and process.poll() is not None:raise ValueError('Navigation proxy exited: '+name)
            for spec in stack['definition']['services']:
                if children[spec['id']].poll() is not None:raise ValueError('Service exited: '+spec['id'])
            time.sleep(.2)
    except Exception as error:
        state['error']=str(error)
    finally:
        state['ready']=False
        mirror_stop.set()
        mirror.join()
        for child in children.values():
            if child.poll() is None:
                with contextlib.suppress(ProcessLookupError):os.killpg(child.pid,signal.SIGTERM)
        for child in children.values():
            try:child.wait(timeout=3)
            except subprocess.TimeoutExpired:
                with contextlib.suppress(ProcessLookupError):os.killpg(child.pid,signal.SIGKILL)
                child.wait()
        record()
        for output in outputs:output.close()




@serialized
def plan_destroy(stack: dict, confirmation: str) -> Tuple[list, dict]:
    """Inspect only registered worktrees; never infer ownership from folder names."""
    if confirmation!=stack['slug']:raise ValueError('Type the exact workspace name to confirm.')
    if get(stack['slug'])['revision']!=stack['revision']:raise ValueError('Workspace identity changed.')
    # Refuse active creation: no deletion while a worker may add resources.
    job_path=Path(stack['directory'])/'creation.json'
    if job_path.exists() and alive(load(job_path).get('worker')):raise ValueError('Creation is still running.')
    root=Path(stack['worktree']).resolve()
    if root!=Path(stack['directory']).resolve()/'worktree':raise ValueError('Invalid worktree root.')
    removals=[]
    conflicts=[]
    for project in stack['definition']['projects']:
        reservation=stack.get('reservations',{}).get(project['id'])
        path=stack['sources'].get(project['id']) or (reservation or {}).get('path')
        if not path:continue
        target=Path(path).resolve()
        if target.parent!=root or target.name!=project['id']:raise ValueError('Worktree ownership mismatch.')
        source=Path(project['path']).expanduser().resolve()
        branch=stack.get('branches',{}).get(project['id'],stack.get('task',{}).get('branch') or stack['slug']+'/'+project['id'])
        if reservation:
            if reservation['branch']!=branch or not reservation['ref'].startswith('refs/owners/'):raise ValueError('Invalid branch reservation.')
            owned=subprocess.run(['git','-C',str(source),'rev-parse','--verify',reservation['ref']],capture_output=True,text=True)
            if owned.returncode:
                if target.exists():raise ValueError('Worktree reservation missing; cleanup refused.')
                continue  # Atomic reservation never succeeded; do not touch an existing branch.
            if owned.stdout.strip()!=reservation['commit']:raise ValueError('Branch reservation changed; cleanup refused.')
        listing=subprocess.run(['git','-C',str(source),'worktree','list','--porcelain'],capture_output=True,text=True,check=True).stdout
        records=[dict(line.split(' ',1) if ' ' in line else (line,'') for line in block.splitlines()) for block in listing.strip().split('\n\n')]
        match=next((r for r in records if Path(r.get('worktree','/')).resolve()==target),None)
        if any(r.get('branch')=='refs/heads/'+branch and r is not match for r in records):raise ValueError('Workspace branch is checked out elsewhere; cleanup refused.')
        if target.exists() and not match:raise ValueError('Worktree is not registered to its source repository.')
        if match and match.get('branch')!='refs/heads/'+branch:
            current=match.get('branch','')
            if not current.startswith('refs/heads/'):
                raise ValueError(f"{project['id']}: the worktree has a detached HEAD. Cleanup refused to protect its commits.")
            conflicts.append({'project':project['id'],'expected':branch,'current':current.removeprefix('refs/heads/')})
        removals.append((project,source,target,branch,match))
    check={'valid':not conflicts,'conflicts':conflicts}
    if conflicts:
        snapshot=json.dumps([stack['slug'],stack['revision'],conflicts],sort_keys=True)
        check['approval']=hashlib.sha256(snapshot.encode()).hexdigest()
    return removals,check


@serialized
def validate_destroy(stack: dict, confirmation: str, approval: Optional[str] = None) -> list:
    removals,check=plan_destroy(stack,confirmation)
    if approval != check.get('approval'):
        raise ValueError('The worktree branches need confirmation. Check them again before deleting.')
    return removals


def close_terminal(stack: dict) -> None:
    from terminal_client import action
    action({'action': 'close-workspace', 'slug': stack['slug']})


@serialized
def destroy(stack,confirmation,progress=lambda message:None,*,approval: Optional[str] = None):
    import shutil
    removals=validate_destroy(stack,confirmation,approval)
    from command_cleanup import close_agents,remove_chat_files,release_agents
    try:
        progress('Closing workspace agents…');close_agents(ROOT,stack,alive)
        progress('Closing workspace terminal…');close_terminal(stack)
        progress('Stopping workspace services…');stop(stack)
        if stack.get('shared_routes'):
            from shared_routes import register
            progress('Unregistering workspace nginx routes…')
            register({**stack, 'definition': {**stack['definition'], 'views': []}}, {'routes': []})
        from command_resources import destroy_resources
        destroy_resources(ROOT,stack,progress)
        for project,source,target,branch,match in removals:
            progress('Removing worktree '+project['id']+'…')
            if match:subprocess.run(['git','-C',str(source),'worktree','remove','--force',str(target)],check=True,capture_output=True)
            # Never delete a branch currently checked out elsewhere.
            exists=subprocess.run(['git','-C',str(source),'show-ref','--verify','--quiet','refs/heads/'+branch]).returncode==0
            if exists:subprocess.run(['git','-C',str(source),'branch','-D',branch],check=True,capture_output=True)
            reservation=stack.get('reservations',{}).get(project['id'])
            if reservation:subprocess.run(['git','-C',str(source),'update-ref','-d',reservation['ref'],reservation['commit']],check=True,capture_output=True)
        progress('Removing private workspace files…')
        remove_chat_files(ROOT,stack['slug'])
        shutil.rmtree(stack['directory'])
        release_agents(ROOT,stack)
        shutil.rmtree(ROOT/'agent-owners'/stack['slug'],ignore_errors=True)
    except Exception:
        release_agents(ROOT,stack)
        raise


if __name__=='__main__':
    # Passed only by our supervisor launcher; never inherited into normal CLI resolution.
    if os.environ.get('WORKSPACE_COMMAND_ROOT'):ROOT=Path(os.environ['WORKSPACE_COMMAND_ROOT'])
    if len(sys.argv)!=3 or sys.argv[1]!='serve':raise SystemExit(2)
    serve(get(sys.argv[2]))
