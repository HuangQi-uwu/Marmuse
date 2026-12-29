export type SchemaPath = readonly (string | number)[];

export interface SchemaProblem {
  path: SchemaPath;
  keyword: string;
  message: string;
}

export const ANNOTATION_KEYWORDS: readonly string[] = ['$schema', 'title', 'description'];

export const ASSERTION_KEYWORDS: readonly string[] = [
  'type',
  'required',
  'properties',
  'items',
  'additionalProperties',
  'enum',
  'const',
  'pattern',
  'minLength',
  'maxLength',
  'minimum',
  'minItems',
  'format',
];

export const UNSUPPORTED_KEYWORDS: readonly string[] = [
  '$ref',
  '$defs',
  'definitions',
  'oneOf',
  'anyOf',
  'allOf',
  'not',
  'if',
  'then',
  'else',
  'patternProperties',
  'propertyNames',
  'dependencies',
  'dependentRequired',
  'dependentSchemas',
  'maxItems',
  'uniqueItems',
  'contains',
  'minProperties',
  'maxProperties',
  'multipleOf',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'default',
  'examples',
  'readOnly',
  'writeOnly',
  'contentMediaType',
  'contentEncoding',
];

export const SUPPORTED_TYPES: readonly string[] = [
  'object',
  'array',
  'string',
  'number',
  'integer',
  'boolean',
  'null',
];

export const SUPPORTED_FORMATS: readonly string[] = ['date', 'date-time'];

// 预建集合，遍历节点时只做 O(1) 判断。
const ALLOWED_KEYWORDS = new Set([...ANNOTATION_KEYWORDS, ...ASSERTION_KEYWORDS]);
const UNSUPPORTED_KEYWORD_SET = new Set(UNSUPPORTED_KEYWORDS);

const DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const DATE_TIME_PATTERN =
  /^[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt ][0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?(?:[Zz]|[+-][0-9]{2}:[0-9]{2})$/;

export function isPlainObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

export function pointerOf(path: SchemaPath): string {
  // JSON Pointer 先转义 ~，再转义 /，避免把新生成的 ~ 再处理一遍。
  return path
    .map((segment) => `/${String(segment).replace(/~/g, '~0').replace(/\//g, '~1')}`)
    .join('');
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const left: unknown[] = a;
    const right: unknown[] = b;
    for (let index = 0; index < left.length; index += 1) {
      if (index in left && !deepEqual(left[index], right[index])) return false;
    }
    return true;
  }

  if (isPlainObject(a) && isPlainObject(b)) {
    const left: Record<string, unknown> = a;
    const right: Record<string, unknown> = b;
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) return false;
    for (const key of keys) {
      if (!hasOwn(right, key) || !deepEqual(left[key], right[key])) return false;
    }
    return true;
  }

  return false;
}

export function validateAgainstSchema(
  value: unknown,
  schema: unknown,
  path: SchemaPath = [],
): SchemaProblem[] {
  const problems: SchemaProblem[] = [];
  validateNode(value, schema, path, problems);
  return problems;
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function isStringArray(value: unknown): value is string[] {
  if (!Array.isArray(value)) return false;
  const items: unknown[] = value;
  return items.every((item) => typeof item === 'string');
}

function matchesType(value: unknown, name: string): boolean {
  switch (name) {
    case 'object':
      return isPlainObject(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    default:
      return false;
  }
}

function describeType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return Number.isInteger(value) ? 'integer' : typeof value;
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

function validDateParts(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  // 年份 0000 按闰年处理，不经过 Date 的 0-99 年映射。
  return day <= daysInMonth(year, month);
}

function checkDate(value: string): string | undefined {
  if (!DATE_PATTERN.test(value)) return '不是 YYYY-MM-DD 形状的日期';
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (!validDateParts(year, month, day)) return `${value} 不是真实存在的日期`;
  return undefined;
}

function checkDateTime(value: string): string | undefined {
  if (!DATE_TIME_PATTERN.test(value)) {
    return '不是 RFC 3339 形状的 date-time（例：2026-09-24T21:05:00+08:00）';
  }

  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (!validDateParts(year, month, day)) return `${value} 的日期部分不存在`;

  const hour = Number(value.slice(11, 13));
  const minute = Number(value.slice(14, 16));
  const second = Number(value.slice(17, 19));
  if (hour > 23 || minute > 59 || second > 60) return `${value} 的时刻越界`;
  return undefined;
}

function validateNode(
  value: unknown,
  schema: unknown,
  path: SchemaPath,
  problems: SchemaProblem[],
): void {
  if (!isPlainObject(schema)) {
    // 子集只接受对象 schema，布尔 schema 直接按 schema 问题上报。
    problems.push({
      path,
      keyword: 'schema',
      message: 'schema 不是对象：本子集不支持布尔 schema（true / false）',
    });
    return;
  }

  // 非法关键字先于所有断言，顺序跟随 schema 中的声明顺序。
  for (const keyword of Object.keys(schema)) {
    if (UNSUPPORTED_KEYWORD_SET.has(keyword)) {
      problems.push({
        path,
        keyword,
        message: `schema 用了本子集不实现的关键字 ${keyword}：不会假装支持（见 lib/core/schema.ts 的枚举表与替代方案）`,
      });
    } else if (!ALLOWED_KEYWORDS.has(keyword)) {
      problems.push({
        path,
        keyword,
        message: `schema 里有不认识的关键字 ${keyword}：本子集只认 ${JSON.stringify([
          ...ANNOTATION_KEYWORDS,
          ...ASSERTION_KEYWORDS,
        ])}`,
      });
    }
  }

  if (hasOwn(schema, 'const') && !deepEqual(value, schema.const)) {
    problems.push({
      path,
      keyword: 'const',
      message: `必须等于 ${JSON.stringify(schema.const)}，实际是 ${JSON.stringify(value)}`,
    });
  }

  if (hasOwn(schema, 'enum')) {
    const allowed = schema.enum;
    if (!Array.isArray(allowed)) {
      problems.push({ path, keyword: 'enum', message: 'enum 必须是数组' });
    } else {
      const values: unknown[] = allowed;
      if (!values.some((candidate) => deepEqual(value, candidate))) {
        problems.push({
          path,
          keyword: 'enum',
          message: `不在允许值 ${JSON.stringify(values)} 中（实际 ${JSON.stringify(value)}）`,
        });
      }
    }
  }

  if (hasOwn(schema, 'type')) {
    const rawType = schema.type;
    let names: string[] | null = null;

    if (typeof rawType === 'string') {
      names = [rawType];
    } else if (Array.isArray(rawType)) {
      const items: unknown[] = rawType;
      const stringItems = items.filter((item): item is string => typeof item === 'string');
      if (stringItems.length === items.length) names = stringItems;
    }

    if (names === null) {
      problems.push({ path, keyword: 'type', message: 'type 必须是字符串或字符串数组' });
    } else {
      const unknownTypes = names.filter((name) => !SUPPORTED_TYPES.includes(name));
      if (unknownTypes.length > 0) {
        problems.push({
          path,
          keyword: 'type',
          message: `type 里出现本子集不认识的类型名 ${JSON.stringify(
            unknownTypes,
          )}（认得的是 ${JSON.stringify(SUPPORTED_TYPES)}）`,
        });
      } else if (!names.some((name) => matchesType(value, name))) {
        problems.push({
          path,
          keyword: 'type',
          message: `类型应为 ${JSON.stringify(names)}，实际是 ${describeType(value)}`,
        });
        // 只有合法声明且不匹配才短路，后续值级约束不再执行。
        return;
      }
    }
  }

  if (typeof value === 'string') {
    validateString(value, schema, path, problems);
  } else if (typeof value === 'number') {
    validateNumber(value, schema, path, problems);
  } else if (Array.isArray(value)) {
    validateArray(value, schema, path, problems);
  } else if (isPlainObject(value)) {
    validateObject(value, schema, path, problems);
  }
}

function validateString(
  value: string,
  schema: Record<string, unknown>,
  path: SchemaPath,
  problems: SchemaProblem[],
): void {
  // 按码点计数，避免 emoji 等代理对被算成两个字符。
  const length = [...value].length;

  const minLength = schema.minLength;
  if (typeof minLength === 'number' && length < minLength) {
    problems.push({
      path,
      keyword: 'minLength',
      message: `至少 ${minLength} 个字符，实际 ${length} 个`,
    });
  }

  const maxLength = schema.maxLength;
  if (typeof maxLength === 'number' && length > maxLength) {
    problems.push({
      path,
      keyword: 'maxLength',
      message: `最多 ${maxLength} 个字符，实际 ${length} 个`,
    });
  }

  if (hasOwn(schema, 'pattern')) {
    const pattern = schema.pattern;
    if (typeof pattern !== 'string') {
      problems.push({ path, keyword: 'pattern', message: 'pattern 必须是字符串' });
    } else {
      try {
        const regex = new RegExp(pattern);
        if (value.search(regex) < 0) {
          problems.push({
            path,
            keyword: 'pattern',
            message: `不匹配要求的格式 ${pattern}`,
          });
        }
      } catch {
        problems.push({
          path,
          keyword: 'pattern',
          message: `pattern ${pattern} 不是合法正则`,
        });
      }
    }
  }

  if (hasOwn(schema, 'format')) {
    const format = schema.format;
    if (format !== 'date' && format !== 'date-time') {
      problems.push({
        path,
        keyword: 'format',
        message: `format ${JSON.stringify(
          format,
        )} 不在本子集里（只实现 ${JSON.stringify(SUPPORTED_FORMATS)}）`,
      });
    } else {
      const message = format === 'date' ? checkDate(value) : checkDateTime(value);
      if (message !== undefined) {
        problems.push({ path, keyword: 'format', message });
      }
    }
  }
}

function validateNumber(
  value: number,
  schema: Record<string, unknown>,
  path: SchemaPath,
  problems: SchemaProblem[],
): void {
  const minimum = schema.minimum;
  if (typeof minimum === 'number' && value < minimum) {
    problems.push({
      path,
      keyword: 'minimum',
      message: `不能小于 ${minimum}，实际 ${value}`,
    });
  }
}

function validateArray(
  value: unknown[],
  schema: Record<string, unknown>,
  path: SchemaPath,
  problems: SchemaProblem[],
): void {
  if (hasOwn(schema, 'items')) {
    const items = schema.items;
    if (Array.isArray(items)) {
      problems.push({
        path,
        keyword: 'items',
        message:
          'items 写成数组（元组形式）不在本子集里：改用单个 schema，或把逐位不同的约束写进领域校验器',
      });
    } else {
      for (let index = 0; index < value.length; index += 1) {
        validateNode(value[index], items, [...path, index], problems);
      }
    }
  }

  const minItems = schema.minItems;
  if (typeof minItems === 'number' && value.length < minItems) {
    problems.push({
      path,
      keyword: 'minItems',
      message: `至少 ${minItems} 项，实际 ${value.length} 项`,
    });
  }
}

function validateObject(
  value: Record<string, unknown>,
  schema: Record<string, unknown>,
  path: SchemaPath,
  problems: SchemaProblem[],
): void {
  if (hasOwn(schema, 'required')) {
    const required = schema.required;
    if (!isStringArray(required)) {
      problems.push({ path, keyword: 'required', message: 'required 必须是字符串数组' });
    } else {
      for (const key of required) {
        if (!hasOwn(value, key)) {
          problems.push({
            path: [...path, key],
            keyword: 'required',
            message: `缺少必填字段 ${key}`,
          });
        }
      }
    }
  }

  const rawProperties = schema.properties;
  const properties = isPlainObject(rawProperties) ? rawProperties : undefined;
  if (properties !== undefined) {
    for (const key of Object.keys(properties)) {
      if (!hasOwn(value, key)) continue;
      const subSchema = properties[key];
      const nextPath = [...path, key];
      if (subSchema === false) {
        problems.push({
          path: nextPath,
          keyword: 'properties',
          message: `字段 ${key} 已退役，禁止使用`,
        });
        continue;
      }
      validateNode(value[key], subSchema, nextPath, problems);
    }
  }

  if (hasOwn(schema, 'additionalProperties')) {
    const additional = schema.additionalProperties;
    if (typeof additional === 'boolean') {
      if (!additional) {
        const outside: string[] = [];
        for (const key of Object.keys(value)) {
          if (properties === undefined || !hasOwn(properties, key)) outside.push(key);
        }
        if (outside.length > 0) {
          // 额外字段统一挂在父路径，排序后一次性汇报。
          outside.sort();
          problems.push({
            path,
            keyword: 'additionalProperties',
            message: `不允许额外字段 ${JSON.stringify(outside)}`,
          });
        }
      }
    } else if (isPlainObject(additional)) {
      const additionalSchema: Record<string, unknown> = additional;
      for (const key of Object.keys(value)) {
        if (properties !== undefined && hasOwn(properties, key)) continue;
        validateNode(value[key], additionalSchema, [...path, key], problems);
      }
    } else {
      problems.push({
        path,
        keyword: 'additionalProperties',
        message: 'additionalProperties 只能是布尔值或对象 schema',
      });
    }
  }
}
