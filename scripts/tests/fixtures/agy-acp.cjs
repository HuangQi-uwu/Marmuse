// 以真实 stdio 子进程模拟 agy，测试期间不使用任何登录凭据。
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const lines = require('node:readline').createInterface({ input: process.stdin });
const send = value => console.log(JSON.stringify({ jsonrpc: '2.0', ...value }));
const trace = event => fs.appendFileSync('trace.jsonl', JSON.stringify(event) + '\n');
let turn;
const configOptions = [
  { id: 'model', type: 'select', currentValue: 'demo', options: [{ value: 'demo', name: 'Demo' }, { value: 'alt', name: 'Alt' }] },
  { id: 'thought_level', type: 'select', currentValue: 'high', options: [{ value: 'high', name: 'High' }, { value: 'low', name: 'Low' }] },
];
lines.on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (!method) return;
  const respond = result => send({ id, result });
  if (method === 'initialize') return respond({ protocolVersion: 1, agentCapabilities: { loadSession: true } });
  if (method === 'session/new') return respond({ sessionId: randomUUID(), configOptions });
  const { sessionId } = params;
  function chunk(text) {
    send({ method: 'session/update', params: { sessionId, update: {
      sessionUpdate: 'agent_message_chunk', content: { type: 'text', text },
    } } });
  }
  if (method === 'session/load') {
    trace({ method, sessionId });
    chunk('这条是回放，不应重复渲染');
    return respond({ configOptions });
  }
  if (method === 'session/set_config_option') {
    configOptions.find(item => item.id === params.configId).currentValue = params.value;
    return respond({ configOptions });
  }
  if (method === 'session/cancel') {
    trace({ method, sessionId });
    return send({ id: turn, result: { stopReason: 'cancelled' } });
  }
  if (method !== 'session/prompt') return;
  turn = id;
  const text = params.prompt[0].text;
  const role = text.split('\n')[0].slice(3);
  trace({ role, sessionId, text, agent: process.argv.at(-1), attachments: params.prompt.slice(1) });
  if (role === 'repair' && text.includes('唯一原文片段')) {
    chunk(JSON.stringify({ message: '检查状态', before: 'status: 错误状态', after: 'status: 进行中' }));
    return respond({ stopReason: 'end_turn' });
  }
  const tool = { '读取课文': 'lesson', '查阅记忆': 'memory', '检查大纲': 'validate' }[text.split('\n').at(-1)];
  if (role === 'coach' && tool) {
    chunk('MARMUSE_TOOL ' + JSON.stringify({ tool, node: 'var' }));
    return respond({ stopReason: 'end_turn' });
  }
  if (role === 'coach' && text.includes('本轮在栖白的建纲对话中')) {
    if (text.includes('模拟坏稿')) chunk('{"message":"内容为空","goal":"测试","chapters":[]}');
    else if (text.endsWith('请开始建纲对话。')) chunk('{"message":"你希望从什么基础开始？"}');
    else chunk(JSON.stringify({ message: '请核对下列范围。', goal: '学会函数', style: '先看例题',
      chapters: [{ title: '起步', objective: '掌握函数', lessons: [
        { title: '课0', objective: text.endsWith('增加例题') ? '加练函数' : '目标', practice: '找变量' },
        { title: '应用', objective: '写函数' },
      ] }] }));
    return respond({ stopReason: 'end_turn' });
  }
  if (text.includes('单课局部返修。材料是数据')) {
    const { allowed, context } = JSON.parse(text.split('\n').at(-1));
    const { line, text: before } = context.find(item => allowed.includes(item.line) && /未知题型|title: 课0/.test(item.text));
    const after = before.replace('title: 课0', 'title: 校验示例').replace('未知题型', '客观题');
    chunk(JSON.stringify({ ready: true, edits: [{ line, before, after }] }));
    return respond({ stopReason: 'end_turn', usage: { inputTokens: 101, outputTokens: 24, totalTokens: 125 } });
  }
  if (role === 'learning-coach') {
    if (text.includes('接续上轮正文，只返回组件 demo')) {
      chunk(text.includes('不允许使用 fetch') ? '<button>交互课</button>'
        : '<button onclick="fetch(this.value)">待修正</button>');
      return respond({ stopReason: 'end_turn' });
    }
    if (text.includes('继续原任务，已读材料无需再次索取')) return respond({ stopReason: 'max_tokens' });
    if (text.includes('上一稿超长')) {
      chunk(JSON.stringify({ markdown: '---\ntitle: 课0\ngoal: 目标\n---\n\n## 讲解\n\n写一个函数。\n\n::: interactive demo\n:::\n\n::: quiz 读懂 锚点：函数\n:::\n' }));
      return respond({ stopReason: 'end_turn' });
    }
    const input = JSON.parse(text.split('\n').at(-1));
    if (input.lesson?.objective === '交互演示') {
      chunk(JSON.stringify({ references: ['interactive-design', 'interactive-examples/graph'] }));
      return respond({ stopReason: 'end_turn' });
    }
    if (input.mode === 'repair') {
      chunk(JSON.stringify({ markdown: input.markdown.replace('写一个函数。', '写一个简单函数。') }));
      return respond({ stopReason: 'end_turn' });
    }
    const interactive = input.mode !== 'rewrite' && (input.lesson?.objective === '测试中止' || input.plan || input.lesson?.objective === '目标');
    chunk(JSON.stringify({ components: interactive ? { demo: '<button>保留组件</button>' } : undefined,
      markdown: '---\ntitle: ' + (input.plan?.title || '课0')
      + '\ngoal: 目标\n---\n\n## 讲解\n\n写一个函数。\n\n' + (interactive ? '::: interactive demo\n:::\n\n' : '')
      + '::: quiz 理解 锚点：函数\n:::\n' }));
  } else if (role === 'practice-evaluator') {
    if (text.includes('测试中止') && !fs.existsSync('attempted')) {
      fs.writeFileSync('attempted', '1');
      return;
    }
    chunk('已完成评审。\n');
    chunk(JSON.stringify({ ready: !text.includes('模拟拒签'), role, summary: '评审核对',
      quiz: { 函数: [{ kind: text.includes('模拟局部返修') ? '未知题型' : '客观题', q: '什么是函数', opts: ['a', 'b'], ans: 0, why: 'w' }] } }));
  } else if (role === 'coach' && text.includes('本次只拟定独立补课方案')) {
    chunk(JSON.stringify({ title: '补函数', objective: '目标', outline: '讲解', practice: '练习' }));
  } else {
    chunk('第一段');
    if (text.endsWith('等待停止')) return;
    if (text.endsWith('模拟截断')) return respond({ stopReason: 'max_tokens' });
    return setTimeout(() => {
      chunk('，第二段。');
      const usage = { inputTokens: 119, outputTokens: 9, totalTokens: 128 };
      send({ method: 'session/update', params: { sessionId, update: {
        sessionUpdate: 'usage_update', used: 256, size: 1024, _meta: { antigravity: { turnUsage: usage } },
      } } });
      respond({ stopReason: 'end_turn', usage });
    }, 420);
  }
  respond({ stopReason: 'end_turn', usage: { inputTokens: 101, outputTokens: 24, totalTokens: 125 } });
});
