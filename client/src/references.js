import { badge, emptyState, noticeBox } from './ui-feedback.js';
import { uiButton } from './ui-controls.js';
import { jsonPost, requestJson } from './http.js';
import { REFERENCE_ENDPOINT, routeMessage } from './constants.js';
import { Blocks } from './block-render.js';
import { parseLesson } from './markdown.js';
import { h, useEffect, useRef, useState } from './runtime.js';

/* ── 参考资料：多格式本地文件原样导入 + 用途备注/删除 + 资源清单 ───────── */

const UPLOAD_EXTS = [
  '.pdf', '.docx', '.pptx', '.xlsx', '.epub',
  '.md', '.markdown', '.txt', '.text', '.csv', '.tsv', '.json', '.yaml', '.yml', '.html', '.htm',
  '.tex', '.py', '.js', '.ts', '.c', '.cpp', '.java', '.rs',
  '.png', '.jpg', '.jpeg', '.webp', '.svg',
];
const TEXT_EXTS = new Set([
  '.md', '.markdown', '.txt', '.text', '.json', '.yaml', '.yml', '.csv', '.tsv', '.html', '.htm',
  '.tex', '.py', '.js', '.ts', '.c', '.cpp', '.java', '.rs',
]);
const MARKDOWN_EXTS = new Set(['.md', '.markdown']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg']);
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_BATCH_FILES = 10;
const MAX_BATCH_BYTES = 100 * 1024 * 1024;

export const REFERENCE_ACCEPT = UPLOAD_EXTS.join(',');

export function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1) + ' MB';
  return Math.max(1, Math.round(n / 1024)) + ' KB';
}

export function validateReferenceSelection(files) {
  if (!files || !files.length) return '请选择至少一个文件。';
  if (files.length > MAX_BATCH_FILES) return '单次最多导入 ' + MAX_BATCH_FILES + ' 个文件，请分批添加。';
  let total = 0;
  for (const file of files) {
    const dot = String(file.name || '').lastIndexOf('.');
    const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : '';
    if (!ext || !UPLOAD_EXTS.includes(ext)) {
      return '暂不支持「' + (file.name || '未知文件') + '」（支持 PDF、Office 文档、文本、代码与图片）。';
    }
    if (file.size === 0) return '文件「' + file.name + '」内容为空，无法导入。';
    if (file.size > MAX_FILE_BYTES) return '文件「' + file.name + '」超过单文件 50 MB 上限。';
    total += file.size;
  }
  if (total > MAX_BATCH_BYTES) return '本次导入文件总大小超过 100 MB 上限，请分批导入。';
  return '';
}

function previewKind(ext) {
  const lower = String(ext || '').toLowerCase();
  if (MARKDOWN_EXTS.has(lower)) return 'markdown';
  if (TEXT_EXTS.has(lower)) return 'text';
  if (IMAGE_EXTS.has(lower)) return 'image';
  return 'binary';
}

/** 本地参考文件清单（`reference/`）、行内用途备注/删除与内联预览器。 */
function ReferenceList({ subject, workspace, empty, busy, onSaveNote, onDelete }) {
  const list = subject.reference || [];
  const [reading, setReading] = useState(null);
  const [rawView, setRawView] = useState(false);
  const [editingPath, setEditingPath] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');
  const readRequest = useRef(0);

  function closeReader() {
    readRequest.current++;
    setReading(null);
    setRawView(false);
  }
  useEffect(() => {
    closeReader();
    setEditingPath('');
    setConfirmDelete('');
    return () => { readRequest.current++; };
  }, [workspace, subject.slug, subject.reference_version]);

  const load = async (entry) => {
    const kind = previewKind(entry.ext);
    if (kind === 'binary') return;
    const requestId = ++readRequest.current;
    setRawView(false);
    if (kind === 'image') {
      const src = REFERENCE_ENDPOINT + '?subject=' + encodeURIComponent(subject.slug)
        + '&path=' + encodeURIComponent(entry.path)
        + (workspace ? '&workspace=' + encodeURIComponent(workspace) : '')
        + '&raw=1';
      setReading({ entry, kind: 'image', src });
      return;
    }
    setReading({ entry, kind, text: '正在读…' });
    try {
      const { response, body: payload } = await requestJson(REFERENCE_ENDPOINT + '?subject=' + encodeURIComponent(subject.slug) + '&path=' + encodeURIComponent(entry.path)
        + (workspace ? '&workspace=' + encodeURIComponent(workspace) : ''), { cache: 'no-store' });
      if (requestId !== readRequest.current) return;
      setReading({
        entry,
        kind,
        text: response.ok && payload ? (payload.text || '') : (routeMessage(payload) || ('HTTP ' + response.status)),
      });
    } catch (error) {
      if (requestId === readRequest.current) {
        setReading({ entry, kind: 'text', text: '读不出来：' + String((error && error.message) || error) });
      }
    }
  };

  return h('div', null,
    list.length === 0
      ? emptyState(null, empty || '这个科目还没有参考资料。')
      : h('ul.mm-reflist', null, list.map((entry) => {
        const kind = previewKind(entry.ext);
        const canOpen = kind !== 'binary';
        const isLearner = entry.source === 'learner';
        const isEditing = editingPath === entry.path;
        const isDeleting = confirmDelete === entry.path;
        return h('li.mm-refitem', { key: entry.path },
          h('div.mm-refitem__row', null,
            h('div.mm-refitem__main', null,
              h('button.mm-refitem__open', {
                type: 'button',
                disabled: !canOpen,
                title: canOpen ? '点开预览' : '已入库，建纲与制课可直接读取',
                onClick: () => load(entry),
              }, entry.title),
              entry.note ? h('div.mm-refitem__note', null, entry.note) : null),
            badge(isLearner ? 'info' : null, null, isLearner ? '我加的' : '资料收集'),
            h('span.mm-meta', null, (entry.ext || '').toUpperCase().replace(/^\./, '') + (entry.bytes ? ' · ' + formatFileSize(entry.bytes) : '')),
            !canOpen ? h('span.mm-meta', null, '总控可读') : null,
            entry.added_at ? h('span.mm-meta', null, entry.added_at.slice(0, 10)) : null,
            isLearner ? h('div.mm-refitem__ops', null,
              isDeleting
                ? [
                  uiButton({
                    key: 'confirm',
                    variant: 'danger',
                    disabled: busy,
                    'data-proto': 'reference-delete-confirm',
                    onClick: () => onDelete(entry),
                  }, '确认删除'),
                  uiButton({
                    key: 'cancel',
                    variant: 'ghost',
                    disabled: busy,
                    onClick: () => setConfirmDelete(''),
                  }, '取消'),
                ]
                : [
                  uiButton({
                    key: 'note',
                    variant: 'ghost',
                    disabled: busy,
                    'data-proto': 'reference-note-edit',
                    onClick: () => {
                      setConfirmDelete('');
                      if (isEditing) setEditingPath('');
                      else { setEditingPath(entry.path); setNoteDraft(entry.note || ''); }
                    },
                  }, entry.note ? '改用途' : '写用途'),
                  uiButton({
                    key: 'delete',
                    variant: 'ghost',
                    disabled: busy,
                    'data-proto': 'reference-delete',
                    onClick: () => { setEditingPath(''); setConfirmDelete(entry.path); },
                  }, '删除'),
                ]) : null),
          isEditing ? h('div.mm-refitem__edit', null,
            h('input.mm-input.mm-refitem__input', {
              type: 'text',
              value: noteDraft,
              maxLength: 200,
              disabled: busy,
              'aria-label': '资料用途说明',
              placeholder: '写一句用途说明，如：主教材，按它的符号体系讲 / 仅用于划期末考点范围',
              onChange: (event) => setNoteDraft(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter' && !event.isComposing) {
                  event.preventDefault();
                  onSaveNote(entry, noteDraft);
                } else if (event.key === 'Escape') {
                  setEditingPath('');
                }
              },
            }),
            uiButton({ variant: 'primary', disabled: busy, onClick: () => onSaveNote(entry, noteDraft) }, '保存'),
            uiButton({ variant: 'ghost', disabled: busy, onClick: () => setEditingPath('') }, '取消')) : null);
      })),
    reading ? h('div.mm-reader', null,
      h('div.mm-reader__head', null,
        h('b', null, reading.entry.title),
        h('span.mm-spacer'),
        reading.kind === 'markdown' ? uiButton({ variant: 'ghost', onClick: () => setRawView((v) => !v) }, rawView ? '排版视图' : '查看原文') : null,
        uiButton({ variant: 'ghost', onClick: closeReader }, '关闭')),
      reading.kind === 'image'
        ? h('div.mm-reader__imgwrap', null, h('img.mm-reader__img', { src: reading.src, alt: reading.entry.title }))
        : reading.kind === 'markdown' && !rawView
          ? h('div.mm-reader__rich.mm-prose', null, h(Blocks, { blocks: parseResourceBlocks(reading.text), ctx: {} }))
          : h('pre.mm-reader__body', null, reading.text)) : null);
}

export function ReferenceSection({ subject, workspace, onRefresh }) {
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [note, setNote] = useState(null);
  const fileInputRef = useRef(null);
  const inFlight = useRef(false);

  const uploadFiles = async (fileList) => {
    const picked = Array.from(fileList || []);
    if (inFlight.current || !picked.length) return;
    const problem = validateReferenceSelection(picked);
    if (problem) {
      setNote({ bad: true, text: problem });
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setNote(null);
    try {
      const form = new FormData();
      form.append('workspace', workspace || '');
      form.append('subject', subject.slug);
      form.append('expectedVersion', subject.reference_version || '');
      form.append('operationId', 'op-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10));
      for (const file of picked) form.append('files', file, file.name);
      const { response, body: payload } = await requestJson(REFERENCE_ENDPOINT, {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: form,
      });
      if (!response.ok || !payload?.ok) {
        setNote({ bad: true, text: routeMessage(payload) || ('导入失败（HTTP ' + response.status + '）') });
        if (response.status === 409) onRefresh();
      } else {
        const count = Array.isArray(payload.entries) ? payload.entries.length : 1;
        setNote({ bad: false, text: count === 1 ? '已导入「' + (payload.entry?.name || picked[0].name) + '」，可点击右侧「写用途」补充说明。' : '已导入 ' + count + ' 份资料' });
        onRefresh();
      }
    } catch (error) {
      setNote({ bad: true, text: '导入失败：' + String((error && error.message) || error) });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const mutateReference = async (payloadBody, successMessage) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNote(null);
    try {
      const { response, body: payload } = await requestJson(REFERENCE_ENDPOINT, jsonPost({
        workspace: workspace || '',
        subject: subject.slug,
        expectedVersion: subject.reference_version || '',
        ...payloadBody,
      }));
      if (!response.ok || !payload?.ok) {
        setNote({ bad: true, text: routeMessage(payload) || ('操作失败（HTTP ' + response.status + '）') });
        if (response.status === 409) onRefresh();
      } else {
        if (successMessage) setNote({ bad: false, text: successMessage });
        onRefresh();
      }
    } catch (error) {
      setNote({ bad: true, text: '操作失败：' + String((error && error.message) || error) });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const hasFiles = (subject?.reference || []).length > 0;
  const resourcesMd = String(subject?.resources_md || '').trim();
  const hasResources = resourcesMd.length > 0;

  return h('section.mm-block', null,
    h('h2.mm-block__title', null, '参考资料',
      h('span.mm-spacer'),
      uiButton({
        variant: 'primary',
        disabled: busy,
        'data-proto': 'reference-import',
        onClick: () => fileInputRef.current?.click(),
      }, busy ? '正在处理…' : '＋ 导入资料')),
    h('p.mm-block__hint', null, '支持原样导入 PDF、PPT、Word、Markdown、文本、代码与图片（单文件 ≤ 50 MB）；可为每份资料写一句用途说明，建纲与制课会自动参考。'),
    h('input', {
      ref: fileInputRef,
      type: 'file',
      multiple: true,
      accept: REFERENCE_ACCEPT,
      hidden: true,
      'aria-label': '选择要导入的参考资料',
      onChange: (event) => {
        void uploadFiles(event.target.files);
        event.target.value = '';
      },
    }),
    h('div', {
      className: dragging ? 'mm-dropzone mm-dropzone--active mm-dropzone--ref' : 'mm-dropzone mm-dropzone--ref',
      'data-proto': 'reference-dropzone',
      onDragOver: (event) => { event.preventDefault(); if (!busy) setDragging(true); },
      onDragLeave: () => setDragging(false),
      onDrop: (event) => {
        event.preventDefault();
        setDragging(false);
        if (!busy) void uploadFiles(event.dataTransfer?.files);
      },
    },
      h('button.mm-dropzone__trigger', {
        type: 'button',
        disabled: busy,
        onClick: () => fileInputRef.current?.click(),
      }, busy ? '正在处理资料…' : '拖入本地资料文件，或点击此处选择（单次最多 10 个）')),

    note ? noticeBox(note.bad ? 'warn' : null, { role: 'status' }, h('div', null, note.text)) : null,

    !hasFiles && !hasResources
      ? emptyState(null, '这个科目还没有参考资料。')
      : null,
    hasFiles ? h(ReferenceList, {
      subject, workspace, busy,
      onSaveNote: (entry, nextNote) => void mutateReference(
        { action: 'note', path: entry.path, note: nextNote },
        nextNote.trim() ? '已更新「' + entry.title + '」的用途说明' : '已清空「' + entry.title + '」的用途说明',
      ),
      onDelete: (entry) => void mutateReference(
        { action: 'delete', path: entry.path },
        '已删除「' + entry.name + '」',
      ),
    }) : null,
    hasResources ? h('section.mm-resources', { 'aria-label': '采集的资源清单' },
      h('div.mm-resources__head', null,
        h('b', null, '采集的资源清单'),
        h('span.mm-meta', null, 'RESOURCES.md')),
      h('div.mm-resources__body.mm-prose', null,
        h(Blocks, { blocks: parseResourceBlocks(resourcesMd), ctx: {} }))) : null);
}

/** 资源清单是 RESOURCES.md 原文，按块解析一次再渲染（与课件同一套块渲染）。 */
function parseResourceBlocks(markdown) {
  return parseLesson(String(markdown || '')).blocks;
}
