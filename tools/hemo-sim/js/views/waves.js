/* 図：圧の波形（モニターのように右から左へ流れる）
 *
 * 波形はリングバッファ（env.waves）を古い順にたどって描く。時間軸はシミュレーターの時間（右端がいま）。
 * 色は役割で固定する（docs/UI.md 3 章）。同じ部位の 2 本（大動脈圧と左室圧、肺動脈圧と右室圧）は、
 * 太さ（動脈が太い）・色の濃さ（lv2・rv2）・線の右端の名前で区別する。
 *
 * 切り替え
 *   描く圧：左心系（大動脈圧・左室圧・左房圧）／右心系（肺動脈圧・右室圧・右房圧）／
 *           呼吸（気道内圧 cmH₂O と胸腔内圧 mmHg。単位が違うので上下 2 段に分ける）
 *   心房を拡大：縦軸を心房圧に合わせる（心房圧の波の山と谷、心室の拡張期圧との差が読める）
 *   胸腔内圧：左心系・右心系に胸腔内圧を重ねる（換気のあるとき）
 */
(function () {
  'use strict';
  var App = window.HemoApp;
  var CM_PER_MMHG = 1.36;

  var SETS = {
    left: {
      label: '左心系',
      traces: [
        { key: 'pas', name: '大動脈圧', color: 'lv', lw: 2.0, art: true },
        { key: 'plv', name: '左室圧', color: 'lv2', lw: 1.0, vent: true },
        { key: 'pla', name: '左房圧', color: 'la', lw: 1.45, atrium: true }
      ],
      min: 0, step: 20, floor: 60, atrium: 'pla', artKey: 'pas', ventKey: 'plv'
    },
    right: {
      label: '右心系',
      traces: [
        { key: 'pap', name: '肺動脈圧', color: 'rv', lw: 2.0, art: true },
        { key: 'prv', name: '右室圧', color: 'rv2', lw: 1.0, vent: true },
        { key: 'pra', name: '右房圧', color: 'ra', lw: 1.45, atrium: true }
      ],
      min: 0, step: 10, floor: 30, atrium: 'pra', artKey: 'pap', ventKey: 'prv'
    }
  };

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  // 動きを減らす設定（prefers-reduced-motion: reduce）では、軸の寄せを止める（値はそのまま更新する）
  function still(env) {
    if (env.exporting) return true;
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  function f0(v) { return fin(v) ? v.toFixed(0) : '—'; }
  function f1(v) { return fin(v) ? v.toFixed(1) : '—'; }
  /* 脈圧変動が読めるか（数値の帯の app-data.js の ppvValue と同じ判定）。
   * 計算が「読めない」と判定したとき（自発呼吸・不整脈・無呼吸・拍が足りない）は、値を脈圧変動と呼ばない。 */
  function ppvState(b, s) {
    var c = s && s.cycle, v = c && fin(c.ppv) ? c.ppv : (b && fin(b.ppv) ? b.ppv : NaN);
    var why = (c && (c.ppvReason || c.ppvWhy || c.ppvNote)) || (b && (b.ppvWhy || b.ppvNote)) || null;
    if (c && c.ppvValid === false) return { valid: false, value: v, why: why ? String(why) : '' };
    if (c && c.ppvValid === true && fin(v)) return { valid: true, value: v, why: '' };
    if (why && !fin(v)) return { valid: false, value: v, why: String(why) };
    if (fin(v) && !why) return { valid: true, value: v, why: '' };
    if (fin(v) && why) return { valid: true, value: v, why: String(why) };
    if (b && b.vent === 'spont') return { valid: false, value: v, why: '自発呼吸' };
    if (b && b.rhythm === 'af') return { valid: false, value: v, why: '不整脈' };
    return { valid: false, value: NaN, why: '' };
  }
  // 理由の文（「自発呼吸（…）」）の頭だけを取り、「〜のため、脈圧変動としては読めません」にする
  function whyShort(why) {
    var h = String(why || '').split('（')[0].split('(')[0].trim();
    return h ? h + 'のため、脈圧変動としては読めません' : '脈圧変動としては読めません';
  }
  function isApnea(b, s) {
    var c = s && s.cycle;
    return !b || !b.vent || b.vent === 'none' || !!(c && c.ppvReason && /無呼吸/.test(c.ppvReason));
  }
  // 窓の中の上位 0.5% を除いた最大（1 標本だけの針で縦軸が広がらないように。ふつうの波形ではほぼ最大と同じ）
  function robustMax(vals) {
    var n = vals.length;
    if (!n) return -Infinity;
    var drop = Math.floor(n * 0.005);
    if (drop < 1) { var m = -Infinity; for (var i = 0; i < n; i++) if (vals[i] > m) m = vals[i]; return m; }
    var c = vals.slice().sort(function (a, b) { return a - b; });
    return c[n - 1 - drop];
  }
  function peakOf(arr) {
    if (!arr || !arr.length) return NaN;
    var m = -Infinity;
    for (var i = 0; i < arr.length; i++) if (arr[i] > m) m = arr[i];
    return m;
  }

  // 見えている時間の窓（秒）。換気中は呼吸 2 周期ぶん（6〜12 秒）
  function windowSeconds(env) {
    var b = env.beat, vent = b && b.vent;
    if (!vent || vent === 'none') return 6;
    var rr = (env.store && env.store.vent && env.store.vent.rr) || (env.params && env.params.rr) || 12;
    if (!(rr > 0)) return 12;
    return Math.max(6, Math.min(12, 2 * 60 / rr));
  }

  // 窓に入るリングバッファの位置を、古い順に集める（描画ごとに 1 回）
  function collect(env, seconds) {
    var w = env.waves, tEnd = env.now && fin(env.now.t) ? env.now.t : NaN, idx = [];
    if (!w || !w.t || !fin(tEnd)) return { idx: idx, tEnd: tEnd };
    App.eachWave(function (i) {
      var tt = w.t[i] - tEnd;
      if (tt >= -seconds - 0.01 && tt <= 0.001) idx.push(i);
    });
    return { idx: idx, tEnd: tEnd };
  }

  function series(env, C, key, scale, stride) {
    var w = env.waves, arr = w[key], pts = [];
    if (!arr) return pts;
    for (var j = 0; j < C.idx.length; j += stride) {
      var i = C.idx[j], v = arr[i];
      pts.push(fin(v) ? [w.t[i] - C.tEnd, v * (scale || 1)] : null);
    }
    // 最後の点は必ず入れる（右端がいまに届くように）
    if (C.idx.length && (C.idx.length - 1) % stride) {
      var il = C.idx[C.idx.length - 1], vl = arr[il];
      pts.push(fin(vl) ? [w.t[il] - C.tEnd, vl * (scale || 1)] : null);
    }
    return pts;
  }

  // 拍ごとの脈圧（心室圧が拍ごとに上向きに横切る時刻で区切り、区間の動脈圧の最高・最低を取る）
  function beatsOf(env, C, artKey, ventKey) {
    var w = env.waves, a = w[artKey], v = w[ventKey], n = C.idx.length, j;
    if (!a || !v || n < 20) return [];
    var lo = Infinity, hi = -Infinity;
    for (j = 0; j < n; j++) { var x = v[C.idx[j]]; if (fin(x)) { if (x < lo) lo = x; if (x > hi) hi = x; } }
    if (!(hi - lo > 5)) return [];
    var thr = lo + (hi - lo) * 0.5, cross = [];
    for (j = 1; j < n; j++) {
      var p0 = v[C.idx[j - 1]], p1 = v[C.idx[j]];
      if (fin(p0) && fin(p1) && p0 < thr && p1 >= thr) cross.push(j);
    }
    var out = [];
    for (var k = 0; k + 1 < cross.length; k++) {
      var mx = -Infinity, mn = Infinity, tmx = 0;
      // 最低（拡張期圧）は区間の頭の直前、最高（収縮期圧）は区間の中で取る
      for (j = cross[k] - 1; j < cross[k + 1]; j++) {
        if (j < 0) continue;
        var pv = a[C.idx[j]];
        if (!fin(pv)) continue;
        if (pv > mx) { mx = pv; tmx = w.t[C.idx[j]] - C.tEnd; }
      }
      var j0 = Math.max(0, cross[k] - 40);
      for (j = j0; j <= cross[k]; j++) { var q = a[C.idx[j]]; if (fin(q) && q < mn) mn = q; }
      if (fin(mx) && fin(mn) && mx > mn) out.push({ t: tmx, sbp: mx, dbp: mn, pp: mx - mn });
    }
    return out;
  }

  /* ---------- 左心系・右心系 ---------- */

  function drawPressure(ctx, env, set) {
    var th = env.theme, plot = env.plot, st = env.pointer, b = env.beat;
    var seconds = windowSeconds(env), C = collect(env, seconds), w = env.waves;
    var zoom = !!env.opts.zoom;
    var vent = b && b.vent && b.vent !== 'none';
    var showPit = vent && env.opts.pit !== false;
    var key = (set === SETS.left ? 'L' : 'R') + (zoom ? 'z' : '');

    // 縦軸の範囲（上限は線ごとに上位 0.5% を除いた最大で決める。1 標本の外れ値で軸が跳ねないように）
    var mx = -Infinity, mn = Infinity, amx = -Infinity, amn = Infinity, j, k;
    var tv = set.traces.map(function () { return []; });
    for (j = 0; j < C.idx.length; j++) {
      var i = C.idx[j];
      for (k = 0; k < set.traces.length; k++) {
        var v = w[set.traces[k].key][i];
        if (!fin(v)) continue;
        tv[k].push(v);
        if (v < mn) mn = v;
        if (set.traces[k].atrium && v < amn) amn = v;
        // 拡大のときも心室の拡張期圧（心房圧との差。僧帽弁狭窄などで大事）が見えるよう、下端には心室の最低も入れる
        if (set.traces[k].vent && v < amn) amn = v;
      }
      if (showPit && fin(w.pit[i])) { if (w.pit[i] < mn) mn = w.pit[i]; }
    }
    for (k = 0; k < set.traces.length; k++) {
      var rm = robustMax(tv[k]);
      if (rm > mx) mx = rm;
      if (set.traces[k].atrium && rm > amx) amx = rm;
    }
    var yLo, yHi;
    if (zoom && fin(amx)) {
      var span = Math.max(6, amx - amn);
      yHi = plot.autoMax(st, key + 'hi', amx + span * 0.35 + 1, 2, 4);
      yLo = -plot.autoMax(st, key + 'lo', -(amn - span * 0.25 - 1), 2, -100);
      if (showPit) yLo = Math.min(yLo, Math.floor(mn / 2) * 2);
    } else {
      yHi = plot.autoMax(st, key + 'hi', (fin(mx) ? mx : set.floor) * 1.1 + 2, set.step, set.floor);
      yLo = mn < -0.5 ? -plot.autoMax(st, key + 'lo', -mn + 1, 5, 5) : 0;
    }
    yHi = plot.easeTo(st, key + 'hiE', yHi, still(env));
    yLo = plot.easeTo(st, key + 'loE', yLo, still(env));

    // 凡例（拍ごとの値つき）
    function vals(tr) {
      if (!b) return '';
      if (set === SETS.left) {
        if (tr.key === 'pas') return f0(b.sbp) + '/' + f0(b.dbp) + '（平均 ' + f0(b.map) + '）';
        if (tr.key === 'plv') return f0(peakOf(b.wave && b.wave.pLv)) + '/' + f0(b.edp);
        if (tr.key === 'pla') return '平均 ' + f1(b.lap);
      } else {
        if (tr.key === 'pap') return f0(b.papSys) + '/' + f0(b.papDia) + '（平均 ' + f0(b.papMean) + '）';
        if (tr.key === 'prv') return f0(peakOf(b.wave && b.wave.pRv)) + '/' + f0(b.rvEdp);
        if (tr.key === 'pra') return '平均 ' + f1(b.cvp);
      }
      return '';
    }
    var tiny = env.w < 460 || env.h < 280;
    var legend = set.traces.map(function (t) {
      var vv = tiny ? '' : vals(t);
      return { text: t.name + (vv ? ' ' + vv : ''), color: th[t.color], lw: env.lw * t.lw };
    });
    if (showPit) legend.push({ text: '胸腔内圧', color: th.air, dash: [5, 3], lw: env.lw * 0.9 });

    // 線の右端の名前の幅
    ctx.save();
    var lf = plot.fz(env.fs * 0.84);
    ctx.font = '600 ' + lf + 'px ' + plot.FONT_UI;
    var labW = 0;
    set.traces.forEach(function (t) { labW = Math.max(labW, ctx.measureText(t.name).width); });
    if (showPit) labW = Math.max(labW, ctx.measureText('胸腔内圧').width);
    ctx.restore();
    var outside = env.w >= 460;

    // 凡例が図の高さの 22% を超えるとき（講義向けの大きな文字・低い枠）は、凡例を省いて値だけを題の 1 行にする
    // （線の名前は線の右端にある）
    var title = null, useLegend = !tiny;
    if (useLegend) {
      ctx.save();
      var lgf = plot.fz(env.fs * 0.92), rowH = Math.max(env.fs * 1.5, lgf * 1.4), avail = env.w - env.fs * 6 - (outside ? labW + lf * 0.6 : 0);
      ctx.font = lgf + 'px ' + plot.FONT_UI;
      var rows = 1, xx = 0;
      legend.forEach(function (it) {
        var wI = env.fs * 2.0 + env.fs * 0.5 + ctx.measureText(it.text).width + env.fs * 1.5;
        if (xx + wI > avail && xx > 0) { rows++; xx = 0; }
        xx += wI;
      });
      if (rows * rowH > env.h * 0.22) {
        useLegend = false;
        ctx.font = '600 ' + plot.fz(env.fs) + 'px ' + plot.FONT_UI;
        // 短い形（「圧」と「平均」を省く）にして、入らなければ省略記号で切る
        title = plot.fitText(ctx, set.traces.map(function (t) {
          var vv = vals(t); return vv ? t.name.replace(/圧$/, '') + ' ' + vv.replace('（平均 ', '（').replace(/^平均 /, '') : '';
        }).filter(Boolean).join('・'), env.w - env.fs * 6);
      }
      ctx.restore();
    }
    // 縦軸の名前が図の高さに入らないときは短くする
    var yLab = zoom && !tiny ? '圧（mmHg、心房圧に合わせて拡大）' : '圧（mmHg）';
    ctx.save(); ctx.font = plot.fz(env.fs * 0.95) + 'px ' + plot.FONT_UI;
    if (ctx.measureText(yLab).width > env.h - env.fs * 7) yLab = '圧（mmHg）';
    ctx.restore();

    var p = plot.plot(ctx, {
      w: env.w, h: env.h, theme: th, fs: env.fs, lw: env.lw,
      x: { min: -seconds, max: 0, label: tiny ? '時間（秒。右端がいま）' : '時間（秒。シミュレーターの時間、右端がいま）' },
      y: { min: yLo, max: yHi, label: yLab, short: 'mmHg' },
      legend: useLegend ? legend : [], legendPos: 'top',     // 小さな図では凡例を省き、線の右端の名前で読む
      title: title,
      padRight: outside ? labW + lf * 0.6 : 0
    });
    if (!p) return;
    var stride = Math.max(1, Math.floor(C.idx.length / Math.max(200, (p.x1 - p.x0) * 2.5)));

    p.clip();
    if (zoom && b) {
      var mean = set === SETS.left ? b.lap : b.cvp;
      if (fin(mean)) p.rule('y', mean, { color: th[set === SETS.left ? 'la' : 'ra'], lw: 1, dash: [2, 4] });
    }
    if (showPit) p.line(series(env, C, 'pit', 1, stride), { color: th.air, lw: env.lw * 0.9, dash: [5, 3] });

    // 脈圧の呼吸性変動（換気中、拡大していないとき）
    var beats = [], ppMax = null, ppMin = null;
    if (vent && !zoom) {
      beats = beatsOf(env, C, set.artKey, set.ventKey);
      if (beats.length >= 3) {
        p.line(beats.map(function (q) { return [q.t, q.sbp]; }), { color: th.aux, lw: 1, dash: [1.5, 3] });
        p.line(beats.map(function (q) { return [q.t, q.dbp]; }), { color: th.aux, lw: 1, dash: [1.5, 3] });
        beats.forEach(function (q) {
          if (!ppMax || q.pp > ppMax.pp) ppMax = q;
          if (!ppMin || q.pp < ppMin.pp) ppMin = q;
        });
      }
    }

    // 心房 → 心室 → 動脈の順に描く（太い動脈の線を上に）
    var order = [2, 1, 0];
    order.forEach(function (k2) {
      var t = set.traces[k2];
      p.line(series(env, C, t.key, 1, stride), { color: th[t.color], lw: env.lw * t.lw });
    });

    // 最大・最小の脈圧の括弧
    function bracket(q, text) {
      var x = p.X(q.t), ya = p.Y(q.sbp), yb = p.Y(q.dbp), cap = env.fs * 0.35, c2 = p.ctx;
      c2.save();
      c2.strokeStyle = th.ink2; c2.lineWidth = 1;
      c2.beginPath();
      c2.moveTo(x - cap, ya); c2.lineTo(x + cap, ya);
      c2.moveTo(x, ya); c2.lineTo(x, yb);
      c2.moveTo(x - cap, yb); c2.lineTo(x + cap, yb);
      c2.stroke();
      c2.restore();
      return text;
    }
    var bl = [];
    if (ppMax && ppMin && ppMax !== ppMin && ppMax.pp - ppMin.pp > 0.5) {
      bl.push([ppMax, (tiny ? '最大 ' : '脈圧 最大 ') + f0(ppMax.pp)]);
      bl.push([ppMin, '最小 ' + f0(ppMin.pp)]);
      bl.forEach(function (x) { bracket(x[0]); });
    }

    // 拡大していないときに右端の外へ出る線の名前の位置（右端の値）
    var ends = [];
    set.traces.forEach(function (t) {
      var arr = w[t.key], last = C.idx.length ? arr[C.idx[C.idx.length - 1]] : NaN;
      if (fin(last)) ends.push({ y: Math.max(yLo, Math.min(yHi, last)), text: t.name, color: th[t.color] });
    });
    if (showPit) {
      var lp = C.idx.length ? w.pit[C.idx[C.idx.length - 1]] : NaN;
      if (fin(lp)) ends.push({ y: lp, text: '胸腔内圧', color: th.air });
    }
    p.unclip();
    p.endLabels(ends, { inside: !outside, size: lf });

    // 脈圧変動の札（左上）。読めるとき（陽圧換気・洞調律・拍が足りる）だけ「脈圧変動」と呼ぶ。
    // 読めないとき（自発呼吸・心房細動など）は「呼吸に伴う脈圧の揺れ」とし、すぐ下に理由を添える。無呼吸では出さない。
    var ppvBottom = null;
    if (bl.length && !isApnea(b, env.store)) {
      var pv = ppvState(b, env.store);
      if (fin(pv.value)) {
        var head = pv.valid
          ? '脈圧変動 ' + pv.value.toFixed(0) + (tiny ? '%' : '%（呼吸 1 周期の最大と最小の差 ÷ 平均）')
          : '呼吸に伴う脈圧の揺れ ' + pv.value.toFixed(0) + '%';
        p.note(-seconds, yHi, head, { color: th.ink2, size: env.fs * 0.78, box: true, anchor: 'below' });
        var r1 = p.lastNote;
        if (r1) {
          ppvBottom = r1.y + r1.h;
          if (!pv.valid) {
            // 1 行目の左端にそろえ、すぐ下に置く（note の 'right' は、点の右に文字の左端を置き、縦は点が文字の中央）
            var zs = plot.fz(env.fs * 0.7), wt = whyShort(pv.why);
            ctx.save(); ctx.font = zs + 'px ' + plot.FONT_UI;
            if (ctx.measureText(wt).width > p.x1 - p.x0 - zs) wt = '脈圧変動としては読めません';     // 幅に入らなければ理由の頭を省く
            ctx.restore();
            p.note(p.invX(r1.x + zs * 0.3), p.invY(ppvBottom + zs * 0.805), wt, { color: th.ink2, size: zs, box: true, anchor: 'right', offset: 0 });
            if (p.lastNote) ppvBottom = p.lastNote.y + p.lastNote.h;
          }
        }
      }
    }
    // 括弧の名前（脈圧の最大・最小）は脈圧変動の札のあとに置き、重なるなら省く
    bl.forEach(function (x) {
      p.note(x[0].t, x[0].sbp, x[1], { color: th.ink2, size: env.fs * 0.78, box: true, anchor: ['above', 'right', 'left'], optional: true });
    });
    if (zoom && b) {
      var m2 = set === SETS.left ? b.lap : b.cvp;
      if (fin(m2)) p.note(-seconds * 0.98, m2, (set === SETS.left ? '左房圧' : '右房圧') + 'の平均 ' + m2.toFixed(1),
        { color: th.ink2, size: env.fs * 0.78, box: true, anchor: ['above', 'below'] });
    }

    // ポインターで値を読む（一時停止中は止まった波形の上で）
    // ホバーの読み取りは脈圧変動の札の下に置く（重ならないように）
    if (env.hover && !env.exporting) probe(p, env, C, set.traces.concat(showPit ? [{ key: 'pit', name: '胸腔内圧', color: 'air' }] : []), seconds, 1, false, ppvBottom);
    p.done();
  }

  function probe(p, env, C, traces, seconds, scale, noNote, topPx) {
    var th = env.theme, w = env.waves;
    var hx = env.hover.x, hy = env.hover.y;
    if (hx < p.x0 || hx > p.x1 || hy < p.y1 - 4 || hy > p.y0 + 4) return null;
    var tv = p.invX(hx);
    if (!(tv > -seconds && tv <= 0) || !C.idx.length) return null;
    var want = C.tEnd + tv, lo = 0, hi = C.idx.length - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (w.t[C.idx[mid]] < want) lo = mid; else hi = mid; }
    var bi = Math.abs(w.t[C.idx[lo]] - want) <= Math.abs(w.t[C.idx[hi]] - want) ? C.idx[lo] : C.idx[hi];
    var labels = [], txt = [];
    traces.forEach(function (tr) {
      var v = w[tr.key][bi] * (tr.scale || scale || 1);
      if (fin(v) && v >= p.ymin && v <= p.ymax) labels.push({ value: v, color: th[tr.color] });
      txt.push(tr.name + ' ' + (fin(v) ? v.toFixed(1) : '—'));
    });
    p.probe(tv, labels);
    if (!noNote) {
      var yTop = topPx != null ? p.invY(topPx + 2) : p.ymax;
      p.note(tv, yTop, (tv).toFixed(2) + ' 秒　' + txt.join('　'), { anchor: 'below', box: true, boxAlpha: 0.95, color: th.ink, size: env.fs * 0.8, offset: topPx != null ? 0 : undefined });
    }
    return { tv: tv, txt: txt };
  }

  /* ---------- 呼吸（2 段） ---------- */

  function drawAir(ctx, env) {
    var th = env.theme, plot = env.plot, st = env.pointer, b = env.beat, v = env.store && env.store.vent;
    var seconds = windowSeconds(env), C = collect(env, seconds), w = env.waves;
    var vent = b && b.vent && b.vent !== 'none';
    var pmx = -Infinity, pmn = Infinity, tmx = -Infinity, tmn = Infinity, j;
    for (j = 0; j < C.idx.length; j++) {
      var i = C.idx[j], a = w.paw[i], c = w.pit[i];
      if (fin(a)) { if (a > pmx) pmx = a; if (a < pmn) pmn = a; }
      if (fin(c)) { if (c > tmx) tmx = c; if (c < tmn) tmn = c; }
    }
    var awHi = plot.easeTo(st, 'awHiE', plot.autoMax(st, 'awHi', (fin(pmx) ? pmx : 0) * 1.15 + 2, 5, 10), still(env));
    var awLo = plot.easeTo(st, 'awLoE', pmn < -0.5 ? -plot.autoMax(st, 'awLo', -pmn + 1, 2, 2) : 0, still(env));
    var itHi = plot.easeTo(st, 'itHiE', Math.max(2, Math.ceil(((fin(tmx) ? tmx : 0) + 1.5) / 2) * 2), still(env));
    var itLo = plot.easeTo(st, 'itLoE', Math.min(-4, Math.floor(((fin(tmn) ? tmn : -2) - 1.5) / 2) * 2), still(env));

    var H = env.h, gap = env.fs * 0.4, hTop = Math.round((H - gap) * 0.54), hBot = H - gap - hTop;
    var out = {};
    // 上の段：気道内圧（cmH₂O）
    var p1 = plot.plot(ctx, {
      w: env.w, h: hTop, theme: th, fs: env.fs, lw: env.lw,
      x: { min: -seconds, max: 0 },
      y: { min: awLo, max: awHi, label: 'cmH₂O', short: 'cmH₂O' },
      title: '気道内圧（cmH₂O）' + (!vent ? '　いまは無呼吸' : (env.w < 460 && v ? '　最高 ' + f1(v.peak) + '・プラトー ' + f1(v.plateau) : '')),
      legend: []
    });
    if (p1) {
      var stride = Math.max(1, Math.floor(C.idx.length / Math.max(200, (p1.x1 - p1.x0) * 2.5)));
      p1.clip();
      if (v && fin(v.peepSet) && v.peepSet > 0) p1.rule('y', v.peepSet, { color: th.aux, lw: 1, dash: [2, 4] });
      p1.line(series(env, C, 'paw', 1, stride), { color: th.air, lw: env.lw * 1.7 });
      p1.unclip();
      // 段が低くて題が落ちたとき（題の行が無い）は、名前と値を図の左上に 1 行で出す（どちらの段か分かるように）
      var t1Dropped = p1.y1 < env.fs * 1.5, boxShown = false;
      var awRows = [
        { label: '最高気道内圧', value: f1(v && v.peak), unit: 'cmH₂O' },
        { label: 'プラトー圧', value: f1(v && v.plateau), unit: 'cmH₂O' },
        { label: '呼気終末陽圧（設定）', value: f1(v && v.peepSet), unit: 'cmH₂O' }
      ];
      if (vent && v && env.w >= 460) {
        // 数値の箱は、段の高さの半分に入るときだけ（低い段では波形を隠すので 1 行の注記にする）
        var bo = { corner: 'tl', size: env.fs * 0.76, maxW: (p1.x1 - p1.x0) * 0.55, maxH: (p1.y0 - p1.y1) * 0.5, fitOnly: true, dry: true };
        if (p1.panel(awRows, bo)) { bo.dry = false; bo.fitOnly = false; p1.panel(awRows, bo); boxShown = true; }
      }
      var inl = null;
      if (t1Dropped) inl = '気道内圧（cmH₂O）' + (!vent ? '　いまは無呼吸' : v && !boxShown ? '　最高 ' + f1(v.peak) + '・プラトー ' + f1(v.plateau) : '');
      else if (vent && v && env.w >= 460 && !boxShown) inl = '最高 ' + f1(v.peak) + '・プラトー ' + f1(v.plateau) + '・呼気終末陽圧（設定）' + f1(v.peepSet);
      if (inl) p1.note(-seconds, awHi, inl, { color: th.ink2, size: env.fs * 0.78, box: true, anchor: 'right', offset: 2 });
      if (env.hover && !env.exporting) out.r1 = probe(p1, env, C, [{ key: 'paw', name: '気道内圧', color: 'air' }], seconds, 1, true);
      p1.done();
    }
    // 下の段：胸腔内圧（mmHg）
    ctx.save();
    ctx.translate(0, hTop + gap);
    var p2 = plot.plot(ctx, {
      w: env.w, h: hBot, theme: th, fs: env.fs, lw: env.lw,
      x: { min: -seconds, max: 0, label: '時間（秒。右端がいま）' },
      y: { min: itLo, max: itHi, label: 'mmHg', short: 'mmHg' },
      title: '胸腔内圧（mmHg。1 mmHg ＝ 1.36 cmH₂O）',
      legend: []
    });
    if (p2) {
      var stride2 = Math.max(1, Math.floor(C.idx.length / Math.max(200, (p2.x1 - p2.x0) * 2.5)));
      p2.clip();
      p2.line(series(env, C, 'pit', 1, stride2), { color: th.air, lw: env.lw * 1.5, dash: [6, 3] });
      p2.unclip();
      if (p2.y1 < env.fs * 1.5) p2.note(-seconds, itHi, '胸腔内圧（mmHg）', { color: th.ink2, size: env.fs * 0.78, box: true, anchor: 'right', offset: 2 });
      if (env.hover && !env.exporting) {
        // 上の段と同じ時刻を指す（座標をこの段に合わせる）
        var hv = env.hover;
        env.hover = { x: hv.x, y: hv.y - hTop - gap };
        if (env.hover.y < p2.y1) env.hover.y = p2.y1;
        if (env.hover.y > p2.y0) env.hover.y = p2.y0;
        out.r2 = probe(p2, env, C, [{ key: 'pit', name: '胸腔内圧', color: 'air' }], seconds, 1, true);
        env.hover = hv;
      }
      p2.done();
    }
    ctx.restore();
    // 読み取った値（上の段の上に）
    if (p1 && (out.r1 || out.r2)) {
      var r = out.r1 || out.r2;
      var tx = [];
      if (out.r1) tx.push(out.r1.txt[0] + ' cmH₂O');
      if (out.r2) tx.push(out.r2.txt[0] + ' mmHg');
      ctx.save();
      var f = plot.fz(env.fs * 0.8);
      ctx.font = f + 'px ' + plot.FONT_UI;
      var s = r.tv.toFixed(2) + ' 秒　' + tx.join('　'), tw = ctx.measureText(s).width;
      var x = Math.max(p1.x0 + 4, Math.min(p1.x1 - tw - f, p1.X(r.tv) + f * 0.6)), y = p1.y1 + 4;
      ctx.globalAlpha = 0.95; ctx.fillStyle = th.paper; ctx.fillRect(x - f * 0.3, y, tw + f * 0.6, f * 1.5); ctx.globalAlpha = 1;
      ctx.fillStyle = th.ink; ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillText(s, x, y + f * 0.2);
      ctx.restore();
    }
  }

  function draw(ctx, env) {
    var side = env.opts.side;
    if (side === 'air') return drawAir(ctx, env);
    return drawPressure(ctx, env, SETS[side] || SETS.left);
  }

  App.registerView({
    id: 'waves',
    name: '圧の波形',
    group: '時間の経過',
    kind: 'canvas',
    controls: [
      { id: 'side', type: 'segment', label: '描く圧', value: 'left',
        options: [{ value: 'left', label: '左心系' }, { value: 'right', label: '右心系' }, { value: 'air', label: '呼吸' }] },
      { id: 'zoom', type: 'toggle', label: '心房を拡大', value: false },
      { id: 'pit', type: 'toggle', label: '胸腔内圧', value: true }
    ],
    pointer: { hover: true },
    describe: function (env) {
      var b = env.beat, v = env.store && env.store.vent;
      if (!b) return '';
      if (env.opts.side === 'air') {
        if (!v || b.vent === 'none') return '呼吸。いまは無呼吸で、気道内圧は動いていません';
        return '呼吸。最高気道内圧 ' + f1(v.peak) + '、プラトー圧 ' + f1(v.plateau)
          + '、内因性の呼気終末陽圧 ' + f1(v.peepI) + ' cmH₂O';
      }
      return env.opts.side === 'right'
        ? '右心系。肺動脈圧 ' + f0(b.papSys) + '/' + f0(b.papDia) + ' mmHg、右房圧 ' + f1(b.cvp) + ' mmHg'
        : '左心系。血圧 ' + f0(b.sbp) + '/' + f0(b.dbp) + ' mmHg、左房圧 ' + f1(b.lap) + ' mmHg';
    },
    reading: {
      simple: 'モニターの波形と同じ見方です。右端がいま、左ほど前の時刻で、波は右から左へ流れます。'
        + '山の高さが収縮期の圧、谷が拡張期の圧です。心室の線（細い線）が動脈の線（太い線）を上回っているあいだだけ、動脈の弁が開いて血液が出ていきます。'
        + '「心房を拡大」にすると、小さな心房の圧の波（心房が縮む山、心室が縮むときの山、弁が開く前にたまる山）が読めます。',
      precise: '各腔の圧を時間の関数として重ねています。左心系では大動脈圧・左室圧・左房圧、右心系では肺動脈圧・右室圧・右房圧です。'
        + '動脈は太い線、心室は細い濃い線で、線の右端に名前を添えています。凡例には直前の拍の値（収縮期/拡張期、心室は最高/拡張末期、心房は平均）を出しています。'
        + '換気があるときは胸腔内圧（破線）を重ね、窓の長さを呼吸 2 周期にそろえます。拍ごとの収縮期圧と拡張期圧を点線で結び、'
        + '脈圧が最大と最小の拍に括弧を付けます（脈圧の呼吸性変動）。自発呼吸・心房細動など、脈圧変動として読めない状態では、値を「呼吸に伴う脈圧の揺れ」と呼び、読めない理由を添えます。'
        + '「呼吸」では、気道内圧（cmH₂O）と胸腔内圧（mmHg）を単位ごとに上下の段に分けて描きます（1 mmHg ＝ 1.36 cmH₂O）。'
        + '値は 5 ミリ秒ごとに 12 秒ぶん記録しています。一時停止中もポインターで時刻ごとの値を読めます。',
      axes: [
        { name: '横軸', text: '時間（秒、シミュレーターの時間）。0 がいまの時刻です。' },
        { name: '縦軸', text: '圧（mmHg）。「呼吸」の上の段だけ cmH₂O です。' },
        { name: '線', text: '色は部位で決まっています。大動脈・左室は朱（太い線が大動脈、細い濃い線が左室）、左房は橙、肺動脈・右室は青（太い線が肺動脈、細い濃い線が右室）、右房は空色、胸腔内圧は紫の破線です。細い点線は拍ごとの収縮期圧・拡張期圧を結んだ線です。' }
      ]
    },
    draw: draw
  });
})();
