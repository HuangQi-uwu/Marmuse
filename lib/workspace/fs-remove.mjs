import fs from 'node:fs';
import { join, parse, sep } from 'node:path';

// 去掉末尾分隔符，避免带斜杠的链接路径被系统解析到其目标
function stripTrailingSeparators(target) {
  const { root } = parse(target);
  let end = target.length;

  while (end > root.length && (target[end - 1] === sep || target[end - 1] === '/')) {
    end -= 1;
  }

  return target.slice(0, end);
}

export function removeTreeSync(target) {
  const rootPath = typeof target === 'string' ? stripTrailingSeparators(target) : target;

  let rootStat;
  try {
    rootStat = fs.lstatSync(rootPath);
  } catch {
    // 目标不存在或根属性读取失败时直接返回
    return;
  }

  // 链接和 junction 只删除链接本身，绝不进入目标
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    fs.unlinkSync(rootPath);
    return;
  }

  const stack = [{ path: rootPath, exiting: true }];
  for (const name of fs.readdirSync(rootPath)) {
    stack.push({ path: join(rootPath, name), exiting: false });
  }

  while (stack.length > 0) {
    const item = stack.pop();

    if (item.exiting) {
      fs.rmdirSync(item.path);
      continue;
    }

    const stat = fs.lstatSync(item.path);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      fs.unlinkSync(item.path);
      continue;
    }

    // 先压入目录的退出标记，保证子项全部处理后再删除目录
    stack.push({ path: item.path, exiting: true });
    for (const name of fs.readdirSync(item.path)) {
      stack.push({ path: join(item.path, name), exiting: false });
    }
  }
}
