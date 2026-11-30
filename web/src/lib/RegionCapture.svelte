<script>
  import {onMount,tick,untrack} from 'svelte';
  let {enabled,context,number,captures,oncapture,onopen,onedit,onremove}=$props();
  let dialog=$state(),canvas=$state(),commentInput=$state(),pinLayer=$state();
  let editing=$state(null),editComment=$state('');
  const editedCapture=$derived(captures.find(file=>file.id===editing));
  let active=$state(false),busy=$state(false),selection=$state(null),comment=$state(''),error=$state('');
  let image=null,version=0;
  let anchor=$state(null);
  function close(){version++;dialog?.close();active=false;busy=false;image=null;anchor=null;selection=null;comment='';}
  $effect(()=>{context;untrack(()=>{close();editing=null;});});
  $effect(()=>{
    if(!pinLayer)return;
    if(captures.length&&!active&&!busy)pinLayer.showPopover();else pinLayer.hidePopover();
  });
  function confirmOnEnter(event,submit){if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();submit();}}
  function editPin(file){editing=file.id;editComment=file.captureComment;}
  function saveEdit(){if(!editComment.trim())return;onedit(editing,editComment.trim());editing=null;}
  onMount(()=>window.desktop?.onCaptureRequested?.(()=>start()));
  export async function start(){
    if(!enabled||busy||active)return;
    const attempt=++version;busy=true;error='';
    try{
      pinLayer?.hidePopover();editing=null;await tick();
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const shot=new Image();shot.src=await window.desktop.captureWindow();await shot.decode();
      if(attempt!==version)return;
      image=shot;onopen();active=true;selection=null;comment='';await tick();
      canvas.width=shot.naturalWidth;canvas.height=shot.naturalHeight;dialog.showModal();render();
    }catch(e){if(attempt===version){close();error=e.message;}}
    finally{if(attempt===version)busy=false;}
  }
  function point(event){const box=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(event.clientX-box.left)/box.width)),y:Math.max(0,Math.min(1,(event.clientY-box.top)/box.height))};}
  function render(){
    if(!canvas||!image)return;
    const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    ctx.drawImage(image,0,0);ctx.fillStyle='rgba(0,0,0,.55)';ctx.fillRect(0,0,w,h);
    if(selection?.width&&selection?.height){const {x,y,width,height}=selection;ctx.drawImage(image,x*w,y*h,width*w,height*h,x*w,y*h,width*w,height*h);ctx.strokeStyle='#fff';ctx.lineWidth=2*w/canvas.getBoundingClientRect().width;ctx.strokeRect(x*w,y*h,width*w,height*h);}
  }
  function down(event){
    if(event.button!==0||busy)return;
    anchor=point(event);selection=null;canvas.setPointerCapture(event.pointerId);event.preventDefault();render();
  }
  function move(event){
    if(!anchor)return;
    const end=point(event);selection={x:Math.min(anchor.x,end.x),y:Math.min(anchor.y,end.y),width:Math.abs(end.x-anchor.x),height:Math.abs(end.y-anchor.y)};render();
  }
  async function end(event){
    if(!anchor)return;move(event);anchor=null;
    if(!selection||Math.round(selection.width*canvas.width)<1||Math.round(selection.height*canvas.height)<1){selection=null;render();return;}
    await tick();commentInput.focus();
  }
  async function add(){
    if(busy||!selection||!comment.trim())return;
    const attempt=version;busy=true;error='';
    try{
      const crop=document.createElement('canvas');
      const x=Math.round(selection.x*image.naturalWidth),y=Math.round(selection.y*image.naturalHeight);
      crop.width=Math.min(image.naturalWidth-x,Math.round(selection.width*image.naturalWidth));
      crop.height=Math.min(image.naturalHeight-y,Math.round(selection.height*image.naturalHeight));
      crop.getContext('2d').drawImage(image,x,y,crop.width,crop.height,0,0,crop.width,crop.height);
      const blob=await new Promise((resolve,reject)=>crop.toBlob(value=>value?resolve(value):reject(Error('Could not export capture.')),'image/png'));
      if(attempt!==version)return;
      const added=await oncapture(new File([blob],`capture-${Date.now()}.png`,{type:'image/png'}),comment.trim(),{...selection});
      if(attempt===version){if(added)close();else error='Could not save the annotation. Your selection and comment are still here; retry or cancel.';}
    }catch(e){if(attempt===version)error=e.message;}
    finally{if(attempt===version)busy=false;}
  }
</script>
<dialog class="region-capture" bind:this={dialog} aria-label="Capture a region and add a comment" oncancel={event=>{event.preventDefault();close();}}>
  {#if active}
    <canvas bind:this={canvas} aria-label="Drag to select a screenshot region" onpointerdown={down} onpointermove={move} onpointerup={end} onpointercancel={()=>{anchor=null;selection=null;render();}}></canvas>
    <div class="capture-hint">Drag to capture a region · Esc to cancel <button type="button" onclick={close} aria-label="Cancel capture">×</button></div>
    {#if selection&&!anchor}
      <form class="capture-pin" style:left={`clamp(12px, ${selection.x*100}vw, max(12px, calc(100vw - 340px)))`} style:top={`clamp(56px, ${(selection.y+selection.height)*100}dvh, max(56px, calc(100dvh - 240px)))`} onsubmit={event=>{event.preventDefault();add();}}>
        <label><span class="pin-number">{number}</span> Comment for this capture<textarea bind:this={commentInput} bind:value={comment} rows="3" required disabled={busy} placeholder="What should the agent change here?" onkeydown={event=>confirmOnEnter(event,add)}></textarea></label>
        {#if error}<p role="alert">{error}</p>{/if}
        <div class="pin-actions"><button type="button" onclick={close}>Cancel</button><button type="submit" disabled={busy||!comment.trim()}>{busy?'Saving…':'Save annotation'}</button></div>
      </form>
    {/if}
  {/if}
</dialog>
<div class="saved-pins" popover="manual" bind:this={pinLayer} aria-label="Screenshot annotations">
  {#each captures as file,index (file.id)}
    <button class="saved-pin" class:sent={file.sent} type="button" style:left={file.region?`clamp(18px, ${file.region.x*100}vw, calc(100vw - 18px))`:'calc(100vw - 28px)'} style:top={file.region?`clamp(44px, ${file.region.y*100}dvh, calc(100dvh - 2px))`:`${52+index*48}px`} title={file.captureComment} aria-label={'Open saved annotation '+(index+1)} aria-expanded={editing===file.id} onclick={()=>editPin(file)}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m5 12 4 4 10-10"/></svg><span class="pin-index">{index+1}</span></button>
  {/each}
  {#if editedCapture}
    <section class="annotation-editor" aria-label="Edit screenshot annotation" style:left={editedCapture.region?`clamp(12px, calc(${editedCapture.region.x*100}vw + 40px), max(12px, calc(100vw - 352px)))`:'max(12px, calc(100vw - 396px))'} style:top={editedCapture.region?`clamp(12px, ${editedCapture.region.y*100}dvh, max(12px, calc(100dvh - 440px)))`:'12px'}>
    <form onsubmit={event=>{event.preventDefault();saveEdit();}}>
      <div class="editor-heading"><strong>Annotation {captures.findIndex(file=>file.id===editing)+1}</strong><button type="button" aria-label="Close annotation" onclick={()=>editing=null}>×</button></div>
      <img src={editedCapture.url} alt={'Captured region for annotation '+(captures.findIndex(file=>file.id===editing)+1)}/>
      <label>Comment<textarea bind:value={editComment} rows="3" required onkeydown={event=>confirmOnEnter(event,saveEdit)}></textarea></label>
      <div class="pin-actions"><button type="button" onclick={()=>{onremove(editing);editing=null;}}>Remove</button><button type="submit" disabled={!editComment.trim()}>Save annotation</button></div>
    </form>
    </section>
  {/if}
</div>
{#if error&&!active}<div class="capture-error" role="alert">{error}<button type="button" onclick={()=>error=''} aria-label="Dismiss capture error">×</button></div>{/if}
<style>
 dialog.region-capture{position:fixed;inset:0;margin:0;padding:0;border:0;border-radius:0;width:100vw;height:100dvh;max-width:none;max-height:none;background:transparent;overflow:hidden;color:#fff;box-shadow:none}
 .region-capture::backdrop{background:transparent}
 canvas{display:block;width:100%;height:100%;cursor:crosshair;touch-action:none}
 .capture-hint{position:absolute;top:12px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:16px;max-width:calc(100vw - 24px);padding:8px 12px;border-radius:var(--ui-radius-panel);background:#202520;font:13px/20px var(--ui-font);white-space:normal}
 button{cursor:pointer;font:inherit}.capture-hint button{border:0;background:transparent;color:inherit;font-size:22px}
 .capture-pin{position:absolute;width:min(320px,calc(100vw - 24px));max-height:calc(100dvh - 68px);overflow:auto;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:var(--ui-radius-panel);background:var(--surface);color:var(--ink);box-shadow:var(--shadow);font:13px/20px var(--ui-font)}
 .capture-pin label,.annotation-editor label{display:block;margin:0;font:inherit}
 .pin-number{display:inline-grid;place-items:center;width:24px;height:24px;margin-right:6px;border-radius:50%;background:#315b47;color:#fff}
 textarea{display:block;width:100%;box-sizing:border-box;margin-top:10px;padding:8px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:var(--surface);color:var(--ink);resize:vertical;font:inherit}
 .pin-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:12px}.pin-actions button{padding:6px 10px;border:1px solid var(--line);border-radius:var(--ui-radius-control);background:transparent}.pin-actions button[type=submit]{background:#315b47;color:#fff}.pin-actions button:disabled{opacity:.5;cursor:default}
 .capture-pin p{margin:8px 0;color:var(--danger)}.capture-error{position:fixed;bottom:24px;left:24px;z-index:10000;padding:12px;background:var(--surface);color:var(--danger);border:1px solid var(--line);border-radius:var(--ui-radius-panel)}
 .saved-pins{position:fixed;inset:0;margin:0;padding:0;border:0;width:100vw;height:100dvh;max-width:none;max-height:none;background:transparent;pointer-events:none;overflow:visible}
 .saved-pins::backdrop{background:transparent;pointer-events:none}
 .saved-pin{--pin-fill:var(--success);position:absolute;display:grid;place-items:center;width:32px;height:32px;padding:0;border:2px solid white;border-radius:50%;background:var(--pin-fill);color:white;filter:drop-shadow(0 2px 4px #0005);transform:translate(-50%,-40px);pointer-events:auto;font:600 13px/20px var(--ui-font)}
 .saved-pin::before,.saved-pin::after{content:'';position:absolute;left:50%;transform:translateX(-50%);width:0;height:0;border-style:solid;border-bottom:0;border-left-color:transparent;border-right-color:transparent}
 .saved-pin::before{bottom:-10px;border-width:10px 8px 0;border-top-color:white}
 .saved-pin::after{bottom:-7px;border-width:8px 6px 0;border-top-color:var(--pin-fill)}
 .saved-pin.sent{--pin-fill:#666f68}
 .pin-index{position:absolute;right:-5px;top:-5px;display:grid;place-items:center;min-width:16px;height:16px;padding:0 3px;border-radius:8px;background:var(--surface);color:var(--success);border:1px solid var(--success);font:600 10px/14px var(--ui-font)}
 .annotation-editor{position:absolute;box-sizing:border-box;pointer-events:auto;margin:0;padding:10px;width:min(340px,calc(100vw - 24px));max-height:min(420px,calc(100dvh - 24px));border:1px solid var(--line);border-radius:var(--ui-radius-panel);background:var(--surface);color:var(--ink);overflow:auto;box-shadow:var(--shadow);font:13px/20px var(--ui-font)}
 .annotation-editor form{margin:0;padding:0}
 .editor-heading{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
 .editor-heading button{padding:0;width:28px;height:28px;border:0;background:transparent;font-size:22px}
 .annotation-editor img{display:block;max-width:100%;max-height:180px;margin:0 auto 10px;object-fit:contain}
</style>
