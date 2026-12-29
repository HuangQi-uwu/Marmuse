// 兼容原生事件、React 合成事件和仍用 229 标记组词的输入法。
export function composingKey(event) {
  const key = event.nativeEvent || event;
  return key.isComposing || key.keyCode === 229 || key.key === 'Process';
}

// 主页面、右栏副本和临时交互共享同一个窗口入口。最后一个订阅退出即解绑。
function keyboardChannel(type) {
  const handlers = new Set();
  const dispatch = event => {
    // 松键仍须结束滚动或隐藏提示，组词中的按键不执行任何快捷键。
    if (type === 'keydown' && (composingKey(event) || event.defaultPrevented)) return;
    for (const handle of handlers) {
      handle(event);
      if (type === 'keydown' && event.defaultPrevented) break;
    }
  };
  return handle => {
    if (!handlers.size) window.addEventListener(type, dispatch, true);
    handlers.add(handle);
    return () => {
      if (handlers.delete(handle) && !handlers.size) window.removeEventListener(type, dispatch, true);
    };
  };
}

export const onReaderKeyDown = keyboardChannel('keydown');
export const onReaderKeyUp = keyboardChannel('keyup');
