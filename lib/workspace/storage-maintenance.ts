import fs from 'node:fs';
import path from 'node:path';
import { isWithinReal, realPathOf } from './paths.ts';
import { removeTreeSync } from './fs-remove.mjs';

export function trashRootOf(workspace: string): string {
  return path.resolve(workspace, '.learning', '.trash');
}

/** 仅在明确的维护操作后重试已经确认删除的课程。不碰可能需要恢复的导入备份。 */
export function sweepTrash(workspace: string) {
  const root = trashRootOf(workspace);
  const result = { removed: 0, pending: 0 };
  try {
    if (!fs.lstatSync(root, { throwIfNoEntry: false })?.isDirectory()
      || !isWithinReal(realPathOf(workspace), root)) return result;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(entry.name)) continue;
      const full = path.join(root, entry.name);
      try {
        removeTreeSync(full);
        if (fs.lstatSync(full, { throwIfNoEntry: false })) result.pending++;
        else result.removed++;
      } catch { result.pending++; }
    }
    if (fs.readdirSync(root).length === 0) fs.rmdirSync(root);
  } catch { result.pending++; }
  if (result.pending) console.warn('Marmuse：回收区仍有文件待清理', result);
  return result;
}
