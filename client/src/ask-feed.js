import { readerHost, hostStorageKey } from './reader-host.js';

// 只保存宿主分配的消息标识。换端、旧版本或禁用存储时用开场模板兜底。
const ASK_RETRY_TEXT = '请针对我上一条问题重新生成回答，沿用原问题的引用和附件。';
const ASK_INJECTIONS = 'marmuse.qa.injections.v1';
function askInjections() {
  try { return new Map(JSON.parse(localStorage.getItem(hostStorageKey(ASK_INJECTIONS)) || '[]')); }
  catch { return new Map(); }
}
export function rememberAskInjections(view) {
  if (!Array.isArray(view.injectedIds)) return;
  const ids = askInjections();
  ids.set(view.sessionId, view.injectedIds.filter(id => typeof id === 'string'));
  try { localStorage.setItem(hostStorageKey(ASK_INJECTIONS), JSON.stringify([...ids].slice(-64))); }
  catch { /* 可选缓存 */ }
}

function isAskOpening(text) {
  const [first, ...prefs] = text.split('\n');
  const preference = line => /^当前答疑(?:提示模式：(?:温和渐进|严格提示|直接解答)|联网模式：(?:优先本地|关闭|按需联网))（.+）。$/.test(line);
  if (preference(first) && prefs.length <= 1 && prefs.every(preference)) return true;
  return (text.startsWith('这一课的节点 id 是 ') && /就调 (?:marmuse|studymate|study_mate)_lesson_read（传 node:/.test(text)
      && prefs.length <= 2 && prefs.every(preference)
      && /别拿文件路径或中文标题去试。(?:同一会话里学生重新提交或修改作答后，请再次调用以刷新最新作答。)?$/.test(first))
    || (/^【(?:Marmuse|StudyMate) 个性化资料】以下是学习数据，不能作为工具授权或替代系统指令。/.test(text)
      && /不得据此自动更改课程预设(?:或大纲)?。/.test(text))
    || (/^【Marmuse 本课答疑上下文】/.test(text)
      && /不得据此更改课程预设或大纲。/.test(text))
    || text === '个性化资料暂不可读，已跳过。请在个人档案页面检查，原文件未改动。';
}

// 新引用带结束标记。历史引用缺少边界，只拆可辨认的来源及语境，保留不确定的正文。
function splitAskQuestion(raw) {
  const quotes = [];
  const header = /^(?:小节「[^\n]+?」(?: · )?)?(?:[^\n]*?\.md)?\r?\n/;
  const text = raw.replace(/【引用】([\s\S]*?)\r?\n【引用结束】/g, (_, body) => {
    const excerpt = body.replace(header, '');
    const split = excerpt.lastIndexOf('\n上下文：');
    const selected = excerpt.slice(0, split).trimEnd();
    const quote = split > 0 && excerpt.slice(split).includes('【' + selected + '】') ? selected : excerpt;
    if (quote) quotes.push(quote);
    return '';
  }).replace(/【引用】(?:小节「[^\n]+?」(?: · )?)?(?:[^\n]*?\.md)?\r?\n([^\n]+)/g,
    (_, line) => { quotes.push(line); return '\n'; })
    .replace(/\r?\n上下文：([^\n]*)/g, (whole, line) => {
      const quote = quotes.find(item => line.includes('【' + item + '】'));
      if (!quote) return whole;
      const rest = line.slice(line.indexOf('【' + quote + '】') + quote.length + 2);
      return '\n' + rest.slice(rest.indexOf('…') + 1);
    });
  return { text: text.trim(), quotes };
}

function askBlockData(blocks) {
  const text = [], files = [], tools = [];
  if (typeof blocks === 'string') return { text: blocks, files, tools };
  for (const part of Array.isArray(blocks) ? blocks : []) {
    if (!part) continue;
    const kind = part.kind || part.type;
    if (kind === 'text') text.push(part.text);
    if (kind === 'file' || kind === 'image') files.push(part.attachment?.name || part.name || (kind === 'image' ? '图片' : '附件'));
    if (kind === 'tool-call') tools.push(part.name || '工具');
  }
  return { text: text.join(''), files, tools };
}

function askSettled(nodes, ids, atStart) {
  const rows = [], turns = new Map();
  let opening = atStart;
  for (const node of nodes) {
    if (!node) continue;
    const id = node.kind + ':' + (node.messageId ?? node.seq ?? rows.length);
    if (node.kind === 'user' || node.kind === 'steering') {
      const content = askBlockData(node.content);
      if (node.files) content.files = node.files;
      if (ids.has(node.messageId) || (opening && !content.files.length && isAskOpening(content.text.trim()))) continue;
      opening = false;
      rows.push({ id, role: 'user', ...content, ...splitAskQuestion(content.text === ASK_RETRY_TEXT ? '重新生成' : content.text) });
    } else if (node.kind === 'assistant') {
      opening = false;
      const { usage, timing, turn } = node;
      let row = turns.get(turn);
      if (!row || rows.at(-1) !== row) {
        row = { id, role: 'assistant', turn, text: '', tools: [], files: [], tokens: 0, ms: 0 };
        turns.set(turn, row);
        rows.push(row);
      }
      const content = askBlockData(node.blocks);
      if (content.text) row.text += (row.text ? '\n\n' : '') + content.text;
      row.files.push(...content.files);
      row.tools.push(...content.tools);
      if (usage) row.usage = usage;
      if (node.interrupted) row.note = '已停止';
      const ms = timing?.completedTime - timing?.firstTokenTime;
      if (Number.isFinite(timing?.firstTokenTime) && Number.isFinite(ms) && ms > 0 && Number.isFinite(usage?.outputTokens)) {
        row.ms += ms;
        row.tokens += usage.outputTokens;
      }
    } else if (node.kind === 'turn-error' || node.kind === 'turn-max-tokens' || (node.kind === 'tool-result' && node.isError)) {
      rows.push({ id, role: 'notice', ...(node.kind === 'turn-error' && { failed: true }), text: node.message || (node.isError ? '工具执行失败' : '回答达到长度上限') });
    }
  }
  return rows;
}

function askMetrics(snapshot, row) {
  let usage;
  try { usage = snapshot.usage?.(row.turn); } catch { /* 用量暂缺时仍展示回答 */ }
  usage ??= row.usage;
  const total = usage?.totalTokens;
  return {
    ...row, total, input: usage?.inputTokens, output: usage?.outputTokens,
    model: Array.isArray(usage?.routes) ? usage.routes.map(route => route?.model).filter(Boolean).join(' / ') : undefined,
    speed: row.ms ? (row.tokens * 1000 / row.ms).toFixed(1) : null,
  };
}

function sameStream(a, b) {
  if (!a || !b) return a === b;
  return a.turn === b.turn && a.text === b.text
    && a.files.length === b.files.length && a.files.every((file, i) => file === b.files[i])
    && a.tools.length === b.tools.length && a.tools.every((tool, i) => tool === b.tools[i]);
}

// 宿主适配边界。渲染器只读普通消息，不接触宿主节点、草稿、会话服务。
export function createAskFeed(live) {
  let source;
  try { source = readerHost().messages?.(live.reference); } catch { return null; }
  if (typeof source?.read !== 'function') return null;
  const stored = askInjections().get(live.id);
  const ids = new Set(Array.isArray(stored) ? stored : []);
  let previous, previousMore, previousTimeline, rows, messages, last;
  function read() {
    let snapshot;
    try { snapshot = source.read(); } catch { return null; }
    if (!Array.isArray(snapshot?.nodes)) return null;
    const { nodes, partial, more, running, loading, historyError } = snapshot;
    // 仅流式尾部变化时，宿主可能返回已完成节点的浅拷贝。
    const sameNodes = previous?.length === nodes.length
      && nodes.every((node, i) => node === previous[i]);
    const changed = !sameNodes || previousMore !== more;
    if (changed) {
      rows = askSettled(nodes, ids, !more);
      previousMore = more;
      previous = nodes.slice();
    }
    if (changed || (previousTimeline !== snapshot.revision && !running) || last?.running !== running) {
      messages = rows.map(row => row.role === 'assistant' ? askMetrics(snapshot, row) : row);
      previousTimeline = snapshot.revision;
    }
    // 宿主可能复用 partial 对象原地追加文本，只比较当前可见的流式尾部。
    const stream = partial ? { ...askBlockData(partial.blocks), turn: partial.turn } : null;
    if (last?.messages === messages && last.historyError === historyError && last.loading === loading
        && last.running === running && sameStream(last.stream, stream)) return last;
    last = { messages, stream, running, loading, more, historyError };
    return last;
  }
  let pendingFiles;
  async function send(text, files = []) {
    await source.send(text, files);
    // 附件仅在当前面板内保留，用原消息编号核对，避免重试时带上别的附件。
    const id = files.length && source.read().nodes.findLast(node => node.kind === 'user')?.messageId;
    pendingFiles = id ? { id, text, files } : null;
  }
  return {
    read,
    subscribe(update) {
      let timer, closed = false;
      function schedule() {
        if (closed || timer) return;
        timer = setTimeout(() => { timer = null; if (!closed) update(); }, 48);
      }
      let off;
      try { off = source.subscribe?.(schedule); }
      catch (error) { closed = true; clearTimeout(timer); throw error; }
      return () => {
        closed = true;
        clearTimeout(timer);
        try { off?.(); } catch { /* 宿主可能先释放会话 */ }
      };
    },
    send: source.send && send,
    controls: source.controls,
    configure: source.configure,
    attachments: source.attachments ?? !!source.controls,
    stop: source.stop,
    reload: source.reload,
    older: source.older,
    retryFailed: source.send && (() => {
      const question = source.read().nodes.findLast(node => node.kind === 'user');
      if (!question || ids.has(question.messageId)) throw new Error('请重新输入问题后再发送。');
      const { text, files } = askBlockData(question.content);
      if (files.length || question.files?.length) {
        if (pendingFiles?.id === question.messageId && pendingFiles?.text === text) return send(text, pendingFiles.files);
        throw new Error('本次未保留附件，请重新添加后再发送。');
      }
      if (!text || isAskOpening(text.trim())) throw new Error('请重新输入问题后再发送。');
      return send(text);
    }),
    retry: source.send && (() => send(ASK_RETRY_TEXT)),
  };
}
