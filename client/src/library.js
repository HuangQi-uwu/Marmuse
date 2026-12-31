import { readerHost } from './reader-host.js';
import { requestJson } from './http.js';
import { attemptSeqNow } from './attempt-state.js';
import { COURSE_ENDPOINT, EVENTS_ENDPOINT, LIBRARY_ENDPOINT, routeMessage } from './constants.js';
import { courseJobs } from './course-generation.js';
import { useCallback, useEffect, useRef, useState } from './runtime.js';

/* ── 「未变即同引用」──────────────────────────────────────────────
   推送只说明「变了」，不知道变的是哪一片（通知会去抖合并，域只是提示）。
   所以收到通知仍旧整份重取 GET /api/marmuse/library——但**不要**把新对象
   整个塞进 state：`data.subjects` 这类顶层键换个引用，就会把所有
   `useMemo(…, [subjects])` 的视图击穿重渲，改一个课件文件等于整页重算。

   规则：**逐层比较，没变的直接沿用上一轮的对象**——
     · 顶层键：内容一样就沿用 `prev[key]`（包括整个 `subjects` 数组）；
     · `subjects` 再按 slug 比一层：只改了一个科目，别的科目对象也不换引用。
   比较走 JSON 文本：payload 本来就是 JSON，比手写深比较短、也没有漏字段的风险；
   代价是每次重取序列化两遍，而发生频率是「有推送/手动重取」的量级，不是每帧。 */

export function sameJsonValue(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  try { return JSON.stringify(a) === JSON.stringify(b); } catch (error) { return false; }
}

/** 顶层键逐个比较：没变的沿用上一轮那个对象。 */
function carryUnchangedKeys(prev, next) {
  if (!prev || typeof prev !== 'object' || !next || typeof next !== 'object') return next;
  const merged = {};
  for (const key of Object.keys(next)) {
    // 科目只按 slug 比较一次，避免先序列化整座学习库、再逐科重复序列化。
    if (key === 'subjects' && Array.isArray(next[key])) {
      merged[key] = carryUnchangedSubjects(prev[key], next[key]);
      continue;
    }
    merged[key] = Object.prototype.hasOwnProperty.call(prev, key) && sameJsonValue(prev[key], next[key])
      ? prev[key]
      : next[key];
  }
  return merged;
}

/** 科目数组按 slug 配对：内容没变的科目对象沿用上一轮的那个。 */
function carryUnchangedSubjects(prevSubjects, nextSubjects) {
  if (!Array.isArray(prevSubjects) || !Array.isArray(nextSubjects)) return nextSubjects;
  const before = new Map(prevSubjects.map((subject) => [subject && subject.slug, subject]));
  const merged = nextSubjects.map((subject) => {
    const previous = before.get(subject && subject.slug);
    return previous && sameJsonValue(previous, subject) ? previous : subject;
  });
  return merged.length === prevSubjects.length && merged.every((subject, i) => subject === prevSubjects[i])
    ? prevSubjects : merged;
}

/** 重取回来的整份 payload → 与上一轮合并（同引用的那一份）。 */
function mergeLibraryData(prev, next) {
  return carryUnchangedKeys(prev, next);
}

/** 模块级学习库快照缓存：插件重挂（如切换宿主标签或收放右栏）时首帧立即可用，同时后台静默刷新。 */
let lastLibrarySnapshot = null;

export function discardLibrarySnapshot() {
  lastLibrarySnapshot = null;
}

export function useLibrary() {
  // readSeq = 这次读数开始时的本地动作序号（用于 mergeNodeAttempts 栅栏）
  const [state, setState] = useState(() => (lastLibrarySnapshot
    ? { status: 'ready', data: lastLibrarySnapshot, error: '', readSeq: attemptSeqNow() }
    : { status: 'loading', data: null, error: '', readSeq: 0 }));
  // 合并并发请求：读在飞时不排队，只记一个 trailing 标记，回来后补读一次。
  const inFlight = useRef(false);
  const trailing = useRef(false);
  // silent = 后台重读：保留当前画面，拿到新数据后再按「未变即同引用」合并。
  const load = useCallback((silent) => {
    if (inFlight.current) { trailing.current = true; return; }
    inFlight.current = true;
    const readSeq = attemptSeqNow();
    setState((prev) => (silent && prev.data ? prev : { status: 'loading', data: null, error: '', readSeq: prev.readSeq }));
    const settle = () => {
      inFlight.current = false;
      if (!trailing.current) return;
      trailing.current = false;
      load(true);
    };
    requestJson(LIBRARY_ENDPOINT, { cache: 'no-store', headers: { accept: 'application/json' } })
      .then(({ response, body }) => {
        if (body?.error?.code === 'workspace-protocol') {
          lastLibrarySnapshot = null;
          throw Object.assign(new Error(routeMessage(body)), { incompatible: true });
        }
        if (body?.error?.code === 'workspace-locked') {
          lastLibrarySnapshot = null;
          throw Object.assign(new Error(routeMessage(body)), { locked: body.workspace });
        }
        if (!response.ok) throw new Error(routeMessage(body) || ('HTTP ' + response.status));
        if (!body) throw new Error('返回的不是 JSON');
        return body;
      })
      .then((data) => {
        setState((prev) => {
          const merged = prev.data ? mergeLibraryData(prev.data, data) : data;
          lastLibrarySnapshot = merged;
          return { status: 'ready', data: merged, error: '', readSeq };
        });
        settle();
      })
      .catch((error) => {
        const message = String((error && error.message) || error);
        setState((prev) => (silent && prev.data && !error.locked && !error.incompatible
          ? Object.assign({}, prev, { error: message })
          : { status: 'error', data: null, error: message, locked: error.locked, incompatible: error.incompatible, readSeq: prev.readSeq }));
        settle();
      });
  }, []);
  useEffect(() => { load(!!lastLibrarySnapshot); }, [load]);

  // 变更推送：服务端一变就推一条通知，这里静默重取（重取仍按上面的规则沿用旧引用）。
  // 重连后补一次对账，制作中的保底刷新见下方。
  const [watchSubject, setWatchSubject] = useState('');
  useEffect(() => {
    const endpoint = watchSubject ? EVENTS_ENDPOINT + '?subject=' + encodeURIComponent(watchSubject) : EVENTS_ENDPOINT;
    return readerHost().watch?.(endpoint, () => load(true));
  }, [load, watchSubject]);

  // 仅制作期间保底对账，补偿文件监听丢失和发布解锁时序。空闲时不轮询。
  const [stages, setStages] = useState([]);
  const generating = JSON.stringify((state.data?.subjects || [])
    .flatMap(subject => [
      ...courseJobs(subject).filter(job => job.active).map(job => [subject.slug, job.node, job.phase]),
      ...(subject.supplementJobs || []).filter(job => job.phase === 'writing').map(job => [subject.slug, job.id, job.phase]),
    ]).sort());
  useEffect(() => {
    if (generating === '[]' || typeof setTimeout !== 'function') {
      setStages(previous => previous.length ? [] : previous);
      return undefined;
    }
    const interval = readerHost().coursePollMs ?? 8000;
    let active = true;
    let timer;
    const tick = async () => {
      if (!active) return;
      let changed = true;
      try {
        const { body } = await requestJson(COURSE_ENDPOINT + 'status', { cache: 'no-store' }, { strict: true, requireOk: true });
        changed = JSON.stringify(body.active.sort()) !== generating;
        if (active && body.stages) setStages(previous => sameJsonValue(previous, body.stages) ? previous : body.stages);
      } catch { /* 状态请求失败则走正常的阅读端重读 */ }
      if (!active) return;
      if (changed) load(true);
      timer = setTimeout(tick, interval);
    };
    timer = setTimeout(tick, interval);
    return () => { active = false; clearTimeout(timer); };
  }, [generating, load, state.data?.workspace]);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.addEventListener) return undefined;
    if (generating === '[]' && !readerHost().capabilities?.refreshOnFocus) return undefined;
    const refresh = () => { load(true); };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [generating, load]);

  return [state, load, setWatchSubject, stages];
}

/** 供界面用的重读句柄：一律走静默刷新。 */
export function useRefresh(load) {
  return useCallback(() => load(true), [load]);
}
