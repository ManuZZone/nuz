"""Configured resource hooks. Shared resources are never destroyed with a workspace."""
import copy,fcntl,hashlib,json,os,signal,subprocess,time
from pathlib import Path
from common import load,save


def run_hook(root,stack,resource,action,cancelled=lambda:False):
    from command_runtime import cwd,environment,expanded
    if action not in resource:return
    shared=resource['ownership']=='shared'
    context=copy.deepcopy(stack)
    if shared:
        context['sources']={p['id']:str(Path(p['path']).expanduser().resolve()) for p in stack['definition']['projects']}
        context['worktree']=context['sources'][resource['project']]
        context['slug']='shared';context['ports']={}
    spec={**resource,'command':resource[action]}
    directory=Path(stack['directory'])/'logs';directory.mkdir(exist_ok=True)
    with (directory/('resource-'+resource['id']+'-'+action+'.log')).open('ab') as output:
        argv = [expanded(context,spec,arg) for arg in spec['command']]
        if (Path(stack['directory']) / 'runtime-sources.json').exists():
            from workspace_runtime import protected_command
            argv = protected_command(stack, argv)
        child=subprocess.Popen(argv,cwd=cwd(context,spec),env=environment(context,spec),stdin=subprocess.DEVNULL,stdout=output,stderr=subprocess.STDOUT,start_new_session=True)
        try:
            deadline=time.monotonic()+resource.get('timeout',120)
            while child.poll() is None:
                if cancelled():raise ValueError('Resource operation cancelled: '+resource['id'])
                if time.monotonic()>deadline:raise ValueError('Resource operation timed out: '+resource['id'])
                time.sleep(.05)
            if child.returncode:raise ValueError('Resource '+action+' failed: '+resource['id']+'; inspect its resource log.')
        finally:
            if child.poll() is None:
                try:os.killpg(child.pid,signal.SIGTERM)
                except ProcessLookupError:pass
                try:child.wait(timeout=2)
                except subprocess.TimeoutExpired:os.killpg(child.pid,signal.SIGKILL);child.wait()


def ensure_resources(root,stack,cancelled=lambda:False):
    for resource in stack['definition'].get('resources',[]):
        if 'ensure' not in resource:continue
        if resource['ownership']=='shared':
            directory=root/'shared-resources';directory.mkdir(parents=True,exist_ok=True)
            key=hashlib.sha256(resource['id'].encode()).hexdigest()
            fingerprint=hashlib.sha256(json.dumps({'resource':resource,'project':next(p['path'] for p in stack['definition']['projects'] if p['id']==resource['project'])},sort_keys=True).encode()).hexdigest()
            with (directory/(key+'.lock')).open('a') as lock:
                while True:
                    try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB);break
                    except BlockingIOError:
                        if cancelled():raise ValueError('Shared resource wait cancelled.')
                        time.sleep(.05)
                path=directory/(key+'.json')
                if path.exists() and load(path)['fingerprint']!=fingerprint:raise ValueError('Shared resource ID has a different definition: '+resource['id'])
                save(path,{'id':resource['id'],'fingerprint':fingerprint,'status':'ensuring'})
                run_hook(root,stack,resource,'ensure',cancelled)
                save(path,{'id':resource['id'],'fingerprint':fingerprint,'status':'ready'})
        else:
            journal=Path(stack['directory'])/'resources.json'
            record=load(journal) if journal.exists() else {'attempted':[]}
            if resource['id'] not in record['attempted']:record['attempted'].append(resource['id'])
            save(journal,record)
            run_hook(root,stack,resource,'ensure',cancelled)


def destroy_resources(root,stack,progress):
    journal=Path(stack['directory'])/'resource-cleanup.json'
    creation=Path(stack['directory'])/'resources.json'
    attempted=load(creation).get('attempted',[]) if creation.exists() else []
    completed=load(journal).get('completed',[]) if journal.exists() else []
    for resource in reversed(stack['definition'].get('resources',[])):
        if resource['id'] not in attempted or resource['ownership']!='workspace' or 'destroy' not in resource or resource['id'] in completed:continue
        progress('Removing workspace resource '+resource['name']+'…')
        run_hook(root,stack,resource,'destroy');completed.append(resource['id']);save(journal,{'completed':completed})
