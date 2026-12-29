# 参与栖白 Marmuse

欢迎提交问题、文档改进或代码。先在 Issues 搜索类似问题。涉及明显行为变化时，建议先讨论预期效果和兼容性。

## 开发与验证

1. 准备 Node.js 24 或更高版本、npm 和 Chrome 或 Chromium。从 main 创建工作分支，在根目录运行 `npm ci`。
2. 阅读[文档索引](docs/README.md)，用临时学习目录复现问题。新增行为请补回归测试。
3. 修改功能说明时，先用 `npm run test:docs` 核对文档与实现。用 `git add` 暂存要提交的文件，再运行 `npm run check:privacy` 检查暂存区。提交前运行 `npm test` 和 `npm run test:browser`。Windows 符号链接测试需要相应权限。真实 DSH 测试和各类前置条件见[测试说明](scripts/tests/README.md)。
4. 一个 PR 聚焦一个问题，说明改动、验证结果和未验证项。提交信息可用 `fix(答疑): 修正引用顺序` 这样的格式。

不要提交个人学习工作区、访问令牌、真实作答、依赖目录或生成的构建文件。公开反馈请使用虚构数据和脱敏日志。新增第三方内容请说明来源及许可，并执行 `npm run build:client`、`npm run check:distribution` 和 `npm run test:release`。安全问题请参阅[安全报告说明](SECURITY.md)。
