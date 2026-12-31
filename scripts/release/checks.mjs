// Keep CI's functional suites explicit so optional audits do not grow the gate.
// 「显式」的代价是新增套件会静默地永远不跑——所以下面有一条覆盖断言兜着。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

// 支持文件与「按需手动跑」的脚本：新增套件要么接进某个组或 package.json 的按需入口，
// 要么明确登记到这里——不登记就会在下面报出来，不再有第三种「谁也不跑」的状态。
// browser/harness.mjs 是浏览器套件共用的骨架（探测二进制 + CDP + summary.json），自己不是套件。
const SUPPORT_FILES = new Set(['README.md', 'browser/harness.mjs']);
const MANUAL_ONLY = new Set([]);

function suiteFiles() {
  const found = [];
  const walk = (dir, prefix = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name !== '__pycache__' && entry.name !== 'fixtures') walk(path.join(dir, entry.name), relative);
        continue;
      }
      if (/\.[cm]?js$/.test(entry.name)) found.push(relative);
    }
  };
  walk(path.join(root, 'scripts', 'tests'));
  return found;
}

function declaredSuites() {
  const declared = new Set();
  for (const group of Object.values(groups)) {
    for (const name of group.node || []) declared.add(name);
    for (const name of group.tests || []) declared.add(name.replace(/^scripts\/tests\//, ''));
  }
  const packageInfo = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const command of Object.values(packageInfo.scripts || {})) {
    for (const match of command.matchAll(/scripts\/tests\/([\w./-]+)/g)) declared.add(match[1]);
  }
  return declared;
}

function checkSuiteCoverage() {
  const declared = declaredSuites();
  const unlisted = suiteFiles().filter(name =>
    !declared.has(name) && !SUPPORT_FILES.has(name) && !MANUAL_ONLY.has(name));
  if (unlisted.length) {
    console.error('\n这些套件既不在默认门禁、也不在 package.json 的按需入口，更没有登记为手动：');
    for (const name of unlisted) console.error(`  scripts/tests/${name}`);
    console.error('接进 checks.mjs 的一个组、加一条 npm 脚本，或写进 checks.mjs 的 MANUAL_ONLY。');
    return false;
  }
  console.log(`套件覆盖：${suiteFiles().length} 个文件全部有归属`
    + `（当前组 ${mode}：${(groups[mode].node || []).length} 个 Node + `
    + `${(groups[mode].tests || []).length} 个 --test）`);
  return true;
}

/** `npm test` 这一串能摸到的脚本名（传递闭包）。用来回答一个问题：「CI 到底跑不跑它？」 */
function scriptsReachableFromTest() {
  const scripts = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts || {};
  const reachable = new Set(['test']);
  for (let grew = true; grew;) {
    grew = false;
    for (const name of [...reachable]) {
      for (const match of (scripts[name] || '').matchAll(/npm run ([\w:-]+)/g)) {
        if (!reachable.has(match[1])) { reachable.add(match[1]); grew = true; }
      }
    }
  }
  return { scripts, reachable };
}

/** 只在按需入口上、而 `npm test` 摸不到的那些套件——**CI 一个都不会跑它们**。
    这条判据是算出来的而不是列出来的：新加一个按需入口，它自动进这张网。 */
function unreachableSuites() {
  const { scripts, reachable } = scriptsReachableFromTest();
  const inGroups = new Set(Object.values(groups).flatMap(group =>
    [...(group.node || []), ...(group.tests || [])].map(name => name.replace(/^scripts\/tests\//, ''))));
  const reached = new Set();
  for (const name of reachable) {
    for (const match of (scripts[name] || '').matchAll(/scripts\/tests\/([\w./-]+)/g)) reached.add(match[1]);
  }
  return suiteFiles().filter(name =>
    !inGroups.has(name) && !reached.has(name) && !SUPPORT_FILES.has(name) && !MANUAL_ONLY.has(name));
}

/** 这个文件解析得过吗？`node --check` 只解析、不执行，所以拿它问任何文件都没有副作用。
    解析不过就回一小段错误（够指到行列），过得去回 null。**批量那条路的退路**，见 `parseFailures`。 */
function parseError(absolutePath) {
  const result = spawnSync(process.execPath, ['--check', absolutePath], { windowsHide: true, encoding: 'utf8' });
  if (result.status === 0) return null;
  return (result.stderr || '').trim().split('\n').slice(0, 5).join('\n');
}

/* 一个进程问完所有文件：`vm.SourceTextModule` 只解析、不求值，102 个文件约 100ms。
   逐个 `node --check` 是同一件事但每个文件一次进程启动（102 个约 5s）——而 `npm test`
   会走两遍这里（core 与 --static），那个差价不能不当回事。 */
const BATCH_PARSE = `
const fs = require('node:fs');
const vm = require('node:vm');
const files = JSON.parse(fs.readFileSync(0, 'utf8'));
const bad = [];
for (const file of files) {
  try { new vm.SourceTextModule(fs.readFileSync(file, 'utf8'), { identifier: file }); }
  catch (error) { bad.push([file, String(error.message).split('\\n')[0]]); }
}
process.stdout.write(JSON.stringify(bad));
`;

/** 哪些文件解析不过：`Map<绝对路径, 一句话原因>`（全过就是空 Map）。

    批量那条路走不通时（比如哪天 `--experimental-vm-modules` 这个开关变了）退回逐个
    `node --check`——**两条路必须得出同一个结论**，否则判据自己就成了待观察的变量。
    反证在 `selfCheckGate`：同一对输入喂给这里，必须仍然分得清好坏。 */
function parseFailures(files) {
  if (files.length > 0) {
    const batch = spawnSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', '-e', BATCH_PARSE],
      { input: JSON.stringify(files), encoding: 'utf8', windowsHide: true });
    if (batch.status === 0 && batch.stdout) {
      try { return new Map(JSON.parse(batch.stdout)); } catch { /* 落到逐个检查 */ }
    }
  }
  const failures = new Map();
  for (const file of files) {
    const error = parseError(file);
    if (error) failures.set(file, error.split('\n').slice(0, 2).join(' '));
  }
  return failures;
}

/** 读 `node:test` 的汇总行。没有汇总行（不是 node:test 套件）时 `tests` 回 null——
    报 0 会让调用方把「没跑」当成「跑了 0 条」，而这两件事要分开。 */
function summarizeTestRun(output) {
  const read = key => {
    const match = new RegExp(`^ℹ ${key} (\\d+)$`, 'm').exec(output);
    return match ? Number(match[1]) : null;
  };
  const tests = read('tests');
  return { tests, fail: tests === null ? null : (read('fail') ?? 0) };
}

/**
 * 套件的**存活**：光有归属不够，还得证明它跑得起来。
 *
 * 这条堵的是两次真实事故，两条都发生在「按需入口」上、都几周无人发现：
 *   · `test_dsh_runtime.mjs` 是一个语法错误（多余的 `}));`）→ 解析阶段就死，贡献 0 行覆盖；
 *   · `test_dsh_plugin_cli.mjs` import 了一个已删除的 `findPython` → 模块载入阶段就死，
 *     而它的入口参数早就不在任何文档里，连「按 README 走一遍」都跑不到。
 *
 * 两条断言：
 *   · 解析：只解析、不执行，没有副作用；
 *   · 未设宿主环境变量空跑一次：退出码必须是 0 或 3（`EXIT_SKIP`），且真跑过就 `fail` 为 0、
 *     注册过至少一条测试——**空跑到「没跑过也不知道」正是要堵的形态**。
 *
 * 额外解析本次未执行的套件，避免可选测试中的语法错误长期未被发现。
 */
function checkSuiteLiveness() {
  // node 使用相对 scripts/tests/ 的路径，tests 使用仓库相对路径，比较前先统一。
  const inGroup = new Set([...(groups[mode].node || []), ...(groups[mode].tests || [])]
    .map(name => name.replace(/^scripts\/tests\//, '')));
  const outside = suiteFiles().filter(name => !inGroup.has(name));
  const problems = [];

  const broken = parseFailures(outside.map(name => path.join(root, 'scripts', 'tests', name)));
  for (const [absolute, reason] of broken) {
    problems.push(`scripts/tests/${path.relative(path.join(root, 'scripts', 'tests'), absolute)} 解析不过`
      + `（当前组 ${mode} 不会跑它，所以只有这里能看见）：${reason}`);
  }

  const onDemand = unreachableSuites();
  for (const file of onDemand) {
    const result = spawnSync(process.execPath, ['--test', path.join(root, 'scripts', 'tests', file)], {
      windowsHide: true, encoding: 'utf8',
      // 把宿主环境变量清掉：有真宿主时这套跑的是另一条更重的路，这里只问「载不载得进来」。
      env: { ...process.env, MARMUSE_DSH_PACKAGE: '' },
    });
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    if (result.status !== 0 && result.status !== 3) {
      problems.push(`scripts/tests/${file} 空跑起不来（退出码 ${result.status}，期望 0 或 3）：\n`
        + `${output.trim().split('\n').slice(0, 6).join('\n')}`);
      continue;
    }
    const { tests, fail } = summarizeTestRun(output);
    if (tests === null) continue;                       // 不是 node:test 汇总（例如纯脚本），不猜
    if (fail !== 0) problems.push(`scripts/tests/${file} 空跑里有 ${fail} 条失败`);
    else if (tests < 1) problems.push(`scripts/tests/${file} 空跑一条测试都没注册`);
  }

  if (problems.length) {
    console.error('\n套件存活检查没过：');
    for (const problem of problems) console.error(`\n${problem}`);
    console.error('\n这些套件不在当前门禁组里，所以只有这一条断言能看见它们。');
    return false;
  }
  console.log(`套件存活：当前组之外 ${outside.length} 个文件都解析得过`
    + `；按需入口上 ${onDemand.length} 个套件空跑都起得来（${onDemand.join('、')}）`);
  return true;
}

/**
 * 反证：**上面两条判据本身还张着**。
 *
 * 只断言「真实套件都过」的话，判据哪天退化成恒真也照样绿——`test_architecture_boundaries.mjs`
 * 拿合成图钉住自己那张网，是同一条纪律。这里更便宜：两条判据都收成了纯函数，直接喂坏输入。
 * 每次门禁都跑，约 40ms。
 */
function selfCheckGate() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-gate-self-'));
  try {
    /* 一次同时喂好、坏两个文件：判据必须**两个方向都对**——坏的报出来，好的放过。
       只验「坏的报出来」的话，一个恒报错的判据也能过，门禁会永远红。 */
    const bad = path.join(scratch, 'syntax-error.mjs');
    fs.writeFileSync(bad, 'export const oops = }));\n');
    const good = path.join(scratch, 'fine.mjs');
    fs.writeFileSync(good, 'export const ok = 1;\n');

    const verdict = parseFailures([good, bad]);
    if (!verdict.has(bad)) throw new Error('反证失败：故意的语法错误没被判据抓出来');
    if (verdict.has(good)) throw new Error(`反证失败：一个合法文件被判成解析不过（${verdict.get(good)}）`);
    if (parseFailures([]).size !== 0) throw new Error('反证失败：空输入却报出了失败');
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }

  const sample = 'ℹ tests 4\nℹ pass 0\nℹ fail 0\nℹ skipped 4\n';
  if (summarizeTestRun(sample).tests !== 4 || summarizeTestRun(sample).fail !== 0) {
    throw new Error('反证失败：node:test 汇总行读不出来');
  }
  if (summarizeTestRun('ℹ tests 4\nℹ fail 2\n').fail !== 2) {
    throw new Error('反证失败：失败条数读不出来');
  }
  if (summarizeTestRun('not a test run').tests !== null) {
    throw new Error('反证失败：没有汇总行却报出了一个测试数');
  }
}

const groups = {
  core: {
    node: ['test_library_saves.mjs'],
    tests: [
      'scripts/release/release.test.mjs',
      // 拆除：预设注册的 TS 替代（形状逐字段一致）。
      'scripts/tests/test_preset_install.mjs',
      // 服务端数据层的特征化测试（lib/{workspace,library,assets,yaml,reference,attempts}.ts）
      'scripts/tests/test_host_library_payload.mjs',
      'scripts/tests/test_host_workspace.mjs',
      'scripts/tests/test_library_login.mjs',
      'scripts/tests/test_starter_course.mjs',
      'scripts/tests/test_core_cover.mjs',
      'scripts/tests/test_host_reference_fence.mjs',
      'scripts/tests/test_host_path_boundary.mjs',
      // vault 取址出口的统一闸门（文本闸 isWithin + 真身闸 isWithinReal + 入参层名字
      // 拒绝）。判据本身在 lib/workspace/paths.ts，这条钉的是「出口真的接上了判据」——邻近特征化测试测
      // 的是取址 / 落盘结果，判据换一种写法照样可能绿，所以闸门自己也要一条回归。
      'scripts/tests/test_host_vault_path_boundary.mjs',
      // 路径包含判据本身（lib/workspace/paths.ts）：reference / assets / lab 三处共用的那一份，
      // 边界值（同前缀兄弟目录、root 带尾分隔符、软链指出去、断链）逐条钉住。特征化测试测的
      // 是「取址/落盘的结果」，判据换一种写法照样可能绿——所以判据自己也要有一条。
      'scripts/tests/test_host_paths.mjs',
      // 阅读端 /api/marmuse/* 路由的**错误信封**：形状（`{ok:false, error:{code,message}}`）、
      // 机读码词表（源码里用了表外的码就红）、以及两端一致（client/src/ 是手写 JS，不进 tsc）。
      'scripts/tests/test_host_route_envelope.mjs',
      // 性能预算：**相对规模的比例**，不写绝对秒数。数 readLibrary()
      // 真的碰了几次文件系统，断言 4 倍规模 ≈ 4 倍工作量（线性 ≈ 4、平方 ≈ 16）。
      'scripts/tests/test_host_perf_budget.mjs',
      'scripts/tests/test_host_yaml_workspace.mjs',
      // 验收面：作答数据的幂等/版本栅栏，以及「拿一份 v0.2 真实工作区跑一遍」
      'scripts/tests/test_host_attempts_fence.mjs',
      'scripts/tests/test_attempt_books.mjs',
      'scripts/tests/test_attempt_scope.mjs',
      'scripts/tests/test_annotation_scope.mjs',
      'scripts/tests/test_record_boundaries.mjs',
      'scripts/tests/test_watch_recovery.mjs',
      'scripts/tests/test_watch_handles.mjs',
      'scripts/tests/test_field_policy.mjs',
      'scripts/tests/test_qa_policy.mjs',
      'scripts/tests/test_watch_backfill.mjs',
      'scripts/tests/test_attempt_submit.mjs',
      'scripts/tests/test_host_v02_workspace.mjs',
      //  服务端：POST /api/marmuse/attempts 的路由注册、请求体与状态码映射、
      // 「POST 落盘 → 另起一次读仍带得回上次选了 X」（跨请求 = 刷新页面那条）、
      // 冲突拒绝不写盘、主观题自评落盘、题库逐字不变。
      'scripts/tests/test_host_attempts_route.mjs',
      // 服务端标注测试覆盖 annotations/ 存储格式、独立幂等记录、
      // expectedVersion 冲突拒绝并重读、全量替换（创建/编辑/删除/清空）、路径越界；
      // payload 的 node.annotations={present,version,items} 与监听域的 annotations 片；
      // 以及写入口 POST /api/marmuse/annotations 的注册形状与状态码映射。
      'scripts/tests/test_host_annotations.mjs',
      'scripts/tests/test_host_annotations_route.mjs',
      'scripts/tests/test_host_progress_route.mjs',
      // 纯函数域 lib/core/**：内容格式的解析与锚点题库对账（格式只有一个真相）
      'scripts/tests/test_core_format.mjs',
      'scripts/tests/test_core_anchors.mjs',
      'scripts/tests/test_core_lesson.mjs',
      // 纯函数域（lib/core/**）：JSON Schema 子集校验器 + 四类校验 + 规则层。
      // 最后一条是覆盖率下限门禁，它自己会 spawn 一轮带阈值的 `node --test`。
      'scripts/tests/test_core_schema_subset.mjs',
      // 纯函数域（`lib/core/memory.ts`）：两份记忆的文本 → 仅供本人核对的历史画像投影、
      // `积累` 条目的键与内容、缺节与空骨架的判定。「`积累` 不进上下文」在这条套件里被钉成判据。
      'scripts/tests/test_core_memory.mjs',
      'scripts/tests/test_validators_curriculum.mjs',
      'scripts/tests/test_validators_progress_subject.mjs',
      'scripts/tests/test_validators_handoff.mjs',
      'scripts/tests/test_rules_pure.mjs',
      // 纯函数域的判据：写入栅栏（幂等台账 + 版本比较）、题库题型与字段、误解字段定型。
      // 退役了「问答面板的请求体」那一半（`test_core_ask_context.mjs` 随 `lib/core/ask.ts` 一起走）。
      'scripts/tests/test_core_fence_questions.mjs',
      'scripts/tests/test_guard_patterns.mjs',
      'scripts/tests/test_core_text_edges.mjs',
      'scripts/tests/test_core_jsonpos_edges.mjs',
      'scripts/tests/test_core_yamlpos_edges.mjs',
      'scripts/tests/test_core_model_edges.mjs',
      'scripts/tests/test_src_grading_edges.mjs',
      'scripts/tests/test_src_position_kernel_edges.mjs',
      'scripts/tests/test_src_annotations_data_edges.mjs',
      'scripts/tests/test_src_directory_picker_edges.mjs',
      'scripts/tests/test_resource_sections.mjs',
      'scripts/tests/test_watch_classification.mjs',
      'scripts/tests/test_tool_path_resolution.mjs',
      'scripts/tests/test_fence_notices.mjs',
      'scripts/tests/test_workspace_remove.mjs',
      'scripts/tests/test_reference_format.mjs',
      'scripts/tests/test_core_coverage_floor.mjs',
      // 阅读端（client/src/）的契约：token 对比度达 WCAG AA（亮暗两套）、
      // 固定动效与字号四档（纯函数，node:vm 里跑）
      // 排版那一层：token 与「字号行高成套」的静态判据（配对齐全、行高无单位数、
      // 12px 以上必须引阶梯、正文那批选择器只许引 --mm-fs-body、窄档覆盖写在基础规则之后、
      // 面包屑宽度按全角字算）。
      'scripts/tests/test_client_tokens.mjs',
      'scripts/tests/test_client_typography.mjs',
      // 正文的**从属层级**（列表嵌套）：缩进 2 格 = 下一层，子列表挂在 `item.children` 上，
      // 与 `lib/core/format.ts` 的 `parseList` 同一条口径。文本摊平按 DOM 顺序（标注锚点靠它）、
      // 裸字符串条目仍兼容（`::: resources` 那条老路径），另有一条关掉判据的注入反证。
      'scripts/tests/test_client_list.mjs',
      'scripts/tests/test_client_pure.mjs',
      // 正式客户端入口与 DSH 槽位。
      'scripts/tests/test_contract_parity.mjs',
      'scripts/tests/test_client_bundle.mjs',
      'scripts/tests/test_client_reader_ux.mjs',
      // 三栏几何：让位顺序（右栏先拿 / 左栏先让 / 中栏保底 420）与
      // 「并排装不下就把那一栏盖在正文上」的降级。同样是纯函数——「任何画布宽度下都
      // 有一栏打得开」是代数，浏览器里一条条试既慢又试不全。
      'scripts/tests/test_client_panes.mjs',
      // 阅读位置三级降级：client/src/ 里那段纯数学内核（切源码标记求值，不需要浏览器）
      'scripts/tests/test_client_reading_position.mjs',
      // 课件页标注的锚点内核（client/src/annotations-kernel.js，零 DOM）与
      // DOM 提取 / CSS Custom Highlight API 渲染契约——FNV-1a 8 位哈希、跨块单锚点、四态判定、
      // 失效重绑、多选拼引用；渲染与点击命中用 client_harness 的 React/DOM 桩验过。真浏览器端在
      // --browser 组的 browser/annotations_test.mjs。
      'scripts/tests/test_client_annotations.mjs',
      // 题干的可读性判定：缺 `q` 的题渲染占位而不是 `undefined.split` 把整个 slot 带走
      // （同样是切源码标记求值，不需要浏览器）。
      'scripts/tests/test_client_question_stem.mjs',
      // `::: related` 的 href 归到哪——「本科目的另一课」认哪几种写法、比不中怎么降级、
      // 渲染出来是 `<button data-node>` 还是 `target="_blank"` 的 `<a>`。判据是纯函数，渲染
      // 那半边用 client_harness.mjs 的 React 桩调 `Block`；真浏览器里点一下在
      // browser/related_links_test.mjs。
      'scripts/tests/test_client_related.mjs',
      // 判分要点（criteria）是共享字段——预测验证 / 开放题的展开面板也要显示它，
      // 开放题照旧两块。同一套夹具（client_harness.mjs）把 SubjectiveBody 逐题型调起来。
      'scripts/tests/test_client_quiz_fields.mjs',
      // 架构边界与依赖无环断言（扫真实 import 图，域规则表默认拒绝）
      'scripts/tests/test_architecture_boundaries.mjs',
      // 工具域 lib/tools/**：域声明与越权即抛、工作区摘要、四个校验器、两个改写工具。
      // 夹具在 scripts/tests/fixtures/tools.mjs —— `fixtures/` 目录被上面的遍历显式跳过。
      'scripts/tests/test_tools_guard.mjs',
      'scripts/tests/test_tools_context.mjs',
      // 测试 effect 按作用域拆卸，真实监听关闭后再删临时 HOME，子进程自然退出。
      'scripts/tests/test_tools_effect_cleanup.mjs',
      'scripts/tests/test_tools_validate.mjs',
      'scripts/tests/test_tools_rewrite.mjs',
      // 工具 schema 的**宿主子集**：多一个关键字、或把 `type` 写成数组，整批工具在真宿主里
      // 注册不上（仅检查工具名无法发现结构错误）。
      // 这条直接逐个走 schema，不看名字。
      'scripts/tests/test_tools_schema_subset.mjs',
      // 阅读端附件折叠块的空态。
      'scripts/tests/test_client_fold_empty_state.mjs',
      // 一门科目的文件读不了时，主页点名是哪门、哪份文件第几行，好科目照常列——
      // 不是整页一张「读不到学习工作区」。数据侧按科目隔离在 test_host_library_payload.mjs。
      'scripts/tests/test_client_unreadable.mjs',
      // 验证作答写入队列、陈旧响应处理、版本冲突重试以及自评同步。
      'scripts/tests/test_client_attempt_fence.mjs',
      // 用模拟请求验证答疑面板的会话创建和恢复。
      'scripts/tests/test_client_ask_panel.mjs',
      // 验证服务端答疑预设、模型、工作区、标题和上下文注入。
      'scripts/tests/test_host_ask_session.mjs',
      'scripts/tests/test_host_course.mjs',
      // 空选区不能清除已保存的引用。实际鼠标拖拽由浏览器测试覆盖。
      'scripts/tests/test_client_ask_quote.mjs',
      'scripts/tests/test_client_code_reference.mjs',
      // 验证引用编码、来源注册、草稿追加和按版本删除。
      'scripts/tests/test_client_ask_chip.mjs',
      // 验证本地会话缓存、标题匹配和新建会话的优先顺序。
      'scripts/tests/test_client_ask_memory.mjs',
      // 监听域 lib/watch/**：变更通知的形状与域映射（纯）、目录集合监听（真 fs）、
      // 两条推送路（真 HTTP，bridge 与宿主同形）、阅读端「未变即同引用」（VM 里跑 client/src/）。
      // 真 DSH 里的端到端在 scripts/tests/test_dsh_runtime.mjs 的监听探针里。
      'scripts/tests/test_watch_notice.mjs',
      'scripts/tests/test_watch_link_boundary.mjs',
      'scripts/tests/test_watch_tree.mjs',
      'scripts/tests/test_watch_push.mjs',
      'scripts/tests/test_watch_client.mjs',
      //  服务端：随包发的 KaTeX dist（CSS ↔ 字体的双向对账、版本对账、精确 MIME）
      // 与它的投送路由（一条文件一条精确路由、路径落在 /api 之内、取址判据）。
      // 阅读端那一半（题库字段只接数学式、降级可读）在 test_client_math.mjs；
      // 真浏览器里「按需加载 → 排版成功」在 --browser 组的 browser/math_test.mjs。
      'scripts/tests/test_host_math_route.mjs',
      'scripts/tests/test_client_math.mjs',
      // / 技能与工具的**可见边界**。出方向（别的预设扫不到 Marmuse 的
      // 技能）、入方向（学习预设显式声明的技能目录在包内），以及工具收进学习预设作用域
      // （profile 根不注册原生工具，仅客户端面板仍为包级声明）。
      'scripts/tests/test_skill_visibility.mjs',
      // / 「答疑模式」预设与只读取课件工具。预设的形状（与学习模式并列、
      // 插件行最小面、技能目录只含 local-qa）、只读工具进本作用域、外部行为（给得出正文与题
      // / 给得出「没有」/ 不写盘）与占位符守卫。真宿主认不认这条配置只在真 DSH 里证得了——那一条不进默认门禁。
      'scripts/tests/test_host_qa_preset.mjs',
      // 插件页：Host 状态路由的四种状态（没配置 / 没科目 / 正常 / 一门坏）与 workspace 优先级；
      // 客户端两个官方槽位、subject 自过滤、zh/en 字典与状态投影。
      'scripts/tests/test_host_status.mjs',
      'scripts/tests/test_client_plugin_page.mjs',
      'scripts/tests/test_client_locale.mjs',
      'scripts/tests/test_audit_client.mjs',
      'scripts/tests/test_audit_config.mjs',
      'scripts/tests/test_audit_sessions.mjs',
      'scripts/tests/test_audit_storage.mjs',
      'scripts/tests/test_host_storage_sessions.mjs',
      'scripts/tests/test_host_usage.mjs',
    ],
  },
  '--static': {
    tests: [
      // 技能调用面与原生工具的注册表对账。
      'scripts/tests/test_skill_contracts.mjs',
      // 原四份 Python 套件的**行为移植**（技能规则、技能调用面、词表、发布元数据）——它们守的东西一件都没退役（提示词规则仍在
      // 那些技能里、调用面仍分角色、三档词表仍在 schema 里、发布元数据仍要与 tag 对齐）。
      'scripts/tests/test_skill_rules.mjs',
      'scripts/tests/test_skill_frontmatter.mjs',
      'scripts/tests/test_statuses.mjs',
      'scripts/tests/test_release_metadata.mjs',
      // 文档悬空引用（README 与 docs/** 的相对链接、行内代码里的仓库路径）。
      // 拆除之后最容易留下的就是"文档还指着已删文件"，人眼扫不可靠。
      'scripts/tests/test_docs_references.mjs',
      'scripts/tests/test_feature_docs.mjs',
      'scripts/tests/test_privacy.mjs',
      // 插件页元信息：图标（包内相对路径 / 类型 / 256 KiB）、locale 标题简介（en 起字典）、
      // 详情文档与图片、files/exports 是否真的把这几样发出去。失败形态全都不出声，所以钉成断言。
      'scripts/tests/test_plugin_metadata.mjs',
      // 共享记忆改名 `MEMORY.yaml`。**否定式**扫全仓「旧名一处都不许留」——
      // 规则可达性套件只断「必须出现」，钉不住「不许再出现」，改名这类横扫的残留
      //（某份夹具、某条注释、模板说明表里的旧路径）靠人眼扫不出来。
      'scripts/tests/test_memory_rename.mjs'],
  },
  '--browser': {
    tests: ['scripts/tests/test_antigravity.mjs'],
    // 阅读端的真实浏览器验收，夹具同一套（harness.mjs + mini-react）：
    //   · 阅读位置三级恢复 + 锚点四态复核；
    //   · 作答落盘（把阅读端打进一个说 HTTP 的迷你宿主，真的落盘到工作区文件）。
    node: [
      'browser/locale_test.mjs',
      'browser/reading_position_test.mjs',
      'browser/attempts_test.mjs',
      // 课件页标注的真浏览器验收——划选正文 → 浮层里写注释 → 高亮覆盖层与
      // 行内小标记出现 → 点开可读/可编辑/可删除；重新挂载（刷新）后从 payload 读回；原文改过后
      // 显式 stale、不贴到错位置。夹具与 attempts_test.mjs 同一套（真 client/src/ + 假 HTTP 宿主）。
      'browser/annotations_test.mjs',
      // 真浏览器里「改文件 → 监听 → SSE → 页面自己更新（不刷新）」的端到端。
      // 其余几套测的是阅读端的静态面；这一套要的是**真的 EventSource**接我们那条流式 Response。
      'browser/watch_push_test.mjs',
      // 公式排版。夹具是一个说 HTTP 的迷你宿主，它按 lib/routes/math.ts 注册出来的路由投送
      // **包里那份 KaTeX dist**，页面跑真 client/src/。五个场景：正文行内/块级公式排出来、
      // 公式只写在题面里也照样加载（判据把题库字段算进去）、没有数学式的页面零请求、
      // 资源缺失降级成可读 TeX、排版失败给一句明确的错。
      'browser/math_test.mjs',
      // 阅读端**三路由 × 三档视口**。上面那条 reading_test 恒定 1440×960，于是
      // client/src/ 里两条 `@media (max-width: 900px)` 从来没被执行过；这一条把三个面
      // （今天学什么 / 科目主页 / 课件页）在三档视口各取一次景，亮暗两套的实测对比度
      // 与动效四档也在里面。窄档不是截图，是换 CSS 视口再跑一遍。
      // 加了紧档（700×900）与一场几何扫描：那一档课件页的右栏并排装不下，必须是
      // 「盖在正文上 + 说明 + 收起」的抽屉，确保窄屏仍可访问题目。
      // 也落在这里：右栏题库的内部呈现——题型徽标是贴字的标签（不再被弹性行拉成竖条）、
      // 右栏 tab 用右栏那套下划线（不是左栏的胶囊）、点正文标记那一组是「当前」、上次作答的
      // 结果还在、长 token 折行而不是出横向滚动条。夹具另造一份：三种题型各一组、
      // 题干与选项里各一段没有断点的长 token、题库带着一次落盘的作答。
      'browser/reading_routes_test.mjs',
      // 课件页正文与页头的呈现——配图两条路（位图受列宽约束、矢量随列宽、暗色不刺眼）、
      // 代码块语言标签与块内横向滚动、长标识符/URL/宽表格不撑出横向滚动条、一屏一种正文字号、
      // 顶部只剩一条（课件标题 + 小节跳转）、面包屑按全角字省略、题目标记带组号。
      // 宽窄两档各一遍，每个场景一张截图。
      'browser/lesson_body_test.mjs',
      // 使用 CDP 验证选文在聚焦、输入及切换标签后仍可随草稿提交。
      'browser/ask_quote_test.mjs',
      // 「相关课件」指向本科目另一课时在阅读端里就地打开。Node 那边钉住了判据与元素形状
      // （test_client_related.mjs），这一条钉的是**点下去之后**：这一页换成那一课、地址一字不变
      // （没开新窗口）、写错的那一条点不动。夹具与 reading_routes_test 同一套。
      'browser/related_links_test.mjs',
    ],
  },
};
const mode = process.argv[2] || 'core';
if (process.argv.length > 3 || !Object.hasOwn(groups, mode)) {
  console.error('Usage: node scripts/release/checks.mjs [--static|--browser]');
  process.exit(2);
}

process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
let failed = false;
function run(command, args) {
  console.log(`\n${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, {
    stdio: 'inherit', windowsHide: true,
    env: { ...process.env },
  });
  if (result.error) console.error(result.error.message);
  failed ||= result.status !== 0;
}
if (!checkSuiteCoverage()) process.exit(2);
try {
  selfCheckGate();                                    // 先证明判据自己还张着，再拿它判真实套件
} catch (error) {
  console.error(`\n门禁自检没过：${error.message}`);
  process.exit(2);
}
if (!checkSuiteLiveness()) process.exit(2);

// 提前解释本机限制。保留所有链接测试和原始退出码。
if (mode === 'core' && process.platform === 'win32') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-link-check-'));
  const link = path.join(dir, 'link');
  try {
    fs.symlinkSync('target', link, 'file');
    fs.unlinkSync(link);
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes(error.code)) throw error;
    console.warn('当前 Windows 环境无创建符号链接权限，相关测试和覆盖率可能失败。仍执行完整检查。');
  } finally {
    fs.rmdirSync(dir);
  }
}

const group = groups[mode];
for (const file of group.node || []) run(process.execPath, [`scripts/tests/${file}`]);
if (group.tests?.length) run(process.execPath, ['--test', ...group.tests]);
process.exitCode = failed ? 1 : 0;
