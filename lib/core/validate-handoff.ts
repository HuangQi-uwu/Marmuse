import type { StudyProblem, Lookup, JsonObject } from './validate-report.ts';
import { withColumn, pushSchemaProblems, hasOwn } from './validate-report.ts';
import { indexJson, JsonSyntaxError } from './jsonpos.ts';
import { isPlainObject } from './schema.ts';

export interface StageEntry {
  path: string;
  kind: 'file' | 'dir' | 'symlink' | 'other';
  sha256?: string;
  target?: string;
}

export interface HandoffInput {
  stagePath: string;
  manifestText: string;
  entries: readonly StageEntry[];
  expectedRole: string;
  expectedSubject?: string;
  expectedNode?: string | null;
  schema: unknown;
}

export interface HandoffVerdict {
  stagePath: string;
  verdict: 'pass' | 'block';
  blocking: boolean;
  problems: StudyProblem[];
  summary: string;
  role: string | null;
  outputs: number;
}

const isJsonObject = (value: unknown): value is JsonObject => isPlainObject(value);

const targetSuffix = (entry: StageEntry): string => {
  if (!entry.target) {
    return '';
  }
  return `（指向 ${entry.target}）`;
};

const pathComplaint = (relative: string): string | null => {
  if (relative.includes('\\')) {
    return 'output.path 必须用 /，不能含反斜杠';
  }
  if (relative.startsWith('/') || /^[A-Za-z]:/.test(relative)) {
    return 'output.path 必须是 deliver/ 下的相对路径（不能是绝对路径或 Windows 盘符路径）';
  }
  const segments = relative.split('/');
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) {
    return 'output.path 不能含空段、. 或 ..';
  }
  return null;
};

export function validateHandoff(input: HandoffInput): HandoffVerdict {
  const stage = input.stagePath.replace(/\/+$/, '');
  const manifestFile = `${stage}/handoff.json`;
  const deliverFile = `${stage}/deliver`;
  const problems: StudyProblem[] = [];

  const pushLocated = (
    file: string,
    line: number,
    column: number | undefined,
    message: string,
  ): void => {
    const place = withColumn(line, column);
    problems.push({ file, ...place, message, blocking: true });
  };

  const finish = (role: string | null, outputCount: number): HandoffVerdict => {
    const blockingCount = problems.filter(problem => problem.blocking).length;
    const blocking = blockingCount > 0;
    const summary = blocking
      ? `阻断：${stage} 的交接边界不合法——${blockingCount} 条阻断问题（共 ${problems.length} 条）。不复制、不删 stage、不把任务说成完成。`
      : `放行：${stage} 的交接边界合法（${role ?? '角色未知'}，${outputCount} 个 output）。这只说明边界合法，领域校验仍要各跑各的。`;
    return {
      stagePath: stage,
      verdict: blocking ? 'block' : 'pass',
      blocking,
      problems,
      summary,
      role,
      outputs: outputCount,
    };
  };

  // 按相对路径索引盘上条目
  const byPath = new Map<string, StageEntry>();
  for (const entry of input.entries) {
    byPath.set(entry.path, entry);
  }

  const handoff = byPath.get('handoff.json');
  if (handoff === undefined) {
    pushLocated(manifestFile, 1, undefined, 'stage 根缺 handoff.json');
  } else if (handoff.kind === 'symlink') {
    pushLocated(manifestFile, 1, undefined, `handoff.json 不能是符号链接${targetSuffix(handoff)}`);
  } else if (handoff.kind !== 'file') {
    pushLocated(manifestFile, 1, undefined, 'handoff.json 必须是普通文件');
  }

  const deliver = byPath.get('deliver');
  if (deliver === undefined) {
    pushLocated(deliverFile, 1, undefined, 'stage 根缺 deliver/');
  } else if (deliver.kind === 'symlink') {
    pushLocated(deliverFile, 1, undefined, `deliver/ 不能是符号链接${targetSuffix(deliver)}`);
  } else if (deliver.kind !== 'dir') {
    pushLocated(deliverFile, 1, undefined, 'deliver 必须是目录');
  }

  if (handoff === undefined || handoff.kind !== 'file') {
    return finish(null, 0);
  }

  const parseDoc = (): ReturnType<typeof indexJson> | null => {
    try {
      return indexJson(input.manifestText);
    } catch (error) {
      if (!(error instanceof JsonSyntaxError)) {
        throw error;
      }
      pushLocated(
        manifestFile,
        error.line,
        error.column,
        `handoff.json 不是合法 JSON：${error.message}`,
      );
      return null;
    }
  };

  const doc = parseDoc();
  if (doc === null) {
    return finish(null, 0);
  }

  for (const duplicate of doc.duplicates) {
    pushLocated(manifestFile, duplicate.line, duplicate.column, `重复 JSON key: ${duplicate.key}`);
  }

  const lookup: Lookup = path => doc.at(path);
  pushSchemaProblems(problems, manifestFile, lookup, input.schema, doc.value);

  const rawManifest = doc.value;
  if (!isJsonObject(rawManifest)) {
    pushLocated(manifestFile, 1, undefined, 'handoff.json 顶层必须是对象');
    return finish(null, 0);
  }
  const manifest = rawManifest;

  const pushManifest = (path: (string | number)[], message: string): void => {
    const location = lookup(path);
    pushLocated(manifestFile, location.line, location.column, message);
  };

  // 角色、科目、节点与状态检查
  const roleValue = manifest['role'];
  const role = typeof roleValue === 'string' ? roleValue : null;
  const outputsValue = manifest['outputs'];
  const outputs: readonly unknown[] = Array.isArray(outputsValue) ? outputsValue : [];

  if (role !== null && role !== input.expectedRole) {
    pushManifest(['role'], `角色错配：manifest=${role}，expected=${input.expectedRole}`);
  }

  if (input.expectedSubject !== undefined && manifest['subject'] !== input.expectedSubject) {
    pushManifest(['subject'], `科目错配，交付清单应属于 ${input.expectedSubject}`);
  }

  if (hasOwn(manifest, 'node_id')) {
    const nodeId = manifest['node_id'];
    const expectedNode = input.expectedNode;
    if (expectedNode === undefined || expectedNode === null) {
      if (nodeId !== null) {
        pushManifest(
          ['node_id'],
          `科目级任务 node_id 必须是 null，实际为 ${JSON.stringify(nodeId)}`,
        );
      }
    } else if (nodeId !== expectedNode) {
      pushManifest(
        ['node_id'],
        `节点错配：manifest=${JSON.stringify(nodeId)}，expected=${JSON.stringify(expectedNode)}`,
      );
    }
  }

  const status = manifest['status'];
  if (status === 'succeeded') {
    if (outputs.length === 0) {
      pushManifest(['outputs'], 'succeeded 必须声明至少一个 output');
    }
    const checksValue = manifest['checks'];
    if (Array.isArray(checksValue)) {
      const checks: readonly unknown[] = checksValue;
      const bad: string[] = [];
      for (const check of checks) {
        if (!isJsonObject(check)) {
          continue;
        }
        if (check['status'] !== undefined && check['status'] !== 'passed') {
          const name = String(check['name']);
          bad.push(name);
        }
      }
      if (bad.length > 0) {
        pushManifest(['checks'], `succeeded 不能包含 failed / not_run 的 check：${bad.join('、')}`);
      }
    }
  } else if (status === 'blocked') {
    const reasons: string[] = [];
    const gapsValue = manifest['gaps'];
    if (Array.isArray(gapsValue)) {
      const gaps: readonly unknown[] = gapsValue;
      for (const gap of gaps) {
        if (typeof gap === 'string' && gap.trim().length > 0) {
          reasons.push(gap);
        }
      }
    }
    if (reasons.length === 0) {
      pushManifest(['gaps'], 'blocked 必须在 gaps 里写明阻塞原因');
    } else {
      pushManifest(['status'], `角色报告阻塞：${reasons.join('、').slice(0, 500)}`);
    }
  }

  // 校验输出声明与磁盘条目
  const accepted = new Set<string>();
  const declaredFiles = new Set<string>();
  const declaredTrees: string[] = [];

  for (let index = 0; index < outputs.length; index += 1) {
    const item = outputs[index];
    if (!isJsonObject(item)) {
      continue;
    }
    const pathValue = item['path'];
    if (typeof pathValue !== 'string') {
      continue;
    }
    const relative = pathValue;
    const complaint = pathComplaint(relative);
    if (complaint !== null) {
      pushManifest(['outputs', index, 'path'], `${complaint}：${relative}`);
      continue;
    }
    if (accepted.has(relative)) {
      pushManifest(['outputs', index, 'path'], `outputs 重复声明路径: ${relative}`);
      continue;
    }
    accepted.add(relative);

    const target = `deliver/${relative}`;
    const entry = byPath.get(target);
    if (entry === undefined) {
      pushManifest(['outputs', index, 'path'], `output 在盘上不存在: ${target}`);
      continue;
    }
    if (entry.kind === 'symlink') {
      pushManifest(
        ['outputs', index, 'path'],
        `output 不能是符号链接: ${target}${targetSuffix(entry)}`,
      );
      continue;
    }

    const kind = item['kind'];
    if (kind === 'file') {
      if (entry.kind !== 'file') {
        pushManifest(['outputs', index, 'path'], `kind=file 但盘上不是普通文件: ${target}`);
      } else {
        declaredFiles.add(relative);
      }
      const outputSha = item['sha256'];
      if (
        entry.kind === 'file' && typeof outputSha === 'string' &&
        entry.sha256 !== undefined &&
        entry.sha256 !== outputSha
      ) {
        pushManifest(
          ['outputs', index, 'path'],
          `sha256 不匹配: ${relative}（盘上 ${entry.sha256}）`,
        );
      }
    } else if (kind === 'tree') {
      if (hasOwn(item, 'sha256')) {
        pushManifest(['outputs', index, 'path'], `sha256 仅支持 kind=file: ${relative}`);
      }
      if (entry.kind !== 'dir') {
        pushManifest(['outputs', index, 'path'], `kind=tree 但盘上不是目录: ${target}`);
      } else {
        const prefix = `${target}/`;
        const hasFile = input.entries.some(
          candidate => candidate.kind === 'file' && candidate.path.startsWith(prefix),
        );
        if (!hasFile) {
          pushManifest(['outputs', index, 'path'], `kind=tree 不能声明空目录: ${relative}`);
        } else {
          declaredTrees.push(`${relative}/`);
        }
      }
    }
  }

  // 覆盖检查与 deliver 目录扫描
  const undeclared: string[] = [];
  for (const entry of input.entries) {
    if (entry.kind !== 'file' || !entry.path.startsWith('deliver/')) {
      continue;
    }
    const relative = entry.path.slice('deliver/'.length);
    if (declaredFiles.has(relative)) {
      continue;
    }
    if (declaredTrees.some(root => relative.startsWith(root))) {
      continue;
    }
    undeclared.push(relative);
  }
  if (undeclared.length > 0) {
    const shown = undeclared.slice(0, 8).join('、');
    const tail = undeclared.length > 8 ? '…' : '';
    pushLocated(deliverFile, 1, undefined, `deliver/ 有未声明产物：${shown}${tail}`);
  }

  for (const entry of input.entries) {
    if (!entry.path.startsWith('deliver/')) {
      continue;
    }
    if (entry.kind === 'symlink') {
      pushLocated(
        `${stage}/${entry.path}`,
        1,
        undefined,
        `deliver 里不能有符号链接或目录联接${targetSuffix(entry)}`,
      );
    } else if (entry.kind === 'other') {
      pushLocated(`${stage}/${entry.path}`, 1, undefined, 'deliver 里只允许普通文件与目录');
    }
  }

  return finish(role, outputs.length);
}
