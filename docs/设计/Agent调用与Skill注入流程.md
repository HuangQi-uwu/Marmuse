# Agent 调用与 Skill 注入流程

以下预设和派工图以 DSH 为例。实线表示业务步骤，虚线表示读取或注入上下文。加载技能沿用当前会话，派出子代理才创建独立上下文。

Antigravity 通过[教学适配器](../../hosts/antigravity/server/teaching.mjs)调度本机 CLI。[建纲](../../hosts/antigravity/server/outline.mjs)和[制作](../../hosts/antigravity/server/author.mjs)按任务读取材料。两端共用[制作任务与交付处理](../../lib/ask/authoring.ts)、[产物清单](../../lib/workspace/lesson-artifacts.ts)和[交接与发布规则](../规范/Agent交接协议.md)。

DSH 作者按角色读取技能并写入暂存目录。Antigravity 从同一角色技能提取教学职责，按[参考清单](../../lib/host/author-references.ts)为当前作者续接所需材料。讲解与出题各自使用独立 ACP 会话。讲解先交正文和组件，超长时可按 ID 分件交付，文件路径由引擎推导。续作从已核对的正文和组件恢复，不重复派发讲解。

## 图 1　什么会进入上下文

```mermaid
flowchart TB
  H["DSH 预设"] --> L["学习模式 · 技能目录 · 5 份名称与描述"]
  H --> Q["答疑模式 · 仅 local-qa"]
  L -.-> C["当前会话"]
  Q -.-> C
  P["预设前缀和本次任务消息"] -.-> C
  C -.-> S["按名加载技能正文，按需读取参考资料"]
  C -->|学习模式派工| A["子会话"]
  A -.-> R["按路径读取角色规格与所需协议"]
```

[学习预设](../../preset/learning/agent.cordis.yml)和[答疑预设](../../preset/qa/agent.cordis.yml)均设置 `includeDefaultRoots: false`。`customSkillDirs` 指定扫描范围，前缀中的路径不会自动展开正文。排查旧提示时分别核对预设前缀、任务消息和本轮实际读取的技能。

学习模式公开 [learning-system](../../preset/skills/learning-system/SKILL.md)、[record-keeping](../../preset/skills/record-keeping/SKILL.md)、[lesson-design](../../preset/skills/lesson-design/SKILL.md)、[layered-practice](../../preset/skills/layered-practice/SKILL.md)、[local-qa](../../preset/skills/local-qa/SKILL.md)。另有四个教学角色和问题修复助手 `repair-agent`，按路径读取。数量以实际目录与[调用面测试](../../scripts/tests/test_skill_frontmatter.mjs)为准。

## 图 2　普通学习与建课

```mermaid
flowchart TB
  A["总控核对工作区与学习意图"] -->|续学| B["读取科目和进度"]
  A -->|新课| C["了解目标、起点和限制"]
  C --> D{"学生确认方案？"}
  D -->|尚未确认| E["继续讨论或退出，不建课"]
  D -->|确认| F["按需派 resource-scout 收集材料"]
  F --> G["总控编排大纲或委派 curriculum-designer"]
  G --> H["校验后在目录选择课程生成"]
```

方向未定、项目选择和建课确认见[开课协议](../../preset/skills/learning-system/references/onboarding.md)。收集材料与大纲委派条件见[派工决策](../../lib/tools/dispatch.ts)。

## 图 3　点击生成一节主线课

```mermaid
flowchart TB
  Btn["大纲课程卡片 · 生成本课"] --> Plugin["插件创建任务单与独立学习会话"]
  Msg["followup · 单课制作<br/>节点、批次、预设与可用个人资料"] -.-> Session["制作会话 · 跳过普通开场"]
  Plugin --> Session
  Session -.-> Main["learning-system · 单课制作协议"]
  Session -->|派工| Coach["learning-coach · 正文与锚点"]
  Coach -.-> Lesson["加载 lesson-design"]
  Lesson -.-> Ex1["按需读讲解、配图与交互示例"]
  Coach --> Draft{"插件校验正文与组件 · draft-ready"}
  Draft -->|需返修| Coach
  Draft -->|通过| Switch["插件切换作者 · writing-quiz"]
  Switch -->|独立派工| Eval["practice-evaluator · 题库与评估"]
  Eval -.-> Practice["加载 layered-practice"]
  Practice -.-> Ex2["按需读出题范例"]
  Eval --> Sign["出题人签 handoff.json 并停笔"]
  Sign --> Check{"插件联合校验正文与题库"}
  Check -->|原作者局部返修，按阶段限两次| Fix["退回责任作者 · 出题人重新签署"]
  Fix --> Sign
  Check -->|阻断未解| Block["保留原稿与错误详情"]
  Check -->|通过，停在 review| End["插件复核、换序、发布与复验"]
```

制作入口见 [course.ts](../../lib/ask/course.ts)，角色切换见[单课制作协议](../../preset/skills/learning-system/references/lesson-production.md)。正文与题库职责见[技能设计说明](技能体系设计说明.md)。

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

| 入口 | 注入和隔离边界 |
| --- | --- |
| [课内答疑](../../lib/ask/session.ts) | 按可用范围提供个人资料和观察，有节点时提供课件指针。只读工具仅在答疑预设注册。 |
| [补课](../../lib/ask/supplement.ts) | 方案讨论和独立制作分开。确认后按选择附带[近期作答与答疑片段](../../lib/ask/supplement-context.ts)，修复未发布交稿时由出题人重新签署。 |
| [正式修订](../../lib/ask/revision.ts) | 续改沿用草稿，正式补课修订另开会话，避免沿用包含临时学习信息的制作上下文。 |

## 图 5　设置中的问题修复

```mermaid
flowchart TB
  A["描述、截图或日志"] --> B{"指定科目档案或大纲？"}
  B -->|否| C["只读排查并给出建议"]
  B -->|是| D["生成替换建议，保留原件"]
  D --> E["预检并展示原文和变动"]
  E -->|本人确认| F["复核原件、备份并应用"]
```

[DSH](../../lib/ask/repair.ts)将修复建议暂存到指定目录，[Antigravity](../../hosts/antigravity/server/repair.mjs)在本端会话保留建议。两端共用[预检和备份](../../lib/workspace/repair-preview.ts)。原件变化时需重新排查。课件内容修改走图 4 的修订流程。

## 验证

增删技能时同步核对[引用表](../../scripts/tests/rule-owners.json)、[预设可见范围](../../scripts/tests/test_skill_visibility.mjs)和[使用说明](../使用/使用说明.md)。按[测试说明](../../scripts/tests/README.md)运行静态检查。实际加载、派工和写入需用临时书库与新会话验证。
