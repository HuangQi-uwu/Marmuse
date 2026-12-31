/** apply(ctx) 绑定会话、引用来源和输入等宿主服务。
 *  服务的生命周期与插件一致。面板渲染组件由宿主另行传入。 */
const listeners = new Set();
let serviceVersion = 0;
export function serviceSnapshot() { return serviceVersion; }
export function subscribeServices(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function setService(name, service) {
  if (hostServices[name] === service) return;
  hostServices[name] = service;
  serviceVersion++;
  for (const listener of listeners) listener();
}

export const hostServices = {
  uiConversation: null, modelDirectories: null, fileUpload: null, sessions: null, inputTriggers: null, conversation: null, layout: null, uiWorkspace: null,
};

/** 宿主没有发送前回调，引用必须提前写入当前会话的输入草稿。
 *  优先使用已绑定会话的上下文。缺少输入服务或上下文时返回 null。 */
export function dshInputFacade(held) {
  const conversation = hostServices.conversation;
  const sessions = hostServices.sessions;
  if (!conversation || !conversation.input || typeof conversation.input.for !== 'function') return null;
  let actx = null;
  try {
    if (held && held.reference && held.reference.binding) actx = held.reference.binding.ctx || null;
    if (!actx && held && held.id && sessions && typeof sessions.scope === 'function') actx = sessions.scope(held.id) || null;
  } catch (error) { actx = null; }
  if (!actx) return null;
  try { return conversation.input.for(actx); } catch (error) { return null; }
}
