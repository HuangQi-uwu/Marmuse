import { h, useState } from './runtime.js';
import { icon } from './icons.js';
import { askSessionLabel, historyPreferences, keyFor } from './ask-session.js';

export function AskHistory({ workspace, rows, current, busy, choose, archivedCurrent, close }) {
  const [meta, setMeta] = useState(() => historyPreferences(workspace));
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState('');
  const [edit, setEdit] = useState(null);
  const [error, setError] = useState('');
  const label = row => meta[row.id]?.name || askSessionLabel(row);
  function update(id, patch) {
    const next = { ...meta, [id]: { ...meta[id], ...patch } };
    try { localStorage.setItem(keyFor(workspace), JSON.stringify(next)); }
    catch { setError('无法保存会话列表设置。'); return false; }
    setMeta(next);
    setEdit(null);
    setError('');
    return true;
  }
  const list = rows.filter(row => !!meta[row.id]?.archived === archived &&
    (label(row) + ' ' + row.title).toLowerCase().includes(query.trim().toLowerCase()));
  const action = (name, title, fn) => h('button', { type: 'button', disabled: busy, 'aria-label': title, title, onClick: fn }, icon(name, 15));
  return h('div.mm-askmenu', { 'data-proto': 'qa-history-list', onKeyDown: e => {
    if (e.key === 'Escape') { e.stopPropagation(); if (edit) setEdit(null); else close(); }
  } },
    h('div.mm-history-tools', null,
      h('input', { type: 'search', 'aria-label': '搜索会话', placeholder: '搜索会话标题', value: query,
        onChange: e => setQuery(e.target.value) }),
      h('button', { type: 'button', onClick: () => { setArchived(!archived); setEdit(null); setQuery(''); } },
        archived ? '返回会话' : '已归档'), action('close', '关闭历史会话', close)),
    error && h('p.mm-chat-note', { role: 'alert' }, error),
    !list.length && h('p.mm-block__hint', null, query ? '没有匹配的会话' : archived ? '暂无归档' : '还没有上一段答疑会话。'),
    list.map(row => {
      const { id } = row;
      const rename = () => update(id, { name: edit.name.trim() });
      const restore = () => { if (update(id, { archived: false })) choose(row); };
      return h('div.mm-history-row', { key: id },
        edit?.id === id ? h('div.mm-history-edit', null,
          h('input', { autoFocus: true, value: edit.name, maxLength: 100, 'aria-label': '会话名称',
            onKeyDown: e => {
              if (e.key === 'Enter' && !e.nativeEvent?.isComposing) { e.preventDefault(); e.stopPropagation(); rename(); }
            },
            onChange: e => setEdit({ id, name: e.target.value }) }), h('button', { type: 'button', onClick: rename }, '保存'))
          : h('button.mm-askmenu__item', { type: 'button', disabled: busy, title: row.title,
            'data-proto': 'qa-history-item', 'data-session': id, onClick: archived ? restore : () => choose(row) },
            h('span', null, label(row)), id === current ? h('small', null, '当前') :
              row.updatedAt ? h('small', null, new Date(row.updatedAt).toLocaleString()) : null),
        archived ? action('restore', '恢复会话', restore) : !edit && action('edit', '重命名', () => setEdit({ id, name: label(row) })),
        !archived && !edit && action('archive', '归档到本端面板', () => {
          if (update(id, { archived: true }) && id === current) archivedCurrent();
        }));
    }));
}
