import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const icon = 'docs/images/icon.png';
const vendor = 'client/vendor/katex/';

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

// 按实际分发清单计算，路径、内容、增删文件都会影响结果。文本允许 Windows 换行。
export function assetDigests(root, paths) {
  const entries = paths.filter(path => path.startsWith(vendor) && path !== vendor + 'README.md')
    .sort().map(path => {
      const data = readFileSync(join(root, path));
      const bytes = path.endsWith('.woff2') ? data : data.toString('utf8').replaceAll('\r\n', '\n');
      return [path.slice(vendor.length), digest(bytes)];
    });
  return {
    icon: digest(readFileSync(join(root, icon))),
    katex: digest(JSON.stringify(entries)),
  };
}

export function verifyProvenance(root, paths) {
  const text = readFileSync(join(root, 'PROVENANCE.md'), 'utf8');
  for (const [name, sha] of Object.entries(assetDigests(root, paths))) {
    if (!text.split(/\r?\n/).includes(name + ' sha256 ' + sha)) {
      throw new Error('来源记录与分发资源不符，请复核 PROVENANCE.md 中的 ' + name + '，当前 SHA-256 为 ' + sha);
    }
  }
}
