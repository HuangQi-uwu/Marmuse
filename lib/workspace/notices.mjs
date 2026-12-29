import { createHash } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';

// 版权声明或版本变化时，对照上游复核后更新。忽略 Windows 换行差异。
const expected = {
  "lib/core/vendor/yaml.mjs": "b5289f28e6c8a53005f504ae68e1c1380a175f2e0d6d714abbea26b5b1abf59f",
  "lib/core/vendor/yaml-LICENSE.txt": "cf12d35c36bad4b21582e8549d43283d304574764c28fe0b93f25f475c5e832c",
  "LICENSE": "5cc1552ce10bc83e8a1b7b7a3b36f7ceb5933d0c036a530ba5b045c080d66524",
  "THIRD_PARTY_NOTICES.md": "055c3fcdb55a373c159de1067990360a9d3e7fe0c7e9da8eba92df39141fb13e",
  "LICENSES/DeepSeek-Harness.txt": "fe195482bb2bddf34ebced7531d6afb11c33fa42f248472736ad9fa9b9eb503b",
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
