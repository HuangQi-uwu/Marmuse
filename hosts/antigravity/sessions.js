export async function encodeFile(file) {
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return { name: file.name, mimeType: file.type || 'application/octet-stream', data };
}

export function readerSessions(request) {
  let workspace, rows = [], version = 0, refreshId = 0;
  const observers = new Set(), opened = new Set();
  async function command(body) {
    const response = await request('/agent', { method: 'POST', body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || '无法连接教学会话。');
    return result;
  }
  async function refresh() {
    const current = workspace;
    if (!current) return;
    const id = ++refreshId;
    const list = await command({ workspace: current, action: 'list' });
    if (id !== refreshId || current !== workspace || JSON.stringify(list) === JSON.stringify(rows)) return;
    rows = list;
    version++;
    for (const listener of observers) listener();
  }
  function open(id) {
    const current = workspace;
    const listeners = new Set();
    let snapshot = { nodes: [], revision: -1 }, timer, released = false, delay = 300;
    const emit = () => { for (const listener of listeners) listener(); };
    async function update(action, payload) {
      if (released || current !== workspace) throw new Error('会话已关闭。');
      const from = snapshot.revision < 0 ? undefined : snapshot.base + snapshot.nodes.length;
      const known = action === 'read' && !snapshot.historyError && snapshot.revision >= 0 ? snapshot.revision : undefined;
      const next = await command({ workspace: current, id, action, ...payload, from, known });
      if (released || current !== workspace || next.revision < snapshot.revision) return;
      if (!next.unchanged) {
        const base = snapshot.base ?? next.offset;
        const nodes = next.nodes.length || next.offset !== base + snapshot.nodes.length
          ? snapshot.nodes.slice(0, next.offset - base).concat(next.nodes) : snapshot.nodes;
        snapshot = { ...next, turns: next.turns ?? snapshot.turns, base, nodes, more: base > 0 };
        emit();
      }
      delay = next.unchanged ? Math.min(delay + 200, 1300) : 300;
      clearTimeout(timer);
      if (snapshot.running) timer = setTimeout(poll, delay);
    }
    function poll() {
      void update('read').catch(error => {
        if (released || current !== workspace) return;
        snapshot = { ...snapshot, historyError: error.message };
        emit();
      });
    }
    async function older() {
      const before = snapshot.base;
      const page = await command({ workspace: current, id, action: 'read', before });
      if (released || current !== workspace || before !== snapshot.base) return;
      snapshot = { ...snapshot, base: page.offset, nodes: page.nodes.concat(snapshot.nodes), more: page.offset > 0 };
      emit();
    }
    const notify = sessionId => { if (sessionId === id) poll(); };
    opened.add(notify);
    return {
      id, workspace: current, ready: update('read'),
      release() { opened.delete(notify); released = true; clearTimeout(timer); listeners.clear(); },
      read: () => snapshot,
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      older, reload: () => update('read'),
      usage: () => snapshot.running ? [] : snapshot.turns ?? [],
      controls: () => ({ options: snapshot.options, context: snapshot.context, turns: snapshot.turns }),
      configure: change => !change && snapshot.options?.length ? Promise.resolve() : update('configure', { change }),
      applyRepair: patchId => update('apply-repair', { patchId }),
      confirm: proposalId => update('confirm-outline', { proposalId }),
      send: async (text, files = []) => update('send', { text, files: await Promise.all(files.map(encodeFile)) }),
      stop: () => update('stop'),
    };
  }
  return {
    notify(id) { for (const update of opened) update(id); },
    async bind(next) {
      if (next === workspace) return;
      workspace = next;
      rows = [];
      await refresh();
    },
    adapter: {
      sessions: { open, refresh, snapshot: () => rows }, messages: ref => ref,
      serviceVersion: () => version,
      onServices(listener) { observers.add(listener); return () => observers.delete(listener); },
      production: (workspace, subject) => command({ workspace, subject, action: 'production' }),
      stopTask: id => command({ workspace, action: 'stop', id }),
      repairPreview: true, coursePollMs: 1500,
    },
  };
}
