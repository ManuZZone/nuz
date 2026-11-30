"""Jobs for integration-owned workspaces."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
from typing import Any, Dict
from common import ROOT,save,load
from stack_settings import freeze,identifier
from command_runtime import get,prepare,start,alive,identity,destroy,plan_destroy,validate_destroy
from stack_contract import inspect_stack
JOBS=ROOT/'command-jobs'


def read_job(path):
    job=load(path)
    interrupted=job.get('status') in ('queued','running') and ((job.get('worker') and not alive(job['worker'])) or (not job.get('worker') and time.time()-job.get('created_at',0)>30))
    if interrupted:
        job={**job,'status':'failed','message':'Workspace operation interrupted; existing resources preserved. Retry the operation.'}
    return job


def environments() -> list[Dict[str, Any]]:
    rows=[]
    for path in (ROOT/'stacks').glob('*/state.json'):
        stack=load(path)
        if stack.get('adapter')!='command':continue
        stack=get(stack['slug'])
        row=inspect_stack(stack).dashboard_row();row['removable']=True
        row['integration_id']=stack['definition']['id']
        from workspace_status import snapshot as status_snapshot
        row['custom_status']=status_snapshot(stack)
        analysis_path = path.parent / 'analysis.json'
        if analysis_path.exists():
            analysis = load(analysis_path)
            row['analysis_message'] = analysis.get('message', 'Initial instructions are being sent…')
        rows.append(row)
    for path in JOBS.glob('*.json'):
        job=read_job(path)
        if job.get('operation')=='destroy' and job['status']=='complete':continue
        row=next((r for r in rows if r['slug']==job['slug']),None)
        if row is None and job.get('operation')=='create':
            row={'slug':job['slug'],'adapter':'command','url':'','running':False,'ready':False,'removable':True,'views':[],'processes':[],
                 'integration_id': (job.get('configuration') or {}).get('definition', {}).get('id')};rows.append(row)
        if row is not None and job['status'] in ('queued','running','failed'):
            row.update(status='failed' if job['status']=='failed' else 'starting',creation_message=job['message'])
    return rows


def discard_uncreated(slug,confirmation,check_only=False):
    """Dismiss a recorded failed create that allocated no workspace directory."""
    if confirmation!=slug:raise ValueError('Type the workspace name to confirm.')
    JOBS.mkdir(parents=True,exist_ok=True)
    with (JOBS/(slug+'.lock')).open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        if (ROOT/'stacks'/slug).exists():raise ValueError('Workspace resources exist; use normal cleanup.')
        path=JOBS/(slug+'.json');job=load(path) if path.exists() else {}
        if job.get('operation')!='create':raise ValueError('No failed creation found.')
        if job.get('worker') and alive(job['worker']):raise ValueError('Creation is still running.')
        if check_only:return {'valid':True}
        job.update(operation='destroy',status='complete',message='Removed failed creation; no workspace resources were allocated.')
        job.setdefault('events',[]).append({'at':time.time(),'message':job['message']});save(path,job)
        return {**job,'phase':'complete','adapter':'command'}


def action(payload: Dict[str, Any]) -> Dict[str, Any]:
    operation=payload.get('action')
    if operation=='read':return {'environments':environments(),'cleanups':[job for job in (read_job(p) for p in JOBS.glob('*.json')) if job.get('operation')=='destroy']}
    slug=payload.get('slug');identifier(slug)
    import re
    if not re.fullmatch(r'[a-z][a-z0-9-]{0,27}',slug):raise ValueError('Workspace names use up to 28 lowercase letters, digits and hyphens.')
    if operation=='terminal':
        from command_terminal import ensure
        return ensure(slug)
    if operation in ('check-destroy','destroy') and not (ROOT/'stacks'/slug).exists():
        return discard_uncreated(slug,payload.get('confirmation'),check_only=operation=='check-destroy')
    if operation=='check-destroy':
        path=JOBS/(slug+'.json')
        previous=load(path) if path.exists() else {}
        if previous.get('worker') and alive(previous['worker']):raise ValueError('A workspace operation is already running.')
        _,check=plan_destroy(get(slug),payload.get('confirmation'))
        return check
    if operation not in ('create','start','restart','stop','destroy'):raise ValueError('Unsupported workspace operation.')
    task = None
    if operation=='create':
        frozen=freeze(payload.get('stack'))
        if 'prompt' in payload:
            from workspace_initial import task_request
            if 'skill' not in frozen['definition']:
                raise ValueError('Initial instructions need an integration with agent-guided preparation. You can send instructions manually after creation.')
            task = task_request(payload)
        if (ROOT/'stacks'/slug).exists():raise ValueError('Workspace already exists.')
    else:
        stack=get(slug);frozen=None
        if operation=='destroy':validate_destroy(stack,payload.get('confirmation'),payload.get('branch_approval'))
    JOBS.mkdir(parents=True,exist_ok=True)
    with (JOBS/(slug+'.lock')).open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        path=JOBS/(slug+'.json')
        previous=load(path) if path.exists() else {}
        if previous.get('worker') and alive(previous['worker']):raise ValueError('A workspace operation is already running.')
        job={'slug':slug,'operation':operation,'status':'queued','message':operation.capitalize()+' queued',
             'created_at':time.time(),'events':[],'configuration':frozen}
        if task is not None:
            job['task'] = task
        if operation=='destroy' and payload.get('branch_approval') is not None:
            job['branch_approval']=payload['branch_approval']
        save(path,job)
        with (JOBS/(slug+'.log')).open('ab') as output:
            child=subprocess.Popen([sys.executable,str(Path(__file__).resolve()),slug],stdin=subprocess.DEVNULL,stdout=output,stderr=output,start_new_session=True)
        job['worker']={'pid':child.pid,'identity':identity(child.pid)};save(path,job)
        threading.Thread(target=child.wait,daemon=True).start()
        return {'slug':slug,'phase':'queued','status':'queued','message':job['message'],'adapter':'command','created_at':job['created_at'],'events':[],
                'analysis_agent':task['analysis_agent'] if task else None}


def work(slug: str) -> None:
    path=JOBS/(slug+'.json')
    with (JOBS/(slug+'.lock')).open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX);job=load(path)
    def progress(message: str) -> None:
        job.update(status='running',message=message);job['events'].append({'at':time.time(),'message':message});save(path,job)
    try:
        if job['operation']=='create':
            progress('Fetching repositories and creating worktrees…');stack=prepare(slug,job['configuration'],job.get('task'))
            save(Path(stack['directory'])/'creation.json',{'worker':job['worker']})
            if 'skill' in stack['definition']:
                from skill_execution import run as run_skill
                progress('Agent is executing the integration skill and verifying prerequisites…');run_skill(stack)
            else:
                progress('Starting configured services…');start(stack)
        else:
            stack=get(slug)
            if job['operation']=='destroy':
                destroy(stack,slug,progress,approval=job.get('branch_approval'))
            else:
                from argparse import Namespace
                from stack_contract import execute_stack
                progress(job['operation'].capitalize()+' services…');execute_stack(Namespace(command=job['operation']),stack)
        message = 'Operation completed.'
        if job['operation'] in ('create', 'start', 'restart') and stack.get('task'):
            from workspace_initial import launch
            progress('Sending initial instructions to the Workspace agent…')
            analysis = launch(get(slug))
            job['analysis'] = analysis
            message = analysis.get('message', 'Check the Workspace agent conversation; the initial prompt will not be resent automatically.')
        job.update(status='complete',message=message)
    except Exception as error:
        job.update(status='failed',message=str(error) if isinstance(error,ValueError) else 'Operation failed. Existing resources preserved; inspect the workspace job log.')
    job['events'].append({'at':time.time(),'message':job['message']});save(path,job)

if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('slug')
    args = parser.parse_args()
    identifier(args.slug)
    work(args.slug)
