import { h, updateSearch, useRef } from './runtime.js';

// 只提供原生输入控件，不镜像 value。草稿、防抖与失焦提交仍由各自的编辑器管理。
export function textField(props) {
  return h('textarea.mm-field', props);
}

// 输入立即回显，组词结束才触发搜索。部分宿主的合成事件不带 isComposing。
export function useSearchInput(setValue, commit) {
  const composing = useRef(false);
  function change(text, pending = false) {
    setValue(text);
    if (!pending) updateSearch(() => commit(text));
  }
  return {
    change,
    events: {
      onCompositionStart: () => { composing.current = true; },
      onChange: event => change(event.target.value, composing.current || event.nativeEvent?.isComposing),
      onCompositionEnd: event => {
        composing.current = false;
        change(event.target.value);
      },
    },
  };
}
