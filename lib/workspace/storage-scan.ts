/** 只读分类和清理计划。执行阶段必须重新分类。 */
import fs from 'node:fs';
import path from 'node:path';
import { localImageReferences } from '../core/image-references.ts';
import { revisionRead } from './revisions.ts';
import { localDate } from './local-date.ts';
import { listReference } from './reference.ts';
import type { StorageFileItem, StorageBreakdown, CleanTarget } from './storage-types.ts';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif']);

export function fmtDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return localDate(new Date(ms));
}

/** 判断 `.stage/` 下某子项是否属于不可清理的活跃状态或核心绑定文件。 */
function isProtectedStageTop(topName: string, dir: string, busy: boolean): boolean {
  if (topName === 'generation.json' || topName === 'usage-ledger.json') return true;
  if (/^(?:[a-z][a-z0-9-]*-)?marmuse-coach-/.test(topName) && topName.endsWith('session.json')) return true;
  if (busy) return true;
  // 失败批次仍可以修复或复验。没有当前申请的已归档批次可以释放。
  const stage = path.join(dir, '.stage', topName);
  try {
    if (!fs.lstatSync(stage).isDirectory()) return false;
    for (const name of ['request.json', 'task.json']) {
      const file = path.join(stage, name);
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      if (!stat) continue;
      if (!stat.isFile()) return true;
      const record = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!['complete', 'cancelled', 'published'].includes(record?.phase)) return true;
    }
  } catch { return true; }
  return false;
}

export const INCOMPLETE_SCAN = '无法完整读取课件、资料或修订，已暂停清理配图';
const imageKey = (rel: string) => process.platform === 'win32' ? rel.toLowerCase() : rel;

function collectReferencedImages(subjectDir: string, entries: RawWalkEntry[]): Map<string, string> | null {
  const refs = new Map<string, string>();
  try {
    for (const { rel } of entries) {
      if (!/^(?:lessons|supplements|reference|\.revisions)\//.test(rel)) continue;
      // 修订快照中的相对路径以发布后的 lessons/ 为基准。
      const revision = /^(.*\/)?\.revisions\//.exec(rel);
      const source = revision ? (revision[1] || '') + 'lessons/snapshot.md' : rel;
      const label = revision ? '修订快照引用' : rel.startsWith('reference/') ? '参考资料引用'
        : rel.startsWith('supplements/') ? '补充课引用' : '第 ' + Number(rel.slice(8, 12)) + ' 课引用';
      const record = (body: string) => {
        for (const asset of localImageReferences(body, source)) {
          const key = imageKey(asset);
          if (!refs.has(key)) refs.set(key, label);
        }
      };
      if (/\.(md|markdown|html?)$/i.test(rel)) record(fs.readFileSync(path.join(subjectDir, rel), 'utf8'));
      if (revision && rel.endsWith('/publish.json')) {
        const plan = JSON.parse(fs.readFileSync(path.join(subjectDir, rel), 'utf8'));
        for (const snapshot of [plan.before, plan.after]) if (snapshot?.markdown) record(snapshot.markdown);
      }
    }
    return refs;
  } catch {
    return null;
  }
}

interface RawWalkEntry {
  rel: string;
  size: number;
  mtimeMs: number;
}

/** 严格不跟随符号链接地遍历目录，返回所有普通文件。 */
export function walkRegularFiles(rootDir: string, incomplete: () => void = () => {}): RawWalkEntry[] {
  const out: RawWalkEntry[] = [];
  const visit = (current: string, prefix: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      incomplete();
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) { incomplete(); continue; }
      const full = path.join(current, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        visit(full, rel);
      } else if (entry.isFile()) {
        try {
          const stat = fs.lstatSync(full);
          if (stat.isFile()) out.push({ rel, size: stat.size, mtimeMs: stat.mtimeMs });
        } catch {
          incomplete();
        }
      }
    }
  };
  visit(rootDir, '');
  return out;
}

export function classifyCourseFiles(subjectDir: string, busy: boolean): {
  files: StorageFileItem[];
  breakdown: StorageBreakdown;
  refCount: number;
  bucketStats: Record<CleanTarget, { bytes: number; count: number }>;
} {
  let complete = true;
  const raw = walkRegularFiles(subjectDir, () => { complete = false; });
  const protectedStages = new Map<string, boolean>();
  const protectedRevisions = new Map<string, boolean>();
  function revisionLocked(node: string) {
    if (busy || !node) return true;
    if (!protectedRevisions.has(node)) {
      try {
        const job = revisionRead(subjectDir, node);
        protectedRevisions.set(node, !!job && !['complete', 'cancelled'].includes(job.phase));
      } catch { protectedRevisions.set(node, true); }
    }
    return protectedRevisions.get(node) ?? true;
  }
  const refList = listReference({ subjectDir }).entries;
  const refByPath = new Map(refList.map((entry) => [entry.path, entry]));
  const imageRefs = complete ? collectReferencedImages(subjectDir, raw) : null;

  const files: StorageFileItem[] = [];
  const breakdown: StorageBreakdown = { ref: 0, lesson: 0, record: 0, cache: 0, total: 0, cleanable: 0 };
  const bucketStats: Record<CleanTarget, { bytes: number; count: number }> = {
    'completed-stages': { bytes: 0, count: 0 },
    revisions: { bytes: 0, count: 0 },
    'unused-images': { bytes: 0, count: 0 },
    sources: { bytes: 0, count: 0 },
    retired: { bytes: 0, count: 0 },
  };
  let refCount = 0;

  for (const item of raw) {
    const { rel, size, mtimeMs } = item;
    const mtime = fmtDate(mtimeMs);
    const segs = rel.split('/');
    const top = segs[0];
    const base = segs[segs.length - 1];
    breakdown.total += size;

    // 1. 参考资料与抓取来源
    if (top === 'reference') {
      if (base === '.learner-manifest.json') {
        breakdown.record += size;
        continue;
      }
      const inRef = segs.slice(1).join('/');
      const entry = refByPath.get(inRef);
      const isLearner = entry?.source === 'learner';
      if (isLearner) refCount += 1;
      breakdown.ref += size;
      files.push({
        path: rel,
        name: entry?.name || base,
        group: 'ref',
        size,
        mtime,
        deletable: isLearner && !busy,
        source: isLearner ? 'learner' : 'agent',
        ...(entry?.note ? { note: entry.note } : {}),
      });
      continue;
    }
    if (top === 'sources') {
      breakdown.ref += size;
      const deletable = !busy;
      if (deletable) {
        breakdown.cleanable += size;
        bucketStats.sources.bytes += size;
        bucketStats.sources.count += 1;
      }
      files.push({
        path: rel,
        name: base,
        group: 'ref',
        size,
        mtime,
        deletable,
        source: 'source',
        note: '建课或资料收集阶段抓取的原始背景文档，清理不影响已发布课件',
        cleanTarget: 'sources',
      });
      continue;
    }

    // 2. 配图与素材
    if (top === 'assets') {
      breakdown.lesson += size;
      const isCustomCover = segs.length === 2 && /^cover-custom\.(?:png|jpg|webp)$/i.test(base);
      const isPoolImg = segs[1] === 'img' && segs[2] === 'pool' && segs.length >= 4 && base !== 'pool.md'
        && IMAGE_EXTS.has(path.extname(base).toLowerCase());
      const refBy = isCustomCover ? '自定义封面' : isPoolImg ? (imageRefs ? imageRefs.get(imageKey(rel)) : INCOMPLETE_SCAN) : undefined;
      const unused = isPoolImg && !refBy;
      const deletable = unused && !busy;
      if (deletable) {
        breakdown.cleanable += size;
        bucketStats['unused-images'].bytes += size;
        bucketStats['unused-images'].count += 1;
      }
      files.push({
        path: rel,
        name: base,
        group: 'assets',
        size,
        mtime,
        deletable,
        ...(refBy ? { refBy } : unused ? { refBy: '未引用', unused: true, cleanTarget: 'unused-images' } : {}),
      });
      continue;
    }

    // 3. 历史退役产物
    const isRetired = (top === 'lessons' && base.endsWith('.html'))
      || rel === 'index.html'
      || top === 'assessments'
      || top === 'sessions';
    if (isRetired) {
      breakdown.cache += size;
      const deletable = !busy;
      if (deletable) {
        breakdown.cleanable += size;
        bucketStats.retired.bytes += size;
        bucketStats.retired.count += 1;
      }
      files.push({
        path: rel,
        name: rel,
        group: 'cache',
        size,
        mtime,
        deletable,
        note: '旧版只读历史产物，可安全清理',
        cleanTarget: 'retired',
      });
      continue;
    }

    // 4. 课件与补充课
    if (top === 'lessons' || top === 'supplements') {
      breakdown.lesson += size;
      files.push({
        path: rel,
        name: top === 'supplements' ? `补课 / ${base}` : base,
        group: 'lessons',
        size,
        mtime,
        deletable: false,
      });
      continue;
    }

    // 5. 暂存与修订历史
    if (top === '.stage') {
      breakdown.cache += size;
      const child = segs[1] || '';
      if (!protectedStages.has(child)) protectedStages.set(child, isProtectedStageTop(child, subjectDir, busy));
      const locked = protectedStages.get(child) ?? true;
      const deletable = !locked;
      if (deletable) {
        breakdown.cleanable += size;
        bucketStats['completed-stages'].bytes += size;
        bucketStats['completed-stages'].count += 1;
      }
      files.push({
        path: rel,
        name: segs.length > 2 ? `${child}/${base}` : child,
        group: 'cache',
        size,
        mtime,
        deletable,
        locked,
        note: locked ? '总控关联或活跃制作数据（受保护）' : '已完结的制课交接暂存，可安全释放',
        ...(deletable ? { cleanTarget: 'completed-stages' } : {}),
      });
      continue;
    }
    if (top === '.revisions') {
      breakdown.cache += size;
      const locked = revisionLocked(segs[1]);
      const deletable = !locked;
      if (deletable) {
        breakdown.cleanable += size;
        bucketStats.revisions.bytes += size;
        bucketStats.revisions.count += 1;
      }
      files.push({
        path: rel,
        name: rel.slice('.revisions/'.length),
        group: 'cache',
        size,
        mtime,
        deletable,
        locked,
        note: locked ? '修订进行中（锁定保护）' : '历史修订快照，清理不影响当前正文与批注',
        ...(deletable ? { cleanTarget: 'revisions' } : {}),
      });
      continue;
    }

    // 6. 其余均归入学习记录与课纲骨架（受保护）
    breakdown.record += size;
    files.push({
      path: rel,
      name: rel,
      group: 'records',
      size,
      mtime,
      deletable: false,
    });
  }

  return { files, breakdown, refCount, bucketStats };
}
