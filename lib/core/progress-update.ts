import { isPlainObject } from './schema.ts';
import type {Tier} from './rules.ts';

export function updateProgressDocument(
  doc: Record<string, unknown>,
  node: string,
  status: Tier,
  updatedAt: string,
  defaultCurrent: string,
): Record<string, unknown> {
  // 非普通映射按空对象处理，避免无效结构进入新文档。
  const sourceNodes: Record<string, unknown> = isPlainObject(doc.nodes)
    ? doc.nodes
    : {};
  const sourceRow: Record<string, unknown> = isPlainObject(sourceNodes[node])
    ? sourceNodes[node]
    : {};
  const sourceProject: Record<string, unknown> = isPlainObject(doc.project)
    ? doc.project
    : {};

  // 浅拷贝变更层，其余节点复用原引用并保留字段顺序。
  const nextNodes = {
    ...sourceNodes,
    [node]: { ...sourceRow, status },
  };
  const nextProject = {
    ...sourceProject,
    current: typeof sourceProject.current === 'string' ? sourceProject.current : defaultCurrent,
  };

  return { ...doc, updated_at: updatedAt, nodes: nextNodes, project: nextProject };
}
