// 保留已有学习记录的 PyYAML 标量语义。日期、单字母 y/n 和无小数点的指数仍是文本。
const words = new Map<string, boolean>([
  ['true', true], ['yes', true], ['on', true], ['false', false], ['no', false], ['off', false],
]);

export function resolvePlainScalar(raw: string): string | number | boolean | null {
  if (['', '~', 'null', 'Null', 'NULL'].includes(raw)) return null;
  const bool = words.get(raw.toLowerCase());
  if (bool !== undefined) return bool;
  if (!/^[+\-.\d]/.test(raw)) return raw;
  const sign = raw.startsWith('-') ? -1 : 1;
  const digits = raw.replace(/^[-+]/, '');
  if (/^\.(inf|Inf|INF)$/.test(digits)) return sign * Infinity;
  if (/^\.(nan|NaN|NAN)$/.test(raw)) return NaN;
  const number = digits.replaceAll('_', '');
  if (/^0[0-7_]+$/.test(digits)) return sign * Number('0o' + number.slice(1));
  if (/^(0b[01_]+|0x[\da-fA-F_]+|0|[1-9][\d_]*)$/.test(digits)) return sign * Number(number);
  if (/^\d[\d_]*(?::[0-5]?\d)+(?:\.[\d_]*)?$/.test(digits) && (!digits.startsWith('0') || digits.includes('.'))) {
    return sign * number.split(':').reduce((minutes, part) => minutes * 60 + Number(part), 0);
  }
  if (/^\d[\d_]*\.[\d_]*(?:[eE][+-]\d+)?$/.test(digits) || /^\.[\d_]+$/.test(raw)) {
    return sign * Number(number);
  }
  return raw;
}
