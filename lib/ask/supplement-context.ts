import type { QuestionAttempts } from '../workspace/attempts.ts';
import type { buildSubject } from '../workspace/library.ts';
import type { ChatEvent, SessionQuery, StudySession } from './host-session.ts';
import { matchesTeachingSession, withQaHistory } from './host-session.ts';
import { matchesLessonPointer, qaOrigin } from './session.ts';

interface ContextSources {
  workspace: string;
  course: ReturnType<typeof buildSubject>;
  body: Record<string, unknown>;
  online(): { session: StudySession & { snapshotEvents?: () => readonly ChatEvent[] } }[];
  history(): { query?: SessionQuery; archived?: string[] };
}

function userQuestion(event: ChatEvent) {
  const data = event.data;
  if (event.type !== 'user/message' || data?.source?.kind !== 'user' || !data.id) return '';
  return data.content?.filter(b => b.type === 'text').map(b => b.text).join(' ').trim() || '';
}

// 只观察本次确认带来的会话。开场可能先注入资料，必须先核对完整课件指针，再读取其后的提问。
export async function recentLearning(options: ContextSources) {
  const { course, workspace, body } = options;
  if (body.action !== 'confirm') return undefined;
  const nodes = [...course.nodes, ...course.supplements ?? []];
  const attempts = nodes.flatMap(node => Object.entries(node.attempts.questions).flatMap(([key, value]) => {
    const history = (value as QuestionAttempts)?.作答历史;
    const last = Array.isArray(history) ? history.at(-1) : undefined;
    if (!last || typeof last.时 !== 'string' || !Number.isFinite(Date.parse(last.时))) return [];
    const split = key.lastIndexOf('#');
    const item = node.pool[key.slice(0, split)]?.[Number(key.slice(split + 1))];
    return [{ lesson: node.title, time: last.时, question: String(item?.q ?? key).slice(0, 200),
      response: String(last.选 == null ? last.作答 ?? last.预测 ?? '' : item?.opts?.[last.选] ?? '').slice(0, 180),
      result: last.自评 ?? (last.对 ? '正确' : '未答对') }];
  })).sort((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, 8);
  const questions: { lesson: string; time: number; question: string }[] = [];
  const seen = new Set<string>();
  function collect(id: string, title: string, events: readonly ChatEvent[], injected?: Set<string>) {
    const entries = [];
    for (let i = events.length - 1; i >= 0 && entries.length < 4; i--) {
      const event = events[i];
      if (injected?.has(event.data?.id || '') || !Number.isFinite(event.time)) continue;
      const text = userQuestion(event);
      if (text) entries.push({ lesson: title, time: event.time, question: text.slice(0, 360) });
    }
    questions.push(...entries.reverse());
    seen.add(id);
  }
  for (const { session } of options.online()) {
    const origin = qaOrigin(session, workspace);
    if (!origin || origin.subject !== course.slug || !matchesTeachingSession(session, workspace, 'tutor')) continue;
    const node = nodes.find(n => n.id === origin.node);
    if (!node || !session.snapshotEvents || seen.has(session.id)) continue;
    try { collect(session.id, node.title, session.snapshotEvents(), origin.injected); } catch { /* 忽略不可读的会话 */ }
  }
  if (Array.isArray(body.qaHistory) && body.qaHistory.length) {
    try {
      const { query, archived } = options.history();
      const signal = AbortSignal.timeout(1200);
      for (const id of new Set(body.qaHistory.slice(0, 4))) {
        if (!query || signal.aborted) break;
        if (typeof id !== 'string' || !/^marmuse-qa-[0-9a-f-]{36}$/i.test(id)
          || archived?.includes(id) || seen.has(id)) continue;
        try {
          await withQaHistory(query, id, workspace, signal, events => {
            let messages = 0;
            for (let i = 0; i < events.length && messages < 2; i++) {
              if (events[i].type === 'turn/start') break;
              const text = userQuestion(events[i]);
              if (!text) continue;
              messages++;
              if (!text.startsWith('这一课的节点 id 是 ')) continue;
              const node = nodes.find(n => matchesLessonPointer(text, { subjectSlug: course.slug, nodeId: n.id, lesson: n.lesson }));
              if (node) collect(id, node.title, events.slice(i + 1));
              break;
            }
          });
        } catch { /* 已删除、观察失败或超时均不阻塞补课 */ }
      }
    } catch { /* 旧宿主仅使用在线答疑 */ }
  }
  return { attempts, questions: questions.sort((a, b) => a.time - b.time).slice(-4) };
}
