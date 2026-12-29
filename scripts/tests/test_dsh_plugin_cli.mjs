import { removeTree } from './fixtures/fs-rm.mjs';
// Opt-in real CLI regression: MARMUSE_DSH_PACKAGE=/path/to/@deepseek-ai/dsh
// node --test scripts/tests/test_dsh_plugin_cli.mjs (requires pnpm).
// The temporary registry serves only the two locally packed test versions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { packEntry } from '../release/release.mjs';
import { extractTarGz } from './fixtures/tarball.mjs';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runtime = process.env.MARMUSE_DSH_PACKAGE;
const packageName = 'marmuse-local';
const redact = value => String(value).replace(/https?:\/\/[^\s<>"')]+/g, '[url]');

function onPath(name) {
  const suffixes = process.platform === 'win32' ? ['.cmd', '.exe', ''] : [''];
  for (const directory of (process.env.PATH || process.env.Path || '').split(path.delimiter)) {
    for (const suffix of suffixes) {
      const file = path.join(directory, name + suffix);
      if (fs.existsSync(file)) return fs.realpathSync(file);
    }
  }
  throw new Error(`${name} is required for CLI integration tests`);
}

function run(command, args, env, cwd, timeout = 45000) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let stdout = '';
    const record = data => { output = (output + data.toString()).slice(-65536); };
    child.stdout.on('data', data => { stdout += data.toString(); record(data); });
    child.stderr.on('data', record);
    child.on('error', reject);
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal, output, stdout });
    });
  });
}

async function fixture(t) {
  const activeRuntime = runtime;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-cli-'));
  t.after(() => removeTree(directory));
  const home = path.join(directory, 'home');
  const dshHome = path.join(home, '.dsh');
  const workspace = path.join(home, 'Marmuse');
  fs.mkdirSync(workspace, { recursive: true });
  const env = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'ComSpec', 'PATHEXT', 'TMP', 'TEMP', 'TMPDIR', 'LANG', 'LC_ALL']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  Object.assign(env, { HOME: home, USERPROFILE: home, DSH_HOME: dshHome, MARMUSE_WORKSPACE: workspace,
    XDG_CONFIG_HOME: path.join(home, '.config'), XDG_CACHE_HOME: path.join(home, '.cache'),
    XDG_DATA_HOME: path.join(home, '.local/share'), PNPM_HOME: path.join(home, 'pnpm'),
    npm_config_cache: path.join(directory, 'npm-cache'), npm_config_store_dir: path.join(directory, 'pnpm-store'),
    npm_config_userconfig: path.join(directory, 'empty.npmrc'), npm_config_update_notifier: 'false',
    NODE_COMPILE_CACHE: path.join(directory, 'node-cache'), DSH_TELEMETRY_DISABLED: '1', CI: 'true' });
  Object.assign(env, { PNPM_CONFIG_STORE_DIR: env.npm_config_store_dir,
    PNPM_CONFIG_CACHE_DIR: env.npm_config_cache, PNPM_CONFIG_USERCONFIG: env.npm_config_userconfig });
  fs.writeFileSync(env.npm_config_userconfig, '');
  const npmCommand = process.env.npm_execpath || onPath('npm');
  const npmCli = /\.(?:cmd|bat)$/i.test(npmCommand)
    ? path.join(path.dirname(npmCommand), 'node_modules/npm/bin/npm-cli.js') : npmCommand;
  // pnpm 12 no longer reads npm_config_registry; an explicit flag keeps both
  // generations of DSH/pnpm on this fixture's local registry. The remove
  // command needs no package lookup and pnpm 11 rejects --registry there.
  const cli = (args, overrides = {}) => run(process.execPath,
    [path.join(activeRuntime, 'lib/bin.js'), ...args,
      ...(args[0] === 'plugin' && !args.includes('remove') ? [`--registry=${registryUrl}`] : [])], { ...env, ...overrides }, home);
  const passed = result => { assert.equal(result.status, 0, redact(result.output)); return result; };
  const packs = path.join(directory, 'packs');
  fs.mkdirSync(packs);
  let packed = passed(await run(process.execPath, [npmCli, 'pack', '--ignore-scripts', '--json', '--pack-destination', packs], env, project));
  const original = path.join(packs, packEntry(packed.stdout).filename);
  const unpacked = path.join(directory, 'unpacked');
  extractTarGz(original, unpacked);
  const packageDirectory = path.join(unpacked, 'package');
  const manifestPath = path.join(packageDirectory, 'package.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const versions = {};
  const tarballs = new Map();
  for (const revision of [1, 2]) {
    const version = `0.1.3-cli-test.${revision}`;
    manifest.version = version;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    packed = passed(await run(process.execPath, [npmCli, 'pack', '--ignore-scripts', '--json', '--pack-destination', packs], env, packageDirectory));
    const filename = packEntry(packed.stdout).filename;
    const content = fs.readFileSync(path.join(packs, filename));
    tarballs.set(`/${filename}`, content);
    versions[version] = { ...manifest, dist: { tarball: `/${filename}`,
      shasum: createHash('sha1').update(content).digest('hex'),
      integrity: `sha512-${createHash('sha512').update(content).digest('base64')}` } };
  }
  let latest = '0.1.3-cli-test.1';
  let registryUrl;
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, registryUrl);
    if (decodeURIComponent(url.pathname) === `/${packageName}`) {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ name: packageName, 'dist-tags': { latest }, versions:
        Object.fromEntries(Object.entries(versions).map(([version, metadata]) => [version,
          { ...metadata, dist: { ...metadata.dist, tarball: registryUrl + metadata.dist.tarball } }])) }));
    } else if (tarballs.has(url.pathname)) {
      response.setHeader('content-type', 'application/octet-stream');
      response.end(tarballs.get(url.pathname));
    } else {
      response.statusCode = 404;
      response.end('Only the local Marmuse test package is available.');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  registryUrl = `http://127.0.0.1:${server.address().port}`;
  env.npm_config_registry = registryUrl;
  const data = path.join(workspace, 'keep.txt');
  fs.writeFileSync(data, 'existing learning data');
  const nativeVersion = () => {
    const config = JSON.parse(fs.readFileSync(managedFiles[0], 'utf8').replace(/^#[^\r\n]*\r?\n/, ''));
    assert.equal(config.installModes.web, 'native');
    assert.notEqual(path.resolve(config.root), path.join(dshHome, 'marmuse/engine'));
    const manifest = JSON.parse(fs.readFileSync(path.join(config.root, 'package.json'), 'utf8'));
    assert.equal(manifest.name, packageName);
    return manifest.version;
  };

  const probe = path.join(directory, 'probe.mjs');
  fs.writeFileSync(probe, `import assert from 'node:assert/strict';
import{createRequire}from'node:module';
import{pathToFileURL}from'node:url';
const runtimeRequire=createRequire(process.env.MARMUSE_CLI_RUNTIME+'/package.json');
const load=name=>import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/'+name)).href);
const registry=await load('dsh-agent-preset-registry');
export const inject=['agentPresets','appReady','webServer','appExit'];
export function apply(ctx){
  ctx.effect(()=>ctx.appReady.onReady(()=>{void(async()=>{
    let result;
    try{
      const expected=Number(process.env.MARMUSE_CLI_EXPECT_LEARNING);
      assert.ok(ctx.webServer.port>0);
      const roster=await ctx.agentPresets.list();
      assert.equal(roster.filter(row=>row.id==='marmuse-learning').length,0);
      assert.ok(!roster.some(row=>row.id==='marmuse-qa'));
      if(expected) assert.equal((await ctx.agentPresets.resolve('marmuse-qa')).broken,undefined);
      const standard=await ctx.agentPresets.resolve('standard');
      assert.equal(standard.broken,undefined);
      if(expected){
        const preset=await ctx.agentPresets.resolve('marmuse-learning');
        assert.equal(preset.broken,undefined);
        if (typeof registry.livePresetMounts === 'function') {
          const learning=registry.livePresetMounts().filter(row=>row.presetId==='marmuse-learning');
          assert.equal(learning.length,1);
          assert.deepEqual(await registry.auditRows(learning[0].tree),{failed:[],pending:[]});
          const workflow=[...learning[0].tree.entries()].find(row=>row.options.name==='@deepseek-ai/dsh-workflow-ptc');
          let supported=true;
          try {runtimeRequire.resolve('@deepseek-ai/dsh-workflow-ptc');} catch {supported=false;}
          assert.equal(workflow?.fiber?.state===2,supported);
        } else {
          const inventory=await ctx.agentPresets.compositionInventory();
          const learning=inventory.filter(row=>row.id==='marmuse-learning');
          assert.equal(learning.length,1);
          assert.equal(learning[0].rows.find(row=>row.moduleName==='marmuse-local/learning-preset')?.fiberState,2);
        }
      }
      result={ok:true,learning:expected,web:true};
    }catch(error){result={ok:false,error:error.message};}
    console.log('MARMUSE_CLI_PROBE '+JSON.stringify(result));
    ctx.appExit(result.ok?0:1);
  })();}));
}
`);
  const overlay = path.join(directory, 'probe.patch.yml');
  fs.writeFileSync(overlay, JSON.stringify([{ insert: [{ id: 'marmuse-cli-test-probe', name: probe }] }]));
  async function web(expected) {
    const result = passed(await cli(['web', '--patch', overlay, '--host', '127.0.0.1', '--port', '0', '--no-open'],
      { MARMUSE_CLI_EXPECT_LEARNING: String(expected), MARMUSE_CLI_RUNTIME: activeRuntime }));
    const line = result.output.split(/\r?\n/).find(value => value.startsWith('MARMUSE_CLI_PROBE '));
    assert.ok(line, redact(result.output));
    assert.equal(JSON.parse(line.slice('MARMUSE_CLI_PROBE '.length)).ok, true, line);
    assert.equal(fs.readFileSync(data, 'utf8'), 'existing learning data');
    return result;
  }
  const managedFiles = [path.join(dshHome, 'marmuse-config.yaml')];
  return { cli, web, passed, nativeVersion,
    engineDirectory: path.join(dshHome, 'marmuse/engine'),
    updateRegistry: () => { latest = '0.1.3-cli-test.2'; } };

}

if (!runtime) {
  test('DSH plugin CLI (set MARMUSE_DSH_PACKAGE to enable)', { skip: true }, () => {});
} else {
  test('real DSH add / update @latest / remove keeps Web usable and preserves learning data', { timeout: 180000 }, async t => {
    const f = await fixture(t);
    f.passed(await f.cli(['plugin', '--profile', 'web', 'add', packageName]));
    await f.web(1);
    assert.equal(f.nativeVersion(), '0.1.3-cli-test.1');
    assert.equal(fs.existsSync(f.engineDirectory), false);
    f.updateRegistry();
    f.passed(await f.cli(['plugin', '--profile', 'web', 'update', `${packageName}@latest`]));
    await f.web(1);
    assert.equal(f.nativeVersion(), '0.1.3-cli-test.2');
    assert.equal(fs.existsSync(f.engineDirectory), false);
    f.passed(await f.cli(['plugin', '--profile', 'web', 'remove', packageName]));
    await f.web(0);
  });
}
