import { teachingAvailable } from './reader-host.js';

// id 是已保存的快捷键键名，左右两列的显示顺序与键名互相独立。
export const RAIL_ITEMS = [
  { id: 'rail0', key: 'Ctrl+1', side: 'left', target: 'nodes', label: '课程', title: '课程目录', proto: 'toggle-left' },
  { id: 'rail1', key: 'Ctrl+2', side: 'left', target: 'glossary', label: '术语表', proto: 'toggle-glossary' },
  { id: 'rail2', key: 'Ctrl+3', side: 'left', target: 'annotations', label: '注释', title: '本页注释', proto: 'toggle-annotations' },
  { id: 'find', key: 'Ctrl+F', side: 'left', target: 'find', label: '查找', title: '文内查找', proto: 'toggle-find' },
  { id: 'rail3', key: 'Ctrl+4', side: 'right', target: 'quiz', label: '题目', proto: 'toggle-quiz' },
  { id: 'rail4', key: 'Ctrl+5', side: 'right', target: 'ask', label: '问答', proto: 'toggle-ask' },
  { id: 'rail5', key: 'Ctrl+6', side: 'right', target: 'float', label: '浮窗', proto: 'toggle-float-ask' },
  { id: 'rail6', key: 'Ctrl+7', side: 'right', target: 'repair', label: '修复', proto: 'toggle-revision' },
];

export const RAIL_BY_ACTION = new Map(RAIL_ITEMS.map(item => [item.id, item]));
export const RAIL_BY_TARGET = new Map(RAIL_ITEMS.map(item => [item.target, item]));

export function railAvailable(item) { return item.target !== 'repair' || teachingAvailable(); }

export function activateRail(item, actions) {
  if (!railAvailable(item)) return;
  if (item.target === 'find') actions.toggleFind();
  else if (item.side === 'left') actions.toggleLeftPanel(item.target);
  else if (item.target === 'float') actions.toggleFloatAsk();
  else actions.openTab(item.label);
}
