/** @typedef {import('../../lib/core/lesson-outline.ts').LessonOutline} LessonOutline */
/** @param {LessonOutline} node @param {LessonOutline[]} nodes */
export function prerequisiteTitles(node, nodes) {
  if (!Array.isArray(node.prerequisites) || !node.prerequisites.length) return '无';
  return node.prerequisites.map(id => nodes.find(item => item.id === id)?.title || id).join('、');
}
