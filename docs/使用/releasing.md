# 栖白本地打包

## 从固定版本构建

1. 在源码根目录核对当前提交和未提交文件。首次构建或锁文件变化后运行 `npm ci`。直接使用现有版本时，无需切换分支或改版本号。
2. 在源码仓库中暂存待提交文件并运行 `npm run check:privacy`。运行 `npm test`、`npm run test:browser`，再运行 `npm run check:distribution` 核对原生入口、包清单、第三方许可及[来源记录](../../PROVENANCE.md)中的图标和 KaTeX 摘要。若资源变化，先核对来源与修改范围，再更新记录。每次发放前运行 `npm run test:release`。
3. 运行 `npm pack`。打包前会自动构建阅读端并复查分发文件。将生成的 tgz 解压到新的空目录，如 `Marmuse-0.1.0`，去掉外层 package 目录。
4. 在解压目录运行 `node ./bin/marmuse.mjs --version` 核对版本，按[安装说明](安装.md)在 DSH 加载。保留旧目录直到验证完毕。

## 维护版本号

准备新版本时从主分支创建形如 `release/0.1.0` 的版本分支，在该分支执行 `npm run version:branch`。核对包清单和锁文件的版本后一起提交。版本号由三段数字组成，插件目录用 `Marmuse-版本号`，Git 标签可用 `v版本号`。

插件包保留 `private: true`，本地打包不发布到 npm。源码与可加载插件包分开发放。
