import { READER_ROUTES } from './contract.js';
import { requestJson } from './http.js';
import { ReaderSurface } from './appearance.js';
import { emptyState, noticeBox } from './ui-feedback.js';
import { uiButton } from './ui-controls.js';
import { icon } from './icons.js';
import { EmptyLibrary, HomePage } from './home.js';
import { teachingAvailable } from './reader-host.js';
import { ImportCourseDialog } from './course-package-ui.js';
import { NewCoursePage } from './new-course.js';
import { LessonPage, MissingLesson } from './lesson.js';
import { discardLibrarySnapshot, useLibrary, useRefresh } from './library.js';
import { usePaneWidths } from './panes.js';
import { rt } from './reader-locale.js';
import { React, h, useCallback, useEffect, useMemo, useRef, useState } from './runtime.js';
import { SettingsDialog } from './settings.js';
import { courseDeletionMessage } from './storage-result.js';
import { storageRequest, workspaceRequest } from './storage-api.js';
import { SubjectPage } from './subject.js';
import { useAskQuotes } from './use-ask-quotes.js';
import { useProgress } from './use-progress.js';
import { forgetLibraryView, useNavigation, useLessonView } from './app-navigation.js';
import { useAnnotations } from './use-annotations.js';
import { useAttempts } from './use-attempts.js';

/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 顶栏、字号档与阅读端根状态机（app.js）

   职责边界：
     · 顶部导航栏 `TopBar` 与四档字号偏好 `useFont`；
     · 插件根组件 `MarmuseApp`：管理三级视图切换（主页 / 科目页 / 课件页）、
       `readerViewMemory` 位置记忆、作答/草稿/标注串行写队列；
     · 左侧栏图标 `MarmuseIcon`。
   ───────────────────────────────────────────────────────────────────────── */

/* ── 顶栏与字号四档 ──────────────────────────────────────────────────────── */

const FONT_KEY = 'marmuse.font.v1';
const DEFAULT_FONT = 'medium';
const FONT_LEVELS = ['standard', 'medium', 'large', 'xlarge'];

function readFont() {
  try {
    const raw = window.localStorage.getItem(FONT_KEY);
    return FONT_LEVELS.includes(raw) ? raw : DEFAULT_FONT;
  } catch (error) { return DEFAULT_FONT; }
}

function useFont() {
  const [level, setLevel] = useState(readFont);
  const pick = useCallback((next) => {
    const value = FONT_LEVELS.includes(next) ? next : DEFAULT_FONT;
    setLevel(value);
    try { window.localStorage.setItem(FONT_KEY, value); } catch (error) { /* 存储不可用时忽略 */ }
  }, []);
  return [level, pick];
}

function TopBar({ view, subject, node, libraryName, onHome, onSubject, onLesson, onSettings }) {
  const showSubjectCrumb = view !== 'new-course' && !!subject;
  const displayLib = libraryName && libraryName !== '栖白书库' ? libraryName : rt('home');
  return h('header.mm-topbar', null,
    h('nav.mm-crumbs', { 'aria-label': rt('location') },
      h('button.mm-crumb', {
        type: 'button', 'data-proto': 'workspace-home', title: rt('back_home'),
        'aria-current': view === 'home' ? 'page' : null,
        onClick: onHome,
      }, displayLib),
      view === 'new-course' ? h('span.mm-crumbs__sep', null, '/') : null,
      view === 'new-course' ? h('button.mm-crumb.mm-crumb--current', {
        type: 'button', 'aria-current': 'page',
      }, teachingAvailable() ? rt('new_course') : rt('import_course')) : null,
      showSubjectCrumb ? h('span.mm-crumbs__sep', null, '/') : null,
      showSubjectCrumb ? h('button.mm-crumb', {
        type: 'button', title: subject.name,
        'aria-current': view === 'subject' ? 'page' : null,
        onClick: () => onSubject(subject),
      }, subject.name) : null,
      showSubjectCrumb && node ? h('span.mm-crumbs__sep', null, '/') : null,
      showSubjectCrumb && node ? h('button.mm-crumb.mm-crumb--current', {
        type: 'button', 'aria-current': view === 'lesson' ? 'page' : null,
        title: node.title, onClick: () => onLesson(subject, node.id),
      }, node.title) : null),
    h('div.mm-topbar__tools', null,
      uiButton({ className: 'mm-settings-trigger', type: 'button', onClick: onSettings, 'aria-label': '设置', title: '设置', 'data-proto': 'open-settings' },
        icon('settings', 18))));
}

/* ── 插件根组件 ──────────────────────────────────────────────────────────── */

/**
 * 阅读端根组件（主面板与右栏共享）：
 * 对话渲染环境由入口提供，业务组件只透传。
 */
export function MarmuseApp(props) {
  const [restored, reset] = useState({ seq: 0, text: '' });
  const onRestored = (workspace, text) => {
    discardLibrarySnapshot();
    forgetLibraryView(workspace);
    reset(prev => ({ seq: prev.seq + 1, text }));
  };
  return h(ReaderWorkspace, { ...props, key: restored.seq, restoredText: restored.text, onRestored });
}

function ReaderWorkspace({ inRightbar = false, restoredText, onRestored }) {
  const [library, load, setWatchSubject, stages] = useLibrary();
  const reload = useRefresh(load);
  const [paneWidths, resizePane] = usePaneWidths();
  const [font, pickFont] = useFont();
  const workspace = library.status !== 'error' && typeof library.data?.workspace === 'string'
    ? library.data.workspace : '';
  const libraryName = typeof library.data?.library_name === 'string' && library.data.library_name.trim()
    ? library.data.library_name.trim() : '栖白书库';
  const [pendingCourse, setPendingCourse] = useState(null);
  const [fallbackLearnerName, setFallbackLearnerName] = useState('');
  const [settingsIntent, setSettingsIntent] = useState({ page: 'appearance', detail: null, seq: 0 });
  const hasServerLearnerName = !!(library.data && Object.hasOwn(library.data, 'learner_name'));
  useEffect(() => {
    if (!workspace || hasServerLearnerName) return undefined;
    const ctrl = new AbortController();
    requestJson(READER_ROUTES.profile.path, { method: 'GET', headers: { accept: 'application/json' }, signal: ctrl.signal })
      .then(({ response, body }) => {
        if (!ctrl.signal.aborted && response.ok && typeof body?.profile?.values?.name === 'string') {
          setFallbackLearnerName(body.profile.values.name.trim());
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [workspace, hasServerLearnerName, library.readSeq]);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const showToast = useCallback((text, undo = null) => {
    setToast({ text, undo });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => { setToast(null); toastTimer.current = null; }, 4500);
  }, []);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);
  useEffect(() => { if (restoredText && library.status === 'ready') showToast(restoredText); }, [restoredText, library.status, showToast]);
  const rawSubjects = (library.data && library.data.subjects) || [];
  const archivedSubjects = (library.data && library.data.archived) || [];
  const subjects = useMemo(() => {
    if (!pendingCourse || pendingCourse.workspace !== workspace) return rawSubjects;
    if (rawSubjects.some((item) => item.slug === pendingCourse.slug)) return rawSubjects;
    return rawSubjects.concat([{
      slug: pendingCourse.slug,
      name: pendingCourse.name,
      goal: pendingCourse.goal,
      status: '进行中',
      ...(pendingCourse.cover ? { cover: pendingCourse.cover } : {}),
      nodes: [],
      stats: { 未开始: 0, 学习中: 0, 已学完: 0 },
      generations: [],
      reference: [],
      reference_version: '',
      resources_md: '',
      settings: null,
    }]);
  }, [rawSubjects, pendingCourse, workspace]);
  const navigation = useNavigation({ workspace, subjects, inRightbar });
  const { view, slug, nodeId, scroller, goHome, goNewCourse, goSubject, goLesson, applyExtra, setApplyExtra, openCoach, setOpenCoach } = navigation;
  // 书架会预选第一门课，但此时没有正在阅读的科目，不重连推送。
  const watchSlug = view === 'subject' || view === 'lesson' ? slug : '';
  useEffect(() => { setWatchSubject(watchSlug); }, [watchSlug, setWatchSubject]);
  const onCourseCreated = useCallback((created) => {
    setPendingCourse({ ...created, workspace });
    goSubject(created.slug, { openCoach: true });
    reload();
  }, [workspace, goSubject, reload]);
  const onCourseImported = useCallback((installed) => {
    setPendingCourse({ slug: installed.slug, name: installed.name, goal: '', workspace });
    goSubject(installed.slug);
    reload();
    showToast('已导入课程「' + installed.name + '」');
  }, [workspace, goSubject, reload, showToast]);
  const clearInitialCoach = useCallback(() => {
    setPendingCourse((cur) => (cur ? { ...cur, sessionId: '' } : null));
  }, []);
  const { queueQuote, clearQuote, scopedQuotes } = useAskQuotes(workspace, slug, nodeId);
  const { subject, node, readingSubject, progressState, currentProgress, updateProgressStatus } =
    useProgress({ subjects, slug, nodeId, workspace, reload, readSeq: library.readSeq });
  const { lesson, reading, prefs } = useLessonView({ ...navigation, workspace, subject, node, inRightbar });
  const { attempts, record, drafts, recordDraft, flushDraft } =
    useAttempts({ workspace, slug, node, reload, readSeq: library.readSeq });
  const { annotationState, writeAnnotations, annotationPending } = useAnnotations({ workspace, slug, node, reload });
  const onApply = useCallback(() => { setApplyExtra(true); goSubject(subject); }, [goSubject, subject, setApplyExtra]);
  const openStorage = useCallback((detail = null) => {
    setSettingsIntent((prev) => ({ page: 'storage', detail, seq: prev.seq + 1 }));
    prefs.setOpen(true);
  }, [prefs]);
  const openUsage = useCallback((detail = null) => {
    setSettingsIntent((prev) => ({ page: 'usage', detail, seq: prev.seq + 1 }));
    prefs.setOpen(true);
  }, [prefs]);
  const onCourseGone = useCallback((goneSlug) => {
    if (pendingCourse?.slug === goneSlug) setPendingCourse(null);
    if (slug === goneSlug) goHome();
  }, [pendingCourse, slug, goHome]);
  const onRestoreArchived = useCallback(async (item) => {
    if (!workspace || !item?.slug) return;
    try {
      await storageRequest('', { workspace, action: 'restore', subject: item.slug });
      reload();
      showToast('已将「' + item.name + '」恢复上架');
    } catch (reason) {
      showToast(reason.message);
    }
  }, [workspace, reload, showToast]);
  const onCourseArchived = useCallback((archivedItem) => {
    onCourseGone(archivedItem.slug);
    reload();
    showToast('已归档「' + archivedItem.name + '」，文件完整保留', () => {
      void onRestoreArchived({ slug: archivedItem.slug, name: archivedItem.name });
    });
  }, [onCourseGone, reload, showToast, onRestoreArchived]);
  const onCourseDeleted = useCallback((res) => {
    onCourseGone(res.slug);
    reload();
    showToast(courseDeletionMessage(res));
  }, [onCourseGone, reload, showToast]);

  if (library.status === 'loading') {
    return h(ReaderSurface, { 'data-font': font }, emptyState(null, rt('loading_workspace')));
  }
  if (library.status === 'error') {
    return h(ReaderSurface, { 'data-font': font },
      emptyState(null,
        h('div', { style: { fontWeight: 600, marginBottom: 6, color: 'var(--mm-text)' } }, library.locked ? '书库未连接' : rt('workspace_error')),
        h('div', { role: 'status' }, toast?.text || library.error),
        uiButton({ style: { marginTop: 12 }, onClick: async () => {
          if (library.locked) {
            try { await workspaceRequest({ action: 'enter', workspace: library.locked }); }
            catch (error) { showToast(error.message); return; }
          }
          load(false);
        } }, library.locked ? '重新进入' : rt('retry')),
        uiButton({ style: { marginTop: 12, marginLeft: 8 }, onClick: () => {
          setSettingsIntent(prev => ({ page: 'library', seq: prev.seq + 1 })); prefs.setOpen(true);
        } }, '打开书库设置'),
        !library.locked && !library.incompatible && uiButton({ style: { marginTop: 12, marginLeft: 8 }, onClick: () => {
          setSettingsIntent(prev => ({ page: 'saves', seq: prev.seq + 1 })); prefs.setOpen(true);
        } }, '从存档恢复'),
        prefs.open ? h(SettingsDialog, {
          font, onFont: pickFont, prefs, subjects: [], workspace: '',
          initialPage: settingsIntent.page === 'saves' ? 'saves' : 'library', onRestored, intentSeq: settingsIntent.seq + 1,
          onLibraryChange: () => load(false), onNotice: (text) => showToast(text),
          onClosed: () => setSettingsIntent((prev) => ({ ...prev, seq: prev.seq + 1 })),
        }) : null));
  }
  const learnerName = hasServerLearnerName ? (library.data.learner_name || '') : fallbackLearnerName;
  const page = lesson && subject && node ? h(LessonPage, {
    key: workspace, subjects, subject: readingSubject, node, lesson, attempts, record, workspace, learnerName, onRefresh: reload,
    drafts, recordDraft, onDraftBlur: flushDraft,
    onApply: teachingAvailable() ? onApply : null, onLesson: goLesson, onQuote: queueQuote, quotes: scopedQuotes,
    onQuoteClear: clearQuote,
    widths: paneWidths, onResizePane: resizePane, prefs,
    annotations: annotationState,
    onAnnotationsWrite: writeAnnotations,
    onProgressChange: updateProgressStatus,
    progressBusy: !!(currentProgress && currentProgress.busy),
    progressError: (currentProgress && currentProgress.error) || '',
  }) : null;
  return h(ReaderSurface, {
    'data-marmuse-main': inRightbar ? null : 'true',
    'data-font': font, rootRef: prefs.root, tabIndex: -1,
  },
    library.error ? noticeBox('warn', { role: 'status' },
      '学习库刷新失败，当前显示的内容可能已过期。', library.error, uiButton({ onClick: reload }, '重试')) : null,
    view === 'lesson' && currentProgress?.error ? noticeBox('warn', { role: 'status' }, '学习状态未保存：' + currentProgress.error) : null,
    h(TopBar, {
      view, subject, node, libraryName,
      onHome: goHome, onLesson: goLesson,
      onSettings: () => { setSettingsIntent((prev) => ({ page: 'appearance', detail: null, seq: prev.seq + 1 })); prefs.setOpen(true); },
      onSubject: goSubject,
    }),
    prefs.open ? h(SettingsDialog, {
      font, onFont: pickFont, prefs, subjects, unreadable: library.data?.unreadable, workspace, currentSubject: subject?.slug || '',
      initialPage: settingsIntent.page, onRestored,
      pendingWrites: annotationPending || [...progressState.values()].some(item => item.busy)
        || [...attempts.values(), ...drafts.values()].some(item => item.pending || item.dirty),
      initialStorageDetail: settingsIntent.detail,
      intentSeq: settingsIntent.seq,
      onLibraryChange: reload,
      onCourseGone,
      onNotice: (text) => showToast(text),
      onClosed: () => setSettingsIntent((prev) => ({ page: 'appearance', detail: null, seq: prev.seq })),
    }) : null,
    React.Activity && page ? h(React.Activity, { mode: reading ? 'visible' : 'hidden' }, page) : page,
    reading ? null : h('div.mm-scroll', { ref: scroller },
        view === 'new-course'
          ? !teachingAvailable()
            ? h(ImportCourseDialog, { workspace, onClose: goHome, onInstalled: onCourseImported })
            : h(NewCoursePage, {
              workspace,
              onCancel: goHome,
              onCreated: onCourseCreated,
              onImported: onCourseImported,
            })
          : view === 'lesson' && subject && node
          ? h(MissingLesson, {
            subject, node, onSubject: goSubject,
            onProgressChange: updateProgressStatus,
            progressBusy: !!(currentProgress && currentProgress.busy),
            progressError: (currentProgress && currentProgress.error) || '',
          })
          : view === 'subject' && subject
            ? h(SubjectPage, {
              key: workspace + '/' + subject.slug,
              subject, workspace, applyExtra, stages,
              clearApply: () => setApplyExtra(false),
              openCoach,
              clearOpenCoach: () => setOpenCoach(false),
              initialCoachSession: pendingCourse?.workspace === workspace && pendingCourse?.slug === subject.slug ? (pendingCourse.sessionId || '') : '',
              clearInitialCoach,
              onLesson: goLesson, onRefresh: reload, onProgressChange: updateProgressStatus, progressState,
              onOpenStorage: openStorage,
              onOpenUsage: openUsage,
              onCourseArchived,
              onCourseDeleted,
              onNotice: (text) => showToast(text),
            })
            : subjects.length
              ? h(HomePage, {
                subjects,
                archived: archivedSubjects,
                workspace,
                libraryName,
                unreadable: (library.data && library.data.unreadable) || [],
                onSubject: goSubject,
                onLesson: goLesson,
                onRetry: () => load(false),
                onNewCourse: goNewCourse,
                onRestoreArchived,
                onOpenStorage: openStorage,
              })
              : h(EmptyLibrary, {
                unreadable: (library.data && library.data.unreadable) || [],
                archived: archivedSubjects,
                workspace: library.data && library.data.workspace,
                onRetry: () => load(false),
                onNewCourse: goNewCourse,
                onRestoreArchived,
                onOpenStorage: openStorage,
              })),
    toast ? h('div.mm-toast', { role: 'status' },
      h('span', null, toast.text),
      toast.undo ? h('button.mm-toast__undo', {
        type: 'button',
        onClick: () => { const fn = toast.undo; setToast(null); fn(); },
      }, '撤销') : null) : null);
}

/* ── 宿主侧边栏入口图标 ──────────────────────────────────────────────────── */

export function MarmuseIcon({ size }) {
  const s = size || 18;
  return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
    h('path', { d: 'M4 20V6Q4 2 7 5L13 12Q17 17 12 17Q7 17 11 12L17 5Q20 2 20 6V9M20 15V20',
      stroke: 'currentColor', strokeWidth: 1.65, strokeLinecap: 'round', strokeLinejoin: 'round' }),
    h('circle', { cx: 20, cy: 12, r: 1.35, fill: 'currentColor' }));
}
