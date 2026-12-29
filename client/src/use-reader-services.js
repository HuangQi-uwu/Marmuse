import { React } from './runtime.js';
import { readerHost } from './reader-host.js';

const noUpdates = () => () => {};
const fixed = () => 0;

// 切换宿主服务时只更新使用它的面板。旧运行时在下一次渲染时取最新状态。
export function useReaderServices() {
  const adapter = readerHost();
  const snapshot = adapter.serviceVersion || fixed;
  return React.useSyncExternalStore
    ? React.useSyncExternalStore(adapter.onServices || noUpdates, snapshot, snapshot)
    : snapshot();
}
