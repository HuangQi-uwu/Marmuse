const psmLastLessonPrefix = 'marmuse.lastLesson.v1.';
const psmReadingStorageKey = 'marmuse.reading.v1';
const psmReadingFields = ['sectionId', 'offset', 'scrollTop', 'progress'];
// 上次课节的内存记录，仅在当前页面生命周期内有效
const psmLastLessonMemory = new Map();

function psmLessonStorageKey(psmWorkspace, psmSlug) {
  return psmLastLessonPrefix + JSON.stringify([psmWorkspace, psmSlug]);
}

function psmHasOwn(psmTarget, psmKey) {
  return Object.prototype.hasOwnProperty.call(psmTarget, psmKey);
}

function psmIsRecord(psmValue) {
  return psmValue !== null && typeof psmValue === 'object' && !Array.isArray(psmValue);
}

export function lastReadLesson(workspace, slug, id) {
  if (!workspace || !slug) {
    return null;
  }
  const psmKey = psmLessonStorageKey(workspace, slug);
  if (id) {
    psmLastLessonMemory.set(psmKey, id);
    try {
      window.localStorage.setItem(psmKey, id);
    } catch {}
    return id;
  }
  if (psmLastLessonMemory.has(psmKey)) {
    return psmLastLessonMemory.get(psmKey);
  }
  try {
    const psmStored = window.localStorage.getItem(psmKey);
    if (psmStored === null || psmStored === undefined) {
      return null;
    }
    return psmStored;
  } catch {
    return null;
  }
}

export function readReadingPosition(nodeKey) {
  if (nodeKey === null || nodeKey === undefined || nodeKey === '') {
    return null;
  }
  try {
    const psmRaw = window.localStorage.getItem(psmReadingStorageKey);
    if (typeof psmRaw !== 'string') {
      return null;
    }
    const psmRoot = JSON.parse(psmRaw);
    if (!psmIsRecord(psmRoot) || !psmHasOwn(psmRoot, nodeKey)) {
      return null;
    }
    const psmEntry = psmRoot[nodeKey];
    return psmIsRecord(psmEntry) ? psmEntry : null;
  } catch {
    return null;
  }
}

export function writeReadingPosition(nodeKey, value) {
  if (nodeKey === null || nodeKey === undefined || nodeKey === '') {
    return;
  }
  if (value === null || typeof value !== 'object') {
    return;
  }
  const psmEntry = {};
  for (const psmField of psmReadingFields) {
    if (psmHasOwn(value, psmField)) {
      psmEntry[psmField] = value[psmField];
    }
  }
  let psmRoot = {};
  try {
    const psmRaw = window.localStorage.getItem(psmReadingStorageKey);
    if (typeof psmRaw === 'string') {
      try {
        const psmParsed = JSON.parse(psmRaw);
        if (psmIsRecord(psmParsed)) {
          psmRoot = psmParsed;
        }
      } catch {}
    }
  } catch {
    return;
  }
  try {
    Object.defineProperty(psmRoot, nodeKey, {
      value: psmEntry,
      writable: true,
      enumerable: true,
      configurable: true
    });
  } catch {
    return;
  }
  try {
    window.localStorage.setItem(psmReadingStorageKey, JSON.stringify(psmRoot));
  } catch {}
}

export function clearSubjectReadingMemory(workspace, slug) {
  if (!workspace || !slug) {
    return;
  }
  const psmKey = psmLessonStorageKey(workspace, slug);
  psmLastLessonMemory.delete(psmKey);
  try {
    window.localStorage.removeItem(psmKey);
  } catch {}
  let psmRoot;
  try {
    const psmRaw = window.localStorage.getItem(psmReadingStorageKey);
    if (typeof psmRaw !== 'string') {
      return;
    }
    psmRoot = JSON.parse(psmRaw);
  } catch {
    return;
  }
  if (!psmIsRecord(psmRoot)) {
    return;
  }
  const psmPrefix = workspace + '::' + slug + '::';
  const psmSlash = '/' + slug + '/';
  const psmBackslash = '\\' + slug + '\\';
  let psmChanged = false;
  for (const psmNodeKey of Object.keys(psmRoot)) {
    if (
      psmNodeKey.startsWith(psmPrefix) ||
      psmNodeKey.includes(psmSlash) ||
      psmNodeKey.includes(psmBackslash)
    ) {
      delete psmRoot[psmNodeKey];
      psmChanged = true;
    }
  }
  if (!psmChanged) {
    return;
  }
  try {
    window.localStorage.setItem(psmReadingStorageKey, JSON.stringify(psmRoot));
  } catch {}
}
