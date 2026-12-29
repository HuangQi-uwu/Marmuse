import { createRecordQueue } from './record-queue.js';
import { RECORD_ERRORS } from './contract.js';
import { sendRecord } from './http.js';
import { attemptQuestionId } from './attempt-state.js';
import { ATTEMPTS_ENDPOINT, WRITE_RETRY_MAX, routeCode, routeMessage } from './constants.js';

// 组装一次作答或草稿写入任务
export function attemptJob({ workspace, subject, node, stateKey, patch, seq, expectedVersion, quizVersion, draft }) {
  const stamp = Date.now();
  const suffix = Math.random().toString(36).slice(2, 10);
  let patchBody;
  if (draft) {
    // 草稿只带草稿补丁，不读取作答字段
    patchBody = { 草稿: { 文本: draft.text, 时: draft.at } };
  } else {
    patchBody = {
      选: patch.chosen,
      对: patch.correct,
      自评: patch.self,
      错因: patch.reason,
    };
    const answerText = patch.text;
    if (typeof answerText === 'string' && answerText !== '') {
      patchBody.作答 = answerText;
    }
    const predictionText = patch.prediction;
    if (typeof predictionText === 'string' && predictionText !== '') {
      patchBody.预测 = predictionText;
    }
  }
  return {
    kind: draft ? 'draft' : 'attempt',
    workspace,
    lineKey: JSON.stringify([workspace, subject, node]),
    quizVersion,
    subject,
    node,
    stateKey,
    questionId: attemptQuestionId(stateKey),
    patch: patchBody,
    seq,
    expectedVersion: expectedVersion || '',
    draftText: draft ? draft.text : undefined,
    operationId: 'op-' + stamp + '-' + suffix,
  };
}

// 把路由错误转成提示文案
export function refusalNote(body, retrying) {
  const said = routeMessage(body) || '写不进去';
  const code = body ? routeCode(body) : null;
  if (body && code === RECORD_ERRORS.version) {
    if (retrying) {
      return { bad: false, text: '别处刚改过这份作答数据，已按最新版本重记了一次。' };
    }
    return { bad: true, text: '别处刚改过这份作答数据，这次没写进去（已重读最新内容）。再点一次即可。' };
  }
  if (body && code === RECORD_ERRORS.operation) {
    return { bad: true, text: '这次提交的编号与上次不同：没写进去，重新点一次即可。' };
  }
  return { bad: true, text: '没写进作答数据：' + said };
}

// 发送一次写入请求
export function sendAttempt(payload) {
  return sendRecord(ATTEMPTS_ENDPOINT, payload);
}

// 复用统一队列调度作答与草稿
export function createAttemptWriter(hooks) {
  return createRecordQueue(hooks, {
    fields(job) {
      return {
        quizVersion: job.quizVersion,
        questions: { [job.questionId]: job.patch },
      };
    },
    canRetry(job, retries) {
      return job.kind === 'attempt' && retries < WRITE_RETRY_MAX;
    },
    retryNote(body) {
      return refusalNote(body, true);
    },
  });
}
