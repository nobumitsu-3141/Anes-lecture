/* 図：古典的な循環平衡（右房圧と流量）
 *
 * 静脈還流曲線（store.eq.guyton）と心機能曲線（統合心拍出量曲線 store.eq.curve.points を右房圧–流量に投影したもの）、
 * その交点＝いまの平衡点（store.eq.point）を描く。
 * 切り替え「左房圧」では、左心の曲線（同じ点列を左房圧–流量に投影）と、
 * 静脈還流平面（store.eq.surface.co）をいまの右房圧で切った線を描く。
 *
 * 図は読むだけ。式は作り直さない（静脈還流曲線は guyton.vr、ひざは guyton.raPosOf のとおり）。
 * 約束は docs/UI.md と、第 2 版の store.eq の形。
 */
(function () {
  'use strict';
  var App = window.HemoApp;

  var MLS = 60 / 1000;            // mL/秒 → L/分
  var GRID_LO = -12, GRID_HI = 48, GRID_ST = 0.1;   // 静脈還流曲線を表にする範囲（mmHg）
  var NOVAL = '—';
  var MIN_FONT = 11;              // 図の中の文字の下限（px）。入らない注記は小さくせずに省く

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function num(v) { return fin(v) ? v : 0; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  // 丸めて 0 になる負の値に符号を付けない（「−0.0」と出さない）
  function fmt(v, d) {
    if (!fin(v)) return NOVAL;
    var s = v.toFixed(d);
    if (parseFloat(s) === 0) s = s.replace('-', '');
    return s.replace('-', '−');
  }
  function now() { return (typeof performance !== 'undefined' ? performance : Date).now(); }
  // 幅に入らない文字列を省略記号で切る
  function fitText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    var t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  }
  function reducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }

  /* ---------- 曲線の下ごしらえ ---------- */

  // 点列 [[x, y], ...] を、x が増える向きの単調な 3 次補間で滑らかにする（x が単調でなければ折れ線のまま）。
  // 掃引の点は 11〜12 個なので、折れ線のままだと教科書の滑らかな曲線に見えない。
  function smoothMono(pts) {
    var n = pts.length, i;
    if (n < 3) return pts;
    for (i = 1; i < n; i++) if (!(pts[i][0] > pts[i - 1][0])) return pts;
    var dx = [], s = [], m = new Array(n);
    for (i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; s[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
    m[0] = s[0]; m[n - 1] = s[n - 2];
    for (i = 1; i < n - 1; i++) m[i] = s[i - 1] * s[i] <= 0 ? 0 : (s[i - 1] + s[i]) / 2;
    for (i = 0; i < n - 1; i++) {          // Fritsch–Carlson：行き過ぎ（こぶ）を作らない
      if (s[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      var a = m[i] / s[i], b = m[i + 1] / s[i], h = a * a + b * b;
      if (h > 9) { var tt = 3 / Math.sqrt(h); m[i] = tt * a * s[i]; m[i + 1] = tt * b * s[i]; }
    }
    var out = [], k, SUB = 10;
    for (i = 0; i < n - 1; i++) {
      for (k = 0; k < SUB; k++) {
        var u = k / SUB, u2 = u * u, u3 = u2 * u;
        var h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
        out.push([pts[i][0] + u * dx[i],
          h00 * pts[i][1] + h10 * dx[i] * m[i] + h01 * pts[i + 1][1] + h11 * dx[i] * m[i + 1]]);
      }
    }
    out.push(pts[n - 1]);
    return out;
  }

  // 統合心拍出量曲線の点から、横軸（rap か lap）と流量（co）の点列を作る。値の無い点は捨てる。
  function curveXY(points, xKey) {
    var out = [], i, p;
    if (!points || !points.length) return out;
    for (i = 0; i < points.length; i++) {
      p = points[i];
      if (p && fin(p[xKey]) && fin(p.co)) out.push([p[xKey], p.co]);
    }
    out.sort(function (a, b) { return a[0] - b[0]; });
    return out;
  }

  // 折れ線の x での値（範囲の外は null）
  function interpAt(pts, x) {
    if (!pts || pts.length < 2 || x < pts[0][0] || x > pts[pts.length - 1][0]) return null;
    for (var i = 1; i < pts.length; i++) {
      if (pts[i][0] >= x) {
        var a = pts[i - 1], b = pts[i], w = b[0] > a[0] ? (x - a[0]) / (b[0] - a[0]) : 0;
        return a[1] + (b[1] - a[1]) * w;
      }
    }
    return null;
  }

  /* 古典的な静脈還流曲線（体循環だけの式）。
   *   静脈還流 ＝ 平衡点の流量 −（raPos(右房圧) − raPos(平衡点の右房圧)）／静脈還流抵抗
   * 傾きは −1／静脈還流抵抗（guyton.rvr）、いまの平衡点を必ず通り、右房圧が 0 付近より低いと
   * 大静脈がつぶれて頭打ち（guyton.raPosOf）。補助循環が無ければ、流量 0 になる右房圧は
   * 平均体血管充満圧（guyton.pmsfSys）に一致する（静脈還流平面の切り口 guyton.vr とは別の線）。
   * 戻り値：{ f(右房圧) → L/分（0 で切らない）, zero：流量 0 の右房圧, plateau：頭打ちの高さ, rvrMin：mmHg·分/L } */
  function classicOf(g, pt) {
    if (!g || !fin(g.rvr) || !(g.rvr > 0) || !pt || !fin(pt.rap) || !fin(pt.co)) return null;
    var raf = typeof g.raPosOf === 'function' ? g.raPosOf : function (r) { return r > 0 ? r : 0; };
    var r0 = raf(pt.rap), k = MLS / g.rvr, co = pt.co;
    var f = function (rap) { return co - (raf(rap) - r0) * k; };
    // 流量 0 の右房圧：raPos(r) ＝ raPos(平衡点) ＋ 流量×抵抗（raPos は単調に増えるので二分法）
    var want = r0 + co / k, lo = -30, hi = 120, i, mid;
    if (raf(hi) < want) return null;
    for (i = 0; i < 60; i++) { mid = (lo + hi) / 2; if (raf(mid) < want) lo = mid; else hi = mid; }
    return { f: f, zero: (lo + hi) / 2, plateau: f(GRID_LO), rvrMin: g.rvr / MLS, co: co, rap: pt.rap };
  }

  /* 古典的な線は計算の値（HemoEq.guyton2d().classic。同じ式で、いまの平衡点を通る）を使う。
   * classic が無い（古い計算）か形が合わないときだけ、上の classicOf で代える。
   * plateau は図の表の左端（GRID_LO）での高さにそろえる（classic.plateau は −30 mmHg での値）。 */
  function classicFor(g, pt) {
    var c = g && g.classic;
    if (c && typeof c.f === 'function' && fin(c.zeroRap) && fin(c.rap) && fin(c.co) && fin(g.rvr) && g.rvr > 0) {
      return { f: c.f, zero: c.zeroRap, plateau: c.f(GRID_LO), rvrMin: g.rvr / MLS, co: c.co, rap: c.rap, fromCalc: true };
    }
    return classicOf(g, pt);
  }

  // 静脈還流曲線を固定の格子で表にする（曲線か平衡点が差し替わったときだけ）
  function vrTable(cl) {
    if (!cl) return null;
    var n = Math.round((GRID_HI - GRID_LO) / GRID_ST), t = new Float64Array(n + 1), i, v;
    for (i = 0; i <= n; i++) {
      v = cl.f(GRID_LO + i * GRID_ST);
      if (!fin(v)) return null;
      t[i] = v;
    }
    return t;
  }
  // 静脈還流平面をいまの右房圧で切った線（左房圧の格子）
  function sliceTable(surf, rap) {
    if (!surf || typeof surf.co !== 'function' || !fin(rap)) return null;
    var n = Math.round((GRID_HI - GRID_LO) / GRID_ST), t = new Float64Array(n + 1), i, v;
    for (i = 0; i <= n; i++) {
      v = surf.co(rap, GRID_LO + i * GRID_ST);
      if (!fin(v)) return null;
      t[i] = v;
    }
    return t;
  }
  function tableAt(t, x) {
    if (!t) return null;
    var u = (x - GRID_LO) / GRID_ST, k = Math.floor(u);
    if (k < 0 || k >= t.length - 1) return null;
    return t[k] + (t[k + 1] - t[k]) * (u - k);
  }
  function tablePts(t, xa, xb, yFloor) {
    var out = [], i, x, n = t ? t.length : 0;
    for (i = 0; i < n; i++) {
      x = GRID_LO + i * GRID_ST;
      if (x < xa - GRID_ST || x > xb + GRID_ST) continue;
      out.push([x, yFloor != null ? Math.max(t[i], yFloor) : t[i]]);
    }
    return out;
  }

  // ひざの位置：raPosOf の傾きが 0.5 になる右房圧（頭打ちの領域の境目の目安）
  function kneeOf(raf) {
    if (typeof raf !== 'function') return 0;
    for (var r = -12; r <= 10; r += 0.1) {
      var d = (raf(r + 0.05) - raf(r - 0.05)) / 0.1;
      if (fin(d) && d >= 0.5) return r;
    }
    return 0;
  }

  /* ---------- 平衡点と線の滑らかな追従（0.3〜0.5 秒） ---------- */

  var lastState = null;           // 試験用（読むだけ）
  var redrawQueued = false;
  function queueRedraw() {
    if (redrawQueued || typeof requestAnimationFrame === 'undefined' || !App || !App.redraw) return;
    redrawQueued = true;
    requestAnimationFrame(function () { redrawQueued = false; App.redraw(); });
  }

  // tgt（Float64Array か null）へ disp を近づける。戻り値は「まだ動いているか」
  function blendArr(S, key, tgt, k) {
    if (!tgt) { S[key] = null; return false; }
    var d = S[key];
    if (!d || d.length !== tgt.length || k >= 1) { S[key] = new Float64Array(tgt); return false; }
    var moving = false, i, diff;
    for (i = 0; i < tgt.length; i++) {
      diff = tgt[i] - d[i];
      d[i] += diff * k;
      if (diff > 0.004 || diff < -0.004) moving = true;
    }
    if (!moving) d.set(tgt);
    return moving;
  }
  function blendNum(o, key, v, k) {
    if (!fin(v)) { o[key] = null; return false; }
    if (!fin(o[key]) || k >= 1) { o[key] = v; return false; }
    var diff = v - o[key];
    o[key] += diff * k;
    if (Math.abs(diff) < 0.003) { o[key] = v; return false; }
    return true;
  }



  /* ---------- 注記の置き場所（線とも重ならない位置を選ぶ） ----------
   * plot-kit の note は注記どうしの重なりだけを避ける。教科書の図では線の上に文字が乗ると読みにくいので、
   * 描いた線（画面の座標の線分）も避ける。 */
  function makePlacer(p, ctx, th, fs) {
    var segs = [], rects = [];
    function segHit(s, r) {
      if (Math.max(s[0], s[2]) < r.x || Math.min(s[0], s[2]) > r.x + r.w || Math.max(s[1], s[3]) < r.y || Math.min(s[1], s[3]) > r.y + r.h) return false;
      var t0 = 0, t1 = 1, dx = s[2] - s[0], dy = s[3] - s[1];
      var P = [-dx, dx, -dy, dy], Q = [s[0] - r.x, r.x + r.w - s[0], s[1] - r.y, r.y + r.h - s[1]];
      for (var i = 0; i < 4; i++) {
        if (P[i] === 0) { if (Q[i] < 0) return false; continue; }
        var u = Q[i] / P[i];
        if (P[i] < 0) { if (u > t1) return false; if (u > t0) t0 = u; }
        else { if (u < t0) return false; if (u < t1) t1 = u; }
      }
      return true;
    }
    function overlap(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
    var ANCHOR_DIRS = { right: ['r', 'ur', 'dr', 'u', 'd', 'l'], above: ['u', 'ur', 'ul', 'r', 'l', 'd'], left: ['l', 'ul', 'dl', 'u', 'd', 'r'], below: ['d', 'dr', 'dl', 'r', 'l', 'u'] };
    var DIRS = { r: [1, 0], l: [-1, 0], u: [0, -1], d: [0, 1], ur: [0.75, -0.75], ul: [-0.75, -0.75], dr: [0.75, 0.75], dl: [-0.75, 0.75] };
    return {
      rects: rects,
      line: function (pts) {
        var prev = null, i, q;
        for (i = 0; i < (pts ? pts.length : 0); i++) {
          q = pts[i];
          if (!q || !isFinite(q[0]) || !isFinite(q[1])) { prev = null; continue; }
          var c = [p.X(q[0]), p.Y(q[1])];
          if (!prev) { prev = c; continue; }
          if (Math.abs(c[0] - prev[0]) + Math.abs(c[1] - prev[1]) > 2 || i === pts.length - 1) { segs.push([prev[0], prev[1], c[0], c[1]]); prev = c; }
        }
      },
      reserve: function (xv, yv, r) { var x = p.X(xv), y = p.Y(yv); rects.push({ x: x - r, y: y - r, w: r * 2, h: r * 2 }); },
      // 注記を置く。o: { dirs: ['ur', ...] か anchor, offset, size, color, weight, box, optional, far, leader }
      place: function (xv, yv, text, o) {
        o = o || {};
        var px = p.X(xv), py = p.Y(yv);
        if (!isFinite(px) || !isFinite(py)) return null;
        var size = Math.max(MIN_FONT, o.size || fs * 0.86);
        ctx.save();
        ctx.font = (o.weight ? o.weight + ' ' : '') + size + 'px ' + p.FONT_UI;
        var lines = String(text).split('\n'), tw = 0, li;
        for (li = 0; li < lines.length; li++) tw = Math.max(tw, ctx.measureText(lines[li]).width);
        var pad = size * 0.3, w = tw + pad * 2, lh = size * 1.25, h = lh * lines.length + pad;
        var dirs = o.dirs || ANCHOR_DIRS[o.anchor] || ['ur', 'r', 'u', 'ul', 'dr', 'l', 'd', 'dl'];
        var d1 = o.offset != null ? o.offset : size * 0.6, dists = o.far === false ? [d1] : o.near ? [d1, d1 + size * 1.1, d1 + size * 2.2]
          : o.wide ? [d1, d1 + size * 2.2, d1 + size * 4.5, d1 + size * 7, d1 + size * 10] : [d1, d1 + size * 2.2, d1 + size * 4.5];
        var best = null, bestPen = Infinity, k, j, m;
        for (k = 0; k < dists.length; k++) {
          for (j = 0; j < dirs.length; j++) {
            var dv = DIRS[dirs[j]], dd = dists[k];
            if (!dv) continue;
            var cx = px + dv[0] * dd, cy = py + dv[1] * dd;
            var x = dv[0] > 0 ? cx : dv[0] < 0 ? cx - w : cx - w / 2;
            var y = dv[1] > 0 ? cy : dv[1] < 0 ? cy - h : cy - h / 2;
            var r = { x: x, y: y, w: w, h: h }, pen = k * 3 + j * 0.5;
            // 枠からのはみ出しは、あとで内側へ押し込む（押し込む量が大きいほど不利）
            var ov = Math.max(0, p.x0 - r.x) + Math.max(0, r.x + r.w - p.x1) + Math.max(0, p.y1 - r.y) + Math.max(0, r.y + r.h - p.y0);
            if (ov > 0) {
              pen += 20 + ov * 4;
              r.x = clamp(r.x, p.x0, Math.max(p.x0, p.x1 - r.w)); r.y = clamp(r.y, p.y1, Math.max(p.y1, p.y0 - r.h));
            }
            var rHit = 0;
            for (m = 0; m < rects.length; m++) if (overlap(r, rects[m])) { pen += 400; rHit++; }
            if (o.noRect && rHit) continue;          // ほかの注記には重ねない（線にかかるのは許す）
            var hits = 0, ri = { x: r.x - 2, y: r.y - 2, w: r.w + 4, h: r.h + 4 };
            for (m = 0; m < segs.length && hits < 8; m++) if (segHit(segs[m], ri)) hits++;
            pen += hits * 60;
            if (pen < bestPen) { bestPen = pen; best = { r: r, k: k }; }
          }
          if (bestPen < 30) break;
        }
        // optional：線に 1 本でもかかるなら置かない。maxPen：ほかの注記に重なる（＋400）なら置かない
        if (!best || (o.optional && bestPen >= 60) || (o.maxPen != null && bestPen > o.maxPen)) { ctx.restore(); return null; }
        var R = best.r;
        // 枠の中へ押し込む
        if (R.x < p.x0) R.x = p.x0; if (R.x + R.w > p.x1) R.x = p.x1 - R.w;
        if (R.y < p.y1) R.y = p.y1; if (R.y + R.h > p.y0) R.y = p.y0 - R.h;
        rects.push(R);
        if (best.k > 0 && o.leader !== false) {
          var ex = clamp(px, R.x, R.x + R.w), ey = clamp(py, R.y, R.y + R.h);
          ctx.strokeStyle = o.color || th.ink2; ctx.globalAlpha = 0.7; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(ex, ey); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        if (o.box !== false) { ctx.fillStyle = th.paper; ctx.globalAlpha = 0.86; ctx.fillRect(R.x, R.y, R.w, R.h); ctx.globalAlpha = 1; }
        ctx.fillStyle = o.color || th.ink2; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        for (li = 0; li < lines.length; li++) ctx.fillText(lines[li], R.x + pad, R.y + pad / 2 + lh * (li + 0.5) + size * 0.04);
        ctx.restore();
        return R;
      }
    };
  }

  /* ---------- 描画 ---------- */

  function draw(ctx, env) {
    var th = env.theme, plot = env.plot, S = env.pointer, fs = env.fs, lw = env.lw;
    lastState = S;
    var store = env.store || {}, eq = store.eq || null;
    var lapMode = env.opts && env.opts.axis === 'lap';
    var g = eq && eq.guyton, pt = eq && eq.point, surf = eq && eq.surface;
    var cur = eq && eq.curve;
    var pts = cur && cur.points, pending = !!(cur && cur.pending);
    if (!pts && env.curve && env.curve.length) {                  // 第 1 版の形（store.curve）への備え
      pts = env.curve; pending = !!(store.curveInfo && store.curveInfo.pending);
    }
    var cyc = store.cycle || null, beat = env.beat || null;
    var ecmo = cyc && fin(cyc.ecmo) ? cyc.ecmo : beat && fin(beat.ecmo) ? beat.ecmo : 0;
    var assist = ecmo > 0.05;
    var snaps = env.snapshots || [];

    var eff = env.effective || {};
    // 平面の式が成り立たない状態（どこかの心腔が空に近い）
    var invalid = !!((surf && surf.valid === false) || (g && g.valid === false));

    /* --- 表の作り直し（差し替わったときだけ） --- */
    if (S.gObj !== g || S.gRap !== (pt && pt.rap) || S.gCo !== (pt && pt.co)) {
      S.gObj = g; S.gRap = pt && pt.rap; S.gCo = pt && pt.co;
      S.cl = classicFor(g, pt);
      S.vrT = vrTable(S.cl);
      S.knee = g ? kneeOf(g.raPosOf) : 0;
    }
    var sliceKey = surf && pt ? surf : null;
    if (S.sObj !== sliceKey || S.sRap !== (pt && pt.rap)) {
      S.sObj = sliceKey; S.sRap = pt && pt.rap;
      S.slT = sliceKey ? sliceTable(surf, pt.rap) : null;
    }
    if (S.cObj !== pts) {
      S.cObj = pts;
      S.cRap = smoothMono(curveXY(pts, 'rap'));
      S.cLap = smoothMono(curveXY(pts, 'lap'));
    }
    snaps.forEach(function (s, k) {
      var c = S['snap' + k] || (S['snap' + k] = {});
      var se = s && s.eq;
      if (c.src !== se) {
        c.src = se;
        c.cl = se ? classicFor(se.guyton, se.point) : null;
        c.vrT = vrTable(c.cl);
        c.slT = se && se.surface && se.point ? sliceTable(se.surface, se.point.rap) : null;
        var sp = se && se.curve && se.curve.points;
        c.cRap = smoothMono(curveXY(sp, 'rap'));
        c.cLap = smoothMono(curveXY(sp, 'lap'));
      }
    });

    /* --- 滑らかな追従 --- */
    var t = now(), D = S.disp || (S.disp = {});
    var dt = D.t ? clamp((t - D.t) / 1000, 0, 0.25) : 1;
    var k = env.exporting || reducedMotion() || !D.t ? 1 : 1 - Math.exp(-dt / 0.12);
    var moving = false;
    if (!env.exporting) D.t = t;
    // 書き出しでは、表示中の値ではなく目標の値で描く（動きの途中を残さない）
    var vrShow = S.vrT, slShow = S.slT, ptShow = pt ? { rap: pt.rap, lap: pt.lap, co: pt.co } : null;
    if (!env.exporting) {
      moving = blendArr(D, 'vr', S.vrT, k) || moving;
      moving = blendArr(D, 'sl', S.slT, k) || moving;
      if (pt) {
        moving = blendNum(D, 'rap', pt.rap, k) || moving;
        moving = blendNum(D, 'lap', pt.lap, k) || moving;
        moving = blendNum(D, 'co', pt.co, k) || moving;
        ptShow = { rap: D.rap, lap: D.lap, co: D.co };
      } else { D.rap = D.lap = D.co = null; }
      vrShow = D.vr; slShow = D.sl;
      if (moving) queueRedraw();
    }
    var ptOk = ptShow && fin(ptShow.co) && fin(lapMode ? ptShow.lap : ptShow.rap);

    /* --- 軸の範囲 --- */
    var cXY = lapMode ? S.cLap : S.cRap;
    var cl = S.cl;
    var pmsfSys = g && fin(g.pmsfSys) ? g.pmsfSys : null;
    // 印を置く点：静脈還流曲線が流量 0 になる右房圧（補助循環が無ければ平均体血管充満圧と一致する）
    var pmsf = cl && fin(cl.zero) ? cl.zero : null;
    var plateau = cl && fin(cl.plateau) ? cl.plateau : null;
    var xLo, xHi, yHi, i;
    var needX = 0, needY = 0, minX = 0;
    if (!lapMode) {
      needX = Math.max(pmsf || 0, ptOk ? ptShow.rap + 3 : 0);
      snaps.forEach(function (s, kk) { var c = S['snap' + kk]; if (c && c.cl && fin(c.cl.zero)) needX = Math.max(needX, c.cl.zero); });
      minX = -4;
      if (cXY.length) minX = Math.min(minX, cXY[0][0] - 0.5);
      xLo = -plot.autoMax(S, 'gxLo', -Math.max(minX, -10), 2, 4);
      xHi = plot.autoMax(S, 'gxHi', needX + 1.5, 2, 12);
      if (plateau != null) needY = plateau;
    } else {
      needX = Math.max(ptOk ? ptShow.lap * 1.5 : 0, ptOk ? ptShow.lap + 8 : 0, 18);
      snaps.forEach(function (s) { var sp = s.eq && s.eq.point; if (sp && fin(sp.lap)) needX = Math.max(needX, sp.lap + 8); });
      minX = 0;
      if (cXY.length) minX = Math.min(0, cXY[0][0] - 0.5);
      xLo = minX < 0 ? -plot.autoMax(S, 'lxLo', -Math.max(minX, -10), 2, 2) : 0;
      xHi = plot.autoMax(S, 'lxHi', needX, 5, 20);
      if (slShow) needY = Math.max(needY, tableAt(slShow, xLo) || 0);
    }
    if (ptOk) needY = Math.max(needY, ptShow.co);
    for (i = 0; i < cXY.length; i++) if (cXY[i][0] <= xHi) needY = Math.max(needY, cXY[i][1]);
    snaps.forEach(function (s, kk) {
      var sp = s.eq && s.eq.point, c = S['snap' + kk];
      if (sp && fin(sp.co)) needY = Math.max(needY, sp.co);
      if (!lapMode && c && c.cl && fin(c.cl.plateau)) needY = Math.max(needY, c.cl.plateau);
    });
    // 静脈還流の頭打ちが高すぎると、交点のあたりが下に押し込まれて読めない。心機能曲線と平衡点の 2.6 倍で頭を打つ
    var core = 0;
    if (ptOk) core = ptShow.co;
    for (i = 0; i < cXY.length; i++) if (cXY[i][0] <= xHi) core = Math.max(core, cXY[i][1]);
    snaps.forEach(function (s) { var sp = s.eq && s.eq.point; if (sp && fin(sp.co)) core = Math.max(core, sp.co); });
    var capY = Math.max(10, core * 2.6);
    yHi = plot.autoMax(S, lapMode ? 'lyHi' : 'gyHi', Math.min(needY, capY) * 1.14 + 0.2, 1, 6);

    /* --- 凡例 --- */
    var cAlpha = pending ? 0.35 : 1;
    var legend = [];
    if (!lapMode) legend.push({ text: '静脈還流曲線', color: th.vr, lw: lw * 1.7 });
    else legend.push({ text: '静脈還流平面の切り口', color: th.vr, lw: lw * 1.7 });
    legend.push({ text: lapMode ? '左心の曲線' : '心機能曲線', color: th.co, lw: lw * 1.7 });
    legend.push({ text: '平衡点', color: th.eq, marker: 'dot' });
    // 平衡点の軌跡（落ち着くまでの途中の点を細い線でつなぐ。3 次元の図の「軌跡」と同じ見せ方）。
    // 途中の点がいまの点から見て分かるほど離れているときだけ描き、凡例にも出す。
    var trail = eq && eq.trail, trailPts = null;
    // 枠が低いとき（4 枚表示の狭い画面など）は、補足として省く（凡例の行が増えて図の本体が縮むため）
    if (!env.exporting && env.h >= 280 && trail && trail.length > 1 && ptOk) {
      var tn0 = Math.min(16, trail.length), tp = [], far = 0;
      for (i = trail.length - tn0; i < trail.length; i++) {
        var q0 = trail[i];
        if (!q0 || !fin(q0.co) || !fin(lapMode ? q0.lap : q0.rap)) continue;
        tp.push([lapMode ? q0.lap : q0.rap, q0.co]);
        far = Math.max(far, Math.abs(tp[tp.length - 1][0] - (lapMode ? ptShow.lap : ptShow.rap)) / 0.3, Math.abs(q0.co - ptShow.co) / 0.08);
      }
      if (tp.length > 1 && far > 1) trailPts = tp;
    }
    if (trailPts) legend.push({ text: '軌跡', color: th.eq, lw: Math.max(1, lw * 0.9) });
    snaps.forEach(function (s, kk) {
      legend.push({ text: '記録 ' + s.name + (s.label ? '（' + s.label + '）' : ''), color: th.snaps[kk], dash: plot.SNAP_DASH[kk], lw: lw * 1.1 });
    });

    // 補助循環のときは「心臓を通る流量」。図が低くて縦の見出しが入らないときは短くする（意味は右上の知らせに出す）
    var yLabel = assist && env.h >= 300 ? '心臓を通る流量（L/分）' : '流量（L/分）';
    var p = plot.plot(ctx, {
      w: env.w, h: env.h, theme: th, fs: fs, lw: lw,
      x: { min: xLo, max: xHi, label: lapMode ? '左房圧（mmHg）' : '右房圧（mmHg）', fmt: function (v) { return fmt(v, 0); } },
      y: { min: 0, max: yHi, label: yLabel },
      legend: legend
    });
    if (!p) return;
    var nf = Math.max(MIN_FONT, fs * 0.86);

    if (!eq || (!g && !pt && !pts)) {
      p.note((xLo + xHi) / 2, yHi / 2, '循環平衡の値を待っています', { color: th.ink3, anchor: 'above' });
      p.done();
      return;
    }

    var pl = makePlacer(p, ctx, th, fs);
    p.clip();

    /* 頭打ちの領域（右房圧の図だけ） */
    var knee = S.knee;
    if (!lapMode && vrShow && knee > xLo) p.band('x', xLo, knee, { color: th.aux, alpha: 0.08 });

    /* 記録（細い線。線種と色で区別） */
    var snapMarks = [];
    // 同じ状態の記録（平衡点と静脈還流曲線が同じ）は 1 本にまとめ、名前を「A・B」とする
    var snapKeys = [];
    snaps.forEach(function (s, kk) {
      var c = S['snap' + kk], col = th.snaps[kk], dash = plot.SNAP_DASH[kk], ln;
      if (!c) return;
      var sp0 = s.eq && s.eq.point;
      var key = sp0 ? [sp0.rap, sp0.lap, sp0.co, c.cl && c.cl.zero].map(function (v) { return fin(v) ? v.toFixed(2) : '-'; }).join('|') : null;
      var same = key ? snapKeys.indexOf(key) : -1;
      if (key) snapKeys.push(key);
      if (same >= 0) {
        for (var mm = 0; mm < snapMarks.length; mm++) if (snapMarks[mm].key === key) snapMarks[mm].name += '・' + s.name;
        return;
      }
      if (!lapMode && c.vrT) { ln = tablePts(c.vrT, xLo, xHi, 0); p.line(ln, { color: col, dash: dash, lw: lw * 1.1 }); pl.line(ln); }
      if (lapMode && c.slT) { ln = tablePts(c.slT, xLo, xHi, 0); p.line(ln, { color: col, dash: dash, lw: lw * 1.1 }); pl.line(ln); }
      var cc = lapMode ? c.cLap : c.cRap;
      if (cc && cc.length > 1) { p.line(cc, { color: col, dash: dash, lw: lw * 1.1 }); pl.line(cc); }
      var sp = s.eq && s.eq.point;
      if (sp && fin(sp.co) && fin(lapMode ? sp.lap : sp.rap)) {
        snapMarks.push({ x: lapMode ? sp.lap : sp.rap, y: sp.co, name: s.name, color: col, key: key });
      }
    });

    /* 平衡点の軌跡（直近の 16 周期。細い実線で、古いほど薄く。3 次元の図の「軌跡」と同じ見せ方） */
    if (trailPts) {
      var tn = trailPts.length;
      for (i = 1; i < tn; i++) {
        var age = (tn - 1 - i) / Math.max(1, tn - 1);
        p.line([trailPts[i - 1], trailPts[i]], { color: th.eq, lw: Math.max(1, lw * 0.9), alpha: 0.08 + 0.6 * Math.pow(1 - age, 1.6) });
      }
      pl.line(trailPts);
    }

    /* 静脈還流曲線（右房圧の図）／静脈還流平面の切り口（左房圧の図） */
    var vrLine = null;
    // 平面の式が成り立たないときは、薄い破線にする（右上に知らせを出す）
    var vrStyle = invalid ? { color: th.vr, lw: lw * 1.5, alpha: 0.5, dash: [lw * 4, lw * 3] } : { color: th.vr, lw: lw * 1.9 };
    if (!lapMode && vrShow) {
      vrLine = tablePts(vrShow, xLo, Math.min(xHi, (pmsf != null ? pmsf : xHi) + 0.15), 0);
      p.line(vrLine, vrStyle);
      pl.line(vrLine);
      // 流量 0 の点より右は流量 0（逆向きには流れない）。横軸の上を細く延ばす
      if (pmsf != null && pmsf < xHi) p.line([[pmsf, 0], [xHi, 0]], { color: th.vr, lw: lw * 0.9, alpha: invalid ? 0.4 : 0.7 });
    }
    if (lapMode && slShow) {
      vrLine = tablePts(slShow, xLo, xHi, 0);
      p.line(vrLine, vrStyle);
      pl.line(vrLine);
    }

    /* 心機能曲線（計算中は前の曲線を薄く） */
    if (cXY.length > 1) { p.line(cXY, { color: th.co, lw: lw * 1.9, alpha: cAlpha }); pl.line(cXY); }

    /* 平衡点から軸への補助線 */
    if (ptOk) {
      var px = lapMode ? ptShow.lap : ptShow.rap;
      p.line([[px, 0], [px, ptShow.co], [xLo, ptShow.co]], { color: th.ink3, lw: 1, dash: [3, 3] });
    }

    /* 平均体血管充満圧の印と「還流を押す圧の差」のかっこ（右房圧の図だけ） */
    var bracket = null;
    if (!lapMode && pmsf != null && pmsf > xLo && pmsf < xHi) {
      if (ptOk && pmsf > ptShow.rap + 0.2) {
        var yb = (fs * 1.1) / (p.y0 - p.y1) * yHi;     // 横軸のすぐ上
        var bx0 = p.X(Math.max(ptShow.rap, xLo)), bx1 = p.X(pmsf), by = p.Y(yb), tick = fs * 0.4;
        ctx.save();
        ctx.strokeStyle = th.ink2; ctx.lineWidth = Math.max(1.2, lw * 0.75);
        ctx.beginPath();
        ctx.moveTo(bx0, by - tick); ctx.lineTo(bx0, by + tick);
        ctx.moveTo(bx1, by - tick); ctx.lineTo(bx1, by + tick);
        ctx.moveTo(bx0, by); ctx.lineTo(bx1, by);
        var ah = Math.min(fs * 0.45, (bx1 - bx0) / 3);
        ctx.moveTo(bx0 + ah, by - ah * 0.55); ctx.lineTo(bx0, by); ctx.lineTo(bx0 + ah, by + ah * 0.55);
        ctx.moveTo(bx1 - ah, by - ah * 0.55); ctx.lineTo(bx1, by); ctx.lineTo(bx1 - ah, by + ah * 0.55);
        ctx.stroke();
        ctx.restore();
        pl.line([[Math.max(ptShow.rap, xLo), yb], [pmsf, yb]]);
        bracket = { x0: Math.max(ptShow.rap, xLo), x1: pmsf, y: yb, d: pmsf - ptShow.rap };
      }
      p.dot(pmsf, 0, { color: th.vr, r: lw * 1.9, shape: 'square' });
      pl.reserve(pmsf, 0, lw * 2.4);
    }

    /* 記録の平衡点と、いまの平衡点 */
    snapMarks.forEach(function (m) { p.dot(m.x, m.y, { color: m.color, r: lw * 1.7, shape: 'diamond' }); pl.reserve(m.x, m.y, lw * 2.2); });
    if (ptOk) { p.dot(lapMode ? ptShow.lap : ptShow.rap, ptShow.co, { color: th.eq, r: lw * 2.6 }); pl.reserve(lapMode ? ptShow.lap : ptShow.rap, ptShow.co, lw * 3.2); }

    /* ホバーの読み取り */
    var probe = null;
    if (env.hover && !env.exporting) {
      var hx = p.invX(env.hover.x), hy = env.hover.y;
      if (hx >= xLo && hx <= xHi && hy >= p.y1 && hy <= p.y0) {
        var vrv = lapMode ? tableAt(slShow, hx) : tableAt(vrShow, hx);
        if (vrv != null && !lapMode && pmsf != null && hx > pmsf) vrv = 0;
        if (vrv != null) vrv = Math.max(0, vrv);
        var cv = interpAt(cXY, hx), labs = [];
        if (vrv != null) labs.push({ value: vrv, color: th.vr });
        if (cv != null) labs.push({ value: cv, color: th.co });
        p.probe(hx, labs);
        probe = { x: hx, vr: vrv, c: cv };
      }
    }
    p.unclip();

    /* --- 注記（線にも、ほかの注記にも重ならない位置に置く） ---
     * 必ず出すもの（知らせ・平衡点の数値・流量 0 の点の札）を先に置き、ほかの注記に重なるなら短い形に落とす。
     * 補足（かっこ・傾き・頭打ち）は空いている所にだけ置く（置けなければ短い形、それでもだめなら省く）。 */
    var xPt = ptOk ? (lapMode ? ptShow.lap : ptShow.rap) : null;
    var plotW = p.x1 - p.x0;
    function textW(s, size) { ctx.save(); ctx.font = size + 'px ' + p.FONT_UI; var w = 0; String(s).split('\n').forEach(function (l) { w = Math.max(w, ctx.measureText(l).width); }); ctx.restore(); return w; }
    // 候補を順に試す。must なら最後の候補を重なりを許して置く
    function placeFirst(xv, yv, texts, o, must) {
      for (var j = 0; j < texts.length; j++) {
        if (!texts[j]) continue;
        var oo = {}, kk2;
        for (kk2 in o) oo[kk2] = o[kk2];
        if (textW(texts[j], Math.max(MIN_FONT, o.size || nf)) + fs > plotW) continue;
        if (must) oo.maxPen = 399; else oo.optional = true;
        var r = pl.place(xv, yv, texts[j], oo);
        if (r) return r;
      }
      if (!must) return null;
      // 必ず出す札：向きと距離を広げてもう一度（引き出し線でつなぐ）。それでもだめなら、いちばん重なりの少ない所に
      var wide = {}, kk3;
      for (kk3 in o) wide[kk3] = o[kk3];
      wide.dirs = ['ur', 'ul', 'u', 'r', 'l', 'dr', 'dl', 'd']; wide.wide = true; wide.noRect = true;
      for (j = texts.length - 1; j >= 0; j--) {
        if (!texts[j] || textW(texts[j], Math.max(MIN_FONT, o.size || nf)) + fs > plotW) continue;
        var r2 = pl.place(xv, yv, texts[j], wide);
        if (r2) return r2;
      }
      var last = texts[texts.length - 1];
      delete wide.noRect;
      return last ? pl.place(xv, yv, last, wide) : null;
    }
    // 流量 0 の点が平均体血管充満圧からずれるか（補助循環・式が成り立たない状態）
    var dev = !lapMode && pmsf != null && pmsfSys != null && Math.abs(pmsf - pmsfSys) >= 0.05;
    var assistAny = assist || num(eff.lvad) > 0 || num(eff.iabp) > 0;
    // 知らせ（いちばん上に、図の右上へ）：平面の式が成り立たない・補助循環のときの縦軸の意味・流量 0 の点のずれ・曲線の計算中
    var foot = [];
    if (invalid) foot.push(['いまは心腔が空に近く、平面の式が成り立ちません', 'いまは心腔が空に近く、\n平面の式が成り立ちません']);
    if (assist) foot.push(['縦軸は心臓を通る流量（静脈脱血・動脈送血の ' + fmt(ecmo, 1) + ' L/分 は含まない）',
      '縦軸は心臓を通る流量（補助の ' + fmt(ecmo, 1) + ' L/分 を含まない）', '縦軸は心臓を通る流量\n（補助の ' + fmt(ecmo, 1) + ' L/分 を含まない）']);
    if (pending || !pts) foot.push(pts ? ['心機能曲線を計算中（薄い線は前の曲線）', '心機能曲線を計算中'] : ['心機能曲線を計算中']);
    var footY = { r: p.y1 + fs * 0.2, l: p.y1 + fs * 0.2 };
    // 知らせは右上に。右上で線にかかるなら左上へ。どちらも線にかかるなら右上に置く（地の色を敷くので読める）
    function placeFoot(alts, strong) {
      var size = Math.max(MIN_FONT, nf * 0.95), s2 = alts[alts.length - 1], j;
      for (j = 0; j < alts.length; j++) if (textW(alts[j], size) + fs < plotW) { s2 = alts[j]; break; }
      if (textW(s2, size) + fs >= plotW) { ctx.save(); ctx.font = size + 'px ' + p.FONT_UI; s2 = fitText(ctx, s2.replace('\n', ''), plotW - fs); ctx.restore(); }
      var base = { offset: 1, far: false, size: size, color: strong ? th.ink : th.ink2, weight: strong ? 600 : null };
      var oR = {}, oL = {}, kk4;
      for (kk4 in base) { oR[kk4] = base[kk4]; oL[kk4] = base[kk4]; }
      oR.dirs = ['dl']; oL.dirs = ['dr']; oR.optional = true; oL.optional = true;
      var r = pl.place(xHi, p.invY(footY.r), s2, oR), side = 'r';
      if (!r) { r = pl.place(xLo, p.invY(footY.l), s2, oL); side = 'l'; }
      if (!r) { delete oR.optional; r = pl.place(xHi, p.invY(footY.r), s2, oR); side = 'r'; }
      if (r) footY[side] = r.y + r.h + 2;
    }
    if (dev) {
      var why0 = assistAny ? '補助循環のぶん、' : '';
      foot.push(['流量が 0 になる点は、' + why0 + '平均体血管充満圧 ' + fmt(pmsfSys, 1) + ' mmHg からずれる',
        '流量 0 の点は、' + why0 + '\n平均体血管充満圧 ' + fmt(pmsfSys, 1) + ' mmHg からずれる',
        '平均体血管充満圧 ' + fmt(pmsfSys, 1) + ' mmHg']);
    }
    foot.forEach(function (alts, j) { placeFoot(alts, invalid && j === 0); });
    if (ptOk) {
      var ptLong = '平衡点 ' + fmt(xPt, 1) + ' mmHg・' + fmt(ptShow.co, 1) + ' L/分';
      placeFirst(xPt, ptShow.co, [ptLong, '平衡点\n' + fmt(xPt, 1) + ' mmHg・' + fmt(ptShow.co, 1) + ' L/分', '平衡点'],
        { color: th.ink, weight: 600, size: nf, offset: lw * 3.4, dirs: ['ur', 'ul', 'dr', 'r', 'u', 'l', 'dl', 'd'] }, true);
    }
    if (!lapMode) {
      // 流量 0 の点の札。補助循環が無ければ平均体血管充満圧と一致する（差 0.05 mmHg 未満）
      if (pmsf != null && pmsf > xLo && pmsf < xHi) {
        if (!dev) {
          placeFirst(pmsf, 0, ['平均体血管充満圧 ' + fmt(pmsf, 1) + ' mmHg', '平均体血管充満圧\n' + fmt(pmsf, 1) + ' mmHg'],
            { color: th.ink2, size: nf, offset: lw * 2.6, dirs: ['ur', 'u', 'ul'] }, true);
        } else {
          // ずれの説明は右上の知らせに出している
          placeFirst(pmsf, 0, ['流量が 0 になる右房圧 ' + fmt(pmsf, 1) + ' mmHg', '流量が 0 になる右房圧\n' + fmt(pmsf, 1) + ' mmHg', '流量 0 の右房圧\n' + fmt(pmsf, 1) + ' mmHg'],
            { color: th.ink2, size: nf, offset: lw * 2.6, dirs: ['ur', 'u', 'ul'] }, true);
        }
      }
    }
    // 凡例が落ちたときは、線のそばに名前を直接書く
    if (p.legendDropped) {
      if (vrLine && vrLine.length > 4) {
        var a = vrLine[Math.floor(vrLine.length * 0.3)];
        pl.place(a[0], a[1], lapMode ? '静脈還流' : '静脈還流曲線', { color: th.vr, size: nf, optional: true });
      }
      if (cXY.length > 4) {
        var b2 = null;
        for (i = cXY.length - 1; i >= 0; i--) if (cXY[i][0] < xHi - (xHi - xLo) * 0.1) { b2 = cXY[i]; break; }
        if (b2) pl.place(b2[0], b2[1], lapMode ? '左心の曲線' : '心機能曲線', { color: th.co, size: nf, optional: true });
      }
    }
    if (!lapMode) {
      if (bracket) {
        var bLong = dev ? '圧の差（流量 0 の右房圧 − 右房圧）' + fmt(bracket.d, 1) + ' mmHg' : '還流を押す圧の差（平均体血管充満圧 − 右房圧）' + fmt(bracket.d, 1) + ' mmHg';
        var bMid = (dev ? '圧の差 ' : '還流を押す圧の差 ') + fmt(bracket.d, 1) + ' mmHg';
        placeFirst(bracket.x0, bracket.y, [bLong, bMid, '圧の差 ' + fmt(bracket.d, 1) + ' mmHg'],
          { color: th.ink2, size: nf, offset: fs * 0.5, dirs: ['l', 'ul', 'u', 'ur', 'r'] }, false);
      }
      // 傾き ＝ −1／静脈還流抵抗（描いた線と同じ式。平衡点と流量 0 の点の間で）
      if (cl && vrShow && ptOk && pmsf != null) {
        var xs = ptShow.rap + (pmsf - ptShow.rap) * 0.55;
        var ys = tableAt(vrShow, xs);
        if (ys != null && ys > 0) {
          placeFirst(xs, ys, ['傾き ＝ −1／静脈還流抵抗（' + fmt(cl.rvrMin, 2) + ' mmHg·分/L）', '傾き ＝ −1／静脈還流抵抗'],
            { color: th.vr, size: nf * 0.95, dirs: ['ur', 'r', 'dr', 'dl', 'l', 'u'] }, false);
        }
      }
      // 頭打ちの領域
      if (vrShow && knee > xLo + 0.8 && plateau != null) {
        var pAlts = plateau > yHi ? ['頭打ちの高さ ' + fmt(plateau, 1) + ' L/分（図の上の外）', '頭打ち ' + fmt(plateau, 1) + ' L/分（図の上の外）']
          : ['頭打ち（右房圧が低いと大静脈がつぶれる）', '頭打ち'];
        placeFirst((xLo + knee) / 2, Math.min(plateau, yHi * 0.93), pAlts,
          { color: th.ink3, size: nf * 0.92, dirs: plateau > yHi ? ['d', 'dr', 'r'] : ['u', 'ur', 'd', 'dr'] }, false);
      }
    } else if (pt && fin(pt.rap) && slShow) {
      var xl = xLo + (xHi - xLo) * 0.72, yl = tableAt(slShow, xl);
      if (yl != null && yl > 0) {
        placeFirst(xl, yl, ['静脈還流平面を、いまの右房圧 ' + fmt(pt.rap, 1) + ' mmHg で切った線', '右房圧 ' + fmt(pt.rap, 1) + ' mmHg での切り口'],
          { color: th.vr, size: nf * 0.95, dirs: ['dl', 'd', 'ur', 'u', 'dr'] }, false);
      }
    }
    snapMarks.forEach(function (m) { placeFirst(m.x, m.y, [m.name], { color: m.color, weight: 600, size: nf, offset: lw * 2.4 }, true); });

    // ホバーの読み取りの値
    if (probe) {
      var lines = [(lapMode ? '左房圧 ' : '右房圧 ') + fmt(probe.x, 1) + ' mmHg'];
      if (probe.vr != null) lines.push((lapMode ? '静脈還流の切り口 ' : '静脈還流 ') + fmt(probe.vr, 2) + ' L/分');
      if (probe.c != null) lines.push((lapMode ? '左心の曲線 ' : '心機能曲線 ') + fmt(probe.c, 2) + ' L/分');
      ctx.save();
      var pf = Math.max(MIN_FONT, fs * 0.82);
      ctx.font = pf + 'px ' + p.FONT_UI;
      var bw = 0;
      lines.forEach(function (s) { bw = Math.max(bw, ctx.measureText(s).width); });
      bw += pf * 1.2;
      var bh = lines.length * pf * 1.4 + pf * 0.5;
      var bxp = env.hover.x + fs; if (bxp + bw > p.x1) bxp = env.hover.x - fs - bw;
      var byp = clamp(env.hover.y - bh - fs * 0.5, p.y1 + 2, p.y0 - bh - 2);
      ctx.fillStyle = th.paper; ctx.globalAlpha = 0.94;
      ctx.fillRect(bxp, byp, bw, bh);
      ctx.globalAlpha = 1; ctx.strokeStyle = th.line; ctx.lineWidth = 1;
      ctx.strokeRect(bxp + 0.5, byp + 0.5, bw - 1, bh - 1);
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      lines.forEach(function (s, j) { ctx.fillStyle = j === 0 ? th.ink : th.ink2; ctx.fillText(s, bxp + pf * 0.6, byp + pf * 0.35 + j * pf * 1.4); });
      ctx.restore();
    }
    p.done();
  }

  function describe(env) {
    var eq = env && env.store && env.store.eq, pt = eq && eq.point, g = eq && eq.guyton;
    if (!pt || !fin(pt.co)) return '値を待っています。';
    var lap = env.opts && env.opts.axis === 'lap';
    var s = lap
      ? '左心の曲線と、静脈還流平面をいまの右房圧で切った線の交点は、左房圧 ' + fmt(pt.lap, 1) + ' mmHg、流量 ' + fmt(pt.co, 1) + ' L/分。'
      : '静脈還流曲線と心機能曲線の交点は、右房圧 ' + fmt(pt.rap, 1) + ' mmHg、流量 ' + fmt(pt.co, 1) + ' L/分。';
    if (!lap && g && fin(g.pmsfSys)) s += '平均体血管充満圧 ' + fmt(g.pmsfSys, 1) + ' mmHg。';
    return s;
  }

  App.registerView({
    id: 'guyton2d',
    name: '古典的な循環平衡',
    group: '循環平衡',
    kind: 'canvas',
    controls: [
      { id: 'axis', type: 'segment', label: '横軸', value: 'rap',
        options: [{ value: 'rap', label: '右房圧と流量' }, { value: 'lap', label: '左房圧と流量' }] }
    ],
    pointer: { hover: true },
    describe: describe,
    reading: {
      simple: '横が右房圧、縦が流量です。青緑の線（静脈還流曲線）は、血管が心臓へ血液を戻せる量で、右房圧が上がるほど戻りにくくなります。'
        + '朱色の線（心機能曲線）は、心臓が送り出せる量で、右房圧（前負荷）が上がるほど増えます。2 本の線の交わる点が、いまの循環の落ち着き先です。',
      precise: '静脈還流 ＝（平均体血管充満圧 − 右房圧）／静脈還流抵抗。右房圧が 0 未満では大静脈がつぶれて頭打ちになります（ひざは拍の中の右房圧の揺れから求めた滑らかな形）。'
        + '心機能曲線は、いま効いている心臓と血管の値を固定し、負荷血液量だけを変えた定常状態を右房圧–流量に投影したものです。'
        + '「左房圧と流量」では、同じ点列を左房圧–流量に投影した左心の曲線と、静脈還流平面をいまの右房圧で切った線を描きます。'
        + '状態を変えたあとは、落ち着くまでの平衡点の途中の位置を細い線（軌跡）でつなぎます。',
      axes: [
        { name: '横軸', text: '平均右房圧（mmHg）。切り替えると平均左房圧。' },
        { name: '縦軸', text: '流量の周期平均（L/分）。補助循環があるときは心臓を通る流量。' }
      ]
    },
    draw: draw,
    // 試験のために内部の状態を読めるようにしておく（読むだけ。画面からは使わない）
    debug: { state: function () { return lastState; }, classicOf: classicOf, classicFor: classicFor }
  });
})();
