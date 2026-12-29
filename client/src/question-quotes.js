import { gradeChoice } from './grading.js';
import { capAnswerText } from './answer-drafts.js';
import { letter, questionStem } from './question-kernel.js';

// 题目与作答引用文本的共享格式化。
function quoteFirstLine(item, kindText, sectionTitle, answerMode, spec) {
  const hasIndex = Number.isFinite(spec.index);
  const number = hasIndex ? `Q${spec.index + 1}` : '';
  let tag = '';
  if (!answerMode || hasIndex) {
    const parts = [];
    if (kindText) parts.push(kindText);
    if (sectionTitle) parts.push(sectionTitle);
    if (parts.length) tag = `（${parts.join(' · ')}）`;
  }
  const stemInfo = questionStem(item) || {};
  const stem = stemInfo.missing ? '（题干缺失）' : String(stemInfo.text ?? '').trim();
  const head = number + tag;
  return head ? `${head}：${stem}` : stem;
}

function quoteAnswerLine(kindText, value, required = false) {
  const text = capAnswerText(value).trim();
  if (!text && !required) return '';
  const label = kindText === '预测验证' ? '我的预测' : '我的作答';
  return `${label}：${text}`;
}

function composeQuestionQuote(item, kind, lesson, spec, extraLines, answerMode) {
  const sectionTitle = typeof spec.anchor === 'string' ? spec.anchor.trim() : '';
  const head = quoteFirstLine(item, kind, sectionTitle, answerMode, spec);
  return {
    text: [head, ...extraLines].join('\n'),
    anchor: { lesson: String(lesson || ''), section: '', sectionTitle },
  };
}

export function answerQuoteFor(item, kind, text, lesson, details) {
  const line = quoteAnswerLine(kind, text, true);
  return composeQuestionQuote(item, kind, lesson, details || {}, [line], true);
}

export function questionQuoteFor(item, kind, options) {
  const opts = options && typeof options === 'object' ? options : {};
  const extra = [];
  const rawOptions = item ? item.opts : undefined;

  if (kind === '客观题' && Array.isArray(rawOptions) && rawOptions.length > 0) {
    for (let i = 0; i < rawOptions.length; i += 1) {
      const value = rawOptions[i];
      const trimmed = (value == null ? '' : String(value)).trim();
      extra.push(`${letter(i)}. ${trimmed}`);
    }
    const spec = opts;
    if (Number.isFinite(spec.chosen) && spec.chosen >= 0) {
      let chosenLine = `我选了 ${letter(spec.chosen)}`;
      if (Number.isFinite(item?.ans)) {
        const graded = gradeChoice(spec.chosen, item.ans);
        chosenLine += graded && graded.correct ? '，对了' : '，错了';
      }
      extra.push(chosenLine);
    }
  } else {
    const line = quoteAnswerLine(kind, opts.text);
    if (line) extra.push(line);
  }

  return composeQuestionQuote(item, kind, opts.lesson, opts, extra, false);
}
