import { formatLessonOrd } from './constants.js';
import { badge, emptyState, noticeBox } from './ui-feedback.js';
import { DEFAULT_ANNOTATION_COLOR } from './annotations-data.js';
import { useAnnotationHighlights } from './annotations-highlight.js';
import { AnnotationEditor, AnnotationPopover, AnnotationsPane, renderAnchorExcerpt } from './annotations-ui.js';
import { AskPanel } from './ask.js';
import { Inspector } from './attempts.js';
import { useLessonAnnotations } from './lesson-annotations.js';
import { renderLessonContent, renderLessonHeading } from './lesson-document.js';
import { LessonFindPane } from './lesson-find.js';
import { GlossaryPane, LessonNav } from './lesson-nav.js';
import { ProgressStatusBar } from './progress-bar.js';
import { useLessonNavigation } from './lesson-navigation.js';
import { useLessonPanels } from './lesson-panels.js';
import { RailHints, renderLeftRail, renderRightRail } from './lesson-rail.js';
import { useLessonSelection } from './lesson-selection.js';
import { useLessonShortcuts } from './lesson-shortcuts.js';
import { CodePeek } from './code-render.js';
import { inlineNodes } from './inline-render.js';
import { FloatingAskPane, PaneDrawer, PaneHandle, handleAt } from './panes.js';
import { useReadingPosition } from './position.js';
import { rt, tierText } from './reader-locale.js';
import { RenderBoundary } from './render-boundary.js';
import { RevisionPanel } from './revision.js';
import { h, useCallback, useEffect, useMemo, useRef, useState } from './runtime.js';
import { useLessonQuestions } from './lesson-questions.js';

/**
 * 第三级 · 课件阅读页（三栏壳，左右默认收起为窄轨）。
 */
export function LessonPage({
  subjects, subject, node, lesson, attempts, record, workspace, learnerName = '', onRefresh, drafts, recordDraft, onDraftBlur,
  onLesson, onApply, onQuote, quotes, onQuoteClear,
  widths, onResizePane, annotations, onAnnotationsWrite, prefs,
  onProgressChange, progressBusy, progressError,
}) {
  const [picking, setPicking] = useState(false);
  const panels = useLessonPanels({ node, widths, onResizePane, setPicking });
  const {
    leftPanel, setLeftPanel, wantRight, setWantRight, floatAskOpen, setFloatAskOpen, floatAskRect,
    setFloatAskRect, setAsked, tab, setTab, focus, frameRef, railWidths, leftWidth, rightWidth,
    leftDrawer, rightDrawer, leftMode, rightMode, leftOpen, rightOpen, resolvedPaneWidth,
    resize, reset, openTab, toggleFloatAsk, dockFloatAsk, openQuestion, toggleLeftPanel,
  } = panels;
  const [fixItems, setFixItems] = useState([]);
  const fixing = tab === '修复' && (wantRight || picking);
  const fixKey = workspace + '/' + subject.slug + '/' + node.id + '/' + node.revision_version + '/' + (node.record_epoch || '');
  // 面板临时收起时保留草稿，换课或换版时与旧稿隔离。
  const fixDraft = useMemo(() => ({ text: '' }), [fixKey]);
  useEffect(() => { setFixItems([]); setPicking(false); }, [fixKey]);

  // 正文列（`.mm-doc`）：高亮覆盖层的坐标锚，也是划选捕获认 `[data-line]` 块的范围
  const docRef = useRef(null);
  /* 划选气泡与标注界面状态：
     · selMenu        选区附近的统一胶囊气泡（术语 | 查找 | 注释 | 提问）
     · annotEditor    可拖动可缩放的注释编辑器（新建 / 编辑）
     · annotPopover   点高亮正文打开的弹层
     · annotSelected  列表里被 checkbox 选中的标注 id（拼引用用）
     · glossaryLookup 从气泡点「术语查询」时注入左栏术语表的预设搜索词 */
  const [selMenu, setSelMenu] = useState(null);
  const [annotEditor, setAnnotEditor] = useState(null);
  const [annotPopover, setAnnotPopover] = useState(null);
  const [annotSelected, setAnnotSelected] = useState(() => new Set());
  const [lastAnnotColor, setLastAnnotColor] = useState(DEFAULT_ANNOTATION_COLOR);
  const [glossaryLookup, setGlossaryLookup] = useState({ query: '', seq: 0 });
  // 正文滚动区的位置与「读到哪一节」都归它管（切视图回来要回到原位）
  const reading = useReadingPosition(subject.slug + '/' + node.id + (node.position_key ? '/' + node.position_key : ''), lesson);
  const bodyRef = reading.bodyRef;
  useEffect(() => { setAnnotSelected(new Set()); setAnnotEditor(null); setAnnotPopover(null); setSelMenu(null); }, [node.record_epoch]);
  const activeSection = reading.section;
  const annotItems = (annotations && Array.isArray(annotations.items)) ? annotations.items : [];
  const activeAnnotId = annotPopover ? annotPopover.id : (annotEditor && annotEditor.id ? annotEditor.id : null);
  const annotState = useAnnotationHighlights(docRef, annotations, lesson, activeAnnotId);

  const [codeFocus, setCodeFocus] = useState(null);

  const [findRequest, setFindRequest] = useState(null);
  const { appendSelectionToAsk } = useLessonSelection({
    subject, node, lesson, setWantRight, setAsked, setFixItems, picking, setPicking, fixing,
    docRef, setSelMenu, bodyRef,
  });

  function addQuote(selected) {
    onQuote(selected);
    window.getSelection()?.removeAllRanges();
    setSelMenu(null);
    openAsk();
  }

  function openGlossaryLookup(termQuery) {
    setGlossaryLookup((prev) => ({ query: termQuery, seq: prev.seq + 1 }));
    setAsked('left');
    setLeftPanel('glossary');
    setSelMenu(null);
  }

  // 换课 / 换节点：标注的界面状态（选区、编辑器、弹层、多选）不跟过去
  useEffect(() => {
    setSelMenu(null);
    setAnnotEditor(null);
    setAnnotPopover(null);
    setAnnotSelected(new Set());
  }, [subject.slug, node.id]);

  useEffect(() => {
    setCodeFocus(null);
    setFindRequest(null);
  }, [subject.slug, node.id, lesson]);

  const groups = useMemo(() => {
    let offset = 0;
    return (node.anchors || []).map((anchor, index) => {
      const questions = (anchor.resolution || 'missing') === 'resolved' ? (node.pool[anchor.keys[0]] || []) : [];
      const startIndex = offset;
      offset += questions.length;
      return { index, anchor, questions, startIndex };
    });
  }, [node]);
  const total = useMemo(() => groups.reduce((n, group) => n + group.questions.length, 0), [groups]);

  const { prev, next, markerCtx, jumpToCode } = useLessonNavigation({
    subject, node, onLesson, docRef, codeFocus, setCodeFocus, groups, openQuestion,
  });
  const dockedAskOpen = rightOpen && tab === '问答' && !floatAskOpen;
  const lessonFile = node.lesson || '';
  const lessonQuotes = useMemo(() => quotes?.filter((quote) => quote.anchor?.lesson === lessonFile) || [], [quotes, lessonFile]);
  const {
    popoverItem, popoverResolution, openCreateEditor, openAnnotationEditor, saveAnnotationDraft,
    saveAnnotationNoteById, updateAnnotationColorById, deleteAnnotationById, reassignAnnotation,
    handleDocClick, jumpToAnnotation, toggleAnnotationSelected,
  } = useLessonAnnotations({
    node, onAnnotationsWrite, docRef, selMenu, setSelMenu, annotEditor, setAnnotEditor, annotPopover,
    setAnnotPopover, setAnnotSelected, lastAnnotColor, setLastAnnotColor, bodyRef, annotItems,
    annotState,
  });

  /** 切到问答界面：若悬浮问答板已开则留在悬浮板（不打断右栏题目），否则打开停靠右栏「问答」。 */
  const openAsk = useCallback(() => {
    if (floatAskOpen) return;
    setAsked('right');
    setTab('问答');
    setWantRight(true);
  }, [floatAskOpen]);

  const { askWithAnnotations, askWithAnswer, askWithQuestion, askWithGlossary, askAboutFind } =
    useLessonQuestions({ onQuote, openAsk, lessonFile, annotItems, annotSelected });

  const findOpen = leftOpen && leftPanel === 'find';
  appendSelectionToAsk.current = floatAskOpen || dockedAskOpen ? addQuote : null;
  useEffect(() => {
    if (!findOpen) setFindRequest(null);
  }, [findOpen]);
  // 只有主动点击胶囊「查找」才传入选区。快捷键和左轨只负责开关。
  function openFind(selection) {
    setFindRequest({ text: selection?.selectedText, point: selection?.point });
    setSelMenu(null);
    setAsked('left');
    setLeftPanel('find');
  }
  function toggleFind() {
    if (!findOpen) return openFind();
    setLeftPanel(null);
    setAsked('right');
    docRef.current?.focus({ preventScroll: true });
  }

  useLessonShortcuts({
    subject, node, onLesson, prefs, panels, picking, setPicking, docRef, selMenu, setSelMenu,
    annotEditor, setAnnotEditor, annotPopover, setAnnotPopover, codeFocus, setCodeFocus,
    prev, next, findOpen, toggleFind,
  });
  const glossaryCount = (subject.glossary || []).reduce((n, group) => n + group.terms.length, 0);

  // 两条栏的内容先取出来：同一份要挨着两种形态用（并排的一栏 / 盖在正文上的抽屉）
  const nav = leftPanel === 'find'
    ? h(LessonFindPane, { key: fixKey, docRef, lesson, request: findRequest, onAsk: askAboutFind })
    : leftPanel === 'glossary'
    ? h(GlossaryPane, {
      subject,
      workspace,
      node,
      initialQuery: glossaryLookup.query,
      lookupSeq: glossaryLookup.seq,
      onAskGlossary: askWithGlossary,
      onLesson,
      onRefresh,
    })
    : (leftPanel === 'annotations'
      ? h(AnnotationsPane, {
        annotations,
        resolutions: annotState.resolutions,
        docModel: annotState.docModel,
        selected: annotSelected,
        error: annotations && annotations.note ? annotations.note : '',
        pending: annotations?.pending || 0,
        hasSelection: !!(selMenu && selMenu.annotAnchor),
        onToggleSelect: toggleAnnotationSelected,
        onJump: jumpToAnnotation,
        onReassign: reassignAnnotation,
        onSaveEdit: saveAnnotationNoteById,
        onDelete: deleteAnnotationById,
        onAsk: askWithAnnotations,
        subtitle: node.title,
      })
      : h(LessonNav, { workspace, subject: subject.mainSubject || subject, node, onLesson, onApply }));
  const leftLabel = leftPanel === 'find' ? '文内查找' : leftPanel === 'glossary'
    ? '术语表'
    : (leftPanel === 'annotations' ? '注释' : '课程');
  const effectiveRightOpen = rightOpen && !(tab === '问答' && floatAskOpen);
  const inspector = tab === '修复' ? h(RevisionPanel, {
    key: fixKey, workspace, subject, node, docRef, groups, items: fixItems, setItems: setFixItems,
    draft: fixDraft, onRefresh,
    onPick: rightDrawer ? () => { setWantRight(false); setPicking(true); } : null,
  }) : h(Inspector, {
    key: node.quiz_version,
    tab, node, workspace, learnerName, subjects, subject, groups,
    attempts, record, drafts, recordDraft, onDraftBlur, onAskAnswer: askWithAnswer, onAskQuestion: askWithQuestion,
    focus, quotes: lessonQuotes, onQuoteClear, qaHint: prefs?.qaHint || '', qaWeb: prefs?.qaWeb || '',
  });
  const floatingAskBody = floatAskOpen
    ? h(RenderBoundary, { key: subject.slug + '/' + node.id, proto: 'ask', title: '答疑显示失败，请关闭后重新打开' },
      h(AskPanel, { key: JSON.stringify([workspace, subject.slug, node.id]), workspace, learnerName, subjects, subject, node, quotes: lessonQuotes, onQuoteClear, hintMode: prefs?.qaHint || '', webMode: prefs?.qaWeb || '' }))
    : null;

  return h('div.mm-lesson', {
    ref: frameRef,
    'data-left': leftOpen ? '1' : '0', 'data-right': rightOpen ? '1' : '0',
    // 形态也报出来：套件按它分辨「并排」与「盖在正文上」，人看截图时也少猜一层
    'data-left-mode': leftMode, 'data-right-mode': rightMode,
  },
    h(RailHints, { keys: prefs.keys, control: prefs.railHints }),
    renderLeftRail({
      prefs, leftPanel, annotItems, leftOpen, findOpen, toggleFind, glossaryCount, toggleLeftPanel,
    }),

    leftMode === 'column' ? h('aside.mm-left', { 'data-panel': leftPanel, style: { width: leftWidth + 'px' } }, nav) : null,
    leftMode === 'drawer' ? h(PaneDrawer, {
      side: 'left', width: leftDrawer, label: leftLabel, body: nav, onClose: () => { setLeftPanel(null); setAsked('right'); },
    }) : null,

    // 只在面板展开时提供调宽把手，收起后窄轨边缘不接收拖动。
    leftOpen ? h(PaneHandle, {
      side: 'left', value: leftMode === 'drawer' ? leftDrawer : leftWidth,
      style: { left: handleAt('left', railWidths, leftMode, leftWidth, leftDrawer) + 'px' },
      onResize: (next) => resize('left', next), resolveWidth: resolvedPaneWidth, onReset: () => reset('left'),
    }) : null,

    h('div.mm-center', null,
      // 顶部**一条**：第几课 + 课件标题 + 标签 + 小节跳转。
      // 原来标题与小节是两条，各自只占左边一小截；合成一条之后两样都在这条上，
      // 窄画布下这条自己换行（`.mm-center__head` 的 flex-wrap）。
      renderLessonHeading({
        subject, node, lesson, annotations, onProgressChange, progressBusy, activeSection,
      }),
      h('div.mm-center__body', { ref: reading.attach },
        h('article.mm-doc', { ref: docRef, tabIndex: -1, onClick: handleDocClick,
          'data-annotated': annotItems.length ? '1' : null, 'data-finding': findOpen ? '1' : null },
          ...renderLessonContent({
            subject, node, lesson, onLesson, onProgressChange, progressBusy, progressError, prev, next,
            markerCtx,
          }),

          selMenu ? h('div.mm-annot.mm-selbubble', {
            role: 'toolbar',
            'aria-label': '选区操作',
            'data-proto': 'selection-bubble',
            style: { top: selMenu.top + 'px', left: selMenu.left + 'px' },
            onPointerDown: (event) => event.preventDefault(),
          },
            h('button.mm-selbubble__btn', {
              type: 'button', 'data-proto': 'glossary-lookup', title: '在本科目术语表中搜索',
              onClick: () => openGlossaryLookup(selMenu.selectedText),
            }, '术语'),
            h('button.mm-selbubble__btn', {
              type: 'button', 'data-proto': 'find-lookup', title: '在当前课件中查找',
              onClick: () => openFind(selMenu),
            }, '查找'),
            h('button.mm-selbubble__btn', {
              type: 'button', disabled: !selMenu.annotAnchor,
              'data-proto': 'annotation-pick',
              onPointerDown: (event) => event.preventDefault(),
              onClick: openCreateEditor,
            }, '注释'),
            h('button.mm-selbubble__btn', {
              type: 'button', disabled: !selMenu.quote,
              'data-proto': 'qa-chip',
              onPointerDown: (event) => event.preventDefault(),
              onClick: () => addQuote(selMenu.quote),
            }, '提问')) : null,

          annotEditor ? h(AnnotationEditor, {
            key: annotEditor.editorKey, mode: annotEditor.mode,
            initialNote: annotEditor.note || '',
            initialColor: annotEditor.color || lastAnnotColor,
            top: annotEditor.top,
            left: annotEditor.left,
            docRef,
            preview: annotEditor.anchor
              ? renderAnchorExcerpt({ id: annotEditor.id || 'draft', color: annotEditor.color || lastAnnotColor, anchor: annotEditor.anchor }, null, annotState.docModel, 'edprev', 10)
              : null,
            onSave: saveAnnotationDraft,
            onCancel: () => setAnnotEditor(null),
            onDelete: () => { if (annotEditor.id) deleteAnnotationById(annotEditor.id); },
          }) : null,

          annotPopover && popoverItem ? h(AnnotationPopover, {
            item: popoverItem,
            resolution: popoverResolution,
            docModel: annotState.docModel,
            top: annotPopover.top,
            left: annotPopover.left,
            onColorChange: (nextColor) => updateAnnotationColorById(popoverItem.id, nextColor),
            onEdit: () => openAnnotationEditor(popoverItem),
            onDelete: () => deleteAnnotationById(popoverItem.id),
            onClose: () => setAnnotPopover(null),
          }) : null))),

    codeFocus?.anchor ? h(CodePeek, { focus: codeFocus, onDismiss: setCodeFocus, onJump: jumpToCode }) : null,

    floatAskOpen ? h(FloatingAskPane, {
      frameRef,
      rightRail: railWidths.right,
      rect: floatAskRect,
      onRectChange: setFloatAskRect,
      onDock: dockFloatAsk,
      onClose: () => setFloatAskOpen(false),
      body: floatingAskBody,
    }) : null,

    effectiveRightOpen && rightMode === 'column' && tab !== '修复' ? h('aside.mm-right', { style: { width: rightWidth + 'px' } }, inspector) : null,
    // 并排给不了就盖在正文上：说明条 + 收起在 PaneDrawer 里，题目照样点得到
    effectiveRightOpen && (rightMode === 'drawer' || tab === '修复') ? h(PaneDrawer, {
      side: 'right', column: rightMode === 'column', width: rightDrawer || rightWidth, label: tab, body: inspector, onClose: () => setWantRight(false),
    }) : null,

    effectiveRightOpen ? h(PaneHandle, {
      side: 'right', value: rightMode === 'drawer' ? rightDrawer : rightWidth,
      style: { right: handleAt('right', railWidths, rightMode, rightWidth, rightDrawer) + 'px' },
      onResize: (next) => resize('right', next), resolveWidth: resolvedPaneWidth, onReset: () => reset('right'),
    }) : null,

    renderRightRail({
      floatAskOpen, tab, fixItems, picking, total, openTab, toggleFloatAsk, dockedAskOpen, effectiveRightOpen,
    }));
}

/**
 * 节点还没有课件内容文件：别把学生弹回主页，就地说明并给一条回去的路。
 * 这一屏**不进三栏壳**——没有正文可读，左右栏也就没有内容可放。
 */
export function MissingLesson({ subject, node, onSubject, onProgressChange, progressBusy, progressError }) {
  return h('div.mm-wrap', null,
    h('button.mm-crumb', { onClick: () => onSubject(subject) }, '← ' + subject.name),
    h('header.mm-doc__head', null,
      h('p.mm-hero__eyebrow', null, subject.supplemental ? subject.name + ' · ' + node.number : rt('lesson_number', { name: subject.name, n: formatLessonOrd(node.number) })),
      h('h1', null, node.title),
      h('div.mm-doc__chips', null,
        badge('kind', null, node.kind),
        badge(node.tier, null, h('i.mm-dot.mm-dot--' + node.tier), tierText(node.tier)))),
    onProgressChange ? h(ProgressStatusBar, {
      tier: node.tier,
      busy: progressBusy,
      error: progressError,
      onPick: (nextTier) => onProgressChange(subject, node, nextTier),
    }) : null,
    emptyState(null, rt('missing_lesson')),
    node.objective ? h('p.mm-goal', null, h('b', null, rt('objective')), inlineNodes(node.objective, 'mg')) : null,
    node.notes ? noticeBox(null, null, h('div', null, h('b', null, rt('progress_notes')), h('div', null, node.notes))) : null);
}
