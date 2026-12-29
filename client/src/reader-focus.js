export function activeStudyMain() {
  const root = document.querySelector('.mm-root[data-marmuse-main]');
  if (!root || root.closest('[inert], [aria-hidden="true"]') || !root.getClientRects().length
      || getComputedStyle(root).visibility !== 'visible') return null;
  return root;
}
