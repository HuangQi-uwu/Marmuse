import { createRecordQueue } from './record-queue.js';
import { RECORD_ERRORS } from './contract.js';
import { sendRecord } from './http.js';
import { ANNOTATION_ENDPOINT, routeCode, routeMessage } from './constants.js';

export function annotationRefusalNote(body) {
  const said = routeMessage(body) || '写不进去';
  if (routeCode(body) === RECORD_ERRORS.version) {
    return '别处刚改过这一页的标注，这次没写进去（已重读最新内容）。再存一次即可。';
  }
  return '没写进标注：' + said;
}

export function sendAnnotations(payload) {
  return sendRecord(ANNOTATION_ENDPOINT, payload);
}

// 标注提交的是整页快照，冲突后不能把旧快照重放到新版本上。
export function createAnnotationWriter(hooks) {
  const queue = createRecordQueue(hooks, {
    snapshot: true,
    fields: job => ({ items: job.items, ...(job.recordEpoch ? { recordEpoch: job.recordEpoch } : {}) }),
  });
  return {
    push: queue.push,
    pending: queue.pending,
    acceptPayload: (key, payload) => queue.acceptVersion(key, payload?.version),
  };
}
