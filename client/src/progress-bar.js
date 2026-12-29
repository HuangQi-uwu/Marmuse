import { h } from './runtime.js';
import { PROGRESS_TIERS } from './progress-api.js';

export function ProgressStatusBar({ tier, busy, error, onPick }) {
  return h('section.mm-progress-bar', { 'data-proto': 'lesson-progress-bar' },
    h('span.mm-progress-bar__label', null, '本课状态'),
    h('div.mm-tier-switch', { role: 'group', 'aria-label': '调整本课学习状态', 'data-proto': 'progress-switch' },
      PROGRESS_TIERS.map((item) => h('button', {
        key: item,
        type: 'button',
        className: 'mm-tier-btn mm-tier-btn--' + item,
        'data-proto': 'progress-tier',
        'data-tier': item,
        'data-active': item === tier ? '1' : '0',
        'aria-pressed': item === tier ? 'true' : 'false',
        disabled: !!busy,
        onClick: () => { if (item !== tier && onPick) onPick(item); },
      }, h('i.mm-dot.mm-dot--' + item), item))),
    busy ? h('span.mm-meta', null, '正在保存…')
      : error ? h('span.mm-progress-bar__err', null, '学习状态未保存：' + error) : null);
}
