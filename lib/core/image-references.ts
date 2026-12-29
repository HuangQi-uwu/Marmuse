import { decodeImageSrc } from './format-lex.ts';

/** 统一提取课程本地图片；不把普通下载链接算作图片。 */
export function localImageReferences(markdown: string, source: string): Set<string> {
  const refs = new Set<string>();
  const syntax = /:::\s*figure\s+([^\s]+)|!\[(?:\\.|[^\]\\])*\]\(\s*(?:<([^>]+)>|((?:[^()\s]|\([^()]*\))+))|<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  for (const match of markdown.matchAll(syntax)) {
    const raw = match.slice(1).find(Boolean);
    if (!raw || /^(?:[a-z][\w+.-]*:|\/|#)/i.test(raw)) continue;
    const parts = source.split('/').slice(0, -1);
    for (const segment of decodeImageSrc(raw).replaceAll('\\', '/').split('/')) {
      if (!segment || segment === '.') continue;
      if (segment === '..') {
        if (!parts.length) throw new Error('图片引用超出课程范围');
        parts.pop();
      } else parts.push(segment);
    }
    refs.add(parts.join('/'));
  }
  return refs;
}
