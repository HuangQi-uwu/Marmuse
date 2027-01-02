import fs from 'node:fs';
import path from 'node:path';
import { writeAtomicFile } from '../workspace/atomic-file.ts';
import { revisionFile, revisionRead, revisionRoot } from '../workspace/revisions.ts';
import { readSupplementRequest } from '../workspace/supplements.ts';
import { courseDirectory } from '../workspace/course-settings.ts';
import { buildSubject } from '../workspace/library.ts';
import { componentFiles, lessonArtifacts, requiredLessonFiles } from '../workspace/lesson-artifacts.ts';
import { packInteractive } from '../workspace/interactive.ts';
import { parseGlossaryDelta } from '../core/glossary.ts';
import type { TeachingTask } from '../host/contracts.ts';
import { readYaml } from '../workspace/library-files.ts';

type NodeSpec = { id: string; title: string; objective: string; prerequisites?: string[] };

// 两端只取当前节点和直接前置摘要。用户材料作为数据传递，不作为宿主命令。
export function lessonContext(dir: string, node: string) {
  const { nodes } = readYaml(revisionFile(dir, 'curriculum.yaml'));
  const rows: NodeSpec[] = Array.isArray(nodes) ? nodes : [];
  const lesson = rows.find(row => row.id === node);
  if (!lesson) throw new Error('大纲中找不到此课。');
  const prerequisites = rows.filter(row => lesson.prerequisites?.includes(row.id))
    .map(({ title, objective }) => ({ title, objective }));
  return { lesson, prerequisites };
}

export function lessonInstruction(input: Extract<TeachingTask, { kind: 'lesson' }>['input']) {
  return '【Marmuse 单课制作】按 learning-system 的单课制作协议执行一次。'
    + JSON.stringify(input)
    + '。仅用指定批次和最新预设，本地制图优先。本轮只派 learning-coach 讲解并交齐引用的组件，登记原作者，任务单置 draft-ready 后停笔。等待插件校验通过并另行通知出题，禁止自行派发返修。'
    + '无法交付时将任务单 phase 置为 blocked 并说明原因。禁止改进度或继续下一课。';
}

type AuthorTask = Extract<TeachingTask, { kind: 'lesson' | 'revision' | 'supplement' }>;
type Draft = { markdown: string | null; components?: Record<string, string>; glossary?: unknown };
type Assessment = { ready: boolean; role: string; quiz: object | null; summary?: string };

// 文本交稿在引擎内转换为原生暂存文件，复用同一清单、版本核验与发布入口。
export function openAuthoring(task: AuthorTask, workspace: string, session: string, signal: AbortSignal) {
  const { kind, input } = task;
  const { stem, subject } = input;
  const dir = courseDirectory(workspace, subject);
  if (!dir) throw new Error('科目已不可用。');
  const stage = kind === 'lesson' ? input.stage : kind === 'revision' ? input.revision : input.delivery;
  const files = lessonArtifacts(kind, stem);
  const file = (name: string) => revisionFile(dir, path.relative(dir, path.join(stage, name)));
  const target = (name: string) => file((kind === 'supplement' ? '' : 'deliver/') + name);
  const read = (file: string) => fs.readFileSync(file, 'utf8');
  const json = (file: string, data: unknown) => writeAtomicFile(file, JSON.stringify(data, null, 2));
  let ticketRaw = kind === 'lesson' ? read(file('task.json')) : '';
  const ticket = ticketRaw ? JSON.parse(ticketRaw) : null;
  const verify = () => {
    signal.throwIfAborted();
    if (kind === 'lesson') {
      if (ticket.session !== session || ticket.node !== input.node || ticket.subject !== subject
          || !['writing', 'writing-quiz'].includes(ticket.phase) || read(file('task.json')) !== ticketRaw)
        throw new Error('制作批次已变更。');
    } else if (kind === 'supplement') {
      const job = readSupplementRequest(stage)?.job;
      if (job?.phase !== 'writing' || '0001-' + job.id !== stem) throw new Error('补课申请已变更。');
    } else {
      const job = revisionRead(input.subject_path, input.node);
      if (job?.phase !== 'writing' || job.session !== session || revisionRoot(input.subject_path, input.node, job.id) !== stage)
        throw new Error('修订批次已变更。');
    }
  };
  verify();
  const resume = ticket?.phase === 'writing-quiz';
  const original = kind === 'revision' || (kind === 'supplement' && input.repair);
  const previous = (name: string) => (original || resume) && fs.existsSync(target(name)) ? read(target(name)) : undefined;
  const oldQuiz = previous(files.quiz);
  const oldMarkdown = previous(files.body);
  const components: Record<string, string> = Object.create(null);
  for (const [key, name] of componentFiles(oldMarkdown || '')) {
    const value = previous(name);
    if (value !== undefined) components[key] = value;
  }
  if (resume) {
    if (!oldMarkdown?.trim() || !ticket.authors?.['learning-coach']) throw new Error('找不到原讲解稿，请重新制作。');
    packInteractive(oldMarkdown, key => components[key]);
  }
  const data = kind === 'lesson' ? {
    node: input.node, lesson: input.lesson, prerequisites: input.prerequisites,
    settings: input.settings, learner_profile: input.learner_profile,
  } : kind === 'supplement' ? {
    plan: input.plan, recent: input.recent, style: input.style, error: input.error,
  } : {
    node: input.node, note: input.note, items: input.items, mode: input.mode, error: input.previous_error,
    learner_profile: input.learner_profile, ...(!input.independent && lessonContext(dir, input.node)),
    settings: input.mode === 'rewrite' && !input.independent ? buildSubject(dir, subject, workspace).settings.values : undefined,
  };

  let markdown = oldMarkdown || '';
  function writeDraft(draft: Draft, author: string) {
    verify();
    markdown = kind === 'revision' && draft.markdown === null ? markdown : draft.markdown ?? '';
    if (typeof markdown !== 'string' || !markdown.trim()) throw new Error('讲解作者未交付正文。');
    const refs = componentFiles(markdown);
    const updates = draft.components ?? {};
    if (typeof updates !== 'object' || Array.isArray(updates) || Object.keys(updates).some(key => !refs.has(key)))
      throw new Error('交互组件与正文引用不一致。');
    Object.assign(components, updates);
    if (!ticket) packInteractive(markdown, key => components[key]);
    if (kind === 'lesson' && draft.glossary != null) {
      const checked = parseGlossaryDelta(JSON.stringify(draft.glossary));
      if (!checked.ok) throw new Error(checked.error);
      json(target(files.glossary), draft.glossary);
    }
    for (const [key, name] of refs) {
      if (Object.hasOwn(updates, key)) writeAtomicFile(target(name), components[key]);
    }
    writeAtomicFile(target(files.body), markdown);
    if (ticket) {
      ticket.author = 'learning-coach';
      ticket.phase = 'draft-ready';
      ticket.authors = { 'learning-coach': author };
      ticketRaw = JSON.stringify(ticket, null, 2);
      writeAtomicFile(file('task.json'), ticketRaw);
    }
  }
  function sign(result: Assessment, author: string) {
    verify();
    if (result.ready !== true || result.role !== 'practice-evaluator')
      throw new Error(String(result.summary || '出题评估尚未签署。').slice(0, 300));
    if (!(kind === 'revision' && result.quiz === null)
        && (!result.quiz || typeof result.quiz !== 'object' || Array.isArray(result.quiz)))
      throw new Error('出题评估未交付题库。');
    if (result.quiz !== null) json(target(files.quiz), result.quiz);
    if (!ticket) {
      json(file('review.json'), { ready: true, role: result.role, summary: result.summary || '请核对修订稿。' });
      return;
    }
    const outputs = requiredLessonFiles(files, markdown);
    if (fs.existsSync(target(files.glossary))) outputs.push(files.glossary);
    ticket.authors['practice-evaluator'] = author;
    json(file('task.json'), ticket);
    json(file('handoff.json'), { schema_version: 1, subject, node_id: ticket.node, role: result.role,
      status: 'succeeded', checks: [], gaps: [], outputs: outputs.map(path => ({ path, kind: 'file' })) });
    // 和文件交稿一样，collectHandoff 统一推进到 review。
  }
  return { data, resume, oldMarkdown, oldQuiz, components, writeDraft, sign, get markdown() { return markdown; } };
}
