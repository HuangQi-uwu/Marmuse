import fs from 'node:fs';
import path from 'node:path';

/** 核心数据仅允许文件确实缺失，其他错误必须让调用方停止处理。 */
export function readOptionalText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error('无法读取 ' + path.basename(file) + '，请检查文件权限或占用情况。', { cause: error });
  }
}

export function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/** 允许缺省的内容读取。缺失或读取失败均返回 null。 */
export function readTextIfPresent(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}
