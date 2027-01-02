import { makeInteractiveSession } from './interactive-runtime.js';
import { QuizMarker } from './quiz-marker.js';
import { h, useMemo } from './runtime.js';

export function useLessonNavigation({
  workspace, subject,
  node,
  onLesson,
  docRef,
  codeFocus,
  setCodeFocus,
  groups,
  openQuestion,
}) {
  const lessonNavNodes = subject.nodes;
  const lessonNavIndex = lessonNavNodes.findIndex(
    (lessonNavNode) => lessonNavNode.id === node.id,
  );
  const lessonNavPrev = lessonNavIndex > 0
    ? lessonNavNodes[lessonNavIndex - 1]
    : undefined;
  const lessonNavNext = lessonNavIndex === -1
    ? lessonNavNodes[0]
    : lessonNavNodes[lessonNavIndex + 1];

  // 依赖不变时复用上下文与两个回调
  const interactive = useMemo(() => makeInteractiveSession(workspace, subject.slug, node.id, node.revision_version),
    [workspace, subject.slug, node.id, node.revision_version]);
  const lessonNavMarkerCtx = useMemo(
    () => ({
      subject,
      node,
      interactive,
      assetBase: '',
      openLesson: (id) => onLesson(subject, id),
      codeFocus,
      onCodeFocus: setCodeFocus,
      renderAnchor: (block) => {
        const lessonNavGroup = groups[block.quizIndex] || { questions: [] };
        const lessonNavAnchor = lessonNavGroup.anchor
          ? lessonNavGroup.anchor
          : {
              text: block.anchor,
              resolution: 'missing',
              keys: [],
              level: block.level,
            };
        return h(QuizMarker, {
          anchor: lessonNavAnchor,
          index: block.quizIndex,
          count: lessonNavGroup.questions.length,
          onOpen: openQuestion,
        });
      },
    }),
    [subject, node, onLesson, codeFocus, groups, openQuestion, interactive],
  );

  const lessonNavJumpToCode = (selected) => {
    const lessonNavDoc = docRef.current;
    if (!lessonNavDoc) {
      return;
    }
    const lessonNavCode = lessonNavDoc.querySelector(
      '.mm-code[data-line="' + selected.block.line + '"]',
    );
    if (!lessonNavCode) {
      return;
    }
    const lessonNavHits = selected.hits;
    const lessonNavRow = lessonNavCode.querySelectorAll('.mm-code__line')[
      lessonNavHits[0]
    ];
    if (!lessonNavRow) {
      return;
    }
    // 严格按聚焦顺序执行
    setCodeFocus({ ...selected, anchor: null });
    lessonNavRow.tabIndex = -1;
    lessonNavRow.focus({ preventScroll: true });
    lessonNavRow.scrollIntoView({
      block: 'center',
      inline: 'nearest',
      behavior: 'instant',
    });
  };

  return {
    prev: lessonNavPrev,
    next: lessonNavNext,
    markerCtx: lessonNavMarkerCtx,
    jumpToCode: lessonNavJumpToCode,
  };
}
