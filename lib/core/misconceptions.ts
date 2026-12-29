import { validateAgainstSchema } from './schema.ts';

export interface Misconception {
  topic: string;
  source: string;
  evidence: string;
  status: string;
  at: string;
}

/** 按行序汇总全部问题。保留现行记录及扩展字段，不改写来源和证据。 */
export function checkMisconceptions(rows: unknown[], schema: unknown): Misconception[] {
  const errors = validateAgainstSchema(rows, schema);
  if (errors.length) {
    const details = errors.map(({ path, message }) => {
      const [index, field] = path;
      const where = typeof index === 'number' ? '第 ' + (index + 1) + ' 条' : '列表';
      return where + (field ? ' ' + field : '') + '：' + message;
    });
    throw new Error('misconceptions.yaml：' + details.join('；'));
  }
  return rows as Misconception[];
}
