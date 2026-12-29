// 段内 * 可跨换行但不跨段；用最近星号回退替代递归与正则。
function matchSegment(pattern: string, value: string): boolean {
  let p = 0, v = 0, star = -1, mark = 0;
  while (v < value.length) {
    if (p < pattern.length && pattern[p] === '*') {
      star = p;
      mark = v;
      p++;
    } else if (p < pattern.length && pattern[p] === value[v]) {
      p++;
      v++;
    } else if (star !== -1) {
      p = star + 1;
      mark++;
      v = mark;
    } else {
      return false;
    }
  }
  while (p < pattern.length && pattern[p] === '*') p++;
  return p === pattern.length;
}

// 整段 ** 可匹配零或多段；最近 ** 失配时只多吞一段。
function matchPath(pattern: string[], value: string[]): boolean {
  let p = 0, v = 0, star = -1, mark = 0;
  while (v < value.length) {
    if (p < pattern.length && pattern[p] === '**') {
      star = p;
      mark = v;
      p++;
    } else if (p < pattern.length && matchSegment(pattern[p], value[v])) {
      p++;
      v++;
    } else if (star !== -1) {
      p = star + 1;
      mark++;
      v = mark;
    } else {
      return false;
    }
  }
  while (p < pattern.length && pattern[p] === '**') p++;
  return p === pattern.length;
}

export function matchesPattern(pattern: string, field: string): boolean {
  return pattern.includes('*') ? matchPath(pattern.split('/'), field.split('/')) : pattern === field;
}

export function permitsField(patterns: readonly string[] | undefined, field: string): boolean {
  return patterns?.some(pattern => matchesPattern(pattern, field)) ?? false;
}
