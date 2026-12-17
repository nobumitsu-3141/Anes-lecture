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
 * 読むのは store.o2（HemoO2.compute の結果＋入力 hb・sao2・vo2）、store.cycle（補助循環の流量）、
 * env.beat.cpp（冠灌流圧の目安）。境目（erMax・do2Critical）は計算の値をそのまま使い、図に数値を書かない。
 * 図に書く正常値は、文献確認で確かめられたものだけ（混合静脈血酸素飽和度 65〜75%）。
 * 値が無いとき（null・undefined）は、その部分を描かない。
 */
(function () {
  'use strict';
  var App = window.HemoApp;
  if (!App || !App.registerView) return;

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function O2() { return (window.HemoO2 && typeof window.HemoO2.compute === 'function') ? window.HemoO2 : null; }
  function f0(v) { return fin(v) ? Math.round(v).toLocaleString('ja-JP') : '—'; }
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

  function font(ctx, size, weight, mono, PK) {
    ctx.font = (weight ? weight + ' ' : '') + size + 'px ' + (mono ? PK.FONT_NUM : PK.FONT_UI);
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
  function badge(ctx, x, y, text, size, color, th, PK, alignRight) {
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

  /* ---------- 描画 ---------- */

  function emptyMessage(ctx, env, text) {
    var th = env.theme, PK = env.plot;
    ctx.fillStyle = th.paper; ctx.fillRect(0, 0, env.w, env.h);
    font(ctx, env.fs, null, false, PK);
    ctx.fillStyle = th.ink3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(fitText(ctx, text, env.w - env.fs * 2), env.w / 2, env.h / 2);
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

    var narrow = W < fs * 36;
    var myo = myocardial(env.beat);
    var hasA = !!(snaps.length && snaps[0].k === 0);

    var show = (env.opts && env.opts.show) || 'all';
    if (show === 'curve') {
      // 関係の図だけ：上に 1 行の要約（数値と状態）
      var yh = summaryLine(ctx, env, d, pad, pad, W - pad * 2);
      ctx.save(); ctx.translate(0, yh);
      drawCurve(ctx, env, d, snaps, xMax, W, H - yh);
      ctx.restore(); ctx.restore();
      return;
    }

    var y = drawTop(ctx, env, d, snaps, xMax, pad, pad, W - pad * 2, narrow);
    rule(ctx, th, pad, W - pad, y);
    // 中段：残りの高さが足りないときは 1 行ずつに詰める
    var botMin = Math.max(fs * 11, 150);
    var full = midHeight(fs, narrow, false, hasA, myo.length);
    var compact = H - y - full - pad < botMin;
    var midH = compact ? midHeight(fs, narrow, true, hasA, myo.length) : full;
    drawMiddle(ctx, env, d, snaps, pad, y + fs * 0.45, W - pad * 2, narrow, compact, myo);
    y += midH;
    if (show === 'bars') { /* 帯と 3 つの要素だけ */ }
    else if (H - y - pad * 0.5 >= Math.max(fs * 9, 110)) {
      rule(ctx, th, pad, W - pad, y);
      ctx.save();
      ctx.translate(0, y + fs * 0.2);
      drawCurve(ctx, env, d, snaps, xMax, W, H - y - fs * 0.2);
      ctx.restore();
    } else if (!env.exporting && H - y > fs * 1.6) {
      // 下の図が入らないとき：どこで見られるかを知らせる
      font(ctx, fs * 0.76, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'left';
      ctx.fillText(fitText(ctx, '運搬量と消費量の関係の図は、見出しの「関係の図」か「大きく表示」で見られます', W - pad * 2), pad, Math.min(H - fs * 0.5, y + fs * 1.2));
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
    var lines = 1;
    items.forEach(function (it) {
      font(ctx, fs * 0.8, null, false, PK);
      var lw0 = tw(ctx, it[0] + ' ');
      var need = lw0 + measureNumUnit(ctx, it[1], it[2], fs * 1.05, PK) + fs * 1.0;
      if (x > x0 && x + need > x0 + w) { x = x0; base += fs * 1.5; lines++; }
      font(ctx, fs * 0.8, null, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left';
      ctx.fillText(it[0] + ' ', x, base);
      x = numUnit(ctx, x + lw0, base, it[1], it[2], fs * 1.05, d.limited && it[0] !== '運搬量' ? th.danger : th.ink, PK, th.ink3) + fs * 1.0;
    });
    var st = d.limited ? '供給依存　不足 ' + f0(d.deficit) + ' mL/分' : '需要を満たしている';
    font(ctx, fs * 0.78, 600, false, PK);
    var bw = tw(ctx, st) + fs * 0.78 * 1.2;
    if (x + bw > x0 + w) { x = x0; base += fs * 1.6; }
    badge(ctx, x, base - fs * 1.0, st, fs * 0.78, d.limited ? th.danger : th.good, th, PK, false);
    return base + fs * 0.7;
  }

  function rule(ctx, th, xa, xb, y) {
    ctx.strokeStyle = th.grid; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(xa, Math.round(y) + 0.5); ctx.lineTo(xb, Math.round(y) + 0.5); ctx.stroke();
  }

  function myocardial(b) {
    var out = [];
    if (!b) return out;
    if (fin(b.cpp)) out.push({ lab: '心筋への供給の目安：冠灌流圧（拡張期血圧 − 左室拡張末期圧）', short: '冠灌流圧の目安', val: b.cpp.toFixed(0), unit: 'mmHg' });
    MYO_EXTRA.forEach(function (m) {
      for (var i = 0; i < m.keys.length; i++) {
        var v = b[m.keys[i]];
        if (fin(v)) { out.push({ lab: m.lab, short: m.short, val: v.toFixed(m.d), unit: m.unit }); break; }
      }
    });
    return out;
  }


  /* 上段：運搬量の帯（うち消費量を塗る）と、摂取率・混合静脈血酸素飽和度。戻り値は使った下端の y。 */
  function drawTop(ctx, env, d, snaps, xMax, x0, y0, w, narrow) {
    var th = env.theme, PK = env.plot, fs = env.fs, lw = env.lw;
    var limited = d.limited, bad = th.danger;
    var norm = svo2Normal();
    var svLow = d.svo2 != null && d.svo2 < norm[0];
    var metrics = [
      { lab: '酸素摂取率', num: d.er != null ? (d.er * 100).toFixed(0) : '—', unit: '%', color: limited ? bad : th.ink,
        sub: d.erMax != null ? '上限 ' + (d.erMax * 100).toFixed(0) + '%（モデルの仮定）' : '' },
      { lab: '混合静脈血酸素飽和度', num: d.svo2 != null ? d.svo2.toFixed(0) : '—', unit: '%',
        color: limited ? bad : svLow ? th.caution : th.ink,
        sub: '正常 ' + norm[0] + '〜' + norm[1] + '%' + (svLow ? '（低い）' : '') }
    ];
    var big = fs * (narrow ? 1.7 : 2.0);
    var subF = fs * 0.74;

    // 大きな数字の塊を 1 つ描く。戻り値は下端の y。
    function metric(m, mx, my, colW) {
      font(ctx, fs * 0.82, null, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left';
      ctx.fillText(fitText(ctx, m.lab, colW), mx, my + fs * 0.85);
      var base = my + fs * 0.9 + big * 0.92;
      numUnit(ctx, mx, base, m.num, m.unit, big, m.color, PK, th.ink2);
      var nw = measureNumUnit(ctx, m.num, m.unit, big, PK);
      if (!m.sub) return base + fs * 0.4;
      font(ctx, subF, null, false, PK); ctx.fillStyle = th.ink3;
      if (nw + fs * 0.6 + tw(ctx, m.sub) <= colW) { ctx.fillText(m.sub, mx + nw + fs * 0.6, base); return base + fs * 0.45; }
      ctx.fillText(fitText(ctx, m.sub, colW), mx, base + fs * 1.05);
      return base + fs * 1.4;
    }

    var barX = x0, barW = w, yy = y0, rightEnd = y0;
    if (narrow) {
      var colW = (w - fs * 0.6) / 2;
      metrics.forEach(function (m, i) { rightEnd = Math.max(rightEnd, metric(m, x0 + i * (colW + fs * 0.6), y0, colW)); });
      yy = rightEnd + fs * 0.25;
    } else {
      var colW2 = Math.min(fs * 15, w * 0.36);
      barW = w - colW2 - fs * 1.4;
      var cx = x0 + w - colW2, my = y0;
      metrics.forEach(function (m) { my = metric(m, cx, my, colW2) + fs * 0.35; });
      rightEnd = my;
      ctx.strokeStyle = th.grid; ctx.lineWidth = 1;
      var vx = Math.round(cx - fs * 0.7) + 0.5;
      ctx.beginPath(); ctx.moveTo(vx, y0); ctx.lineTo(vx, rightEnd - fs * 0.3); ctx.stroke();
    }

    // 見出しの行：酸素運搬量（大きく）と状態の札
    var headY = yy + fs * 1.45;
    font(ctx, fs * 0.92, 600, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left';
    var labT = '酸素運搬量';
    ctx.fillText(labT, barX, headY);
    var endX = numUnit(ctx, barX + tw(ctx, labT) + fs * 0.5, headY + fs * 0.12, f0(d.do2), 'mL/分', fs * 1.45, th.ink, PK, th.ink2);
    var stText = limited ? '供給依存　不足 ' + f0(d.deficit) + ' mL/分' : '需要を満たしている';
    var stColor = limited ? bad : th.good;
    var bfs = fs * 0.82;
    font(ctx, bfs, 600, false, PK);
    var bw = tw(ctx, stText) + bfs * 1.2;
    if (endX + fs + bw <= barX + barW) badge(ctx, barX + barW, headY - fs * 1.15, stText, bfs, stColor, th, PK, true);
    else { badge(ctx, barX, headY + fs * 0.55, stText, bfs, stColor, th, PK, false); headY += bfs * 1.7 + fs * 0.55; }
    if (!limited && fin(d.crit) && d.do2 > d.crit) {
      // 余裕（臨界の運搬量までの距離）を小さく
      font(ctx, fs * 0.74, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'right';
      var mt = '臨界まで あと ' + f0(d.do2 - d.crit) + ' mL/分';
      if (endX + fs + bw <= barX + barW && headY + fs * 0.05 > 0) { /* 札の下は帯の上に重なるので書かない */ }
      void mt;
    }
    if (d.provisional) {
      font(ctx, fs * 0.74, null, false, PK); ctx.fillStyle = th.caution; ctx.textAlign = 'left';
      ctx.fillText('仮の値（Fick の式だけ）', barX, headY + fs * 1.0); headY += fs * 1.0;
    }

    // 記録があるときは、帯の左に名前の列を作る（いま・記録 A…）。帯はすべてこの列の右から同じ縮尺で描く。
    var snapLabs = snaps.map(function (x) {
      return (narrow ? x.s.name : '記録 ' + x.s.name) + ' ' + f0(x.d.do2);
    });
    var labColW = 0;
    if (snaps.length) {
      font(ctx, fs * 0.74, 600, false, PK);
      labColW = tw(ctx, 'いま');
      snapLabs.forEach(function (t) { labColW = Math.max(labColW, tw(ctx, t)); });
      labColW += fs * 0.6;
      barX += labColW; barW -= labColW;
    }

    // 帯（いちばん外の枠が横軸の全体。目盛りは下段の図と同じ縮尺）
    var bY = headY + fs * 0.75, bH = fs * 1.75;
    if (labColW) {
      font(ctx, fs * 0.74, 600, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('いま', barX - labColW, bY + bH / 2);
      ctx.textBaseline = 'alphabetic';
    }
    var sx = function (v) { return barX + Math.max(0, Math.min(1, v / xMax)) * barW; };
    var xD = sx(d.do2), xV = sx(d.vo2 || 0);
    ctx.save();
    ctx.strokeStyle = th.grid; ctx.lineWidth = 1;
    ctx.strokeRect(barX + 0.5, bY + 0.5, barW - 1, bH - 1);
    var step = PK.niceStep(xMax, Math.max(2, Math.floor(barW / (fs * 5))));
    for (var v = step; v < xMax - 1e-6; v += step) {
      var tx = Math.round(sx(v)) + 0.5;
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

    // 帯の下の注記：取り出せる上限、需要と不足分
    var notes = [];
    if (d.erMax != null) {
      var xE = sx(d.erMax * d.do2);
      ctx.save(); ctx.strokeStyle = th.ink; ctx.lineWidth = Math.max(1.4, lw * 0.8); ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(xE, bY - fs * 0.3); ctx.lineTo(xE, below + fs * 0.3); ctx.stroke(); ctx.restore();
      notes.push({ x: xE, t: '取り出せる上限 ' + (d.erMax * 100).toFixed(0) + '%', c: th.ink2 });
    }
    var yRow = below + fs * 0.3;
    if (limited && fin(d.demand)) {
      var xQ = sx(d.demand);
      hatch(ctx, xV, below + fs * 0.15, Math.max(2, xQ - xV), fs * 0.55, bad, Math.max(1, lw * 0.5));
      ctx.save(); ctx.strokeStyle = bad; ctx.lineWidth = Math.max(1.4, lw * 0.8);
      ctx.beginPath(); ctx.moveTo(xQ, bY - fs * 0.3); ctx.lineTo(xQ, below + fs * 0.75); ctx.stroke(); ctx.restore();
      notes.push({ x: xQ, t: '需要 ' + f0(d.demand), c: bad, w: 600 });
      yRow = below + fs * 0.75;
    }
    // 左から順に、重ならないよう段を下げて置く
    notes.sort(function (a, b) { return a.x - b.x; });
    var rowsR = [], nf = fs * 0.78;
    notes.forEach(function (n) {
      font(ctx, nf, n.w || null, false, PK);
      var wT = tw(ctx, n.t);
      var lx = Math.max(barX, Math.min(n.x - wT / 2, barX + barW - wT));
      var r = 0;
      while (rowsR[r] != null && lx < rowsR[r] + fs * 0.6) r++;
      rowsR[r] = lx + wT;
      ctx.fillStyle = n.c; ctx.textAlign = 'left';
      ctx.fillText(n.t, lx, yRow + fs * 0.95 + r * fs * 1.1);
    });
    var yAfter = yRow + (rowsR.length ? fs * 0.95 + (rowsR.length - 1) * fs * 1.1 : 0);
    if (spill.length) {
      font(ctx, fs * 0.78, 600, false, PK);
      yAfter += fs * 1.2;
      var sxp = barX;
      spill.forEach(function (sp) { ctx.fillStyle = sp.c; ctx.textAlign = 'left'; ctx.fillText(sp.t, sxp, yAfter); sxp += tw(ctx, sp.t) + fs * 0.9; });
      font(ctx, fs * 0.74, null, false, PK); ctx.fillStyle = th.ink3; ctx.fillText('（mL/分）', sxp - fs * 0.5, yAfter);
    }

    // 記録 A・B・C：同じ縮尺の細い帯（色と線種で区別）
    var yS = yAfter + fs * 0.55;
    snaps.forEach(function (x, j) {
      var col = th.snaps[x.k], dash = PK.SNAP_DASH[x.k], sh = fs * 0.55;
      var xs1 = sx(x.d.do2), xv1 = sx(x.d.vo2 || 0);
      ctx.save();
      ctx.fillStyle = col; ctx.globalAlpha = 0.4;
      ctx.fillRect(barX, yS, xv1 - barX, sh);
      ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.3, lw * 0.75); ctx.setLineDash(dash);
      ctx.strokeRect(barX + 0.5, yS + 0.5, Math.max(0, xs1 - barX - 1), sh - 1);
      ctx.restore();
      font(ctx, fs * 0.74, 600, false, PK); ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(snapLabs[j], barX - labColW, yS + sh / 2 + 0.5);
      // 供給依存だった記録は、帯の右に札の文字を添える（入るときだけ）
      if (x.d.limited) {
        font(ctx, fs * 0.7, 600, false, PK); ctx.fillStyle = th.danger;
        if (xs1 + fs * 0.4 + tw(ctx, '供給依存') <= barX + barW) ctx.fillText('供給依存', xs1 + fs * 0.4, yS + sh / 2 + 0.5);
      }
      ctx.textBaseline = 'alphabetic';
      yS += fs * 0.95;
    });
    var leftEnd = yS + fs * 0.15;
    return Math.max(leftEnd, rightEnd) + fs * 0.2;
  }

  function midHeight(fs, narrow, compact, hasA, nMyo) {
    var rowH = compact ? fs * 1.5 : narrow ? fs * 2.55 : fs * 1.75;
    return fs * 1.95 + 3 * rowH + (hasA ? fs * 1.35 : 0) + nMyo * fs * 1.35 + fs * 0.5;
  }

  /* 中段：運搬量を決める 3 つの要素 */
  function drawMiddle(ctx, env, d, snaps, x0, y0, w, narrow, compact, myo) {
    var th = env.theme, PK = env.plot, fs = env.fs, st = env.pointer || {};
    var rowH = compact ? fs * 1.5 : narrow ? fs * 2.55 : fs * 1.75;
    var sens = cached(st, 'sens', keyOf(d), function () { return sensitivity(d); });
    var a = snaps.length && snaps[0].k === 0 ? snaps[0] : null;
    var dec = a ? cached(st, 'dec', keyOf(d) + '#' + keyOf(a.d) + '#' + d.do2.toFixed(3) + '#' + a.d.do2.toFixed(3), function () { return decompose(a.d, d); }) : null;

    font(ctx, fs * 0.9, 600, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left';
    var head = '運搬量を決める 3 つの要素';
    ctx.fillText(head, x0, y0 + fs * 0.95);
    var hw = tw(ctx, head);
    font(ctx, fs * 0.76, null, false, PK); ctx.fillStyle = th.ink3;
    var formula = '運搬量 ＝ 流量 × 動脈血酸素含量 × 10';
    // 記録 A との比較の列があるときは、その見出しと重ならないよう左へ寄せる
    font(ctx, fs * 0.72, null, false, PK);
    var colHead = a ? tw(ctx, '記録 A から') + fs * 1.2 : 0;
    font(ctx, fs * 0.76, null, false, PK);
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
    var labW = narrow ? (compact ? fs * 6.2 : 0) : Math.min(Math.max(fs * 10, labNeed), w * 0.4);
    var numW = narrow ? (compact ? fs * 4.6 : 0) : fs * 5.6;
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
        base += fs * 1.3;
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
        ctx.fillText(' mL/分', vx, base);
      }
      if (dec && fin(r.a)) {
        font(ctx, fs * 0.86, 600, true, PK); ctx.fillStyle = th.snaps[0]; ctx.textAlign = 'right';
        ctx.fillText(signed(r.a, 0), x0 + w, base);
      }
    });
    var yy = top + rows.length * rowH;
    if (dec) {
      font(ctx, fs * 0.78, null, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'right';
      var totT = '記録 A からの運搬量の差 ' + signed(dec.total, 0) + ' mL/分（3 つの寄与の和）';
      ctx.fillText(fitText(ctx, totT, w), x0 + w, yy + fs * 0.85);
      yy += fs * 1.35;
    }
    myo.forEach(function (m, i) {
      var my = yy + fs * 0.95 + i * fs * 1.35;
      var vw = measureNumUnit(ctx, m.val, m.unit, fs * 0.9, PK);
      font(ctx, fs * 0.78, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'left';
      var lab = tw(ctx, m.lab) + vw + fs * 0.8 <= w ? m.lab : m.short;
      var lt = fitText(ctx, lab, w - vw - fs * 0.8);
      ctx.fillText(lt, x0, my);
      numUnit(ctx, x0 + tw(ctx, lt) + fs * 0.5, my, m.val, m.unit, fs * 0.9, th.ink2, PK, th.ink3);
    });
  }

  /* 下段：運搬量と消費量の関係（需要を一定にしたとき） */
  function drawCurve(ctx, env, d, snaps, xMax, W, H) {
    var th = env.theme, PK = env.plot, fs = env.fs, lw = env.lw, st = env.pointer || {};
    var yNeed = Math.max(d.demand || 0, d.vo2 || 0);
    snaps.forEach(function (x) { yNeed = Math.max(yNeed, x.d.demand || 0, x.d.vo2 || 0); });
    var yMax = PK.autoMax(st, 'vo2', yNeed * 1.3, 50, 300);
    var legend = [
      { text: '需要を一定にしたときの消費量', color: th.ink, lw: lw * 1.5 },
      { text: 'いま', color: th.eq, marker: 'dot' }
    ];
    snaps.forEach(function (x) { legend.push({ text: '記録 ' + x.s.name, color: th.snaps[x.k], marker: 'square' }); });
    var p = PK.plot(ctx, {
      w: W, h: H, theme: th, fs: fs, lw: lw,
      x: { min: 0, max: xMax, label: '酸素運搬量（mL/分）' },
      y: { min: 0, max: yMax, label: '酸素消費量（mL/分）' },
      legend: legend, legendPos: 'top'
    });
    if (!p) return;
    var pts = cached(st, 'curve', keyOf(d) + '#' + xMax, function () { return supplyCurve(d, xMax, 60); });
    p.clip();
    // 供給依存の範囲（臨界より左）
    if (d.crit != null && d.crit > 0) {
      p.band('x', 0, Math.min(d.crit, xMax), { color: th.danger, alpha: d.limited ? 0.1 : 0.05 });
    }
    // 記録の曲線（需要や上限が違うときだけ見分けがつく。線種で区別）
    snaps.forEach(function (x) {
      if (Math.abs((x.d.demand || 0) - (d.demand || 0)) < 0.5 && Math.abs((x.d.erMax || 0) - (d.erMax || 0)) < 1e-4) return;
      var sp = cached(st, 'curveS' + x.k, keyOf(x.d) + '#' + xMax, function () { return supplyCurve(x.d, xMax, 60); });
      if (sp) p.line(sp, { color: th.snaps[x.k], dash: PK.SNAP_DASH[x.k], lw: lw * 1.0 });
    });
    if (pts) p.line(pts, { color: th.ink, lw: lw * 1.5 });
    // 需要の高さ
    if (fin(d.demand)) p.rule('y', d.demand, { color: th.aux, dash: [2, 4], lw: 1 });
    // 記録の点
    snaps.forEach(function (x) {
      if (fin(x.d.vo2)) p.dot(x.d.do2, x.d.vo2, { color: th.snaps[x.k], r: lw * 1.7, shape: 'square' });
    });
    // 臨界の点
    if (d.crit != null && d.crit > 0 && d.crit <= xMax && fin(d.demand)) {
      p.dot(d.crit, d.demand, { color: th.ink2, r: lw * 1.6, shape: 'diamond' });
    }
    // いまの点
    if (fin(d.vo2)) p.dot(d.do2, d.vo2, { color: d.limited ? th.danger : th.eq, r: lw * 2.3 });
    p.unclip();

    // 注記（重ならない位置に）
    if (fin(d.vo2)) {
      p.note(d.do2, d.vo2, 'いま ' + f0(d.do2) + '・' + f0(d.vo2), { color: d.limited ? th.danger : th.ink, weight: 600, box: true });
    }
    if (d.crit != null && d.crit > 0 && d.crit <= xMax && fin(d.demand)) {
      var ct = '臨界 ' + f0(d.crit) + ' mL/分（摂取率の上限 ' + (d.erMax * 100).toFixed(0) + '%。モデルの仮定）';
      p.ctx.save(); font(p.ctx, fs * 0.8, null, false, PK);
      if (tw(p.ctx, ct) > (p.x1 - p.x0) * 0.62) ct = '臨界 ' + f0(d.crit) + '（モデルの仮定）';
      var critY = p.y0 - p.y1 > fs * 10 ? d.demand * 0.55 : d.demand * 0.3;
      p.ctx.restore();
      p.note(d.crit, critY, ct, { color: th.ink2, size: fs * 0.8, box: true });
      // 帯の名前（低い図では、ほかの注記と重なるので出さない。薄い色の帯と、上の札で読める）
      if (p.y0 - p.y1 > fs * 10) p.note(Math.min(d.crit, xMax) * 0.45, Math.min(d.crit, xMax) * 0.45 * d.erMax * 0.5, '供給依存', { color: th.danger, size: fs * 0.82, weight: 600, anchor: 'above' });
      var plateauX = Math.min(xMax * 0.96, Math.max(d.crit * 1.05, (d.crit + xMax) / 2));
      p.note(plateauX, d.demand, '需要どおり ' + f0(d.demand), { color: th.ink2, size: fs * 0.8, anchor: 'above' });
    }
    snaps.forEach(function (x) {
      if (fin(x.d.vo2)) p.note(x.d.do2, x.d.vo2, x.s.name, { color: th.snaps[x.k], weight: 600, box: true });
    });
    p.done();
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
