<script>
  let {width=$bindable(null)}=$props();
  let dragging=$state(false);
  function resize(element,clientX){
    const bounds=element.parentElement.getBoundingClientRect();
    width=Math.round(Math.max(280,Math.min(bounds.width-240,bounds.right-clientX))/bounds.width*10000)/100+'%';
    window.dispatchEvent(new Event('resize'));
  }
  function start(event){
    if(event.button!==0)return;
    event.preventDefault();dragging=true;event.currentTarget.setPointerCapture(event.pointerId);
  }
  function keyboard(event){
    if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();
    const bounds=event.currentTarget.getBoundingClientRect();
    resize(event.currentTarget,bounds.left+bounds.width/2+(event.key==='ArrowLeft'?-16:16));
  }
</script>
<button type="button" class="chat-resize-handle" class:dragging aria-label="Resize chat panel" title="Drag to resize chat · arrow keys to adjust" onpointerdown={start} onpointermove={event=>{if(dragging)resize(event.currentTarget,event.clientX);}} onpointerup={()=>dragging=false} onpointercancel={()=>dragging=false} onlostpointercapture={()=>dragging=false} onkeydown={keyboard}><span></span></button>
<style>
.chat-resize-handle{position:absolute;top:0;bottom:0;right:calc(clamp(280px,var(--chat-width,var(--chat-default-width)),calc(100% - 240px)) - 5px);z-index:40;width:10px;min-width:10px;padding:0;border:0;border-radius:0;background:transparent;cursor:col-resize;touch-action:none;box-shadow:none}.chat-resize-handle span{position:absolute;top:50%;left:3px;width:4px;height:36px;border-radius:2px;background:var(--line);transform:translateY(-50%)}.chat-resize-handle:hover span,.chat-resize-handle:focus-visible span,.dragging span{background:var(--ink)}.dragging{position:fixed;inset:0;width:100%;height:100%;cursor:col-resize}.dragging span{display:none}
</style>
