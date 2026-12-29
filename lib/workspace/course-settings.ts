import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { realPathOf, isWithinReal, isSubjectSlug } from './paths.ts';

const fields = ['goal', 'why', 'success', 'constraints', 'exclude', 'style'] as const;
const options = {
  pace: ['自动', '循序渐进', '适中', '紧凑'],
  difficulty: ['自动', '基础', '标准', '挑战'],
  amount: ['自动', '精简', '常规', '加强'],
  mix: ['自动', '偏选择', '均衡', '偏简答'],
  summaryDiagram: ['关闭', '开启'],
};
type Values = Record<typeof fields[number], string> & Partial<Record<keyof typeof options, string>>;

export function validSettings(value: unknown): value is Values {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  return Object.keys(data).every(key => fields.some(field => field === key)
    || (Object.hasOwn(options, key) && options[key as keyof typeof options].includes(data[key] as string)))
    && fields.every(key => {
    const item = data[key];
    return typeof item === 'string' && item.length <= 2000 && !item.includes('\0');
  });
}

function settingsFile(dir: string) {
  const file = path.join(dir, 'course-settings.json');
  const entry = fs.lstatSync(file, { throwIfNoEntry: false });
  if (entry && !entry.isFile()) throw new Error('课程预设必须是普通文件');
  return file;
}

export function courseDirectory(workspace: string, slug: unknown): string | null {
  if (!isSubjectSlug(slug)) return null;
  const dir = path.resolve(workspace, '.learning', 'subjects', slug);
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()
      || !isWithinReal(realPathOf(workspace), dir)) return null;
  return dir;
}

export function readSettings(dir: string, goal: string, sections: Record<string, string[]>, curriculum: Record<string, unknown>) {
  const file = settingsFile(dir);
  const section = (name: string) => (sections[name] ?? []).join('\n');
  const saved = fs.existsSync(file);
  const values: unknown = saved ? JSON.parse(fs.readFileSync(file, 'utf8')) : {
    goal: String(goal ?? ''), why: section('Why'), success: section('Success looks like'),
    constraints: section('Constraints'), exclude: section('Out of scope'), style: section('Teaching style'),
  };
  if (saved && !validSettings(values)) throw new Error('course-settings.json 预设格式不正确');
  const version = createHash('sha256').update(JSON.stringify({ saved, values, curriculum })).digest('hex');
  return { values: values as Values, version, saved };
}

// 版本检查与替换由同一同步请求完成。文件独立保存，避免改写手工维护的使命及其历史。
export function writeSettings(dir: string, values: Values) {
  const file = settingsFile(dir);
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, JSON.stringify(values, null, 2) + '\n', { flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}
