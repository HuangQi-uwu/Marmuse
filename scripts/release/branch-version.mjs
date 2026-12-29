import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function branchVersion(branch) {
  const match = /^(?:release|codex|beta)\/((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))?)$/.exec(branch);
  if (!match || !match[1].split('.').every(n => Number.isSafeInteger(Number(n)))) {
    throw new Error('需要数字版本分支，例如 release/0.1.0。');
  }
  return match[1].split('.').length === 2 ? match[1] + '.0' : match[1];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.npm_execpath) throw new Error('请使用 npm run version:branch。');
  const branch = execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim();
  const version = branchVersion(branch);
  // npm 同步清单和锁文件，只在当前工作区写入，不创建提交或标签。
  execFileSync(process.execPath, [process.env.npm_execpath, 'version', version,
    '--no-git-tag-version', '--allow-same-version', '--ignore-scripts', '--offline'], { stdio: 'inherit' });
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  if ([pkg, lock, lock.packages['']].some(entry => entry.name !== pkg.name || entry.version !== version)) {
    throw new Error('清单或锁文件与当前分支版本不一致。');
  }
}
