# Marmuse 组件来源与许可

栖白由 HuangQi-uwu 维护。主程序采用 [MIT 许可](LICENSE)，各组件的来源、适用条款和修改范围见下文及[来源与改动记录](PROVENANCE.md)。列出来源不表示原作者认可本项目。

## 当前分发的软件、配置与字体

| 来源 | 随包内容和修改 | 署名与许可 |
| --- | --- | --- |
| [StudyMate](https://github.com/Miaotofu01/Study-Mate/tree/f281cbf78eb36ca769fee0d407ddc59aee9ffc9d) | 继承并修改阅读器、学习工作区、工具、模板和配套资料 | Copyright (c) 2026 Cattofu，见 [MIT 许可](LICENSES/StudyMate.txt) |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | [学习预设](preset/learning/agent.cordis.yml) 保留标准预设的部分配置和注释，调整技能与工具注册。DSH 宿主程序由用户另行安装 | Copyright (c) 2026 DeepSeek，见 [MIT 许可](LICENSES/DeepSeek-Harness.txt) |
| [Acorn 8.19.2](https://www.npmjs.com/package/acorn/v/8.19.2) | 交互组件 JavaScript 静态分析 | [MIT 许可](lib/workspace/vendor/acorn-LICENSE.txt) |
| [parse5 8.1.1](https://www.npmjs.com/package/parse5/v/8.1.1) | 交互组件 HTML 解析 | [MIT 许可](lib/workspace/vendor/parse5-LICENSE.txt) |
| [entities 9.0.0](https://www.npmjs.com/package/entities/v/9.0.0) | parse5 字符引用解析 | [BSD-2-Clause 许可](lib/workspace/vendor/entities-LICENSE.txt) |
| [yaml 2.9.1](https://www.npmjs.com/package/yaml/v/2.9.1) | 由 esbuild 从浏览器入口打包语法树、行号与节点判断接口，保留原始许可 | Copyright Eemeli Aro，见 [ISC 许可](lib/core/vendor/yaml-LICENSE.txt) |
| [KaTeX](https://github.com/KaTeX/KaTeX) 0.18.7 | 浏览器脚本和精简字体引用后的 CSS，经 StudyMate 引入 | Copyright (c) 2013-2020 Khan Academy and other contributors，见 [MIT 许可](client/vendor/katex/LICENSE) |
| KaTeX 字体 | 20 个 WOFF2 字体，保留字体名称声明 | Design Science, Inc. 和 Khan Academy，见 [SIL OFL 1.1 及保留字体名](client/vendor/katex/fonts/LICENSE) |
