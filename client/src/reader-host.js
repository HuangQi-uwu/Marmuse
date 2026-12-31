// 每个阅读器构建实例一个宿主。只强制要求数据传输，其他功能按可用性开启。
let activeReaderHost;
export function installReaderHost(adapter) {
  if (typeof adapter?.request !== 'function') throw new TypeError('阅读器需要数据请求接口');
  const previous = activeReaderHost;
  activeReaderHost = adapter;
  return () => { if (activeReaderHost === adapter) activeReaderHost = previous; };
}
export function readerHost() {
  if (!activeReaderHost) throw new Error('阅读器尚未绑定宿主');
  return activeReaderHost;
}

// 只有明确关闭教学服务的宿主隐藏制作入口，已有课件和课程包仍可使用。
export function teachingAvailable() { return activeReaderHost?.capabilities?.teaching !== false; }

export function teachingService() { return activeReaderHost?.capabilities?.teachingService ?? 'Agent'; }

// 沙箱视图没有 HTTP 资源地址，按需由宿主组件读取图片。
export function readerImage(src) {
  return src?.startsWith('/') && activeReaderHost?.Image || 'img';
}
// 可选宿主调用可能同步抛出或异步拒绝，不影响面板本身。
export async function optionalHostCall(call) {
  try { await call(); } catch { /* 提示、列表刷新、释放均为尽力执行 */ }
}

// 默认保留原安装使用的键；共用浏览器存储的宿主各自声明稳定的命名空间。
export function hostStorageKey(base) {
  const scope = readerHost().storageNamespace;
  return scope ? base + ':' + scope : base;
}
