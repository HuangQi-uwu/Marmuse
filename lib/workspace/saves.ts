import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { workspaceConfig } from './configuration.ts';
import { checkLibraryProtocol } from './library-protocol.ts';
import { switchDirectory } from './directory-transfer.ts';
import { writeAtomicFile } from './atomic-file.ts';
import { readYaml } from './library-files.ts';
import { learning, vault, stat, reject, directory, readText, scan, courses, summarize, current, identity, slotInfo } from './save-catalog.ts';
export { listSaves } from './save-catalog.ts';
import { buildPortableUsageLedger, mergeUsageHistory } from './usage-ledger.ts';

function copyTree(source: string, target: string, snapshot: boolean) {
  return scan(source, {
    directory: rel => fs.mkdirSync(path.join(target, rel)),
    file: (file, rel) => fs.copyFileSync(file, path.join(target, rel), fs.constants.COPYFILE_EXCL),
  }, snapshot);
}

// 独立保存用量，课程跨档消失后再次恢复时仍能找回历史。
function copyUsage(source: string, target: string, restore: boolean) {
  const store = path.join(vault(source), 'usage');
  if (restore) directory(store);
  function key(course: { slug: string; dir: string }) {
    let created;
    try { created = readYaml(path.join(course.dir, 'subject.yaml')).created_at; }
    catch { created = null; }
    return createHash('sha256').update(JSON.stringify([course.slug, created])).digest('hex');
  }
  const live = new Map<string, string>();
  const prior = (id: string) => {
    const file = path.join(store, id + '.json');
    return restore && stat(file) ? readText(file) : null;
  };
  for (const course of courses(source)) {
    const id = key(course);
    const ledger = buildPortableUsageLedger(course.dir);
    if (!ledger) continue;
    const merged = restore ? mergeUsageHistory(prior(id), ledger) : ledger;
    if (!merged) continue;
    live.set(id, merged);
    if (restore) writeAtomicFile(path.join(store, id + '.json'), merged);
  }
  for (const course of courses(target)) {
    const id = key(course);
    const ledger = live.get(id) ?? prior(id);
    if (!ledger) continue;
    const merged = restore ? mergeUsageHistory(buildPortableUsageLedger(course.dir), ledger) : ledger;
    if (merged) writeAtomicFile(path.join(course.dir, '.stage', 'usage-ledger.json'), merged);
  }
}

export async function writeSave(root: string, body: Record<string, unknown>) {
  const index = body.index;
  if (index !== 1 && index !== 2 && index !== 3) reject('请选择存档位 1 至 3。');
  const restore = body.action === 'saves-restore';
  const base = vault(root);
  let id = identity(root);
  const before = current(root);
  const slot = path.join(base, 'slot-' + index);
  const info = slotInfo(root, index, id);
  if (before.busy) reject('课程正在写入或等待发布，请稍后再试。');
  if (before.digest !== body.current || info.token !== body.token) reject('书库或存档已改变，请刷新后重新确认。');
  if (info.locked) reject(info.error);
  if (restore) {
    if (!('digest' in info) || body.confirm !== true) reject(info.error || '请选择有效存档并确认回档。');
  } else if (!before.stats || body.action !== 'saves-save' || (info.token !== 'empty' && body.confirm !== true)) {
    reject('请检查当前书库并确认保存。');
  }
  if (!id) {
    fs.mkdirSync(base, { recursive: true });
    id = randomUUID();
    fs.writeFileSync(path.join(base, 'id'), id, { flag: 'wx' });
  }
  const temp = fs.mkdtempSync(path.join(base, '.writing-'));
  const next = path.join(temp, 'next');
  let committed = false;
  let warning = '';
  try {
    fs.mkdirSync(next);
    const disk = fs.statfsSync(base);
    if (disk.bavail * disk.bsize < (restore ? info.bytes : before.bytes)) {
      reject('书库所在磁盘空间不足，请释放空间后重试。');
    }
    const copied = copyTree(learning(restore ? slot : root), learning(next), !restore);
    if (scan(learning(next)).digest !== copied.digest) reject('复制校验失败，请刷新后重试。');
    if (restore) {
      if (!('digest' in info) || copied.digest !== info.digest) reject('存档已更改。');
      const saved = checkLibraryProtocol(next);
      const meta = path.join(learning(root), 'library.json');
      if (stat(meta)?.isFile()) {
        const live = checkLibraryProtocol(root);
        fs.writeFileSync(path.join(learning(next), 'library.json'), JSON.stringify({ ...saved, ...live }, null, 2) + '\n');
      }
    }
    copyUsage(root, next, restore);
    summarize(next);
    const tree = scan(learning(next));
    if (!restore) {
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 40) : '存档 ' + index;
      fs.writeFileSync(path.join(next, 'manifest.json'), JSON.stringify({
        format: 1, id, index, name, time: new Date().toISOString(), digest: tree.digest,
      }));
    }
    const commit = () => {
      if (identity(root) !== id || (directory(slot) ? scan(slot).digest : 'empty') !== info.token
        || (directory(learning(root)) ? scan(learning(root)).digest : 'missing') !== before.digest) {
        reject('操作期间文件已改变，请刷新后重试。');
      }
      const target = restore ? root : slot;
      const destination = restore ? learning(root) : slot;
      const backup = directory(destination) ? path.join(temp, 'previous') : null;
      switchDirectory(restore ? learning(next) : next, destination, backup, () => {
        if (scan(learning(target)).digest !== tree.digest) reject('写入校验失败。');
        summarize(target);
      });
      committed = true;
    };
    const login = workspaceConfig().login;
    if (restore && login) await login.replaceTree(root, next, commit);
    else commit();
  } finally {
    if (committed || !stat(path.join(temp, 'previous'))) {
      try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 }); }
      catch { warning = '请检查未清理的临时目录：' + temp; }
    }
  }
  return { ok: true, warning };
}
