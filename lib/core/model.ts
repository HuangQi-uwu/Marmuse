export type Requirement = 'model';

export interface ModelCapability {
  available: boolean;
  reason?: string;
  providers?: string[];
}

export interface ServiceReader {
  get?: (name: string) => unknown;
}

const MISSING_SERVICE =
  '这个组合没挂模型服务（ctx.llm 不在）——阅读端仍能读，要模型的能力这次不跑';
const MISSING_PROVIDERS =
  '宿主里一个模型 provider 都没注册（adapter 没挂上）——要模型的能力这次不跑';
const FALLBACK_REASON = '模型能力不可用';

const readThrownMessage = (error: unknown): string =>
  `${(error as { message?: unknown }).message}`;

const labelProvider = (entry: unknown): string => {
  if (typeof entry !== 'object' || entry === null) {
    return String(entry);
  }

  const fields = entry as { id?: unknown; name?: unknown };
  const id = typeof fields.id === 'string' ? fields.id : '';
  const name = typeof fields.name === 'string' ? fields.name : '';

  if (id !== '' && name !== '' && id !== name) {
    return id + '（' + name + '）';
  }
  if (id !== '') {
    return id;
  }
  if (name !== '') {
    return name;
  }
  return String(entry);
};

export function probeModel(ctx: ServiceReader): ModelCapability {
  let llm: unknown;
  try {
    llm = ctx.get?.('llm');
  } catch (error) {
    return {
      available: false,
      reason: '取 ctx.llm 失败：' + readThrownMessage(error),
    };
  }

  if (!llm || typeof llm !== 'object') {
    return { available: false, reason: MISSING_SERVICE };
  }

  let rawProviders: unknown;
  try {
    const listProviders = (llm as { listProviders?: unknown }).listProviders;
    rawProviders =
      typeof listProviders === 'function'
        ? (listProviders as (this: object) => unknown).call(llm)
        : [];
  } catch (error) {
    return {
      available: false,
      reason: '列 provider 失败：' + readThrownMessage(error),
    };
  }

  if (!Array.isArray(rawProviders) || rawProviders.length === 0) {
    return { available: false, reason: MISSING_PROVIDERS };
  }

  // 标签构建阶段的异常直接向调用方抛出
  const entries: readonly unknown[] = rawProviders;
  const providers: string[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    providers.push(labelProvider(entries[index]));
  }

  return { available: true, providers };
}

export function unmetRequirement(
  ctx: ServiceReader,
  requires: readonly Requirement[],
): { available: false; reason: string } | null {
  if (!requires.includes('model')) {
    return null;
  }

  const capability = probeModel(ctx);
  if (capability.available) {
    return null;
  }

  return {
    available: false,
    reason: capability.reason ?? FALLBACK_REASON,
  };
}
