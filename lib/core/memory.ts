import { splitLines } from './text.ts';
// MEMORY.yaml 是工作方法笔记，允许手写列表和散文，仅供核对。教学上下文使用独立的学习观察。
/** 记忆的两种归属：共享记忆（工作区根的 `.learning/` 下）与科目记忆（科目目录下）。 */
export type MemoryKind = 'shared' | 'subject';

/** 两份记忆都叫这个名字（位置不同，路径见「文件归属」）。 */
export const MEMORY_FILE = 'MEMORY.yaml';

/** 已退役的画像节仅用于拒绝输入，不读取或转换其内容。 */
const RETIRED_MEMORY_SECTIONS = ['我是谁', '教学偏好', '学习习惯'] as const;

/** 角色攒下的干活笔记：一条 = 中文键 + 内容，**永不进上下文**。 */
export const ACCUMULATION_SECTION = '积累';

/** 每类记忆按规范该有的节（顺序即规范顺序）。 */
export const MEMORY_SECTIONS: Record<MemoryKind, readonly string[]> = {
  shared: [ACCUMULATION_SECTION],
  subject: [ACCUMULATION_SECTION],
};

/** 记忆里的一条：中文键 + 内容。列表项没有键，键就是空串。 */
export interface MemoryEntry {
  /** 键（`积累` 里那一行冒号前的词）；列表项之类没有键的条目是空串。 */
  key: string;
  /** 内容原文（键下面缩进更深的行按原样接起来；空的一律不算条目）。 */
  content: string;
  /** 键（或列表项）那一行的 1 起行号，与校验器的 `line` 口径一致。 */
  line: number;
}

/** 一节：标题行、行号范围、条目、以及这一节的原文。 */
export interface MemorySectionView {
  /** 一级键的键名（去掉两端空白与包裹的引号）。 */
  heading: string;
  /** 标题行的 1 起行号。 */
  from: number;
  /** 下一节标题之前的最后一行（含）的 1 起行号；本节是最后一节时就是文件末行。
   *  这是**文件里的事实**（下一节从哪一行开始），与「哪几行算这一节的内容」不是一回事——
   *  正文的边界见 `text`。 */
  to: number;
  /** 这一节里有内容的条目（空列表、空映射都不算）。 */
  entries: MemoryEntry[];
  /** 这一节的原文：标题行 + 正文，止于最后一个非空非注释行（下一节标题上方的注释块属于
   *  下一节，见下面 `text` 那一步的注释）。 */
  text: string;
}

/** 一份记忆文件的判读结果。 */
export interface MemoryFileView {
  /** 文件在盘上（这次调用真的拿到了文本）。 */
  present: boolean;
  /** 文件里出现的节，按文件顺序。 */
  sections: MemorySectionView[];
  /** 规范里有、这份文件里没有的节名（按规范顺序）。 */
  missing: string[];
  /** 文件里有、规范里没有的节名（按文件顺序）——节名完整性两个方向都要判。 */
  unknown: string[];
  /** 一条内容都没有——`present:true` 时就是「空骨架」（模板预置的那种），`present:false` 也是 true。 */
  empty: boolean;
  /** 这一份文件里的 `积累` 条目。 */
  accumulations: MemoryEntry[];
}

/** 一条带出处的 `积累` 条目。 */
export interface AccumulationEntry extends MemoryEntry {
  /** 这一条来自哪份记忆。 */
  from: MemoryKind;
}

/** 两份记忆的判读结果。 */
export interface MemoryReport {
  shared: MemoryFileView;
  subject: MemoryFileView;
  /** 两份记忆的全部 `积累` 条目：共享在前、科目在后，各自按文件顺序。 */
  accumulations: AccumulationEntry[];
  /** 两份都一条内容都没有。 */
  empty: boolean;
}

/** 两份记忆的文本；读不到就传 `null`／`undefined`（那是「没有这份记忆」，不是错误）。 */
export interface MemoryTexts {
  shared?: string | null;
  subject?: string | null;
}

// 顶层和条目共用键语法，值中的 URL 不能截成新键。
const field = /^([^\s#:][^:]*?)\s*:(?:[ \t](.*))?$/;
const list = /^[-*+]\s+(.+)$/;
const emptyOrBlock = /^(?:\[\s*\]|\{\s*\}|null|~|''|""|Null|NULL|[|>][+-]?\d*)?$/;
const retired = new Set<string>(RETIRED_MEMORY_SECTIONS);

function keyOf(value: string) {
  return value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

// 单次顺序读取。条目的首行负责定位，后续缩进文本仅归入未填写行内值的键。
export function readMemoryFile(kind: MemoryKind, text?: string | null): MemoryFileView {
  const lines = typeof text === 'string' ? splitLines(text.replace(/^\uFEFF/, '')) : [];
  const sections: MemorySectionView[] = [];
  let section: MemorySectionView | undefined;
  let level: number | undefined;
  let pending: MemoryEntry | undefined;
  let end = 0;

  function close(to: number) {
    if (!section) return;
    section.to = to;
    section.text = lines.slice(section.from - 1, end).join('\n');
  }

  for (const [index, raw] of lines.entries()) {
    const value = raw.trim();
    if (!value || value.startsWith('#')) continue;
    const indent = raw.length - raw.trimStart().length;
    const pair = field.exec(value);
    const line = index + 1;
    if (indent === 0 && pair) {
      close(index);
      const heading = keyOf(pair[1]);
      if (retired.has(heading)) {
        throw new Error(`${MEMORY_FILE}:${line} 画像节「${heading}」已退役，请核对归档，原文件未改动。`);
      }
      section = { heading, from: line, to: line, entries: [], text: '' };
      sections.push(section);
      level = undefined;
      pending = undefined;
      end = line;
      continue;
    }
    if (!section) continue;
    end = line;
    level ??= indent;
    const bullet = list.exec(value);
    if (indent !== level) {
      if (indent < level) pending = undefined;
      if (pending) {
        if (!pending.content) section.entries.push(pending);
        pending.content += (pending.content ? '\n' : '') + (bullet?.[1] ?? value);
      }
      continue;
    }
    pending = undefined;
    if (bullet || !pair) {
      section.entries.push({ key: '', content: bullet?.[1] ?? value, line });
      continue;
    }
    const key = keyOf(pair[1]);
    const content = pair[2]?.trim() ?? '';
    if (emptyOrBlock.test(content)) pending = { key, content: '', line };
    else section.entries.push({ key, content, line });
  }
  close(lines.length);
  const expected = MEMORY_SECTIONS[kind];
  const headings = sections.map(section => section.heading);
  return {
    present: typeof text === 'string', sections,
    missing: expected.filter(name => !headings.includes(name)),
    unknown: headings.filter(name => !expected.includes(name)),
    empty: sections.every(section => !section.entries.length),
    accumulations: sections.flatMap(section => section.heading === ACCUMULATION_SECTION ? section.entries : []),
  };
}

export function readMemory(texts: MemoryTexts = {}): MemoryReport {
  const shared = readMemoryFile('shared', texts.shared);
  const subject = readMemoryFile('subject', texts.subject);
  const sources = { shared, subject };
  const accumulations = (['shared', 'subject'] as const).flatMap(from =>
    sources[from].accumulations.map(item => ({ ...item, from })));
  return { ...sources, accumulations, empty: shared.empty && subject.empty };
}
