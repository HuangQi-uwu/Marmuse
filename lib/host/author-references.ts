// 打包和文本交稿共用白名单。模型选择已知条目，不能指定文件系统路径。
export const authorReferences = {
  'learning-coach': {
    skill: 'lesson-design',
    names: [
      'interactive-design', 'visual-design', 'exemplars', 'summary-svg-exemplars',
      ...['comparison', 'step-by-step', 'exploration', 'graph', 'simulation', 'spatial']
        .map(name => 'interactive-examples/' + name),
      ...['comparison', 'cycle', 'decision-tree', 'fork-join', 'pipeline'].map(name => 'summary-svg/' + name),
    ],
  },
  'practice-evaluator': { skill: 'layered-practice', names: ['exemplars', 'difficulty-and-verification'] },
};
export function referencePath(skill: string, name: string) {
  return 'preset/skills/' + skill + '/references/' + name + '.md';
}
