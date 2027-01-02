import { frontMatterEnd, headerField, scanDirectiveBody, BLOCK_PATTERNS, FENCE_LANGS, fenceMarker, splitPipeCells } from './contract.js';

const blockHeading = new RegExp(BLOCK_PATTERNS.heading);
const blockDirective = new RegExp(BLOCK_PATTERNS.directive);
const blockMathLine = new RegExp(BLOCK_PATTERNS.math);
const bullet = new RegExp(BLOCK_PATTERNS.unordered);
const numbered = new RegExp(BLOCK_PATTERNS.ordered);
const unorderedStart = /^[-*]\s+/;
const orderedStart = /^\d+\.\s+/;

function listMarker(text) {
  // 星号和非标准空白仍按旧课件的阅读规则显示。
  if (numbered.test(text) || orderedStart.test(text)) return orderedStart;
  return bullet.test(text) || unorderedStart.test(text) ? unorderedStart : null;
}

function readerFence(line) {
  const lang = fenceMarker(line);
  if (lang === null) return null;
  // 不扩大未知标签的接受范围。保留原有顶格单词标签的纯文本回退。
  return FENCE_LANGS.includes(lang) || /^```\w*\s*$/.test(line) ? lang : null;
}

function codeEndForTable(text, start) {
  const close = text.indexOf('`', start + 1);
  return close > start ? close : null;
}

function mathEndForTable(text, start) {
  // 阅读旧稿时允许转义美元符号。宿主校验新稿仍按严格语法报告错误。
  if (start + 1 >= text.length || /\s/.test(text[start + 1])) return null;
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '$' && !/\s/.test(text[i - 1])) return i;
  }
  return null;
}

function tableCells(row) {
  return splitPipeCells(row, codeEndForTable, mathEndForTable);
}

function isMultiMathOpen(line) {
  const s = line.trimEnd();
  return s.startsWith('$$') && !s.slice(2).includes('$$');
}

function paragraphBoundary(line) {
  return /^:::|^```|^#{1,6}\s|^\||^>/.test(line) || isMultiMathOpen(line) || readerFence(line) !== null
    || blockMathLine.test(line.trimEnd()) || listMarker(line);
}

import { ASSET_ENDPOINT } from './constants.js';

/* ═══════════════════════════════════════════════════════════════════════
   课件内容文件解析
   目标态规格 §5.1 把渲染从 Python 搬到了阅读端：`::: quiz` / `::: svg` 这些块
   从此由阅读端解释。解析与 Python 渲染器退役前的口径一致（docs/规范/课件内容格式.md §4）。
   ═══════════════════════════════════════════════════════════════════════ */

/**
 * 把内容文件里的图片相对路径换成 Host 的取图地址。
 * 路径相对 **lessons/ 目录**写（格式规范 §4），`../assets/...` 于是落在 <科目>/assets/。
 */
export function assetUrl(subjectSlug, lessonPath, src) {
  if (!src || /^(?:[a-z]+:|\/\/)/i.test(src)) return src;   // 外链不动它（格式规范里也不允许，但别炸）
  // 课件文件在 <科目>/lessons/<文件>.md，而内容里的相对路径是相对 lessons/ 写的
  const base = '/' + String(lessonPath || '').replace(/[^/]+$/, '') + 'lessons/';
  let rel;
  try {
    // pathname 带百分号编码，先解回来，否则下面再编一次就成了双重编码
    rel = decodeURIComponent(new URL(src, 'http://x' + base).pathname).replace(/^\//, '');
  } catch {
    return src;
  }
  // 取图路由已经按 subject 定位了，这里把 <科目>/ 前缀去掉，只留科目内的相对路径
  if (subjectSlug && rel.startsWith(subjectSlug + '/')) rel = rel.slice(subjectSlug.length + 1);
  return ASSET_ENDPOINT + '?subject=' + encodeURIComponent(subjectSlug) + '&path=' + encodeURIComponent(rel);
}

function splitFrontmatter(markdown) {
  markdown = (markdown || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const lines = markdown.split('\n');
  const end = frontMatterEnd(lines);
  if (end <= 0) return { meta: {}, body: markdown };
  const meta = {};
  for (let i = 1; i < end; i++) {
    const field = headerField(lines[i]);
    if (!field || !/^[A-Za-z_][\w-]*$/.test(field.key)) continue;
    // 旧课允许成对引号包裹标题。单独出现在句尾的引号属于正文。
    meta[field.key] = field.value.replace(/^(["'])(.*)\1$/, '$2');
  }
  return { meta, body: lines.slice(end + 1).join('\n') };
}

const isBlank = (line) => /^\s*$/.test(line);
let figureSeq = 0;

function parseBlocks(lines, baseLine = 0) {
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i++; continue; }
    // 这一块的起始行（0-based，相对传进来的 lines）。行号必须在 **push 那个位置**用
    // 它算：循环走到 push 时 i 已经推进到块尾之后了，拿那时的 i 会让每块的行号串位。
    const start = i;

    const open = blockDirective.exec(line);
    if (open) {
      const bodyStart = i + 1;
      const { stop } = scanDirectiveBody(lines, bodyStart, lines.length);
      const body = lines.slice(bodyStart, stop);
      i = stop + 1;
      blocks.push(Object.assign(
        makeDirective(open[1], open[2].trim(), body, baseLine + bodyStart),
        { line: baseLine + start + 1 },
      ));
      continue;
    }

    const fence = readerFence(line);
    if (fence !== null) {
      const code = [];
      i++;
      while (i < lines.length && fenceMarker(lines[i]) !== '') code.push(lines[i++]);
      i++;
      blocks.push({ type: 'code', lang: fence || 'text', code: code.join('\n'), line: baseLine + start + 1 });
      continue;
    }

    const head = /^#{1,6}\s/.test(line) && blockHeading.exec(line);
    if (head) { blocks.push({ type: 'heading', level: head[1].length, text: head[2].trim(), line: baseLine + start + 1 }); i++; continue; }

    const singleMath = blockMathLine.exec(line.trimEnd());
    if (singleMath) {
      blocks.push({ type: 'math', tex: singleMath[1].trim(), line: baseLine + start + 1 });
      i++;
      continue;
    }

    if (isMultiMathOpen(line)) {
      const tex = [];
      const first = line.trimEnd().slice(2);
      if (first.trim()) tex.push(first);
      i++;
      while (i < lines.length) {
        const cur = lines[i].trimEnd();
        if (cur.trim() === '$$') { i++; break; }
        if (cur.endsWith('$$') && !cur.slice(0, -2).includes('$$')) {
          const tail = cur.slice(0, -2);
          if (tail.trim()) tex.push(tail);
          i++;
          break;
        }
        tex.push(lines[i++]);
      }
      blocks.push({ type: 'math', tex: tex.join('\n').trim(), line: baseLine + start + 1 });
      continue;
    }

    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      // 按列切分管道表：保护 `\|`、行内代码 `` `…` `` 与行内公式 `$…$` 内的竖线（如 `$|x|$`、`$\|v\|$`、`$P(A|B)$`）。
      blocks.push({
        type: 'table',
        head: tableCells(rows[0]),
        rows: rows.slice(1).filter((r) => !/^\|[\s:|-]+\|$/.test(r)).map(tableCells),
        line: baseLine + start + 1,
      });
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push({ type: 'quote', text: quote.join(' ').trim(), line: baseLine + start + 1 });
      continue;
    }

    // 列表：**缩进 2 格 = 下一层**（与服务端 `parseList` 同一条口径，见
    // lib/core/format.ts 的 `list-indent` 判据）。这里过去只认顶格的那几行，
    // 缩进的子项会被下面那轮的段落分支收走，渲染成一串「- 二级条目     - 三级条目」
    // ——正文里写着从属关系，页面上却是一段散文。从属层级因此一直是坏的。
    //
    // 条目从「字符串」变成 `{ text, children }`（与服务端 `ListItem` 同构），
    // 缩进由 CSS 的 2 字符一层给出，渲染层不写内联 padding。
    //
    // 同一层的标记类型由**这一层的第一项**锁定（有序 / 无序）——服务端 `parseList`
    // 取的就是 `marker = ordered ? ORDERED_RE : UL_RE`，层内换了标记就收手。
    // 不锁的话，`- 甲` 紧跟 `1. 乙`（中间没有空行）会并成一个无序列表，而服务端把
    // 它们切成两个块：同一份课件，阅读端与服务端的块边界就不一样了。
    if (listMarker(line)) {
      /** 从 `from` 起读**同一层**（缩进都是 `indent`）的条目，遇到更深的就递归挂上去。 */
      const parseListAt = (from, indent) => {
        const items = [];
        let at = from;
        let marker = null;
        while (at < lines.length) {
          const raw = lines[at];
          if (isBlank(raw)) break;
          const lead = raw.length - raw.replace(/^ +/, '').length;
          if (lead !== indent) break;
          if (marker === null) marker = listMarker(raw.slice(lead));
          const match = marker && marker.exec(raw.slice(lead));
          if (!match) break;
          // 行号按 `raw` 的绝对位置算：`baseLine` 是这一片 lines 在原文件里的起点
          // （嵌套指令的 body 是切片），少加它就把子项的行号报回片段的第一行。
          const item = { text: raw.slice(lead + match[0].length).trim(), children: null, line: baseLine + at + 1 };
          at += 1;
          if (at < lines.length && !isBlank(lines[at])) {
            const childLead = lines[at].length - lines[at].replace(/^ +/, '').length;
            if (childLead === indent + 2 && listMarker(lines[at].slice(childLead))) {
              const child = parseListAt(at, indent + 2);
              if (child.items.length) {
                item.children = {
                  type: 'list',
                  ordered: orderedStart.test(lines[at].slice(childLead)),
                  items: child.items,
                };
                at = child.next;
              }
            }
          }
          items.push(item);
        }
        return { items, next: at };
      };
      const parsed = parseListAt(i, 0);
      i = parsed.next;
      blocks.push({
        type: 'list',
        ordered: orderedStart.test(line),
        items: parsed.items,
        line: baseLine + start + 1,
      });
      continue;
    }

    const para = [line];
    i++;
    while (i < lines.length && !isBlank(lines[i])
      && !paragraphBoundary(lines[i])) para.push(lines[i++]);
    const cjk = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
    const text = para.map((part, i) => i && !(cjk.test(para[i - 1].at(-1)) && cjk.test(part[0])) ? ' ' + part : part).join('').trim();
    const blockMath = blockMathLine.exec(text);
    if (blockMath) blocks.push({ type: 'math', tex: blockMath[1].trim(), line: baseLine + start + 1 });
    else blocks.push({ type: 'para', text, line: baseLine + start + 1 });
  }
  return blocks;
}

/** 列表条目：`- [标题](链接) | 说明` 或 `- 标题 | 说明`（没有链接的，例如一本书）。 */
function parseItems(lines) {
  const items = [];
  for (const raw of lines) {
    const text = raw.trim();
    if (!text.startsWith('- ')) continue;
    const body = text.slice(2).trim();
    const linked = /^\[([^\]]+)\]\(([^)\s]+)\)\s*(?:\|\s*(.*))?$/.exec(body);
    if (linked) items.push({ text: linked[1], href: linked[2], note: (linked[3] || '').trim() });
    else {
      const parts = body.split('|');
      items.push({ text: parts[0].trim(), href: '', note: parts.slice(1).join('|').trim() });
    }
  }
  return items;
}

/* ── `::: related` 的链接归到哪─────────────────────────────────
   条目写成 `- [标题](链接)`，而链接常常指的是**本科目的另一课**（格式规范 §4：允许省略
   `.md`，也允许写 `lessons/` 前缀）。正文里那种 `[文字](目标)` 一律按外链开新窗口——那是
   正文的本分，别动；但 `related` 这一种跳转的语义就是「去看那一课」，所以这里就地认三种
   去向（渲染那一侧在 `Block` 的 `related` 分支）：

     · 外链与页内锚点：原样交给 `<a target="_blank">`，与正文链接同一个口径、一个字不改；
     · 本科目里**真有的那一课**：渲染成站内跳转，点了走既有的 `ctx.openLesson`
       （最外层那个 `goLesson`：换科目 slug / 节点 id / 视图），**不开新窗口**；
     · 其余（写错序号或节点 id、或者那一课还没有课件文件）：**不渲染成链接**，留纯文字
       ——死链比不能点更坏。跨科目也落在这一档：本科目的大纲里没有它。

   纯函数：只吃 href 与当前科目的节点清单（`subject.nodes`）。套件在
   `scripts/tests/test_client_related.mjs`（判据表 + 渲染出来的元素形状）。 */

/** 外链与页内锚点：与正文链接同一条判据（有协议头、协议相对、或 `#` 开头）。 */
function relatedIsExternal(href) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(String(href == null ? '' : href).trim());
}

/**
 * 一个 `related` 条目的 href → 去向：
 *
 *   `{ kind: 'external' }`    外链 / 页内锚点，照旧开新窗口
 *   `{ kind: 'lesson', id }`  本科目里真有的那一课（`id` 就是大纲里的节点 id）
 *   `{ kind: 'missing' }`     剩下的，按纯文字显示
 *
 * 「认这些写法」= `<序号>-<节点id>`，可带 `lessons/` 前缀、可带 `.md` 后缀；序号按数值比
 * （`0004` 与 `4` 是同一课——文件名补不补零不影响它是哪一课），节点 id 逐字比。
 * 「真有的那一课」= 大纲里有这个节点、且它带着课件正文（`lesson_md` 非空）：没有正文的
 * 节点点进去只有一句「还没有课件内容文件」，那不叫能点。
 */
export function relatedTarget(href, nodes) {
  const raw = String(href == null ? '' : href).trim();
  if (relatedIsExternal(raw)) return { kind: 'external' };
  // 认 `./`、`lessons/` 前缀与 `.md` 后缀，都可有可无；再深的路径不是「一课的写法」
  const path = raw.replace(/^\.\//, '').replace(/^lessons\//, '').replace(/\.md$/i, '');
  if (path.includes('/')) return { kind: 'missing' };
  const hit = /^(\d+)-(.+)$/.exec(path);
  if (!hit) return { kind: 'missing' };
  const wanted = Number(hit[1]);
  for (const node of nodes || []) {
    if (!node || node.id !== hit[2] || !node.lesson_md) continue;
    if (node.number === '' || node.number == null) continue;
    if (Number(node.number) === wanted) return { kind: 'lesson', id: node.id };
  }
  return { kind: 'missing' };
}

function makeDirective(name, header, body, bodyBaseLine = 0) {
  if (name === 'interactive' && /^[a-z][a-z0-9-]{0,63}$/.test(header) && !body.join('').trim()) return { type: name, id: header };
  if (name === 'quiz') {
    const anchor = /锚点：(.*)$/.exec(header);
    const reason = (/^empty_reason:\s*(.*)$/m.exec(body.join('\n')) || [])[1] || '';
    return {
      type: 'quiz',
      level: header.replace(/锚点：.*$/, '').trim(),
      anchor: anchor ? anchor[1].trim() : '',
      emptyReason: reason.trim(),
    };
  }
  if (name === 'svg' || name === 'figure') {
    const text = body.join('\n');
    const alt = (/^alt:\s*(.*)$/m.exec(text) || [])[1] || '';
    const caption = ((/^caption:\s*(.*)$/m.exec(text) || [])[1] || '').replace(/^图\s*\d+\s*·\s*/, '');
    const block = { type: 'figure', kind: name, alt, caption, figureNo: caption ? ++figureSeq : 0 };
    if (name === 'svg') block.svg = (/<svg(?=[\s/>])(?:[^<>]*\/>|[\s\S]*<\/svg\s*>)/.exec(text) || [])[0] || '';
    else block.src = header.trim();
    return block;
  }
  if (name === 'practice') {
    const parts = header.split('|');
    return { type: 'practice', kind: (parts[0] || '动手做').trim(), title: parts.slice(1).join('|').trim(), blocks: parseBlocks(body, bodyBaseLine) };
  }
  // `::: code <语言>`：与围栏同一个代码块，外加两个**框内**字段位。
  // 为什么这里不复用上面 svg / figure 那条按 `/^alt:/m` 现抠的路子：那两个块的原文是 SVG
  // 标签与图片路径，代码块的原文**本身就可能写着 `alt:` / `caption:`**（YAML、Python 关键字
  // 参数都长这样）。所以字段只在**原文之前**认，原文一开始就逐行照收（与规范 §4 同一条）。
  if (name === 'code') {
    const lang = header.trim();
    let alt = '';
    let caption = '';
    const code = [];
    let inCode = false;
    for (const raw of body) {
      if (!inCode) {
        const text = raw.trim();
        if (!text) continue;
        const field = /^([a-z_]+):\s*(.*)$/.exec(text);
        if (field && (field[1] === 'alt' || field[1] === 'caption')) {
          const value = field[2].trim();
          if (field[1] === 'alt') alt = value;
          else caption = value;   // 代码块的 caption **不编号**：不剥「图 N ·」（那是图序列的写法）
          continue;
        }
        inCode = true;
      }
      code.push(raw);
    }
    return {
      type: 'code', lang: lang || 'text', code: code.join('\n'), alt, caption,
    };
  }
  if (name === 'resources' || name === 'related') return { type: name, items: parseItems(body) };
  if (name === 'tip' || name === 'warn' || name === 'note') {
    return { type: 'callout', tone: name, title: header.trim(), blocks: parseBlocks(body, bodyBaseLine) };
  }
  return { type: 'unknown', name, header, text: body.join('\n').trim() };
}

export function parseLesson(markdown) {
  figureSeq = 0;
  const { meta, body } = splitFrontmatter(markdown);
  // 行号相对**正文**（不含 frontmatter）：解析结果与 `body.split('\n')` 的下标一一对应，
  // 标注的 `line` 因此可以只凭课件正文复算。
  const blocks = parseBlocks(body.split('\n'), 0);
  const sections = [];
  let current = null;
  for (const block of blocks) {
    if (block.type === 'heading' && block.level === 2) {
      if (current && current.blocks.length) sections.push(current);
      current = { index: sections.length, title: block.text, line: block.line, id: 'sec-' + sections.length, blocks: [] };
      continue;
    }
    if (!current) current = { index: 0, title: meta.title || '正文', id: 'sec-0', blocks: [] };
    current.blocks.push(block);
  }
  if (current && current.blocks.length) sections.push(current);
  if (!sections.length) {
    sections.push(current || { index: 0, title: meta.title || '正文', id: 'sec-0', blocks: [] });
  }
  let n = 0;
  for (const block of blocks) if (block.type === 'quiz') block.quizIndex = n++;
  return { meta, blocks, sections };
}

export function findSectionTitle(markdown, sectionId) {
  if (!markdown || !sectionId) return '';
  const sections = parseLesson(markdown).sections;
  const match = sections.find(s => s.id === sectionId || s.title === sectionId)
    || sections.find(s => sectionId.endsWith('-' + s.index));
  return match?.title || '';
}
