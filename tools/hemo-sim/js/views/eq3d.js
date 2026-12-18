/* 図：3 次元の循環平衡（静脈還流平面・統合心拍出量曲線・循環平衡点）
 *
 * 右房圧（横）・左房圧（奥行き）・心拍出量（上）の空間に、
 *   ・静脈還流平面   CO ＝ V/W − Gs·右房圧 − Gp·左房圧（右房圧が 0 より低い側は頭打ち）
 *   ・統合心拍出量曲線（負荷血液量だけを変えたときの心臓の側の定常状態を結んだ線）
 *   ・その交点である循環平衡点
 * を描く。原法：Uemura ら Am J Physiol Heart Circ Physiol 2004;286:H2376-85
 * （doi:10.1152/ajpheart.00654.2003）。式の中身は js/equilibrium.js と docs/ARCHITECTURE.md 2 章。
 *
 * 描き方：WebGL を使わず Canvas 2D の平行投影（js/proj3d.js）。
 *   奥の壁と床 → 壁への投影 → 面より奥の線 → 面 → 面より手前の線と点 → 文字、の順に描く。
 *   線は面で切り分け、面のどちら側にあるか（見る人の側か）で前後を決める。
 * 値は store.eq（docs の CONTRACT_V2 4 章）から読むだけ。状態は書き換えない。
 */
(function () {
  'use strict';
  var App = window.HemoApp;
  var P = window.Proj3D;
  if (!App || !P) return;

  var MLS = 60 / 1000;          // mL/秒 → L/分
  var NODASH = [];

  /* ---------- 向きの決まり ---------- */

  var PRESETS = {
    oblique: { az: -38, el: 24 },     // 斜めから
    rap: { az: 0, el: 0 },            // 右房圧と流量（古典的な図の向き。左房圧の軸の方向から見る）
    lap: { az: -90, el: 0 },          // 左房圧と流量（右房圧の軸の方向から見る）
    top: { az: 0, el: 90 }            // 真上から（右房圧と左房圧）
  };
  var DEFAULT_RANGE = { x: [-2, 20], y: [0, 40], z: [0, 10] };
  var CAP = { x: [-8, 40], y: [-6, 80], z: [0, 16] };   // 自動で広げる上限
  var BOX_SIZE = [1.0, 1.0, 0.72];                        // 正規化した箱の辺の比

  var LAYERS = [
    { id: 'surface', label: '面', key: '1' },
    { id: 'curve', label: '曲線', key: '2' },
    { id: 'proj', label: '壁への投影', key: '3' },
    { id: 'trail', label: '軌跡', key: '4' },
    { id: 'snaps', label: '記録', key: '5' },
    { id: 'card', label: '式', key: '6' }
  ];

  /* ---------- 図ごとの状態（向き・表示する層・滑らかに追従する値） ---------- */

  // 入れ物（env.pointer：土台がパネルごと・図ごとに渡す）があればそこに置く。無いときだけ図に 1 つの予備を使う。
  var shared = null, lastState = null;
  function newState() {
    return {
      az: PRESETS.oblique.az, el: PRESETS.oblique.el, zoom: 1,
      anim: null, preset: null,
      layers: { surface: true, curve: true, proj: true, trail: true, snaps: true, card: true },
      disp: null, lastT: 0,
      range: null,
      curve: null,
      hits: [], down: null, moved: 0, downHit: null,
      frame: null
    };
  }
  function stateOf(env) {
    var holder = env && env.pointer, S;
    if (holder && typeof holder === 'object') S = holder.eq3d || (holder.eq3d = newState());
    else S = shared || (shared = newState());
    lastState = S;
    return S;
  }

  function now() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
  function reducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (e) { return false; }
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  // 図の中の文字の下限（px）。入らない札は小さくせずに省く
  var MIN_FONT = 11;
  function fz(v) { return Math.max(MIN_FONT, v); }

  /* ---------- 色 ---------- */

  var rgbCache = {};
  function rgb(c) {
    if (rgbCache[c]) return rgbCache[c];
    var r = 0, g = 0, b = 0, m;
    c = String(c || '').trim();
    if (c[0] === '#') {
      var hx = c.slice(1);
      if (hx.length === 3) hx = hx[0] + hx[0] + hx[1] + hx[1] + hx[2] + hx[2];
      r = parseInt(hx.slice(0, 2), 16); g = parseInt(hx.slice(2, 4), 16); b = parseInt(hx.slice(4, 6), 16);
    } else if ((m = c.match(/rgba?\(([^)]+)\)/))) {
      var parts = m[1].split(/[ ,\/]+/);
      r = +parts[0]; g = +parts[1]; b = +parts[2];
    }
    rgbCache[c] = [r || 0, g || 0, b || 0];
    return rgbCache[c];
  }
  function rgba(c, a) { var v = rgb(c); return 'rgba(' + v[0] + ',' + v[1] + ',' + v[2] + ',' + a + ')'; }
  function isDark(th) { var v = rgb(th.paper); return (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]) / 255 < 0.35; }

  /* ---------- 数の書き方 ---------- */

  // 値が無い・非数のときは「—」（もっともらしい 0 を見せない）
  var NOVAL = '—';
  // 丸めて 0 になる負の値に符号を付けない（「−0.0」と出さない）
  function fmt(v, d) {
    if (!fin(v)) return NOVAL;
    var s = v.toFixed(d);
    if (parseFloat(s) === 0) s = s.replace('-', '');
    return s.replace('-', '−');
  }
  function fmtInt(v) {
    if (!fin(v)) return NOVAL;
    // 図の中の数値に桁区切りは付けない（「1, 929」のように空いて見えるため）
    return (Math.round(v) + 0).toString().replace('-', '−');     // ＋0 で負のゼロを消す
  }
  function niceStep(range, count) {
    var raw = range / Math.max(1, count), p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), n = raw / p;
    return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
  }

  /* ---------- 平面（表示用） ---------- */

  /* store.eq.surface から、表示に使う係数を取り出す。
   * 流量 ＝ A − gs·raPos(右房圧) − gp·左房圧（L/分）。raPos は右房圧の 0 付近の「ひざ」。 */
  function planeOf(surf) {
    if (!surf || !fin(surf.W) || !(surf.W > 0) || !fin(surf.Cs) || !fin(surf.Cp) || !fin(surf.Vvasc)) return null;
    var gs = surf.Cs / surf.W * MLS, gp = surf.Cp / surf.W * MLS;
    var A = (surf.Vvasc - (fin(surf.ecmoTerm) ? surf.ecmoTerm : 0) + surf.Cp * (fin(surf.pit) ? surf.pit : 0)) / surf.W * MLS;
    if (!fin(gs) || !fin(gp) || !fin(A)) return null;
    var raf = typeof surf.raPosOf === 'function' ? surf.raPosOf : function (r) { return r > 0 ? r : 0; };
    return { A: A, gs: gs, gp: gp, raPos: raf, Vvasc: surf.Vvasc };
  }

  // ひざの位置：raPos の傾きが 0.5 になる右房圧
  function kneeOf(raf) {
    var r, prev = null, d;
    for (r = -12; r <= 8; r += 0.1) {
      d = (raf(r + 0.05) - raf(r - 0.05)) / 0.1;
      if (d >= 0.5) return prev == null ? r : r - 0.05;
      prev = d;
    }
    return 0;
  }

  // 関数 f を −30〜80 mmHg で 0.05 刻みの表にし、線形補間で返す（範囲の外は端の傾きで延ばす）
  function tabulate(f) {
    var a = -30, b = 80, st = 0.05, n = Math.round((b - a) / st), tab = new Float64Array(n + 1), i;
    for (i = 0; i <= n; i++) tab[i] = f(a + i * st);
    return function (x) {
      var u = (x - a) / st, k = Math.floor(u);
      if (k < 0) k = 0; else if (k > n - 1) k = n - 1;
      var w = u - k;
      return tab[k] + (tab[k + 1] - tab[k]) * w;
    };
  }

  /* ---------- 滑らかな追従 ---------- */

  function track(S, eq, env, t) {
    var surf = eq && eq.surface, pt = eq && eq.point;
    var pl = planeOf(surf);
    // 値が無い（届いていない・計算が使えない）ときは、前の値を残さずに捨てる（嘘を表示しない）
    if (!pl || !pt || !fin(pt.rap) || !fin(pt.lap) || !fin(pt.co)) { if (!env.exporting) { S.disp = null; S.lastT = 0; } return null; }
    var target = { rap: pt.rap, lap: pt.lap, co: pt.co, gs: pl.gs, gp: pl.gp };
    var D = S.disp;
    var dt = S.lastT ? clamp((t - S.lastT) / 1000, 0, 0.2) : 1;
    var snap = !D || env.exporting || reducedMotion();   // 動きを減らす設定では、追従せずに値だけ更新する
    var k = snap ? 1 : 1 - Math.exp(-dt / 0.11);   // 0.3〜0.4 秒でほぼ追いつく
    if (!D) D = S.disp = {};
    var moving = false;
    ['rap', 'lap', 'co', 'gs', 'gp'].forEach(function (key) {
      var cur = snap || !fin(D[key]) ? target[key] : D[key] + (target[key] - D[key]) * k;
      var tol = key === 'gs' || key === 'gp' ? 1e-4 : 2e-3;
      if (Math.abs(cur - target[key]) > tol) moving = true; else cur = target[key];
      D[key] = cur;
    });
    // raPos は拍の中の右房圧の並びを毎回たどるので重い。面が差し替わったときに表にしておく。
    if (S.raSrc !== pl.raPos) { S.raSrc = pl.raPos; S.raTab = tabulate(pl.raPos); }
    D.raPos = S.raTab;
    // 面は表示中の平衡点をちょうど通るように高さを決める（理論上は平衡点は面の上にある。
    // 周期平均の窓のわずかな誤差 surface.residual を見かけに出さないため）。
    D.A = D.co + D.gs * D.raPos(D.rap) + D.gp * D.lap;
    D.Atrue = pl.A; D.Vvasc = pl.Vvasc;
    if (S.kneeSrc !== pl.raPos) { S.kneeSrc = pl.raPos; S.knee = kneeOf(pl.raPos); }
    D.knee = S.knee;
    D.moving = moving;
    if (!env.exporting) S.lastT = t;
    return D;
  }

  function heightFn(D) {
    return function (x, y) { return D.A - D.gs * D.raPos(x) - D.gp * y; };
  }
  function gradFn(D) {
    return function (x) {
      var d = (D.raPos(x + 0.05) - D.raPos(x - 0.05)) / 0.1;
      return [-D.gs * d, -D.gp];
    };
  }

  /* 記録（A・B・C）の面と曲線は変わらないので、記録ごとにためておく。
   * 面の高さ（raPos は重いので表にする）・確かめ済みの曲線の点・平衡点・箱で切った面の縁。 */
  var snapMemo = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function snapData(se) {
    var m = snapMemo && snapMemo.get(se);
    var cps = se.curve && se.curve.points;
    if (m && m.surf === se.surface && m.curve === se.curve && m.cps === cps && m.ptRef === se.point) return m;
    var pl = planeOf(se.surface), sh = null;
    if (pl) {
      var tab = tabulate(pl.raPos);
      sh = function (x, y) { return pl.A - pl.gs * tab(x) - pl.gp * y; };
    }
    var pts = [];
    if (cps && cps.forEach) cps.forEach(function (p) { if (p && fin(p.rap) && fin(p.lap) && fin(p.co)) pts.push([p.rap, p.lap, p.co]); });
    var sp = se.point;
    m = { surf: se.surface, curve: se.curve, cps: cps, ptRef: sp, sh: sh, pts: pts,
      point: sp && fin(sp.rap) && fin(sp.lap) && fin(sp.co) ? [sp.rap, sp.lap, sp.co] : null,
      edgesKey: null, edges: null };
    if (snapMemo) snapMemo.set(se, m);
    return m;
  }
  function snapEdges(m, lo, hi) {
    var key = lo.concat(hi).map(function (v) { return v.toFixed(3); }).join(',');
    if (m.edgesKey !== key) { m.edges = surfaceEdges(m.sh, lo, hi); m.edgesKey = key; }
    return m.edges;
  }
  // 古典的な静脈還流曲線を、奥の壁（右房圧–流量）の上の点の列にする（周期ごとの値と範囲が変わったときだけ作り直す）。
  // 体循環だけの式：傾き −1／静脈還流抵抗（guyton.rvr）で、いまの平衡点を通り、右房圧が低いと頭打ち（guyton.raPosOf）。
  // 古典的な図（guyton2d）と同じ式。面の切り口（guyton.vr ＝ 面をいまの左房圧で切った線）とは傾きが違う。
  function guytonLine(S, g, pt, lo, hi) {
    if (!g || !fin(g.rvr) || !(g.rvr > 0) || !pt || !fin(pt.rap) || !fin(pt.co)) return null;
    var key = lo[0].toFixed(2) + ',' + hi[0].toFixed(2) + ',' + pt.rap + ',' + pt.co;
    if (S.guySrc === g && S.guyKey === key) return S.guyPts;
    var raf = typeof g.raPosOf === 'function' ? g.raPosOf : function (r) { return r > 0 ? r : 0; };
    var r0 = raf(pt.rap), k = MLS / g.rvr;
    var pts = [], i, n = 64;
    for (i = 0; i <= n; i++) {
      var x = lo[0] + (hi[0] - lo[0]) * i / n, v = pt.co - (raf(x) - r0) * k;
      if (fin(v)) pts.push([x, 0, Math.max(0, v)]);
    }
    S.guySrc = g; S.guyKey = key; S.guyPts = pts.length > 1 ? pts : null;
    return S.guyPts;
  }

  // 記録 A・B・C の線種（PlotKit.SNAP_DASH：A 破線・B 一点鎖線・C 点線）を線の太さに合わせて伸ばす
  var SNAP_DASH_DEF = [[7, 4], [11, 3, 2, 3], [2, 3]];
  function snapDash(env, si, w) {
    var base = (env.plot && env.plot.SNAP_DASH) || SNAP_DASH_DEF, d = base[si % base.length] || SNAP_DASH_DEF[0];
    var k = Math.max(1, w / 1.6);
    return d.map(function (v) { return v * k; });
  }

  /* ---------- 統合心拍出量曲線の差し替え（形を変えながら） ---------- */

  function resample(pts, n) {
    var out = [], i, f, a, b, w;
    if (!pts || !pts.length) return out;
    if (pts.length === 1) { for (i = 0; i < n; i++) out.push(pts[0].slice()); return out; }
    for (i = 0; i < n; i++) {
      f = i / (n - 1) * (pts.length - 1);
      a = Math.floor(f); b = Math.min(pts.length - 1, a + 1); w = f - a;
      out.push([pts[a][0] + (pts[b][0] - pts[a][0]) * w, pts[a][1] + (pts[b][1] - pts[a][1]) * w, pts[a][2] + (pts[b][2] - pts[a][2]) * w]);
    }
    return out;
  }

  function trackCurve(S, eq, env, t) {
    var c = eq && eq.curve;
    // 曲線が無い（null に戻った・点が足りない）ときは、前の曲線を描かない
    if (!c || !c.points || c.points.length < 2) { if (!env.exporting) S.curve = null; return null; }
    var raw = [];
    c.points.forEach(function (p) { if (p && fin(p.rap) && fin(p.lap) && fin(p.co)) raw.push([p.rap, p.lap, p.co, p.dv]); });
    if (raw.length < 2) { if (!env.exporting) S.curve = null; return null; }
    var stamp = c.stamp != null ? c.stamp : raw.length + ':' + raw[0][2];
    var C = S.curve;
    if (!C || env.exporting && C.stamp !== stamp) {
      C = S.curve = { stamp: stamp, raw: raw, from: null, to: resample(raw, 40), t0: t, pts: resample(raw, 40) };
    } else if (C.stamp !== stamp) {
      C.from = C.pts; C.to = resample(raw, 40); C.raw = raw; C.stamp = stamp; C.t0 = t;
    }
    C.pending = !!c.pending;
    C.ms = c.ms;
    if (C.from) {
      var f = reducedMotion() || env.exporting ? 1 : clamp((t - C.t0) / 450, 0, 1), e = ease(f), i;
      var out = [];
      for (i = 0; i < C.to.length; i++) out.push(P.lerp3(C.from[i], C.to[i], e));
      C.pts = out;
      if (f >= 1) C.from = null;
    } else C.pts = C.to;
    return C;
  }

  /* ---------- 範囲（はみ出しそうなら滑らかに広げる） ---------- */

  function trackRange(S, eq, env, D, C, t) {
    var need = { x: DEFAULT_RANGE.x.slice(), y: DEFAULT_RANGE.y.slice(), z: DEFAULT_RANGE.z.slice() };
    function take(p, margin) {
      if (!p || !fin(p[0]) || !fin(p[1]) || !fin(p[2])) return;
      need.x[0] = Math.min(need.x[0], p[0] - margin); need.x[1] = Math.max(need.x[1], p[0] + margin);
      need.y[0] = Math.min(need.y[0], p[1] - margin); need.y[1] = Math.max(need.y[1], p[1] + margin * 2);
      need.z[1] = Math.max(need.z[1], p[2] + 0.6);
    }
    if (D) take([D.rap, D.lap, D.co], 1.5);
    if (C && C.raw) C.raw.forEach(function (p) { take(p, 0); });
    if (eq && eq.measured) take([eq.measured.rap, eq.measured.lap, eq.measured.co], 1.5);
    (env.snapshots || []).forEach(function (s) {
      var sp = s && s.eq && s.eq.point;
      if (sp) take([sp.rap, sp.lap, sp.co], 1.5);
    });
    // 下側は、少しはみ出すだけなら広げない（曲線の端がわずかに切れるだけで、軸が −2 から始まるより読みやすい）
    function lower(v, def, st) { return v < def - 0.6 ? Math.floor((v + 0.6) / st) * st : def; }
    var tgt = {
      x: [clamp(lower(need.x[0], -2, 2), CAP.x[0], -2), clamp(Math.ceil(need.x[1] / 5) * 5, 20, CAP.x[1])],
      y: [clamp(lower(need.y[0], 0, 2), CAP.y[0], 0), clamp(Math.ceil(need.y[1] / 10) * 10, 40, CAP.y[1])],
      z: [0, clamp(Math.ceil(need.z[1] / 2) * 2, 10, CAP.z[1])]
    };
    var R = S.range;
    if (!R || env.exporting) { R = { x: tgt.x.slice(), y: tgt.y.slice(), z: tgt.z.slice() }; if (!env.exporting) S.range = R; return { r: R, moving: false }; }
    var dt = S.rangeT ? clamp((t - S.rangeT) / 1000, 0, 0.2) : 0.016;
    S.rangeT = t;
    var k = reducedMotion() ? 1 : 1 - Math.exp(-dt / 0.18), moving = false;
    ['x', 'y', 'z'].forEach(function (a) {
      for (var i = 0; i < 2; i++) {
        var v = R[a][i] + (tgt[a][i] - R[a][i]) * k;
        if (Math.abs(v - tgt[a][i]) < 0.02) v = tgt[a][i]; else moving = true;
        R[a][i] = v;
      }
    });
    return { r: R, moving: moving };
  }

  /* ---------- 向きの動き ---------- */

  function presetOf(env) { return PRESETS[env.opts && env.opts.view] || PRESETS.oblique; }

  function startAnim(S, to, instant) {
    if (instant || reducedMotion()) { S.az = to.az; S.el = to.el; S.zoom = to.zoom != null ? to.zoom : S.zoom; S.anim = null; return; }
    S.anim = { from: { az: S.az, el: S.el, zoom: S.zoom }, to: { az: to.az, el: to.el, zoom: to.zoom != null ? to.zoom : S.zoom }, t0: now(), dur: 650 };
  }
  function stepAnim(S, t) {
    var a = S.anim;
    if (!a) return false;
    var f = clamp((t - a.t0) / a.dur, 0, 1), e = ease(f);
    S.az = P.lerpAngle(a.from.az, a.to.az, e);
    S.el = a.from.el + (a.to.el - a.from.el) * e;
    S.zoom = a.from.zoom + (a.to.zoom - a.from.zoom) * e;
    if (f >= 1) { S.anim = null; S.az = P.wrapDeg(a.to.az); return false; }
    return true;
  }
  function atPreset(S, env) {
    var p = presetOf(env);
    return Math.abs(P.wrapDeg(S.az - p.az)) < 0.5 && Math.abs(S.el - p.el) < 0.5 && Math.abs(S.zoom - 1) < 0.01;
  }
  function resetView(S, env) { var p = presetOf(env); startAnim(S, { az: p.az, el: p.el, zoom: 1 }); }

  /* 動いている間（視点の移り変わり・軌跡・待ちの印）の次のコマを頼む。
   * 再生中と落ち着かせている最中は、画面の描画の繰り返しが毎コマ（落ち着かせている最中は 3 コマに 1 回）
   * 全部の図を描くので頼まない（頼むと同じコマで全部の図を 2 回描くことになる）。
   * 止めているときだけ app.redraw() を頼む。パネルごとに描き直す入口は画面の側にまだ無い。 */
  var redrawQueued = false;
  function queueRedraw(env) {
    if (redrawQueued || env.exporting || typeof requestAnimationFrame === 'undefined') return;
    redrawQueued = true;
    requestAnimationFrame(function () {
      redrawQueued = false;
      var st = env.store || {};
      if (st.running || (st.busy && st.busy.kind === 'settle')) return;
      if (env.app && env.app.redraw) env.app.redraw();
    });
  }

  /* ---------- 描く ---------- */

  function draw(ctx, env) {
    var S = stateOf(env), th = env.theme, fs = env.fs, lw = env.lw;
    var W = env.w, H = env.h, t = now();
    var FU = (env.plot && env.plot.FONT_UI) || 'sans-serif', FN = (env.plot && env.plot.FONT_NUM) || 'monospace';
    // 小数点を含む数値は本文の書体にする（B612 Mono は小数点の後ろが空いて「5. 31」に見える。plot-kit の軸と同じ扱い）
    var NF = function (s) { return String(s).indexOf('.') >= 0 ? FU : FN; };
    var dark = isDark(th);
    var store = env.store || {}, eq = store.eq || null;
    var L = S.layers;
    // 平面の式が成り立たない状態（どこかの心腔が空に近い）。面を薄い網掛けにし、式の札を知らせに替える
    var invalid = !!(eq && eq.surface && eq.surface.valid === false);

    // 見出しの「向き」が変わったら、そこへ回す
    var want = (env.opts && env.opts.view) || 'oblique';
    if (S.preset !== want) {
      var first = S.preset == null;
      S.preset = want;
      var pp = PRESETS[want] || PRESETS.oblique;
      startAnim(S, { az: pp.az, el: pp.el, zoom: 1 }, first);
    }
    var animating = stepAnim(S, t);
    var az = S.az, el = S.el, zoom = S.zoom;
    if (env.exporting && S.anim) { az = S.anim.to.az; el = S.anim.to.el; zoom = S.anim.to.zoom; }

    var D = track(S, eq, env, t);
    var C = trackCurve(S, eq, env, t);
    var RR = trackRange(S, eq, env, D, C, t);
    var R = RR.r;
    var lo = [R.x[0], R.y[0], R.z[0]], hi = [R.x[1], R.y[1], R.z[1]];

    ctx.save();
    ctx.fillStyle = th.paper;
    ctx.fillRect(0, 0, W, H);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';

    var placed = [];      // 置いた文字の四角（重ならないように）
    function overlaps(r) {
      for (var i = 0; i < placed.length; i++) {
        var q = placed[i];
        if (r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y) return true;
      }
      return false;
    }

    /* ----- 上の帯：層の切り替え（凡例を兼ねる） ----- */
    var pad = Math.max(8, fs * 0.7);
    var legendFs = fz(fs * 0.9);
    ctx.font = legendFs + 'px ' + FU;
    var snapsN = (env.snapshots || []).length;
    var leg = LAYERS.filter(function (it) { return it.id !== 'snaps' || snapsN > 0; });
    if (env.exporting) leg = leg.filter(function (it) { return L[it.id] && it.id !== 'card'; });
    var rightW = 0, resetLabel = '向きを戻す', pendingLabel = '曲線を計算中';
    var showReset = !env.exporting && !atPreset(S, env) && !S.anim;
    var showPending = !env.exporting && (!C || (C && C.pending)) && !!eq;
    ctx.font = fz(fs * 0.85) + 'px ' + FU;
    if (showReset) rightW += ctx.measureText(resetLabel).width + fs * 1.4;
    if (showPending) rightW += ctx.measureText(pendingLabel).width + fs * 2.0;
    ctx.font = legendFs + 'px ' + FU;
    var rowH = fs * 1.75, keyW = fs * 1.5, lx, ly, rows;
    var availW = W - pad * 2 - rightW;
    var legItems;
    function layoutLegend(list) {
      lx = pad; ly = pad * 0.6; rows = 1; legItems = [];
      list.forEach(function (it) {
        var w = keyW + fs * 0.45 + ctx.measureText(it.label).width + fs * 1.0;
        if (lx + w > pad + availW && lx > pad) { lx = pad; ly += rowH; rows++; }
        legItems.push({ it: it, x: lx, y: ly, w: w, h: rowH });
        lx += w;
      });
    }
    layoutLegend(leg);
    // 図が低いときは、帯を 1 行に収める：まず「壁への投影」を「投影」に、それでも入らなければ「軌跡」「式」の切り替えを帯から省く
    // （層の表示はそのまま。キーボードの 4・6 では切り替えられる）
    if (rows > 1 && H < 300 && !env.exporting) {
      leg = leg.map(function (it) { return it.id === 'proj' ? { id: it.id, label: '投影', key: it.key } : it; });
      layoutLegend(leg);
      if (rows > 1) { leg = leg.filter(function (it) { return it.id !== 'card' && it.id !== 'trail'; }); layoutLegend(leg); }
    }
    var legendH = pad * 0.6 + rows * rowH + fs * 0.2;

    /* ----- 下の注記（補助循環のとき） ----- */
    var eff = env.effective || {};
    var footNote = (eff.ecmo > 0) ? '縦軸は心臓と肺を通る流量（静脈脱血・動脈送血の流量は含まない）' : '';
    // 式の札を隠しているときは、式が成り立たない知らせを下に出す
    // （図が低いときは札を出せないことがあるので、知らせは下に出す）
    if (invalid && (!(L.card && L.surface) || H < 300)) footNote = 'いまは心腔が空に近く、平面の式が成り立ちません';
    if (footNote) {
      ctx.font = fz(fs * 0.82) + 'px ' + FU;
      if (ctx.measureText(footNote).width > W - pad * 2 && eff.ecmo > 0 && !invalid) footNote = '縦軸は心臓と肺を通る流量（補助の流量を含まない）';
      if (ctx.measureText(footNote).width > W - pad * 2 && eff.ecmo > 0 && !invalid) footNote = '縦軸：心臓と肺を通る流量';
    }
    var footH = footNote ? Math.max(fs * 1.5, fz(fs * 0.82) * 1.45) : 0;

    /* ----- 式の札の大きさ ----- */
    // 段階：0 ＝ 全部、1 ＝ 短い形、2 ＝ 式だけ。狭い図・講義モード（文字が大きい）では短い形から始める。
    function measureCard(level) {
      var c = buildCard(D, eq, env, fs, level, invalid);
      c.w = 0;
      c.lines.forEach(function (ln) {
        ctx.font = (ln.bold ? '600 ' : '') + c.fs + 'px ' + (ln.mono ? NF(ln.text) : FU);
        var lw0 = ctx.measureText(ln.text).width + (ln.value ? ctx.measureText(ln.value).width + c.fs * 1.2 : 0) + (ln.swatch ? c.fs * 1.4 : 0);
        if (lw0 > c.w) c.w = lw0;
      });
      c.w += c.fs * 1.4;
      c.h = c.lines.length * c.fs * 1.45 + c.fs * 0.8;
      return c;
    }
    // 図の高さが 300px 未満なら、はじめから式 1 行の形にして、箱（3 本の軸）に場所を回す
    var cardLevel = env.exporting ? 0 : (H < 300 ? 2 : (W < 680 || H < 400 || (env.lecture && W < 1000)) ? 1 : 0);
    var card = measureCard(cardLevel);

    /* ----- 箱を収める枠（文字の余白を取る） ----- */
    // 図が低いときは、下の余白を目盛りと軸の名前の文字の高さから決める（fs の倍数だと講義向けの表示で箱が潰れる）
    var mL = fs * 3.4, mR = fs * 2.6, mT = legendH + fs * (H < 300 ? 0.9 : 1.6);
    var mB = (H < 300 ? fz(fs * 0.82) * 1.4 + fz(fs * 0.9) * 1.4 : fs * 3.2) + footH;
    var rect = { x: mL, y: mT, w: Math.max(40, W - mL - mR), h: Math.max(40, H - mT - mB) };
    function S2(p) { return V.project(p); }
    function path(pts) {
      ctx.beginPath();
      for (var i = 0; i < pts.length; i++) {
        var s = S2(pts[i]);
        if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y);
      }
    }
    function stroke(pts, color, w, alpha, dash) {
      if (!pts || pts.length < 2) return;
      // save/restore は重いので、変える値だけを毎回設定して戻す
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.globalAlpha = alpha == null ? 1 : alpha;
      if (dash) ctx.setLineDash(dash);
      path(pts); ctx.stroke();
      if (dash) ctx.setLineDash(NODASH);
      ctx.globalAlpha = 1;
    }
    function clipStroke(pts, color, w, alpha, dash) {
      P.clipPolyline(pts, lo, hi).forEach(function (part) { stroke(part, color, w, alpha, dash); });
    }

    // 視点と枠から、壁・目盛りの刻みなどを決める（札のために枠を縮めたら、やり直す）
    var V, vd, vdN, xw, xf, yw, yf, zf = lo[2], wallXVis, wallYVis, floorVis, sideness, hullS;
    var lenX, lenY, lenZ, stepX, stepY, stepZ, TX, TY, TZ;
    function ticks(a, b, st) { var out = [], v; for (v = Math.ceil(a / st - 1e-9) * st; v <= b + 1e-9; v += st) out.push(Math.abs(v) < st * 1e-6 ? 0 : v); return out; }
    function edgeLen(a, b) { var p = S2(a), q = S2(b); return Math.hypot(p.x - q.x, p.y - q.y); }
    function setup() {
      V = P.view({ box: { x: R.x, y: R.y, z: R.z }, size: BOX_SIZE, az: az, el: el, zoom: zoom, rect: rect });
      vd = V.viewDirData; vdN = V.viewDir;
      // 奥の壁（見る人から遠い側）
      xw = vd[0] > 0 ? lo[0] : hi[0]; xf = xw === lo[0] ? hi[0] : lo[0];
      yw = vd[1] > 0 ? lo[1] : hi[1]; yf = yw === lo[1] ? hi[1] : lo[1];
      wallXVis = Math.abs(vdN[0]) > 0.04; wallYVis = Math.abs(vdN[1]) > 0.04; floorVis = Math.abs(vdN[2]) > 0.04;
      // 軸の 1 本に沿って見ている度合い（真横・真上で 1）
      sideness = Math.max(Math.abs(vdN[0]), Math.abs(vdN[1]), Math.abs(vdN[2]));
      hullS = convexHull(V.corners.map(function (q) { return V.project(q); }));
      // 目盛りの刻み（画面での長さから決める）
      lenX = Math.max(edgeLen([lo[0], yf, zf], [hi[0], yf, zf]), edgeLen([lo[0], yw, lo[2]], [hi[0], yw, lo[2]]));
      lenY = Math.max(edgeLen([xf, lo[1], zf], [xf, hi[1], zf]), edgeLen([xw, lo[1], lo[2]], [xw, hi[1], lo[2]]));
      lenZ = edgeLen([xw, yf, lo[2]], [xw, yf, hi[2]]);
      stepX = niceStep(hi[0] - lo[0], clamp(Math.floor(lenX / (fs * 4.2)), 2, 8));
      stepY = niceStep(hi[1] - lo[1], clamp(Math.floor(lenY / (fs * 4.2)), 2, 8));
      stepZ = niceStep(hi[2] - lo[2], clamp(Math.floor(lenZ / (fs * 2.6)), 2, 10));
      TX = ticks(lo[0], hi[0], stepX); TY = ticks(lo[1], hi[1], stepY); TZ = ticks(lo[2], hi[2], stepZ);
    }
    setup();
    // 軸の文字が置かれる場所（描かずに位置だけ求める）
    var dry = false;
    function axisRects() {
      var saved = placed;
      placed = []; dry = true;
      drawAxes();
      var r = placed;
      placed = saved; dry = false;
      return r;
    }

    // 式の札を置く隅を選ぶ。箱と大きく重なるなら、箱の枠を縮めて場所を空ける。
    // 式が成り立たない知らせは、図が低いときは下の注記に出している（札と二重に出さない）
    var showCard = !!D && card.lines.length > 0 && L.surface && L.card && !(invalid && H < 300), staleCard = false;
    var cardPos = null;
    // 縮める前の箱の縮尺（札のために箱をどこまで小さくしてよいかの基準）
    function scaleFor(r) { return P.view({ box: { x: R.x, y: R.y, z: R.z }, size: BOX_SIZE, az: az, el: el, zoom: 1, rect: r }).scale; }
    var baseRect = { x: rect.x, y: rect.y, w: rect.w, h: rect.h }, baseScale = scaleFor(baseRect);
    while (showCard) {
      if (card.w > W - pad * 2 || card.h > H - legendH - footH - pad) {
        if (cardLevel < 2) { card = measureCard(++cardLevel); continue; }
        showCard = false; break;
      }
      // 置き場所の計算は重いので、向き・範囲・大きさ・曲線が変わったときだけやり直す
      // 回している間（向きだけが変わる間）は、0.15 秒に 1 回だけ選び直す
      var vkey = [Math.round(az), Math.round(el), zoom.toFixed(2)].join('|');
      var ckey = [W, H, R.x[0].toFixed(1), R.x[1].toFixed(1), R.y[0].toFixed(1), R.y[1].toFixed(1), R.z[1].toFixed(1),
        C ? C.stamp : '-', L.curve, L.proj, L.surface, L.snaps, L.trail, card.w.toFixed(0), card.h.toFixed(0), (env.snapshots || []).length,
        D ? (D.rap.toFixed(1) + D.lap.toFixed(1) + D.co.toFixed(1)) : ''].join('|');
      var cc = S.cardCache;
      if (!env.exporting && cc && cc.key === ckey && (cc.vkey === vkey || (t - cc.t < 150 && cc.pos.content <= 0.02))) {
        cardPos = cc.pos;
        if (cc.vkey !== vkey) staleCard = true;   // 止まったあとで選び直すため、もう一度描く
      }
      else {
        cardPos = chooseCorner(V, card, W, H, legendH, footH, pad, contentOf(V), S, axisRects());
        if (!env.exporting) S.cardCache = { key: ckey, vkey: vkey, pos: cardPos, t: t };
      }
      if (cardPos.content <= 0.02) break;
      // どこに置いても中身と重なる：札の分だけ箱の枠を空ける。
      // 横を空ける（札の幅だけ）か、上を空ける（札の高さだけ）か、箱が大きく残るほうにする。
      var top = legendH + pad * 0.4;
      var rSide = { x: baseRect.x, y: baseRect.y, w: Math.max(40, W - card.w - pad * 2 - baseRect.x - fs * 0.6), h: baseRect.h };
      var yTop = top + card.h + fs * 1.6;
      var rTop = { x: baseRect.x, y: yTop, w: baseRect.w, h: Math.max(40, baseRect.y + baseRect.h - yTop) };
      var sSide = scaleFor(rSide), sTop = scaleFor(rTop), useTop = sTop >= sSide;
      var sBest = Math.max(sSide, sTop);
      // 箱が小さくなりすぎるなら、札を短くする。いちばん短くしても足りなければ札を出さない（図を優先）。
      // 図が低い（300px 未満）ときは、箱を縮めずに枠いっぱいに使う。空いた隅が無ければ札を出さない
      if (H < 300) { showCard = false; cardPos = null; break; }
      if (sBest < baseScale * 0.75 && cardLevel < 2) { card = measureCard(++cardLevel); continue; }
      if (sBest < baseScale * 0.55) { showCard = false; cardPos = null; break; }
      var nr = useTop ? rTop : rSide;
      rect.x = nr.x; rect.y = nr.y; rect.w = nr.w; rect.h = nr.h;
      setup();
      cardPos = { x: W - pad - card.w, y: top, score: 0, content: 0, key: useTop ? 'top' : 'side' };
      break;
    }
    if (!showCard) cardPos = null;
    if (showCard && cardPos) {
      if (!env.exporting) S.cardKey = cardPos.key;
      placed.push({ x: cardPos.x, y: cardPos.y, w: card.w, h: card.h });
    }
    // 札を置く場所を決めるための「中身」（曲線・点・壁への投影・面の縁）の画面の位置
    function contentOf(V0) {
      var pts = [], polys = [];
      function addPts(list) {
        for (var i = 1; i < list.length; i++) {
          var a = V0.project(list[i - 1]), b = V0.project(list[i]);
          var n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8));
          for (var k = 0; k <= n; k++) pts.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n });
        }
      }
      var cp = C && C.pts;
      var vdq = V0.viewDirData;
      var xwq = vdq[0] > 0 ? lo[0] : hi[0], ywq = vdq[1] > 0 ? lo[1] : hi[1];
      if (cp && L.curve) {
        addPts(P.clipPolyline(cp, lo, hi).reduce(function (a, b) { return a.concat(b); }, []));
        if (L.proj) {
          addPts(cp.map(function (p) { return [p[0], ywq, clamp(p[2], lo[2], hi[2])]; }));
          addPts(cp.map(function (p) { return [xwq, p[1], clamp(p[2], lo[2], hi[2])]; }));
        }
      }
      if (D) {
        var hq = heightFn(D), sl = [], sl2 = [], i;
        pts.push(V0.project([D.rap, D.lap, D.co]));
        if (L.proj) {
          for (i = 0; i <= 24; i++) { var xx = lo[0] + (hi[0] - lo[0]) * i / 24; sl.push([xx, ywq, hq(xx, D.lap)]); }
          for (i = 0; i <= 24; i++) { var yy = lo[1] + (hi[1] - lo[1]) * i / 24; sl2.push([xwq, yy, hq(D.rap, yy)]); }
          P.clipPolyline(sl, lo, hi).forEach(addPts);
          P.clipPolyline(sl2, lo, hi).forEach(addPts);
        }
        if (L.surface) {
          var ol = surfaceOutline(hq, lo, hi);
          if (ol.length > 2) polys.push(ol.map(V0.project));
        }
      }
      (env.snapshots || []).forEach(function (sn) {
        var se = sn && sn.eq;
        if (!se) return;
        var m = snapData(se), sp = m.point;
        if (sp) pts.push(V0.project(sp));
        if (m.pts.length > 1 && L.snaps && L.curve) P.clipPolyline(m.pts, lo, hi).forEach(addPts);
        if (sp && D && L.snaps) addPts([sp, [D.rap, D.lap, D.co]]);
      });
      var tr = eq && eq.trail;
      if (tr && tr.length > 1 && L.trail) {
        P.clipPolyline(tr.map(function (p) { return [p.rap, p.lap, p.co]; }), lo, hi).forEach(addPts);
      }
      if (eq && eq.measured && fin(eq.measured.rap)) pts.push(V0.project([eq.measured.rap, eq.measured.lap, eq.measured.co]));
      var boxes = polys.map(function (pl) {
        var b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
        pl.forEach(function (q) { b.x0 = Math.min(b.x0, q.x); b.x1 = Math.max(b.x1, q.x); b.y0 = Math.min(b.y0, q.y); b.y1 = Math.max(b.y1, q.y); });
        return b;
      });
      return { pts: pts, polys: polys, boxes: boxes };
    }


    /* ===== 1. 床と奥の壁 ===== */
    // 中身は上の帯（凡例）と下の注記にかからないよう切り取る（拡大したときに凡例へ描き込まない）
    ctx.save();
    ctx.beginPath(); ctx.rect(0, legendH, W, Math.max(0, H - legendH - footH)); ctx.clip();
    var gridC = th.grid, axisC = th.axis;
    var gw = Math.max(1, lw * 0.55);
    function face(poly, vis) {
      if (!vis) return;
      ctx.save();
      ctx.fillStyle = dark ? rgba(th.ink, 0.025) : rgba(th.axis, 0.045);
      path(poly); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    face([[lo[0], lo[1], zf], [hi[0], lo[1], zf], [hi[0], hi[1], zf], [lo[0], hi[1], zf]], floorVis);
    face([[lo[0], yw, lo[2]], [hi[0], yw, lo[2]], [hi[0], yw, hi[2]], [lo[0], yw, hi[2]]], wallYVis);
    face([[xw, lo[1], lo[2]], [xw, hi[1], lo[2]], [xw, hi[1], hi[2]], [xw, lo[1], hi[2]]], wallXVis);
    function gridLine(a, b, isZero) { stroke([a, b], isZero ? axisC : gridC, isZero ? gw * 1.3 : gw, 1); }
    if (floorVis) {
      TX.forEach(function (v) { gridLine([v, lo[1], zf], [v, hi[1], zf], v === 0); });
      TY.forEach(function (v) { gridLine([lo[0], v, zf], [hi[0], v, zf], v === 0); });
    }
    if (wallYVis) {
      TX.forEach(function (v) { gridLine([v, yw, lo[2]], [v, yw, hi[2]], v === 0); });
      TZ.forEach(function (v) { gridLine([lo[0], yw, v], [hi[0], yw, v], false); });
    }
    if (wallXVis) {
      TY.forEach(function (v) { gridLine([xw, v, lo[2]], [xw, v, hi[2]], v === 0); });
      TZ.forEach(function (v) { gridLine([xw, lo[1], v], [xw, hi[1], v], false); });
    }
    // 箱の縁（床の 4 辺と、奥の壁の縁）
    var edgeW = Math.max(1, lw * 0.7);
    stroke([[lo[0], lo[1], zf], [hi[0], lo[1], zf], [hi[0], hi[1], zf], [lo[0], hi[1], zf], [lo[0], lo[1], zf]], axisC, edgeW, 0.9);
    stroke([[xw, yw, lo[2]], [xw, yw, hi[2]]], axisC, edgeW, 0.9);
    stroke([[lo[0], yw, hi[2]], [hi[0], yw, hi[2]]], axisC, edgeW * 0.8, 0.5);
    stroke([[xw, lo[1], hi[2]], [xw, hi[1], hi[2]]], axisC, edgeW * 0.8, 0.5);
    stroke([[xf, yw, lo[2]], [xf, yw, hi[2]]], axisC, edgeW * 0.8, 0.5);
    stroke([[xw, yf, lo[2]], [xw, yf, hi[2]]], axisC, edgeW * 0.8, 0.5);

    if (!D) {
      // 値がまだ無い
      var msg = '循環平衡の値を待っています', cxm = rect.x + rect.w / 2, cym = rect.y + rect.h / 2;
      ctx.font = fs + 'px ' + FU;
      var mw = ctx.measureText(msg).width + fs * 1.6, mh = fs * 2.2;
      ctx.fillStyle = rgba(th.paper, 0.92); ctx.strokeStyle = th.line; ctx.lineWidth = 1;
      roundRect(cxm - mw / 2, cym - mh / 2, mw, mh, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = th.ink3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(msg, cxm, cym);
      placed.push({ x: cxm - mw / 2, y: cym - mh / 2, w: mw, h: mh });
      ctx.restore();   // 切り取りを外す
      drawAxes();
      drawLegend();
      ctx.restore();
      S.frame = null;
      return;
    }

    var h = heightFn(D), grad = gradFn(D);
    var useSurface = L.surface;
    function side(p) { return P.heightFieldSide(p, h, grad, vd); }

    /* ===== 2. 壁への投影 ===== */
    var curvePts = C && C.pts ? C.pts : null;
    var curveAlpha = C && C.pending ? 0.38 : 1;
    var hoverables = [];     // ホバーで名前を出すもの
    var guyLabel = null;     // 古典的な静脈還流曲線の名札を付ける線
    if (L.proj) {
      var shadowC = th.co, sliceC = th.vr, sw = Math.max(1.2, lw * 0.95);
      var xs = [], k, n = 64;
      for (k = 0; k <= n; k++) xs.push(lo[0] + (hi[0] - lo[0]) * k / n);
      var ys = [];
      for (k = 0; k <= n; k++) ys.push(lo[1] + (hi[1] - lo[1]) * k / n);
      if (wallYVis) {
        // 奥の壁（右房圧–流量）：面をいまの左房圧で切った線と、曲線の影（右心の心機能曲線）
        var sl = xs.map(function (x) { return [x, yw, h(x, D.lap)]; });
        clipStroke(sl, sliceC, sw, 0.85, [lw * 3, lw * 2]);
        hoverables.push({ kind: 'line', pts: sl, name: '面をいまの左房圧（' + fmt(D.lap, 1) + ' mmHg）で切った線', sub: '奥の壁：右房圧と流量' });
        // 古典的な静脈還流曲線（体循環だけの式。傾き −1／静脈還流抵抗で、平衡点を通る。古典的な図と同じ線）。
        // 面の切り口（左房圧を固定）とは傾きが少し違う（流量が変わると肺の血管の血液量が変わり、その分が体循環とのあいだで移る）。
        // 右房圧と流量の向き（古典的な図の向き）に近いほど濃く描く。補助循環のときは計算の前提が合わないので描かない。
        var gEq = eq && eq.guyton, gA = clamp((Math.abs(vdN[1]) - 0.8) / 0.15, 0, 1);
        if (gEq && gA > 0.02 && !(eff.ecmo > 0)) {
          var gl0 = guytonLine(S, gEq, eq && eq.point, lo, hi), gl = gl0 && gl0.map(function (p) { return [p[0], yw, p[2]]; });
          if (gl) {
            clipStroke(gl, th.ink2, sw, 0.85 * gA, [lw * 0.5, lw * 2.4]);
            hoverables.push({ kind: 'line', pts: gl, name: '古典的な静脈還流曲線（体循環の血液量を固定）', sub: '奥の壁：右房圧と流量' });
            if (gA > 0.8) guyLabel = gl;
          }
        }
        if (curvePts && L.curve) {
          var cs = curvePts.map(function (p) { return [p[0], yw, p[2]]; });
          clipStroke(cs, shadowC, sw, 0.6 * curveAlpha);
          hoverables.push({ kind: 'line', pts: cs, name: '曲線の影（右心の心機能曲線）', sub: '奥の壁：右房圧と流量' });
        }
      }
      if (wallXVis) {
        // 横の壁（左房圧–流量）：面をいまの右房圧で切った線と、曲線の影（左心の曲線）
        var sl2 = ys.map(function (y) { return [xw, y, h(D.rap, y)]; });
        clipStroke(sl2, sliceC, sw, 0.85, [lw * 3, lw * 2]);
        hoverables.push({ kind: 'line', pts: sl2, name: '面をいまの右房圧（' + fmt(D.rap, 1) + ' mmHg）で切った線', sub: '横の壁：左房圧と流量' });
        if (curvePts && L.curve) {
          var cs2 = curvePts.map(function (p) { return [xw, p[1], p[2]]; });
          clipStroke(cs2, shadowC, sw, 0.6 * curveAlpha);
          hoverables.push({ kind: 'line', pts: cs2, name: '曲線の影（左心の曲線）', sub: '横の壁：左房圧と流量' });
        }
      }
      if (floorVis && curvePts && L.curve) {
        var fl = curvePts.map(function (p) { return [p[0], p[1], zf]; });
        clipStroke(fl, th.ink3, sw * 0.9, 0.55 * curveAlpha);
      }
    }
    // 平衡点の影（床・奥の壁・横の壁）
    var shadowR = Math.max(2.5, lw * 1.6);
    function shadowDot(p, vis) {
      if (!vis || !inBox(p)) return;
      var s = S2(p);
      ctx.save();
      ctx.fillStyle = rgba(th.eq, dark ? 0.35 : 0.28);
      ctx.beginPath(); ctx.arc(s.x, s.y, shadowR, 0, 6.2832); ctx.fill();
      ctx.restore();
    }
    function inBox(p) {
      return p[0] >= lo[0] - 1e-6 && p[0] <= hi[0] + 1e-6 && p[1] >= lo[1] - 1e-6 && p[1] <= hi[1] + 1e-6 && p[2] >= lo[2] - 1e-6 && p[2] <= hi[2] + 1e-6;
    }
    var EP = [D.rap, D.lap, D.co];
    shadowDot([D.rap, D.lap, zf], floorVis);
    shadowDot([D.rap, yw, D.co], wallYVis);
    shadowDot([xw, D.lap, D.co], wallXVis);

    /* ===== 3. 線と点を、面の奥と手前に分けて集める ===== */
    var back = [], front = [];
    function addLine(pts, style, opt) {
      opt = opt || {};
      var parts = P.clipPolyline(pts, lo, hi);
      parts.forEach(function (part) {
        var sub = subdivide(part, V, opt.step || 0.05);
        var pieces = useSurface ? P.splitBySign(sub, side) : [{ pts: sub, sign: 1 }];
        pieces.forEach(function (pc) {
          var list = pc.sign > 0 ? front : back;
          if (opt.fine) {
            for (var i = 1; i < pc.pts.length; i++) {
              (function (a, b) {
                list.push({ d: (V.depth(a) + V.depth(b)) / 2, layer: opt.layer || 0, draw: function () { stroke([a, b], style.color, style.w, style.alpha, style.dash); } });
              })(pc.pts[i - 1], pc.pts[i]);
            }
          } else {
            list.push({ d: P.meanDepth(V, pc.pts), layer: opt.layer || 0, draw: function () { stroke(pc.pts, style.color, style.w, style.alpha, style.dash); } });
          }
        });
      });
    }
    function addItem(p, layer, fn) {
      if (!inBox(p)) return;
      var sd = useSurface ? side(p) : 1;
      (sd >= -1e-6 ? front : back).push({ d: V.depth(p), layer: layer, draw: fn });
    }

    // 平衡点から床・壁への垂線
    var guideC = th.eq, guideW = Math.max(1, lw * 0.7), guideDash = [lw * 2.2, lw * 2.2];
    // 壁が真横を向いて見えないときも、軸へ向かう補助線として描く（古典的な図の破線にあたる）
    // 壁が真横を向くときは、その軸の数値の札がある縁へ向ける。
    var gx = wallXVis ? xw : xf, gy = wallYVis ? yw : yf;
    addLine([EP, [D.rap, D.lap, zf]], { color: guideC, w: guideW, alpha: 0.55, dash: guideDash });
    addLine([EP, [D.rap, gy, D.co]], { color: guideC, w: guideW, alpha: 0.55, dash: guideDash });
    addLine([EP, [gx, D.lap, D.co]], { color: guideC, w: guideW, alpha: 0.55, dash: guideDash });
    // 床の上で、垂線の足から軸の縁へ（数値の札へつなぐ）
    if (floorVis) {
      stroke(clipSeg([D.rap, D.lap, zf], [D.rap, yf, zf]), guideC, guideW * 0.8, 0.3, guideDash);
      stroke(clipSeg([D.rap, D.lap, zf], [xf, D.lap, zf]), guideC, guideW * 0.8, 0.3, guideDash);
    }
    function clipSeg(a, b) { var c = P.clipSegment(a, b, lo, hi); return c ? [c[0], c[1]] : null; }

    // 統合心拍出量曲線
    if (L.curve && curvePts) {
      // 半透明（計算中）のときは区間ごとに分けると継ぎ目が濃く見えるので、まとめて描く
      addLine(curvePts, { color: th.co, w: lw * 2.1, alpha: curveAlpha }, { fine: curveAlpha >= 1, layer: 2 });
      hoverables.push({ kind: 'line', pts: curvePts, name: '統合心拍出量曲線', curve: true });
      // 掃引の各点の印と、床への細い垂線
      (C.raw || []).forEach(function (p) {
        var q = [p[0], p[1], p[2]];
        if (floorVis) addLine([q, [p[0], p[1], zf]], { color: th.co, w: Math.max(0.8, lw * 0.5), alpha: 0.32 * curveAlpha });
        addItem(q, 3, function () {
          var s = S2(q);
          ctx.save();
          ctx.globalAlpha = curveAlpha;
          ctx.fillStyle = th.paper; ctx.strokeStyle = th.co; ctx.lineWidth = Math.max(1.2, lw * 0.8);
          ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(2.2, lw * 1.25), 0, 6.2832); ctx.fill(); ctx.stroke();
          ctx.restore();
        });
        hoverables.push({ kind: 'point', p: q, name: '統合心拍出量曲線の点', dv: p[3], r: 8 });
      });
    }

    // 平衡点の軌跡（古いほど薄く）
    var trail = (eq && eq.trail) || [];
    if (L.trail && trail.length > 1) {
      var tn = trail.length;
      for (var ti = 1; ti < tn; ti++) {
        var a0 = trail[ti - 1], b0 = trail[ti];
        if (!a0 || !b0) continue;
        var age = (tn - 1 - ti) / Math.max(1, tn - 1);
        addLine([[a0.rap, a0.lap, a0.co], [b0.rap, b0.lap, b0.co]],
          { color: th.eq, w: Math.max(1, lw * 0.9), alpha: 0.08 + 0.6 * Math.pow(1 - age, 1.6) }, { layer: 1 });
      }
    }

    // 換気中の、拍ごとの点（呼吸による揺れ）
    if (!env.exporting && eff.vent && eff.vent !== 'none' && env.history && env.history.length > 2) {
      var hist = env.history, nb = Math.min(hist.length, Math.max(6, Math.ceil(2 * (eff.hr || 70) / (eff.rr || 12)) + 1));
      var hp = [];
      for (var hi2 = hist.length - nb; hi2 < hist.length; hi2++) {
        var hb = hist[hi2];
        if (hb && fin(hb.cvp) && fin(hb.lap) && fin(hb.co)) hp.push([hb.cvp, hb.lap, hb.co]);
      }
      // 拍ごとの値は呼吸で大きく揺れるので、線で結ばず小さな点の散らばりとして見せる
      hp.forEach(function (q, i) {
        addItem(q, 1, function () {
          var s = S2(q);
          ctx.save(); ctx.fillStyle = th.ink2; ctx.globalAlpha = 0.25 + 0.55 * (i + 1) / hp.length;
          ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(1.8, lw * 1.0), 0, 6.2832); ctx.fill(); ctx.restore();
        });
      });
    }

    // 記録（A・B・C）
    var snapLabels = [], snapCurveScreen = [];
    if (L.snaps) {
      (env.snapshots || []).forEach(function (sn, si) {
        var se = sn && sn.eq;
        if (!se) return;
        var m = snapData(se);
        var col = th.snaps[si % 3], dash = snapDash(env, si, lw), dashThin = snapDash(env, si, lw * 0.8);
        var sh = m.sh, sq = m.point;
        // 記録の線は細かい前後の判定をしない（粗く分けるだけ。重さを抑える）
        var coarse = { step: 0.14 };
        if (sh) {
          // 斜めからは面の輪郭。真横に近い向きでは輪郭が帯になって読みにくいので、
          // 記録の点を通る切り口（その時の右房圧・左房圧で面を切った線）に替える。
          if (sideness < 0.9) {
            snapEdges(m, lo, hi).forEach(function (pl) {
              addLine(pl, { color: col, w: Math.max(1, lw * 0.8), alpha: 0.75 * (1 - sideness * 0.6), dash: dashThin }, coarse);
            });
          }
          if (sideness > 0.6 && sq) {
            var a1 = clamp((sideness - 0.6) / 0.3, 0, 1), k2, lnx = [], lny = [];
            for (k2 = 0; k2 <= 48; k2++) { var xx3 = lo[0] + (hi[0] - lo[0]) * k2 / 48; lnx.push([xx3, sq[1], sh(xx3, sq[1])]); }
            for (k2 = 0; k2 <= 16; k2++) { var yy3 = lo[1] + (hi[1] - lo[1]) * k2 / 16; lny.push([sq[0], yy3, sh(sq[0], yy3)]); }
            // 右房圧と流量の向きでは「その時の左房圧での切り口」、左房圧と流量の向きでは「その時の右房圧での切り口」
            if (Math.abs(vdN[1]) > 0.6 || Math.abs(vdN[2]) > 0.6) addLine(lnx, { color: col, w: Math.max(1, lw * 0.85), alpha: 0.85 * a1, dash: dashThin }, coarse);
            if (Math.abs(vdN[0]) > 0.6 || Math.abs(vdN[2]) > 0.6) addLine(lny, { color: col, w: Math.max(1, lw * 0.85), alpha: 0.85 * a1, dash: dashThin }, coarse);
          }
        }
        if (m.pts.length > 1 && L.curve) {
          addLine(m.pts, { color: col, w: Math.max(1.1, lw * 0.95), alpha: 0.95, dash: dash }, coarse);
          snapCurveScreen.push(m.pts);
        }
        if (sq) {
          var q = sq;
          // 記録の点から現在の点への矢印
          var dist = Math.hypot(S2(q).x - S2(EP).x, S2(q).y - S2(EP).y);
          if (dist > lw * 8) addArrow(q, EP, col, si);
          addItem(q, 4, function () {
            var s = S2(q), r = Math.max(3.5, lw * 2.2);
            ctx.save(); ctx.fillStyle = col; ctx.strokeStyle = th.paper; ctx.lineWidth = Math.max(1, lw * 0.7);
            ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 6.2832); ctx.fill(); ctx.stroke(); ctx.restore();
          });
          snapLabels.push({ p: q, text: sn.name || 'ABC'[si], color: col });
          hoverables.push({ kind: 'point', p: q, name: '記録 ' + (sn.name || 'ABC'[si]) + (sn.label ? '（' + sn.label + '）' : '') + 'の平衡点', r: 10 });
        }
      });
    }
    function addArrow(from, to, col) {
      var s0 = S2(from), s1 = S2(to);
      var len = Math.hypot(s1.x - s0.x, s1.y - s0.y);
      var cut = Math.max(6, lw * 4.5) / len;           // 点に重ならないよう手前で止める
      var a = P.lerp3(from, to, Math.min(0.45, Math.max(4, lw * 3) / len)), b = P.lerp3(from, to, 1 - cut);
      addLine([a, b], { color: col, w: Math.max(1.1, lw * 0.9), alpha: 0.9 }, { layer: 3 });
      var sb = S2(b), sa = S2(a), ang = Math.atan2(sb.y - sa.y, sb.x - sa.x), hl = Math.max(6, lw * 4);
      addItem(b, 3, function () {
        ctx.save(); ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(sb.x, sb.y);
        ctx.lineTo(sb.x - hl * Math.cos(ang - 0.42), sb.y - hl * Math.sin(ang - 0.42));
        ctx.lineTo(sb.x - hl * Math.cos(ang + 0.42), sb.y - hl * Math.sin(ang + 0.42));
        ctx.closePath(); ctx.fill(); ctx.restore();
      });
    }

    // 入力した測定値（ひし形）
    var meas = eq && eq.measured;
    if (meas && fin(meas.rap) && fin(meas.lap) && fin(meas.co)) {
      var mq = [meas.rap, meas.lap, meas.co];
      addLine([mq, [meas.rap, meas.lap, zf]], { color: th.accent, w: guideW, alpha: 0.6, dash: guideDash });
      addItem(mq, 5, function () {
        var s = S2(mq), r = Math.max(4.5, lw * 2.8);
        ctx.save(); ctx.fillStyle = th.accent; ctx.strokeStyle = th.paper; ctx.lineWidth = Math.max(1.2, lw * 0.8);
        ctx.beginPath(); ctx.moveTo(s.x, s.y - r * 1.25); ctx.lineTo(s.x + r * 1.25, s.y); ctx.lineTo(s.x, s.y + r * 1.25); ctx.lineTo(s.x - r * 1.25, s.y); ctx.closePath();
        ctx.fill(); ctx.stroke(); ctx.restore();
      });
      // 札の文字は「数値から始める」の側が渡す（入力の無い座標をモデルの値で補ったときは、そのことが書いてある）
      var measLab = typeof meas.label === 'string' && meas.label ? meas.label : '入力の点';
      snapLabels.push({ p: mq, text: measLab, color: th.accent });
      hoverables.push({ kind: 'point', p: mq, name: measLab, r: 10 });
    }

    // 平衡点（球）
    var eqR = Math.max(5, lw * 3.3);
    if (inBox(EP)) {
      front.push({ d: V.depth(EP), layer: 9, draw: function () { sphere(S2(EP), eqR); } });
    }
    hoverables.push({ kind: 'point', p: EP, name: '循環平衡点', r: 14, eq: true });
    // 広げられる上限をこえて範囲の外にあるとき：箱の縁に、点のある向きの矢印と札を出す（黙って消さない）
    var outInfo = null;
    if (!inBox(EP)) {
      var qc = [clamp(EP[0], lo[0], hi[0]), clamp(EP[1], lo[1], hi[1]), clamp(EP[2], lo[2], hi[2])], outParts = [];
      if (EP[0] < lo[0] || EP[0] > hi[0]) outParts.push('右房圧 ' + fmt(EP[0], 1) + ' mmHg');
      if (EP[1] < lo[1] || EP[1] > hi[1]) outParts.push('左房圧 ' + fmt(EP[1], 1) + ' mmHg');
      if (EP[2] < lo[2] || EP[2] > hi[2]) outParts.push((eff.ecmo > 0 ? '心臓を通る流量 ' : '心拍出量 ') + fmt(EP[2], 2) + ' L/分');
      outInfo = { q: qc, text: '平衡点は表示の範囲の外（' + outParts.join('・') + '）', vals: outParts.join('・') };
      front.push({ d: V.depth(qc), layer: 9, draw: function () {
        var s0 = S2(qc), s1 = S2(EP), ang = Math.atan2(s1.y - s0.y, s1.x - s0.x), hl = Math.max(9, lw * 5.5);
        var far = Math.hypot(s1.x - s0.x, s1.y - s0.y) > 2;
        ctx.save();
        ctx.strokeStyle = th.eq; ctx.fillStyle = th.eq; ctx.lineWidth = Math.max(1.5, lw);
        ctx.beginPath(); ctx.arc(s0.x, s0.y, eqR * 0.8, 0, 6.2832); ctx.stroke();
        if (far) {
          var tx = s0.x + Math.cos(ang) * (eqR * 0.8 + hl), ty = s0.y + Math.sin(ang) * (eqR * 0.8 + hl);
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(tx - hl * Math.cos(ang - 0.45), ty - hl * Math.sin(ang - 0.45));
          ctx.lineTo(tx - hl * Math.cos(ang + 0.45), ty - hl * Math.sin(ang + 0.45));
          ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      } });
      hoverables.push({ kind: 'point', p: qc, name: outInfo.text, r: 14, out: true });
    }

    function sphere(s, r) {
      ctx.save();
      // 縁取り（地の色）で、後ろの線から浮かせる
      ctx.fillStyle = th.paper;
      ctx.beginPath(); ctx.arc(s.x, s.y, r + Math.max(1.5, lw * 0.8), 0, 6.2832); ctx.fill();
      var g = ctx.createRadialGradient(s.x - r * 0.35, s.y - r * 0.4, r * 0.1, s.x, s.y, r);
      if (dark) { g.addColorStop(0, th.ink); g.addColorStop(0.5, th.eq); g.addColorStop(1, rgba(th.ink3, 1)); }
      else { g.addColorStop(0, rgba(th.ink3, 1)); g.addColorStop(0.55, th.eq); g.addColorStop(1, th.eq); }
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 6.2832); ctx.fill();
      ctx.restore();
    }

    /* ===== 4. 奥の線 → 面 → 手前の線 ===== */
    P.sortByDepth(back).forEach(function (it) { it.draw(); });

    var quads = null;
    if (useSurface) quads = drawSurface();

    P.sortByDepth(front).forEach(function (it) { it.draw(); });

    ctx.restore();   // 切り取りを外す

    /* ===== 5. 文字 ===== */
    drawAxes();
    // 記録と測定値の札：ほかの文字に加えて、曲線（現在と記録）の線にも重ならない所を選ぶ
    var lineScreen = null;
    function lineHit(r) {
      if (!lineScreen) {
        lineScreen = [];
        var lists = snapCurveScreen.slice();
        if (L.curve && curvePts) lists.push(curvePts);
        lists.forEach(function (list) {
          P.clipPolyline(list, lo, hi).forEach(function (part) {
            for (var i = 1; i < part.length; i++) {
              var a = S2(part[i - 1]), b = S2(part[i]);
              var n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4));
              for (var k = 0; k <= n; k++) lineScreen.push(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n);
            }
          });
        });
      }
      for (var j = 0; j < lineScreen.length; j += 2) {
        var x = lineScreen[j], y = lineScreen[j + 1];
        if (x > r.x - 1 && x < r.x + r.w + 1 && y > r.y - 1 && y < r.y + r.h + 1) return true;
      }
      return false;
    }
    snapLabels.forEach(function (sl) {
      if (!inBox(sl.p)) return;
      var s = S2(sl.p);
      var slf = fz(fs * 0.85);
      ctx.font = '600 ' + slf + 'px ' + FU;
      var tw = ctx.measureText(sl.text).width, bh = Math.max(fs * 1.25, slf * 1.3), g = fs * 0.6;
      var cands = [[s.x + g, s.y - bh - fs * 0.2], [s.x - tw - fs * 1.3, s.y - bh - fs * 0.2], [s.x + g, s.y + fs * 0.3], [s.x - tw - fs * 1.3, s.y + fs * 0.3],
        [s.x + g, s.y - bh / 2], [s.x - tw - fs * 1.3, s.y - bh / 2], [s.x - (tw + fs * 0.7) / 2, s.y - bh - fs * 0.6], [s.x - (tw + fs * 0.7) / 2, s.y + fs * 0.6]];
      var chosen = null;
      for (var pass = 0; pass < 2 && !chosen; pass++) {
        for (var ci = 0; ci < cands.length; ci++) {
          if (pass === 1 && ci >= 4) break;
          var r = { x: cands[ci][0], y: cands[ci][1], w: tw + fs * 0.7, h: bh };
          if (overlaps(r) || !(r.x > 0 && r.x + r.w < W && r.y > legendH && r.y + r.h < H)) continue;
          if (pass === 0 && lineHit(r)) continue;
          chosen = r; break;
        }
      }
      if (chosen) {
        var r2 = chosen;
        placed.push(r2);
        ctx.fillStyle = rgba(th.paper, 0.85); ctx.fillRect(r2.x, r2.y, r2.w, r2.h);
        ctx.fillStyle = sl.color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(sl.text, r2.x + fs * 0.35, r2.y + bh / 2);
      }
    });
    // 古典的な静脈還流曲線の名札（右房圧と流量の向きのとき）
    if (guyLabel) {
      var gtext = '古典的な静脈還流曲線', gfs = fz(fs * 0.8);
      ctx.font = gfs + 'px ' + FU;
      var gtw = ctx.measureText(gtext).width + gfs * 0.6, gth = gfs * 1.35, fr = [0.12, 0.22, 0.32, 0.45, 0.6, 0.75], gi;
      for (gi = 0; gi < fr.length; gi++) {
        var gp3 = guyLabel[Math.round(fr[gi] * (guyLabel.length - 1))];
        if (!inBox(gp3)) continue;
        var gs2 = S2(gp3);
        var gr = { x: gs2.x + gfs * 0.3, y: gs2.y - gth - gfs * 0.3, w: gtw, h: gth };
        if (gr.x + gr.w > W - 2 || gr.y < legendH || overlaps(gr) || lineHit(gr)) continue;
        placed.push(gr);
        ctx.fillStyle = rgba(th.paper, 0.8); ctx.fillRect(gr.x, gr.y, gr.w, gr.h);
        ctx.fillStyle = th.ink2; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(gtext, gr.x + gfs * 0.3, gr.y + gth / 2);
        break;
      }
    }
    if (showCard && cardPos) drawCard(cardPos);
    // 範囲の外の平衡点の札（2 行。札より後に描いて、重なっても読めるようにする）
    if (outInfo) {
      var os = S2(outInfo.q), ofs = fz(fs * 0.85), ol1 = '平衡点は表示の範囲の外', ol2 = outInfo.vals;
      ctx.font = '600 ' + ofs + 'px ' + FU;
      var otw = Math.max(ctx.measureText(ol1).width, ctx.measureText(ol2).width) + ofs * 0.8, oth = ofs * 2.7;
      var ocands = [[os.x - otw / 2, os.y + eqR + ofs * 0.4], [os.x - otw / 2, os.y - eqR - oth - ofs * 0.4], [os.x + eqR + ofs * 0.5, os.y - oth / 2], [os.x - eqR - otw - ofs * 0.5, os.y - oth / 2]];
      for (var oi = 0; oi < ocands.length; oi++) {
        var orr = { x: clamp(ocands[oi][0], 2, Math.max(2, W - otw - 2)), y: clamp(ocands[oi][1], legendH + 2, Math.max(legendH + 2, H - footH - oth - 2)), w: otw, h: oth };
        if (oi < ocands.length - 1 && overlaps(orr)) continue;
        placed.push(orr);
        ctx.fillStyle = rgba(th.paper, 0.94); ctx.strokeStyle = th.eq; ctx.lineWidth = 1;
        roundRect(orr.x, orr.y, orr.w, orr.h, 4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = th.ink; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(ol1, orr.x + ofs * 0.4, orr.y + ofs * 0.8);
        ctx.font = ofs + 'px ' + FU; ctx.fillStyle = th.ink2;
        ctx.fillText(ol2, orr.x + ofs * 0.4, orr.y + ofs * 1.95);
        break;
      }
    }

    if (footNote) {
      ctx.font = fz(fs * 0.82) + 'px ' + FU; ctx.fillStyle = th.ink3; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText(footNote, pad, H - pad * 0.5);
    }
    drawLegend();

    // ホバー
    var hoverInfo = null;
    // 回している最中は出さない（down/up の対が崩れても残らないよう、最後に回した時刻で決める）
    if (env.hover && !env.exporting && !(S.lastDragT && t - S.lastDragT < 250)) hoverInfo = pick(env.hover, hoverables, quads);
    if (hoverInfo) drawTip(env.hover, hoverInfo);

    ctx.restore();

    if (!env.exporting) S.frame = { V: V, legendH: legendH, D: D, curve: C && C.raw, lo: lo, hi: hi, card: cardPos && { x: cardPos.x, y: cardPos.y, w: card.w, h: card.h }, labels: placed.slice() };
    if (!env.exporting && (animating || staleCard || (D && D.moving) || (C && C.from) || RR.moving)) queueRedraw(env);

    /* ---------- 面 ---------- */
    function addPoly(sp) {
      var a = 0, i, n = sp.length;
      for (i = 0; i < n; i++) { var p0 = sp[i], p1 = sp[(i + 1) % n]; a += p0.x * p1.y - p1.x * p0.y; }
      var pts = a < 0 ? sp.slice().reverse() : sp;
      pts.forEach(function (s, k) { if (k) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); });
      ctx.closePath();
    }
    function drawSurface() {
      var nx = 16, ny = 16;
      var Q = P.surfaceQuads(h, [lo[0], hi[0]], [lo[1], hi[1]], nx, ny, lo, hi);
      if (!Q.length) return Q;
      var sideFade = Math.max(Math.abs(vdN[0]), Math.abs(vdN[1]));   // 真横に近いほど 1
      var fade = 1 - 0.6 * Math.pow(clamp((sideFade - 0.85) / 0.15, 0, 1), 1.5);
      var aHi = (dark ? 0.34 : 0.30) * fade, aLo = (dark ? 0.10 : 0.08) * fade;
      if (invalid) { aHi *= 0.4; aLo *= 0.4; }       // 式が成り立たないときは薄く（網掛けを重ねる）
      // 流量の高い所ほど濃く（高さの手がかり）
      var g0 = S2([lo[0], lo[1], h(lo[0], lo[1])]), g1 = S2([hi[0], hi[1], Math.max(lo[2], h(hi[0], hi[1]))]);
      var grd = ctx.createLinearGradient(g0.x, g0.y, g1.x, g1.y);
      grd.addColorStop(0, rgba(th.vr, aHi)); grd.addColorStop(1, rgba(th.vr, aLo));
      ctx.save();
      ctx.beginPath();
      // 面が折れて（ひざ）裏と表が同時に見えると、向きの逆な四角形どうしが打ち消して穴があく。
      // 画面での回る向きをそろえてから 1 本の道にして塗る（継ぎ目も出ない）。
      Q.forEach(function (q) {
        q.s = q.poly.map(S2);
        addPoly(q.s);
      });
      ctx.fillStyle = grd;
      ctx.fill('nonzero');
      if (invalid) {
        // 薄い網掛け（画面の斜めの細い線）。同じ道で切り抜いて描く
        ctx.save();
        ctx.clip('nonzero');
        var bxs = Q.reduce(function (b, q) { q.s.forEach(function (p) { b[0] = Math.min(b[0], p.x); b[1] = Math.max(b[1], p.x); b[2] = Math.min(b[2], p.y); b[3] = Math.max(b[3], p.y); }); return b; }, [Infinity, -Infinity, Infinity, -Infinity]);
        var hst = Math.max(6, lw * 4), hx;
        ctx.strokeStyle = rgba(th.vr, dark ? 0.55 : 0.45); ctx.lineWidth = Math.max(0.8, lw * 0.5);
        ctx.beginPath();
        for (hx = bxs[0] - (bxs[3] - bxs[2]); hx < bxs[1]; hx += hst) { ctx.moveTo(hx, bxs[3]); ctx.lineTo(hx + (bxs[3] - bxs[2]), bxs[2]); }
        ctx.stroke();
        ctx.restore();
      }
      // ひざ（大静脈がつぶれて還流が頭打ちの領域）を薄く塗り分ける
      if (D.knee > lo[0]) {
        ctx.beginPath();
        Q.forEach(function (q) {
          var kp = P.clipPolygonPlane(q.poly, 0, D.knee, false);
          if (kp.length < 3) return;
          addPoly(kp.map(S2));
        });
        ctx.fillStyle = rgba(th.ink3, (dark ? 0.22 : 0.16) * fade);
        ctx.fill('nonzero');
        // 網掛け（右房圧一定の細い線を密に）
        var hs = (hi[0] - lo[0]) / 60, x;
        for (x = lo[0] + hs; x < D.knee; x += hs) {
          var ln = [], y;
          for (y = 0; y <= 12; y++) { var yy = lo[1] + (hi[1] - lo[1]) * y / 12; ln.push([x, yy, h(x, yy)]); }
          P.clipPolyline(ln, lo, hi).forEach(function (part) { stroke(part, th.ink3, 0.8, 0.35 * fade); });
        }
      }
      ctx.restore();
      // 面の格子（右房圧一定・左房圧一定）
      var gC = th.vr, gWid = Math.max(0.8, lw * 0.5), gA = (dark ? 0.55 : 0.5) * fade * (invalid ? 0.5 : 1);
      TX.forEach(function (v) {
        var ln = [], j;
        for (j = 0; j <= 16; j++) { var yy = lo[1] + (hi[1] - lo[1]) * j / 16; ln.push([v, yy, h(v, yy)]); }
        clipStroke(ln, gC, gWid, gA);
      });
      TY.forEach(function (v) {
        var ln = [], i;
        for (i = 0; i <= 48; i++) { var xx = lo[0] + (hi[0] - lo[0]) * i / 48; ln.push([xx, v, h(xx, v)]); }
        clipStroke(ln, gC, gWid, gA);
      });
      // 面の縁
      surfaceEdges(h, lo, hi).forEach(function (pl) { stroke(pl, th.vr, Math.max(1, lw * 0.7), 0.75 * Math.max(fade, 0.6)); });
      // いまの右房圧・左房圧で面を切った線（点を通る十字）
      var cx = [], cy = [], i2;
      for (i2 = 0; i2 <= 48; i2++) { var xx2 = lo[0] + (hi[0] - lo[0]) * i2 / 48; cx.push([xx2, D.lap, h(xx2, D.lap)]); }
      for (i2 = 0; i2 <= 16; i2++) { var yy2 = lo[1] + (hi[1] - lo[1]) * i2 / 16; cy.push([D.rap, yy2, h(D.rap, yy2)]); }
      clipStroke(cx, th.vr, Math.max(1.1, lw * 0.85), 0.9);
      clipStroke(cy, th.vr, Math.max(1.1, lw * 0.85), 0.9);
      return Q;
    }

    // 四角が箱の見かけ（凸包）にかかるか
    function rectInHull(r) {
      var pts = [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h], [r.x + r.w / 2, r.y + r.h / 2]], i;
      for (i = 0; i < pts.length; i++) if (P.pointInPolygon(pts[i][0], pts[i][1], hullS)) return true;
      for (i = 0; i < hullS.length; i++) { var h0 = hullS[i]; if (h0.x > r.x && h0.x < r.x + r.w && h0.y > r.y && h0.y < r.y + r.h) return true; }
      return false;
    }

    /* ---------- 軸の目盛りと名前・平衡点の数値の札 ---------- */
    function drawAxes() {
      var tickFs = fz(fs * 0.82), nameFs = fz(fs * 0.9);
      var c3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
      // 外向きの画面の向き（箱の中心から縁へ）
      function outward(edgeMid, dir3) {
        var a = S2(edgeMid);
        var nm = V.toN(edgeMid), q = [nm[0] + dir3[0] * 0.2, nm[1] + dir3[1] * 0.2, nm[2] + dir3[2] * 0.2];
        var b = V.projectN(q);
        var ux = b.x - a.x, uy = b.y - a.y, l = Math.hypot(ux, uy);
        if (l < 1e-3) return { x: 0, y: 1 };
        return { x: ux / l, y: uy / l };
      }
      function alignFor(u) {
        return { a: u.x > 0.38 ? 'left' : (u.x < -0.38 ? 'right' : 'center'), b: u.y > 0.38 ? 'top' : (u.y < -0.38 ? 'bottom' : 'middle') };
      }
      function rectFor(x, y, tw, th0, al) {
        var rx = al.a === 'left' ? x : al.a === 'right' ? x - tw : x - tw / 2;
        var ry = al.b === 'top' ? y : al.b === 'bottom' ? y - th0 : y - th0 / 2;
        return { x: rx - 2, y: ry - 1, w: tw + 4, h: th0 + 2 };
      }
      function label(text, x, y, u, font, color, opts) {
        opts = opts || {};
        ctx.font = font;
        var tw = ctx.measureText(text).width, th0 = parseFloat(font.match(/([\d.]+)px/)[1]) * 1.15;
        var al = alignFor(u), r = rectFor(x, y, tw, th0, al);
        // 図の枠に押し込む
        var dx = 0, dy = 0;
        if (r.x < 2) dx = 2 - r.x; if (r.x + r.w > W - 2) dx = W - 2 - (r.x + r.w);
        if (r.y < legendH) dy = legendH - r.y; if (r.y + r.h > H - 2 - footH) dy = H - 2 - footH - (r.y + r.h);
        // 目盛りの数字と平衡点の札は、位置そのものが値を表すので、大きく押し込むなら描かない（画面の外の目盛り）
        if (opts.noPush && (Math.abs(dx) > fs * 0.6 || Math.abs(dy) > fs * 0.6)) return null;
        r.x += dx; r.y += dy;
        if (!opts.force && overlaps(r)) return null;
        if (opts.hull && rectInHull(r)) return null;
        placed.push(opts.tag ? { x: r.x - 4, y: r.y - 2, w: r.w + 8, h: r.h + 4 } : r);
        if (dry) return r;
        if (opts.tag) {
          ctx.fillStyle = opts.tag;
          roundRect(r.x - 2, r.y - 1, r.w + 4, r.h + 2, 3); ctx.fill();
        }
        ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(text, r.x + 2, r.y + r.h / 2);
        return r;
      }
      var tickFont = tickFs + 'px ' + FN, nameFont = nameFs + 'px ' + FU, tagFont = '600 ' + tickFs + 'px ' + FU;   // 平衡点の札は小数を含むので本文の書体
      var off = fs * 0.55;
      var hasD = !!D;
      // 仰角が 0 に近い斜めの向きでは、右房圧と左房圧の目盛りが同じ高さの 1 行に並んで混ざるので、左房圧を 1 段下げる
      var lowEl = Math.abs(vdN[2]) < 0.25 && Math.abs(vdN[0]) > 0.12 && Math.abs(vdN[1]) > 0.12;
      var offY = off + (lowEl ? tickFs * 1.35 : 0);

      // 右房圧（x）：床の手前の縁
      var xEdgeOk = lenX > 40;
      var ux = outward([c3[0], yf, zf], [0, yf > c3[1] ? 1 : -1, -0.6]);
      // 左房圧（y）：床の横の縁
      var yEdgeOk = lenY > 40;
      var uy = outward([xf, c3[1], zf], [xf > c3[0] ? 1 : -1, 0, -0.6]);
      // 流量（z）：左に見える縦の縁
      var zc1 = [xw, yf], zc2 = [xf, yw];
      var zc = S2([zc1[0], zc1[1], c3[2]]).x <= S2([zc2[0], zc2[1], c3[2]]).x ? zc1 : zc2;
      var zEdgeOk = edgeLen([zc[0], zc[1], lo[2]], [zc[0], zc[1], hi[2]]) > 40;
      var uz = outward([zc[0], zc[1], c3[2]], [zc[0] > c3[0] ? 1 : -1, zc[1] > c3[1] ? 1 : -1, 0]);

      // 先に平衡点の札（数値）を置く。目盛りの数字はそれを避ける。
      if (hasD) {
        var tagBg = th.eq, tagInk = th.paper;
        if (xEdgeOk && D.rap >= lo[0] && D.rap <= hi[0]) {
          var sx = S2([D.rap, yf, zf]);
          label(fmt(D.rap, 1), sx.x + ux.x * off, sx.y + ux.y * off, ux, tagFont, tagInk, { tag: tagBg, force: true, noPush: true });
        }
        if (yEdgeOk && D.lap >= lo[1] && D.lap <= hi[1]) {
          var sy = S2([xf, D.lap, zf]);
          label(fmt(D.lap, 1), sy.x + uy.x * offY, sy.y + uy.y * offY, uy, tagFont, tagInk, { tag: tagBg, force: true, noPush: true });
        }
        if (zEdgeOk && D.co >= lo[2] && D.co <= hi[2]) {
          var sz = S2([zc[0], zc[1], D.co]);
          label(fmt(D.co, 2), sz.x + uz.x * off, sz.y + uz.y * off, uz, tagFont, tagInk, { tag: tagBg, force: true, noPush: true });
          // 壁の上で、平衡点の影から流量の軸へ
          if (!dry && L.proj && wallYVis && zc[1] === yf) stroke(clipSeg([D.rap, yw, D.co], [zc[0], yw, D.co]), guideC, guideW * 0.8, 0.3, guideDash);
          if (!dry && L.proj && wallXVis && zc[0] === xf) stroke(clipSeg([xw, D.lap, D.co], [xw, zc[1], D.co]), guideC, guideW * 0.8, 0.3, guideDash);
        }
      }
      // 軸の名前：目盛りの数字のさらに外側。縁が画面で縦に近いときは、上の端の上に置く。
      ctx.font = tickFont;
      function widest(vals, st) { var m = 0; vals.forEach(function (v) { m = Math.max(m, ctx.measureText(fmt(v, st < 1 ? 1 : 0)).width); }); return m; }
      var tickH = tickFs * 1.15;
      // 名前の置き場所の候補を順に試す：箱の見かけ（凸包）の外で、ほかの文字と重ならない所
      function placeName(text, a, b, u, tickW, isZ, off2) {
        var off = off2 || fs * 0.55;
        var sa = S2(a), sb = S2(b), ex = sb.x - sa.x, ey = sb.y - sa.y;
        var tp = sa.y < sb.y ? sa : sb, bt = sa.y < sb.y ? sb : sa;
        var vertical = Math.abs(ey) > Math.abs(ex) * 1.2;
        var ext = (Math.abs(u.x) > 0.38 ? tickW : 0) + (Math.abs(u.y) > 0.38 ? tickH : 0);
        var dn = off + ext + fs * 0.35, fr = [0.5, 0.38, 0.62, 0.28, 0.72], cands = [], i;
        var above = function () {
          // 縁の上の端の上。外向きが左右どちらかなら、そちらへ寄せて（箱にかからないように）
          if (Math.abs(u.x) > 0.3) cands.push([tp.x + u.x * off, tp.y - tickH * 0.5 - fs * 0.4, { x: u.x > 0 ? 1 : -1, y: -1 }]);
          cands.push([tp.x, tp.y - tickH - fs * 0.5, { x: 0, y: -1 }]);
        };
        var below = function () { cands.push([bt.x, bt.y + tickH + fs * 0.5, { x: 0, y: 1 }]); };
        if (isZ || vertical) above();
        for (i = 0; i < fr.length; i++) { var sm = S2(P.lerp3(a, b, fr[i])); cands.push([sm.x + u.x * dn, sm.y + u.y * dn, u]); }
        if (!(isZ || vertical)) above();
        below();
        for (i = 0; i < cands.length; i++) {
          var r = label(text, cands[i][0], cands[i][1], cands[i][2], nameFont, th.ink2, { hull: true });
          if (r) return r;
        }
        for (i = 0; i < cands.length; i++) {
          var r2 = label(text, cands[i][0], cands[i][1], cands[i][2], nameFont, th.ink2);
          if (r2) return r2;
        }
        return null;
      }
      if (xEdgeOk) placeName('右房圧（mmHg）', [lo[0], yf, zf], [hi[0], yf, zf], ux, widest(TX, stepX));
      if (yEdgeOk) placeName('左房圧（mmHg）', [xf, lo[1], zf], [xf, hi[1], zf], uy, widest(TY, stepY), false, offY);
      if (zEdgeOk) placeName(eff.ecmo > 0 ? '心臓を通る流量（L/分）' : '心拍出量（L/分）', [zc[0], zc[1], lo[2]], [zc[0], zc[1], hi[2]], uz, widest(TZ, stepZ), true);

      var tickOpt = { noPush: true };
      if (xEdgeOk) TX.forEach(function (v) { var s = S2([v, yf, zf]); label(fmt(v, stepX < 1 ? 1 : 0), s.x + ux.x * off, s.y + ux.y * off, ux, tickFont, th.ink3, tickOpt); });
      if (yEdgeOk) TY.forEach(function (v) { var s = S2([xf, v, zf]); label(fmt(v, stepY < 1 ? 1 : 0), s.x + uy.x * offY, s.y + uy.y * offY, uy, tickFont, th.ink3, tickOpt); });
      if (zEdgeOk) TZ.forEach(function (v) { var s = S2([zc[0], zc[1], v]); label(fmt(v, stepZ < 1 ? 1 : 0), s.x + uz.x * off, s.y + uz.y * off, uz, tickFont, th.ink3, tickOpt); });
    }

    function roundRect(x, y, w, h0, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h0 - r); ctx.quadraticCurveTo(x + w, y + h0, x + w - r, y + h0);
      ctx.lineTo(x + r, y + h0); ctx.quadraticCurveTo(x, y + h0, x, y + h0 - r);
      ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
    }

    /* ---------- 式の札 ---------- */
    function drawCard(pos) {
      var f = card.fs, x = pos.x, y = pos.y;
      ctx.save();
      ctx.fillStyle = rgba(th.paper, 0.96);
      ctx.strokeStyle = th.line; ctx.lineWidth = 1;
      roundRect(x, y, card.w, card.h, 6); ctx.fill(); ctx.stroke();
      var ty = y + f * 0.4 + f * 0.72;
      card.lines.forEach(function (ln) {
        var tx = x + f * 0.7;
        if (ln.swatch) {
          ctx.fillStyle = ln.swatch === 'knee' ? rgba(th.ink3, dark ? 0.45 : 0.35) : rgba(th.vr, ln.swatch === 'invalid' ? 0.15 : 0.4);
          ctx.fillRect(tx, ty - f * 0.4, f * 0.9, f * 0.8);
          if (ln.swatch === 'invalid') {
            ctx.save(); ctx.beginPath(); ctx.rect(tx, ty - f * 0.4, f * 0.9, f * 0.8); ctx.clip();
            ctx.strokeStyle = rgba(th.vr, 0.7); ctx.lineWidth = 1; ctx.beginPath();
            for (var hk = -f; hk < f; hk += 4) { ctx.moveTo(tx + hk, ty + f * 0.4); ctx.lineTo(tx + hk + f * 0.8, ty - f * 0.4); }
            ctx.stroke(); ctx.restore();
          }
          tx += f * 1.4;
        }
        ctx.font = (ln.bold ? '600 ' : '') + f + 'px ' + (ln.mono ? NF(ln.text) : FU);
        ctx.fillStyle = ln.bold ? th.ink : (ln.weak ? th.ink3 : th.ink2);
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(ln.text, tx, ty);
        if (ln.value) {
          ctx.font = f + 'px ' + NF(ln.value); ctx.fillStyle = th.ink; ctx.textAlign = 'right';
          ctx.fillText(ln.value, x + card.w - f * 0.7, ty);
        }
        ty += f * 1.45;
      });
      ctx.restore();
    }

    /* ---------- 上の帯 ---------- */
    function drawLegend() {
      S.hits = [];
      legItems.forEach(function (li) {
        var on = !!L[li.it.id], cy = li.y + li.h / 2, kx = li.x;
        ctx.save();
        ctx.globalAlpha = on ? 1 : 0.45;
        var col = li.it.id === 'surface' ? th.vr : li.it.id === 'curve' ? th.co : li.it.id === 'proj' ? th.vr
          : li.it.id === 'trail' ? th.eq : li.it.id === 'card' ? th.ink3 : th.snaps[0];
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = Math.max(1.5, lw);
        if (li.it.id === 'surface') {
          ctx.globalAlpha = on ? 0.35 : 0.15; ctx.fillRect(kx, cy - fs * 0.38, keyW, fs * 0.76);
          ctx.globalAlpha = on ? 1 : 0.45; ctx.lineWidth = 1; ctx.strokeRect(kx + 0.5, cy - fs * 0.38, keyW - 1, fs * 0.76);
        } else if (li.it.id === 'curve') {
          ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.moveTo(kx, cy); ctx.lineTo(kx + keyW, cy); ctx.stroke();
          ctx.fillStyle = th.paper; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(kx + keyW / 2, cy, fs * 0.2, 0, 6.2832); ctx.fill(); ctx.stroke();
        } else if (li.it.id === 'proj') {
          ctx.setLineDash([lw * 2.5, lw * 1.8]); ctx.beginPath(); ctx.moveTo(kx, cy); ctx.lineTo(kx + keyW, cy); ctx.stroke();
        } else if (li.it.id === 'trail') {
          var gr = ctx.createLinearGradient(kx, 0, kx + keyW, 0);
          gr.addColorStop(0, rgba(th.eq, 0.1)); gr.addColorStop(1, rgba(th.eq, 0.85));
          ctx.strokeStyle = gr; ctx.beginPath(); ctx.moveTo(kx, cy + fs * 0.2); ctx.quadraticCurveTo(kx + keyW / 2, cy - fs * 0.5, kx + keyW, cy); ctx.stroke();
        } else if (li.it.id === 'card') {
          // 式の札：小さな札の形
          ctx.fillStyle = th.paper; ctx.strokeStyle = th.ink3; ctx.lineWidth = 1;
          roundRect(kx + 1, cy - fs * 0.42, keyW - 2, fs * 0.84, 3); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = th.ink3; ctx.beginPath();
          ctx.moveTo(kx + keyW * 0.22, cy - fs * 0.12); ctx.lineTo(kx + keyW * 0.78, cy - fs * 0.12);
          ctx.moveTo(kx + keyW * 0.22, cy + fs * 0.14); ctx.lineTo(kx + keyW * 0.6, cy + fs * 0.14); ctx.stroke();
        } else {
          ctx.setLineDash(snapDash(env, 0, lw)); ctx.beginPath(); ctx.moveTo(kx, cy); ctx.lineTo(kx + keyW, cy); ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = on ? 1 : 0.55;
        ctx.font = legendFs + 'px ' + FU; ctx.fillStyle = on ? th.ink2 : th.ink3;
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(li.it.label, kx + keyW + fs * 0.45, cy);
        if (!on) {
          var tw = ctx.measureText(li.it.label).width;
          ctx.strokeStyle = th.ink3; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(kx + keyW + fs * 0.45, cy); ctx.lineTo(kx + keyW + fs * 0.45 + tw, cy); ctx.stroke();
        }
        ctx.restore();
        if (!env.exporting) S.hits.push({ x: li.x - 3, y: li.y, w: li.w - fs * 0.5, h: li.h, act: 'layer', id: li.it.id });
      });
      // 右端：計算中・向きを戻す
      var rx = W - pad;
      ctx.font = fz(fs * 0.85) + 'px ' + FU;
      var by = pad * 0.6 + rowH / 2;
      if (showReset) {
        var bw = ctx.measureText(resetLabel).width + fs * 1.0, bh = fs * 1.45;
        var bx = rx - bw;
        ctx.save();
        ctx.fillStyle = th.paper; ctx.strokeStyle = th.line; ctx.lineWidth = 1;
        roundRect(bx, by - bh / 2, bw, bh, 5); ctx.fill(); ctx.stroke();
        ctx.fillStyle = th.accent; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(resetLabel, bx + bw / 2, by);
        ctx.restore();
        S.hits.push({ x: bx, y: by - bh / 2, w: bw, h: bh, act: 'reset' });
        rx = bx - fs * 0.6;
      }
      if (showPending) {
        var pw = ctx.measureText(pendingLabel).width;
        ctx.save();
        ctx.fillStyle = th.ink3; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText(pendingLabel, rx, by);
        // 小さな回る印（動きを控える設定では止める）
        var ph = reducedMotion() ? 0 : (t / 600) % 1;
        var cxp = rx - pw - fs * 0.75, r0 = fs * 0.36;
        ctx.strokeStyle = th.line; ctx.lineWidth = Math.max(1.5, lw * 0.9);
        ctx.beginPath(); ctx.arc(cxp, by, r0, 0, 6.2832); ctx.stroke();
        ctx.strokeStyle = th.accent;
        ctx.beginPath(); ctx.arc(cxp, by, r0, ph * 6.2832, ph * 6.2832 + 1.8); ctx.stroke();
        ctx.restore();
        if (!reducedMotion()) queueRedraw(env);
      }
    }

    /* ---------- ホバー ---------- */
    function pick(hp, list, Q) {
      var best = null, bd = Infinity, i;
      for (i = 0; i < list.length; i++) {
        var it = list[i];
        if (it.kind === 'point') {
          if (!inBox(it.p)) continue;
          var s = S2(it.p), d = Math.hypot(s.x - hp.x, s.y - hp.y);
          if (d < (it.r || 10) && d - (it.eq ? 6 : 0) < bd) { bd = d - (it.eq ? 6 : 0); best = { it: it, p: it.p }; }
        }
      }
      if (best) return describePick(best);
      for (i = 0; i < list.length; i++) {
        var ln = list[i];
        if (ln.kind !== 'line') continue;
        P.clipPolyline(ln.pts, lo, hi).forEach(function (part) {
          for (var j = 1; j < part.length; j++) {
            var a = S2(part[j - 1]), b = S2(part[j]);
            var dd = P.distToSegment(hp.x, hp.y, a, b);
            if (dd < 7 && dd < bd) {
              var l2 = (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y);
              var tt = l2 > 0 ? clamp(((hp.x - a.x) * (b.x - a.x) + (hp.y - a.y) * (b.y - a.y)) / l2, 0, 1) : 0;
              bd = dd; best = { it: ln, p: P.lerp3(part[j - 1], part[j], tt) };
            }
          }
        });
      }
      if (best) return describePick(best);
      if (Q && Q.length) {
        var hit = null, hd = -Infinity;
        Q.forEach(function (q) {
          if (!q.s || !P.pointInPolygon(hp.x, hp.y, q.s)) return;
          // 三角形に分けて、画面の点からデータの値を戻す
          for (var k = 1; k + 1 < q.s.length; k++) {
            var w = bary(hp, q.s[0], q.s[k], q.s[k + 1]);
            if (!w) continue;
            var p3 = [0, 1, 2].map(function (c) { return w[0] * q.poly[0][c] + w[1] * q.poly[k][c] + w[2] * q.poly[k + 1][c]; });
            var dp = V.depth(p3);
            if (dp > hd) { hd = dp; hit = p3; }
          }
        });
        if (hit) {
          hit[2] = h(hit[0], hit[1]);
          return {
            title: hit[0] < D.knee ? '静脈還流平面（頭打ちの領域）' : '静脈還流平面',
            rows: [['右房圧', fmt(hit[0], 1) + ' mmHg'], ['左房圧', fmt(hit[1], 1) + ' mmHg'], ['還流量', fmt(hit[2], 2) + ' L/分']],
            note: hit[0] < D.knee ? '右房圧が 0 付近より低いと大静脈がつぶれ、還流はほとんど増えない' : ''
          };
        }
      }
      return null;
    }
    function describePick(b) {
      var it = b.it, p = b.p;
      var rows = [];
      if (it.eq) {
        rows = [['右房圧', fmt(p[0], 1) + ' mmHg'], ['左房圧', fmt(p[1], 1) + ' mmHg'], ['心拍出量', fmt(p[2], 2) + ' L/分']];
        if (eq && eq.point && fin(eq.point.map)) rows.push(['平均動脈圧', fmt(eq.point.map, 0) + ' mmHg']);
        return { title: '循環平衡点（周期平均）', rows: rows };
      }
      if (it.out) return { title: it.name, rows: [], note: '箱の縁の矢印の先にあります' };
      if (it.kind === 'point') {
        rows = [['右房圧', fmt(p[0], 1) + ' mmHg'], ['左房圧', fmt(p[1], 1) + ' mmHg'], ['流量', fmt(p[2], 2) + ' L/分']];
        if (fin(it.dv)) rows.unshift(['負荷血液量の差', (it.dv > 0 ? '＋' : '') + fmt(it.dv, 0) + ' mL']);
        return { title: it.name, rows: rows };
      }
      var subName = it.sub ? it.sub : '';
      if (it.curve) rows = [['右房圧', fmt(p[0], 1) + ' mmHg'], ['左房圧', fmt(p[1], 1) + ' mmHg'], ['流量', fmt(p[2], 2) + ' L/分']];
      else if (it.sub && it.sub.indexOf('奥') === 0) rows = [['右房圧', fmt(p[0], 1) + ' mmHg'], ['流量', fmt(p[2], 2) + ' L/分']];
      else rows = [['左房圧', fmt(p[1], 1) + ' mmHg'], ['流量', fmt(p[2], 2) + ' L/分']];
      return { title: it.name, rows: rows, note: subName };
    }
    function drawTip(hp, info) {
      var f = fz(fs * 0.85);
      ctx.save();
      ctx.font = '600 ' + f + 'px ' + FU;
      var w0 = ctx.measureText(info.title).width;
      ctx.font = f + 'px ' + FU;
      if (info.note) w0 = Math.max(w0, ctx.measureText(info.note).width);
      var colW = 0, valW = 0;
      info.rows.forEach(function (r) {
        ctx.font = f + 'px ' + FU; colW = Math.max(colW, ctx.measureText(r[0]).width);
        ctx.font = f + 'px ' + NF(r[1]); valW = Math.max(valW, ctx.measureText(r[1]).width);
      });
      var bw = Math.max(w0, colW + valW + f * 1.2) + f * 1.2;
      var lines = 1 + info.rows.length + (info.note ? 1 : 0);
      var bh = lines * f * 1.4 + f * 0.6;
      var x = hp.x + 14, y = hp.y + 14;
      if (x + bw > W - 4) x = hp.x - 14 - bw;
      if (y + bh > H - 4) y = hp.y - 14 - bh;
      x = clamp(x, 4, Math.max(4, W - bw - 4)); y = clamp(y, 4, Math.max(4, H - bh - 4));
      ctx.fillStyle = rgba(th.paper, 0.96); ctx.strokeStyle = th.axis; ctx.lineWidth = 1;
      roundRect(x, y, bw, bh, 6); ctx.fill(); ctx.stroke();
      var ty = y + f * 0.3 + f * 0.7;
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.font = '600 ' + f + 'px ' + FU; ctx.fillStyle = th.ink; ctx.fillText(info.title, x + f * 0.6, ty); ty += f * 1.4;
      info.rows.forEach(function (r) {
        ctx.font = f + 'px ' + FU; ctx.fillStyle = th.ink2; ctx.textAlign = 'left'; ctx.fillText(r[0], x + f * 0.6, ty);
        ctx.font = f + 'px ' + NF(r[1]); ctx.fillStyle = th.ink; ctx.textAlign = 'right'; ctx.fillText(r[1], x + bw - f * 0.6, ty);
        ty += f * 1.4;
      });
      if (info.note) { ctx.font = f + 'px ' + FU; ctx.fillStyle = th.ink3; ctx.textAlign = 'left'; ctx.fillText(info.note, x + f * 0.6, ty); }
      ctx.restore();
    }
  }

  // 三角形 abc の中の点 p の重み（外なら null）
  function bary(p, a, b, c) {
    var v0x = b.x - a.x, v0y = b.y - a.y, v1x = c.x - a.x, v1y = c.y - a.y, v2x = p.x - a.x, v2y = p.y - a.y;
    var den = v0x * v1y - v1x * v0y;
    if (Math.abs(den) < 1e-9) return null;
    var v = (v2x * v1y - v1x * v2y) / den, w = (v0x * v2y - v2x * v0y) / den, u = 1 - v - w;
    if (u < -1e-6 || v < -1e-6 || w < -1e-6) return null;
    return [u, v, w];
  }

  // 折れ線の各区間を、正規化座標で maxLen 以下に細かく分ける（前後の判定を細かくするため）
  function subdivide(pts, V, maxLen) {
    var out = [pts[0]], i, k;
    for (i = 1; i < pts.length; i++) {
      var a = V.toN(pts[i - 1]), b = V.toN(pts[i]);
      var n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / maxLen));
      for (k = 1; k <= n; k++) out.push(P.lerp3(pts[i - 1], pts[i], k / n));
    }
    return out;
  }

  // 高さの面を箱で切った縁（閉じた多角形。最後の点は最初に戻らない）
  function surfaceOutline(h, lo, hi) {
    var poly = [], n = 40, i;
    for (i = 0; i < n; i++) { var x = lo[0] + (hi[0] - lo[0]) * i / n; poly.push([x, lo[1], h(x, lo[1])]); }
    for (i = 0; i < n; i++) { var y = lo[1] + (hi[1] - lo[1]) * i / n; poly.push([hi[0], y, h(hi[0], y)]); }
    for (i = n; i > 0; i--) { var x2 = lo[0] + (hi[0] - lo[0]) * i / n; poly.push([x2, hi[1], h(x2, hi[1])]); }
    for (i = n; i > 0; i--) { var y2 = lo[1] + (hi[1] - lo[1]) * i / n; poly.push([lo[0], y2, h(lo[0], y2)]); }
    // 流量の範囲で切ると、切り口は面の上の直線になる。切り口の頂点の高さを面に合わせ直す必要はない
    // （z の面で切った点は z がちょうど境目の値になる）。
    return P.clipPolygon(poly, lo, hi);
  }

  /* 高さの面を箱で切った縁を、折れ線の組で返す。
   * 4 辺（右房圧・左房圧の範囲の端）を箱で切ったものと、流量の下限・上限の等高線。
   * 等高線は各左房圧で h(x, y) ＝ 一定 を二分法で解く（ひざで曲がる切り口も正しく出る）。 */
  function surfaceEdges(h, lo, hi) {
    var out = [], n = 48, i;
    function edge(f) {
      var pts = [];
      for (i = 0; i <= n; i++) pts.push(f(i / n));
      P.clipPolyline(pts, lo, hi).forEach(function (pl) { out.push(pl); });
    }
    edge(function (t) { var x = lo[0] + (hi[0] - lo[0]) * t; return [x, lo[1], h(x, lo[1])]; });
    edge(function (t) { var x = lo[0] + (hi[0] - lo[0]) * t; return [x, hi[1], h(x, hi[1])]; });
    edge(function (t) { var y = lo[1] + (hi[1] - lo[1]) * t; return [lo[0], y, h(lo[0], y)]; });
    edge(function (t) { var y = lo[1] + (hi[1] - lo[1]) * t; return [hi[0], y, h(hi[0], y)]; });
    [lo[2], hi[2]].forEach(function (c) {
      var cur = null;
      for (i = 0; i <= n; i++) {
        var y = lo[1] + (hi[1] - lo[1]) * i / n;
        var fa = h(lo[0], y) - c, fb = h(hi[0], y) - c;
        if ((fa > 0) === (fb > 0)) { if (cur && cur.length > 1) out.push(cur); cur = null; continue; }
        var a = lo[0], b = hi[0], k, m;
        for (k = 0; k < 40; k++) { m = (a + b) / 2; if ((h(m, y) - c > 0) === (fa > 0)) a = m; else b = m; }
        (cur || (cur = [])).push([(a + b) / 2, y, c]);
      }
      if (cur && cur.length > 1) out.push(cur);
    });
    return out;
  }

  /* 式の札の中身。狭い図では短くする。 */
  function buildCard(D, eq, env, fs, level, invalid) {
    var f = fz(env.exporting ? fs * 0.82 : fs * 0.8);
    if (!D) return { lines: [], fs: f };
    if (invalid) {
      // 平面の式が成り立たないときは、式の代わりに知らせを出す（数値の式は見せない）
      var msg = 'いまは心腔が空に近く、平面の式が成り立ちません';
      if (level >= 2) return { lines: [{ text: msg, swatch: 'invalid', bold: true }], fs: fz(f * 0.92), compact: true, level: 2 };
      return { lines: [{ text: '静脈還流平面', bold: true, swatch: 'invalid' }, { text: 'いまは心腔が空に近く、' }, { text: '平面の式が成り立ちません' }], fs: f, compact: level > 0 };
    }
    var eqText = '流量 ＝ ' + fmt(D.Atrue, 1) + ' − ' + fmt(D.gs, 2) + '×右房圧 − ' + fmt(D.gp, 2) + '×左房圧';
    if (level >= 2) {
      // いちばん短い形：式だけ
      return { lines: [{ text: eqText, swatch: 'plane' }], fs: fz(f * 0.92), compact: true, level: 2 };
    }
    var lines = [{ text: '静脈還流平面', bold: true, swatch: 'plane' }];
    if (level === 1) {
      lines.push({ text: eqText, mono: false });
      lines.push({ text: '血管内の負荷血液量', value: fmtInt(D.Vvasc) + ' mL' });
      lines.push({ text: '大静脈がつぶれて頭打ち', swatch: 'knee', weak: true });
      return { lines: lines, fs: f, compact: true };
    }
    lines.push({ text: eqText });
    lines.push({ text: '血管内の負荷血液量', value: fmtInt(D.Vvasc) + ' mL' });
    lines.push({ text: '右房圧 1 mmHg あたり', value: fmt(-D.gs, 2) + ' L/分' });
    lines.push({ text: '左房圧 1 mmHg あたり', value: fmt(-D.gp, 2) + ' L/分' });
    lines.push({ text: '圧が 0 のときの流量の上限', value: fmt(D.Atrue, 1) + ' L/分' });
    lines.push({ text: '大静脈がつぶれて還流が頭打ちの領域', swatch: 'knee', weak: true });
    return { lines: lines, fs: f };
  }

  /* 式の札を置く場所を選ぶ。図の四隅と、箱の見かけの四隅の内側を候補にして、
   * 中身（曲線・点・投影・面）と重ならず、箱の見かけ（凸包）ともなるべく重ならない所にする。
   * 回している途中で跳ねないよう、前の場所が十分よければそのままにする。 */
  function chooseCorner(V, card, W, H, legendH, footH, pad, occ, S, obstacles) {
    var pts = V.corners.map(function (c) { return V.project(c); });
    var hull = convexHull(pts);
    var bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
    pts.forEach(function (p) { bx0 = Math.min(bx0, p.x); bx1 = Math.max(bx1, p.x); by0 = Math.min(by0, p.y); by1 = Math.max(by1, p.y); });
    var top = legendH + pad * 0.4;
    var cands = [
      { key: 'tr', x: W - pad - card.w, y: top },
      { key: 'tl', x: pad, y: top },
      { key: 'itr', x: bx1 - pad - card.w, y: Math.max(top, by0 + pad) },
      { key: 'itl', x: bx0 + pad, y: Math.max(top, by0 + pad) }
    ];
    var R2 = 10 * 10;
    function score(c) {
      if (c.x < 2 || c.y < legendH || c.x + card.w > W - 2 || c.y + card.h > H - footH - 2) { c.content = 9; return 9; }
      // 軸の目盛りや名前にかかる置き方は使わない
      for (var o = 0; o < (obstacles || []).length; o++) {
        var q = obstacles[o];
        if (c.x < q.x + q.w && c.x + card.w > q.x && c.y < q.y + q.h && c.y + card.h > q.y) { c.content = 1; return 5; }
      }
      var n = 0, hitC = 0, hitH = 0, i, j, k;
      // 札の近く（10 px 以内）にある点と、外接の四角が札にかかる多角形だけを調べる（回している間の重さを抑える）
      var near = [], polys = [];
      for (k = 0; k < occ.pts.length; k++) {
        var op = occ.pts[k];
        if (op.x > c.x - 10 && op.x < c.x + card.w + 10 && op.y > c.y - 10 && op.y < c.y + card.h + 10) near.push(op);
      }
      for (k = 0; k < occ.polys.length; k++) {
        var bb = occ.boxes[k];
        if (bb.x0 < c.x + card.w && bb.x1 > c.x && bb.y0 < c.y + card.h && bb.y1 > c.y) polys.push(occ.polys[k]);
      }
      for (i = 0; i <= 8; i++) for (j = 0; j <= 5; j++) {
        var x = c.x + card.w * i / 8, y = c.y + card.h * j / 5, hit = false;
        n++;
        for (k = 0; k < polys.length && !hit; k++) if (P.pointInPolygon(x, y, polys[k])) hit = true;
        for (k = 0; k < near.length && !hit; k++) { var dx = near[k].x - x, dy = near[k].y - y; if (dx * dx + dy * dy < R2) hit = true; }
        if (hit) hitC++;
        if (P.pointInPolygon(x, y, hull)) hitH++;
      }
      // 中身との重なりは強く、箱（壁の目盛り線）との重なりは弱く数える。内側の候補は少し不利に。
      c.content = hitC / n;
      // 箱の縁をまたぐ置き方は見苦しいので、少し不利にする
      var crossing = hitH > 0 && hitH < n ? 0.08 : 0;
      return hitC / n + 0.12 * hitH / n + crossing;
    }
    var best = null, prev = null;
    cands.forEach(function (c) {
      c.score = score(c);
      if (S && c.key === S.cardKey) prev = c;
      if (!best || c.score < best.score - 1e-9) best = c;
    });
    if (prev && prev.score <= best.score + 0.03 && prev.content <= 0.02) return prev;
    return best;
  }

  function convexHull(pts) {
    var p = pts.slice().sort(function (a, b) { return a.x === b.x ? a.y - b.y : a.x - b.x; });
    if (p.length < 3) return p;
    function cross(o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }
    var lower = [], upper = [], i;
    for (i = 0; i < p.length; i++) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p[i]) <= 0) lower.pop(); lower.push(p[i]); }
    for (i = p.length - 1; i >= 0; i--) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p[i]) <= 0) upper.pop(); upper.push(p[i]); }
    upper.pop(); lower.pop();
    return lower.concat(upper);
  }

  /* ---------- 操作 ---------- */

  function hitAt(S, pos) {
    for (var i = 0; i < S.hits.length; i++) {
      var r = S.hits[i];
      if (pos.x >= r.x && pos.x <= r.x + r.w && pos.y >= r.y && pos.y <= r.y + r.h) return r;
    }
    return null;
  }
  function activate(S, hit, env) {
    if (!hit) return;
    if (hit.act === 'layer') S.layers[hit.id] = !S.layers[hit.id];
    else if (hit.act === 'reset') resetView(S, env);
  }
  function rotateBy(S, daz, del) {
    S.anim = null;
    S.az = P.wrapDeg(S.az + daz);
    S.el = clamp(S.el + del, 0, 90);
  }
  function zoomBy(S, f) { S.anim = null; S.zoom = clamp(S.zoom * f, 0.5, 4); }

  var pointer = {
    hover: true,
    down: function (pos, env) {
      var S = stateOf(env);
      S.down = pos; S.moved = 0; S.downHit = hitAt(S, pos);
    },
    drag: function (dx, dy, env) {
      var S = stateOf(env);
      S.moved += Math.abs(dx) + Math.abs(dy);
      if (S.downHit && S.moved < 5) return;
      S.downHit = null;
      S.lastDragT = now();
      rotateBy(S, -dx * 0.45, dy * 0.35);
    },
    up: function (env) {
      var S = stateOf(env);
      if (S.downHit && S.moved < 5) activate(S, S.downHit, env);
      S.down = null; S.downHit = null;
    },
    wheel: function (deltaY, env) {
      var S = stateOf(env);
      zoomBy(S, Math.exp(-clamp(deltaY, -200, 200) * 0.0015));
    },
    pinch: function (factor, center, env) {
      var S = stateOf(env);
      S.downHit = null; S.lastDragT = now();
      if (fin(factor) && factor > 0) zoomBy(S, factor);
    },
    dbl: function (pos, env) {
      var S = stateOf(env);
      if (hitAt(S, pos)) return;
      resetView(S, env);
    },
    key: function (key, env) {
      var S = stateOf(env);
      switch (key) {
        case 'ArrowLeft': rotateBy(S, 6, 0); return true;
        case 'ArrowRight': rotateBy(S, -6, 0); return true;
        case 'ArrowUp': rotateBy(S, 0, 5); return true;
        case 'ArrowDown': rotateBy(S, 0, -5); return true;
        case '+': case '=': case ';': zoomBy(S, 1.15); return true;
        case '-': case '_': zoomBy(S, 1 / 1.15); return true;
        case 'Home': case '0': resetView(S, env); return true;
      }
      for (var i = 0; i < LAYERS.length; i++) {
        if (LAYERS[i].key === key) { S.layers[LAYERS[i].id] = !S.layers[LAYERS[i].id]; return true; }
      }
      return false;
    }
  };

  function describe(env) {
    var eq = env && env.store && env.store.eq, p = eq && eq.point;
    if (!p || !fin(p.rap)) return '値を待っています。';
    return '平衡点は右房圧 ' + fmt(p.rap, 1) + ' mmHg、左房圧 ' + fmt(p.lap, 1) +
      ' mmHg、心拍出量 ' + fmt(p.co, 1) + ' L/分。矢印キーで回転、＋と−で拡大縮小、Home で向きを戻す、1〜6 で層の表示を切り替え（6 は式の札）。';
  }

  App.registerView({
    id: 'eq3d',
    name: '3 次元の循環平衡',
    group: '循環平衡',
    kind: 'canvas',
    controls: [
      { id: 'view', type: 'segment', value: 'oblique',
        options: [
          { value: 'oblique', label: '斜め' },
          { value: 'rap', label: '右房圧' },
          { value: 'lap', label: '左房圧' },
          { value: 'top', label: '真上' }
        ] }
    ],
    pointer: pointer,
    describe: describe,
    reading: {
      simple: '血管の側と心臓の側の「釣り合い」を立体で見る図です。横が右房圧、奥行きが左房圧、高さが心拍出量です。'
        + '青緑の面（静脈還流平面）は、血管がどれだけ血液を心臓へ戻せるかを表します。右房圧や左房圧が高いほど戻りにくいので、面はそれぞれの圧が高い側へ向かって下がります。'
        + '朱色の線（統合心拍出量曲線）は、心臓がどれだけ送り出せるかを表します。面と線の交わる所の球が、いまの循環の落ち着き先（平衡点）です。'
        + '輸液や出血では面が上下に平行に動き、球は線に沿って動きます。左心不全では線が左房圧の高い側へ曲がり、右房圧はあまり上がらないのに左房圧が上がります。'
        + 'ドラッグで回し、見出しの「右房圧」を選ぶと、昔からある 2 次元の図（右房圧と流量）と同じ向きになります。そのとき奥の壁の灰色の点線が、昔からある静脈還流曲線です。',
      precise: '静脈還流平面は 心拍出量（CO）＝ V/W − Gs·右房圧（P_RA）− Gp·左房圧（P_LA）（Uemura ら 2004、doi:10.1152/ajpheart.00654.2003）。'
        + 'このモデルでは周期平均について厳密に成り立ち、V は血管内の負荷血液量、Gs ＝（体循環のコンプライアンスの和）/W、Gp ＝（肺循環のコンプライアンスの和）/W、'
        + 'W は体循環と肺循環の「流量 1 あたりに溜まる容量」の和です。右房圧の項は、右房圧の正の部分の平均（大静脈がつぶれる分を除く）で、0 付近より低い側では大静脈がつぶれて流量が頭打ちになります（灰色の領域）。'
        + '統合心拍出量曲線は、いま効いている心臓と血管の値（薬を含み、反射は止める）を固定し、負荷血液量だけを変えたときの定常状態を結んだものです。'
        + '奥の壁には曲線の影（右心の心機能曲線）と、面をいまの左房圧で切った線を、横の壁には曲線の影（左心の曲線）と、面をいまの右房圧で切った線を描いています。影どうしの交点が平衡点の影です。'
        + '右房圧と流量の向きでは、奥の壁に古典的な静脈還流曲線（灰色の点線）も重ねます。古典的な曲線は体循環の血液量をいまの値に固定したもの、面の切り口は左房圧を固定したもので、'
        + '後者では流量が変わると肺の血管にたまる血液量が変わり、その分が体循環とのあいだで移るため、傾きと頭打ちの高さが少し違います。どちらも平衡点で曲線の影と交わります（補助循環のときは古典的な曲線を描きません）。'
        + '補助循環（静脈脱血・動脈送血）があるときの縦軸は、心臓と肺を通る流量です。'
        + '状態を変えたあとは、落ち着くまでの平衡点の途中の位置を細い線（軌跡）でつなぎ、古いほど薄く描きます。',
      axes: [
        { name: '横（右房圧）', text: '平均右房圧（mmHg）。中心静脈圧とほぼ同じです。' },
        { name: '奥行き（左房圧）', text: '平均左房圧（mmHg）。肺動脈楔入圧の目安です。' },
        { name: '高さ（心拍出量）', text: '肺を通る流量の周期平均（L/分）。換気中は呼吸 1 周期の平均です。' },
        { name: '操作', text: 'ドラッグで回転、ホイールかピンチで拡大縮小、ダブルクリックで向きを戻す。上の帯の項目を押すと、その層を隠したり出したりできます（「式」で式の札も隠せます）。' }
      ]
    },
    draw: draw,
    // 試験のために内部の状態を読めるようにしておく（読むだけ。画面からは使わない）
    debug: { state: function () { return lastState; }, presets: PRESETS }
  });
})();
