import { readerHost } from './reader-host.js';
import { READER_ROUTES } from './contract.js';
import { routeMessage } from './constants.js';
import { requestJson } from './http.js';
import { icon } from './icons.js';
import { h, useEffect, useRef, useState } from './runtime.js';
import { uiButton } from './ui-controls.js';
import { useModalDialog } from './ui-dialog.js';

const PACKAGE_ENDPOINT = READER_ROUTES.coursePackage.path;
const PACKAGE_ACCEPT = '.tgz,.gz';
const PACKAGE_MAX_BYTES = 128 * 1024 * 1024;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function formatPackageSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 B';
  if (n < 1024) return Math.round(n) + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 100 * 1024 ? 1 : 0) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}

export function isCoursePackageFile(file) {
  const name = String(file?.name || '').toLowerCase();
  return name.endsWith('.marmuse.tgz') || name.endsWith('.tgz') || name.endsWith('.tar.gz');
}

function filenameFromDisposition(header, fallback) {
  const match = String(header || '').match(/filename="([^"]+)"/i);
  return match && match[1] ? match[1] : fallback;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const EXPORT_MODES = [
  {
    id: 'share',
    title: '分享给他人',
    desc: '包含课纲、课件、题库和封面，不含实验目录、进度、作答与批注。请检查课件和附带资料。',
  },
  {
    id: 'backup',
    title: '完整备份',
    desc: '保留课件、进度、作答、批注、模型用量账本和实验文件（不含 solutions 目录）。请另行备份整个书库。',
  },
];

export function ExportCourseDialog({ course, workspace, scope = 'active', onClose, onExported }) {
  const dialog = useModalDialog(true);
  const backdropDown = useRef(false);
  const refTouched = useRef(false);
  const [mode, setMode] = useState('share');
  const [includeRefs, setIncludeRefs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function pickMode(next) {
    setMode(next);
    if (!refTouched.current) setIncludeRefs(next === 'backup');
  }

  async function submit() {
    if (busy || !workspace || !course?.slug) return;
    setBusy(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        workspace,
        subject: course.slug,
        scope,
        mode,
        includeReferences: includeRefs ? '1' : '0',
      });
      const save = readerHost().exportCourse;
      const response = save ? await save(qs.toString()) : await readerHost().request(PACKAGE_ENDPOINT + '?' + qs.toString(), { method: 'GET' });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(routeMessage(data) || '导出课程包失败。');
      }
      if (save) {
        const { filename, savedTo } = await response.json();
        onExported?.({ filename, savedTo, mode, slug: course.slug, name: course.name });
        return;
      }
      const blob = await response.blob();
      const fallback = course.slug + (mode === 'backup' ? '-backup' : '') + '.marmuse.tgz';
      const filename = filenameFromDisposition(response.headers.get('content-disposition'), fallback);
      triggerDownload(blob, filename);
      onExported?.({ filename, mode, slug: course.slug, name: course.name });
    } catch (reason) {
      setError(reason?.message || '导出课程包失败。');
      setBusy(false);
    }
  }

  return h('dialog.mm-del-dialog.mm-pkg-dialog', {
    ref: dialog,
    'aria-label': '导出课程包',
    onCancel: (e) => { e.preventDefault(); if (!busy) onClose?.(); },
    onPointerDown: (e) => { backdropDown.current = e.target === dialog.current; },
    onClick: (e) => {
      const hitBackdrop = backdropDown.current && e.target === dialog.current;
      backdropDown.current = false;
      if (hitBackdrop && !busy) onClose?.();
    },
  },
    h('div.mm-del-dialog__box', null,
      h('h2.mm-del-dialog__title', null, '导出「' + course.name + '」'),
      h('p.mm-del-dialog__desc', null, '将课程打包为 .marmuse.tgz 文件，便于发给朋友学习或离线留存。'),
      h('div.mm-pkg-modes', { role: 'radiogroup', 'aria-label': '导出模式' },
        EXPORT_MODES.map((opt) => h('button.mm-pkg-mode', {
          key: opt.id,
          type: 'button',
          role: 'radio',
          'aria-checked': mode === opt.id ? 'true' : 'false',
          disabled: busy,
          onClick: () => pickMode(opt.id),
        },
          h('span.mm-pkg-mode__title', null, opt.title),
          h('span.mm-pkg-mode__desc', null, opt.desc)))),
      h('label.mm-pkg-check', null,
        h('input', {
          type: 'checkbox',
          checked: includeRefs,
          disabled: busy,
          onChange: (e) => { refTouched.current = true; setIncludeRefs(e.target.checked); },
        }),
        h('span', null,
          h('strong', null, '附带参考资料目录（reference/）'),
          h('span.mm-pkg-check__hint', null, '分享给他人时默认不打包个人上传的 PDF/PPT 等原件，可按需勾选。'))),
      error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
      h('div.mm-del-dialog__foot', null,
        h('span.mm-pkg-footnote', null, (readerHost().exportCourse ? '保存到当前书库根目录 · ' : '生成 ') + course.slug + (mode === 'backup' ? '-backup' : '') + '.marmuse.tgz'),
        h('div.mm-del-dialog__ops', null,
          uiButton({ disabled: busy, onClick: onClose }, '取消'),
          uiButton({ variant: 'primary', busy, disabled: busy, onClick: submit },
            busy ? '正在打包…' : '导出课程包')))));
}

export function ImportCourseDialog({ workspace, initialFile = null, onClose, onInstalled }) {
  const dialog = useModalDialog(true);
  const backdropDown = useRef(false);
  const inputRef = useRef(null);
  const [file, setFile] = useState(initialFile);
  const [dragging, setDragging] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [preview, setPreview] = useState(null);
  const [conflictMode, setConflictMode] = useState('new');
  const [customSlug, setCustomSlug] = useState('');
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!file || !workspace) {
      setPreview(null);
      setInspecting(false);
      return undefined;
    }
    if (file.size <= 0) {
      setPreview(null);
      setError('所选文件为空，请重新选择 .marmuse.tgz 课程包。');
      return undefined;
    }
    if (file.size > PACKAGE_MAX_BYTES) {
      setPreview(null);
      setError('课程包超过 128 MB 上限，无法在界面中直接导入。');
      return undefined;
    }
    const ctrl = new AbortController();
    setInspecting(true);
    setError('');
    setPreview(null);
    const form = new FormData();
    form.append('workspace', workspace);
    form.append('action', 'inspect');
    form.append('file', file, file.name);
    requestJson(PACKAGE_ENDPOINT, {
      method: 'POST',
      headers: { accept: 'application/json' },
      body: form,
      signal: ctrl.signal,
    }).then(({ response, body }) => {
      if (ctrl.signal.aborted) return;
      if (!response.ok || !body?.ok) {
        setError(routeMessage(body) || '无法解析课程包，请确认文件完整。');
        return;
      }
      setPreview(body);
      setConflictMode('new');
      setCustomSlug(body.existsInWorkspace ? (body.suggestedSlug || body.slug) : body.slug);
    }).catch((reason) => {
      if (!ctrl.signal.aborted) setError(reason?.message || '解析课程包失败。');
    }).finally(() => {
      if (!ctrl.signal.aborted) setInspecting(false);
    });
    return () => ctrl.abort();
  }, [file, workspace]);

  function acceptPickedFile(fileList) {
    const picked = Array.from(fileList || [])[0];
    if (!picked) return;
    if (!isCoursePackageFile(picked)) {
      setError('请选择 .marmuse.tgz 或 .tgz 格式的课程包文件。');
      return;
    }
    setError('');
    setFile(picked);
  }

  const trimmedSlug = customSlug.trim();
  const needSlugCheck = !!preview?.existsInWorkspace && conflictMode === 'new';
  const slugInvalid = needSlugCheck && (!SLUG_RE.test(trimmedSlug) || trimmedSlug === preview.slug);
  const canInstall = !!preview && !inspecting && !installing && !slugInvalid;

  async function submit() {
    if (!canInstall || !file) return;
    setInstalling(true);
    setError('');
    try {
      const form = new FormData();
      form.append('workspace', workspace);
      form.append('action', 'install');
      form.append('file', file, file.name);
      const mode = preview.existsInWorkspace ? conflictMode : 'new';
      form.append('mode', mode);
      form.append('slug', mode === 'new' && preview.existsInWorkspace ? trimmedSlug : preview.slug);
      const { response, body } = await requestJson(PACKAGE_ENDPOINT, {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: form,
      });
      if (!response.ok || !body?.ok) {
        throw new Error(routeMessage(body) || '导入课程包失败。');
      }
      onInstalled?.(body);
    } catch (reason) {
      setError(reason?.message || '导入课程包失败。');
      setInstalling(false);
    }
  }

  return h('dialog.mm-del-dialog.mm-pkg-dialog', {
    ref: dialog,
    'aria-label': '导入课程包',
    onCancel: (e) => { e.preventDefault(); if (!installing) onClose?.(); },
    onPointerDown: (e) => { backdropDown.current = e.target === dialog.current; },
    onClick: (e) => {
      const hitBackdrop = backdropDown.current && e.target === dialog.current;
      backdropDown.current = false;
      if (hitBackdrop && !installing) onClose?.();
    },
  },
    h('div.mm-del-dialog__box', null,
      h('h2.mm-del-dialog__title', null, '导入课程包'),
      h('p.mm-del-dialog__desc', null, '选择本地的 .marmuse.tgz 文件，先预览包含内容再导入到当前工作区。'),
      h('input', {
        ref: inputRef,
        type: 'file',
        accept: PACKAGE_ACCEPT,
        hidden: true,
        'aria-label': '选择课程包文件',
        onChange: (e) => {
          acceptPickedFile(e.target.files);
          e.target.value = '';
        },
      }),
      h('div', {
        className: dragging ? 'mm-pkg-drop mm-pkg-drop--active' : 'mm-pkg-drop',
        onDragOver: (e) => { e.preventDefault(); if (!installing) setDragging(true); },
        onDragLeave: () => setDragging(false),
        onDrop: (e) => {
          e.preventDefault();
          setDragging(false);
          if (!installing) acceptPickedFile(e.dataTransfer?.files);
        },
      },
        file
          ? h('div.mm-pkg-drop__picked', null,
            h('div.mm-pkg-drop__file', null,
              icon('import', 16),
              h('span.mm-pkg-drop__name', { title: file.name }, file.name),
              h('span.mm-meta.mm-num', null, formatPackageSize(file.size))),
            uiButton({ variant: 'ghost', disabled: installing || inspecting, onClick: () => inputRef.current?.click() }, '重选'))
          : h('button.mm-pkg-drop__btn', {
            type: 'button',
            disabled: installing,
            onClick: () => inputRef.current?.click(),
          },
            icon('import', 18),
            h('span', null, '点击选择或拖入 .marmuse.tgz 课程包'),
            h('span.mm-pkg-drop__sub', null, '单文件上限 128 MB'))),

      inspecting ? h('p.mm-settings__hint', null, '正在读取课程包信息…') : null,

      preview ? h('div.mm-del-dialog__summary.mm-pkg-preview', null,
        h('div.mm-pkg-preview__head', null,
          h('strong', null, preview.name),
          h('span.mm-memory-pill', { 'data-tone': preview.mode === 'backup' ? 'accent' : undefined },
            preview.mode === 'backup' ? '完整备份' : '分享包')),
        h('div', null, h('span', null, '目录标识'), h('strong.mm-num', null, preview.slug)),
        h('div', null, h('span', null, '包含内容'),
          h('strong', null, preview.lessonsCount + ' 课 · ' + preview.refCount + ' 份资料 · ' + preview.filesCount + ' 个文件')),
        h('div', null, h('span', null, '展开体积'), h('strong.mm-num', null, formatPackageSize(preview.totalBytes))),
        preview.exportedAt ? h('div', null, h('span', null, '导出日期'), h('strong.mm-num', null, String(preview.exportedAt).slice(0, 10))) : null) : null,

      preview?.existsInWorkspace ? h('div.mm-pkg-conflict', null,
        h('div.mm-pkg-conflict__head', null, '当前书库已存在标识为「' + preview.slug + '」的课程：'),
        h('label.mm-pkg-conflict__opt', null,
          h('input', {
            type: 'radio',
            name: 'mm-pkg-conflict',
            checked: conflictMode === 'new',
            disabled: installing,
            onChange: () => setConflictMode('new'),
          }),
          h('span', null, '作为新课程另存（保留原课程）')),
        conflictMode === 'new' ? h('div.mm-pkg-conflict__slug', null,
          h('label', { htmlFor: 'mm-pkg-slug-input' }, '新目录标识：'),
          h('input.mm-field', {
            id: 'mm-pkg-slug-input',
            type: 'text',
            value: customSlug,
            disabled: installing,
            maxLength: 80,
            autoComplete: 'off',
            onChange: (e) => setCustomSlug(e.target.value),
          }),
          slugInvalid ? h('span.mm-pkg-conflict__warn', null, '请使用不同的标识，仅支持小写字母、数字和连字符') : null) : null,
        preview.archivedConflict ? h('p.mm-pkg-conflict__warn', null, '归档区已占用这个标识，请另存为新课程。') : h('label.mm-pkg-conflict__opt', null,
          h('input', {
            type: 'radio',
            name: 'mm-pkg-conflict',
            checked: conflictMode === 'replace',
            disabled: installing,
            onChange: () => setConflictMode('replace'),
          }),
          h('span', null, '覆盖替换现有课程（原目录内容将被替换）'))) : null,

      error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,

      h('div.mm-del-dialog__foot', null,
        h('span', null),
        h('div.mm-del-dialog__ops', null,
          uiButton({ disabled: installing, onClick: onClose }, '取消'),
          uiButton({ variant: 'primary', busy: installing, disabled: !canInstall, onClick: submit },
            installing ? '正在导入…' : '确认导入')))));
}
