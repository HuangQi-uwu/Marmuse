import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { RevisionError } from './revision-error.ts';

export const MAX_FILES = 10000;
export const MAX_BYTES = 512 * 1024 * 1024;
function fail(message) { throw new RevisionError(400, 'body-invalid', message); }
export function sha256(data) { return crypto.createHash('sha256').update(data).digest('hex'); }
export function relPath(value) {
  const p = String(value || '').replaceAll('\\', '/');
  if (!p || p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.split('/').some(part => part === '..' || part === '.' || part === '' || part.includes('\0'))) fail(`包内路径不安全：${value}`);
  return p;
}

function tarHeader(name, size, mode = 0o644, typeflag = 0x30) {
  const block = Buffer.alloc(512, 0);
  const put = (text, offset, length) => Buffer.from(String(text)).copy(block, offset, 0, Math.min(length, Buffer.byteLength(String(text))));
  put(name, 0, 100); put(mode.toString(8).padStart(7, '0') + ' ', 100, 8); put('0000000 ', 108, 8); put('0000000 ', 116, 8);
  put(size.toString(8).padStart(11, '0') + ' ', 124, 12); put(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + ' ', 136, 12);
  block.fill(0x20, 148, 156); block[156] = typeflag; put('ustar\0', 257, 6); put('00', 263, 2);
  let sum = 0; for (const byte of block) sum += byte; put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8); return block;
}
function paxRecord(key, value) {
  const body = ` ${key}=${value}\n`;
  const bodyBytes = Buffer.byteLength(body, 'utf8');
  let len = bodyBytes + String(bodyBytes).length;
  while (Buffer.byteLength(`${len}${body}`, 'utf8') !== len) len = Buffer.byteLength(`${len}${body}`, 'utf8');
  return Buffer.from(`${len}${body}`, 'utf8');
}
function parsePaxPath(buffer) {
  const text = buffer.toString('utf8');
  let i = 0;
  while (i < text.length) {
    const sp = text.indexOf(' ', i);
    if (sp < 0) break;
    const len = Number.parseInt(text.slice(i, sp), 10);
    if (!Number.isSafeInteger(len) || len <= 0) break;
    const rec = Buffer.from(text.slice(i), 'utf8').subarray(0, len).toString('utf8');
    const eq = rec.indexOf('=');
    const key = rec.slice(rec.indexOf(' ') + 1, eq);
    if (key === 'path') return rec.slice(eq + 1).replace(/\n$/, '');
    i += rec.length;
  }
  return '';
}
function makeTar(entries) {
  const chunks = [];
  for (const [name, data] of entries) {
    const nameBytes = Buffer.byteLength(name, 'utf8');
    if (nameBytes > 100) {
      const paxData = paxRecord('path', name);
      const paxName = `PaxHeader/${sha256(name).slice(0, 24)}`;
      chunks.push(tarHeader(paxName, paxData.length, 0o644, 0x78), paxData);
      const paxPad = (512 - paxData.length % 512) % 512;
      if (paxPad) chunks.push(Buffer.alloc(paxPad));
      const fallback = `subject/${sha256(name).slice(0, 32)}`;
      chunks.push(tarHeader(fallback, data.length), data);
    } else {
      chunks.push(tarHeader(name, data.length), data);
    }
    const pad = (512 - data.length % 512) % 512;
    if (pad) chunks.push(Buffer.alloc(pad));
  }
  chunks.push(Buffer.alloc(1024));
  return Buffer.concat(chunks);
}
function readTar(buffer) {
  const out = new Map(); let offset = 0; let total = 0; let nextPaxPath = '';
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512); offset += 512;
    if (header.every(byte => byte === 0)) break;
    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const expectedChecksum = Number.parseInt(header.subarray(148, 156).toString('ascii').replace(/\0.*$/, '').trim(), 8);
    const checkHeader = Buffer.from(header); checkHeader.fill(0x20, 148, 156); let actualChecksum = 0; for (const byte of checkHeader) actualChecksum += byte;
    if (!Number.isFinite(expectedChecksum) || expectedChecksum !== actualChecksum) fail(`包内 tar 校验失败：${rawName}`);
    const sizeText = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = Number.parseInt(sizeText || '0', 8);
    if (!Number.isSafeInteger(size) || size < 0 || size > MAX_BYTES) fail(`包内文件大小不合法：${rawName}`);
    if (offset + size > buffer.length) fail(`包内文件截断：${rawName}`);
    const payload = buffer.subarray(offset, offset + size);
    offset += Math.ceil(size / 512) * 512;
    const typeflag = header[156];
    if (typeflag === 0x78) {
      nextPaxPath = parsePaxPath(payload);
      continue;
    }
    const name = nextPaxPath || (prefix ? `${prefix}/${rawName}` : rawName);
    nextPaxPath = '';
    total += size; if (total > MAX_BYTES) fail('课程包解压后超过 512 MiB 限制。');
    const safe = relPath(name); if (out.has(safe)) fail(`包内文件重复：${safe}`);
    if (typeflag !== 0x30 && typeflag !== 0) fail(`包内只允许普通文件：${safe}`);
    out.set(safe, payload);
    if (out.size > MAX_FILES) fail('包内文件数量超限。');
  }
  return out;
}


export function packEntries(entries) {
  if (entries.length > MAX_FILES) fail('包内文件数量超限。');
  const size = entries.reduce((sum, [, data]) => sum + data.length, 0);
  if (size > MAX_BYTES) fail('课程包连同清单超过 512 MiB 限制。');
  const tar = makeTar(entries);
  if (tar.length > maxTarSize) fail('课程包超出解压上限。');
  return zlib.gzipSync(tar, { level: 9, mtime: 0 });
}

// 文件总量之外为每项保留 tar 头、对齐填充和长文件名 PAX 记录的空间。
const maxTarSize = MAX_BYTES + MAX_FILES * 8192 + 1024;

export function unpackEntries(buffer) {
  let tar;
  try { tar = zlib.gunzipSync(buffer, { maxOutputLength: maxTarSize }); }
  catch { fail('课程包已损坏、解压超限或不是有效的 .marmuse.tgz 文件。'); }
  return readTar(tar);
}
