import { messageOf } from '../core/error-message.ts';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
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
  const backupDir = path.join(deps.workspace, '.stage', `repair-${id}`, 'backup');
  const prompt = `【Marmuse 问题修复任务】\n请先读取当前预设提供的 repair-agent 规则，再按规则执行。用户原始材料如下，先区分可观察事实、用户期望、推测原因与未知信息；在用户学习工作区内优先依据引擎包中的 docs/规范/文件归属.md、schemas/ 与 templates/ 排查（仅当源码仓库存在 AGENTS.md/CONTRIBUTING.md 时才读取）。修改或隔离任何文件前先将原件按原相对路径备份至 backup 目录，不要消掉首条报错就结案——务必一并巡检同科修订半写态（copying）、大纲残余阻断、自定义封面魔数与越界清单、损坏边车及纯机械格式错误，并跑通完整读取与校验；若受保护用户数据（progress/attempts/annotations/profile/memory）损坏或需有损清空既有记录（如 misconceptions），先展示原件与精确改动选项，经用户明确确认并备份后再最小修复。不负责评分、教学或课程生产。\n\n用户原始材料：\n${report}${attachmentText}\n\n当前学习工作区：${deps.workspace}\n引擎包根目录：${ENGINE_ROOT}\n本次修复原件备份目录：${backupDir}\n问题修复会话 id：${id}`;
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
        const view = await openRepairSession({
          workspace,
          teachingHost: sessionHost(ctx),
        }, input);
        return Response.json(view, { status: view.ok ? 200 : view.available === false ? 503 : view.error?.code === 'body-invalid' ? 400 : 500 });
      } catch { return routeError(500, 'session-create-failed', '修复会话暂时不可用，请重试。', { available: true }); }
    },
  });
}
