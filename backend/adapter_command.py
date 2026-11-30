"""Adapter for configured foreground commands; no framework assumptions."""
from pathlib import Path
from stack_contract import StackSnapshot


class CommandAdapter:
    id='command'

    def start_background(self) -> None:
        return

    def diagnostics(self, definition: dict) -> list:
        from command_doctor import command_checks
        return command_checks(definition)

    def backup(self, slug: str, destination: str, apply: bool) -> dict:
        raise ValueError('This adapter does not provide a data backup operation.')

    def dashboard_snapshot(self) -> dict:
        from command_workspaces import action
        return action({'action': 'read'})

    def project_action(self, payload: dict) -> dict:
        raise ValueError('Configure this adapter’s repositories and environment in Stack adapters.')

    def workspace_action(self, payload: dict) -> dict:
        from command_workspaces import action
        return action(payload)

    def api_action(self, path: str, payload: dict) -> dict:
        if path == '/api/view-settings' and payload.get('action') == 'read':
            return {'views': []}
        raise ValueError('This operation is not supported by the selected adapter.')

    def load(self, slug: str) -> dict:
        from command_runtime import get
        return get(slug)

    def validate_definition(self, definition: dict) -> dict:
        from command_schema import validate
        return validate(definition)

    def workspace_directory(self, stack: dict) -> Path:
        from common import ROOT
        if (ROOT / 'stacks' / stack['slug'] / 'deleting.json').exists():
            raise ValueError('Workspace cleanup is in progress.')
        return Path(stack['worktree']).resolve()

    def inspect(self,stack):
        from command_runtime import process_state,alive
        state=process_state(stack);running=alive(state.get('supervisor'))
        services=[{'id':s['id'],'name':s['id'],'project':s['project'],
                   'status':'running' if alive(state.get('processes',{}).get(s['id'])) else 'stopped'}
                  for s in stack['definition']['services']]
        from skill_execution import approved_ready
        ready=bool(running and state.get('ready') and all(s['status']=='running' for s in services) and approved_ready(stack,state))
        status='running' if ready else 'unverified' if running and state.get('ready') else 'starting' if running else 'failed' if state.get('error') or stack['status']=='failed' else 'stopped'
        views=[{**{k:v[k] for k in ('id','label')},'url':'http://127.0.0.1:'+str(stack.get('view_ports',{}).get(v['service'],stack['ports'][v['service']]) if v.get('navigation',True) else stack['ports'][v['service']])+v['path']} for v in stack['definition']['views']]
        for view in views:
            if view['id'] in stack.get('shared_routes', {}).get('urls', {}):
                view['url'] = stack['shared_routes']['urls'][view['id']]
        return StackSnapshot(slug=stack['slug'],adapter=self.id,status=status,running=running,ready=ready,
            url=views[0]['url'] if views else '',views=views,services=services,
            projects=[{'id':key,'name':key,'path':path} for key,path in stack['sources'].items()],
            resources=[{k:r[k] for k in ('id','name','kind','ownership')} for r in stack['definition'].get('resources',[])],
            actions=['start','stop','restart','destroy'],error=state.get('error',''),
            legacy_processes=[{'name':s['id'],'running':s['status']=='running'} for s in services])

    def log_paths(self,stack):
        root=Path(stack['directory'])
        return [root/'runtime.log',*([root/'skill-agent.log'] if 'skill' in stack['definition'] else []),*sorted((root/'logs').glob('*.log'))]

    def execute(self,args,stack):
        from command_runtime import start,stop
        from skill_execution import run as run_skill
        launch = run_skill if 'skill' in stack['definition'] else start
        if args.command=='start':return launch(stack)
        if args.command=='stop':return stop(stack)
        if args.command=='restart':stop(stack);return launch(stack)
        if args.command=='destroy':
            from command_runtime import destroy
            return destroy(stack,getattr(args,'confirmation',None))
        if args.command=='status':
            import json
            print(json.dumps(self.inspect(stack).dashboard_row(),indent=2));return
        raise ValueError('Unsupported command-stack operation.')

    def prepare(self,args):
        from stack_settings import freeze
        from command_runtime import prepare
        frozen=freeze(args.stack)
        if frozen['definition']['adapter']!='command':raise ValueError('Choose a command stack.')
        return prepare(args.slug,frozen)
