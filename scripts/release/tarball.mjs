// 只读取本项目 npm pack 生成的 ustar 普通文件及其逐文件 PAX 扩展头。
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const BLOCK = 512;
const utf8 = new TextDecoder('utf-8', { fatal: true });

function text(block, from, length) {
  const raw = block.subarray(from, from + length);
  const end = raw.indexOf(0);
  return utf8.decode(end === -1 ? raw : raw.subarray(0, end));
}

function octal(header, from, length) {
  const value = text(header, from, length).trim();
  if (!/^[0-7]+$/.test(value)) throw new Error('TAR 数值字段无效');
  return Number.parseInt(value, 8);
}

// 每条 PAX 记录的十进制长度包含长度本身、空格和换行，按字节计算。
function paxFields(data) {
  const fields = new Map();
  for (let start = 0; start < data.length;) {
    const space = data.indexOf(32, start);
    if (space < 0) throw new Error('PAX 缺少记录长度');
    const length = utf8.decode(data.subarray(start, space));
    const end = start + Number(length);
    if (!/^[1-9]\d*$/.test(length) || end <= space + 2 || end > data.length || data[end - 1] !== 10) {
      throw new Error('PAX 记录长度无效');
    }
    const record = utf8.decode(data.subarray(space + 1, end - 1));
    const eq = record.indexOf('=');
    if (eq < 1) throw new Error('PAX 字段无效');
    fields.set(record.slice(0, eq), record.slice(eq + 1));
    start = end;
  }
  return fields;
}

export function readTarGz(archive) {
  const buffer = gunzipSync(readFileSync(archive));
  const files = new Map();
  let pax;
  for (let offset = 0; offset + BLOCK <= buffer.length;) {
    const header = buffer.subarray(offset, offset + BLOCK);
    if (header.every(byte => byte === 0)) {
      if (pax || buffer.length - offset < 2 * BLOCK || buffer.subarray(offset).some(byte => byte !== 0)) {
        throw new Error('TAR 结束块无效');
      }
      return files;
    }
    // 校验和字段本身按八个空格参与计算。
    const sum = header.reduce((n, byte, i) => n + (i >= 148 && i < 156 ? 32 : byte), 0);
    if (sum !== octal(header, 148, 8)) throw new Error('TAR 文件头校验失败');
    const type = String.fromCharCode(header[156] || 0x30);
    const size = octal(header, 124, 12);
    offset += BLOCK;
    if (offset + size > buffer.length) throw new Error('TAR 文件内容不完整');
    const data = buffer.subarray(offset, offset + size);
    offset += Math.ceil(size / BLOCK) * BLOCK;
    if (type === 'x' && !pax) {
      pax = paxFields(data);
      continue;
    }
    if (type !== '0') throw new Error('npm 包中出现非普通文件类型 ' + type);
    if (pax?.has('size') && pax.get('size') !== String(size)) throw new Error('PAX 文件大小不一致');
    const name = pax?.get('path') ?? [text(header, 345, 155), text(header, 0, 100)].filter(Boolean).join('/');
    pax = undefined;
    if (!name.startsWith('package/') || /[\\:\x00-\x1f]/.test(name)
      || name.split('/').some(part => !part || part === '.' || part === '..') || files.has(name)) {
      throw new Error('npm 包文件路径无效或重复 ' + name);
    }
    files.set(name, data);
  }
  throw new Error('TAR 缺少结束块');
}
