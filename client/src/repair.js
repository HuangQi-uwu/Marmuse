import { allMarmuseSessionRows } from './ask-session.js';
import { useReaderServices } from './use-reader-services.js';
import { AskPanel } from './ask.js';
import { readerHost, optionalHostCall } from './reader-host.js';
import { REPAIR_SESSION_ENDPOINT, routeMessage } from './constants.js';
import { jsonPost, requestJson } from './http.js';
import { icon } from './icons.js';
import { h, useEffect, useRef, useState } from './runtime.js';
import { uiButton } from './ui-controls.js';

const REPAIR_MAX_FILES = 5;
const REPAIR_MAX_BYTES = 8 * 1024 * 1024;
const REPAIR_REPORT_MAX = 12000;

function repairIsImageFile(file) {
  return String(file?.type || '').startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(String(file?.name || ''));
}

function repairFileToAttachment(file) {
  return file.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return { name: file.name || 'screenshot.png', type: file.type || 'application/octet-stream', data: btoa(binary) };
  });
}

function revokeRepairEntries(entries) {
  for (const item of entries || []) {
    if (item?.previewUrl) {
      try { URL.revokeObjectURL(item.previewUrl); } catch { /* 忽略 */ }
    }
  }
}

export function RepairPanel({ workspace, subjects = [], onLibraryChange, onClose }) {
  const [selection, setSelection] = useState('');
  useReaderServices();
  const diagnostic = readerHost().capabilities?.repairPreview;
  const history = diagnostic ? allMarmuseSessionRows(readerHost().sessions, workspace)
    .filter(row => row.id.startsWith('marmuse-repair-')) : [];
  const [report, setReport] = useState('');
  const [items, setItems] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [handoff, setHandoff] = useState(null);
  const [inlineOpen, setInlineOpen] = useState(false);
  const fileInput = useRef(null);
  const textArea = useRef(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => () => revokeRepairEntries(itemsRef.current), []);

  const syncHeight = (el) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(260, Math.max(120, el.scrollHeight)) + 'px';
  };

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || []).filter(Boolean);
    if (!incoming.length) return;
    if (itemsRef.current.length + incoming.length > REPAIR_MAX_FILES) {
      setError(`最多附带 ${REPAIR_MAX_FILES} 个附件，请先移除部分后再添加。`);
      return;
    }
    const oversized = incoming.find((file) => file.size > REPAIR_MAX_BYTES);
    if (oversized) {
      setError(`「${oversized.name || '所选文件'}」超过 8 MB 单文件上限。`);
      return;
    }
    setError('');
    const nextEntries = incoming.map((file, idx) => {
      const isImage = repairIsImageFile(file);
      let previewUrl = '';
      if (isImage && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        try { previewUrl = URL.createObjectURL(file); } catch { previewUrl = ''; }
      }
      return {
        id: Date.now() + '-' + idx + '-' + Math.random().toString(36).slice(2, 7),
        file,
        name: file.name || (isImage ? '粘贴截图.png' : '日志附件.txt'),
        isImage,
        previewUrl,
      };
    });
    setItems((prev) => prev.concat(nextEntries));
  };

  const removeItem = (id) => {
    setItems((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) revokeRepairEntries([target]);
      return prev.filter((item) => item.id !== id);
    });
  };

  const canSend = !busy && (report.trim().length > 0 || items.length > 0);

  const submit = async () => {
    if (!canSend) return;
    setBusy(true);
    setError('');
    setHandoff(null);
    setInlineOpen(false);
    try {
      const attachments = await Promise.all(items.map((item) => repairFileToAttachment(item.file)));
      const { response, body } = await requestJson(
        REPAIR_SESSION_ENDPOINT,
        jsonPost({ workspace, report: report.trim(), attachments,
          ...(selection && { target: JSON.parse(selection) }) }),
      );
      if (!response.ok || !body?.ok || !body.sessionId) {
        throw new Error(routeMessage(body) || '问题修复会话没有建立。');
      }
      await optionalHostCall(() => readerHost().sessions?.refresh?.());
      revokeRepairEntries(itemsRef.current);
      setItems([]);
      setReport('');
      if (textArea.current) textArea.current.style.height = '120px';

      const open = readerHost().openSession;
      if (open) {
        try { await open(body.sessionId); onClose?.(); return; }
        catch { /* 无法切换时保留当前入口。 */ }
      }

      if (diagnostic) setInlineOpen(true);
      setHandoff({
        sessionId: body.sessionId,
        title: body.title || '栖白问题修复',
      });
    } catch (failure) {
      setError(String(failure?.message || failure));
    } finally {
      setBusy(false);
    }
  };

  if (handoff && inlineOpen) {
    const subject = { slug: 'repair', name: '问题修复' };
    const node = { id: handoff.sessionId, title: handoff.title, lesson: '' };
    return h('div.mm-repair-session', null,
      h('div.mm-repair-session__head', null,
        h('p.mm-settings__hint', null, diagnostic ? '可继续补充截图或日志，文件修改需单独确认。' : '已展开「' + handoff.title + '」，也可以随时从 宿主会话列表打开。'),
        uiButton({ onClick: () => setInlineOpen(false) }, '返回输入框')),
      h(AskPanel, { workspace, subject, node, initialSessionId: handoff.sessionId, repairMode: true, onRepaired: onLibraryChange }));
  }

  return h('div.mm-repair', null,
    h('h1', null, '问题修复'),
    h('p.mm-settings__hint', null, diagnostic ? '默认只读排查。选定文件后，会将该文件一并发给模型。确认修改前先预检，写入前备份。' : '贴张截图或随口描述遇到的异常，发送后将自动跳转到宿主会话并立刻开始排查。'),
    diagnostic && h('label.mm-settings__hint', null, '修复范围 ',
      h('select', { value: selection, disabled: busy, onChange: e => setSelection(e.target.value) },
        h('option', { value: '' }, '仅排查描述和附件'),
        subjects.flatMap(course => ['subject.yaml', 'curriculum.yaml'].map(file => {
          const value = JSON.stringify({ subject: course.slug, file });
          return h('option', { key: value, value }, course.name + ' · ' + file);
        })))),
    h('div', {
      className: dragging ? 'mm-repair-composer mm-repair-composer--drag' : 'mm-repair-composer',
      onDragEnter: (e) => { e.preventDefault(); setDragging(true); },
      onDragOver: (e) => { e.preventDefault(); setDragging(true); },
      onDragLeave: (e) => {
        e.preventDefault();
        if (e.currentTarget === e.target) setDragging(false);
      },
      onDrop: (e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
      },
    },
    h('textarea.mm-repair-composer__input', {
      ref: textArea,
      value: report,
      maxLength: REPAIR_REPORT_MAX,
      disabled: busy,
      'aria-label': '描述遇到的问题',
      placeholder: '遇到什么问题了？可以直接 Ctrl+V 粘贴截图、拖入照片或日志，或随口说两句现象…',
      onChange: (e) => { setReport(e.target.value); syncHeight(e.target); },
      onPaste: (e) => {
        const list = Array.from(e.clipboardData?.items || []);
        const pasted = list.filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter(Boolean);
        if (pasted.length) {
          e.preventDefault();
          addFiles(pasted);
        }
      },
      onKeyDown: (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          void submit();
        }
      },
    }),
    items.length > 0 ? h('div.mm-repair-tray', null,
      items.map((item) => item.isImage && item.previewUrl
        ? h('div.mm-repair-thumb', { key: item.id, title: item.name },
          h('img', { src: item.previewUrl, alt: item.name }),
          h('button.mm-repair-thumb__rm', {
            type: 'button', 'aria-label': '移除 ' + item.name, disabled: busy,
            onClick: () => removeItem(item.id),
          }, icon('close', 12)))
        : h('div.mm-repair-file', { key: item.id, title: item.name },
          h('span.mm-repair-file__name', null, item.name),
          h('button.mm-repair-file__rm', {
            type: 'button', 'aria-label': '移除 ' + item.name, disabled: busy,
            onClick: () => removeItem(item.id),
          }, icon('close', 12))))) : null,
    h('div.mm-repair-composer__bar', null,
      h('div.mm-repair-composer__left', null,
        h('input', {
          ref: fileInput,
          type: 'file',
          multiple: true,
          accept: 'image/*,.txt,.log,.md,.json',
          hidden: true,
          onChange: (e) => { addFiles(e.target.files); e.target.value = ''; },
        }),
        h('button.mm-repair-attach', {
          type: 'button', disabled: busy || items.length >= REPAIR_MAX_FILES,
          title: '添加截图、照片或日志文件',
          onClick: () => fileInput.current?.click(),
        }, icon('image', 16), '图片 / 日志'),
        items.length > 0 ? h('span.mm-repair-count.mm-num', null, items.length + ' / ' + REPAIR_MAX_FILES) : null),
      h('div.mm-repair-composer__right', null,
        h('span.mm-repair-kbd', null, 'Ctrl + Enter'),
        h('button.mm-repair-send', {
          type: 'button',
          disabled: !canSend,
          onClick: () => void submit(),
        }, busy ? '正在进入会话…' : diagnostic ? '开始排查' : '前往修复会话', !busy ? icon('external', 14) : null)))),
    h('p.mm-repair-foot', null, '支持粘贴剪贴板截图、拖拽文件，最多 5 个附件（单个 ≤ 8 MB），仅贴图也可发送。'),
    error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
    history.length ? h('details.mm-repair-handoff', null,
      h('summary', null, '排查历史（' + history.length + '）'),
      history.map(row => h('div', { key: row.id }, uiButton({ onClick: () => {
        setHandoff({ sessionId: row.id, title: row.title });
        setInlineOpen(true);
      } }, row.title || '问题排查')))) : null,
    handoff && !diagnostic ? h('div.mm-repair-handoff', { role: 'status' },
      h('strong', null, '修复会话已建立并开始排查'),
      h('p', null, '当前宿主未开放自动切换会话接口。请在 宿主会话列表点击「' + handoff.title + '」查看进展，或先在此处展开。'),
      h('div.mm-repair-handoff__ops', null,
        uiButton({ variant: 'primary', onClick: () => setInlineOpen(true) }, '在当前窗口展开会话'))) : null);
}
