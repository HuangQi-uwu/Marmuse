// 科目术语表（GLOSSARY.md）的纯解析、序列化、增量校验与去重合并。此模块不读盘。
import { pyRstrip } from './text.ts';
import { pyStrip } from './yaml.ts';

export interface GlossaryTerm {
  term: string;
  def: string;
  /** 首次定义所属的节点 id（可选，如 `eig.intro`）。 */
  node?: string;
  /** 简明定义依据（可选，如 `同济线代`、`MDN 官方文档`、`本课正文`）。 */
  source?: string;
}

export interface GlossaryGroup {
  title: string;
  terms: GlossaryTerm[];
}

export interface GlossaryDocument {
  title: string;
  intro: string[];
  groups: GlossaryGroup[];
}

export interface GlossaryDeltaTerm {
  term: string;
  def: string;
  source?: string;
}

const MAX_DELTA_TERMS = 12;
const MAX_TOTAL_TERMS = 400;
const NODE_ID_RE = /^[a-z0-9]+([.-][a-z0-9]+)*$/;

function splitLines(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

export function glossaryTermKey(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** 去掉末尾中英文括号别名后的主词键，用于合并「特征值」与「特征值（Eigenvalue）」。 */
export function glossaryBaseKey(value: string): string {
  const full = glossaryTermKey(value);
  const stripped = full.replace(/\s*[（(][^）)]+[）)]\s*$/, '').trim();
  return stripped || full;
}

function sameTermIdentity(a: string, b: string): boolean {
  const ka = glossaryTermKey(a);
  const kb = glossaryTermKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  return glossaryBaseKey(ka) === glossaryBaseKey(kb);
}

/** 解析完整 GLOSSARY.md（保留标题、前言与全部 `## 分组`，向后兼容不含 `_From_`/`_Source_` 的旧文件）。 */
export function parseGlossaryDocument(markdown: string): GlossaryDocument {
  let title = '';
  const intro: string[] = [];
  const groups: GlossaryGroup[] = [];
  let current: GlossaryGroup | null = null;
  let term: GlossaryTerm | null = null;
  let seenMeta = false;

  for (const raw of splitLines(markdown)) {
    const line = pyRstrip(raw);
    if (current === null && !line.startsWith('## ')) {
      if (!title && line.startsWith('# ')) {
        title = pyStrip(line.slice(2));
      } else {
        intro.push(line);
      }
      continue;
    }
    if (line.startsWith('## ')) {
      current = { title: pyStrip(line.slice(3)), terms: [] };
      groups.push(current);
      term = null;
      seenMeta = false;
    } else if (line.startsWith('**') && line.includes('**:') && current !== null) {
      const split = line.slice(2).indexOf('**:');
      term = {
        term: pyStrip(line.slice(2, 2 + split)),
        def: pyStrip(line.slice(2 + split + 3)),
      };
      current.terms.push(term);
      seenMeta = false;
    } else if (line.startsWith('_Avoid_:') && term !== null) {
      // 历史旧文件可能保留 _Avoid_ 行：静默跳过，不再保留或写回
      seenMeta = true;
    } else if (line.startsWith('_From_:') && term !== null) {
      const node = pyStrip(line.slice(7));
      if (node) term.node = node;
      seenMeta = true;
    } else if (line.startsWith('_Source_:') && term !== null) {
      const source = pyStrip(line.slice(9));
      if (source) term.source = source;
      seenMeta = true;
    } else if (line !== '' && term !== null && !seenMeta) {
      // 元信息行之前的续行都算释义（释义折行的情况）
      term.def = pyStrip(term.def + ' ' + pyStrip(line));
    }
  }

  while (intro.length && intro[0] === '') intro.shift();
  while (intro.length && intro[intro.length - 1] === '') intro.pop();
  return { title, intro, groups };
}

/** GLOSSARY.md 按 `## 分组` + `**中英词条**: 释义` + `_From_`/`_Source_` 解析（静默跳过历史 `_Avoid_` 行）。 */
export function parseGlossary(markdown: string): GlossaryGroup[] {
  return parseGlossaryDocument(markdown).groups;
}

export function renderGlossaryMarkdown(doc: GlossaryDocument, fallbackSubject = ''): string {
  const lines: string[] = [];
  const heading = doc.title.trim() || `${fallbackSubject || '科目'} Glossary`;
  lines.push(`# ${heading}`);
  if (doc.intro.length) {
    lines.push('', ...doc.intro);
  } else {
    lines.push('', '> 课件正文与配图用词以本清单为准。开课时写入核心译名骨架，后续每课发布自动增量沉淀。');
  }
  const groups = doc.groups.length ? doc.groups : [{ title: '术语', terms: [] }];
  for (const group of groups) {
    lines.push('', `## ${group.title || '术语'}`);
    for (const item of group.terms) {
      lines.push('', `**${item.term.trim()}**:`);
      lines.push(item.def.trim());
      if (item.node && item.node.trim()) lines.push(`_From_: ${item.node.trim()}`);
      if (item.source && item.source.trim()) lines.push(`_Source_: ${item.source.trim()}`);
    }
  }
  return lines.join('\n') + '\n';
}

function cleanSingleLine(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  if (value.includes('\0')) return null;
  const text = value.replace(/\s+/g, ' ').trim();
  if (text.length > maxLen) return null;
  return text;
}

/** 校验并解析单课交付的可选术语增量文件（`lessons/<stem>.glossary.json`）。 */
export function parseGlossaryDelta(rawText: string): { ok: true; terms: GlossaryDeltaTerm[] } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    return { ok: false, error: `术语增量 JSON 无法解析：${error instanceof Error ? error.message : String(error)}` };
  }
  const list = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { terms?: unknown }).terms)
      ? (parsed as { terms: unknown[] }).terms
      : null);
  if (!list) return { ok: false, error: '术语增量文件顶层必须是数组或含 terms 数组的对象。' };
  if (list.length > MAX_DELTA_TERMS) return { ok: false, error: `单课术语增量最多 ${MAX_DELTA_TERMS} 条，请只保留本课新引入的核心术语。` };
  const terms: GlossaryDeltaTerm[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: `第 ${i + 1} 条术语格式不正确，需为对象。` };
    }
    const row = raw as Record<string, unknown>;
    const term = cleanSingleLine(row.term, 80);
    if (!term || term.includes('**:')) return { ok: false, error: `第 ${i + 1} 条术语缺少有效 term（1–80 字）。` };
    const def = cleanSingleLine(row.def, 600);
    if (!def) return { ok: false, error: `术语「${term}」缺少有效 def（1–600 字）。` };
    const source = row.source === undefined || row.source === null ? '' : cleanSingleLine(row.source, 120);
    if (source === null) return { ok: false, error: `术语「${term}」的 source 需为 120 字以内文本。` };
    terms.push({ term, def, ...(source ? { source } : {}) });
  }
  return { ok: true, terms };
}

/** 将单课新术语确定性去重合并进 GLOSSARY.md：已有词条只补缺不粗暴覆盖，新词条附加出自节点与依据。 */
export function mergeGlossaryEntries(
  existingMarkdown: string,
  subjectName: string,
  additions: readonly GlossaryDeltaTerm[],
  defaultNodeId = '',
): { markdown: string; added: number; enriched: number } {
  const doc = parseGlossaryDocument(existingMarkdown);
  if (!doc.groups.length) doc.groups.push({ title: '术语', terms: [] });
  const targetGroup = doc.groups.find(group => group.title === '术语') ?? doc.groups[0];
  const allTerms = () => doc.groups.flatMap(group => group.terms);
  const node = defaultNodeId && NODE_ID_RE.test(defaultNodeId) ? defaultNodeId : '';

  let added = 0;
  let enriched = 0;
  for (const incoming of additions) {
    const existing = allTerms().find(item => sameTermIdentity(item.term, incoming.term));
    if (existing) {
      let changed = false;
      if (!existing.node && node) { existing.node = node; changed = true; }
      if (!existing.source && incoming.source) { existing.source = incoming.source; changed = true; }
      // 若开课骨架只写了纯中文名，而单课补上了中英对照（如「特征值（Eigenvalue）」），温和补全词头
      if (glossaryBaseKey(existing.term) === glossaryBaseKey(incoming.term)
        && !/[（(]/.test(existing.term) && /[（(]/.test(incoming.term)) {
        existing.term = incoming.term;
        changed = true;
      }
      if (changed) enriched += 1;
      continue;
    }
    if (allTerms().length >= MAX_TOTAL_TERMS) break;
    targetGroup.terms.push({
      term: incoming.term,
      def: incoming.def,
      ...(node ? { node } : {}),
      ...(incoming.source ? { source: incoming.source } : {}),
    });
    added += 1;
  }

  return {
    markdown: renderGlossaryMarkdown(doc, subjectName),
    added,
    enriched,
  };
}
