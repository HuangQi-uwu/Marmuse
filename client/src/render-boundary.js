import { noticeBox } from './ui-feedback.js';
import { React, h } from './runtime.js';

export class RenderBoundary extends React.Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    this.failure = error;
  }

  retry = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return boundaryNote(error, {
      ...this.props,
      proto: (this.props.proto || 'ui') + '-crash',
      onRetry: this.retry,
    });
  }
}

function boundaryNote(error, options) {
  const { title, detail, where, proto, onRetry } = options || {};
  const children = [
    h('b', null, title || '这一块没渲染出来'),
    h('span', null, detail || '这一块的数据或排版出了问题，同一屏的其它部分不受影响。'),
  ];

  // 仅在定位信息为真时插入，保持兜底子节点顺序固定
  if (where) children.push(h('span', { className: 'mm-meta' }, where));

  children.push(
    h('span', { className: 'mm-boundary__why' }, (error && error.message) || String(error)),
    onRetry ? h('button', {
      className: 'mm-boundary__retry',
      type: 'button',
      'data-proto': (proto || 'ui') + '-retry',
      onClick: onRetry,
    }, '重试') : null,
  );

  return noticeBox('warn', {
    className: 'mm-boundary',
    'data-proto': proto || 'ui-crash',
    'data-boundary': 'render',
    role: 'status',
  }, ...children);
}
