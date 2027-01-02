import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { chromium } from 'playwright';
import { LibraryLogin } from '../../lib/workspace/login.ts';
// 按阅读器实际使用的契约请求 MCP。浏览器套件需要先构建插件，不能被纯函数覆盖率套件引入。
import { READER_ROUTES } from '../../client/src/contract.js';
import { tempDir, writeSubject } from './fixtures/tools.mjs';
import { findBrowser } from './browser/harness.mjs';

const plugin = path.resolve(process.env.MARMUSE_TEST_AGY_ROOT || '.build/antigravity');
const uri = 'ui://marmuse/reader.html';
const mime = 'text/html;profile=mcp-app';
const capabilities = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [mime] } } };

async function connect(t, ui = true, modern = false, acp = false, existing = '', env = {}) {
  const client = new Client({ name: 'test', version: '1' }, {
    capabilities: ui ? capabilities : {},
    ...(modern && { versionNegotiation: { mode: { pin: '2026-07-28' } } }),
  });
  t.after(() => client.close());
  const data = existing || tempDir(t, 'marmuse-agy-');
  if (acp === true) {
    fs.mkdirSync(path.join(data, 'acp'), { recursive: true });
    fs.copyFileSync(new URL('./fixtures/agy-acp.cjs', import.meta.url), path.join(data, 'acp', 'acp'));
  }
  const workspace = path.join(data, '临时书库');
  if (!existing) {
    const { lessonsDir } = writeSubject(workspace, 'demo', { current: 'var' });
    fs.appendFileSync(path.join(lessonsDir, '0001-var.md'), '\n\n公式 $x^2$。\n');
  }
  const config = JSON.parse(fs.readFileSync(path.join(plugin, 'mcp_config.json'))).mcpServers.reader;
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: config.args.map(arg => arg.replace('${PLUGIN_ROOT}', plugin)),
    cwd: plugin, env: { ...(!acp || acp === true ? { HOME: data, USERPROFILE: data } : {}), PLUGIN_DATA: data, MARMUSE_WORKSPACE: workspace, MARMUSE_AGY: acp === true ? process.execPath : acp || 'off', ...env },
  }));
  return { client, workspace, data };
}

async function getHtml(client) {
  const { contents: [resource] } = await client.readResource({ uri });
  assert.equal(resource.mimeType, mime);
  return resource.text;
}

test('Windows 安装器支持覆盖更新并保留配置、本机 CLI 和额外数据', { skip: process.platform !== 'win32' }, t => {
  const root = tempDir(t, 'marmuse-installer-');
  const source = path.join(root, 'marmuse');
  const home = path.join(root, 'test user'), local = path.join(home, 'AppData/Local');
  const dest = path.join(home, '.gemini/config/plugins/marmuse');
  const put = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); };
  put(path.join(root, 'Install.cmd'), fs.readFileSync('hosts/antigravity/Install.cmd', 'utf8').replace(/\r?\n/g, '\r\n'));
  for (const name of ['plugin.json', 'mcp_config.json', 'reader.html', 'lib/host/reader.mjs']) put(path.join(source, name), 'initial');
  const install = () => {
    const result = spawnSync('cmd.exe', ['/d', '/c', 'Install.cmd'], {
      cwd: root, windowsHide: true, encoding: 'utf8', input: '\r\n',
      env: { ...process.env, USERPROFILE: home, LOCALAPPDATA: local },
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  };
  const installed = name => fs.readFileSync(path.join(dest, name), 'utf8');
  install();
  assert.equal(installed('mcp_config.json'), 'initial');
  put(path.join(local, 'agy/bin/agy.exe'), 'official');
  put(path.join(dest, 'mcp_config.json'), 'custom');
  put(path.join(dest, 'other.txt'), 'keep');
  put(path.join(source, 'reader.html'), 'updated');
  install();
  assert.equal(installed('bin/agy.exe'), 'official');
  put(path.join(dest, 'bin/agy.exe'), 'keep-local');
  install();
  assert.equal(installed('bin/agy.exe'), 'keep-local');
  assert.equal(installed('reader.html'), 'updated');
  assert.equal(installed('other.txt'), 'keep');
  assert.equal(installed('mcp_config.json'), 'custom');
});

test('补齐 agy 后重开阅读器即可恢复教学服务', async t => {
  const cli = path.join(tempDir(t, 'marmuse-cli-'), 'agy.exe');
  const { client } = await connect(t, true, true, cli);
  assert.match(await getHtml(client), /marmuse-acp" content="no"/);
  fs.writeFileSync(cli, '');
  assert.match(await getHtml(client), /marmuse-acp" content="yes"/);
});

test('Windows 桌面端缺少 LOCALAPPDATA 和 PATH 时从用户目录发现 agy，保留显式关闭', {
  skip: process.platform !== 'win32',
}, async t => {
  const home = tempDir(t, 'marmuse-profile-');
  const bin = path.join(home, 'AppData/Local/agy/bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'agy.exe'), '');
  const env = { USERPROFILE: home, LOCALAPPDATA: '', PATH: '', MARMUSE_AGY: '' };
  const { client, data } = await connect(t, true, true, false, '', env);
  assert.match(await getHtml(client), /marmuse-acp" content="yes"/);
  assert.ok(fs.existsSync(path.join(data, 'acp/.agents/agents/marmuse-text.md')));
  await client.close();
  const off = await connect(t, true, true, false, '', { ...env, MARMUSE_AGY: 'off' });
  assert.match(await getHtml(off.client), /marmuse-acp" content="no"/);
});

test('真实 MCP 子进程与另一端互斥，退出后仍能重新连接，进程结束后自动释放', async t => {
  const { client, workspace } = await connect(t);
  const token = (await getHtml(client)).match(/marmuse-view" content="([^"]+)"/)[1];
  const call = (route, body) => client.callTool({ name: 'marmuse_reader', arguments: {
    token, path: READER_ROUTES[route].path, method: body ? 'POST' : 'GET', body: JSON.stringify(body),
  } });
  const owner = new LibraryLogin();
  t.after(() => owner.dispose());
  await owner.enter(workspace);
  const denied = await call('library');
  assert.equal(denied.structuredContent.status, 409);
  assert.equal(JSON.parse(denied.structuredContent.body).error.code, 'workspace-locked');
  assert.equal((await call('progress', { workspace, subject: 'demo', node: 'var', status: '已学完' })).structuredContent.status, 409);
  owner.leave();
  assert.equal((await call('workspace', { action: 'enter', workspace })).structuredContent.status, 200);
  assert.equal((await call('library')).structuredContent.status, 200);
  await assert.rejects(owner.enter(workspace, true), /另一端/);
  assert.equal((await call('workspace', { action: 'leave', workspace })).structuredContent.status, 200);
  assert.equal((await call('library')).structuredContent.status, 409);
  await owner.enter(workspace, true);
  owner.leave();
  assert.equal((await call('workspace', { action: 'enter', workspace })).structuredContent.status, 200);
  await client.close();
  await owner.enter(workspace, true);
});

test('失效初始目录仍能加载偏好、打开书库管理、切回有效书库', async t => {
  const missing = path.join(tempDir(t, 'mm-invalid-'), 'removed');
  const { client, workspace } = await connect(t, true, false, false, '', { MARMUSE_WORKSPACE: missing });
  const token = (await getHtml(client)).match(/marmuse-view" content="([^"]+)"/)[1];
  const call = (path, body) => client.callTool({ name: 'marmuse_reader', arguments: {
    token, path, method: body ? 'POST' : 'GET', body: JSON.stringify(body),
  } });
  assert.equal((await call('/preferences')).structuredContent.status, 200);
  assert.equal((await call(READER_ROUTES.library.path)).isError, true);
  const choose = await call(READER_ROUTES.workspace.path, { workspace: missing, action: 'switch', path: workspace });
  assert.equal(JSON.parse(choose.structuredContent.body).connected, true);
  const saved = JSON.parse(fs.readFileSync(path.join(workspace, '.learning/library.json')));
  assert.equal(saved.name, '栖白书库');
  assert.deepEqual([saved.libraryProtocol, saved.lockProtocol], [1, 1]);
  assert.equal((await call(READER_ROUTES.library.path)).structuredContent.status, 200);
});

test('纯文本客户端只能打开帮助，不能读学习数据', async t => {
  const { client } = await connect(t, false);
  const result = await client.callTool({ name: 'marmuse_open', arguments: {} });
  assert.match(result.content[0].text, /桌面端/);
  await assert.rejects(getHtml(client));
});

for (const modern of [false, true]) test((modern ? '按请求声明能力' : '连接时协商能力') + '的客户端通过 stdio 读写书库并保留版本检查', async t => {
  const { client, workspace } = await connect(t, true, modern);
  const opened = await client.callTool({ name: 'marmuse_open', arguments: {} });
  assert.match(opened.content[0].text, /已就绪/);
  const { tools } = await client.listTools();
  const meta = tools.find(tool => tool.name === 'marmuse_open')._meta;
  assert.equal(meta.ui.resourceUri, uri);
  assert.deepEqual(meta['com.google.antigravity/ui'].entrypoints.map(e => e.type), ['global', 'aux_pane']);
  const token = (await getHtml(client)).match(/marmuse-view" content="([^"]+)"/)[1];
  const call = (route, body, key = token) => client.callTool({ name: 'marmuse_reader', arguments: {
    token: key, path: READER_ROUTES[route].path, method: body ? 'POST' : 'GET', body: JSON.stringify(body),
  } });
  assert.equal((await call('library', null, 'wrong')).isError, true);
  assert.equal((await call('storage')).structuredContent.status, 200);
  assert.equal((await call('storage', { workspace: 'other', action: 'archive', subject: 'demo' })).structuredContent.status, 409);
  const readNode = async () => JSON.parse((await call('library')).structuredContent.body).subjects[0].nodes[0];
  const node = await readNode();
  assert.match(node.lesson_md, /正文一段/);
  const scope = { subject: 'demo', node: 'var', workspace };
  const progress = { ...scope, status: '已学完' };
  assert.equal((await call('progress', { ...progress, workspace: 'other' })).structuredContent.status, 409);
  assert.equal((await call('progress', progress)).structuredContent.status, 200);
  const attempt = { ...scope, expectedVersion: node.attempts.version, operationId: 'attempt-12345',
    quizVersion: node.quiz_version, questions: { '什么是变量#0': { 选: null, 对: true, 自评: '答对了' } } };
  assert.equal((await call('attempts', attempt)).structuredContent.status, 200);
  assert.equal((await call('attempts', { ...attempt, operationId: 'attempt-67890' })).structuredContent.status, 409);
  const item = { id: 'a-1', note: '回看', updatedAt: '2026-12-16T09:00:00.000Z',
    anchor: { section: '一节', blockHash: 'a1b2c3d4', hintOffset: 0, exact: '正文', prefix: '', suffix: '一段。' } };
  assert.equal((await call('annotations', { ...scope, expectedVersion: node.annotations.version,
    operationId: 'annotation-12345', items: [item] })).structuredContent.status, 200);
  const saved = await readNode();
  assert.equal(saved.raw_status, '已学完');
  assert.equal(saved.attempts.questions['什么是变量#0'].上次结果.自评, '答对了');
  assert.equal(saved.annotations.items[0].note, '回看');
});

for (const acp of [false, true, 'outline']) test(acp === 'outline' ? '沙箱从书架带资料建课、总控讨论和确认大纲' : acp ? '全页内嵌 ACP 答疑、流式显示与主动停止' : '沙箱 iframe 打开课程、离线排版公式并在用户发送后带题提问', async t => {
  const executablePath = findBrowser()?.path;
  if (!executablePath) return t.skip('缺少 Chromium');
  const { client, data } = await connect(t, true, false, !!acp);
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const paths = [path.join(data, '临时书库'), null, path.join(data, '新目录')];
  await page.exposeFunction('callTool', params => params.arguments.path === '/directory'
    ? { structuredContent: { status: 200, body: JSON.stringify(paths.shift()) } } : client.callTool(params));
  await page.route('https://host.invalid/', route => route.fulfill({
    contentType: 'text/html', body: '<iframe sandbox="allow-scripts" width="1100" height="650"></iframe>',
  }));
  await page.goto('https://host.invalid/');
  await page.evaluate(({ html, acp }) => {
    window.fullPage = acp;
    const frame = document.querySelector('iframe');
    let declineFirst = true;
    window.onmessage = async ({ data, source }) => {
      if (source !== frame.contentWindow || data.id == null) return;
      if (data.method === 'ui/message') {
        const result = { isError: declineFirst };
        if (!declineFirst) {
          window.sent = data.params.content[0].text;
          window.destination = data.params._meta?.['com.google.antigravity/message']?.target || 'current';
        }
        declineFirst = false;
        source.postMessage({ jsonrpc: '2.0', id: data.id, result }, '*');
        return;
      }
      const result = data.method === 'ui/initialize' ? {
        protocolVersion: data.params.protocolVersion, hostInfo: { name: 'test', version: '1' },
        hostCapabilities: { serverTools: {}, message: window.fullPage ? undefined : { text: {} } },
        hostContext: { locale: acp ? 'zh-CN' : 'en-US' },
      } : await window.callTool(data.params);
      source.postMessage({ jsonrpc: '2.0', id: data.id, result }, '*');
    };
    frame.srcdoc = html;
  }, { html: await getHtml(client), acp });
  const view = page.frameLocator('iframe');
  page.setDefaultTimeout(5000);
  try {
    if (!acp) {
      const shelf = view.locator('.mm-shelf h2.mm-block__title');
      await shelf.filter({ hasText: /^Bookshelf$/ }).waitFor();
      await page.evaluate(() => document.querySelector('iframe').contentWindow.postMessage({
        jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { locale: 'zh-CN' },
      }, '*'));
      await shelf.filter({ hasText: /^书架$/ }).waitFor();
    }
    if (acp === 'outline') {
      await view.locator('[data-proto="new-course"]').first().click();
      await view.getByLabel('课程名称').fill('函数');
      await view.getByLabel('学习目标', { exact: true }).fill('能读懂代码');
      await view.getByLabel('选择附带资料文件').setInputFiles({
        name: '示例.txt', mimeType: 'text/plain', buffer: Buffer.from('教材示例123'),
      });
      await view.locator('[data-proto="create-course-submit"]').click();
      await view.getByText('你希望从什么基础开始？', { exact: true }).waitFor();
      const trace = JSON.parse(fs.readFileSync(path.join(data, 'acp/trace.jsonl'), 'utf8').trim().split('\n')[0]);
      assert.match(trace.attachments[0].text, /教材示例123/);
      assert.match(trace.text, /深度定制/);
      assert.match(trace.text, /能读懂代码/);
      const input = view.getByLabel('与学习总控对话');
      await input.fill('我零基础');
      await input.press('Enter');
      await view.getByRole('button', { name: '确认大纲', exact: true }).click();
      await view.getByText(/大纲已保存/).first().waitFor();
      await view.getByRole('button', { name: '目录', exact: true }).first().click();
      await view.getByText('课0', { exact: true }).first().waitFor();
      assert.deepEqual(errors, []);
      return;
    }
    if (!acp) {
      await view.locator('[data-proto="new-course"]').first().click();
      await view.getByRole('dialog').getByRole('button', { name: '取消', exact: true }).click();
    }
    await view.locator('[data-proto="open-settings"]').click();
    if (!acp) {
      assert.equal(await view.getByRole('button', { name: '问题修复' }).count(), 0);
      assert.equal(await view.getByRole('button', { name: '会话管理' }).count(), 0);
    }
    await view.getByRole('button', { name: '书库', exact: true }).click();
    const panel = view.locator('[data-proto="library-manager"]');
    await panel.getByText(/^插件 v/).waitFor();
    assert.equal(await panel.getByText(/登记旧书库协议|确认登记/).count(), 0);
    const protocols = panel.getByText('本端支持书库协议 1 · 锁协议 1', { exact: true });
    assert.equal(await protocols.isVisible(), false);
    await panel.getByText('诊断信息', { exact: true }).click();
    await protocols.waitFor();
    await view.getByRole('button', { name: /打开目录/ }).click();
    assert.equal(await view.getByRole('button', { name: /浏览/ }).count(), 1);
    const browse = view.getByRole('button', { name: /浏览/ });
    await browse.click();
    await view.getByRole('button', { name: /浏览/ }).waitFor();
    assert.equal(await view.locator('#mm-lib-open-path').inputValue(), path.join(data, '临时书库'));
    await browse.click();
    await view.getByRole('button', { name: /浏览/ }).waitFor();
    assert.equal(await view.locator('#mm-lib-open-path').inputValue(), path.join(data, '临时书库'));
    await view.getByRole('button', { name: '新建书库', exact: true }).click();
    await view.getByRole('button', { name: '更改位置' }).click();
    assert.equal(await view.getByRole('button', { name: /浏览/ }).count(), 1);
    await browse.click();
    await view.getByRole('button', { name: /浏览/ }).waitFor();
    assert.equal(await view.locator('#mm-lib-create-path').inputValue(), path.join(data, '新目录'));
    await view.getByRole('button', { name: '退出书库' }).click();
    const close = view.getByLabel('关闭设置');
    await view.getByText('书库未连接', { exact: true }).waitFor();
    if (await close.isVisible()) {
      await view.getByText('已选择，未进入', { exact: true }).first().waitFor();
      assert.equal(await view.getByText('当前', { exact: true }).count(), 0);
      await close.click();
    }
    await view.getByRole('button', { name: '重新进入' }).click();
    await view.locator('[data-proto="nav-subject"]').click();
    await view.locator('[data-proto="resume-lesson"]').waitFor();
    if (!acp) {
      assert.equal(await view.locator('[data-proto="supplement-open"]').count(), 0);
      assert.equal(await view.locator('[data-proto="generate-lesson"]').count(), 0);
    }
    await view.locator('[data-proto="resume-lesson"]').click();
    await view.locator('.katex').first().waitFor();
    if (!acp) {
      assert.equal(await view.locator('[data-proto="toggle-revision"]').count(), 0);
      const file = path.join(data, '临时书库/.learning/subjects/demo/lessons/0001-var.md');
      const component = file.replace(/\.md$/, '.interactive.json');
      fs.writeFileSync(component, JSON.stringify({ version: 1, components: {
        demo: '<button style="display:block;height:60.375px" onclick="this.textContent=42">运行</button>'
          + '<div class="mm-result" style="font-size:11px">**速度** `v` <output>$v^2$</output></div>'
          + '<div style="aspect-ratio:2"></div>',
      } }));
      fs.appendFileSync(file, '\n\n外部修改无需刷新。\n\n::: interactive demo\n:::\n');
      await view.getByText('外部修改无需刷新。', { exact: true }).waitFor();
      const block = view.locator('.mm-interactive');
      assert.equal(await block.locator('iframe').count(), 0);
      await block.getByRole('button', { name: /允许运行/ }).click();
      const frame = block.frameLocator('iframe');
      await frame.getByText('运行').click();
      await t.waitFor(() => frame.locator('body').evaluate(body =>
        innerHeight === Math.ceil(body.getBoundingClientRect().height) && innerWidth === document.documentElement.clientWidth));
      assert.equal(await block.locator('iframe').getAttribute('sandbox'), 'allow-scripts');
      assert.equal(await block.getByRole('button', { name: '展开' }).count(), 0);
      assert.equal(await frame.locator('.mm-result').evaluate(el => getComputedStyle(el).display), 'flex');
      assert.equal(await frame.locator('strong').textContent(), '速度');
      assert.equal(await frame.locator('code').textContent(), 'v');
      await frame.locator('output math msup').waitFor();
      await frame.locator('output').evaluate(el => { el.textContent = '$\\frac{1}{2}$'; });
      await frame.locator('output math mfrac').waitFor();
      const size = await block.evaluate(el => getComputedStyle(el).fontSize);
      assert.equal(await frame.locator('body').evaluate(el => getComputedStyle(el).fontSize), size);
      assert.ok(await frame.locator('strong').evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 14));
      await frame.getByText('42').waitFor();
      const source = fs.readFileSync(component, 'utf8');
      fs.writeFileSync(component, source.replace('运行', '再运行'));
      await block.getByRole('button', { name: /允许运行/ }).waitFor();
      assert.equal(await block.locator('iframe').count(), 0);
      fs.writeFileSync(component, source);
      await frame.getByText('运行').waitFor();
    }
    const prefs = path.join(data, 'reader-preferences.json');
    await t.waitFor(() => fs.existsSync(prefs) && JSON.parse(fs.readFileSync(prefs, 'utf8'))
      .some(([key, value]) => key.startsWith('marmuse.lastLesson.') && value === 'var'));
    await view.locator('[data-proto="toggle-quiz"]').click();
    await view.locator('[data-proto="ask-question"]').first().click();
    const box = view.getByLabel('本课提问');
    if (acp === true) {
      const model = view.getByLabel('选择模型');
      await model.selectOption('alt');
      await view.getByLabel('选择思考强度').selectOption('low');
      const chooser = page.waitForEvent('filechooser');
      await view.getByRole('button', { name: '添加附件' }).click();
      await (await chooser).setFiles([{ name: '示例.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') }]);
      await view.getByTitle('移除 示例.txt').waitFor();
      await box.fill('等待停止');
      await box.press('Enter');
      await view.getByText('第一段', { exact: true }).first().waitFor();
      await view.getByRole('button', { name: '停止生成' }).click();
      await view.getByText('已停止。').first().waitFor();
      await view.getByRole('button', { name: '重试', exact: true }).click();
      await view.getByText('附件 · 示例.txt', { exact: true }).nth(1).waitFor();
      await view.getByRole('button', { name: '停止生成' }).click();
      await view.getByRole('button', { name: '重试', exact: true }).waitFor();
      await box.fill('继续');
      await box.press('Enter');
      await view.getByText('第一段，第二段。', { exact: true }).waitFor();
      await view.getByText('附件 · 示例.txt', { exact: true }).first().waitFor();
      await view.locator('.mm-chat-model').filter({ hasText: 'Alt' }).waitFor();
      await view.getByRole('button', { name: 'Token 用量 25%' }).click();
      await view.getByText('输入 119 · 输出 9 · 合计 128', { exact: true }).waitFor();
      assert.equal(await model.inputValue(), 'alt');
      assert.equal(await view.getByLabel('选择思考强度').inputValue(), 'low');
      await view.getByRole('button', { name: '历史会话' }).click();
      await view.locator('[data-proto="qa-history-item"]').first().waitFor();
      await view.getByRole('button', { name: '重命名', exact: true }).first().click();
      await view.getByLabel('会话名称').fill('变量练习');
      await view.getByLabel('会话名称').press('Enter');
      await view.getByText('变量练习', { exact: true }).waitFor();
      await view.getByRole('button', { name: '归档到本端面板' }).first().click();
      await view.getByLabel('本课提问').waitFor();
      await view.getByRole('button', { name: '历史会话' }).click();
      await view.getByRole('button', { name: '已归档', exact: true }).click();
      await view.getByText('变量练习', { exact: true }).waitFor();
      await view.getByRole('button', { name: '恢复会话', exact: true }).click();
      await view.getByText('第一段，第二段。', { exact: true }).waitFor();
      assert.equal(await model.inputValue(), 'alt');
      assert.equal(await page.evaluate(() => window.sent), undefined);
      await box.fill('等待停止');
      await box.press('Enter');
      await view.getByRole('button', { name: '停止生成' }).click();
      await view.getByRole('button', { name: '重试', exact: true }).click();
      await view.getByRole('button', { name: '停止生成' }).click();
      await view.getByRole('button', { name: '重试', exact: true }).waitFor();
      await view.locator('[data-proto="open-settings"]').click();
      await view.getByRole('button', { name: '问题修复', exact: true }).click();
      await view.getByLabel('描述遇到的问题').fill('页面异常');
      await view.getByRole('button', { name: '开始排查' }).click();
      const panel = view.locator('.mm-repair-session');
      await panel.getByText('第一段，第二段。', { exact: true }).waitFor();
      await panel.getByLabel('补充问题').fill('继续排查');
      await panel.getByLabel('补充问题').press('Enter');
      await panel.getByText('第一段，第二段。', { exact: true }).nth(1).waitFor();
      await panel.getByRole('button', { name: '返回输入框' }).click();
      await view.getByText('排查历史（1）').click();
      await view.getByRole('button', { name: /栖白问题修复 · 页面异常/ }).click();
      await panel.getByText('继续排查', { exact: true }).waitFor();
      await panel.getByRole('button', { name: '返回输入框' }).click();
      const profile = path.join(data, '临时书库/.learning/subjects/demo/subject.yaml');
      const raw = fs.readFileSync(profile, 'utf8');
      fs.writeFileSync(profile, raw.replace('status: 进行中', 'status: 错误状态'));
      await view.getByLabel('修复范围').selectOption({ label: '演示科目 · subject.yaml' });
      await view.getByLabel('描述遇到的问题').fill('修复这个状态');
      await view.getByRole('button', { name: '开始排查' }).click();
      await panel.getByRole('button', { name: '确认备份并修复' }).click();
      await panel.getByText(/已修复并复验 subject.yaml/).waitFor();
      assert.equal(fs.readFileSync(profile, 'utf8'), raw);
      assert.deepEqual(errors, []);
      return;
    }
    await box.fill('给我一个提示');
    assert.equal(await page.evaluate(() => window.sent), undefined);
    await box.press('Enter');
    await view.getByText('对话未接收问题，草稿已保留。').waitFor();
    assert.equal(await box.inputValue(), '给我一个提示');
    await box.press('Enter');
    await page.waitForFunction(() => !!window.sent);
    const text = await page.evaluate(() => window.sent);
    assert.match(text, /题面/);
    assert.match(text, /给我一个提示/);
    assert.ok(!text.includes('正文一段'));
    assert.equal(await page.evaluate(() => window.destination), 'current');
    await view.getByLabel('本次在新对话中提问').check();
    await box.fill('换个思路');
    await box.press('Enter');
    await page.waitForFunction(() => window.destination === 'new');
    await eventually(async () => !(await view.getByLabel('本次在新对话中提问').isChecked()));
    assert.ok(!(await page.evaluate(() => window.sent)).includes('给我一个提示'));
    await page.evaluate(() => {
      const frame = document.querySelector('iframe');
      window.fullPage = true;
      frame.srcdoc = frame.srcdoc;
    });
    await view.locator('[data-proto="nav-subject"]').click();
    await view.locator('[data-proto="resume-lesson"]').waitFor();
    if (!acp) {
      assert.equal(await view.locator('[data-proto="supplement-open"]').count(), 0);
      assert.equal(await view.locator('[data-proto="generate-lesson"]').count(), 0);
    }
    await view.locator('[data-proto="resume-lesson"]').click();
    await view.locator('[data-proto="toggle-ask"]').click();
    await view.getByText(/栖白未找到可用的 agy/).waitFor();
    assert.equal(await box.count(), 0);
    assert.deepEqual(errors, []);
  } catch (error) {
    t.diagnostic(JSON.stringify([errors, (await view.locator('body').innerText()).slice(0, 300)]));
    throw error;
  }
});

async function eventually(check) {
  for (let i = 0; i < 140; i++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  assert.fail('等待会话状态超时');
}

async function teaching(t, existing, acp = true) {
  const { client, workspace, data } = await connect(t, true, true, acp, existing);
  const html = await getHtml(client);
  assert.match(html, /marmuse-acp" content="yes"/);
  const token = html.match(/marmuse-view" content="([^"]+)"/)[1];
  async function call(route, body, status = 200) {
    const result = await client.callTool({ name: 'marmuse_reader', arguments: {
      token, path: route.startsWith('/') ? route : READER_ROUTES[route].path,
      method: body ? 'POST' : 'GET', body: body && JSON.stringify({ workspace, ...body }),
    } });
    assert.ok(result.structuredContent, result.content[0]?.text);
    const response = JSON.parse(result.structuredContent.body);
    assert.equal(result.structuredContent.status, status, JSON.stringify(response).slice(0, 220));
    return response;
  }
  const trace = () => fs.readFileSync(path.join(data, 'acp/trace.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  return { call, workspace, data, trace, client };
}

test('监听不阻塞退出，文件改动唤醒多个阅读器，退出后不抢锁', async t => {
  const { client, workspace, call } = await teaching(t);
  const token = (await getHtml(client)).match(/marmuse-view" content="([^"]+)"/)[1];
  const read = async path => {
    const result = await client.callTool({ name: 'marmuse_reader', arguments: { path, method: 'GET', token } });
    assert.equal(result.structuredContent?.status, 200, result.content[0].text);
    return result.structuredContent;
  };
  const cursor = (await read(READER_ROUTES.library.path)).version;
  const wait = async since => JSON.parse((await read(READER_ROUTES.events.path + '?' +
    new URLSearchParams({ workspace, since, subject: 'demo' }))).body);
  const views = [wait(cursor), wait(cursor)];
  const file = path.join(workspace, '.learning/subjects/demo/lessons/0001-var.md');
  fs.appendFileSync(file, '\n\n同步测试\n');
  const changes = await Promise.all(views);
  assert.ok(changes.every(item => item.version > cursor && !item.detached));
  const pending = wait(changes[0].version);
  await call('workspace', { action: 'leave' });
  assert.ok((await pending).detached);
  const other = new LibraryLogin();
  try {
    await other.enter(workspace);
    assert.ok((await wait(cursor)).detached);
  } finally { other.dispose(); }
});

test('书库存档回档、导入导出、归档恢复删除、封面和资料共用原路由', async t => {
  const { call, workspace, client } = await teaching(t);
  const token = (await getHtml(client)).match(/marmuse-view" content="([^"]+)"/)[1];
  async function upload(route, fields, key, name, content) {
    const form = new FormData();
    for (const [k, v] of Object.entries({ workspace, subject: 'demo', ...fields })) form.append(k, v);
    form.append(key, new Blob([content]), name);
    const payload = new Response(form);
    const result = await client.callTool({ name: 'marmuse_reader', arguments: { token, method: 'POST',
      path: READER_ROUTES[route].path, multipart: payload.headers.get('content-type'),
      body: Buffer.from(await payload.arrayBuffer()).toString('base64') } });
    const reply = result.structuredContent;
    assert.equal(reply?.status, 200, reply?.body?.slice(0, 240) || result.content[0].text);
    return JSON.parse(reply.body);
  }
  const course = async () => (await call('library')).subjects.find(item => item.slug === 'demo');
  const saves = () => call(READER_ROUTES.storage.path + '?saves=1');
  async function save(action) {
    const { current, slots } = await saves();
    const { index, token } = slots[0];
    await call('storage', { action, current: current.digest, index, token, confirm: true, name: '测试' });
  }
  await save('saves-save');
  await upload('courseCover', {}, 'file', '封面.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'));
  await call('courseCover', { subject: 'demo', action: 'reset' });
  await upload('reference', { expectedVersion: (await course()).reference_version, operationId: 'ref-file-1234' },
    'files', '示例.txt', 'abc');
  const entry = (await course()).reference.find(item => item.path.endsWith('示例.txt'));
  assert.ok(entry);
  for (const action of ['note', 'delete']) await call('reference', { subject: 'demo', action, path: entry.path,
    note: '本地测试', expectedVersion: (await course()).reference_version });
  const url = '/export?' + new URLSearchParams({ subject: 'demo', workspace, mode: 'share' });
  const { savedTo } = await call(url, {});
  assert.equal(path.dirname(savedTo), workspace);
  assert.notEqual((await call(url, {})).savedTo, savedTo);
  const bytes = fs.readFileSync(savedTo);
  for (const action of ['inspect', 'install']) await upload('coursePackage', { action, slug: 'copy' }, 'file', 'demo.marmuse.tgz', bytes);
  for (const action of ['archive', 'restore']) await call('storage', { action, subject: 'copy' });
  const copy = (await call('library')).subjects.find(item => item.slug === 'copy');
  await call('storage', { action: 'cleanup', targets: ['completed-stages'], subject: 'copy' });
  await call('storage', { action: 'delete-course', subject: 'copy', confirmName: copy.name });
  await save('saves-restore');
  const challenger = new LibraryLogin();
  t.after(() => challenger.dispose());
  await assert.rejects(challenger.enter(workspace), { code: 'workspace-locked' });
  assert.equal((await call('workspace')).connected, true);
  assert.equal((await course()).slug, 'demo');
});

test('修复只写确认过的原件，过期预览无效，备份可还原', async t => {
  const { call, workspace } = await teaching(t);
  const target = { subject: 'demo', file: 'subject.yaml' };
  const file = path.join(workspace, '.learning/subjects/demo/subject.yaml');
  const original = fs.readFileSync(file, 'utf8');
  const broken = original.replace('status: 进行中', 'status: 错误状态');
  assert.notEqual(original, broken);
  fs.writeFileSync(file, broken);
  const { sessionId: id } = await call('repair', { report: '检查档案', target });
  const read = () => call('/agent', { action: 'read', id });
  await eventually(async () => !(await read()).running);
  const { patch, nodes } = await read();
  assert.ok(patch, JSON.stringify(nodes));
  assert.equal(fs.readFileSync(file, 'utf8'), broken);
  const apply = status => call('/agent', { id, action: 'apply-repair', patchId: patch.id }, status);
  fs.writeFileSync(file, broken + '\n');
  await apply(409);
  fs.writeFileSync(file, broken);
  const saved = await apply(200);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.equal(fs.readFileSync(saved.nodes.at(-1).blocks.split('原件备份在 ')[1], 'utf8'), broken);
  await apply(409);
});

test('总控按需查课、学习记忆、校验，联网请求使用限定搜索工具的 Agent', async t => {
  const { call, trace } = await teaching(t);
  const subject = (await call('library')).subjects[0];
  const { sessionId: id } = await call('/api/marmuse/course/supplement', { subject: 'demo', expectedVersion: subject.settings.version });
  for (const text of ['读取课文', '查阅记忆', '检查大纲', '请联网查证']) {
    await call('/agent', { id, action: 'send', text });
    const read = () => call('/agent', { id, action: 'read' });
    await eventually(async () => !(await read()).running);
    const last = (await read()).nodes.at(-1);
    assert.equal(last.kind, 'assistant', JSON.stringify(last));
  }
  const turns = trace().filter(item => item.role === 'coach');
  assert.equal(turns.length, 7);
  assert.match(turns[1].text, /正文一段/);
  assert.match(turns[3].text, /entries/);
  assert.match(turns[5].text, /blockingCount/);
  assert.equal(turns[0].agent, 'marmuse-text');
  assert.equal(turns.at(-1).agent, 'marmuse-search');
});

test('只读排查复用附件校验，直接发送日志和截图，支持恢复追问', async t => {
  const first = await teaching(t);
  await first.call('repair', { attachments: [{ name: '空.log', data: '' }] }, 400);
  const { sessionId: id } = await first.call('repair', { report: '示例', attachments: [
    { name: 'error.log', data: Buffer.from('sample error').toString('base64') },
    { name: 'image.png', data: 'YWJj' },
  ] });
  const settled = async call => eventually(async () => !(await call('/agent', { action: 'read', id })).running);
  await settled(first.call);
  const [turn] = first.trace();
  assert.equal(turn.role, 'repair');
  assert.match(turn.text, /只读排查/);
  assert.ok(!turn.text.includes(first.workspace));
  assert.match(turn.attachments[0].text, /sample error/);
  assert.equal(turn.attachments[1].type, 'image');
  assert.ok(!fs.existsSync(path.join(first.workspace, '.stage', 'repair-' + id)));
  await first.client.close();
  const second = await teaching(t, first.data);
  await second.call('/agent', { action: 'send', id, text: '下一步呢' });
  await settled(second.call);
  assert.equal(second.trace().at(-1).sessionId, turn.sessionId);
});

test('ACP 答疑用本课材料、增量回复、停止和重启恢复，不重放历史', async t => {
  const first = await teaching(t);
  let { call } = first;
  const { sessionId: id } = await call('qa', { subjectSlug: 'demo', nodeId: 'var', node: '变量', subject: '示范' });
  const chat = (action, text, status) => call('/agent', { action, id, text }, status);
  assert.equal((await chat('send', '等待停止')).running, true);
  assert.equal((await chat('configure')).running, true);
  await eventually(async () => (await chat('read')).partial?.blocks === '第一段');
  await chat('send', '重复', 409);
  await call('workspace', { action: 'leave' }, 409);
  await chat('stop');
  await eventually(async () => !(await chat('read')).running);
  assert.match((await chat('read')).nodes.at(-1).message, /停止/);
  assert.match(first.trace()[0].text, /公式 \$x\^2\$/);
  await chat('send', '继续');
  await eventually(async () => !(await chat('read')).running);
  const before = (await chat('read')).nodes;
  assert.equal(before.at(-1).blocks, '第一段，第二段。');
  const { turns } = await chat('read');
  const report = { subject: 'demo', kind: 'qa', sessionId: id, node: 'var', turns };
  assert.equal((await call('usage', report)).totalTokens, 128);
  assert.equal((await call('usage', report)).totalTokens, 128);
  await first.client.close();
  const second = await teaching(t, first.data);
  call = second.call;
  assert.deepEqual((await chat('read')).nodes, before);
  assert.equal((await chat('list'))[0].id, id);
  await chat('send', '模拟截断');
  await eventually(async () => !(await chat('read')).running);
  const after = (await call('/agent', { action: 'read', id, from: before.length })).nodes;
  assert.match(after.at(-1).message, /max_tokens/);
  assert.doesNotMatch(JSON.stringify(after), /回放/);
  const trace = first.trace();
  assert.ok(trace.some(item => item.method === 'session/load'));
  assert.ok(trace.some(item => item.method === 'session/cancel'));
  assert.equal(new Set(trace.map(item => item.sessionId)).size, 1);
  await call('/agent', { action: 'read', id, workspace: '其他书库' }, 409);
  assert.ok((await call('sessions')).sessions.some(row => row.id === id));
  const archived = await call('sessions', { action: 'archive', sessionIds: [id] });
  assert.deepEqual(archived.hostApplied, [id]);
  assert.deepEqual(await chat('list'), []);
  await chat('read', undefined, 409);
});

test('快速建课可跨进程改稿，确认只写最新大纲，首课沿用验收与发布', async t => {
  const first = await teaching(t);
  const { sessionId: id, subject } = await first.call('/api/marmuse/course/create', {
    name: '函数', goal: '能看懂函数', planningMode: 'quick',
  }, 202);
  const wait = async call => {
    await eventually(async () => !(await call('/agent', { action: 'read', id })).running);
    return call('/agent', { action: 'read', id });
  };
  const opening = await wait(first.call);
  assert.match(opening.nodes.at(-1).blocks || opening.nodes.at(-1).message, /什么基础/);
  assert.match(first.trace()[0].text, /快速建课/);
  assert.match(first.trace()[0].text, /能看懂函数/);
  const read = async call => (await call('library')).subjects.find(row => row.slug === subject);
  assert.equal((await read(first.call)).nodes.length, 0);
  await first.call('/agent', { action: 'send', id, text: '模拟坏稿' });
  assert.equal((await wait(first.call)).proposalId, undefined);
  await first.call('/agent', { action: 'send', id, text: '我零基础' });
  const proposed = await wait(first.call);
  assert.ok(proposed.proposalId, JSON.stringify(proposed.nodes));
  await first.client.close();
  const { call, workspace } = await teaching(t, first.data);
  assert.equal((await wait(call)).proposalId, proposed.proposalId);
  await call('/agent', { action: 'send', id, text: '增加例题' });
  const amended = await wait(call);
  const confirm = (proposalId, status = 200) => call('/agent', { action: 'confirm-outline', id, proposalId }, status);
  await confirm(proposed.proposalId, 409);
  assert.equal((await read(call)).nodes.length, 0);
  await confirm(amended.proposalId);
  await confirm(amended.proposalId, 409);
  const ready = await read(call);
  assert.equal(ready.nodes.length, 2);
  assert.equal(ready.nodes[0].objective, '加练函数');
  assert.match(fs.readFileSync(path.join(workspace, '.learning/subjects', subject, 'MISSION.md'), 'utf8'), /先看例题/);
  await call('/api/marmuse/course/next', { subject, node: ready.nodes[0].id, expectedVersion: ready.settings.version }, 202);
  await eventually(async () => !(await call('courseStatus')).active.length);
  assert.ok((await read(call)).nodes[0].lesson);
});

test('制作中止后重开可沿用已写讲解，出题用量分开累计', async t => {
  const first = await teaching(t);
  const dir = path.join(first.workspace, '.learning/subjects/resume');
  fs.mkdirSync(path.join(dir, 'lessons'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'subject.yaml'), 'slug: resume\nname: 断点\ngoal: 测试\n');
  fs.writeFileSync(path.join(dir, 'curriculum.yaml'), JSON.stringify({ nodes: [
    { id: 'n0', title: '课0', objective: '测试中止', prerequisites: [], status: '未开始', chapter: 1 },
  ], edges: [] }));
  const course = async call => (await call('library')).subjects.find(item => item.slug === 'resume');
  const job = { node: 'n0', subject: 'resume', expectedVersion: (await course(first.call)).settings.version };
  const { sessionId } = await first.call('/api/marmuse/course/next', job, 202);
  await eventually(() => fs.existsSync(path.join(first.data, 'acp/attempted')));
  assert.equal((await first.call('courseStatus')).stages[0].id, sessionId);
  await first.call('/api/marmuse/course/stop', { subject: 'resume', id: sessionId });
  await eventually(async () => !(await first.call('courseStatus')).active.length);
  assert.equal((await course(first.call)).generation.resumable, true);
  await first.client.close();
  const second = await teaching(t, first.data);
  const next = await second.call('/api/marmuse/course/next', { ...job, resumeDraft: true }, 202);
  assert.equal(next.sessionId, sessionId);
  await eventually(async () => !(await second.call('courseStatus')).active.length);
  const published = await course(second.call);
  assert.ok(published.nodes[0].lesson, JSON.stringify(published.generation));
  assert.match(fs.readFileSync(path.join(dir, 'lessons/0001-n0.interactive.json'), 'utf8'), /保留组件/);
  assert.equal(second.trace().filter(row => row.role === 'learning-coach').length, 1);
  const { entries } = await second.call(READER_ROUTES.usage.path + '?detail=resume');
  assert.equal(entries[0].totalTokens, 250);
  assert.equal(entries[0].turns, 2);
  assert.equal(entries[0].models, undefined);
  const costs = await second.call('/agent', { action: 'production', subject: 'resume' });
  assert.deepEqual(costs.map(item => [item.key, item.model, item.tokens]), [[entries[0].id, 'Demo', 125], [entries[0].id, 'Demo', 125]]);
});

test('ACP 在出题前召回讲解作者修正标题，签署后只返修题库，计入同一任务', async t => {
  const { call, workspace, trace } = await teaching(t);
  const dir = path.join(workspace, '.learning/subjects/check');
  fs.mkdirSync(path.join(dir, 'lessons'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'subject.yaml'), 'slug: check\nname: 返修\ngoal: 学会函数\n');
  fs.writeFileSync(path.join(dir, 'curriculum.yaml'), JSON.stringify({ nodes: [
    { id: 'n0', title: '校验示例', objective: '模拟局部返修', prerequisites: [], status: '未开始', chapter: 1 },
  ], edges: [] }));
  const course = async () => (await call('library')).subjects.find(item => item.slug === 'check');
  await call('/api/marmuse/course/next', { subject: 'check', node: 'n0', expectedVersion: (await course()).settings.version }, 202);
  await eventually(async () => !(await call('courseStatus')).active.length);
  const result = await course();
  assert.ok(result.nodes[0].lesson, JSON.stringify(result.generations));
  const turns = trace().filter(row => row.role);
  assert.deepEqual(turns.map(row => row.role), ['learning-coach','learning-coach','practice-evaluator','practice-evaluator']);
  assert.equal(turns[0].sessionId, turns[1].sessionId);
  assert.equal(turns[2].sessionId, turns[3].sessionId);
  assert.match(turns[2].text, /title: 校验示例/);
  assert.equal(result.generations[0].usage.totalTokens, 500);
  assert.equal(result.generations[0].usage.turns, 4);
  assert.deepEqual(result.generations[0].repairs, { body: 1, quiz: 1 });
});

test('同科两课并行制作，发布后各自保留课件和用量', async t => {
  const { call, workspace } = await teaching(t);
  const dir = path.join(workspace, '.learning/subjects/parallel');
  fs.mkdirSync(path.join(dir, 'lessons'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'subject.yaml'), 'slug: parallel\nname: 并行\ngoal: 学会函数\n');
  const nodes = ['n0', 'n1'].map(id => ({
    id, title: '课0', objective: '目标', prerequisites: [], status: '未开始', chapter: 1,
  }));
  fs.writeFileSync(path.join(dir, 'curriculum.yaml'), JSON.stringify({ nodes, edges: [] }));
  const course = async () => (await call('library')).subjects.find(item => item.slug === 'parallel');
  const expectedVersion = (await course()).settings.version;
  const jobs = await Promise.all(nodes.map(({ id }) => call('/api/marmuse/course/next', {
    subject: 'parallel', node: id, expectedVersion,
  }, 202)));
  assert.notEqual(jobs[0].sessionId, jobs[1].sessionId);
  await eventually(async () => !(await call('courseStatus')).active.length);
  const ready = await course();
  for (const node of ready.nodes) {
    assert.ok(node.lesson, JSON.stringify(ready.generations));
    assert.equal(ready.generations.find(job => job.node === node.id).usage.totalTokens, 250);
  }
});

test('ACP 独立派工后由原引擎发布，评估拒签保留暂存', async t => {
  const { call, workspace, trace } = await teaching(t);
  const dir = path.join(workspace, '.learning/subjects/course');
  fs.mkdirSync(path.join(dir, 'lessons'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'subject.yaml'), 'slug: course\nname: 示范\ngoal: 学会函数\n');
  const nodes = ['目标', '模拟拒签', '交互演示'].map((objective, index) => ({
    id: 'n' + index, title: '课0', objective, prerequisites: [], status: '未开始', chapter: 1,
  }));
  fs.writeFileSync(path.join(dir, 'curriculum.yaml'), JSON.stringify({ nodes, edges: [] }));
  const course = async () => (await call('library')).subjects.find(item => item.slug === 'course');
  const generate = async node => {
    const { sessionId } = await call('/api/marmuse/course/next', {
      subject: 'course', node, expectedVersion: (await course()).settings.version,
    }, 202);
    const stages = new Set();
    await eventually(async () => {
      const status = await call('courseStatus');
      for (const stage of status.stages) {
        assert.equal(stage.subject, 'course');
        assert.equal(stage.node, node);
        stages.add(stage.message);
      }
      if (!status.active.length) assert.deepEqual(status.stages, []);
      return !status.active.length;
    });
    if (node === 'n0') assert.match([...stages].join(' '), /讲解 Agent.*出题 Agent/);
    return (await call('/agent', { action: 'read', id: sessionId })).nodes;
  };
  const history = await generate('n0');
  const access = async () => call(READER_ROUTES.interactive.path + '?' + new URLSearchParams({
    subject: 'course', node: 'n0', version: (await course()).nodes[0].revision_version,
  }));
  assert.ok((await access()).allowed);
  assert.ok((await course()).nodes[0].lesson, JSON.stringify([history, (await course()).generations]));
  const usage = (await course()).generations.find(job => job.node === 'n0').usage;
  assert.equal(usage.totalTokens, 250);
  assert.equal(usage.turns, 2);
  const costs = await call('/agent', { action: 'production', subject: 'course' });
  assert.deepEqual(costs.map(item => item.model), ['Demo', 'Demo']);
  const authors = trace();
  assert.deepEqual(authors.map(item => item.role), ['learning-coach', 'practice-evaluator']);
  assert.notEqual(authors[0].sessionId, authors[1].sessionId);
  assert.match(authors[1].text, /"quiz":\{"函数":\[/);
  assert.ok(fs.existsSync(path.join(dir, 'antigravity-lesson-authors.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'lesson-authors.json')));
  assert.match((await generate('n1')).at(-1).message, /评审核对/);
  assert.equal((await course()).nodes[1].lesson, '');

  const base = { subject: 'course', node: 'n0' };
  const view = () => call(READER_ROUTES.revision.path + '?' + new URLSearchParams({ ...base, workspace }));
  const { settings, baseline: expectedVersion } = await view();
  await call('revision', { ...base, settings, expectedVersion, action: 'start', note: '写一个简单函数。', items: [] }, 202);
  await eventually(async () => (await view()).job?.phase !== 'writing');
  const { job, preview } = await view();
  assert.equal(job.phase, 'review', job.message);
  assert.match(preview.after.markdown, /写一个简单函数/);
  assert.equal((await view()).baseline, expectedVersion);
  const publish = { ...base, action: 'publish', id: job.id, expectedVersion, proposal: preview.version };
  await call('revision', publish, 409);
  await call('revision', { ...publish, token: preview.impact.token });
  assert.ok((await access()).allowed);
  assert.notEqual((await view()).baseline, expectedVersion);
  assert.match(fs.readFileSync(path.join(dir, 'lessons/0001-n0.interactive.json'), 'utf8'), /保留组件/);
  const current = await view();
  await call('revision', { ...base, settings: current.settings, expectedVersion: current.baseline,
    action: 'start', mode: 'rewrite', note: '改用纯文字讲解', items: [] }, 202);
  await eventually(async () => (await view()).job?.phase !== 'writing');
  const rewrite = await view();
  assert.equal(rewrite.job.phase, 'review', rewrite.job.message);
  assert.equal(rewrite.preview.interactiveChanged, true);
  const replace = { ...base, action: 'publish', id: rewrite.job.id, expectedVersion: current.baseline,
    proposal: rewrite.preview.version, token: rewrite.preview.impact.token };
  await call('revision', replace, 409);
  await call('revision', { ...replace, reset: true });
  assert.equal(fs.existsSync(path.join(dir, 'lessons/0001-n0.interactive.json')), false);
  const practical = await generate('n2');
  assert.ok((await course()).nodes[2].lesson, JSON.stringify(practical));
  assert.match(fs.readFileSync(path.join(dir, 'lessons/0003-n2.interactive.json'), 'utf8'), /交互课/);
  assert.equal(trace().filter(row => row.text?.includes('不允许使用 fetch')).length, 1);
  const refs = trace().find(row => row.text?.includes('继续原任务，已读材料无需再次索取'));
  assert.match(refs.text, /# 动态图表/);
  assert.doesNotMatch(refs.text, /# 三维空间/);
  assert.ok(!fs.existsSync(path.join(dir, 'lab')));
});

test('总控连续问答，补课方案须确认后方可派工并发布', async t => {
  const { call, workspace, trace } = await teaching(t);
  const subject = 'demo';
  const course = async () => (await call('library')).subjects.find(item => item.slug === subject);
  const submit = async extra => call('/api/marmuse/course/supplement', {
    subject, expectedVersion: (await course()).settings.version, ...extra,
  });
  const { sessionId: id } = await submit({});
  await call('/agent', { id, action: 'send', text: '当前进度' });
  const read = async () => call('/agent', { id, action: 'read' });
  await eventually(async () => !(await read()).running);
  assert.equal((await read()).nodes.at(-1).blocks, '第一段，第二段。', JSON.stringify((await read()).nodes));
  const { application } = await submit({ action: 'apply', request: '补函数', recent: false });
  await eventually(async () => !(await read()).running);
  const status = async () => (await submit({ action: 'status' })).application;
  const proposed = await status();
  assert.equal(proposed.phase, 'planning');
  assert.equal(proposed.plan.title, '补函数');
  assert.ok(!trace().some(row => row.role === 'learning-coach'));
  const coachTurns = trace().filter(row => row.role === 'coach');
  assert.equal(coachTurns.length, 2);
  assert.equal(coachTurns[0].sessionId, coachTurns[1].sessionId);
  await submit({ action: 'confirm', id: application.id, planVersion: proposed.plan.version, note: '' });
  await eventually(async () => (await status())?.phase !== 'writing');
  assert.ok(fs.existsSync(path.join(workspace, '.learning/subjects/demo/supplements', application.id, 'lesson.json')),
    JSON.stringify(await status()));
  assert.match(fs.readFileSync(path.join(workspace, '.learning/subjects/demo/supplements', application.id,
    'lessons', '0001-' + application.id + '.interactive.json'), 'utf8'), /保留组件/);
  assert.equal((await submit({})).sessionId, id);
});

test('重开长会话先取最近 40 条，往前翻页与增量续读不重叠', async t => {
  const first = await teaching(t);
  const { sessionId: id } = await first.call('qa', { subjectSlug: 'demo', nodeId: 'var', node: '变量', subject: '示范' });
  await first.client.close();
  const root = path.join(first.data, 'sessions');
  const file = path.join(root, fs.readdirSync(root)[0], id + '.json');
  const row = JSON.parse(fs.readFileSync(file));
  row.nodes = Array.from({ length: 53 }, (_, turn) => ({ kind: 'assistant', blocks: String(turn), turn }));
  fs.writeFileSync(file, JSON.stringify(row));
  const { call } = await teaching(t, first.data);
  const read = extra => call('/agent', { action: 'read', id, ...extra });
  const latest = await read();
  assert.equal(latest.nodes.length, 40);
  assert.deepEqual(await read({ known: latest.revision, from: 53 }), { unchanged: true, revision: latest.revision });
  const prior = await read({ before: latest.offset });
  assert.equal(prior.offset, 0);
  assert.deepEqual([...prior.nodes, ...latest.nodes].map(n => n.blocks), row.nodes.map(n => n.blocks));
  assert.deepEqual((await read({ from: 53 })).nodes, []);
});

const realCli = process.env.MARMUSE_TEST_AGY_CLI;
if (realCli) test('官方 agy 在临时书库读取本课并跨进程续谈', { timeout: 150_000 }, async t => {
  const first = await teaching(t, '', realCli);
  const { sessionId: id } = await first.call('qa', { subjectSlug: 'demo', nodeId: 'var', node: '变量', subject: '示范' });
  const catalog = await first.call('/agent', { action: 'configure', id });
  assert.ok(catalog.options.find(item => item.id === 'model')?.currentValue);
  const models = catalog.options.find(item => item.id === 'model');
  const alternate = models.options.find(item => item.value !== models.currentValue && item.value.startsWith('gemini-') && !item.value.includes('orchestrator'));
  const selected = alternate ? await first.call('/agent', { action: 'configure', id, change: { id: 'model', value: alternate.value } }) : catalog;
  const thought = selected.options.find(item => item.id === 'thought_level');
  const alternative = thought?.options.find(level => level.value !== thought.currentValue);
  if (alternative) await first.call('/agent', { action: 'configure', id, change: { id: thought.id, value: alternative.value } });
  async function ask({ call }, text) {
    const files = text.includes('本课文末') ? [{ name: '代号.txt', mimeType: 'text/plain', data: Buffer.from('公式的代号是青竹').toString('base64') }] : [];
    await call('/agent', { action: 'send', id, text, files });
    let state;
    do {
      await new Promise(resolve => setTimeout(resolve, 500));
      state = await call('/agent', { action: 'read', id });
    } while (state.running);
    const last = state.nodes.at(-1);
    assert.equal(last.kind, 'assistant', last.message);
    assert.ok(last.usage.totalTokens > 0 && last.usage.outputTokens > 0);
    assert.ok(last.usage.routes[0].model);
    if (alternate) assert.equal(last.usage.routes[0].model, alternate.name);
    assert.ok(state.context.size > 0 && state.context.used > 0);
    if (alternative) assert.equal(state.options.find(option => option.id === thought.id).currentValue, alternative.value);
    assert.equal(state.turns.length, last.turn);
    return last.blocks;
  }
  assert.match(await ask(first, '本课文末的公式是什么？请记住附件里的代号。请只用普通文本给出公式。'), /x\s*(?:\^\s*\{?2|²)/i);
  await first.client.close();
  const second = await teaching(t, first.data, realCli);
  try {
    assert.match(await ask(second, '上一轮我们给公式取了什么代号？只回答代号。'), /青竹/);
  } finally {
    await second.client.close();
  }
});

if (realCli && process.env.MARMUSE_TEST_AGY_OUTLINE === '1') test('官方 agy 从空白课程到首课发布', { timeout: 330_000 }, async t => {
  const { call } = await teaching(t, '', realCli);
  const { sessionId: id, subject } = await call('/api/marmuse/course/create', {
    name: '认识偶数', goal: '用一个例子说明偶数，只上一节课，只需一道选择题。', planningMode: 'quick',
  }, 202);
  const course = async () => (await call('library')).subjects.find(item => item.slug === subject);
  for (let i = 0; i < 3; i++) {
    let state;
    do {
      await new Promise(resolve => setTimeout(resolve, 500));
      state = await call('/agent', { action: 'read', id });
    } while (state.running);
    const last = state.nodes.at(-1);
    assert.equal(last.kind, 'assistant', last.message);
    assert.equal((await course()).nodes.length, 0);
    if (state.proposalId) {
      await call('/agent', { action: 'confirm-outline', id, proposalId: state.proposalId });
      break;
    }
    await call('/agent', { action: 'send', id, text: '小学生，已学除法，以配对为例，按推荐路线，只上一节课，不加扩展。请现在给完整大纲预览。' });
  }
  const ready = await course();
  assert.ok(ready.nodes.length);
  const job = await call('/api/marmuse/course/next', {
    subject, node: ready.nodes[0].id, expectedVersion: ready.settings.version,
  }, 202);
  while ((await call('courseStatus')).active.length) await new Promise(resolve => setTimeout(resolve, 1000));
  const result = await course();
  assert.ok(result.nodes[0].lesson, JSON.stringify([result.generations, (await call('/agent', { action: 'read', id: job.sessionId })).nodes]));
});

if (realCli && process.env.MARMUSE_TEST_AGY_AUTHOR === '1') test('官方 agy 分工生成示范单课并验收', { timeout: 300_000 }, async t => {
  const { workspace, call } = await teaching(t, '', realCli);
  const dir = path.join(workspace, '.learning/subjects/course');
  fs.mkdirSync(path.join(dir, 'lessons'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'subject.yaml'), 'slug: course\nname: 数学入门\ngoal: 认识偶数\n');
  const node = { id: 'even', title: '认识偶数', objective: '用一个例子解释偶数，正文限 200 字，仅设一道客观题。',
    kind: '概念', prerequisites: [], status: '未开始', chapter: 1 };
  fs.writeFileSync(path.join(dir, 'curriculum.yaml'), JSON.stringify({ nodes: [node], edges: [] }));
  const course = async () => (await call('library')).subjects.find(item => item.slug === 'course');
  const { sessionId: id } = await call('/api/marmuse/course/next', {
    subject: 'course', node: node.id, expectedVersion: (await course()).settings.version,
  }, 202);
  while ((await call('courseStatus')).active.length) await new Promise(resolve => setTimeout(resolve, 1000));
  const result = await course();
  if (!result.nodes[0].lesson) {
    const quiz = fs.readdirSync(dir, { recursive: true }).find(file => file.endsWith('.quiz.json'));
    const keys = quiz && Object.keys(JSON.parse(fs.readFileSync(path.join(dir, quiz))));
    assert.fail(JSON.stringify([(await call('/agent', { action: 'read', id })).nodes, result.generations, keys]));
  }
});
