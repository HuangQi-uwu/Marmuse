# 三维空间 · 球极投影

## 教学意图

转动观察视角，检查球面点和像点的坐标是否改变。再改变纬度，比较南极、赤道和靠近北极时的像，借助纬圈和像圆观察区域之间的对应。

## 完整示例

```html
<style>
.sg-root{font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--mm-ink,#1e293b);background:var(--mm-pane,#f8fafc);border:1px solid var(--mm-line,#cbd5e1);border-radius:10px;padding:14px;display:flex;flex-direction:column;gap:12px}
.sg-top{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between}
.sg-presets{display:flex;flex-wrap:wrap;gap:6px}
.sg-btn{appearance:none;border:1px solid var(--mm-line,#cbd5e1);background:var(--mm-paper,#ffffff);color:var(--mm-ink,#1e293b);padding:5px 10px;border-radius:7px;font-size:13px;cursor:pointer}
.sg-btn:hover{border-color:var(--mm-accent,#2563eb)}
.sg-checks{display:flex;flex-wrap:wrap;gap:12px;font-size:13px;color:var(--mm-text-2,#475569)}
.sg-checks label{display:inline-flex;align-items:center;gap:5px;cursor:pointer}
.sg-stage{width:100%;background:var(--mm-paper,#ffffff);border:1px solid var(--mm-line,#cbd5e1);border-radius:8px;overflow:hidden;position:relative}
.sg-cv{display:block;width:100%;height:auto;aspect-ratio:680/350;cursor:grab;touch-action:none}
.sg-cv:active{cursor:grabbing}
.sg-controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px 14px}
.sg-field{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--mm-text-2,#475569)}
.sg-fhead{display:flex;justify-content:space-between;gap:6px}
.sg-val{font-variant-numeric:tabular-nums;font-weight:600;color:var(--mm-ink,#1e293b)}
.sg-field input[type=range]{width:100%;accent-color:var(--mm-accent,#2563eb)}
.sg-readout{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;font-size:13px;background:var(--mm-paper,#ffffff);border:1px solid var(--mm-line,#cbd5e1);border-radius:8px;padding:9px 11px}
.sg-cell{display:flex;flex-direction:column;gap:2px}
.sg-lbl{font-size:12px;color:var(--mm-text-2,#64748b)}
.sg-num{font-variant-numeric:tabular-nums;font-weight:600;color:var(--mm-ink,#1e293b)}
</style>
<div class="sg-root">
  <div class="sg-top">
    <div class="sg-presets">
      <button type="button" class="sg-btn" id="sg-p-south">南极 S (-90°)</button>
      <button type="button" class="sg-btn" id="sg-p-sh">南半球 (-35°)</button>
      <button type="button" class="sg-btn" id="sg-p-eq">赤道 (0°)</button>
      <button type="button" class="sg-btn" id="sg-p-nh">近北极 (+75°)</button>
      <button type="button" class="sg-btn" id="sg-p-reset">重置视角</button>
    </div>
    <div class="sg-checks">
      <label><input type="checkbox" id="sg-lat-ring" checked> 高亮纬圈及其像圆</label>
      <label><input type="checkbox" id="sg-south-disk" checked> 标出南半球→单位圆盘</label>
    </div>
  </div>
  <div class="sg-stage">
    <canvas class="sg-cv" id="sg-cv" width="680" height="350"></canvas>
  </div>
  <div class="sg-controls">
    <label class="sg-field">
      <span class="sg-fhead"><span>球面点纬度 φ</span><span class="sg-val" id="sg-phi-v">35°</span></span>
      <input type="range" id="sg-phi" min="-90" max="82" value="35">
    </label>
    <label class="sg-field">
      <span class="sg-fhead"><span>球面点经度 θ</span><span class="sg-val" id="sg-lon-v">40°</span></span>
      <input type="range" id="sg-lon" min="0" max="360" value="40">
    </label>
    <label class="sg-field">
      <span class="sg-fhead"><span>水平视角</span><span class="sg-val" id="sg-yaw-v">34°</span></span>
      <input type="range" id="sg-yaw" min="-180" max="180" value="34">
    </label>
    <label class="sg-field">
      <span class="sg-fhead"><span>俯仰视角</span><span class="sg-val" id="sg-pitch-v">22°</span></span>
      <input type="range" id="sg-pitch" min="6" max="68" value="22">
    </label>
  </div>
  <div class="sg-readout">
    <div class="sg-cell"><span class="sg-lbl">球面点 P = (x, y, z)</span><span class="sg-num" id="sg-out-p"></span></div>
    <div class="sg-cell"><span class="sg-lbl">平面像点 Q = π(P) = (u, v)</span><span class="sg-num" id="sg-out-q"></span></div>
    <div class="sg-cell"><span class="sg-lbl">区域对应</span><span class="sg-num" id="sg-out-zone"></span></div>
  </div>
</div>
<script>
(function(){
  var cv = document.getElementById('sg-cv');
  var ctx = cv.getContext('2d');
  var slPhi = document.getElementById('sg-phi');
  var slLon = document.getElementById('sg-lon');
  var slYaw = document.getElementById('sg-yaw');
  var slPitch = document.getElementById('sg-pitch');
  var vPhi = document.getElementById('sg-phi-v');
  var vLon = document.getElementById('sg-lon-v');
  var vYaw = document.getElementById('sg-yaw-v');
  var vPitch = document.getElementById('sg-pitch-v');
  var chkRing = document.getElementById('sg-lat-ring');
  var chkDisk = document.getElementById('sg-south-disk');
  var outP = document.getElementById('sg-out-p');
  var outQ = document.getElementById('sg-out-q');
  var outZone = document.getElementById('sg-out-zone');
  var D2R = Math.PI / 180;

  var st = { phi: 35, lon: 40, yaw: 34, pitch: 22, ring: true, disk: true };
  var dragging = false, lastX = 0, lastY = 0;

  function cssVar(name, fb){
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    return v ? v.trim() : fb;
  }

  function syncUI(){
    slPhi.value = String(st.phi);
    slLon.value = String(st.lon);
    slYaw.value = String(st.yaw);
    slPitch.value = String(st.pitch);
    chkRing.checked = st.ring;
    chkDisk.checked = st.disk;
    vPhi.textContent = st.phi + '°';
    vLon.textContent = st.lon + '°';
    vYaw.textContent = st.yaw + '°';
    vPitch.textContent = st.pitch + '°';
  }

  function saveState(){
    if (window.Marmuse && window.Marmuse.state) {
      window.Marmuse.state.stereo3d = { phi: st.phi, lon: st.lon, yaw: st.yaw, pitch: st.pitch, ring: st.ring, disk: st.disk };
    }
  }

  function project(x, y, z, W, H){
    var yaw = st.yaw * D2R;
    var pitch = st.pitch * D2R;
    var cy = Math.cos(yaw), sy = Math.sin(yaw);
    var cp = Math.cos(pitch), sp = Math.sin(pitch);
    var x1 = x * cy - y * sy;
    var y1 = x * sy + y * cy;
    var z1 = z;
    var depth = y1 * cp - z1 * sp;
    var up = y1 * sp + z1 * cp;
    var camD = 6.2;
    var f = 365;
    var k = f / Math.max(0.8, camD - depth);
    return { sx: W * 0.5 + x1 * k, sy: H * 0.52 - up * k, depth: depth, k: k };
  }

  function drawPolyline(pts, color, width, dash, W, H){
    if (pts.length < 2) return;
    ctx.beginPath();
    for (var i = 0; i < pts.length; i++) {
      var p = project(pts[i][0], pts[i][1], pts[i][2], W, H);
      if (i === 0) ctx.moveTo(p.sx, p.sy); else ctx.lineTo(p.sx, p.sy);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash || []);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawSphereCircle(latDeg, isBack, color, width, dash, W, H){
    var lat = latDeg * D2R;
    var r = Math.cos(lat), z = Math.sin(lat);
    var N = 72;
    for (var i = 0; i < N; i++) {
      var a0 = (i / N) * Math.PI * 2;
      var a1 = ((i + 1) / N) * Math.PI * 2;
      var am = 0.5 * (a0 + a1);
      var p0 = project(r * Math.cos(a0), r * Math.sin(a0), z, W, H);
      var p1 = project(r * Math.cos(a1), r * Math.sin(a1), z, W, H);
      var pm = project(r * Math.cos(am), r * Math.sin(am), z, W, H);
      if ((pm.depth < 0) === isBack) {
        ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(p1.sx, p1.sy);
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []); ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  }

  function drawMeridian(lonDeg, isBack, color, width, dash, W, H){
    var lon = lonDeg * D2R;
    var cl = Math.cos(lon), sl = Math.sin(lon);
    var N = 48;
    for (var i = 0; i < N; i++) {
      var t0 = -Math.PI / 2 + (i / N) * Math.PI;
      var t1 = -Math.PI / 2 + ((i + 1) / N) * Math.PI;
      var tm = 0.5 * (t0 + t1);
      var p0 = project(Math.cos(t0) * cl, Math.cos(t0) * sl, Math.sin(t0), W, H);
      var p1 = project(Math.cos(t1) * cl, Math.cos(t1) * sl, Math.sin(t1), W, H);
      var pm = project(Math.cos(tm) * cl, Math.cos(tm) * sl, Math.sin(tm), W, H);
      if ((pm.depth < 0) === isBack) {
        ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(p1.sx, p1.sy);
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []); ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  }

  function draw(){
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = cv.getBoundingClientRect();
    var W = 680, H = 350;
    if (rect.width > 0) {
      var tw = Math.round(rect.width * dpr);
      var th = Math.round((rect.width * H / W) * dpr);
      if (cv.width !== tw || cv.height !== th) { cv.width = tw; cv.height = th; }
    }
    ctx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);

    var paper = cssVar('--mm-paper', '#ffffff');
    var ink = cssVar('--mm-ink', '#1e293b');
    var muted = cssVar('--mm-text-2', '#64748b');
    var line = cssVar('--mm-line', '#cbd5e1');
    var accent = cssVar('--mm-accent', '#2563eb');
    var amber = '#d97706';
    var teal = '#0d9488';
    var red = '#dc2626';

    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, W, H);

    // Equatorial plane grid z = 0
    var G = 3;
    for (var g = -G; g <= G; g++) {
      var colG = g === 0 ? muted : line;
      var wG = g === 0 ? 1.1 : 0.7;
      drawPolyline([[g, -G, 0], [g, G, 0]], colG, wG, g === 0 ? [4, 4] : [], W, H);
      drawPolyline([[-G, g, 0], [G, g, 0]], colG, wG, g === 0 ? [4, 4] : [], W, H);
    }

    // Optional unit disk highlight on z = 0
    if (st.disk) {
      ctx.beginPath();
      for (var i = 0; i <= 72; i++) {
        var a = (i / 72) * Math.PI * 2;
        var pd = project(Math.cos(a), Math.sin(a), 0, W, H);
        if (i === 0) ctx.moveTo(pd.sx, pd.sy); else ctx.lineTo(pd.sx, pd.sy);
      }
      ctx.fillStyle = 'rgba(13,148,136,0.13)';
      ctx.fill();
    }

    // Sphere back wireframe
    var lats = [-60, -30, 30, 60];
    for (var li = 0; li < lats.length; li++) drawSphereCircle(lats[li], true, line, 0.9, [3, 3], W, H);
    for (var mi = 0; mi < 6; mi++) drawMeridian(mi * 30, true, line, 0.9, [3, 3], W, H);
    drawSphereCircle(0, true, teal, 1.8, [4, 3], W, H);

    // Point P and image Q
    var phi = st.phi * D2R;
    var lon = st.lon * D2R;
    var px = Math.cos(phi) * Math.cos(lon);
    var py = Math.cos(phi) * Math.sin(lon);
    var pz = Math.sin(phi);
    var denom = 1 - pz;
    var qu = px / denom;
    var qv = py / denom;
    var qNorm = Math.hypot(qu, qv);

    // Latitude circle image on z = 0
    if (st.ring && st.phi > -89) {
      var imgR = qNorm;
      if (imgR <= 4.8) {
        var ringPts = [];
        for (var ri = 0; ri <= 80; ri++) {
          var ra = (ri / 80) * Math.PI * 2;
          ringPts.push([imgR * Math.cos(ra), imgR * Math.sin(ra), 0]);
        }
        drawPolyline(ringPts, amber, 2.0, [6, 4], W, H);
      }
      drawSphereCircle(st.phi, true, amber, 1.8, [4, 4], W, H);
    }

    // Sphere front wireframe
    for (var lf = 0; lf < lats.length; lf++) drawSphereCircle(lats[lf], false, muted, 0.85, [], W, H);
    for (var mf = 0; mf < 6; mf++) drawMeridian(mf * 30, false, muted, 0.85, [], W, H);
    drawSphereCircle(0, false, teal, 2.2, [], W, H);
    if (st.ring && st.phi > -89) drawSphereCircle(st.phi, false, amber, 2.4, [], W, H);

    // Projection ray from N(0,0,1) through P to Q
    var pN = project(0, 0, 1, W, H);
    var pS = project(0, 0, -1, W, H);
    var pP = project(px, py, pz, W, H);

    var maxRayR = 3.9;
    var clipped = qNorm > maxRayR;
    var drawU = clipped ? (qu / qNorm) * maxRayR : qu;
    var drawV = clipped ? (qv / qNorm) * maxRayR : qv;
    var pQ = project(drawU, drawV, 0, W, H);

    // Draw ray from N to farthest of P and Q
    ctx.beginPath();
    ctx.moveTo(pN.sx, pN.sy);
    if (pz >= 0) {
      ctx.lineTo(pP.sx, pP.sy);
      ctx.lineTo(pQ.sx, pQ.sy);
    } else {
      ctx.lineTo(pQ.sx, pQ.sy);
      ctx.lineTo(pP.sx, pP.sy);
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // South pole S
    ctx.beginPath(); ctx.arc(pS.sx, pS.sy, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = teal; ctx.fill();
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = teal;
    ctx.textAlign = 'left';
    ctx.fillText('S(0,0,-1)', pS.sx + 7, pS.sy + 4);

    // North pole N (punctured hollow red circle)
    ctx.beginPath(); ctx.arc(pN.sx, pN.sy, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = paper; ctx.fill();
    ctx.strokeStyle = red; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillStyle = red;
    ctx.textAlign = 'left';
    ctx.fillText('N(0,0,1) 挖去', pN.sx + 9, pN.sy + 4);

    // Point P
    ctx.beginPath(); ctx.arc(pP.sx, pP.sy, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = amber; ctx.fill();
    ctx.strokeStyle = paper; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillStyle = ink;
    ctx.fillText('P', pP.sx + 8, pP.sy - 6);

    // Point Q (or direction arrow if far away)
    if (!clipped) {
      ctx.beginPath(); ctx.arc(pQ.sx, pQ.sy, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = accent; ctx.fill();
      ctx.strokeStyle = paper; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = accent;
      ctx.fillText('Q = π(P)', pQ.sx + 8, pQ.sy + 14);
    } else {
      var ang = Math.atan2(pQ.sy - pN.sy, pQ.sx - pN.sx);
      ctx.beginPath();
      ctx.moveTo(pQ.sx, pQ.sy);
      ctx.lineTo(pQ.sx - 10 * Math.cos(ang - 0.35), pQ.sy - 10 * Math.sin(ang - 0.35));
      ctx.lineTo(pQ.sx - 10 * Math.cos(ang + 0.35), pQ.sy - 10 * Math.sin(ang + 0.35));
      ctx.closePath(); ctx.fillStyle = accent; ctx.fill();
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillStyle = accent;
      ctx.textAlign = pQ.sx > W * 0.65 ? 'right' : 'left';
      ctx.fillText('Q 飞向远方 (‖Q‖=' + qNorm.toFixed(1) + ')', pQ.sx + (pQ.sx > W * 0.65 ? -8 : 8), Math.min(H - 12, Math.max(20, pQ.sy - 8)));
    }

    // Legend hint top-left
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = muted;
    ctx.textAlign = 'left';
    ctx.fillText('拖拽画面或调滑块旋转视角 · z=0 赤道平面', 12, 20);

    // Readout
    outP.textContent = '(' + px.toFixed(2) + ', ' + py.toFixed(2) + ', ' + pz.toFixed(2) + ')';
    outQ.textContent = '(' + qu.toFixed(2) + ', ' + qv.toFixed(2) + ')，‖Q‖ = ' + qNorm.toFixed(2);
    if (st.phi === -90) outZone.textContent = '南极 S → 平面原点 (0, 0)';
    else if (st.phi < 0) outZone.textContent = '南半球 → 单位开圆盘内部 (‖Q‖ < 1)';
    else if (st.phi === 0) outZone.textContent = '赤道 → 单位圆周 S¹ (不动点，‖Q‖ = 1)';
    else outZone.textContent = '北半球 → 单位圆盘外部 (‖Q‖ > 1，趋近北极时 → ∞)';
  }

  function setPreset(phi){
    st.phi = phi;
    syncUI(); saveState(); draw();
  }
  document.getElementById('sg-p-south').addEventListener('click', function(){ setPreset(-90); });
  document.getElementById('sg-p-sh').addEventListener('click', function(){ setPreset(-35); });
  document.getElementById('sg-p-eq').addEventListener('click', function(){ setPreset(0); });
  document.getElementById('sg-p-nh').addEventListener('click', function(){ setPreset(75); });
  document.getElementById('sg-p-reset').addEventListener('click', function(){ st.yaw = 34; st.pitch = 22; syncUI(); saveState(); draw(); });

  slPhi.addEventListener('input', function(){ st.phi = Number(slPhi.value); syncUI(); saveState(); draw(); });
  slLon.addEventListener('input', function(){ st.lon = Number(slLon.value); syncUI(); saveState(); draw(); });
  slYaw.addEventListener('input', function(){ st.yaw = Number(slYaw.value); syncUI(); saveState(); draw(); });
  slPitch.addEventListener('input', function(){ st.pitch = Number(slPitch.value); syncUI(); saveState(); draw(); });
  chkRing.addEventListener('change', function(){ st.ring = chkRing.checked; saveState(); draw(); });
  chkDisk.addEventListener('change', function(){ st.disk = chkDisk.checked; saveState(); draw(); });

  cv.addEventListener('pointerdown', function(e){
    dragging = true; lastX = e.clientX; lastY = e.clientY;
    if (cv.setPointerCapture) cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', function(e){
    if (!dragging) return;
    var dx = e.clientX - lastX;
    var dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    st.yaw = Math.round(((st.yaw + dx * 0.5 + 180) % 360 + 360) % 360 - 180);
    st.pitch = Math.max(6, Math.min(68, Math.round(st.pitch + dy * 0.4)));
    syncUI(); saveState(); draw();
  });
  function endDrag(){ dragging = false; }
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);

  window.addEventListener('resize', draw);
  if (window.Marmuse) {
    if (window.Marmuse.state && window.Marmuse.state.stereo3d) {
      var s = window.Marmuse.state.stereo3d;
      st.phi = s.phi; st.lon = s.lon; st.yaw = s.yaw; st.pitch = s.pitch;
      st.ring = s.ring; st.disk = s.disk;
    }
    window.Marmuse.on('theme', draw);
    window.Marmuse.on('restore', function(){
      if (window.Marmuse.state && window.Marmuse.state.stereo3d) {
        var s = window.Marmuse.state.stereo3d;
        st.phi = s.phi; st.lon = s.lon; st.yaw = s.yaw; st.pitch = s.pitch;
        st.ring = s.ring; st.disk = s.disk;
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

在相机投影或向量变换中区分观察方向与对象参数。让不同视图标出同一个点，需要时再显示轨迹、参考面或坐标。
