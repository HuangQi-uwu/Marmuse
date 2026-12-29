import fs from 'node:fs';
import path from 'node:path';
import { isWithinReal, realPathOf } from './paths.ts';

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

function text(value: unknown): string { return typeof value === 'string' ? value.trim() : ''; }

function safeName(value: unknown): string {
  const name = path.basename(text(value)).replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_').trim();
  return name.slice(0, 120) || 'attachment';
}

export interface Attachment { name: string; bytes: Buffer }

export function parseAttachments(raw: unknown): Attachment[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_ATTACHMENTS) throw new Error(`附件最多 ${MAX_ATTACHMENTS} 个。`);
  let total = 0;
  const files: Attachment[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('附件格式无效。');
    const row = entry as Record<string, unknown>;
    const encoded = text(row.data);
    if (!encoded || encoded.length > Math.ceil(MAX_ATTACHMENT_BYTES * 4 / 3) + 256) throw new Error('附件过大或内容为空。');
    const bytes = Buffer.from(encoded, 'base64');
    if (!bytes.length || bytes.length > MAX_ATTACHMENT_BYTES || bytes.toString('base64') !== encoded.replace(/\s/g, '')) throw new Error('附件编码无效或超过大小限制。');
    total += bytes.length;
    if (total > MAX_TOTAL_BYTES) throw new Error(`附件总大小不能超过 ${MAX_TOTAL_BYTES / 1024 / 1024} MB。`);
    files.push({ name: safeName(row.name), bytes });
  }
  return files;
}

// 只删除本轮成功独占创建的文件。保留修复原件备份和未知来源的文件。
export function writeAttachments(workspace: string, id: string, files: Attachment[]) {
  const root = realPathOf(workspace);
  const dir = path.join(workspace, '.stage', 'repair-' + id, 'attachments');
  const written: string[] = [];
  const rows: string[] = [];
  const cleanup = () => {
    if (!written.length || !isWithinReal(root, dir)) return;
    for (const file of written) {
      try { fs.unlinkSync(file); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('栖白问题修复附件仍被占用，请稍后核对。');
      }
    }
    try { fs.rmdirSync(dir); } catch { /* 保留非空目录 */ }
  };
  if (!files.length) return { rows, cleanup };
  if (!isWithinReal(root, dir)) throw new Error('修复附件目录不可用。');
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.mkdirSync(dir);
  try {
    for (const { name, bytes } of files) {
      const file = path.join(dir, String(rows.length + 1).padStart(2, '0') + '-' + name);
      const fd = fs.openSync(file, 'wx');
      written.push(file);
      try { fs.writeFileSync(fd, bytes); }
      finally { fs.closeSync(fd); }
      rows.push(name + '：' + file);
    }
  } catch (error) {
    cleanup();
    throw error;
  }
  return { rows, cleanup };
}
