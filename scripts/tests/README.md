# 回归测试说明

> **定位**：测试入口、运行前置、默认门禁与按需套件（浏览器 / 真实 DSH）的唯一说明文档。

## 按改动选择轻量检查

| 改动 | 命令 | 能发现的问题 |
| --- | --- | --- |
| 准备提交 | `npm run check:privacy` | Git 暂存区内的私人文件路径、常见令牌和私钥头，不输出匹配原文 |
| 文档和源码引用 | `npm run test:docs` | 相对引用、设置分组、快捷键、答疑选项与存储、技能清单、课程包范围与限制、流程图、常用路由、原生工具和安装要求 |
| 双端打包 | npm run pack:desktop | 从源码构建 TGZ、ZIP，检查平台依赖、成品内容与版本。保留在本地，不安装或上传 |
| 分支版本或发布脚本 | npm run test:release | 手动触发与权限、版本计划、三份附件的校验、模拟上传与重试逻辑 |
| 双端发行预览 | npm run release:preview -- minor | 在 `.preview/` 生成下一次版本的 TGZ、ZIP 及 SHA256SUMS.txt，仅本机试算 |
| 静态约定 | npm run test:static | 项目元数据、技能、状态词表和文档引用和功能一致性 |
| 客户端构建 | npm run build:client | 契约漂移、模块缺失、循环依赖与构建错误 |

轻量检查不覆盖浏览器交互、真实 DSH 或全部读写流程。交付时列明实际执行项，完整门禁见下文。

隐私检查需要 Git 仓库，检查暂存快照中的路径和文本，不检查提交历史、二进制内容或未暂存文件。请自行核对截图、日志及其他敏感内容。WSL 使用 Linux Node.js，Windows 8.3 短名用例仅在 Windows 运行。

## 默认门禁

```sh
npm test
```

- **环境要求**：Node.js（版本范围见 `package.json` 的 `engines`），**无需 Python**；运行前通过 `npm ci` 安装 `devDependencies`（供 `tsc` 类型检查与可选宿主 schema 夹具）。
- **执行内容**：先运行 `npm run build:client`（将 `hosts/dsh/client/` 和 `client/src/` 零依赖打包为 `.build/dsh/client.js`），再运行类型检查、原生加载与打包测试、核心回归套件与静态契约检查。不依赖真实 DSH、浏览器或在线模型，所有测试工作区均在临时目录现造现弃。
- **Windows 本地前置**：
  - 符号链接越界测试调用 `fs.symlinkSync`，需开启 Windows 开发者模式或具备创建符号链接权限，否则对应条目报 `EPERM`。

### 阅读端契约与兼容性

- 运行 `npm run audit:client` 查看每个模块的源码字节数、依赖数量和引用数量。`npm run --silent audit:client -- --json` 输出完整依赖图。正式包字节数按实际单文件计算，裁剪差值由同一入口的两次 esbuild 内存构建得出，均不写入 dist。
- 阅读端模块只公开被其他模块导入的名称，入口保留 `createPlugin`。仅测试需要的构造器放在 `scripts/tests/fixtures/`。核心测试会拦截未消费的导出。

- 修改公开路由、题型、限制或共享 Markdown 规则后运行 `npm run sync:contract`，核对并提交生成的 `client/src/contract.js`。构建时拒绝契约漂移和未接入入口的模块。
- `npm run test:types` 同时检查阅读端的语法、名称、导入和重复定义的路由及长度常量。连续相同的代码片段只提示人工复核。
- 核心套件对照实际构建和宿主的写入字段、旧作答、旧请求别名、课件行号、代码围栏、表格与 YAML 定位。浏览器套件在含 240 个公式的课件中检查修复区连续输入、中文组词、焦点和节点复用。延迟分位数供诊断，不作为跨设备门槛。
- Windows 缺少符号链接权限时会提前提示。相关用例仍执行，失败仍阻断门禁。

## 测试命令一览

| 命令 | 覆盖范围 | 前置要求 |
| --- | --- | --- |
| `npm test` | 类型检查 + 原生加载 + 核心回归 + 静态契约（CI 另跑浏览器回归） | `npm ci`（Windows 另需符号链接权限） |
| `npm run test:static` | 技能调用面与规则归属、词表、发布/插件元数据、文档与注释悬空引用、记忆改名守卫 | 仅 Node.js |
| `npm run test:installer` | 原生加载、许可完整性、预设注册、Bundle 生命周期与 `npm pack` 形状校验 | `npm ci`（`test_bundle.mjs` 需 `@deepseek-ai/schemastery`） |
| `npm run test:release` | 版本计算、CHANGELOG、PR 去重、tarball 清单与发布重试保护 | 仅 Node.js |
| `node --test scripts/tests/test_library_login.mjs` | 同一物理书库互斥、不同库并行、切换失败、后台任务与宿主会话隔离 | 临时书库与目录联接 |
| `npm run test:antigravity` | 构建桌面预览包，在临时书库验证 stdio、跨进程占用、退出和重入，多视图文件变更通知，iframe 内的阅读、导入与提问，ACP 历史分页、续聊与停止，建纲、并行制作、中断续做、补课、修订和修复确认。默认由夹具模拟 CLI。单独运行时设置 `MARMUSE_TEST_AGY_CLI` 为已登录的 agy 绝对路径可追加两轮真实示范课答疑，同时设置 `MARMUSE_TEST_AGY_AUTHOR=1` 可制作临时示范课，`MARMUSE_TEST_AGY_OUTLINE=1` 可验证建纲至首课发布。真实测试会消耗模型额度。也随浏览器组运行 | `npm ci`，界面测试需要 Chrome / Chromium / Edge |
| `npm run test:browser` | 构建两端阅读器，验证阅读路由、正文排版、公式、标注、问答与 SSE 推送，再执行 Antigravity 的 MCP、沙箱界面与模拟 ACP 回归 | 本机 Chromium / Chrome / Edge |
| `npm run test:antigravity` | 单独构建并验证 Antigravity。使用临时书库和模拟 CLI，无需登录账号 | 沙箱界面测试需 Chromium / Chrome / Edge |
| `npm run test:dsh` | 真实 DSH 启动、原生工具派发与越权拦截、引擎路径校验 | 设置 `MARMUSE_DSH_PACKAGE` |
| `npm run test:dsh-contract` | 使用真宿主 JSON Schema 校验器与参考源码校验工具 schema、建会话字段与预设模块 | 设置 `MARMUSE_DSH_PACKAGE` |
| `npm run test:dsh-cli` | 真实 DSH CLI 安装、更新、切换与卸载闭环 | 设置 `MARMUSE_DSH_PACKAGE` + `pnpm` |

## 套件覆盘与自检机制

`scripts/release/checks.mjs` 在每次执行前自动校验两件事：

1. **套件覆盖**：`scripts/tests/` 下每个 `.mjs` 文件都必须登记在核心组、`--static`、`--browser`、按需 npm 脚本或 `MANUAL_ONLY` 中，漏登记即报错。
2. **套件存活**：对非当前组的套件做语法检查，对按需宿主套件在无环境变量下空跑，确保不会出现静默语法坏死或失效跳过。

## 主要默认套件分组

| 类别 | 代表套件 | 验证重点 |
| --- | --- | --- |
| **架构与覆盖率** | `test_architecture_boundaries.mjs`、`test_core_coverage_floor.mjs` | 11 个架构域依赖 DAG 无环、`core` 域零 `node:*`、纯函数域覆盖率下限（自动发现全部 `lib/core/*.ts`） |
| **纯函数与校验器** | `test_core_*.mjs`、`test_rules_pure.mjs`、`test_validators_*.mjs` | 课件内容格式与 `HTML_TAG_NAMES` 同步、锚点四态、YAML 子集与行号、schema 子集、大纲/进度/交接校验 |
| **工作区与路由** | `test_host_*.mjs`、`test_preset_install.mjs`、`test_watch_*.mjs` | 载荷读取与性能预算、路径越界与 `lib/workspace/paths.ts` 单一判据、统一错误信封 `lib/core/envelope.ts`、作答/标注幂等与版本栅栏、离线 KaTeX 资源、文件监听与 SSE |
| **原生工具** | `test_tools_*.mjs` | 域访问守卫 `lib/guard/`、工具声明表与越权拦截、工作区摘要切片、校验/改写工具与答疑预设 |
| **阅读端纯逻辑** | `test_client_*.mjs` | 单入口构建 `.build/dsh/client.js`、WCAG AA 对比度、字号阶梯与中文排版、列表层级、三栏让位不变量、标注内核、问答引用 chip、插件页槽位与中英字典 |
| **静态契约** | `test_skill_*.mjs`、`test_statuses.mjs`、`test_docs_references.mjs`、`test_feature_docs.mjs`、`test_privacy.mjs`、`test_plugin_metadata.mjs`、`test_memory_rename.mjs` | 技能调用面与规则归属（`rule-owners.json`）、词表与 schema 对齐、文档及源码注释零断链、插件图标与 locale、共享记忆迁移 |

## 真实 DSH 与浏览器测试用法

### 真实 DSH

以下以 POSIX shell 为例。先将 `MARMUSE_DSH_EXPECTED_VERSION` 设为要验证的 DSH 版本并导出。已有对应宿主时直接将 `MARMUSE_DSH_PACKAGE` 指向其包根目录，跳过安装步骤。

```sh
npm install --prefix /tmp/marmuse-dsh "@deepseek-ai/dsh@${MARMUSE_DSH_EXPECTED_VERSION:?请指定待验证的宿主版本}"
export MARMUSE_DSH_PACKAGE=/tmp/marmuse-dsh/node_modules/@deepseek-ai/dsh
npm run test:dsh
npm run test:dsh-contract
npm run test:dsh-cli
```

验收桌面解压包时，可将 `MARMUSE_TEST_PLUGIN_ROOT` 指向包目录，再运行 `npm run test:dsh`。该套件在独立临时配置中创建学习与答疑会话、读取临时课件并检查双路推送，不请求在线模型。

未设置 `MARMUSE_DSH_PACKAGE` 时自动跳过（退出码 3）；可用 `MARMUSE_DSH_EXPECTED_VERSION` 校验宿主版本。

### 真实浏览器

`scripts/tests/browser/harness.mjs` 自动探测本机浏览器（依次检查 `MARMUSE_CHROME` / `CHROME_BIN` / `CHROMIUM_BIN` / `PUPPETEER_EXECUTABLE_PATH`、PATH 与常见安装路径）；未找到时以退出码 3 明确跳过。截图与 `summary.json` 输出到 `.shots/<套件>/`（已 gitignore）。

- 自动化套件：`browser/{reading_routes,reading_position,lesson_body,math,attempts,annotations,ask_quote,related_links,watch_push,locale}_test.mjs`

## 测试夹具（`scripts/tests/fixtures/`）

| 夹具 | 用途 |
| --- | --- |
| `tools.mjs` | 在临时目录生成最小合法科目（`writeSubject`） |
| `client_harness.mjs` | 在 Node 中加载 `.build/dsh/client.js`（由 `client/src/` 打包）并桩接 React / 模块加载器 |
| `mini-react.js` / `client-css.mjs` / `contrast-probe.mjs` | 浏览器回归用的最小渲染器、CSS/token 提取与实测对比度探针 |
| `source_mask.mjs` | 源码注释与字符串区间扫描（架构边界与注释断链检查共用） |
