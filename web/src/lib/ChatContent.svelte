<script>
 import {onMount} from 'svelte';
 import DOMPurify from 'dompurify';
 import {chatMarkup} from './chat-markup.js';
 let {text='',format='markdown',language='text'}=$props();
 let root,html=$state(''),copyStatus=$state('');
 $effect(()=>{
  html=DOMPurify.sanitize(chatMarkup(text,format,language),{
   ALLOWED_TAGS:['p','br','hr','strong','em','del','h1','h2','h3','h4','h5','h6','ul','ol','li','blockquote','a','pre','code','span','div','table','thead','tbody','tr','th','td','details','summary','button','input'],
   ALLOWED_ATTR:['class','href','target','rel','open','type','disabled','checked','start','aria-label','data-copy-code'],
   ALLOW_DATA_ATTR:false
  });
 });
 onMount(()=>{
  let timer;
  async function copy(event){
   const button=event.target.closest('[data-copy-code]');if(!button||!root.contains(button))return;
   event.preventDefault();event.stopPropagation();
   const code=button.closest('.code-block')?.querySelector('code');if(!code)return;
   try{await navigator.clipboard.writeText(code.textContent||'');button.textContent='Copied';copyStatus='Code copied';}
   catch{button.textContent='Copy failed';copyStatus='Could not copy. Select the code to copy it manually.';}
   clearTimeout(timer);timer=setTimeout(()=>{if(button.isConnected)button.textContent='Copy';copyStatus='';},2000);
  }
  root.addEventListener('click',copy);
  return ()=>{root.removeEventListener('click',copy);clearTimeout(timer);};
 });
</script>
<div class="chat-rich" bind:this={root}>{@html html}</div>
<span class="sr-only" role="status">{copyStatus}</span>
<style>
.chat-rich{min-width:0;max-width:100%;overflow-wrap:anywhere;line-height:1.65;white-space:normal}
.chat-rich :global(p){margin:0 0 10px}.chat-rich :global(> :last-child){margin-bottom:0}
.chat-rich :global(h1),.chat-rich :global(h2),.chat-rich :global(h3),.chat-rich :global(h4),.chat-rich :global(h5),.chat-rich :global(h6){margin:16px 0 8px;font-weight:600;line-height:1.4;font-size:14px}.chat-rich :global(h1){font-size:18px}.chat-rich :global(h2){font-size:16px}
.chat-rich :global(ul),.chat-rich :global(ol){margin:8px 0;padding-left:24px}.chat-rich :global(ul){list-style:disc}.chat-rich :global(ol){list-style:decimal}.chat-rich :global(li){margin:4px 0}.chat-rich :global(li > p){margin:0}
.chat-rich :global(a){color:#91badc;text-decoration:underline;text-underline-offset:3px}
.chat-rich :global(blockquote){border-left:2px solid var(--line);margin:12px 0;padding:0 12px;color:var(--muted)}
.chat-rich :global(hr){border:0;border-top:1px solid var(--line);margin:14px 0}
.chat-rich :global(:not(pre)>code){font:12px/1.6 ui-monospace,monospace;background:var(--surface-raised);color:var(--ink);padding:2px 4px;border-radius:var(--ui-radius-badge)}
.chat-rich :global(.code-block){margin:10px 0;border:1px solid var(--line);border-radius:var(--ui-radius-panel);overflow:hidden;background:var(--surface-raised)}
.chat-rich :global(.code-block>summary){display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 10px;cursor:pointer;font:500 11px/18px var(--ui-font);color:var(--muted);border-bottom:1px solid var(--line)}
.chat-rich :global(.code-block>summary>span)::before{content:'▸';display:inline-block;margin-right:6px}.chat-rich :global(.code-block[open]>summary>span)::before{transform:rotate(90deg)}
.chat-rich :global(button){font:inherit;border:0;border-radius:var(--ui-radius-icon);padding:2px 6px;background:transparent;color:inherit;cursor:pointer}.chat-rich :global(button:hover){background:var(--line)}.chat-rich :global(button:focus-visible){outline:2px solid var(--color-primary);outline-offset:2px}
.chat-rich :global(.code-block>pre){margin:0;padding:10px 12px;overflow:auto;max-height:320px;white-space:pre;overflow-wrap:normal;font:12px/1.65 ui-monospace,monospace;background:transparent}
.chat-rich :global(.code-block code){display:block;margin:0;padding:0;border:0;border-radius:0;background:transparent;font:inherit;white-space:inherit;color:var(--ink)}
.chat-rich :global(.hljs-keyword),.chat-rich :global(.hljs-selector-tag),.chat-rich :global(.hljs-literal){color:#d8a9e0}.chat-rich :global(.hljs-string),.chat-rich :global(.hljs-attr),.chat-rich :global(.hljs-addition){color:#98cba7}.chat-rich :global(.hljs-number),.chat-rich :global(.hljs-built_in){color:#d9b37b}.chat-rich :global(.hljs-title),.chat-rich :global(.hljs-name){color:#91badc}.chat-rich :global(.hljs-comment){color:#a0a0a0;font-style:italic}.chat-rich :global(.hljs-deletion){color:var(--danger)}.chat-rich :global(.hljs-meta){color:#b5c58e}
.chat-rich :global(.table-scroll){max-width:100%;overflow:auto;margin:12px 0;border:1px solid var(--line);border-radius:var(--ui-radius-panel)}
.chat-rich :global(table){border-collapse:collapse;width:100%;font-size:12px}
.chat-rich :global(th),.chat-rich :global(td){padding:8px 10px;text-align:left;overflow-wrap:normal;word-break:normal}
.chat-rich :global(th + th),.chat-rich :global(td + td){border-inline-start:1px solid var(--line)}
.chat-rich :global(tbody td){border-top:1px solid var(--line)}
.chat-rich :global(th){font-weight:600;background:var(--surface-raised)}
</style>
