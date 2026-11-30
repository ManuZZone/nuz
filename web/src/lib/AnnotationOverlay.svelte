<script>
  import { Button } from 'flowbite-svelte';
  import Icon from './Icon.svelte';
  import { tick } from 'svelte';
  let active=$state(false),busy=$state(false),error=$state(''),canvas=$state(),background=null;
  let copying=$state(false),copyMessage=$state('');
  let color=$state('#246644'),width=$state(4),strokes=$state([]),current=null;
  export async function start(){
    if(busy || active)return;busy=true;error='';copyMessage='';
    try{
      const image=new Image();
      image.src=await window.desktop.captureWindow();
      await image.decode();
      background=document.createElement('canvas');background.width=image.naturalWidth;background.height=image.naturalHeight;
      background.getContext('2d').drawImage(image,0,0);
      strokes=[];active=true;await tick();canvas.width=background.width;canvas.height=background.height;render();
    }catch(e){error=e.message;}
    finally{busy=false;}
  }
  function render(){if(!canvas || !background)return;const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(background,0,0);for(const stroke of strokes){ctx.strokeStyle=stroke.color;ctx.fillStyle=stroke.color;ctx.lineWidth=stroke.width*canvas.width;ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();stroke.points.forEach(([x,y],i)=>{if(i)ctx.lineTo(x*canvas.width,y*canvas.height);else ctx.moveTo(x*canvas.width,y*canvas.height);});ctx.stroke();if(stroke.points.length===1){const [x,y]=stroke.points[0];ctx.beginPath();ctx.arc(x*canvas.width,y*canvas.height,ctx.lineWidth/2,0,Math.PI*2);ctx.fill();}}}
  function point(event){const box=canvas.getBoundingClientRect();return [(event.clientX-box.left)/box.width,(event.clientY-box.top)/box.height];}
  function down(event){if(event.button!==0)return;canvas.setPointerCapture(event.pointerId);current={color,width:width/canvas.getBoundingClientRect().width,points:[point(event)]};strokes.push(current);current=strokes[strokes.length-1];event.preventDefault();render();}
  function move(event){if(!current)return;current.points.push(point(event));render();}
  function end(){current=null;}
  function close(){active=false;background=null;strokes=[];current=null;}
  function undo(){current=null;strokes.pop();render();}
  function clear(){current=null;strokes=[];render();}
  async function copyImage(){
    if(copying)return;
    copying=true;copyMessage='';
    try{
      if(!navigator.clipboard?.write || !window.ClipboardItem)throw Error('Image clipboard is unavailable in this browser. Use Download PNG.');
      const png=new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Could not export image.')),'image/png'));
      await navigator.clipboard.write([new ClipboardItem({'image/png':png})]);
      copyMessage='Image copied';
    }catch(e){copyMessage='';error=e.name==='NotAllowedError'?'Clipboard permission denied. Allow clipboard access or use Download PNG.':e.message;}
    finally{copying=false;}
  }
  async function download(){
    try{
      const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('Could not export image.')),'image/png'));
      await window.desktop.saveImage(new Uint8Array(await blob.arrayBuffer()));
    }catch(e){error=e.message;}
  }
</script>
<svelte:window onkeydown={event=>{if(active && event.key==='Escape'){event.preventDefault();close();}}} />
<div class="annotation-overlay">


{#if active}
  <div class="annotation-overlay" role="dialog" aria-label="Annotate dashboard" aria-modal="true" data-react-grab-ignore>
    <canvas bind:this={canvas} onpointerdown={down} onpointermove={move} onpointerup={end} onpointercancel={end} aria-label="Draw on the dashboard screenshot"></canvas>
    <div class="annotation-tools" role="toolbar" aria-label="Drawing tools">
      {#if copyMessage}<span role="status">{copyMessage}</span>{/if}
      <Button color="alternative" aria-label="Undo" title="Undo" disabled={!strokes.length} onclick={undo}><Icon name="back" size={18}/></Button>
      <Button color="alternative" aria-label="Clear drawing" title="Clear drawing" disabled={!strokes.length} onclick={clear}><Icon name="erase" size={18}/></Button>
      <Button color="alternative" aria-label="Copy image" title={copying?'Copying…':'Copy image'} disabled={copying} onclick={copyImage}><Icon name="copy" size={18}/></Button>
      <Button color="alternative" aria-label="Download PNG" title="Download PNG" onclick={download}><Icon name="download" size={18}/></Button>
      <Button color="alternative" class="annotation-close" onclick={close} aria-label="Close annotations" title="Close annotations"><Icon name="close" size={18}/></Button>
    </div>
  </div>
{/if}
{#if error}<div class="annotation-error" role="alert">{error}<Button color="alternative" size="sm" onclick={()=>error=''} aria-label="Dismiss capture error">×</Button></div>{/if}


</div>
