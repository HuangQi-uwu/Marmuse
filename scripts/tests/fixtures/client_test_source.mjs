import fs from 'node:fs';

const hook = `if (typeof window !== 'undefined' && window.__MARMUSE_TEST__) {
  window.__MARMUSE_PURE__ = {
    FONT_LEVELS, readFont,
    planPanes, drawerWidth, clampPane, clampDrawer, PANE_LIMITS, MIN_CENTER, DRAWER_SLIT,
    handleAt,
  };
}
const TEST_HOOK = '__marmuse_client_internals';
if (typeof globalThis !== 'undefined' && globalThis[TEST_HOOK]) {
  globalThis[TEST_HOOK]({
    TIERS, QUESTION_KINDS, routeCode, routeMessage, splitFrontmatter,
    ATTEMPTS_ENDPOINT, LIBRARY_ENDPOINT, REFERENCE_ENDPOINT, ASSET_ENDPOINT, EVENTS_ENDPOINT,
    COURSE_ENDPOINT, PROFILE_ENDPOINT, REVISION_ENDPOINT,
    useAnswerDrafts, sendProgressStatus, lastReadLesson, LessonSections, parseLesson, parseBlocks, makeDirective, Block, INLINE,
    uiButton, iconButton, useSearchInput, useModalDialog, textField,
    RAIL_ITEMS, DEFAULT_BINDINGS, activateRail, renderLeftRail, renderRightRail, RailHints, SettingsDialog, PersonalProfilePage,
    ANNOTATION_CONTEXT_LEN,
    fnv1a8, blockIndexAtOffset, buildAnchor, resolveAnchor, annotationQuoteFor,
    PAGE_NS, PAGE_ROW_ID, PAGE_ROW_KEY, STATUS_ENDPOINT, DICT_ZH, DICT_EN, PAGE_CSS,
    WorkspaceSection, WorkspaceSectionBody, WorkspaceConfigCard, WorkspaceConfigBody,
    statusView, progressOf, pickDirectoryOnce,
    GlossaryBody, searchGlossary, findLessonMatches, ReferenceSection, ReferenceList, RoadmapChapter, RoadmapTable,
    Unreadable, EmptyLibrary, HomePage, TopBar, MissingLesson,
    READER_ZH, READER_EN,
    attemptClock, attemptStateKey, attemptQuestionId, attemptFromDisk,
    attemptsToLocal, attemptsFromPayload, attemptsFromReceipt,
    mergeNodeAttempts, settleAttempt, attemptJob, refusalNote, createAttemptWriter,
    ANSWER_TEXT_MAX, DRAFT_SAVE_MS, capAnswerText, draftsFromPayload, mergeNodeDrafts,
    settleDraft, answerQuoteFor, questionQuoteFor,
    Question, QuestionList, QuizCard, SubjectiveBody, readPaneWidths, writePaneWidths,
    CodeCopyButton, copyTextToClipboard,
    PROGRESS_ENDPOINT, PROGRESS_TIERS, ProgressStatusBar, NodeTree, nextProgressTier,
    RenderBoundary, boundaryNote,
    revisionChanges, RevisionPreview, GenerateNext, GenerationSummary, UsagePanel, formatTokens, RoadmapCard,
    questionDraft, QuestionComposer,
    AskPanel: props => AskPanel({ ...props, surface: readerHost().surface?.(props.hostKit) }), SupplementForm, SupplementPanel: props => SupplementPanel({ ...props, surface: readerHost().surface?.(props.hostKit) }), SupplementReview, SubjectPage, CourseSettings, QA_SESSION_ENDPOINT,
    ASK_SESSION_PREFIX, ASK_SESSION_SEP, ASK_RETAIN_SOURCE,
    titleForAskSession, isAskSessionTitle, askSubjectLabel, askNodeLabel,
    askSessionRows, latestAskSessionId, askSessionLabel, readerHost, installReaderHost, hostServices, createAskFeed, askSettled, AskTranscript,
    ASK_SESSIONS_KEY, readAskSessionMemory, writeAskSessionMemory,
    QUOTE_MIN, isMeaningfulSelection, captureQuote, quoteSource, codeTermRanges, codeReferenceFor,
    QUOTE_TRIGGER, QUOTE_SOURCE_NAME, QUOTE_REF_KIND, QUOTE_LABEL_MAX,
    encodeQuoteRef, decodeQuoteRef, quoteForModel, quoteForClipboard, shortQuote,
    referenceInsertFor, quoteReferenceSource, quoteSlots,
    inputFacadeFor, ourOccurrence, putQuoteInDraft, dropQuoteFromDraft,
    QUOTE_CHIP_DETECT_LENGTH, detectLengthOf, detectOffsetOfClipboardOffset, chipDetectSpan, insertPointOf,
    mergeLibraryData, useLibrary,
    MathSpan, renderMathWith, inlineNodes, quizInline, quizRichBlocks, mathNodes, mathParagraphs, mathSource, ensureMath, MATH_ENDPOINT, injectStyles,
    relatedTarget, relatedIsExternal, relatedItemNode,
    ANNOTATION_ENDPOINT, ANNOTATION_STATE_TEXT, ANNOTATION_MATH_SETTLED,
    HIGHLIGHT_NAME, HIGHLIGHT_ACTIVE_NAME,
    ANNOTATION_COLORS, DEFAULT_ANNOTATION_COLOR, ANNOTATION_COLOR_LABELS,
    normalizeAnnotationColor, highlightNameFor, highlightActiveNameFor, buildAnnotationVisuals,
    emptyAnnotations, normalizeAnnotationItem, annotationsFromPayload, annotationsFromReceipt,
    annotationRefusalNote, createAnnotationWriter, sendAnnotations, newId, nowIso,
    atomicTexOf, extractDocumentModel, offsetFromDomPoint, createRangeFromOffsets,
    readAnnotationSelection, syncCssHighlights, clearCssHighlights, hitTestAnnotationAt,
    rebindAnchorFromDoc, useAnnotationHighlights,
    looksLikeBareTex, renderAnnotationRichText, renderAnchorExcerpt, resizeBoxWithAnchor,
    AnnotationColorSwatches, AnnotationsPane, AnnotationEditor, AnnotationPopover,
    PAPER_TEXTURES, PaperTexturePicker, ReaderSurface, bakePaperTile, savePaperTexture,
  });
}`;

/** 在正式脚本的工厂返回前注入白盒访问，仅供 Node 测试夹具使用。 */
function instrumentClientSource(source) {
  const anchor = '    return createPlugin();';
  if (source.split(anchor).length !== 2) throw new Error('客户端工厂返回位置必须唯一');
  return source.replace(anchor, () => hook + '\n' + anchor);
}

export function clientTestSource() {
  const source = fs.readFileSync(new URL('../../../dist/client.js', import.meta.url), 'utf8');
  return instrumentClientSource(source);
}
