import fs from 'node:fs';
import path from 'node:path';
import { writeAtomicFile } from '../../../lib/workspace/atomic-file.ts';
import { revisionFile } from '../../../lib/workspace/revisions.ts';
import { parseAnchors } from '../../../lib/core/anchors.ts';
import { readYaml } from '../../../lib/workspace/library-files.ts';
import { buildSubject } from '../../../lib/workspace/library.ts';
import { courseDirectory } from '../../../lib/workspace/course-settings.ts';
import { readSupplementRequest } from '../../../lib/workspace/supplements.ts';

const read = file => fs.readFileSync(file, 'utf8');
const json = (file, value) => writeAtomicFile(file, JSON.stringify(value, null, 2));
const resource = file => read(new URL('../../' + file, import.meta.url));
export const skill = name => resource('preset/skills/' + name + '/SKILL.md');

export function object(text) {
  // CLI 有时在交稿前附一行进度或 Markdown 围栏，只接受一个完整对象。
  const raw = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  let data;
  try { data = JSON.parse(raw); } catch { /* 提示当前交付格式 */ }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('未收到完整的 JSON 交稿，请重试。');
  return data;
}

function checkApplication(stage, phase) {
  if (readSupplementRequest(stage)?.job.phase !== phase) throw new Error('补课申请已变更。');
}

// 文件名和角色交接来自引擎。模型只能返回正文、题库和评审结果。
export async function dispatch(task, { workspace, id, signal, complete, progress }) {
  const { input, kind } = task;
  const subject = courseDirectory(workspace, input.subject);
  if (!subject) throw new Error('科目已不可用。');
  const stage = input.revision || input.delivery || input.stage;
  const file = relative => revisionFile(subject, path.relative(subject, path.join(stage, relative)));
  if (kind === 'plan') {
    const { stage: _, ...data } = input;
    const { text } = await complete('coach', skill('learning-system') +
      '\n本次只拟定独立补课方案。返回一个 JSON 对象，title、objective、outline、practice 都是非空字符串。不要生成课件。\n' + JSON.stringify(data));
    signal.throwIfAborted();
    const { title, objective, outline, practice } = object(text);
    if (![title, objective, outline, practice].every(v => typeof v === 'string' && v.trim())) throw new Error('补课方案缺少内容或练习安排。');
    checkApplication(stage, 'planning');
    json(file('plan.json'), { title, objective, outline, practice });
    return '补课方案已拟好，请在申请面板核对后确认。';
  }
  const main = kind === 'lesson', extra = kind === 'supplement';
  const { stem, node, plan, settings, learner_profile, note, items, recent, style } = input;
  const prefix = main ? 'deliver/lessons/' : extra ? '' : 'deliver/';
  const body = prefix + stem + '.md', quiz = prefix + stem + '.quiz.json';
  const ticket = main && JSON.parse(read(file('task.json')));
  const verify = () => {
    signal.throwIfAborted();
    if (extra) checkApplication(stage, 'writing');
    if (main && (ticket.session !== id || JSON.parse(read(file('task.json'))).session !== id)) {
      throw new Error('制作批次已变更。');
    }
  };
  verify();
  const revising = kind === 'revision';
  const curriculum = !extra && !input.independent ? readYaml(revisionFile(subject, 'curriculum.yaml')) : undefined;
  const lesson = curriculum?.nodes?.find(row => row.id === node);
  if (main && !lesson) throw new Error('大纲中找不到此课。');
  const lab = main && lesson.kind !== '概念';
  const readme = lab && revisionFile(subject, 'lab/README.md');
  const labGuide = readme && fs.existsSync(readme) ? read(readme) : undefined;
  const original = revising || input.repair;
  const previous = relative => original && fs.existsSync(file(relative)) ? read(file(relative)) : undefined;
  const oldQuiz = previous(quiz);
  const data = { node, lesson, plan, settings, learner_profile, recent, style, note, items,
    labGuide, labTask: lab ? 'lab/' + stem + '/任务单.md' : undefined,
    mode: input.mode, error: input.previous_error || input.error, markdown: previous(body),
    prerequisites: curriculum?.nodes?.filter(row => lesson?.prerequisites?.includes(row.id))
      .map(({ title, objective }) => ({ title, objective })) };
  if (input.mode === 'rewrite' && !input.independent) {
    data.settings = buildSubject(subject, input.subject, workspace).settings.values;
  }
  const rules = '\n此处使用文本交稿。忽略文件操作、工具调用和派工步骤，由宿主负责。只返回 JSON，不带代码围栏。'
    + (input.mode === 'rewrite' ? '按 note 和最新预设重新编写整课及练习，保留标题与节点。'
      : revising ? '按 note 和 items 定点修改，未涉及部分逐字保留。无须修改正文或题库时，对应的 markdown 或 quiz 必须返回 null。' : '');
  let markdown;
  if (main && ticket.phase === 'writing-quiz') {
    markdown = read(file(body));
    if (!markdown.trim() || !ticket.authors?.['learning-coach']) throw new Error('找不到原讲解稿，请重新制作。');
  } else {
    progress('讲解 Agent 正在撰写课件与练习锚点…');
    // 文件交接与签署由本适配器执行，给文本模型保留教学规范，省去宿主工具操作指令。
    const writer = await complete('learning-coach', [rules, skill('lesson-design'),
      resource('docs/规范/课件内容格式.md'), rules,
      '返回 {"markdown":"完整 Markdown 正文"}。使用与课程标题一致的 YAML 前置元数据和配对的 ::: quiz 理解 锚点：名称 与 ::: 。不要出题或引用未提供的资源。',
      JSON.stringify(data)].join('\n'));
    const draft = object(writer.text);
    markdown = revising && draft.markdown === null ? data.markdown : draft.markdown;
    if (typeof markdown !== 'string' || !markdown.trim()) throw new Error('讲解作者未交付正文。');
    verify();
    if (main) {
      writeAtomicFile(file(body), markdown);
      ticket.author = 'practice-evaluator';
      ticket.phase = 'writing-quiz';
      ticket.authors = { 'learning-coach': writer.id };
      json(file('task.json'), ticket);
    }
  }
  progress('讲解已完成，出题 Agent 正在独立出题与验收…');
  const anchors = parseAnchors(markdown);
  const template = Object.fromEntries(anchors.map(({ text }) => [text, ['在此填入题目对象']]));
  const evaluator = await complete('practice-evaluator', [rules, skill('layered-practice'),
    resource('schemas/question.schema.json'), rules,
    '审阅正文，按 anchors 的层级和课程目标出题。以下模板已填好本课的实际题库键，逐字保留。'
      + '将占位字符串替换为符合 schema 的题目对象，每个键的值都是非空数组。不能交付时设置 ready=false。已有的说明页无题库时保持 quiz=null。'
      + JSON.stringify({ ready: true, role: 'practice-evaluator', summary: '交付说明', quiz: template }),
    lab ? '另附 lab 对象，guide 为实验环境说明，task 为自包含任务单，solution 为含完整参考解的 Markdown，均为字符串。已有 labGuide 时沿用。' : '',
    JSON.stringify({ ...data, markdown, anchors, oldQuiz })].join('\n'));
  const result = object(evaluator.text);
  verify();
  if (result.ready !== true || result.role !== 'practice-evaluator') {
    throw new Error(String(result.summary || '出题评估尚未签署。').slice(0, 300));
  }
  if (!(revising && result.quiz === null) && (!result.quiz || typeof result.quiz !== 'object' || Array.isArray(result.quiz))) {
    throw new Error('出题评估未交付题库。');
  }
  const outputs = [body, quiz];
  if (lab) {
    const files = [
      ['deliver/lab/README.md', labGuide ?? result.lab?.guide],
      ['deliver/' + data.labTask, result.lab?.task],
      ['deliver/lab/solutions/' + stem + '/参考解.md', result.lab?.solution],
    ];
    for (const [name, content] of files) {
      if (typeof content !== 'string' || !content.trim()) throw new Error('缺少实验材料 ' + name);
      writeAtomicFile(file(name), content);
      outputs.push(name);
    }
  }
  if (!main) writeAtomicFile(file(body), markdown);
  if (result.quiz !== null) json(file(quiz), result.quiz);
  if (main) {
    ticket.authors['practice-evaluator'] = evaluator.id;
    json(file('handoff.json'), { schema_version: 1, subject: input.subject, node_id: node,
      role: result.role, status: 'succeeded', checks: [], gaps: [],
      outputs: outputs.map(name => ({ path: name.slice('deliver/'.length), kind: 'file' })) });
    json(file('task.json'), { ...ticket, phase: 'review' });
  } else {
    json(file('review.json'), { ready: true, role: result.role, summary: result.summary || '请核对修订稿。' });
  }
  return '已交稿，等待栖白校验。';
}
