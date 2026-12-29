// Git 暂存区与 npm 包共用路径判据。拒绝时不回显文件内容。
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function privatePath(path) {
  const parts = path.replaceAll('\\', '/').toLowerCase().split('/');
  return parts[0] === 'workspace' || parts.some(part =>
    ['.learning', '.dsh', '.shots', '.npmrc', 'workspace-data', 'marmuse-config.yaml', 'marmuse-config.yml'].includes(part)
    || part.startsWith('feedback_')
    || (part !== '.env.example' && /^\.env(?:\.|$)/.test(part))
    || /\.(?:marmuse\.tgz|key|pem|pfx|p12)$/.test(part));
}

// 仅检查常见的长令牌和私钥头。使用 Git 索引，避免把未暂存的替换误当成已清理。
const credential = [
  'sk-[A-Za-z0-9_-]{32,}', 'gh[pousr]_[A-Za-z0-9]{30,}', 'github_pat_[A-Za-z0-9_]{40,}',
  'AKIA[A-Z0-9]{16}', '-----BEGIN ([A-Z0-9]+ )?PRIVATE KEY-----',
].join('|');

export function checkIndex(cwd) {
  const options = { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
  const tracked = execFileSync('git', ['ls-files', '-z'], options).split('\0').filter(Boolean);
  if (!tracked.length) throw new Error('未找到已跟踪文件，请在源码仓库根目录运行。');
  const result = spawnSync('git', ['grep', '--cached', '-IlzE', '-e', credential, '--'], options);
  if (result.error || ![0, 1].includes(result.status)) throw new Error('无法扫描 Git 暂存区，请检查 Git 环境。');
  const blocked = new Set([...tracked.filter(privatePath), ...result.stdout.split('\0').filter(Boolean)]);
  if (blocked.size) {
    const names = [...blocked].map(name => JSON.stringify(name.replace(new RegExp(credential, 'g'), '[已隐藏]')));
    throw new Error('疑似私人文件或凭据，请检查暂存区，勿粘贴原文。\n' + names.join('\n'));
  }
  return tracked.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log('Git 暂存区隐私检查通过，文件数 ' + checkIndex(process.cwd()));
}
