/** 业务日历按本地年月日，持久化时间戳仍按完整 ISO 时间写入。 */
export function localDate(now = new Date()): string {
  if (!Number.isFinite(now.getTime())) return '';
  return [now.getFullYear().toString().padStart(4, '0'), String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')].join('-');
}

export function localDateOf(value: string): string {
  if (!value || /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return localDate(new Date(value));
}

export function localToday(now = new Date()): { today: string; timeZone: string } {
  return { today: localDate(now), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' };
}
