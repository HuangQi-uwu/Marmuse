# 校验与改写结果速查

按工具返回的报告判定能否交付。参数与读写范围见[原生工具速查](tools.md)。

## 大纲、课件与图片库校验

```text
{ reports: [ { file, kind?, dir?, indexFile?, rows?, node?, poolFile?, poolPresent?,
               summary, blocking, blockingCount, problems: [ { file, line, message, blocking, column? } ] } ],
  blocking, blockingCount, summary }
```

- `problems` 每条带 `file` 与 `line`（1 起），`blocking: true` 是阻断、`false` 是提示——**打回按它，不按你自己的判断**。
- 公式错误按报告定位原文；若提示无法加载 KaTeX，先保留交稿，检查插件安装后重新校验，不要求作者删改公式或消耗内容返修次数。
- `validate_lesson` 另给两份对账清单：`anchors: [{ text, resolution, line, keys }]`（`resolution` 四态：`resolved` / `stale` / `ambiguous` / `missing`，**多匹配绝不静默取第一个**）与 `orphans: [{ key, line, count }]`（题库里没有对应锚点的键）。
- `validate_lesson` 的分层按**「题库文件在不在」**：题库文件还没产出时（讲解交稿那一步），题目位置相关的**不阻断**——`problems` 里只有一条 `blocking: false` 的「待对账」提示（带处数），`summary` 是放行；**格式层照旧逐条阻断**。文件在盘上而内容读不进来（坏 JSON、顶层不是对象）照旧逐条阻断，不算「未产出」。
- 空值口径：没问题时 `problems: []`、`blockingCount: 0`、`summary: "放行——没有问题"`；文件不存在是**一条阻断问题**（`line: 1`），不是异常。
- `validate_curriculum` 给科目目录（或 `RESOURCES.md` 本身）时，`reports` 里可能多一份 `kind: 'resources'`：判的是**「资源清单」对大纲节点的覆盖率**——每条来源在行末写 `· 服务 node.id`（多条用「、」分隔），于是「还有 N 个节点指不出一处来源」与「条数超过节点数 × 2」都报得出来。这几条**全是提示**（`blocking: false`）：只有缺少必要依据时才派「资料收集」补收集。
- `validate_pool` 还会**按文件头复算**：文件头与扩展名是否一致（存成 `.png` 的 HTML 错误页）、宽高与索引的「尺寸」列是否对得上（`尺寸` **以文件头为准**，页面标注可能被缩放过）。这几条判据**全是提示**——现存工作区里已经存在的这类问题不该升级即整片变红；图片库修复范围与次数见 `lesson-design` 的 `references/visual-design.md`。

## 交接校验

- `validate_handoff` 的形状不同：`{ stage, verdict: 'pass' | 'block', blocking, blockingCount, role: string | null, outputs: <产物条数>, files, summary, problems }`。`verdict: 'block'` 时**不搬、不删 stage**。按[交接协议](../../../../docs/规范/Agent交接协议.md)检查任务单和内容，放行时 `files` 是可复制文件列表。

## 课件重排与空位理由

```text
renumber_lessons → { subject, dryRun, ok, renames: [ { node, ext, from, to, applied } ],
                     changedNodes: [ … ], duplicates: [ { node, ext, files } ],
                     untouched: [ { file, reason } ], summary, problems }
apply_empty_reasons → { subject, node, file, dryRun, ok,
                        inserted: [ { anchor, reason, line } ], summary, problems }
```

- 都支持 `dryRun`：只算不改，回报"将要改的名 / 将插入的行与位置"。
- `duplicates` 与 `untouched` 是**如实报出的不确定**（同名两份、认不出的命名），不是静默跳过。
- `ok: false` 时看 `problems` 与 `summary`，别把它当"跑完了"。

**打回给谁按问题的归属**：正文与锚点格式 →「讲解」，题库与空位理由 →「出题评估」，缺的是共享层或科目元数据文件 → 总控自己按 `record-keeping` 补齐。**别把工具报的问题转述成自己的判断**，原文转给产出者。
