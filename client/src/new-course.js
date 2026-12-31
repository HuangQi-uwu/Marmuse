import { COURSE_ENDPOINT, routeMessage } from './constants.js';
import { ImportCourseDialog, isCoursePackageFile } from './course-package-ui.js';
import { jsonPost, requestJson } from './http.js';
import { formatFileSize, REFERENCE_ACCEPT, validateReferenceSelection } from './references.js';
import { rt } from './reader-locale.js';
import { h, useEffect, useRef, useState } from './runtime.js';

const PLANNING_OPTIONS = [
  {
    id: 'deep',
    title: '深度定制',
    desc: '边科普边聊透：对照经典教材与路线、细查前置基础与学科取舍，量身定制贴身大纲。',
  },
  {
    id: 'quick',
    title: '快速建课',
    desc: '1–2 轮轻量选择快速定好范围、起点与体量，尽快落盘大纲并开始学习。',
  },
];

async function createCourseRequest(workspace, values, items = []) {
  const endpoint = COURSE_ENDPOINT + 'create';
  let options;
  if (items.length > 0) {
    const form = new FormData();
    form.append('workspace', workspace);
    form.append('name', values.name);
    if (values.goal) form.append('goal', values.goal);
    if (values.slug) form.append('slug', values.slug);
    form.append('planningMode', values.planningMode);
    for (const item of items) form.append('files', item.file, item.file.name);
    form.append('notes', JSON.stringify(items.map((item) => item.note.trim())));
    options = { method: 'POST', headers: { accept: 'application/json' }, body: form };
  } else {
    options = jsonPost({ workspace, ...values });
  }
  const { response, body } = await requestJson(endpoint, options, { strict: true });
  if (!response.ok || !body.ok) throw new Error(routeMessage(body) || '新课程创建失败。');
  return body;
}

/**
 * 空白课扉页（Document-as-Form）：
 * 按课程名称与建课方式立册，可补充学习目标、参考资料及其用途。
 * 不强迫提前填表，立册后直接进入学习总控展开对应深度的建纲对话。
 */
export function NewCoursePage({ workspace, onCancel, onCreated, onImported }) {
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [mode, setMode] = useState('deep');
  const [slug, setSlug] = useState('');
  const [items, setItems] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [bookDragging, setBookDragging] = useState(false);
  const [importState, setImportState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nameRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    nameRef.current?.focus?.({ preventScroll: true });
  }, []);

  const trimmedName = name.trim();
  const trimmedSlug = slug.trim();
  const canSubmit = !busy && !!trimmedName;

  function appendFiles(fileList) {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    if (incoming.length === 1 && isCoursePackageFile(incoming[0])) {
      setError('');
      setImportState({ file: incoming[0] });
      return;
    }
    const mergedFiles = items.map((item) => item.file).concat(incoming);
    const problem = validateReferenceSelection(mergedFiles);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setItems((prev) => prev.concat(incoming.map((file) => ({ file, note: '' }))));
  }

  function updateItemNote(index, note) {
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, note } : item)));
  }

  async function submit(event) {
    event?.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError('');
    try {
      const result = await createCourseRequest(workspace, {
        name: trimmedName,
        slug: trimmedSlug,
        ...(goal.trim() ? { goal: goal.trim() } : {}),
        planningMode: mode,
      }, items);
      onCreated({
        slug: result.subject,
        sessionId: result.sessionId,
        name: trimmedName,
        goal: goal.trim(),
      });
    } catch (reason) {
      setError(reason?.message || String(reason));
      setBusy(false);
    }
  }

  return h('div.mm-wrap.mm-wrap--home', null,
    h('form.mm-blank-course', { onSubmit: submit, 'data-proto': 'new-course-form' },
      h('aside.mm-blank-course__aside', null,
        h('div', {
          className: bookDragging ? 'mm-book mm-book--hero mm-blank-book mm-blank-book--drop' : 'mm-book mm-book--hero mm-blank-book',
          onDragOver: (event) => { event.preventDefault(); if (!busy) setBookDragging(true); },
          onDragLeave: () => setBookDragging(false),
          onDrop: (event) => {
            event.preventDefault();
            setBookDragging(false);
            const dropped = Array.from(event.dataTransfer?.files || [])[0];
            if (!busy && dropped && isCoursePackageFile(dropped)) {
              setImportState({ file: dropped });
            } else if (!busy && dropped) {
              setError('书封仅支持拖入 .marmuse.tgz 课程包；个人参考资料请拖入右侧资料区。');
            }
          },
        },
          h('div.mm-blank-book__inner', { 'aria-hidden': true },
            h('div.mm-blank-book__title', {
              className: trimmedName ? 'mm-blank-book__title' : 'mm-blank-book__title mm-blank-book__title--empty',
            }, trimmedName || rt('untitled_course')),
            h('span.mm-blank-book__rule'))),
        h('p.mm-cover-swatches__hint', null, '封面将在立册后自动生成，后续可随时修改。')),

      h('div.mm-blank-course__form', null,
        h('div.mm-blank-eyebrow', null,
          h('p.mm-hero__eyebrow', null, '空白新册 · 写下书名即可进入建纲对话'),
          workspace ? h('button.mm-blank-import-link', {
            type: 'button',
            disabled: busy,
            'data-proto': 'new-course-import',
            onClick: () => setImportState({ file: null }),
          }, '已有课程包？从本地导入 →') : null),
        h('input.mm-blank-title', {
          ref: nameRef,
          type: 'text',
          value: name,
          maxLength: 120,
          disabled: busy,
          'aria-label': '课程名称',
          placeholder: '输入想学的课程名称…',
          autoComplete: 'off',
          onChange: (event) => setName(event.target.value),
          onKeyDown: e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit(e); },
        }),
        h('textarea.mm-blank-goal', {
          'aria-label': '学习目标', rows: 2, value: goal, disabled: busy, maxLength: 2000,
          placeholder: '学习目标（选填） · 想解决什么问题？目前有哪些基础？',
          onChange: e => setGoal(e.target.value),
        }),
        h('div.mm-blank-field', null,
          h('div.mm-blank-field__head', null,
            h('span.mm-blank-field__label', null, '建课方式')),
          h('div.mm-plan-modes', { role: 'radiogroup', 'aria-label': '建课方式' },
            PLANNING_OPTIONS.map((opt) => h('button', {
              key: opt.id,
              type: 'button',
              role: 'radio',
              'aria-checked': mode === opt.id ? 'true' : 'false',
              'data-proto': 'plan-mode-' + opt.id,
              className: 'mm-plan-mode',
              disabled: busy,
              onClick: () => setMode(opt.id),
            },
              h('span.mm-plan-mode__head', null,
                h('span.mm-plan-mode__title', null, opt.title),
                opt.id === 'deep' ? h('span.mm-plan-mode__tag', null, '推荐') : null),
              h('span.mm-plan-mode__desc', null, opt.desc))))),
        h('div.mm-blank-field', null,
          h('div.mm-blank-field__head', null,
            h('span.mm-blank-field__label', null, '附带个人资料（选填）'),
            h('span.mm-meta', null, 'PDF、PPT、Word、Markdown、图片等，原样保存并发给建纲模型，单文件 ≤ 50 MB')),
          h('input', {
            ref: fileInputRef,
            type: 'file',
            multiple: true,
            accept: REFERENCE_ACCEPT,
            hidden: true,
            'aria-label': '选择附带资料文件',
            onChange: (event) => {
              appendFiles(event.target.files);
              event.target.value = '';
            },
          }),
          h('div', {
            className: dragging ? 'mm-dropzone mm-dropzone--active' : 'mm-dropzone',
            'data-proto': 'new-course-dropzone',
            onDragOver: (event) => { event.preventDefault(); if (!busy) setDragging(true); },
            onDragLeave: () => setDragging(false),
            onDrop: (event) => {
              event.preventDefault();
              setDragging(false);
              if (!busy) appendFiles(event.dataTransfer?.files);
            },
          },
            h('button.mm-dropzone__trigger', {
              type: 'button',
              disabled: busy,
              onClick: () => fileInputRef.current?.click(),
            }, items.length ? '＋ 继续添加资料' : '＋ 点击选择或拖入课本、PPT、考纲与笔记'),
            items.length ? h('ul.mm-fileitems', null, items.map((item, idx) => h('li.mm-fileitem', { key: item.file.name + '-' + item.file.size + '-' + idx },
              h('div.mm-fileitem__head', null,
                h('span.mm-fileitem__name', { title: item.file.name }, item.file.name),
                h('span.mm-meta', null, formatFileSize(item.file.size)),
                h('button.mm-filechip__remove', {
                  type: 'button',
                  disabled: busy,
                  'aria-label': '移除 ' + item.file.name,
                  onClick: () => setItems((prev) => prev.filter((_, i) => i !== idx)),
                }, '×')),
              h('input.mm-input.mm-fileitem__note', {
                type: 'text',
                value: item.note,
                maxLength: 200,
                disabled: busy,
                'aria-label': item.file.name + ' 的用途说明',
                placeholder: '用途说明（选填），如：主教材 / 期末考纲 / 补充例题',
                onChange: (event) => updateItemNote(idx, event.target.value),
              })))) : null)),
        h('details.mm-adv-fold', null,
          h('summary', null, '高级选项：自定义目录标识（默认自动生成）'),
          h('div.mm-adv-fold__body', null,
            h('label.mm-meta', { htmlFor: 'mm-new-course-slug' }, '仅支持小写字母、数字和连字符，留空即可。'),
            h('input.mm-input.mm-slug-input', {
              id: 'mm-new-course-slug',
              type: 'text',
              value: slug,
              maxLength: 80,
              disabled: busy,
              placeholder: '例如 university-physics',
              onChange: (event) => setSlug(event.target.value),
            }))),
        error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
        h('div.mm-blank-course__foot', null,
          h('button.mm-desk__cta', {
            type: 'button', onClick: submit,
            'data-proto': 'create-course-submit',
            disabled: !canSubmit,
          }, busy ? '正在立册并连接总控…' : (mode === 'quick' ? '快速建课 →' : '开始深度定制 →')),
          h('button.mm-desk__outline', {
            type: 'button',
            disabled: busy,
            onClick: onCancel,
          }, '返回书架')))),
    importState && workspace ? h(ImportCourseDialog, {
      workspace,
      initialFile: importState.file,
      onClose: () => setImportState(null),
      onInstalled: (res) => {
        setImportState(null);
        onImported?.(res);
      },
    }) : null);
}
