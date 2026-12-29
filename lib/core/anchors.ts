import { frontMatterEnd } from './format-lex.ts';
import {
  FormatProblems, cmpCodePoints, parseBlocks, pyIsSpace, pyStrip,
  type Block, type FigureBlock, type LessonCtx, type QuizBlock,
} from './format.ts';

/** 四态。判定规则由本模块实现；题库与锚点契约见 `docs/规范/课件内容格式.md`。 */
export type AnchorResolution = 'resolved' | 'stale' | 'ambiguous' | 'missing';

/** 正文里的一条锚点声明（来自 `::: quiz` 块）。 */
export interface DeclaredAnchor {
  /** 锚点文本（已过 Python 的 strip） */
  text: string;
  /** `::: quiz` 的层级，原样 */
  level: string;
  /** 正文行号（1 起） */
  line: number;
}

/** 对账结论里的一条：四态之一 + 认领到的题库键。 */
export interface AnchorMatch {
  text: string;
  level: string;
  line: number;
  resolution: AnchorResolution;
  /** resolved/stale：长度 1；ambiguous：≥2（码位序）；missing：空 */
  keys: string[];
  /** 供界面展示的候选（另外带上行号与题数）；missing 时长度为 0 */
  candidates: { key: string; line: number; count: number }[];
}

/** 题库里没有任何题目位置引用的键。 */
export interface OrphanKey {
  key: string;
  /** 题库文件里的行号（1 起） */
  line: number;
  /** 这个键下有几道题 */
  count: number;
}

export interface AnchorReconciliation {
  anchors: AnchorMatch[];
  /** 题库里没人认领的键，按码位排序 */
  orphans: OrphanKey[];
  /** 与 `orphans` 同源，只是键名数组（旧 payload 的 `orphan_keys`） */
  orphanKeys: string[];
}

/** 阅读器也能打开普通 Markdown。没有元数据时从首行开始扫描。 */
export function bodyStartOf(lines: string[]): number {
  const end = frontMatterEnd(lines);
  return end > 0 ? end + 1 : 0;
}

export interface ReconcileOptions {
  /** 题库文件在报错里显示的名字 */
  poolFile: string;
  /** 题库键 → 它在题库文件里的行号（1 起）；没给就报 1 */
  poolLineOf?: (key: string) => number;
}

export function normalizeAnchor(text: string): string {
  // 按码点过滤，保留全部非空白字符。
  const chars: string[] = [];
  for (const char of text) {
    if (!pyIsSpace(char)) {
      chars.push(char);
    }
  }
  return chars.join("");
}

export function reconcileAnchors(
  declared: readonly DeclaredAnchor[],
  pool: Record<string, unknown>,
  options: ReconcileOptions,
): AnchorReconciliation {
  const poolKeys = Object.keys(pool);
  const exactIndex = new Map<string, string[]>();
  const looseIndex = new Map<string, string[]>();

  // 两套索引分别服务去两端空白与去全部空白匹配，避免逐锚点扫描题库。
  for (const key of poolKeys) {
    const trimmed = pyStrip(key);
    if (trimmed !== "") {
      const bucket = exactIndex.get(trimmed);
      if (bucket) {
        bucket.push(key);
      } else {
        exactIndex.set(trimmed, [key]);
      }
    }

    const loose = normalizeAnchor(key);
    const looseBucket = looseIndex.get(loose);
    if (looseBucket) {
      looseBucket.push(key);
    } else {
      looseIndex.set(loose, [key]);
    }
  }

  const keyInfo = (key: string): OrphanKey => {
    const value: unknown = pool[key];
    return {
      key,
      line: options.poolLineOf?.(key) ?? 1,
      count: Array.isArray(value) ? value.length : 0,
    };
  };

  const used = new Set<string>();
  const anchors = declared.map((anchor) => {
    const text = pyStrip(anchor.text);
    let keys: string[];
    let resolution: "resolved" | "stale" | "ambiguous" | "missing";

    const exactMatches = exactIndex.get(text);
    if (exactMatches) {
      // 排序副本并保留全部原始键，不合并归一化后相同的候选。
      keys = [...exactMatches].sort(cmpCodePoints);
      resolution = keys.length > 1 ? "ambiguous" : "resolved";
    } else {
      const looseMatches = looseIndex.get(normalizeAnchor(text));
      keys = looseMatches ? [...looseMatches].sort(cmpCodePoints) : [];
      resolution =
        keys.length === 0
          ? "missing"
          : keys.length === 1
            ? "stale"
            : "ambiguous";
    }

    for (const key of keys) {
      used.add(key);
    }

    return {
      text,
      level: anchor.level,
      line: anchor.line,
      resolution,
      keys,
      candidates: keys.map(keyInfo),
    };
  });

  // 未被任何锚点命中的题库键按码点顺序输出。
  const orphans = poolKeys
    .filter((key) => !used.has(key))
    .map(keyInfo)
    .sort((left, right) => cmpCodePoints(left.key, right.key));
  const orphanKeys = orphans.map((entry) => entry.key);

  return { anchors, orphans, orphanKeys };
}

// 课件验收和书库索引使用相同的声明顺序。代码块、链接项等叶节点不再展开。
export function lessonReferences(blocks: readonly Block[]) {
  const quizzes: QuizBlock[] = [];
  const figures: FigureBlock[] = [];
  function visit(block: Block): void {
    if (block.kind === 'ul' || block.kind === 'ol') {
      for (const item of block.items) if (item.children) visit(item.children);
    } else if (block.kind === 'directive') {
      if (block.name === 'quiz') quizzes.push(block);
      else if (block.name === 'figure') figures.push(block);
      else if ('body' in block) block.body.forEach(visit);
    }
  }
  blocks.forEach(visit);
  const declared = quizzes.map(({ anchor: text, level, line }) => ({ text, level, line }));
  return { quizzes, figures, declared };
}

export function declaredFromBlocks(blocks: readonly Block[]): DeclaredAnchor[] {
  return lessonReferences(blocks).declared;
}

export function parseAnchors(markdown: string): DeclaredAnchor[] {
  const lines = String(markdown).split('\n');
  const ctx: LessonCtx = {
    file: '',
    problems: new FormatProblems(),
    math: { value: false },
  };
  const { blocks } = parseBlocks(lines, bodyStartOf(lines), lines.length, ctx);
  return declaredFromBlocks(blocks);
}
