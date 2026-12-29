// 颜色与高亮类名
export const ANNOTATION_COLORS = ['yellow', 'green', 'blue', 'pink', 'underline'];

export const DEFAULT_ANNOTATION_COLOR = 'yellow';

export const ANNOTATION_COLOR_LABELS = {
  yellow: '暖黄',
  green: '薄荷绿',
  blue: '晴空蓝',
  pink: '珊瑚粉',
  underline: '仅下划线',
};

const HIGHLIGHT_NAME = 'marmuse-annotations';
const HIGHLIGHT_ACTIVE_NAME = 'marmuse-annotation-active';

export function normalizeAnnotationColor(color) {
  return ANNOTATION_COLORS.includes(color) ? color : DEFAULT_ANNOTATION_COLOR;
}

export function highlightNameFor(color) {
  const normalized = normalizeAnnotationColor(color);
  if (normalized === 'yellow') {
    return HIGHLIGHT_NAME;
  }
  return HIGHLIGHT_NAME + '-' + normalized;
}

export function highlightActiveNameFor(color) {
  const normalized = normalizeAnnotationColor(color);
  if (normalized === 'yellow') {
    return HIGHLIGHT_ACTIVE_NAME;
  }
  return HIGHLIGHT_ACTIVE_NAME + '-' + normalized;
}

// 标注状态文案
export const ANNOTATION_STATE_TEXT = {
  resolved: '原文已对上',
  stale: '这条标注的原文已变',
  ambiguous: '同样的原文出现多处，无法唯一重贴',
  missing: '正文里已经找不到这条标注的原文',
};

// 空标注结构
export function emptyAnnotations() {
  return {
    items: [],
    version: '',
    present: false,
    pending: 0,
    note: '',
  };
}

export const EMPTY_ANNOTATIONS = Object.freeze(emptyAnnotations());

// 载荷读取
export function annotationsFromPayload(node) {
  const raw = node === null || node === undefined ? undefined : node.annotations;
  if (!annotationsDataIsRecord(raw)) {
    return {
      present: false,
      version: '',
      items: [],
    };
  }
  const present = !!raw.present;
  const version = typeof raw.version === 'string' ? raw.version : '';
  const items = Array.isArray(raw.items) ? annotationsDataNormalizeItems(raw.items) : [];
  return {
    present,
    version,
    items,
  };
}

export function annotationsFromReceipt(_nodeId, body) {
  const source = body === null || body === undefined ? undefined : body;
  const annotations = source === undefined ? undefined : source.annotations;
  const present = annotationsDataIsRecord(annotations);
  const items = present && Array.isArray(annotations.items)
    ? annotationsDataNormalizeItems(annotations.items)
    : [];
  const version = source !== undefined && typeof source.version === 'string'
    ? source.version
    : '';
  return {
    present,
    items,
    version,
  };
}

// 私有归一化工具
function annotationsDataIsRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function annotationsDataNormalizeItems(items) {
  const result = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = normalizeAnnotationItem(items[index]);
    if (item !== null) {
      result.push(item);
    }
  }
  return result;
}

function normalizeAnnotationItem(value) {
  if (!annotationsDataIsRecord(value)) {
    return null;
  }
  const id = typeof value.id === 'string' ? value.id.trim() : '';
  if (id === '') {
    return null;
  }
  const anchor = value.anchor;
  if (!annotationsDataIsRecord(anchor)) {
    return null;
  }
  const blockHash = anchor.blockHash;
  if (typeof blockHash !== 'string' || blockHash.length !== 8 || !/^[0-9a-f]{8}$/.test(blockHash)) {
    return null;
  }
  const exact = anchor.exact;
  if (typeof exact !== 'string' || exact.length === 0) {
    return null;
  }
  const hintOffset = Number(anchor.hintOffset);
  if (!Number.isInteger(hintOffset) || hintOffset < 0) {
    return null;
  }
  const note = typeof value.note === 'string' ? value.note : '';
  const color = normalizeAnnotationColor(value.color);
  const updatedAt = typeof value.updatedAt === 'string' ? value.updatedAt : '';
  const section = typeof anchor.section === 'string' ? anchor.section : '';
  const prefix = typeof anchor.prefix === 'string' ? anchor.prefix : '';
  const suffix = typeof anchor.suffix === 'string' ? anchor.suffix : '';
  return {
    id,
    note,
    color,
    updatedAt,
    anchor: {
      section,
      blockHash,
      hintOffset,
      exact,
      prefix,
      suffix,
    },
  };
}
