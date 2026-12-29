import type { planCourse } from '../core/course-plan.ts';

// 按准备安排拼出说明文案
export function describePlan(plan: ReturnType<typeof planCourse>): string {
  let description = '';
  if (plan.preparation.length > 0) {
    description += '准备工作依次交给 ' + plan.preparation.join(' → ') + '。';
  }

  if (plan.preparation.includes('curriculum-designer')) {
    description += '课设提交大纲草稿。';
  } else {
    description += '总控直接设计大纲。';
  }

  description += '每课由 learning-coach 讲解，practice-evaluator 独立出题并签署整课。';
  description += '失败只退回原作者修订一次。总控停在大纲。仅「生成本课」或「生成下一课」按钮启动一课，本地制图优先。';
  return description;
}
