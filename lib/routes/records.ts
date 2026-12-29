import { recordScope } from '../workspace/record-scope.ts';
import { READER_ROUTES, RECORD_ERRORS, RECORD_FIELDS } from '../core/contracts.ts';
// 阅读端写路由（作答 POST /attempts、标注 POST /annotations、节点状态 POST /progress）。
// 均只开 POST（读走 GET /library 快照），走同一套参数入口与错误信封。
import { writeAnnotations } from '../workspace/annotations.ts';
import { writeAttempts } from '../workspace/attempts.ts';
import { writeProgressStatus } from '../workspace/progress.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { NO_WORKSPACE, readJsonObject, registerExactRoute, routeError, routeFailure } from './http.ts';
import type { RouteContext } from './http.ts';

export const ATTEMPTS_PATH = READER_ROUTES.attempts.path;
export const ANNOTATIONS_PATH = READER_ROUTES.annotations.path;
export const PROGRESS_PATH = READER_ROUTES.progress.path;

function recordHint(key: keyof typeof RECORD_FIELDS): string {
  const { request, optional } = RECORD_FIELDS[key];
  return '请求体要是 JSON 对象：{ ' + [...request, ...optional.map(name => name + '?')].join(', ') + ' }';
}

type WriteOutcome = { ok: true } | { ok: false; status: number };

function createPostRecordHandler(options: {
  methodHint: string;
  bodyHint: string;
  write: (workspace: string, body: Record<string, unknown>) => WriteOutcome;
}): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    try {
      if (request.method !== 'POST') {
        return routeError(405, 'method-not-allowed', options.methodHint);
      }
      const workspace = resolveWorkspace();
      if (!workspace) return routeError(500, 'no-workspace', NO_WORKSPACE);
      // 异步读体期间可能先切到别处又回到原路径，单看路径无法识别旧请求。
      const lease = recordScope(workspace);
      const body = await readJsonObject(request);
      if (!body) return routeError(400, RECORD_ERRORS.body, options.bodyHint);
      if (body.workspace !== workspace || resolveWorkspace() !== workspace || recordScope(workspace) !== lease) return routeError(409, RECORD_ERRORS.body, '工作区已切换，请返回原工作区后重试。');
      const result = options.write(workspace, body);
      return Response.json(result, { status: result.ok ? 200 : result.status });
    } catch (error) {
      return routeFailure(error);
    }
  };
}

export const handleAttempts = createPostRecordHandler({
  methodHint: '作答写入只收 POST',
  bodyHint: recordHint('attempts'),
  write: (workspace, body) => writeAttempts({
    workspace,
    subject: body.subject,
    node: body.node,
    questions: body.questions,
    quizVersion: body.quizVersion,
    expectedVersion: body.expectedVersion,
    operationId: body.operationId,
  }),
});

export const handleAnnotations = createPostRecordHandler({
  methodHint: '标注写入只收 POST',
  bodyHint: recordHint('annotations'),
  write: (workspace, body) => writeAnnotations({
    workspace,
    subject: body.subject,
    node: body.node,
    recordEpoch: body.recordEpoch,
    items: body.items !== undefined ? body.items : body[RECORD_FIELDS.annotations.legacy],
    expectedVersion: body.expectedVersion,
    operationId: body.operationId,
  }),
});

export const handleProgress = createPostRecordHandler({
  methodHint: '学习状态写入只收 POST',
  bodyHint: recordHint('progress') + '（status 为 未开始 / 学习中 / 已学完）',
  write: (workspace, body) => writeProgressStatus({
    workspace,
    subject: body.subject,
    node: body.node,
    recordEpoch: body.recordEpoch,
    status: body.status !== undefined ? body.status : body[RECORD_FIELDS.progress.legacy],
  }),
});

export function registerAttemptRoutes(ctx: RouteContext | null | undefined): void {
  registerExactRoute(ctx, {
    path: ATTEMPTS_PATH,
    methods: [...READER_ROUTES.attempts.methods],
    label: 'marmuse: 作答数据路由',
    warnName: '作答数据路由',
    fetch: handleAttempts,
  });
}

export function registerAnnotationRoutes(ctx: RouteContext | null | undefined): void {
  registerExactRoute(ctx, {
    path: ANNOTATIONS_PATH,
    methods: [...READER_ROUTES.annotations.methods],
    label: 'marmuse: 课件标注路由',
    warnName: '课件标注路由',
    fetch: handleAnnotations,
  });
}

export function registerProgressRoutes(ctx: RouteContext | null | undefined): void {
  registerExactRoute(ctx, {
    path: PROGRESS_PATH,
    methods: [...READER_ROUTES.progress.methods],
    label: 'marmuse: 学习状态路由',
    warnName: '学习状态路由',
    fetch: handleProgress,
  });
}
