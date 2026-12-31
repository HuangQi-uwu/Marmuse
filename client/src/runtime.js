/* 宿主模块加载器提供的 React 运行时（由 .build/dsh/client.js 的 factory(require) 注入）。 */
export const React = require('react');

/**
 * hyperscript：`h('div.card', props, ...kids)`。
 * 将 `tag.class1.class2` 拆为标签与合并后的 className，组件函数与 Symbol 原样透传。
 */
export function h(sel, props, ...kids) {
  if (typeof sel !== 'string') return React.createElement(sel, props, ...kids);
  const parts = String(sel).split('.');
  const tag = parts[0] || 'div';
  const classes = parts.slice(1);
  if (!classes.length) return React.createElement(tag, props, ...kids);
  const merged = Object.assign({}, props);
  merged.className = [classes.join(' '), props && props.className].filter(Boolean).join(' ');
  return React.createElement(tag, merged, ...kids);
}

export const { useState, useEffect, useMemo, useRef, useCallback } = React;

/** 兼容真 React 与测试夹具 mini-react（无 React.memo 时退化为透传）。 */
export const memo = (component, compare) => (typeof React.memo === 'function' ? React.memo(component, compare) : component);

// 先回显输入，搜索结果允许被后续按键打断。旧宿主保持同步行为。
export const updateSearch = React.startTransition || (run => run());
