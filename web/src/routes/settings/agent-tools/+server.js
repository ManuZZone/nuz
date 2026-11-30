import {json} from '@sveltejs/kit';
import {readAgentToolSettings, saveAgentToolSettings} from '$lib/server/agent-tool-settings.js';
import {clarityModels} from '$lib/server/pi-prompt-clarity.js';
import {selectedHarness} from '$lib/server/harness-settings.js';

export async function POST({request, url}) {
  if (request.headers.get('origin') !== url.origin) return json({error:'Invalid origin.'}, {status:403});
  const headers = {'Cache-Control':'no-store'};
  try {
    const payload = await request.json();
    const harness = await selectedHarness();
    if (payload.action === 'read') return json(await readAgentToolSettings(harness), {headers});
    if (payload.harnessId !== harness.id) throw Error('The default harness changed. Reopen Tools to configure the current profile.');
    if (payload.action === 'models') return json(await clarityModels(harness), {headers});
    if (payload.action === 'save') return json(await saveAgentToolSettings(payload.settings,harness), {headers});
    throw Error('Invalid action.');
  } catch (error) { return json({error:error.message}, {status:400, headers}); }
}
