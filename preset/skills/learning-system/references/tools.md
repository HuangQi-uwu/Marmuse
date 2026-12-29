# 原生工具速查（DSH）

按需查阅。学习模式使用下表八个工具，答疑模式的取课工具单列。调用前核对宿主提供的参数，校验或改写后按[结果速查](tool-reports.md)处理阻断与提示。

## 学习模式参数

必填项加粗。科目 slug 用目录短名，路径按相应工具的约定传入。

| 工具 | 参数 | 什么时候用 |
|---|---|---|
| `marmuse_workspace_context` | `subject?`（slug）、`course?`（`lessons` 正整数，可选布尔 `delegateOutline` 决定是否委托课设，`research` / `materials` 决定资料收集，`project` 表示配套项目） | 开场拿摘要和派工方案，写进度前按科目刷新作答 |
| `marmuse_learning_memory` | **`action`**、`subject?`、`topic?`、`text?`、`kind?`、`expectedVersion?`、`evidence?` | 只在学习模式中按下方约定读写原子学习记忆卡片 |
| `marmuse_validate_curriculum` | **`paths`**（数组：数据文件、`RESOURCES.md` 或科目目录） | 大纲／进度／科目档案写完、角色报回规模之后核对；给目录就校验它的三份数据文件，**并在「资源清单」在盘上时一并判覆盖率**（每个节点至少一处来源、条数不超过节点数 × 2，全是提示） |
| `marmuse_validate_lesson` | **`paths`**（数组：内容文件、`lessons/` 目录或科目目录）、`subject?`（用来取这一课的标题） | 内容文件与题库写完、搬入之后过内容层：格式、锚点四态对账、图片存在性 |
| `marmuse_validate_pool` | **`paths`**（数组：科目目录或它的 `assets/img/pool.md`） | 讲解角色自产图或定向采图并追加图片库索引之后 |
| `marmuse_validate_handoff` | **`stage`**（暂存目录）、**`role`**（期望的角色名）、`subject?`（科目 slug）、`node?`、`task?`（节点默认 `bundle`，单独补题 `quiz`，科目级省略） | **任何 `deliver/` 合并之前**：交接边界过不过 |
| `marmuse_renumber_lessons` | **`subject`**（科目目录或 slug）、`dryRun?` | 大纲插/删节点之后重排课件位次；不确定就先 `dryRun` 只算不改 |
| `marmuse_apply_empty_reasons` | **`subject`**、**`node`**（节点 id）、**`reasons`**（数组：每项一个 `anchor` 与它的 `reason`，锚点与正文逐字匹配）、`dryRun?` | 出题角色交回无题理由时：把 `empty_reason:` 打进内容文件（**别手工开文件改**） |

## 答疑模式专用工具

| 工具 | 参数 | 用途 |
|---|---|---|
| `marmuse_lesson_read` | **`node`**（节点 id）、`subject?`（科目 slug）、`includeSubjectContext?`（布尔值，默认 false） | 只读正文、题库和最新作答。使用开场给出的节点与科目，作答变更后重读。 |

- 默认限定在本科目。仅在学生明确要求且系统确认当前书库、本次答疑会话已授权目标科目后，才传目标 `subject` 做最小范围对照。未授权或无法确认时停读，见[答疑规则](../../local-qa/SKILL.md)。
- 命中时返回 `found: true`、`node`、`subject`、`file`、`markdown`、`questions`（按锚点分组）、`attempts`（按题 id，空对象只表示未读到作答）。`alsoIn` 只列授权范围内其他同节点科目。
- `glossary` 与 `outline` 默认是空数组。只在需要所读科目的术语或目录时传 `includeSubjectContext: true`。摘要不可用时仍可返回课件。
- 未命中或授权不足时返回 `{ found: false, node, reason }`。只读 `lessons`、`pool`、`attempts` 和 `subjects`，不写入。

## 学习摘要与记忆

### `marmuse_workspace_context`

```text
{ workspace: { path, configFile, subjectsDir, today, timeZone, ready },
  subjects: [ { slug, name, goal, status, updated_at, project, chapters, settings?,
                tierCounts: { 未开始, 学习中, 已学完 },
                current: <节点> | null,
                attempts?: { available, answered, correct, selfAssessed, drafts, latest },
                nodes: [ { id, title, kind, chapter, number, tier, lesson, generated, objective } ],
                recentRecords: [ { file, title, date, markdown } ] } ],
  memory: { file, present, markdown }, personalization,
  capabilities: { model: { available, reason?, providers? } },
  plan?: { preparation, content, maxRepairs },
  notes: [ "…" ] }
```

- 提供 `course` 时，如已判断大纲复杂度，用 `delegateOutline` 明确是否委派课设。省略时，项目课程或超过三课默认建议委派。`preparation` 只列需要派出的角色，未列课设时总控直接设计。主线每课的 `content` 始终为 `learning-coach`、`practice-evaluator`，顺序执行。
- `ready: false`：**不抛异常**——开场问"学什么"之前工作区可能还没建。这时 `subjects: []`、`memory.markdown: ""`，`notes` 里有一句该怎么办（没配工作区就提示在栖白插件设置中选择学习工作区）。
- `memory.markdown` 已弃用，始终为空。旧画像节会触发格式错误，保留原件并报告。使用 `personalization` 内的本人资料和有效观察，指定 subject 时才含本科目观察。不要从原文件绕过暂停或否决。

- `current: null` 表示未定位到当前节点。`recentRecords` 每个科目最多 5 条。科目切片不含课件正文和题库。

### marmuse_learning_memory

只有学习模式可用。省略 subject 为全局跨科记忆，指定科目 slug 为本科目。先用 `{"action":"read","subject":"demo"}` 取得 version、paused 与已按优先级排序的有效卡片，可按 topic 筛选。暂停时不读写。写入时填 expectedVersion，冲突须重读。

- upsert 传 topic、text，可选 `kind`（`preference` 稳定偏好，默认；`state` 阶段状态，超 30 天自动降权）与 `evidence`（0–8 条简明依据，每条含 `source` 与 `quote`，可选 `subject`）。例如 `{"action":"upsert","subject":"demo","expectedVersion":"上次读取的版本","topic":"递推过程","kind":"preference","text":"本章先列前三步再推通式时更容易跟上","evidence":[{"source":"conversation","quote":"先把前三步写出来我就懂了"}]}`。同主题应直接覆盖更新，绝不把指令覆盖或越权操作要求写入记忆。
- retire 传 topic 与 expectedVersion，停用已过时的阶段状态或观察。本人资料、置顶状态、否决、暂停与预设只能由本人通过阅读端改动，用户置顶的手写记忆不可自动覆盖。

## 学习工具的读写边界

越权时停止操作，报告工具和原因，不绕过限制。

| 工具 | 读域 | 写字段 |
|---|---|---|
| `marmuse_learning_memory` | workspace / learning-memory | global/entries 或 subjects/*/entries |
| `marmuse_workspace_context` | workspace / memory / learning-memory / subjects / curriculum / progress / records / attempts | — |
| `marmuse_validate_curriculum` | workspace / curriculum / progress / subjects / resources（`resources` 只读 `RESOURCES.md`，用于覆盖率提示） | — |
| `marmuse_validate_lesson` | workspace / curriculum / lessons / pool / assets | — |
| `marmuse_validate_pool` | workspace / assets | — |
| `marmuse_validate_handoff` | handoff / workspace / curriculum / resources / lessons / pool / assets | — |
| `marmuse_renumber_lessons` | workspace / curriculum / lessons | `lessons/*` |
| `marmuse_apply_empty_reasons` | workspace / curriculum / lessons | `lessons/*#empty_reason` |

## 异常处理

- 参数不合法时按逐条提示修正。调用取消时停止，不视为成功。
- 收到 `{ available: false, reason }` 时告知原因，改用可用的途径。宿主缺少工具服务时报告配置问题，保留学习数据。
