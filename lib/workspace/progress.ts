import { updateProgressDocument } from '../core/progress-update.ts';
import { isPlainObject } from '../core/schema.ts';
import { lessonDirectory, supplementMeta } from './supplements.ts';
/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · Host 数据层 —— 阅读端手动调整节点三档学习状态

   写入 `<workspace>/.learning/subjects/<subject>/progress.yaml`，仅更新指定节点的
   `status`（`未开始` / `学习中` / `已学完`）与顶层 `updated_at`，完整保留其它节点、
   该节点已有 `notes`、`project` 以及 schema 允许的全部未识别扩展字段。
   ───────────────────────────────────────────────────────────────────────── */

import fs from 'node:fs';
import path from 'node:path';

import { errorBody } from '../core/envelope.ts';
import type { RouteErrorEnvelope } from '../core/envelope.ts';
import { isTier, checkProgressRows, checkNodeStatus } from '../core/rules.ts';
import type { Tier } from '../core/rules.ts';
import { parseYaml } from '../core/yaml.ts';
import { courseDirectory } from './course-settings.ts';
import { writeAtomicFile } from './atomic-file.ts';

export function emptyProgress() {
  return { updated_at: new Date().toISOString(), nodes: {}, project: { current: '' } };
}

export interface ProgressWriteSuccess {
  ok: true;
  subject: string;
  node: string;
  tier: Tier;
  updatedAt: string;
}

export interface ProgressWriteRefusal extends RouteErrorEnvelope {
  status: number;
}

export type ProgressWriteResult = ProgressWriteSuccess | ProgressWriteRefusal;

function refusal(status: number, code: string, message: string): ProgressWriteRefusal {
  return { status, ...errorBody(code, message) };
}

function isUsableNodeId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed !== '' && trimmed === value && trimmed.length <= 128
    && !/[\s/\\\u0000-\u001f]/.test(trimmed) && !trimmed.includes('..');
}

function curriculumHasNode(subjectDir: string, nodeId: string): boolean {
  const file = path.join(subjectDir, 'curriculum.yaml');
  const entry = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!entry || !entry.isFile()) return false;
  const parsed = parseYaml(fs.readFileSync(file, 'utf8'), { file });
  if (!isPlainObject(parsed) || !Array.isArray(parsed.nodes)) return false;
  if (Object.hasOwn(parsed, 'mode')) throw new Error('curriculum.yaml 顶层 mode 已退役，请核对原件。');
  parsed.nodes.forEach((item, i) => checkNodeStatus(item, 'curriculum.yaml 节点 ' + (item?.id ?? i + 1)));
  return parsed.nodes.some((item) => isPlainObject(item) && item.id === nodeId);
}

import { formatProgressYaml, isLegacyProgress } from './progress-format.ts';
import { revisionRead } from './revisions.ts';

export function writeProgressStatus(input: {
  workspace: string;
  subject: unknown;
  node: unknown;
  status: unknown;
  recordEpoch?: unknown;
}): ProgressWriteResult {
  if (typeof input.workspace !== 'string' || input.workspace.trim() === '') {
    return refusal(500, 'no-workspace', '没有配置学习工作区，无法更新学习状态');
  }
  const root = courseDirectory(input.workspace, input.subject);
  const subjectDir = lessonDirectory(root, input.node);
  if (!subjectDir) {
    return refusal(400, 'subject-invalid', '科目名不合法或不存在，无法更新学习状态');
  }
  const subject = input.subject as string;

  if (!isUsableNodeId(input.node)) {
    return refusal(400, 'node-invalid', '节点 id 不合法，无法更新学习状态');
  }
  const node = input.node;

  if (!isTier(input.status)) {
    return refusal(400, 'body-invalid', '学习状态只支持：未开始、学习中、已学完');
  }
  const tier: Tier = input.status;
  const revision = /^[a-z0-9]+([.-][a-z0-9]+)*$/.test(node) ? revisionRead(subjectDir, node) : null;
  if (revision?.phase === 'copying' || (revision?.epoch || '') !== (input.recordEpoch ?? '')) {
    return refusal(409, 'version-conflict', '课件版本已变化，请刷新后再调整进度。');
  }

  try {
    if (subjectDir === root ? !curriculumHasNode(subjectDir, node) : supplementMeta(subjectDir).id !== node) {
      return refusal(404, 'not-found', `科目「${subject}」的大纲里找不到节点「${node}」`);
    }
  } catch (error) {
    return refusal(400, 'file-shape-unknown', `读不了课程大纲：${error instanceof Error ? error.message : String(error)}`);
  }

  const file = path.join(subjectDir, 'progress.yaml');
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) {
    return refusal(400, 'file-shape-unknown', 'progress.yaml 必须是普通文件，拒绝写入');
  }

  let parsed: Record<string, unknown> = {};
  if (stat) {
    try {
      const raw = parseYaml(fs.readFileSync(file, 'utf8'), { file });
      if (!isPlainObject(raw)) {
        return refusal(400, 'file-shape-unknown', 'progress.yaml 顶层不是映射对象，拒绝覆盖');
      }
      checkProgressRows(raw);
      parsed = raw;
    } catch (error) {
      return refusal(400, 'file-shape-unknown', `progress.yaml 解析失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (parsed.project !== undefined && !isPlainObject(parsed.project)) {
    return refusal(400, 'file-shape-unknown', 'progress.yaml 的 project 必须是映射对象，拒绝覆盖');
  }

  const defaults = emptyProgress();
  const updatedAt = defaults.updated_at;
  const nextDoc = updateProgressDocument(parsed, node, tier, updatedAt, defaults.project.current);

  let yaml: string;
  try {
    yaml = formatProgressYaml(nextDoc);
    const verified = parseYaml(yaml, { file });
    if (!isPlainObject(verified)) throw new Error('序列化结果无法解析回映射对象');
  } catch (error) {
    return refusal(500, 'write-verification-failed', `序列化 progress.yaml 校验失败：${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    if (isLegacyProgress(parsed)) {
      const backup = file + '.legacy.bak';
      const prior = fs.lstatSync(backup, { throwIfNoEntry: false });
      if (!prior) fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
      else if (!prior.isFile() || !fs.readFileSync(backup).equals(fs.readFileSync(file))) {
        return refusal(409, 'version-conflict', '旧进度已有不同的备份，请先核对原件。');
      }
    }
    writeAtomicFile(file, yaml);
  } catch {
    return refusal(500, 'write-failed', '进度备份或保存未完成，请核对原文件及备份后重试。');
  }

  return { ok: true, subject, node, tier, updatedAt };
}
