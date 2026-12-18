/* plot-kit：2 次元の図の共通部品
 *
 * 図のモジュール（js/views/*.js）は、この部品だけで統一感のある図を描けるようにする。
 * 枠と軸、方眼紙のような目盛り、凡例、線・塗り・点、重ならない注記、ホバーの読み取り、
 * 高精細（devicePixelRatio）、テーマの色の受け取り、書き出し用の描き直しを受け持つ。
 *
 * 座標は「データの値」で渡す。画面の座標への変換は plot が持つ。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PlotKit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FONT_UI = '"IBM Plex Sans JP", "Hiragino Sans", "Yu Gothic UI", "Meiryo", sans-serif';
  var FONT_NUM = '"B612 Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';

  /* 図の中の文字の大きさの下限（px）。プロジェクターで読めるように、どの文字もこれより小さく描かない。
   * 入りきらない注記は、小さくするのではなく省く（図ごとに優先順位を決める）。 */
  var MIN_FONT = 11;
  function fz(v) { return Math.max(MIN_FONT, v); }

  /* ---------- 色 ---------- */

  // CSS のトークンから図の色を読み取る。テーマが変わったら呼び直す。
  var TOKENS = {
    paper: '--paper', ink: '--ink', ink2: '--ink-2', ink3: '--ink-3',
    grid: '--line-soft', axis: '--line-strong', line: '--line',
    accent: '--accent', good: '--good', caution: '--caution', danger: '--danger',
    lv: '--s-lv', lv2: '--s-lv-2', la: '--s-la', rv: '--s-rv', rv2: '--s-rv-2', ra: '--s-ra',
    vr: '--s-vr', co: '--s-co', eq: '--s-eq', aux: '--s-aux', air: '--s-air',
    snapA: '--s-a', snapB: '--s-b', snapC: '--s-c'
  };

  function readTheme(el) {
    var cs = getComputedStyle(el || document.documentElement), c = {}, k;
    for (k in TOKENS) c[k] = (cs.getPropertyValue(TOKENS[k]) || '').trim() || '#000';
    c.snaps = [c.snapA, c.snapB, c.snapC];
    return c;
  }

  // 書き出し用：白地・濃い文字に固定した色（プロジェクターと印刷のため）
  function paperTheme() {
    return {
      paper: '#FFFFFF', ink: '#101922', ink2: '#3C4A58', ink3: '#5C6B7A',
      grid: '#DFE5EC', axis: '#7A8794', line: '#C5CFDA',
      accent: '#005F96', good: '#00795C', caution: '#8A5A00', danger: '#A8470B',
      lv: '#D55E00', lv2: '#A8360A', la: '#C98500', rv: '#0072B2', rv2: '#004E7A', ra: '#3C97CE',
      vr: '#009E73', co: '#D55E00', eq: '#101922', aux: '#5C6B7A', air: '#6A5A88',
      snapA: '#CC79A7', snapB: '#5E8C31', snapC: '#2F3B47',
      snaps: ['#CC79A7', '#5E8C31', '#2F3B47']
    };
  }

  // 記録 A・B・C の線種（色だけに頼らない）：A 破線、B 一点鎖線、C 点線
  var SNAP_DASH = [[7, 4], [11, 3, 2, 3], [2, 3]];

  /* ---------- 軸の上限の自動調整 ----------
   * 広げるのはすぐ。縮めるのは、必要な値が今の上限の 75% 未満の状態が 1.5 秒続いてから（毎コマ跳ねないように）。
   * state は図ごと・パネルごとの入れ物（env.pointer）を渡す。 */
  function autoMax(state, key, need, step, floor) {
    var target = Math.max(floor || step, Math.ceil(need / step) * step);
    var cur = state[key], t = (typeof performance !== 'undefined' ? performance : Date).now();
    if (!(cur > 0) || target > cur) { state[key] = target; state[key + '_low'] = 0; return target; }
    if (target < cur * 0.75) {
      if (!state[key + '_low']) state[key + '_low'] = t;
      else if (t - state[key + '_low'] > 1500) { state[key] = target; state[key + '_low'] = 0; }
    } else state[key + '_low'] = 0;
    return state[key];
  }

  /* 軸の範囲を滑らかに動かす（autoMax などで決めた目標へ、約 0.35 秒で寄せる）。
   * 広げるとき・縮めるときに目盛りが跳ばないようにする。書き出し（now を渡さない・instant）では目標をそのまま返す。
   * state は図ごと・パネルごとの入れ物（env.pointer）。 */
  function easeTo(state, key, target, instant) {
    if (!isFinite(target)) return state[key + '_e'] != null ? state[key + '_e'] : target;
    var t = (typeof performance !== 'undefined' ? performance : Date).now();
    var cur = state[key + '_e'], last = state[key + '_et'];
    state[key + '_et'] = t;
    if (instant || cur == null || !isFinite(cur) || last == null) { state[key + '_e'] = target; return target; }
    var dt = Math.min(0.2, Math.max(0, (t - last) / 1000));
    var k = 1 - Math.exp(-dt / 0.12);
    cur += (target - cur) * k;
    if (Math.abs(target - cur) < Math.abs(target) * 0.002 + 1e-6) cur = target;
    state[key + '_e'] = cur;
    return cur;
  }

  /* ---------- 数字の書体 ----------
   * B612 Mono は小数点の後ろが空いて「5. 31」に見えるので、小数点を含む数（と文字列）は本文の書体にする。
   * 整数だけなら B612 Mono（桁がそろう）。軸の目盛りも同じ決まり。 */
  function numFont(text) {
    return String(text).indexOf('.') >= 0 ? FONT_UI : FONT_NUM;
  }

  /* ---------- Canvas の下ごしらえ ---------- */

  // 要素の大きさに合わせて canvas の画素数をそろえる。戻り値は描画の準備ができた文脈。
  function fit(canvas, maxDpr) {
    var dpr = Math.min(window.devicePixelRatio || 1, maxDpr || 2);
    var w = Math.max(1, Math.round(canvas.clientWidth));
    var h = Math.max(1, Math.round(canvas.clientHeight));
    var pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h, dpr: dpr };
  }

  /* ---------- 目盛りの刻み ---------- */

  function niceStep(range, count) {
    if (!(range > 0)) return 1;
    var raw = range / Math.max(1, count);
    var p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var n = raw / p;
    return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
  }

  function fmtNum(v, step) {
    var d = step < 0.1 ? 2 : step < 1 ? 1 : 0;
    var s = Math.abs(v) < step / 1000 ? 0 : v;
    return s.toFixed(d);
  }

  // 幅に入らない文字列を省略記号で切る
  function fitText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    var t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  }

  /* ---------- 縦に並べた図の左の余白 ----------
   * 目盛りの数字の幅の最大＋軸の名前の列から、左の余白（x0）を求める。
   * axes: [{ min, max, step?, fmt?, label?, h（段の高さ px の見積もり） }]。全部の段に同じ値を padLeft で渡すと、横の位置がそろう。 */
  function leftMargin(ctx, fs, axes) {
    var tf = fz(fs * 0.88), need = 0, anyLabel = false;
    ctx.save();
    (axes || []).forEach(function (a) {
      if (!a) return;
      if (a.label || a.short) anyLabel = true;
      var lo = a.min, hi = a.max;
      if (!(hi > lo)) hi = lo + 1;
      var st = a.step || niceStep(hi - lo, Math.max(2, Math.floor((a.h || 100) / (fs * 3.0))));
      var f = a.fmt || function (v) { return fmtNum(v, st); };
      for (var v = Math.ceil(lo / st - 1e-9) * st; v <= hi + 1e-9; v += st) {
        var t = String(f(v));
        ctx.font = tf + 'px ' + (t.indexOf('.') >= 0 ? FONT_UI : FONT_NUM);
        need = Math.max(need, ctx.measureText(t).width);
      }
    });
    ctx.restore();
    // 軸の名前は x = fs から幅 fz(fs*0.95) の列に縦書きで置かれる（plot の描き方）。目盛りの数字はその右に fs*0.35 空けて置く
    var lab = anyLabel ? fs * 0.95 + fz(fs * 0.95) : 0;
    return Math.max(fs * 2.4, need + fs * 0.45 + fs * 0.35) + lab;
  }

  /* ---------- 図の本体 ---------- */

  /* plot(ctx, spec) で図を 1 枚作る。
   * spec:
   *   w, h        描く大きさ（CSS 画素）
   *   theme       readTheme() か paperTheme() の色
   *   fs          基準の文字の大きさ（px）。既定は幅から決める
   *   lw          基準の線の太さ（px）
   *   x, y        { min, max, label, step?, fmt?, zero?, grid? }
   *   legend      [{ text, color, dash?, lw?, marker?('dot'|'square'|'none'), fill? }]
 *   legendPos   'auto'（既定。背が低く横に広いときは右の列）| 'top' | 'side'
   *   title       図の中に出す小さな見出し（省略可。'\n' で複数行）
   *   padRight    右側に余分に空ける幅（省略可）
   *   padLeft     左の余白（図の枠の左端 x0）を固定する（省略可）。縦に並べた複数の図の時間軸をそろえるときに使う。
   *               leftMargin() で全部の段の目盛りの幅を測って、同じ値を渡す。
   *   x.short, y.short  狭くて軸の名前を落とすときに、代わりに出す短い名前（単位だけなど。省略可）
   */
  function plot(ctx, spec) {
    var th = spec.theme, W = spec.w, H = spec.h;
    var fs = spec.fs || Math.max(10.5, Math.min(14, W / 34));
    var lw = spec.lw || Math.max(1.4, fs / 7.5);
    var xa = spec.x || {}, ya = spec.y || {};

    ctx.save();
    ctx.fillStyle = th.paper;
    ctx.fillRect(0, 0, W, H);

    // 凡例は図の外に置く。ふつうは上の帯に折り返して並べる。
    // 背が低く横に広い図（講義のプロジェクターで 4 枚並べたときなど）では、右の列に縦に並べて、図の高さを守る。
    var legend = (spec.legend || []).filter(function (it) { return it && it.text; });
    var lf = fz(fs * 0.92), rowH = Math.max(fs * 1.5, lf * 1.4), keyW = fs * 2.0, gapW = fs * 1.5;
    ctx.font = lf + 'px ' + FONT_UI;
    var mL = spec.padLeft != null ? spec.padLeft : fs * 3.6 + (ya.label ? fs * 1.2 : 0);
    var mR = fs * 1.2 + (spec.padRight || 0);
    var mB = fs * (xa.label ? 3.0 : 1.8);
    var avail = Math.max(40, W - mL - mR);
    var rows = [[]], x = 0, i, side = null;
    for (i = 0; i < legend.length; i++) {
      var it = legend[i];
      it._w = keyW + fs * 0.5 + ctx.measureText(it.text).width + gapW;
      if (x + it._w > avail && rows[rows.length - 1].length) { rows.push([]); x = 0; }
      it._x = x; rows[rows.length - 1].push(it); x += it._w;
    }
    var legH = legend.length ? rows.length * rowH + fs * 0.3 : 0;
    // 題は改行（\n）で複数行にできる（1 行のときは従来どおり）
    var tLines = spec.title ? String(spec.title).split('\n') : [], tExtra = Math.max(0, tLines.length - 1) * fz(fs) * 1.3;
    var topH = fs * (spec.title ? 2.0 : 0.9) + tExtra;
    if (legend.length > 1 && spec.legendPos !== 'top' && W > 300
        && (spec.legendPos === 'side' || legH > (H - topH - mB) * 0.3)) {
      // 右の列：文字を少し小さくし、入りきらない長さは省略記号で切る
      var sf = fz(fs * 0.84), sRow = sf * 1.45, sKey = fs * 1.6;
      ctx.font = sf + 'px ' + FONT_UI;
      var maxT = 0;
      for (i = 0; i < legend.length; i++) maxT = Math.max(maxT, ctx.measureText(legend[i].text).width);
      var colW = Math.min(sKey + sf * 0.5 + maxT + sf * 0.6, W * 0.34);
      var maxRows = Math.max(1, Math.floor((H - topH - mB) / sRow));
      side = { f: sf, row: sRow, key: sKey, w: colW, items: legend.slice(0, maxRows) };
      if (legend.length > maxRows) side.items[maxRows - 1] = { text: '…ほか ' + (legend.length - maxRows + 1), color: th.ink3, marker: 'none' };
      mR += colW + fs * 0.6;
      legH = 0; rows = [[]];
    }
    var mT = topH + legH;

    var x0 = mL, x1 = W - mR, y1 = mT, y0 = H - mB;
    // それでも狭いときは、凡例 → 軸の名前の順に落として、図そのものは描けるようにする
    if (y0 - y1 < 56 && (legend.length || spec.title)) {
      ctx.restore();
      var s1 = {}; for (var kk in spec) s1[kk] = spec[kk];
      s1.legend = []; s1.title = null;
      var r1 = plot(ctx, s1);
      if (r1) r1.legendDropped = legend.length > 0;
      return r1;
    }
    if ((y0 - y1 < 40 || x1 - x0 < 90) && (xa.label || ya.label) && !spec.noShrink) {
      ctx.restore();
      var s2 = {}; for (var kk2 in spec) s2[kk2] = spec[kk2];
      s2.legend = []; s2.title = null;
      s2.legendDropped = legend.length > 0;
      // 軸の名前は落とす。短い名前（単位だけなど）があれば、それを出す
      s2.x = { min: xa.min, max: xa.max, step: xa.step, fmt: xa.fmt, grid: xa.grid, zero: xa.zero, label: xa.short || null };
      s2.y = { min: ya.min, max: ya.max, step: ya.step, fmt: ya.fmt, grid: ya.grid, zero: ya.zero, label: ya.short || null };
      s2.noShrink = true;
      return plot(ctx, s2);
    }
    if (x1 - x0 < 20 || y0 - y1 < 20) { ctx.restore(); return null; }

    var xmin = xa.min, xmax = xa.max, ymin = ya.min, ymax = ya.max;
    if (!(xmax > xmin)) xmax = xmin + 1;
    if (!(ymax > ymin)) ymax = ymin + 1;
    function X(v) { return x0 + (v - xmin) / (xmax - xmin) * (x1 - x0); }
    function Y(v) { return y0 - (v - ymin) / (ymax - ymin) * (y0 - y1); }
    function invX(px) { return xmin + (px - x0) / (x1 - x0) * (xmax - xmin); }
    function invY(py) { return ymin + (y0 - py) / (y0 - y1) * (ymax - ymin); }

    // 題名
    if (spec.title) {
      ctx.font = '600 ' + fz(fs * 1.0) + 'px ' + FONT_UI;
      ctx.fillStyle = th.ink2;
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      for (var tl = 0; tl < tLines.length; tl++) ctx.fillText(tLines[tl], x0, fs * 0.3 + tl * fz(fs) * 1.3);
    }

    // 凡例
    ctx.font = lf + 'px ' + FONT_UI;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (var r = 0; r < rows.length; r++) {
      for (i = 0; i < rows[r].length; i++) {
        var L = rows[r][i];
        var lx = x0 + L._x, ly = fs * (spec.title ? 1.9 : 0.5) + tExtra + (r + 0.55) * rowH;
        ctx.strokeStyle = L.color; ctx.fillStyle = L.color;
        ctx.lineWidth = L.lw || lw;
        ctx.setLineDash(L.dash || []);
        if (L.marker === 'dot') {
          ctx.beginPath(); ctx.arc(lx + keyW / 2, ly, fs * 0.36, 0, 6.2832); ctx.fill();
        } else if (L.marker === 'square' || L.fill) {
          ctx.globalAlpha = L.fill ? 0.3 : 1;
          ctx.fillRect(lx, ly - fs * 0.34, keyW, fs * 0.68);
          ctx.globalAlpha = 1;
          if (L.fill) { ctx.strokeRect(lx, ly - fs * 0.34, keyW, fs * 0.68); }
        } else if (L.marker !== 'none') {
          ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + keyW, ly); ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.fillStyle = L.textColor || th.ink2;
        ctx.fillText(L.text, lx + keyW + fs * 0.5, ly);
      }
    }

    // 右の列の凡例
    if (side) {
      ctx.font = side.f + 'px ' + FONT_UI;
      var sx = x1 + fs * 0.9;
      for (i = 0; i < side.items.length; i++) {
        var S = side.items[i], sy = y1 + (i + 0.5) * side.row;
        ctx.strokeStyle = S.color; ctx.fillStyle = S.color;
        ctx.lineWidth = S.lw || lw;
        ctx.setLineDash(S.dash || []);
        if (S.marker === 'dot') { ctx.beginPath(); ctx.arc(sx + side.key / 2, sy, side.f * 0.36, 0, 6.2832); ctx.fill(); }
        else if (S.marker === 'square' || S.fill) {
          ctx.globalAlpha = S.fill ? 0.3 : 1;
          ctx.fillRect(sx, sy - side.f * 0.32, side.key, side.f * 0.64);
          ctx.globalAlpha = 1;
          if (S.fill) ctx.strokeRect(sx, sy - side.f * 0.32, side.key, side.f * 0.64);
        } else if (S.marker !== 'none') { ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + side.key, sy); ctx.stroke(); }
        ctx.setLineDash([]);
        ctx.fillStyle = S.textColor || th.ink2;
        ctx.fillText(fitText(ctx, S.text, side.w - side.key - side.f * 0.5), sx + (S.marker === 'none' ? 0 : side.key + side.f * 0.5), sy);
      }
    }

    // 方眼紙のような目盛り線
    var xs = xa.step || niceStep(xmax - xmin, Math.max(2, Math.floor((x1 - x0) / (fs * 5.2))));
    var ys = ya.step || niceStep(ymax - ymin, Math.max(2, Math.floor((y0 - y1) / (fs * 3.0))));
    var fmtX = xa.fmt || function (v) { return fmtNum(v, xs); };
    var fmtY = ya.fmt || function (v) { return fmtNum(v, ys); };
    var v;
    ctx.lineWidth = 1;
    ctx.fillStyle = th.ink3;
    // 目盛りの数字は B612 Mono。ただし小数点を含む軸は本文の書体にする（B612 Mono は小数点の後ろが空いて「5. 0」に見える）
    function tickFont(fmt, lo, step) {
      var probe = String(fmt(Math.ceil(lo / step - 1e-9) * step + step));
      return fz(fs * 0.88) + 'px ' + (probe.indexOf('.') >= 0 ? FONT_UI : FONT_NUM);
    }
    if (xa.grid !== false) {
      ctx.font = tickFont(fmtX, xmin, xs);
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (v = Math.ceil(xmin / xs - 1e-9) * xs; v <= xmax + 1e-9; v += xs) {
        ctx.strokeStyle = (Math.abs(v) < xs * 1e-6 && xa.zero !== false) ? th.axis : th.grid;
        ctx.beginPath(); ctx.moveTo(X(v), y0); ctx.lineTo(X(v), y1); ctx.stroke();
        ctx.fillText(fmtX(v), X(v), y0 + fs * 0.35);
      }
    }
    if (ya.grid !== false) {
      ctx.font = tickFont(fmtY, ymin, ys);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (v = Math.ceil(ymin / ys - 1e-9) * ys; v <= ymax + 1e-9; v += ys) {
        ctx.strokeStyle = (Math.abs(v) < ys * 1e-6 && ya.zero !== false) ? th.axis : th.grid;
        ctx.beginPath(); ctx.moveTo(x0, Y(v)); ctx.lineTo(x1, Y(v)); ctx.stroke();
        ctx.fillText(fmtY(v), x0 - fs * 0.45, Y(v));
      }
    }

    // 軸（左と下だけ）
    ctx.strokeStyle = th.axis; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x0, y1); ctx.lineTo(x0, y0); ctx.lineTo(x1, y0); ctx.stroke();

    // 軸の名前
    ctx.fillStyle = th.ink2;
    ctx.font = fz(fs * 0.95) + 'px ' + FONT_UI;
    if (xa.label) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(xa.label, (x0 + x1) / 2, H - fs * 0.15);
    }
    if (ya.label) {
      ctx.save();
      ctx.translate(fs * 1.0, (y0 + y1) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(ya.label, 0, 0);
      ctx.restore();
    }

    /* ----- 描く道具 ----- */

    var placed = [];     // 置いた注記の四角（重なりを避けるため）
    var p = {
      ctx: ctx, th: th, fs: fs, lw: lw,
      legendSide: !!side, legendDropped: !!spec.legendDropped,
      x0: x0, x1: x1, y0: y0, y1: y1,
      xmin: xmin, xmax: xmax, ymin: ymin, ymax: ymax,
      X: X, Y: Y, invX: invX, invY: invY,
      FONT_UI: FONT_UI, FONT_NUM: FONT_NUM
    };

    // 図の内側だけに描く
    p.clip = function () {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y1, x1 - x0, y0 - y1);
      ctx.clip();
      return p;
    };
    p.unclip = function () { ctx.restore(); return p; };

    function toPath(pts) {
      ctx.beginPath();
      var started = false, n = pts.length, j, px, py;
      for (j = 0; j < n; j++) {
        if (pts[j] == null) { started = false; continue; }
        px = X(pts[j][0]); py = Y(pts[j][1]);
        if (!isFinite(px) || !isFinite(py)) { started = false; continue; }
        if (started) ctx.lineTo(px, py); else { ctx.moveTo(px, py); started = true; }
      }
    }

    // 線を引く。pts は [[x, y], ...]。null を挟むと線を切る。
    p.line = function (pts, o) {
      if (!pts || pts.length < 2) return p;
      o = o || {};
      ctx.save();
      ctx.strokeStyle = o.color || th.ink;
      ctx.lineWidth = o.lw != null ? o.lw : lw;
      ctx.lineJoin = 'round'; ctx.lineCap = o.cap || 'round';
      if (o.alpha != null) ctx.globalAlpha = o.alpha;
      ctx.setLineDash(o.dash || []);
      toPath(pts);
      if (o.close) ctx.closePath();
      ctx.stroke();
      ctx.restore();
      return p;
    };

    // 塗る（面積や帯）
    p.area = function (pts, o) {
      if (!pts || pts.length < 2) return p;
      o = o || {};
      ctx.save();
      ctx.globalAlpha = o.alpha != null ? o.alpha : 0.16;
      ctx.fillStyle = o.color || th.aux;
      toPath(pts);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return p;
    };

    // 点
    p.dot = function (xv, yv, o) {
      o = o || {};
      var px = X(xv), py = Y(yv), rr = o.r != null ? o.r : lw * 2.1;
      ctx.save();
      ctx.fillStyle = o.color || th.ink;
      ctx.strokeStyle = o.ring || th.paper;
      ctx.lineWidth = o.ringW != null ? o.ringW : lw * 0.9;
      ctx.beginPath();
      if (o.shape === 'square') ctx.rect(px - rr, py - rr, rr * 2, rr * 2);
      else if (o.shape === 'diamond') {
        ctx.moveTo(px, py - rr * 1.25); ctx.lineTo(px + rr * 1.25, py);
        ctx.lineTo(px, py + rr * 1.25); ctx.lineTo(px - rr * 1.25, py); ctx.closePath();
      } else if (o.shape === 'triangle') {
        // 上向きの三角（重心が点の位置）
        ctx.moveTo(px, py - rr * 1.35); ctx.lineTo(px + rr * 1.2, py + rr * 0.7); ctx.lineTo(px - rr * 1.2, py + rr * 0.7); ctx.closePath();
      } else ctx.arc(px, py, rr, 0, 6.2832);
      if (o.ring !== false) ctx.stroke();
      ctx.fill();
      ctx.restore();
      return p;
    };

    // 縦線・横線（しきい値や基準）
    p.rule = function (axis, value, o) {
      o = o || {};
      ctx.save();
      ctx.strokeStyle = o.color || th.aux;
      ctx.lineWidth = o.lw != null ? o.lw : 1;
      ctx.setLineDash(o.dash || [4, 4]);
      ctx.beginPath();
      if (axis === 'x') { ctx.moveTo(X(value), y0); ctx.lineTo(X(value), y1); }
      else { ctx.moveTo(x0, Y(value)); ctx.lineTo(x1, Y(value)); }
      ctx.stroke();
      ctx.restore();
      return p;
    };

    // 帯（時相や範囲を薄く塗る）
    p.band = function (axis, a, b, o) {
      o = o || {};
      ctx.save();
      ctx.globalAlpha = o.alpha != null ? o.alpha : 0.10;
      ctx.fillStyle = o.color || th.aux;
      if (axis === 'x') ctx.fillRect(X(a), y1, X(b) - X(a), y0 - y1);
      else ctx.fillRect(x0, Y(b), x1 - x0, Y(a) - Y(b));
      ctx.restore();
      return p;
    };

    // 注記。すでに置いた注記と重ならない位置を探して置く。
    // o.anchor: 'auto'（既定）| 'left' | 'right' | 'above' | 'below'
    // o.prefer: { dx, dy, leader }（前に置いた場所。p.lastNote の dx・dy）を最初に試す（置き場を拍ごとに動かさないため）
    // o.leaders: [{ ux, uy, d }]（点から外へ向かう単位の向きと離す距離 px）。向きの 4 つに置けないとき、引き出し線つきで試す
    // o.reject(rect, leader)：呼び出し側が置けない四角を決める（真なら 40、数なら その重さを足す）
    p.note = function (xv, yv, text, o) {
      o = o || {};
      var px = X(xv), py = Y(yv);
      var size = fz(o.size || fs * 0.92);
      p.lastNote = null;
      ctx.save();
      ctx.font = (o.weight ? o.weight + ' ' : '') + size + 'px ' + (o.mono ? numFont(text) : FONT_UI);
      var tw = ctx.measureText(text).width, thh = size * 1.25;
      var pad = size * 0.3, off = o.offset != null ? o.offset : size * 0.7;
      var cands = [];
      function push(ax, ay, al, ab) { cands.push({ x: ax, y: ay, align: al, base: ab }); }
      // anchor は 1 つの向きか、試す順の配列（例：['right', 'left']）
      var order = Array.isArray(o.anchor) && o.anchor.length ? o.anchor
        : o.anchor && o.anchor !== 'auto' ? [o.anchor] : ['right', 'above', 'left', 'below'];
      for (var k = 0; k < Math.min(4, order.length); k++) {
        var a = order[k];
        if (a === 'right') push(px + off, py, 'left', 'middle');
        else if (a === 'left') push(px - off, py, 'right', 'middle');
        else if (a === 'above') push(px, py - off, 'center', 'bottom');
        else push(px, py + off, 'center', 'top');
        if (order.length === 1) break;
      }
      // 四角の左上で決まる候補に直す。o.prefer（前に置いた場所。点からのずれ {dx, dy}）を先頭に、
      // o.leaders（点から外へ向かう向き {ux, uy, d}。引き出し線つき）を最後に足す
      var bw = tw + pad * 2, bh = thh + pad * 1.2, rc0 = [];
      if (o.prefer && isFinite(o.prefer.dx) && isFinite(o.prefer.dy)) rc0.push({ x: px + o.prefer.dx, y: py + o.prefer.dy, leader: !!o.prefer.leader });
      for (var c0 = 0; c0 < cands.length; c0++) {
        var cd0 = cands[c0];
        var lx0 = cd0.align === 'left' ? cd0.x : cd0.align === 'right' ? cd0.x - tw : cd0.x - tw / 2;
        var ty0 = cd0.base === 'middle' ? cd0.y - thh / 2 : cd0.base === 'bottom' ? cd0.y - thh : cd0.y;
        rc0.push({ x: lx0 - pad, y: ty0 - pad * 0.6, leader: false });
      }
      (o.leaders || []).forEach(function (u) {
        var ext = u.d + Math.abs(u.ux) * bw / 2 + Math.abs(u.uy) * bh / 2;
        rc0.push({ x: px + u.ux * ext - bw / 2, y: py + u.uy * ext - bh / 2, leader: true });
      });
      var best = null, bestPen = Infinity;
      for (var c = 0; c < rc0.length; c++) {
        var rect = { x: rc0[c].x, y: rc0[c].y, w: bw, h: bh, leader: rc0[c].leader };
        var pen = 0, m;
        // 図の外にはみ出す分
        if (rect.x < x0) pen += (x0 - rect.x) * 3;
        if (rect.x + rect.w > x1) pen += (rect.x + rect.w - x1) * 3;
        if (rect.y < y1) pen += (y1 - rect.y) * 3;
        if (rect.y + rect.h > y0) pen += (rect.y + rect.h - y0) * 3;
        // ほかの注記との重なり（枠内に押し込んだあとの位置で数える）
        var cx0 = Math.max(x0, Math.min(rect.x, x1 - rect.w)), cy0 = Math.max(y1, Math.min(rect.y, y0 - rect.h));
        for (m = 0; m < placed.length; m++) {
          var q = placed[m];
          var ox = Math.min(cx0 + rect.w, q.x + q.w) - Math.max(cx0, q.x);
          var oy = Math.min(cy0 + rect.h, q.y + q.h) - Math.max(cy0, q.y);
          if (ox > 0 && oy > 0) pen += ox * oy * 0.05 + 40;
        }
        // o.reject：呼び出し側が「この四角には置けない」と決める（線に掛かる・ループの内側など）。重なりと同じ重さで数える
        if (o.reject) { var rj = o.reject({ x: cx0, y: cy0, w: rect.w, h: rect.h }, rect.leader); if (rj) pen += typeof rj === 'number' ? rj : 40; }
        if (pen < bestPen) { bestPen = pen; best = { rect: rect }; }
        if (pen === 0) break;
      }
      // optional：ほかの注記と重なる・枠から大きくはみ出すなら描かない（線の名前など、無くても読める注記）
      if (o.optional && bestPen >= 40) { ctx.restore(); return p; }
      // 枠内に押し込む
      var rc = best.rect;
      var dx = 0, dy = 0;
      if (rc.x < x0) dx = x0 - rc.x;
      if (rc.x + rc.w > x1) dx = x1 - (rc.x + rc.w);
      if (rc.y < y1) dy = y1 - rc.y;
      if (rc.y + rc.h > y0) dy = y0 - (rc.y + rc.h);
      rc.x += dx; rc.y += dy;
      placed.push(rc);
      rc.dx = rc.x - px; rc.dy = rc.y - py; rc.pen = bestPen;
      p.lastNote = rc;      // 置いた四角（描かなかったときは null）。dx・dy は点からのずれ（次に o.prefer で渡せる）
      if (rc.leader) {
        // 引き出し線：点のそばから、四角のいちばん近い所まで
        var qx = Math.max(rc.x, Math.min(px, rc.x + rc.w)), qy = Math.max(rc.y, Math.min(py, rc.y + rc.h));
        var lx1 = qx - px, ly1 = qy - py, ll = Math.hypot(lx1, ly1), g0 = lw * 1.6;
        if (ll > g0 + 2) {
          ctx.strokeStyle = o.leaderColor || o.color || th.ink2; ctx.lineWidth = Math.max(1, lw * 0.55); ctx.globalAlpha = 0.85; ctx.setLineDash([]);
          ctx.beginPath(); ctx.moveTo(px + lx1 / ll * g0, py + ly1 / ll * g0); ctx.lineTo(qx, qy); ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
      if (o.box) {
        ctx.fillStyle = th.paper;
        ctx.globalAlpha = o.boxAlpha != null ? o.boxAlpha : 0.82;
        ctx.fillRect(rc.x, rc.y, rc.w, rc.h);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = o.color || th.ink2;
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText(text, rc.x + pad, rc.y + pad * 0.6);
      ctx.restore();
      return p;
    };

    // ホバーの読み取り（縦の指し線＋値）
    p.probe = function (xv, labels, o) {
      o = o || {};
      ctx.save();
      ctx.strokeStyle = th.axis;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(X(xv), y1); ctx.lineTo(X(xv), y0); ctx.stroke();
      ctx.restore();
      for (var i2 = 0; i2 < labels.length; i2++) {
        var L2 = labels[i2];
        p.dot(xv, L2.value, { color: L2.color, r: lw * 1.6 });
      }
      return p;
    };

    // 注記が避ける四角を足す（線の束やループの外形など。画面の座標 {x, y, w, h}）
    p.avoid = function (rect) { if (rect) placed.push(rect); return p; };
    p.numFont = numFont;

    /* 数値の札（複数行）。rows: [{ label, value, unit?, color?, swatch?: { color, dash?, fill? } }, 見出しは { head: '…' }]
     * o.corner: 'tr'（既定）| 'tl' | 'br' | 'bl'。図の内側の角に置き、置いた四角を返す（注記はこれを避ける）。
     * 数値は numFont の決まり（小数点を含めば本文の書体）。o.size で文字の大きさ。o.maxW を超えるときは文字を縮める。 */
    p.panel = function (rows, o) {
      o = o || {};
      rows = (rows || []).filter(function (r) { return r; });
      if (!rows.length) return null;
      var size = fz(o.size || fs * 0.86), k, r;
      var maxW = o.maxW || (x1 - x0) * 0.6;
      var meas = function (sz) {
        var lw0 = 0, vw0 = 0, hw0 = 0;
        for (k = 0; k < rows.length; k++) {
          r = rows[k];
          if (r.head != null) { ctx.font = '600 ' + sz + 'px ' + FONT_UI; hw0 = Math.max(hw0, ctx.measureText(r.head).width); continue; }
          ctx.font = sz + 'px ' + FONT_UI;
          lw0 = Math.max(lw0, ctx.measureText(r.label || '').width + (r.swatch ? sz * 1.6 : 0));
          var vt = (r.value == null ? '—' : String(r.value));
          ctx.font = '600 ' + sz + 'px ' + numFont(vt);
          var vw = ctx.measureText(vt).width;
          ctx.font = fz(sz * 0.86) + 'px ' + FONT_UI;
          if (r.unit) vw += sz * 0.3 + ctx.measureText(r.unit).width;
          vw0 = Math.max(vw0, vw);
        }
        return { w: Math.max(hw0, lw0 + vw0 + sz * 0.9) + sz * 1.1, lw: lw0, vw: vw0 };
      };
      ctx.save();
      var m0 = meas(size);
      if (m0.w > maxW) { size = fz(Math.max(fs * 0.6, size * maxW / m0.w)); m0 = meas(size); }
      var rowH = size * 1.42, bw = m0.w, bh = rows.length * rowH + size * 0.5;
      var corner = o.corner || 'tr', inset = o.inset != null ? o.inset : fs * 0.35;
      var bx = corner.charAt(1) === 'r' ? x1 - bw - inset : x0 + inset;
      var by = corner.charAt(0) === 't' ? y1 + inset : y0 - bh - inset;
      if (o.x != null) bx = o.x;
      if (o.y != null) by = o.y;
      // o.dry：大きさと位置だけ測って描かない（置き場所を選ぶため）。o.maxW・o.maxH に入らないときは null を返す（o.fitOnly）
      if (o.fitOnly && (bw > maxW + 0.5 || (o.maxH != null && bh > o.maxH))) { ctx.restore(); return null; }
      if (o.dry) { ctx.restore(); return { x: bx, y: by, w: bw, h: bh, size: size }; }
      ctx.globalAlpha = o.boxAlpha != null ? o.boxAlpha : 0.9;
      ctx.fillStyle = th.paper;
      ctx.fillRect(bx, by, bw, bh);
      ctx.globalAlpha = 1;
      if (o.border !== false) { ctx.strokeStyle = th.line; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1); }
      ctx.textBaseline = 'middle';
      for (k = 0; k < rows.length; k++) {
        r = rows[k];
        var cy = by + size * 0.25 + (k + 0.5) * rowH, tx = bx + size * 0.55;
        if (r.head != null) {
          ctx.font = '600 ' + size + 'px ' + FONT_UI; ctx.fillStyle = r.color || th.ink; ctx.textAlign = 'left';
          ctx.fillText(r.head, tx, cy);
          continue;
        }
        if (r.swatch) {
          var sw = r.swatch;
          ctx.strokeStyle = sw.color; ctx.fillStyle = sw.color;
          if (sw.fill) {
            ctx.globalAlpha = sw.alpha != null ? sw.alpha : 0.35;
            ctx.fillRect(tx, cy - size * 0.32, size * 1.2, size * 0.64);
            ctx.globalAlpha = 1;
          } else {
            ctx.lineWidth = sw.lw || lw; ctx.setLineDash(sw.dash || []);
            ctx.beginPath(); ctx.moveTo(tx, cy); ctx.lineTo(tx + size * 1.2, cy); ctx.stroke(); ctx.setLineDash([]);
          }
          tx += size * 1.6;
        }
        ctx.font = size + 'px ' + FONT_UI; ctx.fillStyle = r.labelColor || th.ink2; ctx.textAlign = 'left';
        ctx.fillText(r.label || '', tx, cy);
        var vtx = r.value == null ? '—' : String(r.value), rx = bx + bw - size * 0.55;
        if (r.unit) {
          ctx.font = fz(size * 0.86) + 'px ' + FONT_UI; ctx.fillStyle = th.ink3; ctx.textAlign = 'right';
          ctx.fillText(r.unit, rx, cy);
          rx -= ctx.measureText(r.unit).width + size * 0.3;
        }
        ctx.font = '600 ' + size + 'px ' + numFont(vtx); ctx.fillStyle = r.color || th.ink; ctx.textAlign = 'right';
        ctx.fillText(vtx, rx, cy);
      }
      ctx.restore();
      var rect = { x: bx, y: by, w: bw, h: bh };
      placed.push(rect);
      return rect;
    };

    /* 線の右端に名前を添える（モニターの波形のように）。items: [{ y（データの値）, text, color, weight? }]
     * 図の右の余白（spec.padRight で空けておく）に、上下に重ならないよう押し分けて置く。
     * o.inside が真なら図の内側の右端に置く（余白が無いとき）。 */
    p.endLabels = function (items, o) {
      o = o || {};
      var size = fz(o.size || fs * 0.86), gap = size * 1.18, k;
      var list = (items || []).filter(function (it) { return it && isFinite(it.y) && it.text; }).map(function (it) {
        return { y: Math.max(y1 + gap / 2, Math.min(y0 - gap / 2, Y(it.y))), text: it.text, color: it.color, weight: it.weight };
      });
      list.sort(function (a, b) { return a.y - b.y; });
      // 上から押し下げ、下からはみ出した分を押し上げる
      for (k = 1; k < list.length; k++) if (list[k].y - list[k - 1].y < gap) list[k].y = list[k - 1].y + gap;
      if (list.length && list[list.length - 1].y > y0 - gap / 2) {
        list[list.length - 1].y = y0 - gap / 2;
        for (k = list.length - 2; k >= 0; k--) if (list[k + 1].y - list[k].y < gap) list[k].y = list[k + 1].y - gap;
      }
      ctx.save();
      ctx.textBaseline = 'middle';
      for (k = 0; k < list.length; k++) {
        var L3 = list[k];
        ctx.font = (L3.weight ? L3.weight + ' ' : '600 ') + size + 'px ' + FONT_UI;
        var tw = ctx.measureText(L3.text).width;
        var lx = o.inside ? x1 - tw - size * 0.4 : x1 + size * 0.45;
        if (o.inside) {
          ctx.globalAlpha = 0.85; ctx.fillStyle = th.paper;
          ctx.fillRect(lx - size * 0.25, L3.y - size * 0.62, tw + size * 0.5, size * 1.24);
          ctx.globalAlpha = 1;
          placed.push({ x: lx - size * 0.25, y: L3.y - size * 0.62, w: tw + size * 0.5, h: size * 1.24 });
        }
        ctx.fillStyle = L3.color || th.ink2; ctx.textAlign = 'left';
        ctx.fillText(L3.text, lx, L3.y);
      }
      ctx.restore();
      return p;
    };

    p.done = function () { ctx.restore(); return p; };
    return p;
  }

  /* ---------- 1 拍の弁と時相（圧容積ループと 1 拍の図が共有する） ----------
   * 計算の valveT は拍の中の最初の開・閉しか残さない（拡張中期に房室弁の流量が一度 0 になり、心房収縮で
   * 再び開く拍では、開閉が拍の頭に記録される）。図は 1 拍の時系列の流量から、次の決め方で求め直す。
   *   半月弁（大動脈弁・肺動脈弁）：拍の中でいちばん長く開いている区間の始まりと終わり
   *   房室弁の閉鎖：半月弁の開放の直前で最後に閉じた時刻
   *   房室弁の開放：半月弁の閉鎖のあとで最初に開いた時刻
   *   収縮の始まり：心室の圧が立ち上がり始めた時刻（圧の傾きが最大の 3% を超えて上がり続ける区間の頭）
   * 半月弁が 1 度も開かない拍（左室脱血が多いときなど）は ejected が偽。そのときは圧の傾きが最大の時点の前後で
   * 房室弁が閉じている区間を「収縮（弁は開かない）」とする。
   * 「流量が正＝開いている」。2 標本以下の短い途切れ・短い開きは均す。 */
  var Beat = (function () {
    function finN(v) { return typeof v === 'number' && isFinite(v); }
    function openMask(q, n) {
      var m = new Array(n), i, j;
      for (i = 0; i < n; i++) m[i] = !!q && finN(q[i]) && q[i] > 0;
      for (var pass = 0; pass < 2; pass++) {
        var target = pass === 0;            // 1 回目：短い「閉」を埋める、2 回目：短い「開」を消す
        i = 0;
        while (i < n) {
          if (m[i] === !target) {
            j = i; while (j < n && m[j] === !target) j++;
            if (i > 0 && j < n && j - i <= 2) for (var k = i; k < j; k++) m[k] = target;
            i = j;
          } else i++;
        }
      }
      return m;
    }
    // いちばん長く「真」が続く区間 { s, e }（e は区間の次の標本。巡回なら拍の端をまたいでよい）
    function longestRun(m, n, circular) {
      var runs = [], i = 0, j;
      while (i < n) {
        if (!m[i]) { i++; continue; }
        j = i; while (j < n && m[j]) j++;
        runs.push({ s: i, e: j, len: j - i });
        i = j;
      }
      if (!runs.length) return null;
      if (circular && runs.length > 1 && runs[0].s === 0 && runs[runs.length - 1].e === n) {
        var last = runs.pop();
        runs[0] = { s: last.s, e: runs[0].e, len: last.len + runs[0].len };
      }
      if (circular && runs.length === 1 && runs[0].len === n) return { s: 0, e: 0, len: n, all: true };
      var best = runs[0];
      runs.forEach(function (r) { if (r.len > best.len) best = r; });
      return { s: best.s, e: best.e % n, len: best.len };
    }
    /* 時系列から弁の時刻を求める。o: { qOut, qIn, pV, n, dt, circular }
     * 返す位置はどれも標本の番号（無ければ −1）。
     *   outOpen・outClose（半月弁の開放・閉鎖。outClose は閉じた最初の標本）、inClose・inOpen（房室弁）、
     *   rise（収縮の始まり）、ejected、outMask（いちばん長い区間だけを残した半月弁の開閉）、inMask */
    function valves(o) {
      var n = o.n, circ = !!o.circular, i, k;
      var mo = openMask(o.qOut, n), mi = openMask(o.qIn, n);
      var run = longestRun(mo, n, circ);
      var R = { n: n, outOpen: -1, outClose: -1, inClose: -1, inOpen: -1, rise: -1, ejected: !!run, inMask: mi };
      var only = new Array(n);
      for (i = 0; i < n; i++) only[i] = false;
      if (run) {
        if (run.all) { for (i = 0; i < n; i++) only[i] = true; }
        else for (k = 0; k < run.len; k++) only[(run.s + k) % n] = true;
      }
      R.outMask = only;
      function idx(x) { return circ ? ((x % n) + n) % n : x; }
      function inside(x) { return circ || (x >= 0 && x < n); }
      // 圧の傾き
      var dp = null, maxDp = 0, iMax = -1;
      if (o.pV && o.pV.length === n) {
        dp = new Array(n);
        for (i = 0; i < n; i++) {
          var a = circ ? o.pV[(i + 1) % n] : o.pV[Math.min(n - 1, i + 1)];
          var c = circ ? o.pV[(i - 1 + n) % n] : o.pV[Math.max(0, i - 1)];
          dp[i] = (a - c) / (2 * (o.dt || 1));
          if (finN(dp[i]) && dp[i] > maxDp) { maxDp = dp[i]; iMax = i; }
        }
      }
      // 収縮の目印：半月弁が開いている区間の前半で圧の傾きが最大の時点（開かない拍は拍の中で傾きが最大の時点）。
      // 徐脈の右室などで、心房収縮で半月弁が先に開き、そのまま駆出につながる拍があるので、房室弁の閉鎖は
      // 区間の頭からではなく、この目印から前へ探す。
      var anchor = iMax;
      if (run && !run.all) {
        R.outOpen = run.s; R.outClose = run.e === 0 && !circ ? n : run.e; if (!circ && run.s + run.len >= n) R.outClose = -1;
        anchor = run.s;
        if (dp) {
          var bestDp = -Infinity;
          for (k = 0; k <= Math.floor(run.len / 2); k++) { var ia2 = idx(run.s + k); if (!inside(run.s + k)) break; if (dp[ia2] > bestDp) { bestDp = dp[ia2]; anchor = ia2; } }
        }
      }
      if (anchor < 0) return R;
      // 房室弁の閉鎖：目印の直前で最後に開いていた標本の次
      for (k = 1; k <= n; k++) {
        var x = anchor - k;
        if (!inside(x)) break;
        if (mi[idx(x)]) { R.inClose = idx(x + 1); break; }
      }
      // 房室弁が閉じたのが半月弁の開放より後なら、駆出（印）の始まりは房室弁が閉じた時点にそろえる（等容収縮は無い）
      if (R.inClose >= 0 && R.outOpen >= 0 && run && !run.all) {
        var off = circ ? (R.inClose - run.s + n) % n : R.inClose - run.s;
        if (off > 0 && off < run.len) R.outOpen = R.inClose;
      }
      // 房室弁の開放：半月弁の閉鎖（開かない拍は目印）のあとで最初に開いた標本
      var from = run && !run.all ? (R.outClose >= 0 ? R.outClose : -1) : anchor;
      if (from >= 0) {
        for (k = 0; k < n; k++) {
          var y = from + k;
          if (!inside(y)) break;
          if (mi[idx(y)]) { R.inOpen = idx(y); break; }
          if (circ && k > 0 && idx(y) === anchor) break;
        }
      }
      // 収縮の始まり：半月弁の開放（開かない拍は目印）から前へ、圧が上がり続けている所をたどる（房室弁の閉鎖より前へは行かない）
      if (dp && maxDp > 0) {
        var r0 = R.outOpen >= 0 ? R.outOpen : anchor, steps = 0;
        while (steps < n) {
          var pz = r0 - 1;
          if (!inside(pz)) break;
          pz = idx(pz);
          if (!(dp[pz] > maxDp * 0.03)) break;
          if (R.inClose >= 0 && pz === idx(R.inClose - 1)) break;
          r0 = pz; steps++;
        }
        R.rise = idx(r0);
      }
      return R;
    }
    /* 区間 a → c（標本の番号。巡回）で容量が動いた量。拍の端をまたぐ区間は、継ぎ目の段差（別の拍どうしの差）を数えない */
    function dvSpan(vol, a, c) {
      var n = vol.length;
      if (!(a >= 0) || !(c >= 0) || a >= n || c >= n) return NaN;
      return c >= a ? vol[c] - vol[a] : (vol[n - 1] - vol[a]) + (vol[c] - vol[0]);
    }
    // 「等容」と呼べる容量の動きの上限（mL）：1 回拍出量の 5% か 3 mL の大きいほう
    function isoLimit(sv) { return Math.max(3, finN(sv) ? Math.abs(sv) * 0.05 : 0); }
    /* 時相の名前。kind：'ivc'（収縮の側）・'ivr'（弛緩の側）・'dclosed'（房室弁が閉じてから収縮が始まるまで）・'noej'
     * dv：その区間で心室の容量が動いた量（mL。終わり − 始まり）、sv：1 回拍出量、
     * o.cause：'reg'（逆流）・'assist'（補助の脱血）・null、o.outName：半月弁の名前（'大動脈弁' など）
     * o.was：前の拍でもこの名前を「等容」以外にしていたか（ちらつき止め）。
     * dclosed で容量が増えないときは null（充満のうち）。 */
    function phaseName(kind, dv, sv, o) {
      o = o || {};
      // o.was：前の拍でも「等容」と呼ばなかったか。そのときは上限の 8 割まで下がるまで名前を戻さない（拍ごとにちらつかないように）
      var lim = isoLimit(sv) * (o.was ? 0.8 : 1), moved = finN(dv) && Math.abs(dv) > lim;
      var why = o.cause === 'assist' ? '（脱血あり）' : '（逆流あり）';
      if (kind === 'noej') return '収縮（' + (o.outName || '動脈弁') + 'は開かない）';
      // 容量が動く理由（逆流・補助の脱血）が無いのに動いて見えるのは、拍の窓の継ぎ目などの見かけなので、名前は変えない
      if (!o.cause) moved = false;
      if (kind === 'ivc') return moved ? '収縮の始まり' + why : '等容収縮';
      if (kind === 'ivr') return moved ? '弛緩' + why : '等容弛緩';
      if (kind === 'dclosed') return o.cause === 'reg' && finN(dv) && dv > lim ? '逆流で満ちる' : null;
      return null;
    }
    /* 名前を拍ごとにちらつかせない：直近 10 拍の容量の動きのうち、絶対値が最大のものを返す（呼吸で拍ごとに上下する状態でも、
     * 呼吸 1〜2 周期のあいだは同じ名前になる）。mem は図ごとの入れ物、id は拍の番号（同じ拍は 1 回だけ数える）。 */
    function steady(mem, key, dv, id) {
      if (!mem || !finN(dv)) return dv;
      var h = mem[key] || (mem[key] = { ids: [], v: [] });
      if (id == null || h.ids.indexOf(id) < 0) {
        h.ids.push(id); h.v.push(dv);
        if (h.ids.length > 10) { h.ids.shift(); h.v.shift(); }
      }
      var best = dv;
      h.v.forEach(function (x) { if (Math.abs(x) > Math.abs(best)) best = x; });
      return best;
    }
    return { openMask: openMask, longestRun: longestRun, valves: valves, isoLimit: isoLimit, phaseName: phaseName, steady: steady, dvSpan: dvSpan };
  })();

  return {
    plot: plot,
    fit: fit,
    readTheme: readTheme,
    paperTheme: paperTheme,
    autoMax: autoMax,
    easeTo: easeTo,
    numFont: numFont,
    SNAP_DASH: SNAP_DASH,
    niceStep: niceStep,
    fmtNum: fmtNum,
    FONT_UI: FONT_UI,
    FONT_NUM: FONT_NUM,
    MIN_FONT: MIN_FONT,
    fz: fz,
    fitText: fitText,
    leftMargin: leftMargin,
    beat: Beat
  };
});
