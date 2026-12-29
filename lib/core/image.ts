// 只检查可用头部和尺寸。传入的可能是大缓冲区里的一个片段，不读取片段以外的数据。
export type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp';
export interface ImageHeader { kind: ImageKind; width: number; height: number }

export function imageKindOfExtension(name: string): ImageKind | null {
  const suffix = /\.(png|jpe?g|gif|webp)$/i.exec(name)?.[1].toLowerCase();
  if (!suffix) return null;
  return suffix === 'jpg' ? 'jpeg' : suffix as ImageKind;
}

export function parseSizeCell(text: string) {
  const parts = text.trim().split(/\s*[×xX*]\s*/);
  if (parts.length !== 2 || !parts.every(p => /^\d+$/.test(p))) return null;
  const [width, height] = parts.map(Number);
  return [width, height].every(n => Number.isInteger(n) && n > 0) ? { width, height } : null;
}

function dimensions(kind: ImageKind, width: number, height: number): ImageHeader | null {
  return width && height ? { kind, width, height } : null;
}

// 跳过 JPEG 元数据和无长度的独立标记，直到遇到第一个帧头。
function jpegFrame(data: DataView): ImageHeader | null {
  let cursor = 2;
  while (cursor < data.byteLength) {
    if (data.getUint8(cursor++) !== 0xff) continue;
    while (cursor < data.byteLength && data.getUint8(cursor) === 0xff) cursor++;
    if (cursor + 3 > data.byteLength) break;
    const tag = data.getUint8(cursor++);
    if (tag === 1 || (tag >= 0xd0 && tag <= 0xd8)) continue;
    const length = data.getUint16(cursor);
    if (length < 2 || tag === 0xd9 || tag === 0xda) break;
    if ((tag & 0xf0) === 0xc0 && ![0xc4, 0xc8, 0xcc].includes(tag)) {
      if (cursor + 7 > data.byteLength) break;
      return dimensions('jpeg', data.getUint16(cursor + 5), data.getUint16(cursor + 3));
    }
    cursor += length;
  }
  return null;
}

function webpCanvas(data: DataView, chunk: string): ImageHeader | null {
  // VP8L 的两个 14 位字段共用一个小端整数。
  if (chunk === 'VP8L' && data.byteLength >= 25 && data.getUint8(20) === 0x2f) {
    const packed = data.getUint32(21, true);
    return dimensions('webp', 1 + (packed & 16383), 1 + ((packed >>> 14) & 16383));
  }
  if (data.byteLength < 30) return null;
  if (chunk === 'VP8X') {
    const pixels = (at: number) => 1 + data.getUint16(at, true) + data.getUint8(at + 2) * 65536;
    return dimensions('webp', pixels(24), pixels(27));
  }
  if (chunk === 'VP8 ' && data.getUint16(23) === 0x9d01 && data.getUint8(25) === 42) {
    return dimensions('webp', data.getUint16(26, true) & 16383, data.getUint16(28, true) & 16383);
  }
  return null;
}

export function parseImageHeader(bytes: Uint8Array): ImageHeader | null {
  if (bytes.byteLength < 9) return null;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number, length = 4) => String.fromCharCode(...bytes.subarray(at, at + length));
  if (data.getUint16(0) === 0xffd8) return jpegFrame(data);
  if (data.byteLength >= 10 && ['GIF87a', 'GIF89a'].includes(tag(0, 6))) {
    return dimensions('gif', data.getUint16(6, true), data.getUint16(8, true));
  }
  if (data.byteLength >= 24 && tag(0, 8) === '\x89PNG\r\n\x1a\n' && tag(12) === 'IHDR') {
    return dimensions('png', data.getUint32(16), data.getUint32(20));
  }
  return tag(0) === 'RIFF' && tag(8) === 'WEBP' ? webpCanvas(data, tag(12)) : null;
}
