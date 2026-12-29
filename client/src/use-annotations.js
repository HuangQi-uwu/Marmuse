import { EMPTY_ANNOTATIONS, annotationsFromPayload, annotationsFromReceipt, emptyAnnotations } from './annotations-data.js';
import { annotationRefusalNote, createAnnotationWriter, sendAnnotations } from './annotations-writer.js';
import { newId } from './constants.js';
import { sameJsonValue } from './library.js';
import { useCallback, useEffect, useRef, useState } from './runtime.js';

export function useAnnotations({ workspace, slug, node, reload }) {
  const [annotations, setAnnotations] = useState(() => new Map());
  /* 标注串行写队列（整份 items 数组写回 + 幂等与乐观锁） */
  const annotationKey = JSON.stringify([workspace, slug, node?.id, node?.record_epoch]);
  const annotationWriter = useRef(null);
  if (annotationWriter.current === null) {
    annotationWriter.current = createAnnotationWriter({
      send: sendAnnotations,
      onApplied: (job, body) => {
        const receipt = annotationsFromReceipt(job.node, body);
        setAnnotations((prev) => {
          const next = new Map(prev);
          const before = prev.get(job.lineKey) || emptyAnnotations();
          next.set(job.lineKey, {
            // 回执只确认队首，后续完整快照仍包含尚未保存的编辑。
            items: before.pending > 1 ? before.items : receipt.items,
            confirmedItems: receipt.items,
            version: receipt.version || before.version,
            present: true,
            pending: Math.max(0, (before.pending || 0) - 1),
            note: '',
          });
          return next;
        });
        reload();
      },
      onRefused: (job, body, retrying) => {
        if (retrying) return;
        const receipt = annotationsFromReceipt(job.node, body);
        const hasReceipt = !!(body && body.annotations && typeof body.annotations === 'object');
        setAnnotations((prev) => {
          const next = new Map(prev);
          const before = prev.get(job.lineKey) || emptyAnnotations();
          next.set(job.lineKey, {
            items: hasReceipt ? receipt.items : (before.confirmedItems || before.items),
            version: hasReceipt ? (receipt.version || before.version) : before.version,
            confirmedItems: hasReceipt ? receipt.items : (before.confirmedItems || before.items),
            present: hasReceipt ? true : before.present,
            pending: Math.max(0, (before.pending || 0) - 1),
            note: annotationRefusalNote(body),
          });
          return next;
        });
        reload();
      },
    });
  }

  const writeAnnotations = useCallback((targetNode, nextItems) => {
    if (!targetNode || !Array.isArray(nextItems)) return;
    const key = JSON.stringify([workspace, slug, targetNode.id, targetNode.record_epoch]);
    const before = annotations.get(key) || emptyAnnotations();
    setAnnotations((prev) => {
      const next = new Map(prev);
      const now = prev.get(key) || emptyAnnotations();
      next.set(key, {
        items: nextItems,
        confirmedItems: before.confirmedItems || before.items,
        version: now.version,
        present: true,
        pending: (now.pending || 0) + 1,
        note: now.note,
      });
      return next;
    });
    annotationWriter.current.push({
      lineKey: key,
      workspace, subject: slug,
      node: targetNode.id,
      items: nextItems,
      recordEpoch: targetNode.record_epoch,
      expectedVersion: before.version,
      operationId: newId('op-'),
    });
  }, [annotations, slug, workspace]);
  // 合并盘上标注（受 annotationWriter 版本围栏保护）
  useEffect(() => {
    if (!node) return;
    const key = annotationKey;
    const payload = annotationsFromPayload(node);
    if (!annotationWriter.current.acceptPayload(key, payload)) return;
    setAnnotations((prev) => {
      const before = prev.get(key) || emptyAnnotations();
      if (before.present === payload.present && before.version === payload.version
        && sameJsonValue(before.items, payload.items)) return prev;
      const next = new Map(prev);
      next.set(key, {
        items: payload.items,
        version: payload.version,
        present: payload.present,
        pending: 0,
        note: before.note,
      });
      return next;
    });
  }, [annotationKey, node && node.annotations && node.annotations.version]);
  return { annotationPending: [...annotations.values()].some(item => item.pending), annotationState: annotations.get(annotationKey) || EMPTY_ANNOTATIONS, writeAnnotations };
}
