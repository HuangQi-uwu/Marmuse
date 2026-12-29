// 从已核对的 npm tarball 重建离线解析组件。只使用本仓已有的 esbuild。
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const archive = resolve(process.argv[2] || 'yaml-2.9.1.tgz');
const integrity = '3NxN8+78OdzbT7C/WjGsyfPAtJaN3FNDsWxv7Y7mcDsT/oOmgW8BpyQQFFBnvZE3j9Y2Sdz1ULFLezL7Eb2yFw==';
if (createHash('sha512').update(readFileSync(archive)).digest('base64') !== integrity) {
  throw new Error('需要原版 yaml@2.9.1 npm 归档');
}
const temp = mkdtempSync(join(tmpdir(), 'marmuse-yaml-'));
const dest = fileURLToPath(new URL('../lib/core/vendor/', import.meta.url));
try {
  execFileSync('tar', ['-xf', archive, '-C', temp]);
  const pkg = join(temp, 'package');
  const { outputFiles } = await build({
    stdin: { contents: "export { parseDocument, LineCounter, isMap, isSeq, isScalar, isAlias } from './browser/dist/index.js'", resolveDir: pkg },
    bundle: true, minify: true, platform: 'browser', format: 'esm', target: 'es2023', write: false,
    banner: { js: '// yaml 2.9.1 | Copyright Eemeli Aro | ISC | see ./yaml-LICENSE.txt' },
  });
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, 'yaml.mjs'), outputFiles[0].contents);
  copyFileSync(join(pkg, 'LICENSE'), join(dest, 'yaml-LICENSE.txt'));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
