import { React, h } from './runtime.js';

// 每个面板独立绑定宿主视图，左右栏同时存在时不能共用一个全局渲染句柄。
const ChatSurface = React.createContext?.(null);
export function withChatSurface(surface, child) {
  return ChatSurface ? h(ChatSurface.Provider, { value: surface }, child) : child;
}
export function useChatSurface() {
  return ChatSurface ? React.useContext(ChatSurface) : null;
}
