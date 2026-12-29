import { attemptKey } from './attempt-state.js';

export const SELF_RATINGS = ['答对了', '答了一半', '没答上'];

export function gradeChoice(chosen, answer) {
  return {
    chosen,
    correct: chosen === answer
  };
}

export function optionState(index, chosen, answer) {
  if (chosen === null || chosen === undefined) {
    return null;
  }
  if (index === chosen) {
    return chosen === answer ? 'right' : 'wrong';
  }
  return index === answer ? 'answer' : null;
}

export function gradeSelf(kind, label, latest, fallback) {
  const gradingSnapshot = typeof latest === 'string' ? latest : fallback;
  const gradingResult = {
    chosen: null,
    correct: label === '答对了',
    self: label
  };
  if (kind === '预测验证') {
    gradingResult.prediction = gradingSnapshot;
  } else {
    gradingResult.text = gradingSnapshot;
  }
  return gradingResult;
}

export function questionResult(answer) {
  if (!answer) {
    return {
      state: 'blank',
      label: '未作答'
    };
  }
  if (answer.self === '答了一半') {
    return {
      state: 'partial',
      label: '答了一半'
    };
  }
  if (answer.correct) {
    return {
      state: 'right',
      label: '答对了'
    };
  }
  return {
    state: 'wrong',
    label: answer.self || '答错了'
  };
}

export function groupResult(group, node, attempts) {
  const gradingTotal = group.questions.length;
  const gradingKey = group.anchor.keys[0];
  let gradingAnswered = 0;
  let gradingHasWrong = false;
  let gradingHasPartial = false;
  for (let gradingIndex = 0; gradingIndex < gradingTotal; gradingIndex += 1) {
    const gradingAttempt = attempts.get(attemptKey(node.id, gradingKey, gradingIndex));
    if (!gradingAttempt) {
      continue;
    }
    gradingAnswered += 1;
    if (gradingAttempt.self === '答了一半') {
      gradingHasPartial = true;
    } else if (!gradingAttempt.correct) {
      gradingHasWrong = true;
    }
  }
  let gradingState = 'blank';
  if (gradingAnswered > 0) {
    if (gradingHasWrong) {
      gradingState = 'wrong';
    } else if (gradingHasPartial || gradingAnswered < gradingTotal) {
      gradingState = 'partial';
    } else {
      gradingState = 'right';
    }
  }
  let gradingLabel = '暂无题目';
  if (gradingTotal > 0) {
    if (gradingState === 'blank') {
      gradingLabel = '未作答';
    } else if (gradingState === 'wrong') {
      gradingLabel = '有错题';
    } else if (gradingState === 'partial') {
      gradingLabel = '部分完成';
    } else {
      gradingLabel = '全部答对';
    }
  }
  return {
    state: gradingState,
    label: gradingLabel + '，已答 ' + gradingAnswered + ' / ' + gradingTotal
  };
}
