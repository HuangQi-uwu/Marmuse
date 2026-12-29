import fs from 'node:fs';
import path from 'node:path';

// 仅随包分发运行时技能实际引用的 3 份规范（保持 docs/<子目录>/<名>.md 相对路径），
// 仓库开发文档（docs/设计、docs/使用、docs/规范/工程约束.md、阅读端呈现.md 等）
// 留在 Git 仓库中，不再打进插件包。
export const RUNTIME_DOC_MARKDOWN = Object.freeze([
  '规范/文件归属.md',
  '规范/Agent交接协议.md',
  '规范/课件内容格式.md',
]);

/** 列出 docs/ 下要随包分发的运行时规范 markdown，返回相对 docs/ 的 posix 路径。 */
export function listDocMarkdown(source) {
  const docsRoot = path.join(source, 'docs');
  if (fs.existsSync(docsRoot) && fs.lstatSync(docsRoot).isSymbolicLink()) {
    throw new Error(`文档资源不能是符号链接：${docsRoot}`);
  }
  const found = [];
  for (const relative of RUNTIME_DOC_MARKDOWN) {
    const parts = relative.split('/');
    let cur = docsRoot;
    for (const part of parts) {
      cur = path.join(cur, part);
      if (!fs.existsSync(cur)) {
        cur = null;
        break;
      }
      if (fs.lstatSync(cur).isSymbolicLink()) {
        throw new Error(`文档资源不能是符号链接：${cur}`);
      }
    }
    if (cur && fs.statSync(cur).isFile()) found.push(relative);
  }
  return found;
}
