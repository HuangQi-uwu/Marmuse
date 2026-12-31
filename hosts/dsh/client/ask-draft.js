import { QUOTE_SOURCE_NAME } from '../../../client/src/constants.js';
import { referenceInsertFor, quoteSlots } from './dsh-reference.js';
import { dshInputFacade } from './ask-host.js';
const QUOTE_CHIP_DETECT_LENGTH = 1;
const ASK_DRAFT_RETRY = Symbol('askDraftRetry');

// 获取输入门面与识别自身引用
function inputFacadeFor(held) {
  try {
    return typeof dshInputFacade === 'function' ? dshInputFacade(held) : null;
  } catch {
    return null;
  }
}

function ourOccurrence(state, ref) {
  const occurrences = Array.isArray(state?.occurrences) ? state.occurrences : [];
  for (const occurrence of occurrences) {
    if (!occurrence || occurrence.source !== QUOTE_SOURCE_NAME) continue;
    if (ref && occurrence.ref !== ref) continue;
    return occurrence;
  }
  return null;
}

function askDraftOccurrenceOffset(occurrence) {
  if (occurrence?.offset == null) return 0;
  const value = Number(occurrence.offset);
  return Number.isFinite(value) ? value : 0;
}

function askDraftOccurrenceLength(occurrence) {
  if (occurrence?.length == null) return QUOTE_CHIP_DETECT_LENGTH;
  const value = Number(occurrence.length);
  return Number.isFinite(value) && value > 0 ? value : QUOTE_CHIP_DETECT_LENGTH;
}

function detectOffsetOfClipboardOffset(occurrences, clipboardOffset) {
  const raw = Number(clipboardOffset);
  const target = Number.isFinite(raw) ? raw : 0;
  const chips = (Array.isArray(occurrences) ? occurrences : [])
    .filter(Boolean)
    .map((occurrence, index) => ({
      index,
      offset: askDraftOccurrenceOffset(occurrence),
      length: askDraftOccurrenceLength(occurrence),
    }))
    .sort((a, b) => a.offset - b.offset || a.index - b.index);

  let removed = 0;
  for (const chip of chips) {
    const start = chip.offset;
    const end = start + chip.length;
    if (target <= start) break;
    if (target < end) {
      return start - removed + QUOTE_CHIP_DETECT_LENGTH;
    }
    removed += chip.length - QUOTE_CHIP_DETECT_LENGTH;
  }
  return target - removed;
}

function detectLengthOf(state) {
  const expanded = String(state?.clipboardText || state?.draft || '');
  const occurrences = Array.isArray(state?.occurrences) ? state.occurrences : [];
  return detectOffsetOfClipboardOffset(occurrences, expanded.length);
}

function chipDetectSpan(occurrence, occurrences) {
  const list = Array.isArray(occurrences) ? occurrences : [];
  const start = detectOffsetOfClipboardOffset(
    list,
    askDraftOccurrenceOffset(occurrence),
  );
  return { start, end: start + QUOTE_CHIP_DETECT_LENGTH };
}

function insertPointOf(state) {
  const length = detectLengthOf(state);
  const selectionEnd = state?.selection?.end;
  const caret = state?.caret;
  const raw =
    selectionEnd != null ? selectionEnd : caret != null ? caret : length;
  const point = Number(raw);
  if (!Number.isFinite(point)) return length;
  return Math.max(0, Math.min(length, point));
}

// 宿主返回同步布尔值。版本变化时重新获取快照，最多再试一次。
function askDraftWithRetry(attempt) {
  for (let index = 0; index < 2; index += 1) {
    try {
      const result = attempt();
      if (result !== ASK_DRAFT_RETRY) return result;
    } catch {
      // 最多两次尝试
    }
  }
  return 'failed';
}

// 最靠后的本地引用只需换算一次，外部引用也参与坐标压缩。
function askDraftLastOwnEnd(state) {
  let last;
  for (const item of state.occurrences || []) {
    if (item?.source !== QUOTE_SOURCE_NAME) continue;
    if (!last || item.offset > last.offset) last = item;
  }
  return last ? chipDetectSpan(last, state.occurrences).end : 0;
}

function putQuoteInDraft(held, quote) {
  const facade = inputFacadeFor(held);
  if (
    !facade ||
    !facade.state ||
    typeof facade.state.getSnapshot !== 'function'
  ) {
    return 'unavailable';
  }
  if (typeof facade.insertReference !== 'function') return 'unavailable';
  const insert = referenceInsertFor(quote);
  if (!insert) return 'failed';

  return askDraftWithRetry(() => {
    const state = facade.state.getSnapshot();
    if (!state) return ASK_DRAFT_RETRY;
    if (ourOccurrence(state, insert.ref)) return 'same';

    const length = detectLengthOf(state);
    const point = insertPointOf(state);
    const afterOwn = askDraftLastOwnEnd(state);
    const at = Math.max(0, Math.min(length, Math.max(point, afterOwn)));
    const ok = facade.insertReference(insert, {
      start: at,
      end: at,
      draftRev: state.draftRev,
    });
    return ok === true ? 'in' : ASK_DRAFT_RETRY;
  });
}

function dropQuoteFromDraft(held, ref, occurrenceId) {
  const facade = inputFacadeFor(held);
  if (
    !facade ||
    !facade.state ||
    typeof facade.state.getSnapshot !== 'function'
  ) {
    return 'unavailable';
  }

  return askDraftWithRetry(() => {
    const state = facade.state.getSnapshot();
    if (!state) return ASK_DRAFT_RETRY;
    const occurrences = Array.isArray(state.occurrences) ? state.occurrences : [];
    const hasId = occurrenceId != null && occurrenceId !== '';
    let target = null;
    if (hasId) {
      target =
        occurrences.find(
          (occurrence) =>
            occurrence &&
            occurrence.source === QUOTE_SOURCE_NAME &&
            occurrence.occurrenceId === occurrenceId,
        ) || null;
    } else {
      target = ourOccurrence(state, ref);
    }
    if (!target) return 'gone';

    const span = chipDetectSpan(target, occurrences);
    const payload = {
      start: span.start,
      end: span.end,
      draftRev: state.draftRev,
    };

    if (typeof facade.insertText === 'function') {
      const ok = facade.insertText('', payload);
      return ok === true ? 'gone' : ASK_DRAFT_RETRY;
    }

    if (occurrences.length === 1 && typeof facade.setDraft === 'function') {
      const expanded = String(state.clipboardText || state.draft || '');
      const offset = askDraftOccurrenceOffset(target);
      const length = askDraftOccurrenceLength(target);
      const next = expanded.slice(0, offset) + expanded.slice(offset + length);
      const ok = facade.setDraft(next);
      return ok === false ? ASK_DRAFT_RETRY : 'gone';
    }

    return ASK_DRAFT_RETRY;
  });
}

export function nativeDraft(held) {
  const facade = inputFacadeFor(held);
  if (
    !facade ||
    !facade.state ||
    typeof facade.state.getSnapshot !== 'function'
  ) {
    return null;
  }

  return {
    publish(entries) {
      const id = held?.id;
      if (entries && entries.length) quoteSlots.set(id, entries);
      else quoteSlots.delete(id);
    },
    read() {
      const state = facade.state.getSnapshot();
      const occurrences = Array.isArray(state?.occurrences)
        ? state.occurrences
        : [];
      return {
        quotes: occurrences.filter(
          (occurrence) => occurrence?.source === QUOTE_SOURCE_NAME,
        ),
      };
    },
    subscribe(fn) {
      return facade.state.subscribe?.(fn);
    },
    add(quote) {
      return putQuoteInDraft(held, quote);
    },
    drop(ref, occurrenceId) {
      return dropQuoteFromDraft(held, ref, occurrenceId);
    },
    notify(level, message) {
      return facade.notify?.(level, message);
    },
  };
}
