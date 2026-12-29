import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { writeAttempts, attemptsVersion } from "../../lib/workspace/attempts.ts";

const QUESTION_ID = "知识#1";

function makeQuestions(selected = 0, correct = true) {
  return {
    [QUESTION_ID]: { 选: selected, 对: correct }
  };
}

function createLibrary(root, dirName, displayName) {
  const workspace = path.join(root, dirName);
  const subjectDir = path.join(workspace, ".learning", "subjects", "demo");
  const lessonsDir = path.join(subjectDir, "lessons");

  mkdirSync(subjectDir, { recursive: true });
  mkdirSync(lessonsDir, { recursive: true });

  writeFileSync(
    path.join(subjectDir, "subject.yaml"),
    `slug: demo\nname: ${displayName}\n`,
    "utf8"
  );

  writeFileSync(
    path.join(lessonsDir, "0001-net.layers.md"),
    ["::: quiz 理解", "锚点：知识", ":::", ""].join("\n"),
    "utf8"
  );

  writeFileSync(
    path.join(lessonsDir, "0001-net.layers.quiz.json"),
    `${JSON.stringify(
      {
        知识: [
          {
            kind: "客观题",
            q: "问题",
            opts: ["甲", "乙", "丙", "丁"],
            ans: 0,
            why: "原因"
          }
        ]
      },
      null,
      2
    )}\n`,
    "utf8"
  );

  return {
    workspace,
    target: {
      workspace,
      subject: "demo",
      node: "net.layers"
    }
  };
}

function attemptsFile(library) {
  return path.join(
    library.workspace,
    ".learning",
    "subjects",
    "demo",
    "attempts",
    "0001-net.layers.json"
  );
}

function assertPersisted(file, { operationId, now, selected = 0, correct = true }) {
  assert.equal(existsSync(file), true, "attempts 文件应存在");
  const raw = readFileSync(file, "utf8");
  const parsed = JSON.parse(raw);

  assert.equal(parsed.幂等键, operationId);
  assert.equal(Date.parse(parsed.最后写入), Date.parse(now));
  const history = parsed.题[QUESTION_ID].作答历史;
  assert.equal(history.length, 1);
  assert.equal(history[0].选, selected);
  assert.equal(history[0].对, correct);
  return { raw, parsed };
}

function assertWriteSuccess(result) {
  assert.equal(result.ok, true);
  assert.equal(typeof result.version, "string");
  assert.ok(result.version.length > 0);
  assert.ok(Object.prototype.hasOwnProperty.call(result, "attempts"));
  assert.notEqual(result.attempts, undefined);
}

function assertConflict(result) {
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.ok(result.error && typeof result.error === "object");
  assert.equal(typeof result.error.code, "string");
  assert.ok(result.error.code.length > 0);
  assert.equal(typeof result.error.message, "string");
  assert.ok(result.error.message.length > 0);
}

test("两个独立虚构书库可使用同一 operationId 和相同输入并各自落盘", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "marmuse-attempts-cross-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const libraryA = createLibrary(root, "library-a", "虚构书库甲");
  const libraryB = createLibrary(root, "library-b", "虚构书库乙");
  const fileA = attemptsFile(libraryA);
  const fileB = attemptsFile(libraryB);

  assert.ok(path.isAbsolute(libraryA.target.workspace));
  assert.ok(path.isAbsolute(libraryB.target.workspace));
  assert.notEqual(fileA, fileB);

  const operationId = "fictional-operation-shared-0001";
  const now = "2026-11-01T12:00:00.000Z";
  const initialA = await attemptsVersion(libraryA.target);
  const initialB = await attemptsVersion(libraryB.target);
  assert.equal(typeof initialA, "string");
  assert.equal(typeof initialB, "string");

  const resultA = await writeAttempts({
    ...libraryA.target,
    expectedVersion: initialA,
    operationId,
    questions: makeQuestions(),
    now
  });
  assertWriteSuccess(resultA);
  assert.equal(await attemptsVersion(libraryA.target), resultA.version);
  const persistedA = assertPersisted(fileA, { operationId, now });

  const resultB = await writeAttempts({
    ...libraryB.target,
    expectedVersion: initialB,
    operationId,
    questions: makeQuestions(),
    now
  });
  assertWriteSuccess(resultB);
  assert.equal(await attemptsVersion(libraryB.target), resultB.version);
  assertPersisted(fileB, { operationId, now });

  assert.equal(readFileSync(fileA, "utf8"), persistedA.raw);
  assert.notEqual(resultA.version, undefined);
  assert.notEqual(resultB.version, undefined);
});

test("同一书库支持合法回放并拒绝冲突写入", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "marmuse-attempts-replay-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const library = createLibrary(root, "library-replay", "虚构书库回放");
  const file = attemptsFile(library);
  const operationId = "fictional-operation-replay-0001";
  const now = "2026-11-01T12:00:00.000Z";
  const initial = await attemptsVersion(library.target);
  assert.equal(typeof initial, "string");

  const first = await writeAttempts({
    ...library.target,
    expectedVersion: initial,
    operationId,
    questions: makeQuestions(),
    now
  });
  assertWriteSuccess(first);
  assert.notEqual(first.version, initial);
  assert.equal(await attemptsVersion(library.target), first.version);
  const afterFirst = assertPersisted(file, { operationId, now });

  const replay = await writeAttempts({
    ...library.target,
    expectedVersion: initial,
    operationId,
    questions: makeQuestions(),
    now
  });
  assertWriteSuccess(replay);
  assert.equal(replay.version, first.version);
  assert.deepEqual(replay.attempts, first.attempts);
  assert.equal(readFileSync(file, "utf8"), afterFirst.raw);

  const operationConflict = await writeAttempts({
    ...library.target,
    expectedVersion: first.version,
    operationId,
    questions: makeQuestions(1, false),
    now
  });
  assertConflict(operationConflict);
  assert.equal(readFileSync(file, "utf8"), afterFirst.raw);

  const staleVersionConflict = await writeAttempts({
    ...library.target,
    expectedVersion: initial,
    operationId: "fictional-operation-stale-0002",
    questions: makeQuestions(1, false),
    now: "2026-11-01T12:05:00.000Z"
  });
  assertConflict(staleVersionConflict);
  assert.equal(readFileSync(file, "utf8"), afterFirst.raw);
});

test('作答重试与过期版本不改盘，重新读取后可继续提交', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'marmuse-retry-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const book = createLibrary(root, 'base', '虚构书库');
  const input = { ...book.target, questions: makeQuestions(), operationId: 'op-first',
    expectedVersion: attemptsVersion(book.target), now: '2026-11-01T12:00:00.000Z' };
  const first = writeAttempts(input);
  assert.equal(first.ok, true);
  const bytes = readFileSync(attemptsFile(book));
  assert.deepEqual(writeAttempts(input), first);
  const stale = writeAttempts({ ...input, operationId: 'op-stale' });
  assert.equal(stale.status, 409);
  assert.equal(stale.version, first.version);
  assert.deepEqual(readFileSync(attemptsFile(book)), bytes);
  const next = writeAttempts({ ...input, operationId: 'op-next', expectedVersion: attemptsVersion(book.target) });
  assert.equal(next.ok, true);
  assert.notEqual(next.version, first.version);
});
