import fs from 'node:fs';
import path from 'node:path';
import { readTarGz } from '../../release/tarball.mjs';

/** 解包测试生成的 npm 归档，返回写入的普通文件路径。 */
export function extractTarGz(archive, destination) {
  const files = [];
  for (const [name, data] of readTarGz(archive)) {
    const target = path.join(destination, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    files.push(target);
  }
  return files;
}
