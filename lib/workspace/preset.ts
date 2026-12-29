// 原生插件只读核对 DSH 配置，返回供宿主注册的预设，不写入 profile。
import { isPlainObject } from '../core/schema.ts';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../core/yaml.ts';
const BEGIN = '# BEGIN MARMUSE LEARNING PRESET';
const END = '# END MARMUSE LEARNING PRESET';
const PLUGIN = '@deepseek-ai/dsh-agent-preset';
const BUNDLE_ENTRY_ID = 'marmuse';
const BUNDLE = 'marmuse-local';
export function presetEntryId(presetId: string): string {
  return (presetId.startsWith('marmuse-') ? presetId : 'marmuse-' + presetId) + '-preset';
}
export interface PresetSource {
  id: string;
  dir: string;
}
function read(file: string): string {
  if (!fs.existsSync(file)) return '';
  return fs.readFileSync(file, 'utf8');
}

/** 去掉托管块。标记不完整或重复时报错——那种文件不能猜着改。 */
function withoutManaged(text: string): string {
  if (!text.includes(BEGIN) && !text.includes(END)) return text;
  const pattern = new RegExp(`^${BEGIN}\\r?\\n[\\s\\S]*?^${END}(?:\\r?\\n|$)`, 'gm');
  const matches = text.match(pattern) ?? [];
  const stripped = text.replace(pattern, '');
  if (matches.length !== 1 || /^# BEGIN /m.test(matches[0].slice(BEGIN.length)) || stripped.includes(BEGIN) || stripped.includes(END)) {
    throw new Error('Marmuse 注册标记不完整或重复，请先检查 cordis.patch.yml');
  }
  return stripped;
}

const PATCH_PARSE_OPTIONS = {
  tags: 'scalar', blockScalars: true, documentMarkers: true, plainScalarContinuation: true,
  quotedScalarContinuation: true, flowCollectionContinuation: true,
} as const;

// 宿主补丁仅读取。空文档或注释允许通过，显式 null 或非列表仍报错。
function parsePatch(text: string, file: string) {
  const data = parseYaml(text, { file, ...PATCH_PARSE_OPTIONS });
  if (data === null && text.split(/\r?\n/).every(line => /^(?:---|\.\.\.)?\s*(?:#.*)?$/.test(line))) return [];
  if (!Array.isArray(data)) throw new Error(file + ' 顶层必须是 YAML 列表');
  validateRows(data, file);
  return data;
}

function validateRows(entries: unknown, file: string): void {
  if (!Array.isArray(entries)) throw new Error(`${file} 的配置行必须是 YAML 列表`);
  for (const row of entries) {
    if (!isPlainObject(row)) throw new Error(`${file} 的配置行必须是 YAML 对象`);
    if ('insert' in row) validateRows(row.insert, file);
    if (row.group === true && Array.isArray(row.config)) validateRows(row.config, file);
  }
}

/** 展开所有配置行：一条行的 insert 与 group 的 config 也算（插件自己的配置不是补丁行）。 */
function* rows(data: unknown): Generator<Record<string, unknown>> {
  if (!Array.isArray(data)) return;
  for (const row of data) {
    if (!isPlainObject(row)) continue;
    yield row;
    if (Array.isArray(row.insert)) yield* rows(row.insert);
    if (row.group === true && Array.isArray(row.config)) yield* rows(row.config);
  }
}

function nameOf(row: Record<string, unknown>): unknown {
  return 'name' in row ? row.name : null;
}

/** 手动声明的 Marmuse 预设（我们的任意一条预设 id）：它比我们更权威，见到就停手。 */
function declaredPresetRows(data: unknown, ids: readonly string[]): Array<{ id: string; row: Record<string, unknown> }> {
  const found: Array<{ id: string; row: Record<string, unknown> }> = [];
  for (const row of rows(data)) {
    const name = nameOf(row);
    if (!(name === null || name === '' || name === PLUGIN)) continue;
    if (!isPlainObject(row.config)) continue;
    const id = row.config.id;
    if (typeof id === 'string' && ids.includes(id)) found.push({ id, row });
  }
  return found;
}

/* ── 与用户已有配置的冲突检查 ──────────────────────────────────────────── */

function checkNativeOverrides(data: unknown, file: string, options: {
  entryIds: ReadonlySet<string>;
}): void {
  for (const row of rows(data)) {
    let introduced: unknown[] = Array.isArray(row.insert) ? [...row.insert] : [];
    if (row.group === true && Array.isArray(row.config)) introduced = [...introduced, ...row.config];
    if ([...rows(introduced)].some(item => nameOf(item) === BUNDLE || item.id === BUNDLE_ENTRY_ID)) {
      throw new Error(`${file} 有手动插入的 Marmuse 入口；请先处理该声明，未修改配置`);
    }
    if (typeof row.id === 'string' && options.entryIds.has(row.id)) {
      throw new Error(`${file} 的 ${row.id} 已被手动配置使用；未修改配置`);
    }
    if (row.id !== BUNDLE_ENTRY_ID) continue;
    const name = nameOf(row);
    if (!(name === null || name === '' || name === BUNDLE)) {
      throw new Error(`${file} 的 marmuse id 已被其他插件使用；未修改配置`);
    }
    if (row.group) throw new Error(`${file} 的 marmuse 入口被设为 group，无法安全切换；未修改配置`);
    const disabled = 'disabled' in row ? row.disabled : false;
    if (disabled !== false) {
      throw new Error(`${file} 有手动停用 Marmuse 的配置；请先处理该配置，未修改配置`);
    }
  }
}
function validateManifest(profileDir: string): void {
  const manifest = path.join(profileDir, 'package.json');
  if (!fs.existsSync(manifest)) return;
  let data: unknown;
  try {
    data = JSON.parse(read(manifest));
  } catch (error) {
    throw new Error(`无法解析 ${manifest}，未修改配置：${error instanceof Error ? error.message : String(error)}`);
  }
  // `dsh` 与 `profile` 缺失按空对象算（配置文件里没这一段很正常）；**存在但不是对象**要报错：
  // 那时我们看不懂这份清单，猜着往下走会误判「没选中 bundle」。
  let node = data;
  for (const key of ['dsh', 'profile']) {
    if (!isPlainObject(node)) throw new Error(`无法解析 ${manifest}，未修改配置`);
    node = key in node ? node[key] : {};
  }
  if (!isPlainObject(node)) throw new Error(`无法解析 ${manifest}，未修改配置`);
  const bundles = 'bundles' in node ? node.bundles : [];
  if (!Array.isArray(bundles) || bundles.some(item => typeof item !== 'string')) {
    throw new Error(`${manifest} 的 dsh.profile.bundles 必须是包名列表；未修改配置`);
  }
}

export function installPreset(options: {
  dshHome: string; profile?: string; presetDir: string; extraPresets?: PresetSource[]; skillsPath?: string;
}) {
  if ('mode' in options || 'patchOutput' in options || 'bundle' in options && !options.bundle)
    throw new Error('仅支持 DSH 原生插件加载');
  const home = path.resolve(options.dshHome);
  let profile = options.profile ?? 'web';
  // 桌面端启动器把自己的保留档位写成小写；跟着它走，写出来的目录才和它启动的那个一致。
  if (profile.toLowerCase() === 'desktop') profile = 'desktop';
  if (!profile || /[/\\\0]/.test(profile) || ['.', '..', 'node_modules'].includes(profile)) {
    throw new Error('--profile 必须是单个配置名称，不能包含路径分隔符，也不能使用 node_modules');
  }

  // 主预设和附加预设按学习、答疑的顺序返回。
  const presets: PresetSource[] = [
    { id: 'marmuse-learning', dir: options.presetDir },
    ...(options.extraPresets ?? []),
  ];
  for (const preset of presets) {
    if (typeof preset.id !== 'string' || preset.id.trim() === '') {
      throw new Error('预设 id 不能为空；未修改配置');
    }
  }
  if (new Set(presets.map(preset => preset.id)).size !== presets.length) {
    throw new Error('预设 id 不能重复；未修改配置');
  }
  const presetIds = presets.map(preset => preset.id);
  const entryIds = new Set(presets.map(preset => presetEntryId(preset.id)));

  const patch = path.join(home, 'profiles', profile, 'cordis.patch.yml');

  validateManifest(path.dirname(patch));
  const original = read(patch);
  if (withoutManaged(original) !== original) {
    throw new Error(patch + ' 含旧版托管块。请按安装说明备份并移除栖白的旧版托管块，再重启 DSH。');
  }
  for (const location of [patch, path.join(home, 'cordis.patch.yml')]) {
    const data = parsePatch(read(location), location);
    const [conflict] = declaredPresetRows(data, presetIds);
    if (conflict) throw new Error(location + ' 已声明 ' + conflict.id + ' 预设，请先处理该声明；未修改配置');
    checkNativeOverrides(data, location, { entryIds });
  }
  const configs = [];
  const [mainPreset] = presets;
  for (const preset of presets) {
    const metadataFile = path.join(preset.dir, 'preset.yml');
    const metadata = parseYaml(read(metadataFile), { file: metadataFile });
    if (metadata !== null && !isPlainObject(metadata)) {
      throw new Error(`${preset.id} 预设元数据必须是对象；未修改配置`);
    }
    const source = (metadata ?? {}) as Record<string, unknown>;
    const config: Record<string, unknown> = Object.fromEntries(['name', 'description', 'order']
      .filter(key => key in source).map(key => [key, source[key]]));
    const file = path.join(preset.dir, 'agent.cordis.yml');
    if (fs.lstatSync(file).isSymbolicLink()) throw new Error('预设文件是符号链接；未修改配置');
    let text = fs.readFileSync(file, 'utf8');
    if (options.skillsPath) {
      if (!text.includes('__MARMUSE_SKILLS__')) throw new Error(preset.id + ' 缺少 __MARMUSE_SKILLS__ 占位符');
      const skills = options.skillsPath.split(path.sep).join('/').replaceAll("'", "''");
      text = text.replaceAll('__MARMUSE_SKILLS__', () => skills);
    }
    const plugins = parseYaml(text, {
      file, tags: 'expression', blockScalars: true, plainScalarContinuation: true,
      quotedScalarContinuation: true,
    });
    if (!Array.isArray(plugins)) throw new Error(`${preset.id} 预设必须是插件列表；未修改配置`);
    if (preset.id === mainPreset.id) {
      plugins.push({ id: 'marmuse-tools', name: `${BUNDLE}/learning-preset` });
    }
    config.id = preset.id;
    config.plugins = plugins;
    configs.push(config);
  }
  return { mode: 'bundle', patchChanged: false, config: configs[0],
    ...(configs[1] ? { qaConfig: configs[1] } : {}) };
}
