import type { SubjectPayload, SubjectNode } from './library-types.ts';
export function subjectFacts(subject: SubjectPayload): Record<string, unknown> {
  // 按固定顺序构建顶层结果
  return {
    slug: subject.slug,
    name: subject.name,
    goal: subject.goal,
    status: subject.status,
    created_at: subject.created_at,
    updated_at: subject.updated_at,
    project: subject.project,
    chapters: subject.chapters,
    stats: subject.stats,
    continue_node: subject.continue_node,
    mission: subject.mission,
    settings: subject.settings.saved ? subject.settings.values : undefined,
    glossary: subject.glossary,
    resources_md: subject.resources_md,
    nodes: subject.nodes.map((node: SubjectNode) => ({
      // 转换节点元信息并保留字段顺序
      id: node.id,
      title: node.title,
      kind: node.kind,
      number: node.number,
      chapter: node.chapter,
      tier: node.tier,
      raw_status: node.raw_status,
      lesson: node.lesson,
      prerequisites: node.prerequisites,
      objective: node.objective,
      problem: node.problem,
      practice: node.practice,
      lab: node.lab === null ? null : {
        dir: node.lab.dir,
        files: node.lab.files,
      },
    })),
  };
}
