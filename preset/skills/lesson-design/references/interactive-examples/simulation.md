# 过程模拟 · 边界粘合与曲面构造

## 教学意图

在正方形上选取内部点、边界点或角点，预测哪些点将重合。切换粘合方向并推进合拢，核对二维等价类与三维模型。三维示意中的自交不代表额外的点被识别。

## 完整示例

```html
<style>
.sgl-wrap{display:grid;grid-template-columns:minmax(220px,270px) minmax(260px,1fr);gap:14px;align-items:start}
@media (max-width:680px){.sgl-wrap{grid-template-columns:1fr}}
.sgl-pane{display:flex;flex-direction:column;gap:6px}
.sgl-cap{font-size:.86em;color:var(--mm-soft);display:flex;justify-content:space-between;align-items:center;gap:8px}
.sgl-svg{width:100%;height:auto;display:block;touch-action:none;cursor:crosshair}
.sgl-canvas{width:100%;aspect-ratio:4/3;display:block;touch-action:none;cursor:grab}
.sgl-canvas:active{cursor:grabbing}
.sgl-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
.sgl-btns button{font-size:.84em;padding:3px 9px}
.sgl-meta{margin-top:8px;display:flex;flex-wrap:wrap;gap:10px 18px;font-size:.9em;line-height:1.5}
</style>
<div class="mm-controls">
  <label>粘合曲面
    <select id="sgl-mode">
      <option value="cylinder">圆柱面（左右同向）</option>
      <option value="mobius">莫比乌斯带（左右反向）</option>
      <option value="torus" selected>环面（上下同向 + 左右同向）</option>
      <option value="klein">克莱因瓶（上下同向 + 左右反向）</option>
      <option value="rp2">实射影平面（上下反向 + 左右反向）</option>
    </select>
  </label>
  <label>粘合进度 <input id="sgl-prog" type="range" min="0" max="100" step="1" value="70"> <span id="sgl-prog-txt">70%</span></label>
  <button type="button" id="sgl-anim">合拢到 100%</button>
  <label>水平视角 <input id="sgl-yaw" type="range" min="-180" max="180" step="1" value="32"></label>
  <label>俯仰视角 <input id="sgl-pitch" type="range" min="-80" max="80" step="1" value="24"></label>
</div>
<div class="sgl-wrap">
  <div class="sgl-pane">
    <div class="sgl-cap"><span>2D 粘合平面图（点击或拖动探测点）</span><span id="sgl-uv-txt">(0.00, 0.25)</span></div>
    <svg id="sgl-2d" class="mm-plot sgl-svg" viewBox="0 0 260 260" aria-label="正方形边界粘合平面图，含边箭头、顶点标记与探测点等价类"></svg>
    <div class="sgl-btns">
      <button type="button" data-pt="0,0.25">左边界点</button>
      <button type="button" data-pt="0.3,0">底边界点</button>
      <button type="button" data-pt="0,0">左下角点</button>
      <button type="button" data-pt="0.42,0.58">内部点</button>
    </div>
  </div>
  <div class="sgl-pane">
    <div class="sgl-cap"><span>3D 连续粘合模型（可拖拽旋转）</span><span id="sgl-stage-txt">正在粘合</span></div>
    <canvas id="sgl-3d" class="mm-plot sgl-canvas" aria-label="三维粘合变形模型，展示边界靠拢与等价点汇合过程"></canvas>
  </div>
</div>
<output id="sgl-out" class="mm-result sgl-meta"></output>
<script>
(() => {
  const modeEl = document.getElementById('sgl-mode');
  const progEl = document.getElementById('sgl-prog');
  const progTxt = document.getElementById('sgl-prog-txt');
  const animBtn = document.getElementById('sgl-anim');
  const yawEl = document.getElementById('sgl-yaw');
  const pitchEl = document.getElementById('sgl-pitch');
  const svgEl = document.getElementById('sgl-2d');
  const canvas = document.getElementById('sgl-3d');
  const ctx = canvas.getContext('2d');
  const uvTxt = document.getElementById('sgl-uv-txt');
  const stageTxt = document.getElementById('sgl-stage-txt');
  const outEl = document.getElementById('sgl-out');
  const presetBtns = document.querySelectorAll('.sgl-btns button');

  const MODES = {
    cylinder: {
      name: '圆柱面',
      aGlue: 0, bGlue: 1,
      corners: '4 个角粘成 2 个边界点',
      boundary: '2 条边界圆周',
      selfInt: '无需自交（可嵌入 ℝ³）',
      cornerGroups: [[0, 1], [2, 3]]
    },
    mobius: {
      name: '莫比乌斯带',
      aGlue: 0, bGlue: -1,
      corners: '4 个角粘成 2 个边界点',
      boundary: '1 条边界圆周（单侧曲面）',
      selfInt: '无需自交（可嵌入 ℝ³）',
      cornerGroups: [[0, 3], [1, 2]]
    },
    torus: {
      name: '环面 T²',
      aGlue: 1, bGlue: 1,
      corners: '4 个角粘成 1 个内点',
      boundary: '0（无边界闭曲面）',
      selfInt: '无需自交（可嵌入 ℝ³）',
      cornerGroups: [[0, 1, 2, 3]]
    },
    klein: {
      name: '克莱因瓶 K',
      aGlue: 1, bGlue: -1,
      corners: '4 个角粘成 1 个内点',
      boundary: '0（无边界不可定向闭曲面）',
      selfInt: '在 ℝ³ 中必然自交（8 字形沉浸）',
      cornerGroups: [[0, 1, 2, 3]]
    },
    rp2: {
      name: '实射影平面 ℝP²',
      aGlue: -1, bGlue: -1,
      corners: '4 个角粘成 2 个对角内点',
      boundary: '0（无边界不可定向闭曲面）',
      selfInt: '在 ℝ³ 中必然自交（交叉帽示意）',
      cornerGroups: [[0, 3], [1, 2]]
    }
  };

  let pu = 0.0, pv = 0.25;
  let dragging2d = false, dragging3d = false, lastX = 0, lastY = 0;
  let rafId = 0, animDir = 0, lastTs = 0;
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function snapCoord(v) {
    if (v < 0.055) return 0;
    if (v > 0.945) return 1;
    return Math.round(v * 100) / 100;
  }

  function getEquivPoints(mode, u, v) {
    const m = MODES[mode];
    const onL = u === 0, onR = u === 1, onB = v === 0, onT = v === 1;
    const pts = [];
    const add = (x, y) => {
      for (const p of pts) {
        if (Math.abs(p[0] - x) < 1e-4 && Math.abs(p[1] - y) < 1e-4) return;
      }
      pts.push([x, y]);
    };
    add(u, v);
    for (let iter = 0; iter < 3; iter++) {
      const cur = pts.slice();
      for (const [x, y] of cur) {
        if (m.bGlue !== 0 && (x === 0 || x === 1)) {
          add(1 - x, m.bGlue === 1 ? y : 1 - y);
        }
        if (m.aGlue !== 0 && (y === 0 || y === 1)) {
          add(m.aGlue === 1 ? x : 1 - x, 1 - y);
        }
      }
    }
    return pts;
  }

  function sinc(x) {
    return Math.abs(x) < 1e-4 ? 1 - x * x / 6 : Math.sin(x) / x;
  }

  function smoothstep(x) {
    const c = Math.max(0, Math.min(1, x));
    return c * c * (3 - 2 * c);
  }

  function evalSurface(mode, u, v, t) {
    const sU = u - 0.5, sV = v - 0.5;
    if (mode === 'cylinder') {
      const phi = 2 * Math.PI * t;
      const L = 2.1 * (1 - t) + (2 * Math.PI * 0.82) * t;
      const y = 1.45 * sV;
      if (phi < 1e-3) return [L * sU, y, 0];
      const R = L / phi;
      return [R * Math.sin(sU * phi), y, R * (Math.cos(sU * phi) - sinc(phi * 0.5))];
    }
    if (mode === 'mobius') {
      const phi = 2 * Math.PI * t;
      const L = 2.1 * (1 - t) + (2 * Math.PI * 0.86) * t;
      const w = 0.88 * sV;
      const tau = Math.PI * t * sU;
      let xc, zc, nx, nz;
      if (phi < 1e-3) {
        xc = L * sU; zc = 0; nx = 0; nz = 1;
      } else {
        const R = L / phi;
        const ang = sU * phi;
        xc = R * Math.sin(ang);
        zc = R * (Math.cos(ang) - sinc(phi * 0.5));
        nx = Math.sin(ang);
        nz = Math.cos(ang);
      }
      return [
        xc + w * Math.sin(tau) * nx,
        w * Math.cos(tau),
        zc + w * Math.sin(tau) * nz
      ];
    }
    if (mode === 'torus' || mode === 'klein') {
      const t1 = Math.min(1, t * 2);
      const t2 = Math.max(0, t * 2 - 1);
      const rTube = 0.38;
      const phi1 = 2 * Math.PI * t1;
      const L1 = 1.75 * (1 - t1) + (2 * Math.PI * rTube) * t1;
      let ySec, zSec;
      if (phi1 < 1e-3) {
        ySec = L1 * sV;
        zSec = 0;
      } else {
        const R1 = L1 / phi1;
        const ang1 = sV * phi1;
        ySec = R1 * Math.sin(ang1);
        zSec = R1 * (Math.cos(ang1) - sinc(phi1 * 0.5));
      }
      if (mode === 'klein' && t2 > 0) {
        const alpha = 2 * Math.PI * sU;
        const beta = 2 * Math.PI * sV;
        const a = 0.36;
        const zTgt = a * Math.cos(alpha * 0.5) * Math.sin(beta) - a * Math.sin(alpha * 0.5) * Math.sin(2 * beta);
        const yTgt = a * Math.sin(alpha * 0.5) * Math.sin(beta) + a * Math.cos(alpha * 0.5) * Math.sin(2 * beta);
        const k = smoothstep(t2);
        zSec = (1 - k) * zSec + k * zTgt;
        ySec = (1 - k) * ySec + k * yTgt;
      }
      const phi2 = 2 * Math.PI * t2;
      const Rm = 0.96;
      const L2 = 2.1 * (1 - t2) + (2 * Math.PI * Rm) * t2;
      if (phi2 < 1e-3) return [L2 * sU, ySec, zSec];
      const R2 = L2 / phi2;
      const ang2 = sU * phi2;
      return [
        (R2 + zSec) * Math.sin(ang2),
        ySec,
        (R2 + zSec) * Math.cos(ang2) - R2 * sinc(phi2 * 0.5)
      ];
    }
    // rp2: square -> disk dome -> cross-cap
    const xi = 2 * u - 1, eta = 2 * v - 1;
    const rInf = Math.max(Math.abs(xi), Math.abs(eta));
    const r2 = Math.hypot(xi, eta);
    const dx = r2 > 1e-6 ? (rInf / r2) * xi : 0;
    const dy = r2 > 1e-6 ? (rInf / r2) * eta : 0;
    const rDisk = Math.min(1, Math.hypot(dx, dy));
    const phi = 0.5 * Math.PI * rDisk;
    const us = rDisk > 1e-6 ? Math.sin(phi) * (dx / rDisk) : 0;
    const vs = rDisk > 1e-6 ? Math.sin(phi) * (dy / rDisk) : 0;
    const ws = Math.cos(phi);
    const p0 = [1.05 * xi, 1.05 * eta, 0];
    const p1 = [1.1 * us, 0.85 * ws - 0.25, 1.1 * vs];
    const p2 = [1.55 * us * vs, 1.05 * (ws * ws - vs * vs), 1.55 * us * ws];
    if (t <= 0.35) {
      const k = smoothstep(t / 0.35);
      return [p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k, p0[2] + (p1[2] - p0[2]) * k];
    }
    const k = smoothstep((t - 0.35) / 0.65);
    return [p1[0] + (p2[0] - p1[0]) * k, p1[1] + (p2[1] - p1[1]) * k, p1[2] + (p2[2] - p1[2]) * k];
  }

  function getThemeColors() {
    const cs = getComputedStyle(document.documentElement);
    const pick = (k, fb) => (window.Marmuse && Marmuse.theme && Marmuse.theme[k]) || cs.getPropertyValue('--mm-' + k).trim() || fb;
    return {
      ink: pick('ink', '#1e293b'),
      accent: pick('accent', '#0f766e'),
      secondary: pick('secondary', '#c2410c'),
      soft: pick('soft', '#64748b'),
      line: pick('line', '#cbd5e1'),
      paper: pick('paper', '#ffffff')
    };
  }

  function arrowHead(x, y, dx, dy, color, dbl) {
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const px = -uy, py = ux;
    const drawOne = (cx, cy) => {
      const x1 = cx - ux * 8 + px * 5, y1 = cy - uy * 8 + py * 5;
      const x2 = cx - ux * 8 - px * 5, y2 = cy - uy * 8 - py * 5;
      return `<path d="M${x1.toFixed(1)},${y1.toFixed(1)} L${cx.toFixed(1)},${cy.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
    };
    if (!dbl) return drawOne(x + ux * 4, y + uy * 4);
    return drawOne(x + ux * 8, y + uy * 8) + drawOne(x - ux * 1, y - uy * 1);
  }

  function draw2D(colors) {
    const mode = modeEl.value;
    const m = MODES[mode];
    const pad = 42, size = 176;
    const toX = u => pad + u * size;
    const toY = v => pad + (1 - v) * size;

    let s = '';
    // Subtle interior grid
    for (let i = 1; i < 4; i++) {
      const gx = pad + size * i / 4;
      const gy = pad + size * i / 4;
      s += `<line x1="${gx}" y1="${pad}" x2="${gx}" y2="${pad + size}" stroke="${colors.line}" stroke-width="1" stroke-opacity="0.45"/>`;
      s += `<line x1="${pad}" y1="${gy}" x2="${pad + size}" y2="${gy}" stroke="${colors.line}" stroke-width="1" stroke-opacity="0.45"/>`;
    }

    // Edges: bottom (a), top (a), left (b), right (b)
    const aCol = m.aGlue ? colors.accent : colors.soft;
    const bCol = m.bGlue ? colors.secondary : colors.soft;
    const aDash = m.aGlue ? '' : ' stroke-dasharray="5 4"';
    const bDash = m.bGlue ? '' : ' stroke-dasharray="5 4"';
    const aW = m.aGlue ? 3 : 1.8;
    const bW = m.bGlue ? 3 : 1.8;

    s += `<line x1="${pad}" y1="${pad + size}" x2="${pad + size}" y2="${pad + size}" stroke="${aCol}" stroke-width="${aW}"${aDash}/>`;
    s += `<line x1="${pad}" y1="${pad}" x2="${pad + size}" y2="${pad}" stroke="${aCol}" stroke-width="${aW}"${aDash}/>`;
    s += `<line x1="${pad}" y1="${pad + size}" x2="${pad}" y2="${pad}" stroke="${bCol}" stroke-width="${bW}"${bDash}/>`;
    s += `<line x1="${pad + size}" y1="${pad + size}" x2="${pad + size}" y2="${pad}" stroke="${bCol}" stroke-width="${bW}"${bDash}/>`;

    const mid = pad + size / 2;
    if (m.aGlue) {
      s += arrowHead(mid, pad + size, 1, 0, aCol, false);
      s += arrowHead(mid, pad, m.aGlue, 0, aCol, false);
      s += `<text x="${mid}" y="${pad + size + 24}" text-anchor="middle" font-size="13" fill="${aCol}">a</text>`;
      s += `<text x="${mid}" y="${pad - 14}" text-anchor="middle" font-size="13" fill="${aCol}">a</text>`;
    } else {
      s += `<text x="${mid}" y="${pad - 12}" text-anchor="middle" font-size="12" fill="${colors.soft}">自由边</text>`;
    }
    if (m.bGlue) {
      s += arrowHead(pad, mid, 0, -1, bCol, true);
      s += arrowHead(pad + size, mid, 0, -m.bGlue, bCol, true);
      s += `<text x="${pad - 20}" y="${mid + 4}" text-anchor="middle" font-size="13" fill="${bCol}">b</text>`;
      s += `<text x="${pad + size + 20}" y="${mid + 4}" text-anchor="middle" font-size="13" fill="${bCol}">b</text>`;
    }

    // Corner equivalence badges
    const cornerPos = [[0, 0], [1, 0], [0, 1], [1, 1]];
    const groupCols = [colors.accent, colors.secondary];
    const groupLbls = ['P', 'Q'];
    m.cornerGroups.forEach((grp, gi) => {
      const col = groupCols[gi % 2];
      grp.forEach(idx => {
        const [cu, cv] = cornerPos[idx];
        const cx = toX(cu), cy = toY(cv);
        const ox = cu === 0 ? -13 : 13;
        const oy = cv === 0 ? 16 : -9;
        s += `<circle cx="${cx}" cy="${cy}" r="4" fill="${colors.paper}" stroke="${col}" stroke-width="2"/>`;
        s += `<text x="${cx + ox}" y="${cy + oy}" text-anchor="middle" font-size="11" fill="${col}">${groupLbls[gi]}</text>`;
      });
    });

    // Equivalence class of probe point
    const eq = getEquivPoints(mode, pu, pv);
    if (eq.length > 1) {
      for (let i = 1; i < eq.length; i++) {
        s += `<line x1="${toX(eq[0][0])}" y1="${toY(eq[0][1])}" x2="${toX(eq[i][0])}" y2="${toY(eq[i][1])}" stroke="${colors.ink}" stroke-width="1.2" stroke-dasharray="3 3" stroke-opacity="0.5"/>`;
      }
    }
    eq.forEach(([eu, ev], idx) => {
      const x = toX(eu), y = toY(ev);
      s += `<circle cx="${x}" cy="${y}" r="${idx === 0 ? 7 : 5.5}" fill="${idx === 0 ? colors.ink : colors.paper}" stroke="${colors.ink}" stroke-width="2.2"/>`;
    });

    svgEl.innerHTML = s;
  }

  function project3D(p, cy, sy, cp, sp, w, h) {
    const x1 = p[0] * cy + p[2] * sy;
    const z1 = -p[0] * sy + p[2] * cy;
    const y2 = p[1] * cp - z1 * sp;
    const z2 = p[1] * sp + z1 * cp;
    const dist = 5.4;
    const scale = Math.min(w, h) * 0.34 * (dist / (dist - z2));
    return [w * 0.5 + x1 * scale, h * 0.5 - y2 * scale, z2];
  }

  function parseHexRgb(str, fb) {
    const s = (str || '').trim();
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (!m) return fb;
    let h = m[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function draw3D(colors) {
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(240, rect.width || 360);
    const cssH = Math.max(180, rect.height || cssW * 0.75);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const mode = modeEl.value;
    const m = MODES[mode];
    const t = (+progEl.value) / 100;
    const yaw = (+yawEl.value) * Math.PI / 180;
    const pitch = (+pitchEl.value) * Math.PI / 180;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);

    const nu = 22, nv = 18;
    const grid = [];
    for (let i = 0; i <= nu; i++) {
      const row = [];
      for (let j = 0; j <= nv; j++) {
        const p = evalSurface(mode, i / nu, j / nv, t);
        row.push({ p, q: project3D(p, cy, sy, cp, sp, cssW, cssH) });
      }
      grid.push(row);
    }

    const faces = [];
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
        const e1x = b.p[0] - a.p[0], e1y = b.p[1] - a.p[1], e1z = b.p[2] - a.p[2];
        const e2x = d.p[0] - a.p[0], e2y = d.p[1] - a.p[1], e2z = d.p[2] - a.p[2];
        let nx = e1y * e2z - e1z * e2y;
        let ny = e1z * e2x - e1x * e2z;
        let nz = e1x * e2y - e1y * e2x;
        const nlen = Math.hypot(nx, ny, nz) || 1;
        nx /= nlen; ny /= nlen; nz /= nlen;
        const nzRot = (-nx * sy + nz * cy) * cp + ny * sp;
        const light = 0.42 + 0.58 * Math.abs(nzRot);
        const zAvg = (a.q[2] + b.q[2] + c.q[2] + d.q[2]) * 0.25;
        faces.push({ pts: [a.q, b.q, c.q, d.q], z: zAvg, light, i, j });
      }
    }
    faces.sort((f1, f2) => f1.z - f2.z);

    const baseRgb = parseHexRgb(colors.accent, [15, 118, 110]);
    const paperRgb = parseHexRgb(colors.paper, [255, 255, 255]);
    const translucent = (mode === 'klein' || mode === 'rp2') && t > 0.45 ? 0.68 : 0.84;

    for (const f of faces) {
      const mix = 0.22 + 0.55 * f.light;
      const r = Math.round(paperRgb[0] * (1 - mix) + baseRgb[0] * mix);
      const g = Math.round(paperRgb[1] * (1 - mix) + baseRgb[1] * mix);
      const b = Math.round(paperRgb[2] * (1 - mix) + baseRgb[2] * mix);
      ctx.beginPath();
      ctx.moveTo(f.pts[0][0], f.pts[0][1]);
      ctx.lineTo(f.pts[1][0], f.pts[1][1]);
      ctx.lineTo(f.pts[2][0], f.pts[2][1]);
      ctx.lineTo(f.pts[3][0], f.pts[3][1]);
      ctx.closePath();
      ctx.fillStyle = `rgba(${r},${g},${b},${translucent})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]},0.22)`;
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }

    // Draw highlighted boundary edges
    const drawEdge = (samples, color, glued) => {
      ctx.save();
      ctx.beginPath();
      samples.forEach(([u, v], idx) => {
        const q = project3D(evalSurface(mode, u, v, t), cy, sy, cp, sp, cssW, cssH);
        if (idx === 0) ctx.moveTo(q[0], q[1]);
        else ctx.lineTo(q[0], q[1]);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = glued ? 3 : 1.8;
      if (!glued) ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();
    };
    const seq = (n, fn) => Array.from({ length: n + 1 }, (_, k) => fn(k / n));
    const aCol = m.aGlue ? colors.accent : colors.soft;
    const bCol = m.bGlue ? colors.secondary : colors.soft;
    drawEdge(seq(40, k => [k, 0]), aCol, !!m.aGlue);
    drawEdge(seq(40, k => [k, 1]), aCol, !!m.aGlue);
    drawEdge(seq(40, k => [0, k]), bCol, !!m.bGlue);
    drawEdge(seq(40, k => [1, k]), bCol, !!m.bGlue);

    // Draw equivalent probe points in 3D
    const eq = getEquivPoints(mode, pu, pv);
    eq.forEach(([eu, ev], idx) => {
      const q = project3D(evalSurface(mode, eu, ev, t), cy, sy, cp, sp, cssW, cssH);
      ctx.beginPath();
      ctx.arc(q[0], q[1], idx === 0 ? 6.5 : 5.5, 0, Math.PI * 2);
      ctx.fillStyle = idx === 0 ? colors.ink : colors.paper;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = colors.ink;
      ctx.stroke();
    });
  }

  function updateText() {
    const mode = modeEl.value;
    const m = MODES[mode];
    const pct = +progEl.value;
    const eq = getEquivPoints(mode, pu, pv);
    progTxt.textContent = pct + '%';
    uvTxt.textContent = `(${pu.toFixed(2)}, ${pv.toFixed(2)})`;
    animBtn.textContent = pct >= 100 ? '展开回平面' : '合拢到 100%';
    if (pct === 0) stageTxt.textContent = '初始平面正方形';
    else if (pct === 100) stageTxt.textContent = '完全粘合：等价点已重合';
    else stageTxt.textContent = `粘合中（${pct}%）`;

    const ptDesc = eq.length === 1
      ? '当前点位于内部或自由边（等价类含 1 个点）'
      : `当前点在粘合边界上（等价类含 ${eq.length} 个点${pct === 100 ? '，已在三维模型中汇合为同一点' : '，拉到 100% 将汇合'}）`;

    outEl.textContent = `${m.name}｜${m.corners}｜${m.boundary}｜${m.selfInt}｜${ptDesc}`;
  }

  function draw() {
    const colors = getThemeColors();
    draw2D(colors);
    draw3D(colors);
    updateText();
  }

  function setProbeFromClient(clientX, clientY) {
    const rect = svgEl.getBoundingClientRect();
    const sx = (clientX - rect.left) / rect.width * 260;
    const sy = (clientY - rect.top) / rect.height * 260;
    const rawU = Math.max(0, Math.min(1, (sx - 42) / 176));
    const rawV = Math.max(0, Math.min(1, 1 - (sy - 42) / 176));
    pu = snapCoord(rawU);
    pv = snapCoord(rawV);
    draw();
  }

  function stopAnim() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    animDir = 0;
  }

  function stepAnim(ts) {
    if (!animDir) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(50, ts - lastTs) / 1000;
    lastTs = ts;
    let val = (+progEl.value) + animDir * dt * 65;
    if (val >= 100) { val = 100; stopAnim(); }
    if (val <= 0) { val = 0; stopAnim(); }
    progEl.value = Math.round(val);
    draw();
    if (animDir) rafId = requestAnimationFrame(stepAnim);
  }

  svgEl.addEventListener('pointerdown', e => {
    dragging2d = true;
    svgEl.setPointerCapture(e.pointerId);
    setProbeFromClient(e.clientX, e.clientY);
  });
  svgEl.addEventListener('pointermove', e => {
    if (dragging2d) setProbeFromClient(e.clientX, e.clientY);
  });
  svgEl.addEventListener('pointerup', () => { dragging2d = false; });
  svgEl.addEventListener('pointercancel', () => { dragging2d = false; });

  canvas.addEventListener('pointerdown', e => {
    dragging3d = true;
    lastX = e.clientX; lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragging3d) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    let ny = (+yawEl.value) + dx * 0.6;
    if (ny > 180) ny -= 360;
    if (ny < -180) ny += 360;
    const np = Math.max(-80, Math.min(80, (+pitchEl.value) + dy * 0.5));
    yawEl.value = Math.round(ny);
    pitchEl.value = Math.round(np);
    draw();
  });
  canvas.addEventListener('pointerup', () => { dragging3d = false; });
  canvas.addEventListener('pointercancel', () => { dragging3d = false; });

  animBtn.addEventListener('click', () => {
    const target = (+progEl.value) >= 100 ? 0 : 100;
    if (reducedMotion) {
      stopAnim();
      progEl.value = target;
      draw();
      return;
    }
    stopAnim();
    animDir = target === 100 ? 1 : -1;
    lastTs = 0;
    rafId = requestAnimationFrame(stepAnim);
  });

  presetBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const [u, v] = btn.getAttribute('data-pt').split(',').map(Number);
      pu = u; pv = v;
      draw();
    });
  });

  [modeEl, progEl, yawEl, pitchEl].forEach(el => {
    el.addEventListener('input', () => {
      if (el === progEl) stopAnim();
      draw();
    });
  });

  window.addEventListener('resize', draw);
  if (window.Marmuse) {
    Marmuse.on('theme', draw);
    Marmuse.on('restore', draw);
    Marmuse.on('pause', stopAnim);
  }
  draw();
})();
</script>
```

## 迁移启发

讲折叠、装配或状态合并时，让原图中的对象在构造过程中保持可追踪。用构造规则判定对象是否相同，区分模型关系与投影视觉重叠。
