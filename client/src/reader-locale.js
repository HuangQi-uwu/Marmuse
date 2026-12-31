import { React, useEffect, useState } from './runtime.js';

const READER_NS = 'marmuse-local/reader';
const READER_ZH = {
  learning: '栖白', home: '栖白书屋',
  home_hint: '继续上次的学习，或选择一门课查看目录。',
  start: '从这里开始', resume: '接着上次', no_nodes: '{name} 还没有节点。',
  not_started: '未开始', studying: '学习中', done: '已学完',
  progress: '已学完 {done} / {total}', subject_progress: '{name} 已学完 {done} / {total}',
  start_reading: '开始读 →', continue_reading: '继续读 →', no_lesson: '还没有课件',
  chapters: '{n} 章', subjects: '科目', subject_count: '{n} 门', no_subjects: '还没有科目。',
  book_count: '{n} 册藏书', bookshelf: '书架', bookshelf_hint: '轻点书封进入科目大纲，或新立一册开始规划',
  view_outline: '翻看全书目录（{done}/{total}）→', reading_at: '停驻于：{section}',
  book_done: '已读完', book_progress: '已学 {done}/{total}',
  book_planning: '大纲规划中',
  import_course: '导入课程包', import_hint: '可导入已有课程包，连接 {service} 后可新建课程。',
  new_course: '新建课程', new_course_slot: '新立一册', new_course_sub: '原地开一门空白课',
  untitled_course: '未命名课程', empty_create_cta: '新建第一门课程 →',
  lesson_badge: '第 {n} 课',
  archived_subjects: '已归档 · {n} 册', restore_course: '恢复上架', view_files: '查看文件',
  collapse: '收起', expand: '展开',
  unreadable_one: '有一门科目读不了', unreadable_many: '有 {n} 门科目读不了', retry: '重试',
  empty_workspace: '这个学习工作区里还没有科目。',
  loading_workspace: '正在读学习工作区…', workspace_error: '读不到学习工作区',
  missing_lesson: '这个节点还没有课件内容文件。', progress_notes: '进度笔记',
  lesson_number: '{name} · 第 {n} 课', objective: '本节目标：',
  back_home: '回主页',
  location: '位置',
  render_error: '阅读端这一屏没渲染出来',
  font_hint: '字号档位（只影响本机，记在浏览器本地偏好里）', font: '字号档位',
  font_standard: '字号：小', font_medium: '字号：中', font_large: '字号：大', font_xlarge: '字号：特大',
};
const READER_EN = {
  learning: 'Marmuse', home: 'Marmuse Study',
  home_hint: 'Continue where you left off or choose a subject to browse its outline.',
  start: 'Start here', resume: 'Continue where you left off', no_nodes: '{name} has no nodes yet.',
  not_started: 'Not started', studying: 'In progress', done: 'Completed',
  progress: 'Completed {done} / {total}', subject_progress: '{name}: completed {done} / {total}',
  start_reading: 'Start reading →', continue_reading: 'Continue reading →', no_lesson: 'No lesson yet',
  chapters: '{n} chapters', subjects: 'Subjects', subject_count: '{n} subjects', no_subjects: 'No subjects yet.',
  book_count: '{n} books', bookshelf: 'Bookshelf', bookshelf_hint: 'Select a book to open its outline or start a new one',
  view_outline: 'Browse outline ({done}/{total}) →', reading_at: 'Paused at: {section}',
  book_done: 'Completed', book_progress: '{done}/{total} done',
  book_planning: 'Planning outline',
  import_course: 'Import course', import_hint: 'Import a course package or connect {service} to create a course.',
  new_course: 'New course', new_course_slot: 'New book', new_course_sub: 'Start a blank course',
  untitled_course: 'Untitled course', empty_create_cta: 'Create your first course →',
  lesson_badge: 'Lesson {n}',
  archived_subjects: 'Archived · {n}', restore_course: 'Restore', view_files: 'Files',
  collapse: 'Collapse', expand: 'Expand',
  unreadable_one: 'One subject could not be read', unreadable_many: '{n} subjects could not be read', retry: 'Retry',
  empty_workspace: 'This learning workspace has no subjects yet.',
  loading_workspace: 'Reading the learning workspace…', workspace_error: 'Could not read the learning workspace',
  missing_lesson: 'This node has no lesson content file yet.', progress_notes: 'Progress notes',
  lesson_number: '{name} · Lesson {n}', objective: 'Lesson objective: ',
  back_home: 'Back to home',
  location: 'Location',
  render_error: 'This reader view could not be rendered',
  font_hint: 'Font size (saved in this browser only)', font: 'Font size',
  font_standard: 'Font: small', font_medium: 'Font: medium', font_large: 'Font: large', font_xlarge: 'Font: extra large',
};
const readerLocale = { t: null, strings: READER_ZH, revision: 0, listeners: new Set() };
export function rt(key, params = {}) {
  if (readerLocale.t) return readerLocale.t(key, params);
  return Object.entries(params).reduce((text, [name, value]) =>
    text.split('{' + name + '}').join(String(value)), readerLocale.strings[key] ?? READER_ZH[key] ?? key);
}
// 数据标识与 CSS 后缀仍用原值；只翻译已知三档的显示文字。
export function tierText(tier) {
  return tier === '未开始' ? rt('not_started') : tier === '学习中' ? rt('studying')
    : tier === '已学完' ? rt('done') : tier;
}
function notifyReaderLocale() {
  readerLocale.revision++;
  for (const listener of [...readerLocale.listeners]) listener();
}
export function subscribeReaderLocale(listener) {
  readerLocale.listeners.add(listener);
  return () => readerLocale.listeners.delete(listener);
}
export function useReaderLocale() {
  if (React.useSyncExternalStore) {
    React.useSyncExternalStore(subscribeReaderLocale, () => readerLocale.revision, () => readerLocale.revision);
    return;
  }
  const [, setRevision] = useState(readerLocale.revision);
  useEffect(() => {
    const update = () => setRevision(readerLocale.revision);
    const off = subscribeReaderLocale(update);
    update();
    return off;
  }, []);
}
export function registerReaderLocale(locale) {
  // MCP Apps 提供语言标签，原生宿主提供可订阅的词典服务。
  if (typeof locale === 'string') {
    const strings = /^en\b/i.test(locale) ? READER_EN : READER_ZH;
    if (strings !== readerLocale.strings) {
      readerLocale.strings = strings;
      notifyReaderLocale();
    }
    return;
  }
  const unregister = locale.register(READER_NS, { zh: READER_ZH, en: READER_EN });
  let unsubscribe;
  try {
    readerLocale.t = locale.bind(READER_NS);
    if (typeof locale.subscribe === 'function') unsubscribe = locale.subscribe(notifyReaderLocale);
    notifyReaderLocale();
  } catch (error) {
    if (typeof unsubscribe === 'function') unsubscribe();
    readerLocale.t = null;
    unregister();
    throw error;
  }
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    if (typeof unsubscribe === 'function') unsubscribe();
    readerLocale.t = null;
    unregister();
    notifyReaderLocale();
  };
}
