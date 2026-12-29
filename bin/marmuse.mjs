#!/usr/bin/env node
import { readFileSync } from 'node:fs';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
if (args.length === 1 && ['--version', '-v'].includes(args[0])) console.log(version);
else {
  console.log('栖白 ' + version + ' 仅支持通过 DeepSeek Harness 的本地插件入口安装。工作区可在插件设置中选择。');
  if (args.length && !['--help', '-h'].includes(args[0])) process.exitCode = 1;
}
