(() => {
  if (window.parent === window || window.__navigationBridge) return;
  window.__navigationBridge = true;
  const allowedParents = [];
  // Loading this script explicitly from a Workspace origin opts into that dashboard.
  // Never trust an arbitrary embedding parent's referrer as authorization.
  try {
    const scriptOrigin=new URL(document.currentScript?.src).origin;
    if(scriptOrigin!==location.origin && /^https?:/.test(scriptOrigin))allowedParents.push(scriptOrigin);
  } catch {}
  let parentOrigin = allowedParents.find(origin => document.referrer.startsWith(origin + '/')) || allowedParents[0];
  const key = '__navigationDepth';
  let depth = history.state?.[key] || 0;
  let maxDepth = depth;
  const canBack = () => window.navigation ? window.navigation.canGoBack : depth > 0;
  const canForward = () => window.navigation ? window.navigation.canGoForward : depth < maxDepth;
  const push = history.pushState.bind(history);
  const replace = history.replaceState.bind(history);
  const report = () => parent.postMessage({type:'workspace:navigation',url:location.href,canGoBack:canBack(),canGoForward:canForward()},parentOrigin);
  replace({...history.state,[key]:depth},'');
  history.pushState = (state,title,url) => {push({...state,[key]:++depth},title,url);maxDepth=depth;report()};
  history.replaceState = (state,title,url) => {replace({...state,[key]:depth},title,url);report()};
  addEventListener('popstate',()=>{depth=history.state?.[key]||0;report()});
  addEventListener('hashchange',report);
  addEventListener('pageshow',report);
  addEventListener('message',event=>{
    if(!allowedParents.includes(event.origin) || event.source!==parent)return;
    parentOrigin=event.origin;
    if(event.data?.type==='workspace:back' && canBack())history.back();
    if(event.data?.type==='workspace:forward' && canForward())history.forward();
    if(event.data?.type==='workspace:reload')location.reload();
    if(event.data?.type==='workspace:query')report();
  });
  // Also covers native links/full document navigation without changing app code.
  if(window.navigation){
    window.navigation.addEventListener('currententrychange',()=>{
      depth=window.navigation.currentEntry?.index||0;report();
    });
    depth=Math.max(depth,window.navigation.currentEntry?.index||0);
  }
  report();
})();
