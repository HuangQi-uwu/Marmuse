import { removeTree } from './fixtures/fs-rm.mjs';
// Real-runtime regression tests. The supplied DSH installation is read-only.
// MARMUSE_DSH_PACKAGE=/absolute/path/to/@deepseek-ai/dsh \
// MARMUSE_DSH_EXPECTED_VERSION=0.2.0-rc.2 node --test scripts/tests/test_dsh_runtime.mjs
// Without MARMUSE_DSH_PACKAGE these tests skip; normal unit tests need no DSH.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

// 夹具：造一份最小科目（原有的原生工具探针要一个真工作区）。那是夹具不是套件，
// 所以住在 scripts/tests/fixtures/ 下——放根下会被 checks.mjs 的套件覆盖断言当成漏登记。
import { writeSubject } from './fixtures/tools.mjs';

const self = fileURLToPath(import.meta.url);
const project = path.resolve(process.env.MARMUSE_TEST_PLUGIN_ROOT || path.resolve(path.dirname(self), '../..'));
const runtime = process.env.MARMUSE_DSH_PACKAGE;
const marker = 'MARMUSE_RUNTIME_RESULT ';

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function redact(text) {
  return String(text).replace(/https?:\/\/[^\s<>"')]+/g, '[url]')
    .replace(/((?:token|authorization|secret)\s*[=:]\s*)[^\s,;]+/gi, '$1[redacted]');
}

function atLeastRelease(version, minor, patch) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  assert.ok(match, `Unrecognized DSH version: ${version}`);
  return Number(match[1]) > 0 || Number(match[2]) > minor ||
    Number(match[2]) === minor && Number(match[3]) >= patch;
}



/* ── 原生工具在**真 DSH** 里的注册与调用 ──────────────────────────────

   这一段验的是三件事，报告里也照这个口径写：

     1. 插件在真 DSH 里加载后，「学习模式」预设里那条工具面行
        （`marmuse-local/learning-preset`）把八个 `marmuse_*` 工具注册进**预设作用域**：
        在那条行自己的 `ctx.tools` 上按名字查得到，而且模型侧投影里只有一句话说明（没有参数表）；
        同时**反证**——profile 根上一个都不留；
        **读法必须带 scope**：`get(name, scope)` / `schemas(scope)`，省略 scope 读的是全局视图
        （`dsh-tools` 的 `view(scope)`），那会把它们误报成「没注册」；
     2. 直接走**真 dispatch**（含参数校验与输出契约校验）调 `marmuse_workspace_context` /
        `marmuse_validate_curriculum` / `marmuse_validate_lesson`，拿到结构化返回。
        这一步**先开一条真「学习模式」会话**（`openPresetAgent`）：工具在预设作用域里，
        而 `tools.execute` 要一条真 agent（权限策略读 `exec.agent.session`），光给 scope key 不行；
     3. 反证：越权读、越权写、无模型协商 —— 都通过真 dispatch 走一遍。

   **不验**的是「模型在真实会话里自己调了它」：那要花模型额度，默认门禁里不跑
   （`modelRequestsIssued: 0` 就是这条边界）。

   探针工作区造在隔离 HOME 里、并把 `DSH_HOME` 临时指过去——不碰 fixture 已经摆好的那些
   文件（`unchanged()` 会逐个字节比对它们）。 */
const STUDY_TOOL_NAMES = [
  'marmuse_workspace_context',
  'marmuse_validate_curriculum',
  'marmuse_validate_lesson',
  'marmuse_validate_pool',
  'marmuse_validate_handoff',
  'marmuse_renumber_lessons',
  'marmuse_apply_empty_reasons',
  'marmuse_learning_memory',
];

const PROBE_TOOLS = [
  { name: 'marmuse_probe_domain_read', declaration: { reads: ['workspace'] },
    body: 'read-pool' },
  { name: 'marmuse_probe_domain_write',
    declaration: { reads: ['progress'], writes: { progress: ['nodes/*/status'] } },
    body: 'write-mastery' },
];

// 0.2.2 起工具执行器换成了「一批调用」：`execute({calls:[{id,name,arguments}]})` 回
// `{results:[{callId,result}]}`；之前是单次 `{callId,name,arguments}` 直接回结果本身。
// 0.4 将批量执行并入 dsh-tools，同时兼容旧版独立执行器。
let batchToolDispatch = false;
let projectSchema;
function resolves(requireFromHost, name) {
  try { requireFromHost.resolve(name); return true; } catch { return false; }
}

function dispatch(tools, name, args = {}, agent) {
  const signal = new AbortController().signal;
  const callId = `marmuse-probe-${name}`;
  if (!batchToolDispatch) {
    return tools.execute({
      callId,
      name,
      arguments: args,
      signal,
      // 这里的 `agent` 必须是一条**真 agent**，不是 scope key（见 openPresetAgent）。
      ...agent === undefined ? {} : { agent },
    });
  }
  return tools.execute({
    calls: [{ id: callId, name, arguments: JSON.stringify(args) }],
    signal,
    ...agent === undefined ? {} : { agent },
  }).then((settled) => {
    assert.equal(settled.results.length, 1, '探针一次只发一个调用');
    return settled.results[0].result;
  });
}

/* ── 真 dispatch 要一条真会话 ────────────────────────────────────────

   工具搬进「学习模式」预设作用域之后，**调用**它们需要一个真 agent，光有 scope key 不够：
   宿主的 `tools.execute` 把 `exec.agent.session` 交给权限策略（`dsh-tools/lib/index.js` 的
   `policy.resolve(exec.agent === void 0 ? {} : { session: exec.agent.session })`），而预设那条
   **常驻挂载**的 scope key 是个光杆对象（`dsh-agent-preset-registry/lib/index.js` 的
   `const key = {}`）——没有 `.session`，拿它当 `exec.agent` 会在权限层抛
   `Cannot read properties of undefined (reading 'id')`。探针必须传入已绑定会话的 agent。

   开会话照 `lib/ask/session.ts`（宿主 `createWebhookSession` 的同一形状）：读部署默认模型 →
   解析预设 id → 建会话并在 `setup` 里 `mountPreset(agentCtx, presetId)`（`mount` 把这条 agent 的
   scope 挂进预设那条常驻挂载的**子级**，所以预设作用域里的工具对它可见）→ 从回执或注册表拿那条
   agent。**一条模型请求都不发**：这里要的只是一个真身份（`modelRequestsIssued` 仍是 0）。 */
async function openPresetAgent(app, workspace, id) {
  const agents = app.ctx.get('agents');
  const presets = app.ctx.get('agentPresets');
  assert.ok(typeof agents?.create === 'function', '这个宿主没把 agents 服务交给探针');
  assert.ok(typeof presets?.resolve === 'function' && typeof presets?.mount === 'function',
    '这个宿主没把 agentPresets 服务交给探针');
  const preset = await presets.resolve(id);
  assert.equal(preset?.id, id);
  assert.equal(preset.broken, undefined);
  const presetId = preset.id;
  // 部署默认模型：建会话要 provider/model（与 lib/ask/session.ts 同一条口径）。探针一次请求都
  // 不发，所以宿主没配默认模型时不拦——那是探针的隔离 HOME，本来也不该有凭据。
  let agentOptions;
  try {
    const selection = app.ctx.get('agentDefaultModel')?.currentSelection?.();
    if (typeof selection?.provider === 'string' && selection.provider.trim() !== ''
      && typeof selection?.model === 'string' && selection.model.trim() !== '') {
      agentOptions = { provider: selection.provider, model: selection.model };
    }
  } catch { agentOptions = undefined; }
  const sessionId = id + '-probe';
  const handle = await agents.create({
    sessionId,
    meta: { cwd: workspace, agentPreset: presetId },
    ...agentOptions === undefined ? {} : { agentOptions },
    setup: async (agentCtx) => { await presets.mount(agentCtx, presetId); },
  });
  const agent = handle?.agent ?? agents.get?.(sessionId);
  assert.ok(agent, id + ' 未返回会话实例');
  return agent;
}

function textOf(result) {
  return (result.content || []).map((block) => block.text ?? '').join('\n');
}

async function probeNativeTools(app, home, presetTools, presetScope) {
  // ① 反证：profile 根上一个 Marmuse 工具都不留
  // 这里的 `app.ctx.tools.get(name)` **不带 scope**，读的正是全局视图——判据就落在这上面。
  const leaked = STUDY_TOOL_NAMES.filter((name) => app.ctx.tools.get(name) !== undefined);
  assert.deepEqual(leaked, [], `这些原生工具不该注册在 profile 根上：${leaked.join('、')}`);

  // ── 隔离的探针工作区 ──────────────────────────────────────────────────
  const root = fs.mkdtempSync(path.join(home, 'marmuse-probe-'));
  const probeDsh = path.join(root, '.dsh');
  const probeWorkspace = path.join(root, '学习资料');
  fs.mkdirSync(probeDsh, { recursive: true });
  fs.mkdirSync(probeWorkspace, { recursive: true });
  // 安装器写的形态：一行注释 + JSON 对象（JSON 也是合法 YAML）；下面原生加载那段要按同样形态读回来
  fs.writeFileSync(path.join(probeDsh, 'marmuse-config.yaml'),
    `# Marmuse 学习工作区与引擎项目定位\n${JSON.stringify({ workspace: probeWorkspace }, null, 2)}\n`);
  writeSubject(probeWorkspace, 'demo');
  // 验证角色积累不进入摘要。
  fs.writeFileSync(path.join(probeWorkspace, '.learning', 'MEMORY.yaml'),
    ['积累:', '  探针: 这份工作区是探针造的。', ''].join('\n'));

  const previousDshHome = process.env.DSH_HOME;
  process.env.DSH_HOME = probeDsh;
  // 真 dispatch 要一条真「学习模式」会话（见 openPresetAgent 那段）：工作区先造好再建会话，
  // 会话的 `meta.cwd` 就是它。
  const agent = await openPresetAgent(app, probeWorkspace, 'marmuse-learning');
  // ② 学习模式预设作用域里八个工具按名字都查得到。老宿主给的是预设那一层的 tools + scope；
  //    0.2.1 起没有那个公开句柄，改看这条会话：`view(agent)` 把链上各层合成一份，
  //    模型拿到的就是它（`schemas(agent)`）。
  const tools = presetTools ?? app.ctx.tools;
  const scope = presetScope ?? agent;
  const missing = STUDY_TOOL_NAMES.filter((name) => !tools.get(name, scope));
  assert.deepEqual(missing, [], `这些原生工具没注册：${missing.join('、')}`);

  // 模型真正看到的那一份：只白名单 name / description / parameters，且说明只有一句
  const schemas = typeof tools.schemas === 'function'
    ? tools.schemas(scope)
    : tools.getAll(scope).map(tool => projectSchema(tool, false));
  const exposed = schemas.filter((schema) => STUDY_TOOL_NAMES.includes(schema.name));
  assert.equal(exposed.length, STUDY_TOOL_NAMES.length, '八个工具都要出现在模型侧投影里');
  for (const schema of exposed) {
    assert.deepEqual(Object.keys(schema).sort(), ['description', 'name', 'parameters'],
      `${schema.name} 的模型侧投影多了字段`);
    assert.ok(!schema.description.includes('\n'), `${schema.name} 的说明里有换行`);
  }
  const outcome = {};
  try {
    // 使用真实答疑预设读取临时课件，不连接在线模型。
    const qa = await openPresetAgent(app, probeWorkspace, 'marmuse-qa');
    assert.ok(app.ctx.tools.get('marmuse_lesson_read', qa));
    assert.equal(app.ctx.tools.get('marmuse_validate_curriculum', qa), undefined);
    const { registerQaCapability } = await import(pathToFileURL(path.join(project, 'lib/workspace/qa-capability.ts')).href);
    registerQaCapability('marmuse-qa-probe', probeWorkspace, 'demo');
    const qaLesson = await dispatch(app.ctx.tools, 'marmuse_lesson_read', { node: 'var' }, qa);
    assert.equal(qaLesson.isError, false, textOf(qaLesson));
    assert.equal(qaLesson.value.found, true, qaLesson.value.reason);
    assert.ok(qaLesson.value.markdown.includes('变量'));

    // ① 工作区摘要（结构化，不是 exit code）
    const context = await dispatch(tools, 'marmuse_workspace_context', {}, agent);
    assert.equal(context.isError, false, textOf(context));
    const summary = context.value;
    assert.equal(summary.workspace.path, probeWorkspace);
    assert.match(summary.workspace.today, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(summary.subjects.map((subject) => subject.slug), ['demo']);
    assert.deepEqual(summary.subjects[0].nodes.map((node) => node.id), ['var', 'fn']);
    assert.equal(summary.subjects[0].current.id, 'var');
    assert.ok(summary.capabilities && summary.capabilities.model, '摘要里要带可用能力');
    outcome.workspaceContext = {
      path: summary.workspace.path,
      today: summary.workspace.today,
      timeZone: summary.workspace.timeZone,
      subjects: summary.subjects.map((subject) => ({
        slug: subject.slug, nodes: subject.nodes.length, current: subject.current.id,
      })),
      model: summary.capabilities.model,
    };

    // ①′ 原有的原生安装断言不在这里：安装是 **runProfile 里插件 apply 触发的**，写的是 profile 的
    //     DSH_HOME。探针不碰真实 DSH HOME，所以由 harness（外层测试）读那份配置逐条断言。

    // ② 两个校验器也走真 dispatch：参数校验 + 输出契约（含嵌套 oneOf）都由宿主盖章
    const curriculum = await dispatch(tools, 'marmuse_validate_curriculum', { paths: ['demo'] }, agent);
    assert.equal(curriculum.isError, false, textOf(curriculum));
    assert.equal(curriculum.value.blocking, false, textOf(curriculum));
    assert.deepEqual(curriculum.value.reports.map((report) => report.kind),
      ['curriculum', 'progress', 'subject']);
    const lesson = await dispatch(tools, 'marmuse_validate_lesson', { paths: ['demo/lessons/0001-var.md'] }, agent);
    assert.equal(lesson.isError, false, textOf(lesson));
    assert.equal(lesson.value.reports[0].node.id, 'var');
    assert.deepEqual(lesson.value.reports[0].anchors.map((anchor) => anchor.resolution), ['resolved']);
    outcome.validators = {
      curriculum: curriculum.value.summary,
      lesson: lesson.value.reports[0].summary,
    };

    // ③ 反证：越权读 / 越权写 —— 注册两个**故意越权**的探针工具，走真 dispatch
    const toolsModule = await import(pathToFileURL(path.join(project, 'lib/tools/index.ts')).href);
    for (const probe of PROBE_TOOLS) {
      const definition = toolsModule.defineStudyTool({ get: () => undefined }, {
        name: probe.name,
        description: '探针：故意越权，用来验 guard 在真宿主里真的抛。',
        parameters: { type: 'object', additionalProperties: false, properties: {} },
        output: {
          schema: { type: 'object', additionalProperties: false, properties: {} },
          render: () => [],
        },
        reads: probe.declaration.reads,
        writes: probe.declaration.writes,
        execute: async (_args, run) => {
          if (probe.body === 'read-pool') run.access.read('pool');
          else run.access.write('progress', 'nodes/0/mastery', () => '不该发生');
          return {};
        },
      });
      app.ctx.tools.register(definition);
      const result = await dispatch(app.ctx.tools, probe.name);
      assert.equal(result.isError, true, `${probe.name} 越权居然成功了`);
      assert.match(textOf(result), /DOMAIN_VIOLATION/, textOf(result));
      outcome[probe.body === 'read-pool' ? 'domainReadViolation' : 'domainWriteViolation'] =
        textOf(result).split('\n')[0].slice(0, 160);
    }

    // ④ 无模型协商：requires:['model'] 的工具在**没有 llm 服务**的上下文里不跑 body
    let ran = false;
    const requiresModel = toolsModule.defineStudyTool({ get: () => undefined }, {
      name: 'marmuse_probe_requires_model',
      description: '探针：声明要模型，用来验无模型时的协商形状。',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: {
        schema: {
          type: 'object', additionalProperties: false, required: ['ran'],
          properties: { ran: { type: 'boolean' } },
        },
        render: () => [],
      },
      reads: [],
      requires: ['model'],
      execute: async () => { ran = true; return { ran: true }; },
    });
    app.ctx.tools.register(requiresModel);
    const negotiated = await dispatch(app.ctx.tools, 'marmuse_probe_requires_model');
    assert.equal(negotiated.isError, false, textOf(negotiated));
    assert.equal(negotiated.value.available, false);
    assert.equal(typeof negotiated.value.reason, 'string');
    assert.equal(ran, false, '没有模型时 body 一行都不许跑');
    outcome.modelNegotiation = negotiated.value;
  } finally {
    if (previousDshHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousDshHome;
    removeTree(root);
  }
  return outcome;
}

/* ── 文件监听与变更推送在**真 DSH** 里的两条路 ────────────────────────

   监听在插件 apply 时解析学习工作区（`~/.dsh/marmuse-config.yaml`），所以下面这份
   探针工作区必须**先**造好、**再**启动真 DSH。只在「原生安装 + web profile」这个
   真会加载插件的组合里造它——别的场景有自己的配置断言，别去碰（migrated 用例要逐字节比对）。

   验的三件事：
     1. 生产路（`ctx.webServer.register` 的 exact 路由）在**真 webServer** 上能建起来，
        而且没有会话时必须 401——这条路不在 /api 围栏里，认证是自己判的；
     2. 兼容退路（`connection.fetch.register` 返回一个 body 没写完的 Response，挂在 /api 下）
        也能建起 SSE：先用宿主打印的那条 URL 换会话 cookie，再读到建连问候；
     3. 改一个课件文件 / 新建一个科目 → 通知真的推过来（`{kind:'changed',domains,at,seq}`）。

   **不验**：浏览器里的 EventSource（那要真浏览器）。页面侧的接线由
   scripts/tests/test_watch_client.mjs 拿同一份 .build/dsh/client.js 在 VM 里跑过。
   `modelRequestsIssued: 0` 这条边界不变。 */
function prepareWatchWorkspace(home) {
  // 工作区用**夹具那一个**（MARMUSE_WORKSPACE）：插件 apply 时跑的 installPayload 会按
  // 环境变量重写 marmuse-config.yaml，另行造一个目录只会让监听盯错地方。
  const workspace = fs.realpathSync(process.env.MARMUSE_WORKSPACE);
  assert.ok(inside(home, workspace), '监听探针的工作区要在隔离 HOME 里');
  const subject = writeSubject(workspace, 'demo');
  return { workspace, lesson: path.join(subject.lessonsDir, '0001-var.md') };
}

/** 一条 SSE 流：收帧 + 等到条件成立（读流本身也要有超时，别把整支探针吊死）。 */
function sseReader(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let cursor = 0;
  const notices = [];
  const harvest = () => {
    for (;;) {
      const start = text.indexOf('data: ', cursor);
      if (start < 0) return;
      const end = text.indexOf('\n\n', start);
      if (end < 0) return;
      const raw = text.slice(start + 'data: '.length, end);
      cursor = end + 2;
      try { notices.push(JSON.parse(raw)); } catch { /* 不是 JSON 的帧当没见过 */ }
    }
  };
  const pump = async (done, what, timeout = 8000) => {
    const deadline = Date.now() + timeout;
    for (;;) {
      harvest();
      if (done()) return;
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`等不到${what}：${JSON.stringify(text.slice(-300))}`);
      const chunk = await Promise.race([
        reader.read(),
        new Promise((resolve) => {
          const timer = setTimeout(() => resolve({ timedOut: true }), left);
          timer.unref?.();
        }),
      ]);
      if (chunk.timedOut) throw new Error(`等不到${what}（读流超时）：${JSON.stringify(text.slice(-300))}`);
      if (chunk.done) throw new Error(`流断了（在等${what}）`);
      text += decoder.decode(chunk.value, { stream: true });
    }
  };
  return {
    text: () => text,
    notices: () => notices.slice(),
    greeting: async (what) => { await pump(() => /: marmuse connected backend=/.test(text), what); return text; },
    waitForNotices: (count, what) => pump(() => notices.length >= count, what),
    close: () => reader.cancel(),
  };
}

/** 打开一条 SSE；路由是插件动态 import 之后才挂上的，所以前几秒允许 404。 */
async function openSse(url, headers, tries = 50) {
  let last = 0;
  for (let attempt = 0; attempt < tries; attempt++) {
    const response = await fetch(url, { headers: { accept: 'text/event-stream', ...headers } });
    if (response.status === 200) return sseReader(response);
    last = response.status;
    try { await response.body?.cancel(); } catch { /* 丢掉这个响应体 */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${url} 一直不是 200（最后是 ${last}）`);
}

async function probeWatch(app, probe) {
  const connection = app.ctx.get('connection');
  const origin = `http://127.0.0.1:${app.ctx.get('webServer').port}`;

  // 宿主打印的那条 URL 自带一次性 token；换出会话 cookie，之后按正常浏览器的方式请求 /api
  const entries = [];
  if (typeof connection.authenticatedUrl !== 'function') {
    app.ctx.emit(app.ctx.get('webServer'), 'webserver/entry-url', origin + '/', entries);
  }
  const entry = entries.find(item => item.open)?.url ?? connection.authenticatedUrl?.(origin + '/');
  assert.ok(entry && new URL(entry).origin === origin, '宿主未提供本地 Web 入口');
  const authorized = await fetch(entry, { redirect: 'manual' });
  const cookie = (authorized.headers.getSetCookie?.() ?? [])
    .map((value) => value.split(';')[0]).join('; ');
  assert.ok(cookie, '换不到浏览器会话 cookie');
  try { await authorized.body?.cancel(); } catch { /* 只是拿 Set-Cookie */ }

  const watchModule = await import(pathToFileURL(path.join(project, 'lib/watch/index.ts')).href);
  // 单独挂一个强制兼容探针：生产 /api 入口会重定向到当前可用的 /plugins 路由。
  const compatProbePath = '/api/marmuse/events-compat-probe';
  const disposeApi = watchModule.registerWatchChannel({
    get: (name) => (name === 'connection' ? app.ctx.get(name) : undefined),
  }, { route: 'connection', path: compatProbePath });

  const api = await openSse(`${origin}${compatProbePath}`, { cookie });
  const fallback = await openSse(`${origin}/plugins/marmuse/events`, { cookie });
  try {
    const redirected = await fetch(`${origin}/api/marmuse/events`, {
      headers: { cookie }, redirect: 'manual',
    });
    assert.equal(redirected.status, 307);
    assert.equal(redirected.headers.get('location'), '/plugins/marmuse/events');

    // 默认路由不在 /api 围栏里：没有会话必须自己拒。
    const denied = await fetch(`${origin}/plugins/marmuse/events`);
    assert.equal(denied.status, 401, '默认路由没有会话时该 401');
    try { await denied.body?.cancel(); } catch { /* 只要状态码 */ }

    const apiGreeting = await api.greeting('/api 建连问候');
    await fallback.greeting('默认路由建连问候');

    // ① 改一个课件文件：两条通道都该收到通知。
    // 监听是**异步**起来的（扫盘 + 每个目录等 chokidar ready），改动恰好落在观察者挂好之前时
    // 那一条不补发（宿主自己的 HMR 也是靠重扫/重连兜底）。所以这里「改到收到为止，最多三次」，
    // 顺手把用了第几次记进结果——如果每次都要第二次才收到，说明就绪窗口还偏长。
    let attempt = 0;
    let lessonNotice = null;
    while (lessonNotice === null && attempt < 3) {
      attempt += 1;
      fs.appendFileSync(probe.lesson, `\n探针改动第 ${attempt} 次。\n`);
      try { await api.waitForNotices(1, '/api 上「课件变了」的通知', 3000); } catch { /* 再试一次 */ }
      lessonNotice = api.notices()[0] ?? null;
    }
    assert.ok(lessonNotice, '改了三次课件文件，一条通知都没收到');
    await fallback.waitForNotices(1, '默认路由上「课件变了」的通知', 3000);
    assert.equal(lessonNotice.kind, 'changed');
    assert.deepEqual(lessonNotice.domains, ['lesson'], JSON.stringify(lessonNotice));
    assert.match(lessonNotice.at, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(Number.isSafeInteger(lessonNotice.seq), true);

    // 监听是**异步**起来的（扫盘 + 逐个挂观察者），所以建连问候可能是「那一刻」的旧标签。
    // 收到通知说明它确实在跑；这时再连一条，读到的 backend 才是结论。
    const settled = await openSse(`${origin}/plugins/marmuse/events`, { cookie });
    const settledGreeting = await settled.greeting('复核问候');
    await settled.close();
    const backend = /backend=([^\s]+)/.exec(settledGreeting)[1];

    // ② 外层新建一个科目：阅读端要能自动看见（这里验通知，页面侧的重取在 test_watch_client.mjs）
    writeSubject(probe.workspace, 'brand-new');
    await api.waitForNotices(2, '「新建科目」的通知');
    const all = api.notices();
    assert.equal(all.some((notice) => notice.domains.includes('subjects')), true,
      `没有一条通知说「科目层变了」：${JSON.stringify(all)}`);
    assert.equal(all.every((notice) => notice.seq > lessonNotice.seq || notice === lessonNotice), true,
      'seq 要单调递增');

    return {
      backend,
      apiGreeting: apiGreeting.split('\n')[0],
      settledGreeting: settledGreeting.split('\n')[0],
      lessonNotice,
      attempts: attempt,
      notices: all,
      fallbackNotices: fallback.notices(),
      unauthorizedFallback: denied.status,
    };
  } finally {
    await api.close().catch(() => {});
    await fallback.close().catch(() => {});
    await disposeApi?.();
  }
}

async function probe() {
  const stdout = process.stdout.write.bind(process.stdout);
  const quiet = (_chunk, encoding, callback) => {
    const done = typeof encoding === 'function' ? encoding : callback;
    if (done) queueMicrotask(done);
    return true;
  };
  // Web startup prints an access-token URL; only emit our explicit result.
  // Marmuse 自己的警告先收下来（排查用：注册失败时它只说一行，看不见就只能猜）。
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => {
    warnings.push(args.map((value) => String(value)).join(' '));
    originalWarn.apply(console, args);
  };
  process.stdout.write = quiet;
  process.stderr.write = quiet;
  const timer = setTimeout(() => {
    stdout(`${marker}${JSON.stringify({ ok: false, error: 'Runtime probe timed out after 45 seconds' })}\n`);
    process.exit(2);
  }, 45000);
  let app;
  let result;
  try {
    assert.ok(runtime && path.isAbsolute(runtime), 'MARMUSE_DSH_PACKAGE must be absolute');
    const temporary = fs.realpathSync(os.tmpdir());
    const home = fs.realpathSync(os.homedir());
    const dshHome = fs.realpathSync(process.env.DSH_HOME);
    assert.ok(inside(temporary, home), 'Refusing to use a non-temporary HOME');
    assert.ok(inside(home, dshHome), 'DSH_HOME must be inside the isolated HOME');
    assert.ok(inside(home, fs.realpathSync(process.env.MARMUSE_WORKSPACE)), 'Workspace must be isolated');
    process.chdir(home);

    const manifest = JSON.parse(fs.readFileSync(path.join(runtime, 'package.json'), 'utf8'));
    const requireRuntime = createRequire(path.join(runtime, 'package.json'));
    const fromRuntime = name => import(pathToFileURL(requireRuntime.resolve(`@deepseek-ai/${name}`)).href);
    const toolModule = await fromRuntime('dsh-tools');
    projectSchema = toolModule.projectToolSchema;
    batchToolDispatch = resolves(requireRuntime, '@deepseek-ai/dsh-tool-executor-native')
      || typeof toolModule.ToolBatchExecutionError === 'function';
    const publicBoot = path.join(runtime, 'lib/profile-boot.js');
    const bootFile = fs.existsSync(publicBoot) ? publicBoot : path.join(runtime, 'lib',
      fs.readdirSync(path.join(runtime, 'lib')).find(file => /^profile-boot-.+\.js$/.test(file)));
    const bootExports = await import(pathToFileURL(bootFile).href);
    const runProfile = bootExports.runProfile || Object.values(bootExports).find(value => typeof value === 'function' && value.name === 'runProfile');
    assert.equal(typeof runProfile, 'function', 'The installed DSH must expose runProfile');
    const [{ loadLayeredEnv, loadProfileDirectory }, registry] = await Promise.all([
      fromRuntime('dsh-app-boot'), fromRuntime('dsh-agent-preset-registry'),
    ]);
    const profileName = process.env.MARMUSE_RUNTIME_PROFILE || 'web';
    // 监听探针要先有一份「插件加载时就存在」的学习工作区（监听在 apply 时解析配置）
    const watchProbe = process.env.MARMUSE_RUNTIME_SCENARIO === 'native' && profileName === 'web'
      ? prepareWatchWorkspace(home) : null;
    app = await runProfile({
      environment: loadLayeredEnv('marmuse-runtime-regression', home), profile: profileName, patchFiles: [],
      // Desktop owns this profile and supplies it directly to runProfile.
      ...(profileName === 'desktop' ? { resolvedProfile: {
        profile: loadProfileDirectory('dsh', path.join(dshHome, 'profiles', profileName), path.join(runtime, 'package.json')),
        installAnchor: path.join(runtime, 'package.json'),
      } } : {}),
      args: ['--host', '127.0.0.1', '--port', '0', '--no-open'],
    });
    assert.ok(app.ctx.get('webServer')?.port > 0, 'Web must listen on an ephemeral port');
    let presetTools;
    let presetScope;

    const nativeEntries = [...app.ctx.loader.entries()].filter(entry => entry.options.name === 'marmuse-local');
    assert.equal(nativeEntries.length, 1);
    assert.equal(nativeEntries[0].fiber?.state, 2, 'Native entry must remain Active');
    const roster = await app.ctx.agentPresets.list();
    const standard = await app.ctx.agentPresets.resolve('standard');
    assert.equal(standard.broken, undefined, 'Standard mode must remain usable');
    assert.equal(roster.filter(preset => preset.id === 'marmuse-learning').length, 0);
    assert.ok(!roster.some(preset => preset.id === 'marmuse-qa'));
    assert.equal((await app.ctx.agentPresets.resolve('marmuse-qa')).broken, undefined);
    {
      const preset = await app.ctx.agentPresets.resolve('marmuse-learning');
      assert.equal(preset.broken, undefined);
      const workflowName = '@deepseek-ai/dsh-workflow-ptc';
      const hasWorkflow = resolves(requireRuntime, workflowName);
      // 0.2.1 起注册表不再导出 `livePresetMounts`（0.2.0-rc.2 还有）。新宿主改读服务自己的
      // `compositionInventory()`：每行带 `moduleName` 与 `fiberState`（2 = Active），就是宿主
      // 给界面看的那份，断言的是同一件事。`resolve()` 已经给出 `broken`，行列状态只是复核。
      if (typeof registry.livePresetMounts === 'function') {
        const mounts = registry.livePresetMounts(app.ctx.fiber).filter(mount => mount.presetId === 'marmuse-learning');
        assert.equal(mounts.length, 1, 'There must be exactly one learning composition');
        assert.deepEqual(await registry.auditRows(mounts[0].tree), { failed: [], pending: [] });
        const workflow = [...mounts[0].tree.entries()].find(entry => entry.options.name === workflowName);
        assert.equal(workflow?.fiber?.state === 2, hasWorkflow, '工作流激活状态应与宿主能力一致');
        // 那条工具面行**只在原生安装时加**——声明式安装下本包不在 profile 里，模块解析不到，
        // 而一行起不来会让整条预设 broken（真 DSH 里验过）。所以按插件是否真的加载来判。
        if (nativeEntries.length === 1 && !nativeEntries[0].disabled) {
          const toolsEntry = [...mounts[0].tree.entries()]
            .find(entry => entry.options.name === 'marmuse-local/learning-preset');
          assert.ok(toolsEntry, '「学习模式」预设里要有那条工具面行（marmuse-local/learning-preset）');
          assert.equal(toolsEntry.fiber?.state, 2, '那条工具面行要 Active');
          presetTools = toolsEntry.fiber?.ctx?.get?.('tools');
          // 那条行自己的 scope：`view(scope)` 把「全局层 + 链上每个祖先层 + own」合起来看，
          // 所以从这一层读才读得到它注册的八个工具（从全局视图读永远是空的）。
          const { scopeOf } = await fromRuntime('dsh-scope');
          presetScope = scopeOf(toolsEntry.fiber?.ctx) ?? scopeOf(mounts[0].fiber?.ctx);
        }
      } else {
        const compositions = (await app.ctx.agentPresets.compositionInventory())
          .filter(item => item.id === 'marmuse-learning');
        assert.equal(compositions.length, 1, 'There must be exactly one learning composition');
        const workflow = compositions[0].rows.find(row => row.moduleName === workflowName);
        assert.equal(workflow?.fiberState === 2, hasWorkflow, '工作流激活状态应与宿主能力一致');
        // 新宿主不再公开「预设那一层」的句柄；原生工具换到**会话作用域**里读——
        // 模型看到的那份正是 `schemas(agent)`，由下面 probeNativeTools 建起来的那条会话给。
        if (nativeEntries.length === 1 && !nativeEntries[0].disabled) {
          const toolsRow = compositions[0].rows
            .find(row => row.moduleName === 'marmuse-local/learning-preset');
          assert.ok(toolsRow, '「学习模式」预设里要有那条工具面行（marmuse-local/learning-preset）');
          assert.equal(toolsRow.fiberState, 2, '那条工具面行要 Active');
        }
      }
    }
    // 原生工具在真 DSH 里的注册与调用。
    //
    const pluginLoaded = nativeEntries.length === 1 && !nativeEntries[0].disabled;
    const nativeTools = pluginLoaded
      ? await probeNativeTools(app, home, presetTools, presetScope) : null;
    // 监听与推送（两条路）——同样只在插件真的加载了的时候跑
    const watch = watchProbe && pluginLoaded
      ? await probeWatch(app, watchProbe) : null;
    result = { ok: true, version: manifest.version, webStarted: true,
      learningPresets: roster.filter(preset => preset.id === 'marmuse-learning').length,
      learningReady: true, modelRequestsIssued: 0,
      ...nativeTools === null ? {} : { nativeTools },
      ...watch === null ? {} : { watch },
      marmuseWarnings: warnings.filter((text) => text.includes('Marmuse')).slice(0, 5) };
  } catch (error) {
    process.exitCode = 1;
    result = { ok: false, error: redact(error.stack || error),
      marmuseWarnings: warnings.filter((text) => text.includes('Marmuse')).slice(0, 5) };
  } finally {
    // 结果**先**同步写到 fd 1，再去收尾。0.2.2 起 desktop 档位只由 Electron 应用独占
    // （CLI 直接 boot 会报 "profile "desktop" is managed exclusively by the Electron application"），
    // 探针用 `resolvedProfile` 绕过了那道检查，但宿主自己的 shutdown 收不了尾、5s 后
    // `forceExit`——marker 若排在它后面就永远发不出去，桌面档位那条会一直「Probe produced no result」。
    // 结果本身已经算完，收尾失败只影响退出码，不影响 marker 里的判据。
    fs.writeSync(1, `${marker}${JSON.stringify(result)}\n`);
    try {
      if (app) await app.shutdown.shutdown(process.exitCode || 0);
    } catch (error) {
      process.exitCode = 1;
    }
    clearTimeout(timer);
  }
}

function fixture(t, scenario, profileName = 'web') {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-runtime-'));
  t.after(() => removeTree(temporary));
  const home = path.join(temporary, "家 O'Brien");
  const dshHome = path.join(home, '.dsh');
  const profile = path.join(dshHome, 'profiles', profileName);
  const workspace = path.join(home, '学习资料');
  fs.mkdirSync(profile, { recursive: true });
  fs.mkdirSync(workspace, { recursive: true });
  const env = {};
  for (const name of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'ComSpec', 'PATHEXT', 'TMP', 'TEMP', 'TMPDIR',
    'LANG', 'LC_ALL', 'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH']) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  Object.assign(env, { HOME: home, USERPROFILE: home, DSH_HOME: dshHome, MARMUSE_WORKSPACE: workspace,
    XDG_CONFIG_HOME: path.join(home, '.config'), XDG_CACHE_HOME: path.join(home, '.cache'),
    DSH_TELEMETRY_DISABLED: '1', MARMUSE_DSH_PACKAGE: path.resolve(runtime), MARMUSE_RUNTIME_SCENARIO: scenario,
    MARMUSE_RUNTIME_PROFILE: profileName, MARMUSE_TEST_PLUGIN_ROOT: project });
  const installed = path.join(profile, 'node_modules/marmuse-local');
  fs.mkdirSync(path.dirname(installed), { recursive: true });
  fs.symlinkSync(project, installed, process.platform === 'win32' ? 'junction' : 'dir');
  const manifest = path.join(profile, 'package.json');
  fs.writeFileSync(manifest, JSON.stringify({ name: 'marmuse-test-profile', private: true,
    dependencies: { 'marmuse-local': JSON.parse(fs.readFileSync(path.join(project, 'package.json'), 'utf8')).version },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'marmuse-local'] } } }, null, 2));
  const patch = path.join(profile, 'cordis.patch.yml');
  const unrelatedPatch = '# Existing unrelated plugin\n- insert:\n  - id: unrelated-disabled\n    name: "@local/not-installed"\n    disabled: true\n';
  fs.writeFileSync(patch, unrelatedPatch);
  const preserved = [path.join(dshHome, 'cordis.patch.yml'),
    path.join(dshHome, 'profiles/other/package.json'), path.join(dshHome, 'profiles/other/cordis.patch.yml')];
  preserved.unshift(path.join(profile, 'pnpm-lock.yaml'));
  for (const file of preserved) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, file.endsWith('package.json') ? '{"private":true,"custom":"keep"}\n'
      : file.endsWith('pnpm-lock.yaml') ? "lockfileVersion: '9.0'\nsettings: {}\n" : '# Keep this profile untouched\n[]\n');
  }
  if (fs.existsSync(manifest)) preserved.unshift(manifest);
  const before = preserved.map(file => fs.readFileSync(file));
  function unchanged() {
    preserved.forEach((file, index) => assert.deepEqual(fs.readFileSync(file), before[index], `${file} must remain unchanged`));
    assert.ok(fs.readFileSync(patch, 'utf8').startsWith(unrelatedPatch), 'Unrelated profile patch bytes must remain unchanged');
  }
  function runProbe(selectedRuntime = runtime, selectedScenario = scenario) {
    const result = spawnSync(process.execPath, [self, '--probe'], {
      env: { ...env, MARMUSE_DSH_PACKAGE: selectedRuntime, MARMUSE_RUNTIME_SCENARIO: selectedScenario },
      cwd: home, encoding: 'utf8', timeout: 60000, windowsHide: true,
    });
    const line = result.stdout?.split(/\r?\n/).find(text => text.startsWith(marker));
    assert.ok(line, redact(result.error?.message || result.stderr || 'Probe produced no result'));
    const outcome = JSON.parse(line.slice(marker.length));
    assert.equal(result.status, 0, JSON.stringify(outcome));
    assert.equal(outcome.ok, true, JSON.stringify(outcome));
    return outcome;
  }
  // 安装器写的是「一行 YAML 注释 + JSON 对象」；JSON 对象也是合法 YAML（lib/workspace/install.mjs）
  function settings() {
    const file = path.join(dshHome, 'marmuse-config.yaml');
    assert.ok(fs.existsSync(file), `${file} 必须在安装后存在`);
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^#[^\r\n]*\r?\n/, ''));
  }
  return { home, dshHome, workspace, patch, unchanged, runProbe, settings };
}

if (process.argv.includes('--probe')) {
  await probe();
} else if (!runtime) {
  test('real DSH integration (set MARMUSE_DSH_PACKAGE to enable)', { skip: true }, () => {});
} else {
  assert.ok(path.isAbsolute(runtime), 'MARMUSE_DSH_PACKAGE must be absolute');
  const metadata = JSON.parse(fs.readFileSync(path.join(runtime, 'package.json'), 'utf8'));
  assert.equal(metadata.name, '@deepseek-ai/dsh');
  if (process.env.MARMUSE_DSH_EXPECTED_VERSION) assert.equal(metadata.version, process.env.MARMUSE_DSH_EXPECTED_VERSION);
  test(`DSH ${metadata.version}: native entry keeps Web usable`, { timeout: 70000 }, t => {
    const f = fixture(t, 'native');
    const outcome = f.runProbe();
    assert.equal(outcome.learningPresets, 0);
    // 从零装一次（插件路径）——引擎就是已安装的包，~/.dsh/marmuse/ 不该出现
    const config = f.settings();
    assert.equal(fs.realpathSync(config.root), fs.realpathSync(project),
      `原生加载的 <root> 指向了 ${config.root}，不是包自身`);
    assert.deepEqual(config.installModes, { web: 'native' });
    assert.equal(fs.existsSync(path.join(f.dshHome, 'marmuse', 'engine')), false,
      '原生加载不许往 ~/.dsh/marmuse/engine 写源码树副本');
    assert.equal(fs.existsSync(path.join(f.dshHome, 'marmuse', 'scripts')), false,
      '原生加载不许往 ~/.dsh/marmuse/ 写源码树副本');
    assert.equal(fs.existsSync(path.join(f.dshHome, 'marmuse', 'lib')), false,
      '原生加载不许往 ~/.dsh/marmuse/ 写源码树副本');
    // 原生加载的引擎就是包自身：技能、预设、schema 与数据骨架都在包里
    assert.equal(fs.existsSync(path.join(config.root, 'preset', 'learning', 'agent.cordis.yml')), true);
    assert.equal(fs.existsSync(path.join(config.root, 'preset', 'skills', 'learning-system', 'SKILL.md')), true);
    // ① 插件在真 DSH 里加载后，八个原生工具注册得上、body 调得动、越权会抛
    const tools = outcome.nativeTools;
    assert.ok(tools, `原生工具探针没跑：${JSON.stringify(outcome.marmuseWarnings || [])}`);
    const probe = path.dirname(tools.workspaceContext.path);
    assert.equal(path.dirname(probe), fs.realpathSync(f.home));
    assert.match(path.basename(probe), /^marmuse-probe-/);
    assert.equal(path.basename(tools.workspaceContext.path), '学习资料');
    assert.match(tools.workspaceContext.today, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(tools.workspaceContext.subjects, [{ slug: 'demo', nodes: 2, current: 'var' }]);
    assert.match(tools.domainReadViolation, /DOMAIN_VIOLATION/);
    assert.match(tools.domainWriteViolation, /DOMAIN_VIOLATION/);
    assert.equal(tools.modelNegotiation.available, false);
    assert.equal(typeof tools.modelNegotiation.reason, 'string');
    // 文件监听与变更推送（两条路）在真 DSH 里的实测
    const watch = outcome.watch;
    assert.ok(watch, `监听探针没跑：${JSON.stringify(outcome.marmuseWarnings || [])}`);
    assert.equal(watch.backend, 'fs-service', 'web 组合里有 ctx.fs，该走宿主的 watch');
    assert.match(watch.lessonNotice.at, /^\d{4}-\d{2}-\d{2}T/, 'at 是 ISO 时刻');
    assert.ok(watch.attempts >= 1 && watch.attempts <= 3, `就绪窗口偏长：第 ${watch.attempts} 次改动才收到`);
    assert.equal(watch.notices.some((notice) => notice.domains.includes('subjects')), true,
      '新建科目要推出一条「科目层变了」的通知');
    assert.match(watch.apiGreeting, /^: marmuse connected backend=/);
    assert.deepEqual(watch.lessonNotice.domains, ['lesson']);
    assert.equal(watch.lessonNotice.kind, 'changed');
    assert.equal(watch.fallbackNotices.length >= 1, true, '退路（webServer 精确路由）也要收到通知');
    assert.equal(watch.unauthorizedFallback, 401, '退路没会话时必须自己拒');
    f.unchanged();
  });
  if (atLeastRelease(metadata.version, 2, 0)) {
    test('Desktop 原生插件隐藏两种身份并保留学习数据', { timeout: 70000 }, t => {
      const f = fixture(t, 'native', 'desktop');
      const learningData = path.join(f.workspace, 'keep.txt');
      fs.writeFileSync(learningData, 'existing learning data');
      const outcome = f.runProbe();
      assert.equal(outcome.learningPresets, 0);
      assert.equal(outcome.learningReady, true);
      assert.match(outcome.nativeTools.domainReadViolation, /DOMAIN_VIOLATION/);
      assert.equal(fs.readFileSync(learningData, 'utf8'), 'existing learning data');
      f.unchanged();
    });
  }
}
