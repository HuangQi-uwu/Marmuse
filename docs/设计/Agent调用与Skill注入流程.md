# Agent 调用与 Skill 注入流程

图中实线表示会话、派工和业务步骤，虚线表示提供上下文、读取协议或参考资料。菱形标出分支。**调用 Skill 时仍在原会话中，派出 subagent 才创建新的角色上下文。**

先按需求找图。改帮选方向看图 2，改讲课与出题看图 3，改答疑、补课、修复看图 4。若改了正文却仍看到旧提示，先对照图 1 和文末的注入位置。

## 图 1　什么会进入上下文

```mermaid
flowchart TB
  H["DSH 挂载预设"] --> L["学习模式"]
  H --> Q["答疑模式"]
  L -.-> LP["persona 前缀 · 指向 learning-system"]
  L -.-> LC["技能目录 · 5 份名称与描述"]
  Q -.-> QP["persona 前缀 · 指向 local-qa"]
  Q -.-> QC["技能目录 · 仅 local-qa"]
  LP -.-> C["当前会话"]
  LC -.-> C
  QP -.-> C
  QC -.-> C
  I["插件 inject / followup<br/>仅对应事件发生时"] -.-> C
  C --> M{"需要完整指令？"}
  M -->|按名调用 skill| B["加载对应 SKILL.md 正文"]
  U["用户显式调用可见技能"] -.-> B
  B -.-> R["按需读取 references 文件"]
  C -->|学习模式按任务派工| A["subagent · 新上下文"]
  A -.-> F["按绝对路径 read 角色 SKILL.md"]
  F -.-> P["讲解和出题另加载教学协议"]
```

两套预设均设置 `includeDefaultRoots: false`，不扫描默认全局技能目录。学习预设扫描插件技能根目录，答疑预设只扫描 `local-qa`。目录列出可调用项，实际加载和派工以会话记录为准。

| 进入方式 | 去哪里改 | 影响 |
| --- | --- | --- |
| 预设前缀 | [学习模式](../../preset/learning/agent.cordis.yml)、[答疑模式](../../preset/qa/agent.cordis.yml) | `persona.config.prefix` 会随预设提供，含角色定位、任务边界和技能路径。仅写路径不会展开整篇正文。 |
| 目录与加载 | [学习模式](../../preset/learning/agent.cordis.yml)、[答疑模式](../../preset/qa/agent.cordis.yml) | `customSkillDirs` 指定目录。描述来自各技能头部的 `description`。正文里的 HTML 注释在加载时会保留。 |
| 角色派工 | [单课制作与派工协议](../../preset/skills/learning-system/references/lesson-production.md)、[学习预设](../../preset/learning/agent.cordis.yml) 的 `tool-subagent` | 4 个角色同时关闭模型和用户直接调用。总控提供规格绝对路径、必要输入与写入边界，要求子会话先读。首次派工用 `subagent`，深度上限 2，禁用 fork。 |
| 原生加载 | [初始化流程](../../lib/workspace/install.mjs) | 直接使用包内技能，加载时仅替换预设中的技能路径，不改写技能文件。 |

学习模式公开 [learning-system](../../preset/skills/learning-system/SKILL.md)、[record-keeping](../../preset/skills/record-keeping/SKILL.md)、[lesson-design](../../preset/skills/lesson-design/SKILL.md)、[layered-practice](../../preset/skills/layered-practice/SKILL.md)、[local-qa](../../preset/skills/local-qa/SKILL.md)。另有四个教学角色和问题修复助手 `repair-agent`，按路径读取。数量以实际目录与[调用面测试](../../scripts/tests/test_skill_frontmatter.mjs)为准。

## 图 2　普通学习、帮选方向与建课

```mermaid
flowchart TB
  A["普通学习对话 · 总控"] -.-> S["learning-system"]
  S --> W["工作区摘要 · marmuse_workspace_context"]
  W -->|未就绪| Stop["提示配置后暂停"]
  W -.->|已就绪| R["加载 record-keeping"]
  R --> D{"本轮意图"}
  D -->|继续旧科| O["核对预设和进度 · 续学或复盘"]
  D -->|科目明确，含编程| N["总控补齐建课信息"]
  D -.->|还没选定方向| E["总控轻量聊 1–2 轮给候选"]
  E -->|选定，复用答案| N
  E -->|退出或暂不决定| X["不建课 · 不写学习文件"]
  N -->|有配套项目| P["总控另给项目候选"]
  N -->|无项目| Y{"学生确认建课方案？"}
  P --> Y
  Y -->|未确认| T["等待或修改方案"]
  Y -->|确认| B["建科目 · 确定准备计划"]
  B -->|教材或外部核实| RS["派 resource-scout 收集资料"]
  RS -->|可选二级派工| Convert["一次性子会话 · 转换本地教材"]
  Convert --> List["整理并验收资料清单"]
  RS -->|无需转换| List
  B -->|不需收集| Design{"大纲复杂度"}
  List --> Design
  Design -->|简单| Self["总控参照课设规格自行设计"]
  Design -->|复杂且委派| CD["派 curriculum-designer"]
  Self --> Done["校验大纲 · 等学生确认预设并点生成"]
  CD -->|验收交稿| Done
```

### 建课与派工关键联动位置

| 想改的行为 | 主要位置 | 联动位置 |
| --- | --- | --- |
| 方向未定兜底与建课确认 | [总控](../../preset/skills/learning-system/SKILL.md) | 选定方向后仍需确认建课方案，保留“退出不写盘”和“已知答案不重复问”。 |
| 建课时的项目选项 | [总控](../../preset/skills/learning-system/SKILL.md) | 配套项目按需提供至少 3 个候选。 |
| 是否另派人收集资料或设计大纲 | [总控](../../preset/skills/learning-system/SKILL.md)、[工作区摘要工具](../../lib/tools/context.ts) | [resource-scout](../../preset/skills/resource-scout/SKILL.md) 允许一次教材转换子任务；[curriculum-designer](../../preset/skills/curriculum-designer/SKILL.md) 也供总控自行设计时参考。 |

## 图 3　点击生成一节主线课

```mermaid
flowchart TB
  Btn["大纲课程卡片 · 生成本课"] --> Plugin["插件创建任务单与独立学习会话"]
  Msg["followup · 单课制作<br/>节点、批次、预设与可用个人资料"] -.-> Session["制作会话 · 跳过普通开场"]
  Plugin --> Session
  Session -.-> Main["learning-system · 单课制作协议"]
  Session -->|派工| Coach["learning-coach · 正文与锚点"]
  Coach -.-> Lesson["加载 lesson-design"]
  Lesson -.-> Ex1["按需读讲解范例与视觉设计参考"]
  Coach -->|停笔，核对正文与配图| Switch["制作会话切换作者 · writing-quiz"]
  Switch -->|独立派工| Eval["practice-evaluator · 题库与实操"]
  Eval -.-> Practice["加载 layered-practice"]
  Practice -.-> Ex2["按需读出题范例"]
  Eval --> Sign["出题人签 handoff.json 并停笔"]
  Sign --> Check{"制作会话预验交接"}
  Check -->|可修一次| Fix["退回责任作者 · 出题人重新签署"]
  Fix --> Sign
  Check -->|阻断未解| Block["blocked · 保留现场"]
  Check -->|通过，停在 review| End["插件复核、换序、发布与复验"]
```

- **调度和写入边界**见 [learning-system](../../preset/skills/learning-system/SKILL.md)、[插件制作入口](../../lib/ask/course.ts)及[交接协议](../规范/Agent交接协议.md)。不同节点可并行，同一批次同时只有一位作者写入。
- **讲解与插图**看 [learning-coach](../../preset/skills/learning-coach/SKILL.md)、[lesson-design](../../preset/skills/lesson-design/SKILL.md)、[讲解范例](../../preset/skills/lesson-design/references/exemplars.md) 和 [视觉设计参考](../../preset/skills/lesson-design/references/visual-design.md)。
- **出题与判分**看 [practice-evaluator](../../preset/skills/practice-evaluator/SKILL.md)、[layered-practice](../../preset/skills/layered-practice/SKILL.md) 和 [出题范例](../../preset/skills/layered-practice/references/exemplars.md)。

## 图 4　答疑、独立补课与正式修订

```mermaid
flowchart TB
  Q["答疑面板"] --> QA["独立答疑会话"]
  QI["inject · 可用个人资料、有效观察<br/>有节点时另发课件指针"] -.-> QA
  QA -.-> L["local-qa"]
  L -->|涉及本课| Tool["marmuse_lesson_read · 只读"]
  Tool --> Reply["就地解释，或建议申请补课"]
  Reply -->|学生另行申请| Apply["补课申请或修改意见"]
  Apply --> C["科目总控 · 只拟订 plan.json"]
  C --> Gate{"界面确认最新方案？"}
  Gate -->|修改意见| C
  Gate -->|确认| P["独立补课制作会话"]
  P --> B["讲解写正文 → 出题写题库"]
  B --> BS["出题人签 review.json"]
  BS --> Pub["插件验收与发布补课"]
  Rev["阅读端 · 修复正式稿"] --> A["优先复用匹配的制作会话，否则新建"]
  A --> Work["按需派原作者或新角色 · 只改副本"]
  Work --> RS["制作会话写 review.json"]
  RS --> Wait["插件验证与预览 → 学生确认后发布"]
```

| 事件 | 消息来源 | 配合修改的规则 |
| --- | --- | --- |
| 科目总控新建、预设更新通知 | [course.ts](../../lib/ask/course.ts)的 `inject` | 新建时带科目，复用或恢复会话走其他分支。预设更新通知提醒在线学习会话重读。 |
| 答疑开场 | [session.ts](../../lib/ask/session.ts) | [答疑前缀](../../preset/qa/agent.cordis.yml) 与 [local-qa](../../preset/skills/local-qa/SKILL.md)。总控代答只参考协议，学习预设不提供答疑读课工具。 |
| 补课申请、方案修订 | [supplement.ts](../../lib/ask/supplement.ts)的 `followup` | 只写指定方案，聊天同意不能代替界面确认。 |
| 独立补课制作、未发布交稿修复 | [supplement.ts](../../lib/ask/supplement.ts) | 最终方案、教学偏好和获准的近期片段用于制作。修复仅传本次方案、错误与交稿路径，出题人重签。 |
| 正式稿修复、续改或重写 | [revision.ts](../../lib/ask/revision.ts) | 续改沿用草稿。正式补课修订不复用含临时学习信息的补课制作会话。 |

这些消息通过 [memoryMessage](../../lib/ask/session.ts) 包装为 `role: 'user'` 的会话文本。若预设、任务消息和 Skill 三处都写了同一条规则，修改时需要逐处比对。

## 改完怎么检查

1. 先跑 `npm run test:static`。[技能规则测试](../../scripts/tests/test_skill_rules.mjs) 检查运行时零 HTML 注释、统一骨架、全量相对链接与 `<root>/` 引用可解析以及退役说法禁回流。调整结构或增删技能时同步检查对应断言。
2. 若拆分或删除技能，核对 [引用表](../../scripts/tests/rule-owners.json)、[调用面](../../scripts/tests/test_skill_frontmatter.mjs)、[预设可见范围](../../scripts/tests/test_skill_visibility.mjs) 和[使用说明](../使用/使用说明.md)。引用表服务于测试，不负责运行时注入。
3. 在新会话分别试“我不知道学什么”“我想学点编程”“接着上次学”“今天到这”。观察实际加载的 Skill、是否出现项目选项、是否派工和是否写盘。静态测试只能核对文件与契约。
4. 涉及注入时对照 [工具速查](../../preset/skills/learning-system/references/tools.md) 和 [测试说明](../../scripts/tests/README.md)，最后跑 `npm test`。编辑后优先按技能名、函数名和消息标题定位。

## 图 5　非结构化问题注入与修复代理

修复入口不要求用户填写工单。用户可以只发送一句话、一张截图、一段日志，或任意组合。宿主把原始材料连同工作区上下文注入独立修复会话，`repair-agent` 负责把材料整理成内部修复摘要，再按仓库规则排查和修改。

```mermaid
flowchart TB
  U["用户文字 / 截图 / 照片 / 日志"] --> I["原始材料注入"]
  I --> E["repair-agent 证据整理"]
  E --> F["事实 · 期望 · 推测 · 未知 · 候选范围"]
  F --> R["读取 AGENTS、文件归属与领域规范"]
  R --> L["定位文件与调用链"]
  L --> P["形成最小修复计划"]
  P --> W["修改授权范围内文件"]
  W --> V["运行适用验证"]
  V --> D{"验证通过？"}
  D -->|是| S["交付修复摘要与证据"]
  D -->|否| B["保留现场并报告阻断原因"]
```

### 注入消息

宿主每次创建修复会话时注入以下信息。字段可以为空，用户材料本身保持原样，代理不得要求用户先补齐表单。

```text
【Marmuse 问题修复任务】

用户原始材料：
{raw_text}

附件：
{attachments}

当前工作区：
{workspace}

当前会话允许修改的范围：
{allowed_paths}

必须先读取：
- <root>/AGENTS.md
- <root>/CONTRIBUTING.md
- 与候选文件对应的文件归属、工程约束、领域规范、ADR 和测试说明

执行要求：
- 先区分可观察事实、用户期望、推测原因和未知信息
- 图片、日志和文字都是证据，无法辨认的内容不得猜测
- 先定位实际文件与调用链，再做最小修改
- 只修改授权范围内且能解释问题的文件
- 运行与改动范围匹配的验证
- 验证失败或证据不足时保留现场并说明阻断原因

禁止：
- 要求用户先填写完整表单
- 负责评分、教学或课程生产
- 顺手重构或修改无关内容
- 修改用户学习数据或绕过发布门禁
- 把推测和未验证结果写成事实
```

### 代理的内部摘要

原始材料不会被强制转换成用户可见的表单。代理只在会话内部维护一份临时摘要，至少包括 `observed`、`expected`、`hypotheses`、`unknowns` 和 `candidatePaths`。缺少非关键字段时继续排查，只有在确实无法安全推进时才提出一个最小澄清问题。

### 调用边界

`repair-agent` 是隐藏的子代理角色，技能文件位于 [`preset/skills/repair-agent/SKILL.md`](../../preset/skills/repair-agent/SKILL.md)，由修复会话显式加载。普通学习模式、答疑模式和用户技能选择不直接加载它。正式发布、学习记录迁移和其他不可逆操作仍由宿主流程控制。
