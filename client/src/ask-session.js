import { hostStorageKey } from './reader-host.js';
import { normalizeAskTitle } from './contract.js';
import { ASK_SESSIONS_KEY, ASK_SESSION_PREFIX, ASK_SESSION_SEP } from './constants.js';

// 宿主标题用来定位课节。面板别名和归档只改变本端列表，不改宿主会话身份。
export const keyFor = workspace => hostStorageKey('marmuse.qa.history.v1') + ':' + workspace;
export function historyPreferences(workspace) {
  try { return JSON.parse(localStorage.getItem(keyFor(workspace)) || '{}'); }
  catch { return {}; }
}

/* 答疑会话由插件服务端创建，以便应用答疑预设。
   历史列表按标题识别会话，标题格式须与 lib/ask/session.ts 一致。
   恢复当前课节时优先读取本地会话 ID，缓存缺失时再按工作区和标题查找。 */

/** 展示名：科目用它的名字（没有就退回 slug），节点用它的标题（没有就退回 id）。 */
export function askSubjectLabel(subject) {
  if (!subject) return '';
  return String(subject.name || subject.slug || '').trim();
}

export function askNodeLabel(node) {
  if (!node) return '';
  return String(node.title || node.id || '').trim();
}

/** 「栖白答疑 · 科目 · 节点」：缺哪一节就少写哪一节，**不留空的分隔符**。 */
export function titleForAskSession(subject, node) {
  return [ASK_SESSION_PREFIX, subject, node]
    .map(normalizeAskTitle)
    .filter(Boolean).join(ASK_SESSION_SEP);
}

/** 接受完整的「栖白答疑」前缀，以及用约定分隔符追加非空标题段的形式。 */
function isAskSessionTitle(title) {
  if (typeof title !== 'string') return false;
  const text = normalizeAskTitle(title);
  if (text === ASK_SESSION_PREFIX) return true;
  const head = ASK_SESSION_PREFIX + ASK_SESSION_SEP;
  return text.startsWith(head) && text.length > head.length;
}

/** 会话列表的快照（普通记录数组）；拿不到就是空数组（更老的宿主里没有这个服务）。 */
export function sessionListState(sessions) {
  try {
    const rows = sessions?.snapshot?.();
    return Array.isArray(rows) ? rows : [];
  } catch (error) {
    return [];
  }
}

/** 按更新时间倒序列出答疑会话。只匹配持久化标题 title，
 *  避免 displayTitle 回退到项目名或会话 ID 时误选其他会话。 */
export function askSessionRows(sessions, workspace) {
  return sessionListState(sessions)
    .filter((row) => isAskSessionTitle(row.title))
    .filter((row) => {
      const cwd = row.workspace;
      return !workspace || !cwd || cwd === workspace;
    })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

/** 当前科目/节点那一条（兼容历史标题中的空白差异）：同一课聊过两段就取最近的那一段。 */
export function latestAskSessionId(sessions, title, workspace, except) {
  const wanted = normalizeAskTitle(title);
  const history = historyPreferences(workspace);
  // 只有工作区明确匹配才能按标题自动认领。旧宿主未投影 cwd 时仍可手动选择历史。
  const row = askSessionRows(sessions, workspace).find((item) => normalizeAskTitle(item.title) === wanted
    && !history[item.id]?.archived && item.id !== except && (!workspace || item.workspace === workspace));
  return row ? row.id : null;
}

/** 列表优先显示持久标题，缺失时使用宿主提供的 displayTitle。 */
export function askSessionLabel(row) {
  return String((row && (row.title || row.displayTitle)) || '未命名会话');
}

/* 会话 ID 按工作区、科目和课节缓存，不迁移旧标题键。
   会话列表刷新可能晚于面板重新挂载，缓存可避免重复创建空会话。 */

/** 本地存储不可用或数据损坏时返回空表。 */
export function readAskSessionMemory() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(hostStorageKey(ASK_SESSIONS_KEY)) || 'null');
    return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  } catch (error) { return {}; }
}

/** 一次写入整张缓存表。新增记录时按键顺序淘汰旧记录，最多保留 64 条。 */
export function writeAskSessionMemory(key, id) {
  if (!key || !id) return;
  try {
    const table = readAskSessionMemory();
    const existing = Object.keys(table);
    if (existing.length >= 64 && !Object.hasOwn(table, key)) {
      for (const key of existing.slice(0, existing.length - 63)) delete table[key];
    }
    // 让表尾始终对应最近打开的会话，补课只取本科目最后几条关联。
    delete table[key];
    table[key] = id;
    window.localStorage.setItem(hostStorageKey(ASK_SESSIONS_KEY), JSON.stringify(table));
  } catch (error) { /* 存不下就算了：下次退回「按标题认」那条老路 */ }
}

export function forgetAskSession(key, id) {
  try {
    const table = readAskSessionMemory();
    if (table[key] !== id) return;
    delete table[key];
    window.localStorage.setItem(hostStorageKey(ASK_SESSIONS_KEY), JSON.stringify(table));
  } catch { /* 存储不可用，仍允许用户选择其他会话 */ }
}

/** 从宿主会话列表中筛选属于当前工作区的全部栖白会话（供会话治理页汇总）。 */
export function allMarmuseSessionRows(sessions, workspace) {
  const isMarmuseRow = (row) => {
    const id = String(row.id || '');
    if (/^(?:marmuse-(?:qa|lesson|supplement|revision|coach|repair)-|studymate-lesson-)/i.test(id)) return true;
    const title = String(row.title || '').trim();
    if (isAskSessionTitle(title)) return true;
    return /^(?:学习总控|制作课件|制作补课|修订课件)\s*·\s*/.test(title);
  };
  return sessionListState(sessions)
    .filter(isMarmuseRow)
    .filter((row) => {
      const cwd = row.workspace;
      return !workspace || !cwd || cwd === workspace;
    })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

/** 批量遗忘已清理会话在本机记忆表中的条目。 */
export function forgetAskSessionIds(ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  const set = new Set(ids);
  try {
    const table = readAskSessionMemory();
    let changed = false;
    for (const [k, v] of Object.entries(table)) {
      if (set.has(v)) { delete table[k]; changed = true; }
    }
    if (changed) window.localStorage.setItem(hostStorageKey(ASK_SESSIONS_KEY), JSON.stringify(table));
  } catch { /* 忽略 */ }
}

/** 删除课程时同步清理本机记录中属于该课程的答疑会话绑定。 */
export function forgetAskSessionsForCourse(workspace, slug) {
  if (!workspace || !slug) return;
  try {
    const table = readAskSessionMemory();
    let changed = false;
    for (const key of Object.keys(table)) {
      try {
        const parsed = JSON.parse(key);
        if (Array.isArray(parsed) && parsed[0] === workspace && parsed[1] === slug) {
          delete table[key];
          changed = true;
        }
      } catch { /* 忽略非数组键 */ }
    }
    if (changed) window.localStorage.setItem(hostStorageKey(ASK_SESSIONS_KEY), JSON.stringify(table));
  } catch { /* 忽略 */ }
}
