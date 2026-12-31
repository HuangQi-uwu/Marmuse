import type { RouteErrorEnvelope } from '../core/envelope.ts';

/** 一次作答。字段口径见 `schemas/attempts.schema.json`（中文键名与界面词表一致）。 */
export interface AttemptEntry {
  /** 这次作答的时刻（ISO 8601） */
  时: string;
  /** 客观题选了第几项（从 0 起）；主观题与自评是 null */
  选: number | null;
  /** 这次算不算对：客观题页内判，主观题取学生自评的第一档 */
  对: boolean;
  /** 主观题的自评档（答对了 / 答了一半 / 没答上） */
  自评?: string;
  /** 错因：学生自己写的，或客观题判错时记下的一句 */
  错因?: string;
  /** 学生先写下的预测（预测验证题，供自行运行后当场回顾对照） */
  预测?: string;
  /**
   * 学生开放题的作答文本快照。
   * 只在自评时落进历史；边打字边存的草稿在顶层 `草稿` 里，不进这里。
   * 预测验证题的文本写 `预测`（题库本来就把它定义成学生写的），不重复造字段。
   */
  作答?: string;
}

/** 一道题的作答记录。 */
export interface QuestionAttempts {
  /** 题 id（与 `题` 的键相同）：`<锚点文本>#<题号>` */
  id: string;
  作答历史: AttemptEntry[];
  /** 最近一次作答，与 `作答历史` 的最后一项同源（界面就地显示时不必解整条历史） */
  上次结果: AttemptEntry;
}

/**
 * 一道主观题的**草稿**（还没被自评快照进历史的那份文本）。
 *
 * 草稿是**状态**，不是一次作答事件：它有正文、有最近一次落盘时刻，但没有「对/错」。
 * 因此它放在文件顶层、按题 id 索引，不挂在 `QuestionAttempts` 上——否则第一次自评之前的
 * 草稿就没有 `上次结果` 可挂，会把可空性扩散到整条读路径（兼容已有记录）。
 */
export interface AttemptDraft {
  /** 学生正在写/写过的正文（写入侧按 TEXT_MAX 截断，不拒绝） */
  文本: string;
  /** 最近一次草稿落盘的时刻（ISO 8601） */
  时: string;
}

/** 一份作答数据文件的内容。 */
export interface AttemptsData {
  /** 节点 id */
  节点: string;
  /** 对应的课件文件名（`<NNNN>-<节点id>.md`） */
  课件: string;
  /** 最近一次写入的 operationId（内存台账重启即失，落盘供对账） */
  幂等键?: string;
  /** 最近一次写入的时刻 */
  最后写入: string;
  /** 题 id → 这道题的作答记录 */
  题: Record<string, QuestionAttempts>;
  /**
   * 题 id → 主观题草稿。**不进 `作答历史`、不改 `上次结果`**：它只服务「刷新/切 tab 后
   * 输入框里的字还在」，不参与「上一次作答的结果」那条同源约定。
   */
  草稿?: Record<string, AttemptDraft>;
}

/** 读一份作答数据：没有文件返回 null（**不是**空对象——「没作答过」与「读不到」要分得开）。 */
export interface AttemptsRead {
  data: AttemptsData;
  /** 当前版本号；写回时把它当 `expectedVersion` 带上来 */
  version: string;
  /** 文件的绝对路径 */
  file: string;
}

/** 拒绝写入：HTTP 语义由调用方（`hosts/dsh/server/dsh-plugin.ts` 一类）映射成状态码。
 *  形状就是阅读端路由的唯一错误信封（`lib/routes/http.ts`）：`error` 是
 *  `{ code, message }` 而不是一个字符串——客户端既要按码分支、也要取那句话给人看。 */
export interface AttemptsRefusal extends RouteErrorEnvelope {
  status: number;
  /** 冲突时顺手带回去的当前作答数据与版本号：界面不必再跑一趟 */
  attempts?: AttemptsData;
  version?: string;
}

/** 写入成功：`attempts`/`version` 是写完之后重读的那一份（下一个 `expectedVersion`）。 */
export interface AttemptsSuccess {
  ok: true;
  attempts: AttemptsData;
  version: string;
}

export type AttemptsWriteResult = AttemptsSuccess | AttemptsRefusal;
