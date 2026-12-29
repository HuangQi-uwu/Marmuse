import { annotationQuoteFor } from './annotations-kernel.js';
import { capAnswerText } from './answer-drafts.js';
import { answerQuoteFor, questionQuoteFor } from './question-quotes.js';
import { useCallback } from './runtime.js';

export function useLessonQuestions({ onQuote, openAsk, lessonFile, annotItems, annotSelected }) {
  /** 把多选标注拼成一条引用送进右栏答疑会话草稿。 */
  function askWithAnnotations() {
    const chosen = annotItems.filter((one) => annotSelected.has(one.id));
    if (!chosen.length) return;
    const composed = annotationQuoteFor(chosen, { lesson: lessonFile });
    if (!composed || !composed.text) return;
    onQuote(composed);
    openAsk();
  }

  /**
   * 「带进答疑」将题干与作答插入草稿，保留题目和答疑并排。
   *
   * 宿主**没有提交钩子**（见 `putQuoteInDraft` 上方的注释）：插件只能预填草稿，不能替
   * 学生按发送。`anchor.lesson` 必须是当前课件文件名，否则 LessonPage 的课件过滤
   * 会把 chip 丢掉（`quote.anchor.lesson === lessonFile`）。
   */
  const askWithAnswer = useCallback((item, kind, text, details) => {
    const answer = capAnswerText(text).trim();
    if (!answer) return;
    onQuote(answerQuoteFor(item, kind, answer, lessonFile, details));
    openAsk();
  }, [onQuote, lessonFile, openAsk]);

  const askWithQuestion = useCallback((item, kind, details) => {
    const composed = questionQuoteFor(item, kind, Object.assign({}, details, { lesson: lessonFile }));
    if (!composed || !composed.text) return;
    onQuote(composed);
    openAsk();
  }, [onQuote, lessonFile, openAsk]);

  const askWithGlossary = useCallback((queryText) => {
    const termQuery = String(queryText == null ? '' : queryText).trim();
    if (!termQuery) return;
    onQuote({
      text: '术语查询：' + termQuery + '\n请结合本科目术语表与当前课件，帮我查找并解释这个概念。',
      anchor: { lesson: lessonFile, section: '', sectionTitle: '术语表查询' },
    });
    openAsk();
  }, [onQuote, lessonFile, openAsk]);

  function askAboutFind(query) {
    onQuote({
      text: '文内查找：' + query + '\n请在当前课件中定位相关内容，注明小节并引用原文。找不到时请明确说明。',
      anchor: { lesson: lessonFile, section: '', sectionTitle: '文内查找' },
    });
    openAsk();
  }

  return { askWithAnnotations, askWithAnswer, askWithQuestion, askWithGlossary, askAboutFind };
}
