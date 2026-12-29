import { badge, noticeBox } from './ui-feedback.js';
import { textField } from './ui-fields.js';
import { uiButton } from './ui-controls.js';
import { SELF_RATINGS, gradeChoice, gradeSelf, optionState } from './grading.js';
import { capAnswerText } from './answer-drafts.js';
import { quizInline, quizRichBlocks } from './inline-render.js';
import { letter, questionKind, questionStem } from './question-kernel.js';
import { h, memo, useEffect, useMemo, useState } from './runtime.js';

function SubjectiveBody({
  item, kind, open, setOpen, self, onSelf,
  value = '', onInput = null, onBlur = null, onAsk = null, draftError = '', onRetryDraft = null,
}) {
  const reference = useMemo(() => {
    if (!open) return null;
    const own = kind === '预测验证'
      ? [['预测', '题目提供的预测'], ['比对', '运行结果对照']]
      : [['answer', '参考答案']];
    const fields = kind === '开放题' || String(item.criteria || '').trim() !== ''
      ? [...own, ['criteria', '判分要点']]
      : own;
    return fields.map(([field, label]) => h('div', { className: 'mm-ref', key: field },
      h('h4', null, label), quizRichBlocks(item[field], field)));
  }, [open, item, kind]);
  const prompt = kind === '预测验证' ? '你的预测和理由' : '你的答案和思路';
  const externalText = typeof value === 'string' ? value : '';
  const [localText, setLocalText] = useState(externalText);
  useEffect(() => { setLocalText(externalText); }, [externalText]);
  const text = localText;
  return h('div', null,
    // 受控输入：外层草稿住在 MarmuseApp 的 drafts 里，组件内保留本地态立即回显，
    // 避免逐字输入触发整页重渲染；收起题目 / 展开参考 / 刷新仍从同一份受控值回填。
    textField({
      className: 'mm-ta', rows: 4,
      value: text,
      'data-proto': 'subjective-answer',
      placeholder: prompt, 'aria-label': prompt,
      onChange: (event) => {
        const next = capAnswerText(event.target.value);
        setLocalText(next);
        if (onInput) onInput(next);
      },
      // 失焦立刻写一次（防抖那段「关页丢最后一段」不兜，但 blur 这一下能兜住）
      onBlur: () => { if (onBlur) onBlur(); },
    }),
    h('div', { className: 'mm-btnrow' },
      uiButton({ 'aria-expanded': open, onClick: () => setOpen(!open) }, '参考答案'),
      onAsk ? uiButton({ 'data-proto': 'ask-with-answer',
        disabled: text.trim() === '',
        title: '将题干和作答放入答疑草稿',
        onClick: () => onAsk(text),
      }, '带进答疑') : null,
      text.trim() ? h('span.mm-meta', null, '已写 ' + Array.from(text).length + ' 字') : null,
      draftError ? h('span.mm-meta.mm-meta--warn', { role: 'status' }, draftError,
        onRetryDraft ? uiButton({ onClick: onRetryDraft }, '重试保存') : null) : null),
    open ? h('div', null,
      reference,
      h('div', { className: 'mm-btnrow' },
        h('span', { className: 'mm-meta' }, '自评：'),
        SELF_RATINGS.map((label) => uiButton({ className: 'mm-self', key: label,
          'data-rating': label, 'aria-pressed': self === label,
          onClick: () => { onSelf(label, text); },
        }, label)))) : null);
}

function Question({
  item, index, displayIndex, anchorText = '', node, subject, stateKey, attempts, record,
  drafts, recordDraft, onDraftBlur, onAskAnswer, onAskQuestion,
}) {
  const realIndex = typeof displayIndex === 'number' ? displayIndex : index;
  const displayNo = realIndex + 1;
  // record 会立即更新 attempts。回填和刚点选的结果共用同一份状态。
  const previous = attempts.get(stateKey);
  const kind = questionKind(item);
  const chosen = previous?.chosen;
  const self = previous?.self;
  const [expanded, setOpen] = useState(null);
  const draftEntry = drafts ? drafts.get(stateKey) : undefined;
  // 草稿条目在、文本为空 = 学生把这一版清空了。这是「显式空」，不是「没有草稿」：
  // 不能回落到历史快照的文本，否则删空最后一个字，上次提交的答案又会被填回输入框。
  const draftText = draftEntry && draftEntry.text.trim() !== '' ? draftEntry.text : '';
  // 草稿优先于历史快照：草稿是学生正在写的这一段；只有根本没有草稿条目时才回落。
  const savedAnswer = kind === '预测验证' ? previous?.prediction : previous?.text;
  const answerText = draftEntry ? draftText : (savedAnswer ?? '');
  const writeDraft = typeof recordDraft === 'function' ? recordDraft : () => {};
  const flushDraft = typeof onDraftBlur === 'function' ? onDraftBlur : () => {};
  const objective = kind === '客观题';
  const result = objective && chosen != null ? gradeChoice(chosen, item.ans) : null;
  // 题干缺了就渲染占位：正文标记、作答、判分都照常，不让一道坏题带走整个面板
  const stem = questionStem(item);
  // 草稿与落盘状态更新时复用已排版的题干。
  const stemContent = useMemo(() => stem.missing ? null : quizRichBlocks(item.q, 'q'), [stem.missing, item.q]);
  // 这一题自己的落盘状态：正在写 / 写成了 / 没写进去（冲突与失败那两句话挂在这里，学生看得见）
  const note = previous && previous.note ? previous.note : null;
  const diskText = note && note.bad
    ? '这次没写进作答数据（本题库文件不动）'
    : (previous && previous.pending ? '正在写进作答数据…' : '已记进作答数据（本题库文件不动）');

  if (!kind) return noticeBox('warn', { className: 'mm-q', 'data-q': displayNo, role: 'alert', 'data-proto': 'question-kind-invalid' },
    '第 ' + displayNo + ' 题缺少或使用了无效的题型 kind。请先修正题库，当前不能作答或自评。');

  return h('div', { className: 'mm-q', 'data-q': displayNo },
    h('div', { className: 'mm-q__ask' },
      h('span', { className: 'mm-q__no' }, 'Q' + displayNo),
      // 题型徽标：`mm-q__kind` 是它自己的钩子（贴字的对齐、以及套件与
      // 对比度取样点都指它）。原来这里没有类名，套件里那条「右栏·题型徽标」的取样点
      // 命中的其实是顶部那条里的节点类型 chip。
      badge(null, { className: 'mm-q__kind' }, kind),
      h('div', { className: 'mm-q__text' },
        // 题干读不到时给一颗看得见的占位，而不是让 `undefined.split` 把整个 slot 带走。
        // 带上节点号与题号：学生、老师都能顺着它回工作区把字段补上。
        // 读得到才排版，走 `quizRichBlocks`（支持 `\n` 分段、列表、代码围栏、公式与行内强调）。
        stem.missing
          ? noticeBox('warn', { className: 'mm-q__missing',
            'data-proto': 'question-missing', 'data-missing': 'q', role: 'status',
          },
            h('b', null, '这道题的数据缺了题干'),
            h('span', null, '题库里这道题的 q 是空的（或者写成了别的字段名）。正文标记与作答都照常，补上题干后重新加载这一篇即可。'),
            h('span', { className: 'mm-q__missing__where' },
              '节点 ' + ((node && node.id) || '未知') + ' · 第 ' + displayNo + ' 题'))
          : stemContent,
        note ? h('div', { className: 'mm-q__note', 'data-tone': note.bad ? 'warn' : 'info', role: 'status' }, note.text) : null)),
    objective
      ? h('div', { className: 'mm-q__opts' }, (item.opts || []).map((opt, i) => {
        const state = optionState(i, chosen, item.ans);
        return h('button', {
          className: 'mm-opt', key: i, 'data-state': state, 'data-proto': 'option',
          'aria-pressed': chosen === i,
          onClick: () => record(stateKey, gradeChoice(i, item.ans)),
        }, h('span', { className: 'mm-opt__l' }, letter(i)), h('span', null, quizInline(opt, 'opt' + i)));
      }))
      : h(SubjectiveBody, {
        item, kind, open: expanded ?? !!self, setOpen, self,
        value: answerText,
        onInput: (next) => writeDraft(stateKey, next),
        onBlur: () => flushDraft(stateKey),
        draftError: draftEntry && draftEntry.error,
        onRetryDraft: () => onDraftBlur(stateKey),
        onAsk: typeof onAskAnswer === 'function'
          ? (latest) => onAskAnswer(item, kind, typeof latest === 'string' ? latest : answerText, { index: realIndex, anchor: anchorText })
          : null,
        onSelf: (label, latest) => {
          record(stateKey, gradeSelf(kind, label, latest, answerText));
        },
      }),

    result ? h('div', { className: 'mm-why', 'data-right': String(result.correct) },
      h('b', null, result.correct ? '对了' : '不对，答案是 ' + letter(item.ans)),
      quizRichBlocks(item.why, 'why'),
      h('div', { className: 'mm-meta' }, diskText)) : null,
    typeof onAskQuestion === 'function' ? h('div', { className: 'mm-q__foot' },
      uiButton({
        className: 'mm-q__askbtn',
        'data-proto': 'ask-question',
        title: '把这道题带进右栏答疑（未作答也可提问）',
        onClick: () => onAskQuestion(item, kind, { index: realIndex, anchor: anchorText, text: answerText, chosen: chosen ?? null }),
      }, '问这题')) : null);
}

function sameQuestionProps(prev, next) {
  return prev.item === next.item
    && prev.index === next.index
    && prev.displayIndex === next.displayIndex
    && prev.anchorText === next.anchorText
    && prev.stateKey === next.stateKey
    && prev.node === next.node
    && prev.subject === next.subject
    && prev.attempts.get(prev.stateKey) === next.attempts.get(next.stateKey)
    && (prev.drafts ? prev.drafts.get(prev.stateKey) : undefined) === (next.drafts ? next.drafts.get(next.stateKey) : undefined)
    && prev.record === next.record
    && prev.recordDraft === next.recordDraft
    && prev.onDraftBlur === next.onDraftBlur
    && prev.onAskAnswer === next.onAskAnswer
    && prev.onAskQuestion === next.onAskQuestion;
}

export const MemoQuestion = memo(Question, sameQuestionProps);
