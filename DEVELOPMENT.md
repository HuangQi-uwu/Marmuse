# Windows 安装包校验

`fix/windows-tar-utf8` → `main`，已实现，待验收。

GitHub Checks #14 在 Windows 读取 DSH 安装包时报告 7 个文件名不可读。本地包包含 7 个中文路径。复用 Node.js 解析逻辑读取 UTF-8 和 PAX 路径，不改变安装包格式或放宽校验。

- [x] 共享归档读取逻辑，移除校验脚本对系统 tar 的依赖。
- [x] Windows 与 Ubuntu 打包和预览通过。核对 316 个文件名及 7 份中文路径文档内容，验证 PAX 路径覆盖及越界拦截。
- [x] Ubuntu 全量测试和真实 DSH CLI 安装、更新、卸载通过。
- [x] 浏览器和 AGY 回归通过，AGY 共 24 项。
- [ ] 本地验证通过后按开发者授权合入 main，跟踪 GitHub 的 Windows 和 Linux 作业。
