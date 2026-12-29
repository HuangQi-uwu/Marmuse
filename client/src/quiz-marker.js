import { icon } from './icons.js';
import { STATE_TEXT } from './question-kernel.js';
import { h } from './runtime.js';

/**
 * 正文里的题目标记：正文流里**只留这一颗**，题面与判分都在右栏（规格 §7.2）。
 * 点它 → 右栏滑出并定位到那道题（§4.4）。
 *
 * 组号：标记头上那个圆圈是**组的编号**，与右栏 `.mm-agroup__no` 里的
 * 是同一个数（都从 1 数起），所以「这一颗对应右栏第几组」不用点开就知道；
 * 组号后的文字是这一组的锚点原文。点开之后右栏哪一组是「当前」，是 原有的活。
 */
export function QuizMarker({ anchor, index, count, onOpen }) {
  const state = anchor.resolution || 'missing';
  const group = String((Number(index) || 0) + 1);
  return h('button.mm-qmark', {
    'data-proto': 'quiz-marker', 'data-state': state, 'data-group': group,
    title: '在右栏打开第 ' + group + ' 组题',
    onClick: () => onOpen(index),
  },
    h('span.mm-qmark__no', null, group),
    h('span.mm-qmark__badge', null, '练习'),
    h('span.mm-qmark__text', null, anchor.text || '（没有锚点文字）'),
    h('span.mm-spacer'),
    state === 'resolved'
      ? h('span.mm-qmark__n', null, count + ' 题')
      : h('span.mm-qmark__n.mm-qmark__n--warn', null, STATE_TEXT[state]),
    h('span.mm-qmark__go', { 'aria-hidden': 'true' }, icon('forward', 14)));
}
