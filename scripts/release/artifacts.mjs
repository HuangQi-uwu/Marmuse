// 发布任务只读构建任务的三个文件，无需加载 esbuild 或 ZIP 库。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const sumsName = 'SHA256SUMS.txt';
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const zipName = version => `Marmuse-Antigravity-${version}-preview.zip`;

export function desktopArchives(directory, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid release version.');
  return [
    { name: `marmuse-${version}.tgz`, type: 'application/gzip' },
    { name: zipName(version), type: 'application/zip' },
  ].map(asset => {
    const file = join(directory, asset.name);
    const bytes = readFileSync(file);
    if (!bytes.length) throw new Error('Empty release asset: ' + file);
    return { ...asset, file, bytes };
  });
}

export function checksumFile(archives) {
  return Buffer.from(archives.map(({ name, bytes }) => sha256(bytes) + '  ' + name + '\n').join(''));
}

// 用工作流输出的摘要校验清单，再按计划版本核对两个归档，避免目录中其他版本被误发。
export function readRelease(directory, version, expectedDigest) {
  const sums = readFileSync(join(directory, sumsName));
  if (sha256(sums) !== expectedDigest) throw new Error('Release checksum file changed.');
  const archives = desktopArchives(directory, version);
  if (!sums.equals(checksumFile(archives))) throw new Error('Release archives differ from the verified build.');
  const [{ file, bytes }] = archives;
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
  return {
    pack: { file, version, integrity },
    assets: [...archives, { name: sumsName, type: 'text/plain', bytes: sums }],
  };
}
