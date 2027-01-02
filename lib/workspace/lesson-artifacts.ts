import { interactiveIds } from './interactive.ts';

// 路径相对本次交付根目录。模型只决定正文引用，文件名由引擎推导。
export function lessonArtifacts(kind: 'lesson' | 'revision' | 'supplement', stem: string) {
  const base = (kind === 'lesson' ? 'lessons/' : '') + stem;
  return {
    body: base + '.md', quiz: base + '.quiz.json', glossary: base + '.glossary.json',
  };
}

export function componentFiles(markdown: string) {
  return new Map(interactiveIds(markdown).map(id => [id, 'interactive/' + id + '.html']));
}

export function requiredLessonFiles(files: ReturnType<typeof lessonArtifacts>, markdown: string) {
  return [files.body, files.quiz, ...componentFiles(markdown).values()];
}
