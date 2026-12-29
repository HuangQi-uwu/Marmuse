import test from "node:test";
import assert from "node:assert/strict";
import { isSourceSection, resourceEntries } from "../../lib/core/resources.ts";

test("混合围栏：完整标记关闭，异类围栏不关闭", () => {
  const md = "## A\n````\n## Hidden\n- 伪 · 服务: bad\n```\n~~~\n- 仍伪 · 服务: nope\n  ```` 尾\n- 真 · 服务：甲、乙 甲";
  assert.deepEqual(resourceEntries(md), [{ line: 9, heading: "A", nodes: ["甲", "乙"] }]);
  assert.deepEqual(resourceEntries("## Z\n~~~\n- 内 · 服务: x\n## 也内"), []);
});

test("波浪线围栏前缀关闭与 + 条目", () => {
  const md = "## T\n  ~~~~\n```\n## Hidden\n~~~\n~~~~ 结束\n+ 节点 | 服务：A，B B";
  assert.deepEqual(resourceEntries(md), [{ line: 7, heading: "T", nodes: ["A", "B"] }]);
});

test("标题切换、### 不更新及标题前条目被忽略", () => {
  const md = "- 早期 · 服务: 无\n## 甲\n* 一 · 服务: a b\n### 丙\n##   Gaps  \n+ 二 ・ 服务：乙，丙,乙\n##   \n- 三 · 服务: 尾";
  assert.deepEqual(resourceEntries(md), [{ line: 3, heading: "甲", nodes: ["a", "b"] }, { line: 6, heading: "Gaps", nodes: ["乙", "丙"] }, { line: 8, heading: "Gaps", nodes: ["尾"] }]);
});

test("伪条目、空节点与无标题返回空", () => {
  const md = "## H\n - 缩进 · 服务: x\n-无空格 · 服务: x\n-   \n* \n* 普通\n+\t有效 | 服务：Y";
  assert.deepEqual(resourceEntries(md), [{ line: 6, heading: "H", nodes: [] }, { line: 7, heading: "H", nodes: ["Y"] }]);
  assert.deepEqual(resourceEntries("- 无标题"), []);
});

test("节点解析：最左有效标记、整体切分、去重与中文分隔", () => {
  const md = "## N\n- 节点 · 服务：甲、乙，甲, 丙 丁\n- 干扰 · 不是 | 服务: a、b a, c\n- 左 ・ 服务：x y | 服务: z\n- 服务: 无标记 ・ 干扰\n- | 服务 a、b";
  assert.deepEqual(resourceEntries(md), [
    { line: 2, heading: "N", nodes: ["甲", "乙", "丙", "丁"] },
    { line: 3, heading: "N", nodes: ["a", "b", "c"] },
    { line: 4, heading: "N", nodes: ["x", "y", "|", "服务:", "z"] },
    { line: 5, heading: "N", nodes: [] },
    { line: 6, heading: "N", nodes: ["a", "b"] },
  ]);
});

test("isSourceSection 边界与中文屏蔽词", () => {
  for (const [h, want] of [["", true], [" \t ", true], ["  Gaps  ", false], ["WISDOM", false], ["wisdom-x", false], ["wisdomx", true], ["xxxwisdom", true], ["gaps_1", true], ["社区资源", false], ["关于缺口", false], ["gap", true]]) assert.equal(isSourceSection(h), want);
});

test('空服务标记按原有资源格式保留分隔符', () => {
  assert.deepEqual(resourceEntries('## A\n- 条目 · 服务：')[0].nodes, ['：']);
});
