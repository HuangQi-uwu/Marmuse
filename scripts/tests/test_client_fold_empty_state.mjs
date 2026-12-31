/* 验收 · 术语表与科目参考资料在空态及正常态下的展示契约
   ────────────────────────────────────────────────────────────────────────
   左栏底部原三块附件折叠已移除；本套件守卫保留的术语表主体 `GlossaryBody`
   以及科目主页「参考资料」`ReferenceSection`（整合 `reference/` 与采集清单 `RESOURCES.md`）。

   渲染函数在 `.build/dsh/client.js` 的工厂闭包里，靠 `client_harness.mjs` 的 React 桩调起来。
   数据按需创建并在测试后清理，不依赖真实工作区。
   ───────────────────────────────────────────────────────────────────────── */
import test from 'node:test';
import assert from 'node:assert/strict';

import { clientInternals, renderWithState } from './fixtures/client_harness.mjs';

const { GlossaryBody, ReferenceSection } = clientInternals();

const emptySubject = { slug: 'demo', reference: [], resources_md: '', glossary: [] };
const render = (component, props) => renderWithState(component, props).replace(/\s+/g, ' ').trim();

test('空目录：术语表与参考资料均给出清晰空态而不是一片空白', () => {
  const glossary = render(GlossaryBody, { groups: emptySubject.glossary });
  assert.equal(glossary, '这个科目的 GLOSSARY.md 里还没有词条。');

  const refs = render(ReferenceSection, { subject: emptySubject, workspace: '/tmp/ws', onRefresh() {} });
  assert.match(refs, /这个科目还没有参考资料。/);
});

test('术语表有词条时照常渲染（空态没吃掉正常分支）', () => {
  const text = render(GlossaryBody, {
    groups: [{ title: '术语', terms: [{ term: '命令行（Command Line）', def: '敲命令让计算机干活的那个窗口。', source: '本课正文' }] }],
  });
  assert.ok(text.includes('术语'));
  assert.ok(text.includes('命令行（Command Line）'));
  assert.ok(text.includes('依据：本课正文'));
  assert.equal(text.includes('别叫：'), false);
});

test('检索词条省略右上角的通用术语标签，保留具体分组名', () => {
  const search = title => render(GlossaryBody, {
    query: '特征', groups: [{ title, terms: [{ term: '特征值', def: '示例定义' }] }],
  });
  assert.match(search('术语'), /示例定义/);
  assert.doesNotMatch(search('术语'), /术语/);
  assert.match(search('矩阵'), /矩阵/);
});

test('术语表里只有空分组时也给空态（不渲染光杆标题）', () => {
  const text = render(GlossaryBody, { groups: [{ title: '只有标题没有词条', terms: [] }] });
  assert.equal(text, '这个科目的 GLOSSARY.md 里还没有词条。');
});

test('字段整个缺失（半份 payload）也不抛错', () => {
  assert.doesNotThrow(() => render(GlossaryBody, {}));
  assert.doesNotThrow(() => render(ReferenceSection, { subject: { slug: 'x' }, workspace: '/tmp/ws', onRefresh() {} }));
});

test('参考资料：仅有采集资源清单（RESOURCES.md）时直接展示链接与摘要，不显示假空态', () => {
  const text = render(ReferenceSection, {
    subject: {
      slug: 'demo',
      reference: [],
      resources_md: '## Knowledge\n\n- [Rosen《离散数学及其应用》](https://example.com/rosen) — 经典离散数学参考书 · 服务 logic-intro',
    },
    workspace: '/tmp/ws',
    onRefresh() {},
  });
  assert.ok(text.includes('采集的资源清单'), '缺少采集资源清单区块：' + text);
  assert.ok(text.includes('Rosen《离散数学及其应用》'), '未渲染采集条目：' + text);
  assert.equal(text.includes('这个科目还没有参考资料'), false, '有采集资源时不该显示空态');
});

test('参考资料：既有 reference/ 文件又有 RESOURCES.md 时同时展示两者', () => {
  const text = render(ReferenceSection, {
    subject: {
      slug: 'demo',
      reference: [{ path: 'a.md', title: '一份手写笔记', ext: '.md', source: 'learner', version: 'v1' }],
      resources_md: '## Knowledge\n\n- [MIT 6.042J](https://example.com/6042) — 计算机证明思维讲义',
    },
    workspace: '/tmp/ws',
    onRefresh() {},
  });
  assert.ok(text.includes('一份手写笔记'), '未渲染 reference/ 条目：' + text);
  assert.ok(text.includes('MIT 6.042J'), '未渲染 RESOURCES.md 条目：' + text);
  assert.equal(text.includes('这个科目还没有参考资料'), false, '有条目时不该显示空态');
});
