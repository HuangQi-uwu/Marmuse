import { RevisionError } from './revision-error.ts';
import fs from 'node:fs';
import path from 'node:path';
import { writeAtomicFile } from './atomic-file.ts';
import type { Records } from '../core/revision-impact.ts';
import { parseYaml } from '../core/yaml.ts';
import { toTier, isTier, checkProgressRows } from '../core/rules.ts';
import { formatProgressYaml } from './progress-format.ts';
import { lessonRecord } from './lesson-record.ts';

function progress(dir: string) {
  const file = path.join(dir, 'progress.yaml');
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new RevisionError(400, 'path-invalid', '学习进度路径无效。');
  const doc: any = stat ? parseYaml(fs.readFileSync(file, 'utf8'), { file }) : {};
  try { checkProgressRows(doc); }
  catch (error) { throw new RevisionError(409, 'record-corrupt', String(error)); }
  return { doc, file };
}
export function readTier(dir: string, node: string, fallback?: string) {
  const { doc } = progress(dir);
  if (fallback !== undefined && !isTier(fallback)) throw new RevisionError(409, 'record-corrupt', '修订初始状态无效。');
  return toTier(doc.nodes?.[node]?.status ?? fallback ?? '未开始');
}
// 日志只记录本节点状态。即使中断后其他课已有新进度，恢复时也不会覆盖整科。
export function writeTier(dir: string, node: string, tier: string) {
  if (!isTier(tier)) throw new RevisionError(409, 'record-corrupt', '学习状态无效。');
  const { doc, file } = progress(dir);
  doc.nodes ??= {};
  const old = doc.nodes[node];
  if (old !== undefined && (!old || typeof old !== 'object' || Array.isArray(old))) throw new RevisionError(409, 'record-corrupt', '原进度格式无效。');
  doc.nodes[node] = { ...old, status: tier };
  doc.project ??= { current: '' };
  doc.updated_at = new Date().toISOString();
  const raw = formatProgressYaml(doc);
  parseYaml(raw, { file });
  writeAtomicFile(file, raw);
}
export function recordSnapshot(dir: string, job: { stem: string; node: string; position?: string; initialTier?: string }): Records {
  const read = (kind: 'attempts' | 'annotations') => {
    const file = lessonRecord(dir, kind, job.stem);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  };
  const data = { attempts: read('attempts'), annotations: read('annotations'),
    tier: readTier(dir, job.node, job.initialTier), position: job.position || '' };
  checkRecords(data, job.node);
  return data;
}
export function checkRecords(data: Records, node: string) {
  if (!data || !isTier(data.tier) || typeof data.position !== 'string') throw new RevisionError(409, 'record-corrupt', '版本记录不完整。');
  if (data.annotations !== null) {
    const a = JSON.parse(data.annotations);
    if (a.node !== node || !Array.isArray(a.items)) throw new RevisionError(409, 'record-corrupt', '标注文件异常，已保留现场。');
  }
  if (data.attempts !== null) {
    const a = JSON.parse(data.attempts);
    if (!a.题 || typeof a.题 !== 'object' || Array.isArray(a.题) || (a.节点 && a.节点 !== node)
      || (a.草稿 !== undefined && (!a.草稿 || typeof a.草稿 !== 'object' || Array.isArray(a.草稿)))) {
      throw new RevisionError(409, 'record-corrupt', '作答文件异常，已保留现场。');
    }
  }
}
