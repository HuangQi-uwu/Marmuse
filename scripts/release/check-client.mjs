import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { READER_ROUTES, LIMITS } from '../../lib/core/contracts.ts';

// 契约模块由独立严格检查覆盖，其他文件拦截语法、名称和模块问题。动态宿主对象的推断类型暂不作为发布条件。
export function clientErrors(output) {
  return output.split(/\r?\n/).filter(line =>
    /client[\\/]src[\\/]lesson-contract\.js.*error TS/.test(line) || /error TS(1\d{3}|2300|2304|2305|2307|2393|2448|2454|2459|2552|2614|2632|2724|6133|6192|6198|5\d{3}|6[0-1]0\d):/.test(line));
}

export function checkClient(root, tsc) {
  const contract = spawnSync(process.execPath, [tsc, '--ignoreConfig', '--noEmit', '--allowJs', '--checkJs',
    '--strict', '--skipLibCheck', '--target', 'es2022', '--module', 'esnext', '--moduleResolution', 'bundler',
    '--pretty', 'false', 'client/src/lesson-contract.js'], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (contract.error) throw contract.error;
  if (contract.status !== 0) throw new Error(contract.stdout + contract.stderr);
  const result = spawnSync(process.execPath, [tsc, '--ignoreConfig', '--noEmit', '--allowJs', '--checkJs',
    '--strict', 'false', '--noUnusedLocals', '--skipLibCheck', '--target', 'es2022', '--module', 'esnext',
    '--moduleResolution', 'bundler', '--pretty', 'false', 'hosts/dsh/client/entry.js'],
  { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  if (result.status !== 0 && (result.status !== 2 && result.status !== 1 || !/error TS\d+:/.test(output))) {
    throw new Error('阅读端检查无法完成 ' + output);
  }
  const errors = clientErrors(output);
  const routes = new Set(Object.values(READER_ROUTES).map(route => route.path));
  const seen = new Map();
  const dir = path.join(root, 'client/src');
  for (const name of fs.readdirSync(dir, { recursive: true }).sort()) {
    if (!name.endsWith('.js') || name === 'contract.js') continue;
    const source = fs.readFileSync(path.join(dir, name), 'utf8');
    for (const [, value] of source.matchAll(/^\s*(?:export\s+)?const\s+\w+\s*=\s*['"]?([^'";\s]+)['"]?;/gm)) {
      if (routes.has(value) || [LIMITS.answerCodePoints, LIMITS.revisionTextUnits].includes(Number(value))) {
        errors.push(name + ' 重复定义契约常量 ' + value + '，请引用 contract.js');
      }
    }
    // 相似片段可能有不同的生命周期和重试策略，仅提示复核。连续匹配只报一处。
    const lines = source.split('\n').map(line => line.trim());
    let repeated = false;
    for (let i = 0; i + 12 <= lines.length; i++) {
      const block = lines.slice(i, i + 12).join('\n');
      if (block.length < 280) continue;
      const here = name + ':' + (i + 1);
      const previous = seen.get(block);
      if (previous && !repeated) console.warn('相同代码块，请复核', previous, here);
      repeated = !!previous;
      if (!previous) seen.set(block, here);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
}
