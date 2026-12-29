import { resolvePlainScalar } from "../core/yaml.ts";
import { RESERVED_STEMS } from "../core/reserved-stems.ts";

export const NOTE_MAX = 200;

// 编解码共用单字符转义表，避免规则分叉。
const SIMPLE_ESCAPES: Readonly<Record<string, string>> = {
  "0": "\u0000", a: "\u0007", b: "\b", t: "\t", n: "\n", v: "\v", f: "\f", r: "\r", e: "\u001b",
  '"': '"', "\\": "\\", "/": "/", N: "\u0085", _: "\u00a0", L: "\u2028", P: "\u2029",
};
// 输出时只使用引号、反斜杠和短控制字符的转义，其他控制字符走 \u。
const QUOTE_ESCAPES: ReadonlyMap<string, string> = new Map(
  Object.entries(SIMPLE_ESCAPES)
    .filter(([key]) => key === '"' || key === "\\" || "0abtnvfre".includes(key))
    .map(([key, value]) => [value, `\\${key}`] as const),
);

export function cleanNoteText(raw: unknown): string | null {
  if (raw == null) return "";
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim();
  return Array.from(text).length > NOTE_MAX ? null : text;
}

export function fileNameStem(title: string): string {
  let stem = String(title).replace(/[\u0000-\u001f\u007f<>"|?*\/\\:]/g, "").replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  stem = Array.from(stem).slice(0, 60).join("").replace(/[.\s]+$/g, "");
  const reserved = RESERVED_STEMS.has(stem.toLowerCase());
  return stem === "" || reserved ? "参考资料" : stem;
}

export function quotedScalar(text: string): string {
  let out = '"';
  for (const ch of String(text)) {
    const escaped = QUOTE_ESCAPES.get(ch);
    if (escaped !== undefined) out += escaped;
    else {
      const cp = ch.codePointAt(0)!;
      out += cp <= 0x1f || cp === 0x7f ? `\\u${cp.toString(16).padStart(4, "0")}` : ch;
    }
  }
  return `${out}"`;
}

export function quoteScalar(input: string): string {
  const text = String(input);
  const needsQuote = text === "" || text.trim() !== text ||
    /["\\\u0000-\u001f\u007f]/.test(text) ||
    /^[-?:,\[\]{}#&*!|>'"%@`]/.test(text) ||
    /:( |$)/.test(text) || /\s#/.test(text) ||
    /^\d{4}-\d{1,2}-\d{1,2}/.test(text) ||
    resolvePlainScalar(text) !== text;
  return needsQuote ? quotedScalar(text) : text;
}

function decodeQuoted(raw: string): string {
  if (raw.length < 2 || raw[0] !== '"' || raw[raw.length - 1] !== '"') return raw;
  const last = raw.length - 1;
  let out = "";
  for (let i = 1; i < last; i++) {
    const ch = raw[i]!;
    if (ch === '"') return raw;
    if (ch !== "\\") { out += ch; continue; }
    const next = raw[++i];
    if (next === undefined || i === last) return raw;
    const simple = SIMPLE_ESCAPES[next];
    if (simple !== undefined) { out += simple; continue; }
    const width = next === "x" ? 2 : next === "u" ? 4 : next === "U" ? 8 : 0;
    if (width > 0) {
      const hex = raw.slice(i + 1, i + 1 + width);
      if (hex.length === width && /^[0-9a-fA-F]+$/.test(hex)) {
        const cp = Number.parseInt(hex, 16);
        if (next !== "U" || cp <= 0x10ffff) {
          out += String.fromCodePoint(cp);
          i += width;
          continue;
        }
      }
    }
    out += `\\${next}`;
  }
  return out;
}

function isDelimiter(line: string): boolean {
  return line.replace(/^\uFEFF/, "").trim() === "---";
}

export function parseFrontMatter(markdown: string): Map<string, string> | null {
  if (typeof markdown !== "string") return null;
  const lines = markdown.split(/\r\n?|\n/);
  if (!isDelimiter(lines[0]!)) return null;
  const end = lines.findIndex((line, index) => index > 0 && isDelimiter(line));
  if (end < 0) return null;
  const result = new Map<string, string>();
  for (const line of lines.slice(1, end)) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    if (key === "") continue;
    result.set(key, decodeQuoted(line.slice(colon + 1).trim()));
  }
  return result;
}
