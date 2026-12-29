import { bodyStartOf, lessonReferences } from './anchors.ts';
import { FIELD_RE, makeCtx, parseBlocks } from './format.ts';
import { scanDirectiveBody } from './format-lex.ts';

export interface Rename {
  node: string;
  ext: string;
  from: string;
  to: string;
}

type Entry = { name: string; kind: 'file' | 'dir' | 'missing' };
const extensions = ['md', 'quiz.json', 'html'];

// 目录按文件名列出，计划按大纲和同课文件类型排序。每个目标恰好对应一个来源才可移动。
export function planRenames(entries: Entry[], order: ReadonlyMap<string, number>) {
  const groups = new Map<string, Map<string, string[]>>();
  const untouched: { file: string; reason: string }[] = [];
  const duplicates: { node: string; ext: string; files: string[] }[] = [];
  const renames: Rename[] = [];
  for (const { name, kind } of entries) {
    if (kind === 'missing') continue;
    const prefix = /^(\d+)-/.exec(name)?.[1];
    const match = /^\d+-(.+)\.(md|quiz\.json|html)$/.exec(name);
    let reason: string;
    if (kind === 'dir') reason = '是目录，不是课件文件';
    else if (!prefix) reason = '没有「4 位序号-」前缀';
    else if (prefix.length !== 4) reason = `序号 ${prefix} 不是 4 位补零`;
    else if (!match) reason = '认不出的命名（后缀要正好是 md / quiz.json / html）';
    else if (!order.has(match[1])) reason = `节点 id「${match[1]}」不在 curriculum.yaml 的 nodes: 里`;
    else {
      const [, node, ext] = match;
      const group = groups.get(node) ?? new Map<string, string[]>();
      const files = group.get(ext) ?? [];
      files.push(name);
      group.set(ext, files);
      groups.set(node, group);
      continue;
    }
    untouched.push({ file: name, reason });
  }

  for (const [node, number] of order) {
    const group = groups.get(node);
    if (!group) continue;
    for (const ext of extensions) {
      const files = group.get(ext);
      if (!files) continue;
      const to = `${String(number).padStart(4, '0')}-${node}.${ext}`;
      if (files.length > 1) duplicates.push({ node, ext, files });
      else if (files[0] !== to) renames.push({ node, ext, from: files[0], to });
    }
  }
  return { renames, duplicates, untouched };
}

type Reason = { anchor: string; reason: string };

// 复用正文解析结果排除围栏内示例，原文只在目标块的收尾行前插入。
export function planEmptyReasons(source: string, requests: Reason[]) {
  const lines = source.split('\n');
  // 旧课件偶有缩进的题目指令，定位时兼容，写回时保留原缩进和换行。
  const normalized = lines.map(line => line.replace(/^[ \t]+(?=:::\s*quiz\b)/, ''));
  const { blocks } = parseBlocks(normalized, bodyStartOf(lines), lines.length, makeCtx(''));
  const locations = new Map<string, number[]>();
  for (const quiz of lessonReferences(blocks).quizzes) {
    const found = locations.get(quiz.anchor) ?? [];
    found.push(quiz.line);
    locations.set(quiz.anchor, found);
  }
  const seen = new Map<string, number>();
  const issues: { line: number; message: string }[] = [];
  const edits: (Reason & { at: number; text: string })[] = [];
  requests.forEach((item, index) => {
    const anchor = item.anchor.trim(), reason = item.reason.trim();
    const label = '锚点「' + anchor + '」';
    const reject = (message: string, line = 1) => { issues.push({ line, message }); };
    if (!anchor) return reject(`第 ${index + 1} 项的锚点文本是空的`);
    if (!reason) return reject(label + '的理由为空（每项要写理由）');
    if (reason.startsWith('empty_reason')) return reject(label + '的理由里不要再写 empty_reason: 前缀');
    if (/[\r\n]/.test(reason)) return reject(label + '的理由里有换行——一行一个理由');
    if (seen.has(anchor)) return reject(label + `在参数里出现两次（第 ${seen.get(anchor)} 项、第 ${index + 1} 项）`);
    seen.set(anchor, index + 1);

    const found = locations.get(anchor);
    if (!found) return reject(label + '在内容文件里没有对应的 ::: quiz 题目位置');
    if (found.length > 1) return reject(label + `被 ${found.length} 个 ::: quiz 题目位置引用（第 ${found.join('、')} 行）`, found[1]);
    // 标题行号从 1 开始，正好等于下一行在数组中的下标。
    const start = found[0];
    const { stop, nested } = scanDirectiveBody(lines, start, lines.length);
    if (stop === lines.length) return reject(label + '的 ::: quiz 块没有收尾 :::', start);
    if (nested >= 0) return reject(label + '的指令块不能嵌套', nested + 1);
    for (let i = start; i < stop; i++) {
      if (FIELD_RE.exec(lines[i].trim())?.[1] === 'empty_reason') return reject(label + '的块里已经有 empty_reason 了', i + 1);
    }
    const indent = lines[start - 1].match(/^[ \t]*/)?.[0] ?? '';
    const eol = lines[stop < lines.length - 1 ? stop : stop - 1].endsWith('\r') ? '\r\n' : '\n';
    edits.push({ at: stop, anchor, reason, text: indent + 'empty_reason: ' + reason + eol });
  });
  if (issues.length) return { issues, inserted: [], text: source };
  edits.sort((a, b) => a.at - b.at);
  const inserted = edits.map(({ at, anchor, reason, text }, offset) => {
    lines[at] = text + lines[at];
    return { anchor, reason, line: at + 1 + offset };
  });
  return { issues, inserted, text: lines.join('\n') };
}
