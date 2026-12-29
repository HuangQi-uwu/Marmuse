import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { removeTreeSync } from '../../lib/workspace/fs-remove.mjs';

function pathExistsNoFollow(target) {
  try {
    fs.lstatSync(target);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function cleanupTempRoot(target) {
  let stats;
  try {
    stats = fs.lstatSync(target);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  if (stats.isSymbolicLink()) {
    try {
      fs.unlinkSync(target);
    } catch (error) {
      if (error.code === 'EPERM' || error.code === 'EACCES' || error.code === 'EISDIR') {
        fs.rmdirSync(target);
      } else {
        throw error;
      }
    }
    return;
  }

  if (stats.isDirectory()) {
    for (const entry of fs.readdirSync(target)) {
      cleanupTempRoot(path.join(target, entry));
    }
    fs.rmdirSync(target);
    return;
  }

  fs.unlinkSync(target);
}

function createTempRoot(t) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-remove-中文路径-'));
  t.after(() => {
    cleanupTempRoot(tempRoot);
  });
  return tempRoot;
}

function createInternalSymlinkOrSkip(t, target, linkPath, type) {
  try {
    fs.symlinkSync(target, linkPath, type);
    return true;
  } catch (error) {
    if (
      process.platform === 'win32' &&
      (error.code === 'EPERM' || error.code === 'EACCES' || error.code === 'ENOTSUP')
    ) {
      t.skip(`Windows 无创建符号链接权限（${error.code}）`);
      return false;
    }
    throw error;
  }
}

function createJunctionOrSkip(t, target, linkPath) {
  if (process.platform !== 'win32') {
    t.skip('junction 仅适用于 Windows');
    return false;
  }

  try {
    fs.symlinkSync(target, linkPath, 'junction');
    return true;
  } catch (error) {
    if (error.code === 'EPERM' || error.code === 'EACCES' || error.code === 'ENOTSUP') {
      t.skip(`Windows 无创建 junction 权限（${error.code}）`);
      return false;
    }
    throw error;
  }
}

test('删除中文路径下的单个文件', (t) => {
  const root = createTempRoot(t);
  const directory = path.join(root, '中文目录');
  const file = path.join(directory, '虚构文件.txt');
  fs.mkdirSync(directory);
  fs.writeFileSync(file, '虚构内容：文件', 'utf8');

  removeTreeSync(file);

  assert.equal(pathExistsNoFollow(file), false);
  assert.equal(pathExistsNoFollow(directory), true);
});

test('删除空的中文目录树', (t) => {
  const root = createTempRoot(t);
  const emptyDirectory = path.join(root, '空树');
  fs.mkdirSync(emptyDirectory);

  removeTreeSync(emptyDirectory);

  assert.equal(pathExistsNoFollow(emptyDirectory), false);
  assert.equal(pathExistsNoFollow(root), true);
});

test('删除多层嵌套中文目录树及文件', (t) => {
  const root = createTempRoot(t);
  const tree = path.join(root, '待删除的嵌套树');
  const docs = path.join(tree, '文档', '第二层');
  const emptyLeaf = path.join(tree, '空目录', '更深层');
  const dataFile = path.join(docs, '说明.txt');
  const imageFile = path.join(tree, '图片', '封面.虚构');
  const outsideFile = path.join(root, '保留目录', '树外保留.txt');

  fs.mkdirSync(docs, { recursive: true });
  fs.mkdirSync(emptyLeaf, { recursive: true });
  fs.mkdirSync(path.dirname(imageFile), { recursive: true });
  fs.mkdirSync(path.dirname(outsideFile), { recursive: true });
  fs.writeFileSync(dataFile, '虚构数据甲', 'utf8');
  fs.writeFileSync(imageFile, '虚构图片字节', 'utf8');
  fs.writeFileSync(outsideFile, '树外内容', 'utf8');

  removeTreeSync(tree);

  assert.equal(pathExistsNoFollow(tree), false);
  assert.equal(pathExistsNoFollow(dataFile), false);
  assert.equal(pathExistsNoFollow(imageFile), false);
  assert.equal(pathExistsNoFollow(emptyLeaf), false);
  assert.equal(fs.readFileSync(outsideFile, 'utf8'), '树外内容');
});

test('重复删除同一目录树时后续调用直接返回', (t) => {
  const root = createTempRoot(t);
  const directory = path.join(root, '重复删除目录');
  fs.mkdirSync(directory);
  fs.writeFileSync(path.join(directory, '虚构内容.txt'), '虚构内容', 'utf8');

  removeTreeSync(directory);
  assert.equal(pathExistsNoFollow(directory), false);

  assert.doesNotThrow(() => removeTreeSync(directory));
  assert.doesNotThrow(() => removeTreeSync(directory));
  assert.equal(pathExistsNoFollow(root), true);
});

test('目标不存在时直接返回', (t) => {
  const root = createTempRoot(t);
  const missing = path.join(root, '不存在的中文目录', '不存在的文件.txt');

  assert.doesNotThrow(() => removeTreeSync(missing));
  assert.equal(pathExistsNoFollow(root), true);
});

test('根路径属性获取异常时直接返回', (t) => {
  const root = createTempRoot(t);
  const impossiblePath = path.join(root, `${'长'.repeat(300)}.txt`);

  assert.doesNotThrow(() => removeTreeSync(impossiblePath));
  assert.equal(pathExistsNoFollow(root), true);
});

test('删除符号链接文件时保留内部链接目标', (t) => {
  const root = createTempRoot(t);
  const targetFile = path.join(root, '链接目标文件.txt');
  const linkFile = path.join(root, '中文符号链接文件.txt');
  fs.writeFileSync(targetFile, '内部目标文件内容', 'utf8');

  if (!createInternalSymlinkOrSkip(t, targetFile, linkFile, 'file')) return;

  removeTreeSync(linkFile);

  assert.equal(pathExistsNoFollow(linkFile), false);
  assert.equal(pathExistsNoFollow(targetFile), true);
  assert.equal(fs.readFileSync(targetFile, 'utf8'), '内部目标文件内容');
});

test('删除指向目录的符号链接时保留内部目标目录', (t) => {
  const root = createTempRoot(t);
  const targetDirectory = path.join(root, '链接目标目录');
  const keepFile = path.join(targetDirectory, '目标目录保留文件.txt');
  const linkDirectory = path.join(root, '中文目录符号链接');
  fs.mkdirSync(targetDirectory);
  fs.writeFileSync(keepFile, '内部目标目录内容', 'utf8');

  if (!createInternalSymlinkOrSkip(t, targetDirectory, linkDirectory, 'dir')) return;

  removeTreeSync(linkDirectory);

  assert.equal(pathExistsNoFollow(linkDirectory), false);
  assert.equal(pathExistsNoFollow(targetDirectory), true);
  assert.equal(fs.readFileSync(keepFile, 'utf8'), '内部目标目录内容');
});

test('删除目录树时不跟随树内的符号链接', (t) => {
  const root = createTempRoot(t);
  const tree = path.join(root, '待删除目录树');
  const nestedDirectory = path.join(tree, '子目录');
  const targetDirectory = path.join(root, '被删除树外的内部目标目录');
  const keepFile = path.join(targetDirectory, '符号链接保留内容.txt');
  const linkDirectory = path.join(nestedDirectory, '指向内部目标的链接');

  fs.mkdirSync(nestedDirectory, { recursive: true });
  fs.mkdirSync(targetDirectory);
  fs.writeFileSync(keepFile, '必须保留', 'utf8');

  if (!createInternalSymlinkOrSkip(t, targetDirectory, linkDirectory, 'dir')) return;

  removeTreeSync(tree);

  assert.equal(pathExistsNoFollow(tree), false);
  assert.equal(pathExistsNoFollow(targetDirectory), true);
  assert.equal(fs.readFileSync(keepFile, 'utf8'), '必须保留');
});

test('删除 junction 时保留内部目标目录', (t) => {
  const root = createTempRoot(t);
  const targetDirectory = path.join(root, 'Junction内部目标目录');
  const keepFile = path.join(targetDirectory, 'Junction保留文件.txt');
  const junctionPath = path.join(root, '中文Junction名称');
  fs.mkdirSync(targetDirectory);
  fs.writeFileSync(keepFile, 'Junction目标内容', 'utf8');

  if (!createJunctionOrSkip(t, targetDirectory, junctionPath)) return;

  removeTreeSync(junctionPath);

  assert.equal(pathExistsNoFollow(junctionPath), false);
  assert.equal(pathExistsNoFollow(targetDirectory), true);
  assert.equal(fs.readFileSync(keepFile, 'utf8'), 'Junction目标内容');
});

test('删除目录树时不跟随树内的 junction', (t) => {
  const root = createTempRoot(t);
  const tree = path.join(root, '含Junction的待删除树');
  const nestedDirectory = path.join(tree, '子目录');
  const targetDirectory = path.join(root, 'Junction树外内部目标');
  const keepFile = path.join(targetDirectory, 'Junction树外保留.txt');
  const junctionPath = path.join(nestedDirectory, '内部Junction链接');

  fs.mkdirSync(nestedDirectory, { recursive: true });
  fs.mkdirSync(targetDirectory);
  fs.writeFileSync(keepFile, 'Junction树外内容', 'utf8');

  if (!createJunctionOrSkip(t, targetDirectory, junctionPath)) return;

  removeTreeSync(tree);

  assert.equal(pathExistsNoFollow(tree), false);
  assert.equal(pathExistsNoFollow(targetDirectory), true);
  assert.equal(fs.readFileSync(keepFile, 'utf8'), 'Junction树外内容');
});

test('删除失败时向调用方传递原始错误，并保留文件', (t) => {
  const file = path.join(createTempRoot(t), '保留.txt');
  fs.writeFileSync(file, '保留');
  // Windows 上只读属性无法稳定模拟拒绝删除。
  const denied = Object.assign(new Error('拒绝删除'), { code: 'EACCES' });
  const unlink = fs.unlinkSync;
  const mock = t.mock.method(fs, 'unlinkSync', target => {
    if (target === file) throw denied;
    return unlink(target);
  });
  try {
    assert.throws(() => removeTreeSync(file), error => error === denied);
    assert.equal(fs.readFileSync(file, 'utf8'), '保留');
  } finally {
    mock.mock.restore();
  }
});
