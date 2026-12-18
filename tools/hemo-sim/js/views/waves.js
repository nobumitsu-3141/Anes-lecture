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
  /* 心房細動として扱うか：計算が返す理由（cycle.ppvReason）に「心房細動」が入るか、調律が心房細動か、のどちらか */
  function afLike(env, pv) {
    if (pv && /心房細動/.test(pv.why || '')) return true;
    return rhythmAf(env);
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

  /* 窓を描く図の値は、数値の帯と同じ「呼吸 1 周期ぶんの平均」から読む（env.avg → store.avg → store.cycle の順。
   * どれにも無い値は、いまの拍の値）。 */
  function avgOf(env) { var s = env.store || {}; return env.avg || s.avg || s.cycle || null; }
  function av(A, key, b, bkey) {
    if (A && fin(A[key])) return A[key];
    return b && fin(b[bkey || key]) ? b[bkey || key] : NaN;
  }
  function rhythmAf(env) {
    var e = env.effective || {}, pr = env.params || {};
    return (e.rhythm || pr.rhythm) === 'af' || !!(env.beat && env.beat.rhythm === 'af');
  }
  // 呼吸 1 周期の長さ（秒）
  function breathSeconds(env) {
    var rr = (env.store && env.store.vent && env.store.vent.rr) || (env.params && env.params.rr) || 12;
    return rr > 0 ? 60 / rr : 5;
  }
  /* 線分が四角に掛かるか（画素の座標。四角は { x, y, w, h }） */
  function segHitsRect(ax, ay, bx, by, r) {
    var x0 = r.x, x1 = r.x + r.w, y0 = r.y, y1 = r.y + r.h;
    if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) return false;
    if (ax >= x0 && ax <= x1 && ay >= y0 && ay <= y1) return true;
    if (bx >= x0 && bx <= x1 && by >= y0 && by <= y1) return true;
    // 線分を四角で切り取る（Liang–Barsky）
    var dx = bx - ax, dy = by - ay, t0 = 0, t1 = 1, P = [-dx, dx, -dy, dy], Q = [ax - x0, x1 - ax, ay - y0, y1 - ay];
    for (var i = 0; i < 4; i++) {
      if (P[i] === 0) { if (Q[i] < 0) return false; continue; }
      var t = Q[i] / P[i];
      if (P[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return t0 <= t1;
  }
  function rectHitsPolys(r, polys) {
    for (var k = 0; k < polys.length; k++) {
      var q = polys[k];
      for (var j = 1; j < q.length; j++) {
        var a = q[j - 1], c = q[j];
        if (!a || !c) continue;
        if (segHitsRect(a[0], a[1], c[0], c[1], r)) return true;
      }
    }
    return false;
  }
  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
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
      yLo = mn < -0.5 ? -plot.autoMax(st, key + 'lo', -mn + 1, 5, 5) : 0;
      var needHi = (fin(mx) ? mx : set.floor) * 1.1 + 2;
      // 換気中は左上に札（2 行）が出る。札が波形の山を隠さないよう、札の高さぶんの余白を上に取る
      if (vent && fin(mx)) {
        // 札の行数：陽圧換気で脈圧変動が読めるときは 1 行、それ以外（自発呼吸・心房細動など）は 2 行
        var oneLine = b.vent === 'ppv' && ppvState(b, env.store).valid;
        var boxPx = env.fs * (oneLine ? 1.5 : 2.6), plotPx = Math.max(env.fs * 6, env.h - env.fs * 7.5);
        var r = Math.min(0.45, boxPx / plotPx);
        needHi = Math.max(needHi, (mx - yLo * r) / (1 - r) + 1);
      }
      yHi = plot.autoMax(st, key + 'hi', needHi, set.step, set.floor);
    }
    yHi = plot.easeTo(st, key + 'hiE', yHi, still(env));
    yLo = plot.easeTo(st, key + 'loE', yLo, still(env));

    // 凡例（値つき）。窓を描く図なので、数値の帯と同じ「呼吸 1 周期ぶんの平均」の値を出す
    // （平均に無い値＝心室の最高圧などは、いまの拍の値）
    var A = avgOf(env);
    function vals(tr) {
      if (!b) return '';
      if (set === SETS.left) {
        if (tr.key === 'pas') return f0(av(A, 'sbp', b)) + '/' + f0(av(A, 'dbp', b)) + '（平均 ' + f0(av(A, 'map', b)) + '）';
        if (tr.key === 'plv') return f0(peakOf(b.wave && b.wave.pLv)) + '/' + f0(av(A, 'edp', b));
        if (tr.key === 'pla') return '平均 ' + f1(av(A, 'lap', b));
      } else {
        if (tr.key === 'pap') return f0(av(A, 'papSys', b)) + '/' + f0(av(A, 'papDia', b)) + '（平均 ' + f0(av(A, 'pap', b, 'papMean')) + '）';
        if (tr.key === 'prv') return f0(peakOf(b.wave && b.wave.pRv)) + '/' + f0(av(A, 'rvEdp', b));
        if (tr.key === 'pra') return '平均 ' + f1(av(A, 'rap', b, 'cvp'));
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
        // 短い形（「圧」と「平均」を省く）。1 行に入らなければ項目の切れ目で 2 行に折る（それでも入らない行だけ省略記号で切る）
        var tItems = set.traces.map(function (t) {
          var vv = vals(t); return vv ? t.name.replace(/圧$/, '') + ' ' + vv.replace('（平均 ', '（').replace(/^平均 /, '') : '';
        }).filter(Boolean), tW = env.w - env.fs * 6, tLines = [''];
        tItems.forEach(function (it) {
          var cur = tLines[tLines.length - 1], cand = cur ? cur + '・' + it : it;
          if (!cur || ctx.measureText(cand).width <= tW || tLines.length >= 2) tLines[tLines.length - 1] = cand;
          else tLines.push(it);
        });
        title = tLines.map(function (l) { return ctx.measureText(l).width <= tW ? l : plot.fitText(ctx, l, tW); }).join('\n');
      }
      ctx.restore();
    }
    // 狭い幅（右端の外に名前を出せない）では、線の名前を右端の内側に描くと波形を隠すので、
    // 名前だけの凡例を図の上の行に出す（行が図の高さの 22% を超えるときは従来どおり右端の内側）
    var nameLegend = false;
    if (tiny && !outside) {
      ctx.save();
      var nf = plot.fz(env.fs * 0.92), nRowH = Math.max(env.fs * 1.5, nf * 1.4), nAvail = env.w - env.fs * 6;
      ctx.font = nf + 'px ' + plot.FONT_UI;
      var nRows = 1, nx = 0;
      legend.forEach(function (it) {
        var wI = env.fs * 2.0 + env.fs * 0.5 + ctx.measureText(it.text).width + env.fs * 1.5;
        if (nx + wI > nAvail && nx > 0) { nRows++; nx = 0; }
        nx += wI;
      });
      ctx.restore();
      nameLegend = nRows * nRowH <= env.h * 0.22;
    }
    // 狭い図の心房細動：拍ごとの脈圧のばらつきは、波形の山を隠さないよう、図の上の行に短い 1 行で出す
    var afHead = null;
    if (tiny && b && vent && !zoom && !isApnea(b, env.store) && rhythmAf(env)) {
      var pv0 = ppvState(b, env.store);
      if (fin(pv0.value) && !pv0.valid && afLike(env, pv0)) afHead = '拍ごとのばらつき ' + pv0.value.toFixed(0) + '%（心房細動）';
    }
    if (afHead) title = title ? title + '\n' + afHead : afHead;
    // 縦軸の名前が図の高さに入らないときは短くする
    var yLab = zoom && !tiny ? '圧（mmHg、心房圧に合わせて拡大）' : '圧（mmHg）';
    ctx.save(); ctx.font = plot.fz(env.fs * 0.95) + 'px ' + plot.FONT_UI;
    if (ctx.measureText(yLab).width > env.h - env.fs * 7) yLab = '圧（mmHg）';
    ctx.restore();

    var p = plot.plot(ctx, {
      w: env.w, h: env.h, theme: th, fs: env.fs, lw: env.lw,
      x: { min: -seconds, max: 0, label: tiny ? '時間（秒。右端がいま）' : '時間（秒。シミュレーターの時間、右端がいま）' },
      y: { min: yLo, max: yHi, label: yLab, short: 'mmHg' },
      legend: useLegend || nameLegend ? legend : [], legendPos: 'top',     // 小さな図では値を省き、名前だけの凡例（入らなければ線の右端の名前）で読む
      title: title,
      padRight: outside ? labW + lf * 0.6 : 0
    });
    if (!p) return;
    var stride = Math.max(1, Math.floor(C.idx.length / Math.max(200, (p.x1 - p.x0) * 2.5)));

    // 描いた線を画素の折れ線で覚えておく（注記を線に掛からない所へ置くため）
    var polys = [];
    function drawLine(pts, o) {
      p.line(pts, o);
      polys.push(pts.map(function (q) { return q ? [p.X(q[0]), p.Y(q[1])] : null; }));
    }
    p.clip();
    if (zoom && b) {
      var mean = set === SETS.left ? av(A, 'lap', b) : av(A, 'rap', b, 'cvp');
      if (fin(mean)) p.rule('y', mean, { color: th[set === SETS.left ? 'la' : 'ra'], lw: 1, dash: [2, 4] });
    }
    if (showPit) drawLine(series(env, C, 'pit', 1, stride), { color: th.air, lw: env.lw * 0.9, dash: [5, 3] });

    /* 呼吸に伴う拍ごとの変化（換気中、拡大していないとき）
     *   陽圧換気・心房細動：脈圧が最大と最小の拍に括弧（脈圧変動）
     *   自発呼吸（洞調律）：呼吸 1 周期の中で収縮期血圧が最大と最小の拍に印（吸気での収縮期血圧の低下＝奇脈を読む） */
    var beats = [], mk = [];
    var sbpMode = vent && b.vent === 'spont' && !rhythmAf(env);
    var sbpDrop = NaN, sMax = null, sMin = null;
    if (vent && !zoom) {
      beats = beatsOf(env, C, set.artKey, set.ventKey);
      if (beats.length >= 3) {
        drawLine(beats.map(function (q) { return [q.t, q.sbp]; }), { color: th.aux, lw: 1, dash: [1.5, 3] });
        drawLine(beats.map(function (q) { return [q.t, q.dbp]; }), { color: th.aux, lw: 1, dash: [1.5, 3] });
        if (sbpMode) {
          // 直近の呼吸 1 周期（60 ÷ 呼吸数 秒）に収縮期の山がある拍
          var tb = breathSeconds(env), last = beats.filter(function (q) { return q.t >= -tb; });
          if (last.length >= 2) {
            last.forEach(function (q) {
              if (!sMax || q.sbp > sMax.sbp) sMax = q;
              if (!sMin || q.sbp < sMin.sbp) sMin = q;
            });
            sbpDrop = sMax.sbp - sMin.sbp;
          }
        } else {
          var ppMax = null, ppMin = null;
          beats.forEach(function (q) {
            if (!ppMax || q.pp > ppMax.pp) ppMax = q;
            if (!ppMin || q.pp < ppMin.pp) ppMin = q;
          });
          if (ppMax && ppMin && ppMax !== ppMin && ppMax.pp - ppMin.pp > 0.5) {
            mk.push({ q: ppMax, kind: 'pp', text: (tiny ? '最大 ' : '脈圧 最大 ') + f0(ppMax.pp) });
            mk.push({ q: ppMin, kind: 'pp', text: '最小 ' + f0(ppMin.pp) });
          }
        }
      }
    }
    if (sbpMode && sMax && sMin && sMax !== sMin && sbpDrop > 0.5) {
      // 値は左上の札に出すので、印の名前は短く
      mk.push({ q: sMax, kind: 'sbp', text: tiny ? '最大' : '収縮期 最大' });
      mk.push({ q: sMin, kind: 'sbp', text: tiny ? '最小' : '収縮期 最小' });
    }

    // 心房 → 心室 → 動脈の順に描く（太い動脈の線を上に）
    var order = [2, 1, 0];
    order.forEach(function (k2) {
      var t = set.traces[k2];
      drawLine(series(env, C, t.key, 1, stride), { color: th[t.color], lw: env.lw * t.lw });
    });

    // 括弧（脈圧：収縮期〜拡張期。収縮期血圧：その拍の収縮期の山に横の印）
    var cap = env.fs * 0.35;
    function bracket(m) {
      var q = m.q, x = p.X(q.t), ya = p.Y(q.sbp), yb = p.Y(q.dbp), c2 = p.ctx;
      c2.save();
      c2.strokeStyle = th.ink2; c2.lineWidth = 1;
      c2.beginPath();
      if (m.kind === 'pp') {
        c2.moveTo(x - cap, ya); c2.lineTo(x + cap, ya);
        c2.moveTo(x, ya); c2.lineTo(x, yb);
        c2.moveTo(x - cap, yb); c2.lineTo(x + cap, yb);
      } else {
        c2.lineWidth = 1.5;
        c2.moveTo(x - cap * 1.6, ya); c2.lineTo(x + cap * 1.6, ya);
        c2.moveTo(x, ya); c2.lineTo(x, ya - cap * 1.2);
      }
      c2.stroke();
      c2.restore();
    }
    mk.forEach(bracket);
    if (mk.length === 2 && mk[0].kind === 'sbp') {
      // 最大の山の高さから最小の拍まで細い点線を引き、最小の拍で差の縦線を引く（下がった幅が見えるように）
      var xA = p.X(mk[0].q.t), xB = p.X(mk[1].q.t), yA = p.Y(mk[0].q.sbp), yB = p.Y(mk[1].q.sbp), c3 = p.ctx;
      c3.save(); c3.strokeStyle = th.ink2; c3.lineWidth = 1; c3.setLineDash([2, 3]);
      c3.beginPath(); c3.moveTo(xA, yA); c3.lineTo(xB, yA); c3.stroke();
      c3.setLineDash([]); c3.beginPath(); c3.moveTo(xB, yA); c3.lineTo(xB, yB); c3.stroke();
      c3.restore();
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
    if (!nameLegend || p.legendDropped) p.endLabels(ends, { inside: !outside, size: lf });

    /* 左上の札。
     *   陽圧換気で読めるとき：「脈圧変動 ○%」
     *   自発呼吸（洞調律）：「吸気での収縮期血圧の低下 ○ mmHg」＋「奇脈の目安は 10 mmHg を超える低下。…」
     *   心房細動：「拍ごとの脈圧のばらつき ○%」＋「心房細動。呼吸による変動とは区別できません（…）」
     *   そのほか読めないとき：「呼吸に伴う脈圧の揺れ ○%」＋理由。無呼吸では出さない。 */
    var ppvBottom = null, taken = [];
    function twoLines(head, sub, subShort, headShort) {
      if (headShort) {
        // 1 行目が幅に入らなければ短い形に
        ctx.save(); ctx.font = plot.fz(env.fs * 0.78) + 'px ' + plot.FONT_UI;
        if (ctx.measureText(head).width > p.x1 - p.x0 - env.fs) head = headShort;
        ctx.restore();
      }
      p.note(-seconds, yHi, head, { color: th.ink2, size: env.fs * 0.78, box: true, anchor: 'below' });
      var r1 = p.lastNote;
      if (!r1) return;
      taken.push(r1);
      ppvBottom = r1.y + r1.h;
      if (!sub) return;
      // 1 行目の左端にそろえ、すぐ下に置く（note の 'right' は、点の右に文字の左端を置き、縦は点が文字の中央）
      var zs = plot.fz(env.fs * 0.7), wt = sub;
      ctx.save(); ctx.font = zs + 'px ' + plot.FONT_UI;
      if (ctx.measureText(wt).width > p.x1 - p.x0 - zs) wt = subShort;     // 幅に入らなければ後半を省く
      var fits = ctx.measureText(wt).width <= p.x1 - p.x0 - zs;
      ctx.restore();
      if (!fits) return;
      p.note(p.invX(r1.x + zs * 0.3), p.invY(ppvBottom + zs * 0.805), wt, { color: th.ink2, size: zs, box: true, anchor: 'right', offset: 0 });
      if (p.lastNote) { taken.push(p.lastNote); ppvBottom = p.lastNote.y + p.lastNote.h; }
    }
    if (mk.length && !isApnea(b, env.store)) {
      if (sbpMode) {
        // 表示は整数。差は、出している最大と最小の整数の差（札の中の数字どうしが合うように）
        var sx = Math.round(sMax.sbp), sn = Math.round(sMin.sbp), d0 = sx - sn;
        if (set === SETS.left) {
          var over = d0 > 10;
          var hd = '吸気での収縮期血圧の低下 ' + d0 + ' mmHg' + (over ? '（目安を超えています）' : '');
          twoLines(hd + '　最大 ' + sx + ' − 最小 ' + sn, '奇脈の目安は 10 mmHg を超える低下。自発呼吸のため、脈圧変動としては読めません',
            '奇脈の目安は 10 mmHg を超える低下', hd);
        } else {
          // 右心系：肺動脈の収縮期圧。奇脈の目安（体の動脈圧の値）とは比べない。
          // 肺動脈の波形は縦軸の上端近くまで来るので、札は 1 行だけにする（線を隠さないように）
          var hdR = '吸気での肺動脈の収縮期圧の低下 ' + d0 + ' mmHg';
          twoLines(hdR + '　最大 ' + sx + ' − 最小 ' + sn, null, null, hdR);
        }
      } else {
        var pv = ppvState(b, env.store);
        if (fin(pv.value)) {
          if (pv.valid) twoLines('脈圧変動 ' + pv.value.toFixed(0) + (tiny ? '%' : '%（呼吸 1 周期の最大と最小の差 ÷ 平均）'), null);
          else if (afHead) { /* 狭い図：図の上の行に出してある */ }
          else if (afLike(env, pv)) {
            // 心房細動：揺れの主な原因は拍の間隔の不規則さ。「呼吸に伴う」とは呼ばない
            twoLines('拍ごとの脈圧のばらつき ' + pv.value.toFixed(0) + '%', '心房細動。呼吸による変動とは区別できません（脈圧変動としては読めません）',
              '心房細動。呼吸による変動とは区別できません');
          } else twoLines('呼吸に伴う脈圧の揺れ ' + pv.value.toFixed(0) + '%', whyShort(pv.why), '脈圧変動としては読めません');
        }
      }
    }
    /* 括弧の名前は線より後に、線にも札にも掛からない所へ置く。
     * 括弧の真上（図の上の余白の側）を下から順に探し、無ければ括弧の左右・括弧の下を探す。置けなければ省く
     * （値は左上の札にある）。 */
    (function () {
      var zs = plot.fz(env.fs * 0.78), padX = zs * 0.3, hh = zs * 1.25 + zs * 0.36, step = 2;
      ctx.save(); ctx.font = zs + 'px ' + plot.FONT_UI;
      mk.forEach(function (m) {
        var tw = ctx.measureText(m.text).width + padX * 2;
        var x = p.X(m.q.t), yTop = p.Y(m.q.sbp) - (m.kind === 'sbp' ? cap * 1.4 : 2), yBot = p.Y(m.q.dbp) + 2;
        // 横の候補：括弧の真上（中央）→ 括弧に掛かる範囲で左右へずらす → 括弧の外の左右
        var xs = [x - tw / 2], dk;
        for (dk = 1; dk <= 4; dk++) { xs.push(x - tw / 2 + tw * dk / 9); xs.push(x - tw / 2 - tw * dk / 9); }
        xs.push(x - tw - cap * 1.8, x + cap * 1.8);
        var found = null;
        function ok(r) {
          if (r.x < p.x0 + 1 || r.x + r.w > p.x1 - 1 || r.y < p.y1 + 1 || r.y + r.h > p.y0 - 1) return false;
          for (var i = 0; i < taken.length; i++) if (rectsOverlap(r, taken[i])) return false;
          var g = { x: r.x - 1.5, y: r.y - 1.5, w: r.w + 3, h: r.h + 3 };
          return !rectHitsPolys(g, polys);
        }
        // 上へ（括弧の真上から図の上端まで。近い高さを先に）
        for (var y = yTop - hh; y >= p.y1 + 1 && !found; y -= step) {
          for (var k = 0; k < xs.length && !found; k++) {
            var r = { x: xs[k], y: y, w: tw, h: hh };
            if (ok(r)) found = r;
          }
        }
        // 下へ（括弧の下から図の下端まで。脈圧の括弧だけ）
        if (!found && m.kind === 'pp') {
          for (var y2 = yBot; y2 + hh <= p.y0 - 1 && !found; y2 += step) {
            var r2 = { x: xs[0], y: y2, w: tw, h: hh };
            if (ok(r2)) found = r2;
          }
        }
        if (!found) return;
        taken.push(found); p.avoid(found);
        ctx.globalAlpha = 0.9; ctx.fillStyle = th.paper; ctx.fillRect(found.x, found.y, found.w, found.h); ctx.globalAlpha = 1;
        ctx.fillStyle = th.ink2; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillText(m.text, found.x + padX, found.y + zs * 0.18);
      });
      ctx.restore();
    })();
    if (zoom && b) {
      var m2 = set === SETS.left ? av(A, 'lap', b) : av(A, 'rap', b, 'cvp');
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

    /* 人工呼吸器の圧（気道内圧の段と、最高・プラトー・呼気終末陽圧の箱）は陽圧換気のときだけ。
     * 自発呼吸・無呼吸では、上に 1 行の知らせを出し、胸腔内圧の段を大きく描く。 */
    var ppvMode = !!(b && b.vent === 'ppv');
    var H = env.h, gap = env.fs * 0.4, hTop, hBot, msgF = plot.fz(env.fs * 0.9);
    if (ppvMode) { hTop = Math.round((H - gap) * 0.54); hBot = H - gap - hTop; }
    else { hTop = Math.round(msgF * 1.9); gap = 0; hBot = H - hTop; }
    var out = {};
    if (!ppvMode) {
      var msg = b && b.vent === 'spont' ? '自発呼吸（気道は大気圧。人工呼吸器の圧はありません）' : '換気なし';
      ctx.save();
      ctx.font = '600 ' + msgF + 'px ' + plot.FONT_UI;
      // 入らなければ括弧の中を短くし、それでも入らなければ括弧を省く（文字は小さくしない）
      if (ctx.measureText(msg).width > env.w - env.fs * 2 && b && b.vent === 'spont') msg = '自発呼吸（人工呼吸器の圧はありません）';
      if (ctx.measureText(msg).width > env.w - env.fs * 2 && b && b.vent === 'spont') msg = '自発呼吸';
      msg = plot.fitText(ctx, msg, env.w - env.fs * 2);
      ctx.fillStyle = th.ink2; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(msg, env.fs * 0.8, hTop / 2);
      ctx.restore();
    }
    // 上の段：気道内圧（cmH₂O）。陽圧換気のときだけ
    var p1 = !ppvMode ? null : plot.plot(ctx, {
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
    // 読み取った値（上の段の上に。上の段が無いときは胸腔内圧の段の上に）
    var pr = p1 || p2, prDy = p1 ? 0 : hTop + gap;
    if (pr && (out.r1 || out.r2)) {
      var r = out.r1 || out.r2;
      var tx = [];
      if (out.r1) tx.push(out.r1.txt[0] + ' cmH₂O');
      if (out.r2) tx.push(out.r2.txt[0] + ' mmHg');
      ctx.save();
      var f = plot.fz(env.fs * 0.8);
      ctx.font = f + 'px ' + plot.FONT_UI;
      var s = r.tv.toFixed(2) + ' 秒　' + tx.join('　'), tw = ctx.measureText(s).width;
      var x = Math.max(pr.x0 + 4, Math.min(pr.x1 - tw - f, pr.X(r.tv) + f * 0.6)), y = pr.y1 + prDy + 4;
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
        if (!v || b.vent === 'none') return '呼吸。いまは換気なし（無呼吸）で、気道内圧は動いていません';
        if (b.vent === 'spont') return '呼吸。自発呼吸で、気道は大気圧です（人工呼吸器の圧はありません）。胸腔内圧の段だけを描いています';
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
        + '動脈は太い線、心室は細い濃い線で、線の右端に名前を添えています。凡例の動脈圧・心房圧は、数値の帯と同じ呼吸 1 周期ぶんの平均です（心室の最高圧・拡張末期圧は直前の拍の値）。'
        + '換気があるときは胸腔内圧（破線）を重ね、窓の長さを呼吸 2 周期にそろえます。拍ごとの収縮期圧と拡張期圧を点線で結び、'
        + '脈圧が最大と最小の拍に括弧を付けます（脈圧の呼吸性変動）。心房細動では、拍ごとのばらつきの主な原因は拍の間隔の不規則さなので、値を「拍ごとの脈圧のばらつき」と呼び、呼吸による変動とは区別できないことを添えます。そのほか脈圧変動として読めない状態では、値を「呼吸に伴う脈圧の揺れ」と呼び、読めない理由を添えます。'
        + '自発呼吸（洞調律）では、括弧の代わりに、呼吸 1 周期の中で収縮期圧が最大と最小の拍に印を付け、吸気での収縮期血圧の低下（mmHg）を出します。10 mmHg を超える低下が奇脈の目安です（Hamzaoui 2013）。'
        + '「呼吸」では、気道内圧（cmH₂O）と胸腔内圧（mmHg）を単位ごとに上下の段に分けて描きます（1 mmHg ＝ 1.36 cmH₂O）。自発呼吸と無呼吸では人工呼吸器の圧が無いので、胸腔内圧の段だけを描きます。'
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
