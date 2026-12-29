export interface Records {
  attempts: string | null;
  annotations: string | null;
  tier: string;
  position: string;
}

function canonical(value: any): any {
  if (Array.isArray(value)) return value.map(canonical);
  return value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
}
// 题目内容标识独立于锚点和题序。重复题只有原位置仍一致才沿用，避免错配。
function identities(raw: string) {
  const byKey = new Map<string, string>(), byId = new Map<string, string[]>();
  for (const [anchor, group] of Object.entries(JSON.parse(raw || '{}'))) {
    if (!Array.isArray(group)) continue;
    group.forEach((question, index) => {
      const id = JSON.stringify(canonical(question));
      const key = anchor + '#' + index;
      byKey.set(key, id);
      const groupKeys = byId.get(id);
      if (groupKeys) groupKeys.push(key);
      else byId.set(id, [key]);
    });
  }
  return { byKey, byId };
}
export function questionMapping(before: string, after: string) {
  const old = identities(before), next = identities(after);
  const pairs: [string,string][] = [];
  for (const [key, id] of old.byKey) {
    const hits = next.byId.get(id);
    if (next.byKey.get(key) === id) pairs.push([key, key]);
    else if (hits?.length === 1 && old.byId.get(id)?.length === 1) pairs.push([key, hits[0]]);
  }
  return Object.fromEntries(pairs);
}
export function nextRecords(before: Records, mapping: Record<string, string>, reset: boolean, id: string, restore?: Records): Records {
  if (restore) return { ...restore };
  const result = { ...before };
  if (reset) {
    result.tier = '未开始';
    result.position = id;
    result.annotations = null;
    result.attempts = null;
  } else if (before.attempts) {
    const data = JSON.parse(before.attempts);
    const move = (items: object) => Object.fromEntries(Object.entries(items)
      .filter(([key]) => Object.hasOwn(mapping, key)).map(([key, item]) => [mapping[key], item?.id === key ? { ...item, id: mapping[key] } : item]));
    const next = { ...data, 题: move(data.题), ...(data.草稿 ? { 草稿: move(data.草稿) } : {}) };
    if (JSON.stringify(data) !== JSON.stringify(next)) {
      delete next.幂等键;
      result.attempts = JSON.stringify(next, null, 2) + '\n';
    }
  }
  return result;
}
export function recordImpact(records: Records) {
  const a = JSON.parse(records.attempts || '{}');
  const items = JSON.parse(records.annotations || '{"items":[]}').items;
  return { highlights: items.length, notes: items.filter((x: any) => x.note?.trim()).length,
    answers: Object.keys(a.题 || {}).length, drafts: Object.keys(a.草稿 || {}).length, tier: records.tier };
}

// 用归一化的正文片段计量。移动原段、纯空白和定界符变化不重复计数。
export function revisionScale(before: string, after: string) {
  function units(md: string) {
    const text = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').replace(/^::: quiz.*$/gm, '')
      .replace(/\\[()[\]]|\$|\s|[*#:\x60]/g, '');
    const set = new Map<string, number>();
    const width = Math.min(5, text.length);
    for (let i = 0; width && i <= text.length - width; i++) {
      const key = text.slice(i, i + width);
      set.set(key, (set.get(key) || 0) + 1);
    }
    return { set, total: width ? text.length - width + 1 : 0 };
  }
  const a = units(before), b = units(after);
  let overlap = 0;
  for (const [key, count] of a.set) overlap += Math.min(count, b.set.get(key) || 0);
  const size = Math.max(a.total, b.total);
  const ratio = size ? 1 - overlap / size : 0;
  const headings = (md: string) => [...md.matchAll(/^##\s+(.+)$/gm)].map(m => m[1].trim());
  const old = headings(before), titles = new Set(headings(after));
  const changed = old.filter(h => !titles.has(h)).length;
  const known = new Set(before.split(/\r?\n/).map(s => s.trim()));
  let regions = 0, inside = false;
  for (const line of after.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const different = !known.has(line.trim());
    if (different && !inside) regions++;
    inside = different;
  }
  return { percent: Math.round(ratio * 100), changed, regions,
    large: (ratio > 0.5 && size > 25) || (old.length >= 3 && changed > old.length / 2 && ratio > 0.2) || (regions > 15 && ratio > 0.2) };
}
