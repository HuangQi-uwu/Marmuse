/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 纯函数域 —— 规则层

   黑盒门禁管的是「文件长得对不对」；这一层管的是**判定规则**本身：四层深度怎么算、
   题型能不能服务那一层、进度三档怎么走。这些东西今天散在技能提示词的自然语言里
   （`layered-practice` 的「四层」「三种题型」、`record-keeping` 的置位规则），
   模型每次都要重新读一遍、还可能读漏一条。搬成纯函数之后：**同一条规则只有一份**，
   而且能逐条断言。

   三条硬性质：
     1. **不依赖文件系统**——入口是值，出口是值，没有 `node:*`；
     2. **不读钟、不读随机数**——同样输入永远同样输出；
     3. **题型、深度与三档进度词表的唯一出处**——阅读端、校验器与技能规范共用同一份定义。

   词表口径见 `docs/设计/目标态规格.md`：
     四层（读懂 / 改对 / 查错 / 造出）、三种题型（客观题 / 预测验证 / 开放题）、
     判分两轨（阅读端即时判 / 学生自评）、进度三档。
   ───────────────────────────────────────────────────────────────────────── */

/* ══════════════════════════════════════════════════════════════════════
   一、四层：读懂 / 改对 / 查错 / 造出（规格 §7.1）
   ══════════════════════════════════════════════════════════════════════ */

export const LAYERS = ['读懂', '改对', '查错', '造出'] as const;
export type Layer = (typeof LAYERS)[number];

/**
 * 一条判据的**证据字段**。字段名就是要看的那个事实，值是「这条事实成不成立」。
 * 不用枚举字符串当值：调用方给的是原始证据（学生说了什么、跑出来什么），
 * 「算不算说清了因果」这一步在这里定，别把判断推给调用方。
 */
export type EvidenceField =
  | 'explainsCause'        // 读懂：说清因果，不只给结论
  | 'statesPreconditions'  // 读懂：说清前提
  | 'predictedBeforeRun'   // 改对：先写预测，再跑起来验证
  | 'predictionMatches'    // 改对：预测与实测一致
  | 'explainedDifference'  // 改对：能解释预测与实测的差异
  | 'rootCause'            // 查错：说出根因
  | 'fix'                  // 查错：给出修复
  | 'prevention'           // 查错：给出预防
  | 'deliverableRuns'      // 造出：交付物能跑通
  | 'explainsTradeoffs';   // 造出：能解释取舍

export type LayerEvidence = Partial<Record<EvidenceField, boolean>>;

export interface Criterion {
  field: EvidenceField;
  label: string;
}

export interface LayerRule {
  layer: Layer;
  /** 规格 §7.1「通过标准」一列的原文，报告与页面直接引用它，不再抄第二份。 */
  display: string;
  /** 必须**全部**成立。 */
  allOf: readonly Criterion[];
  /** 至少一条成立；`allOf` 全中之后再看它。 */
  anyOf?: readonly Criterion[];
}

export const LAYER_RULES: Readonly<Record<Layer, LayerRule>> = {
  读懂: {
    layer: '读懂',
    display: '说清因果与前提',
    allOf: [
      { field: 'explainsCause', label: '说清因果，不只给结论' },
      { field: 'statesPreconditions', label: '说清前提' },
    ],
  },
  改对: {
    layer: '改对',
    display: '预测与实测一致，或能解释差异',
    allOf: [{ field: 'predictedBeforeRun', label: '先写下预测，再跑起来验证' }],
    anyOf: [
      { field: 'predictionMatches', label: '预测与实测一致' },
      { field: 'explainedDifference', label: '能解释预测与实测的差异' },
    ],
  },
  查错: {
    layer: '查错',
    display: '说出根因 + 修复 + 预防',
    allOf: [
      { field: 'rootCause', label: '说出根因' },
      { field: 'fix', label: '给出修复' },
      { field: 'prevention', label: '给出预防' },
    ],
  },
  造出: {
    layer: '造出',
    display: '交付物能跑通 + 能解释取舍',
    allOf: [
      { field: 'deliverableRuns', label: '交付物能跑通' },
      { field: 'explainsTradeoffs', label: '能解释取舍' },
    ],
  },
};

function satisfied(rule: LayerRule, evidence: LayerEvidence): boolean {
  if (!rule.allOf.every((criterion) => evidence[criterion.field] === true)) return false;
  if (rule.anyOf && !rule.anyOf.some((criterion) => evidence[criterion.field] === true)) return false;
  return true;
}

/** 还缺哪几条（中文，可直接展示给学生看「差一步怎么过」）。 */
export function missingCriteria(evidence: LayerEvidence, layer: Layer): string[] {
  const rule = LAYER_RULES[layer];
  const missing = rule.allOf.filter((criterion) => evidence[criterion.field] !== true).map((criterion) => criterion.label);
  if (rule.anyOf && !rule.anyOf.some((criterion) => evidence[criterion.field] === true)) {
    missing.push(rule.anyOf.map((criterion) => criterion.label).join(' 或 '));
  }
  return missing;
}

export interface LayerJudgement {
  /** 证据**完全满足**的最高一层；一层都够不上时是 `null`（够不上就是够不上，不猜）。 */
  layer: Layer | null;
  /** 所有被满足的层。 */
  met: readonly Layer[];
  /** 再往上一层还缺哪几条——`layer` 为 null 时给的是「读懂」缺什么。 */
  missing: readonly string[];
}

/**
 * 四层判定。
 *
 * **没有「课型上限」参数**：规格 §7.1 明确取消了「课型限层级」，深度由节点的 `objective`
 * 决定。课型在目标态只决定产不产 lab 材料，拿它压层级是旧规则的残留，别加回来。
 */
export function judgeLayer(evidence: LayerEvidence): LayerJudgement {
  const met = LAYERS.filter((layer) => satisfied(LAYER_RULES[layer], evidence));
  const layer = met.length > 0 ? met[met.length - 1] : null;
  const nextIndex = layer === null ? 0 : LAYERS.indexOf(layer) + 1;
  const next = LAYERS[nextIndex];
  return { layer, met, missing: next === undefined ? [] : missingCriteria(evidence, next) };
}

/** 证据够不够到**指定**的层（评估时拿节点的目标层级来问）。 */
export function meetsLayer(evidence: LayerEvidence, target: Layer): { ok: boolean; missing: readonly string[] } {
  const ok = satisfied(LAYER_RULES[target], evidence);
  return { ok, missing: ok ? [] : missingCriteria(evidence, target) };
}

/* ══════════════════════════════════════════════════════════════════════
   二、题型与深度的匹配
   ══════════════════════════════════════════════════════════════════════ */

export const QUESTION_KINDS = ['客观题', '预测验证', '开放题'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export type GradingTrack = '阅读端即时判' | '学生自评';

export interface QuestionRule {
  kind: QuestionKind;
  /** 判分方式说明。 */
  display: string;
  /** 服务哪一层。 */
  layers: readonly Layer[];
  /** 判分两轨：客观题由阅读端即时判，主观题由学生自评（实验在本地自行运行后可进入答疑模式讨论）。 */
  grading: GradingTrack;
}

export const QUESTION_RULES: Readonly<Record<QuestionKind, QuestionRule>> = {
  客观题: { kind: '客观题', display: '页内自动判', layers: ['读懂'], grading: '阅读端即时判' },
  预测验证: { kind: '预测验证', display: '先写下预测，再自行运行对照', layers: ['改对', '查错'], grading: '学生自评' },
  开放题: { kind: '开放题', display: '展开参考答案与判分要点，学生自评', layers: ['读懂', '查错', '造出'], grading: '学生自评' },
};

export function layersForQuestion(kind: QuestionKind): readonly Layer[] {
  return QUESTION_RULES[kind].layers;
}

/** 反查：服务某一层的题型有哪些。 */
export function questionsForLayer(layer: Layer): QuestionKind[] {
  return QUESTION_KINDS.filter((kind) => QUESTION_RULES[kind].layers.includes(layer));
}

export function servesLayer(kind: QuestionKind, layer: Layer): boolean {
  return QUESTION_RULES[kind].layers.includes(layer);
}

export interface PracticeItem {
  kind: QuestionKind;
  /** 这道题的目标层级；不给就只查题型自身的完整性，不查匹配。 */
  layer?: Layer;
  /** 开放题：有没有参考答案与判分要点（缺一不可，学生据此自评）。 */
  hasReferenceAnswer?: boolean;
}

/* ── 题库里一道题的字段要求 ────────────────────────────────────────────────
   三种题型各自的字段是判分入口：客观题要选项与正确答案（页内即时判），
   预测验证要先有预测与比对（先写预测再自行运行对照），开放题要参考答案与判分要点
   （学生自评）。题面（`q`）是三种题型的共同前提，由 `stemProblem` 单独判。 */

/** 一种题型的字段要求：`required` 里每一项都要有非空值。 */
export interface QuestionKindShape {
  kind: QuestionKind;
  required: readonly string[];
}

export const QUESTION_KIND_SHAPES: Readonly<Record<QuestionKind, QuestionKindShape>> = {
  客观题: { kind: '客观题', required: ['opts', 'ans', 'why'] },
  预测验证: { kind: '预测验证', required: ['预测', '比对'] },
  开放题: { kind: '开放题', required: ['answer', 'criteria'] },
};

/**
 * **共享字段**：三种题型都能带，谁也不能拿它当「这题其实是另一种题」的判据。
 * 只有 `q`（题面）与 `criteria`（判分要点）。一种题型的专属字段是它 `required` 里去掉这一份。
 */
export const SHARED_QUESTION_FIELDS: readonly string[] = ['q', 'criteria'];

/** 一种题型的**专属字段**：它自己的必填字段里去掉共享字段。混用判定只看这一份。 */
function exclusiveFieldsOf(kind: QuestionKind): readonly string[] {
  return QUESTION_KIND_SHAPES[kind].required.filter((field) => !SHARED_QUESTION_FIELDS.includes(field));
}

/**
 * 显式写了 `kind` 的题里，有没有**别的题型的专属字段**。
 *
 * criteria 是共享字段，任何题型携带判分要点都不算混用。
 * 返回 `null` 表示没有混用；有则连字段归属的题型一起给出，报错才能说清混了哪一组。
 */
function foreignFieldOf(
  item: Record<string, unknown>,
  kind: QuestionKind,
): { field: string; owner: QuestionKind } | null {
  for (const owner of QUESTION_KINDS) {
    if (owner === kind) continue;
    // 专属字段表两两不交（套件断言这条不变式）：一个字段只属于一种题型，所以谁先命中就是谁。
    for (const field of exclusiveFieldsOf(owner)) {
      if (Object.hasOwn(item, field)) return { field, owner };
    }
  }
  return null;
}

/** 字段名的中文说法：报错要能直接读，不用读者自己去猜 `opts` 是什么。 */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  q: '题面（q）',
  opts: '选项（opts）',
  ans: '正确答案下标（ans）',
  why: '答完的一句解释（why）',
  answer: '参考答案（answer）',
  criteria: '判分要点（criteria）',
  预测: '预测（预测）',
  比对: '自行运行之后的比对（比对）',
};

/** 非空文本：字符串且不是纯空白。 */
function nonEmptyText(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== '';
}

function missingField(item: Record<string, unknown>, field: string): boolean {
  const value = item[field];
  if (field === 'opts') return !Array.isArray(value) || value.length < 2 || value.some((opt) => !nonEmptyText(opt));
  if (field === 'ans') return typeof value !== 'number' || !Number.isInteger(value);
  return !nonEmptyText(value);
}

/**
 * 缺**题面**（`q`）时的问题；有题面返回 `null`。
 *
 * 题面是所有题目的共同前提，检查独立于题型专属字段表。
 *
 * 报的位置在**题型专属字段之前**：共同前提缺了，先修它；一次只报一条，免得作者按题型字段改一轮才发现
 * 题面还缺着。有题面时它什么都不说，后续判定照旧。
 */
function stemProblem(item: Record<string, unknown>, kindLabel = ''): QuestionKindProblem | null {
  if (!missingField(item, 'q')) return null;
  return {
    code: 'missing-field',
    kind: kindLabel,
    message: `${kindLabel === '' ? '' : `「${kindLabel}」`}缺 ${FIELD_LABELS.q}——`
      + '题面是三种题型的共同必填字段',
  };
}

/** 一道题的问题：`code` 给调用方分类，`message` 可直接打给人看。 */
export interface QuestionKindProblem {
  /** `unknown-kind`：`kind` 不在词表里；`ambiguous`：两组字段同时出现；`missing-field`：字段不全。 */
  code: 'unknown-kind' | 'ambiguous' | 'missing-field';
  kind: string;
  message: string;
}

/**
 * 查一道题（题库里的一个对象）的题型与字段。
 *
 * `knownKinds` 缺省用 `QUESTION_KINDS`。返回 `null` 表示这道题没问题。
 *
 * 三种题型均须显式声明 kind 并满足相应字段要求。
 *
 * **混用只看题型专属字段**：`q` 与 `criteria` 是共享字段（`SHARED_QUESTION_FIELDS`），
 * 任何题型带它们都不算混用——显式 `预测验证`/`开放题` 带判分要点是正常的，不该报 `ambiguous`。
 *
 *
 * `kind` 在 `knownKinds` 里但**没有字段表**时不报错：没有表就没有可查的规则，
 * 这一层不替调用方编一条（题面那条共同前提例外——它不依赖字段表，见 `stemProblem`）。
 * 三种题型的字段表在 `QUESTION_KIND_SHAPES`。
 */
export function questionKindProblem(
  item: Record<string, unknown>,
  knownKinds: readonly string[] = QUESTION_KINDS,
): QuestionKindProblem | null {
  const raw = item.kind;
  if (raw === undefined || raw === null) {
    return { code: 'missing-field', kind: '', message: '缺少题型 kind，必须显式填写客观题、预测验证或开放题。' };
  }
  if (typeof raw !== 'string' || !knownKinds.includes(raw)) {
    return {
      code: 'unknown-kind',
      kind: String(raw),
      message: `题型「${String(raw)}」不在词表里（认得的：${knownKinds.join('、')}）——`
        + '请显式填写正确的 kind',
    };
  }
  const foreign = foreignFieldOf(item, raw as QuestionKind);
  if (foreign !== null) {
    return {
      code: 'ambiguous',
      kind: raw,
      message: `题型标成「${raw}」，却带了「${foreign.owner}」的 ${FIELD_LABELS[foreign.field] ?? foreign.field}——`
        + '题型专属字段不能混用，改字段或改 kind（`q` 与 `criteria` 是共享字段，任何题型都能带）',
    };
  }
  const noStem = stemProblem(item, raw);
  if (noStem !== null) return noStem;
  if (item.shuffle !== undefined && typeof item.shuffle !== 'boolean') {
    return { code: 'missing-field', kind: raw, message: 'shuffle 必须是布尔值。' };
  }
  const shape = QUESTION_KIND_SHAPES[raw as QuestionKind];
  if (shape === undefined) return null;
  for (const field of shape.required) {
    if (missingField(item, field)) {
      return {
        code: 'missing-field',
        kind: raw,
        message: `「${raw}」缺 ${FIELD_LABELS[field] ?? field}——`
          + `这种题型要求：${shape.required.map((name) => FIELD_LABELS[name] ?? name).join('、')}`,
      };
    }
  }
  if (raw === '客观题' && Array.isArray(item.opts) && typeof item.ans === 'number'
      && (item.ans < 0 || item.ans >= item.opts.length)) {
    return { code: 'missing-field', kind: raw, message: '正确答案下标（ans）必须从零开始且小于选项数。' };
  }
  return null;
}

export interface QuestionMixProblem {
  index: number;
  kind: QuestionKind;
  layer?: Layer;
  message: string;
}

/** 逐题查「题型 ↔ 深度」的匹配与题型自带的硬要求。 */
export function checkQuestionMix(items: readonly PracticeItem[]): QuestionMixProblem[] {
  const problems: QuestionMixProblem[] = [];
  items.forEach((item, index) => {
    const rule = QUESTION_RULES[item.kind];
    const label = `第 ${index + 1} 题`;
    if (item.layer !== undefined && !rule.layers.includes(item.layer)) {
      problems.push({
        index,
        kind: item.kind,
        layer: item.layer,
        message: `${label}：题型「${item.kind}」不服务「${item.layer}」层（它服务：${rule.layers.join('、')}）`,
      });
    }
    if (item.kind === '开放题' && item.hasReferenceAnswer === false) {
      problems.push({
        index,
        kind: item.kind,
        message: `${label}：开放题必须同时给参考答案与判分要点——学生据此自评，缺一不可`,
      });
    }
  });
  return problems;
}

/* ══════════════════════════════════════════════════════════════════════
   三、进度：三档推进（规格 §5.2）
   ══════════════════════════════════════════════════════════════════════ */

export const TIERS = ['未开始', '学习中', '已学完'] as const;
export type Tier = (typeof TIERS)[number];

export function toTier(raw: unknown, location = '学习进度'): Tier {
  if (!isTier(raw)) throw new Error(location + ' 的 status 必须为未开始、学习中或已学完。');
  return raw;
}

/** 只校验已存在的行。缺行由大纲的初始快照决定，补课独立从未开始起步。 */
export function checkProgressRows(doc: unknown): void {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('progress.yaml 必须是映射对象。');
  if (Object.hasOwn(doc, 'misconceptions')) throw new Error('progress.yaml 的 misconceptions 已退役，请核对独立误解库。');
  const nodes = (doc as Record<string, unknown>).nodes;
  if (nodes === undefined) return;
  if (!nodes || typeof nodes !== 'object' || Array.isArray(nodes)) throw new Error('progress.yaml 的 nodes 必须是映射对象。');
  for (const [id, row] of Object.entries(nodes)) checkNodeStatus(row, 'progress.yaml 节点 ' + id);
}

export function checkNodeStatus(row: unknown, location: string): void {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(location + ' 必须是映射对象。');
  if (Object.hasOwn(row, 'mastery')) throw new Error(location + ' 的 mastery 已退役。');
  toTier((row as Record<string, unknown>).status, location);
}

export function isTier(raw: unknown): raw is Tier {
  return typeof raw === 'string' && (TIERS as readonly string[]).includes(raw);
}

/* ── 推进 ─────────────────────────────────────────────────────────────── */

export type ProgressEvent =
  | { readonly kind: '开始学习' }
  | { readonly kind: '完成学习' }
  | { readonly kind: '要求复习' };

export interface AdvanceResult {
  from: Tier;
  to: Tier;
  changed: boolean;
  reason: string;
}

/**
 * 三档进度推进（完整闭环，不引入自动验收门禁）：
 * - `开始学习`：未开始 → 学习中；已开始或已学完不动。
 * - `完成学习`：未开始 / 学习中 → 已学完（学生学完课件、完成自测或自行跑完实验并确认完成）；已学完不重复置位。
 * - `要求复习`：已学完 → 学习中（回退复习；未开始与学习中不动）。
 */
export function advance(raw: unknown, event: ProgressEvent): AdvanceResult {
  const from = toTier(raw);
  const step = (to: Tier, reason: string): AdvanceResult => ({ from, to, changed: to !== from, reason });
  switch (event.kind) {
    case '开始学习':
      if (from === '未开始') return step('学习中', '开始学习：未开始 → 学习中');
      return step(from, `已经在「${from}」，不因再次打开而改动`);
    case '完成学习':
      if (from === '已学完') return step(from, '已经是「已学完」，不重复置位');
      return step('已学完', `完成学习：${from} → 已学完`);
    case '要求复习':
      if (from === '已学完') return step('学习中', '要求复习：已学完 → 学习中');
      if (from === '学习中') return step(from, '已经在「学习中」');
      return step(from, '没学过就谈不上复习：未开始不动');
    default:
      return step(from, `不认识的推进事件 ${JSON.stringify((event as { kind?: unknown }).kind)}：状态不动（宁可不动，也不要猜）`);
  }
}
