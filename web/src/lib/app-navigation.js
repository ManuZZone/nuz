import {page} from '$app/state';
import {pushState,replaceState} from '$app/navigation';

export function navigate(path,{replace=false}={}){
  if(path===(page.state.nuzPath||page.url.pathname+page.url.search))return;
  const depth=Number(page.state.nuzDepth)||0;
  (replace?replaceState:pushState)(path,{...page.state,nuzPath:path,nuzDepth:replace?depth:depth+1});
}
export function routeFor(url,developmentTerminal){
  const [root,id,action]=url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if(!root||root==='chat')return {page:'bots',bot:null,editing:false};
  if(root==='integrations')return {page:'adapters',integration:id==='new'?null:id,author:id==='new'||action==='edit'};
  if(root==='workspaces')return {page:'workspaces',create:id==='new'};
  if(root==='bots')return {page:'bots',bot:id||null,editing:action==='edit'};
  if(root==='infrastructure')return {page:'infrastructure'};
  if(developmentTerminal&&(root==='terminal'||root==='develop'))return {page:'development'};
  if(root==='settings')return id==='stacks' ? {page:'adapters',author:false} : {page:'settings',section:id==='harnesses'?'harnesses':'tools'};
  if(root==='monitoring')return {page:'monitoring',section:'activity'};
  return {page:'studio',workspace:root==='workspace'?id:null};
}
