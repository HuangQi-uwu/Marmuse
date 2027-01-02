# 自主探索 · 去点与连通分支

## 教学意图

在 8 字形的环上和交点处各删一点，比较分支数。再试圆周和 Θ 图，想一想为什么删一点难以区分它们，删两个点却可以。

## 完整示例

```html
<style>
.cpl-root {
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  color: var(--mm-ink, #1e293b);
  background: var(--mm-pane, #f8fafc);
  border: 1px solid var(--mm-line, #cbd5e1);
  border-radius: 12px;
  padding: 14px 16px;
  box-sizing: border-box;
  max-width: 100%;
}
.cpl-root * { box-sizing: border-box; }
.cpl-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-bottom: 10px;
}
.cpl-title {
  font-size: 15px;
  font-weight: 700;
  margin: 0;
}
.cpl-mode-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.cpl-shapes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}
.cpl-btn {
  appearance: none;
  border: 1px solid var(--mm-line, #cbd5e1);
  background: var(--mm-paper, #ffffff);
  color: var(--mm-ink, #1e293b);
  border-radius: 8px;
  padding: 5px 10px;
  font-size: 13px;
  line-height: 1.3;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s, color 0.15s;
}
.cpl-btn:hover {
  border-color: var(--mm-accent, #2563eb);
}
.cpl-btn:focus-visible {
  outline: 2px solid var(--mm-accent, #2563eb);
  outline-offset: 2px;
}
.cpl-btn[aria-pressed="true"] {
  background: var(--mm-accent, #2563eb);
  border-color: var(--mm-accent, #2563eb);
  color: #ffffff;
  font-weight: 600;
}
.cpl-btn-ghost {
  background: transparent;
}
.cpl-stage-wrap {
  background: var(--mm-paper, #ffffff);
  border: 1px solid var(--mm-line, #cbd5e1);
  border-radius: 10px;
  padding: 6px;
  position: relative;
}
.cpl-svg {
  width: 100%;
  height: auto;
  display: block;
  cursor: crosshair;
  touch-action: manipulation;
  user-select: none;
}
.cpl-hint-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
}
.cpl-quick-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.cpl-quick-label {
  font-size: 12px;
  color: var(--mm-text-2, #64748b);
}
.cpl-stats {
  margin-top: 10px;
  padding: 10px 12px;
  background: var(--mm-paper, #ffffff);
  border: 1px solid var(--mm-line, #cbd5e1);
  border-radius: 10px;
  display: grid;
  gap: 8px;
}
.cpl-stat-main {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 16px;
}
.cpl-count-badge {
  font-size: 16px;
  font-weight: 700;
  color: var(--mm-accent, #2563eb);
}
.cpl-cut-info {
  font-size: 13px;
  color: var(--mm-text-2, #64748b);
}
.cpl-note {
  font-size: 13.5px;
  line-height: 1.5;
  margin: 0;
}
.cpl-spectrum {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  padding-top: 6px;
  border-top: 1px dashed var(--mm-line, #cbd5e1);
  font-size: 12.5px;
  color: var(--mm-text-2, #64748b);
}
.cpl-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--mm-pane, #f1f5f9);
  border: 1px solid var(--mm-line, #cbd5e1);
  color: var(--mm-ink, #1e293b);
  font-size: 12px;
}
</style>
<div class="cpl-root" role="region" aria-label="去点分割交互实验室">
  <div class="cpl-header">
    <p class="cpl-title">一维图形去点分割实验室</p>
    <div class="cpl-mode-bar" role="group" aria-label="删点数量模式">
      <button type="button" class="cpl-btn" data-mode="1" aria-pressed="true">删去 1 点</button>
      <button type="button" class="cpl-btn" data-mode="2" aria-pressed="false">删去 2 点</button>
      <button type="button" class="cpl-btn cpl-btn-ghost" data-action="clear">清除删点</button>
    </div>
  </div>
  <div class="cpl-shapes" role="group" aria-label="选择一维空间"></div>
  <div class="cpl-stage-wrap">
    <svg class="cpl-svg" viewBox="0 0 560 270" aria-label="点击图形任意位置删去点并观察连通分支"></svg>
  </div>
  <div class="cpl-hint-row">
    <div class="cpl-quick-bar">
      <span class="cpl-quick-label">快捷试切：</span>
      <span class="cpl-quick-btns"></span>
    </div>
    <span class="cpl-quick-label">点击图形任意位置即可删点</span>
  </div>
  <div class="cpl-stats" aria-live="polite">
    <div class="cpl-stat-main">
      <span class="cpl-count-badge"></span>
      <span class="cpl-cut-info"></span>
    </div>
    <p class="cpl-note"></p>
    <div class="cpl-spectrum"></div>
  </div>
</div>
<script>
(() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const root = document.currentScript.previousElementSibling;
  const shapesBar = root.querySelector('.cpl-shapes');
  const svg = root.querySelector('.cpl-svg');
  const quickBtns = root.querySelector('.cpl-quick-btns');
  const countBadge = root.querySelector('.cpl-count-badge');
  const cutInfo = root.querySelector('.cpl-cut-info');
  const noteEl = root.querySelector('.cpl-note');
  const specEl = root.querySelector('.cpl-spectrum');
  const modeBtns = Array.from(root.querySelectorAll('[data-mode]'));
  const clearBtn = root.querySelector('[data-action="clear"]');

  const COMP_PALETTE = [
    { color: '#2563eb', dash: 'none' },
    { color: '#ea580c', dash: '11 4' },
    { color: '#059669', dash: '4 4' },
    { color: '#9333ea', dash: '13 4 3 4' },
    { color: '#db2777', dash: '8 3 2 3 2 3' }
  ];

  const PI = Math.PI;
  const SHAPES = {
    I: {
      label: '线段 [0,1]',
      verts: [
        { id: 'l', x: 95, y: 135, role: '端点' },
        { id: 'r', x: 465, y: 135, role: '端点' }
      ],
      edges: [
        { type: 'line', u: 'l', v: 'r' }
      ],
      spectrum: ['c=1: 2 个端点', 'c=2: 无穷多内点', 'c≥3: 0 个'],
      defaultCuts: [{ kind: 'edge', ei: 0, t: 0.5 }],
      presets: [
        { label: '删端点', mode: 1, cuts: [{ kind: 'vert', vid: 'l' }] },
        { label: '删内点', mode: 1, cuts: [{ kind: 'edge', ei: 0, t: 0.5 }] },
        { label: '删两内点', mode: 2, cuts: [{ kind: 'edge', ei: 0, t: 0.33 }, { kind: 'edge', ei: 0, t: 0.67 }] }
      ]
    },
    O: {
      label: '圆周 S¹',
      verts: [
        { id: 'v0', x: 192, y: 135, role: '圆周点', hidden: true }
      ],
      edges: [
        { type: 'arc', u: 'v0', v: 'v0', cx: 280, cy: 135, r: 88, a0: PI, a1: 3 * PI }
      ],
      spectrum: ['c=1: 全部点（0 个割点）', 'c≥2: 0 个'],
      defaultCuts: [{ kind: 'edge', ei: 0, t: 0.25 }],
      presets: [
        { label: '删 1 点', mode: 1, cuts: [{ kind: 'edge', ei: 0, t: 0.25 }] },
        { label: '删 2 点', mode: 2, cuts: [{ kind: 'edge', ei: 0, t: 0.25 }, { kind: 'edge', ei: 0, t: 0.75 }] }
      ]
    },
    T: {
      label: '字母 T',
      verts: [
        { id: 'tl', x: 140, y: 74, role: '端点' },
        { id: 'tc', x: 280, y: 74, role: '三岔分支点' },
        { id: 'tr', x: 420, y: 74, role: '端点' },
        { id: 'b',  x: 280, y: 224, role: '端点' }
      ],
      edges: [
        { type: 'line', u: 'tl', v: 'tc' },
        { type: 'line', u: 'tc', v: 'tr' },
        { type: 'line', u: 'tc', v: 'b' }
      ],
      spectrum: ['c=1: 3 个端点', 'c=2: 无穷多内点', 'c=3: 1 个分支点'],
      defaultCuts: [{ kind: 'vert', vid: 'tc' }],
      presets: [
        { label: '删三岔点', mode: 1, cuts: [{ kind: 'vert', vid: 'tc' }] },
        { label: '删端点', mode: 1, cuts: [{ kind: 'vert', vid: 'b' }] },
        { label: '删边内点', mode: 1, cuts: [{ kind: 'edge', ei: 2, t: 0.5 }] }
      ]
    },
    P: {
      label: '字母 P',
      verts: [
        { id: 'b',  x: 228, y: 234, role: '端点' },
        { id: 'j',  x: 228, y: 146, role: '三岔汇合点' },
        { id: 'tl', x: 228, y: 42,  role: '回路拐点', hidden: true }
      ],
      edges: [
        { type: 'line', u: 'b', v: 'j' },
        { type: 'line', u: 'j', v: 'tl' },
        { type: 'arc',  u: 'tl', v: 'j', cx: 228, cy: 94, r: 52, a0: -PI / 2, a1: PI / 2 }
      ],
      spectrum: ['c=1: 无穷多点（开回路+底端）', 'c=2: 无穷多点（竖杆+汇合点）', 'c≥3: 0 个'],
      defaultCuts: [{ kind: 'vert', vid: 'j' }],
      presets: [
        { label: '删三岔汇合点', mode: 1, cuts: [{ kind: 'vert', vid: 'j' }] },
        { label: '删回路内点', mode: 1, cuts: [{ kind: 'edge', ei: 2, t: 0.5 }] },
        { label: '删竖杆内点', mode: 1, cuts: [{ kind: 'edge', ei: 0, t: 0.5 }] }
      ]
    },
    X: {
      label: '字母 X',
      verts: [
        { id: 'tl', x: 185, y: 50,  role: '端点' },
        { id: 'tr', x: 375, y: 50,  role: '端点' },
        { id: 'c',  x: 280, y: 135, role: '四岔分支点' },
        { id: 'bl', x: 185, y: 220, role: '端点' },
        { id: 'br', x: 375, y: 220, role: '端点' }
      ],
      edges: [
        { type: 'line', u: 'tl', v: 'c' },
        { type: 'line', u: 'tr', v: 'c' },
        { type: 'line', u: 'bl', v: 'c' },
        { type: 'line', u: 'br', v: 'c' }
      ],
      spectrum: ['c=1: 4 个端点', 'c=2: 无穷多内点', 'c=3: 0 个', 'c=4: 1 个分支点'],
      defaultCuts: [{ kind: 'vert', vid: 'c' }],
      presets: [
        { label: '删四岔点', mode: 1, cuts: [{ kind: 'vert', vid: 'c' }] },
        { label: '删边内点', mode: 1, cuts: [{ kind: 'edge', ei: 0, t: 0.5 }] }
      ]
    },
    H: {
      label: '字母 H',
      verts: [
        { id: 'tl', x: 196, y: 46,  role: '端点' },
        { id: 'ml', x: 196, y: 135, role: '左三岔点' },
        { id: 'bl', x: 196, y: 224, role: '端点' },
        { id: 'tr', x: 364, y: 46,  role: '端点' },
        { id: 'mr', x: 364, y: 135, role: '右三岔点' },
        { id: 'br', x: 364, y: 224, role: '端点' }
      ],
      edges: [
        { type: 'line', u: 'tl', v: 'ml' },
        { type: 'line', u: 'ml', v: 'bl' },
        { type: 'line', u: 'ml', v: 'mr' },
        { type: 'line', u: 'tr', v: 'mr' },
        { type: 'line', u: 'mr', v: 'br' }
      ],
      spectrum: ['c=1: 4 个端点', 'c=2: 无穷多内点', 'c=3: 2 个分支点'],
      defaultCuts: [{ kind: 'vert', vid: 'ml' }],
      presets: [
        { label: '删左三岔点', mode: 1, cuts: [{ kind: 'vert', vid: 'ml' }] },
        { label: '删横杠中点', mode: 1, cuts: [{ kind: 'edge', ei: 2, t: 0.5 }] },
        { label: '删两三岔点', mode: 2, cuts: [{ kind: 'vert', vid: 'ml' }, { kind: 'vert', vid: 'mr' }] }
      ]
    },
    E8: {
      label: '8 字形',
      verts: [
        { id: 'c', x: 280, y: 135, role: '中心交点' }
      ],
      edges: [
        { type: 'arc', u: 'c', v: 'c', cx: 204, cy: 135, r: 76, a0: 0, a1: 2 * PI },
        { type: 'arc', u: 'c', v: 'c', cx: 356, cy: 135, r: 76, a0: PI, a1: 3 * PI }
      ],
      spectrum: ['c=1: 无穷多点（两开环）', 'c=2: 1 个中心交点', 'c≥3: 0 个'],
      defaultCuts: [{ kind: 'vert', vid: 'c' }],
      presets: [
        { label: '删中心交点', mode: 1, cuts: [{ kind: 'vert', vid: 'c' }] },
        { label: '删左环内点', mode: 1, cuts: [{ kind: 'edge', ei: 0, t: 0.5 }] }
      ]
    },
    TH: {
      label: 'Θ 图',
      verts: [
        { id: 't', x: 280, y: 47,  role: '上三岔点' },
        { id: 'b', x: 280, y: 223, role: '下三岔点' }
      ],
      edges: [
        { type: 'line', u: 't', v: 'b' },
        { type: 'arc',  u: 't', v: 'b', cx: 280, cy: 135, r: 88, a0: -PI / 2, a1: PI / 2 },
        { type: 'arc',  u: 'b', v: 't', cx: 280, cy: 135, r: 88, a0: PI / 2, a1: 1.5 * PI }
      ],
      spectrum: ['c=1: 全部点（单点无法与 S¹ 区分）', '删 2 点可达 c=3'],
      defaultCuts: [{ kind: 'vert', vid: 't' }],
      presets: [
        { label: '删上三岔点', mode: 1, cuts: [{ kind: 'vert', vid: 't' }] },
        { label: '删直径中点', mode: 1, cuts: [{ kind: 'edge', ei: 0, t: 0.5 }] },
        { label: '同时删两三岔点', mode: 2, cuts: [{ kind: 'vert', vid: 't' }, { kind: 'vert', vid: 'b' }] }
      ]
    }
  };

  const mm = window.Marmuse || null;
  let state = { shape: 'T', mode: 1, cuts: [{ kind: 'vert', vid: 'tc' }] };
  let hoverPt = null;

  function getVert(shapeObj, vid) {
    return shapeObj.verts.find(v => v.id === vid);
  }

  function evalEdge(shapeObj, edge, t) {
    if (edge.type === 'line') {
      const a = getVert(shapeObj, edge.u);
      const b = getVert(shapeObj, edge.v);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    const ang = edge.a0 + (edge.a1 - edge.a0) * t;
    return { x: edge.cx + edge.r * Math.cos(ang), y: edge.cy + edge.r * Math.sin(ang) };
  }

  function cutCoords(shapeObj, cut) {
    if (cut.kind === 'vert') {
      const v = getVert(shapeObj, cut.vid);
      return { x: v.x, y: v.y, desc: v.role };
    }
    const pt = evalEdge(shapeObj, shapeObj.edges[cut.ei], cut.t);
    return { x: pt.x, y: pt.y, desc: '边内点' };
  }

  function buildPiecePath(shapeObj, edge, t0, t1) {
    if (edge.type === 'line') {
      const p0 = evalEdge(shapeObj, edge, t0);
      const p1 = evalEdge(shapeObj, edge, t1);
      return 'M ' + p0.x.toFixed(2) + ' ' + p0.y.toFixed(2) + ' L ' + p1.x.toFixed(2) + ' ' + p1.y.toFixed(2);
    }
    const a0 = edge.a0 + (edge.a1 - edge.a0) * t0;
    const a1 = edge.a0 + (edge.a1 - edge.a0) * t1;
    const span = Math.abs(a1 - a0);
    const sweep = a1 > a0 ? 1 : 0;
    if (span >= 2 * PI - 0.001) {
      const am = (a0 + a1) / 2;
      const p0 = { x: edge.cx + edge.r * Math.cos(a0), y: edge.cy + edge.r * Math.sin(a0) };
      const pm = { x: edge.cx + edge.r * Math.cos(am), y: edge.cy + edge.r * Math.sin(am) };
      return 'M ' + p0.x.toFixed(2) + ' ' + p0.y.toFixed(2) +
        ' A ' + edge.r + ' ' + edge.r + ' 0 1 ' + sweep + ' ' + pm.x.toFixed(2) + ' ' + pm.y.toFixed(2) +
        ' A ' + edge.r + ' ' + edge.r + ' 0 1 ' + sweep + ' ' + p0.x.toFixed(2) + ' ' + p0.y.toFixed(2);
    }
    const p0 = { x: edge.cx + edge.r * Math.cos(a0), y: edge.cy + edge.r * Math.sin(a0) };
    const p1 = { x: edge.cx + edge.r * Math.cos(a1), y: edge.cy + edge.r * Math.sin(a1) };
    const large = span > PI ? 1 : 0;
    return 'M ' + p0.x.toFixed(2) + ' ' + p0.y.toFixed(2) +
      ' A ' + edge.r + ' ' + edge.r + ' 0 ' + large + ' ' + sweep + ' ' + p1.x.toFixed(2) + ' ' + p1.y.toFixed(2);
  }

  function computeComponents(shapeObj, cuts) {
    const removedVerts = new Set(cuts.filter(c => c.kind === 'vert').map(c => c.vid));
    const pieces = [];
    let cutCounter = 0;

    shapeObj.edges.forEach((edge, ei) => {
      const edgeCuts = cuts
        .filter(c => c.kind === 'edge' && c.ei === ei)
        .map(c => c.t)
        .sort((a, b) => a - b);
      const pts = [0];
      edgeCuts.forEach(t => {
        if (t > pts[pts.length - 1] + 0.025 && t < 0.975) pts.push(t);
      });
      pts.push(1);

      for (let i = 0; i < pts.length - 1; i++) {
        const t0 = pts[i];
        const t1 = pts[i + 1];
        const n0 = t0 === 0 ? (removedVerts.has(edge.u) ? null : 'v:' + edge.u) : null;
        const n1 = t1 === 1 ? (removedVerts.has(edge.v) ? null : 'v:' + edge.v) : null;
        pieces.push({
          ei, edge, t0, t1,
          nodes: [n0, n1].filter(Boolean),
          mid: evalEdge(shapeObj, edge, (t0 + t1) / 2),
          id: cutCounter++
        });
      }
    });

    const nodeToPieces = new Map();
    pieces.forEach((p, idx) => {
      p.nodes.forEach(n => {
        if (!nodeToPieces.has(n)) nodeToPieces.set(n, []);
        nodeToPieces.get(n).push(idx);
      });
    });

    const visited = new Array(pieces.length).fill(false);
    const comps = [];
    for (let i = 0; i < pieces.length; i++) {
      if (visited[i]) continue;
      const queue = [i];
      visited[i] = true;
      const group = [];
      while (queue.length) {
        const cur = queue.shift();
        group.push(pieces[cur]);
        pieces[cur].nodes.forEach(n => {
          (nodeToPieces.get(n) || []).forEach(nxt => {
            if (!visited[nxt]) {
              visited[nxt] = true;
              queue.push(nxt);
            }
          });
        });
      }
      comps.push(group);
    }
    return { comps, removedVerts };
  }

  function el(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
    return node;
  }

  function explainResult(shapeKey, cuts, count) {
    if (cuts.length === 0) return '尚未删去任何点，当前整个空间作为 1 个完整连通分支。';
    if (shapeKey === 'P' && cuts.length === 1 && cuts[0].kind === 'vert' && cuts[0].vid === 'j') {
      return '此处虽汇合了 3 条边，但上半圈的两侧仍在回路上方彼此相连，因此删去后只裂成 2 个连通分支——这正是字母 P 与 T 不同胚的关键。';
    }
    if (shapeKey === 'TH' && cuts.length === 1) {
      return '在 Θ 图中删去任意单点，剩余部分仍保持 1 个连通分支；单点去点法无法将它与圆周 S¹ 区分，请切换「删去 2 点」并同时删去上下三岔点。';
    }
    if (shapeKey === 'TH' && count === 3) {
      return '同时删去上下两个三岔点后，Θ 图裂成 3 条独立的开弧；而圆周 S¹ 删去任意两点最多只裂成 2 块，由此严格区分 S¹ 与 Θ。';
    }
    if (shapeKey === 'O' && cuts.length === 1) {
      return '圆周删去任意一点都只变成一条开弧（c = 1），不存在割点；这立刻把它与线段 [0,1] 区分开。';
    }
    if (shapeKey === 'O' && cuts.length === 2) {
      return '圆周删去任意两个不同点恒得 2 个连通分支，无法像 Θ 图那样裂出 3 个分支。';
    }
    if (count === 1) {
      return '删去当前点后剩余空间依然连通（非割点），可继续试探其他位置以对比各处的分裂数。';
    }
    return '删去当前点后空间裂为 ' + count + ' 个互不相通的连通分支，该分支数在任何同胚下都必须保持不变。';
  }

  function render() {
    const shapeObj = SHAPES[state.shape];
    const { comps, removedVerts } = computeComponents(shapeObj, state.cuts);

    while (svg.firstChild) svg.removeChild(svg.firstChild);

    comps.forEach((group, ci) => {
      const style = COMP_PALETTE[ci % COMP_PALETTE.length];
      group.forEach(p => {
        const d = buildPiecePath(shapeObj, p.edge, p.t0, p.t1);
        const path = el('path', {
          d,
          fill: 'none',
          stroke: style.color,
          'stroke-width': 7,
          'stroke-linecap': 'round',
          'stroke-dasharray': style.dash
        });
        svg.appendChild(path);
      });
    });

    shapeObj.verts.forEach(v => {
      if (v.hidden) return;
      const isCut = removedVerts.has(v.id);
      if (isCut) return;
      svg.appendChild(el('circle', {
        cx: v.x, cy: v.y, r: 5,
        fill: 'var(--mm-paper, #ffffff)',
        stroke: 'var(--mm-ink, #1e293b)',
        'stroke-width': 2.2
      }));
    });

    comps.forEach((group, ci) => {
      if (comps.length <= 1 && state.cuts.length === 0) return;
      const style = COMP_PALETTE[ci % COMP_PALETTE.length];
      const anchor = group[Math.floor(group.length / 2)].mid;
      const dy = anchor.y < 70 ? 24 : -18;
      const g = el('g', {});
      const rect = el('rect', {
        x: anchor.x - 24, y: anchor.y + dy - 12, width: 48, height: 20, rx: 10,
        fill: style.color
      });
      const txt = el('text', {
        x: anchor.x, y: anchor.y + dy + 2.5,
        'text-anchor': 'middle',
        'font-size': 11.5,
        'font-weight': 700,
        fill: '#ffffff'
      });
      txt.textContent = '分支 ' + (ci + 1);
      g.appendChild(rect);
      g.appendChild(txt);
      svg.appendChild(g);
    });

    state.cuts.forEach((cut, idx) => {
      const pt = cutCoords(shapeObj, cut);
      svg.appendChild(el('circle', {
        cx: pt.x, cy: pt.y, r: 13,
        fill: 'none',
        stroke: '#dc2626',
        'stroke-width': 2,
        'stroke-dasharray': '4 3'
      }));
      svg.appendChild(el('circle', {
        cx: pt.x, cy: pt.y, r: 6.5,
        fill: 'var(--mm-paper, #ffffff)',
        stroke: '#dc2626',
        'stroke-width': 2.8
      }));
      const x1 = el('line', { x1: pt.x - 4, y1: pt.y - 4, x2: pt.x + 4, y2: pt.y + 4, stroke: '#dc2626', 'stroke-width': 2 });
      const x2 = el('line', { x1: pt.x + 4, y1: pt.y - 4, x2: pt.x - 4, y2: pt.y + 4, stroke: '#dc2626', 'stroke-width': 2 });
      svg.appendChild(x1);
      svg.appendChild(x2);
      if (state.cuts.length > 1) {
        const lbl = el('text', {
          x: pt.x + 15, y: pt.y - 10,
          'font-size': 12, 'font-weight': 700, fill: '#dc2626'
        });
        lbl.textContent = 'p' + (idx + 1);
        svg.appendChild(lbl);
      }
    });

    if (hoverPt) {
      svg.appendChild(el('circle', {
        cx: hoverPt.x, cy: hoverPt.y, r: 9,
        fill: 'none',
        stroke: 'var(--mm-accent, #2563eb)',
        'stroke-width': 1.8,
        opacity: 0.7
      }));
    }

    countBadge.textContent = '剩余连通分支数 c = ' + comps.length;
    if (state.cuts.length === 0) {
      cutInfo.textContent = '未删点';
    } else {
      const names = state.cuts.map(c => cutCoords(shapeObj, c).desc);
      cutInfo.textContent = '已删去 ' + state.cuts.length + ' 点（' + names.join(' + ') + '）';
    }
    noteEl.textContent = explainResult(state.shape, state.cuts, comps.length);

    while (specEl.firstChild) specEl.removeChild(specEl.firstChild);
    const titleSpan = document.createElement('span');
    titleSpan.textContent = '当前图形单点去点谱：';
    specEl.appendChild(titleSpan);
    shapeObj.spectrum.forEach(item => {
      const chip = document.createElement('span');
      chip.className = 'cpl-chip';
      chip.textContent = item;
      specEl.appendChild(chip);
    });

    modeBtns.forEach(btn => {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.mode) === state.mode));
    });
    Array.from(shapesBar.children).forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.shape === state.shape));
    });

    while (quickBtns.firstChild) quickBtns.removeChild(quickBtns.firstChild);
    shapeObj.presets.forEach(pr => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cpl-btn';
      b.textContent = pr.label;
      b.addEventListener('click', () => {
        state.mode = pr.mode;
        state.cuts = pr.cuts.map(c => Object.assign({}, c));
        syncState();
        render();
      });
      quickBtns.appendChild(b);
    });
  }

  function locateNearest(clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    const sx = (clientX - rect.left) * (560 / rect.width);
    const sy = (clientY - rect.top) * (270 / rect.height);
    const shapeObj = SHAPES[state.shape];

    let bestV = null;
    let bestVD = 18;
    shapeObj.verts.forEach(v => {
      if (v.hidden) return;
      const d = Math.hypot(v.x - sx, v.y - sy);
      if (d < bestVD) {
        bestVD = d;
        bestV = { kind: 'vert', vid: v.id, x: v.x, y: v.y };
      }
    });
    if (bestV) return bestV;

    let bestE = null;
    let bestED = 26;
    shapeObj.edges.forEach((edge, ei) => {
      const steps = 80;
      for (let i = 2; i <= steps - 2; i++) {
        const t = i / steps;
        const pt = evalEdge(shapeObj, edge, t);
        const d = Math.hypot(pt.x - sx, pt.y - sy);
        if (d < bestED) {
          bestED = d;
          bestE = { kind: 'edge', ei, t, x: pt.x, y: pt.y };
        }
      }
    });
    return bestE;
  }

  function sameCut(a, b) {
    if (a.kind !== b.kind) return false;
    if (a.kind === 'vert') return a.vid === b.vid;
    return a.ei === b.ei && Math.abs(a.t - b.t) < 0.04;
  }

  function syncState() {
    if (mm && mm.state) {
      mm.state.cutPointLab = { shape: state.shape, mode: state.mode, cuts: state.cuts };
    }
  }

  Object.entries(SHAPES).forEach(([key, obj]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cpl-btn';
    b.dataset.shape = key;
    b.textContent = obj.label;
    b.addEventListener('click', () => {
      state.shape = key;
      state.mode = 1;
      state.cuts = obj.defaultCuts.map(c => Object.assign({}, c));
      hoverPt = null;
      syncState();
      render();
    });
    shapesBar.appendChild(b);
  });

  modeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const nextMode = Number(btn.dataset.mode);
      state.mode = nextMode;
      if (state.cuts.length > nextMode) state.cuts = state.cuts.slice(0, nextMode);
      syncState();
      render();
    });
  });

  clearBtn.addEventListener('click', () => {
    state.cuts = [];
    syncState();
    render();
  });

  svg.addEventListener('pointermove', e => {
    const hit = locateNearest(e.clientX, e.clientY);
    const changed = (!hit !== !hoverPt) || (hit && hoverPt && (Math.abs(hit.x - hoverPt.x) > 1 || Math.abs(hit.y - hoverPt.y) > 1));
    hoverPt = hit;
    if (changed) render();
  });

  svg.addEventListener('pointerleave', () => {
    if (hoverPt) {
      hoverPt = null;
      render();
    }
  });

  svg.addEventListener('click', e => {
    const hit = locateNearest(e.clientX, e.clientY);
    if (!hit) return;
    const cut = hit.kind === 'vert' ? { kind: 'vert', vid: hit.vid } : { kind: 'edge', ei: hit.ei, t: hit.t };
    const existing = state.cuts.findIndex(c => sameCut(c, cut));
    if (existing >= 0) {
      state.cuts.splice(existing, 1);
    } else if (state.mode === 1) {
      state.cuts = [cut];
    } else {
      if (state.cuts.length >= 2) state.cuts.shift();
      state.cuts.push(cut);
    }
    syncState();
    render();
  });

  if (mm && typeof mm.on === 'function') {
    mm.on('restore', () => {
      const saved = mm.state && mm.state.cutPointLab;
      if (saved && SHAPES[saved.shape]) {
        state = {
          shape: saved.shape,
          mode: saved.mode === 2 ? 2 : 1,
          cuts: Array.isArray(saved.cuts) ? saved.cuts : []
        };
        render();
      }
    });
  }

  render();
})();
</script>
```

## 迁移启发

让学习者选择故障位置，自动重算网络可达性。为容易漏掉的关键位置提供快捷入口，说明一次实验能排除什么、还不能证明什么。
