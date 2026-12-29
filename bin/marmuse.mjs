#!/usr/bin/env node
import { readFileSync } from 'node:fs';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
if (args.length === 1 && ['--version', '-v'].includes(args[0])) console.log(version);
else {
  console.log('栖白 ' + version + ' 请通过 DeepSeek Harness 的本地插件入口加载解压目录，或在正式发布后按 npm 包名 marmuse 安装。工作区可在栖白的「设置 → 书库」中选择。');
  if (args.length && !['--help', '-h'].includes(args[0])) process.exitCode = 1;
}
