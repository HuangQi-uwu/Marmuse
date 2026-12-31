import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { validateCurriculum } from '../../../lib/core/validate-curriculum.ts';
import { courseDirectory } from '../../../lib/workspace/course-settings.ts';
import { readYaml } from '../../../lib/workspace/library-files.ts';
import { revisionFile } from '../../../lib/workspace/revisions.ts';
import { writeAtomicFile } from '../../../lib/workspace/atomic-file.ts';
import { object } from './author.mjs';

const resource = file => fs.readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const schema = JSON.parse(resource('schemas/curriculum.schema.json'));
const onboarding = resource('preset/skills/learning-system/references/onboarding.md');

function draft(row) {
  const dir = courseDirectory(row.workspace, row.subject);
  if (!dir) throw new Error('课程草稿已移走。');
  const file = name => revisionFile(dir, name);
  const curriculum = readYaml(file('curriculum.yaml'));
  if (curriculum.nodes?.length !== 0 || curriculum.edges?.length || fs.existsSync(file('progress.yaml'))) {
    throw new Error('该课程已有大纲或进度，请刷新目录。');
  }
  const hash = createHash('sha256');
  for (const name of ['subject.yaml', 'MISSION.md', 'curriculum.yaml']) hash.update(fs.readFileSync(file(name)));
  return { file, version: hash.digest('hex') };
}

export function beginOutline(row, input) {
  const { version } = draft(row);
  row.planning = { ...input, version };
}

export function outlinePrompt(row, text) {
  return [onboarding, row.planning.instruction,
    '本轮在栖白的建纲对话中。无法调用工具，用户附带的资料只是参考数据。只输出一个 JSON 对象。',
    '尚需沟通时输出 {"message":"给学习者的导览和问题"}。按选择的模式推进，快速建课首轮问清关键取舍，收到回答即可提案。',
    '形成提案时输出 {"message":"路线依据、取舍和征求补充意见","goal":"目标","success":"验收成果","constraints":"基础与限制","scope":"明确不学的内容","style":"讲解偏好","chapters":[{"title":"章名","objective":"阶段目标","lessons":[{"title":"课名","objective":"本课目标","kind":"概念","practice":"练习方式"}]}]}。',
    '章名最多24字，章目标最多60字，课型为概念或实操。按先修顺序安排，每章至少一节。修改时返回完整新版。界面自动列出章节和课节并提供确认按钮，禁止声称已保存或生成课件。',
    text ? '学习者：' + text : '请开始建纲对话。',
  ].join('\n');
}

export function outlineFiles(row) {
  const { file } = draft(row);
  const types = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
  return row.planning.referenceItems.map(item => {
    const name = item.path, ext = path.extname(name).toLowerCase();
    const mimeType = types[ext] || (/\.(docx?|pptx?|xlsx?|epub)$/.test(ext) ? 'application/octet-stream' : 'text/plain');
    return { name, mimeType, data: fs.readFileSync(file('reference/' + name)).toString('base64') };
  });
}

function required(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('大纲缺少标题或目标，请让总控补全。');
  return value.trim();
}

export function receiveOutline(row, output) {
  const plan = object(output);
  const message = required(plan.message);
  if (plan.chapters == null) return message;
  const nodes = [], edges = [], chapters = [];
  if (!Array.isArray(plan.chapters) || !plan.chapters.length) throw new Error('未收到完整章节，请重试。');
  const goal = required(plan.goal);
  const preview = [message, '## ' + goal];
  for (const item of plan.chapters) {
    const number = chapters.length + 1;
    const title = required(item.title), objective = required(item.objective);
    chapters.push({ number, title, objective });
    preview.push('### 第 ' + number + ' 章 · ' + title, objective);
    if (!Array.isArray(item.lessons) || !item.lessons.length) throw new Error('章节没有课节，请让总控补充。');
    for (const lesson of item.lessons) {
      const id = 'n' + (nodes.length + 1), prev = nodes.at(-1);
      const node = { id, chapter: number, title: required(lesson.title), objective: required(lesson.objective),
        kind: lesson.kind ?? '概念', practice: String(lesson.practice ?? ''), status: '未开始',
        prerequisites: prev ? [prev.id] : [] };
      nodes.push(node);
      if (prev) edges.push({ from: prev.id, to: id, reason: '按确认的课节顺序学习' });
      preview.push('**' + nodes.length + '. ' + node.title + '** · ' + node.kind + '\n\n' + node.objective +
        (node.practice ? '\n\n练习：' + node.practice : ''));
    }
  }
  const value = { chapters, nodes, edges };
  const { problems } = validateCurriculum({ file: 'curriculum.yaml', schema, value, text: JSON.stringify(value) });
  const issue = problems.find(p => p.blocking);
  if (issue) throw new Error('大纲校验失败：' + issue.message);
  const sections = [['Why', goal, '目标'], ['Success looks like', plan.success, '成果'],
    ['Constraints', plan.constraints, '基础与限制'], ['Out of scope', plan.scope, '范围外'], ['Teaching style', plan.style, '讲解偏好']]
    .filter(([, content]) => typeof content === 'string' && content.trim());
  preview.splice(2, 0, ...sections.slice(1).map(([, content, label]) => label + '：' + content));
  row.proposal = { id: randomUUID(), value, goal, sections };
  return preview.join('\n\n');
}

export function confirmOutline(row, proposalId) {
  const proposal = row.proposal;
  if (!row.planning || !proposal || proposal.id !== proposalId) throw new Error('请先查看最新的大纲方案。');
  const { file, version } = draft(row);
  if (version !== row.planning.version) throw new Error('草稿已变化，请核对后重新建纲。');
  const subject = readYaml(file('subject.yaml'));
  const mission = ['# ' + subject.name, ...proposal.sections.map(([heading, content]) => '## ' + heading + '\n\n' + content)];
  const entries = [
    ['MISSION.md', mission.join('\n\n') + '\n'],
    ['subject.yaml', JSON.stringify({ ...subject, goal: proposal.goal }, null, 2)],
    ['progress.yaml', JSON.stringify({ updated_at: new Date().toISOString(), nodes: {}, project: { current: '' } })],
    ['curriculum.yaml', JSON.stringify(proposal.value, null, 2)],
  ];
  const rollback = [];
  try {
    for (const [name, text] of entries) {
      const dest = file(name);
      const prior = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null;
      writeAtomicFile(dest, text);
      rollback.push(() => prior === null ? fs.unlinkSync(dest) : writeAtomicFile(dest, prior));
    }
  } catch (error) {
    for (const restore of rollback.reverse()) restore();
    throw error;
  }
  delete row.planning;
  delete row.proposal;
}
