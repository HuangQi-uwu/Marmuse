import { lastReadLesson } from './position-storage.js';
import { parseLesson } from './markdown.js';
import { React, useCallback, useEffect, useMemo, useRef, useState } from './runtime.js';
import { useReaderKeys } from './reader-keys.js';

const readerViewMemory = new Map();

export function forgetLibraryView(workspace) {
  for (const side of [true, false]) readerViewMemory.delete(JSON.stringify([workspace, side]));
}

export function useNavigation({ workspace, subjects, inRightbar }) {
  const [view, setView] = useState('home');
  const [slug, setSlug] = useState('');
  const [nodeId, setNodeId] = useState('');
  const [restoredWorkspace, setRestoredWorkspace] = useState('');

  // 按（工作区 + 入口面板）恢复上次浏览位置
  const viewKey = workspace && JSON.stringify([workspace, inRightbar]);
  (React.useLayoutEffect || useEffect)(() => {
    if (!viewKey || workspace === restoredWorkspace) return;
    const saved = readerViewMemory.get(viewKey);
    const savedSubject = subjects.find((item) => item.slug === saved?.slug);
    const savedNode = savedSubject?.nodes.concat(savedSubject.supplements || []).find((item) => item.id === saved?.nodeId);
    setSlug(savedSubject?.slug || subjects[0]?.slug || '');
    setNodeId(savedNode?.id || '');
    setView(saved?.view === 'lesson' && savedNode ? 'lesson' : saved?.view !== 'home' && savedSubject ? 'subject' : 'home');
    setRestoredWorkspace(workspace);
  }, [viewKey, workspace, restoredWorkspace, subjects]);
  (React.useLayoutEffect || useEffect)(() => {
    if (viewKey && workspace === restoredWorkspace) readerViewMemory.set(viewKey, { view, slug, nodeId });
  }, [viewKey, workspace, restoredWorkspace, view, slug, nodeId]);
  useEffect(() => {
    if (!workspace && !slug && subjects[0]) setSlug(subjects[0].slug);
  }, [subjects, slug, workspace]);
  // 单栏页面（主页/科目页）切换层级时回到顶部；课件页滚动位置由 useReadingPosition 独立管理
  const scroller = useRef(null);
  const whereRef = useRef(null);
  useEffect(() => {
    const where = view + '\u0000' + slug + '\u0000' + nodeId;
    if (whereRef.current === where) return;
    whereRef.current = where;
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [view, slug, nodeId]);

  // Esc 只暂存当前这一课。Activity 隐藏时卸下监听与副作用，保留已排版的 DOM。
  const [parked, setParked] = useState(null);
  const goHome = useCallback(() => setView('home'), []);
  const goNewCourse = useCallback(() => setView('new-course'), []);
  const [applyExtra, setApplyExtra] = useState(false);
  const [openCoach, setOpenCoach] = useState(false);
  const goSubject = useCallback((next, options = null) => {
    const nextSlug = typeof next === 'string' ? next : next.slug;
    if (nextSlug !== slug) { setNodeId(''); setParked(null); }
    const shouldOpenCoach = options?.openCoach ?? (typeof next === 'object' && Array.isArray(next.nodes) && next.nodes.length === 0);
    setOpenCoach(!!shouldOpenCoach);
    setSlug(nextSlug);
    setView('subject');
  }, [slug]);
  const goLesson = useCallback((nextSubject, id) => { setParked(null); setOpenCoach(false); setSlug(nextSubject.slug); setNodeId(id); setView('lesson'); }, []);
  return { view, slug, nodeId, scroller, goHome, goNewCourse, goSubject, applyExtra, setApplyExtra, openCoach, setOpenCoach, goLesson, setParked, parked };
}

export function useLessonView({ view, slug, nodeId, workspace, subject, node, parked, setParked, goHome, goSubject, goLesson, inRightbar }) {
  // 仅保留最近三课的解析结果。进度、作答或标注刷新不会让相同正文重新解析。
  const recentLessons = useRef(new Map());
  const retained = parked && parked.workspace === workspace && parked.slug === slug
    && parked.id === nodeId && parked.markdown === node?.lesson_md;
  const markdown = view === 'lesson' || retained ? node?.lesson_md : null;
  const lesson = useMemo(() => {
    if (!markdown) return null;
    return recentLessons.current.get(markdown) || parseLesson(markdown);
  }, [markdown]);
  useEffect(() => {
    if (!lesson) return;
    const cache = recentLessons.current;
    cache.delete(markdown);
    cache.set(markdown, lesson);
    if (cache.size > 3) cache.delete(cache.keys().next().value);
  }, [markdown, lesson]);
  const reading = view === 'lesson' && subject && node && lesson;
  useEffect(() => {
    if (reading) lastReadLesson(workspace, slug, nodeId);
  }, [reading, workspace, slug, nodeId]);
  const prefs = useReaderKeys(() => {
    if (view === 'lesson' && subject) {
      if (React.Activity && reading) setParked({ workspace, slug, id: nodeId, markdown });
      goSubject(subject);
    }
    else if (view === 'subject' || view === 'new-course') goHome();
    else if (view === 'home') return;
  }, inRightbar, view === 'home' && subject ? () => goSubject(subject)
    : view === 'subject' && subject && node ? () => goLesson(subject, node.id) : null);
  return { lesson, reading, prefs };
}
