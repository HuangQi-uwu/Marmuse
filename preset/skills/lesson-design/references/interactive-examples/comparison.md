# 并排对照 · 圆周接缝与逆映射

## 教学意图

把半开区间 [0, 2π) 卷成圆周。比较普通点与接缝点附近的小开弧，观察逆映射把相邻点送到哪里。再缩小接缝处的邻域，检验为什么区间中的开集 [0, 1) 的像并不开放。

## 完整示例

```html
<style>
.ct-root{font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--mm-ink,#1e293b);background:var(--mm-pane,#f8fafc);border:1px solid var(--mm-line,#cbd5e1);border-radius:10px;padding:14px;display:flex;flex-direction:column;gap:12px}
.ct-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.ct-tabs{display:flex;flex-wrap:wrap;gap:6px}
.ct-btn{appearance:none;border:1px solid var(--mm-line,#cbd5e1);background:var(--mm-paper,#ffffff);color:var(--mm-ink,#1e293b);padding:6px 11px;border-radius:7px;font-size:13px;cursor:pointer;line-height:1.2}
.ct-btn:hover{border-color:var(--mm-accent,#2563eb)}
.ct-btn.active{background:var(--mm-accent,#2563eb);color:#ffffff;border-color:var(--mm-accent,#2563eb)}
.ct-canvas-wrap{width:100%;background:var(--mm-paper,#ffffff);border:1px solid var(--mm-line,#cbd5e1);border-radius:8px;overflow:hidden}
.ct-canvas{display:block;width:100%;height:auto;aspect-ratio:680/300}
.ct-controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px 14px;align-items:center}
.ct-field{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--mm-text-2,#475569)}
.ct-field-head{display:flex;justify-content:space-between;align-items:center;gap:6px}
.ct-val{font-variant-numeric:tabular-nums;color:var(--mm-ink,#1e293b);font-weight:600}
.ct-field input[type=range]{width:100%;accent-color:var(--mm-accent,#2563eb)}
.ct-quick{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.ct-status{font-size:13px;line-height:1.5;padding:9px 11px;border-radius:7px;background:var(--mm-paper,#ffffff);border-left:3px solid var(--mm-accent,#2563eb);color:var(--mm-ink,#1e293b)}
.ct-status.warn{border-left-color:#dc2626}
.ct-hidden{display:none}
</style>
<div class="ct-root">
  <div class="ct-bar">
    <div class="ct-tabs" role="tablist" aria-label="观察模式">
      <button type="button" class="ct-btn active" id="ct-mode-open">检验 f([0, 1)) 非开集</button>
      <button type="button" class="ct-btn" id="ct-mode-pull">观察圆周开弧的拉回撕裂</button>
    </div>
    <div class="ct-quick" id="ct-quick-wrap">
      <button type="button" class="ct-btn" id="ct-pt-mid">移到普通点 π/2</button>
      <button type="button" class="ct-btn" id="ct-pt-seam">移到接缝点 (1, 0)</button>
    </div>
  </div>
  <div class="ct-canvas-wrap">
    <canvas class="ct-canvas" id="ct-cv" width="680" height="300"></canvas>
  </div>
  <div class="ct-controls">
    <label class="ct-field">
      <span class="ct-field-head"><span>卷绕程度 (线段 → S¹)</span><span class="ct-val" id="ct-wrap-v">100%</span></span>
      <input type="range" id="ct-wrap" min="0" max="100" value="100">
    </label>
    <label class="ct-field">
      <span class="ct-field-head"><span>圆周邻域半径 ε</span><span class="ct-val" id="ct-eps-v">0.55</span></span>
      <input type="range" id="ct-eps" min="12" max="110" value="55">
    </label>
    <label class="ct-field ct-hidden" id="ct-theta-box">
      <span class="ct-field-head"><span>检测点辐角 θ</span><span class="ct-val" id="ct-theta-v">0.00 rad</span></span>
      <input type="range" id="ct-theta" min="0" max="628" value="0">
    </label>
  </div>
  <div class="ct-status warn" id="ct-status"></div>
</div>
<script>
(function(){
  var cv = document.getElementById('ct-cv');
  var ctx = cv.getContext('2d');
  var btnOpen = document.getElementById('ct-mode-open');
  var btnPull = document.getElementById('ct-mode-pull');
  var quickWrap = document.getElementById('ct-quick-wrap');
  var btnMid = document.getElementById('ct-pt-mid');
  var btnSeam = document.getElementById('ct-pt-seam');
  var slWrap = document.getElementById('ct-wrap');
  var slEps = document.getElementById('ct-eps');
  var slTheta = document.getElementById('ct-theta');
  var boxTheta = document.getElementById('ct-theta-box');
  var vWrap = document.getElementById('ct-wrap-v');
  var vEps = document.getElementById('ct-eps-v');
  var vTheta = document.getElementById('ct-theta-v');
  var statusEl = document.getElementById('ct-status');
  var TWO_PI = Math.PI * 2;
  var state = { mode: 'open', wrap: 100, eps: 55, theta: 0 };

  function cssVar(name, fb){
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    return v ? v.trim() : fb;
  }

  function syncUI(){
    btnOpen.classList.toggle('active', state.mode === 'open');
    btnPull.classList.toggle('active', state.mode === 'pull');
    boxTheta.classList.toggle('ct-hidden', state.mode !== 'pull');
    quickWrap.classList.toggle('ct-hidden', state.mode !== 'pull');
    slWrap.value = String(state.wrap);
    slEps.value = String(state.eps);
    slTheta.value = String(state.theta);
    vWrap.textContent = state.wrap + '%';
    vEps.textContent = (state.eps / 100).toFixed(2);
    vTheta.textContent = (state.theta / 100).toFixed(2) + ' rad';
  }

  function saveState(){
    if (window.Marmuse && window.Marmuse.state) {
      window.Marmuse.state.circleTear = { mode: state.mode, wrap: state.wrap, eps: state.eps, theta: state.theta };
    }
  }

  function curvePoint(t, w, cx, cy, R){
    var u = t - Math.PI;
    var x0, y0;
    if (w < 0.002) {
      x0 = 0;
      y0 = -R * u;
    } else {
      var Rw = R / w;
      x0 = -R + Rw * (1 - Math.cos(w * u));
      y0 = -Rw * Math.sin(w * u);
      var xLeft = -R;
      var xRight = -R + Rw * (1 - Math.cos(w * Math.PI));
      x0 -= (xLeft + xRight) * 0.5;
    }
    var maxY = w < 0.002 ? R * Math.PI : (w < 0.5 ? (R / w) * Math.sin(w * Math.PI) : R / w);
    var sc = Math.min(1, 96 / Math.max(maxY, R));
    return { x: cx + x0 * sc, y: cy - y0 * sc, sc: sc };
  }

  function drawArcSeg(t1, t2, w, cx, cy, R, color, width){
    if (t2 <= t1) return;
    var steps = Math.max(12, Math.ceil((t2 - t1) * 28));
    ctx.beginPath();
    for (var i = 0; i <= steps; i++) {
      var t = t1 + (t2 - t1) * (i / steps);
      var p = curvePoint(t, w, cx, cy, R);
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  function draw(){
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = cv.getBoundingClientRect();
    var W = 680, H = 300;
    if (rect.width > 0) {
      var targetW = Math.round(rect.width * dpr);
      var targetH = Math.round((rect.width * H / W) * dpr);
      if (cv.width !== targetW || cv.height !== targetH) {
        cv.width = targetW;
        cv.height = targetH;
      }
    }
    ctx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);

    var paper = cssVar('--mm-paper', '#ffffff');
    var ink = cssVar('--mm-ink', '#1e293b');
    var muted = cssVar('--mm-text-2', '#64748b');
    var line = cssVar('--mm-line', '#cbd5e1');
    var accent = cssVar('--mm-accent', '#2563eb');
    var teal = '#0d9488';
    var red = '#dc2626';
    var amber = '#d97706';

    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, W, H);

    var w = state.wrap / 100;
    var eps = state.eps / 100;
    var delta = 2 * Math.asin(Math.min(0.99, eps / 2));
    var theta = state.theta / 100;

    // Divider
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(350, 18); ctx.lineTo(350, 282); ctx.stroke();
    ctx.setLineDash([]);

    // Titles
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.fillText('原空间 X = [0, 2π)', 175, 28);
    ctx.fillText('像空间 S¹ (f(t) = (cos t, sin t))', 515, 28);

    // Left: interval [0, 2pi)
    var lx0 = 36, lx1 = 314, ly = 156;
    function mapX(t){ return lx0 + (t / TWO_PI) * (lx1 - lx0); }

    // Base interval line
    ctx.strokeStyle = line;
    ctx.lineWidth = 4;
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(lx0, ly); ctx.lineTo(lx1, ly); ctx.stroke();

    // Ticks
    var ticks = [0, Math.PI/2, Math.PI, 1.5*Math.PI, TWO_PI];
    var labels = ['0', 'π/2', 'π', '3π/2', '2π'];
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = muted;
    ctx.textAlign = 'center';
    for (var i = 0; i < ticks.length; i++) {
      var tx = mapX(ticks[i]);
      ctx.strokeStyle = line;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(tx, ly + 6); ctx.lineTo(tx, ly + 12); ctx.stroke();
      ctx.fillText(labels[i], tx, ly + 26);
    }

    // Right: S1 curve
    var cx = 515, cy = 154, R = 82;
    drawArcSeg(0, TWO_PI, w, cx, cy, R, line, 3.5);

    if (state.mode === 'open') {
      // U = [0, 1)
      var uEnd = 1.0;
      // Left highlight U
      ctx.strokeStyle = teal;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(mapX(0), ly); ctx.lineTo(mapX(uEnd), ly); ctx.stroke();
      // Left red leaked interval (2pi - delta, 2pi)
      var redStart = Math.max(uEnd, TWO_PI - delta);
      ctx.strokeStyle = red;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(mapX(redStart), ly); ctx.lineTo(mapX(TWO_PI), ly); ctx.stroke();

      // Labels on left
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillStyle = teal;
      ctx.textAlign = 'left';
      ctx.fillText('开集 U = [0, 1)', mapX(0), ly - 24);
      ctx.fillStyle = red;
      ctx.textAlign = 'right';
      ctx.fillText('落在 U 外的原像', mapX(TWO_PI), ly - 24);
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillStyle = muted;
      ctx.fillText('(2π - ' + delta.toFixed(2) + ', 2π)', mapX(TWO_PI), ly - 10);

      // Open circle at t = 1
      ctx.beginPath(); ctx.arc(mapX(uEnd), ly, 4.5, 0, TWO_PI);
      ctx.fillStyle = paper; ctx.fill();
      ctx.strokeStyle = teal; ctx.lineWidth = 2; ctx.stroke();

      // Right: f(U) in teal
      drawArcSeg(0, uEnd, w, cx, cy, R, teal, 6);

      // Right: epsilon ball centered at f(0)
      var p0 = curvePoint(0, w, cx, cy, R);
      var ballR = eps * R * p0.sc;
      ctx.beginPath(); ctx.arc(p0.x, p0.y, ballR, 0, TWO_PI);
      ctx.fillStyle = 'rgba(217,119,6,0.12)'; ctx.fill();
      ctx.strokeStyle = amber; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);

      // Highlight leaked red arc inside epsilon ball (near 2pi)
      drawArcSeg(redStart, TWO_PI, w, cx, cy, R, red, 6.5);

      // Annotations on right
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillStyle = teal;
      var pMidU = curvePoint(0.55, w, cx, cy, R);
      ctx.textAlign = 'left';
      ctx.fillText('f(U)', pMidU.x + 10, pMidU.y - 6);

      ctx.fillStyle = red;
      var pLeak = curvePoint(TWO_PI - Math.min(delta * 0.55, 0.55), w, cx, cy, R);
      ctx.textAlign = 'left';
      ctx.fillText('越界弧 ∉ f(U)', Math.min(pLeak.x + 12, W - 96), Math.min(pLeak.y + 18, H - 14));

      statusEl.className = 'ct-status warn';
      statusEl.textContent = '在接缝 (1, 0) 处取半径 ε = ' + eps.toFixed(2) + ' 的圆盘邻域，它与 S¹ 的交在第四象限切出一段长 ' + delta.toFixed(2) + ' rad 的红弧，原像为 (2π - ' + delta.toFixed(2) + ', 2π)，其中各点均不属于 U。无论 ε 缩得多小红弧都不消失，故 f(U) 非开集，f⁻¹ 在 (1, 0) 不连续。';
    } else {
      // Pullback mode: arc centered at theta of angular half-width delta
      var a1 = theta - delta;
      var a2 = theta + delta;
      var split = (a1 < 0 || a2 > TWO_PI);
      var col = split ? red : accent;
      var segs = [];
      if (a1 < 0) {
        segs.push([0, Math.min(TWO_PI, a2)]);
        segs.push([Math.max(0, TWO_PI + a1), TWO_PI]);
      } else if (a2 > TWO_PI) {
        segs.push([a1, TWO_PI]);
        segs.push([0, Math.min(TWO_PI, a2 - TWO_PI)]);
      } else {
        segs.push([a1, a2]);
      }

      // Left highlight segments
      ctx.strokeStyle = col;
      ctx.lineWidth = 6.5;
      for (var s = 0; s < segs.length; s++) {
        ctx.beginPath(); ctx.moveTo(mapX(segs[s][0]), ly); ctx.lineTo(mapX(segs[s][1]), ly); ctx.stroke();
        drawArcSeg(segs[s][0], segs[s][1], w, cx, cy, R, col, 6.5);
      }

      // Point marker on left
      var pxL = mapX(theta);
      ctx.beginPath(); ctx.arc(pxL, ly, 5, 0, TWO_PI);
      ctx.fillStyle = ink; ctx.fill();
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.fillText(split ? '原像裂成两端两截！' : '原像是单段连通开区间', 175, ly - 28);

      // Epsilon ball around f(theta)
      var pT = curvePoint(theta, w, cx, cy, R);
      var bR = eps * R * pT.sc;
      ctx.beginPath(); ctx.arc(pT.x, pT.y, bR, 0, TWO_PI);
      ctx.fillStyle = split ? 'rgba(220,38,38,0.10)' : 'rgba(37,99,235,0.10)'; ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(pT.x, pT.y, 4.5, 0, TWO_PI);
      ctx.fillStyle = ink; ctx.fill();

      statusEl.className = split ? 'ct-status warn' : 'ct-status';
      statusEl.textContent = split
        ? '圆周上包含接缝 (1, 0) 的单一连通开弧，经 f⁻¹ 拉回 [0, 2π) 后在 0 与 2π 两端被彻底撕成两截——闭合的圆周无法在不撕裂的情况下展开成半开区间。'
        : '当前检测点远离接缝 (1, 0)（θ = ' + theta.toFixed(2) + ' rad），圆周上的整段小开弧被 f⁻¹ 拉回成 [0, 2π) 内一段完整的连通开区间。试着把点滑向接缝 (1, 0)。';
    }

    // Endpoints of [0, 2pi): solid at 0, hollow at 2pi (both sides)
    ctx.beginPath(); ctx.arc(lx0, ly, 5, 0, TWO_PI); ctx.fillStyle = ink; ctx.fill();
    ctx.beginPath(); ctx.arc(lx1, ly, 5, 0, TWO_PI); ctx.fillStyle = paper; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.stroke();

    var rp0 = curvePoint(0, w, cx, cy, R);
    var rpEnd = curvePoint(TWO_PI, w, cx, cy, R);
    ctx.beginPath(); ctx.arc(rpEnd.x, rpEnd.y, 6, 0, TWO_PI); ctx.fillStyle = paper; ctx.fill(); ctx.strokeStyle = muted; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.beginPath(); ctx.arc(rp0.x, rp0.y, 4.2, 0, TWO_PI); ctx.fillStyle = ink; ctx.fill();
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = muted;
    ctx.textAlign = 'left';
    ctx.fillText('(1,0)', rp0.x + 9, rp0.y + 4);
  }

  btnOpen.addEventListener('click', function(){ state.mode = 'open'; syncUI(); saveState(); draw(); });
  btnPull.addEventListener('click', function(){ state.mode = 'pull'; syncUI(); saveState(); draw(); });
  btnMid.addEventListener('click', function(){ state.theta = 157; syncUI(); saveState(); draw(); });
  btnSeam.addEventListener('click', function(){ state.theta = 0; syncUI(); saveState(); draw(); });
  slWrap.addEventListener('input', function(){ state.wrap = Number(slWrap.value); syncUI(); saveState(); draw(); });
  slEps.addEventListener('input', function(){ state.eps = Number(slEps.value); syncUI(); saveState(); draw(); });
  slTheta.addEventListener('input', function(){ state.theta = Number(slTheta.value); syncUI(); saveState(); draw(); });

  window.addEventListener('resize', draw);
  if (window.Marmuse) {
    if (window.Marmuse.state && window.Marmuse.state.circleTear) {
      var s = window.Marmuse.state.circleTear;
      state.mode = s.mode || state.mode;
      if (typeof s.wrap === 'number') state.wrap = s.wrap;
      if (typeof s.eps === 'number') state.eps = s.eps;
      if (typeof s.theta === 'number') state.theta = s.theta;
    }
    window.Marmuse.on('theme', draw);
    window.Marmuse.on('restore', function(){
      if (window.Marmuse.state && window.Marmuse.state.circleTear) {
        var s = window.Marmuse.state.circleTear;
        state.mode = s.mode || state.mode;
        state.wrap = s.wrap;
        state.eps = s.eps;
        state.theta = s.theta;
        syncUI();
      }
      draw();
    });
  }
  syncUI();
  draw();
})();
</script>
```

## 迁移启发

在分段函数或角度编码中保留同一份输入，分别观察连续区间与接缝两侧。让学习者缩小观察范围，区分采样误差和真实跳变。
