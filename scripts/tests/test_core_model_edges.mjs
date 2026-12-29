import test from 'node:test';
import { defineStudyTool } from '../../lib/tools/define.ts';
import assert from 'node:assert/strict';
import { probeModel, unmetRequirement } from '../../lib/core/model.ts';

const NO_MODEL = '这个组合没挂模型服务（ctx.llm 不在）——阅读端仍能读，要模型的能力这次不跑';
const NO_PROVIDER = '宿主里一个模型 provider 都没注册（adapter 没挂上）——要模型的能力这次不跑';

test('probeModel 处理取模型失败、缺省与清单不可用', () => {
  const threw = probeModel({ get() { throw { message: '读取炸了' }; } });
  assert.deepEqual(threw, { available: false, reason: '取 ctx.llm 失败：读取炸了' });
  assert.deepEqual(Object.keys(threw), ['available', 'reason']);
  assert.equal(probeModel({ get() { throw {}; } }).reason, '取 ctx.llm 失败：undefined');
  for (const v of [undefined, null, false, 0, '', 'llm', () => {}]) assert.deepEqual(probeModel({ get: () => v }), { available: false, reason: NO_MODEL });
  assert.deepEqual(probeModel({ get: () => ({}) }), { available: false, reason: NO_PROVIDER });
  const bad = { listProviders() { throw { message: '列表炸了' }; } };
  assert.equal(probeModel({ get: () => bad }).reason, '列 provider 失败：列表炸了');
  const getter = { get listProviders() { throw new Error('取列表炸了'); } };
  assert.equal(probeModel({ get: () => getter }).reason, '列 provider 失败：取列表炸了');
  for (const r of [undefined, null, 'x', {}, []]) assert.equal(probeModel({ get: () => ({ listProviders: () => r }) }).reason, NO_PROVIDER);
  assert.equal(probeModel({ get: () => ({ listProviders: '非函数' }) }).reason, NO_PROVIDER);
});

test('probeModel 生成标签、保持顺序并每次重新探测', () => {
  let probes = 0;
  const llm = { listProviders(...a) {
    assert.equal(this, llm);
    assert.equal(a.length, 0);
    probes++;
    return [{ id: 'alpha', name: '阿尔法' }, { id: 'beta' }, { name: '伽马' }, { id: 'same', name: 'same' }, { id: 'x', name: 5 }, {}, null, 42];
  } };
  const result = probeModel({ get(n) { assert.equal(n, 'llm'); return llm; } });
  assert.deepEqual(result, { available: true, providers: ['alpha（阿尔法）', 'beta', '伽马', 'same', 'x', '[object Object]', 'null', '42'] });
  assert.deepEqual(Object.keys(result), ['available', 'providers']);
  assert.equal('reason' in result, false);
  assert.equal(probeModel({ get: () => llm }).available, true);
  assert.equal(probes, 2);
  const entry = { get id() { throw new Error('标签炸了'); } };
  assert.throws(() => probeModel({ get: () => ({ listProviders: () => [entry] }) }), /标签炸了/);
});

test('unmetRequirement 仅在包含 model 时探测并返回原因', () => {
  let reads = 0;
  const ctx = { get() { reads++; return undefined; } };
  assert.equal(unmetRequirement(ctx, []), null);
  assert.equal(unmetRequirement(ctx, ['model2', 'models']), null);
  assert.equal(reads, 0);
  const miss = unmetRequirement(ctx, ['model']);
  assert.deepEqual(miss, { available: false, reason: NO_MODEL });
  assert.equal(reads, 1);
  assert.deepEqual(unmetRequirement(ctx, ['model', 'model']), { available: false, reason: NO_MODEL });
  assert.equal(reads, 2);
  assert.equal(unmetRequirement({ get: () => ({ listProviders: () => [{ id: 'p' }] }) }, ['model']), null);
});

test('模型依赖满足时，工具结果只交给原渲染器一次', () => {
  let calls = 0;
  const ctx = { get: () => ({ listProviders: () => [{ id: 'local' }] }) };
  const tool = defineStudyTool(ctx, {
    name: 'probe',
    description: '回显结果',
    requires: ['model'],
    parameters: { type: 'object' },
    output: {
      schema: { type: 'object' },
      render(args, value) {
        calls += 1;
        return [{ type: 'text', text: args.prefix + value.message }];
      },
    },
    async execute() { return { message: 'ok' }; },
  });
  assert.deepEqual(tool.output.render({ prefix: '>' }, { message: 'ok' }), [{ type: 'text', text: '>ok' }]);
  assert.equal(calls, 1);
});
