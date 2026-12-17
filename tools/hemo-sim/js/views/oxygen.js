/* 図：酸素の需給（運搬量・消費量・摂取率・混合静脈血酸素飽和度）
 *
 * 講義の主題「組織における酸素需給バランスの維持」に直結する図。3 段で見せる。
 *   上段：酸素運搬量を 1 本の帯にし、うち酸素消費量の分を塗る。残りが静脈へ戻る分。
 *         横に酸素摂取率と混合静脈血酸素飽和度を大きく。供給依存なら札と意味の色で。
 *   中段：運搬量を決める 3 つの要素（流量・ヘモグロビン・動脈血酸素飽和度）と、
 *         それぞれを少し上げたときの運搬量の増え方（HemoO2.compute をこの図の中で呼ぶ）。
 *         記録 A があれば、A からの運搬量の差を 3 つの要素に分けて見せる。
 *   下段：横軸＝酸素運搬量、縦軸＝酸素消費量。需要を一定にして運搬量だけを変えたときの消費量
 *         （HemoO2.compute で求める）。平らな部分と、臨界点より左の斜めの部分。いまの点と記録。
 *
 * 読むのは store.o2（HemoO2.compute の結果＋入力 hb・sao2・vo2。心内膜下の需給の比は周期の値 env.avg → store.avg → store.cycle の dptiSpti。無い間は store.o2.subendo）、
 * store.cycle（補助循環の流量）、env.beat.cpp（冠灌流圧の目安）。
 * 上段の帯の左右の端は、下段の図の横軸の左右の端と同じ（同じ縮尺で、同じ値が同じ横位置に来る）。
 * 境目（erMax・do2Critical）は計算の値をそのまま使い、図に数値を書かない。
 * 図に書く正常値は、文献確認で確かめられたものだけ（混合静脈血酸素飽和度 65〜75%）。
 * 値が無いとき（null・undefined）は、その部分を描かない。
 */
(function () {
  'use strict';
  var App = window.HemoApp;
  if (!App || !App.registerView) return;

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function O2() { return (window.HemoO2 && typeof window.HemoO2.compute === 'function') ? window.HemoO2 : null; }
  function f0(v) { return fin(v) ? String(Math.round(v)) : '—'; }   // 桁区切りは付けない
  function f1(v) { return fin(v) ? v.toFixed(1) : '—'; }
  function signed(v, d) {
    if (!fin(v)) return '—';
    var s = Math.abs(v).toFixed(d || 0);
    if (Number(s) === 0) return '±0';
    return (v > 0 ? '＋' : '−') + s;
  }

  // 混合静脈血酸素飽和度の正常範囲（文献確認済み：Crit Care 2011 の総説。計算側の定数があればそれを使う）
  function svo2Normal() {
    var c = O2() && O2().CONST;
    return (c && c.svo2Normal && c.svo2Normal.length === 2) ? c.svo2Normal : [65, 75];
  }

  // 心筋への供給の目安。拍ごとの集計に値が載ったものだけを出す（名前は計算の担当が決める。候補を順に見る）
  var MYO_EXTRA = [
    { keys: ['sevr', 'dptiTti', 'endoRatio', 'subendoRatio'], lab: '心内膜下の需給の比（拡張期圧時間係数 ÷ 収縮期圧時間係数）', d: 2, unit: '' }
  ];

  /* ---------- 入力の読み取り ---------- */

  // store.o2 から、この図が使う形にそろえる。無ければ null。
  function readO2(src) {
    var o = src && src.o2;
    if (!o || !fin(o.do2)) return null;
    var inp = o.input || {};
    var hb = fin(inp.hb) ? inp.hb : o.hb;
    var sao2 = fin(inp.sao2) ? inp.sao2 : o.sao2;
    var demand = fin(o.vo2Demand) ? o.vo2Demand : (fin(inp.vo2) ? inp.vo2 : o.vo2);
    var flow = fin(o.flow) ? o.flow : (src.cycle && fin(src.cycle.flow) ? src.cycle.flow : null);
    if (!fin(flow) && fin(o.cao2) && o.cao2 > 0) flow = o.do2 / (o.cao2 * 10);
    return {
      raw: o, hb: hb, sao2: sao2, demand: demand, flow: flow,
      do2: o.do2, vo2: fin(o.vo2) ? o.vo2 : null, cao2: o.cao2,
      er: fin(o.er) ? o.er : null, erMax: fin(o.erMax) ? o.erMax : null,
      svo2: fin(o.svo2) ? o.svo2 : null, pao2: fin(o.pao2) ? o.pao2 : null,
      deficit: fin(o.deficit) ? o.deficit : 0,
      limited: !!o.limited, crit: fin(o.do2Critical) ? o.do2Critical : null,
      provisional: !!o.provisional,
      ecmo: src.cycle && fin(src.cycle.ecmo) ? src.cycle.ecmo : 0
    };
  }

  /* ---------- 計算（軽い。入力が変わったときだけやり直す） ---------- */

  function inputsOf(d) { return { hb: d.hb, sao2: d.sao2, vo2: d.demand, erMax: d.erMax != null ? d.erMax : undefined }; }
  function keyOf(d) { return [d.flow, d.hb, d.sao2, d.demand, d.erMax].map(function (v) { return fin(v) ? v.toFixed(4) : 'x'; }).join('|'); }

  // 3 つの要素をそれぞれ少し上げたときの運搬量の増え方（mL/分）
  function sensitivity(d) {
    var M = O2();
    if (!M || !fin(d.flow) || !fin(d.hb) || !fin(d.sao2)) return null;
    var inp = inputsOf(d);
    var base = M.compute(d.flow, inp).do2;
    function with_(k, v) { var o = {}, q; for (q in inp) o[q] = inp[q]; o[k] = v; return o; }
    var satUp = d.sao2 <= 99;   // 100% より上には上げられないので、そのときは 1% 下げた量を出す
    return {
      flow: { step: 1, dir: 1, dd: M.compute(d.flow + 1, inp).do2 - base },
      hb: { step: 1, dir: 1, dd: M.compute(d.flow, with_('hb', d.hb + 1)).do2 - base },
      sao2: { step: 1, dir: satUp ? 1 : -1, dd: M.compute(d.flow, with_('sao2', d.sao2 + (satUp ? 1 : -1))).do2 - base }
    };
  }

  /* 記録 A から運搬量の差を 3 つの要素に分ける。
   * 運搬量の比 ＝ 流量の比 × （ヘモグロビンだけ変えた含量の比）×（飽和度だけ変えた含量の比）なので、
   * 差を対数の比率で配分すると、3 つの和がちょうど差になる。 */
  function decompose(a, d) {
    var M = O2();
    if (!M || !a || !fin(a.flow) || !fin(a.hb) || !fin(a.sao2) || !fin(d.flow)) return null;
    if (!(a.flow > 0) || !(d.flow > 0)) return null;
    var c0 = M.compute(1, { hb: a.hb, sao2: a.sao2, vo2: 0 }).cao2;
    var c1 = M.compute(1, { hb: d.hb, sao2: a.sao2, vo2: 0 }).cao2;
    var c2 = M.compute(1, { hb: d.hb, sao2: d.sao2, vo2: 0 }).cao2;
    var r = [d.flow / a.flow, c1 / c0, c2 / c1];
    var total = d.do2 - a.do2;
    var L = r.map(function (x) { return Math.log(x); });
    var sum = L[0] + L[1] + L[2];
    var parts;
    if (Math.abs(sum) < 1e-9) {
      // 比が打ち消し合うとき：1 つずつ変えた差（和は 0 に近い）
      var base = a.do2;
      parts = [base * (r[0] - 1), base * r[0] * (r[1] - 1), base * r[0] * r[1] * (r[2] - 1)];
    } else parts = L.map(function (l) { return total * l / sum; });
    return { total: total, flow: parts[0], hb: parts[1], sao2: parts[2] };
  }

  // 需要を一定にして運搬量だけを変えたときの消費量（流量を変えて運搬量を作る）
  function supplyCurve(d, xmax, n) {
    var M = O2();
    if (!M || !fin(d.cao2) || !(d.cao2 > 0)) return null;
    var inp = inputsOf(d), pts = [], i, x, r;
    for (i = 0; i <= n; i++) {
      x = xmax * i / n;
      r = M.compute(x / (d.cao2 * 10), inp);
      pts.push([r.do2, r.vo2]);
    }
    // 折れ点そのものも通す（折れ線が角を丸めないように）
    if (fin(d.crit) && d.crit > 0 && d.crit < xmax) {
      r = M.compute(d.crit / (d.cao2 * 10), inp);
      pts.push([r.do2, r.vo2]);
      pts.sort(function (p, q) { return p[0] - q[0]; });
    }
    return pts;
  }

  function cached(st, name, key, fn) {
    var c = st['_c_' + name];
    if (c && c.key === key) return c.val;
    var v = fn();
    st['_c_' + name] = { key: key, val: v };
    return v;
  }

  /* ---------- 文字の道具 ---------- */

  // 図の中の文字の大きさの下限（px）。プロジェクターで読めるように、これより小さく描かない。
  // 入りきらない注記は、小さくするのではなく省く（優先：数値と軸 ＞ 線の名前 ＞ 補足の注記）。
  var MIN_FONT = 11;
  function fz(v) { return Math.max(MIN_FONT, v); }
  function font(ctx, size, weight, mono, PK) {
    ctx.font = (weight ? weight + ' ' : '') + fz(size) + 'px ' + (mono ? PK.FONT_NUM : PK.FONT_UI);
  }
  // 数の書体：小数点を含む数は本文の書体にする（plot-kit の軸と同じ決まり）
  function monoFor(num, mono) { return mono === false ? false : String(num).indexOf('.') < 0; }
  function tw(ctx, s) { return ctx.measureText(s).width; }
  function fitText(ctx, text, maxW) {
    if (tw(ctx, text) <= maxW) return text;
    var t = text;
    while (t.length > 1 && tw(ctx, t + '…') > maxW) t = t.slice(0, -1);
    return t + '…';
  }
  // 区切りの候補（文節）ごとに折り返す。単語の途中では切らない。戻り値は行の配列。
  function wrapParts(ctx, parts, maxW) {
    var lines = [], cur = '';
    parts.forEach(function (p) {
      if (cur && tw(ctx, cur + p) > maxW) { lines.push(cur.replace(/\s+$/, '')); cur = p.replace(/^\s+/, ''); }
      else cur += p;
    });
    if (cur) lines.push(cur.replace(/\s+$/, ''));
    return lines;
  }
  // 数字（等幅）と単位（本文の書体）を続けて書く。戻り値は右端の x。
  // mono が偽なら本文の書体（小数点を含む数。B612 Mono は小数点の後ろが空いて見えるため）。既定は数字の書体。
  function numUnit(ctx, x, y, num, unit, size, color, PK, unitColor, mono) {
    font(ctx, size, 600, monoFor(num, mono), PK);
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.fillText(num, x, y);
    var w = tw(ctx, num);
    if (unit) {
      font(ctx, size * 0.6, null, false, PK);
      ctx.fillStyle = unitColor || color;
      ctx.fillText(unit, x + w + size * 0.15, y);
      w += size * 0.15 + tw(ctx, unit);
    }
    return x + w;
  }
  function measureNumUnit(ctx, num, unit, size, PK, mono) {
    font(ctx, size, 600, monoFor(num, mono), PK);
    var w = tw(ctx, num);
    if (unit) { font(ctx, size * 0.6, null, false, PK); w += size * 0.15 + tw(ctx, unit); }
    return w;
  }
  // 札（角丸の塗り＋文字）。戻り値は幅。
  function badgeW(ctx, text, size, PK) { size = fz(size); font(ctx, size, 600, false, PK); return tw(ctx, text) + size * 1.2; }
  function badge(ctx, x, y, text, size, color, th, PK, alignRight) {
    size = fz(size);
    font(ctx, size, 600, false, PK);
    var w = tw(ctx, text) + size * 1.2, h = size * 1.7;
    var bx = alignRight ? x - w : x;
    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = color;
    roundRect(ctx, bx, y, w, h, size * 0.35); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color; ctx.lineWidth = 1.2;
    roundRect(ctx, bx + 0.5, y + 0.5, w - 1, h - 1, size * 0.35); ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + size * 0.6, y + h / 2 + 0.5);
    ctx.restore();
    return w;
  }
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  // 注意の印（三角）。色だけに頼らないための形。
  function warnMark(ctx, x, yBase, size, color) {
    var s = fz(size) * 0.8;
    ctx.save(); ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(x, yBase); ctx.lineTo(x + s, yBase); ctx.lineTo(x + s / 2, yBase - s * 0.9); ctx.closePath(); ctx.fill();
    ctx.restore();
    return s;
  }
  // 斜線で塗る（不足分）
  function hatch(ctx, x, y, w, h, color, lw) {
    if (!(w > 0) || !(h > 0)) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.globalAlpha = 0.12; ctx.fillStyle = color; ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = lw;
    var s = Math.max(5, h * 0.55), k;
    ctx.beginPath();
    for (k = x - h; k < x + w + h; k += s) { ctx.moveTo(k, y + h); ctx.lineTo(k + h, y); }
    ctx.stroke();
    ctx.restore();
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.2; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); ctx.restore();
  }
  // 何も描かずに寸法だけを測る（中身が入るかどうかを先に決めるため）
  function dry(ctx, fn) {
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, 0, 0); ctx.clip();
    var r = fn();
    ctx.restore();
    return r;
  }

  /* ---------- 描画 ---------- */

  function emptyMessage(ctx, env, text) {
    var th = env.theme, PK = env.plot;
    ctx.fillStyle = th.paper; ctx.fillRect(0, 0, env.w, env.h);
    font(ctx, env.fs, null, false, PK);
    ctx.fillStyle = th.ink3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(fitText(ctx, text, env.w - env.fs * 2), env.w / 2, env.h / 2);
  }

  // 下の図の縦軸（消費量）の上限
  function vo2Max(st, d, snaps, PK) {
    var yNeed = Math.max(d.demand || 0, d.vo2 || 0);
    snaps.forEach(function (x) { yNeed = Math.max(yNeed, x.d.demand || 0, x.d.vo2 || 0); });
    return PK.autoMax(st, 'vo2', yNeed * 1.3, 50, 300);
  }
  var Y_LABEL = '酸素消費量（mL/分）', X_LABEL = '酸素運搬量（mL/分）';
  // 下の図の左の余白。上の帯にも同じ値を使い、帯と下の図の横軸（同じ 0〜上限の縮尺）の位置をそろえる。
  function plotLeft(ctx, fs, yMax, PK) {
    if (typeof PK.leftMargin === 'function') return PK.leftMargin(ctx, fs, [{ min: 0, max: yMax, label: Y_LABEL, h: fs * 12 }]);
    return fs * 3.6 + fs * 1.2;
  }

  function draw(ctx, env) {
    var th = env.theme, PK = env.plot, st = env.pointer || {};
    var d = readO2(env.store);
    if (!d) { emptyMessage(ctx, env, '酸素の値は、最初の拍が終わると出ます'); return; }

    var W = env.w, H = env.h, fs = env.fs;
    var pad = Math.max(10, fs * 0.9);
    ctx.save();
    ctx.fillStyle = th.paper; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic';

    var snaps = (env.snapshots || []).map(function (s, k) { return { s: s, k: k, d: readO2(s) }; })
      .filter(function (x) { return x.d; });

    // 横軸（運搬量）の上限：いま・記録・需要と臨界のどれもが入るように。上段の帯と下段の図で同じ縮尺を使う。
    var need = Math.max(d.do2, d.demand || 0, d.crit || 0);
    snaps.forEach(function (x) { need = Math.max(need, x.d.do2, x.d.demand || 0, x.d.crit || 0); });
    var xMax = PK.autoMax(st, 'do2', need * 1.12, 200, 1000);
    var yMax = vo2Max(st, d, snaps, PK);
    // 帯の左右の端 ＝ 下の図の横軸の左右の端（PK.plot の右の余白は fs × 1.2。凡例は上に置く）
    var gx0 = plotLeft(ctx, fs, yMax, PK);
    var geo = { x0: gx0, x1: Math.max(gx0 + fs * 4, W - fs * 1.2), xMax: xMax, yMax: yMax };

    var narrow = W < fs * 36;
    var myo = myocardial(env);
    var hasA = !!(snaps.length && snaps[0].k === 0);

    var show = (env.opts && env.opts.show) || 'all';
    if (show === 'curve') {
      // 関係の図だけ：上に 1 行の要約（数値と状態）
      var yh = summaryLine(ctx, env, d, pad, pad, W - pad * 2);
      ctx.save(); ctx.translate(0, yh);
      drawCurve(ctx, env, d, snaps, geo, W, H - yh);
      ctx.restore(); ctx.restore();
      return;
    }

    // 入るものを先に決める。優先：上段（帯と数値）＞ 中段の 3 つの要素 ＞ 下段の図 ＞ 心筋の補足 ＞ 案内の 1 行
    var mw = W - pad * 2;
    var MID = [
      { compact: false, myo: 'full' }, { compact: true, myo: 'full' },
      { compact: true, myo: 'short' }, { compact: true, myo: 'none' },
      { compact: true, myo: 'none', tight: true }
    ];
    var midH = MID.map(function (o) { return midHeight(ctx, env, o, narrow, hasA, myo, mw); });
    var curveMin = Math.max(fs * 10.5, 140);   // 凡例と軸の名前を除いて、図の本体に 80px ほど残る高さ
    var topArgs = function (m) { return function () { return drawTop(ctx, env, d, snaps, geo, pad, pad, mw, narrow, m); }; };
    var plan = null, i, yTop, room;
    if (show !== 'bars') {
      yTop = dry(ctx, topArgs({}));
      room = H - yTop - pad * 0.5 - fs * 0.2;
      for (i = 0; i < 4 && !plan; i++) if (room - midH[i] >= curveMin) plan = { mid: MID[i], curve: true, top: {} };
    }
    // 下の図を出さないときは、帯の目盛りに数字を付ける（入らなければ数字は省く。さらに低い枠では上段を 1 行の要約に詰める）
    [{ tickNums: true }, { noTicks: true }, { tight: true, noTicks: true }].forEach(function (tm) {
      if (plan) return;
      yTop = dry(ctx, topArgs(tm));
      room = H - yTop - pad * 0.3;
      for (i = 0; i < MID.length && !plan; i++) {
        if (!!MID[i].tight !== !!tm.tight) continue;
        if (midH[i] <= room) plan = { mid: MID[i], curve: false, top: tm };
      }
    });
    if (!plan) plan = { mid: null, curve: false, top: { tickNums: true } };

    var y = drawTop(ctx, env, d, snaps, geo, pad, pad, mw, narrow, plan.top);
    st._geo = { barX0: st._barX0, barX1: st._barX1, plotX0: null, plotX1: null, mid: plan.mid ? (plan.mid.tight ? 'tight' : plan.mid.compact ? 'compact' : 'full') + '/' + plan.mid.myo : 'none', top: plan.top, curve: plan.curve };
    if (plan.mid) {
      rule(ctx, th, pad, W - pad, y);
      drawMiddle(ctx, env, d, snaps, pad, y + fs * 0.45, mw, narrow, plan.mid, myo);
      y += midHeight(ctx, env, plan.mid, narrow, hasA, myo, mw);
    }
    if (plan.curve) {
      rule(ctx, th, pad, W - pad, y);
      ctx.save();
      ctx.translate(0, y + fs * 0.2);
      var p = drawCurve(ctx, env, d, snaps, geo, W, H - y - fs * 0.2);
      ctx.restore();
      if (p) { st._geo.plotX0 = p.x0; st._geo.plotX1 = p.x1; }
    } else if (!env.exporting && H - y > fs * 1.7) {
      // 入らなかった部分を、どこで見られるかを知らせる（入るときだけ）
      var hint = show === 'bars'
        ? '3 つの要素は「大きく表示」で見られます'
        : plan.mid ? '運搬量と消費量の関係の図は、見出しの「関係の図」か「大きく表示」で見られます'
          : '3 つの要素と関係の図は、見出しの「帯と要素」「関係の図」か「大きく表示」で見られます';
      if (!(show === 'bars' && plan.mid)) {
        font(ctx, fs * 0.76, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'left';
        if (tw(ctx, hint) <= mw) ctx.fillText(hint, pad, Math.min(H - fs * 0.5, y + fs * 1.2));
      }
    }
    ctx.restore();
  }

  /* 1 行の要約（関係の図だけを出すとき）。戻り値は下端の y。 */
  function summaryLine(ctx, env, d, x0, y0, w) {
    var th = env.theme, PK = env.plot, fs = env.fs;
    var base = y0 + fs * 1.1, x = x0;
    var items = [
      ['運搬量', f0(d.do2), 'mL/分'], ['消費量', f0(d.vo2), 'mL/分'],
      ['摂取率', d.er != null ? (d.er * 100).toFixed(0) : '—', '%'],
      ['混合静脈血酸素飽和度', d.svo2 != null ? d.svo2.toFixed(0) : '—', '%']
    ];
    // 混合静脈血酸素飽和度が正常範囲より低いときは、色に加えて文字でも示す
    var svLow = d.svo2 != null && d.svo2 < svo2Normal()[0] && !d.limited;
    if (svLow) items[3][2] = '%（低い）';
    items.forEach(function (it) {
      font(ctx, fs * 0.8, null, false, PK);
      var lw0 = tw(ctx, it[0] + ' ');
      var need = lw0 + measureNumUnit(ctx, it[1], it[2], fs * 1.05, PK) + fs * 1.0;
      if (x > x0 && x + need > x0 + w) { x = x0; base += Math.max(fs * 1.5, fz(fs * 1.05) * 1.35); }
      font(ctx, fs * 0.8, null, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left';
      ctx.fillText(it[0] + ' ', x, base);
      x = numUnit(ctx, x + lw0, base, it[1], it[2], fs * 1.05, d.limited && it[0] !== '運搬量' ? th.danger : svLow && it === items[3] ? th.caution : th.ink, PK, svLow && it === items[3] ? th.caution : th.ink3) + fs * 1.0;
    });
    // 供給依存（摂取率が上限に当たっている）ときの混合静脈血酸素飽和度は、このモデルの摂取率の上限で決まる下限で、それ以上は下がらない
    var stT = d.limited ? '供給依存　不足 ' + f0(d.deficit) + ' mL/分（飽和度はモデルの下限）' : '需要を満たしている';
    var bw = badgeW(ctx, stT, fs * 0.78, PK);
    if (x + bw > x0 + w) { x = x0; base += Math.max(fs * 1.6, fz(fs * 0.78) * 2.0); }
    badge(ctx, x, base - fz(fs * 0.78) * 1.25, stT, fs * 0.78, d.limited ? th.danger : th.good, th, PK, false);
    return base + fs * 0.7;
  }

  function rule(ctx, th, xa, xb, y) {
    ctx.strokeStyle = th.grid; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(xa, Math.round(y) + 0.5); ctx.lineTo(xb, Math.round(y) + 0.5); ctx.stroke();
  }

  /* 心筋への供給の目安。冠灌流圧（拍ごとの集計）と、心内膜下の需給の比。
   * 比は数値の帯と同じ「周期の値」（env.avg → store.avg → store.cycle の dptiSpti。周期の中の和の比）を使う。
   * 拍ごとの値は収縮期が短すぎる拍で null になりうるので使わない。周期の値が null なら「—」。
   * 周期の集計がまだ比を持っていない（キーが無い）間だけ、store.o2.subendo（拍の値）で代える。
   * このモデルの基準の比は 1.7 前後（1.70）で、ヒトの測定（0.9 前後）より高い。文献の虚血の目安（肥大のない心臓で 0.45）と
   * 絶対値で比べられないので、目安との比較（目安以上／目安を下回る）は出さず、増減で読むよう 1 行で断る。 */
  var SUBENDO_NOTE = ['このモデルの基準は ', '1.7 前後。', '同じ状態からの', '増減で読む', '（文献の虚血の目安 ', '0.45 とは', '直接比べられない）'];
  function cycleOf(env) {
    var s = env.store || {}, L = [env.avg, s.avg, s.cycle];
    for (var i = 0; i < L.length; i++) if (L[i] && typeof L[i] === 'object' && 'dptiSpti' in L[i]) return L[i];
    return null;
  }
  function myocardial(env) {
    var b = env.beat, s = env.store && env.store.o2 && env.store.o2.subendo;
    var out = { cpp: null, ratio: null, corrected: null };
    if (b && fin(b.cpp)) out.cpp = b.cpp;
    var cy = cycleOf(env), r = null, has = false;
    if (cy) { has = true; r = fin(cy.dptiSpti) ? cy.dptiSpti : null; }
    else if (s && fin(s.ratio)) { has = true; r = s.ratio; }
    else if (b) MYO_EXTRA[0].keys.some(function (k) { if (fin(b[k])) { r = b[k]; has = true; return true; } return false; });
    if (has) out.ratio = { val: r };
    // 動脈血酸素含量で補正した値（比 × 含量）。比と同じ値から作る
    var cao2 = s && fin(s.cao2) ? s.cao2 : (env.store && env.store.o2 && fin(env.store.o2.cao2) ? env.store.o2.cao2 : null);
    if (fin(r) && fin(cao2)) out.corrected = r * cao2;
    return out;
  }
  // 心筋の行を、幅と段階（full・short・none）に合わせて組む。戻り値：[{ kind, ... }]
  function myoLines(ctx, env, myo, w, mode) {
    var fs = env.fs, PK = env.plot, lines = [];
    if (mode === 'none') return lines;
    var full = mode === 'full';
    if (myo.cpp != null) lines.push({ kind: 'val', lab: '心筋への供給の目安：冠灌流圧（拡張期血圧 − 左室拡張末期圧）', short: '冠灌流圧の目安', val: myo.cpp.toFixed(0), unit: 'mmHg', full: full });
    if (myo.ratio) {
      var R = myo.ratio;
      lines.push({ kind: 'val', lab: '心内膜下の需給の比（拡張期圧時間係数 ÷ 収縮期圧時間係数）', short: '心内膜下の需給の比', val: fin(R.val) ? R.val.toFixed(2) : '—', unit: '', full: full });
      if (fin(R.val)) {
        font(ctx, fs * 0.74, null, false, PK);
        wrapParts(ctx, SUBENDO_NOTE, w - fs * 0.8).forEach(function (t) { lines.push({ kind: 'note', t: t }); });
      }
    }
    if (full && myo.corrected != null) lines.push({ kind: 'val', lab: '動脈血酸素含量で補正した値（比 × 含量）', short: '酸素含量で補正した値', val: myo.corrected.toFixed(1), unit: 'mL/dL', full: full });
    return lines;
  }
  function myoRowH(fs, kind) { return kind === 'note' ? Math.max(fs * 1.05, fz(fs * 0.74) * 1.3) : Math.max(fs * 1.35, fz(fs * 0.9) * 1.4); }

  /* 上段：運搬量の帯（うち消費量を塗る）と、摂取率・混合静脈血酸素飽和度。戻り値は使った下端の y。
   * 帯の左右の端は geo.x0・geo.x1（下の図の横軸と同じ位置・同じ縮尺）。 */
  function drawTop(ctx, env, d, snaps, geo, x0, y0, w, narrow, mode) {
    mode = mode || {};
    var tickNums = !!mode.tickNums;
    var th = env.theme, PK = env.plot, fs = env.fs, lw = env.lw, st = env.pointer || {};
    var limited = d.limited, bad = th.danger;
    var norm = svo2Normal();
    var svLow = d.svo2 != null && d.svo2 < norm[0];
    var metrics = [
      { lab: '酸素摂取率', num: d.er != null ? (d.er * 100).toFixed(0) : '—', unit: '%', color: limited ? bad : th.ink,
        sub: d.erMax != null ? '上限 ' + (d.erMax * 100).toFixed(0) + '%（モデルの仮定）' : '' },
      { lab: '混合静脈血酸素飽和度', num: d.svo2 != null ? d.svo2.toFixed(0) : '—', unit: '%',
        color: limited ? bad : svLow ? th.caution : th.ink,
        // 供給依存のときは、この値がモデルの下限（摂取率の上限で決まる）であることを添える
        sub: limited ? 'モデルの下限（摂取率が上限' + (d.erMax != null ? ' ' + (d.erMax * 100).toFixed(0) + '%' : '') + 'のため）'
          : '正常 ' + norm[0] + '〜' + norm[1] + '%' + (svLow ? '（低い）' : '') }
    ];
    var big = fs * (narrow ? 1.7 : 2.0);
    var subF = fs * 0.74, labF = fz(fs * 0.82);
    var stText = limited ? '供給依存　不足 ' + f0(d.deficit) + ' mL/分' : '需要を満たしている';
    var stColor = limited ? bad : th.good;
    var bfs = fz(fs * 0.82);

    // 大きな数字の塊を 1 つ描く。戻り値は下端の y。
    function metric(m, mx, my, colW) {
      font(ctx, labF, null, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left';
      ctx.fillText(fitText(ctx, m.lab, colW), mx, my + labF);
      var base = my + labF * 1.15 + big * 0.92;
      numUnit(ctx, mx, base, m.num, m.unit, big, m.color, PK, th.ink2);
      var nw = measureNumUnit(ctx, m.num, m.unit, big, PK);
      if (!m.sub) return base + fs * 0.4;
      font(ctx, subF, null, false, PK); ctx.fillStyle = th.ink3;
      if (nw + fs * 0.6 + tw(ctx, m.sub) <= colW) { ctx.fillText(m.sub, mx + nw + fs * 0.6, base); return base + fs * 0.45; }
      ctx.fillText(fitText(ctx, m.sub, colW), mx, base + fz(subF) * 1.4);
      return base + fz(subF) * 1.4 + fs * 0.4;
    }

    var yy;
    if (mode.tight) {
      // 低い枠：数値と状態を 1〜2 行の要約にまとめる
      yy = summaryLine(ctx, env, d, x0, y0, w) - fs * 0.3;
    } else if (narrow) {
      var colW = (w - fs * 0.6) / 2, rightEnd = y0;
      metrics.forEach(function (m, i) { rightEnd = Math.max(rightEnd, metric(m, x0 + i * (colW + fs * 0.6), y0, colW)); });
      // 見出しの行：酸素運搬量（大きく）と状態の札
      var headY = rightEnd + fs * 0.25 + fs * 1.45;
      font(ctx, fs * 0.92, 600, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left';
      var labT = '酸素運搬量';
      ctx.fillText(labT, x0, headY);
      var endX = numUnit(ctx, x0 + tw(ctx, labT) + fs * 0.5, headY + fs * 0.12, f0(d.do2), 'mL/分', fs * 1.45, th.ink, PK, th.ink2);
      var bw = badgeW(ctx, stText, bfs, PK);
      if (endX + fs + bw <= x0 + w) badge(ctx, x0 + w, headY - bfs * 1.3, stText, bfs, stColor, th, PK, true);
      else { badge(ctx, x0, headY + fs * 0.55, stText, bfs, stColor, th, PK, false); headY += bfs * 1.7 + fs * 0.55; }
      yy = headY;
    } else {
      // 3 つの塊を横に並べる：酸素運搬量（と状態の札）・酸素摂取率・混合静脈血酸素飽和度
      var gapC = fs * 1.4, cw = (w - gapC * 2) / 3, bottoms = [];
      var mx0 = x0;
      font(ctx, labF, 600, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left';
      ctx.fillText('酸素運搬量', mx0, y0 + labF);
      var base0 = y0 + labF * 1.15 + big * 0.92;
      var ex = numUnit(ctx, mx0, base0, f0(d.do2), 'mL/分', big, th.ink, PK, th.ink2);
      var bw2 = badgeW(ctx, stText, bfs, PK);
      if (ex + fs * 0.7 + bw2 <= mx0 + cw) { badge(ctx, ex + fs * 0.7, base0 - big * 0.42 - bfs * 0.85, stText, bfs, stColor, th, PK, false); bottoms.push(base0 + fs * 0.45); }
      else { badge(ctx, mx0, base0 + fs * 0.45, stText, bfs, stColor, th, PK, false); bottoms.push(base0 + fs * 0.45 + bfs * 1.7 + fs * 0.2); }
      metrics.forEach(function (m, i) {
        var cx = x0 + (i + 1) * (cw + gapC);
        bottoms.push(metric(m, cx, y0, cw));
        ctx.strokeStyle = th.grid; ctx.lineWidth = 1;
        var vx = Math.round(cx - gapC / 2) + 0.5;
        ctx.beginPath(); ctx.moveTo(vx, y0); ctx.lineTo(vx, y0 + labF + big * 1.2); ctx.stroke();
      });
      yy = Math.max.apply(null, bottoms) + fs * 0.2;
    }
    if (d.provisional) {
      font(ctx, fs * 0.74, null, false, PK); ctx.fillStyle = th.caution; ctx.textAlign = 'left';
      ctx.fillText('仮の値（Fick の式だけ）', x0, yy + fz(fs * 0.74) * 1.2); yy += fz(fs * 0.74) * 1.3;
    }

    // 帯：左右の端は下の図の横軸と同じ（geo）。記録があるときは、左の余白に名前（いま・A・B・C）を書く。
    var barX = geo.x0, barW = geo.x1 - geo.x0, xMax = geo.xMax;
    st._barX0 = barX; st._barX1 = barX + barW;
    var labF2 = fz(fs * 0.74), labColR = barX - fs * 0.4;
    var bY = yy + fs * (mode.tight ? 0.55 : 0.75), bH = Math.max(fs * 1.75, fz(fs * 0.84) * 1.6);
    if (snaps.length) {
      font(ctx, labF2, 600, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      if (tw(ctx, 'いま') <= labColR - x0) ctx.fillText('いま', labColR, bY + bH / 2);
      ctx.textBaseline = 'alphabetic';
    }
    var sx = function (v) { return barX + Math.max(0, Math.min(1, v / xMax)) * barW; };
    var xD = sx(d.do2), xV = sx(d.vo2 || 0);
    ctx.save();
    ctx.strokeStyle = th.grid; ctx.lineWidth = 1;
    ctx.strokeRect(barX + 0.5, bY + 0.5, barW - 1, bH - 1);
    // 目盛り：下の図の縦の目盛り線と同じ刻み（PK.plot と同じ決め方）
    var step = PK.niceStep(xMax, Math.max(2, Math.floor(barW / (fs * 5.2))));
    var ticks = [];
    for (var v = step; v < xMax - 1e-6; v += step) {
      var tx = Math.round(sx(v)) + 0.5;
      ticks.push([v, tx]);
      if (mode.noTicks) continue;   // 下の図も数字も無いときは、読めない目盛りを描かない
      ctx.beginPath(); ctx.moveTo(tx, bY + bH); ctx.lineTo(tx, bY + bH + fs * 0.3); ctx.stroke();
    }
    // 運搬量の全体（静脈へ戻る分を含む）
    ctx.fillStyle = th.aux; ctx.globalAlpha = 0.16;
    ctx.fillRect(barX, bY, xD - barX, bH);
    ctx.globalAlpha = 1; ctx.strokeStyle = th.ink2; ctx.lineWidth = Math.max(1.2, lw * 0.7);
    ctx.strokeRect(barX + 0.5, bY + 0.5, Math.max(0, xD - barX - 1), bH - 1);
    // うち消費量
    ctx.fillStyle = limited ? bad : th.ink2; ctx.globalAlpha = 0.92;
    ctx.fillRect(barX, bY, Math.max(0, xV - barX), bH);
    ctx.restore();
    // 帯の中の文字（入らなければ帯の下に回す）
    var consT = '消費 ' + f0(d.vo2), backT = '静脈へ戻る ' + f0(d.do2 - (d.vo2 || 0));
    font(ctx, fs * 0.84, 600, false, PK); ctx.textBaseline = 'middle';
    var spill = [];
    if (tw(ctx, consT) + fs * 0.8 <= xV - barX) { ctx.fillStyle = th.paper; ctx.textAlign = 'left'; ctx.fillText(consT, barX + fs * 0.4, bY + bH / 2 + 1); }
    else spill.push({ t: consT, c: limited ? bad : th.ink2 });
    if (tw(ctx, backT) + fs * 0.8 <= xD - xV) { ctx.fillStyle = th.ink2; ctx.textAlign = 'right'; ctx.fillText(backT, xD - fs * 0.4, bY + bH / 2 + 1); }
    else spill.push({ t: backT, c: th.ink2 });
    ctx.textBaseline = 'alphabetic';
    var below = bY + bH;

    // 目盛りの数字（下の図を出さないときだけ。出すときは下の図の横軸の数字を読む）
    if (tickNums) {
      var tf = fz(fs * 0.74);
      font(ctx, tf, null, true, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'center';
      var lastR = -Infinity;
      [[0, barX]].concat(ticks).forEach(function (t) {
        var s = PK.fmtNum ? PK.fmtNum(t[0], step) : String(t[0]);
        var hw = tw(ctx, s) / 2;
        if (t[1] - hw < lastR + fs * 0.4 || t[1] + hw > barX + barW) return;
        ctx.fillText(s, t[1], below + fs * 0.3 + tf);
        lastR = t[1] + hw;
      });
      font(ctx, tf, null, false, PK); ctx.textAlign = 'right';
      if (labColR - x0 >= tw(ctx, 'mL/分')) ctx.fillText('mL/分', labColR, below + fs * 0.3 + tf);
      below += fs * 0.3 + tf * 1.15;
    }

    // 帯の下の注記：取り出せる上限（量と割合）、需要と不足分
    var notes = [];
    if (d.erMax != null) {
      var xE = sx(d.erMax * d.do2);
      ctx.save(); ctx.strokeStyle = th.ink; ctx.lineWidth = Math.max(1.4, lw * 0.8); ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(xE, bY - fs * 0.3); ctx.lineTo(xE, bY + bH + fs * 0.3); ctx.stroke(); ctx.restore();
      notes.push({ x: xE, t: '取り出せる上限 ' + f0(d.erMax * d.do2) + '（運搬量の ' + (d.erMax * 100).toFixed(0) + '%）', short: '取り出せる上限 ' + (d.erMax * 100).toFixed(0) + '%', c: th.ink2 });
    }
    var yRow = below + fs * 0.3;
    if (limited && fin(d.demand)) {
      var xQ = sx(d.demand);
      var hY = tickNums ? yRow - fs * 0.15 : bY + bH + fs * 0.15;
      hatch(ctx, xV, hY, Math.max(2, xQ - xV), fs * 0.55, bad, Math.max(1, lw * 0.5));
      ctx.save(); ctx.strokeStyle = bad; ctx.lineWidth = Math.max(1.4, lw * 0.8);
      ctx.beginPath(); ctx.moveTo(xQ, bY - fs * 0.3); ctx.lineTo(xQ, hY + fs * 0.6); ctx.stroke(); ctx.restore();
      notes.push({ x: xQ, t: '需要 ' + f0(d.demand), c: bad, w: 600 });
      yRow = hY + fs * 0.6;
    }
    // 左から順に、重ならないよう段を下げて置く
    notes.sort(function (a, b) { return a.x - b.x; });
    var rowsR = [], nf = fz(fs * 0.78), nRow = Math.max(fs * 1.1, nf * 1.25);
    notes.forEach(function (n) {
      font(ctx, nf, n.w || null, false, PK);
      var t = n.t;
      if (n.short && tw(ctx, t) > barW * 0.6) t = n.short;
      var wT = tw(ctx, t);
      var lx = Math.max(barX, Math.min(n.x - wT / 2, barX + barW - wT));
      var r = 0;
      while (rowsR[r] != null && lx < rowsR[r] + fs * 0.6) r++;
      rowsR[r] = lx + wT;
      ctx.fillStyle = n.c; ctx.textAlign = 'left';
      ctx.fillText(t, lx, yRow + nf * 1.1 + r * nRow);
    });
    var yAfter = yRow + (rowsR.length ? nf * 1.1 + (rowsR.length - 1) * nRow : 0);
    if (spill.length) {
      var sf = fz(fs * 0.78);
      font(ctx, sf, 600, false, PK);
      yAfter += Math.max(fs * 1.2, sf * 1.3);
      var sxp = barX;
      spill.forEach(function (sp) { font(ctx, sf, 600, false, PK); ctx.fillStyle = sp.c; ctx.textAlign = 'left'; ctx.fillText(sp.t, sxp, yAfter); sxp += tw(ctx, sp.t) + fs * 0.9; });
      font(ctx, fs * 0.74, null, false, PK); ctx.fillStyle = th.ink3;
      if (sxp - fs * 0.5 + tw(ctx, '（mL/分）') <= barX + barW) ctx.fillText('（mL/分）', sxp - fs * 0.5, yAfter);
    }

    // 記録 A・B・C：同じ縮尺の細い帯（色と線種で区別）。名前は左の余白、運搬量は帯の右に。
    var sRow = Math.max(fs * 0.95, labF2 * 1.2);
    var yS = yAfter + fs * 0.55;
    snaps.forEach(function (x) {
      var col = th.snaps[x.k], dash = PK.SNAP_DASH[x.k], sh = fs * 0.55;
      var xs1 = sx(x.d.do2), xv1 = sx(x.d.vo2 || 0);
      var cy = yS + Math.max(sh, labF2) / 2;
      ctx.save();
      ctx.fillStyle = col; ctx.globalAlpha = 0.4;
      ctx.fillRect(barX, cy - sh / 2, xv1 - barX, sh);
      ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.3, lw * 0.75); ctx.setLineDash(dash);
      ctx.strokeRect(barX + 0.5, cy - sh / 2 + 0.5, Math.max(0, xs1 - barX - 1), sh - 1);
      ctx.restore();
      font(ctx, labF2, 600, false, PK); ctx.fillStyle = col; ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.fillText(fitText(ctx, x.s.name, Math.max(fs, labColR - x0)), labColR, cy + 0.5);
      ctx.textAlign = 'left';
      var vt = f0(x.d.do2), tx2 = xs1 + fs * 0.4;
      if (tx2 + tw(ctx, vt) <= barX + barW) {
        ctx.fillText(vt, tx2, cy + 0.5);
        tx2 += tw(ctx, vt) + fs * 0.5;
        // 供給依存だった記録は、札の文字を添える（入るときだけ）
        if (x.d.limited) {
          ctx.fillStyle = th.danger;
          if (tx2 + tw(ctx, '供給依存') <= barX + barW) ctx.fillText('供給依存', tx2, cy + 0.5);
        }
      }
      ctx.textBaseline = 'alphabetic';
      yS += sRow;
    });
    return snaps.length ? yS + fs * 0.35 : yAfter + fs * 0.4;
  }

  function midRowH(fs, narrow, compact, tight) {
    if (tight) return Math.max(fs * 1.3, fz(fs) * 1.3);
    return compact ? Math.max(fs * 1.5, fz(fs) * 1.35) : narrow ? Math.max(fs * 2.55, fz(fs * 0.86) * 1.3 + fz(fs) * 1.3) : Math.max(fs * 1.75, fz(fs) * 1.45);
  }
  function midHeight(ctx, env, o, narrow, hasA, myo, w) {
    var fs = env.fs, rowH = midRowH(fs, narrow, o.compact, o.tight);
    var h = fs * 1.95 + 3 * rowH + (hasA ? Math.max(fs * 1.35, fz(fs * 0.78) * 1.4) : 0) + fs * (o.tight ? 0.2 : 0.5);
    myoLines(ctx, env, myo, w, o.myo).forEach(function (l) { h += myoRowH(fs, l.kind); });
    return h;
  }

  /* 中段：運搬量を決める 3 つの要素（o.compact で 1 行ずつに詰める。o.myo で心筋の行の段階） */
  function drawMiddle(ctx, env, d, snaps, x0, y0, w, narrow, o, myo) {
    var th = env.theme, PK = env.plot, fs = env.fs, st = env.pointer || {};
    var compact = o.compact;
    var rowH = midRowH(fs, narrow, compact, o.tight);
    var sens = cached(st, 'sens', keyOf(d), function () { return sensitivity(d); });
    var a = snaps.length && snaps[0].k === 0 ? snaps[0] : null;
    var dec = a ? cached(st, 'dec', keyOf(d) + '#' + keyOf(a.d) + '#' + d.do2.toFixed(3) + '#' + a.d.do2.toFixed(3), function () { return decompose(a.d, d); }) : null;

    font(ctx, fs * 0.9, 600, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left';
    var head = '運搬量を決める 3 つの要素';
    ctx.fillText(head, x0, y0 + fs * 0.95);
    var hw = tw(ctx, head);
    var formula = '運搬量 ＝ 流量 × 動脈血酸素含量 × 10';
    // 記録 A との比較の列があるときは、その見出しと重ならないよう左へ寄せる
    font(ctx, fs * 0.72, null, false, PK);
    var colHead = a ? tw(ctx, '記録 A から') + fs * 1.2 : 0;
    font(ctx, fs * 0.76, null, false, PK); ctx.fillStyle = th.ink3;
    if (w - hw - fs - colHead > tw(ctx, formula)) { ctx.textAlign = 'right'; ctx.fillText(formula, x0 + w - colHead, y0 + fs * 0.95); }

    var flowLab = d.ecmo > 0.05 ? '全身への流量（補助循環 ' + f1(d.ecmo) + ' を含む）' : '全身への流量';
    var rows = [
      { lab: flowLab, short: '流量', num: f1(d.flow), unit: 'L/分', s: sens && sens.flow, stepT: '1 L/分', verbs: ['増やすと', '減らすと'], a: dec && dec.flow },
      { lab: 'ヘモグロビン', short: 'ヘモグロビン', num: f1(d.hb), unit: 'g/dL', s: sens && sens.hb, stepT: '1 g/dL', verbs: ['上げると', '下げると'], a: dec && dec.hb },
      { lab: '動脈血酸素飽和度', short: '飽和度', num: fin(d.sao2) ? d.sao2.toFixed(0) : '—', unit: '%', s: sens && sens.sao2, stepT: '1%', verbs: ['上げると', '下げると'], a: dec && dec.sao2 }
    ];
    rows.forEach(function (r) {
      r.eff = r.s ? (compact ? (r.s.dir > 0 ? '＋' : '−') + r.stepT + ' で' : r.stepT + ' ' + r.verbs[r.s.dir > 0 ? 0 : 1]) : '';
      r.val = r.s && fin(r.s.dd) ? signed(r.s.dd, 0) : '—';
    });
    // 増え方の棒は 3 つで共通の縮尺
    var sMax = 1;
    rows.forEach(function (r) { if (r.s && fin(r.s.dd)) sMax = Math.max(sMax, Math.abs(r.s.dd)); });
    sMax = PK.autoMax(st, 'sens', sMax * 1.05, 20, 60);

    // 列の幅をそろえる
    var effF = fs * 0.78, valF = fs * 0.92;
    font(ctx, effF, null, false, PK);
    var effW = 0; rows.forEach(function (r) { effW = Math.max(effW, tw(ctx, r.eff)); });
    font(ctx, valF, 600, true, PK);
    var valW = tw(ctx, '＋0000');
    font(ctx, fs * 0.7, null, false, PK);
    var unitW = tw(ctx, ' mL/分');
    font(ctx, fs * 0.86, 600, true, PK);
    var colA = dec ? Math.max(tw(ctx, '＋0000'), (function () { font(ctx, fs * 0.72, null, false, PK); return tw(ctx, '記録 A から'); })()) + fs * 0.8 : 0;

    var top = y0 + fs * 1.5;
    font(ctx, fs * 0.86, null, false, PK);
    var labNeed = 0; rows.forEach(function (r) { labNeed = Math.max(labNeed, tw(ctx, r.lab) + fs * 0.8); });
    var shortNeed = 0; rows.forEach(function (r) { shortNeed = Math.max(shortNeed, tw(ctx, r.short) + fs * 0.6); });
    var labW = narrow ? (compact ? Math.max(fs * 6.2, shortNeed) : 0) : Math.min(Math.max(fs * 10, labNeed), w * 0.4);
    var numW = narrow ? (compact ? Math.max(fs * 4.6, measureNumUnit(ctx, '14.0', 'g/dL', fs, PK) + fs * 0.5) : 0) : Math.max(fs * 5.6, measureNumUnit(ctx, '14.0', 'g/dL', fs, PK) + fs * 0.6);
    if (dec) {
      font(ctx, fs * 0.72, null, false, PK); ctx.fillStyle = th.snaps[0]; ctx.textAlign = 'right';
      ctx.fillText('記録 A から', x0 + w, y0 + fs * 0.95);
    }
    rows.forEach(function (r, i) {
      var base = top + i * rowH + fs * 1.1;
      var effX;
      font(ctx, fs * 0.86, null, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left';
      if (narrow && !compact) {
        var lt = fitText(ctx, r.lab, w * 0.66);
        ctx.fillText(lt, x0, base);
        numUnit(ctx, x0 + tw(ctx, lt) + fs * 0.5, base, r.num, r.unit, fs * 1.0, th.ink, PK, th.ink2);
        base += Math.max(fs * 1.3, fz(fs) * 1.25);
        effX = x0;
      } else {
        ctx.fillText(fitText(ctx, compact && narrow ? r.short : r.lab, labW - fs * 0.4), x0, base);
        numUnit(ctx, x0 + labW, base, r.num, r.unit, fs * 1.0, th.ink, PK, th.ink2);
        effX = x0 + labW + numW;
      }
      if (r.s && fin(r.s.dd)) {
        font(ctx, effF, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'left';
        ctx.fillText(r.eff, effX, base);
        var trackL = effX + effW + fs * 0.6;
        var trackR = x0 + w - colA - valW - unitW - fs * 0.5;
        var vx = trackR + fs * 0.5 + valW;
        if (trackR - trackL > fs * 2) {
          var bw = (trackR - trackL) * Math.min(1, Math.abs(r.s.dd) / sMax);
          ctx.fillStyle = th.ink3; ctx.globalAlpha = 0.16;
          ctx.fillRect(trackL, base - fs * 0.62, trackR - trackL, fs * 0.5);
          ctx.globalAlpha = 1; ctx.fillStyle = th.ink2;
          ctx.fillRect(trackL, base - fs * 0.62, Math.max(1.5, bw), fs * 0.5);
        } else vx = effX + effW + fs * 0.5 + valW;
        font(ctx, valF, 600, true, PK); ctx.fillStyle = th.ink; ctx.textAlign = 'right';
        ctx.fillText(r.val, vx, base);
        font(ctx, fs * 0.7, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'left';
        if (vx + tw(ctx, ' mL/分') <= x0 + w - colA + fs * 0.2) ctx.fillText(' mL/分', vx, base);
      }
      if (dec && fin(r.a)) {
        font(ctx, fs * 0.86, 600, true, PK); ctx.fillStyle = th.snaps[0]; ctx.textAlign = 'right';
        ctx.fillText(signed(r.a, 0), x0 + w, base);
      }
    });
    var yy = top + rows.length * rowH;
    if (dec) {
      var tf = fz(fs * 0.78);
      font(ctx, tf, null, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'right';
      var totT = '記録 A からの運搬量の差 ' + signed(dec.total, 0) + ' mL/分（3 つの寄与の和）';
      if (tw(ctx, totT) > w) totT = '記録 A からの差 ' + signed(dec.total, 0) + ' mL/分';
      ctx.fillText(fitText(ctx, totT, w), x0 + w, yy + tf * 1.05);
      yy += Math.max(fs * 1.35, tf * 1.4);
    }
    // 心筋への供給の目安（冠灌流圧・心内膜下の需給の比と目安・補正した値）
    var lines = myoLines(ctx, env, myo, w, o.myo);
    var ly = yy;
    lines.forEach(function (l) {
      var h = myoRowH(fs, l.kind);
      var my = ly + h * 0.72;
      ly += h;
      if (l.kind === 'note') {
        font(ctx, fs * 0.74, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'left';
        ctx.fillText(l.t, x0 + fs * 0.8, my);
        return;
      }
      var valCol = l.low ? th.caution : th.ink2;
      var vw = measureNumUnit(ctx, l.val, l.unit, fs * 0.9, PK);
      var stW = 0;
      if (l.status) { font(ctx, fs * 0.78, 600, false, PK); stW = tw(ctx, l.status) + fs * 0.7 + (l.low ? fz(fs * 0.78) * 1.05 : 0); }
      font(ctx, fs * 0.78, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'left';
      var room = w - vw - stW - fs * 0.5;
      var lab = l.full && tw(ctx, l.lab) <= room ? l.lab : l.short;
      var lt = fitText(ctx, lab, Math.max(fs * 2, room));
      ctx.fillText(lt, x0, my);
      var ex = numUnit(ctx, x0 + tw(ctx, lt) + fs * 0.5, my, l.val, l.unit, fs * 0.9, valCol, PK, th.ink3);
      if (l.status) {
        var sx2 = ex + fs * 0.7;
        if (l.low) sx2 += warnMark(ctx, sx2, my, fs * 0.78, th.caution) + fz(fs * 0.78) * 0.25;
        font(ctx, fs * 0.78, 600, false, PK); ctx.fillStyle = l.low ? th.caution : th.ink3; ctx.textAlign = 'left';
        if (sx2 + tw(ctx, l.status) <= x0 + w) ctx.fillText(l.status, sx2, my);
      }
    });
  }

  /* 下段：運搬量と消費量の関係（需要を一定にしたとき）。横軸の左右の端は geo（上の帯と同じ）。戻り値は PK.plot の結果。 */
  function drawCurve(ctx, env, d, snaps, geo, W, H) {
    var th = env.theme, PK = env.plot, fs = env.fs, lw = env.lw, st = env.pointer || {};
    var xMax = geo.xMax, yMax = geo.yMax;
    // 需要と上限が同じ記録は、同じ線になるので 1 本にまとめる（いまと同じなら描かない）
    function sameCurve(a, b) { return Math.abs((a.demand || 0) - (b.demand || 0)) < 0.5 && Math.abs((a.erMax || 0) - (b.erMax || 0)) < 1e-4; }
    var groups = [];
    snaps.forEach(function (x) {
      if (sameCurve(x.d, d)) return;
      var g = null;
      groups.forEach(function (q) { if (!g && sameCurve(q.d, x.d)) g = q; });
      if (g) g.names.push(x.s.name); else groups.push({ d: x.d, k: x.k, names: [x.s.name] });
    });
    var legend = [
      { text: '需要を一定にしたときの消費量', color: th.ink, lw: lw * 1.5 },
      { text: 'いま', color: th.eq, marker: 'dot' }
    ];
    snaps.forEach(function (x) { legend.push({ text: '記録 ' + x.s.name, color: th.snaps[x.k], marker: 'square' }); });
    // 縦軸の名前は縦に書くので、図が低いときは短い形にする（はみ出さないように）
    var yLab = Y_LABEL;
    ctx.save(); font(ctx, fs * 0.95, null, false, PK);
    var plotHguess = H - fs * 5.5;
    if (tw(ctx, yLab) > plotHguess) yLab = '消費量（mL/分）';
    if (tw(ctx, yLab) > plotHguess) yLab = 'mL/分';
    ctx.restore();
    var p = PK.plot(ctx, {
      w: W, h: H, theme: th, fs: fs, lw: lw, padLeft: geo.x0,
      x: { min: 0, max: xMax, label: X_LABEL, short: 'mL/分' },
      y: { min: 0, max: yMax, label: yLab, short: 'mL/分' },
      legend: legend, legendPos: 'top'
    });
    if (!p) return null;
    var pts = cached(st, 'curve', keyOf(d) + '#' + xMax, function () { return supplyCurve(d, xMax, 60); });
    p.clip();
    // 供給依存の範囲（臨界より左）
    if (d.crit != null && d.crit > 0) {
      p.band('x', 0, Math.min(d.crit, xMax), { color: th.danger, alpha: d.limited ? 0.1 : 0.05 });
    }
    groups.forEach(function (g) {
      var sp = cached(st, 'curveS' + g.k, keyOf(g.d) + '#' + xMax, function () { return supplyCurve(g.d, xMax, 60); });
      g.pts = sp;
      if (sp) p.line(sp, { color: th.snaps[g.k], dash: PK.SNAP_DASH[g.k], lw: lw * 1.0 });
    });
    if (pts) p.line(pts, { color: th.ink, lw: lw * 1.5 });
    // 需要の高さ
    if (fin(d.demand)) p.rule('y', d.demand, { color: th.aux, dash: [2, 4], lw: 1 });
    // 記録の点
    snaps.forEach(function (x) {
      if (fin(x.d.vo2)) p.dot(x.d.do2, x.d.vo2, { color: th.snaps[x.k], r: lw * 1.7, shape: 'square' });
    });
    var hasCrit = d.crit != null && d.crit > 0 && d.crit <= xMax && fin(d.demand);
    // 臨界の点
    if (hasCrit) p.dot(d.crit, d.demand, { color: th.ink2, r: lw * 1.6, shape: 'diamond' });
    // いまの点
    if (fin(d.vo2)) p.dot(d.do2, d.vo2, { color: d.limited ? th.danger : th.eq, r: lw * 2.3 });
    p.unclip();

    // 注記：いま（最優先）→ 臨界 → 記録の名前 → 線の名前（入るときだけ）。印の上には置かない。
    var mk = function (xv, yv, r) { var cx = p.X(xv), cy = p.Y(yv); return { x: cx - r, y: cy - r, w: r * 2, h: r * 2 }; };
    if (hasCrit) p.avoid(mk(d.crit, d.demand, lw * 1.6 + 3));
    if (fin(d.vo2)) p.avoid(mk(d.do2, d.vo2, lw * 2.3 + 2));
    snaps.forEach(function (x) { if (fin(x.d.vo2)) p.avoid(mk(x.d.do2, x.d.vo2, lw * 1.7 + 2)); });
    // 線の平らな部分（いまと記録）も避ける：札で線を隠さない
    var flat = function (dd) {
      if (!fin(dd.demand) || !fin(dd.crit) || dd.demand > yMax) return null;
      var xa = p.X(Math.min(dd.crit, xMax)), yv = p.Y(dd.demand);
      return { x: xa, y: yv - 2, w: Math.max(0, p.x1 - xa), h: 4 };
    };
    groups.forEach(function (g) { p.avoid(flat(g.d)); });
    if (fin(d.vo2)) {
      // 平らな部分では線の上か下に（線を札で隠さない）。斜めの部分では左右に。
      p.note(d.do2, d.vo2, 'いま ' + f0(d.do2) + '・' + f0(d.vo2), { color: d.limited ? th.danger : th.ink, weight: 600, box: true,
        anchor: d.limited ? ['left', 'right', 'above', 'below'] : ['above', 'below', 'left', 'right'] });
    }
    if (hasCrit) {
      var ct = '臨界 ' + f0(d.crit) + ' mL/分（摂取率の上限 ' + (d.erMax * 100).toFixed(0) + '%。モデルの仮定）';
      p.ctx.save(); font(p.ctx, fs * 0.8, null, false, PK);
      if (tw(p.ctx, ct) > (p.x1 - p.x0) * 0.62) ct = '臨界 ' + f0(d.crit) + '（モデルの仮定）';
      if (tw(p.ctx, ct) > (p.x1 - p.x0) * 0.62) ct = '臨界 ' + f0(d.crit);
      var critY = p.y0 - p.y1 > fs * 10 ? d.demand * 0.55 : d.demand * 0.3;
      p.ctx.restore();
      p.note(d.crit, critY, ct, { color: th.ink2, size: fs * 0.8, box: true, anchor: ['right', 'left'] });
    }
    snaps.forEach(function (x) {
      if (fin(x.d.vo2)) p.note(x.d.do2, x.d.vo2, x.s.name, { color: th.snaps[x.k], weight: 600, box: true, anchor: ['above', 'below', 'right', 'left'] });
    });
    // まとめた記録の線の名前（平らな部分の右端。重なるなら出さない）
    groups.forEach(function (g) {
      if (!fin(g.d.demand) || g.d.demand > yMax) return;
      var gt = g.names.join('・') + ' の需要 ' + f0(g.d.demand), gf = fz(fs * 0.8);
      p.ctx.save(); font(p.ctx, gf, 600, false, PK); var gw = tw(p.ctx, gt) + gf * 0.6; p.ctx.restore();
      // 右端に寄せる（札の右端が図の右端に収まる位置）
      p.note(p.invX(p.x1 - gw / 2 - 2), g.d.demand, gt, { color: th.snaps[g.k], size: gf, weight: 600, anchor: ['above', 'below'], optional: true });
    });
    if (hasCrit) {
      var plateauX = Math.min(xMax * 0.96, Math.max(d.crit * 1.05, (d.crit + xMax) / 2));
      p.note(plateauX, d.demand, '需要どおり ' + f0(d.demand), { color: th.ink2, size: fs * 0.8, anchor: ['above', 'below'], optional: true });
      // 帯の名前（低い図では出さない。薄い色の帯と、上の札で読める）
      if (p.y0 - p.y1 > fs * 10) p.note(Math.min(d.crit, xMax) * 0.45, Math.min(d.crit, xMax) * 0.45 * d.erMax * 0.5, '供給依存', { color: th.danger, size: fs * 0.82, weight: 600, anchor: 'above', optional: true });
    }
    p.done();
    return p;
  }


  function describe(env) {
    var d = readO2(env.store);
    if (!d) return '酸素の値はまだありません';
    var s = '酸素運搬量 ' + f0(d.do2) + ' mL/分、消費量 ' + f0(d.vo2) + ' mL/分、摂取率 '
      + (d.er != null ? (d.er * 100).toFixed(0) : '—') + '%、混合静脈血酸素飽和度 '
      + (d.svo2 != null ? d.svo2.toFixed(0) : '—') + '%。';
    s += d.limited ? '供給依存。不足 ' + f0(d.deficit) + ' mL/分' : '需要を満たしている';
    return s;
  }

  var C = window.HemoContent && window.HemoContent.readings && window.HemoContent.readings.oxygen;
  App.registerView({
    id: 'oxygen',
    name: '酸素の需給',
    group: '全体',
    kind: 'canvas',
    controls: [
      { id: 'show', type: 'segment', label: '表示する部分', value: 'all',
        options: [{ value: 'all', label: 'すべて' }, { value: 'bars', label: '帯と要素' }, { value: 'curve', label: '関係の図' }] }
    ],
    reading: C || {
      simple: '帯の全体が 1 分間に体へ届く酸素の量、濃い部分が使われる量、残りが静脈へ戻る分です。'
        + '届く量が減っても、体は取り出す割合を上げてしばらくは間に合わせますが、取り出せる割合には上限があります。',
      precise: '酸素運搬量 ＝ 全身への流量 × 動脈血酸素含量 × 10。消費量 ＝ 流量 ×（動脈と混合静脈血の含量の差）× 10（Fick の式）。'
        + '摂取率が上限に達すると、消費量は運搬量に比例して下がります（供給依存）。上限の値はモデルの仮定です。',
      axes: [
        { name: '帯', text: '長さが酸素運搬量、濃い部分が酸素消費量です。' },
        { name: '下の図', text: '横軸が酸素運搬量、縦軸が酸素消費量（どちらも mL/分）。' }
      ]
    },
    describe: describe,
    draw: draw,
    // 試験と点検のための内部の道具（画面は使わない）
    debug: { readO2: readO2, sensitivity: sensitivity, decompose: decompose, supplyCurve: supplyCurve }
  });
})();
