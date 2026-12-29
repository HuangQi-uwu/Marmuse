import { createHash } from 'node:crypto';
import { checkPoolKinds } from '../core/questions.ts';

// 每次新建批次有独立的随机 UUID。按批次重放 Fisher–Yates，复验不消耗新随机数。
// 只在首次整课发布时调用，保留签署的原始交付文件以便随时复验。
export function orderNewQuiz(raw: Buffer, batch: string): Buffer {
  const poolRaw = raw.toString('utf8');
  const pool = JSON.parse(poolRaw);
  // 补课在正文验收前换序，必须先按签署原稿报出题型错误和真实行号。
  const [issue] = checkPoolKinds(pool, { poolRaw });
  if (issue) throw new Error(`题库第 ${issue.line} 行，锚点「${issue.anchor}」第 ${issue.index + 1} 题，${issue.message}`);
  let counter = 0;
  let changed = false;
  for (const group of Object.values(pool)) {
    if (!Array.isArray(group)) continue;
    for (const question of group) {
      const { opts, ans } = question;
      if (question.kind !== '客观题' || question.shuffle === false) continue;
      const labels = [question.q, question.why, question.criteria, ...opts].join('\n');
      if (/(?:以上|上述|下列各项都|前两项|最后一项|第[一二三四五六七八九十\d]+[项个]|all of the above|none of the above)/i.test(labels)
          || /(?:^|[^a-zA-Z])[A-H](?![a-zA-Z])/.test(labels)) continue;
      const permutation = opts.map((_: unknown, index: number) => index);
      for (let i = permutation.length - 1; i > 0; --i) {
        const n = createHash('sha256').update(batch + '/' + counter++).digest().readUInt32BE(0);
        const j = Math.floor(n / 0x100000000 * (i + 1));
        [permutation[i], permutation[j]] = [permutation[j], permutation[i]];
      }
      question.opts = permutation.map((i: number) => opts[i]);
      question.ans = permutation.indexOf(ans);
      changed = true;
    }
  }
  return changed ? Buffer.from(JSON.stringify(pool, null, 2) + '\n') : raw;
}
