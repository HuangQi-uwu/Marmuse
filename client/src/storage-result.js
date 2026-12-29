export const KB = 1024;
const MB = 1024 * 1024;
const GB = 1024 * MB;

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 B';
  if (n < KB) return Math.round(n) + ' B';
  if (n < MB) return (n / KB).toFixed(n < 100 * KB ? 1 : 0) + ' KB';
  if (n < GB) return (n / MB).toFixed(1) + ' MB';
  return (n / GB).toFixed(2) + ' GB';
}

export const initialTargets = Object.freeze({
  'completed-stages': true, revisions: true, 'unused-images': false, retired: true, sources: false,
});

export function cleanupReport({ removedCount, freedBytes, skippedBusy = [], failed = [] }) {
  const lines = [];
  if (removedCount) lines.push('已清理 ' + removedCount + ' 项，释放 ' + formatBytes(freedBytes) + '。');
  if (skippedBusy.length) lines.push('已跳过忙碌课程 ' + skippedBusy.join('、') + '。');
  if (failed.length) {
    lines.push('未完成 ' + failed.length + ' 项。' +
      failed.slice(0, 5).map(item => [item.subject, item.path, item.message].filter(Boolean).join(' · ')).join('，') +
      (failed.length > 5 ? ' 等。' : '。'));
  }
  return lines.join(' ') || '没有可清理的项目。';
}

export function courseDeletionMessage(res) {
  if (res.pendingRemoval) return '已将「' + res.name + '」移出书库。文件仍待清理，尚未计入释放空间。';
  return '已彻底删除「' + res.name + '」，释放 ' + formatBytes(res.freedBytes) + '。';
}
