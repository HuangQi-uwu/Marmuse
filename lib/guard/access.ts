import { permitsField } from './field-policy.ts';
import { DOMAINS, isDomain } from './domains.ts';
import type { Domain } from './domains.ts';

export interface Declaration {
  reads?: readonly Domain[];
  writes?: Readonly<Partial<Record<Domain, readonly string[]>>>;
}

type Action = 'read' | 'write';
type DomainDetail = { tool: string; action: Action; domain: string; target?: string; declared: readonly string[]; why: string };
const formatDomainMessage = (detail: DomainDetail): string => {
  const location = detail.target === undefined ? '' : `（${detail.target}）`;
  const { tool, action, domain, declared, why } = detail;
  return `[DOMAIN_VIOLATION] 工具「${tool}」${action === 'read' ? '读' : '写'}域「${domain}」` +
    `${location}是越权：${why}；` +
    `它声明的${action === 'read' ? '读域' : '写字段'}是 ` +
    `${declared.length === 0 ? '什么都没声明' : declared.join('、')}。` +
    '要碰这份数据就把域加进工具定义，绕开 guard 拿不到数据。';
};

const formatPathMessage = (detail: { basename: string; why: string }): string =>
  `[PATH_VIOLATION] 路径「${detail.basename}」越界：${detail.why}；` +
  '目标必须落在学习工作区目录之内，请改用工作区内的相对路径。';

export class DomainViolationError extends Error {
  readonly code: 'DOMAIN_VIOLATION' = 'DOMAIN_VIOLATION';
  readonly tool: string;
  readonly action: Action;
  readonly domain: string;
  readonly target?: string;
  readonly declared: readonly string[];
  constructor(detail: DomainDetail) {
    super(formatDomainMessage(detail));
    this.name = 'DomainViolationError';
    this.tool = detail.tool;
    this.action = detail.action;
    this.domain = detail.domain;
    if (detail.target !== undefined) this.target = detail.target;
    this.declared = detail.declared;
  }
}

export class PathViolationError extends Error {
  readonly code: 'PATH_VIOLATION' = 'PATH_VIOLATION';
  readonly basename: string;
  constructor(detail: { basename: string; why: string }) {
    super(formatPathMessage(detail));
    this.name = 'PathViolationError';
    this.basename = detail.basename;
  }
}
const hasPatterns = (value: readonly string[] | undefined): value is readonly string[] => Array.isArray(value) && value.length > 0;
export function assertDeclaration(tool: string, declaration: Declaration): void {
  for (const domain of declaration.reads ?? []) {
    if (!isDomain(domain)) throw new Error(`工具「${tool}」的 reads 里有不认识的域「${domain}」——可用的是 ${DOMAINS.join('、')}`);
  }
  const writes = declaration.writes ?? {};
  for (const domain of Object.keys(writes)) {
    if (!isDomain(domain)) throw new Error(`工具「${tool}」的 writes 里有不认识的域「${domain}」——可用的是 ${DOMAINS.join('、')}`);
    const patterns = writes[domain];
    if (!hasPatterns(patterns)) throw new Error(`工具「${tool}」声明了写域「${domain}」却一个字段模式都没给——写域必须写清允许写哪些字段（不许写「什么都能写」）`);
    for (const pattern of patterns) {
      if (typeof pattern !== 'string' || pattern.trim() === '') throw new Error(`工具「${tool}」的写域「${domain}」里有空的字段模式`);
    }
  }
}

type Denial = { action: Action; domain: string; target: string | undefined; declared: readonly string[]; why: string };
const reject = (tool: string, denial: Denial | null): void => {
  if (denial !== null) throw new DomainViolationError({ tool, ...denial });
};
export type DomainLoader = (domain: Domain, target?: string, options?: unknown) => unknown;
export interface DomainAccess {
  readonly reads: readonly Domain[];
  readonly writes: Readonly<Partial<Record<Domain, readonly string[]>>>;
  read<T = unknown>(domain: Domain, target?: string, options?: unknown): T;
  write<T>(domain: Domain, path: string, mutate: () => T): T;
}
export function createAccess(
  options: { tool: string; declaration: Declaration },
  load: DomainLoader,
): DomainAccess {
  const { tool, declaration } = options;
  const reads: readonly Domain[] = declaration.reads ?? [];
  const writes: Readonly<Partial<Record<Domain, readonly string[]>>> = declaration.writes ?? {};
  const decideRead = (domain: Domain, target?: string): Denial | null =>
    reads.includes(domain) ? null : { action: 'read', domain, target, declared: reads, why: '这个域不在工具声明的读域里' };
  const decideWrite = (domain: Domain, path: string): Denial | null => {
    const patterns = writes[domain];
    if (!patterns || patterns.length === 0) {
      return { action: 'write', domain, target: path, declared: Object.keys(writes), why: '这个域不在工具声明的写域里' };
    }
    if (permitsField(patterns, path)) return null;
    return { action: 'write', domain, target: path, declared: patterns, why: '这个字段不在工具声明允许写的字段模式里' };
  };
  return {
    reads,
    writes,
    read<T = unknown>(domain: Domain, target?: string, options?: unknown): T {
      reject(tool, decideRead(domain, target));
      return load(domain, target, options) as T;
    },
    write<T>(domain: Domain, path: string, mutate: () => T): T {
      reject(tool, decideWrite(domain, path));
      return mutate();
    },
  };
}

export { matchesPattern } from './field-policy.ts';
