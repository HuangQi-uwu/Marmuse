import { execFileSync } from 'node:child_process';
import { packEntry, validateDistribution } from './release.mjs';

const args = ['pack', '--dry-run', '--json', '--ignore-scripts', '--offline'];
const npm = process.env.npm_execpath;
const pack = packEntry(execFileSync(npm ? process.execPath : 'npm', npm ? [npm, ...args] : args, { encoding: 'utf8' }));
validateDistribution(pack);
console.log('原生插件清单及许可核验通过，文件数 ' + pack.files.length);
