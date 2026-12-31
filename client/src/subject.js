import { teachingAvailable, teachingService } from './reader-host.js';
import { BookCover } from './book-cover.js';
import { badge, noticeBox } from './ui-feedback.js';
import { lastReadLesson } from './position-storage.js';
import { segmentedControl, uiButton } from './ui-controls.js';
import { GenerationSummary, hasLesson } from './course-generation.js';
import { CourseSettings } from './course-settings.js';
import { TIERS } from './contract.js';
import { inlineNodes } from './inline-render.js';
import { ReferenceSection } from './references.js';
import { Roadmap } from './roadmap.js';
import { icon } from './icons.js';
import { DeleteCourseDialog } from './delete-course-dialog.js';
import { storageRequest } from './storage-api.js';
import { formatTokens } from './usage-format.js';
import { CoverEditorDialog } from './cover-editor.js';
import { ExportCourseDialog } from './course-package-ui.js';
import { sessionsRequest } from './sessions-api.js';
import { h, useEffect, useMemo, useRef, useState } from './runtime.js';
import { SupplementForm, SupplementPanel } from './supplement.js';

export function SubjectPage({
  subject, workspace, applyExtra, clearApply, stages,
  openCoach = false, clearOpenCoach,
  initialCoachSession = '', clearInitialCoach,
  onLesson, onRefresh, onProgressChange, progressState,
  onOpenStorage, onOpenUsage, onCourseArchived, onCourseDeleted, onNotice,
}) {
  const teaching = teachingAvailable();
  const planning = subject.nodes.length === 0;
  const lastId = useMemo(() => lastReadLesson(workspace, subject.slug), [workspace, subject.slug]);
  const available = subject.nodes.concat(subject.supplements || []).filter(hasLesson);
  const previous = available.find(node => node.id === lastId);
  const target = previous || available.find(node => node.id === subject.continue_node) || available[0];
  const done = subject.stats['已学完'] || 0;
  const [section, setSection] = useState(() => (initialCoachSession || openCoach ? '学习总控' : '目录'));
  const [coachMounted, setCoachMounted] = useState(() => !!(initialCoachSession || openCoach));
  const [coachKey, setCoachKey] = useState(0);
  const [supplement, setSupplement] = useState(!!applyExtra);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuBusy, setMenuBusy] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [deleteCourseInfo, setDeleteCourseInfo] = useState(null);
  const menuWrap = useRef(null);
  const isBusy = !!subject.generation?.active || (subject.supplementJobs || []).some(j => j.phase === 'writing');
  useEffect(() => { if (applyExtra) clearApply?.(); }, [applyExtra]);
  useEffect(() => { if (openCoach) clearOpenCoach?.(); }, [openCoach]);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => { if (!menuWrap.current?.contains(e.target)) setMenuOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [menuOpen]);
  const openCoachTab = () => { setCoachMounted(true); setSection('学习总控'); };
  const [submitted, setSubmitted] = useState(null);

  async function handleArchive() {
    if (menuBusy || isBusy || !workspace) return;
    setMenuBusy(true);
    setMenuOpen(false);
    try {
      await storageRequest('', { workspace, action: 'archive', subject: subject.slug });
      onCourseArchived?.(subject);
    } catch (reason) {
      onNotice?.(reason.message);
    } finally {
      setMenuBusy(false);
    }
  }

  async function handleResetCoach() {
    if (menuBusy || isBusy || !workspace) return;
    setMenuBusy(true);
    setMenuOpen(false);
    try {
      const reset = await sessionsRequest({ workspace, action: 'reset-coach', subject: subject.slug });
      if (reset.failed?.length) onNotice?.(reset.failed.map(item => item.message).join(' '));
      if (!reset.oldSessionIds?.length) {
        if (!reset.failed?.length) onNotice?.('当前没有已绑定的学习总控。');
        return;
      }
      setCoachMounted(false);
      setCoachKey((n) => n + 1);
      if (!reset.failed?.length) onNotice?.('已重置「' + subject.name + '」的学习总控，下次进入将开启全新对话。');
    } catch (reason) {
      onNotice?.(reason.message);
    } finally {
      setMenuBusy(false);
    }
  }

  async function openDeletePrompt() {
    if (menuBusy || isBusy || !workspace) return;
    setMenuOpen(false);
    setMenuBusy(true);
    try {
      const qs = 'workspace=' + encodeURIComponent(workspace)
        + '&detail=' + encodeURIComponent(subject.slug) + '&scope=active';
      const detail = await storageRequest(qs);
      setDeleteCourseInfo(detail.course);
    } catch {
      setDeleteCourseInfo({
        slug: subject.slug,
        name: subject.name,
        archived: false,
        planning,
        lessonsTotal: subject.nodes.length,
        refCount: (subject.reference || []).filter((r) => r.source === 'learner').length,
        total: 0,
      });
    } finally {
      setMenuBusy(false);
    }
  }

  // 记录本页是否从筹备态（0 节点）进入；一旦大纲写入完成，浮现轻量跳转条
  const startedPlanning = useRef(planning);
  const [outlineReadyDismissed, setOutlineReadyDismissed] = useState(false);
  const showOutlineReady = startedPlanning.current && !planning && section === '学习总控' && !outlineReadyDismissed;

  const tabNames = !teaching ? ['目录', '参考资料'] : subject.settings ? ['目录', '课程预设', '参考资料', '学习总控'] : ['目录', '参考资料', '学习总控'];

  return h('div.mm-wrap.mm-wrap--subject', null,
    h('header.mm-subhead', null,
      h('div.mm-subhead__cover', { 'aria-hidden': true },
        h(BookCover, { subject, size: 'small', clickable: false })),
      h('div.mm-subhead__body', null,
        h('div.mm-subhead__toprow', null,
          h('div.mm-subhead__head', null,
            h('h1.mm-subhead__title', null, subject.name),
            planning
              ? badge('学习中', { 'data-proto': 'subject-planning' }, h('i.mm-dot.mm-dot--学习中'), '大纲规划中')
              : (subject.status ? badge(null, null, subject.status) : null)),
          workspace ? h('div.mm-subhead__morewrap', { ref: menuWrap },
            h('button.mm-subhead__morebtn', {
              type: 'button',
              'aria-label': '课程管理',
              'aria-expanded': menuOpen,
              'aria-haspopup': 'menu',
              'data-proto': 'subject-more',
              title: '管理此课程',
              onClick: () => setMenuOpen((v) => !v),
            }, icon('more', 18)),
            menuOpen ? h('div.mm-subhead__menu', { role: 'menu' },
              onOpenStorage ? h('button', {
                type: 'button', role: 'menuitem',
                onClick: () => { setMenuOpen(false); onOpenStorage({ slug: subject.slug, scope: 'active' }); },
              }, icon('storage', 15), '查看文件与空间') : null,
              onOpenUsage ? h('button', {
                type: 'button', role: 'menuitem',
                onClick: () => { setMenuOpen(false); onOpenUsage({ slug: subject.slug, scope: 'active' }); },
              }, icon('usage', 15), '查看模型用量') : null,
              h('button', {
                type: 'button', role: 'menuitem', disabled: menuBusy,
                onClick: () => { setMenuOpen(false); setCoverOpen(true); },
              }, icon('appearance', 15), '自定义封面…'),
              h('button', {
                type: 'button', role: 'menuitem', disabled: menuBusy,
                onClick: () => { setMenuOpen(false); setExportOpen(true); },
              }, icon('export', 15), '导出课程包…'),
              h('button', {
                type: 'button', role: 'menuitem', disabled: isBusy || menuBusy,
                onClick: handleArchive,
              }, icon('archive', 15), isBusy ? '制课中暂不可归档' : '归档此课程'),
              teaching && h('button', {
                type: 'button', role: 'menuitem', disabled: isBusy || menuBusy,
                onClick: handleResetCoach,
              }, icon('restore', 15), '重置学习总控'),
              h('hr', null),
              h('button.mm-subhead__danger', {
                type: 'button', role: 'menuitem', disabled: isBusy || menuBusy,
                onClick: openDeletePrompt,
              }, icon('trash', 15), isBusy ? '制课中暂不可删除' : '删除课程…')) : null) : null),
        subject.goal
          ? h('p.mm-subhead__goal', null, inlineNodes(subject.goal, 'sg'))
          : (planning ? h('p.mm-subhead__goal', null, '正在与学习总控共创学习方向与课程大纲。') : null),
        subject.legacyProgress ? h('p.mm-subhead__goal', { role: 'status' },
          '检测到旧版空进度。下次手动保存进度时，将先备份原文件再补全格式。') : null,
        !planning ? h('div.mm-subhead__stats', null,
          h('div.mm-progressbar', {
            role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': subject.nodes.length, 'aria-valuenow': done,
            'aria-label': '已学完 ' + done + ' / ' + subject.nodes.length,
          }, h('i', { style: { width: (subject.nodes.length ? (done / subject.nodes.length) * 100 : 0) + '%' } })),
          h('div.mm-subhead__counts', null, TIERS.map((tier) => badge(tier, { key: tier },
            h('i.mm-dot.mm-dot--' + tier), tier + ' ' + (subject.stats[tier] || 0))))) : null,
        target ? h('div.mm-resume', null,
          uiButton({ 'data-proto': 'resume-lesson', onClick: () => onLesson(subject, target.id) },
            previous ? '继续上一课' : '开始阅读'),
          h('span', { title: target.title }, target.title)) : null)),

    segmentedControl({
      as: 'nav', className: 'mm-switcher', label: '科目页面', selected: section,
      choices: tabNames.map(name => [name, name === '学习总控' && planning ? '建纲对话' : name]),
      onPick: name => {
        if (name === '学习总控') setCoachMounted(true);
        setSection(name);
        setSupplement(false);
        if (name !== '学习总控') setSubmitted(null);
      },
    }),

    showOutlineReady ? h('div.mm-ready-banner', { role: 'status', 'data-proto': 'outline-ready-banner' },
      h('div.mm-ready-banner__text', null,
        h('strong', null, '大纲已落成'),
        ' · 共规划 ', String(subject.nodes.length), ' 节主线课程，可以查看目录并生成第 1 课。'),
      h('button.mm-desk__cta', {
        type: 'button',
        onClick: () => { setOutlineReadyDismissed(true); setSection('目录'); },
      }, '查看目录 →')) : null,

    h('section.mm-block', { hidden: section !== '目录' },
      planning
        ? h('div.mm-planning-empty', { 'data-proto': 'planning-empty-outline' },
          h('h2.mm-planning-empty__title', null, '大纲正在规划中'),
          h('p.mm-planning-empty__desc', null, '与学习总控确认学习范围、基础与节奏后，这里会自动生成完整的章节目录。'),
          teaching ? h('button.mm-desk__cta', { type: 'button', onClick: openCoachTab }, '回到建纲对话 →')
            : h('p.mm-meta', null, '连接 ' + teachingService() + ' 后可继续建纲。'))
        : [
          teaching && supplement ? h(SupplementForm, { key: 'supp-form', subject, workspace, onClose: () => setSupplement(false),
            onSubmitted: result => { setSubmitted(result); setSupplement(false); openCoachTab(); } }) : null,
          subject.project ? noticeBox('brand', { key: 'project', as: 'section' },
            h('div', null, h('b', null, '在做的项目'), h('div', null, subject.project))) : null,
          h(GenerationSummary, { key: 'gen', subject, stages, onRefresh }),
          h(Roadmap, { key: 'roadmap', subject, onRefresh: teaching ? onRefresh : null, onApply: teaching ? () => setSupplement(true) : null, onNode: (id) => onLesson(subject, id), onProgressChange, progressState }),
          subject.usage_summary?.totalTokens > 0 && onOpenUsage ? h('div.mm-usage-foot', { key: 'usage-foot' },
            h('div.mm-usage-foot__info', null,
              icon('usage', 15),
              h('span', null, '本课累计消耗 ', h('strong.mm-num', null, formatTokens(subject.usage_summary.totalTokens)), ' tokens'),
              h('span.mm-usage-foot__parts', null, [
                subject.usage_summary.main > 0 ? '主线 ' + formatTokens(subject.usage_summary.main) : null,
                subject.usage_summary.supplement > 0 ? '补课 ' + formatTokens(subject.usage_summary.supplement) : null,
                subject.usage_summary.revision > 0 ? '修订 ' + formatTokens(subject.usage_summary.revision) : null,
                subject.usage_summary.dialog > 0 ? '对话 ' + formatTokens(subject.usage_summary.dialog) : null,
              ].filter(Boolean).join(' · '))),
            h('button.mm-usage-foot__btn', {
              type: 'button',
              onClick: () => onOpenUsage({ slug: subject.slug, scope: 'active' }),
            }, '查看用量明细 →')) : null,
        ]),

    teaching && coachMounted ? h('div', { hidden: section !== '学习总控' }, h(SupplementPanel, {
      key: coachKey,
      subject, workspace, submitted, planning,
      initialSessionId: initialCoachSession,
      onSessionBound: clearInitialCoach,
      onRefresh, onRead: id => onLesson(subject, id),
    })) : null,
    teaching && subject.settings ? h('div', { hidden: section !== '课程预设' }, h(CourseSettings, { key: subject.slug, subject, workspace, onRefresh, onNotice })) : null,
    h('div', { hidden: section !== '参考资料' }, h(ReferenceSection, { key: subject.slug, subject, workspace, onRefresh })),
    coverOpen ? h(CoverEditorDialog, {
      subject,
      workspace,
      onClose: () => setCoverOpen(false),
      onSaved: () => {
        setCoverOpen(false);
        onRefresh?.();
        onNotice?.('已更新「' + subject.name + '」的封面。');
      },
    }) : null,
    exportOpen ? h(ExportCourseDialog, {
      course: { slug: subject.slug, name: subject.name },
      workspace,
      scope: 'active',
      onClose: () => setExportOpen(false),
      onExported: (res) => {
        setExportOpen(false);
        onNotice?.(res.savedTo ? '已保存到 ' + res.savedTo : '已请求下载 ' + res.filename + '，请查看下载记录。');
      },
    }) : null,
    deleteCourseInfo ? h(DeleteCourseDialog, {
      course: deleteCourseInfo,
      workspace,
      onClose: () => setDeleteCourseInfo(null),
      onArchiveInstead: () => { setDeleteCourseInfo(null); void handleArchive(); },
      onDeleted: (res) => { setDeleteCourseInfo(null); onCourseDeleted?.(res); },
    }) : null);
}
