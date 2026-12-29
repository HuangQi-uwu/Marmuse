import { writeAtomicFile } from './atomic-file.ts';
import fs from 'node:fs';
import path from 'node:path';

import {
  COVER_IMAGE_MAX_BYTES,
  COVER_MOTIF_FILE,
  COVER_PALETTES,
  COVER_PREF_FILE,
  COVER_TEMPLATES,
  detectCoverImageFormat,
  normalizeCover,
} from '../core/cover.ts';
import type { CoverMotifMode, CoverPalette, CoverTemplate, SubjectCover } from '../core/cover.ts';
import { isWithinReal, realPathOf } from './paths.ts';
import { readTextIfPresent } from './read-files.ts';
import { RevisionError } from './revision-error.ts';

const TEMPLATE_SET = new Set<string>(COVER_TEMPLATES);
const PALETTE_SET = new Set<string>(COVER_PALETTES);
const CUSTOM_IMAGE_RE = /^assets\/cover-custom\.(?:png|jpg|webp)$/;
const CUSTOM_IMAGE_FILES = ['assets/cover-custom.webp', 'assets/cover-custom.png', 'assets/cover-custom.jpg'] as const;

interface StoredCoverPreference {
  mode: 'preset' | 'image';
  template?: CoverTemplate;
  palette?: CoverPalette;
  motifMode?: CoverMotifMode;
  image?: string;
}

function safeRegularFile(subjectDir: string, rel: string): { file: string; stat: fs.Stats } | null {
  const full = path.resolve(subjectDir, rel);
  if (!isWithinReal(realPathOf(subjectDir), full)) return null;
  try {
    const stat = fs.lstatSync(full);
    if (!stat.isFile()) return null;
    return { file: full, stat };
  } catch {
    return null;
  }
}

function readStoredPreference(subjectDir: string): StoredCoverPreference | null {
  const found = safeRegularFile(subjectDir, COVER_PREF_FILE);
  if (!found) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(found.file, 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const rec = raw as Record<string, unknown>;
    const mode = rec.mode === 'image' ? 'image' : rec.mode === 'preset' ? 'preset' : null;
    if (!mode) return null;
    const out: StoredCoverPreference = { mode };
    if (typeof rec.template === 'string' && TEMPLATE_SET.has(rec.template)) out.template = rec.template as CoverTemplate;
    if (typeof rec.palette === 'string' && PALETTE_SET.has(rec.palette)) out.palette = rec.palette as CoverPalette;
    if (rec.motifMode === 'auto' || rec.motifMode === 'none') out.motifMode = rec.motifMode;
    if (typeof rec.image === 'string' && CUSTOM_IMAGE_RE.test(rec.image)) out.image = rec.image;
    return out;
  } catch {
    return null;
  }
}

function removeCoverFile(file: string) {
  try { fs.unlinkSync(file); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new RevisionError(409, 'operation-id-conflict', '封面文件无法删除，请检查占用或写入权限后重试。');
    }
  }
}

function cleanupCustomImages(subjectDir: string, keepRel?: string): void {
  for (const rel of CUSTOM_IMAGE_FILES) {
    if (rel === keepRel) continue;
    const found = safeRegularFile(subjectDir, rel);
    if (found) {
      removeCoverFile(found.file);
    }
  }
}

/**
 * 合并 `subject.yaml`（AI 维护）与插件侧车 `cover-preference.json`（用户自定义），
 * 绝不修改 `subject.yaml`，也绝不向内置 AI 注入封面偏好。
 */
export function resolveSubjectCover(subjectDir: string, rawSubjectCover: unknown): SubjectCover | null {
  const base = normalizeCover(
    rawSubjectCover,
    readTextIfPresent(path.join(subjectDir, COVER_MOTIF_FILE))
      ?? readTextIfPresent(path.join(subjectDir, 'assets', COVER_MOTIF_FILE)),
  );
  const pref = readStoredPreference(subjectDir);
  if (!pref) return base;

  const merged: SubjectCover = {
    ...(base || {}),
    ...(pref.template ? { template: pref.template } : {}),
    ...(pref.palette ? { palette: pref.palette } : {}),
    ...(pref.motifMode ? { motifMode: pref.motifMode } : {}),
    custom: true,
  };

  if (pref.mode === 'image' && pref.image) {
    const imgFile = safeRegularFile(subjectDir, pref.image);
    if (imgFile) {
      merged.mode = 'image';
      merged.image = pref.image;
      merged.imageVersion = `${Math.round(imgFile.stat.mtimeMs)}-${imgFile.stat.size}`;
      return merged;
    }
  }

  merged.mode = 'preset';
  return merged;
}

export function saveCoverPreset(
  subjectDir: string,
  input: { template?: unknown; palette?: unknown; motifMode?: unknown },
): SubjectCover {
  const template = typeof input.template === 'string' && TEMPLATE_SET.has(input.template)
    ? (input.template as CoverTemplate) : undefined;
  const palette = typeof input.palette === 'string' && PALETTE_SET.has(input.palette)
    ? (input.palette as CoverPalette) : undefined;
  const motifMode: CoverMotifMode = input.motifMode === 'none' ? 'none' : 'auto';
  if (!template || !palette) {
    throw new RevisionError(400, 'body-invalid', '请选择有效的封面版式与配色。');
  }
  const pref: StoredCoverPreference = { mode: 'preset', template, palette, motifMode };
  writeAtomicFile(path.join(subjectDir, COVER_PREF_FILE), JSON.stringify(pref, null, 2) + '\n');
  cleanupCustomImages(subjectDir);
  return resolveSubjectCover(subjectDir, null) ?? { mode: 'preset', template, palette, motifMode, custom: true };
}

export function saveCoverImage(
  subjectDir: string,
  bytes: Uint8Array,
  fallback?: { template?: unknown; palette?: unknown },
): SubjectCover {
  if (!bytes || bytes.byteLength <= 0) {
    throw new RevisionError(400, 'body-invalid', '封面图片为空，请重新选择。');
  }
  if (bytes.byteLength > COVER_IMAGE_MAX_BYTES) {
    throw new RevisionError(413, 'body-invalid', '封面图片超过 2 MB 上限，请重新裁切或更换图片。');
  }
  const detected = detectCoverImageFormat(bytes);
  if (!detected) {
    throw new RevisionError(400, 'body-invalid', '封面图片格式无效或已损坏：仅接受 PNG、JPEG、WebP 静态位图，不支持 SVG。');
  }
  const rel = `assets/cover-custom.${detected.ext}`;
  const target = path.join(subjectDir, rel);
  writeAtomicFile(target, bytes);
  cleanupCustomImages(subjectDir, rel);

  const existing = readStoredPreference(subjectDir);
  const template = typeof fallback?.template === 'string' && TEMPLATE_SET.has(fallback.template)
    ? (fallback.template as CoverTemplate) : existing?.template;
  const palette = typeof fallback?.palette === 'string' && PALETTE_SET.has(fallback.palette)
    ? (fallback.palette as CoverPalette) : existing?.palette;
  const pref: StoredCoverPreference = {
    mode: 'image',
    image: rel,
    ...(template ? { template } : {}),
    ...(palette ? { palette } : {}),
  };
  writeAtomicFile(path.join(subjectDir, COVER_PREF_FILE), JSON.stringify(pref, null, 2) + '\n');
  return resolveSubjectCover(subjectDir, null) ?? { mode: 'image', image: rel, custom: true };
}

export function resetCoverPreference(subjectDir: string): void {
  const pref = safeRegularFile(subjectDir, COVER_PREF_FILE);
  if (pref) {
    removeCoverFile(pref.file);
  }
  cleanupCustomImages(subjectDir);
}
