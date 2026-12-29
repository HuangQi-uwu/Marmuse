import path from 'node:path';
import { allowedObservation, observationKind, rankObservations, renderPersonalization, renderQaContext, renderSubjectAuthoringMemory } from '../core/personalization.ts';
import type { MemoryControls, QaContextInput, RenderPersonalizationOptions } from '../core/personalization.ts';
import { MEMORY_FILE, readMemoryFile } from '../core/memory.ts';
import { courseDirectory } from './course-settings.ts';
import { planMemoryControl, planObservation } from '../core/memory-changes.ts';
import { commitPersonalization, readLearnerProfile, readLearningObservations, readMemoryControls, scopedRoot, snapshot } from './personalization-store.ts';

export { PersonalizationError } from '../core/memory-changes.ts';
export { readLearnerProfile, readLearningObservations, readMemoryControls, saveLearnerProfile } from './personalization-store.ts';

// 自动注入与工具读取共用过滤与排序结果，暂停和否决约束两条路径。
export function agentMemory(workspace: string, subject = '', options: { focusText?: string } = {}) {
  const global = readMemoryControls(workspace);
  const controls = subject ? readMemoryControls(workspace, subject) : global;
  const paused = global.paused || controls.paused;
  if (paused) return { version: '', paused, entries: [] };
  const store = readLearningObservations(workspace, subject);
  const sources = new Map<string, MemoryControls | null>();
  const filtered = store.entries.filter(item => allowedObservation(item, controls) && allowedObservation(item, global)
    && (subject || item.evidence.every(e => {
      if (!e.subject) return true;
      if (!sources.has(e.subject)) {
        try { sources.set(e.subject, courseDirectory(workspace, e.subject) ? readMemoryControls(workspace, e.subject) : null); }
        catch { sources.set(e.subject, null); }
      }
      const sourceControls = sources.get(e.subject);
      return !!sourceControls && allowedObservation(item, sourceControls);
    })));
  const entries = rankObservations(filtered, { focusText: options.focusText })
    .map(item => ({
      topic: item.topic,
      text: item.text,
      kind: observationKind(item),
      pinned: !!item.pinned,
      updated: item.updated,
      author: item.author,
    }));
  return { version: store.version, paused, entries };
}
export function personalizationContext(workspace: string, subject = '', focusText = '', options: RenderPersonalizationOptions = {}) {
  const profile = readLearnerProfile(workspace).values;
  const global = agentMemory(workspace, '', { focusText }).entries.slice(0, 6);
  const local = subject && courseDirectory(workspace, subject)
    ? agentMemory(workspace, subject, { focusText }).entries.slice(0, 6)
    : [];
  return renderPersonalization(profile, global, local, options);
}
export function personalizationView(workspace: string, subject = '') {
  const memory = snapshot(workspace, path.join(scopedRoot(workspace), MEMORY_FILE));
  if (memory.text) readMemoryFile('shared', memory.text);
  if (subject) {
    const local = snapshot(workspace, path.join(scopedRoot(workspace, subject), MEMORY_FILE));
    if (local.text) readMemoryFile('subject', local.text);
  }
  const observations = readLearningObservations(workspace, subject);
  const controls = readMemoryControls(workspace, subject);
  const globalPaused = subject ? readMemoryControls(workspace).paused : controls.paused;
  return { profile: readLearnerProfile(workspace), observations, controls, globalPaused, workspace };
}
export function safePersonalizationContext(workspace: string, subject = '', focusText = '', options: RenderPersonalizationOptions = {}) {
  try { return personalizationContext(workspace, subject, focusText, options); }
  catch { return '个性化资料暂不可读，已跳过。请在个人档案页面检查，原文件未改动。'; }
}

/** 仅读取学习者称呼（供答疑助手礼貌称呼使用，不泄露全局其余 5 项档案）。 */
export function readLearnerName(workspace: string): string {
  try {
    return readLearnerProfile(workspace).values.name.trim();
  } catch {
    return '';
  }
}

/** 写课 / 重写专用：仅返回本课作用域观察，彻底切断全局 profile 与跨科记忆直通。 */
export function subjectAuthoringMemory(workspace: string, subject: string, focusText = ''): string {
  if (!subject || !courseDirectory(workspace, subject)) return '';
  const local = agentMemory(workspace, subject, { focusText }).entries.slice(0, 6);
  return renderSubjectAuthoringMemory(local);
}

export function safeSubjectAuthoringMemory(workspace: string, subject: string, focusText = ''): string {
  try { return subjectAuthoringMemory(workspace, subject, focusText); }
  catch { return ''; }
}

/** 答疑专用：组合助手姓名、用户称呼、本课答疑偏好、本课已转录教学规格与仅本课观察。 */
export function qaSubjectContext(
  workspace: string,
  subject: string,
  focusText: string,
  qa: { assistantName: string; defaultAssistantName?: string; qaStyle?: string },
  courseSpec?: QaContextInput['courseSpec'],
): string {
  const learnerName = readLearnerName(workspace);
  const local = subject && courseDirectory(workspace, subject)
    ? agentMemory(workspace, subject, { focusText }).entries.slice(0, 6)
    : [];
  return renderQaContext({
    assistantName: qa.assistantName,
    defaultAssistantName: qa.defaultAssistantName,
    learnerName,
    qaStyle: qa.qaStyle,
    courseSpec,
    localObservations: local,
  });
}

export function safeQaSubjectContext(
  workspace: string,
  subject: string,
  focusText: string,
  qa: { assistantName: string; defaultAssistantName?: string; qaStyle?: string },
  courseSpec?: QaContextInput['courseSpec'],
): string {
  try { return qaSubjectContext(workspace, subject, focusText, qa, courseSpec); }
  catch { return ''; }
}

export function updateLearningObservation(workspace: string, subject: string, input: Record<string, unknown>, agent: string) {
  const store = readLearningObservations(workspace, subject);
  const policies = new Map<string, MemoryControls>();
  function policy(source: string) {
    const controls = policies.get(source) ?? readMemoryControls(workspace, source);
    policies.set(source, controls);
    return controls;
  }
  const { entries, topic, active } = planObservation(store, policy, subject, input, agent, new Date().toISOString());
  const file = path.join(scopedRoot(workspace, subject), 'learning-memory.json');
  commitPersonalization(workspace, [{ file, value: { format: 1, entries }, expected: input.expectedVersion }]);
  return { version: snapshot(workspace, file).version, topic, active };
}

export function changeMemoryControl(workspace: string, subject: string, input: Record<string, unknown>) {
  const { controls, observations } = personalizationView(workspace, subject);
  const { memory, settings } = planMemoryControl(observations, controls, input, new Date().toISOString());
  const root = scopedRoot(workspace, subject);
  const changes = [];
  if (memory) changes.push({
    file: path.join(root, 'learning-memory.json'), value: memory, expected: input.memoryVersion ?? input.expectedVersion,
  });
  // 旧客户端单独修改卡片时，expectedVersion 可以是卡片版本。
  const expectedControls = input.memoryVersion == null && memory ? undefined : input.expectedVersion;
  if (settings) changes.push({
    file: path.join(root, 'memory-controls.json'), value: settings,
    expected: memory ? expectedControls ?? controls.version : expectedControls,
  });
  commitPersonalization(workspace, changes);
  return personalizationView(workspace, subject);
}
