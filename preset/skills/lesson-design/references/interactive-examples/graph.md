# 动态图表 · 拓扑学家正弦曲线

## 教学意图

同一个集合为什么连通却不道路连通？先在极限线段上移动测试点、缩小邻域，再切换到道路视角，观察假设存在的道路为何无法留在连续性要求的窄带内。

## 完整示例

```html
<style>
.tsz-root {
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  color: var(--mm-ink, #1e293b);
  background: var(--mm-pane, #f8fafc);
  border: 1px solid var(--mm-line, #cbd5e1);
  border-radius: 12px;
  padding: 14px 16px;
  box-sizing: border-box;
  max-width: 100%;
}
.tsz-root * { box-sizing: border-box; }
.tsz-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-bottom: 10px;
}
.tsz-title {
  font-size: 15px;
  font-weight: 700;
  margin: 0;
}
.tsz-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.tsz-btn {
  appearance: none;
  border: 1px solid var(--mm-line, #cbd5e1);
  background: var(--mm-paper, #ffffff);
  color: var(--mm-ink, #1e293b);
  border-radius: 8px;
  padding: 5px 11px;
  font-size: 13px;
  cursor: pointer;
}
.tsz-btn:hover { border-color: var(--mm-accent, #2563eb); }
.tsz-btn:focus-visible {
  outline: 2px solid var(--mm-accent, #2563eb);
  outline-offset: 2px;
}
.tsz-btn[aria-pressed="true"] {
  background: var(--mm-accent, #2563eb);
  border-color: var(--mm-accent, #2563eb);
  color: #ffffff;
  font-weight: 600;
}
.tsz-canvas-box {
  background: var(--mm-paper, #ffffff);
  border: 1px solid var(--mm-line, #cbd5e1);
  border-radius: 10px;
  overflow: hidden;
  padding: 4px;
}
.tsz-canvas {
  width: 100%;
  height: 290px;
  display: block;
}
.tsz-controls {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  gap: 10px 16px;
  margin-top: 10px;
  padding: 10px 12px;
  background: var(--mm-paper, #ffffff);
  border: 1px solid var(--mm-line, #cbd5e1);
  border-radius: 10px;
}
.tsz-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
.tsz-field-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.tsz-val {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  color: var(--mm-accent, #2563eb);
}
.tsz-field input[type="range"] {
  width: 100%;
  margin: 0;
  accent-color: var(--mm-accent, #2563eb);
}
.tsz-play-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.tsz-readout {
  margin-top: 10px;
  padding: 10px 12px;
  background: var(--mm-paper, #ffffff);
  border: 1px solid var(--mm-line, #cbd5e1);
  border-radius: 10px;
  font-size: 13.5px;
  line-height: 1.55;
}
.tsz-readout strong {
  color: var(--mm-accent, #2563eb);
}
.tsz-hidden { display: none; }
</style>
<div class="tsz-root" role="region" aria-label="拓扑学家正弦曲线交互探针">
  <div class="tsz-top">
    <p class="tsz-title">拓扑学家正弦曲线 T = S ∪ L</p>
    <div class="tsz-tabs" role="group" aria-label="观察视角">
      <button type="button" class="tsz-btn" data-tab="nbhd" aria-pressed="true">视角一：邻域探测（为何连通）</button>
      <button type="button" class="tsz-btn" data-tab="path" aria-pressed="false">视角二：道路受阻（为何不道路连通）</button>
    </div>
  </div>
  <div class="tsz-canvas-box">
    <canvas class="tsz-canvas" aria-label="拓扑学家正弦曲线动态图像"></canvas>
  </div>
  <div class="tsz-controls" data-panel="nbhd">
    <label class="tsz-field">
      <span class="tsz-field-head"><span>x 轴窗口右边界 x_max</span><span class="tsz-val" data-out="xmax">0.31</span></span>
      <input type="range" data-in="zoom" min="0" max="100" value="30">
    </label>
    <label class="tsz-field">
      <span class="tsz-field-head"><span>极限段测试点 y₀</span><span class="tsz-val" data-out="y0">0.35</span></span>
      <input type="range" data-in="y0" min="-95" max="95" value="35">
    </label>
    <label class="tsz-field">
      <span class="tsz-field-head"><span>开邻域半径 ε</span><span class="tsz-val" data-out="eps">0.22</span></span>
      <input type="range" data-in="eps" min="6" max="45" value="22">
    </label>
  </div>
  <div class="tsz-controls tsz-hidden" data-panel="path">
    <label class="tsz-field">
      <span class="tsz-field-head"><span>沿曲线逼近末离时刻 t → t₀</span><span class="tsz-val" data-out="xt">x(t) = 0.082</span></span>
      <input type="range" data-in="prog" min="0" max="100" value="55">
    </label>
    <div class="tsz-field">
      <span class="tsz-field-head"><span>连续逼近演示</span><span class="tsz-val" data-out="yt">y(t) = 0.00</span></span>
      <div class="tsz-play-row">
        <button type="button" class="tsz-btn" data-action="play">演示逼近</button>
        <button type="button" class="tsz-btn" data-action="reset">重置位置</button>
      </div>
    </div>
  </div>
  <div class="tsz-readout" aria-live="polite"></div>
</div>
<script>
(() => {
  const root = document.currentScript.previousElementSibling;
  const canvas = root.querySelector('.tsz-canvas');
  const ctx = canvas.getContext('2d');
  const tabBtns = Array.from(root.querySelectorAll('[data-tab]'));
  const panelNbhd = root.querySelector('[data-panel="nbhd"]');
  const panelPath = root.querySelector('[data-panel="path"]');
  const inZoom = root.querySelector('[data-in="zoom"]');
  const inY0 = root.querySelector('[data-in="y0"]');
  const inEps = root.querySelector('[data-in="eps"]');
  const inProg = root.querySelector('[data-in="prog"]');
  const outXmax = root.querySelector('[data-out="xmax"]');
  const outY0 = root.querySelector('[data-out="y0"]');
  const outEps = root.querySelector('[data-out="eps"]');
  const outXt = root.querySelector('[data-out="xt"]');
  const outYt = root.querySelector('[data-out="yt"]');
  const playBtn = root.querySelector('[data-action="play"]');
  const resetBtn = root.querySelector('[data-action="reset"]');
  const readout = root.querySelector('.tsz-readout');

  const mm = window.Marmuse || null;
  let tab = 'nbhd';
  let playing = false;
  let pausedByHost = false;
  let rafId = 0;
  let lastTs = 0;

  function getColors() {
    const cs = getComputedStyle(root);
    const read = (v, fb) => (cs.getPropertyValue(v) || '').trim() || fb;
    return {
      paper: read('--mm-paper', '#ffffff'),
      ink: read('--mm-ink', '#1e293b'),
      text2: read('--mm-text-2', '#64748b'),
      line: read('--mm-line', '#cbd5e1'),
      accent: read('--mm-accent', '#2563eb')
    };
  }

  function getXMax() {
    const v = Number(inZoom.value) / 100;
    return Math.pow(10, -1.7 * v);
  }

  function getXt() {
    const p = Number(inProg.value) / 100;
    return 0.45 * Math.pow(0.05, p);
  }

  function drawCurve(toX, toY, xMax, colors) {
    const xDense = Math.min(xMax * 0.045, 0.018);
    const x0px = toX(0);
    const xDpx = toX(xDense);
    const yTop = toY(1);
    const yBot = toY(-1);

    ctx.save();
    ctx.fillStyle = 'rgba(37, 99, 235, 0.22)';
    ctx.fillRect(x0px, yTop, Math.max(2, xDpx - x0px), yBot - yTop);
    ctx.restore();

    const uMin = 1 / xMax;
    const uMax = Math.min(1 / Math.max(xDense, 0.004), uMin + 340);
    const step = 0.08;
    ctx.save();
    ctx.beginPath();
    let started = false;
    for (let u = uMin; u <= uMax; u += step) {
      const x = 1 / u;
      const y = Math.sin(u);
      const px = toX(x);
      const py = toY(y);
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 1.9;
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(280, canvas.clientWidth || 520);
    const cssH = 290;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = getColors();
    ctx.fillStyle = colors.paper;
    ctx.fillRect(0, 0, cssW, cssH);

    const padL = 46, padR = 18, padT = 20, padB = 32;
    const plotW = cssW - padL - padR;
    const plotH = cssH - padT - padB;

    const xMax = tab === 'nbhd' ? getXMax() : 0.48;
    const xMin = -0.15 * xMax;
    const yMin = -1.28;
    const yMax = 1.28;

    const toX = x => padL + ((x - xMin) / (xMax - xMin)) * plotW;
    const toY = y => padT + ((yMax - y) / (yMax - yMin)) * plotH;

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    if (tab === 'path') {
      const xt = getXt();
      ctx.fillStyle = 'rgba(16, 185, 129, 0.13)';
      ctx.fillRect(padL, toY(0.5), plotW, toY(-0.5) - toY(0.5));
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, toY(0.5));
      ctx.lineTo(padL + plotW, toY(0.5));
      ctx.moveTo(padL, toY(-0.5));
      ctx.lineTo(padL + plotW, toY(-0.5));
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(234, 88, 12, 0.08)';
      ctx.fillRect(toX(0), padT, toX(xt) - toX(0), plotH);
    }

    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, toY(0));
    ctx.lineTo(padL + plotW, toY(0));
    ctx.moveTo(toX(0), padT);
    ctx.lineTo(toX(0), padT + plotH);
    ctx.stroke();

    drawCurve(toX, toY, xMax, colors);

    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(toX(0), toY(-1));
    ctx.lineTo(toX(0), toY(1));
    ctx.stroke();

    if (tab === 'nbhd') {
      const y0 = Number(inY0.value) / 100;
      const eps = Number(inEps.value) / 100;
      outXmax.textContent = xMax.toFixed(3);
      outY0.textContent = y0.toFixed(2);
      outEps.textContent = eps.toFixed(2);

      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const ang = (i / 96) * Math.PI * 2;
        const px = toX(eps * Math.cos(ang));
        const py = toY(y0 + eps * Math.sin(ang));
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(220, 38, 38, 0.11)';
      ctx.fill();
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();

      const theta0 = Math.asin(Math.max(-1, Math.min(1, y0)));
      const witnesses = [];
      for (let n = 1; n <= 400; n++) {
        const xn = 1 / (theta0 + 2 * n * Math.PI);
        if (xn > 0 && xn < eps) {
          witnesses.push({ n, x: xn });
          if (witnesses.length >= 12) break;
        }
      }

      witnesses.forEach((w, idx) => {
        if (w.x > xMax) return;
        ctx.fillStyle = idx === 0 ? '#dc2626' : '#059669';
        ctx.beginPath();
        ctx.arc(toX(w.x), toY(y0), idx === 0 ? 4.8 : 3.2, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.fillStyle = '#ea580c';
      ctx.strokeStyle = colors.paper;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(toX(0), toY(y0), 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (witnesses.length) {
        const w0 = witnesses[0];
        readout.textContent = '';
        const s1 = document.createElement('strong');
        s1.textContent = '已找到邻域内曲线点：';
        readout.appendChild(s1);
        readout.appendChild(document.createTextNode(
          '取 n = ' + w0.n + '，点 x_n = 1/(arcsin(' + y0.toFixed(2) + ') + 2nπ) ≈ ' + w0.x.toFixed(4) +
          ' < ε = ' + eps.toFixed(2) + '，且 sin(1/x_n) = ' + y0.toFixed(2) +
          '。图中红绿圆点均落在开圆盘 B_ε(0, y₀) 内（因横纵比例不同，欧氏圆盘在画布上显为椭圆）。无论 ε 多小，邻域内都有无穷多点来自 S，故 L ⊆ S̄，T 连通。'
        ));
      }
    } else {
      const xt = getXt();
      const yt = Math.sin(1 / xt);
      outXt.textContent = 'x(t) = ' + xt.toFixed(4);
      outYt.textContent = 'y(t) = ' + yt.toFixed(2);

      const n = Math.floor((1 / xt + Math.PI / 2) / (2 * Math.PI)) + 1;
      const u1 = 1 / (2 * n * Math.PI + Math.PI / 2);
      const u2 = 1 / (2 * n * Math.PI - Math.PI / 2);

      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(toX(u1), toY(1), 5, 0, Math.PI * 2);
      ctx.arc(toX(u2), toY(-1), 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#059669';
      ctx.strokeStyle = colors.paper;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(toX(xt), toY(yt), 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.arc(toX(0), toY(0), 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#059669';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText('|y - y(t₀)| < 1/2', padL + plotW - 116, toY(0.5) + 15);
      ctx.fillStyle = '#dc2626';
      ctx.fillText('(u₁, +1)', Math.min(toX(u1) + 8, padL + plotW - 58), toY(1) + 4);
      ctx.fillText('(u₂, -1)', Math.min(toX(u2) + 8, padL + plotW - 58), toY(-1) + 4);

      readout.textContent = '';
      const s1 = document.createElement('strong');
      s1.textContent = '区间 (0, x(t)] 内必然失控：';
      readout.appendChild(s1);
      readout.appendChild(document.createTextNode(
        '当前 x(t) ≈ ' + xt.toFixed(4) + '，取 n = ' + n + ' 即得 u₁ ≈ ' + u1.toFixed(4) + '（y = +1）与 u₂ ≈ ' + u2.toFixed(4) +
        '（y = -1）均严格小于 x(t)。按介值定理，道路在 (t₀, t) 内必经过这两个红点，纵坐标落差达 2，直接冲破绿色带 |y - y(t₀)| < 1/2，与连续性矛盾。'
      ));
    }

    ctx.restore();

    ctx.fillStyle = colors.text2;
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('1', padL - 8, toY(1) + 4);
    ctx.fillText('0', padL - 8, toY(0) + 4);
    ctx.fillText('-1', padL - 8, toY(-1) + 4);
    ctx.textAlign = 'center';
    ctx.fillText('0', toX(0), padT + plotH + 18);
    ctx.fillText((xMax / 2).toFixed(2), toX(xMax / 2), padT + plotH + 18);
    ctx.fillText(xMax.toFixed(2), toX(xMax), padT + plotH + 18);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ea580c';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('L', toX(0) - 16, toY(1) - 4);
    ctx.fillStyle = colors.accent;
    ctx.fillText('S: y = sin(1/x)', toX(xMax * 0.56), padT + 14);
  }

  function setTab(next) {
    tab = next;
    if (tab !== 'path') stopPlay();
    tabBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
    panelNbhd.classList.toggle('tsz-hidden', tab !== 'nbhd');
    panelPath.classList.toggle('tsz-hidden', tab !== 'path');
    syncState();
    draw();
  }

  function stopPlay() {
    playing = false;
    playBtn.textContent = '演示逼近';
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function tick(ts) {
    if (!playing || pausedByHost) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.08, (ts - lastTs) / 1000);
    lastTs = ts;
    let v = Number(inProg.value) + dt * 16;
    if (v >= 100) {
      inProg.value = '100';
      draw();
      stopPlay();
      return;
    }
    inProg.value = String(v);
    draw();
    rafId = requestAnimationFrame(tick);
  }

  function syncState() {
    if (mm && mm.state) {
      mm.state.topologistSine = {
        tab,
        zoom: inZoom.value,
        y0: inY0.value,
        eps: inEps.value,
        prog: inProg.value
      };
    }
  }

  tabBtns.forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  [inZoom, inY0, inEps, inProg].forEach(inp => {
    inp.addEventListener('input', () => {
      if (inp === inProg && playing) stopPlay();
      syncState();
      draw();
    });
  });

  playBtn.addEventListener('click', () => {
    if (playing) {
      stopPlay();
      return;
    }
    if (Number(inProg.value) >= 98) inProg.value = '0';
    playing = true;
    lastTs = 0;
    playBtn.textContent = '暂停';
    rafId = requestAnimationFrame(tick);
  });

  resetBtn.addEventListener('click', () => {
    stopPlay();
    inProg.value = '20';
    syncState();
    draw();
  });

  window.addEventListener('resize', draw);
  if (mm && typeof mm.on === 'function') {
    mm.on('theme', draw);
    mm.on('pause', () => {
      pausedByHost = true;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    });
    mm.on('resume', () => {
      pausedByHost = false;
      if (playing) {
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    });
    mm.on('restore', () => {
      const s = mm.state && mm.state.topologistSine;
      if (s) {
        if (s.zoom !== undefined) inZoom.value = s.zoom;
        if (s.y0 !== undefined) inY0.value = s.y0;
        if (s.eps !== undefined) inEps.value = s.eps;
        if (s.prog !== undefined) inProg.value = s.prog;
        setTab(s.tab === 'path' ? 'path' : 'nbhd');
      }
    });
  }

  draw();
})();
</script>
```

## 迁移启发

分析收敛或稳定性时，让读者既能改变容许误差，也能找到突破误差界的具体对象。用计算得到的见证点解释结论，避免把有限分辨率的图像当成证明。
