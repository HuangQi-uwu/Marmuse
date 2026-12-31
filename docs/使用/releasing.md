# 栖白打包与发布

日常提交、推送、合并 PR 只触发检查。正式发布需要在 GitHub 的 **Actions → Release Marmuse → Run workflow** 中选择 `main` 并勾选正式发布。工作流合入默认分支后才会出现在列表中。

| 目的 | 操作 | 产物 |
| --- | --- | --- |
| 两端本地试用 | `npm run pack:desktop` | `dist/marmuse-local-版本号.tgz` 和 `dist/Marmuse-Antigravity-版本号-preview.zip` |
| 仅 DSH 试用 | `npm run pack:dsh` | `dist/marmuse-local-版本号.tgz` |
| 仅 Antigravity 试用 | `npm run pack:antigravity` | `dist/Marmuse-Antigravity-版本号-preview.zip` |
| 本地开发 | `npm pack` | 当前目录的 `marmuse-local-版本号.tgz` |
| 本地预览双端发行包 | `npm run release:preview` | `.preview/` 下的 DSH 正式格式 TGZ、Antigravity 预览 ZIP 和 `SHA256SUMS.txt` |
| 云端预览 | 选择版本类型，保持正式发布未勾选 | Actions 的 `marmuse-preview` 附件，保留 7 天 |
| 正式发布 | 按下文选择类型并勾选正式发布 | npm 上的 DSH 包、版本标签、更新日志和包含三个附件的 GitHub Release |

### 本地双端构建

首次准备或依赖有变化时先运行 `npm ci`。使用 `npm run pack:desktop` 同时生成两端试用包。DSH 前端输出到 `.build/dsh/client.js`，解压时保留整个目录结构。`npm run build:antigravity` 输出可调试的 `.build/antigravity/`，ZIP 每次在空目录组装。`dist/` 只存最终安装包。这些目录均不入库。

DSH 试用包保留私有标识并移除开发脚本和开发依赖声明。DSH 清单只收原生服务、编译后的前端和共享资源。Antigravity 校验依赖图并按允许的路径打包，禁止夹带 DSH 入口和宿主服务。可用 `node scripts/verify-desktop.mjs` 重新检查成品。GitHub 发布沿用 DSH 正式包名 `marmuse`，Antigravity 保留预览标识。

两端试用包共用根目录 `package.json` 的版本。打包后自动核对两个归档内的清单、入口文件和版本，检查有无夹带书库或本机 CLI。该命令只生成本地包，不安装或发布。TGZ 检查使用系统 tar。ZIP 由开发依赖 fflate 按固定顺序和时间戳生成，不再需要 bsdtar。

源码包始终为 `marmuse-local`，保留 `private: true`。分发脚本在临时目录生成 `marmuse`，同步修改宿主补丁、预设引用和阅读端模块名。预览不会创建标签、推送提交或向 npm 上传内容。预览包使用正式版的插件标识，请在单独的 DSH 档位试装。

## 一次构建，两个平台

手动工作流先运行 Linux 和 Windows 检查。只读构建任务根据所选版本生成以下三份文件，校验包内入口与版本，并解压 ZIP 运行 Antigravity 测试。以 `0.2.0` 为例：

- `marmuse-0.2.0.tgz` 供 DSH 安装。只有这一份会上传 npm。
- `Marmuse-Antigravity-0.2.0-preview.zip` 供 Windows 桌面端安装。保留预览标识，和 DSH 使用相同版本号。
- `SHA256SUMS.txt` 包含上述两个文件的 SHA-256 摘要。下载后在同目录运行 `sha256sum -c SHA256SUMS.txt`，或在 PowerShell 运行 `Get-FileHash -Algorithm SHA256 -Path *.tgz,*.zip` 对照。

每次手动运行都会生成 `marmuse-preview`。不勾选正式发布时到此结束。勾选后，发布任务下载**同一次运行**的构建产物，按构建任务传递的摘要再次核验。它不重新构建，创建版本提交和标签前、上传前都会检查。单独发起的另一次运行会重新构建。

本地 `npm run release:preview -- minor` 可按当前清单试算下一个次版本，不改源码版本、不创建标签。云端还会检查标签历史和目标提交。发布前确认 main 的版本与最近正式标签一致。两个宿主的安装与升级方法见[安装说明](安装.md)。

## 首次发布

1. 确认准备发布的版本号（首版为 `0.1.0`）。在 GitHub 选择 `initial`，**不勾选正式发布**。等待检查通过，下载 `marmuse-preview`，解开外层压缩包，保留里面的 `.tgz`。记下本次运行对应的 main 提交，在首发完成前暂停合并其他改动。
2. 试装并确认无误后，才执行下面这条会公开发布的命令。在下载目录中用已登录的 npm 账号运行，按提示完成双重验证。请使用云端生成的原始文件，不要解包重打。Windows PowerShell 可使用 `npm.cmd`。

   ```sh
   npm publish ./marmuse-0.1.0.tgz --access public --ignore-scripts --registry=https://registry.npmjs.org/
   ```

3. 确认 npm 已显示该版本，再在同一 main 提交上选择 `initial` 并勾选正式发布。工作流先核对 npm 上该版本与本次构建的完整性摘要，匹配后才写入更新日志、创建 `v0.1.0` 和 GitHub Release，附上同一份安装包。首发模式不会再次上传 npm。
4. 为后续版本，在 npm 的 `marmuse` 包设置里选择 [Trusted Publisher](https://docs.npmjs.com/trusted-publishers/) → GitHub Actions，填写所有者 `HuangQi-uwu`、仓库 `Marmuse`、文件名 `release.yml`，Environment 留空，允许直接执行 `npm publish`。无需在 GitHub 保存 npm Token。若配置有首次使用期限，请在下次发版前确认仍有效。

## 后续发布

在 `main` 上选择 `patch`（修复）、`minor`（新增功能）或 `major`（主版本升级）。例如从 `0.1.0` 分别升到 `0.1.1`、`0.2.0` 或 `1.0.0`。可以先预览，再勾选正式发布。无需手动修改版本号。

校验通过后，云端更新清单、锁文件和 `CHANGELOG.md`，将版本提交和标签一起推到 main。通过 npm 可信发布上传 DSH 包，核对完整性后创建 GitHub Release，附上同一份 TGZ、Antigravity ZIP 和校验文件。仓库规则需要允许该工作流写入 main、标签和 Release。

如果建标签后失败，先查看 npm 和 GitHub 的已有版本。在原 Actions 运行中选择 **Re-run failed jobs**，保留原提交和发布参数。构建附件保留 7 天。重试时只补缺失附件，已存在文件的摘要必须匹配。若构建附件已过期，需在原运行中重跑全部任务。不要删除标签或覆盖已发布的版本。

## 从固定版本构建

1. 在源码根目录核对当前提交和未提交文件。首次构建或锁文件变化后运行 `npm ci`。直接使用现有版本时，无需切换分支或改版本号。
2. 在源码仓库中暂存待提交文件并运行 `npm run check:privacy`。运行 `npm test`、`npm run test:browser`，再运行 `npm run check:distribution` 核对原生入口、包清单、第三方许可及[来源记录](../../PROVENANCE.md)中的图标和 KaTeX 摘要。若资源变化，先核对来源与修改范围，再更新记录。每次发放前运行 `npm run test:release`。
3. 运行 `npm pack`。打包前会自动构建阅读端并复查分发文件。将生成的 tgz 解压到新的空目录，如 `Marmuse-0.1.0`，去掉外层 package 目录。
4. 在解压目录运行 `node ./bin/marmuse.mjs --version` 核对版本，按[安装说明](安装.md)在 DSH 加载。保留旧目录直到验证完毕。

## 单独给本地开发包编号

可选用形如 `release/0.1.0` 的本地分支，执行 `npm run version:branch` 将分支版本写入清单和锁文件。仅用于本地试装，不要把临时版本号合并到 main。
