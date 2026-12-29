# templates/ — 工作区数据骨架

> **定位**：初始化学习工作区、新建科目与搭建实操 `lab/` 时复制的文件骨架（非静态页面模板）。
> 文件代称与维护者归 [文件归属](../docs/规范/文件归属.md)，数据结构契约见 `schemas/*.json`。

## 骨架清单

| 模板 | 使用时机 | 工作区目标路径 |
| --- | --- | --- |
| `MEMORY.yaml` | 首次初始化工作区（仅缺失时复制，不覆盖） | `.learning/MEMORY.yaml`（只含积累，由角色按行追加） |
| `subject-MEMORY.yaml` | 新建科目时预置空骨架 | `.learning/subjects/<slug>/MEMORY.yaml`（科目记忆：仅积累） |
| `subject.yaml` | 新建科目 | `.learning/subjects/<slug>/subject.yaml` |
| `MISSION.md` | 新建科目 | `.learning/subjects/<slug>/MISSION.md` |
| `RESOURCES.md` | 新建科目 / 资料收集完成后 | `.learning/subjects/<slug>/RESOURCES.md` |
| `GLOSSARY.md` | 新建科目 | `.learning/subjects/<slug>/GLOSSARY.md` |
| `lab/` | 出题角色为 `实操` 节点建实验时照抄改名 | `.learning/subjects/<slug>/lab/` |

## 使用约定

- **两份记忆同名不同源**：工作区根与科目目录下均叫 `MEMORY.yaml`，因此模板用 `subject-MEMORY.yaml` 区分。两份「积累」只记录工作方法，不自动注入（边界在 [lib/core/memory.ts](../lib/core/memory.ts)）。
- **`lab/` 仅按需复制**：概念课不建 `lab/`；实操课照抄 `templates/lab/` 骨架（含 `README.md` 环境配置指导、任务单、留白代码骨架、样本与 `solutions/` 参考答案），仅替换示例目录名、任务与骨架代码。
- **不留占位符**：复制后按注释填写或保持合法空结构（`[]` / `{}`），不要留下模板说明文字。
