import { REPAIR_SESSION_ENDPOINT } from '../../../client/src/constants.js';
import { panelRequest } from '../../../client/src/http.js';
import { dshQuestion } from './dsh-question.js';
import { nativeDraft } from './ask-draft.js';
import { h } from '../../../client/src/runtime.js';
import { hostServices, serviceSnapshot, subscribeServices } from './ask-host.js';
import { canPickDirectory, selectDirectory } from './directory-picker.js';

function collectTail(usages, node) {
  if (node?.kind === 'turn-tail' && node.visibility !== 'hidden' && node.data?.turn != null && node.data.tokenUsage) {
    usages.set(node.data.turn, node.data.tokenUsage);
  }
}

// DSH 0.4 的聊天视图按 order 取可见节点。流式步骤在完成时由 finalNode 替换。
function readChatSnapshot(snapshot) {
  if (Array.isArray(snapshot?.legacy?.nodes)) return snapshot.legacy;
  if (!Array.isArray(snapshot?.order) || typeof snapshot.nodes?.get !== 'function') return null;
  const nodes = [];
  const tails = new Map();
  let partial = null;
  for (const key of snapshot.order) {
    const node = snapshot.nodes.get(key);
    if (!node || node.visibility === 'hidden') continue;
    const data = node.data;
    if (node.kind === 'turn-tail') {
      collectTail(tails, node);
    } else if (node.kind === 'assistant-step') {
      if (data?.finalNode?.kind === 'assistant') nodes.push(data.finalNode);
      else if (data?.status === 'running' && Array.isArray(data.blocks)) partial = data;
      else return null;
    } else if (['user', 'steering', 'turn-error', 'turn-max-tokens', 'tool-result'].includes(node.kind)) {
      if (!data) return null;
      nodes.push(data.kind === node.kind ? data : { ...data, kind: node.kind, seq: node.anchorSeq });
    }
  }
  return { nodes, partial, tails };
}

function extractSettledTurns(snapshot) {
  const usages = new Map();
  for (const key of snapshot?.order ?? []) {
    collectTail(usages, snapshot.nodes?.get?.(key));
  }
  for (const [turn, node] of snapshot?.timeline?.turns?.entries?.() ?? []) {
    const usage = node?.data?.get?.('turn-tail')?.tokenUsage;
    if (usage) usages.set(turn, usage);
  }
  const out = [];
  for (const [turnKey, usage] of usages) {
    if (turnKey == null) continue;
    if (!usage || typeof usage !== 'object') continue;
    const rawTotal = Number(usage.totalTokens);
    const rawOut = Number(usage.outputTokens);
    const rawIn = Number(usage.inputTokens);
    const outputTokens = Number.isFinite(rawOut) && rawOut > 0 ? Math.round(rawOut) : 0;
    const inputTokens = Number.isFinite(rawIn) && rawIn > 0
      ? Math.round(rawIn)
      : (Number.isFinite(rawTotal) && rawTotal > outputTokens ? Math.round(rawTotal - outputTokens) : 0);
    const totalTokens = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.round(rawTotal) : inputTokens + outputTokens;
    if (totalTokens <= 0) continue;
    out.push({ turn: String(turnKey), inputTokens, outputTokens, totalTokens });
  }
  return out;
}


// 保持 DSH 的可变聊天索引和会话句柄在适配器内。外层只读取有序消息和用量。
function dshMessageSource(reference) {
  const binding = reference?.binding;
  const session = binding?.session;
  let chat;
  try { chat = hostServices.uiConversation?.binding(binding)?.target('chat'); }
  catch { return null; }
  if (!chat?.subscribe || !chat.getSnapshot || !session?.getSnapshot) return null;
  const question = dshQuestion(binding, hostServices);
  let previousTails, previousTimeline, revision = 0;
  return {
    ...question,
    controls: () => ({ ...question.controls(), turns: extractSettledTurns(chat.getSnapshot()) }),
    read() {
      const snapshot = chat.getSnapshot();
      const state = session.getSnapshot();
      const data = readChatSnapshot(snapshot);
      if (!data) return null;
      // 回答正文可能先于轮次用量到达，不能只靠正文变化刷新统计。
      const { tails, ...messages } = data;
      if (previousTimeline !== snapshot.timeline || tails?.size !== previousTails?.size
          || (tails && [...tails].some(([turn, usage]) => previousTails.get(turn) !== usage))) {
        revision++;
      }
      previousTimeline = snapshot.timeline;
      previousTails = tails;
      return {
        ...messages, revision,
        running: !!state?.running || !!data.partial, more: !!state?.hasMore,
        loading: !!state?.loadingOlder, historyError: state?.historyLoadStatus === 'error',
        usage: turn => snapshot.timeline?.turns?.get(turn)?.data?.get('turn-tail')?.tokenUsage ?? tails?.get(turn),
      };
    },
    usage() {
      const snapshot = chat.getSnapshot();
      if (session.getSnapshot()?.running || snapshot?.legacy?.partial) return [];
      return extractSettledTurns(snapshot);
    },
    subscribe(listener) {
      const off = chat.subscribe(listener);
      let stop, unwatch;
      try { stop = session.subscribe?.(listener); unwatch = question.observe(listener); }
      catch (error) { off?.(); throw error; }
      return () => { try { off?.(); } finally { stop?.(); unwatch?.(); } };
    },
    older: session.loadOlder && (() => session.loadOlder()),

  };
}

function DshChatView({ renderSlot }) {
  return renderSlot('conversation.session', { view: 'chat' });
}
const transcriptSlots = new WeakMap();
const DSH_NATIVE_VIEWS = { views: DshChatView };
const sessionAdapters = new WeakMap();
function sessionAdapter(svc) {
  if (typeof svc?.retain !== 'function') return null;
  if (sessionAdapters.has(svc)) return sessionAdapters.get(svc);
  const adapter = {
    snapshot() {
      const state = svc.list?.getSnapshot?.();
      if (!Array.isArray(state?.ids)) return [];
      return state.ids.map(id => state.byId?.[id]).filter(Boolean).map(row => ({
        id: row.id, title: row.title, displayTitle: row.displayTitle, updatedAt: row.updatedAt,
        workspace: row.cwd ?? row.meta?.cwd ?? row.header?.cwd,
      }));
    },
    refresh: () => svc.refresh?.(),
    open(id, source) {
      return svc.retain(id, { source, facets: { conversation: true } });
    },
    async clean(id, mode) {
      if (mode === 'delete') await svc.delete?.(id);
      else await svc.archive?.(id);
    },
  };
  sessionAdapters.set(svc, adapter);
  return adapter;
}

export const dshReaderHost = {
  capabilities: { teaching: true, refreshOnFocus: true },
  coursePollMs: 1500,
  serviceVersion: serviceSnapshot,
  onServices: subscribeServices,
  repair: body => panelRequest(REPAIR_SESSION_ENDPOINT, body, undefined, '无法读取修复预览。', true),
  request: (url, options) => fetch(url, options),
  watch(path, changed) {
    if (typeof EventSource !== 'function') return undefined;
    const source = new EventSource(path);
    source.onopen = changed;
    source.onmessage = event => {
      let notice;
      try { notice = JSON.parse(event.data); } catch { return; }
      if (notice?.kind === 'changed') changed();
    };
    return () => source.close();
  },
  get sessions() { return sessionAdapter(hostServices.sessions); },
  draft: nativeDraft,
  messages: dshMessageSource,
  surface(kit) {
    if (!kit?.SessionProvider || !kit?.renderFactorySlot) return null;
    return ({ reference, empty, fallback, transcript }) => renderDshSession(kit, reference, empty, fallback, transcript);
  },
  canPick: () => canPickDirectory(hostServices.uiWorkspace),
  pick: () => selectDirectory(hostServices.uiWorkspace),
  get openSession() {
    const workspace = hostServices.uiWorkspace;
    if (typeof workspace?.openSession !== 'function') return null;
    return async id => {
      await workspace.openSession(id);
      await hostServices.layout?.selectPanel?.(null);
    };
  },
  focusReader: () => hostServices.layout?.selectPanel?.('marmuse'),
};

function renderDshSession(kit, reference, empty, fallback, transcript) {
    let slots = transcript ? transcriptSlots.get(transcript) : DSH_NATIVE_VIEWS;
    if (!slots) {
      slots = { views: function ReaderChat({ renderSlot }) {
        return transcript(() => h(DshChatView, { renderSlot }));
      } };
      transcriptSlots.set(transcript, slots);
    }
    return h(kit.SessionProvider, { session: reference, empty },
      kit.renderFactorySlot('conversation.content', { variant: 'embedded', phase: 'active', hero: false }, { slots, fallback }));
}
