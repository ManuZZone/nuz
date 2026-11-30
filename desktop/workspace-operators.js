export function startWorkspaceOperators(origin,token){
  let stopped=false,timer,lastError='';
  const controller=new AbortController();
  async function reconcile(){
    try{
      const response=await fetch(origin+'/__workspace/operator',{method:'POST',signal:controller.signal,headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'reconcile'})});
      const result=await response.json();
      if(!response.ok||!result.ok)throw Error(result.error||JSON.stringify(result.errors));
      lastError='';
    }catch(error){if(!stopped&&error.message!==lastError){lastError=error.message;console.error('Workspace operators:',error.message);}}
    finally{if(!stopped){timer=setTimeout(reconcile,5000);timer.unref();}}
  }
  void reconcile();
  return()=>{stopped=true;clearTimeout(timer);controller.abort();};
}
