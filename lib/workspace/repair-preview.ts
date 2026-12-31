import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseYaml } from '../core/yaml.ts';
import { validateSubject } from '../core/validate-subject.ts';
import { validateCurriculum } from '../core/validate-curriculum.ts';
import { courseDirectory } from './course-settings.ts';
import { revisionFile } from './revisions.ts';
import { isSubjectBusy } from './course-busy.ts';
import { writeAtomicFile } from './atomic-file.ts';
import { messageOf } from '../core/error-message.ts';

const checks = new Map<string, typeof validateSubject>([['subject.yaml', validateSubject], ['curriculum.yaml', validateCurriculum]]);
const digest = (text: string) => createHash('sha256').update(text).digest('hex');

export type RepairTarget = { subject: string; file: string };
interface RepairPatch extends RepairTarget { id: string; before: string; after: string; version: string }
export interface RepairRow { id: string; workspace: string; target: RepairTarget; patch?: RepairPatch }

export function inspectRepair(row: Pick<RepairRow, 'workspace' | 'target'>) {
  const { subject, file } = row.target;
  const dir = courseDirectory(row.workspace, subject);
  if (!dir || !checks.has(file)) throw new Error('请选择当前书库中的科目档案或大纲。');
  const target = revisionFile(dir, file);
  if (fs.statSync(target).size > 256 * 1024) throw new Error('文件超过 256 KB，请分段排查。');
  const text = fs.readFileSync(target, 'utf8');
  const schema = JSON.parse(fs.readFileSync(new URL('../../schemas/' + file.replace('.yaml', '.schema.json'), import.meta.url), 'utf8'));
  function validate(source: string) {
    const value = parseYaml(source, { file });
    const report = checks.get(file)!({ file, value, text: source, schema, expectedSlug: subject });
    if (report.blocking) throw new Error(report.problems.filter(p => p.blocking).map(p => p.message).join('；').slice(0, 800));
    return value as { nodes?: { id: string }[] };
  }
  let issue = '';
  try { validate(text); } catch (error) { issue = messageOf(error); }
  return { dir, target, text, issue, validate, version: digest(text) };
}

function replace(source: ReturnType<typeof inspectRepair>, patch: RepairPatch) {
  const { before, after, version } = patch;
  if (source.version !== version) throw new Error('原件已变化，请重新排查。');
  if (!source.issue || typeof before !== 'string' || !before.trim() || typeof after !== 'string'
      || before === after || before.length > 4096 || after.length > 4096
      || source.text.indexOf(before) < 0 || source.text.indexOf(before) !== source.text.lastIndexOf(before)) {
    throw new Error('未得到可唯一定位的最小修改。');
  }
  const updated = source.text.replace(before, () => after);
  const value = source.validate(updated);
  // 修复格式不能删课或改写节点身份。
  if (Array.isArray(value.nodes)) {
    let prior;
    try { prior = parseYaml(source.text) as typeof value; } catch { /* 语法错误时检查原始节点编号 */ }
    const ids = prior?.nodes?.map?.(node => node?.id)
      ?? [...source.text.matchAll(/(?:^|\s|-|,|\{)["']?id["']?\s*:\s*["']?([\w.-]+)/gm)].map(m => m[1]);
    if (!ids.length || JSON.stringify(ids) !== JSON.stringify(value.nodes.map(node => node.id))) {
      throw new Error('节点编号或顺序变化，不能应用。');
    }
  }
  return updated;
}

// 会话恢复后也能核对用户看到的目标、原件版本和替换内容。
function previewId(row: RepairRow, patch: Pick<RepairPatch, 'version' | 'before' | 'after'>) {
  return digest(JSON.stringify([row.id, row.target.subject, row.target.file, patch.version, patch.before, patch.after]));
}

export function previewRepair(row: RepairRow, source: ReturnType<typeof inspectRepair>,
  change: { before: string; after: string }, version = source.version) {
  const content = { version, before: change.before, after: change.after };
  const patch = { ...row.target, ...content, id: previewId(row, content) };
  replace(source, patch);
  row.patch = patch;
  return patch;
}

export function applyRepair(row: RepairRow, id: string) {
  if (!row.patch || row.patch.id !== id || previewId(row, row.patch) !== id) throw new Error('修复预览已失效。');
  const source = inspectRepair(row);
  if (isSubjectBusy(source.dir)) throw new Error('请等待课程制作和修订结束。');
  const updated = replace(source, row.patch);
  const backup = revisionFile(row.workspace, path.join('.stage', 'repair-' + row.id, 'backup',
    row.patch.id, '.learning', 'subjects', row.target.subject, row.target.file));
  writeAtomicFile(backup, source.text, 0o600);
  writeAtomicFile(source.target, updated);
  try {
    const saved = fs.readFileSync(source.target, 'utf8');
    if (saved !== updated) throw new Error('文件校验不一致。');
    source.validate(saved);
  } catch (error) {
    writeAtomicFile(source.target, source.text);
    throw error;
  }
  delete row.patch;
  return '已修复并复验 ' + row.target.file + '。原件备份在 ' + backup;
}
