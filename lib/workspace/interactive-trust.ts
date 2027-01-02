import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeAtomicFile } from './atomic-file.ts';

// 双端共用当前系统用户的记录。重导入会创建新目录，即便路径和正文相同也不继承许可。
export function interactiveGrant(dir: string, node: string, version: string) {
  const stat = fs.statSync(dir, { bigint: true });
  const key = createHash('sha256').update(JSON.stringify([
    fs.realpathSync.native(dir), String(stat.dev), String(stat.ino), String(stat.birthtimeNs), node, version,
  ])).digest('hex');
  const file = path.join(os.homedir(), '.marmuse', 'interactive', key);
  return {
    key,
    allowed() {
      try { return fs.readFileSync(file, 'utf8') === version; }
      catch { return false; }
    },
    allow() { writeAtomicFile(file, version, 0o600); },
  };
}

// 仅在正式发布后登记已验收的版本。记录不可写时保留课件，按未知来源处理。
export function trustPublished(dir: string, node: string, version: string) {
  try { interactiveGrant(dir, node, version).allow(); }
  catch { console.warn('栖白未能保存本机交互授权。'); }
}
