// 阅读端可见的值。这里不能引入工作区、文件系统或宿主服务。
export const COURSE_BASE = '/api/marmuse/course/';
export const COURSE_ACTIONS = ['settings', 'next', 'supplement', 'create', 'stop'] as const;
export const READER_ROUTES = {
  library: { path: '/api/marmuse/library', methods: ['GET'] },
  workspace: { path: '/api/marmuse/workspace', methods: ['GET', 'POST'] },
  interactive: { path: '/api/marmuse/interactive', methods: ['GET', 'POST'] },
  asset: { path: '/api/marmuse/asset', methods: ['GET'] },
  reference: { path: '/api/marmuse/reference', methods: ['GET', 'POST'] },
  glossary: { path: '/api/marmuse/glossary', methods: ['POST'] },
  attempts: { path: '/api/marmuse/attempts', methods: ['POST'] },
  annotations: { path: '/api/marmuse/annotations', methods: ['POST'] },
  progress: { path: '/api/marmuse/progress', methods: ['POST'] },
  qa: { path: '/api/marmuse/qa/session', methods: ['POST'] },
  qaAuthorize: { path: '/api/marmuse/qa/authorize-subject', methods: ['POST'] },
  repair: { path: '/api/marmuse/repair/session', methods: ['POST'] },
  qaSettings: { path: '/api/marmuse/qa/settings', methods: ['GET', 'POST'] },
  events: { path: '/plugins/marmuse/events', methods: ['GET'] },
  math: { path: '/api/marmuse/math', methods: ['GET'] },
  status: { path: '/api/marmuse/status', methods: ['GET'] },
  profile: { path: '/api/marmuse/personalization', methods: ['GET', 'POST'] },
  revision: { path: COURSE_BASE + 'revision', methods: ['GET', 'POST'] },
  courseStatus: { path: COURSE_BASE + 'status', methods: ['GET'] },
  storage: { path: '/api/marmuse/storage', methods: ['GET', 'POST'] },
  usage: { path: '/api/marmuse/usage', methods: ['GET', 'POST'] },
  sessions: { path: '/api/marmuse/sessions', methods: ['GET', 'POST'] },
  coursePackage: { path: COURSE_BASE + 'package', methods: ['GET', 'POST'] },
  courseCover: { path: COURSE_BASE + 'cover', methods: ['POST'] },
} as const;

export const LIMITS = {
  answerCodePoints: 8192,
  revisionItems: 20,
  revisionTextUnits: 4000,
} as const;

export const ASK_TITLE = { prefix: '栖白答疑', separator: ' · ' } as const;

/** 标题和历史匹配使用相同的单行空白规范，读取历史时不修改原记录。 */
export function normalizeAskTitle(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

// 网络错误仅出现在阅读端。HTTP 状态相同不代表恢复方式相同。
export const RECORD_ERRORS = {
  version: 'version-conflict',
  operation: 'operation-id-conflict',
  questions: 'questions-invalid',
  body: 'body-invalid',
  network: 'network',
} as const;

const targetFields = ['workspace', 'subject', 'node'] as const;
const writeFields = ['operationId', 'expectedVersion'] as const;
// 标明当前客户端发送的字段。旧名仅在新字段缺失时生效，具体校验仍归各写入器。
export const RECORD_FIELDS = {
  attempts: {
    request: [...targetFields, 'questions', ...writeFields], optional: ['quizVersion'],
    success: ['ok', 'attempts', 'version'],
  },
  annotations: {
    request: [...targetFields, 'items', ...writeFields], optional: ['recordEpoch'],
    success: ['ok', 'annotations', 'version'], legacy: 'annotations',
  },
  progress: {
    request: [...targetFields, 'status'], optional: ['recordEpoch'],
    success: ['ok', 'subject', 'node', 'tier', 'updatedAt'], legacy: 'tier',
  },
} as const;

