// 权限判断保持纯函数：未绑定、工作区越界、科目越界分别返回原因。
export function subjectDecision(
  scope: { workspace: string; subject: string; extraSubjects: ReadonlySet<string> } | null,
  current: string,
  requested: string,
): 'allow' | 'unbound' | 'workspace' | 'subject' {
  // 未绑定优先于后续判断，调用方可据此识别尚未建立作用域的情况。
  if (scope === null) return 'unbound';

  // 当前工作区为空，或者与绑定的工作区不一致时，先按工作区边界拒绝。
  if (current === '' || scope.workspace !== current) return 'workspace';

  // requested 为空串时代表本科目；原科目或附加科目允许，其余按科目拒绝。
  if (requested === '' || requested === scope.subject || scope.extraSubjects.has(requested)) {
    return 'allow';
  }

  return 'subject';
}
