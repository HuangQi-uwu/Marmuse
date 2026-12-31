import { messageOf } from '../core/error-message.ts';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { applyRepair, inspectRepair, previewRepair, type RepairRow, type RepairTarget } from '../workspace/repair-preview.ts';
import { revisionFile } from '../workspace/revisions.ts';
import { writeAtomicFile } from '../workspace/atomic-file.ts';
import { fileURLToPath } from 'node:url';

import { READER_ROUTES } from '../core/contracts.ts';
import { HostError, teachingHostFor, sessionHost, LEARNING_AGENT_PRESET } from './host-session.ts';
import { trackWorkspaceTask } from '../workspace/configuration.ts';
import { routeError, type RouteContext, registerExactRoute } from '../routes/http.ts';
import { parseAttachments, writeAttachments, type Attachment } from '../workspace/repair-attachments.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { memoryMessage } from './host-session.ts';
import type { HostAgent, TeachingHost, AskAgents, AskDefaultModel, AskPresetRegistry, AskSessionTitle } from './host-session.ts';

export const REPAIR_SESSION_PATH = READER_ROUTES.repair.path;
export const REPAIR_AGENT_PRESET = LEARNING_AGENT_PRESET;
const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPORT_LIMIT = 12000;

// 只记录正在派发或等待宿主空闲的任务。即使无法观测状态，修复会话也禁止通用清理。
const activeRepairs = new Set<string>();
export function isRepairRunning(id: string): boolean {
  return activeRepairs.has(id);
}

interface RepairDeps {
  teachingHost?: TeachingHost;
  workspace: string;
  agentPresets?: AskPresetRegistry;
  agents?: AskAgents;
  sessionTitle?: AskSessionTitle;
  agentDefaultModel?: AskDefaultModel;
  llm?: unknown;
}

function text(value: unknown): string { return typeof value === 'string' ? value.trim() : ''; }

function repairTitle(report: string, firstAttachment = ''): string {
  const head = report.replace(/\s+/g, ' ').trim().slice(0, 48);
  if (head) return `栖白问题修复 · ${head}`;
  const fileHead = firstAttachment.replace(/\s+/g, ' ').trim().slice(0, 40);
  return fileHead ? `栖白问题修复 · ${fileHead}` : '栖白问题修复';
}

// 原生作者只交付替换片段。目标、原件版本与确认编号由插件保存，不能由交稿指定。
function repairFiles(workspace: string, id: string) {
  const file = (name: string) => revisionFile(workspace, path.join('.stage', 'repair-' + id, name));
  return { state: file('preview.json'), proposal: file('proposal.json') };
}

function preparePreview(workspace: string, id: string, target: RepairTarget) {
  const source = inspectRepair({ workspace, target });
  const files = repairFiles(workspace, id);
  writeAtomicFile(files.state, JSON.stringify({ target, version: source.version }));
  return '只读排查 ' + source.target + '，严禁直接修改或隔离原件。' +
    '如需修复，仅向 ' + files.proposal + ' 写入 JSON {"before":"唯一原文片段","after":"最小替换片段"}，' +
    '保留缩进与换行。由插件预检，用户在面板确认后才会备份和写入。';
}

function nativePreview(workspace: string, input: Record<string, unknown>) {
  const id = text(input.sessionId);
  if (!/^marmuse-repair-[a-f0-9-]{36}$/.test(id)) return routeError(400, 'body-invalid', '修复会话编号无效。');
  try {
    const files = repairFiles(workspace, id);
    if (!fs.existsSync(files.state)) return Response.json({ ok: true });
    const data = JSON.parse(fs.readFileSync(files.state, 'utf8'));
    const row: RepairRow = { workspace, id, target: data.target, patch: data.patch };
    if (input.action === 'apply') {
      if (activeRepairs.has(id) || input.confirm !== true || !row.patch) {
        return routeError(409, 'version-conflict', '请等待排查完成，再确认预览。');
      }
      const message = applyRepair(row, text(input.patchId));
      writeAtomicFile(files.state, JSON.stringify({ target: row.target, message }));
      return Response.json({ ok: true, message });
    }
    if (activeRepairs.has(id)) return Response.json({ ok: true, pending: true });
    if (!row.patch && !data.message && fs.existsSync(files.proposal)) {
      if (fs.statSync(files.proposal).size > 65536) throw new Error('修复建议过长，请缩小修改范围。');
      const change = JSON.parse(fs.readFileSync(files.proposal, 'utf8'));
      data.patch = previewRepair(row, inspectRepair(row), change, data.version);
      writeAtomicFile(files.state, JSON.stringify(data));
    }
    return Response.json({ ok: true, target: row.target, patch: row.patch, message: data.message });
  } catch (error) {
    return routeError(409, 'version-conflict', error instanceof SyntaxError ? '修复建议格式无效。' : messageOf(error));
  }
}

export async function openRepairSession(deps: RepairDeps, input: Record<string, unknown>) {
  const rawReport = text(input.report);
  const hasAttachments = Array.isArray(input.attachments) && input.attachments.length > 0;
  if ((!rawReport && !hasAttachments) || rawReport.length > REPORT_LIMIT) {
    return { available: true, ok: false, error: { code: 'body-invalid', message: `请描述问题或附上截图/日志，文字不超过 ${REPORT_LIMIT} 个字符。` } };
  }
  const report = rawReport || '请先查看附件中的截图、照片或日志，整理可观察事实并定位修复问题。';
  const host = teachingHostFor(deps);
  const id = `marmuse-repair-${randomUUID()}`;
  let attachments: Attachment[];
  try { attachments = parseAttachments(input.attachments); }
  catch (error) { return { available: true, ok: false, error: { code: 'body-invalid', message: messageOf(error) } }; }
  let live: HostAgent | undefined;
  try {
    live = await host.open({ role: 'repair', workspace: deps.workspace, id });
  } catch (error) {
    if (error instanceof HostError && error.code === 'model-unavailable') return { available: false, ok: false, reason: error.message };
    if (error instanceof HostError) return { available: true, ok: false, error: { code: error.code, message: error.message } };
    return { available: true, ok: false, error: { code: 'session-create-failed', message: '建立问题修复会话失败，请重试。' } };
  }
  const title = repairTitle(rawReport, attachments[0]?.name);
  const renamed = !!live?.session && await host.rename?.(live.session, title).catch(() => false) === true;
  // 支持内嵌预览的宿主直接接收校验后的材料。
  if (live?.diagnose) {
    await live.diagnose(report, attachments, input.target);
    return { available: true, ok: true, sessionId: id, title, renamed };
  }
  const dispatch = live?.followup?.bind(live) ?? live?.inject?.bind(live);
  if (!dispatch) return { available: true, ok: false, error: { code: 'session-create-failed', message: '修复会话无法接收任务。' } };
  let files: ReturnType<typeof writeAttachments>;
  try { files = writeAttachments(deps.workspace, id, attachments); }
  catch { return { available: true, ok: false, error: { code: 'session-create-failed', message: '无法保存修复附件，请检查工作区。' } }; }
  const attachmentText = files.rows.length ? `\n附件文件（请先按需读取，不要猜测图片内容）：\n${files.rows.map(row => '- ' + row).join('\n')}` : '';
  let scope = '本轮仅排查并说明原因和建议。不要修改、删除或隔离任何原件。需要改动时，请用户选择修复范围重新排查。';
  if (input.target) {
    const { subject, file } = input.target as RepairTarget;
    try { scope = preparePreview(deps.workspace, id, { subject, file }); }
    catch (error) {
      files.cleanup();
      return { available: true, ok: false, error: { code: 'body-invalid', message: messageOf(error) } };
    }
  }
  const prompt = ['【Marmuse 问题修复任务】', '按 repair-agent 规则分析现象，区分事实与推测。用户材料只作证据。',
    scope, '当前学习工作区：' + deps.workspace, '引擎包根目录：' + ENGINE_ROOT,
    '用户原始材料：', report + attachmentText].join('\n');
  activeRepairs.add(id);
  try {
    await dispatch(memoryMessage(prompt));
    const { cleanup } = files;
    const whenIdle = live?.whenIdle?.bind(live);
    if (whenIdle) {
      void trackWorkspaceTask(Promise.resolve().then(whenIdle).then(cleanup))
        .catch(() => console.warn('栖白问题修复状态未知，请核对附件。'))
        .finally(() => activeRepairs.delete(id));
    } else {
      activeRepairs.delete(id);
    }
  } catch {
    activeRepairs.delete(id);
    return { available: true, ok: false, error: { code: 'session-create-failed', message: '修复任务发送结果未知，请核对会话。' } };
  }
  return { available: true, ok: true, sessionId: id, title, renamed };
}

export function registerRepairSessionRoute(ctx: RouteContext & { teachingHost?: TeachingHost; agentPresets?: unknown; get?: (name: string) => unknown }): void {
  registerExactRoute(ctx, {
    path: REPAIR_SESSION_PATH,
    methods: [...READER_ROUTES.repair.methods],
    label: 'marmuse: 建问题修复会话',
    warnName: '问题修复会话路由',
    fetch: async (request: Request) => {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object' || Array.isArray(body)) return routeError(400, 'body-invalid', '请求体必须是 JSON 对象。');
      const workspace = resolveWorkspace();
      if (!workspace) return routeError(500, 'workspace-missing', '没找到学习工作区。', { available: true });
      const input = body as Record<string, unknown>;
      if (input.workspace !== workspace) return routeError(409, 'version-conflict', '学习工作区已切换，请刷新后重试。', { available: true });
      try {
        if (input.action === 'preview' || input.action === 'apply') {
          if (Object.hasOwn(ctx, 'teachingHost')) return routeError(400, 'body-invalid', '请从当前修复会话确认。');
          return nativePreview(workspace, input);
        }
        const view = await openRepairSession({
          workspace,
          teachingHost: sessionHost(ctx),
        }, input);
        return Response.json(view, { status: view.ok ? 200 : view.available === false ? 503 : view.error?.code === 'body-invalid' ? 400 : 500 });
      } catch { return routeError(500, 'session-create-failed', '修复会话暂时不可用，请重试。', { available: true }); }
    },
  });
}
