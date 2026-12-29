import { h, useEffect, useState } from './runtime.js';
import { storageRequest } from './storage-api.js';
import { formatBytes } from './storage-result.js';
import { iconButton, uiButton } from './ui-controls.js';
import { icon } from './icons.js';
import { clearSubjectReadingMemory } from './position-storage.js';
import { forgetAskSessionsForCourse } from './ask-session.js';

function saveSummary(stats) {
  return stats ? [stats.courses.length + ' 门课程', '已学完 ' + stats.done + ' 课时',
    stats.answers + ' 道已答题', stats.notes + ' 条批注'].join(' · ') : '无法读取当前数据';
}

export function SavesPanel({ workspace, pending, onRestored, writing, setWriting }) {
  const [data, setData] = useState(null);
  const [choice, choose] = useState(null);
  const [name, rename] = useState('');
  const [checked, check] = useState(false);
  const [error, fail] = useState('');
  const [notice, notify] = useState('');
  const [revision, reload] = useState(0);
  const refresh = () => { choose(null); setData(null); fail(''); reload(n => n + 1); };
  useEffect(() => {
    const ctrl = new AbortController();
    storageRequest('saves=1&workspace=' + encodeURIComponent(workspace), null, ctrl.signal)
      .then(value => { if (!ctrl.signal.aborted) setData(value); })
      .catch(e => { if (!ctrl.signal.aborted) fail(e.message); });
    return () => ctrl.abort();
  }, [workspace, revision]);
  const retry = iconButton('refresh', { variant: 'ghost', className: 'mm-refresh-btn', title: '刷新', disabled: writing, onClick: refresh });
  const alert = text => h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, text);
  if (!data) return error ? h('div', null, alert(error), retry) : h('p.mm-settings__hint', { role: 'status' }, '正在校验书库与存档…');
  const { current, slots } = data;
  const busy = pending || current.busy;
  const latest = slots.filter(s => s.stats).sort((a, b) => b.time.localeCompare(a.time))[0];
  const select = (slot, restore) => {
    choose({ slot, restore }); check(false); rename(slot.name); notify(''); fail('');
  };
  const slot = choice?.slot;
  const restore = choice?.restore;
  const occupied = slot && slot.token !== 'empty';
  const label = restore ? '确认回档' : occupied ? '确认覆盖' : '保存存档';
  const timestamp = item => item.time ? new Date(item.time).toLocaleString('zh-CN', { hour12: false }) : '';
  const submit = async () => {
    setWriting(true); fail('');
    try {
      const result = await storageRequest('', {
        workspace: data.workspace, action: restore ? 'saves-restore' : 'saves-save',
        index: slot.index, name, token: slot.token, current: current.digest, confirm: checked,
      });
      if (restore) {
        for (const course of [...(current.stats?.courses || []), ...slot.stats.courses]) {
          clearSubjectReadingMemory(data.workspace, course.slug);
          forgetAskSessionsForCourse(data.workspace, course.slug);
        }
        onRestored(data.workspace, '已回档至 ' + timestamp(slot) + '。' + result.warning);
      } else {
        notify('已保存至存档位 ' + slot.index + '。' + result.warning);
        refresh();
      }
    } catch (e) { fail(e.message); }
    finally { setWriting(false); }
  };
  function confirmation() {
    const targetPaths = new Set(slot.resources);
    const lost = restore ? [
      ...(current.stats?.courses || []).filter(c => !slot.stats.courses.some(t => t.slug === c.slug)).map(c => c.name),
      ...current.resources.filter(file => !targetPaths.has(file)),
    ] : [];
    return h('section.mm-settings__card.mm-save-confirm', null,
      h('strong', null, '存档位 ' + slot.index + (occupied ? ' · ' + (slot.name || '未知存档') + ' · ' + timestamp(slot) : '')),
      restore ? h('div', null,
        h('p', null, '当前　', saveSummary(current.stats)),
        h('p', null, '回档后　', saveSummary(slot.stats)),
        lost.length ? h('details', null, h('summary', null, '仅当前书库有的课程和资料（' + lost.length + '）'),
          lost.map((text, i) => h('div', { key: i }, text))) : null,
        h('p.mm-settings__hint', null, '整个书库将被替换，包括归档课程、资料、学习进度和个人档案。即使数量相同，内容也可能不同。'))
        : h('input', { value: name, maxLength: 40, disabled: writing, placeholder: '存档名称（可选）',
          'aria-label': '存档名称', onChange: e => rename(e.target.value) }),
      occupied ? h('label', null, h('input', { type: 'checkbox', checked, disabled: writing, onChange: e => check(e.target.checked) }),
        restore ? ' 我确认替换当前书库，回档后无法撤销。' : ' 我确认覆盖此位置的原存档。') : null,
      h('div.mm-save-actions', null,
        uiButton({ autoFocus: true, disabled: writing, onClick: () => { choose(null); fail(''); } }, '取消'),
        uiButton({ variant: 'primary', disabled: busy || writing || (occupied && !checked), onClick: submit },
          writing ? '正在写入…' : label)));
  }
  return h('div.mm-saves', null,
    h('section.mm-lib-hero', null,
      h('div.mm-lib-hero__top', null, h('div.mm-lib-emblem', null, icon('saves', 20)),
        h('div.mm-lib-hero__main', null,
          h('div.mm-lib-hero__kicker', null, '当前书库 · 手动存档'),
          h('h2.mm-lib-hero__name', null, current.stats?.name || '书库恢复'),
          h('div.mm-lib-hero__meta', null, saveSummary(current.stats))), retry),
      h('div.mm-lib-hero__pathbar', null, h('span.mm-lib-hero__path', { title: data.workspace }, data.workspace))),
    current.error ? alert('当前书库无法正常读取，已暂停保存。' + current.error
      + (latest ? ' 可选择下方已校验的存档。' : ' 没有可用存档，请尝试问题修复或外部备份。')) : null,
    busy ? alert('有学习记录待保存或课程正在写入、等待发布，请完成后刷新。') : null,
    error ? alert(error) : null,
    notice ? h('p.mm-profile-banner.mm-profile-banner--ok', { role: 'status' }, notice) : null,
    slot ? confirmation() : h('section.mm-storage-card', null, slots.map(item => {
      const used = item.token !== 'empty';
      return h('div.mm-lib-row', { key: item.index },
        h('div.mm-lib-row__left', null, h('div.mm-lib-emblem', null, '0' + item.index),
          h('div.mm-lib-row__info', null,
            h('div.mm-lib-row__titleline', null, h('span.mm-lib-row__name', null, item.name || (used ? '异常存档' : '空存档位')),
              item === latest ? h('span.mm-memory-pill', null, '最近可用') : null),
            h('div.mm-settings__hint', null, used ? timestamp(item) : '尚未保存'),
            item.stats ? h('div.mm-settings__hint', null, item.stats.courses.length + ' 门课程 · ' + formatBytes(item.bytes)) : null,
            item.error ? alert(item.error) : null)),
        h('div.mm-lib-row__ops', null,
          item.stats ? uiButton({ variant: 'primary', disabled: busy, onClick: () => select(item, true) }, '回档') : null,
          !item.locked ? uiButton({ disabled: busy || !current.stats, onClick: () => select(item, false) }, used ? '覆盖' : '保存至此') : null));
    })),
    h('p.mm-settings__hint', null, '每个书库有三个独立位置，只在手动保存时更新。存档包含个人资料，保存在本机书库目录中。'));
}
