export interface Request {
  lessons: number;
  delegateOutline?: boolean;
  research?: boolean;
  project?: boolean;
  materials?: boolean;
}

export const MAX_REPAIRS = 1;

// 生成课程准备与内容计划
export function planCourse(request: Request) {
  if (!Number.isSafeInteger(request.lessons) || request.lessons < 1) {
    throw new Error('lessons 必须是正整数');
  }

  const preparation: string[] = [];
  if (request.research || request.materials) {
    preparation.push('resource-scout');
  }

  const shouldDelegate = request.delegateOutline ?? (request.project || request.lessons > 3);
  if (shouldDelegate) {
    preparation.push('curriculum-designer');
  }

  return {
    preparation,
    content: ['learning-coach', 'practice-evaluator'],
    maxRepairs: MAX_REPAIRS,
  };
}

// 校验任务单内容与签署信息
export function checkTicket(
  text: string,
  expected: {
    batch: string;
    subject: string;
    role: string;
    node?: string;
    task?: 'quiz' | 'bundle';
  },
): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return '缺少或无法解析 task.json，请保留现场核对原派工';
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return '任务单必须是对象';
  }

  const ticket = parsed as Record<string, unknown>;
  const node = expected.node ?? null;
  const kind = expected.task ?? (node === null ? 'subject' : 'bundle');

  if (
    ticket.batch !== expected.batch ||
    ticket.subject !== expected.subject ||
    ticket.role !== expected.role ||
    ticket.node !== node ||
    ticket.task !== kind
  ) {
    return '任务单与批次、科目、签署角色、节点或任务类型不一致';
  }

  const rawAuthorized = ticket.authorized;
  if (!Array.isArray(rawAuthorized)) {
    return '任务单的 authorized 必须是节点 id 数组';
  }

  const authorized: unknown[] = rawAuthorized;
  const allAuthorized = authorized.every(
    (item: unknown) => typeof item === 'string' && item.trim().length > 0,
  );
  if (!allAuthorized) {
    return '任务单的 authorized 必须是节点 id 数组';
  }

  if (node !== null) {
    const signedByEvaluator = ticket.role === 'practice-evaluator';
    const authorizedForNode = authorized.length === 1 && authorized[0] === node;
    if (!signedByEvaluator || !authorizedForNode) {
      return '任务单未授权此节点或未由独立出题角色签署';
    }
  }

  if (
    kind === 'bundle' &&
    ticket.author !== undefined &&
    ticket.author !== 'practice-evaluator'
  ) {
    return '整课尚未交给独立出题角色签署';
  }

  if (ticket.repairs !== 0 && ticket.repairs !== 1) {
    return '修订次数无效或超过上限';
  }

  if (ticket.phase !== 'review' && ticket.phase !== 'copying') {
    return '当前阶段不能合盘，请从任务单记录的步骤恢复';
  }

  return null;
}
