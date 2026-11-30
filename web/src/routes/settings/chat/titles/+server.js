import {json} from '@sveltejs/kit';
import {readSavedChats} from '$lib/server/chat-storage.js';

export async function POST({request, url}) {
  if (request.headers.get('origin') !== url.origin) return json({error:'Invalid origin.'}, {status:403});
  try {
    const {slugs} = await request.json();
    if (!Array.isArray(slugs)) return json({error:'Invalid workspace list.'}, {status:400});
    const titles = [];
    for (const slug of new Set(slugs)) {
      const chats = await readSavedChats(slug);
      for (const {id,title} of chats ?? []) titles.push({slug,id,title});
    }
    return json({titles}, {headers:{'Cache-Control':'no-store'}});
  } catch {
    return json({error:'Could not read chat titles.'}, {status:400});
  }
}
