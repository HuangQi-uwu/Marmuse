import { TIERS } from './contract.js';
import { requestJson, jsonPost } from './http.js';
import { routeMessage, PROGRESS_ENDPOINT } from './constants.js';

export function nextProgressTier(tier) {
  if (!TIERS.includes(tier)) throw new Error('无效的学习状态，请刷新课程。');
  return TIERS[(TIERS.indexOf(tier) + 1) % TIERS.length];
}

/* ── 本课学习状态切换条 ──────────────────────────────────────────────────── */

export const PROGRESS_TIERS = TIERS;

export async function sendProgressStatus({ workspace, subject, node, status, recordEpoch }) {
  if (!TIERS.includes(status)) return { ok: false, message: '学习状态无效，请刷新课程。' };
  try {
    const { response, body } = await requestJson(PROGRESS_ENDPOINT, jsonPost({ workspace, subject, node, status, recordEpoch }));
    if (!response.ok || !body || body.ok !== true) {
      return { ok: false, message: routeMessage(body) || ('更新学习状态失败（HTTP ' + response.status + '）') };
    }
    if (!TIERS.includes(body.tier)) return { ok: false, message: '返回的学习状态无效，请刷新课程。' };
    return { ok: true, tier: body.tier };
  } catch (error) {
    return { ok: false, message: '连不上插件服务，学习状态未能保存：' + String((error && error.message) || error) };
  }
}
