# Agent 交接协议

> **定位**：定义子代理通过 `<subject_path>/.stage/<角色>-<任务>/deliver/` 向总控交付产物时的机器交接边界。交接时预验本批次内容，正式落位后按领域复验。

## 目录结构

总控先写任务单。经 `.stage/` 交付的角色在同一批次下写产物和交接清单。

```text
<subject_path>/.stage/<角色>-<任务>/
├── task.json
├── handoff.json
└── deliver/
    └── ...
```

直写例外遵循[文件归属](文件归属.md)。共享和科目记忆、图片库、单独委托的速查页、资料收集的教材和来源存档不放入整课清单。

## `handoff.json` 契约

唯一数据契约见 [agent-handoff.schema.json](../../schemas/agent-handoff.schema.json)：

| 字段 | 说明 |
| --- | --- |
| `schema_version` | 固定为 `1` |
| `role` | 新任务为 `resource-scout` / `curriculum-designer` / `practice-evaluator`，必须与实际派工一致 |
| `subject` | 科目 slug |
| `node_id` | 节点级任务写节点 id；科目级任务写 `null` |
| `status` | `succeeded` / `blocked` |
| `outputs` | `deliver/` 内产物清单；相对 `deliver/` 的 `/` 路径，`kind` 为 `file` 或 `tree` |
| `checks` | 本轮**实际执行过**的机器检查及结果，无则 `[]`，严禁虚报 `passed` |
| `gaps` | 非阻断缺口；`status: blocked` 时必须写清阻塞原因 |

- 仅 `kind: file` 可附 `sha256`（校验器按盘上真实字节复算）；不得将 `handoff.json` 自身写入 `outputs`。

## 状态与路径硬约束

- **`succeeded`**：至少声明一个 output，且 `checks` 中所有检查均为 `passed`。
- **`blocked`**：必须在 `gaps` 说明原因；`deliver/` 中保留的排障产物仍须全部登记在 `outputs`，临时草稿放 `deliver/` 之外；总控**不得合盘**。
- **manifest 优先**：自然语言回复不能覆盖缺失或非法的 `handoff.json`。
- **路径与覆盖**：一律使用相对 `deliver/` 的 `/` 路径，禁止绝对路径、盘符、反斜杠、`.`、`..`；`deliver/` 下每个普通文件都必须被 `outputs` 覆盖；`.stage/`、批次目录、任务单、manifest、`deliver/` 及其子项禁止使用符号链接或目录联接。

## 交付示例

```json
{
  "schema_version": 1,
  "role": "curriculum-designer",
  "subject": "linear-algebra",
  "node_id": null,
  "status": "succeeded",
  "outputs": [
    { "path": "curriculum.yaml", "kind": "file" }
  ],
  "checks": [
    { "name": "marmuse_validate_curriculum", "status": "passed" }
  ],
  "gaps": []
}
```

## 任务单与恢复

总控可直接设计简单大纲，按需委托资料收集或复杂大纲设计。课程生成仅由阅读端按钮启动的独立制作会话委托。委托方派工前创建独立批次，路径为 `<subject_path>/.stage/<最终签署角色>-<节点id或slug>-<唯一编号>/`。每次只派一个写入者，先写同级的 `task.json`，再把绝对路径交给角色。举例，点击生成一课时，首课任务单如下。

```json
{
  "batch": "practice-evaluator-mean-marmuse-lesson-00000000-0000-4000-8000-000000000001",
  "subject": "stats",
  "role": "practice-evaluator",
  "shuffleVersion": 1,
  "task": "bundle",
  "node": "mean",
  "authorized": ["mean"],
  "author": "learning-coach",
  "session": "marmuse-lesson-00000000-0000-4000-8000-000000000001",
  "phase": "writing",
  "repairs": 0
}
```

- `batch` 精确等于批次目录名。`author` 记当前作者。插件创建的单课任务中，`session` 始终保留制作会话标识，子会话 id 按角色记在 `authors`。切换作者不得改动 `session`、`shuffleVersion` 与最终签署者 `role`。交接工具只接受 `review` 和 `copying` 两个阶段，`repairs` 必须为 0 或 1。
- 科目级任务的 `task` 为 `subject`，`node` 为 null，`authorized` 可为空数组。调用工具时省略 node 和 task。课设只交 curriculum.yaml，资料收集只交 RESOURCES.md。图片库等直写例外沿用[文件归属](文件归属.md)。
- 每个节点另起批次。讲解写暂存正文、锚点及引用的交互组件，完成后停止写入。制作会话先置 `draft-ready` 并停笔。共享引擎校验正文、锚点和交互组件，通过后将 `phase` 置为 `writing-quiz`，将 `author` 置为 `practice-evaluator`，再由独立出题评估接手同一目录并签署整课。仅在本批次内复用同一角色的可用会话。
- 整课的 `bundle` 同时交 `lessons/NNNN-id.md` 与同名题库，至少有一处锚点能取到题。正文引用的每个 `interactive/<id>.html` 都须列入 `outputs`，发布时由插件打包。单独加练用 `quiz`，由出题评估签署，只交完整题库，对照正式正文。加练在各锚点末尾追加，工具比对原题内容及顺序。review 时必须有新增，copying 时允许已经复制到位的相同题库。跟做练习直接放在正文中。

## 验收与发布

按钮发起的整课由插件创建批次和任务单。插件按阶段切换作者，在 `review` 联合核对正文与题库。若制作会话停笔时仍在 `writing-quiz`，插件可根据签署清单推进到 `review` 或 `blocked`，后续验收仍须通过。插件重新核验任务单、清单、课程内容及大纲和预设版本，先发布附件与题库，最后写正文。已有文件不覆盖，共享环境说明需与原件一致。正式复验通过才清理本批次，失败时保留暂存，只回退本次新增且未被改动的文件。

按钮请求返回 202 表示已受理。不同节点可并行，每个节点同时只制作一份。插件在 `.stage/generation.json` 按节点记录各自委托，兼容原单条记录，按任务单阶段更新大纲。制作会话单轮结束时若还在写作，继续等交接。进入 `review` 且制作会话停笔后才复验。等待上限为 30 分钟，超时释放插件侧的占用，不强制终止宿主会话。

[共享校验与返修](../../lib/ask/lesson-repair.ts)仅处理本批次的暂存稿。先按解析器指出的行修正可判定的缩进并复验。内容问题由原作者返回指定行的替换建议，组件按 ID 单独返回。出题评估对题库修改或已签署后的讲解变更重新确认。每次自动处理按讲解与题库各限两次，相同错误没有改善时停下，用户可选择「继续修复」。次数累计到制作索引对应作业的 `repairs.body` 和 `repairs.quiz`，用量沿用原作业。任务单旧字段 `repairs` 保持原契约。环境故障不派发内容修改。

中断后先在大纲刷新状态。若原会话仍在写作，等它交稿。制作索引 generation.json 仅接受 format 为 2 的 jobs 数组，每个节点对应一个独立出题角色签署的作业。遇到旧索引或不合规作业保留原件并停止恢复。不得篡改原签名、会话、任务单或生成记录。由出题评估签署且版本一致的 `review` 或 `copying` 批次可点「复验并发布」，复用原稿且不重新派工。复制中断时逐字节核对正式文件，只补缺失项，遇到差异保留现场。即使正文已复制，仍须完成正式复验。阻断或超时后没有可交接稿时，先核实制作会话已停，再由学习者重试。重新制作会另开批次并保留旧稿。没有生成记录的历史批次不自动接管。

以下手工搬运步骤用于总控负责的科目准备。

1. 签署者最后写 handoff.json 并停笔。总控把任务单更新到 `review`，按原派工值调 [marmuse_validate_handoff](../../preset/skills/learning-system/references/tools.md)。缺任务单的旧草稿保留，只有能从原委托还原范围时才能补单重验。
2. 阻断时工具返回空文件列表。总控保留现场，将路径、行号和错误原文发回对应作者。仅对可修复的问题退回一次，先将 repairs 置 1、把旧清单移至本批次的历史目录并切回写作阶段，签署者刷新清单后再进入 review。再次失败、作者报告缺材料或权限冲突，置 `blocked` 并报告原因。
3. 放行后先记 `copying`，复制前备份本次明确需要更新的旧生成物，按返回的 files 逐项复制，记录已完成路径。不得覆盖学生数据、独立编辑和其他批次。交接校验工具只读，科目准备的复制与阶段更新由总控执行，多文件复制不具备事务性。
4. 正式路径复验内容或科目数据。通过才记 `complete` 并仅清理本批次。复验失败时保留现场，已复制项只在确认没有后续改动时按备份恢复，冲突时停下并列明受影响路径。
5. 中断后按任务单恢复。写入中先核实原作者状态，仍在运行则等通知。写作阶段即使有旧清单也须核实本轮已完成。已交接先重验，复制中断则核对正式文件与通过校验的暂存文件，相同项跳过，缺失项续办，有差异先检查备份。完成批次只需收尾。阻断批次不能自动重开。工具核对任务单当前值，调度顺序、真实修订次数和会话复用仍由总控负责。

## 独立补课

本流程独立于主线任务单与位次重排。总控仅写指定的 `.stage/supplement-<UUID>/plan.json`，字段见 [learning-system](../../preset/skills/learning-system/SKILL.md)。确认后在指定批次启动专用制作会话。讲解只交 `0001-<id>.md` 和正文锚点，停笔后由独立出题评估交同名题库，至少一处锚点有题。最后由出题评估写 `review.json`，成功时为 `{"ready":true,"role":"practice-evaluator"}`，失败时将 `ready` 置为 `false` 并填写 `summary`。插件在作者停笔后检查文件边界、标题、正文、锚点、公式及题库，随机排列允许换序的单选题。未通过时保留现场，用户可重试。

制作消息会分别给出正文、题库与交稿确认文件的完整目标路径。作者按路径直接写入批次根，不另建交付子目录。插件等待交稿标记且作者停笔后发布。方案讨论阶段可无 signer。制作、失败恢复及完成记录的 signer 必须为 practice-evaluator，交稿确认的 role 须与之相符。遇到嵌套交付、缺失或不符的签署信息时停止发布并保留原件。失败状态与恢复所需的最小请求信息保存在批次 `request.json`，宿主重启后展示为待恢复状态，不自动重放模型调用。

发布仅复制核验过的内容，并在独立目录写入 `lesson.json` 的 id、title、objective 和 created，最后整体改名。工作区位置见[文件归属](文件归属.md)。补课使用独立进度、作答、标注与修订，不计入主线课数，也不占用主线课程节点。未发布的交稿可由原制作会话修复并重新签署。正式发布后的修订另开修订会话，不复用含临时学习信息的补课制作会话。

## 正式课件修订

单课制作时保留 task.json 的 shuffleVersion、session 和可取得的 authors 角色映射。插件在发布后按节点记录制作会话。修订只接受阅读端请求，优先使用同工作区在线的原制作会话，缺席时由独立学习会话接手。以当前正式课件为准。

修订单独使用 `.revisions/<节点id>/<批次>/`。插件建立 request.json、原稿与 deliver 下同名正文和题库副本。原角色按职责顺序修订副本，制作会话最后写 `review.json`，含 ready 为 true 和非空 summary。不得发布或改动其他文件。插件校验格式和版本，等本人核对差异并确认。修订请求和 current.json 使用 format 1。发布计划 publish.json 及历史恢复只接受 format 2 的完整快照，中断可续办或撤回。局部修订按题目内容标识迁移未变题目的记录，保留进度和标注。大幅改写或整课重做经明确确认后，新版清空本课记录并重置进度。版本记录可预览旧稿和恢复学习记录，恢复另存为新版本。
