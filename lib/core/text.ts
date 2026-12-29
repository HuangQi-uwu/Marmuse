// Python 空白字符对应的正则源码片段
export const PY_WS = '\\t\\n\\v\\f\\r \\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
// 预先构造正则，调用时无需重复创建
const WS_CLASS = `[${PY_WS}]`;
const SPACE_ONLY_RE = new RegExp(`^${WS_CLASS}+$`);
const STRIP_RE = new RegExp(`^${WS_CLASS}+|${WS_CLASS}+$`, 'g');
const RSTRIP_RE = new RegExp(`${WS_CLASS}+$`);
const LINE_BOUNDARY_RE = /\r\n|[\n\r\v\f\u001c-\u001e\u0085\u2028\u2029]/;
export function pyIsSpace(text: string): boolean {
  return text.length > 0 && SPACE_ONLY_RE.test(text);
}
export function pyStrip(text: string): string {
  return String(text).replace(STRIP_RE, '');
}
export function pyRstrip(text: string): string {
  return String(text).replace(RSTRIP_RE, '');
}
export function splitLines(text: string): string[] {
  return text.split(LINE_BOUNDARY_RE);
}
