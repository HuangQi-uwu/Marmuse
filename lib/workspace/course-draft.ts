import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { localDate } from './local-date.ts';
import { COVER_PALETTES, COVER_TEMPLATES } from '../core/cover.ts';
import { courseSlugOccupied, isNewCourseSlug, isWithinReal, realPathOf } from './paths.ts';
import { stageReferenceFiles } from './reference.ts';
import type { UploadReferenceFile } from './reference.ts';
import { seedCourseQaSettings } from './qa-settings.ts';
import { RevisionError } from './revision-error.ts';

function yamlString(value: string) {
  return JSON.stringify(String(value).replaceAll('\0', ''));
}

const COVER_PALETTE_SET = new Set<string>(COVER_PALETTES);
const COVER_TEMPLATE_SET = new Set<string>(COVER_TEMPLATES);

function parseCreateCover(raw: unknown): { palette?: string; template?: string } | null | 'invalid' {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return 'invalid';
  const obj = raw as Record<string, unknown>;
  const out: { palette?: string; template?: string } = {};
  if (obj.palette != null && obj.palette !== '') {
    if (typeof obj.palette !== 'string' || !COVER_PALETTE_SET.has(obj.palette)) return 'invalid';
    out.palette = obj.palette;
  }
  if (obj.template != null && obj.template !== '') {
    if (typeof obj.template !== 'string' || !COVER_TEMPLATE_SET.has(obj.template)) return 'invalid';
    out.template = obj.template;
  }
  return (out.palette || out.template) ? out : null;
}

const PLANNING_MODES = new Set(['deep', 'quick']);

const SLUG_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

function randomSlugSuffix(length = 6): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += SLUG_ALPHABET[bytes[i] % SLUG_ALPHABET.length];
  return out;
}

function slugPrefixFromName(name: string): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36)
    .replace(/-+$/, '');
  return ascii || 'course';
}

function allocateAutoSlug(workspace: string, name: string): string {
  const prefixBase = slugPrefixFromName(name);
  for (let attempt = 0; attempt < 16; attempt++) {
    const slug = `${prefixBase}-${randomSlugSuffix(6)}`;
    if (!courseSlugOccupied(workspace, slug)) {
      return slug;
    }
  }
  return `${prefixBase}-${randomSlugSuffix(8)}`;
}

export function prepareCourse(workspace: string, body: Record<string, unknown>) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const goal = typeof body.goal === 'string' ? body.goal.trim() : '';
  const candidate = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
  const rawMode = body.planningMode === undefined ? 'deep' : body.planningMode;
  if (typeof rawMode !== 'string' || !PLANNING_MODES.has(rawMode)) {
    throw new RevisionError(400, 'body-invalid', '建课模式无效。');
  }
  const planningMode = rawMode as 'deep' | 'quick';
  const cover = parseCreateCover(body.cover);
  const files = Array.isArray(body.files) ? (body.files as UploadReferenceFile[]) : [];
  if (!name || name.length > 120 || goal.length > 2000) throw new RevisionError(400, 'body-invalid', '请填写课程名称（不超过 120 字）。');
  const slug = candidate || allocateAutoSlug(workspace, name);
  if (!isNewCourseSlug(slug)) throw new RevisionError(400, 'subject-invalid', '课程标识只能使用小写字母、数字和连字符。');
  if (cover === 'invalid') throw new RevisionError(400, 'body-invalid', '封面配置无效。');
  const root = path.join(workspace, '.learning', 'subjects');
  if (!isWithinReal(realPathOf(workspace), root)) throw new RevisionError(400, 'path-invalid', '课程目录不在当前工作区。');
  fs.mkdirSync(root, { recursive: true });
  const dir = path.join(root, slug);
  if (courseSlugOccupied(workspace, slug)) {
    throw new RevisionError(409, 'name-conflict', '这个课程标识已经存在（在架或已归档），请换一个或留空自动生成。');
  }
  const stage = path.join(root, '.new-' + randomUUID());
  fs.mkdirSync(stage);
  let referenceItems: { path: string; note: string }[] = [];
  try {
    const subjectLines = [
      `name: ${yamlString(name)}`, `slug: ${yamlString(slug)}`, `goal: ${yamlString(goal)}`,
      `created_at: ${yamlString(localDate())}`, 'status: 进行中',
    ];
    if (cover) {
      subjectLines.push('cover:');
      if (cover.template) subjectLines.push(`  template: ${yamlString(cover.template)}`);
      if (cover.palette) subjectLines.push(`  palette: ${yamlString(cover.palette)}`);
    }
    subjectLines.push('');
    fs.writeFileSync(path.join(stage, 'subject.yaml'), subjectLines.join('\n'), { flag: 'wx' });
    fs.writeFileSync(path.join(stage, 'curriculum.yaml'), 'nodes: []\nedges: []\n', { flag: 'wx' });
    fs.writeFileSync(path.join(stage, 'MISSION.md'), goal ? `# ${name}\n\n${goal}\n` : `# ${name}\n`, { flag: 'wx' });
    fs.writeFileSync(path.join(stage, 'GLOSSARY.md'), '# 术语\n', { flag: 'wx' });
    fs.writeFileSync(path.join(stage, 'RESOURCES.md'), '# 资源\n', { flag: 'wx' });
    fs.writeFileSync(path.join(stage, 'MEMORY.yaml'), '积累: {}\n', { flag: 'wx' });
    fs.mkdirSync(path.join(stage, 'lessons'));
    // 建课时直接拉取全局默认答疑偏好落盘，不经总控调整。
    seedCourseQaSettings(workspace, stage);
    if (files.length > 0) {
      const stagedRefs = stageReferenceFiles(path.join(stage, 'reference'), realPathOf(stage), files);
      if (!stagedRefs.ok) return stagedRefs;
      referenceItems = stagedRefs.items;
    }
    if (courseSlugOccupied(workspace, slug)) {
      throw new RevisionError(409, 'name-conflict', '课程标识已被占用，请换一个重试。');
    }
    fs.renameSync(stage, dir);
    return { ok: true as const, dir, slug, name, goal, planningMode, referenceItems };
  } catch (error) {
    if (error instanceof RevisionError) throw error;
    throw new RevisionError(500, 'internal', '新课程草稿创建失败，请稍后重试。');
  } finally {
    if (fs.existsSync(stage)) fs.rmSync(stage, { recursive: true, force: true });
  }
}
