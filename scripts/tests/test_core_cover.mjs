import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  COVER_TEMPLATES,
  COVER_PALETTES,
  COVER_MOTIF_FILE,
  COVER_PREF_FILE,
  detectCoverImageFormat,
  parseCoverMotifSvg,
  normalizeCover,
} from '../../lib/core/cover.ts';
import { buildSubject } from '../../lib/workspace/library-subject.ts';
import { handleCourseCoverRequest } from '../../lib/routes/cover.ts';
import { handleStorageRequest } from '../../lib/routes/storage.ts';
import { handleCoursePackageRequest } from '../../lib/routes/course-package.ts';
import { domainsOfPath } from '../../lib/watch/domains.ts';

const subjectSchema = JSON.parse(
  fs.readFileSync(new URL('../../schemas/subject.schema.json', import.meta.url), 'utf8'),
);

test('封面模板与色板枚举与 subject.schema.json 逐字对齐', () => {
  assert.equal(COVER_TEMPLATES.length, 12);
  assert.equal(COVER_PALETTES.length, 9);
  assert.deepEqual([...COVER_TEMPLATES], subjectSchema.properties.cover.properties.template.enum);
  assert.deepEqual([...COVER_PALETTES], subjectSchema.properties.cover.properties.palette.enum);
});

test('parseCoverMotifSvg：合法单色线稿解析为安全 AST 且颜色归一化为 currentColor/none', () => {
  const svg = `
    <svg viewBox="0 0 120 64" fill="none" stroke="#ff0000" stroke-width="1.2">
      <g>
        <circle cx="60" cy="32" r="18" fill="#123456" fill-opacity="0.2" />
        <path d="M10 32 L110 32" stroke="blue" stroke-dasharray="2 3" />
      </g>
    </svg>
  `;
  const parsed = parseCoverMotifSvg(svg);
  assert.ok(parsed);
  assert.equal(parsed.viewBox, '0 0 120 64');
  assert.equal(parsed.elements.length, 2);
  assert.equal(parsed.elements[0].tag, 'circle');
  assert.equal(parsed.elements[0].attrs.fill, 'currentColor');
  assert.equal(parsed.elements[0].attrs['fill-opacity'], '0.2');
  assert.equal(parsed.elements[1].tag, 'path');
  assert.equal(parsed.elements[1].attrs.stroke, 'currentColor');
  assert.equal(parsed.elements[1].attrs['stroke-dasharray'], '2 3');
});

test('parseCoverMotifSvg：拒绝脚本、文字、事件属性、外链、超长或过多图元', () => {
  const badSamples = [
    '<svg viewBox="0 0 120 64"><script>alert(1)</script><circle cx="10" cy="10" r="5"/></svg>',
    '<svg viewBox="0 0 120 64"><text x="10" y="20">hi</text></svg>',
    '<svg viewBox="0 0 120 64"><circle cx="10" cy="10" r="5" onclick="alert(1)"/></svg>',
    '<svg viewBox="0 0 120 64"><image href="https://example.com/a.png"/></svg>',
    '<svg viewBox="0 0 120 64"><path d="M0 0 L10 10" fill="url(#grad)"/></svg>',
    '<svg viewBox="0 0 0 0"><circle cx="10" cy="10" r="5"/></svg>',
    '<svg viewBox="0 0 120 64">' + '<circle cx="10" cy="10" r="2"/>'.repeat(30) + '</svg>',
    '<svg viewBox="0 0 120 64"><path d="M0 0' + ' L1 1'.repeat(1200) + '"/></svg>',
  ];
  for (const sample of badSamples) {
    assert.equal(parseCoverMotifSvg(sample), null, `应拒绝非法 SVG：${sample.slice(0, 60)}`);
  }
});

test('normalizeCover：无效枚举与损坏徽记静默丢弃，绝不抛错', () => {
  assert.equal(normalizeCover(null, null), null);
  assert.equal(normalizeCover({ template: 'unknown', palette: 'neon' }, '<script/>'), null);
  const partial = normalizeCover({ template: 'oxford', palette: 'bad' }, '<svg viewBox="0 0 120 64"><line x1="0" y1="0" x2="120" y2="64"/></svg>');
  assert.equal(partial?.template, 'oxford');
  assert.equal(partial?.palette, undefined);
  assert.equal(partial?.motif?.elements.length, 1);
});

test('buildSubject 读取 cover 与 cover-motif.svg，缺省或坏徽记静默降级不坏科目', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-cover-'));
  try {
    const ws = path.join(tmp, 'ws');
    const dir = path.join(ws, '.learning', 'subjects', 'quantum');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'subject.yaml'), [
      'name: 量子力学导论',
      'slug: quantum',
      'goal: 理解波函数与算符代数',
      'created_at: "2026-12-24"',
      'status: 进行中',
      'cover:',
      '  template: blueprint',
      '  palette: navy',
      '',
    ].join('\n'));
    fs.writeFileSync(path.join(dir, 'curriculum.yaml'), [
      'nodes:',
      '  - id: wave',
      '    title: 波函数',
      '    kind: 概念',
      '    objective: 理解概率幅',
      '    status: 未开始',
      '',
    ].join('\n'));
    fs.writeFileSync(path.join(dir, 'progress.yaml'), 'nodes: {}\n');
    fs.writeFileSync(
      path.join(dir, COVER_MOTIF_FILE),
      '<svg viewBox="0 0 120 64" fill="none" stroke="currentColor"><path d="M4 32 Q30 6 60 32 T116 32"/></svg>\n',
    );

    const payload = buildSubject(dir, 'quantum', ws);
    assert.equal(payload.cover?.template, 'blueprint');
    assert.equal(payload.cover?.palette, 'navy');
    assert.equal(payload.cover?.motif?.elements.length, 1);

    // 坏徽记静默降级，不拖垮科目
    fs.writeFileSync(path.join(dir, COVER_MOTIF_FILE), '<svg><script>bad()</script></svg>');
    const degraded = buildSubject(dir, 'quantum', ws);
    assert.equal(degraded.cover?.template, 'blueprint');
    assert.equal(degraded.cover?.motif, undefined);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('watch 域映射：cover-motif.svg 与 cover-preference.json 归属 subject 域', () => {
  assert.deepEqual(domainsOfPath('.learning/subjects/quantum/cover-motif.svg'), ['subject']);
  assert.deepEqual(domainsOfPath('.learning/subjects/quantum/cover-preference.json'), ['subject']);
});

test('detectCoverImageFormat：按真实魔数识别 PNG/JPEG/WebP，严拒伪装 SVG 与坏文件', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x20, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  const fakeSvgAsPng = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const gif = new TextEncoder().encode('GIF89a00000000');

  assert.deepEqual(detectCoverImageFormat(png), { ext: 'png', mime: 'image/png' });
  assert.deepEqual(detectCoverImageFormat(jpg), { ext: 'jpg', mime: 'image/jpeg' });
  assert.deepEqual(detectCoverImageFormat(webp), { ext: 'webp', mime: 'image/webp' });
  assert.equal(detectCoverImageFormat(fakeSvgAsPng), null);
  assert.equal(detectCoverImageFormat(gif), null);
  assert.equal(detectCoverImageFormat(new Uint8Array([1, 2, 3])), null);
});

test('自定义封面路由：组合模式、图片上传防注入、不修改 subject.yaml、防存储误删且随课程包导出导入', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-cover-route-'));
  try {
    const ws = path.join(tmp, 'ws');
    const dir = path.join(ws, '.learning', 'subjects', 'optics');
    fs.mkdirSync(path.join(dir, 'lessons'), { recursive: true });
    const origYaml = [
      'name: "光学：波动与成像"',
      'slug: "optics"',
      'goal: "掌握干涉与衍射"',
      'created_at: "2026-12-25"',
      'status: "进行中"',
      'cover:',
      '  template: "oxford"',
      '  palette: "navy"',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(dir, 'subject.yaml'), origYaml, 'utf8');
    fs.writeFileSync(path.join(dir, 'curriculum.yaml'), 'nodes:\n  - id: n1\n    title: "干涉"\n    kind: "概念"\n    objective: "双缝干涉"\n    status: "未开始"\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'progress.yaml'), 'nodes: {}\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'lessons', '0001-n1.md'), '# 干涉\n', 'utf8');
    fs.writeFileSync(path.join(dir, COVER_MOTIF_FILE), '<svg viewBox="0 0 120 64"><circle cx="60" cy="32" r="18"/></svg>\n', 'utf8');

    // 1. 组合模式切换模板与配色 + 隐藏徽记（不碰 subject.yaml）
    const presetRes = await handleCourseCoverRequest(new Request('http://127.0.0.1/api/marmuse/course/cover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspace: ws, subject: 'optics', action: 'preset', template: 'bauhaus', palette: 'terracotta', motifMode: 'none' }),
    }), ws);
    assert.equal(presetRes.status, 200);
    assert.equal(fs.readFileSync(path.join(dir, 'subject.yaml'), 'utf8'), origYaml, '自定义封面绝不得改写 subject.yaml');
    const afterPreset = buildSubject(dir, 'optics', ws);
    assert.equal(afterPreset.cover?.mode, 'preset');
    assert.equal(afterPreset.cover?.template, 'bauhaus');
    assert.equal(afterPreset.cover?.palette, 'terracotta');
    assert.equal(afterPreset.cover?.motifMode, 'none');
    assert.equal(afterPreset.cover?.custom, true);

    // 2. 拒绝把 SVG 伪装成 .png 上传
    const spoofForm = new FormData();
    spoofForm.append('workspace', ws);
    spoofForm.append('subject', 'optics');
    spoofForm.append('file', new Blob(['<svg><script>alert(1)</script></svg>'], { type: 'image/png' }), 'evil.png');
    const spoofRes = await handleCourseCoverRequest(new Request('http://127.0.0.1/api/marmuse/course/cover', {
      method: 'POST',
      body: spoofForm,
    }), ws);
    assert.equal(spoofRes.status, 400);

    // 3. 上传真实 WebP 封面图
    const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
    const imgForm = new FormData();
    imgForm.append('workspace', ws);
    imgForm.append('subject', 'optics');
    imgForm.append('file', new Blob([webpBytes], { type: 'image/webp' }), 'cover-custom.webp');
    const imgRes = await handleCourseCoverRequest(new Request('http://127.0.0.1/api/marmuse/course/cover', {
      method: 'POST',
      body: imgForm,
    }), ws);
    assert.equal(imgRes.status, 200);
    assert.equal(fs.existsSync(path.join(dir, 'assets', 'cover-custom.webp')), true);
    const afterImg = buildSubject(dir, 'optics', ws);
    assert.equal(afterImg.cover?.mode, 'image');
    assert.equal(afterImg.cover?.image, 'assets/cover-custom.webp');
    assert.ok(afterImg.cover?.imageVersion);

    // 4. 存储管理保护自定义封面（标记「自定义封面」且不可被未引用清理误删）
    const detailRes = await handleStorageRequest(
      new Request(`http://127.0.0.1/api/marmuse/storage?workspace=${encodeURIComponent(ws)}&detail=optics&scope=active`),
      ws,
    );
    const detail = await detailRes.json();
    const coverAsset = detail.files.find((f) => f.path === 'assets/cover-custom.webp');
    assert.equal(coverAsset?.refBy, '自定义封面');
    assert.equal(coverAsset?.deletable, false);

    // 5. 课程包导出与另存导入完整保留自定义封面图、cover-preference.json 与根目录 cover-motif.svg
    const expRes = await handleCoursePackageRequest(
      new Request(`http://127.0.0.1/api/marmuse/course/package?workspace=${encodeURIComponent(ws)}&subject=optics&scope=active&mode=share&includeReferences=0`),
      ws,
    );
    assert.equal(expRes.status, 200);
    const pkgBuf = Buffer.from(await expRes.arrayBuffer());
    const instForm = new FormData();
    instForm.append('workspace', ws);
    instForm.append('action', 'install');
    instForm.append('mode', 'new');
    instForm.append('slug', 'optics-copy');
    instForm.append('file', new Blob([pkgBuf], { type: 'application/gzip' }), 'optics.marmuse.tgz');
    const instRes = await handleCoursePackageRequest(
      new Request('http://127.0.0.1/api/marmuse/course/package', { method: 'POST', body: instForm }),
      ws,
    );
    assert.equal(instRes.status, 200);
    const copyDir = path.join(ws, '.learning', 'subjects', 'optics-copy');
    assert.equal(fs.existsSync(path.join(copyDir, COVER_PREF_FILE)), true);
    assert.equal(fs.existsSync(path.join(copyDir, COVER_MOTIF_FILE)), true);
    assert.equal(fs.existsSync(path.join(copyDir, 'assets', 'cover-custom.webp')), true);
    const copySubject = buildSubject(copyDir, 'optics-copy', ws);
    assert.equal(copySubject.cover?.mode, 'image');
    assert.equal(copySubject.cover?.image, 'assets/cover-custom.webp');

    // 6. 恢复默认封面清理侧车与图片，恢复 subject.yaml 原始定义
    const resetRes = await handleCourseCoverRequest(new Request('http://127.0.0.1/api/marmuse/course/cover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspace: ws, subject: 'optics', action: 'reset' }),
    }), ws);
    assert.equal(resetRes.status, 200);
    assert.equal(fs.existsSync(path.join(dir, COVER_PREF_FILE)), false);
    assert.equal(fs.existsSync(path.join(dir, 'assets', 'cover-custom.webp')), false);
    const afterReset = buildSubject(dir, 'optics', ws);
    assert.equal(afterReset.cover?.template, 'oxford');
    assert.equal(afterReset.cover?.palette, 'navy');
    assert.equal(afterReset.cover?.custom, undefined);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
