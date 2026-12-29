import { updateLearningObservation } from '../workspace/personalization.ts';
import type { agentMemory } from '../workspace/personalization.ts';
import type { StudyToolSpec } from './define.ts';
import type { WorkspaceFacts } from '../guard/vault.ts';

const memoryTextSchema = { type: 'string' };
export function learningMemoryTool(): StudyToolSpec {
  return {
    name: 'marmuse_learning_memory',
    description: '按全局或科目读取、更新和停用原子学习记忆卡片（稳定偏好 preference / 阶段状态 state），不能修改用户个人资料、置顶状态或否决记录。',
    parameters: {
      type: 'object', additionalProperties: false, required: ['action'],
      properties: {
        action: { type: 'string', enum: ['read', 'upsert', 'retire'] },
        subject: { type: 'string', description: '科目 slug；省略表示全局跨科记忆。' },
        topic: memoryTextSchema,
        text: memoryTextSchema,
        kind: { type: 'string', enum: ['preference', 'state'], description: 'preference=稳定教学偏好或学习习惯（默认）；state=阶段性状态或近期卡点（超 30 天自动降权）。' },
        expectedVersion: memoryTextSchema,
        evidence: { type: 'array', description: '可选，最多 8 条简明依据（来源说明与原话/摘要）。', items: { type: 'object', additionalProperties: false,
          required: ['source', 'quote'],
          properties: { subject: memoryTextSchema, source: memoryTextSchema, quote: memoryTextSchema } } },
      },
    },
    reads: ['workspace', 'learning-memory'],
    writes: { 'learning-memory': ['global/entries', 'subjects/*/entries'] },
    output: { schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    execute: async (args, run) => {
      const workspace = run.access.read<WorkspaceFacts>('workspace').path;
      if (!workspace) throw new Error('请先配置学习工作区。');
      const subject = typeof args.subject === 'string' ? args.subject : '';
      if (args.action === 'read') {
        const view = run.access.read<ReturnType<typeof agentMemory>>('learning-memory', subject, 'observations');
        return { ...view, entries: view.entries
          .filter(item => !args.topic || item.topic.includes(args.topic))
          .slice(0, 20).map(item => ({ ...item, text: item.text.slice(0, 220) })) };
      }
      const agent = run.agent;
      if (!agent) throw new Error('缺少调用会话身份，不能写入学习记忆。');
      return run.access.write('learning-memory', subject ? 'subjects/' + subject + '/entries' : 'global/entries',
        () => updateLearningObservation(workspace, subject, args, agent));
    },
  };
}
