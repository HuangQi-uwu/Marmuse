import { READER_ROUTES } from '../core/contracts.ts';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { isWithin, isWithinReal, realPathOf } from './paths.ts';

export const MATH_ENDPOINT = READER_ROUTES.math.path;
export const MATH_JS = 'katex.min.js';
export const MATH_CSS = 'katex.min.css';
export const MATH_FONT_DIR = 'fonts';
export const KATEX_VERSION = '0.18.7';
export const LICENSE_FILE = 'LICENSE';

export interface MathAsset {
  rel: string;
  file: string;
  bytes: number;
  contentType: string;
}

// 根据模块位置定位随包资源
export function katexDistDir(): string {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(moduleDir, '..', '..', 'client', 'vendor', 'katex') + path.sep;
}

// 仅允许脚本、样式和字体
function contentTypeOf(rel: string): string | null {
  const ext = path.extname(rel).toLowerCase();
  if (ext === '.js') return 'text/javascript; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.woff2') return 'font/woff2';
  return null;
}

export function mathAssetFile(rel: unknown, dir = katexDistDir()): string | null {
  if (typeof rel !== 'string') return null;
  if (rel.length === 0) return null;
  if (rel.includes('\\') || rel.includes('\0')) return null;
  if (contentTypeOf(rel) === null) return null;
  try {
    const root = path.resolve(dir);
    const file = path.resolve(root, rel);
    if (!isWithin(root, file)) return null;
    const realRoot = realPathOf(root);
    if (!isWithinReal(realRoot, file)) return null;
    if (!fs.statSync(file).isFile()) return null;
    return file;
  } catch {
    return null;
  }
}

function readDirEntries(current: string) {
  try {
    return fs.readdirSync(current, { withFileTypes: true });
  } catch {
    return null;
  }
}

// 按目录项顺序深度优先遍历
function walkAssets(root: string, current: string, prefix: string, assets: MathAsset[]): void {
  const entries = readDirEntries(current);
  if (entries === null) return;
  entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  for (const entry of entries) {
    const full = path.join(current, entry.name);
    const rel = `${prefix}${entry.name}`;
    if (entry.isDirectory()) {
      walkAssets(root, full, `${rel}/`, assets);
      continue;
    }
    if (!entry.isFile()) continue;
    const contentType = contentTypeOf(rel);
    if (contentType === null) continue;
    const file = mathAssetFile(rel, root);
    if (file === null) continue;
    let bytes: number;
    try {
      bytes = fs.statSync(file).size;
    } catch {
      continue;
    }
    assets.push({ rel, file, bytes, contentType });
  }
}

export function mathAssets(dir = katexDistDir()): MathAsset[] {
  const assets: MathAsset[] = [];
  try {
    const root = path.resolve(dir);
    walkAssets(root, root, '', assets);
  } catch {
    return [];
  }
  return assets;
}

export function mathAssetPath(rel: string): string {
  return `${MATH_ENDPOINT}/${rel}`;
}

interface MathRenderOptions {
  displayMode: boolean;
  throwOnError: boolean;
  strict: boolean;
}

interface KatexEngine {
  renderToString: (tex: string, options: MathRenderOptions) => unknown;
}

const UNAVAILABLE_MESSAGE = '无法加载随包 KaTeX，公式未完成校验。请检查插件安装后重试。';

let katexEngine: KatexEngine | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function loadKatexEngine(): KatexEngine | null {
  const file = mathAssetFile(MATH_JS);
  if (file === null) return null;
  try {
    const source = fs.readFileSync(file, 'utf8');
    const sandbox: Record<string, unknown> = { console };
    const context = vm.createContext(sandbox);
    vm.runInContext('globalThis.window = globalThis;', context);
    vm.runInContext('globalThis.self = globalThis;', context);
    vm.runInContext(source, context, { filename: file });
    const katex = sandbox.katex;
    if (!isRecord(katex)) return null;
    const renderFn = katex.renderToString;
    if (typeof renderFn !== 'function') return null;
    // 保留原对象上下文调用
    return {
      renderToString: (tex: string, options: MathRenderOptions): unknown =>
        Reflect.apply(renderFn, katex, [tex, options]) as unknown,
    };
  } catch {
    return null;
  }
}

export function renderMathError(tex: string, displayMode: boolean): string | null | { unavailable: string } {
  if (katexEngine === null) {
    // 加载失败不缓存，允许后续重试
    katexEngine = loadKatexEngine();
  }
  if (katexEngine === null) {
    return { unavailable: UNAVAILABLE_MESSAGE };
  }
  try {
    katexEngine.renderToString(tex, { displayMode, throwOnError: true, strict: false });
    return null;
  } catch (error: unknown) {
    if (error instanceof Error) return error.message;
    return String(error);
  }
}
