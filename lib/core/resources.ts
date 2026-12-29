import { splitLines } from './text.ts';

export interface ResourceEntry {
  line: number;
  heading: string;
  nodes: string[];
}

const FENCE_START = /^[ \t]*(`{3,}|~{3,})/;
const HEADING = /^##[ \t]+(.*\S)[ \t]*$/;
const ENTRY_START = /^[-*+][ \t]+\S/;
const NODE_MARK = /[·・|]\s*服务[:：]?\s*(.+?)\s*$/u;

function pickNodes(line: string): string[] {
  const captured = NODE_MARK.exec(line)?.[1];
  if (captured === undefined) return [];
  const text = captured.trim();
  if (text === '') return [];
  const seen = new Set<string>();
  const nodes: string[] = [];
  for (const token of text.split(/[、，,\s]+/u)) {
    if (token === '' || seen.has(token)) continue;
    seen.add(token);
    nodes.push(token);
  }
  return nodes;
}

export function resourceEntries(markdown: string): ResourceEntry[] {
  const entries: ResourceEntry[] = [];
  let heading: string | null = null;
  let fence: string | null = null;
  let line = 0;
  for (const raw of splitLines(markdown)) {
    line += 1;
    if (fence !== null) {
      // 围栏内只认开启标记，其他围栏不改变状态。
      if (FENCE_START.test(raw) && raw.trimStart().startsWith(fence)) fence = null;
      continue;
    }
    const fenceStart = FENCE_START.exec(raw)?.[1];
    if (fenceStart !== undefined) {
      fence = fenceStart;
      continue;
    }
    const headingText = HEADING.exec(raw)?.[1];
    if (headingText !== undefined) {
      heading = headingText.trim();
      continue;
    }
    // 无当前标题或行首缩进时都不产生条目。
    if (heading !== null && ENTRY_START.test(raw)) {
      entries.push({ line, heading, nodes: pickNodes(raw) });
    }
  }
  return entries;
}

export function isSourceSection(heading: string): boolean {
  const text = heading.trim();
  return !/^(?:wisdom|gaps)\b/i.test(text) && !/社区|缺口/.test(text);
}
