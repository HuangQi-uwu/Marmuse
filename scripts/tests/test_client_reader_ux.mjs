/* 阅读端三项交互增强单测：代码块一键复制、手动调整三档状态、全题型「问这题」。 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { clientInternals, findByProp, resetHookState, setHookState } from './fixtures/client_harness.mjs';

const I = clientInternals();

test('侧栏图标、键位、提示及点击行为共用稳定的动作 ID', () => {
  const calls = [];
  const actions = {
    prefs: { keys: I.DEFAULT_BINDINGS }, annotItems: [], fixItems: [],
    toggleLeftPanel: target => calls.push(target), openTab: tab => calls.push(tab),
    toggleFind: () => calls.push('find'), toggleFloatAsk: () => calls.push('float'),
  };
  const buttons = findByType([I.renderLeftRail(actions), I.renderRightRail(actions)], 'button');
  const hints = findByType(I.RailHints({ keys: { ...I.DEFAULT_BINDINGS, rail4: 'Alt+Q' }, control: { current: null } }), 'span');
  assert.equal(buttons.length, 8);
  assert.equal(hints.length, buttons.length);
  for (const button of buttons) {
    const id = button.props['data-action'];
    const item = I.RAIL_ITEMS.find(row => row.id === id);
    const hint = hints.find(row => row.props['data-hint'] === id);
    assert.equal(hint.children, id === 'rail4' ? 'Alt+Q' : item.key);
    assert.equal(I.DEFAULT_BINDINGS[id], id === 'find' ? 'Ctrl+F' : 'Ctrl+' + (Number(id.slice(4)) + 1));
    assert.equal(findByType(button, 'svg').length, 1);
    assert.ok(findByType(button, 'path')[0].props.d);
    button.props.onClick();
    I.activateRail(item, actions);
    assert.equal(calls.at(-1), calls.at(-2));
  }
  assert.deepEqual(calls.filter((_, i) => i % 2 === 0), ['nodes', 'glossary', 'annotations', 'find', '题目', '问答', 'float', '修复']);
});

test('搜索输入直接回显，中文组词期间即使宿主漏报 isComposing 也不检索', () => {
  const displayed = [], queries = [];
  const { events } = I.useSearchInput(value => displayed.push(value), query => queries.push(query));
  events.onCompositionStart();
  events.onChange({ target: { value: 'x' } });
  events.onChange({ target: { value: 'xiang' } });
  assert.deepEqual(displayed, ['x', 'xiang']);
  assert.deepEqual(queries, []);
  events.onCompositionEnd({ target: { value: '相' } });
  events.onChange({ target: { value: '相似' } });
  assert.deepEqual(queries, ['相', '相似']);
});

test('基础输入框不替换事件或引用，忙碌按钮阻止点击并保留辅助标签', () => {
  const ref = { current: null }, onChange = () => {}, onBlur = () => {};
  const field = I.textField({ ref, value: '', onChange, onBlur, maxLength: 4000 });
  assert.equal(field.type, 'textarea');
  assert.equal(field.props.ref, ref);
  assert.equal(field.props.onChange, onChange);
  assert.equal(field.props.onBlur, onBlur);
  assert.equal(field.props.value, '');
  assert.equal(field.props.maxLength, 4000);
  const button = I.iconButton('close', { busy: true, title: '关闭' });
  assert.equal(button.props.type, 'button');
  assert.equal(button.props.disabled, true);
  assert.equal(button.props['aria-busy'], true);
  assert.equal(button.props['aria-label'], '关闭');
});

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const child of node) walk(child, visit); return; }
  visit(node);
  if (node.children) walk(node.children, visit);
  if (node.props && node.props.children) walk(node.props.children, visit);
}

function findByType(tree, type) {
  const hits = [];
  walk(tree, (node) => { if (node.type === type) hits.push(node); });
  return hits;
}

function findByComponentName(tree, name) {
  const hits = [];
  walk(tree, (node) => { if (typeof node.type === 'function' && node.type.name === name) hits.push(node); });
  return hits;
}

test('代码块一键复制：渲染 CodeCopyButton 仅传原始代码（不含行号），clipboard 通道正常写入', async () => {
  const raw = 'const x = 1;\nconsole.log(x);';
  const rendered = I.Block({ block: { type: 'code', lang: 'js', code: raw, line: 3 }, ctx: {} });
  const copyNodes = findByType(rendered, I.CodeCopyButton);
  assert.equal(copyNodes.length, 1);
  assert.equal(copyNodes[0].props.code, raw);

  let copied = '';
  const ok = await I.copyTextToClipboard(raw, { writeText: async (text) => { copied = text; } });
  assert.equal(ok, true);
  assert.equal(copied, raw);
});

test('阅读端手动调整课程状态：三档按钮、活跃态与循环切换纯逻辑', () => {
  assert.equal(I.PROGRESS_ENDPOINT, '/api/marmuse/progress');
  assert.deepEqual([...I.PROGRESS_TIERS], ['未开始', '学习中', '已学完']);
  assert.equal(I.nextProgressTier('未开始'), '学习中');
  assert.equal(I.nextProgressTier('学习中'), '已学完');
  assert.equal(I.nextProgressTier('已学完'), '未开始');
  assert.throws(() => I.nextProgressTier('未知'), /无效的学习状态/);

  const picked = [];
  const bar = I.ProgressStatusBar({ tier: '学习中', busy: false, error: '', onPick: (next) => picked.push(next) });
  const buttons = findByProp(bar, 'data-proto', 'progress-tier');
  assert.equal(buttons.length, 3);
  assert.equal(buttons.find((b) => b.props['data-tier'] === '学习中').props['data-active'], '1');
  buttons.find((b) => b.props['data-tier'] === '学习中').props.onClick();
  assert.deepEqual(picked, [], '点当前已激活档位不重复触发写请求');
  buttons.find((b) => b.props['data-tier'] === '已学完').props.onClick();
  assert.deepEqual(picked, ['已学完']);
});

test('章节视图为每章展示名称、教学目标和课程量，读屏表格及课件目录复述完整信息', () => {
  const subject = {
    nodes: [
      { id: 'one', title: '变量', chapter: 1, prerequisites: [], tier: '未开始' },
      { id: 'two', title: '函数', chapter: 1, prerequisites: ['one'], tier: '学习中' },
    ],
    chapter_details: [{ number: 1, title: '从名字到可复用计算', objective: '能用变量和函数表达重复计算', lesson_count: 2 }],
  };
  const chapter = I.RoadmapChapter({
    chapter: 1, nodes: subject.nodes, subject, onNode() {}, details: subject.chapter_details[0],
  });
  const visibleText = JSON.stringify(chapter);
  assert.match(visibleText, /从名字到可复用计算/);
  assert.match(visibleText, /能用变量和函数表达重复计算/);
  assert.match(visibleText, /2 课/);

  const table = I.RoadmapTable({ subject, label: '课程大纲：示例，1 章、2 课。' });
  assert.equal(table.type, 'div', '读屏表格须由块级 .mm-vh 容器包裹，避免 display: table 无视 width: 1px 撑出大纲页横向滚动条');
  assert.equal(table.props.className, 'mm-vh');
  assert.equal(findByType(table, 'table').length, 1);
  const tableText = JSON.stringify(table);
  assert.match(tableText, /第 1 章，共 2 课，从名字到可复用计算，阶段目标：能用变量和函数表达重复计算/);
  const tree = I.NodeTree({ subject, node: subject.nodes[0], onLesson() {} });
  assert.match(JSON.stringify(tree), /第 1 章.*从名字到可复用计算.*2 课/);
});

test('大纲课程状态胶囊三档循环且不触发打开课程', () => {
  const subject = { slug: 'demo', nodes: [{ id: 'one', prerequisites: [] }] };
  const node = { id: 'one', number: '01', tier: '未开始', kind: '概念', title: '变量', objective: '理解变量', prerequisites: [] };
  const picked = [];
  const chapter = I.RoadmapChapter({ chapter: 1, nodes: [node], subject, onNode() { throw new Error('状态按钮不应打开课件'); },
    onProgressChange: (...args) => picked.push(args), progressState: new Map() });
  const cardElement = findByComponentName(chapter, 'RoadmapCard')[0];
  const card = cardElement.type({ ...cardElement.props,
    onProgressChange: (...args) => picked.push(args), progressState: new Map() });
  const status = findByProp(card, 'data-proto', 'roadmap-progress')[0];
  assert.ok(status);
  let stopped = false;
  const tiers = ['未开始', '学习中', '已学完'];
  let current = node.tier;
  for (const next of ['学习中', '已学完', '未开始']) {
    const cycleChapter = I.RoadmapChapter({ chapter: 1, nodes: [{ ...node, tier: current }], subject,
      onNode() { throw new Error('状态按钮不应打开课件'); },
      onProgressChange: (...args) => picked.push(args), progressState: new Map() });
    const cycleElement = findByComponentName(cycleChapter, 'RoadmapCard')[0];
    const cycleCard = cycleElement.type(cycleElement.props);
    const cycleButton = findByProp(cycleCard, 'data-proto', 'roadmap-progress')[0];
    assert.equal(cycleButton.props['data-tier'], current);
    cycleButton.props.onClick({ stopPropagation() { stopped = true; } });
    assert.equal(tiers[(tiers.indexOf(current) + 1) % tiers.length], next);
    current = next;
  }
  assert.equal(stopped, true);
  assert.deepEqual(picked.map(([, , tier]) => tier), ['学习中', '已学完', '未开始']);
});

test('题目列表向每组题卡传递问这题回调，答疑引用入口可执行', () => {
  const item = { kind: '客观题', q: '题干上下文测试？', opts: ['A', 'B'], ans: 0 };
  const anchor = { text: '小节', resolution: 'resolved', keys: ['小节'] };
  const groups = [{ index: 0, anchor, questions: [item] }];
  const calls = [];
  const rendered = I.QuestionList({
    node: { id: 'demo', pool: { 小节: [item] } }, subject: { slug: 'demo' }, groups,
    attempts: new Map(), record() {}, drafts: new Map(), recordDraft() {},
    onDraftBlur() {}, onAskQuestion: (...args) => calls.push(args), current: null,
  });
  const groupElement = findByComponentName(rendered, 'AnchorGroup')[0];
  assert.equal(groupElement.props.onAskQuestion instanceof Function, true, '每组卡片应收到回调');
  const group = groupElement.type(groupElement.props);
  const quizCardElement = findByComponentName(group, 'QuizCard')[0];
  const quizCard = quizCardElement.type(quizCardElement.props);
  const questionElement = findByComponentName(quizCard, 'Question')[0];
  assert.equal(questionElement.props.onAskQuestion instanceof Function, true, '题目组件应收到回调');
  const question = I.Question(questionElement.props);
  const ask = findByProp(question, 'data-proto', 'ask-question')[0];
  assert.ok(ask, '题卡应呈现“问这题”按钮');
  ask.props.onClick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], item);
});

test('全题型「问这题」：客观题与主观题（含未作答/空输入）都提供入口并生成完整题目引用', () => {
  const obj = { kind: '客观题', q: 'TCP 握手需要几次？', opts: ['2 次', '3 次', '4 次'], ans: 1, why: '三次握手确认双向可达。' };
  const qUnanswered = I.questionQuoteFor(obj, '客观题', { index: 0, chosen: null, lesson: '0001-tcp.md' });
  assert.match(qUnanswered.text, /^Q1（客观题）：TCP 握手需要几次？/);
  assert.match(qUnanswered.text, /A\. 2 次/);
  assert.match(qUnanswered.text, /B\. 3 次/);
  assert.doesNotMatch(qUnanswered.text, /我选了/);
  assert.equal(qUnanswered.anchor.lesson, '0001-tcp.md');

  const qWrong = I.questionQuoteFor(obj, '客观题', { index: 0, chosen: 0, lesson: '0001-tcp.md' });
  assert.match(qWrong.text, /我选了 A，错了/);

  const open = { kind: '开放题', q: '为什么需要拥塞控制？', answer: '避免网络坍塌', criteria: '说明队列积压与重传放大' };
  const qEmptyOpen = I.questionQuoteFor(open, '开放题', { index: 1, text: '', lesson: '0001-tcp.md' });
  assert.equal(qEmptyOpen.text, 'Q2（开放题）：为什么需要拥塞控制？');

  const calls = [];
  const renderedObj = I.Question({
    item: obj, index: 0, node: { id: 'tcp' }, subject: { slug: 'net' }, stateKey: 'tcp|a|0',
    attempts: new Map([['tcp|a|0', { chosen: 0, correct: false }]]), record() {},
    onAskQuestion: (...args) => calls.push(args),
  });
  const objAskBtn = findByProp(renderedObj, 'data-proto', 'ask-question');
  assert.equal(objAskBtn.length, 1);
  objAskBtn[0].props.onClick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], '客观题');
  assert.equal(calls[0][2].chosen, 0);

  const renderedOpen = I.Question({
    item: open, index: 1, node: { id: 'tcp' }, subject: { slug: 'net' }, stateKey: 'tcp|a|1',
    attempts: new Map(), record() {},
    onAskQuestion: (...args) => calls.push(args),
  });
  const openAskBtn = findByProp(renderedOpen, 'data-proto', 'ask-question');
  assert.equal(openAskBtn.length, 1);
  openAskBtn[0].props.onClick();
  assert.equal(calls.length, 2);
  assert.equal(calls[1][1], '开放题');
  assert.equal(calls[1][2].text, '');

  // 多组锚点全课连续题号：第 1 组 2 题（Q1、Q2），第 2 组首题应为 Q3 且引用附带真实题号与锚点名
  const q1 = { kind: '客观题', q: '第一题', opts: ['A', 'B'], ans: 0 };
  const q2 = { kind: '客观题', q: '第二题', opts: ['A', 'B'], ans: 1 };
  const q3 = { kind: '开放题', q: '第三题', answer: '答' };
  const multiGroups = [
    { index: 0, startIndex: 0, anchor: { text: '特征值定义', resolution: 'resolved', keys: ['特征值定义'] }, questions: [q1, q2] },
    { index: 1, startIndex: 2, anchor: { text: '秩一简算', resolution: 'resolved', keys: ['秩一简算'] }, questions: [q3] },
  ];
  const multiCalls = [];
  const multiList = I.QuestionList({
    node: { id: 'eig', pool: { 特征值定义: [q1, q2], 秩一简算: [q3] } },
    subject: { slug: 'la' },
    groups: multiGroups,
    attempts: new Map(), record() {}, drafts: new Map(), recordDraft() {},
    onDraftBlur() {}, onAskQuestion: (...args) => multiCalls.push(args), current: null,
  });
  const secondGroupEl = findByComponentName(multiList, 'AnchorGroup')[1];
  const secondGroup = secondGroupEl.type(secondGroupEl.props);
  const secondQuizEl = findByComponentName(secondGroup, 'QuizCard')[0];
  const secondQuiz = secondQuizEl.type(secondQuizEl.props);
  const q3El = findByComponentName(secondQuiz, 'Question')[0];
  const q3Tree = I.Question(q3El.props);
  assert.match(JSON.stringify(q3Tree), /"Q3"/, '第 2 组第 1 题应显示全课连续题号 Q3');
  findByProp(q3Tree, 'data-proto', 'ask-question')[0].props.onClick();
  assert.equal(multiCalls.length, 1);
  assert.equal(multiCalls[0][2].index, 2, '传给答疑引用的下标应为全课真实下标 2（Q3）');
  assert.equal(multiCalls[0][2].anchor, '秩一简算');
  const q3Quote = I.questionQuoteFor(q3, '开放题', { ...multiCalls[0][2], lesson: '0004-eig.md' });
  assert.match(q3Quote.text, /^Q3（开放题 · 秩一简算）：第三题/);
  assert.equal(q3Quote.anchor.sectionTitle, '秩一简算');
  const a3Quote = I.answerQuoteFor(q3, '开放题', '拆成 2E+vv^T', '0004-eig.md', { index: 2, anchor: '秩一简算' });
  assert.match(a3Quote.text, /^Q3（开放题 · 秩一简算）：第三题\n我的作答：拆成 2E\+vv\^T/);
});

test('读屏大纲补充课在前，进度覆盖仅对同版有效', () => {
  const subject = { slug: 'demo',
    supplements: [{ id: 'extra', title: '一次补课', tier: '未开始', record_epoch: 1 }],
    nodes: [{ id: 'first', title: '主线第一课', tier: '学习中', record_epoch: 2, chapter: 1, prerequisites: [] }],
  };
  const progressState = new Map([
    ['demo/extra', { epoch: 1, tier: '已学完' }],
    ['demo/first', { epoch: 1, tier: '已学完' }],
  ]);
  const rows = findByType(I.RoadmapTable({ subject, progressState }), 'tr').slice(1);
  assert.equal(rows.length, 2);
  assert.match(JSON.stringify(rows[0]), /一次补课.*补充课程.*已学完/);
  assert.match(JSON.stringify(rows[1]), /主线第一课.*学习中/);
});

test('底部三档状态条显示写入失败原因，保留原来的选中档位', () => {
  const bar = I.ProgressStatusBar({ tier: '学习中', busy: false, error: '未连接' });
  assert.match(JSON.stringify(bar), /学习状态未保存：未连接/);
  assert.equal(findByProp(bar, 'data-active', '1')[0].props['data-tier'], '学习中');
});

test('课程预设忽略历史模式冲突，保留独立教学选项', () => {
  const subject = { slug: 'demo', mode: 'compact', settings: { values: {}, conflict: true }, nodes: Array(4).fill({}) };
  const panel = I.CourseSettings({ subject });
  assert.equal(findByProp(panel, 'data-proto', 'course-mode').length, 0);
  assert.doesNotMatch(JSON.stringify(panel), /短课|长课|课程长度|恢复原模式/);
  assert.ok(findByProp(panel, 'role', 'group').length > 0);
});

test('顶部快速索引按逐题连续编号显示单题作答状态，并在题组头标注题号范围', () => {
  const g1 = { index: 0, anchor: { text: '练习一', resolution: 'resolved', keys: ['练习一'] }, questions: [{}, {}] };
  const g2 = { index: 1, anchor: { text: '练习二', resolution: 'resolved', keys: ['练习二'] }, questions: [{}] };
  const groups = [g1, g2];
  const attempts = new Map();
  const readButtons = () => {
    const list = I.QuestionList({ node: { id: 'demo' }, groups, attempts });
    return findByType(list, 'button').map((b) => ({
      text: Array.isArray(b.children) ? b.children.join('') : b.children,
      state: b.props['data-state'],
      q: b.props['data-q-jump'],
    }));
  };
  assert.deepEqual(readButtons(), [
    { text: '1', state: 'blank', q: 1 },
    { text: '2', state: 'blank', q: 2 },
    { text: '3', state: 'blank', q: 3 },
  ]);
  attempts.set('demo|练习一|0', { correct: true });
  attempts.set('demo|练习一|1', { correct: false, self: '答了一半' });
  attempts.set('demo|练习二|0', { correct: false });
  assert.deepEqual(readButtons(), [
    { text: '1', state: 'right', q: 1 },
    { text: '2', state: 'partial', q: 2 },
    { text: '3', state: 'wrong', q: 3 },
  ]);
  const list = I.QuestionList({ node: { id: 'demo' }, groups, attempts });
  const groupEls = findByComponentName(list, 'AnchorGroup');
  assert.match(JSON.stringify(groupEls[0].type(groupEls[0].props)), /"Q1–Q2"/);
  assert.match(JSON.stringify(groupEls[1].type(groupEls[1].props)), /"Q3"/);
});

test('目录按工作区和科目续读，补课任务仅出现在补课分组', () => {
  const subject = { slug: 'demo', nodes: [{ id: 'main', lesson_md: '正文' }], stats: {},
    supplements: [{ id: 'extra', lesson_md: '补课' }], supplementJobs: [{ id: 'pending', phase: 'writing' }] };
  I.lastReadLesson('a', 'demo', 'extra');
  const open = workspace => {
    let result;
    const page = I.SubjectPage({ workspace, subject, onLesson: (_, id) => { result = id; } });
    findByProp(page, 'data-proto', 'resume-lesson')[0]?.props.onClick();
    return result;
  };
  assert.equal(open('a'), 'extra');
  assert.equal(open('b'), 'main');
  subject.supplements = [];
  assert.equal(open('a'), 'main');
  subject.nodes = [];
  assert.equal(open('a'), undefined);
  for (const chapter of [0, 1, 2]) {
    const group = I.RoadmapChapter({ subject, chapter, nodes: [], onApply: chapter ? undefined : () => {} });
    assert.equal(findByProp(group, 'data-job', 'pending').length, chapter ? 0 : 1);
  }
});

test('设置页包含「Agent 设置 → 答疑偏好」，可切换答疑提示与按需联网偏好并展示说明', () => {
  const pickedHint = [];
  const pickedWeb = [];
  const prefs = {
    theme: 'system', onTheme() {},
    qaHint: 'strict', onQaHint: value => pickedHint.push(value),
    qaWeb: 'off', onQaWeb: value => pickedWeb.push(value),
    keys: I.DEFAULT_BINDINGS, onKeys() {},
    setOpen() {},
  };
  resetHookState();
  // SettingsDialog 的三个 useState：page='qa'、recording=''、error=''
  setHookState(['qa', '', '']);
  let tree;
  try {
    tree = I.SettingsDialog({ font: 'standard', onFont() {}, prefs, subjects: [], workspace: '' });
  } finally {
    resetHookState();
  }
  const text = JSON.stringify(tree);
  assert.match(text, /Agent 设置/);
  assert.match(text, /答疑偏好/);
  assert.match(text, /问题修复/);
  assert.match(text, /答疑提示偏好/);
  assert.match(text, /答疑联网偏好/);
  assert.match(text, /不直接透露原题答案/);
  assert.match(text, /个人资料/);
  assert.match(text, /学习记忆/);
  assert.match(text, /模型用量/);
  assert.doesNotMatch(text, /科目记忆/, '全局与科目记忆已合并至同一「学习记忆」页');
  const buttons = findByProp(tree, 'type', 'button');
  const direct = buttons.find(el => JSON.stringify(el.children).includes('直接解答'));
  const webOn = buttons.find(el => JSON.stringify(el.children).includes('按需联网'));
  assert.ok(direct, '缺少「直接解答」选项按钮');
  assert.ok(webOn, '缺少「按需联网」选项按钮');
  direct.props.onClick();
  webOn.props.onClick();
  assert.deepEqual(pickedHint, ['direct']);
  assert.deepEqual(pickedWeb, ['on']);
});

test('GenerationSummary 仅展示进行中或失败任务，不再在大纲顶部刷屏已完成课的 token 消耗', () => {
  const subject = {
    slug: 'demo',
    nodes: [
      { id: 'n1', title: '向量', lesson: 'demo/0001-n1.md' },
      { id: 'n2', title: '矩阵', lesson: '' },
    ],
    generations: [
      { node: 'n1', phase: 'complete', active: false, usage: { totalTokens: 24500, inputTokens: 18000, outputTokens: 6500, turns: 3, models: [] } },
      { node: 'n2', phase: 'writing', active: true, message: '' },
    ],
  };
  const tree = I.GenerationSummary({ subject, onRefresh() {} });
  const text = JSON.stringify(tree);
  assert.match(text, /课件已生成 1 \/ 2/);
  assert.match(text, /《矩阵》制作中/);
  assert.doesNotMatch(text, /《向量》已完成/);
  assert.doesNotMatch(text, /本次生成消耗/);
});

test('外观页包含正文「纸张质感」，默认素面保留原始状态，支持离屏 Canvas 烘焙无缝纹理并缓存', () => {
  assert.deepEqual(I.PAPER_TEXTURES.map(item => item.id), ['plain', 'book', 'cotton', 'linen', 'dots']);
  I.savePaperTexture(I.PAPER_TEXTURES[0]);

  resetHookState();
  let plainRoot;
  try {
    plainRoot = I.ReaderSurface({ children: null });
  } finally {
    resetHookState();
  }
  assert.equal(plainRoot.props['data-paper-texture'], 'plain', '默认应为素面以保留原始状态');
  assert.equal(plainRoot.props.style['--mm-paper-img'], undefined, '素面不注入任何背景纹理');

  // 模拟离屏 Canvas 验证四档纹理烘焙、缓存与亮暗分别生成
  const created = [];
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const canvas = {
        width: 0, height: 0,
        getContext(kind) {
          assert.equal(kind, '2d');
          return {
            createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            putImageData() {},
            beginPath() {},
            moveTo() {},
            quadraticCurveTo() {},
            stroke() {},
            arc() {},
            fill() {},
          };
        },
        toDataURL(mime) {
          assert.equal(mime, 'image/png');
          created.push(`${canvas.width}x${canvas.height}`);
          return `data:image/png;base64,${canvas.width}x${canvas.height}`;
        },
      };
      return canvas;
    },
  };
  try {
    assert.equal(I.bakePaperTile('plain', 'light'), null, '素面不触发 Canvas 烘焙');
    const bookLight = I.bakePaperTile('book', 'light');
    assert.ok(bookLight && bookLight.size === 160 && bookLight.url.startsWith('data:image/png;base64,'));
    assert.equal(I.bakePaperTile('book', 'light'), bookLight, '同档位同明暗应命中缓存');
    assert.notEqual(I.bakePaperTile('book', 'dark'), bookLight, '暗色主题应独立烘焙');
    assert.equal(I.bakePaperTile('cotton', 'light').size, 192);
    assert.equal(I.bakePaperTile('linen', 'light').size, 128);
    assert.equal(I.bakePaperTile('dots', 'light').size, 22, '点阵以 2x 44px 烘焙并缩放到 22px 保证高清');

    resetHookState();
    let picker;
    try {
      picker = I.PaperTexturePicker();
    } finally {
      resetHookState();
    }
    const pickerText = JSON.stringify(picker);
    for (const label of ['纸张质感', '素面', '书纸', '棉纸', '细布纹', '点阵']) {
      assert.ok(pickerText.includes(label), `缺少纸张质感文案：${label}`);
    }
    const cottonBtn = findByProp(picker, 'type', 'button').find(el => JSON.stringify(el.children).includes('棉纸'));
    assert.ok(cottonBtn, '缺少「棉纸」切换按钮');
    cottonBtn.props.onClick();

    resetHookState();
    let cottonRoot;
    try {
      cottonRoot = I.ReaderSurface({ children: null });
    } finally {
      resetHookState();
    }
    assert.equal(cottonRoot.props['data-paper-texture'], 'cotton');
    assert.match(cottonRoot.props.style['--mm-paper-img'], /^url\("data:image\/png;base64,/);
    assert.equal(cottonRoot.props.style['--mm-paper-size'], '192px 192px');
  } finally {
    globalThis.document = prevDoc;
    I.savePaperTexture(I.PAPER_TEXTURES[0]);
  }
  assert.equal(created.length, 5, '仅烘焙 5 次（book light/dark + cotton/linen/dots light），缓存无重复绘制');
});

test('重构后的学习记忆页默认选中当前科目，支持原子记忆卡片、增改置顶删除与归档折叠区', () => {
  const subjects = [
    { slug: 'algo', name: '算法基础' },
    { slug: 'net', name: '计算机网络' },
  ];
  const sampleData = {
    workspace: '/ws',
    globalPaused: false,
    profile: { saved: true, version: 'p1', values: { name: '林栖', background: '', foundation: '', goals: '', teaching: '先讲例子', constraints: '' } },
    controls: { format: 1, paused: false, version: 'c1', rejected: [{ topic: '旧主题', text: '旧判断', at: '2026-12-01T00:00:00Z' }] },
    observations: {
      format: 1,
      version: 'm1',
      entries: [
        { topic: '先看代码', text: '推导前先看 5 行最小代码', kind: 'preference', pinned: true, author: 'user', active: true, updated: '2026-12-22T00:00:00Z', evidence: [], history: [] },
        { topic: '递归边界', text: '容易漏掉基准返回条件', kind: 'state', pinned: false, author: 'coach', active: true, updated: '2026-12-23T00:00:00Z', evidence: [{ source: 'conversation:coach', quote: '这里老忘记退出条件' }], history: [] },
        { topic: '已停用项', text: '早期环境问题已解决', kind: 'state', pinned: false, author: 'coach', active: false, updated: '2026-12-02T00:00:00Z', evidence: [], history: [] },
      ],
    },
  };
  // PersonalProfilePage 的 11 个 useState：
  // scope, loaded, dirty, formSeq, editor, creating, editingTopic, confirmDelete, busy, error, notice
  resetHookState();
  setHookState(['algo', { key: '/ws/algo', value: sampleData }, false, 0, null, false, '', '', false, '', '']);
  let memoryTree;
  try {
    memoryTree = I.PersonalProfilePage({ subjects, workspace: '/ws', tab: 'memory', currentSubject: 'algo' });
  } finally {
    resetHookState();
  }
  const memoryText = JSON.stringify(memoryTree);
  assert.match(memoryText, /添加记忆/);
  assert.match(memoryText, /记忆范围/);
  assert.match(memoryText, /算法基础/);
  assert.match(memoryText, /先看代码/);
  assert.match(memoryText, /置顶/);
  assert.match(memoryText, /递归边界/);
  assert.match(memoryText, /状态/);
  assert.match(memoryText, /已停用或屏蔽（2）/);
  assert.doesNotMatch(memoryText, /这项判断不准确/, '旧版反直觉按钮文案已移除');

  // 个人资料页：称呼为非受控单行 input，而非 3 行受控 textarea
  resetHookState();
  setHookState(['', { key: '/ws/', value: sampleData }, false, 0, null, false, '', '', false, '', '']);
  let profileTree;
  try {
    profileTree = I.PersonalProfilePage({ subjects, workspace: '/ws', tab: 'profile', currentSubject: 'algo' });
  } finally {
    resetHookState();
  }
  const nameInput = findByProp(profileTree, 'id', 'mm-profile-name')[0];
  assert.ok(nameInput, '缺少称呼输入框');
  assert.equal(nameInput.type, 'input', '称呼应使用紧凑单行 input');
  assert.equal(nameInput.props.defaultValue, '林栖', '非受控输入应通过 defaultValue 初始化避免逐字重渲染');
  assert.equal(nameInput.props.value, undefined, '非受控输入不应绑定受控 value');
});

test('术语表支持展示出处跳课按钮、定义依据与编辑/删除操作入口', () => {
  const jumped = [];
  const edited = [];
  const deleted = [];
  const groups = [{
    title: '术语',
    terms: [{
      term: '特征值（Eigenvalue）',
      def: '满足 $Av=\\lambda v$ 且 $v\\neq 0$ 的标量 $\\lambda$。',
      node: 'eig.intro',
      source: '同济线代 / 本课正文',
    }],
  }];
  const nodes = [{ id: 'eig.intro', number: '04', title: '特征值与特征向量' }];
  const tree = I.GlossaryBody({
    groups,
    nodes,
    onJumpLesson: id => jumped.push(id),
    onStartEdit: name => edited.push(name),
    onAskDelete: name => deleted.push(name),
  });
  const text = JSON.stringify(tree);
  assert.match(text, /特征值（Eigenvalue）/);
  assert.match(text, /依据：同济线代 \/ 本课正文/);
  const jumpBtn = findByProp(tree, 'data-proto', 'glossary-jump')[0];
  assert.ok(jumpBtn, '带 node 出处的术语应展示跳课按钮');
  assert.match(JSON.stringify(jumpBtn), /04 .*特征值与特征向量/);
  jumpBtn.props.onClick();
  assert.deepEqual(jumped, ['eig.intro']);
  const buttons = findByProp(tree, 'type', 'button');
  const editBtn = buttons.find(el => el.props['aria-label'] === '编辑术语 特征值（Eigenvalue）');
  const delBtn = buttons.find(el => el.props['aria-label'] === '删除术语 特征值（Eigenvalue）');
  assert.ok(editBtn && delBtn, '应提供术语编辑与删除入口');
  editBtn.props.onClick();
  delBtn.props.onClick();
  assert.deepEqual(edited, ['特征值（Eigenvalue）']);
  assert.deepEqual(deleted, ['特征值（Eigenvalue）']);
});
