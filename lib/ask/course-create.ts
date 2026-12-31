import { prepareCourse } from '../workspace/course-draft.ts';
import { RevisionError } from '../workspace/revision-error.ts';
import { routeError } from '../routes/http.ts';
import { sessionDirectory } from './host-session.ts';
import { openCoach, promptCoach } from './course-session.ts';
import type { Agents, Services } from './course-session.ts';

function buildCreatePrompt(
  slug: string,
  name: string,
  goal: string,
  mode: 'deep' | 'quick',
  referenceItems: { path: string; note: string }[] = [],
) {
  const goalPart = goal ? '；初始补充：' + goal : '';
  const refList = referenceItems.map((one) => (one.note ? `${one.path}（用途：${one.note}）` : one.path));
  const refPart = refList.length
    ? '。学习者随课附带了 ' + refList.length + ' 份个人参考资料（位于当前科目 reference/：' + refList.join('、') + '），请优先读取或结合这些资料及其用途说明锚定范围与教材路线'
    : '';
  const profileRule = '个人资料仅参考与本课直接相关的已填写内容。资料为空或无关时静默跳过，不提醒填写、不留占位、不推测背景。照常了解学习目标和必要基础。';
  if (mode === 'quick') {
    return '【Marmuse 新课创建 · 快速建课】当前空白科目目录已建（slug：' + slug + '，尚无大纲）。学习者想学《' + name + '》' + goalPart + refPart
      + '，希望走精简高效的快速建课路径。请参考 learning-system 与 references/onboarding.md，先用 2–3 行极简导览，仅用 1 轮（最多 2 轮）高区分度选择题快速敲定核心范围、起点深度与参考路线，随即给出清晰大纲方案供学习者确认，确认后立即按「新科目落地顺序」写入当前科目。' + profileRule;
  }
  return '【Marmuse 新课创建 · 深度定制】当前空白科目目录已建（slug：' + slug + '，尚无大纲）。学习者想学《' + name + '》' + goalPart + refPart
    + '。请严格按 learning-system 的「新科目盘问」流程（先读 references/onboarding.md）与学习者充分聊透：先做极简学科导览，小步动态长题，主动给出 2–3 条主流教材或课程路线对照，细查真正卡脖子的前置基础，探讨学科特有分叉与练习形态；不要跳过路线对齐或擅自替学习者拍板，也不要急于 1–2 轮就收口。在获得学习者明确确认后，再按「新科目落地顺序」写入当前科目。' + profileRule;
}

export async function createCourse(ctx: Services, workspace: string, body: Record<string, unknown>) {
  let draft;
  try { draft = prepareCourse(workspace, body); }
  catch (error) {
    if (error instanceof RevisionError) return routeError(error.status, error.code, error.message);
    throw error;
  }
  if (!draft.ok) return Response.json(draft, { status: draft.status });
  const { dir, slug, name, goal, planningMode, referenceItems } = draft;
  const agents = sessionDirectory(ctx).agents as Agents | undefined;
  try {
    const coach = await openCoach(ctx, agents, workspace, slug, name, dir, { coachAction: 'new' });
    const instruction = buildCreatePrompt(slug, name, goal, planningMode, referenceItems);
    await promptCoach(coach, instruction, {
      kind: 'outline', input: { subject: slug, instruction, referenceItems },
    });
    return Response.json({
      ok: true,
      subject: slug,
      sessionId: coach.session.id,
      referenceFiles: referenceItems.map((one) => one.path),
    }, { status: 202 });
  } catch (error) {
    // 宿主抛错时消息仍可能已送达，已公开的课程目录不能再作为临时草稿回收。
    const detail = error instanceof Error ? error.message : '新课会话创建失败。';
    return routeError(500, 'internal', detail + ' 课程草稿已保留，请从科目目录继续。');
  }
}
