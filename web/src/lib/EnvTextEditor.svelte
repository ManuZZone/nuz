<script>
  import { Button } from 'flowbite-svelte';
  import { onMount } from 'svelte';
  import { EditorState } from '@codemirror/state';
  import { EditorView, lineNumbers, keymap } from '@codemirror/view';
  import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
  import { StreamLanguage, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
  import { properties } from '@codemirror/legacy-modes/mode/properties';
  let { project, initial, endpoint='/settings/projects', context={} } = $props();
  let host, editor;
  let revision='',content='',lastSaved='',timer,disposed=false;
  let busy=$state(false),message=$state(''),error=$state(''),dirty=$state(false);
  function schedule(){clearTimeout(timer);timer=setTimeout(save,500);}
  onMount(()=>{
    revision=initial.revision;content=initial.content;lastSaved=content;
    editor=new EditorView({parent:host,state:EditorState.create({doc:content,extensions:[lineNumbers(),history(),keymap.of([...defaultKeymap,...historyKeymap]),StreamLanguage.define(properties),syntaxHighlighting(defaultHighlightStyle),EditorView.lineWrapping,EditorView.contentAttributes.of({'aria-label':`Environment file for ${project.name}`,spellcheck:'false'}),EditorView.updateListener.of(update=>{if(update.docChanged){content=update.state.doc.toString();dirty=content!==lastSaved;message='';error='';schedule();}}),EditorView.theme({'&':{fontSize:'12px',border:'1px solid #dce6df',borderRadius:'6px',overflow:'hidden'},'.cm-scroller':{fontFamily:'ui-monospace, Menlo, monospace',maxHeight:'340px',minHeight:'180px'},'.cm-gutters':{backgroundColor:'#f5f8f6',color:'#747b8a',borderRight:'1px solid #dce6df'},'.cm-content':{padding:'10px 0'}})]})});
    return()=>{disposed=true;clearTimeout(timer);if(dirty && !busy && !error)void save();editor.destroy();};
  });
  async function save(){
    clearTimeout(timer);if(busy || !dirty)return;
    busy=true;error='';const submitted=content;
    try{
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...context,action:'save-environment',id:project.id,revision,content:submitted,confirmation:true})});
      const data=await response.json();if(!response.ok)throw Error(data.error);
      revision=data.revision;lastSaved=submitted;dirty=content!==submitted;message='Saved automatically. Restart affected stacks to apply.';
    }catch(e){error=e.message;}finally{busy=false;if(dirty && !error){if(disposed)void save();else schedule();}}
  }
  function addVariable(){editor.dispatch({changes:{from:editor.state.doc.length,insert:(content.endsWith('\n')||!content?'':'\n')+'NEW_VARIABLE=\n'}});editor.focus();}
</script>
<div class="env-text-editor">

<div class="env-editor">
  <div class="editor-heading"><span>.env · {busy?'Saving…':error?'Not saved':dirty?'Unsaved changes':'Saved'}</span><Button color="alternative" size="sm" disabled={busy} onclick={addVariable}>+ Variable</Button></div>
  <div bind:this={host}></div>
  <p>Shared with this repository’s worktrees on next start. Global overrides and runtime-managed values take precedence. Values are literal; shell expansion is disabled.</p>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if message}<p role="status">{message}</p>{/if}
  {#if error}<Button color="alternative" size="sm" disabled={busy} onclick={save}>Retry save</Button>{/if}
</div>


</div>
