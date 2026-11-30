<script>
  import {onMount} from 'svelte';
  import {MODE_DRAWS,resolvePreset} from 'thinking-orbs/engine';
  let {phase='idle',size=20,label='Agent'}=$props();
  let canvas=$state(),reduced=$state(false),dark=$state(false);
  const orbState=$derived(({thinking:'solving',working:'working',writing:'composing',executing:'weaving',compacting:'shaping',waiting:'listening',connecting:'connecting',error:'breathing',idle:'breathing'})[phase]||'working');
  const paused=$derived(['idle','waiting','error'].includes(phase));
  onMount(()=>{
    const motion=matchMedia('(prefers-reduced-motion: reduce)'),scheme=matchMedia('(prefers-color-scheme: dark)');
    const update=()=>{
      reduced=motion.matches;
      for(let element=canvas;element;element=element.parentElement){
        const theme=element.getAttribute('data-theme');
        if(theme==='dark'||element.classList.contains('dark')){dark=true;return;}
        if(theme==='light'||element.classList.contains('light')){dark=false;return;}
      }
      // Workspace's chat surface is light even when the OS uses dark mode.
      dark=false;
    };
    update();motion.addEventListener('change',update);scheme.addEventListener('change',update);
    const observer=new MutationObserver(update);observer.observe(document.documentElement,{attributes:true,attributeFilter:['class','data-theme'],subtree:true});
    return ()=>{motion.removeEventListener('change',update);scheme.removeEventListener('change',update);observer.disconnect();};
  });
  $effect(()=>{
    const node=canvas,state=orbState,freeze=paused||reduced,isDark=dark,displaySize=size;
    if(!node)return;
    // The library has two independently tuned presets, not arbitrary sizes.
    const presetSize=displaySize===64?64:20;
    const ratio=Math.min(2,window.devicePixelRatio||1);
    node.width=Math.round(displaySize*ratio);node.height=Math.round(displaySize*ratio);
    const context=node.getContext('2d');if(!context)return;
    const {mode,speed,opts}=resolvePreset(state,presetSize);
    const draw=time=>{context.setTransform(ratio*displaySize/presetSize,0,0,ratio*displaySize/presetSize,0,0);context.clearRect(0,0,presetSize,presetSize);MODE_DRAWS[mode](context,presetSize,time,isDark,opts);};
    let frame=0,visible=true;
    const stop=()=>{cancelAnimationFrame(frame);frame=0;};
    const tick=()=>{draw(performance.now()/1000*speed);frame=requestAnimationFrame(tick);};
    const sync=()=>{stop();if(!freeze&&visible&&document.visibilityState!=='hidden')frame=requestAnimationFrame(tick);};
    draw(freeze ? 0.6 : performance.now()/1000*speed);
    const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();});observer.observe(node);
    document.addEventListener('visibilitychange',sync);
    return ()=>{stop();observer.disconnect();document.removeEventListener('visibilitychange',sync);};
  });
</script>
<span role="img" aria-label={label} title={label} class="orb-icon"><canvas aria-hidden="true" bind:this={canvas} class="thinking-orb" data-phase={phase} data-orb-state={orbState} style:width={size+'px'} style:height={size+'px'}></canvas></span>
<style>
  .orb-icon{display:inline-flex;flex-shrink:0;vertical-align:middle}
  .thinking-orb{display:block;flex-shrink:0;background:transparent}
</style>
