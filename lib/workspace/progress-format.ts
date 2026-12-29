import { isPlainObject } from '../core/schema.ts';
const YAML_KEYWORD = /^(?:true|false|yes|no|on|off|y|n|null|~)$/i;

function yamlKey(key: string): string {
  return /^[A-Za-z_][A-Za-z0-9._-]*$/.test(key) && !YAML_KEYWORD.test(key)
    ? key
    : JSON.stringify(key);
}

function formatScalar(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : JSON.stringify(String(value));
  if (typeof value === 'string') return JSON.stringify(value);
  return JSON.stringify(value);
}

function formatYamlNode(value: unknown, indent: number): string[] {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}[]`];
    const lines: string[] = [];
    for (const item of value) {
      if (Array.isArray(item)) {
        if (item.length === 0) {
          lines.push(`${pad}- []`);
        } else {
          lines.push(`${pad}-`);
          lines.push(...formatYamlNode(item, indent + 2));
        }
      } else if (isPlainObject(item)) {
        const entries = Object.entries(item);
        if (entries.length === 0) {
          lines.push(`${pad}- {}`);
        } else {
          const [firstKey, firstVal] = entries[0];
          const firstInline = !isPlainObject(firstVal) && !Array.isArray(firstVal);
          if (firstInline) {
            lines.push(`${pad}- ${yamlKey(firstKey)}: ${formatScalar(firstVal)}`);
          } else if (Array.isArray(firstVal) && firstVal.length === 0) {
            lines.push(`${pad}- ${yamlKey(firstKey)}: []`);
          } else if (isPlainObject(firstVal) && Object.keys(firstVal).length === 0) {
            lines.push(`${pad}- ${yamlKey(firstKey)}: {}`);
          } else {
            lines.push(`${pad}- ${yamlKey(firstKey)}:`);
            lines.push(...formatYamlNode(firstVal, indent + 4));
          }
          for (const [k, v] of entries.slice(1)) {
            lines.push(...formatYamlEntry(k, v, indent + 2));
          }
        }
      } else {
        lines.push(`${pad}- ${formatScalar(item)}`);
      }
    }
    return lines;
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) return [`${pad}{}`];
    const lines: string[] = [];
    for (const [k, v] of entries) {
      lines.push(...formatYamlEntry(k, v, indent));
    }
    return lines;
  }
  return [`${pad}${formatScalar(value)}`];
}

function formatYamlEntry(key: string, value: unknown, indent: number): string[] {
  const pad = ' '.repeat(indent);
  const k = yamlKey(key);
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}${k}: []`];
    return [`${pad}${k}:`, ...formatYamlNode(value, indent + 2)];
  }
  if (isPlainObject(value)) {
    if (Object.keys(value).length === 0) return [`${pad}${k}: {}`];
    return [`${pad}${k}:`, ...formatYamlNode(value, indent + 2)];
  }
  return [`${pad}${k}: ${formatScalar(value)}`];
}

export function formatProgressYaml(doc: Record<string, unknown>): string {
  return formatYamlNode(doc, 0).join('\n') + '\n';
}

/** 旧分享包导入时生成的日期型空骨架。仅识别这一种形状。 */
export function isLegacyProgress(doc: Record<string, unknown>): boolean {
  return typeof doc.updated_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(doc.updated_at)
    && isPlainObject(doc.nodes) && !Object.keys(doc.nodes).length && Object.keys(doc).length === 2;
}
