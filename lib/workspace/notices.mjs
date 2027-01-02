import { createHash } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';

// 版权声明或版本变化时，对照上游复核后更新。忽略 Windows 换行差异。
const expected = {
  "lib/workspace/vendor/interactive-parser.mjs": "9527424153209ac80abd10b6c030de4d84c6fad652aaaca0bc751b63aa49a143",
  "lib/workspace/vendor/acorn-LICENSE.txt": "cdf8603d8d39b5e609dc51127560b60d78d77fa34cd658b4f4d071098ab363ed",
  "lib/workspace/vendor/parse5-LICENSE.txt": "2c01a01133de3c6dddb991ed3793725513ace5b8a3f1581dd040c83a3da7337f",
  "lib/workspace/vendor/entities-LICENSE.txt": "0e57eeaccc07eadeb2c7f720ab2601ef37e02fbc6a86cd6667caf7bf5c614de6",
  "lib/core/vendor/yaml.mjs": "b5289f28e6c8a53005f504ae68e1c1380a175f2e0d6d714abbea26b5b1abf59f",
  "lib/core/vendor/yaml-LICENSE.txt": "cf12d35c36bad4b21582e8549d43283d304574764c28fe0b93f25f475c5e832c",
  "LICENSE": "a88b0ef91db48e1b2c6b62f593d671860a50ef6a6c2a8d7d80d24bba655186e4",
  "THIRD_PARTY_NOTICES.md": "1639ce57aac596a1ca5561ecc0c4ada91642ec81b5861d883676fca9a3a7323a",
  "LICENSES/DeepSeek-Harness.txt": "fe195482bb2bddf34ebced7531d6afb11c33fa42f248472736ad9fa9b9eb503b",
  "LICENSES/StudyMate.txt": "09a5d7187aab993981eb53dc2ff4e488a15cd8b509a5a07e9124580dba92c01a",
  "client/vendor/katex/LICENSE": "d3c8c167dfa0a8a7f2ace9fc23ddfb89e609adc13b113e958bede249592b852d",
  "client/vendor/katex/fonts/LICENSE": "e3b7204a461ca1445bbcbf6b3f6b09680edceb0e59ef0134277ce589683b74e7"
};
export const requiredNotices = Object.freeze(Object.keys(expected));

function invalid(message) {
  return Object.assign(new Error(message), { code: 'MARMUSE_NOTICE_INVALID' });
}

export function verifyNotices(root) {
  for (const name of requiredNotices) {
    const file = join(root, name);
    if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) throw invalid('缺少许可文件：' + name);
    const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n').trim();
    if (createHash('sha256').update(text).digest('hex') !== expected[name]) {
      throw invalid('许可文件内容与已核对版本不符：' + name);
    }
  }
}
