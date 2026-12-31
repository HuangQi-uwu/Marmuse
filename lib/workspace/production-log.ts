import path from 'node:path';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { writeAtomicFile } from './atomic-file.ts';

// 模型信息只保存在本端。共享账本仍只记批次和用量。
export function productionLog(home: string) {
  function file(workspace: string, subject: string) {
    const key = createHash('sha256').update(JSON.stringify([path.resolve(workspace), subject])).digest('hex');
    return path.join(home, 'marmuse-production', key + '.json');
  }
  function read(workspace: string, subject: string): Map<string, string[]> {
    const name = file(workspace, subject);
    try { return new Map(JSON.parse(fs.readFileSync(name, 'utf8'))); }
    catch { return new Map(); }
  }
  return {
    read,
    record(dir: string, id: string, models: string[]) {
      const workspace = path.resolve(dir, '../../..');
      const subject = path.basename(dir);
      const records = read(workspace, subject);
      records.set(id, models);
      writeAtomicFile(file(workspace, subject), JSON.stringify([...records]), 0o600);
    },
  };
}
