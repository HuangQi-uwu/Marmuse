import { uiButton } from './ui-controls.js';
import { textField } from './ui-fields.js';
import { useModalDialog } from './ui-dialog.js';
import { h, useState, useEffect, useRef, useMemo } from './runtime.js';
import { parseLesson } from './markdown.js';
import { Block } from './block-render.js';
import { mathParagraphs } from './math.js';
import { inlineNodes } from './inline-render.js';
import { extractDocumentModel } from './annotations-dom.js';
import { resolveAnchor } from './annotations-kernel.js';

// 按语义块对齐，忽略解析器行号。超长课件限制矩阵大小，回退到分组展示。
function blockKey(block) {
  return JSON.stringify(block, (key, value) => ['line', 'figureNo', 'quizIndex'].includes(key) ? undefined : value);
}
function pairedBlocks(left, right) {
  const a = left.map(blockKey), b = right.map(blockKey);
  const matches = [];
  if (a.length * b.length <= 1200000) {
    const lengths = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
      lengths[i][j] = a[i] === b[j] ? 1 + lengths[i + 1][j + 1] : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
    let i = 0, j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) matches.push([i++, j++]);
      else if (lengths[i + 1][j] >= lengths[i][j + 1]) i++;
      else j++;
    }
  }
  const changes = [];
  let i = 0, j = 0;
  for (const [x, y] of matches.concat([[a.length, b.length]])) {
    while (i < x || j < y) {
      const old = i < x ? left[i++] : null, next = j < y ? right[j++] : null;
      if (old && next && blockKey(old) === blockKey(next)) continue;
      const labels = { math: '公式', table: '表格', code: '代码', figure: '配图', heading: '标题', quiz: '练习位置', meta: '课件信息' };
      const kind = (next || old).type;
      changes.push({ old, next, title: (old && next ? '修改' : old ? '删除' : '新增') + (labels[kind] || '正文') });
    }
    i = x + 1; j = y + 1;
  }
  return changes;
}

function questionRows(pool) {
  return Object.entries(pool).flatMap(([anchor, group]) => Array.isArray(group) ? group.map((q, index) => ({
    key: anchor + '#' + index, title: anchor + ' · 第 ' + (index + 1) + ' 题', q,
  })) : []);
}
function revisionChanges(before, after, mapping) {
  const parse = data => {
    const lesson = parseLesson(data.markdown.replace(/\r\n/g, '\n'));
    return [{ type: 'meta', values: lesson.meta }, ...lesson.blocks];
  };
  const changes = pairedBlocks(parse(before), parse(after));
  const old = questionRows(JSON.parse(before.quiz || '{}'));
  const next = questionRows(JSON.parse(after.quiz || '{}'));
  const taken = new Set(Object.values(mapping));
  const remaining = new Map(next.filter(q => !taken.has(q.key)).map(q => [q.key, q]));
  for (const row of old) {
    if (Object.hasOwn(mapping, row.key)) continue;
    const match = remaining.get(row.key);
    remaining.delete(row.key);
    changes.push({ question: true, title: (match ? '修改' : '删除') + row.title, key: row.key, old: row.q, next: match?.q });
  }
  for (const row of remaining.values()) changes.push({ question: true, title: '新增' + row.title, next: row.q });
  return changes;
}

function questionPreview(q, other) {
  const labels = { kind: '题型', q: '题目', opts: '选项', ans: '正确答案', why: '解析', ref: '参考答案',
    reference: '参考答案', criteria: '判分要点', answer: '答案', predict: '预测', verify: '验证' };
  return h('div.mm-proof__question', null, Object.entries(q).map(([key, value]) => {
    const different = other && JSON.stringify(other[key]) !== JSON.stringify(value);
    const text = key === 'ans' && Number.isInteger(value) ? String.fromCharCode(65 + value) : value;
    return h('div', { key }, h('small', null, (labels[key] || key) + (different ? ' · 已变更' : '')),
      (Array.isArray(text) ? text : [text]).map((item, i) => h('div', {
        key: i, className: different && (!Array.isArray(text) || other[key]?.[i] !== item) ? 'mm-proof__mark' : '',
      }, mathParagraphs((key === 'opts' ? String.fromCharCode(65 + i) + '. ' : '')
        + (typeof item === 'object' ? JSON.stringify(item) : String(item)), key + i))));
  }));
}

function proofBlock(block, ctx, other) {
  if (block.type === 'meta') return h('div', null, Object.entries(block.values).map(([key, text]) =>
    h('div', { key }, key === 'goal' ? '目标　' : key === 'title' ? '标题　' : key + '　', inlineNodes(text, key))));
  if (block.type === 'code' && other?.type === 'code') {
    const lines = other.code.split('\n'), here = block.code.split('\n');
    const visible = new Set();
    for (let i = 0; i < Math.max(lines.length, here.length); i++) {
      if (lines[i] !== here[i]) for (let j = i - 2; j <= i + 2; j++) visible.add(j);
    }
    return h('div', null, block.lang, h('pre', null, here.map((line, i) => {
      if (visible.size && !visible.has(i)) return !i || visible.has(i - 1) ? h('div', { key: i }, '…') : null;
      return h('div', { key: i, className: line !== lines[i] ? 'mm-proof__mark' : '' }, (i + 1) + '　' + line);
    })), block.caption);
  }
  if (block.type === 'table' && other?.type === 'table') {
    const rows = [other.head, ...other.rows];
    return h('div.mm-table-wrap', null, h('table.mm-table', null, h('tbody', null,
      [block.head, ...block.rows].map((row, i) => h('tr', { key: i }, row.map((cell, j) => h(i ? 'td' : 'th',
        { key: j, className: cell !== rows[i]?.[j] ? 'mm-proof__mark' : '' }, inlineNodes(cell, 'cell-' + j))))))));
  }
  return h(Block, { block, ctx });
}

function proofPair(change, ctx) {
  const { old, next, question } = change;
  if (!question && old?.type === 'para' && next?.type === 'para' && !/[$*_\x60[\]\\]/.test(old.text + next.text)) {
    const a = Array.from(old.text), b = Array.from(next.text);
    let i = 0, j = 0;
    while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
    while (j < Math.min(a.length, b.length) - i && a[a.length - j - 1] === b[b.length - j - 1]) j++;
    if (i + j > Math.max(a.length, b.length) / 2) return h('p', null, a.slice(0, i).join(''),
      h('del', null, a.slice(i, a.length - j).join('')), h('ins', null, b.slice(i, b.length - j).join('')),
      a.slice(a.length - j).join(''));
  }
  return h('div.mm-proof__pair', null, [old, next].map((part, i) => !part ? null :
    h('div', { key: i, className: i ? 'mm-proof__new' : 'mm-proof__old' },
      h('b', null, i ? '+ 新版' : '− 当前版'),
      question ? questionPreview(part, i ? old : next) : proofBlock(part, ctx, i ? old : next))));
}

function proofRecords(count, tier = true) {
  return count.highlights + ' 条高亮（含 ' + count.notes + ' 条注释） · ' + count.answers + ' 道已答题 · '
    + count.drafts + ' 份草稿' + (tier ? ' · ' + count.tier : '');
}

// 输入反馈时仅更新编辑区，避免重新生成整篇对照稿。
function ProofFeedback({ append, request, blocked, action }) {
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    append.current = setFeedback;
    return () => { append.current = null; };
  }, [append]);
  return h('div', null,
    textField({ rows: 4, maxLength: 4000, value: feedback,
      placeholder: '还有哪里需要修改？', 'aria-label': '补充修订意见', onChange: e => setFeedback(e.target.value) }),
    action('基于草稿继续修订', () => request('refine', false, { note: feedback.trim() }), !feedback.trim() || blocked));
}

export function RevisionPreview({ preview, job, subject, node, docRef, request, busy, blocked, error }) {
  const { impact, before, after } = preview;
  const { reset, from, to, scale, mapping } = impact;
  const [full, setFull] = useState(reset);
  const [open, setOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const append = useRef(null);
  const [index, setIndex] = useState(0);
  const [unresolved, setUnresolved] = useState([]);
  const dialog = useModalDialog(open);
  const manuscript = useRef(null), rows = useRef([]);
  const changes = useMemo(() => revisionChanges(before, after, mapping), [preview]);
  const draft = useMemo(() => parseLesson(after.markdown.replace(/\r\n/g, '\n')), [after]);
  const questions = useMemo(() => questionRows(JSON.parse(after.quiz || '{}')), [after]);
  const ctx = { subject, node, renderAnchor: b => h('div.mm-meta', null, '练习 · ', inlineNodes(b.anchor || b.level, 'anchor')) };
  const restoring = !!job.restoreId;
  const confirm = reset || restoring;
  useEffect(() => {
    if (!manuscript.current || reset || restoring || !node.annotations?.items?.length) return;
    const model = extractDocumentModel(manuscript.current);
    const original = extractDocumentModel(docRef?.current);
    setUnresolved(node.annotations.items.flatMap(item => {
      if (resolveAnchor(item.anchor, model).state === 'resolved') return [];
      const anchor = resolveAnchor(item.anchor, original);
      const line = original.blocks[anchor.blockIndex]?.line;
      return [{ ...item, line }];
    }));
  }, [preview, node.annotations]);
  const action = (text, click, disabled = false, primary = false) => uiButton({
    variant: primary ? 'primary' : undefined, onClick: click, busy, disabled,
  }, text);
  function go(i) {
    setIndex(i);
    rows.current[i]?.scrollIntoView({ block: 'center' });
  }
  const notice = reset ? h('div.mm-proof__warning', { role: 'alert' },
    h('strong', null, job.mode === 'rewrite' ? '整课重做' : '改动较大，超出了局部修订范围'),
    h('p', null, '正文变化约 ' + scale.percent + '%。新版将清空本课的 ' + proofRecords(from, false)
      + '，进度重置为未开始。原记录随旧版保留。'))
    : restoring ? h('div.mm-proof__warning', null, h('b', null, '恢复时也会切换学习记录'),
      h('p', null, '当前　' + proofRecords(from)), h('p', null, '恢复后　' + proofRecords(to)))
    : h('div.mm-meta', null, '共 ' + changes.length + ' 处变化 · 归档 ' + (from.answers - to.answers)
      + ' 道题的作答、' + (from.drafts - to.drafts) + ' 份草稿',
      unresolved.length ? h('details', null, h('summary', null, unresolved.length + ' 条标注可能需重新定位'),
        unresolved.map(item => h('p', { key: item.id }, item.anchor.exact))) : null);
  return h('div', null, notice,
    action(reset ? '查看新版课件' : '查看修改与完整课件', () => setOpen(true), false, true),
    h('dialog.mm-editor.mm-proof', { ref: dialog, 'aria-label': '核对课件版本', onCancel: () => setOpen(false) },
      h('div.mm-proof__bar', null, h('strong', null, node.title), h('span.mm-spacer'),
        action('看变化', () => setFull(false), !full), action('读新版', () => setFull(true), full),
        action('关闭', () => setOpen(false))),
      h('div.mm-proof__layout', null,
        h('div.mm-proof__reader.mm-prose', { key: preview.version + '/' + full },
          preview.interactiveChanged ? h('p.mm-proof__warning', null, '交互演示已变更。') : null,
          h('div', { ref: manuscript, hidden: !full },
            draft.blocks[0]?.level === 1 ? null : h('h2', null, draft.meta.title || node.title),
            draft.meta.goal ? h('p', null, inlineNodes(draft.meta.goal, 'goal')) : null,
            draft.blocks.map((block, i) => h(Block, { key: i, block, ctx })),
            questions.map(row => h('section', { key: row.key }, h('h3', null, row.title), questionPreview(row.q)))),
          !full ? h('div', null, changes.length ? changes.map((change, i) => h('section.mm-proof__change', {
            key: i, ref: el => { rows.current[i] = el; }, 'data-current': i === index, onClick: () => setIndex(i),
          }, h('h3', null, (i + 1) + '　' + change.title),
          proofPair(change, ctx),
          !change.question && change.old?.line ? unresolved.filter(item => item.line === change.old.line).map(item =>
            h('p.mm-proof__warning', { key: item.id }, '可能需要重新定位的标注「', item.anchor.exact, '」', item.note ? ' · ' + item.note : '')) : null,
          change.key && (node.attempts?.questions?.[change.key] || node.attempts?.drafts?.[change.key])
            ? h('small', null, '本题的原作答或草稿将随旧版保存。') : null,
          !restoring ? action('对这处提意见', () => { setIndex(i); append.current?.(text =>
            (text ? text + '\n' : '') + '第 ' + (i + 1) + ' 处「' + change.title + '」'
            + (change.question || !(change.next || change.old).line ? '' : '（' + (change.next ? '新版' : '原版') + '正文第 ' + (change.next || change.old).line + ' 行）')
            + String(change.next?.text || change.old?.text || change.next?.q || change.old?.q || change.next?.tex || '').slice(0, 120) + '：'); }) : null))
            : h('p', null, '仅格式、顺序或学习记录发生变化，请核对新版。')) : null),
        h('aside', null, h('strong', null, job.message), notice,
          !full && changes.length ? h('div.mm-btnrow', null, action('上一处', () => go(index - 1), !index),
            h('span', null, (index + 1) + ' / ' + changes.length), action('下一处', () => go(index + 1), index + 1 >= changes.length)) : null,
          !restoring ? h(ProofFeedback, { append, request, blocked, action }) : null,
          confirm ? h('label', null, h('input', { type: 'checkbox', checked: agreed, onChange: e => setAgreed(e.target.checked) }),
            restoring ? '同时恢复该版本的学习记录' : '我了解新版将清空本课高亮、注释、作答和草稿') : null,
          h('p.mm-meta', null, '确认后另存为新版本，旧版可在修复中找回。'),
          error ? h('p', { role: 'alert' }, error) : null,
          action(restoring ? '确认恢复此版本' : reset ? '使用新版并清空记录' : '确认使用修订稿',
            () => request('publish', false, { token: impact.token, reset: agreed }), blocked || (confirm && !agreed), true),
          action('暂不修改', () => setOpen(false))))));
}
