import path from 'node:path';
import fs from 'node:fs';
import { parseGlossary } from '../core/glossary.ts';
import type { Mission, LearningRecord, Lab } from './library-types.ts';
import { pySplitLines, listNames, collectFileNames } from './library-files.ts';
import { pyRstrip } from '../core/text.ts';
import { pyStrip } from '../core/yaml.ts';
import { readTextIfPresent, isDirectory } from './read-files.ts';
import { cmpCodePoints } from '../core/format.ts';

export { parseGlossary };

const TITLE_KEY = '_title';
const DATE_PREFIX = '- 日期：';

export function parseMission(markdown: string): Mission {
  const buckets = new Map<string, string[]>();
  const ensure = (name: string): string[] => {
    let bucket = buckets.get(name);
    if (bucket === undefined) {
      bucket = [];
      buckets.set(name, bucket);
    }
    return bucket;
  };
  let current = '';
  for (const raw of pySplitLines(markdown)) {
    const line = pyRstrip(raw);
    if (line.startsWith('# ')) {
      ensure(TITLE_KEY).push(pyStrip(line.slice(2)));
      continue;
    }
    if (line.startsWith('## ')) {
      current = pyStrip(line.slice(3));
      ensure(current);
      continue;
    }
    const text = pyStrip(line);
    if (text === '' || current === '') {
      continue;
    }
    const content = text.startsWith('- ') ? pyStrip(text.slice(2)) : text;
    ensure(current).push(content);
  }
  const titleLines = buckets.get(TITLE_KEY);
  const title = titleLines === undefined || titleLines.length === 0 ? '' : titleLines[0] ?? '';
  const entries: [string, string[]][] = [];
  for (const [name, lines] of buckets) {
    if (name !== TITLE_KEY) {
      entries.push([name, lines]);
    }
  }
  return { title, sections: Object.fromEntries(entries) };
}

export function readRecords(recordsDir: string): LearningRecord[] {
  const records: LearningRecord[] = [];
  for (const file of listNames(recordsDir, { suffix: '.md' })) {
    const markdown = readTextIfPresent(path.join(recordsDir, file)) ?? '';
    let title = '';
    let date = '';
    let hasTitle = false;
    let hasDate = false;
    for (const line of pySplitLines(markdown)) {
      if (!hasTitle && line.startsWith('# ')) {
        title = pyStrip(line.slice(2));
        hasTitle = true;
      }
      if (!hasDate && line.startsWith(DATE_PREFIX)) {
        date = pyStrip(line.slice(DATE_PREFIX.length));
        hasDate = true;
      }
      if (hasTitle && hasDate) {
        break;
      }
    }
    if (!hasTitle) {
      const dot = file.lastIndexOf('.');
      title = dot >= 0 ? file.slice(0, dot) : file;
    }
    records.push({ file, title, date, markdown });
  }
  return records;
}

export function readLab(labDir: string, number: string): Lab | null {
  if (number === '' || !isDirectory(labDir)) {
    return null;
  }
  let names: string[] = [];
  try {
    names = fs.readdirSync(labDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => name.startsWith(`${number}-`) && name !== 'solutions');
  } catch {
    return null;
  }
  if (names.length === 0) {
    return null;
  }
  names.sort(cmpCodePoints);
  const dir = names[0];
  if (dir === undefined) {
    return null;
  }
  const files = [...collectFileNames(path.join(labDir, dir))].sort(cmpCodePoints);
  const readme = readTextIfPresent(path.join(labDir, 'README.md')) ?? '';
  return { dir, files, readme };
}
