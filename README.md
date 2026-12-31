<img src="docs/images/icon.png" alt="栖白图标" width="88" align="right">

# 栖白 Marmuse

**把一个学习目标变成一门可以边读、边问、边练的课。**

栖白支持 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 和 Antigravity 桌面端（预览版）。你和学习总控一起确定大纲，按需生成带公式与图示的课件、就地划词提问、做题即时判分，也可以把卡住的知识点单独做成一节补课。

[安装与更新](docs/使用/安装.md) · [学习与阅读](docs/使用/使用说明.md) · [课程分享与备份](docs/使用/课程包.md) · [源码打包](docs/使用/releasing.md) · [项目来源](PROVENANCE.md)

![栖白书架与精装书封](docs/images/preview-bookshelf.webp)

## 界面一览

### 深度阅读与术语划词

![选中课件中的术语，在左侧查看释义](docs/images/preview-reading-glossary.webp)

### 暗色模式与分层练习

![暗色模式下对照课件图示完成右侧练习](docs/images/preview-practice-dark.webp)

### 课内答疑

![课内答疑](docs/images/preview-reading-qa.webp)

## 环境准备

两个平台独立打包，只需安装你使用的那一端。

### Antigravity 桌面预览版

使用支持 MCP Apps 的 Antigravity 桌面应用和 Node.js 24 或更高版本。在 Windows 上解压 `Marmuse-Antigravity-版本号-preview.zip`，运行 `Install.cmd`，在 Plugins → Installed 中启用栖白。面板内答疑、建课和修复需要另行安装并登录 `agy`。详见[安装与更新](docs/使用/安装.md)。

### DeepSeek Harness

加载 DSH 插件前，确认本机具备以下 3 项环境。

1. **安装 DeepSeek Harness（DSH）**：要求 **`0.1.7-alpha.1` 及以上**（已在 `0.4.0-rc.1` 验证原生插件加载、学习与答疑会话和工作区推送；宿主缺少旧版工作流组件时会自动降级停用对应可选工具）。前往 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 安装桌面端，在「设置 → 模型」中填入可用模型的 API Key 并确认连通。
2. **安装 Node.js 24 或更高版本**：前往 [nodejs.org](https://nodejs.org/) 下载安装 Node.js 24+。
3. **安装 `pnpm`**：DSH 本地插件安装器依赖 `pnpm`。装完 Node.js 后，在终端运行：
   ```sh
   npm install -g pnpm
   ```
   *(若启用了 Corepack，也可运行 `corepack enable && corepack prepare pnpm@latest --activate`。)*

> Windows 用户如果在 PowerShell 中看到“禁止运行脚本”，可将本文命令中的 `npm` 和 `pnpm` 分别换成 `npm.cmd` 和 `pnpm.cmd`。

在终端执行下面两条命令自检，均能正常输出版本号即可继续（Node 需 `v24.x` 及以上）：

```sh
node -v
pnpm -v
```

## 安装与上手

### 在 DSH 中按包名安装（推荐）

1. 打开 DSH 的插件管理页，点击「添加插件」，输入 npm 包名 **`marmuse`** 并安装。[npm 上的 marmuse](https://www.npmjs.com/package/marmuse) 是 DSH 原生包。Antigravity 使用单独的预览 ZIP。
2. **彻底退出 DSH 后重新打开**（Windows 上仅点右上角 `×` 缩到系统托盘不算重启，请从托盘右键完全退出）。
3. 点击左侧边栏的「栖白」进入书架（需要边聊边读时也可从右侧边栏打开）。

### 在 DSH 中安装本地包

离线安装可从 [GitHub Releases](https://github.com/HuangQi-uwu/Marmuse/releases) 下载对应版本的 `.tgz` 附件；参与开发请按下方[从源码构建](#从源码构建)生成 `marmuse-local` 本地开发包：

1. 将插件包解压到一个**固定目录**。DSH 会从这里加载插件，请保留该目录。
2. 打开 DSH 的本地插件安装入口，选择**同时包含** `package.json`、`cordis.patch.yml` 和 `.build/dsh/client.js` 的目录（若解压后外层多了一层 `package` 文件夹，请进入该文件夹再选）。
3. **彻底退出 DSH 后重新打开**，点击侧边栏的「栖白」即可进入书架。

同一 DSH 档位只装一种（不要同时加载 `marmuse` 与 `marmuse-local`）。切换安装来源前请先备份书库并移除旧插件，详见[安装与更新](docs/使用/安装.md)。

### 上手提示

- **自带两节导览课**：首次在空书库打开栖白，书架会自动放进两节 5 分钟互动导览课（《没有人想读新手教程，所以我只写两节课》），按一遍快捷键、试一次划词提问和做题就能上手，用完直接在「设置 → 存储」里删掉即可。
- **书库位置**：默认保存在 `~/Marmuse`，可在栖白内「设置 → 书库」切换目录或新建独立书库。
- **在两端切换**　两端插件版本可以不同，使用同一书库前请确保两端都已支持书库锁。先在原端退出书库，再在另一端进入。不同书库可以同时使用。课程、进度和学习记忆跟随书库，会话留在各自平台。
- **隐藏预设说明**：学习和答疑预设由插件自动调度，在 DSH 普通聊天预设列表里看不到它们属于正常现象。

## 功能速查

| 想做什么 | 从哪里开始 |
| --- | --- |
| 定制课程与大纲 | 在书架点「新立一册」选「快速建课」或「深度定制」；已有课程可在大纲页调整「课程预设」 |
| 调配色、纸张与书封 | 在「设置 → 外观」切换 9 套人文配色与 5 种纸张质感；书架支持精装版式或自定义封面图 |
| 读公式、记批注、划词问 | 支持离线 KaTeX 公式与 SVG 图示；选中正文可查术语、查找、加高亮注释或带原文提问 |
| 切换答疑风格与模型 | 在「设置 → 答疑偏好」选择答疑风格。在问答框底部选择可用模型、点加号添加文件。回答下方按宿主实际返回的数据显示 tokens 与 TPS |
| 分层练习与即时判分 | 题目覆盖「读懂、改对、查错、造出」四层；客观题即时判分，预测验证题与开放题支持要点自评 |
| 局部修订与单课补课 | 课件内可发起「局部修订」或「整课重做」（预览差异确认后再发布）；大纲或侧栏可单独申请「补充课程」 |
| 书库存档与问题修复 | 在「设置 → 存档」可一键全库快照与回档；遇到课件或文件异常可在「设置 → 问题修复」丢入截图或报错日志排查 |
| 分享课程或迁移书库 | 在「设置 → 存储」导入或导出 `.marmuse.tgz` 课程包（分享包默认剥离个人作答与批注，完整备份保留全部记录） |

## 常见排查

- **按包名安装提示版本过旧或 `declares no dsh.bundle`**：新版本刚发布时国内镜像源可能存在短暂同步延迟，在 DSH 添加插件弹窗右下角将「安装源」切换为 npm 官方源重试，或稍后等待镜像同步完成。
- **DSH 提示找不到插件入口**：确认所选目录内同时存在 `package.json`、`cordis.patch.yml` 与 `.build/dsh/client.js`（直接选源码仓库根或未进入 `package/` 子目录都会失败）。
- **装完侧边栏没出现「栖白」**：确认不是最小化到托盘，而是完全退出 DSH 进程后重开；同时确认终端里 `pnpm -v` 可正常执行。
- **备份与更新**：学习数据保存在所选书库目录（含隐藏的 `.learning/`），换机或大版本更新前先备份整个书库；更新插件时将新版解压到新目录加载并重启，确认无误后再清理旧目录。

## 项目架构

两端共用阅读器、问答面板和教学流程。DSH 提供原生会话和模型服务，Antigravity 通过 MCP Apps 显示阅读器，通过 agy 调用教学 Agent。下图以 DSH 为例。

![栖白产品层通过课程核心读写本地学习工作区，通过 DSH 适配层使用宿主的模型、会话与原生输入栏](docs/images/architecture.png)

在源码仓库中，阅读界面位于 `client/src/`，教学调度和技能分别位于 `lib/ask/` 与 `preset/skills/`。课程规则和文件读写分别由 `lib/core/`、`lib/workspace/` 处理。宿主接口定义在 `lib/host/`，两端适配器分别位于 `hosts/dsh/` 与 `hosts/antigravity/`。

## 从源码构建

在源码仓库根目录打开终端，依次运行以下命令：

```sh
npm ci
npm run pack:dsh
```

最后一条命令会在 `dist/` 生成 `marmuse-local-版本号.tgz`。接下来按[在 DSH 中安装本地包](#在-dsh-中安装本地包)的步骤解压并加载插件。

本地双端试用可运行 `npm run pack:desktop`，同时生成 DSH 的 TGZ 和 Antigravity 的预览 ZIP。运行 `npm run release:preview` 可在 `.preview/` 查看双端发行包及 SHA-256 校验文件。详见[打包与核验](docs/使用/releasing.md)。

开发者可以从源码仓库的 `docs/README.md` 查找模块入口，提交改动前请阅读 `CONTRIBUTING.md` 和 `scripts/tests/README.md`。

## 来源与许可

栖白（Marmuse）由 HuangQi-uwu 维护，早期从 Cattofu 的 [StudyMate](https://github.com/Miaotofu01/Study-Mate) 迁入了阅读与答疑界面、学习工作区、作答与标注、宿主工具和文件监听等模块，也沿用了部分教学预设、技能、数据格式和模板。

栖白随后重构了阅读定位、记录保存、权限校验和课件解析，并扩展了建课、补课、修订、存档回档和课程包导入导出。具体迁移范围和原样保留的文件见[来源与改动记录](PROVENANCE.md)。主程序采用 [MIT 许可](LICENSE)，其他组件的来源与许可见[第三方声明](THIRD_PARTY_NOTICES.md)。
