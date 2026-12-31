import { h } from './runtime.js';

// 共用 24 单位画布，颜色跟随文字。品牌标志与课件内容不在此表中。
const ICON_PATHS = {
  nodes: 'M2 5q5-2 10 1 5-3 10-1v14q-5-2-10 1-5-3-10-1z M12 6v14',
  glossary: 'M5 4q0-1 1-1h12q1 0 1 1v17l-7-4-7 4z M9 8h6',
  annotations: 'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1z M14 6l4 4 M13 21h8',
  find: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6',
  quiz: 'M3 6l1.5 1.5L7 4.5 M3 12l1.5 1.5L7 10.5 M3 18l1.5 1.5L7 16.5 M11 6h10 M11 12h10 M11 18h10',
  ask: 'M6 4h12q3 0 3 3v8q0 3-3 3h-7l-6 3v-3.2Q3 17 3 15V7q0-3 3-3Z M8 9h8 M8 13h5',
  float: 'M9 3h12v12H9z M5 9H3v12h12v-2',
  repair: 'M20 5a6 6 0 0 1-7.6 8L6 19.5a2.1 2.1 0 1 1-3-3L9.5 10A6 6 0 0 1 17 2.8l-4 4 3 3z',
  right: 'M9 6l6 6-6 6',
  forward: 'M4 12h16m-7-7 7 7-7 7',
  close: 'M6 6l12 12 M18 6 6 18',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  settings: 'M9 4 10 2h4l1 2 2 1 2-.2 2 3.5-1.4 2v3.4l1.4 2-2 3.5-2-.2-2 1-1 2h-4l-1-2-2-1-2 .2-2-3.5 1.4-2v-3.4L3 8.3l2-3.5L7 5Z M15.6 12a3.6 3.6 0 1 1-7.2 0 3.6 3.6 0 1 1 7.2 0',
  appearance: 'M12 3a9 9 0 1 0 0 18c3 0 1-4 3-5s6 1 6-4a9 9 0 0 0-9-9 M7 11h1 M10 7h1 M15 8h1 M6 15h1',
  keys: 'M2 5h20v14H2z M6 9h1m4 0h1m4 0h1 M6 12h1m4 0h1m4 0h1 M8 15h8',
  profile: 'M8 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M4 21a8 7 0 0 1 16 0',
  global: 'M3 4q5-1 9 2q4-3 9-2v15q-5-1-9 2q-4-3-9-2z M12 6v15',
  subject: 'M3 6h6l2 2h10v12H3z M3 11h18',
  send: 'M12 20V4 M5 11l7-7 7 7',
  sliders: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
  plus: 'M12 5v14 M5 12h14',
  pin: 'M9 4h6l-1 5 3 3v2H7v-2l3-3z M12 14v7',
  edit: 'M4 20h4l11-11-4-4L4 16z M13.5 6.5l4 4',
  trash: 'M4 7h16 M9 7V4h6v3 M7 7l1 13h8l1-13 M10 11v6 M14 11v6',
  saves: 'M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z M8 3v6h7V3 M7 21v-7h10v7',
  storage: 'M3 6h18v4H3z M5 10v10h14V10 M9 14h6',
  library: 'M4 19.5h16 M6 5v14.5 M10 5v14.5 M6 5h4 M13 6l1.5 13.5 M17 5.5l1.5 14 M13 6l4-.5',
  refresh: 'M20 12a8 8 0 1 1-2.3-5.6L20 9 M20 4v5h-5',
  folder: 'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  copy: 'M9 9h10v11H9z M5 15H4q-1 0-1-1V5q0-1 1-1h9q1 0 1 1v1',
  usage: 'M4 19h16 M7 16v-5 M12 16V7 M17 16v-8',
  sessions: 'M4 5h12q2 0 2 2v6q0 2-2 2H9l-5 3v-3q0 0 0-2V7q0-2 2-2z M18 10h2q1 0 1 1v6q0 1-1 1h-1v2l-3-2h-4',
  more: 'M4.7 12a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0 M11.2 12a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0 M17.7 12a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0',
  archive: 'M3 4h18v4H3z M5 8v12h14V8 M10 12h4',
  restore: 'M4 12a8 8 0 1 0 2.3-5.6L4 9 M4 4v5h5',
  left: 'M15 6l-6 6 6 6',
  export: 'M12 4v11 M7 10l5 5 5-5 M4 16v3q0 1 1 1h14q1 0 1-1v-3',
  import: 'M12 15V4 M7 9l5-5 5 5 M4 16v3q0 1 1 1h14q1 0 1-1v-3',
  image: 'M4 5h16q1 0 1 1v12q0 1-1 1H4q-1 0-1-1V6q0-1 1-1z M8.5 10a1.5 1.5 0 1 0 0 .01 M21 15l-4.5-4.5L9 18',
  external: 'M7 17 17 7 M9 7h8v8',
};

export function icon(name, size = 16, className) {
  if (!Object.hasOwn(ICON_PATHS, name)) return null;
  return h('svg', { width: size, height: size, className, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true, focusable: 'false' }, h('path', { d: ICON_PATHS[name] }));
}
