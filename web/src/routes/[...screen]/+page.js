import {error,redirect} from '@sveltejs/kit';

export function load({params}){
  const [root,id,action,...extra]=params.screen.split('/');
  if(root==='chat'&&!id)redirect(307,'/bots');
  const valid=!extra.length&&(
    (root==='bots'&&(!id||id==='new'||/^bot-[a-f0-9-]{36}$/.test(id))&&(!action||(action==='edit'&&id&&id!=='new')))||
    (root==='infrastructure'&&!id)||
    ((root==='terminal'||root==='develop')&&!id)||
    (root==='workspace'&&id&&!action)||
    (root==='workspaces'&&(!id||id==='new')&&!action)||
    (root==='integrations'&&(!action||action==='edit')&&!(id==='new'&&action))||
    (root==='settings'&&(!id||['tools','stacks','environment','views','overrides','harnesses'].includes(id))&&!action)||
    (root==='monitoring'&&(!id||['terminals','processes','activity','cdn'].includes(id))&&!action)
  );
  if(!valid)error(404,'Page not found');
  return {};
}
