

export const QA_HINT_OPTIONS = [
  ['guided', '温和渐进'],
  ['strict', '严格提示'],
  ['direct', '直接解答'],
];
export const QA_HINT_DESCRIPTIONS = {
  guided: '未作答题目先给思路提示；追问后给关键一步或平行例题；确认试过后可看完整解。',
  strict: '按提示阶梯逐步引导，最高只给不同数字的平行例题，不直接透露原题答案。',
  direct: '未作答题目也直接给出核心解法与原因分析，不设防剧透门槛。',
};
export const QA_WEB_OPTIONS = [
  ['off', '优先本地'],
  ['on', '按需联网'],
];
export const QA_WEB_DESCRIPTIONS = {
  off: '优先使用课件和已有知识。仅在你明确要求或关键事实无法可靠确认时联网。',
  on: '日常概念问答不主动联网；仅在核对易变版本 API、真实报错或明确要求查证时按需联网。',
};
