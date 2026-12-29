#!/usr/bin/env node
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import '../bin/typescript-runtime.mjs';
import { exportCourse, installCourse, inspectCourse } from '../lib/workspace/course-package.mjs';

const help = `课程包工具

用法：
  course-package export --subject <目录> --output <课程包> [--mode share|backup]
  course-package install --package <课程包> --workspace <工作区> [--slug <slug>] [--mode new|replace]
  course-package inspect --package <课程包>
`;

function argsOf(args) {
  const result = Object.create(null);
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i], value = args[i + 1];
    if (!key.startsWith('--') || !value || value.startsWith('--')) throw new Error('参数无效：' + key);
    result[key.slice(2)] = value;
  }
  return result;
}

function execute(action, options) {
  switch (action) {
    case 'export':
      if (!options.subject || !options.output) throw new Error('export 需要 --subject 和 --output。');
      return exportCourse({ subjectDir: options.subject, output: options.output, mode: options.mode });
    case 'install':
      if (!options.package || !options.workspace) throw new Error('install 需要 --package 和 --workspace。');
      return installCourse({ archive: options.package, workspace: options.workspace, slug: options.slug, mode: options.mode });
    case 'inspect':
      if (!options.package) throw new Error('inspect 需要 --package。');
      return inspectCourse(options.package);
    default:
      throw new Error('未知操作：' + action);
  }
}

export function main(argv = process.argv.slice(2)) {
  const [action, ...args] = argv;
  if (!action || action === '--help' || action === '-h') return console.log(help);
  console.log(JSON.stringify(execute(action, argsOf(args)), null, 2));
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  try { main(); }
  catch (error) {
    console.error('课程包工具：' + error.message);
    process.exitCode = 1;
  }
}
