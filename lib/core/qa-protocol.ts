export interface AskSessionInput {
  subject?: unknown;
  /** 科目目录 slug：传给 `marmuse_lesson_read` 做跨科同名节点消歧。 */
  subjectSlug?: unknown;
  node?: unknown;
  /** 这一课的节点 id：取课件的工具只认它（`lib/tools/lesson-read.ts`）。缺就不注入指针。 */
  nodeId?: unknown;
  /** 课件文件（`<slug>/<文件名>.md`）：只写进指针里当路标，不进工具参数。 */
  lesson?: unknown;
  /** 学生在阅读端「Agent 设置 → 答疑偏好」选择的未作答题目提示模式：guided / strict / direct。 */
  hintMode?: unknown;
  /** 学生在阅读端「Agent 设置 → 答疑偏好」选择的答疑联网偏好：off（默认）/ on。 */
  webMode?: unknown;
}

export const QA_HINT_INSTRUCTIONS: Readonly<Record<string, string>> = {
  guided: '当前答疑提示模式：温和渐进（未作答题目首轮先拆隐藏前提或给思路提示，追问后给关键一步或平行例题；学生试过仍明确要求看解时给出完整解法与因果）。',
  strict: '当前答疑提示模式：严格提示（未作答题目按渐进阶梯逐步引导，最高只给不同数字的同构平行例题，绝不直接透露原题最终答案）。',
  direct: '当前答疑提示模式：直接解答（未作答题目也直接给出清晰解法、结论与核心因果，不设防剧透门槛）。',
};

export const QA_WEB_INSTRUCTIONS: Readonly<Record<string, string>> = {
  off: '当前答疑联网模式：优先本地（默认使用本课、同科资料和已有知识。仅在学生明确要求或关键事实无法可靠确认时联网核实）。',
  on: '当前答疑联网模式：按需联网（日常本课概念问答不主动联网；仅在核对易变版本/框架 API、真实报错码、外部标准或学生明确要求查证时可按需调用联网工具）。',
};

function qaHintInstruction(value: unknown): string {
  if (typeof value !== 'string') return '';
  return Object.hasOwn(QA_HINT_INSTRUCTIONS, value) ? QA_HINT_INSTRUCTIONS[value] : '';
}

function qaWebInstruction(value: unknown): string {
  if (typeof value !== 'string') return '';
  return Object.hasOwn(QA_WEB_INSTRUCTIONS, value) ? QA_WEB_INSTRUCTIONS[value] : '';
}

export function qaPreferenceLines(input: AskSessionInput): string {
  return [qaHintInstruction(input.hintMode), qaWebInstruction(input.webMode)].filter(Boolean).join('\n');
}

/**
 * 节点 id 的安全形状：非空、不带空白与控制字符、不含 `/`、`\`、`..`，长度有上限。
 *
 * 这里只管「能不能安全地拼进一句话」——这个 id 到底存不存在、合不合课件 schema，是取课件那个
 * 工具的事（它拿不到就回一条「没有」）。不卡死成 `schemas/curriculum.schema.json` 那种
 * 小写点分式，是为了不把「id 还没按规范写」的工作区一并挡在门外。
 */
export function usableNodeId(value: unknown): string {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  if (id === '' || id.length > 64) return '';
  if (/[\s/\\\u0000-\u001f]/.test(id) || id.includes('..')) return '';
  return id;
}

/**
 * 这一课在哪、拿什么读：会话开张时注入一条，agent 就不用拿文件路径去猜工具参数。
 * 空串 = 没有可用的节点 id，调用方据此不注入。
 */
export function lessonPointer(input: AskSessionInput): string {
  const id = usableNodeId(input.nodeId);
  if (id === '') return '';
  const slug = usableNodeId(input.subjectSlug);
  const lesson = typeof input.lesson === 'string' ? input.lesson.trim() : '';
  const where = lesson !== '' && lesson.length <= 200 && !/[\s\u0000-\u001f]/.test(lesson)
    ? `（这一课的课件：${lesson}）` : '';
  const slugHint = slug !== '' ? `，所属科目 slug 是 ${slug}` : '';
  const callArgs = slug !== '' ? `node: "${id}", subject: "${slug}"` : `node: "${id}"`;
  const prefs = qaPreferenceLines(input);
  return `这一课的节点 id 是 ${id}${slugHint}${where}。要读正文、本节点题库、最新作答（需要同科目术语表与目录时加 includeSubjectContext: true），就调 marmuse_lesson_read（传 ${callArgs}）——`
    + '它只认节点 id（及可选科目 slug），带 / 或 .. 一律回报「没有」；别拿文件路径或中文标题去试。同一会话里学生重新提交或修改作答后，请再次调用以刷新最新作答。'
    + (prefs !== '' ? `\n${prefs}` : '');
}

// 补课按本课指针定位新会话。偏好不参与节点身份，只接受开场协议中的完整指令行。
export function matchesLessonPointer(text: string, lesson: AskSessionInput): boolean {
  const [pointer, ...lines] = text.split('\n');
  return !!pointer && pointer === lessonPointer(lesson)
    && lines.length <= 2 && lines.every(line =>
      Object.values(QA_HINT_INSTRUCTIONS).includes(line) || Object.values(QA_WEB_INSTRUCTIONS).includes(line));
}
