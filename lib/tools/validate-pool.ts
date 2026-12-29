import path from 'node:path';
import type { StudyProblem } from '../core/validate.ts';
import { blockingProblem, noteProblem, conclusion, TEXT, INTEGER, REPORT_KEYS, totals } from './validate-report.ts';
import { imageKindOfExtension, parseImageHeader, parseSizeCell } from '../core/image.ts';
import type { DomainAccess } from '../guard/access.ts';
import { joinPath, resolveGiven } from './paths.ts';
import type { AssetsView } from '../guard/vault.ts';
import type { StudyToolSpec } from './define.ts';

const INDEX_REL = 'assets/img/pool.md';
const COLUMNS = ['文件', '主题标签', '一句话说明', '来源 URL', '许可', '尺寸', '抓取日期'] as const;
const LINE_BREAK = /\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/;
const SEPARATOR_ROW = /^:?-{2,}:?$/;
const FILE_NAME_RULE = /^[0-9A-Za-z\u4e00-\u9fa5]+(?:-[0-9A-Za-z\u4e00-\u9fa5]+){3,}-[0-9]{2,}\.(?:png|jpg|jpeg|webp|gif)$/;
const DATE_RULE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const MAX_NAME_LENGTH = 60;
const MAX_BYTES = 512000;
const FILE_NAME_CHARS = '0-9A-Za-z\\u4e00-\\u9fa5';
const EMPTY_CHECKS = [
  { column: '来源 URL', message: '`来源 URL` 为空（这条图所在页面的地址，不是图片文件地址）' },
  { column: '许可', message: '`许可` 为空（页面没标注也要写「未标注」）' },
  { column: '抓取日期', message: '`抓取日期` 为空（抓取那天，要写成 `YYYY-MM-DD` 这样的日期）' },
] as const;

type PoolFile = AssetsView['files'][number];

interface IndexResult {
  rows: number;
  problems: StudyProblem[];
}

interface PoolReport {
  file: string;
  dir: string;
  indexFile: string;
  rows: number;
  summary: string;
  blocking: boolean;
  blockingCount: number;
  problems: StudyProblem[];
}

function splitCells(line: string): string[] {
  const cells = line.trim().split('|').map((cell) => cell.trim());
  if (cells.length > 0 && cells[0] === '') {
    cells.shift();
  }
  if (cells.length > 0 && cells[cells.length - 1] === '') {
    cells.pop();
  }
  return cells;
}

function cellAt(cells: string[], index: number): string {
  if (index < 0 || index >= cells.length) {
    return '';
  }
  return cells[index] ?? '';
}

function isSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((cell) => SEPARATOR_ROW.test(cell));
}

function findHeader(lines: string[]): { index: number; cells: string[] } | null {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (!line.includes('|')) {
      continue;
    }
    const cells = splitCells(line);
    if (cells.includes('文件')) {
      return { index, cells };
    }
  }
  return null;
}

function firstColumnIndexes(headerCells: string[]): Map<string, number> {
  const indexes = new Map<string, number>();
  for (let index = 0; index < headerCells.length; index += 1) {
    const name = headerCells[index] ?? '';
    if (!indexes.has(name)) {
      indexes.set(name, index);
    }
  }
  return indexes;
}

function isValidDate(text: string): boolean {
  if (!DATE_RULE.test(text) || Number(text.slice(0, 4)) < 100) {
    return false;
  }
  const date = new Date(`${text}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    return false;
  }
  return date.toISOString().slice(0, 10) === text;
}

function missingIndexResult(misplaced: boolean | undefined): IndexResult {
  const problems: StudyProblem[] = [
    blockingProblem('', 0, '索引不存在：assets/img/pool.md（索引是图片库的唯一检索入口）'),
  ];
  if (misplaced) {
    problems.push(
      blockingProblem('', 0, '索引写错了地方：找到 assets/img/pool/pool.md——它应是图片库目录的兄弟 assets/img/pool.md'),
    );
  }
  return { rows: 0, problems };
}

function checkName(problems: StudyProblem[], line: number, name: string): void {
  if (name.length > MAX_NAME_LENGTH) {
    problems.push(
      blockingProblem('', line, `文件名不合规：${name.length} 字符 > ${MAX_NAME_LENGTH} 字符（${name}）`),
    );
    return;
  }
  if (!FILE_NAME_RULE.test(name)) {
    problems.push(
      blockingProblem(
        '',
        line,
        `文件名不合规：要 \`<主题>-<子主题>-<要点>-<来源缩写>-<NN>.<ext>\`（只用 ${FILE_NAME_CHARS}、无空格）：${name}`,
      ),
    );
  }
}

function checkFile(
  problems: StudyProblem[],
  line: number,
  name: string,
  file: PoolFile,
  sizeText: string | undefined,
): void {
  if (file.bytes > MAX_BYTES) {
    problems.push(
      blockingProblem(
        '',
        line,
        `超体积：${name} ${file.bytes} B > ${MAX_BYTES} B（500 KB 上限；不缩放、超了就放弃）`,
      ),
    );
  }

  const extension = imageKindOfExtension(name);
  const header = parseImageHeader(file.head);
  if (header === null) {
    problems.push(
      noteProblem(
        '',
        line,
        `文件头认不出：${name} 不是完整的 PNG／JPEG／GIF／WebP（下载了一半，或存成了 HTML 错误页？）`,
      ),
    );
    return;
  }

  if (extension !== null && header.kind !== extension) {
    problems.push(
      noteProblem(
        '',
        line,
        `文件头与扩展名不符：${name} 是 .${extension}，文件头是 ${header.kind}（多半是下载失败时把错误页按扩展名存了下来）`,
      ),
    );
    return;
  }

  if (sizeText === undefined) {
    return;
  }

  const size = parseSizeCell(sizeText);
  if (size === null) {
    problems.push(
      noteProblem(
        '',
        line,
        `\`尺寸\` 认不出：写成 \`宽×高\`（按文件头复算就是 ${header.width}×${header.height}）`,
      ),
    );
    return;
  }

  if (size.width !== header.width || size.height !== header.height) {
    problems.push(
      noteProblem(
        '',
        line,
        `尺寸与文件头不符：索引写 ${size.width}×${size.height}，文件头是 ${header.width}×${header.height}（索引以文件头为准，页面标注可能被缩放过）`,
      ),
    );
  }
}

function inspectIndex(indexText: string, fileList: readonly PoolFile[]): IndexResult {
  const lines = indexText.split(LINE_BREAK);
  const header = findHeader(lines);
  if (header === null) {
    return {
      rows: 0,
      problems: [
        blockingProblem(
          '',
          0,
          '索引里没有表头行（逐字应为 | 文件 | 主题标签 | 一句话说明 | 来源 URL | 许可 | 尺寸 | 抓取日期 |）',
        ),
      ],
    };
  }

  const problems: StudyProblem[] = [];
  const indexes = firstColumnIndexes(header.cells);
  const headerLine = header.index + 1;
  const missing = COLUMNS.filter((column) => !indexes.has(column));
  if (missing.length > 0) {
    problems.push(blockingProblem('', headerLine, `索引缺列：${missing.join('、')}`));
  } else if (header.cells.join('|') !== COLUMNS.join('|')) {
    problems.push(
      blockingProblem(
        '',
        headerLine,
        `表头与固定表头不一致（逐字应为 | 文件 | 主题标签 | 一句话说明 | 来源 URL | 许可 | 尺寸 | 抓取日期 |）：| ${header.cells.join(' | ')} |`,
      ),
    );
  }

  const byName = new Map<string, PoolFile>();
  for (const file of fileList) {
    byName.set(file.name, file);
  }

  const fileIndex = indexes.get('文件') ?? -1;
  const dateIndex = indexes.get('抓取日期');
  const sizeIndex = indexes.get('尺寸');
  let rows = 0;

  for (let lineIndex = header.index + 1; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex] ?? '';
    if (line.trimStart().startsWith('#')) {
      break;
    }
    if (!line.includes('|')) {
      continue;
    }

    const cells = splitCells(line);
    if (isSeparatorRow(cells)) {
      continue;
    }

    rows += 1;
    const lineNumber = lineIndex + 1;
    if (cells.length !== header.cells.length) {
      problems.push(
        blockingProblem(
          '',
          lineNumber,
          `数据行列数不对：应为 ${header.cells.length} 列，实际 ${cells.length} 列`,
        ),
      );
    }

    const name = cellAt(cells, fileIndex);
    if (name === '') {
      problems.push(blockingProblem('', lineNumber, '`文件` 是空的（每行要写图片库里的文件名）'));
      continue;
    }

    const file = byName.get(name);
    if (file === undefined) {
      problems.push(blockingProblem('', lineNumber, `文件缺失：图片库里没有 assets/img/pool/${name}`));
    }

    checkName(problems, lineNumber, name);

    for (const check of EMPTY_CHECKS) {
      const columnIndex = indexes.get(check.column);
      if (columnIndex !== undefined && cellAt(cells, columnIndex) === '') {
        problems.push(blockingProblem('', lineNumber, check.message));
      }
    }

    const dateText = dateIndex === undefined ? '' : cellAt(cells, dateIndex);
    if (dateText !== '' && !isValidDate(dateText)) {
      problems.push(blockingProblem('', lineNumber, '`抓取日期` 要写成有效的 YYYY-MM-DD 日期'));
    }

    if (file === undefined) {
      continue;
    }

    const sizeText = sizeIndex === undefined ? undefined : cellAt(cells, sizeIndex);
    checkFile(problems, lineNumber, name, file, sizeText);
  }

  return { rows, problems };
}

function checkSubjectPool(access: DomainAccess, subjectDir: string): PoolReport {
  const indexFile = joinPath(subjectDir, INDEX_REL);
  const view = access.read<AssetsView>('assets', subjectDir);
  const indexText = view.index.text ?? '';
  const checked = view.index.present
    ? inspectIndex(indexText, view.files)
    : missingIndexResult(view.misplacedIndex);
  const located: StudyProblem[] = checked.problems.map((problem) => ({
    ...problem,
    file: indexFile,
  }));
  const report: PoolReport = {
    file: indexFile,
    dir: subjectDir,
    indexFile,
    rows: checked.rows,
    ...conclusion(located),
    problems: located,
  };
  return report;
}

export function validatePoolTool(): StudyToolSpec {
  return {
    name: 'marmuse_validate_pool',
    description: '校验科目图片库：pool.md 索引与图片目录逐行对账，并按文件头复算格式与尺寸，逐条回报行号与是否阻断。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['paths'],
      properties: {
        paths: {
          type: 'array',
          items: TEXT,
          description: '科目目录或它的 assets/img/pool.md。',
        },
      },
    },
    reads: ['workspace', 'assets'],
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['reports', 'blocking', 'blockingCount', 'summary'],
        properties: {
          reports: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['file', 'dir', 'rows', 'summary', 'blocking', 'blockingCount', 'problems'],
              properties: { dir: TEXT, indexFile: TEXT, rows: INTEGER, ...REPORT_KEYS },
            },
          },
          blocking: { type: 'boolean' },
          blockingCount: INTEGER,
          summary: TEXT,
        },
      },
      render: (_args, value: any) => [{
        type: 'text',
        text: [
          value.summary,
          ...value.reports.flatMap((report: any) => report.problems
            .map((problem: any) => `${problem.file}:${problem.line} ${problem.message}`)),
        ].join('\n'),
      }],
    },
    execute: async (args: { paths: string[] }, run) => {
      const reports: Record<string, unknown>[] = [];
      for (const target of args.paths) {
        const facts = resolveGiven(run.access, target);
        const dir = facts.path.endsWith(path.sep + path.normalize(INDEX_REL))
          ? path.resolve(facts.path, '../../..') : facts.path;
        const report = checkSubjectPool(run.access, dir);
        reports.push({ ...report, file: report.indexFile as string });
      }
      return { reports, ...totals(reports as { blockingCount: number }[]) };
    },
  };
}
