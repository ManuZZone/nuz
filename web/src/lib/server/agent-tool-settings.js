import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {runtimeDirectory, runtimePath} from './paths.js';
import {clarityModels, engineerPrompt, isVaguePrompt, proofreadPrompt} from './pi-prompt-clarity.js';

const file = runtimePath('agent-tools.json');
const defaults = () => ({promptClarity:{enabled:false}, promptProofreading:{enabled:false}});
const modelKey = harness => harness.kind+':'+harness.id;
const configuredModel = (tool, harness) => tool.models?.[modelKey(harness)] ?? (harness.id === 'pi' ? tool.model : undefined) ?? '';
const proofreadingLevel = tool => tool.level ?? (tool.mode === 'engineer' ? 2 : 0);

async function readSettings() {
  try { return {...defaults(), ...JSON.parse(await readFile(file, 'utf8'))}; }
  catch (error) { if (error.code === 'ENOENT') return defaults(); throw error; }
}

export async function readAgentToolSettings(harness) {
  const settings = await readSettings();
  const tools = Object.fromEntries(Object.keys(defaults()).map(key => [key, {
    enabled:settings[key].enabled, model:configuredModel(settings[key], harness),
    ...(key === 'promptProofreading' ? {level:proofreadingLevel(settings[key])} : {}),
  }]));
  return {tools,harness:{id:harness.id,name:harness.name}};
}

export async function saveAgentToolSettings(value, harness) {
  const settings = await readSettings();
  const keys = Object.keys(defaults()).filter(key => value?.[key] !== undefined);
  if (!keys.length) throw Error('Invalid tool settings.');
  for (const key of keys) {
    const {enabled, model, level} = value[key] || {};
    if (typeof enabled !== 'boolean' || typeof model !== 'string') throw Error('Invalid tool settings.');
    if (level !== undefined && (key !== 'promptProofreading' || !Number.isInteger(level) || level < 0 || level > 3)) throw Error('Invalid prompt engineering level.');
    settings[key] = {...settings[key], enabled, models:{...settings[key].models,[modelKey(harness)]:model},
      ...(level !== undefined ? {level} : {}),
    };
  }
  const explicit = keys.map(key => settings[key]).filter(tool => tool.enabled).map(tool => configuredModel(tool,harness)).filter(Boolean);
  if (explicit.length) {
    const {models} = await clarityModels(harness);
    if (!explicit.every(model => models.some(option => option.value === model))) {
      throw Error('Select a model available in '+harness.name+' or use the chat model.');
    }
  }
  await mkdir(runtimeDirectory, {recursive:true, mode:0o700});
  const temp = file+'.'+crypto.randomUUID()+'.tmp';
  await writeFile(temp, JSON.stringify(settings, null, 2), {mode:0o600});
  await rename(temp, file);
  return readAgentToolSettings(harness);
}

export async function prepareAgentPrompt(text, harness, chatModel) {
  const {promptClarity, promptProofreading} = await readSettings();
  let result = {text, corrections:[]};
  if ((!promptClarity.enabled && !promptProofreading.enabled) || typeof text !== 'string' || !text.trim()) return result;
  if (text.length > 50000) throw Error('Enter a message of up to 50,000 characters.');
  let vague;
  try {
    if (promptProofreading.enabled) {
      const level = proofreadingLevel(promptProofreading);
      const model = configuredModel(promptProofreading,harness) || chatModel;
      result = level ? await engineerPrompt(harness, model, text, level) : await proofreadPrompt(harness, model, text);
    }
    if (promptClarity.enabled) vague = await isVaguePrompt(harness, configuredModel(promptClarity,harness) || chatModel, result.text);
  } catch (error) { throw Error('Message not sent: '+error.message+' Try again or check Settings → Tools.'); }
  if (vague) throw Error('Message not sent. Add a detail about what you want the agent to do, then try again.');
  return result;
}
