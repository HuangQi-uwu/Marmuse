import { QUESTION_KINDS } from './contract.js';

// 锚点状态对应的说明文字
export const STATE_TEXT = {
  resolved: '锚点已对上',
  stale: '锚点与题库键只差空白',
  ambiguous: '一个锚点对上了多个题库键',
  missing: '题库里没有这道题',
};

// 锚点状态对应的补充提示
export const STATE_NOTE = {
  resolved: '',
  stale: '正文里的锚点文字与题库键不完全一致，要人来确认；确认前不判分。',
  ambiguous: '同一段正文下有多个题库键都能对上，选一个才算数。',
  missing: '正文里声明了这个锚点，题库里却没有对应的题，只能标记「这道题缺了」。',
};

// 将序号转为单字符，交给原生规则处理截断
export function letter(i) {
  return String.fromCharCode(65 + i);
}

// 仅接受题型清单中的原样值
export function questionKind(item) {
  const qkKind = item ? item.kind : '';
  for (const qkAllowed of QUESTION_KINDS) {
    if (qkKind === qkAllowed) {
      return qkKind;
    }
  }
  return '';
}

// 提取题干文本并判断是否缺失
/* -- MARMUSE_QUESTION_KERNEL_START -- */
export function questionStem(item) {
  const qkText = item && typeof item.q === 'string' ? item.q : '';
  return {
    text: qkText,
    missing: qkText.trim() === '',
  };
}
/* -- MARMUSE_QUESTION_KERNEL_END -- */
