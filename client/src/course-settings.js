import { textField } from './ui-fields.js';
import { useModalDialog } from './ui-dialog.js';
import { uiButton, segmentedControl } from './ui-controls.js';
import { courseJobs, postCourse } from './course-generation.js';
import { CourseQaSettings } from './qa-settings-ui.js';
import { h, useState } from './runtime.js';

const settingLabels = { goal: '学习目标', why: '学习动机', success: '完成标准',
  constraints: '基础与限制', exclude: '暂不学习的内容', style: '讲解偏好' };

export function SettingEditor({ label, text: initialText, onApply, onCancel, maxLength = 2000 }) {
  const [text, setText] = useState(initialText);
  const dialog = useModalDialog(true, 'textarea');
  return h('dialog.mm-editor', { ref: dialog, 'aria-label': '编辑' + label,
    onCancel: event => { event.preventDefault(); onCancel(); } },
    h('h2.mm-block__title', null, label),
    textField({ value: text, maxLength, 'aria-label': label,
      onChange: event => setText(event.target.value) }),
    h('div.mm-btnrow', null, h('span.mm-meta', null, text.length + ' / ' + maxLength),
      h('span.mm-spacer'),
      uiButton({ onClick: onCancel }, '取消'),
      uiButton({ variant: 'primary', onClick: () => onApply(text) }, '应用到草稿')));
}

const courseChoices = {
  pace: ['讲解节奏', { 自动: '根据课程目标和基础调整', 循序渐进: '拆小步骤，多讲过渡和例子', 适中: '讲清关键步骤，穿插例子', 紧凑: '精简铺垫，直接展开重点' }],
  difficulty: ['练习难度', { 自动: '根据本课目标选题', 基础: '辨析概念，练习单步操作', 标准: '独立应用所学方法', 挑战: '迁移到新情境，辨析适用边界' }],
  amount: ['每课题量', { 自动: '按内容安排，实操课可减量', 精简: '每课约 2–3 题', 常规: '每课约 4–6 题', 加强: '每课约 7–9 题' }],
  mix: ['题型倾向', { 自动: '按知识点选择合适的题型', 偏选择: '单选与简答约 3∶1', 均衡: '单选与简答约 1∶1', 偏简答: '单选与简答约 1∶3' }],
  summaryDiagram: ['课末总结图', { 关闭: '不在课末额外画总结图，仅在正文需要处配图', 开启: '每课末尾用一张结构图串起本课核心脉络' }],
};

export function CourseSettings({ subject, workspace = '', onRefresh, onNotice }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [editor, setEditor] = useState(null);
  const resumeFirst = courseJobs(subject).some(g => g.partial);
  const active = courseJobs(subject).some(g => g.active) || resumeFirst;
  const base = draft || subject.settings;
  function edit(snapshot, key, value) {
    setNotice('');
    setDraft({ ...snapshot, values: { ...snapshot.values, [key]: value } });
    setEditor(null);
  }
  const stale = base.version !== subject.settings.version;
  async function save() {
    if (active || saving || !draft || stale) return;
    setSaving(true);
    try {
      const result = await postCourse('settings', subject, { values: draft.values });
      setDraft(null);
      setNotice(result.notified ? '已保存，变更已发给学习总控。' : '已保存，学习总控下次读取科目时会收到更新。');
      onRefresh();
    } catch (error) {
      setNotice(error.message);
      onRefresh();
    } finally {
      setSaving(false);
    }
  }
  return h('div', null,
    h('section.mm-block', null,
      h('h2.mm-block__title', null, '课程预设'),
      h('p.mm-block__hint', null, resumeFirst ? '请先完成中断的发布，再确认更新。'
        : active ? '制作期间可以编辑草稿，完成后再确认更新。' : '这里是本课生效的教学规格，课件制作、出题与答疑均以此为准。'),
      h('div.mm-preferences', null, Object.entries(courseChoices).map(([key, [label, choices]]) => {
        const selected = base.values[key] || Object.keys(choices)[0];
        return h('div.mm-preference', { key },
          h('div.mm-preference__header', null, h('strong', null, label),
            h('span.mm-meta', { 'aria-live': 'polite' }, choices[selected])),
          segmentedControl({ className: 'mm-btnrow', label, choices: Object.keys(choices).map(id => [id, id]),
            selected, disabled: saving, onPick: choice => edit(base, key, choice) }));
      })),
      h('div.mm-settings', null, Object.entries(settingLabels).map(([key, label]) =>
        h('div', { key },
          h('div.mm-btnrow', null, h('label', { htmlFor: 'mm-setting-' + key }, label),
            h('span.mm-spacer'),
            uiButton({ variant: 'ghost', 'aria-label': '放大编辑' + label, 'aria-haspopup': 'dialog',
              disabled: saving, onClick: () => setEditor({ key, base, text: base.values[key] }) }, '放大编辑')),
          textField({ id: 'mm-setting-' + key, rows: 6, value: base.values[key], maxLength: 2000,
            disabled: saving, onChange: event => edit(base, key, event.target.value) })))),
      editor ? h(SettingEditor, { label: settingLabels[editor.key], text: editor.text,
        onApply: text => edit(editor.base, editor.key, text), onCancel: () => setEditor(null) }) : null,
      uiButton({ variant: 'primary', busy: saving, disabled: active || stale || !draft,
        onClick: save }, saving ? '正在保存…' : '确认更新'),
      draft ? uiButton({ disabled: saving, onClick: () => {
        setDraft(null); setNotice('');
      } }, stale ? '放弃草稿，读取新版' : '取消') : null,
      h('p.mm-meta', { role: 'status' }, stale ? '预设已在其他页面修改，请先保留需要的内容再读取新版。' : notice)),
    h(CourseQaSettings, { subject, workspace, onRefresh, onNotice }));
}
