/** One reactive owner for both views, polling, commands and user requests. */
export class AgentSession {
  constructor(endpoint='/settings/session'){this.endpoint=endpoint;}
  data = $state(null);
  chats = $state(null);
  actionError = $state('');
  pollError = $state('');
  get error() { return this.actionError || this.pollError; }
  pendingAction = $state(null);
  get busy() { return this.pendingAction !== null; }
  reviewVersion = $state(0);
  generation = 0;
  scope = null;
  timer = null;

  async request(action, extra = {}, scope = this.scope) {
    if (!scope?.slug) throw Error('Select a workspace.');
    const response = await fetch(this.endpoint, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({action, ...(scope.slug==='@global'?{scope:'global',chatId:scope.chatId}:scope), ...extra}),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Session unavailable.');
    return result;
  }
  apply(result) {
    if (this.data && result.instance === this.data.instance && result.version < this.data.version) return;
    this.data = result;
    this.chats = result.chats;
  }
  connect(slug, chatId) {
    const generation = ++this.generation;
    clearTimeout(this.timer);
    if (this.scope?.slug !== slug) this.chats = null;
    const scope = {slug, chatId}; this.scope = scope;
    this.data = null; this.actionError = ''; this.pollError = ''; this.pendingAction = null;
    const poll = async () => {
      try {
        const result = await this.request('read', {}, scope);
        if (generation === this.generation) { this.apply(result); this.pollError = ''; }
      } catch (error) { if (generation === this.generation) this.pollError = error.message; }
      finally {
        if (generation === this.generation) this.timer = setTimeout(poll,
          ['running', 'approval'].includes(this.data?.status) ? 350 : 2000);
      }
    };
    const open = async () => {
      if (slug !== '@global' && !this.chats) {
        // The chat list remains available even if the selected harness cannot start.
        const result = await this.request('list', {}, scope).catch(() => null);
        if (generation !== this.generation) return;
        if (result) this.chats = result.chats;
      }
      await poll();
    };
    if (slug) void open();
    return () => { if (generation === this.generation) { ++this.generation; clearTimeout(this.timer); } };
  }
  async perform(action, extra = {}) {
    if (this.busy) return null;
    const generation = this.generation;
    this.pendingAction = action; this.actionError = '';
    try {
      const result = await this.request(action, extra);
      if (generation !== this.generation) return null;
      if (action === 'create' || action === 'delete') this.chats = result.chats;
      else this.apply(result);
      return result;
    } catch (error) {
      if (generation === this.generation) this.actionError = error.message;
      return null;
    } finally { if (generation === this.generation) this.pendingAction = null; }
  }
  review() { ++this.reviewVersion; }
}
