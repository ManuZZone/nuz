import {json} from '@sveltejs/kit';

export async function GET() {
  const sessions = globalThis[Symbol.for('application.codex-chat.v2')];
  const active = await Promise.all([...(sessions ?? [])].map(async ([key, entry]) => {
    // Sample live sessions without waiting for a harness that is still starting.
    const session = await Promise.race([entry, null]).catch(() => null);
    if (session?.state.status === 'running' && !session.deleted && !session.scope.global && sessions.get(key) === entry) {
      return session.slug;
    }
  }));
  return json({workspaces: [...new Set(active.filter(Boolean))]}, {headers:{'Cache-Control':'no-store'}});
}
