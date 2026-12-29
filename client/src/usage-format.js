

export function formatTokens(count) {
  const n = Math.max(0, Math.round(Number(count) || 0));
  if (n < 1000) return String(n);
  if (n < 10000) return n.toLocaleString();
  if (n < 1_000_000) return (n / 1000).toFixed(n < 100_000 ? 1 : 0) + 'K';
  return (n / 1_000_000).toFixed(2) + 'M';
}
