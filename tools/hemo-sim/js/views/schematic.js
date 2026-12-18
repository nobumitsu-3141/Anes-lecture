/* 図：循環の模式図
 *
 * 血液が「どこに」「どれだけ」あり、「どちらへ」「どれだけ」流れているかを動く絵で見せる。
 *   ・中央に心臓（画面の左が右心、右が左心）。心腔の面積は容量に比例（4 心腔で同じ縮尺）。壁の濃さ・太さは活性化。
 *   ・上に肺と肺循環（肺動脈 → 肺 → 肺静脈）、下に体循環（大動脈 → 体動脈 → 臓器 → 体静脈 → 大静脈 → 右房）。
 *   ・体動脈・体静脈・肺動脈・肺静脈は「水槽」：幅はコンプライアンス、水位は 負荷血液量 ÷ コンプライアンス（壁の内外の圧差）。
 *     体静脈の底の網掛けが無負荷血液量（モデルは無負荷血液量を体静脈にまとめて持つ）。
 *   ・流れは粒子。速さは流量（mL/秒）に比例し、逆向きの流れは逆に進む。止まっているとき・動きを減らす設定・書き出しでは矢印と数字。
 * 値は env.now（瞬間）と env.beat（1 拍の集計）、env.effective（いま効いている値）から読むだけ。状態は書き換えない。
 * 約束は docs/UI.md と、第 2 版の計算をつないだあとの状態と描画の約束（env.now の Q・VL・ev・ea・vsept など）。
 */
(function () {
  'use strict';
  var App = window.HemoApp;
  if (!App) return;

  var LPM = 60 / 1000;           // mL/秒 → L/分
  var MIN_FONT = 11;             // 図の中の文字の下限（px）。入らない札は小さくせずに省く
  var TAU = Math.PI * 2;

  /* ---------- 小さな道具 ---------- */

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function num(v, d) { return fin(v) ? v : (d === undefined ? 0 : d); }
  /* 流量の札・読み取りの値は、数値の帯と同じ「呼吸 1 周期ぶんの平均」（env.avg → store.avg → store.cycle の qMean）。
   * どれにも無ければ 1 拍の平均。拍ごとの値だと、換気中は 4 つの札（静脈還流・肺血流・体血流・大動脈）がばらつくため。 */
  function flowMean(env) {
    var s = env.store || {}, L = [env.avg, s.avg, s.cycle];
    for (var i = 0; i < L.length; i++) if (L[i] && L[i].qMean) return L[i].qMean;
    return (env.beat && env.beat.qMean) || {};
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function nowMs() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
  function reducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (e) { return false; }
  }
  // 数の表示（負の数は全角でない「−」）
  function fmt(v, d) {
    if (!fin(v)) return '—';
    var s = Math.abs(v).toFixed(d || 0);
    if (+s === 0) return (0).toFixed(d || 0);
    return (v < 0 ? '−' : '') + s;
  }
  function fmtSigned(v, d) { return fin(v) && v > 0 ? '+' + fmt(v, d) : fmt(v, d); }

  var rgbCache = {};
  function rgb(c) {
    if (rgbCache[c]) return rgbCache[c];
    var r = 0, g = 0, b = 0, m;
    if (typeof c === 'string' && c.charAt(0) === '#') {
      var h = c.slice(1);
      if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
      r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16);
    } else if (typeof c === 'string' && (m = c.match(/rgba?\(([^)]+)\)/))) {
      var p = m[1].split(',');
      r = +p[0]; g = +p[1]; b = +p[2];
    }
    var o = { r: r || 0, g: g || 0, b: b || 0 };
    rgbCache[c] = o;
    return o;
  }
  function rgba(c, a) { var o = rgb(c); return 'rgba(' + o.r + ',' + o.g + ',' + o.b + ',' + a + ')'; }
  // 2 色の混ぜ合わせ（地の色に寄せた淡い色を不透明で作る）
  function mix(c1, c2, t) {
    var a = rgb(c1), b = rgb(c2);
    return 'rgb(' + Math.round(a.r + (b.r - a.r) * t) + ',' + Math.round(a.g + (b.g - a.g) * t) + ',' + Math.round(a.b + (b.b - a.b) * t) + ')';
  }

  function font(env, size, weight, mono) {
    var PK = env.plot || window.PlotKit || {};
    return (weight || 400) + ' ' + size.toFixed(1) + 'px ' + (mono ? PK.FONT_NUM : PK.FONT_UI);
  }

  /* ---------- 折れ線（粒子が走る道） ---------- */

  // 角を丸めた折れ線を細かい点の列にする
  function roundedPath(pts, r) {
    var out = [], i, n = pts.length;
    out.push(pts[0][0], pts[0][1]);
    for (i = 1; i < n - 1; i++) {
      var p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1];
      var d1 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), d2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      var rr = Math.min(r, d1 / 2, d2 / 2);
      if (rr < 0.5 || d1 === 0 || d2 === 0) { out.push(p1[0], p1[1]); continue; }
      var ax = p1[0] + (p0[0] - p1[0]) * rr / d1, ay = p1[1] + (p0[1] - p1[1]) * rr / d1;
      var bx = p1[0] + (p2[0] - p1[0]) * rr / d2, by = p1[1] + (p2[1] - p1[1]) * rr / d2;
      for (var k = 0; k <= 6; k++) {
        var t = k / 6, u = 1 - t;
        out.push(u * u * ax + 2 * u * t * p1[0] + t * t * bx, u * u * ay + 2 * u * t * p1[1] + t * t * by);
      }
    }
    out.push(pts[n - 1][0], pts[n - 1][1]);
    return out;
  }
  function cubicPts(out, x0, y0, x1, y1, x2, y2, x3, y3, n, skipFirst) {
    for (var k = skipFirst ? 1 : 0; k <= n; k++) {
      var t = k / n, u = 1 - t;
      out.push(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
        u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3);
    }
    return out;
  }
  // 道の長さの累積を持たせる
  function track(flat) {
    var n = flat.length / 2, cum = new Float32Array(n), i, L = 0;
    for (i = 1; i < n; i++) {
      L += Math.hypot(flat[2 * i] - flat[2 * i - 2], flat[2 * i + 1] - flat[2 * i - 1]);
      cum[i] = L;
    }
    return { p: flat, cum: cum, len: L, n: n };
  }
  // 道の上の位置（0〜1）→ 座標と向き
  function at(tr, f, out) {
    var s = clamp(f, 0, 1) * tr.len, cum = tr.cum, lo = 0, hi = tr.n - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (cum[mid] < s) lo = mid; else hi = mid; }
    var seg = cum[hi] - cum[lo], t = seg > 0 ? (s - cum[lo]) / seg : 0, p = tr.p;
    out.x = p[2 * lo] + (p[2 * hi] - p[2 * lo]) * t;
    out.y = p[2 * lo + 1] + (p[2 * hi + 1] - p[2 * lo + 1]) * t;
    out.dx = p[2 * hi] - p[2 * lo]; out.dy = p[2 * hi + 1] - p[2 * lo + 1];
    var d = Math.hypot(out.dx, out.dy) || 1;
    out.dx /= d; out.dy /= d;
    return out;
  }
  function strokeFlat(ctx, flat) {
    ctx.beginPath();
    ctx.moveTo(flat[0], flat[1]);
    for (var i = 2; i < flat.length; i += 2) ctx.lineTo(flat[i], flat[i + 1]);
  }
  function polyArea(flat) {
    var a = 0, n = flat.length / 2, i, j;
    for (i = 0, j = n - 1; i < n; j = i++) a += (flat[2 * j] + flat[2 * i]) * (flat[2 * j + 1] - flat[2 * i + 1]);
    return Math.abs(a / 2);
  }
  function distToTrack(tr, x, y) {
    var p = tr.p, best = 1e9;
    for (var i = 2; i < p.length; i += 2) {
      var ax = p[i - 2], ay = p[i - 1], bx = p[i], by = p[i + 1];
      var vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
      var t = L2 > 0 ? clamp(((x - ax) * vx + (y - ay) * vy) / L2, 0, 1) : 0;
      var d = Math.hypot(x - ax - vx * t, y - ay - vy * t);
      if (d < best) best = d;
    }
    return best;
  }

  /* ---------- 図ごとの状態（env.pointer に置く） ---------- */

  function stateOf(env) {
    var holder = env.pointer && typeof env.pointer === 'object' ? env.pointer : (stateOf.spare || (stateOf.spare = {}));
    return holder.schematic || (holder.schematic = {
      ph: {},             // 道ごとの粒子の位相（0〜1）
      lastT: null,        // 前のコマの計算の時刻（秒）
      disp: {},           // 札の数値（読めるように 0.3 秒ごとに更新）
      geoKey: '', geo: null,
      scale: {},          // 水槽の目盛りの上限（広げるのはすぐ、縮めるのはゆっくり）
      hits: []
    });
  }
  // 札の数値をゆっくり更新する（毎コマ変わると読めない）
  function shown(S, key, v, still) {
    var d = S.disp[key], t = nowMs();
    if (still || !d || t - d.t > 320 || !fin(d.v)) { S.disp[key] = { v: v, t: t }; return v; }
    return d.v;
  }

  /* ---------- 配置 ---------- */

  // 区画の位置は図の大きさだけで決まる（毎コマ作り直さない）。心腔の形だけは毎コマ。
  function layout(env, showTanks, hasEcmo, hasLvad) {
    var w = env.w, h = env.h, fs = env.fs, lw = env.lw;
    var m = Math.max(8, fs * 0.7);
    var legendH = fs * 1.9;
    var x0 = m, y0 = m * 0.8, W = w - 2 * m, H = h - y0 - m * 0.6 - legendH;
    var asp = W / Math.max(1, H);
    var wide = asp >= 1.3, narrow = W < 430;
    var X = function (f) { return x0 + f * W; }, Y = function (f) { return y0 + f * H; };
    var g = {
      w: w, h: h, m: m, x0: x0, y0: y0, W: W, H: H, wide: wide, asp: asp, X: X, Y: Y,
      legendY: h - m * 0.5 - legendH * 0.5, legendH: legendH,
      pw: clamp(lw * 3.0, 4, 9)
    };
    g.pwBig = g.pw * 1.35;
    var bot = hasEcmo ? 0.925 : 0.975;          // 下の段の底（補助循環の回路を描くときは少し上げる）

    // 胸腔
    g.thorax = { x: X(0.0), y: Y(0.0), w: W, h: H * 0.635 };
    // 心臓
    g.cx = X(0.5);
    g.avY = Y(0.435);
    g.bw = Math.min(W * (wide ? 0.098 : (narrow ? 0.125 : 0.12)), H * 0.2);   // 片方の心室の底の幅
    g.d0 = Math.min(H * (asp < 0.9 ? 0.15 : 0.16), g.bw * (asp < 0.9 ? 1.3 : 1.0));   // 基準の心室の深さ
    g.dark = (function () { var c = rgb(env.theme.paper); return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255 < 0.35; })();
    g.fillA = g.dark ? 1.45 : 1;                                     // 暗い地では塗りを少し濃く（茶色くにごらないように）
    g.gap = Math.max(1.5, lw * 0.9);
    g.archY = Y(0.278);
    // 肺
    var lry = H * 0.098, lrx = Math.min(W * (wide ? 0.085 : (narrow ? 0.08 : 0.1)), lry * 1.45);
    g.lung = { cx: X(0.5), cy: Y(0.14), rx: lrx, ry: lry, dx: Math.min(W * (wide ? 0.088 : (narrow ? 0.092 : 0.105)), lrx * 1.04) };
    // 水槽（cx：中心、top・bottom：壁の上端と底、base：基準のコンプライアンスでの幅）
    var tankW = function (f) { return Math.max(g.pw * 2.4, W * f); };
    g.tanks = {
      AP: { cx: X(wide ? 0.105 : (narrow ? 0.085 : 0.1)), top: Y(0.055), bottom: Y(0.245), base: tankW(wide ? 0.05 : 0.065), c0: 4.2, floor: 40, step: 10 },
      VP: { cx: X(wide ? 0.885 : (narrow ? 0.905 : 0.89)), top: Y(0.055), bottom: Y(0.245), base: tankW(wide ? 0.08 : 0.1), c0: 12, floor: 30, step: 10 },
      AS: { cx: X(wide ? 0.83 : 0.84), top: Y(0.715), bottom: Y(bot), base: tankW(wide ? 0.032 : 0.04), c0: 1.35, floor: 150, step: 25 },
      VS: { cx: X(wide ? 0.165 : 0.165), top: Y(0.715), bottom: Y(bot), base: tankW(wide ? 0.21 : 0.24), c0: 110, floor: 50, step: 10 }
    };
    if (!showTanks) {
      // 水槽を隠すときは、同じ場所に細い区画（管のふくらみ）だけを置く
      ['AP', 'VP', 'AS', 'VS'].forEach(function (k) {
        var t = g.tanks[k];
        t.base = Math.min(t.base, Math.max(g.pw * 3, W * 0.05));
        t.top = t.bottom - (t.bottom - t.top) * 0.45;
      });
    }
    // 臓器
    g.organ = { x: X(wide ? 0.385 : 0.37), y: Y(0.75), w: W * (wide ? 0.23 : 0.26), h: Y(bot) - Y(0.75) - H * 0.02 };
    g.aortaX = X(wide ? 0.955 : 0.965);
    g.vcX = X(wide ? 0.012 : 0.01);

    // 心臓の中の決まった位置（弁）
    var cx = g.cx, bw = g.bw, gap = g.gap;
    g.valve = {
      tv: { x: cx - gap - bw * 0.70, y: g.avY },
      mv: { x: cx + gap + bw * 0.70, y: g.avY },
      pv: { x: cx - gap - bw * 0.17, y: g.avY },
      av: { x: cx + gap + bw * 0.17, y: g.avY }
    };
    g.annulus = bw * 0.25;            // 房室弁の輪の半分の幅

    // 4 心腔で同じ縮尺：面積 ＝ kappa × 容量（基準の左室 120 mL が形の係数 1 のとき）
    g.kappa = polyArea(ventPts(g, 1, 1, 0)) / 120;

    // ---- 道（粒子が走る管） ----
    var T = g.tanks, r = g.pw * 2.2, P = {};
    var tb = function (k) { return T[k].bottom - g.pw * 0.9; };          // 水槽の底の少し上（出入り口の高さ）
    var halfW = function (k) { return T[k].base * 0.5; };
    var atY = g.avY - g.d0 * 0.62;                                       // 心房の中心の高さの目安
    // 大静脈：体静脈の水槽の左の口 → 左端を上がる → 右房
    P.vc = { pts: [[T.VS.cx - halfW('VS'), tb('VS')], [g.vcX, tb('VS')], [g.vcX, atY], [g.valve.tv.x - bw * 0.05, atY]], big: true, blood: 'v', q: 'vr', name: '大静脈（静脈還流）' };
    // 肺動脈：肺動脈弁 → 上へ → 左へ → 肺動脈の水槽の底
    P.pa = { pts: [[g.valve.pv.x, g.avY], [g.valve.pv.x, g.archY + g.pw * 1.4], [T.AP.cx, g.archY + g.pw * 1.4], [T.AP.cx, T.AP.bottom]], big: true, blood: 'v', q: 'pv', name: '肺動脈の幹' };
    // 肺静脈：肺静脈の水槽の底 → 下へ → 左房
    P.pvn = { pts: [[T.VP.cx, T.VP.bottom], [T.VP.cx, atY], [g.valve.mv.x + bw * 0.05, atY]], blood: 'a', q: 'pvla', name: '肺静脈' };
    // 大動脈：大動脈弁 → 上へ → 弓 → 右端を下りる → 体動脈の水槽の右の口
    P.ao = { pts: [[g.valve.av.x, g.avY], [g.valve.av.x, g.archY], [g.aortaX, g.archY], [g.aortaX, tb('AS')], [T.AS.cx + halfW('AS'), tb('AS')]], big: true, blood: 'a', q: 'av', name: '大動脈' };
    // 体の毛細血管：体動脈の水槽の左の口 → 臓器（3 本に分かれる）→ 体静脈の水槽の右の口
    var oy = g.organ.y + g.organ.h * 0.5, ox0 = g.organ.x, ox1 = g.organ.x + g.organ.w;
    var sysIn = [T.AS.cx - halfW('AS'), tb('AS')], sysOut = [T.VS.cx + halfW('VS'), tb('VS')];
    g.capS = [];
    [-0.3, 0, 0.3].forEach(function (k, i) {
      var flat = [];
      var a = roundedPath([sysIn, [ox1 + g.pw * 2.5, sysIn[1]], [ox1 + g.pw * 2.5, oy]], r);
      flat = flat.concat(a);
      var yL = oy + k * g.organ.h, n = 28, j;
      for (j = 1; j <= n; j++) {
        var t = j / n, x = ox1 + g.pw * 2.5 - t * (ox1 - ox0 + g.pw * 5);
        var bump = Math.pow(Math.sin(Math.PI * t), 0.55);
        flat.push(x, oy + (yL - oy) * bump + Math.sin(t * Math.PI * 6) * g.organ.h * 0.035 * bump);
      }
      var b = roundedPath([[ox0 - g.pw * 2.5, oy], [ox0 - g.pw * 2.5, sysOut[1]], sysOut], r);
      flat = flat.concat(b.slice(2));
      g.capS.push(track(flat));
    });
    // 肺の毛細血管：肺動脈の水槽の右の口 → 肺（3 本）→ 肺静脈の水槽の左の口
    var L = g.lung, ly = L.cy, lx0 = L.cx - L.dx - L.rx * 0.75, lx1 = L.cx + L.dx + L.rx * 0.75;
    var pulIn = [T.AP.cx + halfW('AP'), tb('AP')], pulOut = [T.VP.cx - halfW('VP'), tb('VP')];
    g.capP = [];
    [-0.45, 0, 0.45].forEach(function (k) {
      var flat = roundedPath([pulIn, [lx0 - g.pw * 1.5, pulIn[1]], [lx0 - g.pw * 1.5, ly]], r);
      var yL = ly + k * L.ry, n = 36, j;
      for (j = 1; j <= n; j++) {
        var t = j / n, x = lx0 - g.pw * 1.5 + t * (lx1 - lx0 + g.pw * 3);
        var bump = Math.pow(Math.sin(Math.PI * t), 0.5);
        flat.push(x, ly + (yL - ly) * bump);
      }
      var b = roundedPath([[lx1 + g.pw * 1.5, ly], [lx1 + g.pw * 1.5, pulOut[1]], pulOut], r);
      g.capP.push(track(flat.concat(b.slice(2))));
    });
    // 補助循環
    if (hasEcmo) {
      var ey = Y(0.99);
      g.ecmoPump = { x: X(0.5), y: ey, r: Math.max(g.pw * 1.4, fs * 0.75) };
      P.ecmoIn = { pts: [[T.VS.cx, T.VS.bottom], [T.VS.cx, ey], [g.ecmoPump.x, ey]], blood: 'v', q: 'ecmo', name: '脱血の管（静脈から）' };
      P.ecmoOut = { pts: [[g.ecmoPump.x, ey], [T.AS.cx, ey], [T.AS.cx, T.AS.bottom]], blood: 'a', q: 'ecmo', name: '送血の管（動脈へ）' };
    }
    if (hasLvad) {
      var apexY = g.avY + g.d0;
      g.lvadPump = { x: X(wide ? 0.70 : 0.72), y: Math.min(Y(0.62), apexY + g.pw * 3), r: Math.max(g.pw * 1.3, fs * 0.7) };
      P.lvadIn = { pts: [[cx + gap + bw * 0.35, apexY - g.pw], [cx + gap + bw * 0.35, g.lvadPump.y], [g.lvadPump.x, g.lvadPump.y]], blood: 'a', q: 'lvad', name: '脱血の管（左室から）' };
      P.lvadOut = { pts: [[g.lvadPump.x, g.lvadPump.y], [g.aortaX, g.lvadPump.y]], blood: 'a', q: 'lvad', name: '送血の管（大動脈へ）' };
    }
    var k;
    for (k in P) P[k].tr = track(roundedPath(P[k].pts, r));
    g.paths = P;
    // 粒子の間隔：全部で 300 個程度までに収める（毛細血管は 1.15 倍の間隔）
    var Ltot = 0;
    for (k in P) Ltot += P[k].tr.len;
    g.capS.concat(g.capP).forEach(function (t) { Ltot += t.len / 1.15; });
    Ltot += g.d0 * 2;                                                  // 弁を通る道のぶん
    g.spacing = Math.max(10, g.pw * 2.1, Ltot / 290);
    return g;
  }

  /* ---------- 心腔の形 ---------- */

  // 心室（side：−1 右室、＋1 左室）。s：大きさの係数、bow：中隔のたわみ（正なら右室側＝画面の左へ）、
  // sLen：中隔の長さ（左右の心室で同じ曲線を共有する。省くと深さの 8 割）
  function ventPts(g, side, s, bow, sLen) {
    var xi = g.cx + side * g.gap, bw = g.bw, y = g.avY, d = g.d0 * s;
    var b = bw * (0.10 + 0.34 * s), xo = xi + side * bw;
    var L = Math.min(sLen || d * 0.8, d * 0.92);
    var ax = xi + side * bw * 0.36, ay = y + d;
    var out = [xi, y, xo, y];
    cubicPts(out, xo, y, xo + side * b, y + d * 0.16, xi + side * (bw + b * 0.35), y + d * 1.02, ax, ay, 16, true);
    cubicPts(out, ax, ay, xi + side * bw * 0.1, y + d * 1.0, xi, y + L + (d - L) * 0.45, xi, y + L, 10, true);
    // 中隔：(xi, y+L) から (xi, y) へ、まん中が −bow だけずれた曲線（2 次）
    for (var k = 1; k < 12; k++) {
      var t = k / 12, u = 1 - t;
      out.push(xi - 4 * u * t * bow, y + L * u);
    }
    return out;
  }
  // 心房（side：−1 右房、＋1 左房）。r：丸みの半径
  function atrPts(g, side, r) {
    var vx = side < 0 ? g.valve.tv.x : g.valve.mv.x, yb = g.avY - g.gap * 2.2, aw = g.annulus;
    var ryD = r, rxD = Math.max(r * 1.15, aw * 1.1), cxD = vx + side * Math.min(g.bw * 0.08, r * 0.2), cyD = yb - ryD * 1.0;
    var bw2 = Math.max(aw, rxD * 0.8);                                 // 底は弁輪より広く（心室の上に座る形）
    var out = [vx - bw2, yb], beta = 0.62, n = 28, i;
    for (i = 0; i <= n; i++) {
      var th = Math.PI + beta - i / n * (Math.PI + 2 * beta);
      out.push(cxD + rxD * Math.cos(th), cyD - ryD * Math.sin(th));
    }
    out.push(vx + bw2, yb);
    return out;
  }
  // 面積が kappa × 容量 になる大きさを二分法で探す
  function solveShape(make, target, lo, hi) {
    var a = lo, b = hi, i, mid = 1;
    if (polyArea(make(hi)) < target) return make(hi);
    if (polyArea(make(lo)) > target) return make(lo);
    for (i = 0; i < 18; i++) {
      mid = (a + b) / 2;
      if (polyArea(make(mid)) < target) a = mid; else b = mid;
    }
    return make((a + b) / 2);
  }

  /* ---------- 描く ---------- */

  function draw(ctx, env) {
    var th = env.theme, fs = env.fs, lw = env.lw;
    var S = stateOf(env);
    var nw = env.now, eff = env.effective || {}, beat = env.beat || null;
    var opts = env.opts || {};
    var showTanks = opts.tanks !== false, showLabels = opts.labels !== false;

    // 地
    ctx.save();
    ctx.fillStyle = th.paper;
    ctx.fillRect(0, 0, env.w, env.h);
    if (env.w < 160 || env.h < 120) { ctx.restore(); return; }

    var I = (nw && nw.I) || { LV: 0, LA: 1, RV: 2, RA: 3, AS: 4, VS: 5, AP: 6, VP: 7 };
    var V = nw && nw.V, P = nw && nw.P;
    var ok = !!(V && P && fin(V[0]));
    var Q = (nw && nw.Q) || {};
    var hasEcmo = num(eff.ecmo) > 0 || Math.abs(num(Q.ecmo)) > 0.5;
    var hasLvad = num(eff.lvad) > 0 || Math.abs(num(Q.lvad)) > 0.5;

    var key = [env.w, env.h, fs.toFixed(2), lw.toFixed(2), showTanks, hasEcmo, hasLvad].join('|');
    var g = (!env.exporting && S.geoKey === key && S.geo) ? S.geo : layout(env, showTanks, hasEcmo, hasLvad);
    if (!env.exporting) { S.geoKey = key; S.geo = g; }

    // 動かすか（止まっているとき・動きを減らす設定・書き出しでは矢印）
    var still = !!env.exporting || reducedMotion() || (env.store && env.store.running === false) || !ok;
    var t = ok ? num(nw.t, 0) : 0;
    var dt = (S.lastT === null || still) ? 0 : clamp(t - S.lastT, 0, 0.1);
    if (!env.exporting) S.lastT = t;

    var hits = [];
    var C = {
      art: th.lv, ven: th.rv2 || th.rv,
      artTint: rgba(th.lv, 0.16), venTint: rgba(th.rv2 || th.rv, 0.16)
    };
    var vu = num(eff.vu, NaN);

    /* --- 胸腔 --- */
    var pit = ok ? num(nw.pit, NaN) : NaN, pitBase = num(eff.pitBase, -2);
    var T = g.thorax;
    ctx.save();
    roundRect(ctx, T.x, T.y, T.w, T.h, fs * 0.9);
    var lift = fin(pit) ? clamp((pit - pitBase) / 10, 0, 1) : 0;
    ctx.fillStyle = rgba(th.air, 0.035 + 0.10 * lift);
    ctx.fill();
    ctx.setLineDash([lw * 3, lw * 2.5]);
    ctx.strokeStyle = rgba(th.air, 0.75);
    ctx.lineWidth = lw * 0.9;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    hits.push({ kind: 'rect', x: T.x, y: T.y, w: T.w, h: T.h, z: 0, info: function () {
      var l = [['胸腔内圧', fmt(pit, 1) + ' mmHg']];
      if (fin(num(eff.pitBase, NaN))) l.push(['弛緩時の胸腔内圧', fmt(eff.pitBase, 1) + ' mmHg']);
      return { title: '胸腔', lines: l, note: '心臓と肺の血管は胸腔の中にあり、外から胸腔内圧を受けます。' };
    } });

    /* --- 管（下地）と肺 --- */
    var Pth = g.paths, kname;
    function pipeColor(p) { return p.blood === 'a' ? C.art : C.ven; }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 毛細血管の束（体・肺）。肺の毛細血管は肺の葉の下に敷く
    drawCapBed(ctx, g.capS, g.pw * 0.62, C, 'sys');
    drawCapBed(ctx, g.capP, g.pw * 0.62, C, 'pul');
    drawLungs(ctx, env, g, S, hits, still);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (kname in Pth) {
      var pp = Pth[kname];
      ctx.strokeStyle = rgba(pipeColor(pp), 0.20);
      ctx.lineWidth = pp.big ? g.pwBig : g.pw;
      strokeFlat(ctx, pp.tr.p); ctx.stroke();
      ctx.strokeStyle = rgba(pipeColor(pp), 0.55);
      ctx.lineWidth = Math.max(1, lw * 0.5);
      // 管の縁（細い線を 2 本）は省き、中心に細い線を 1 本：地味で読みやすい
      strokeFlat(ctx, pp.tr.p); ctx.stroke();
    }
    // 大動脈弓が肺静脈をまたぐ所：大動脈を上に重ねる（地の色で縁取り）
    if (Pth.ao && Pth.pvn) {
      ctx.save();
      ctx.strokeStyle = mix(th.paper, th.air, 0.035 + 0.10 * lift); ctx.lineWidth = g.pwBig + lw * 2.4;
      var cxing = Pth.pvn.pts[0][0];
      ctx.beginPath(); ctx.moveTo(cxing - g.pwBig * 1.6, g.archY); ctx.lineTo(cxing + g.pwBig * 1.6, g.archY); ctx.stroke();
      ctx.strokeStyle = rgba(C.art, 0.20); ctx.lineWidth = g.pwBig; ctx.stroke();
      ctx.strokeStyle = rgba(C.art, 0.55); ctx.lineWidth = Math.max(1, lw * 0.5); ctx.stroke();
      ctx.restore();
    }

    /* --- 臓器 --- */
    var O = g.organ;
    ctx.save();
    roundRect(ctx, O.x, O.y, O.w, O.h, fs * 0.6);
    ctx.fillStyle = rgba(th.ink3, 0.05);
    ctx.fill();
    ctx.strokeStyle = th.line; ctx.lineWidth = lw * 0.8; ctx.stroke();
    ctx.restore();
    hits.push({ kind: 'rect', x: O.x, y: O.y, w: O.w, h: O.h, z: 2, info: function () {
      var l = [['体血流（平均）', beat ? fmt(num(flowMean(env).sys, NaN) * LPM, 2) + ' L/分' : '—']];
      if (beat && fin(beat.svr)) l.push(['体血管抵抗', fmt(beat.svr, 0) + ' dyn·秒/cm⁵']);
      return { title: '全身の臓器（毛細血管）', lines: l, note: '動脈から静脈へ、抵抗を通って流れます。ここで酸素を渡し、血液は静脈血になります。' };
    } });

    /* --- 水槽 --- */
    if (ok) {
      drawTank(ctx, env, g, S, hits, 'AP', showTanks, still);
      drawTank(ctx, env, g, S, hits, 'VP', showTanks, still);
      drawTank(ctx, env, g, S, hits, 'AS', showTanks, still);
      drawTank(ctx, env, g, S, hits, 'VS', showTanks, still);
    }

    /* --- 補助循環のポンプ --- */
    if (g.ecmoPump) drawPump(ctx, env, g.ecmoPump, t, hits, '補助循環（静脈脱血・動脈送血）', 'ecmo', still);
    if (g.lvadPump) drawPump(ctx, env, g.lvadPump, t, hits, '補助循環（左室脱血・大動脈送血）', 'lvad', still);

    /* --- 粒子・矢印（管と毛細血管） --- */
    var kq = 0.42 * clamp(g.W / 600, 0.6, 2.2);         // 1 mL/秒 あたりの速さ（px/秒）
    var spacing = g.spacing;
    var rP = Math.max(1.4, g.pw * 0.27);
    var qm = (beat && beat.qMean) || null;
    function adv(id, q, len) {
      var ph = S.ph[id] || 0;
      ph += q * kq * dt / Math.max(1, len);
      ph -= Math.floor(ph);
      S.ph[id] = ph;
      return ph;
    }
    if (ok && !still) {
      for (kname in Pth) {
        var p2 = Pth[kname];
        particles(ctx, p2.tr, adv(kname, num(Q[p2.q], 0), p2.tr.len), spacing, rP, p2.blood === 'a' ? C.art : C.ven, null, 0);
      }
      var qs = num(Q.sys, 0), qp = num(Q.pul, 0);
      g.capS.forEach(function (tr, i) { particles(ctx, tr, adv('sys' + i, qs, tr.len), spacing * 1.15, rP * 0.9, C.art, C.ven, 0.5); });
      g.capP.forEach(function (tr, i) { particles(ctx, tr, adv('pul' + i, qp, tr.len), spacing * 1.15, rP * 0.9, C.ven, C.art, 0.5); });
    } else if (ok) {
      // 止まっているとき：1 拍の平均の流れを矢印で
      for (kname in Pth) {
        var p3 = Pth[kname], qmv = qm ? num(qm[p3.q], NaN) : num(Q[p3.q], NaN);
        if (!fin(qmv) || Math.abs(qmv) < 0.5) continue;
        arrowsOn(ctx, p3.tr, qmv > 0 ? 1 : -1, p3.blood === 'a' ? C.art : C.ven, g.pw, kname === 'ao' || kname === 'vc' ? [0.3, 0.7] : [0.55]);
      }
      var qsm = qm ? num(qm.sys, NaN) : num(Q.sys, NaN), qpm = qm ? num(qm.pul, NaN) : num(Q.pul, NaN);
      if (fin(qsm) && Math.abs(qsm) > 0.5) { arrowsOn(ctx, g.capS[1], qsm > 0 ? 1 : -1, C.art, g.pw, [0.12]); arrowsOn(ctx, g.capS[1], qsm > 0 ? 1 : -1, C.ven, g.pw, [0.88]); }
      if (fin(qpm) && Math.abs(qpm) > 0.5) { arrowsOn(ctx, g.capP[1], qpm > 0 ? 1 : -1, C.ven, g.pw, [0.1]); arrowsOn(ctx, g.capP[1], qpm > 0 ? 1 : -1, C.art, g.pw, [0.9]); }
    }

    /* --- 大動脈内バルーン（下行大動脈の中。拡張期に膨らむ） --- */
    var balloon = ok && num(eff.iabp, 0) > 0 ? drawBalloon(ctx, env, g, S, hits, still) : null;

    /* --- 心臓 --- */
    var heart = ok ? drawHeart(ctx, env, g, S, hits, C, still) : null;

    /* --- 弁を通る流れ（心房 → 心室） --- */
    if (heart) {
      ['tv', 'mv'].forEach(function (vk) {
        var tr = heart.vpath[vk];
        if (!tr) return;
        var col = vk === 'tv' ? C.ven : C.art;
        if (!still) {
          var qv = num(Q[vk], 0);
          particles(ctx, tr, adv('v' + vk, qv, tr.len), spacing * 0.9, rP * 0.9, col, null, 0, Math.abs(qv) > 3);
        } else arrowsOn(ctx, tr, 1, col, g.pw * 0.9, [0.72]);
      });
    }

    /* --- 心臓の上に重ねるもの（弁・大血管の根元） --- */
    if (heart) drawValves(ctx, env, g, heart, C, still);

    /* --- 札 --- */
    if (ok) drawLabels(ctx, env, g, S, heart, still, showLabels, showTanks, balloon);

    /* --- 凡例 --- */
    drawLegend(ctx, env, g, C, still, showTanks);

    if (!ok) {
      ctx.font = font(env, fs, 500);
      ctx.fillStyle = th.ink2; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('値を待っています', env.w / 2, env.h / 2);
    }

    /* --- ポインターの札 --- */
    if (!env.exporting) S.hits = hits;
    if (env.hover && !env.exporting) drawTip(ctx, env, g, hits, env.hover);
    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ---------- 粒子と矢印 ---------- */

  var P0 = { x: 0, y: 0, dx: 0, dy: 0 };
  // 道に沿って等間隔に粒子を置く。color2 があれば、switchAt より先は color2（酸素を受け取る・渡す）
  function particles(ctx, tr, ph, spacing, r, color, color2, switchAt, dim) {
    var n = Math.max(2, Math.round(tr.len / spacing)), i, f;
    var groups = color2 ? [[], []] : [[]];
    for (i = 0; i < n; i++) {
      f = (ph + i / n) % 1;
      at(tr, f, P0);
      groups[color2 && f > switchAt ? 1 : 0].push(P0.x, P0.y);
    }
    var cols = color2 ? [color, color2] : [color];
    for (var gi = 0; gi < groups.length; gi++) {
      var a = groups[gi];
      if (!a.length) continue;
      ctx.beginPath();
      for (i = 0; i < a.length; i += 2) { ctx.moveTo(a[i] + r, a[i + 1]); ctx.arc(a[i], a[i + 1], r, 0, TAU); }
      ctx.fillStyle = dim === false ? rgba(cols[gi], 0.35) : cols[gi];
      ctx.fill();
    }
  }
  function arrowsOn(ctx, tr, dir, color, pw, fracs) {
    var s = Math.max(5, pw * 1.25);
    ctx.save();
    ctx.fillStyle = color;
    fracs.forEach(function (f) {
      at(tr, f, P0);
      var dx = P0.dx * dir, dy = P0.dy * dir, nx = -dy, ny = dx;
      ctx.beginPath();
      ctx.moveTo(P0.x + dx * s, P0.y + dy * s);
      ctx.lineTo(P0.x - dx * s * 0.7 + nx * s * 0.85, P0.y - dy * s * 0.7 + ny * s * 0.85);
      ctx.lineTo(P0.x - dx * s * 0.25, P0.y - dy * s * 0.25);
      ctx.lineTo(P0.x - dx * s * 0.7 - nx * s * 0.85, P0.y - dy * s * 0.7 - ny * s * 0.85);
      ctx.closePath();
      ctx.fill();
    });
    ctx.restore();
  }

  function drawCapBed(ctx, trs, w, C, kind) {
    trs.forEach(function (tr, i) {
      var pts = tr.p, n = pts.length;
      // 前半（流れ込む側）と後半（流れ出る側）で色を変える
      var half = Math.floor(tr.n / 2) * 2;
      ctx.lineWidth = w;
      ctx.strokeStyle = rgba(kind === 'sys' ? C.art : C.ven, 0.22);
      ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
      for (var j = 2; j <= half; j += 2) ctx.lineTo(pts[j], pts[j + 1]);
      ctx.stroke();
      ctx.strokeStyle = rgba(kind === 'sys' ? C.ven : C.art, 0.22);
      ctx.beginPath(); ctx.moveTo(pts[half], pts[half + 1]);
      for (j = half + 2; j < n; j += 2) ctx.lineTo(pts[j], pts[j + 1]);
      ctx.stroke();
    });
  }

  /* ---------- 肺 ---------- */

  function drawLungs(ctx, env, g, S, hits, still) {
    var th = env.theme, lw = env.lw, fs = env.fs, nw = env.now || {}, eff = env.effective || {};
    var L = g.lung, VL = num(nw.VL, 0);
    var k = Math.sqrt(1 + Math.max(0, VL) / 1800);
    var rx = L.rx * k, ry = L.ry * Math.min(k, 1.18);
    ctx.save();
    // 気管と気管支
    var tx = L.cx, tTop = g.thorax.y - g.m * 0.4, tBot = L.cy - L.ry * 0.55;
    ctx.strokeStyle = rgba(th.air, 0.55); ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(3, g.pw * 1.1);
    ctx.beginPath();
    ctx.moveTo(tx, tTop); ctx.lineTo(tx, tBot);
    ctx.moveTo(tx, tBot); ctx.quadraticCurveTo(tx - L.dx * 0.3, tBot + ry * 0.15, tx - L.dx * 0.75, L.cy - ry * 0.1);
    ctx.moveTo(tx, tBot); ctx.quadraticCurveTo(tx + L.dx * 0.3, tBot + ry * 0.15, tx + L.dx * 0.75, L.cy - ry * 0.1);
    ctx.stroke();
    // 肺の 2 つの葉
    [-1, 1].forEach(function (s) {
      var cx = L.cx + s * L.dx * (1 + (k - 1) * 0.9);
      ctx.beginPath();
      ctx.ellipse(cx, L.cy, rx, ry, 0, 0, TAU);
      ctx.fillStyle = rgba(th.air, 0.12);
      ctx.fill();
      ctx.strokeStyle = rgba(th.air, 0.85);
      ctx.lineWidth = lw * 1.0;
      ctx.stroke();
    });
    // 送気の向き（気管の中の小さな矢印）
    var gas = num(nw.Q && nw.Q.gas, 0);
    if (Math.abs(gas) > 20) {
      var dir = gas > 0 ? 1 : -1, ay = (tTop + tBot) / 2, s = Math.max(4, g.pw * 0.9);
      ctx.fillStyle = th.air;
      ctx.beginPath();
      ctx.moveTo(tx, ay + dir * s);
      ctx.lineTo(tx - s * 0.8, ay - dir * s * 0.4);
      ctx.lineTo(tx + s * 0.8, ay - dir * s * 0.4);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    hits.push({ kind: 'ellipse', x: L.cx, y: L.cy, rx: L.dx + rx, ry: ry, z: 3, info: function () {
      var l = [['肺の気量（機能的残気量からの増分）', fmt(VL, 0) + ' mL']];
      if (fin(nw.paw)) l.push(['気道内圧', fmt(nw.paw, 1) + ' cmH₂O']);
      if (fin(nw.palv)) l.push(['肺胞の圧', fmt(nw.palv, 1) + ' cmH₂O']);
      if (fin(nw.pit)) l.push(['胸腔内圧', fmt(nw.pit, 1) + ' mmHg']);
      if (fin(nw.rapEff)) l.push(['いまの肺血管抵抗', fmt(nw.rapEff * 1333, 0) + ' dyn·秒/cm⁵']);
      return { title: '肺', lines: l, note: '肺がふくらむと肺の血管が引き伸ばされ、肺血管抵抗が上がります（モデルの仮定）。' };
    } });
  }

  /* ---------- 水槽 ---------- */

  var TANK_INFO = {
    AS: { name: '体動脈', c: 'cas', blood: 'a', note: '硬い（コンプライアンスが小さい）ので、少しの血液で圧が大きく上がります。' },
    VS: { name: '体静脈', c: 'cvs', blood: 'v', note: '柔らかく（コンプライアンスが大きく）、血液の大半がここにあります。モデルでは無負荷血液量を体静脈にまとめています。' },
    AP: { name: '肺動脈', c: 'cap', blood: 'v', note: '胸腔の中にあるので、圧は 壁の内外の圧差 ＋ 胸腔内圧 です。' },
    VP: { name: '肺静脈', c: 'cvp', blood: 'a', note: '胸腔の中にあるので、圧は 壁の内外の圧差 ＋ 胸腔内圧 です。左房圧に近い値です。' }
  };

  function tankGeom(g, k, Cc) {
    var T = g.tanks[k];
    var wf = fin(Cc) && Cc > 0 ? clamp(Math.pow(Cc / T.c0, 0.4), 0.6, 1.7) : 1;
    var w = T.base * wf;
    return { x: T.cx - w / 2, w: w, top: T.top, bottom: T.bottom, cx: T.cx };
  }

  function drawTank(ctx, env, g, S, hits, k, showTanks, still) {
    var th = env.theme, lw = env.lw, fs = env.fs, nw = env.now, eff = env.effective || {}, beat = env.beat || {};
    var info = TANK_INFO[k], idx = nw.I ? nw.I[k] : { AS: 4, VS: 5, AP: 6, VP: 7 }[k];
    var vol = num(nw.V[idx], NaN), pr = num(nw.P[idx], NaN);
    // 書き出し（静止画）では 1 拍の平均の容量で水位を描く
    if (env.exporting && beat.vMean && fin(beat.vMean[idx])) vol = beat.vMean[idx];
    var Cc = num(eff[info.c], NaN);
    var tg = tankGeom(g, k, Cc), T = g.tanks[k];
    var col = info.blood === 'a' ? th.lv : (th.rv2 || th.rv);
    var trans = fin(vol) && fin(Cc) && Cc > 0 ? vol / Cc : NaN;          // 水位（mmHg）＝ 負荷血液量 ÷ コンプライアンス
    // 大動脈内バルーンパンピング：体動脈の圧は（血液の量 ＋ バルーンの体積）÷ コンプライアンス（計算と同じ式）。
    // バルーンのぶんを別の色の帯として血液の上に積む。動く絵ではいまの体積（圧 × コンプライアンス − 血液の量）、
    // 静止画では 1 拍の平均の体積。帯の上端が圧で、平均の破線（平均動脈圧）と平均で一致する。
    var vbal = 0;
    if (k === 'AS' && num(eff.iabp, 0) > 0 && fin(Cc) && Cc > 0) {
      vbal = env.exporting || !fin(pr) ? num(beat.iabpMean, 0) : Math.max(0, pr * Cc - vol);
      if (!fin(vbal) || vbal < 0) vbal = 0;
    }
    var balP = vbal / (Cc > 0 ? Cc : 1);
    var unstr = k === 'VS' && fin(eff.vu) && fin(Cc) && Cc > 0 ? eff.vu / Cc : 0;
    // 目盛りの上限（広げるのはすぐ、縮めるのはゆっくり）
    var mean = k === 'AS' ? num(beat.map, NaN) : NaN;
    var need = Math.max(unstr + Math.max(num(trans, 0) + balP, num(mean, 0)) * 1.12, T.floor);
    var full = env.plot && env.plot.autoMax && !env.exporting ? env.plot.autoMax(S.scale, k, need, T.step, T.floor) : Math.max(T.floor, Math.ceil(need / T.step) * T.step);
    var Hh = tg.bottom - tg.top, ppx = Hh / full;
    var yDiv = tg.bottom - unstr * ppx;
    var yLev = fin(trans) ? Math.max(tg.top - lw * 2, yDiv - Math.max(0, trans) * ppx) : yDiv;
    var yBal = balP > 0 ? Math.max(tg.top - lw * 2, yLev - balP * ppx) : yLev;      // バルーンの帯の上端（＝圧）

    ctx.save();
    if (showTanks) {
      // 中身：無負荷血液量（網掛け）→ 負荷血液量（塗り）
      if (unstr > 0) {
        ctx.save();
        ctx.beginPath(); ctx.rect(tg.x, yDiv, tg.w, tg.bottom - yDiv); ctx.clip();
        ctx.fillStyle = rgba(col, 0.10 * g.fillA); ctx.fillRect(tg.x, yDiv, tg.w, tg.bottom - yDiv);
        ctx.strokeStyle = rgba(col, 0.45); ctx.lineWidth = Math.max(1, lw * 0.55);
        var step = Math.max(5, lw * 3.4), hgt = tg.bottom - yDiv;
        ctx.beginPath();
        for (var xx = tg.x - hgt; xx < tg.x + tg.w; xx += step) { ctx.moveTo(xx, tg.bottom); ctx.lineTo(xx + hgt, yDiv); }
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = rgba(col, 0.30 * g.fillA);
      ctx.fillRect(tg.x, yLev, tg.w, yDiv - yLev);
      if (yBal < yLev) {
        // バルーンのぶん（別の色の帯。細い斜線で血液と区別）
        ctx.save();
        ctx.fillStyle = rgba(th.aux, 0.35 * g.fillA); ctx.fillRect(tg.x, yBal, tg.w, yLev - yBal);
        ctx.beginPath(); ctx.rect(tg.x, yBal, tg.w, yLev - yBal); ctx.clip();
        ctx.strokeStyle = rgba(th.aux, 0.9); ctx.lineWidth = 1; ctx.beginPath();
        for (var bx = tg.x - (yLev - yBal); bx < tg.x + tg.w; bx += Math.max(4, lw * 2.6)) { ctx.moveTo(bx, yLev); ctx.lineTo(bx + (yLev - yBal), yBal); }
        ctx.stroke(); ctx.restore();
        ctx.strokeStyle = th.aux; ctx.lineWidth = lw * 1.1;
        ctx.beginPath(); ctx.moveTo(tg.x, yBal); ctx.lineTo(tg.x + tg.w, yBal); ctx.stroke();
      }
      // 水面
      ctx.strokeStyle = col; ctx.lineWidth = lw * 1.3;
      ctx.beginPath(); ctx.moveTo(tg.x, yLev); ctx.lineTo(tg.x + tg.w, yLev); ctx.stroke();
      // 仕切り（圧 0 の高さ）
      if (unstr > 0) {
        ctx.strokeStyle = th.ink2; ctx.lineWidth = lw * 0.9;
        ctx.setLineDash([lw * 2.4, lw * 1.6]);
        ctx.beginPath(); ctx.moveTo(tg.x - lw * 2, yDiv); ctx.lineTo(tg.x + tg.w + lw * 2, yDiv); ctx.stroke();
        ctx.setLineDash([]);
      }
      // 平均の水位（体動脈は拍ごとに上下するので、平均を目印に）
      if (k === 'AS' && fin(mean) && fin(Cc)) {
        var ym = yDiv - (mean - 0) * ppx;
        ctx.strokeStyle = th.ink; ctx.lineWidth = lw * 0.8;
        ctx.setLineDash([lw * 1.4, lw * 1.4]);
        ctx.beginPath(); ctx.moveTo(tg.x - lw * 1.5, ym); ctx.lineTo(tg.x + tg.w + lw * 1.5, ym); ctx.stroke();
        ctx.setLineDash([]);
      }
      // 壁（上が開いた器）
      ctx.strokeStyle = th.ink2; ctx.lineWidth = lw * 1.1; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(tg.x, tg.top); ctx.lineTo(tg.x, tg.bottom); ctx.lineTo(tg.x + tg.w, tg.bottom); ctx.lineTo(tg.x + tg.w, tg.top); ctx.stroke();
      // 目盛り（0 と上限）
      var sf = Math.max(MIN_FONT, fs * 0.72);
      ctx.font = font(env, sf, 400, true);
      ctx.fillStyle = th.ink3;
      ctx.strokeStyle = th.ink3; ctx.lineWidth = 1;
      var side = (k === 'AS' || k === 'VP') ? 1 : -1;       // 目盛りを置く側（札と反対側）
      var tx = side > 0 ? tg.x + tg.w : tg.x;
      ctx.textAlign = side > 0 ? 'left' : 'right'; ctx.textBaseline = 'middle';
      ctx.beginPath();
      ctx.moveTo(tx, yDiv); ctx.lineTo(tx + side * lw * 2.5, yDiv);
      if (!(unstr > 0)) { ctx.moveTo(tx, tg.top); ctx.lineTo(tx + side * lw * 2.5, tg.top); }
      ctx.stroke();
      // 目盛りの数字を置く余地（管や図の端に重なるなら数字は省く）
      var edge = k === 'VS' ? g.vcX + g.pwBig * 0.7 : (k === 'AS' ? g.aortaX - g.pwBig * 0.7 : (side > 0 ? g.x0 + g.W : g.x0 - g.m * 0.5));
      var free = side > 0 ? edge - tx : tx - edge;
      ctx.font = font(env, sf, 400, true);
      var need2 = lw * 3.5 + ctx.measureText(String(Math.round(full))).width + 2;
      if (Hh > sf * 2.6 && free >= need2) {
        if (unstr > 0) {
          // 仕切りより上は、きりのよい値の目盛り（仕切りが動いても 1 mmHg の高さは変わらない）
          var room = full - unstr, tick = room >= 20 ? 10 * Math.floor(room / 10) : (room >= 10 ? 10 : 5 * Math.max(1, Math.floor(room / 5)));
          var yt = yDiv - tick * ppx;
          ctx.fillText('0', tx + side * lw * 3.5, yDiv);
          if (yDiv - yt > sf * 1.2) {
            ctx.beginPath(); ctx.moveTo(tx, yt); ctx.lineTo(tx + side * lw * 2.5, yt); ctx.stroke();
            ctx.fillText(String(tick), tx + side * lw * 3.5, yt);
          }
        } else ctx.fillText(String(Math.round(full)), tx + side * lw * 3.5, tg.top + sf * 0.1);
      }
    } else {
      // 水槽を隠したとき：管のふくらみ（区画）として描く
      ctx.fillStyle = rgba(col, 0.22);
      roundRect(ctx, tg.x, tg.top, tg.w, tg.bottom - tg.top, Math.min(tg.w, tg.bottom - tg.top) * 0.45);
      ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke();
    }
    ctx.restore();
    S['tank' + k] = { x: tg.x, w: tg.w, top: tg.top, bottom: tg.bottom, yLev: yLev, yDiv: yDiv, yBal: yBal, vbal: vbal };
    hits.push({ kind: 'rect', x: tg.x - 4, y: tg.top - 4, w: tg.w + 8, h: tg.bottom - tg.top + 8, z: 5, info: function () {
      var l = [['負荷血液量（いま）', fmt(vol, 0) + ' mL'], ['圧（いま）', fmt(pr, 1) + ' mmHg']];
      if (k !== 'AS' && k !== 'VS') l.push(['壁の内外の圧差', fmt(trans, 1) + ' mmHg']);
      if (k === 'AS' && fin(beat.sbp)) l.push(['収縮期／拡張期（平均）', fmt(beat.sbp, 0) + '／' + fmt(beat.dbp, 0) + '（' + fmt(beat.map, 0) + '）mmHg']);
      if (k === 'VS' && fin(eff.vu)) l.push(['無負荷血液量', fmt(eff.vu, 0) + ' mL']);
      if (vbal > 0 || (k === 'AS' && num(eff.iabp, 0) > 0)) l.push(['バルーンの体積（いま／1 拍の平均）', fmt(vbal, 0) + '／' + fmt(num(beat.iabpMean, NaN), 0) + ' mL']);
      l.push(['コンプライアンス', fmt(Cc, Cc < 10 ? 2 : 0) + ' mL/mmHg']);
      return { title: info.name + 'の水槽', lines: l, note: (vbal > 0 ? '水位 ＝（負荷血液量 ＋ バルーンの体積）÷ コンプライアンス。斜線の帯がバルーンのぶん。' : '水位 ＝ 負荷血液量 ÷ コンプライアンス。') + info.note };
    } });
  }

  /* ---------- ポンプ ---------- */

  function drawPump(ctx, env, pm, t, hits, name, q, still) {
    var th = env.theme, lw = env.lw, Qv = num(env.now && env.now.Q && env.now.Q[q], 0);
    ctx.save();
    ctx.beginPath(); ctx.arc(pm.x, pm.y, pm.r, 0, TAU);
    ctx.fillStyle = th.paper; ctx.fill();
    ctx.strokeStyle = th.ink2; ctx.lineWidth = lw * 1.1; ctx.stroke();
    var a0 = still ? 0 : t * Qv * 0.06;
    ctx.strokeStyle = th.ink2; ctx.lineWidth = lw * 0.9;
    ctx.beginPath();
    for (var i = 0; i < 3; i++) {
      var a = a0 + i * TAU / 3;
      ctx.moveTo(pm.x, pm.y);
      ctx.quadraticCurveTo(pm.x + Math.cos(a + 0.6) * pm.r * 0.6, pm.y + Math.sin(a + 0.6) * pm.r * 0.6, pm.x + Math.cos(a) * pm.r * 0.78, pm.y + Math.sin(a) * pm.r * 0.78);
    }
    ctx.stroke();
    ctx.restore();
    hits.push({ kind: 'circle', x: pm.x, y: pm.y, r: pm.r + 4, z: 8, info: function () {
      var b = env.beat || {};
      return { title: name, lines: [['流量（1 拍の平均）', fmt(num(b[q], NaN), 2) + ' L/分'], ['設定', fmt(num((env.effective || {})[q], NaN), 1) + ' L/分']] };
    } });
  }

  /* ---------- 大動脈内バルーン ---------- */

  // 下行大動脈（大動脈の右端を下りる所）に細長い風船を描く。太さはバルーンの体積に比例（拡張期に膨らみ、収縮の前にしぼむ）。
  // 動きを減らす設定・止まっているとき・書き出しでは、1 拍の平均の体積で静止させる。
  function drawBalloon(ctx, env, g, S, hits, still) {
    var th = env.theme, lw = env.lw, eff = env.effective || {}, beat = env.beat || {};
    var full = num(eff.iabpVol, 40) * clamp(num(eff.iabp, 0), 0, 1);
    var tAS = S.tankAS, vb = still ? num(beat.iabpMean, NaN) : (tAS ? num(tAS.vbal, NaN) : NaN);
    if (!fin(vb)) vb = num(beat.iabpMean, 0);
    var frac = full > 0 ? clamp(vb / full, 0, 1) : 0;
    var x = g.aortaX, yA = g.archY + g.pwBig * 2.2, yB = g.tanks.AS.top - g.pwBig * 0.6;
    if (!(yB - yA > g.pwBig * 3)) return null;
    var y0 = yA + (yB - yA) * 0.08, y1 = yA + (yB - yA) * 0.62;
    var hw = g.pwBig * (0.22 + 0.62 * frac);          // 半分の幅
    ctx.save();
    // カテーテル（細い線）
    ctx.strokeStyle = th.ink2; ctx.lineWidth = Math.max(1, lw * 0.6);
    ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, yB + g.pwBig * 0.4); ctx.stroke();
    // 風船
    ctx.beginPath(); ctx.ellipse(x, (y0 + y1) / 2, hw, (y1 - y0) / 2, 0, 0, TAU);
    ctx.fillStyle = rgba(th.aux, 0.35 + 0.35 * frac); ctx.fill();
    ctx.strokeStyle = th.ink2; ctx.lineWidth = Math.max(1, lw * 0.8); ctx.stroke();
    ctx.restore();
    hits.push({ kind: 'rect', x: x - g.pwBig, y: y0 - 2, w: g.pwBig * 2, h: y1 - y0 + 4, z: 7, info: function () {
      return { title: '大動脈内バルーンパンピング', lines: [['バルーンの体積（いま）', fmt(vb, 0) + ' mL'], ['1 拍の平均', fmt(num(beat.iabpMean, NaN), 0) + ' mL'], ['いちばん膨らんだとき', fmt(num(beat.iabpMax, NaN), 0) + ' mL']],
        note: '拡張期に膨らんで大動脈の圧を押し上げ、心室が収縮する前にしぼみます。' };
    } });
    return { x: x, y0: y0, y1: y1, hw: g.pwBig * 0.84 };
  }

  /* ---------- 心臓 ---------- */

  function drawHeart(ctx, env, g, S, hits, C, still) {
    var th = env.theme, lw = env.lw, fs = env.fs, nw = env.now, eff = env.effective || {}, beat = env.beat || {};
    var V = nw.V, I = nw.I || { LV: 0, LA: 1, RV: 2, RA: 3 };
    // 書き出し（静止画）では、拍の途中の一瞬ではなく 1 拍の平均の容量で描く（矢印が 1 拍の平均の流れなのと合わせる）
    if (env.exporting && beat.vMean && fin(beat.vMean[0])) V = beat.vMean;
    var ev = clamp(num(nw.ev, 0), 0, 1), ea = clamp(num(nw.ea, 0), 0, 1);
    if (env.exporting) { ev = 0.3; ea = 0.3; }        // 静止画では、拍の途中の一瞬の太さにしない
    var vs = nw.vsept;
    // 中隔のたわみ：ふだん（＋2〜＋4 mL）は右室側へ張り出し、右室の圧負荷で平らに・左室側へ。値が無ければ真っすぐ
    var bow = fin(vs) ? clamp(vs / 4, -1.6, 1.6) * g.bw * 0.22 : 0;
    var kap = g.kappa;

    // 2 回で解く：まず中隔なしで両心室の深さを出し、浅いほうに合わせた長さの中隔を両方で共有する
    var aL = kap * Math.max(1, num(V[I.LV], 0)), aR = kap * Math.max(1, num(V[I.RV], 0));
    var dOf = function (p) { var m = 0; for (var i = 1; i < p.length; i += 2) if (p[i] > m) m = p[i]; return m - g.avY; };
    var sl = 0.8 * Math.min(dOf(solveShape(function (s) { return ventPts(g, 1, s, 0); }, aL, 0.12, 3.2)),
      dOf(solveShape(function (s) { return ventPts(g, -1, s, 0); }, aR, 0.12, 3.2)));
    var lvP = solveShape(function (s) { return ventPts(g, 1, s, bow, sl); }, aL, 0.12, 3.2);
    var rvP = solveShape(function (s) { return ventPts(g, -1, s, bow, sl); }, aR, 0.12, 3.2);
    var raP = solveShape(function (r) { return atrPts(g, -1, r); }, kap * Math.max(1, num(V[I.RA], 0)), 2, g.bw * 1.6);
    var laP = solveShape(function (r) { return atrPts(g, 1, r); }, kap * Math.max(1, num(V[I.LA], 0)), 2, g.bw * 1.6);

    // 心膜（心嚢液があれば厚く）
    var eff_ = num(eff.effusion, 0), pperi = num(nw.pperi, NaN);
    var ptop = g.avY - g.d0 * 1.22, pbot = g.avY + g.d0 * 1.1;
    var pcx = g.cx, pcy = (ptop + pbot) / 2, prx = g.bw * 1.78, pry = (pbot - ptop) / 2;
    var thick = eff_ > 0 ? Math.min(g.bw * 0.5, Math.sqrt(eff_) * g.bw * 0.018) : 0;
    ctx.save();
    if (thick > 0.5) {
      ctx.beginPath();
      ctx.ellipse(pcx, pcy, prx + thick, pry + thick, 0, 0, TAU);
      ctx.ellipse(pcx, pcy, prx, pry, 0, 0, TAU);
      ctx.fillStyle = rgba(th.aux, 0.28);
      ctx.fill('evenodd');
    }
    ctx.beginPath(); ctx.ellipse(pcx, pcy, prx + thick, pry + thick, 0, 0, TAU);
    ctx.strokeStyle = th.ink3; ctx.lineWidth = lw * (thick > 0.5 ? 1.2 : 0.8);
    ctx.stroke();
    ctx.restore();
    hits.push({ kind: 'ellipse', x: pcx, y: pcy, rx: prx + thick + 3, ry: pry + thick + 3, z: 4, info: function () {
      var l = [['心膜の圧（いま）', fmt(pperi, 1) + ' mmHg']];
      l.push(['心嚢液', fmt(eff_, 0) + ' mL']);
      return { title: '心膜', lines: l, note: '心膜の中の容量（4 心腔＋心嚢液）が増えると、心膜の圧が急に上がり、心腔を外から押します。' };
    } });

    function chamber(pts, color, fillCol, act, z, title, extra) {
      ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
      for (var i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      ctx.closePath();
      ctx.fillStyle = rgba(fillCol, (0.14 + 0.16 * act) * g.fillA);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = lw * (1.0 + 2.2 * act);
      ctx.stroke();
      hits.push({ kind: 'poly', pts: pts, z: z, info: extra });
    }
    ctx.save();
    ctx.lineJoin = 'round';
    chamber(raP, th.ra, C.ven, ea, 6, '右房', function () { return chamberInfo(env, '右房', I.RA); });
    chamber(laP, th.la, C.art, ea, 6, '左房', function () { return chamberInfo(env, '左房', I.LA); });
    chamber(rvP, th.rv, C.ven, ev, 6, '右室', function () { return chamberInfo(env, '右室', I.RV); });
    chamber(lvP, th.lv, C.art, ev, 6, '左室', function () { return chamberInfo(env, '左室', I.LV); });
    ctx.restore();

    // 弁を通る流れの道（心房の中 → 弁 → 心室の中）
    function bbox(p) { var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (var i = 0; i < p.length; i += 2) { if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i]; if (p[i + 1] < y0) y0 = p[i + 1]; if (p[i + 1] > y1) y1 = p[i + 1]; } return { x0: x0, x1: x1, y0: y0, y1: y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }; }
    var bRA = bbox(raP), bLA = bbox(laP), bRV = bbox(rvP), bLV = bbox(lvP);
    var vpath = {
      tv: track(roundedPath([[g.valve.tv.x, bRA.cy], [g.valve.tv.x, g.avY + (bRV.y1 - g.avY) * 0.4]], 4)),
      mv: track(roundedPath([[g.valve.mv.x, bLA.cy], [g.valve.mv.x, g.avY + (bLV.y1 - g.avY) * 0.4]], 4))
    };
    return { lv: lvP, rv: rvP, ra: raP, la: laP, b: { RA: bRA, LA: bLA, RV: bRV, LV: bLV }, vpath: vpath, bow: bow, peri: { x: pcx, y: pcy, rx: prx + thick, ry: pry + thick, thick: thick } };
  }

  function chamberInfo(env, name, idx) {
    var nw = env.now, b = env.beat || {}, l = [['容量（いま）', fmt(nw.V[idx], 0) + ' mL'], ['圧（いま）', fmt(nw.P[idx], 1) + ' mmHg']];
    if (name === '左室') { l.push(['拡張末期／収縮末期', fmt(b.edv, 0) + '／' + fmt(b.esv, 0) + ' mL']); if (fin(b.ef)) l.push(['駆出率', fmt(b.ef * 100, 0) + '%']); }
    if (name === '右室') { l.push(['拡張末期／収縮末期', fmt(b.rvEdv, 0) + '／' + fmt(b.rvEsv, 0) + ' mL']); }
    if (name === '右房' && fin(b.cvp)) l.push(['平均（中心静脈圧）', fmt(b.cvp, 1) + ' mmHg']);
    if (name === '左房' && fin(b.lap)) l.push(['平均', fmt(b.lap, 1) + ' mmHg']);
    var act = name.charAt(1) === '室' ? nw.ev : nw.ea;
    if (fin(act)) l.push(['収縮の強さ（活性化）', fmt(act * 100, 0) + '%']);
    if ((name === '左室' || name === '右室') && fin(nw.vsept)) l.push(['心室中隔の変位', fmtSigned(nw.vsept, 1) + ' mL（正は右室側へ）']);
    return { title: name, lines: l, note: '面積は容量に比例します（4 つの心腔で同じ縮尺）。壁の太さと濃さは収縮の強さです。' };
  }

  /* ---------- 弁 ---------- */

  function drawValves(ctx, env, g, heart, C, still) {
    var th = env.theme, lw = env.lw, nw = env.now, eff = env.effective || {}, Q = nw.Q || {}, beat = env.beat || {};
    var aw = g.annulus;
    ctx.save();
    ctx.lineCap = 'round';
    // 房室弁：輪の両端から心室の中へ垂れる 2 枚の弁尖
    function avValve(vx, q, sten, regur, color) {
      var y = g.avY - g.gap * 1.1;
      var omax = 1 - 0.8 * clamp(num(sten, 0), 0, 1);
      var o = still ? (num(q, 0) > 5 ? omax : 0) : omax * (1 - Math.exp(-Math.max(0, num(q, 0)) / 60));
      var ang = (0.18 + o * 1.18);                         // 水平からの角度（下向き）
      var len = aw * (1.04 - 0.30 * clamp(num(regur, 0), 0, 1));
      ctx.strokeStyle = color; ctx.lineWidth = lw * 2.0;
      ctx.beginPath();
      ctx.moveTo(vx - aw, y); ctx.lineTo(vx - aw + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.moveTo(vx + aw, y); ctx.lineTo(vx + aw - Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
      // 輪（線維輪）
      ctx.fillStyle = th.ink2;
      ctx.beginPath(); ctx.arc(vx - aw, y, lw * 1.1, 0, TAU); ctx.arc(vx + aw, y, lw * 1.1, 0, TAU); ctx.fill();
    }
    // 半月弁：大血管の根元で、開くと壁に沿って立ち、閉じると中央で合わさる
    function slValve(vx, q, sten, regur, color) {
      var y = g.avY - g.gap * 0.5, half = g.pwBig * 0.95;
      var omax = 1 - 0.75 * clamp(num(sten, 0), 0, 1);
      var o = still ? (num(q, 0) > 5 ? omax : 0) : omax * (1 - Math.exp(-Math.max(0, num(q, 0)) / 60));
      var ang = (0.35 + o * 1.15);                          // 水平からの角度（上向き）
      var len = half * (1.05 - 0.35 * clamp(num(regur, 0), 0, 1));
      // 根元のふくらみ（バルサルバ洞の目安）
      ctx.strokeStyle = rgba(color, 0.7); ctx.lineWidth = lw * 0.8;
      ctx.beginPath(); ctx.ellipse(vx, y - half * 0.6, half * 1.12, half * 0.8, 0, Math.PI * 0.9, Math.PI * 2.1); ctx.stroke();
      ctx.lineWidth = lw * 1.5;
      ctx.beginPath();
      ctx.moveTo(vx - half, y); ctx.lineTo(vx - half + Math.cos(ang) * len, y - Math.sin(ang) * len);
      ctx.moveTo(vx + half, y); ctx.lineTo(vx + half - Math.cos(ang) * len, y - Math.sin(ang) * len);
      ctx.stroke();
    }
    avValve(g.valve.tv.x, Q.tv, 0, eff.tr, th.ra);
    avValve(g.valve.mv.x, Q.mv, eff.ms, eff.mr, th.la);
    slValve(g.valve.pv.x, Q.pv, 0, 0, th.rv);
    slValve(g.valve.av.x, Q.av, eff.as, eff.ar, th.lv);
    // 逆流のしるし（1 拍の逆流量が 3 mL 以上）：弁から逆向きの短い矢印
    var marks = [
      { v: beat.regMv, x: g.valve.mv.x, y: g.avY, dir: -1, col: C.art },
      { v: beat.regTv, x: g.valve.tv.x, y: g.avY, dir: -1, col: C.ven },
      { v: beat.regAo, x: g.valve.av.x, y: g.avY, dir: 1, col: C.art }
    ];
    marks.forEach(function (mk) {
      if (!(num(mk.v, 0) >= 3)) return;
      var s = Math.max(5, g.pw * 1.2), y = mk.y + mk.dir * s * 0.2;
      ctx.fillStyle = th.danger;
      ctx.beginPath();
      ctx.moveTo(mk.x, y - mk.dir * s * 2.2);
      ctx.lineTo(mk.x - s * 0.7, y - mk.dir * s * 1.0);
      ctx.lineTo(mk.x + s * 0.7, y - mk.dir * s * 1.0);
      ctx.closePath(); ctx.fill();
    });
    ctx.restore();
  }

  /* ---------- 札 ---------- */

  function drawLabels(ctx, env, g, S, heart, still, showLabels, showTanks, balloon) {
    var th = env.theme, fs = env.fs, lw = env.lw, nw = env.now, eff = env.effective || {}, beat = env.beat || {};
    // 文字の下限は 11px。入らない札は小さくせずに省く（数値と名前 ＞ 流量 ＞ 補足の順に残す）
    var small = Math.max(MIN_FONT, fs * 0.82), big = Math.max(MIN_FONT, fs * 0.95);
    var qm = flowMean(env);
    // 細かさ：2 ＝広い、1 ＝中くらい、0 ＝狭い（名前と主な値だけ）。文字の大きさに対する図の広さで決める
    // （講義向けの表示で文字が大きいときは、同じ広さでも細かさを下げる）
    var fsRef = Math.max(1, small / 11.9);
    var det = g.W / fsRef >= 600 && g.H / fsRef >= 330 ? 2 : (g.W / fsRef >= 430 ? 1 : 0);
    var placed = [];          // 置いた札の四角（札どうしが重ならないように）
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    // 臓器の名前の場所は先に取っておく（心膜の札・心室の名前が重ならないように。名前は最後に描く）
    var organLab = rectOf('全身の臓器', g.organ.x + g.organ.w / 2, g.organ.y + g.organ.h - lw * 2.5, { align: 'center', size: small });
    placed.push(organLab);

    // 札どうしは横に文字半分ほど空ける（隣の札とつながって 1 つの札に読めないように）
    var gapX = small * 0.6;
    // 心嚢液で太くなった心膜の輪に掛かるか（札を輪の上に置かない）
    var ring = heart && heart.peri && heart.peri.thick > 0.5 ? heart.peri : null;
    function ringHit(r) {
      if (!ring) return false;
      var ox = ring.rx + lw * 1.2, oy = ring.ry + lw * 1.2, ix = ring.rx - ring.thick - lw, iy = ring.ry - ring.thick - lw;
      var inIn = false, inOut = false;
      for (var a = 0; a <= 8; a++) for (var b2 = 0; b2 <= 3; b2++) {
        var x = r.x + r.w * a / 8, y = r.y + r.h * b2 / 3;
        var dO = Math.pow((x - ring.x) / ox, 2) + Math.pow((y - ring.y) / oy, 2);
        var dI = Math.pow((x - ring.x) / ix, 2) + Math.pow((y - ring.y) / iy, 2);
        if (dO <= 1 && dI >= 1) return true;      // 輪の帯の中
        if (dI < 1) inIn = true; else if (dO > 1) inOut = true;
      }
      return inIn && inOut;                         // 輪をまたぐ
    }
    // 輪の外側の端（その高さでの中心からの横の距離）
    function ringHalfW(y0, y1) {
      var m = 0;
      for (var k = 0; k <= 4; k++) {
        var y = y0 + (y1 - y0) * k / 4, t = (y - ring.y) / (ring.ry + lw * 1.2);
        if (Math.abs(t) < 1) m = Math.max(m, (ring.rx + lw * 1.2) * Math.sqrt(1 - t * t));
      }
      return m;
    }
    function overlapsAny(r) {
      if (ringHit(r)) return true;
      var gapY = small * 0.12;     // 上下も地の色の帯がつながらない程度に空ける
      for (var i = 0; i < placed.length; i++) {
        var q = placed[i];
        if (r.x < q.x + q.w + gapX && q.x < r.x + r.w + gapX && r.y < q.y + q.h + gapY && q.y < r.y + r.h + gapY) return true;
      }
      return false;
    }
    // 水槽（体動脈・体静脈・肺動脈・肺静脈）とその目盛りの数字に掛かるか（弁の札・心室の名前が水槽を隠さないように）
    function tankHit(r, ticksOnly) {
      var ks = ['AS', 'VS', 'AP', 'VP'];
      for (var i = 0; i < ks.length; i++) {
        var T = S['tank' + ks[i]];
        if (!T || !fin(T.x)) continue;
        var sd = (ks[i] === 'AS' || ks[i] === 'VP') ? 1 : -1;
        var hitR = function (x0, x1, y0, y1) { return r.x < x1 && x0 < r.x + r.w && r.y < y1 && y0 < r.y + r.h; };
        // 水槽の壁
        if (!ticksOnly && hitR(T.x - lw * 2, T.x + T.w + lw * 2, T.top - lw * 2, T.bottom + lw)) return true;
        // 目盛りの数字の帯（目盛りを置く側。上限の数字は壁の上端の少し上まで）
        var sx0 = sd > 0 ? T.x + T.w : T.x - small * 2.6, sx1 = sd > 0 ? T.x + T.w + small * 2.6 : T.x;
        if (hitR(sx0, sx1, T.top - small * 0.9, T.bottom)) return true;
      }
      return false;
    }
    function inFrame(r) { return r.x >= 1 && r.x + r.w <= g.w - 1 && r.y >= 1 && r.y + r.h <= g.legendY - g.legendH * 0.5; }
    // 札の四角（x, y は基線の位置）
    function rectOf(str, x, y, o) {
      o = o || {};
      var sz = o.size || small;
      ctx.font = font(env, sz, o.weight || 400, o.mono);
      var wdt = ctx.measureText(str).width;
      var lx = o.align === 'center' ? x - wdt / 2 : (o.align === 'right' ? x - wdt : x);
      return { x: lx - 2, y: y - sz * 0.92, w: wdt + 4, h: sz * 1.22, tw: wdt };
    }
    // 文字の背に地の色を敷いて、線と重なっても読めるようにする
    function text(str, x, y, o) {
      o = o || {};
      var r = rectOf(str, x, y, o), sz = o.size || small;
      if (o.avoid && (overlapsAny(r) || !inFrame(r))) return null;
      ctx.font = font(env, sz, o.weight || 400, o.mono);
      ctx.textAlign = o.align || 'left';
      if (o.halo !== false) {
        ctx.fillStyle = rgba(th.paper, 0.82);
        ctx.fillRect(r.x, r.y, r.w, r.h);
      }
      ctx.fillStyle = o.color || th.ink;
      ctx.fillText(str, x, y);
      placed.push(r);
      return r.tw;
    }
    // 何行かの札。avoid なら、どれか 1 行でもほかの札に重なるときは何も描かずに null を返す
    function block(lines, x, y, align, avoid) {
      var yy = y, rs = [], i, ln;
      for (i = 0; i < lines.length; i++) {
        ln = lines[i]; if (!ln) continue;
        rs.push(rectOf(ln.t, x, yy + (ln.size || small), { align: align, weight: ln.w, size: ln.size, mono: ln.mono }));
        yy += (ln.size || small) * 1.28;
      }
      if (avoid) for (i = 0; i < rs.length; i++) if (overlapsAny(rs[i]) || !inFrame(rs[i])) return null;
      yy = y;
      lines.forEach(function (l2) {
        if (!l2) return;
        text(l2.t, x, yy + (l2.size || small), { align: align, weight: l2.w, color: l2.c, size: l2.size, mono: l2.mono, halo: l2.halo });
        yy += (l2.size || small) * 1.28;
      });
      return yy;
    }
    function lpm(q) { return fin(q) ? fmt(q * LPM, 1) : '—'; }

    // 心腔の名前（中）と値。右室と左室の札が中隔をはさんで重ならないよう、中隔の側の端をそろえる
    if (heart) {
      var vgap = g.gap * 1.5 + 2;
      var names = [['右室', heart.b.RV, th.rv, 'RV'], ['左室', heart.b.LV, th.lv, 'LV']];
      var room2 = Math.min(heart.b.RV.y1, heart.b.LV.y1) - g.avY;
      var showVol = showLabels && room2 > small * 3;
      var vRects = names.map(function (n) {
        var sd = n[3] === 'LV' ? 1 : -1, b = n[1];
        var cx = g.cx + sd * (g.gap + g.bw * 0.4), cy = g.avY + (b.y1 - g.avY) * 0.6;
        var edv = n[3] === 'LV' ? beat.edv : beat.rvEdv;
        var vTxt = fmt(shown(S, 'edv' + n[3], edv, still), 0) + ' mL';
        ctx.font = font(env, big, 600); var wN = ctx.measureText(n[0]).width;
        ctx.font = font(env, small, 400); var wV = showVol ? ctx.measureText(vTxt).width : 0;
        var wMax = Math.max(wN, wV);
        // 中心は cx。ただし中隔の側の端が中隔から vgap より内へ入らないように外へずらす
        var c = sd > 0 ? Math.max(cx, g.cx + vgap + wMax / 2) : Math.min(cx, g.cx - vgap - wMax / 2);
        return { n: n, cx: c, cy: cy, room: b.y1 - g.avY, vTxt: vTxt, w: wMax, bot: b.y1 };
      });
      /* 心室の名前は消さない。自分の多角形の内側で、相手の多角形の外にある点を数点試して置く（文字の四角の四隅と辺の中点を、
       * 輪郭の線の太さぶん外へ広げて調べる。相手の輪郭の頂点が四角に入るときも不可）。入らなければ、心房と同じように
       * 心室の外側（下、次に外の横）に置き、短い引き出し線を付ける。容量の数字は内側に入るときだけ。 */
      var mgn = lw * 1.6;
      // 心膜の札の場所（輪の下の中央。心嚢液か心膜の圧があるとき）
      var periSpot = null;
      if (heart.peri && (num(eff.effusion, 0) > 0 || num(nw.pperi, 0) > 4)) {
        ctx.font = font(env, small, 600); var pwd = ctx.measureText('心膜の圧 00.0 mmHg').width + 8;
        var pyB0 = heart.peri.y + heart.peri.ry + lw;
        // 輪の外（下）だけを空ける（輪の帯の中＝心嚢液の中は、心室の名前の置き場に使える）
        periSpot = { x: heart.peri.x - pwd / 2, y: pyB0, w: pwd, h: small * 1.28 * 2 + small * 0.4 };
      }
      function rectOk(r, own, other) {
        var x0 = r.x - mgn, x1 = r.x + r.w + mgn, y0 = r.y - mgn, y1 = r.y + r.h + mgn, xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
        var pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [xm, y0], [xm, y1], [x0, ym], [x1, ym]];
        for (var q = 0; q < pts.length; q++) {
          if (!inPoly(own, pts[q][0], pts[q][1])) return false;
          if (inPoly(other, pts[q][0], pts[q][1])) return false;
        }
        for (var k = 0; k < other.length; k += 2) if (other[k] >= x0 && other[k] <= x1 && other[k + 1] >= y0 && other[k + 1] <= y1) return false;
        for (k = 0; k < own.length; k += 2) if (own[k] > x0 && own[k] < x1 && own[k + 1] > y0 && own[k + 1] < y1) return false;
        return !overlapsAny(r) && inFrame(r);
      }
      // 心房の札（あとで置く。名前と値の 2 行）の場所。心室の名前を外に出すときは、ここを避ける
      var atrZones = [[heart.b.RA, -1, beat.cvp], [heart.b.LA, 1, beat.lap]].map(function (a) {
        var b = a[0];
        var x = a[1] < 0 ? Math.min(b.x0, g.valve.tv.x - g.bw * 0.45) - lw * 3 : Math.max(b.x1, g.valve.mv.x + g.bw * 0.45) + lw * 3;
        var yA = g.avY - g.d0 * 0.62 + g.pwBig * 0.7 + lw;
        var al0 = a[1] < 0 ? 'right' : 'left';
        var r1 = rectOf('右房', x, yA + big, { align: al0, size: big, weight: 600 });
        var r2 = rectOf('平均 00.0 mmHg', x, yA + big * 1.28 + small, { align: al0 });
        if (ring && (ringHit(r1) || ringHit(r2))) {
          // 心膜の輪に掛かるときは、心房の札は輪の外へ出る（下の心房の札の置き方と同じ）
          x = ring.x + a[1] * (ringHalfW(yA - big, yA + small * 2.6) + lw * 2);
          r1 = rectOf('右房', x, yA + big, { align: al0, size: big, weight: 600 });
          r2 = rectOf('平均 00.0 mmHg', x, yA + big * 1.28 + small, { align: al0 });
        }
        // 札どうしの間（gapX・上下 small × 0.12）のぶんも空ける
        var x0 = Math.min(r1.x, r2.x) - small * 0.6, x1 = Math.max(r1.x + r1.w, r2.x + r2.w) + small * 0.6;
        return { x: x0, y: r1.y - small * 0.15, w: x1 - x0, h: r2.y + r2.h - r1.y + small * 0.3 };
      });
      vRects.forEach(function (v) {
        var isLV = v.n[3] === 'LV', own = isLV ? heart.lv : heart.rv, other = isLV ? heart.rv : heart.lv, bx = v.n[1];
        // 候補：これまでの位置 → 箱の中の格子（箱の中心に近い順）
        var cands = [[v.cx, v.cy]], gi, gj;
        for (gi = 1; gi <= 5; gi++) for (gj = 1; gj <= 5; gj++) cands.push([bx.x0 + (bx.x1 - bx.x0) * gi / 6, bx.y0 + (bx.y1 - bx.y0) * gj / 6]);
        var c0x = (bx.x0 + bx.x1) / 2, c0y = bx.y0 + (bx.y1 - bx.y0) * 0.6;
        var first = cands.shift();
        cands.sort(function (a, b2) { return Math.hypot(a[0] - c0x, a[1] - c0y) - Math.hypot(b2[0] - c0x, b2[1] - c0y); });
        cands.unshift(first);
        var nameR = null, volR = null, at = null;
        for (var ci = 0; ci < cands.length && !at; ci++) {
          var cx2 = cands[ci][0], cy2 = cands[ci][1] + big * 0.35;
          var rN = rectOf(v.n[0], cx2, cy2, { align: 'center', size: big, weight: 600 });
          if (!rectOk(rN, own, other)) continue;
          at = [cx2, cy2]; nameR = rN;
          if (showVol) {
            var rV = rectOf(v.vTxt, cx2, cy2 + small * 1.3, { align: 'center' });
            if (rectOk(rV, own, other)) volR = rV;
          }
        }
        if (at) {
          text(v.n[0], at[0], at[1], { align: 'center', weight: 600, size: big, color: th.ink, halo: false });
          if (volR) text(v.vTxt, at[0], at[1] + small * 1.3, { align: 'center', color: th.ink2, halo: false });
          return;
        }
        // 外側：心室の下 → 外の斜め下 → 外の横（右室は左、左室は右）を、近い順に。文字の四角がどちらの心室の輪郭にも掛からない所。
        // 引き出し線は、文字の四角の近い角から、心室の輪郭のいちばん近い頂点（相手の多角形の外のもの）へ
        var sd2 = isLV ? 1 : -1, al2 = isLV ? 'left' : 'right';
        function outsideOk(r, loose) {
          // 外側は、輪郭の線（滑らかな曲線で描くので多角形より少し外へ出る）から文字の 3 分の 1 ほど離す
          // （loose：心室が小さい図の最後の候補。線の太さぶんだけ離す）
          var mo = loose ? lw * 1.2 : Math.max(mgn, big * 0.35);
          var x0 = r.x - mo, x1 = r.x + r.w + mo, y0 = r.y - mo, y1 = r.y + r.h + mo, xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
          var pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [xm, y0], [xm, y1], [x0, ym], [x1, ym], [xm, ym]];
          for (var q = 0; q < pts.length; q++) if (inPoly(own, pts[q][0], pts[q][1]) || inPoly(other, pts[q][0], pts[q][1])) return false;
          var polys = [own, other, isLV ? heart.la : heart.ra, isLV ? heart.ra : heart.la];
          for (var pi = 0; pi < polys.length; pi++) {
            var pl = polys[pi]; if (!pl) continue;
            for (var k = 0; k < pl.length; k += 2) if (pl[k] >= x0 && pl[k] <= x1 && pl[k + 1] >= y0 && pl[k + 1] <= y1) return false;
          }
          // 心膜の輪：心嚢液の中（輪の外壁の内側）に収まるのは可。外壁をまたぐのは不可
          if (ring) {
            var ox2 = ring.rx + lw * 1.2, oy2 = ring.ry + lw * 1.2, nIn = 0;
            for (q = 0; q < 4; q++) if (Math.pow((pts[q][0] - ring.x) / ox2, 2) + Math.pow((pts[q][1] - ring.y) / oy2, 2) <= 1) nIn++;
            if (nIn > 0 && nIn < 4) return false;
          }
          if (tankHit(r)) return false;
          for (var az = 0; az < atrZones.length; az++) {
            var zq = atrZones[az];
            if (r.x < zq.x + zq.w && zq.x < r.x + r.w && r.y < zq.y + zq.h && zq.y < r.y + r.h) return false;
          }
          // 全身の臓器の枠（区画の枠）には掛けない
          var og = g.organ;
          if (r.x < og.x + og.w + lw && og.x - lw < r.x + r.w && r.y < og.y + og.h + lw && og.y - lw < r.y + r.h) return false;
          // 心タンポナーデなどで心膜の札（輪の下の中央、2 行）が入る場所は空けておく（あとで置く要の数値なので）
          if (periSpot && r.x < periSpot.x + periSpot.w && periSpot.x < r.x + r.w && r.y < periSpot.y + periSpot.h && periSpot.y < r.y + r.h) return false;
          for (var pq = 0; pq < placed.length; pq++) {
            var qq = placed[pq];
            if (r.x < qq.x + qq.w + gapX && qq.x < r.x + r.w + gapX && r.y < qq.y + qq.h && qq.y < r.y + r.h) return false;
          }
          return inFrame(r);
        }
        // 候補：近い所（大きい文字 → 狭い図では小さい文字）、それでも無ければ少し遠い所（大きい文字）
        var cxB = (bx.x0 + bx.x1) / 2, outs = [];
        function addOuts(dds, sz) {
          dds.forEach(function (dd) {
            outs.push([cxB + sd2 * sz * 0.3, bx.y1 + sz * dd + sz * 0.8, sz]);                        // 下
            outs.push([(isLV ? bx.x1 : bx.x0) + sd2 * sz * dd * 0.6, bx.y1 + sz * dd * 0.6, sz]);        // 外の斜め下
            outs.push([(isLV ? bx.x1 : bx.x0) + sd2 * sz * dd * 0.6, (bx.y0 + bx.y1) / 2 + sz * 0.35, sz]); // 外の横
          });
        }
        addOuts([0.9, 1.4, 2.1], big);
        if (small < big) addOuts([0.9, 1.4, 2.1], small);
        addOuts([2.8, 3.6], big);
        // 最後の候補：小さい文字で、輪郭のすぐ下・外の横（心タンポナーデで心室が小さい狭い図など。線の太さぶんだけ離す）
        // （外の横は心房の札の場所なので、ここでは下だけ）
        var nStrict = outs.length;
        [0.1, 0.2, 0.3, 0.45, 0.6, 0.75, 0.9, 1.05, 1.2].forEach(function (dd) {
          [0.3, 0.9, -0.3, 1.5].forEach(function (fx) { outs.push([cxB + sd2 * small * fx, bx.y1 + small * dd + small * 0.8, small]); });
        });
        for (var oi = 0; oi < outs.length; oi++) {
          var ox = outs[oi][0], oy = outs[oi][1], osz = outs[oi][2];
          var rO = rectOf(v.n[0], ox, oy, { align: al2, size: osz, weight: 600 });
          if (!outsideOk(rO, oi >= nStrict)) continue;
          // 引き出し線：文字の四角の中心にいちばん近い、自分の輪郭の頂点（相手の多角形の外）
          var rcx = rO.x + rO.w / 2, rcy = rO.y + rO.h / 2, tgt = null, best = Infinity;
          for (var k2 = 0; k2 < own.length; k2 += 2) {
            if (inPoly(other, own[k2], own[k2 + 1])) continue;
            var dd2 = Math.hypot(own[k2] - rcx, own[k2 + 1] - rcy);
            if (dd2 < best) { best = dd2; tgt = [own[k2], own[k2 + 1]]; }
          }
          if (tgt) {
            var lx = Math.max(rO.x, Math.min(rO.x + rO.w, tgt[0])), ly = Math.max(rO.y, Math.min(rO.y + rO.h, tgt[1]));
            ctx.save(); ctx.strokeStyle = th.ink3; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(tgt[0], tgt[1]); ctx.stroke(); ctx.restore();
          }
          text(v.n[0], ox, oy, { align: al2, weight: 600, size: osz, color: th.ink, halo: true });
          // 置けた場所を覚えておく（次のコマでどこにも入らないときに使う。心室の箱の下の端からのずれ）
          S['vn' + v.n[3]] = { dx: ox - cxB, dy: oy - bx.y1, sz: osz, al: al2 };
          return;
        }
        // どこにも入らないときは、前のコマで置けた場所（あれば）に、無ければこれまでの位置に地を敷いて描く（名前は消さない）
        var mem = S['vn' + v.n[3]];
        if (mem) text(v.n[0], cxB + mem.dx, bx.y1 + mem.dy, { align: mem.al, weight: 600, size: mem.sz, color: th.ink, halo: true });
        else text(v.n[0], v.cx, v.cy, { align: 'center', weight: 600, size: big, color: th.ink, halo: true });
      });
      // 心房：名前は外側に
      var atr = [['右房', heart.b.RA, -1, beat.cvp], ['左房', heart.b.LA, 1, beat.lap]];
      atr.forEach(function (a) {
        // 流れ込む管（大静脈・肺静脈）のすぐ下、心房の外側に置く
        var b = a[1];
        var x = a[2] < 0 ? Math.min(b.x0, g.valve.tv.x - g.bw * 0.45) - lw * 3 : Math.max(b.x1, g.valve.mv.x + g.bw * 0.45) + lw * 3;
        var nm = { t: a[0], w: 600, size: big }, val = fmt(shown(S, 'atr' + a[0], a[3], still), 1) + ' mmHg';
        var al = a[2] < 0 ? 'right' : 'left', yA = g.avY - g.d0 * 0.62 + g.pwBig * 0.7 + lw;
        var L1 = showLabels ? [nm, { t: (det > 0 ? '平均 ' : '') + val, c: th.ink2 }] : [nm];
        var L2 = showLabels ? [nm, { t: val, c: th.ink2 }] : [nm];
        // 心膜の輪（心嚢液）に掛かるときは、輪の外 → 短い形 → 名前だけ、の順に試す
        if (block(L1, x, yA, al, true) != null) return;
        if (ring) {
          var hw = ringHalfW(yA - big, yA + small * 2.6), xo = ring.x + a[2] * (hw + lw * 2);
          if (block(L1, xo, yA, al, true) != null || block(L2, xo, yA, al, true) != null) return;
        }
        if (block(L2, x, yA, al, true) != null || block([nm], x, yA, al, true) != null) return;
        block(L1, x, yA, al);
      });
    }

    // 心膜の札（心嚢液があるとき）。心タンポナーデでは要の数値なので、心腔の札のすぐ後に置く。
    // 心膜の左 → 心膜の下の中央 → 1 行だけ、の順に空いている所を探し、無ければ心膜の左に置く
    if (heart && (num(eff.effusion, 0) > 0 || num(nw.pperi, 0) > 4)) {
      var pr = heart.peri;
      var pl1 = { t: '心膜の圧 ' + fmt(shown(S, 'pperi', nw.pperi, still), 1) + ' mmHg', c: th.ink, w: 600 };
      var pl2 = num(eff.effusion, 0) > 0 ? { t: '心嚢液 ' + fmt(eff.effusion, 0) + ' mL', c: th.ink2 } : null;
      var px0 = pr.x - pr.rx * 0.74, py0 = pr.y + pr.ry * 0.3, pyB = pr.y + pr.ry + lw;
      // 輪の外の左（その高さでの輪の外の端にそろえる）
      var pxO = ring ? pr.x - ringHalfW(py0, py0 + small * 2.6) - lw * 2 : px0;
      var pl1s = { t: '心膜 ' + fmt(shown(S, 'pperi', nw.pperi, still), 1) + ' mmHg', c: th.ink, w: 600 };
      if (block([pl1, pl2], px0, py0, 'right', true) == null &&
        block([pl1, pl2], pxO, py0, 'right', true) == null &&
        block([pl1, pl2], pr.x, pyB, 'center', true) == null &&
        block([pl1], pxO, py0, 'right', true) == null &&
        block([pl1], pr.x, pyB, 'center', true) == null &&
        block([pl1s], pxO, py0, 'right', true) == null &&
        block([pl1s], pr.x, pyB, 'center', true) == null) block([pl1], pxO, py0, 'right');
    }

    // 水槽の札
    var tk = [
      { k: 'AP', name: '肺動脈', side: 1, p: beat.pam != null ? beat.pam : beat.papMean, v: beat.vMean && beat.vMean[6] },
      { k: 'VP', name: '肺静脈', side: -1, p: beat.pvp, v: beat.vMean && beat.vMean[7] },
      { k: 'AS', name: '体動脈', side: -1, p: beat.map, v: beat.vMean && beat.vMean[4] },
      { k: 'VS', name: '体静脈', side: 1, p: beat.pvs, v: beat.vMean && beat.vMean[5] }
    ];
    var gapY = (g.thorax.y + g.thorax.h + g.tanks.VS.top) / 2 - small * 0.72;
    tk.forEach(function (o) {
      var tb = S['tank' + o.k];
      if (!tb) return;
      var pTxt = fmt(shown(S, 'p' + o.k, o.p, still), o.k === 'AS' || det === 0 ? 0 : 1) + ' mmHg';
      var vTxt = fmt(shown(S, 'v' + o.k, o.v, still), 0) + ' mL';
      var bottomRow = o.k === 'VS' || o.k === 'AS';
      if (det === 0 && bottomRow) {
        // 狭いとき：下の段の水槽は、上のすき間に 1 行で
        var x0 = o.k === 'VS' ? tb.x : tb.x + tb.w, al = o.k === 'VS' ? 'left' : 'right';
        var wN = 0;
        ctx.font = font(env, big, 600);
        wN = ctx.measureText(o.name + ' ').width;
        // 名前と値を 1 行に。ほかの札に重なるなら値を省き、それでも重なるなら少し下（水槽の上の縁の上）へ
        ctx.font = font(env, small, 400);
        var wv = showLabels ? ctx.measureText(pTxt).width : 0;
        var yy0 = gapY + big, side0 = al === 'left' ? tb.x + tb.w + lw * 3 : tb.x - lw * 3;
        // [値も出すか, 基線の高さ, 名前の x]：すき間の行 → 値を省く → 水槽の横 → 水槽の上の縁の上（最後は重なっても置く）
        var tries0 = (showLabels ? [[true, yy0, null]] : []).concat([[false, yy0, x0], [false, tb.top + big * 1.1, side0], [false, tb.top - lw * 2, x0]]);
        var nameX = al === 'left' ? x0 : x0 - wv - (wv ? small * 0.4 : 0);
        for (var q0 = 0; q0 < tries0.length; q0++) {
          var withV = tries0[q0][0], yb = tries0[q0][1];
          var nx = withV ? nameX : tries0[q0][2];
          var rN = rectOf(o.name, nx, yb, { weight: 600, size: big, align: al }), rV = withV ? rectOf(pTxt, al === 'left' ? x0 + wN : x0, yb, { align: al }) : null;
          var last = q0 === tries0.length - 1;
          if (!last && (overlapsAny(rN) || !inFrame(rN) || (rV && (overlapsAny(rV) || !inFrame(rV))))) continue;
          text(o.name, nx, yb, { weight: 600, size: big, align: al });
          if (withV) text(pTxt, al === 'left' ? x0 + wN : x0, yb, { color: th.ink2, align: al });
          break;
        }
        return;
      }
      var x = o.side > 0 ? tb.x + tb.w + lw * 5 : tb.x - lw * 5, align = o.side > 0 ? 'left' : 'right';
      var y0 = bottomRow ? tb.top - big * 0.2 : tb.top + (tb.bottom - tb.top) * 0.05;
      var lines = [{ t: o.name, w: 600, size: big }];
      if (showLabels) {
        lines.push({ t: (det === 0 ? '' : '平均 ') + pTxt, c: th.ink2 });
        if (det > 0 && o.k !== 'VS') lines.push({ t: '負荷 ' + vTxt, c: th.ink2 });
      }
      // 入らなければ「負荷」の行から省き、それでも重なるなら名前だけにして、水槽の横を下へずらして空きを探す
      if (block(lines, x, y0, align, true) == null) {
        if (lines.length > 2) lines.pop();
        if (block(lines, x, y0, align, true) == null) {
          var k3, okN = false;
          for (k3 = 0; k3 < 3 && !okN; k3++) okN = block(lines.slice(0, 1), x, y0 + k3 * big * 1.3, align, true) != null;
          if (!okN) block(lines.slice(0, 1), x, y0, align);
        }
      }
    });
    // 体静脈の水槽の中：負荷血液量と無負荷血液量を、それぞれの部分に直接書く
    var tv = S.tankVS;
    if (tv && showLabels && showTanks) {
      var cxT = tv.x + tv.w / 2, ins = small;
      ctx.font = font(env, ins, 600);
      var uTxt = '無負荷 ' + fmt(eff.vu, 0) + ' mL';
      if (fin(eff.vu) && tv.bottom - tv.yDiv > ins * 1.6 && ctx.measureText(uTxt).width < tv.w - 6) text(uTxt, cxT, (tv.yDiv + tv.bottom) / 2 + ins * 0.35, { align: 'center', size: ins, weight: 600, color: th.ink });
      var sTxt = '負荷 ' + fmt(shown(S, 'vVS', beat.vMean && beat.vMean[5], still), 0) + ' mL';
      if (ctx.measureText(sTxt).width < tv.w - 6) {
        var band = tv.yDiv - tv.yLev, ys;
        if (band > ins * 1.5) ys = (tv.yLev + tv.yDiv) / 2 + ins * 0.35;
        else ys = tv.yLev - lw * 2;
        if (ys - ins > tv.top - ins * 0.2) text(sTxt, cxT, ys, { align: 'center', size: ins, weight: 600, color: th.ink, avoid: true });
      }
    }

    // 胸腔と換気。札（換気の様式・気道内圧・胸腔内圧）は、肺の右か、胸腔の左下の隅の、空いているほうに置く。
    // どちらにも入らなければ、優先の低い行（呼気終末陽圧・気道内圧）から省く。
    var mode = eff.vent === 'ppv' ? '陽圧換気' : (eff.vent === 'spont' ? '自発呼吸' : '換気なし');
    if (eff.vent === 'ppv' && num(eff.disconnect, 0) > 0) mode = '回路が外れている';
    var peep = num(eff.peepCm, 0), peepTxt = '';
    if (eff.vent !== 'none' && peep > 0 && !(num(eff.disconnect, 0) > 0)) peepTxt = '呼気終末陽圧 ' + fmt(peep, 0) + ' cmH₂O';
    var lnMode = { t: mode, w: 600, size: small, c: th.air };
    var lnModePeep = peepTxt ? { t: mode + '・' + peepTxt, w: 600, size: small, c: th.air } : null;
    var lnPeep = peepTxt ? { t: peepTxt, c: th.air } : null;
    // 気道内圧は陽圧換気のときだけ（自発呼吸では計算の値の意味を確認中）
    var lnPaw = showLabels && eff.vent === 'ppv' && fin(nw.paw) ? { t: '気道内圧 ' + fmt(shown(S, 'paw', nw.paw, still), 1) + ' cmH₂O', c: th.ink2 } : null;
    var lnPit = showLabels ? { t: '胸腔内圧 ' + fmt(shown(S, 'pit', nw.pit, still), 1) + ' mmHg', c: th.ink2 } : null;
    var lnThx = { t: '胸腔', w: 600, size: small, c: th.air };
    var full = [lnModePeep || lnMode, lnPaw, lnPit], fullSplit = [lnMode, lnPeep, lnPaw, lnPit];
    var cands = [
      { x: g.lung.cx + g.pw * 1.4, y: g.thorax.y + lw * 1.5, corner: false, a: 'left' },
      { x: g.thorax.x + g.pwBig + lw * 4, y: null, corner: true, a: 'left' },
      { x: g.lung.cx - g.pw * 1.4, y: g.thorax.y + lw * 1.5, corner: false, a: 'right' },
      // 胸腔の下の縁のすぐ下（下の段との間のすき間）に 1 行で
      { x: g.vcX + g.pwBig * 0.9 + lw * 2, y: g.thorax.y + g.thorax.h + lw, corner: false, a: 'left', join: true }
    ];
    function cornerY(ls) { var n = ls.filter(Boolean).length; return g.thorax.y + g.thorax.h - lw * 2 - n * small * 1.28; }
    var tries = [full, fullSplit, [lnMode, lnPaw, lnPit], [lnMode, lnPit], [lnMode]];
    var done = false, ti, ci;
    for (ti = 0; ti < tries.length && !done; ti++) {
      for (ci = 0; ci < cands.length && !done; ci++) {
        var c = cands[ci], ls = c.corner ? [lnThx].concat(tries[ti]) : tries[ti];
        if (c.join) {
          var parts = tries[ti].filter(Boolean);
          if (parts.length > 2) continue;
          ls = [{ t: parts.map(function (l) { return l.t; }).join('・'), w: 600, size: small, c: th.air }];
        }
        var ok2 = block(ls, c.x, c.corner ? cornerY(ls) : c.y, c.a, true) != null;
        // 隅では「胸腔・換気の様式」を 1 行にまとめると 1 行少なくて済む
        if (!ok2 && c.corner && tries[ti][0] === lnMode) {
          ls = [{ t: '胸腔・' + mode, w: 600, size: small, c: th.air }].concat(tries[ti].slice(1));
          ok2 = block(ls, c.x, cornerY(ls), c.a, true) != null;
        }
        if (ok2) {
          done = true;
          if (!c.corner) text('胸腔', g.thorax.x + g.pwBig + lw * 4, g.thorax.y + g.thorax.h - lw * 3.5, { color: th.air, size: small, weight: 600, halo: false, avoid: true });
        }
      }
    }
    if (!done) block([lnThx, lnMode], cands[1].x, cornerY([lnThx, lnMode]), 'left');

    // 大動脈内バルーンの札（下行大動脈の左。拡張期に膨らむことを添える）
    if (balloon) {
      var bx = balloon.x - balloon.hw - lw * 3, byc = (balloon.y0 + balloon.y1) / 2;
      var bl = [{ t: '大動脈内バルーン', w: 600, c: th.ink }, { t: '拡張期に膨らむ', c: th.ink2 }];
      var bh = small * 1.28 * 2;
      if (block(bl, bx, byc - bh / 2, 'right', true) == null &&
        block(bl, bx, balloon.y1 - bh, 'right', true) == null &&
        block(bl, bx, balloon.y1 + lw, 'right', true) == null &&
        block(bl, bx, balloon.y0 - bh - lw, 'right', true) == null &&
        block([bl[0]], bx, byc - small * 0.64, 'right', true) == null) {
        block([{ t: 'バルーン', w: 600, c: th.ink }], bx, byc - small * 0.64, 'right');
      }
    }
    // 弁の異常・調律の札（数値の流量より先に置く）。左房の右に置き、ほかの札に重なるなら下へずらす。
    // 入らなければ、図の右の縁にそろえる → 心膜の下の中央 → 短い言い方、の順に試す。どこにも無ければ元の位置に
    var vl = [];
    if (num(eff.mr, 0) > 0.05 && fin(beat.regMv)) vl.push({ t: '僧帽弁の逆流 ' + fmt(beat.regMv, 0) + ' mL/拍', s: '僧帽弁逆流 ' + fmt(beat.regMv, 0) + ' mL' });
    if (num(eff.tr, 0) > 0.05 && fin(beat.regTv)) vl.push({ t: '三尖弁の逆流 ' + fmt(beat.regTv, 0) + ' mL/拍', s: '三尖弁逆流 ' + fmt(beat.regTv, 0) + ' mL' });
    if (num(eff.ar, 0) > 0.05 && fin(beat.regAo)) vl.push({ t: '大動脈弁の逆流 ' + fmt(beat.regAo, 0) + ' mL/拍', s: '大動脈弁逆流 ' + fmt(beat.regAo, 0) + ' mL' });
    if (num(eff.as, 0) > 0.05) vl.push({ t: '大動脈弁の狭窄', s: '大動脈弁狭窄' });
    if (num(eff.ms, 0) > 0.05) vl.push({ t: '僧帽弁の狭窄', s: '僧帽弁狭窄' });
    if (eff.rhythm === 'af') vl.push({ t: '心房細動（心房の収縮なし）', s: '心房細動', col: th.caution });
    var vy = g.avY + g.d0 * 0.35, vyR = vy, vyC = heart ? heart.peri.y + heart.peri.ry + small * 1.15 : vy;
    vl.forEach(function (v) {
      var o2 = { align: 'left', color: v.col || th.danger, weight: 600 }, k2, hit = null;
      var spots = [];
      [v.t, v.s].forEach(function (tx) {
        for (k2 = 0; k2 < 6; k2++) spots.push({ t: tx, x: g.cx + g.bw * 1.95, y: vy + k2 * small * 1.3, a: 'left', key: 'l' });
        for (k2 = 0; k2 < 6; k2++) spots.push({ t: tx, x: g.x0 + g.W - lw * 2, y: vyR + k2 * small * 1.3, a: 'right', key: 'r' });
        for (k2 = 0; k2 < 5; k2++) spots.push({ t: tx, x: g.cx, y: vyC + k2 * small * 1.3, a: 'center', key: 'c' });
      });
      // 心房の札のすぐ下（左房の下・右房の下。詰んだ図で、ほかに空きが無いとき）
      if (typeof atrZones !== 'undefined' && atrZones) {
        [v.t, v.s].forEach(function (tx) {
          atrZones.slice().reverse().forEach(function (zq) {
            for (k2 = 0; k2 < 2; k2++) {
              var yz = zq.y + zq.h + small * (0.95 + k2 * 1.3);
              spots.push({ t: tx, x: zq.x, y: yz, a: 'left', key: 'z' });
              spots.push({ t: tx, x: zq.x + zq.w, y: yz, a: 'right', key: 'z' });
            }
          });
        });
      }
      for (k2 = 0; k2 < spots.length && !hit; k2++) {
        var sp = spots[k2], rr = rectOf(sp.t, sp.x, sp.y, { align: sp.a, weight: 600 });
        if (!overlapsAny(rr) && inFrame(rr) && !tankHit(rr)) hit = sp;
      }
      // 1 行で入らなければ、名前と量の 2 行（幅が狭い）で、左房の右 → 図の右の縁 の順に試す
      if (!hit && / /.test(v.t) && /[0-9]/.test(v.t)) {
        var cut = v.t.lastIndexOf(' ', v.t.lastIndexOf(' ') - 1), two = [v.t.slice(0, cut), v.t.slice(cut + 1)];
        var spots2 = [];
        for (k2 = 0; k2 < 6; k2++) spots2.push({ x: g.cx + g.bw * 1.95, y: vy + k2 * small * 1.3, a: 'left', key: 'l' });
        for (k2 = 0; k2 < 6; k2++) spots2.push({ x: g.x0 + g.W - lw * 2, y: vyR + k2 * small * 1.3, a: 'right', key: 'r' });
        for (k2 = 0; k2 < spots2.length && !hit; k2++) {
          var s2 = spots2[k2];
          var ra = rectOf(two[0], s2.x, s2.y, { align: s2.a, weight: 600 }), rb = rectOf(two[1], s2.x, s2.y + small * 1.28, { align: s2.a, weight: 600 });
          if ([ra, rb].every(function (q) { return !overlapsAny(q) && inFrame(q) && !tankHit(q); })) {
            o2.align = s2.a;
            text(two[0], s2.x, s2.y, o2); text(two[1], s2.x, s2.y + small * 1.28, o2);
            if (s2.key === 'l') vy = s2.y + small * 2.6; else vyR = s2.y + small * 2.6;
            hit = 'done';
          }
        }
        if (hit === 'done') return;
      }
      // それでも無ければ、札にも目盛りの数字にも掛からない所（水槽の壁や管には掛かってよい。文字には地を敷く）
      for (k2 = 0; k2 < spots.length && !hit; k2++) {
        var sp3 = spots[k2], rr3 = rectOf(sp3.t, sp3.x, sp3.y, { align: sp3.a, weight: 600 });
        if (!overlapsAny(rr3) && inFrame(rr3) && !tankHit(rr3, true)) hit = sp3;
      }
      // 最後：札には掛からない所（水槽や目盛りの上でも、文字には地を敷くので読める。札どうしの重なりよりよい）
      // （水槽と目盛りに掛かる面積がいちばん小さいもの）
      if (!hit) {
        var bestA = Infinity;
        for (k2 = 0; k2 < spots.length; k2++) {
          var sp4 = spots[k2], rr4 = rectOf(sp4.t, sp4.x, sp4.y, { align: sp4.a, weight: 600 });
          if (overlapsAny(rr4) || !inFrame(rr4)) continue;
          var ar4 = 0;
          for (var yy4 = 0; yy4 <= 4; yy4++) for (var xx4 = 0; xx4 <= 10; xx4++) {
            var pt4 = { x: rr4.x + rr4.w * xx4 / 10, y: rr4.y + rr4.h * yy4 / 4, w: 0.01, h: 0.01 };
            if (tankHit(pt4)) ar4++;
          }
          if (ar4 < bestA) { bestA = ar4; hit = sp4; }
        }
      }
      if (!hit) hit = { t: v.s, x: g.cx + g.bw * 1.95, y: vy, a: 'left', key: 'l' };
      o2.align = hit.a;
      text(hit.t, hit.x, hit.y, o2);
      if (hit.key === 'l') vy = hit.y + small * 1.3; else if (hit.key === 'r') vyR = hit.y + small * 1.3; else if (hit.key === 'c') vyC = hit.y + small * 1.3;
    });

    // 流量（L/分。呼吸 1 周期ぶんの平均）：空いている所にだけ。
    // 補助循環・弁の逆流があるときは、何の流量か（心臓を通る／体への）が分かる名前にする
    if (showLabels) {
      var P = g.paths;
      var fl = [];
      var asst = !!(g.ecmoPump || g.lvadPump);
      var regu = (num(eff.ar, 0) > 0.05 || num(eff.mr, 0) > 0.05 || num(eff.tr, 0) > 0.05);
      // 名前の候補（入らなければ次の短い形。どれも入らなければ札を省く）
      var nVr = asst ? ['静脈還流（右房へ）', '静脈還流'] : ['静脈還流'];
      var nAo = asst ? [regu ? '大動脈弁を通る（正味）' : '大動脈弁を通る', '大動脈弁'] : regu ? ['大動脈弁（正味）', '大動脈弁'] : ['大動脈'];
      var nPul = asst ? ['肺血流（心臓を通る）', '肺血流（心臓）', '肺血流'] : ['肺血流'];
      var nSys = asst ? ['体血流（体への流量）', '体への流量', '体血流'] : ['体血流'];
      function nm(list, v) { return list.map(function (n) { return n + ' ' + v + ' L/分'; }); }
      if (det > 0) {
        if (P.vc) fl.push({ t: nm(nVr, lpm(shown(S, 'qvr', qm.vr, still))), x: g.vcX + g.pwBig * 0.9 + lw * 2, y: gapY, a: 'left' });
        if (P.ao) fl.push({ t: nm(nAo, lpm(shown(S, 'qav', qm.av, still))), x: g.aortaX - g.pwBig * 0.9 - lw * 2, y: gapY, a: 'right' });
        fl.push({ t: nm(nPul, lpm(shown(S, 'qpul', qm.pul, still))), x: g.lung.cx - g.pw * 1.4, y: g.thorax.y + lw * 1.5, a: 'right' });
        fl.push({ t: nm(nSys, lpm(shown(S, 'qsys', qm.sys, still))), x: g.organ.x + g.organ.w / 2, y: g.organ.y - lw * 2 - small * 1.1, a: 'center' });
      } else {
        fl.push({ t: nm(nSys, lpm(shown(S, 'qsys', qm.sys, still))), x: g.organ.x + g.organ.w / 2, y: g.organ.y + lw, a: 'center' });
      }
      if (g.ecmoPump) fl.push({ t: ['補助循環 ' + lpm(shown(S, 'qecmo', qm.ecmo, still)) + ' L/分'], x: g.ecmoPump.x + g.ecmoPump.r + lw * 3, y: g.ecmoPump.y - g.pw * 0.6 - small * 1.3, a: 'left' });
      if (g.lvadPump) fl.push({ t: ['左室脱血 ' + lpm(shown(S, 'qlvad', qm.lvad, still)) + ' L/分'], x: g.lvadPump.x, y: g.lvadPump.y + g.lvadPump.r + lw * 2, a: 'center' });
      fl.forEach(function (f) {
        for (var i = 0; i < f.t.length; i++) if (block([{ t: f.t[i], c: th.ink, size: small }], f.x, f.y, f.a, true) != null) return;
      });
    }
    // 臓器の名前
    placed.splice(placed.indexOf(organLab), 1);
    text('全身の臓器', g.organ.x + g.organ.w / 2, g.organ.y + g.organ.h - lw * 2.5, { align: 'center', color: th.ink2, size: small, halo: true, avoid: true });


    ctx.restore();
  }

  /* ---------- 凡例 ---------- */

  function drawLegend(ctx, env, g, C, still, showTanks) {
    var th = env.theme, fs = env.fs, lw = env.lw;
    var sz = Math.max(MIN_FONT, fs * 0.8), y = g.legendY, x = g.x0;
    var maxX = g.x0 + g.W;
    ctx.save();
    ctx.font = font(env, sz, 400);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    var items = [
      { t: '動脈血', draw: function (x) { dot(x, C.art); } },
      { t: '静脈血', draw: function (x) { dot(x, C.ven); } }
    ];
    if (showTanks) {
      items.push({ t: '負荷血液量（壁を押す分）', s: '負荷血液量', draw: function (x) { sw(x, false); } });
      items.push({ t: '無負荷血液量（底の分）', s: '無負荷血液量', draw: function (x) { sw(x, true); } });
      // 大動脈内バルーンが入っているときだけ：体動脈の水槽の斜線の帯
      if (num((env.effective || {}).iabp, 0) > 0) items.push({ t: 'バルーンのぶん', draw: function (x) { swBal(x); } });
    }
    items.push({ t: still ? '矢印：平均の流れの向き' : '粒子の速さ ∝ 流量', draw: null, opt: true });
    // 入りきらなければ短い言い方に
    var total = 0;
    items.forEach(function (it) { total += (it.draw ? sz * 1.3 : 0) + ctx.measureText(it.t).width + sz * 1.2; });
    if (total > g.W) items.forEach(function (it) { if (it.s) it.t = it.s; });
    function dot(x, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x + sz * 0.45, y, Math.max(2.5, sz * 0.3), 0, TAU); ctx.fill(); }
    function sw(x, hatch) {
      var c = C.ven, s = sz * 0.9;
      ctx.fillStyle = rgba(c, hatch ? 0.10 : 0.30); ctx.fillRect(x, y - s / 2, s, s);
      if (hatch) {
        ctx.save(); ctx.beginPath(); ctx.rect(x, y - s / 2, s, s); ctx.clip();
        ctx.strokeStyle = rgba(c, 0.6); ctx.lineWidth = 1;
        ctx.beginPath();
        for (var k = -s; k < s; k += 4) { ctx.moveTo(x + k, y + s / 2); ctx.lineTo(x + k + s, y - s / 2); }
        ctx.stroke(); ctx.restore();
      }
      ctx.strokeStyle = th.ink3; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y - s / 2 + 0.5, s - 1, s - 1);
    }
    function swBal(x) {
      var s = sz * 0.9;
      ctx.save();
      ctx.fillStyle = rgba(th.aux, 0.35); ctx.fillRect(x, y - s / 2, s, s);
      ctx.beginPath(); ctx.rect(x, y - s / 2, s, s); ctx.clip();
      ctx.strokeStyle = rgba(th.aux, 0.9); ctx.lineWidth = 1; ctx.beginPath();
      for (var k = -s; k < s; k += 4) { ctx.moveTo(x + k, y + s / 2); ctx.lineTo(x + k + s, y - s / 2); }
      ctx.stroke(); ctx.restore();
      ctx.strokeStyle = th.aux; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x, y - s / 2 + 0.75); ctx.lineTo(x + s, y - s / 2 + 0.75); ctx.stroke();
    }
    for (var i = 0; i < items.length; i++) {
      var it = items[i], wt = ctx.measureText(it.t).width, need = (it.draw ? sz * 1.3 : 0) + wt;
      if (x + need > maxX) break;
      if (it.draw) { it.draw(x); x += sz * 1.3; }
      ctx.fillStyle = it.draw ? th.ink2 : th.ink3;
      ctx.fillText(it.t, x, y);
      x += wt + sz * 1.2;
    }
    ctx.restore();
  }

  /* ---------- ポインターの札 ---------- */

  // 平らな座標の列 [x0, y0, x1, y1, …] の多角形の中か
  function inPoly(p, x, y) {
    var inside = false, n = p.length / 2, i, j;
    for (i = 0, j = n - 1; i < n; j = i++) {
      var xi = p[2 * i], yi = p[2 * i + 1], xj = p[2 * j], yj = p[2 * j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function hitTest(h, x, y) {
    if (h.kind === 'rect') return x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h;
    if (h.kind === 'circle') return Math.hypot(x - h.x, y - h.y) <= h.r;
    if (h.kind === 'ellipse') { var dx = (x - h.x) / h.rx, dy = (y - h.y) / h.ry; return dx * dx + dy * dy <= 1; }
    if (h.kind === 'poly') {
      var p = h.pts, inside = false, n = p.length / 2, i, j;
      for (i = 0, j = n - 1; i < n; j = i++) {
        var xi = p[2 * i], yi = p[2 * i + 1], xj = p[2 * j], yj = p[2 * j + 1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    }
    return false;
  }
  function pick(env, g, hits, pos) {
    var best = null, i;
    for (i = 0; i < hits.length; i++) if (hitTest(hits[i], pos.x, pos.y) && (!best || hits[i].z >= best.z)) best = hits[i];
    if (best && best.z >= 5) return best;
    // 管の上なら、その管の流量
    var P = g.paths, k, d, near = null, nd = Math.max(8, g.pw * 1.6);
    for (k in P) { d = distToTrack(P[k].tr, pos.x, pos.y); if (d < nd) { nd = d; near = k; } }
    if (near) {
      var p = P[near], qm = flowMean(env), Qn = env.now && env.now.Q;
      return { info: function () {
        return { title: p.name, lines: [['流量（平均）', fmt(num(qm && qm[p.q], NaN) * LPM, 2) + ' L/分'], ['流量（いま）', fmt(num(Qn && Qn[p.q], NaN), 0) + ' mL/秒']] };
      } };
    }
    return best;
  }
  function drawTip(ctx, env, g, hits, pos) {
    var h = pick(env, g, hits, pos);
    if (!h) return;
    var inf = h.info(), th = env.theme, fs = env.fs, lw = env.lw;
    var sz = Math.max(MIN_FONT, fs * 0.85), pad = sz * 0.6, lh = sz * 1.35;
    ctx.save();
    ctx.font = font(env, sz, 600);
    var wMax = ctx.measureText(inf.title).width, i;
    ctx.font = font(env, sz, 400);
    var rows = inf.lines.map(function (l) { return l[0] + '　' + l[1]; });
    for (i = 0; i < rows.length; i++) wMax = Math.max(wMax, ctx.measureText(rows[i]).width);
    var noteLines = [];
    if (inf.note) {
      var limit = Math.max(wMax, Math.min(env.w * 0.6, sz * 20));
      ctx.font = font(env, Math.max(MIN_FONT, sz * 0.9), 400);
      var cur = '';
      for (i = 0; i < inf.note.length; i++) {
        var ch = inf.note.charAt(i);
        // 行の頭に句読点や閉じかっこが来ないようにする
        if (ctx.measureText(cur + ch).width > limit && '、。）」』・'.indexOf(ch) < 0) { noteLines.push(cur); cur = ''; }
        cur += ch;
      }
      if (cur) noteLines.push(cur);
      for (i = 0; i < noteLines.length; i++) wMax = Math.max(wMax, ctx.measureText(noteLines[i]).width);
    }
    var bw = wMax + pad * 2, bh = pad * 2 + lh * (1 + rows.length) + noteLines.length * sz * 1.25 + (noteLines.length ? sz * 0.3 : 0);
    var x = pos.x + 14, y = pos.y + 14;
    if (x + bw > env.w - 4) x = pos.x - 14 - bw;
    if (y + bh > env.h - 4) y = pos.y - 14 - bh;
    x = clamp(x, 4, Math.max(4, env.w - bw - 4)); y = clamp(y, 4, Math.max(4, env.h - bh - 4));
    roundRect(ctx, x, y, bw, bh, 6);
    ctx.fillStyle = rgba(th.paper, 0.96); ctx.fill();
    ctx.strokeStyle = th.line; ctx.lineWidth = 1; ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = th.ink; ctx.font = font(env, sz, 600);
    ctx.fillText(inf.title, x + pad, y + pad + sz);
    ctx.font = font(env, sz, 400); ctx.fillStyle = th.ink2;
    for (i = 0; i < rows.length; i++) ctx.fillText(rows[i], x + pad, y + pad + sz + lh * (i + 1));
    ctx.font = font(env, Math.max(MIN_FONT, sz * 0.9), 400); ctx.fillStyle = th.ink3;
    var ny = y + pad + sz + lh * rows.length + sz * 0.3;
    for (i = 0; i < noteLines.length; i++) ctx.fillText(noteLines[i], x + pad, ny + sz * 1.25 * (i + 1));
    ctx.restore();
  }

  /* ---------- 説明（読み上げ用） ---------- */

  function describe(env) {
    var b = env.beat, eff = env.effective || {};
    if (!b) return '値を待っています。';
    var s = '心拍出量 ' + fmt(b.co, 1) + ' L/分、平均動脈圧 ' + fmt(b.map, 0) + ' mmHg、中心静脈圧 ' + fmt(b.cvp, 1) + ' mmHg。';
    if (b.vMean && fin(eff.vu)) s += '体静脈の負荷血液量 ' + fmt(b.vMean[5], 0) + ' mL、無負荷血液量 ' + fmt(eff.vu, 0) + ' mL。';
    return s;
  }

  App.registerView({
    id: 'schematic',
    name: '循環の模式図',
    group: '全体',
    kind: 'canvas',
    controls: [
      { id: 'labels', type: 'toggle', label: '数値の札', value: true },
      { id: 'tanks', type: 'toggle', label: '血液のたまり方', value: true }
    ],
    pointer: { hover: true },
    describe: describe,
    reading: {
      simple: '血液がどこにどれだけあり、どちらへ流れているかを表した図です。左が右心、右が左心、上が肺、下が全身です。'
        + '4 つの水槽は血管にたまった血液で、水位が圧です。体静脈の底の網掛けは、血管の壁を押し広げない「無負荷血液量」で、圧を生みません。'
        + '粒子の速さは流量に比例します。',
      precise: '水槽の水位は 負荷血液量 ÷ コンプライアンス（壁の内外の圧差）で、幅はコンプライアンスの大きさを表します（幅の縮尺は圧縮）。'
        + 'モデルは無負荷血液量を体静脈にまとめて持つので、網掛けは体静脈にだけ描いています。心腔の面積は容量に比例し、壁の太さは活性化を表します。'
        + '流量の札は数値の帯と同じ呼吸 1 周期ぶんの平均（無呼吸では 1 拍の平均）、圧・容量の札は 1 拍の平均（心室は拡張末期容量）です。'
        + '落ち着いた状態では、静脈還流・肺血流・体血流・大動脈の 4 つの流量は同じになります。補助循環があるときは、心臓を通る流量と体への流量を名前で分けています。'
        + '大動脈内バルーンが入っているときは、体動脈の水槽にバルーンの体積のぶんを斜線の帯で重ねます（拡張期に膨らみます）。'
    },
    draw: draw,
    // 試験のために内部の状態を読めるようにしておく（読むだけ。画面からは使わない）
    debug: function (holder) { return holder && holder.schematic; }
  });
})();
