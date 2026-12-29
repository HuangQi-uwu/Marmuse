import { formatLessonCode } from './constants.js';
import { uiButton } from './ui-controls.js';
import { icon } from './icons.js';
import { textField } from './ui-fields.js';
import { mathNodes } from './math.js';
import { h, useRef, useState } from './runtime.js';

/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 术语检索与原地编辑（glossary.js）

   职责边界：
     · 术语四档本地检索 `searchGlossary`（复合词拆分、多词子串、紧凑子序列/2-gram、实义字共现）
       及逐条命中高亮渲染 `GlossaryBody`；
     · 术语新增/编辑表单 `GlossaryTermForm`。
   ───────────────────────────────────────────────────────────────────────── */

/* ── 术语归一化与本地检索 ────────────────────────────────────────────────── */

const GLOSSARY_WRAP_RE = /^[\s"'`“”‘’「」『』《》\[\]【】$]+|[\s"'`“”‘’「」『』《》\[\]【】$]+$/g;
const GLOSSARY_PAREN_RE = /^(.+?)[（(]([^）)]+)[）)]$/;
const GLOSSARY_EXPLICIT_SPLIT_RE = /[、/|&·]+|\s+(?:and|or|vs\.?)\s+/i;
const GLOSSARY_CN_CONJ_RE = /(?:以及|[和与及或])/;
const GLOSSARY_STOPWORDS = new Set([...'的了是在和与及或之中上下里个把被用为对从到吗呢吧啊这那一不有可能会都要来去于等而但且']);

function normalizeGlossaryText(text) {
  return String(text == null ? '' : text)
    .replace(GLOSSARY_WRAP_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** 拆解复合术语名：支持括号中英文、显式分隔符（`、` `/` `&` `vs`）及两侧均 ≥ 2 字的中文并列连词。 */
function termNameVariants(termText) {
  const full = normalizeGlossaryText(termText);
  if (!full) return [];
  const seen = new Set([full]);
  const add = (value) => {
    const clean = normalizeGlossaryText(value);
    if (clean && !seen.has(clean)) seen.add(clean);
  };
  const expand = (chunk) => {
    const clean = normalizeGlossaryText(chunk);
    if (!clean) return;
    add(clean);
    const m = GLOSSARY_PAREN_RE.exec(clean);
    if (m) {
      expand(m[1]);
      expand(m[2]);
    }
    const bySep = clean.split(GLOSSARY_EXPLICIT_SPLIT_RE).map((p) => normalizeGlossaryText(p)).filter(Boolean);
    if (bySep.length > 1) {
      for (const piece of bySep) expand(piece);
      return;
    }
    const byConj = clean.split(GLOSSARY_CN_CONJ_RE).map((p) => normalizeGlossaryText(p)).filter(Boolean);
    if (byConj.length > 1 && byConj.every((piece) => [...piece].length >= 2)) {
      for (const piece of byConj) add(piece);
    }
  };
  expand(full);
  return Array.from(seen);
}

function makeBigrams(text) {
  const clean = String(text || '').replace(/\s+/g, '');
  const chars = [...clean];
  if (chars.length < 2) return [];
  const set = new Set();
  for (let i = 0; i < chars.length - 1; i += 1) {
    set.add(chars[i] + chars[i + 1]);
  }
  return Array.from(set);
}

/** 在 `haystack` 中寻找 `needleChars` 的最紧凑顺序子序列（最大跨度 `len + 4`，避免跨段误配）。 */
function findTightSubsequence(needleChars, haystack) {
  if (!needleChars || needleChars.length < 2 || !haystack) return null;
  const hay = [...haystack];
  const nLen = needleChars.length;
  const maxSpan = nLen + 4;
  let bestSpan = Infinity;
  for (let start = 0; start < hay.length; start += 1) {
    if (hay[start] !== needleChars[0]) continue;
    let cursor = start + 1;
    let matched = 1;
    while (matched < nLen && cursor < hay.length && (cursor - start + 1) <= maxSpan) {
      if (hay[cursor] === needleChars[matched]) matched += 1;
      cursor += 1;
    }
    if (matched === nLen) {
      const span = cursor - start;
      if (span < bestSpan) bestSpan = span;
    }
  }
  return bestSpan <= maxSpan ? { span: bestSpan, gap: bestSpan - nLen } : null;
}

/** 去除空白、标点与高频虚词，提取用于兜底共现的实义字集合。 */
function extractContentChars(text) {
  const out = [];
  const seen = new Set();
  for (const ch of [...String(text || '')]) {
    if (!/[\p{L}\p{N}]/u.test(ch) || GLOSSARY_STOPWORDS.has(ch)) continue;
    if (!seen.has(ch)) {
      seen.add(ch);
      out.push(ch);
    }
  }
  return out;
}

/**
 * 本地术语检索（四档梯度排序 + 命中依据联动高亮）：
 *   T1 精确 / 中英括号 / 并列子术语命中（如「特征值」或「Eigenvalue」命中「特征值（Eigenvalue）」）
 *   T2 连续子串与空格多词命中（term > def）
 *   T3 紧凑顺序子序列（如「排序」命中「排好序」）与 2-gram 重叠
 *   T4 去停用字后实义字全共现兜底（≥ 2 个实义字全部出现在同一词条内）
 */
export function searchGlossary(groups, rawQuery) {
  const filled = (groups || []).filter((group) => (group.terms || []).length > 0);
  const total = filled.reduce((n, g) => n + g.terms.length, 0);
  const trimmed = String(rawQuery == null ? '' : rawQuery).trim();
  const normalized = normalizeGlossaryText(trimmed);
  if (!normalized) {
    return { query: '', tokens: [], total, items: null };
  }
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const compactQuery = normalized.replace(/\s+/g, '');
  const queryChars = [...compactQuery];
  const queryBigrams = makeBigrams(compactQuery);
  const contentChars = extractContentChars(compactQuery);
  const scored = [];
  let order = 0;

  for (const group of filled) {
    for (const term of group.terms) {
      order += 1;
      const termNorm = normalizeGlossaryText(term.term);
      const defNorm = normalizeGlossaryText(term.def);
      const combined = termNorm + ' ' + defNorm;
      const variants = termNameVariants(term.term);
      let score = 0;
      let tokenHits = 0;
      const hitTokens = new Set();

      // T1: 精确词条 / 中英括号 / 并列子术语精确命中
      if (termNorm === normalized) {
        score += 130;
        hitTokens.add(normalized);
      } else if (variants.includes(normalized)) {
        score += 115;
        hitTokens.add(normalized);
      }

      // T2: 连续子串与空格多词命中
      if (termNorm.includes(normalized)) { score += 75; hitTokens.add(normalized); }
      if (defNorm.includes(normalized)) { score += 36; hitTokens.add(normalized); }

      for (let i = 0; i < tokens.length; i += 1) {
        const tok = tokens[i];
        let matched = false;
        if (termNorm.includes(tok)) { score += 26; matched = true; }
        if (defNorm.includes(tok)) { score += 10; matched = true; }
        if (matched) {
          tokenHits += 1;
          hitTokens.add(tok);
        }
      }
      if (tokens.length > 1 && tokenHits === tokens.length) score += 28;

      // T3: 紧凑顺序子序列 + 2-gram 重叠
      if (queryChars.length >= 2) {
        const subTerm = !termNorm.includes(compactQuery) ? findTightSubsequence(queryChars, termNorm) : null;
        const subDef = !defNorm.includes(compactQuery) ? findTightSubsequence(queryChars, defNorm) : null;
        if (subTerm) score += Math.max(22, 42 - subTerm.gap * 4);
        if (subDef) score += Math.max(12, 22 - subDef.gap * 2);
        if (subTerm || subDef) {
          for (const ch of queryChars) hitTokens.add(ch);
        }
      }

      if (queryBigrams.length >= 2) {
        const headBigrams = new Set(makeBigrams(termNorm));
        const defBigrams = new Set(makeBigrams(defNorm));
        let headOverlap = 0;
        let defOverlap = 0;
        const matchedBigrams = [];
        for (let i = 0; i < queryBigrams.length; i += 1) {
          const bg = queryBigrams[i];
          const inHead = headBigrams.has(bg);
          const inDef = defBigrams.has(bg);
          if (inHead) headOverlap += 1;
          if (inDef) defOverlap += 1;
          if (inHead || inDef) matchedBigrams.push(bg);
        }
        const headRatio = headOverlap / queryBigrams.length;
        const defRatio = defOverlap / queryBigrams.length;
        if (tokenHits > 0) {
          score += Math.round(headRatio * 20 + defRatio * 12);
        } else if (headOverlap >= 1 && (headOverlap >= 2 || headRatio >= 0.4)) {
          score += Math.max(14, Math.round(headRatio * 28));
        } else if (defOverlap >= 2 || (defOverlap >= 1 && defRatio >= 0.5)) {
          score += Math.max(12, Math.round(defRatio * 20));
        }
        if (matchedBigrams.length && (headOverlap >= 1 || defOverlap >= 2)) {
          for (const bg of matchedBigrams) hitTokens.add(bg);
        }
      }

      // T4: 去停用字后实义字 100% 共现兜底
      if (score === 0 && contentChars.length >= 2) {
        const allPresent = contentChars.every((ch) => combined.includes(ch));
        if (allPresent) {
          const inHead = contentChars.some((ch) => termNorm.includes(ch));
          score = 10 + Math.min(8, contentChars.length * 2) + (inHead ? 4 : 0);
          for (const ch of contentChars) hitTokens.add(ch);
        }
      }

      if (score > 0 && combined.trim()) {
        scored.push({
          term,
          groupTitle: group.title || '',
          score,
          order,
          highlightTokens: hitTokens.size ? Array.from(hitTokens) : tokens,
        });
      }
    }
  }

  scored.sort((a, b) => (b.score - a.score) || (a.order - b.order));
  return { query: trimmed, tokens, total, items: scored };
}

function highlightTextFragment(text, tokens, keyPrefix) {
  const source = String(text == null ? '' : text);
  if (!source || !tokens || !tokens.length) return source;
  const escaped = tokens
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .filter(Boolean);
  if (!escaped.length) return source;
  const re = new RegExp('(' + escaped.join('|') + ')', 'gi');
  const parts = source.split(re);
  if (parts.length <= 1) return source;
  return parts.map((part, idx) => (idx % 2 === 1
    ? h('mark.mm-glossary-hit', { key: keyPrefix + '-h-' + idx }, part)
    : part));
}

function renderGlossaryRich(text, tokens, keyPrefix) {
  const source = String(text == null ? '' : text);
  if (!source) return null;
  if (source.includes('$')) {
    const nodes = mathNodes(source, keyPrefix);
    if (!tokens || !tokens.length) return nodes;
    return (Array.isArray(nodes) ? nodes : [nodes]).map((node, idx) => (typeof node === 'string'
      ? highlightTextFragment(node, tokens, keyPrefix + '-m-' + idx)
      : node));
  }
  return highlightTextFragment(source, tokens, keyPrefix);
}

/* ── 术语表、误解记录与学习记录渲染 ──────────────────────────────────────── */

/** 非受控术语编辑/新建表单：输入期间零 React 重渲染。 */
export function GlossaryTermForm({ initial = null, busy = false, onCancel, onSubmit }) {
  const termRef = useRef(null);
  const defRef = useRef(null);
  const sourceRef = useRef(null);
  const initCan = Boolean((initial?.term || '').trim() && (initial?.def || '').trim());
  const canRef = useRef(initCan);
  const [canSave, setCanSave] = useState(initCan);

  function syncCan() {
    const next = Boolean((termRef.current?.value || '').trim() && (defRef.current?.value || '').trim());
    if (next !== canRef.current) {
      canRef.current = next;
      setCanSave(next);
    }
  }

  return h('div.mm-term__form', { role: 'form', 'aria-label': initial ? '编辑术语' : '添加术语' },
    h('input.mm-field.mm-term__input', {
      ref: termRef,
      type: 'text',
      defaultValue: initial?.term || '',
      maxLength: 80,
      disabled: busy,
      placeholder: '中英双语术语名，如：特征值（Eigenvalue）',
      'aria-label': '术语名称',
      onInput: syncCan,
    }),
    textField({
      ref: defRef,
      className: 'mm-term__textarea',
      rows: 3,
      defaultValue: initial?.def || '',
      maxLength: 600,
      disabled: busy,
      placeholder: '1–2 句准确定义（支持 $行内公式$）',
      'aria-label': '术语定义',
      onInput: syncCan,
    }),
    h('input.mm-field.mm-term__input', {
      ref: sourceRef,
      type: 'text',
      defaultValue: initial?.source || '',
      maxLength: 120,
      disabled: busy,
      placeholder: '定义依据，如：同济线代 / 本课正文（选填）',
      'aria-label': '定义依据',
    }),
    h('div.mm-term__form-actions', null,
      uiButton({ variant: 'ghost', disabled: busy, onClick: onCancel }, '取消'),
      uiButton({
        variant: 'primary',
        disabled: busy || !canSave,
        onClick: () => {
          const term = (termRef.current?.value || '').trim();
          const def = (defRef.current?.value || '').trim();
          if (!term || !def) return;
          onSubmit({
            term,
            def,
            source: (sourceRef.current?.value || '').trim(),
          });
        },
      }, busy ? '保存中…' : '保存')));
}

function renderTermItem({
  term, groupTitle, hl, key, prefix, nodesById, onJumpLesson,
  editingTerm, confirmDelete, busy, onStartEdit, onSaveEdit, onCancelEdit, onAskDelete, onConfirmDelete, onCancelDelete,
}) {
  const isEditing = editingTerm && editingTerm === term.term;
  const isConfirming = confirmDelete && confirmDelete === term.term;
  const targetNode = term.node && nodesById ? nodesById.get(term.node) : null;
  const hasMeta = !!(targetNode || term.source);

  return h('div', {
    className: hl ? 'mm-term mm-term--hit' : 'mm-term',
    key,
    'data-proto': 'glossary-item',
  },
  isEditing
    ? h(GlossaryTermForm, {
      key: 'edit-' + term.term,
      initial: term,
      busy,
      onCancel: onCancelEdit,
      onSubmit: form => onSaveEdit(term.term, form),
    })
    : [
      h('div.mm-term__head', { key: 'head' },
        h('b', null, renderGlossaryRich(term.term, hl, prefix + '-t')),
        groupTitle && groupTitle !== '术语' ? h('span', { className: 'mm-meta' }, groupTitle) : null,
        (onStartEdit || onAskDelete) ? h('span.mm-term__ops', null,
          onStartEdit ? uiButton({
            variant: 'ghost',
            className: 'mm-term__op',
            disabled: busy,
            title: '编辑术语',
            'aria-label': '编辑术语 ' + term.term,
            onClick: () => onStartEdit(term.term),
          }, icon('edit', 13)) : null,
          onAskDelete ? uiButton({
            variant: 'ghost',
            className: 'mm-term__op mm-term__op--danger',
            disabled: busy,
            title: '删除术语',
            'aria-label': '删除术语 ' + term.term,
            onClick: () => onAskDelete(isConfirming ? '' : term.term),
          }, icon('trash', 13)) : null) : null),
      h('p', { key: 'def' }, renderGlossaryRich(term.def, hl, prefix + '-d')),
      hasMeta ? h('div.mm-term__meta', { key: 'meta' },
        targetNode && onJumpLesson ? h('button.mm-term__jump', {
          type: 'button',
          'data-proto': 'glossary-jump',
          title: '跳到首次定义该术语的课程：' + targetNode.title,
          onClick: () => onJumpLesson(targetNode.id),
        }, '见 ', targetNode.number ? formatLessonCode(targetNode.number, '') + ' ' : '', targetNode.title) : null,
        term.source ? h('span.mm-term__source', null, '依据：' + term.source) : null) : null,
      isConfirming ? h('div.mm-term__confirm', { key: 'confirm', role: 'group', 'aria-label': '确认删除术语' },
        h('span', null, '删除「' + term.term + '」？'),
        h('div.mm-term__confirm-ops', null,
          uiButton({ variant: 'primary', disabled: busy, onClick: () => onConfirmDelete(term.term) }, '删除'),
          uiButton({ variant: 'ghost', disabled: busy, onClick: onCancelDelete }, '取消'))) : null,
    ]);
}

/** 术语表主体：支持空态、全量分组展示、搜索命中高亮、出处跳课与原地编辑/删除。 */
export function GlossaryBody({
  groups, query = '', result, nodes = null, onJumpLesson = null,
  editingTerm = '', confirmDelete = '', busy = false,
  onStartEdit = null, onSaveEdit = null, onCancelEdit = null,
  onAskDelete = null, onConfirmDelete = null, onCancelDelete = null,
}) {
  const filled = (groups || []).filter((group) => (group.terms || []).length > 0);
  if (filled.length === 0) return h('div', { className: 'mm-meta' }, '这个科目的 GLOSSARY.md 里还没有词条。');
  const nodesById = Array.isArray(nodes) && nodes.length
    ? new Map(nodes.filter(n => n && n.id).map(n => [n.id, n]))
    : null;
  const shared = {
    nodesById, onJumpLesson, editingTerm, confirmDelete, busy,
    onStartEdit, onSaveEdit, onCancelEdit, onAskDelete, onConfirmDelete, onCancelDelete,
  };
  const searched = result || (query && String(query).trim() ? searchGlossary(filled, query) : null);
  if (searched && searched.items) {
    if (searched.items.length === 0) {
      return h('div', { className: 'mm-meta', 'data-proto': 'glossary-empty-search' },
        '本地术语表里没有匹配「' + searched.query + '」的词条。');
    }
    return searched.items.map(({ term, groupTitle, highlightTokens }, index) => renderTermItem({
      ...shared,
      term,
      groupTitle,
      hl: highlightTokens || searched.tokens,
      key: term.term + '-' + index,
      prefix: 'gs-' + index,
    }));
  }
  return filled.map((group, gi) => h('div', { key: gi },
    h('div', { className: 'mm-left__title' }, h('b', null, group.title)),
    group.terms.map((term, ti) => renderTermItem({
      ...shared,
      term,
      groupTitle: '',
      hl: null,
      key: term.term + '-' + ti,
      prefix: 'g-' + gi + '-' + ti,
    }))));
}
