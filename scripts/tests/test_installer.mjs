import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { installPayload } from '../../lib/workspace/install.mjs';
import { verifyNotices, requiredNotices } from '../../lib/workspace/notices.mjs';
import { removeTree } from './fixtures/fs-rm.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-native-'));
  t.after(() => removeTree(dir));
  return { native: true, profile: 'web', dshHome: path.join(dir,'dsh'), workspaceArg: path.join(dir,'学习'), dir };
}

test('不再提供独立安装命令或默认写入路径', t => {
  const f = fixture(t);
  for (const args of [['install'], ['install','--mode','standalone'], ['install','--mode','native']]) {
    const run = spawnSync(process.execPath, [path.join(root,'bin/marmuse.mjs'), ...args],
      { env: { ...process.env, DSH_HOME: f.dshHome }, encoding:'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stdout, /本地插件入口/);
  }
  for (const options of [{native:false},{native:undefined},{mode:'standalone'}]) {
    assert.throws(() => installPayload({...f,...options}), /原生插件/);
  }
  assert.deepEqual(fs.readdirSync(f.dir), []);
});

test('原生重载保留课程、其他档位及手动配置，不生成 engine 和 profile 补丁', t => {
  const f = fixture(t);
  const {configFile, workspace} = installPayload(f);
  const rootBefore = fs.readFileSync(path.join(root,'preset/learning/agent.cordis.yml'));
  const note = path.join(workspace,'keep.txt');
  fs.writeFileSync(note,'我的笔记');
  fs.writeFileSync(configFile, JSON.stringify({workspace,custom:123,installModes:{other:'legacy'}}));
  const result = installPayload({...f,workspaceArg:undefined});
  assert.equal(result.workspace,workspace);
  assert.equal(fs.readFileSync(note,'utf8'),'我的笔记');
  assert.equal(result.registration.qaConfig.id,'marmuse-qa');
  assert.equal(result.registration.config.id,'marmuse-learning');
  assert.equal(fs.existsSync(path.join(f.dshHome,'marmuse','engine')),false);
  assert.equal(fs.existsSync(path.join(f.dshHome,'profiles')),false);
  const config = JSON.parse(fs.readFileSync(configFile,'utf8').replace(/^#[^\n]*\n/, ''));
  assert.deepEqual(config.installModes,{other:'legacy',web:'native'});
  assert.equal(config.custom,123);
  assert.deepEqual(fs.readFileSync(path.join(root,'preset/learning/agent.cordis.yml')),rootBefore);
});

test('许可缺失或被截断时在写入书库之前停止，换行差异不影响校验', t => {
  const f = fixture(t);
  const packageRoot = path.join(f.dir,'bundle');
  for (const file of requiredNotices) {
    const out = path.join(packageRoot,file);
    fs.mkdirSync(path.dirname(out),{recursive:true});
    fs.copyFileSync(path.join(root,file),out);
  }
  verifyNotices(packageRoot);
  for (const file of requiredNotices) {
    const out = path.join(packageRoot,file);
    const original = fs.readFileSync(out,'utf8');
    fs.renameSync(out,out+'.bak');
    assert.throws(()=>installPayload({...f,packageRoot}), /缺少许可/);
    fs.writeFileSync(out,original.slice(0,50));
    assert.throws(()=>installPayload({...f,packageRoot}), /许可文件内容/);
    fs.writeFileSync(out,original.replace(/\r?\n/g,'\r\n'));
  }
  verifyNotices(packageRoot);
  assert.equal(fs.existsSync(f.dshHome),false);
  assert.equal(fs.existsSync(f.workspaceArg),false);
});
