import {
  createAgentSession,DefaultResourceLoader,SessionManager,SettingsManager,ModelRuntime,
  createCodemodeExtension,createMcpExtension,createToolSearchExtension,getAgentDir,
  parseArgs,resolveCliModel,resolveModelScopeWithDiagnostics,initTheme,Theme,getPackageDir,
} from '@earendil-works/pi-coding-agent';
import {readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';

async function promptText(value,cwd){
  if(value===undefined)return undefined;
  try{return await readFile(resolve(cwd,value),'utf8');}
  catch(error){if(['ENOENT','ENAMETOOLONG','ENOTDIR'].includes(error.code))return value;throw error;}
}
export async function createDesktopAgent({cwd,args=[],emit}){
  const options=parseArgs(args);
  const errors=options.diagnostics.filter(item=>item.type==='error');
  if(errors.length)throw Error(errors.map(item=>item.message).join('\n'));
  if(options.messages.length||options.fileArgs.length||options.continue||options.resume||options.fork||options.print||options.export||options.sessionId)throw Error('NuZ owns conversation selection. Remove interactive session arguments.');
  if(options.offline)process.env.PI_OFFLINE='1';
  const agentDir=getAgentDir();
  const settingsManager=SettingsManager.create(cwd,agentDir,options.projectTrustOverride===undefined?{}:{projectTrusted:options.projectTrustOverride});
  initTheme(options.useTheme||settingsManager.getTheme()||'dark',false);
  const palette=JSON.parse(await readFile(join(getPackageDir(),'dist/modes/interactive/theme/dark.json'),'utf8'));
  const colors=Object.fromEntries(Object.entries(palette.colors).map(([key,value])=>[key,palette.vars[value]??value]));
  const theme=new Theme(colors, {}, 'truecolor', {name:'NuZ',appearance:'dark'});
  const dialogs=new Map();
  function ask(method,fields,opts){
    return new Promise(resolve=>{
      const id=crypto.randomUUID();
      const finish=value=>{const pending=dialogs.get(id);if(!pending)return;clearTimeout(pending.timer);opts?.signal?.removeEventListener('abort',cancel);dialogs.delete(id);resolve(value);};
      const cancel=()=>finish(method==='confirm'?false:undefined);
      dialogs.set(id,{finish,cancel,method});
      if(opts?.signal?.aborted){cancel();return;}
      opts?.signal?.addEventListener('abort',cancel,{once:true});
      if(opts?.timeout)dialogs.get(id).timer=setTimeout(cancel,opts.timeout);
      emit({type:'extension_ui_request',id,method,...fields,...(opts?.timeout?{timeout:opts.timeout}:{})});
    });
  }
  const nothing=()=>{};
  const ui={
    select:(title,choices,opts)=>ask('select',{title,options:choices},opts),
    confirm:(title,message,opts)=>ask('confirm',{title,message},opts),
    input:(title,placeholder,opts)=>ask('input',{title,placeholder},opts),
    editor:(title,prefill)=>ask('editor',{title,prefill}),
    notify:(message,notifyType)=>emit({type:'extension_ui_request',method:'notify',message,notifyType}),
    setStatus:(statusKey,statusText)=>emit({type:'extension_ui_request',method:'setStatus',statusKey,statusText}),
    setWidget:(key,content)=>{if(Array.isArray(content))emit({type:'extension_ui_request',method:'setWidget',widgetKey:key,widgetLines:content});},
    setTitle:title=>emit({type:'extension_ui_request',method:'setTitle',title}),
    setEditorText:text=>emit({type:'extension_ui_request',method:'set_editor_text',text}),
    pasteToEditor:text=>emit({type:'extension_ui_request',method:'set_editor_text',text}),
    getEditorText:()=>'',getEditorComponent:()=>undefined,getToolsExpanded:()=>false,
    custom:async()=>undefined,onTerminalInput:()=>nothing,
    setWorkingMessage:nothing,setWorkingVisible:nothing,setWorkingIndicator:nothing,setHiddenThinkingLabel:nothing,
    setFooter:nothing,setHeader:nothing,addAutocompleteProvider:nothing,setEditorComponent:nothing,setToolsExpanded:nothing,
    theme,getAllThemes:()=>[],getTheme:()=>undefined,setTheme:()=>({success:false,error:'Themes are controlled by NuZ.'}),
  };
  const loader=new DefaultResourceLoader({
    cwd,agentDir,settingsManager,
    additionalExtensionPaths:[...(options.extensions||[]),...(!options.noSession?[fileURLToPath(new URL('./response-style.mjs',import.meta.url))]:[])],additionalSkillPaths:options.skills,
    additionalPromptTemplatePaths:options.promptTemplates,additionalThemePaths:options.themes,
    noExtensions:options.noExtensions,noSkills:options.noSkills,noPromptTemplates:options.noPromptTemplates,
    noThemes:options.noThemes,noContextFiles:options.noContextFiles,
    disabledBuiltinExtensions:options.noMcp?['mcp']:[],
    systemPrompt:await promptText(options.systemPrompt,cwd),
    appendSystemPrompt:await Promise.all((options.appendSystemPrompt||[]).map(value=>promptText(value,cwd))),
    extensionFactories:[
      {name:'codemode',builtin:true,replaceable:true,factory:createCodemodeExtension({mode:'on'})},
      {name:'tool_search',builtin:true,replaceable:true,factory:createToolSearchExtension()},
      {name:'mcp',builtin:true,replaceable:true,factory:createMcpExtension()},
    ],
  });
  await loader.reload();
  const extensions=loader.getExtensions();
  if(extensions.errors.length)throw Error(extensions.errors.map(item=>item.error).join('\n'));
  for(const [name,value] of options.unknownFlags){
    if(!extensions.extensions.some(extension=>extension.flags.has(name)))throw Error('Unknown agent option: --'+name);
    extensions.runtime.flagValues.set(name,value);
  }
  const modelRuntime=await ModelRuntime.create({authPath:join(agentDir,'auth.json'),modelsPath:join(agentDir,'models.json')});
  const manager=options.noSession?SessionManager.inMemory(cwd):options.session?SessionManager.open(resolve(cwd,options.session),undefined,cwd):SessionManager.create(cwd,options.sessionDir);
  const restored=manager.buildSessionContext();
  const created=await createAgentSession({cwd,agentDir,settingsManager,resourceLoader:loader,modelRuntime,sessionManager:manager,
    noTools:options.noTools?'all':options.noBuiltinTools?'builtin':undefined,tools:options.tools,excludeTools:options.excludeTools});
  const session=created.session;
  const unsubscribe=session.subscribe(emit);
  try{
    await session.bindExtensions({uiContext:ui,mode:'rpc',onError:error=>emit({type:'extension_error',message:error.error||error.message}),shutdownHandler:()=>emit({type:'shutdown_requested'})});
    const explicit=options.provider!==undefined||options.model!==undefined;
    const provider=explicit?options.provider:restored.model?.provider||settingsManager.getDefaultProvider();
    const model=explicit?options.model:restored.model?.modelId||settingsManager.getDefaultModel();
    const selected=resolveCliModel({cliProvider:provider,cliModel:model,cliThinking:options.thinking,inlineApiKey:!!options.apiKey,modelRuntime});
    if(selected.error)throw Error(selected.error);
    if(options.apiKey){if(!selected.model)throw Error('Choose a provider/model for the runtime API key.');await modelRuntime.setRuntimeApiKey(selected.model.provider,options.apiKey);}
    if(selected.model)await session.setModel(selected.model);
    if(options.thinking||selected.thinkingLevel)session.setThinkingLevel(options.thinking||selected.thinkingLevel);
    if(options.models)session.setScopedModels((await resolveModelScopeWithDiagnostics(options.models,modelRuntime)).scopedModels);
    if(created.modelFallbackMessage&&!selected.model)throw Error(created.modelFallbackMessage);
  }
  catch(error){await session.extensionRunner?.emit({type:'session_shutdown',reason:'quit'});unsubscribe();session.dispose();throw error;}
  if(options.name)session.setSessionName(options.name);
  return {
    session,modelRuntime,loader,
    respond(message){const pending=dialogs.get(message.id);if(!pending)throw Error('This request has expired.');if(message.cancelled)pending.cancel();else pending.finish(pending.method==='confirm'?message.confirmed===true:message.value);},
    async close(){for(const request of dialogs.values())request.cancel();session.clearQueue();await session.abort();await session.extensionRunner?.emit({type:'session_shutdown',reason:'quit'});unsubscribe();session.dispose();},
  };
}
