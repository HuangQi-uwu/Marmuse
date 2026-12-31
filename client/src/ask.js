import { AskHistory } from './ask-history.js';
import { useChatSurface } from './chat-surface.js';
import { useReaderServices } from './use-reader-services.js';
import { createAskFeed, rememberAskInjections } from './ask-feed.js';
import { AskTranscript } from './ask-transcript.js';
import { icon } from './icons.js';
import { noticeBox } from './ui-feedback.js';
import { uiButton } from './ui-controls.js';
import { jsonPost, requestJson } from './http.js';
import { ASK_SESSION_PREFIX, ASK_SESSION_SEP, ASK_RETAIN_SOURCE, QA_SESSION_ENDPOINT, formatLessonOrd, routeMessage } from './constants.js';
import { h, useEffect, useMemo, useRef, useState } from './runtime.js';
import { quoteSource } from './quote.js';
import { encodeQuoteRef, decodeQuoteRef, shortQuote } from './ask-reference.js';
import { historyPreferences, askSubjectLabel, askNodeLabel, titleForAskSession, sessionListState, askSessionRows, latestAskSessionId, askSessionLabel, readAskSessionMemory, writeAskSessionMemory, forgetAskSession } from './ask-session.js';
import { optionalHostCall, readerHost } from './reader-host.js';
import { questionDraft } from './question-draft.js';
import { QuestionComposer } from './question-composer.js';
import { useSessionUsageSync } from './usage-sync.js';


/** 右栏问答嵌入宿主会话。已插入的引用以当前会话草稿为准。 */
function RepairPreview({ reference, onRepaired, sessionId, workspace, feed }) {
  const embedded = !!reference.applyRepair;
  const [state, setState] = useState(() => embedded ? reference.read() : {});
  const [issue, setIssue] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!embedded) {
      let timer, closed = false;
      const refresh = async () => {
        clearTimeout(timer);
        try {
          const next = await readerHost().repair({ workspace, sessionId, action: 'preview' });
          if (closed) return;
          if (next.pending) timer = setTimeout(refresh, 1000);
          else setState(next);
        } catch (error) { if (!closed) setIssue(error.message); }
      };
      const off = feed.subscribe(() => { if (!feed.read()?.running) void refresh(); });
      void refresh();
      return () => { closed = true; clearTimeout(timer); off(); };
    }
    const sync = () => setState(reference.read());
    const off = reference.subscribe(sync);
    sync();
    return off;
  }, [reference, feed, sessionId, workspace]);
  const patch = state.patch;
  if (state.message || issue && !state.target) return h('p.mm-settings__hint', { role: 'status' }, issue || state.message);
  if (!state.target) return null;
  return h('div.mm-repair-preview', null,
    h('b', null, state.target.subject + ' / ' + state.target.file),
    patch && h('div', null,
      '原文', h('pre', null, patch.before), '拟替换为', h('pre', null, patch.after),
      uiButton({ disabled: busy || state.running, onClick: async () => {
        setBusy(true);
        setIssue('');
        try {
          if (embedded) await reference.applyRepair(patch.id);
          else setState(await readerHost().repair({ workspace, sessionId, action: 'apply', patchId: patch.id, confirm: true }));
          onRepaired?.();
        }
        catch (error) { setIssue(error.message); }
        finally { setBusy(false); }
      } }, '确认备份并修复')),
    issue && h('p', { role: 'alert' }, issue));
}

export function AskPanel({ onRepaired, subjects = [], workspace, learnerName = '', subject, node, quotes, surface, onQuoteClear, hintMode = '', webMode = '', initialSessionId = null, repairMode = false }) {
  const [sessionId, setSessionId] = useState(initialSessionId);
  // id 与 retain 引用一起更新，避免把已释放的引用交给 SessionProvider。
  const [held, setHeld] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openQuoteRef, setOpenQuoteRef] = useState(null);
  const [draftQuotes, setDraftQuotes] = useState(null);
  const [retry, setRetry] = useState(0);
  const [failedQuotes, setFailedQuotes] = useState({});
  const [reopen, setReopen] = useState(0);
  const [nativeId, setNativeId] = useState(null);
  const [newConversation, setNewConversation] = useState(false);
  const [historyId, setHistoryId] = useState(null);
  const browsingHistory = !!historyId && historyId === sessionId;
  const creating = useRef(false);
  const title = titleForAskSession(askSubjectLabel(subject), askNodeLabel(node));
  const memoryKey = repairMode ? 'repair:' + String(initialSessionId || '')
    : workspace ? JSON.stringify([workspace, subject.slug, node.id]) : title;
  const providedSurface = useChatSurface();
  const embed = surface ?? providedSurface;
  const servicesVersion = useReaderServices();
  const sessions = readerHost().sessions;
  const relay = !sessions && !repairMode && readerHost().questionRelay;
  // 切换会话期间忽略上一条会话的引用，避免将消息或用量关联到新会话。
  const live = held && held.id === sessionId ? held : null;
  useSessionUsageSync({
    servicesVersion,
    workspace,
    subjectSlug: repairMode ? '' : subject?.slug || '',
    kind: 'qa',
    sessionId: repairMode || browsingHistory ? '' : live?.id || '',
    reference: repairMode ? null : live?.reference || null,
    nodeId: node?.id || '',
    title: node?.title || '',
  });

  const qaName = repairMode ? '问题排查' : String(subject?.qa_settings?.values?.name || '').trim() || '栖白';
  const feed = useMemo(() => live && createAskFeed(live), [live, servicesVersion]);
  const native = nativeId === sessionId && !!embed;
  const [preference, setPreference] = useState('');
  const own = !!feed?.send && !native;
  const hostDraft = useMemo(() => !own && live && embed ? readerHost().draft?.(live) : null,
    [live, embed, own, servicesVersion]);
  const draft = useMemo(() => relay?.send ? questionDraft(workspace, memoryKey)
    : own ? questionDraft(workspace, live.id) : hostDraft,
    [relay, memoryKey, live, own, workspace, hostDraft]);
  const transcript = useMemo(() => {
    if (!feed || native) return null;
    return function renderTranscript(nativeView) {
      const citeAnswer = (item) => {
        const text = String(item?.text || '').trim();
        if (!text || !live) return;
        const quote = {
          text: qaName + '回答：\n' + text,
          anchor: { lesson: String(node?.lesson || ''), section: '', sectionTitle: '答疑回答' },
        };
        const outcome = draft?.add(quote) ?? 'unavailable';
        if (outcome === 'failed' || outcome === 'unavailable') {
          void optionalHostCall(() => draft?.notify?.('error', '这条回答没能加入输入框，请稍后重试。'));
        }
      };
      const citeSelection = ({ text, role }) => {
        const clean = String(text || '').trim();
        if (!clean || !live) return;
        const isUser = role === 'user';
        const quote = {
          text: (isUser ? ((learnerName || '我') + '的提问片段：\n') : qaName + '回答片段：\n') + clean,
          anchor: { lesson: String(node?.lesson || ''), section: '', sectionTitle: isUser ? '答疑提问' : '答疑回答' },
        };
        const outcome = draft?.add(quote) ?? 'unavailable';
        if (outcome === 'failed' || outcome === 'unavailable') {
          void optionalHostCall(() => draft?.notify?.('error', '这段引用没能加入输入框，请稍后重试。'));
        }
      };
      return h(AskTranscript, {
        source: feed,
        nativeView,
        assistantName: qaName,
        learnerName,
        onQuote: citeAnswer,
        onQuoteSelection: citeSelection,
      });
    };
  }, [feed, native, live, node, qaName, learnerName, draft]);

  const ambiguous = subjects.some(course => [...(course.nodes || []), ...(course.supplements || [])].some(item =>
    (course.slug !== subject?.slug || item.id !== node?.id)
    && titleForAskSession(askSubjectLabel(course), askNodeLabel(item)) === title));
  const matchesLesson = row => titleForAskSession(askSubjectLabel(subject), askNodeLabel(node)) === row.title
    && (!workspace || row.workspace === workspace) && !ambiguous;

  // 依次尝试本地会话 ID、同工作区的历史标题，最后才创建新会话。
  useEffect(() => {
    if (sessionId || !sessions || repairMode) return undefined;
    const remembered = readAskSessionMemory()[memoryKey];
    const row = sessionListState(sessions).find(item => item.id === remembered);
    const cwd = row?.workspace;
    if (typeof remembered === 'string' && remembered && !historyPreferences(workspace)[remembered]?.archived && (!workspace || !cwd || workspace === cwd)) { setSessionId(remembered); return undefined; }
    // 同名副本可能有相同的课节标题，只允许唯一匹配的课节按标题恢复。
    const found = !ambiguous && latestAskSessionId(sessions, title, workspace);
    if (found) { setSessionId(found); return undefined; }
    void createAskSession();
    return undefined;
    // title 由科目和课节名称生成，memoryKey 在指定工作区时还包含工作区路径。
  }, [sessionId, title, sessions, memoryKey, repairMode]);

  // 绑定当前会话，切换或卸载时释放对应引用。
  useEffect(() => {
    if (!sessionId || !sessions) {
      if (!sessions) setHeld(null);
      return undefined;
    }
    setError(null);
    setHeld(null);
    let reference = null;
    try {
      reference = sessions.open(sessionId, ASK_RETAIN_SOURCE);
      if (!reference) throw new Error('宿主未返回会话');
    } catch (failure) {
      forgetAskSession(memoryKey, sessionId);
      setError({ retryable: true, reason: '无法打开答疑会话：' + String((failure && failure.message) || failure) });
      return undefined;
    }
    let active = true;
    const release = () => {
      if (!active) return;
      active = false;
      // 卸载 / 换会话才走这里。释放失败（已经释放过、或宿主换了代际）不值得把界面弄崩
      void optionalHostCall(() => reference.release?.());
    };
    // 等待宿主建立绑定后再读取输入状态，避免在未就绪时吞掉待插入的题目。
    Promise.resolve(reference.ready).then(() => {
      if (!active) return;
      setHeld({ id: sessionId, reference });
      if (!browsingHistory) writeAskSessionMemory(memoryKey, sessionId);
    }, (failure) => {
      if (!active) return;
      release();
      forgetAskSession(memoryKey, sessionId);
      setError({ retryable: true, reason: '这条会话打开失败：' + String(failure?.message || failure) });
    });
    return release;
  }, [sessionId, sessions, reopen, memoryKey, browsingHistory]);

  useEffect(() => {
    if (!live && !relay?.send) return undefined;
    if (!draft) {
      setDraftQuotes(null);
      if (quotes?.length) setFailedQuotes(Object.fromEntries(quotes.map((quote) => [encodeQuoteRef(quote), true])));
      return undefined;
    }
    let previous;
    const sync = () => {
      // 输入法组词、选区和普通打字都会推快照，仅在引用变化时解码。
      let snapshot;
      try { snapshot = draft.read(); } catch { return; }
      const occurrences = snapshot.quotes;
      if (previous?.length === occurrences.length && occurrences.every(({ ref, occurrenceId }, index) =>
        previous[index].ref === ref && previous[index].occurrenceId === occurrenceId)) return;
      previous = occurrences.map(({ ref, occurrenceId }) => ({ ref, occurrenceId }));
      const entries = previous.map(entry => ({ ...entry, quote: decodeQuoteRef(entry.ref) }))
        .filter(entry => entry.quote);
      setDraftQuotes({ id: live?.id ?? memoryKey, entries });
      draft.publish?.(entries);
    };
    let off;
    try { off = draft.subscribe?.(sync); } catch (error) { /* 仍可读取当前快照 */ }
    for (const quote of quotes || []) {
      const outcome = draft?.add(quote) ?? 'unavailable';
      if (outcome === 'unavailable' || outcome === 'failed') {
        setFailedQuotes((previous) => Object.assign({}, previous, { [encodeQuoteRef(quote)]: true }));
        void optionalHostCall(() => draft?.notify?.('error', '这段引用没能进草稿。等会话空下来再试一次。'));
        // 插入失败时保留待处理引用。清掉它会让学生失去重试入口，且与上面的失败提示相矛盾。
        continue;
      }
      setFailedQuotes((previous) => {
        if (!previous[encodeQuoteRef(quote)]) return previous;
        const next = Object.assign({}, previous);
        delete next[encodeQuoteRef(quote)];
        return next;
      });
      onQuoteClear?.(encodeQuoteRef(quote));
    }
    sync();
    return () => {
      if (typeof off === 'function') void optionalHostCall(off);
      draft.publish?.([]);
    };
  }, [live, memoryKey, relay, quotes, onQuoteClear, retry, servicesVersion, draft]);

  function dropQuote(ref, occurrenceId) {
    const outcome = draft?.drop(ref, occurrenceId);
    if (outcome === 'failed') {
      void optionalHostCall(() => draft?.notify?.('error', '暂时无法撤下这段引用，请稍后重试。'));
      return;
    }
    onQuoteClear?.(ref, true);
  }

  /** 创建新会话。sessionId 更新后由绑定逻辑接管会话引用。 */
  async function createAskSession() {
    if (!sessions || creating.current) return;
    creating.current = true;
    setBusy(true);
    setError(null);
    try {
      // 展示名拼标题，科目 slug、节点 id 与课件路径供答疑 agent 定位课件。
      // 有工作区时由服务端直接读取本课 qa-settings.json（回退全局 qa-defaults.json），不从浏览器 localStorage 覆盖。
      const { response, body: reply } = await requestJson(QA_SESSION_ENDPOINT, jsonPost({
        ...(workspace ? { workspace } : {}),
        ...(!workspace && hintMode ? { hintMode } : {}),
        ...(!workspace && webMode ? { webMode } : {}),
        subject: askSubjectLabel(subject),
        subjectSlug: String((subject && subject.slug) || ''),
        node: askNodeLabel(node),
        nodeId: String((node && node.id) || ''),
        lesson: String((node && node.lesson) || ''),
      }));
      const view = reply || { available: true, ok: false, error: { code: 'http-error', message: 'HTTP ' + response.status } };
      if (view.available === false || view.ok === false || !view.sessionId) {
        // 区分模型不可用与其他会话错误，分别提供恢复建议。
        setError({
          unavailable: view.available === false,
          reason: view.reason || routeMessage(view) || '未收到答疑会话 ID，请重新打开答疑。',
        });
        return;
      }
      rememberAskInjections(view);
      setHistoryId(null);
      setSessionId(view.sessionId);
      // 先缓存会话 ID，避免列表刷新前重新挂载面板时重复创建。
      writeAskSessionMemory(memoryKey, view.sessionId);
      // 刷新历史列表以显示新会话的标题。
      void optionalHostCall(() => sessions.refresh?.());
    } catch (failure) {
      setError({ unavailable: false, reason: '无法连接答疑服务：' + String((failure && failure.message) || failure) });
    } finally {
      creating.current = false;
      setBusy(false);
    }
  }

  const rows = sessions ? askSessionRows(sessions, workspace) : [];
  const current = rows.find(row => row.id === sessionId) || sessionListState(sessions).find(item => item.id === sessionId);
  const historyTitle = current?.title && askSessionLabel(current);
  const otherLesson = historyTitle && (browsingHistory || historyTitle !== title);
  const contextTitle = otherLesson
    ? historyTitle.replace(ASK_SESSION_PREFIX + ASK_SESSION_SEP, '')
    : [node?.number ? (subject?.supplemental || !/^\d+$/.test(String(node.number).trim()) ? node.number : '第 ' + formatLessonOrd(node.number) + ' 课') : '', askNodeLabel(node)].filter(Boolean).join('　') || '本课上下文';
  const embeddable = typeof embed === 'function';
  const entries = draftQuotes && draftQuotes.id === (live?.id ?? memoryKey) ? draftQuotes.entries : [];
  const visibleQuotes = entries.concat((quotes || []).map((quote) => ({
    quote, ref: encodeQuoteRef(quote), pending: !!failedQuotes[encodeQuoteRef(quote)],
  }))
    .filter(({ ref }) => !entries.some((entry) => entry.ref === ref)));

  return h('div.mm-askbody', null,
    h('div.mm-ask__head', null,
      h('details.mm-askcontext', { key: 'context:' + sessionId },
        h('summary', { title: contextTitle }, icon(repairMode ? 'repair' : 'ask', 17),
          h('b', null, repairMode ? '问题修复' : (qaName === '栖白' ? '答疑' : qaName + ' · 答疑')), icon('down', 14)),
        h('div.mm-askcontext__body', null, h('b', null, contextTitle),
          h('div', null, otherLesson ? '历史会话' : askSubjectLabel(subject)),
          feed && embed ? uiButton({ onClick: () => setNativeId(native ? null : sessionId) },
            native ? '返回课内答疑' : '原生视图 · 工具详情') : null)),
      h('span.mm-spacer'),
      own && !repairMode ? h('label.mm-question-select.mm-qa-pref', { title: '答疑偏好 · ' + (preference || '跟随课程') },
        icon('sliders', 17),
        h('select', { 'aria-label': '答疑偏好', value: preference, onChange: e => setPreference(e.target.value) },
          ['', '讲解', '只给提示', '直接回答'].map(value => h('option', { key: value, value }, value || '跟随课程')))) : null,
      !repairMode && !relay && uiButton({ 'data-proto': 'qa-history', 'aria-expanded': menuOpen ? 'true' : 'false',
        onClick: () => setMenuOpen(open => !open),
      }, '历史会话'),
      !repairMode && !relay && uiButton({ 'data-proto': 'qa-new', disabled: busy,
        onClick: () => { setMenuOpen(false); void createAskSession(); },
      }, busy ? '正在开…' : '＋ 新对话')),

    menuOpen ? h(AskHistory, { 'data-proto': 'qa-history-menu', workspace, rows, current: sessionId, busy, close: () => setMenuOpen(false),
      archivedCurrent() {
        forgetAskSession(memoryKey, sessionId);
        setHistoryId(null);
        setSessionId(null);
        setMenuOpen(false);
      },
      choose(row) {
        if (row.id === sessionId && !live) setReopen(n => n + 1);
        const local = readAskSessionMemory()[memoryKey] === row.id || matchesLesson(row);
        if (local) writeAskSessionMemory(memoryKey, row.id);
        setHistoryId(local ? null : row.id);
        setSessionId(row.id);
        setMenuOpen(false);
      },
    }) : null,

    visibleQuotes.length ? h('div.mm-askquotes', null, visibleQuotes.map(({ quote, ref, occurrenceId, pending }) => {
      const where = quoteSource(quote);
      const quoteOpen = openQuoteRef === (occurrenceId || ref);
      return h('div.mm-askquote', { key: occurrenceId || ref, 'data-proto': 'qa-quote', 'data-open': quoteOpen ? '1' : '0' },
        h('div.mm-askquote__row', null,
          h('button.mm-askquote__head', {
            type: 'button', 'data-proto': 'qa-quote-toggle', 'aria-expanded': quoteOpen ? 'true' : 'false',
            title: quoteOpen ? '收起原文' : '点开看原文与来源',
            onClick: () => setOpenQuoteRef(quoteOpen ? null : (occurrenceId || ref)),
          },
            h('span.mm-askquote__mark', { 'aria-hidden': 'true' }, '引用'),
            h('span.mm-askquote__text', null, shortQuote(quote.text))),
          h('button.mm-askquote__drop', {
            type: 'button', 'data-proto': 'qa-quote-clear', title: '不要这段引用了', onClick: () => dropQuote(ref, occurrenceId),
          }, '删掉')),
        pending && live ? uiButton({ 'data-proto': 'qa-retry', onClick: () => setRetry((n) => n + 1),
        }, '重试带入答疑草稿') : null,
        h('div.mm-meta.mm-askquote__where', null, where ? '来源：' + where : '来源：当前课件'),
        quoteOpen ? h('div.mm-askquote__full', { 'data-proto': 'qa-quote-full' }, quote.text) : null);
    })) : null,

    // 显示失败原因及可用的恢复操作。
    error ? noticeBox('warn', null, h('div', null,
      h('b', null, error.unavailable ? '当前没有可用的模型' : '无法打开答疑会话'),
      h('div', null, error.reason),
      h('div.mm-meta', null, error.unavailable
        ? '请先在宿主中配置可用模型，再重新打开答疑。'
        : '可以重试或切换到其他答疑会话。'),
      error.retryable ? uiButton({ 'data-proto': 'qa-reopen',
        disabled: busy, onClick: async () => {
          setBusy(true);
          await optionalHostCall(() => sessions.refresh?.());
          const alternative = latestAskSessionId(sessions, title, workspace, sessionId);
          if (alternative) setSessionId(alternative);
          else setReopen((n) => n + 1);
          setBusy(false);
        } }, '重新连接') : null)) : null,

    relay ? h('div.mm-asksession.mm-question', null,
      h('p.mm-block__hint', null, relay.hint),
      relay.canStartNew && h('label.mm-meta', null,
        h('input', { type: 'checkbox', checked: newConversation, onChange: e => setNewConversation(e.target.checked) }),
        '本次在新对话中提问'),
      relay.send ? h(QuestionComposer, { draft, send: async body => {
        await relay.send(title + '\n' + body, { workspace, newConversation });
        setNewConversation(false);
      } }) : null)
    : live && own
      ? h('div.mm-asksession.mm-transcript.mm-question', { key: 'question:' + live.id },
        transcript(() => h('div.mm-note', null, '暂时无法读取消息。',
          embed ? uiButton({ onClick: () => setNativeId(sessionId) }, '打开原生视图') : null)),
        repairMode && (live.reference.applyRepair || readerHost().repair) && h(RepairPreview, {
          key: sessionId, reference: live.reference, onRepaired, sessionId, workspace, feed }),
        h(QuestionComposer, { draft, feed,
          ...(repairMode && { label: '补充问题', placeholder: '补充现象、截图或日志…' }),
          send: (text, files) => feed.send(
          preference ? '【本轮答疑：' + preference + '】\n' + text : text, files) }))
      : live && embeddable
      ? h('div.mm-asksession.mm-transcript', { key: 'transcript:' + live.id },
        embed({
          reference: live.reference, transcript,
          empty: () => h('p.mm-block__hint', null, '未连接到答疑会话，请切换会话或重新打开。'),
          fallback: h('p.mm-block__hint', null, '宿主未加载聊天组件，可从侧边栏继续答疑。'),
        }))
      : h('p.mm-block__hint', null,
        !embeddable
          ? '当前宿主不支持内嵌会话。'
          : !sessions
            ? '当前宿主未提供会话服务。'
            : error ? null
              : busy ? '正在创建答疑会话…' : '正在查找答疑会话…'));
}

/* ── 外壳：顶栏 + 三级 ─────────────────────────────────────────────────── */
