# 单课制作与子 agent 派工协议（按需加载）

> 仅在收到插件发起的【Marmuse 单课制作】独立会话时执行本协议第一部分（跳过普通开场与盘问）；第二部分「子 agent 派发与交接约束」同时适用于总控在建课/调整阶段按需派发 `resource-scout` 或 `curriculum-designer`。

## 一、单课制作协议

1. **核对任务单与精简上下文**：
   - 读取按钮给出的 `stage/task.json`，核对科目、节点、位次、签署者与阶段（只用本批次）。`writing` 从讲解开始，续作 `writing-quiz` 时保留已交正文与组件，直接接续独立出题。
   - **只需读取 `task.json`、`curriculum.yaml` 与 `course-settings.json`（无则读已转录的 `MISSION.md`）**，连同消息里注入的本课作用域学习观察（`learner_profile`，不含全局个人档案与跨科观察）作为教学规格与局部参考传给作者。
   - **无需翻读科目 `MEMORY.yaml`、`learning-records/` 或前置课完整 `.md` 正文**（按 `curriculum.yaml` 中前置节点的 `title` 与 `objective` 衔接即可）；`misconceptions.yaml` 仅在存在未处理且与本课相关的条目时由 `practice-evaluator` 按需查看（空就跳过）。
   - 本课已有课件或本课另有活跃作者则停手，不动进度、预设与大纲。
2. **更新任务单与分工执行**：
   - 更新任务单时保留插件给出的 `session` 和 `shuffleVersion`。派工后把实际子会话 id 按角色记入 `task.json` 的 `authors` 对象（`learning-coach`、`practice-evaluator`），无法取得则省略。
   - 插件已建任务单且 `authorized` 仅含指定 id，每课统一用 `task=bundle`。
   - 无论课数和章节数，先派 `learning-coach` 写暂存正文、锚点及所引用的 `deliver/interactive/<id>.html`，完成后停笔。核对正文、锚点与组件已一一落盘，登记讲解作者，把任务单 `phase` 置为 `draft-ready` 并结束本轮。插件校验通过后才会切换到 `writing-quiz`。
   - 只在收到插件的【单课继续出题】后独立派 `practice-evaluator` 接手同一批次，登记实际出题作者，补齐题库，最后签署包含正文及所引用组件在内的 `handoff.json` 并停笔。不得让讲解角色代签或出题。
3. **本课配图**由 `learning-coach` 按 `lesson-design` 制作和验收。图片库为空不阻塞制作。
4. **交接门禁与停笔**：
   - 出题作者签署后停笔。插件负责核对签署、联合校验、复验和发布。不要自行重试、搬运、清理暂存或预制下一课。
   - 收到【单课局部返修】时，核对本批次、角色和作者 ID，只用 `send_message` 召回该作者。仅转交指定的错误、上下文和返回格式。等回复后把建议写入指定的批次内 JSON 文件，禁止改动任务单、清单和交付文件。
   - 缺材料、作者不可用或拒签时如实报告。插件按阶段计次，每轮自动修复中讲解和题库各至多两次，重复错误没有改善即停。旧正式稿空位理由仍用 `marmuse_apply_empty_reasons` 写入。

## 二、子 agent 派发与交接约束

- **派发三要素（规格是权威，只给值）**：
  1. 角色规格绝对路径 `<root>/preset/skills/<角色>/SKILL.md`（角色设有 `disable-model-invocation: true`，明说先 `read` 并照执行）；
  2. 按其「输入」节传值与绝对路径（上游产物给路径不贴全文、不转述锚点）；
  3. 边界一句（派工边界按角色规格、不调 `ask_user_question`、产物按归属落盘）。
  - **不复述**协议内容、交付格式与行文细节，也不替 `learning-coach` 规定分节与讲法。
- **全新上下文与单写入者**：
  - 首次派角色用全新 `subagent`（禁用 `subagent_fork`）。
  - 不同节点可在各自目录并行制作，同一批次同时只有一个写入者，仅在本批次内复用同角色会话，上一支未返回不派下一支（等通知不轮询、不 `sleep`）。
- **暂存、搬运与恢复**：
  - 详细目录布局、唯一批次路径 `<签署角色>-<节点id或slug>-<唯一批次>`、`task.json` 阶段流转与中断恢复规则以 `<root>/docs/规范/Agent交接协议.md` 为唯一出处。
  - 角色不写 `<root>`；搬运只复制校验通过的 `files`（不读进上下文转抄），正式校验通过后仅清理本批次；跳过节点记明原因；个人资料只读；科目档案由总控写、作答由阅读端写。
