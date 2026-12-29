import * as fs from 'node:fs';
import * as path from 'node:path';
import { isSubjectSlug, isWithin, isWithinReal, realPathOf } from './paths.ts';

export function assetFile(input: {
  workspace: string;
  subject: unknown;
  rel: unknown;
}): string | null {
  const { workspace, subject, rel } = input;
  if (!isSubjectSlug(subject)) return null;
  if (typeof rel !== 'string' || rel === '') return null;
  const subjectsRoot = path.resolve(workspace, '.learning', 'subjects');
  const subjectRoot = path.resolve(subjectsRoot, subject);
  if (
    path.dirname(subjectRoot) !== subjectsRoot ||
    path.basename(subjectRoot) !== subject
  ) {
    return null;
  }
  const target = path.resolve(subjectRoot, rel);
  if (target === subjectRoot || !isWithin(subjectRoot, target)) return null;
  try {
    const realRoot = realPathOf(subjectRoot);
    if (!isWithinReal(realRoot, target)) return null;
    return fs.statSync(target).isFile() ? target : null;
  } catch {
    return null;
  }
}

export function contentTypeOf(file: string): string {
  const ext = path.extname(file).toLowerCase();
  switch (ext) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.svg':
      return 'image/svg+xml';
    case '.avif':
      return 'image/avif';
    default:
      return 'application/octet-stream';
  }
}
