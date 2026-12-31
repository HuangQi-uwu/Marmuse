import fs from 'node:fs';
import path from 'node:path';
import { writeAtomicFile } from './atomic-file.ts';
import { RevisionError } from './revision-error.ts';

export const DEFAULT_LIBRARY_NAME = '栖白书库';
// 缺字段的历史书库沿用第一版。软件版本不参与兼容判断。
export const protocols = { libraryProtocol: 1, lockProtocol: 1 } as const;
const file = (workspace: string) => path.join(workspace, '.learning', 'library.json');

export function libraryMetadata(workspace: string): Record<string, unknown> {
  try {
    const raw = JSON.parse(fs.readFileSync(file(workspace), 'utf8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    if (!(error instanceof SyntaxError)) throw error;
  }
  throw new RevisionError(409, 'workspace-protocol', '书库信息损坏，请检查 .learning/library.json。');
}

export function checkLibraryProtocol(workspace: string) {
  const meta = libraryMetadata(workspace);
  for (const key of ['libraryProtocol', 'lockProtocol'] as const) {
    const version = meta[key] === undefined ? 1 : meta[key];
    const label = key === 'libraryProtocol' ? '书库' : '书库锁';
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
      throw new RevisionError(409, 'workspace-protocol', label + '协议无效，请检查 .learning/library.json。');
    }
    if (version !== protocols[key]) throw new RevisionError(409, 'workspace-protocol',
      label + '协议为 ' + version + '，本端支持 ' + protocols[key] + '。请升级本端插件后再进入。');
  }
  return meta;
}

export function updateLibraryMetadata(workspace: string, fields: Record<string, unknown>) {
  const prior = checkLibraryProtocol(workspace);
  const next = { version: 1, name: DEFAULT_LIBRARY_NAME, ...prior, ...fields };
  writeAtomicFile(file(workspace), JSON.stringify(next, null, 2) + '\n');
}

// 仅在持锁且切换成功后补齐。只读书库仍按第一版使用，下次进入再试。
export function completeLibraryProtocol(workspace: string, metadata: Record<string, unknown>) {
  if (metadata.libraryProtocol !== undefined && metadata.lockProtocol !== undefined) return;
  try {
    updateLibraryMetadata(workspace, protocols);
  } catch {
    console.warn('栖白：未能保存书库协议编号，下次进入时重试。');
  }
}
