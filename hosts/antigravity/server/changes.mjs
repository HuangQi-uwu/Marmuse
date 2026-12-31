import { nodeObserver, startTreeWatch } from '../../../lib/watch/tree.ts';
import { isSubjectSlug } from '../../../lib/workspace/paths.ts';
import { workspaceConfig } from '../../../lib/workspace/configuration.ts';
import { resolveWorkspace } from '../../../lib/workspace/workspace.ts';

// 同一 MCP 服务的全页与侧栏共用目录句柄。等待通知不占书库任务锁。
export function libraryChanges() {
  let binding, version = 0, idle;
  const waiting = new Set();
  function changed() {
    version++;
    for (const end of waiting) end();
  }
  function close() {
    clearTimeout(idle);
    const old = binding;
    binding = undefined;
    changed();
    if (old) void old.ready.then(tree => tree?.close()).catch(() => {});
  }
  function renew() {
    clearTimeout(idle);
    idle = setTimeout(close, 45000);
    idle.unref();
  }
  async function bind(workspace) {
    if (binding && binding.workspace !== workspace) close();
    if (!binding) {
      const current = binding = { workspace };
      current.ready = startTreeWatch({
        workspace, backend: 'node-fs', observe: nodeObserver(),
        onChanged() { if (binding === current) changed(); },
        onProblem: message => console.warn('栖白文件监听：' + message),
      }).catch(error => { console.warn('文件监听启动失败：' + error.message); });
    }
    renew();
    return binding.ready;
  }
  async function next(url, signal) {
    const workspace = url.searchParams.get('workspace');
    const cursor = Number(url.searchParams.get('since'));
    if (!workspace || workspace !== resolveWorkspace() || !workspaceConfig().login?.owns(workspace)) {
      return { version, detached: true };
    }
    const tree = await bind(workspace);
    if (!tree) return { version, unavailable: true };
    const subject = url.searchParams.get('subject');
    tree.prioritize(isSubjectSlug(subject) ? subject : '');
    tree.setSubscribed(true);
    if (cursor === version && !signal?.aborted) {
      await new Promise(resolve => {
        function end() {
          clearTimeout(timer);
          waiting.delete(end);
          signal?.removeEventListener('abort', end);
          resolve();
        }
        const timer = setTimeout(end, 15000);
        timer.unref();
        waiting.add(end);
        signal?.addEventListener('abort', end, { once: true });
      });
    }
    return { version, detached: binding?.workspace !== workspace };
  }
  return {
    close, changed, next, bind, get version() { return version; },
    async withDirLock(dir, operation) {
      const tree = await binding?.ready;
      return tree ? tree.withPausedPrefix(dir, operation) : operation();
    },
  };
}
