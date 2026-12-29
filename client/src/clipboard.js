/** 把纯文本写入系统剪贴板（优先 navigator.clipboard，受限环境兜底 execCommand）。 */
export async function copyTextToClipboard(text, clipboardOverride) {
  const value = String(text == null ? '' : text);
  const clip = clipboardOverride || (typeof navigator !== 'undefined' ? navigator.clipboard : null);
  try {
    if (clip && typeof clip.writeText === 'function') {
      await clip.writeText(value);
      return true;
    }
  } catch {
    // 受限 webview / file:// 下退回 execCommand 兜底
  }
  try {
    if (typeof document === 'undefined' || !document.body) return false;
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', 'readonly');
    area.style.position = 'fixed';
    area.style.top = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    try {
      area.select();
      return typeof document.execCommand === 'function' && !!document.execCommand('copy');
    } finally {
      document.body.removeChild(area);
    }
  } catch {
    return false;
  }
}
