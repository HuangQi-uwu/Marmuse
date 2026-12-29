import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function writeAtomicFile(file: string, text: string | Uint8Array, mode?: number): void {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink() || (stat && !stat.isFile())) throw new Error('目标必须是普通文件');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), '.' + path.basename(file) + '.' + randomUUID() + '.tmp');
  const backup = path.join(path.dirname(file), '.' + path.basename(file) + '.' + randomUUID() + '.bak');
  let movedOld = false;
  let installed = false;
  try {
    fs.writeFileSync(temp, text, { encoding: 'utf8', flag: 'wx', flush: true, mode });
    if (stat && mode === undefined) fs.chmodSync(temp, stat.mode);
    try {
      fs.renameSync(temp, file);
      installed = true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!stat || !['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY', 'EEXIST'].includes(code || '')) throw error;
      fs.renameSync(file, backup);
      movedOld = true;
      try {
        fs.renameSync(temp, file);
        installed = true;
      } catch (second) {
        try {
          fs.renameSync(backup, file);
          movedOld = false;
        } catch (restore) {
          throw new AggregateError([second, restore], '写入失败且未能恢复原件，备份已保留在 ' + backup);
        }
        throw second;
      }
    }
  } finally {
    // Windows 上避免以递归删除处理单文件，清理异常不应掩盖实际写入或回滚结果。
    if (!installed) removeTemporary(temp);
    if (movedOld && installed) removeTemporary(backup);
  }
}

function removeTemporary(file: string) {
  try { fs.unlinkSync(file); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Marmuse：临时文件清理失败', error);
  }
}
