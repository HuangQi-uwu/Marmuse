import { ASK_TITLE, COURSE_BASE, READER_ROUTES } from './contract.js';
/* ── 服务端的错误信封（唯一一份，见 lib/routes/http.ts）───────────────
   失败恒为 `{ ok:false, error:{ code, message }, ...extra }`：
     · `routeCode` 取机读的短码（`version-conflict` / `body-invalid` / `network`…），
       页面按它分支；
     · `routeMessage` 取给人看的那句话，**原样**显示——学生照着它能自救。
   两个字段分开之后，「按码比较」与「取那句话」不再抢同一个 `error`。 */
const routeError = (body) => (body && typeof body.error === 'object' && body.error !== null ? body.error : null);
export const routeCode = (body) => { const error = routeError(body); return error ? String(error.code || '') : ''; };
export const routeMessage = (body) => {
  const error = routeError(body);
  if (error && error.message) return String(error.message);
  // 兜底：不是我们的信封（老宿主 / 中间层塞进来的）时，别把一句话吞掉
  return (body && (body.message || (typeof body.error === 'string' ? body.error : ''))) || '';
};

export const COURSE_ENDPOINT = COURSE_BASE;
export const LIBRARY_ENDPOINT = READER_ROUTES.library.path;
export const ASSET_ENDPOINT = READER_ROUTES.asset.path;
export const REFERENCE_ENDPOINT = READER_ROUTES.reference.path;
export const GLOSSARY_ENDPOINT = READER_ROUTES.glossary.path;
// 作答数据的写入口；读走 payload（node.attempts），不另开一条读路径（见 lib/routes/records.ts）
export const ATTEMPTS_ENDPOINT = READER_ROUTES.attempts.path;
// 服务端通过答疑预设创建会话，阅读端绑定返回的会话 ID。
export const QA_SESSION_ENDPOINT = READER_ROUTES.qa.path;
export const REPAIR_SESSION_ENDPOINT = READER_ROUTES.repair.path;
/** 答疑会话的标题前缀：「栖白答疑 · 科目 · 节点」。识别「上一段会话」只认它。 */
export const ASK_SESSION_PREFIX = ASK_TITLE.prefix;
export const ASK_SESSION_SEP = ASK_TITLE.separator;
/** retain 用的来源标签。**绝不能是 'mainView'**：宿主的 ui-session / ui-layout / ui-workspace
 *  都拿 `retainedBy.mainView` 判「谁是当前会话」，借了它就能顶掉学生正在看的会话。 */
export const ASK_RETAIN_SOURCE = 'marmuse-ask';
// 答疑会话的记忆表：「工作区 + 科目标识 + 节点标识 → sessionId」。面板挂载即建会话会积累空会话，
// 识别又只认持久标题（宿主没投影出来时认不出刚建的那条，refresh 没落地还会再建一条）。
// 面板把建成的会话记在这里：重挂先问记忆，问不到再去标题认，都没有才建——一条课一档。
export const ASK_SESSIONS_KEY = 'marmuse.ask.sessions.v1';
// 引用 chip：学生划中的那段正文作为**我们自己的引用来源**进会话草稿。唯一性键是
// `(trigger, name)`——`@` 下宿主的官方来源叫 reference，'/' 下另有 skill 与 command，
// 我们的名字都不能撞。`showGroupTitle:false`：`@` 那组菜单已经有一行标题，别再叠一行。
export const QUOTE_TRIGGER = '@';
export const QUOTE_SOURCE_NAME = 'marmuse';
/** `ref` 是我们自己编的字符串（宿主**没有**反序列化入口）：带上这个 kind 才认得出是自己编的。 */
export const QUOTE_REF_KIND = 'marmuse.quote';
/** chip 面上那行短文字的上限（按**码位**数）；草稿里的占位与 chip 都用它。 */
export const QUOTE_LABEL_MAX = 48;
// 变更推送：服务端监听学习工作区，内容一变就推一条「变了」的通知。
// 长连接走 /plugins 精确路由，避开宿主更新时等待排空的 /api 在途请求集合；该路由在
// 服务端显式复用 connection.requestRejection 做会话认证。EventSource 自己会重连。
export const EVENTS_ENDPOINT = READER_ROUTES.events.path;
// 公式排版的离线资源：随包发的 KaTeX dist，由服务端按文件注册精确路由
// （清单在 lib/workspace/math.ts，注册在 lib/routes/math.ts）。**只在页面确实出现数学式时才取**——
// 见下面「公式排版」那一节；没有数学式的页面一个请求都不发。
export const MATH_ENDPOINT = READER_ROUTES.math.path;
// 插件页（插件管理 → Marmuse）：学习工作区的配置与状态。状态只读、配置走原生 config
// （宿主 `Config.workspace`），目录选择用官方 `uiWorkspace.pickDirectory`——不自绘浏览对话框
// （那两个 directory-flow 槽是 ui-workspace 的，第三方插件既不能声明也不能渲染）。
export const STATUS_ENDPOINT = READER_ROUTES.status.path;
export const PAGE_NS = 'marmuse-local';
/** 本包在 profile 里的插件行 id（`cordis.patch.yml` 那份）：config 槽的 key 与状态卡的行判据都从它派生。 */
export const PAGE_ROW_ID = 'marmuse';
export const PAGE_ROW_KEY = PAGE_NS + '#' + PAGE_ROW_ID;


export const ANNOTATION_ENDPOINT = READER_ROUTES.annotations.path;
export const PROGRESS_ENDPOINT = READER_ROUTES.progress.path;

export const ANNOTATION_MATH_SETTLED = 'marmuse:math-settled';

export const WRITE_RETRY_MAX = 1;

/** 幂等键 / 本地 id：`crypto.randomUUID` 有就用（安全上下文里才有），没有退回时间戳+随机数。 */
export function newId(prefix) {
  try {
    if (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function') {
      return prefix + crypto.randomUUID();
    }
  } catch (error) { /* 无痕 / 非安全上下文：走兜底 */ }
  return prefix + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
}

export function nowIso() {
  try { return new Date().toISOString(); } catch (error) { return ''; }
}

/** 列表等宽课号：把磁盘 4 位课号（`0001`）收为 2 位（`01`，≥100 自动 3 位）；补课 `补 01` 等非纯数字原样保留。 */
export function formatLessonCode(number, fallback = '—') {
  if (number === undefined || number === null || number === '') return fallback;
  const raw = String(number).trim();
  if (!raw) return fallback;
  if (/^\d+$/.test(raw)) return String(Number(raw)).padStart(2, '0');
  return raw;
}

/** 搭配「第 X 课」的自然数课号：去掉前导零（`0003` → `3`、`0010` → `10`）；非纯数字原样保留。 */
export function formatLessonOrd(number, fallback = '?') {
  if (number === undefined || number === null || number === '') return fallback;
  const raw = String(number).trim();
  if (!raw) return fallback;
  if (/^\d+$/.test(raw)) return String(Number(raw));
  return raw;
}
