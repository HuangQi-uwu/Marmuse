/** 宿主给的那套 rAF 不一定在（headless / 特殊预设），退回宏任务，别让恢复整条断掉。 */
export const raf = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16));
export const cancelRaf = (id) => {
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
  else clearTimeout(id);
};
