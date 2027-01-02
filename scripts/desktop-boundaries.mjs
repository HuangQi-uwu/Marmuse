import { authorReferences, referencePath } from '../lib/host/author-references.ts';

// 在打包前检查依赖图。只看 ZIP 内的文件名无法发现已合并到 JS 中的其他宿主。
export function checkHostInputs(host, files) {
  for (const name of files) {
    const file = name.replaceAll('\\', '/');
    if ((file.startsWith('hosts/') && !file.startsWith('hosts/' + host + '/'))
        || (host === 'antigravity' && /^(?:bin\/|node_modules\/@deepseek-ai\/|preset\/(?:learning|qa)\/)/.test(file))
        || (host === 'dsh' && file.startsWith('node_modules/@modelcontextprotocol/'))) {
      throw new Error(host + ' 引用了其他宿主的模块 ' + file);
    }
  }
}

// 只允许预览版所需的资源和入口。构建目录与归档共用一份检查。
export const previewSkills = ['learning-system', 'lesson-design', 'local-qa', 'layered-practice', 'repair-agent', ...Object.keys(authorReferences)];
export const previewReferences = ['preset/skills/learning-system/references/onboarding.md',
  ...Object.values(authorReferences).flatMap(({ skill, names }) => names.map(name => referencePath(skill, name)))];
const entries = new Set([
  ...previewSkills.map(name => 'marmuse/preset/skills/' + name + '/SKILL.md'),
  'Install.cmd', 'README.txt', 'marmuse/plugin.json', 'marmuse/mcp_config.json', 'marmuse/icon.png',
  'marmuse/reader.html', 'marmuse/lib/host/reader.mjs', 'marmuse/client/vendor/katex/katex.min.js',
  'marmuse/NOTICE.md', 'marmuse/LICENSE', 'marmuse/PROVENANCE.md', 'marmuse/THIRD_PARTY_NOTICES.md',
  ...previewReferences.map(file => 'marmuse/' + file),
]);
const asset = /^marmuse\/(?:schemas\/[\w-]+\.schema\.json|LICENSES\/[^/]+\.txt|docs\/[^/]+\/[^/]+\.md)$/u;

export function checkPreviewFiles(files) {
  for (const file of files) {
    if (file.endsWith('/')) continue;
    if (file.includes('..') || (!entries.has(file) && !asset.test(file))) throw new Error('预览包出现额外文件 ' + file);
  }
  for (const required of entries) {
    if (!files.has(required)) throw new Error('预览包缺少 ' + required);
  }
}
