import { PROGRESS_TIERS, sendProgressStatus } from './progress-api.js';
import { useCallback, useEffect, useMemo, useState } from './runtime.js';

export function useProgress({ subjects, slug, nodeId, workspace, reload, readSeq }) {
  const [progressState, setProgressState] = useState(() => new Map());
  const rawSubject = subjects.find((s) => s.slug === slug) || null;
  const subject = useMemo(() => {
    if (!rawSubject) return null;
    let changed = false;
    const withProgress = (item) => {
      const override = progressState.get(rawSubject.slug + '/' + item.id);
      if (!override || override.workspace !== workspace || override.epoch !== item.record_epoch || !override.tier || override.tier === item.tier) return item;
      changed = true;
      return Object.assign({}, item, { tier: override.tier });
    };
    const nodes = rawSubject.nodes.map(withProgress);
    const supplements = rawSubject.supplements?.map(withProgress);
    if (!changed) return { ...rawSubject, workspace };
    const stats = { 未开始: 0, 学习中: 0, 已学完: 0 };
    for (const item of nodes) stats[item.tier] = (stats[item.tier] || 0) + 1;
    return Object.assign({}, rawSubject, { nodes, stats, supplements, workspace });
  }, [rawSubject, progressState, workspace]);
  const extra = subject?.supplements?.find(n => n.id === nodeId);
  const node = extra || subject?.nodes.find(n => n.id === nodeId) || null;
  const readingSubject = useMemo(() => extra ? { ...subject, mainSubject: subject, nodes: subject.supplements, chapters: 1,
    chapter_details: [{ title: '补充课程' }], supplemental: true,
    order: Object.fromEntries(subject.supplements.map((n, i) => [n.id, i])),
    stats: Object.fromEntries(PROGRESS_TIERS.map(t => [t, subject.supplements.filter(n => n.tier === t).length])) } : subject, [extra, subject]);
  const progress = subject && node ? progressState.get(subject.slug + '/' + node.id) : null;
  const currentProgress = progress?.workspace === workspace && progress.epoch === node?.record_epoch ? progress : null;

  const updateProgressStatus = useCallback((targetSubject, targetNode, nextTier) => {
    if (!targetSubject || !targetNode || !PROGRESS_TIERS.includes(nextTier)) return;
    const key = targetSubject.slug + '/' + targetNode.id;
    const previousTier = targetNode.tier;
    setProgressState((prev) => {
      const next = new Map(prev);
      next.set(key, { workspace, epoch: targetNode.record_epoch, tier: nextTier, busy: true, error: '' });
      return next;
    });
    void sendProgressStatus({ workspace, subject: targetSubject.slug, node: targetNode.id, status: nextTier, recordEpoch: targetNode.record_epoch }).then((result) => {
      setProgressState((prev) => {
        const next = new Map(prev);
        if (result.ok) {
          next.set(key, { workspace, epoch: targetNode.record_epoch, tier: result.tier, busy: false, error: '' });
        } else {
          next.set(key, { workspace, epoch: targetNode.record_epoch, tier: previousTier, busy: false, error: result.message || '更新学习状态失败' });
        }
        return next;
      });
      if (result.ok) reload();
    });
  }, [reload, workspace]);

  useEffect(() => {
    setProgressState((prev) => {
      if (prev.size === 0) return prev;
      let removed = false;
      const next = new Map();
      for (const [key, entry] of prev.entries()) {
        if (entry && (entry.busy || entry.error)) next.set(key, entry);
        else removed = true;
      }
      return removed ? next : prev;
    });
  }, [readSeq]);
  return { subject, node, readingSubject, progressState, currentProgress, updateProgressStatus };
}
