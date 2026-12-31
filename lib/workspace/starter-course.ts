import fs from 'node:fs';
import path from 'node:path';
import { protocols, updateLibraryMetadata, checkLibraryProtocol } from './library-protocol.ts';

import { localDate } from './local-date.ts';
import { readKnownWorkspaces } from './workspace.ts';

export const STARTER_COURSE_SLUG = 'marmuse-quickstart';
const DEFAULT_LIBRARY_NAME = '栖白书库';

function dirEntries(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

/**
 * 仅在「首次初始化第一个全新空书库」时注入自带导览课（一次生效，删后不复活，新建后续书库不塞）。
 */
export function seedStarterCourseIfFirst({
  workspace,
  dshHome,
  packageRoot,
  isFirstLibrary,
}: {
  workspace: string;
  dshHome: string;
  packageRoot: string;
  isFirstLibrary: boolean;
}): boolean {
  if (!isFirstLibrary || !workspace || !packageRoot) return false;

  const templateDir = path.join(packageRoot, 'templates', 'starter-course');
  try {
    if (!fs.statSync(templateDir).isDirectory()) return false;
  } catch {
    return false;
  }

  try {
    const registryFile = path.join(dshHome, 'marmuse-libraries.json');
    if (readKnownWorkspaces(registryFile).length > 0) return false;
  } catch {
    return false;
  }

  const learningDir = path.join(workspace, '.learning');
  const subjectsDir = path.join(learningDir, 'subjects');
  const archiveDir = path.join(learningDir, 'archive');
  try {
    if (!fs.statSync(subjectsDir).isDirectory()) return false;
  } catch {
    return false;
  }
  if (dirEntries(subjectsDir).length > 0) return false;
  if (fs.existsSync(archiveDir) && dirEntries(archiveDir).length > 0) return false;

  const meta = checkLibraryProtocol(workspace);
  if (meta.starterSeeded === true) return false;

  const targetDir = path.join(subjectsDir, STARTER_COURSE_SLUG);
  if (fs.existsSync(targetDir)) return false;

  fs.cpSync(templateDir, targetDir, {
    recursive: true,
    filter: (src) => !['__pycache__', '.DS_Store'].includes(path.basename(src)),
  });

  const today = localDate();
  const nowIso = new Date().toISOString();
  const subjectFile = path.join(targetDir, 'subject.yaml');
  if (fs.existsSync(subjectFile)) {
    const raw = fs.readFileSync(subjectFile, 'utf8');
    fs.writeFileSync(subjectFile, raw.replace(/^created_at:\s*"[^"]*"/m, `created_at: "${today}"`), 'utf8');
  }
  const progressFile = path.join(targetDir, 'progress.yaml');
  if (fs.existsSync(progressFile)) {
    const raw = fs.readFileSync(progressFile, 'utf8');
    fs.writeFileSync(progressFile, raw.replace(/^updated_at:\s*"[^"]*"/m, `updated_at: "${nowIso}"`), 'utf8');
  }

  const name = typeof meta.name === 'string' && meta.name.trim() ? meta.name.trim() : DEFAULT_LIBRARY_NAME;
  const createdAt = typeof meta.createdAt === 'string' && meta.createdAt.trim() ? meta.createdAt : nowIso;
  updateLibraryMetadata(workspace, {
    ...protocols,
    name,
    createdAt,
    starterSeeded: true,
  });
  return true;
}
