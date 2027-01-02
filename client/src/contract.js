// 由 npm run sync:contract 生成。请修改 lib/core 中对应的规则或契约。
export const COURSE_BASE = "/api/marmuse/course/";
export const READER_ROUTES = {
  "library": {
    "path": "/api/marmuse/library",
    "methods": [
      "GET"
    ]
  },
  "workspace": {
    "path": "/api/marmuse/workspace",
    "methods": [
      "GET",
      "POST"
    ]
  },
  "interactive": {
    "path": "/api/marmuse/interactive",
    "methods": [
      "GET",
      "POST"
    ]
  },
  "asset": {
    "path": "/api/marmuse/asset",
    "methods": [
      "GET"
    ]
  },
  "reference": {
    "path": "/api/marmuse/reference",
    "methods": [
      "GET",
      "POST"
    ]
  },
  "glossary": {
    "path": "/api/marmuse/glossary",
    "methods": [
      "POST"
    ]
  },
  "attempts": {
    "path": "/api/marmuse/attempts",
    "methods": [
      "POST"
    ]
  },
  "annotations": {
    "path": "/api/marmuse/annotations",
    "methods": [
      "POST"
    ]
  },
  "progress": {
    "path": "/api/marmuse/progress",
    "methods": [
      "POST"
    ]
  },
  "qa": {
    "path": "/api/marmuse/qa/session",
    "methods": [
      "POST"
    ]
  },
  "qaAuthorize": {
    "path": "/api/marmuse/qa/authorize-subject",
    "methods": [
      "POST"
    ]
  },
  "repair": {
    "path": "/api/marmuse/repair/session",
    "methods": [
      "POST"
    ]
  },
  "qaSettings": {
    "path": "/api/marmuse/qa/settings",
    "methods": [
      "GET",
      "POST"
    ]
  },
  "events": {
    "path": "/plugins/marmuse/events",
    "methods": [
      "GET"
    ]
  },
  "math": {
    "path": "/api/marmuse/math",
    "methods": [
      "GET"
    ]
  },
  "status": {
    "path": "/api/marmuse/status",
    "methods": [
      "GET"
    ]
  },
  "profile": {
    "path": "/api/marmuse/personalization",
    "methods": [
      "GET",
      "POST"
    ]
  },
  "revision": {
    "path": "/api/marmuse/course/revision",
    "methods": [
      "GET",
      "POST"
    ]
  },
  "courseStatus": {
    "path": "/api/marmuse/course/status",
    "methods": [
      "GET"
    ]
  },
  "storage": {
    "path": "/api/marmuse/storage",
    "methods": [
      "GET",
      "POST"
    ]
  },
  "usage": {
    "path": "/api/marmuse/usage",
    "methods": [
      "GET",
      "POST"
    ]
  },
  "sessions": {
    "path": "/api/marmuse/sessions",
    "methods": [
      "GET",
      "POST"
    ]
  },
  "coursePackage": {
    "path": "/api/marmuse/course/package",
    "methods": [
      "GET",
      "POST"
    ]
  },
  "courseCover": {
    "path": "/api/marmuse/course/cover",
    "methods": [
      "POST"
    ]
  }
};
export const LIMITS = {
  "answerCodePoints": 8192,
  "revisionItems": 20,
  "revisionTextUnits": 4000
};
export const ASK_TITLE = {
  "prefix": "栖白答疑",
  "separator": " · "
};
export const RECORD_ERRORS = {
  "version": "version-conflict",
  "operation": "operation-id-conflict",
  "questions": "questions-invalid",
  "body": "body-invalid",
  "network": "network"
};
export const TIERS = [
  "未开始",
  "学习中",
  "已学完"
];
export const QUESTION_KINDS = [
  "客观题",
  "预测验证",
  "开放题"
];
export const FENCE_LANGS = [
  "",
  "cpp",
  "sh",
  "bash",
  "shell",
  "term",
  "html",
  "js",
  "javascript",
  "ts",
  "typescript",
  "json",
  "python",
  "py",
  "text",
  "plain",
  "markdown",
  "md",
  "http",
  "yaml",
  "yml",
  "toml",
  "sql",
  "ini",
  "diff",
  "mermaid",
  "powershell",
  "java"
];
export const BLOCK_PATTERNS = {
  "math": "^\\$\\$((?:(?!\\$\\$).)+)\\$\\$$",
  "directive": "^:::\\s*([a-zA-Z][a-zA-Z0-9_-]*)\\s*(.*)$",
  "heading": "^(#{1,6})\\s*(.*)$",
  "unordered": "^- (\\S.*)$",
  "ordered": "^\\d+\\. (\\S.*)$"
};

export function normalizeAskTitle(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

export function fenceMarker(line) {
  const stripped = String(line).trim();
  const FENCE = '```';
  if (!stripped.startsWith(FENCE)) return null;
  return stripped.slice(FENCE.length).trim();
}

export function splitPipeCells(row, codeEnd, formulaEnd) {
  let text = row.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells = [];
  let buf = '';
  for (let index = 0; index < text.length;) {
    const char = text[index];
    if (char === '\\' && index + 1 < text.length && text[index + 1] === '|') {
      buf += '|';
      index += 2;
      continue;
    }
    if (char === '\\' && index + 1 < text.length && text[index + 1] === '$') {
      buf += '\\$';
      index += 2;
      continue;
    }
    if (char === '`') {
      const close = codeEnd(text, index);
      if (close !== null) {
        buf += text.slice(index, close + 1);
        index = close + 1;
        continue;
      }
    }
    if (char === '$') {
      const close = formulaEnd(text, index);
      if (close !== null) {
        buf += text.slice(index, close + 1);
        index = close + 1;
        continue;
      }
    }
    if (char === '|') {
      cells.push(buf.trim());
      buf = '';
      index += 1;
      continue;
    }
    buf += char;
    index += 1;
  }
  cells.push(buf.trim());
  return cells;
}

const DIRECTIVE_RE = new RegExp(BLOCK_PATTERNS.directive);
const headerSpaces = /^[\t\n\v\f\r \x1c-\x1f\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\t\n\v\f\r \x1c-\x1f\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/g;
const pyStrip = text => text.replace(headerSpaces, '');
export function frontMatterEnd(lines) {
  if (!lines.length || pyStrip(lines[0]).replace(/^\ufeff/, '') !== '---') return 0;
  for (let i = 1; i < lines.length; i++) {
    if (pyStrip(lines[i]) === '---') return i;
  }
  return -1;
}
export function headerField(line) {
  const colon = line.indexOf(':');
  if (colon < 0) return null;
  return { key: pyStrip(line.slice(0, colon)), value: pyStrip(line.slice(colon + 1)) };
}
export function scanDirectiveBody(lines, start, end) {
  let nested = -1;
  let fenced = false;
  for (let i = start; i < end; i++) {
    const text = lines[i].trim();
    if (fenceMarker(text) !== null) fenced = !fenced;
    else if (!fenced && text === ':::') return { stop: i, nested };
    else if (!fenced && nested < 0 && DIRECTIVE_RE.test(text)) nested = i;
  }
  return { stop: end, nested };
}
