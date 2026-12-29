import { fnv1a8 } from '../../../client/src/annotations-kernel.js';

/**
 * 由有序块列表构造纯数据文档模型（块间以 `\n` 连接，支持跨块选区）。
 * 每块输入形如 `{ section, text, line? }`。
 */
export function buildDocModelFromBlocks(rawBlocks) {
  const blocks = [];
  const parts = [];
  let offset = 0;
  for (let i = 0; i < (rawBlocks || []).length; i += 1) {
    const raw = rawBlocks[i];
    if (!raw || typeof raw !== 'object') continue;
    const text = String(raw.text == null ? '' : raw.text);
    const section = String(raw.section == null ? '' : raw.section);
    if (blocks.length > 0) {
      parts.push('\n');
      offset += 1;
    }
    const start = offset;
    parts.push(text);
    offset += text.length;
    blocks.push({
      index: blocks.length,
      section,
      text,
      blockHash: fnv1a8(text),
      start,
      end: offset,
      line: raw.line == null ? null : Number(raw.line),
    });
  }
  return { fullText: parts.join(''), blocks };
}
