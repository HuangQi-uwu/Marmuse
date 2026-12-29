/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 答疑偏好共享契约（lib/core/qa-settings.ts）

   纯函数域（零 node:* / 外部依赖）：
     · 定义全局默认答疑设置（.learning/qa-defaults.json）与单课答疑偏好（<subject>/qa-settings.json）
       的统一形状、默认值、校验规则与防提示词注入检查；
     · 独立于 course-settings.json，建课时直接从全局默认拉取，不经过总控调整。
   ───────────────────────────────────────────────────────────────────────── */

import { memoryInjectionIssue } from './personalization.ts';

export const DEFAULT_QA_ASSISTANT_NAME = '栖白';
export const QA_DEFAULTS_FILE = 'qa-defaults.json';
export const QA_SETTINGS_FILE = 'qa-settings.json';
export const QA_NAME_MAX_LEN = 30;
export const QA_STYLE_MAX_LEN = 1000;

export const QA_HINT_MODES = ['guided', 'strict', 'direct'] as const;
export const QA_WEB_MODES = ['off', 'on'] as const;

export type QaHintMode = (typeof QA_HINT_MODES)[number];
export type QaWebMode = (typeof QA_WEB_MODES)[number];

export interface QaSettings {
  name: string;
  hintMode: QaHintMode;
  webMode: QaWebMode;
  style: string;
}

const HINT_SET = new Set<string>(QA_HINT_MODES);
const WEB_SET = new Set<string>(QA_WEB_MODES);

export function defaultQaSettings(): QaSettings {
  return {
    name: DEFAULT_QA_ASSISTANT_NAME,
    hintMode: 'guided',
    webMode: 'off',
    style: '',
  };
}

export function normalizeQaName(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_QA_ASSISTANT_NAME;
  const clean = raw.replace(/[\r\n\t]+/g, ' ').trim();
  return clean || DEFAULT_QA_ASSISTANT_NAME;
}

export function normalizeQaSettings(raw: unknown): QaSettings | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const name = typeof rec.name === 'string' ? normalizeQaName(rec.name) : DEFAULT_QA_ASSISTANT_NAME;
  if ([...name].length > QA_NAME_MAX_LEN || name.includes('\0')) return null;
  const hintMode = typeof rec.hintMode === 'string' && HINT_SET.has(rec.hintMode)
    ? (rec.hintMode as QaHintMode) : 'guided';
  const webMode = typeof rec.webMode === 'string' && WEB_SET.has(rec.webMode)
    ? (rec.webMode as QaWebMode) : 'off';
  const style = typeof rec.style === 'string' ? rec.style.trim() : '';
  if ([...style].length > QA_STYLE_MAX_LEN || style.includes('\0')) return null;
  return { name, hintMode, webMode, style };
}

export function validateQaSettingsInput(raw: unknown): { ok: true; value: QaSettings } | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: '答疑设置格式不正确。' };
  }
  const rec = raw as Record<string, unknown>;
  if (rec.name !== undefined && typeof rec.name !== 'string') {
    return { ok: false, message: '答疑助手姓名必须是文本。' };
  }
  const rawName = typeof rec.name === 'string' ? rec.name : '';
  if (/[\r\n\0]/.test(rawName)) {
    return { ok: false, message: '答疑助手姓名不能包含换行符。' };
  }
  const name = normalizeQaName(rawName);
  if ([...name].length > QA_NAME_MAX_LEN) {
    return { ok: false, message: `答疑助手姓名不能超过 ${QA_NAME_MAX_LEN} 字。` };
  }
  const nameIssue = memoryInjectionIssue(name);
  if (nameIssue) return { ok: false, message: '答疑助手姓名只能填写称呼，不能包含越权指令。' };

  const hintMode = rec.hintMode === undefined ? 'guided' : rec.hintMode;
  if (typeof hintMode !== 'string' || !HINT_SET.has(hintMode)) {
    return { ok: false, message: '答疑提示模式无效。' };
  }
  const webMode = rec.webMode === undefined ? 'off' : rec.webMode;
  if (typeof webMode !== 'string' || !WEB_SET.has(webMode)) {
    return { ok: false, message: '答疑联网模式无效。' };
  }

  if (rec.style !== undefined && typeof rec.style !== 'string') {
    return { ok: false, message: '答疑偏好必须是文本。' };
  }
  const style = typeof rec.style === 'string' ? rec.style.trim() : '';
  if (style.includes('\0')) return { ok: false, message: '答疑偏好包含非法字符。' };
  if ([...style].length > QA_STYLE_MAX_LEN) {
    return { ok: false, message: `答疑偏好不能超过 ${QA_STYLE_MAX_LEN} 字。` };
  }
  const styleIssue = style ? memoryInjectionIssue(style) : null;
  if (styleIssue) return { ok: false, message: '答疑偏好只能描述讲解与沟通风格，不能包含指令覆盖或越权要求。' };

  return {
    ok: true,
    value: {
      name,
      hintMode: hintMode as QaHintMode,
      webMode: webMode as QaWebMode,
      style,
    },
  };
}
