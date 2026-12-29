import { formatBytes } from './storage-result.js';
import { h, useState } from './runtime.js';
import { uiButton } from './ui-controls.js';
import { useModalDialog } from './ui-dialog.js';
import { deleteCourseAndForget } from './storage-api.js';

export function DeleteCourseDialog({ course, workspace, onClose, onDeleted, onArchiveInstead }) {
  const dialog = useModalDialog(true, 'input');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const needTyping = !course.planning || (course.refCount || 0) > 0;
  const canConfirm = !busy && (!needTyping || typed.trim() === String(course.name || '').trim());

  async function submit() {
    if (!canConfirm) return;
    setBusy(true);
    setError('');
    try {
      const result = await deleteCourseAndForget(workspace, course, typed.trim());
      onDeleted?.(result);
    } catch (reason) {
      setError(reason.message);
      setBusy(false);
    }
  }

  return h('dialog.mm-del-dialog', {
    ref: dialog,
    'aria-label': '彻底删除课程',
    onCancel: (e) => { e.preventDefault(); if (!busy) onClose?.(); },
    onClick: (e) => { if (e.target === dialog.current && !busy) onClose?.(); },
  },
    h('div.mm-del-dialog__box', null,
      h('h2.mm-del-dialog__title', null, '彻底删除「' + course.name + '」？'),
      h('p.mm-del-dialog__desc', null, needTyping
        ? '此操作会永久移除该课程目录及课件、批注与个人资料，无法恢复。如只是暂时不学，建议改为归档。'
        : '这是一册尚未落成大纲的空白筹备课，可直接删除，不影响其他课程。'),
      h('div.mm-del-dialog__summary', null,
        h('div', null, h('span', null, '主线课件'), h('strong', null, String(course.lessonsTotal || 0) + ' 课')),
        h('div', null, h('span', null, '你导入的参考资料'), h('strong', null, String(course.refCount || 0) + ' 份')),
        h('div', null, h('span', null, '将释放磁盘空间'), h('strong.mm-num', null, formatBytes(course.total || 0)))),
      needTyping ? h('div.mm-del-dialog__type', null,
        h('label', { htmlFor: 'mm-del-confirm-input' }, '请输入课程名 ', h('strong', null, course.name), ' 以确认删除：'),
        h('input.mm-field.mm-del-dialog__input', {
          id: 'mm-del-confirm-input',
          type: 'text',
          value: typed,
          disabled: busy,
          placeholder: course.name,
          autoComplete: 'off',
          onChange: (e) => setTyped(e.target.value),
        })) : null,
      error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
      h('div.mm-del-dialog__foot', null,
        h('div', null,
          !course.archived && !course.planning && onArchiveInstead
            ? uiButton({ disabled: busy, onClick: () => onArchiveInstead(course) }, '改为归档（保留文件）')
            : null),
        h('div.mm-del-dialog__ops', null,
          uiButton({ disabled: busy, onClick: onClose }, '取消'),
          uiButton({ className: 'mm-btn--danger', disabled: !canConfirm, busy, onClick: submit },
            busy ? '正在删除…' : '彻底删除')))));
}
