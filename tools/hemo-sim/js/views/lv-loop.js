/* 図：心室の圧容積ループ（左心系・右心系）
 *
 * 図は「いまの状態」を読むだけで、状態は書き換えない。詳しい約束は docs/UI.md。
 *
 * 描くもの
 *   - いまのループ（太線）と、回る点（短い尾）。記録 A・B・C の重ね描き（線種で区別）。
 *   - 収縮末期圧容積関係（直線。傾き＝心室全体の収縮末期エラスタンス）、拡張末期圧容積関係（曲線）、
 *     実効動脈エラスタンスの線（拡張末期容量から収縮末期の点へ）。
 *   - 収縮末期・拡張末期の点、弁の開閉の印、4 つの時相の名前。
 *   - 「エネルギー」：1 回仕事量（ループの面積）と収縮末期の位置エネルギーを塗り分け、圧容積面積を出す。
 *   - 圧の基準：「大気圧基準」（切り替えが切）と「経壁圧」（入）（胸腔内圧と心膜の圧を引いた圧）。
 *
 * 収縮末期の点と収縮末期圧容積関係の線は、同じ定義（経壁圧 ÷（容量 − 無負荷容量）が最大の時点）から作るので、
 * どちらの基準でも点は線の上に乗る。計算が同時点の組（esPoint・edPoint。経壁圧 ptm つき）を出していればそれを使い、
 * 無ければ 1 拍の時系列から同じ定義で求める。経壁圧は、時系列の胸腔内圧と心膜の圧（wave.pit・wave.pperi）を点ごとに引く。
 *
 * 数値の札は、ループと圧容積関係の線を避けた隅に置く。置ける隅が無ければ、図の上の行に 1 行で出す。
 * 注記は、数値（収縮末期・拡張末期）＞ 時相の名前 ＞ 線の名前 ＞ 弁の名前・記録の名前 の順に置き、重なるものは省く。
 * prefers-reduced-motion: reduce のときは、回る点と尾を描かず、軸の寄せも止める。
 */
(function () {
  'use strict';
  var App = window.HemoApp;

  var MMHG_ML_TO_J = 133.322e-6;   // 1 mmHg·mL ＝ 1.333 × 10⁻⁴ J

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function reducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (e) { return false; }
  }
  function num(v, d) { return fin(v) ? v.toFixed(d) : '—'; }
  function pick(o, names) {
    if (!o) return undefined;
    for (var i = 0; i < names.length; i++) if (o[names[i]] != null) return o[names[i]];
    return undefined;
  }
  // 点の形はいくつか受け付ける：{v, p} / {V, P} / {vol, pres} / [v, p]
  function asPoint(o) {
    if (!o) return null;
    if (Array.isArray(o)) return fin(o[0]) && fin(o[1]) ? { v: o[0], p: o[1], t: o[2] } : null;
    var v = pick(o, ['v', 'V', 'vol', 'esv', 'edv']), p = pick(o, ['p', 'P', 'pres', 'esp', 'edp']);
    return fin(v) && fin(p) ? { v: v, p: p, t: pick(o, ['t', 'time']) } : null;
  }

  var SIDES = {
    lv: {
      name: '左室', col: 'lv', vKey: 'vLv', pKey: 'pLv', oldV: 'lvV', oldP: 'lvP', relKey: 'lvRel',
      edv: 'edv', esv: 'esv', edp: 'edp', esp: 'esp', sv: 'sv', ef: 'ef', sw: 'swLv', pe: 'pe', pva: 'pva',
      esPoint: ['esPoint', 'lvEsPoint'], edPoint: ['edPoint', 'lvEdPoint'], eesMeas: ['eesMeasured', 'lvEesMeasured'],
      eaFwd: ['eaFwd'], sepSign: 1,
      valves: [
        { key: 'mvClose', anchor: ['right', 'below', 'above'], text: '僧帽弁閉鎖', open: false },
        { key: 'avOpen', anchor: ['right', 'left'], text: '大動脈弁開放', open: true },
        { key: 'avClose', anchor: ['right', 'below'], text: '大動脈弁閉鎖', open: false },
        { key: 'mvOpen', anchor: ['left', 'below'], text: '僧帽弁開放', open: true }
      ],
      vFloor: 100, pFloor: 60, pStep: 20, vStep: 20
    },
    rv: {
      name: '右室', col: 'rv', vKey: 'vRv', pKey: 'pRv', oldV: 'rvV', oldP: 'rvP', relKey: 'rvRel',
      edv: 'rvEdv', esv: 'rvEsv', edp: 'rvEdp', esp: 'rvEsp', sv: 'rvSv', ef: 'rvEf', sw: 'swRv', pe: 'peRv', pva: 'pvaRv',
      esPoint: ['rvEsPoint'], edPoint: ['rvEdPoint'], eesMeas: ['rvEesMeasured', 'eesRvMeasured'],
      eaFwd: ['rvEaFwd'], sepSign: -1,
      valves: [
        { key: 'tvClose', anchor: ['right', 'below', 'above'], text: '三尖弁閉鎖', open: false },
        { key: 'pvOpen', anchor: ['right', 'left'], text: '肺動脈弁開放', open: true },
        { key: 'pvClose', anchor: ['right', 'below'], text: '肺動脈弁閉鎖', open: false },
        { key: 'tvOpen', anchor: ['left', 'below'], text: '三尖弁開放', open: true }
      ],
      vFloor: 80, pFloor: 20, pStep: 10, vStep: 20
    }
  };

  /* ---------- 1 拍の解析（拍ごとに 1 回。結果は beat ごとにしまっておく） ---------- */

  function nearestIndex(arr, t) {
    if (!arr || !arr.length || !fin(t) || t < 0) return -1;
    var lo = 0, hi = arr.length - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (arr[mid] < t) lo = mid; else hi = mid; }
    return Math.abs(arr[lo] - t) <= Math.abs(arr[hi] - t) ? lo : hi;
  }

  // beat（いまの拍か記録の拍）と側から、描くのに要る量をまとめる。圧は大気圧基準のまま持ち、表示のときに基準を変える。
  function analyze(b, S) {
    if (!b) return null;
    var w = b.wave || {};
    var V = w[S.vKey] || b[S.oldV], P = w[S.pKey] || b[S.oldP];
    if (!V || !P || V.length < 4 || P.length !== V.length) return null;
    var n = V.length, i;
    var pitW = w.pit && w.pit.length === n ? w.pit : null;
    var periW = w.pperi && w.pperi.length === n ? w.pperi : null;
    var pitM = fin(b.pit) ? b.pit : 0, pperi = fin(b.pperi) ? b.pperi : 0;
    var ext = new Array(n);           // 各時点の「胸腔内圧＋心膜の圧」（時系列があれば点ごと。無ければ拍平均）
    for (i = 0; i < n; i++) ext[i] = (pitW && fin(pitW[i]) ? pitW[i] : pitM) + (periW && fin(periW[i]) ? periW[i] : pperi);
    var rel = b[S.relKey] || null;
    var v0 = rel && fin(rel.v0) ? rel.v0 : 0;

    // 収縮末期：計算の同時点の組があればそれ。無ければ「経壁圧 ÷（容量 − 無負荷容量）が最大」の時点
    var esRaw = pick(b, S.esPoint), es = asPoint(esRaw), iEs = -1, best = -Infinity;
    if (es) {
      var bd = Infinity;
      for (i = 0; i < n; i++) {
        var d = Math.abs(V[i] - es.v) + Math.abs(P[i] - es.p);
        if (d < bd) { bd = d; iEs = i; }
      }
    } else {
      for (i = 0; i < n; i++) {
        var x = V[i] - v0;
        if (x > 3 && fin(P[i])) {
          var r = (P[i] - ext[i]) / x;
          if (r > best) { best = r; iEs = i; }
        }
      }
      if (iEs >= 0) es = { v: V[iEs], p: P[iEs] };
    }
    if (!es) return null;
    // 経壁圧：計算が同時点の値（ptm）を出していればそれ。無ければ時系列の同じ時点の胸腔内圧＋心膜の圧を引く
    var extEs = esRaw && !Array.isArray(esRaw) && fin(esRaw.ptm) ? es.p - esRaw.ptm : iEs >= 0 ? ext[iEs] : pitM + pperi;
    var esTm = es.p - extEs;
    var slope = es.v - v0 > 0.5 ? esTm / (es.v - v0) : NaN;     // 線の傾き（点を必ず通る）

    // 拡張末期
    var edRaw = pick(b, S.edPoint), ed = asPoint(edRaw), iEd = -1;
    if (!ed && fin(b[S.edv]) && fin(b[S.edp])) ed = { v: b[S.edv], p: b[S.edp] };
    if (!ed) {   // 右室の拡張末期容量しか無いときは、容量が最大の時点
      var vmx = -Infinity;
      for (i = 0; i < n; i++) if (V[i] > vmx) { vmx = V[i]; iEd = i; }
      ed = { v: V[iEd], p: P[iEd] };
    } else {
      var bd2 = Infinity;
      for (i = 0; i < n; i++) {
        var d2 = Math.abs(V[i] - ed.v) + Math.abs(P[i] - ed.p) * 0.5;
        if (d2 < bd2) { bd2 = d2; iEd = i; }
      }
    }
    var edFromSim = !!(edRaw && !Array.isArray(edRaw) && fin(edRaw.ptm) && asPoint(edRaw));
    var extEd = edFromSim ? ed.p - edRaw.ptm : iEd >= 0 ? ext[iEd] : pitM + pperi;
    // 中隔の変位（拡張末期）。自由壁が囲む容量 ＝ 左室 − 変位 ／ 右室 ＋ 変位（docs/ARCHITECTURE.md 1.8）
    var vsEd = 0;
    if (w.vsept && iEd >= 0 && fin(w.vsept[iEd])) vsEd = w.vsept[iEd];
    else if (b.vsept && fin(b.vsept.ed)) vsEd = b.vsept.ed;
    var shift = S.sepSign * vsEd;      // 拡張末期圧容積関係を容量の向きにずらす量（左室は ＋変位、右室は −変位）：P ＝ f(V − shift)

    // 弁の開閉の時刻 → 時系列の位置
    var vt = b.valveT || {}, marks = [];
    S.valves.forEach(function (vv) {
      var k = nearestIndex(w.t, vt[vv.key]);
      if (k >= 0) marks.push({ key: vv.key, i: k, text: vv.text, open: vv.open, anchor: vv.anchor });
    });

    // 1 回拍出量・駆出率（無ければ容量から）
    var vmin = Infinity, vmax = -Infinity, pmin = Infinity, pmax = -Infinity;
    for (i = 0; i < n; i++) {
      if (V[i] < vmin) vmin = V[i]; if (V[i] > vmax) vmax = V[i];
      if (P[i] < pmin) pmin = P[i]; if (P[i] > pmax) pmax = P[i];
    }
    var sv = fin(b[S.sv]) ? b[S.sv] : vmax - vmin;
    var edvA = fin(b[S.edv]) ? b[S.edv] : vmax;
    var ef = fin(b[S.ef]) ? b[S.ef] : (edvA > 0 ? sv / edvA : NaN);
    // 実効動脈エラスタンス：収縮末期圧 ÷ 1 回拍出量（左室は計算の集計 ea。右室は同じ定義でここで求める）
    var ea = S === SIDES.lv && fin(b.ea) ? b.ea : (sv > 1 ? es.p / sv : NaN);
    var eaFwd = pick(b, S.eaFwd);

    // ループの面積（経壁圧で ∮P dV。時計回りの向きをそろえて正にする）
    var area = 0;
    for (i = 0; i < n; i++) {
      var j = (i + 1) % n;
      area -= 0.5 * ((P[i] - ext[i]) + (P[j] - ext[j])) * (V[j] - V[i]);
    }

    var out = {
      V: V, P: P, ext: ext, n: n, rel: rel, v0: v0, pperi: pperi,
      es: es, iEs: iEs, extEs: extEs, esTm: esTm, slope: slope,
      ed: ed, iEd: iEd, extEd: extEd, shift: shift, vsEd: vsEd,
      marks: marks, sv: sv, ef: ef, ea: ea, eaFwd: fin(eaFwd) ? eaFwd : null,
      eesMeas: pick(b, S.eesMeas), eesModel: S === SIDES.lv ? b.ees : b.eesRvEff,
      vmin: vmin, vmax: vmax, pmin: pmin, pmax: pmax, area: area,
      sw: b[S.sw], pe: b[S.pe], pva: b[S.pva]
    };
    // 位置エネルギーの領域（経壁圧）：無負荷容量 → 収縮末期の点 → 拡張末期圧容積関係に沿って戻る。面積は照合と、計算に値が無いとき（右室）に使う
    out.peTm = [];
    out.peFig = NaN;
    if (rel && fin(slope)) {
      out.peTm.push([v0, 0, 'es'], [es.v, esTm, 'es']);
      for (i = 0; i <= 40; i++) {
        var vv = es.v - (es.v - v0) * i / 40;
        out.peTm.push([vv, edpvr(out, vv), 'ed']);
      }
      var ar = 0;
      for (i = 0; i < out.peTm.length; i++) {
        var q1 = out.peTm[i], q2 = out.peTm[(i + 1) % out.peTm.length];
        ar += 0.5 * (q1[0] * q2[1] - q2[0] * q1[1]);
      }
      out.peFig = Math.abs(ar);
    }
    return out;
  }

  function cached(st, key, b, S) {
    var c = st[key];
    if (c && c.b === b) return c.a;
    var a = analyze(b, S);
    st[key] = { b: b, a: a };
    return a;
  }

  // 拡張末期圧容積関係（経壁圧）
  function edpvr(A, V) {
    var r = A.rel;
    if (!r || !fin(r.a) || !fin(r.b)) return NaN;
    return r.a * (Math.exp(r.b * (V - A.shift - r.v0)) - 1);
  }

  /* ---------- 置き場所の判定（画面の座標） ---------- */

  // 線分が四角に掛かるか（Liang–Barsky）
  function segHit(x1, y1, x2, y2, r) {
    if (Math.max(x1, x2) < r.x || Math.min(x1, x2) > r.x + r.w || Math.max(y1, y2) < r.y || Math.min(y1, y2) > r.y + r.h) return false;
    var t0 = 0, t1 = 1, dx = x2 - x1, dy = y2 - y1;
    var P = [-dx, dx, -dy, dy], Q = [x1 - r.x, r.x + r.w - x1, y1 - r.y, r.y + r.h - y1];
    for (var i = 0; i < 4; i++) {
      if (P[i] === 0) { if (Q[i] < 0) return false; continue; }
      var u = Q[i] / P[i];
      if (P[i] < 0) { if (u > t1) return false; if (u > t0) t0 = u; }
      else { if (u < t0) return false; if (u < t1) t1 = u; }
    }
    return true;
  }
  // 折れ線の集まり（データの値）のどれかが四角に掛かるか
  function hitsAny(p, lines, r) {
    for (var k = 0; k < lines.length; k++) {
      var L = lines[k];
      if (!L) continue;
      var prev = null;
      for (var i = 0; i < L.length; i++) {
        if (!L[i]) { prev = null; continue; }
        var c = [p.X(L[i][0]), p.Y(L[i][1])];
        if (!isFinite(c[0]) || !isFinite(c[1])) { prev = null; continue; }
        if (prev && segHit(prev[0], prev[1], c[0], c[1], r)) return true;
        prev = c;
      }
    }
    return false;
  }

  /* ---------- 描く ---------- */

  function draw(ctx, env) {
    var b = env.beat;
    var th = env.theme, plot = env.plot, st = env.pointer;
    var sideKey = env.opts.side === 'rv' ? 'rv' : 'lv';
    var S = SIDES[sideKey];
    var tm = !!env.opts.tm;
    var energy = !!env.opts.energy;
    var col = th[S.col];
    var A = b ? cached(st, '_a' + sideKey, b, S) : null;
    if (!A) {
      // まだ拍が無い・時系列が無いときは、空の軸だけ描く
      var p0 = plot.plot(ctx, {
        w: env.w, h: env.h, theme: th, fs: env.fs, lw: env.lw,
        x: { min: 0, max: S.vFloor, label: S.name + 'の容量（mL）' },
        y: { min: 0, max: S.pFloor, label: S.name + 'の圧（mmHg）' }
      });
      if (p0) { p0.note((S.vFloor) / 2, S.pFloor / 2, '最初の拍を待っています', { color: th.ink3, anchor: 'above' }); p0.done(); }
      return;
    }
    var snaps = (env.snapshots || []).map(function (s, k) {
      return { s: s, k: k, A: s && s.beat ? cached(st, '_s' + sideKey + k, s.beat, S) : null };
    }).filter(function (o) { return o.A; });

    // 表示の圧：大気圧基準ならそのまま、経壁圧なら胸腔内圧と心膜の圧を引く
    function disp(X, i) { return tm ? X.P[i] - X.ext[i] : X.P[i]; }
    function loopPts(X) {
      var pts = new Array(X.n);
      for (var i = 0; i < X.n; i++) pts[i] = [X.V[i], disp(X, i)];
      return pts;
    }
    /* ループを閉じてよいか。拍の頭と終わりの点を結ぶ線が、ループの中を横切るほど離れているときは閉じない。
     * 速い心房細動では、拍の区切りが心室の収縮の途中に来る拍があり（前の拍の収縮が次の拍へはみ出す）、
     * 閉じると収縮末期の角から拡張期の端へ斜めの直線が引かれるため。圧の差が 10 mmHg 以上かつ
     * ループの圧の幅の 12% を超えたら開いたまま描く（基準・頻脈・ゆっくりの心房細動ではほぼ 0〜6 mmHg）。 */
    function closable(X) {
      var n = X.n;
      if (n < 3) return true;
      var dp = Math.abs(disp(X, n - 1) - disp(X, 0));
      return !(dp >= 10 && dp > 0.12 * Math.max(1, X.pmax - X.pmin));
    }
    function esDisp(X) { return tm ? X.esTm : X.es.p; }
    function edDisp(X) { return tm ? X.ed.p - X.extEd : X.ed.p; }
    function espvrAt(X, V) { return X.slope * (V - X.v0) + (tm ? 0 : X.extEs); }
    function edpvrAt(X, V) { return edpvr(X, V) + (tm ? 0 : X.extEd); }

    // ---- 軸の範囲（広げるのはすぐ・縮めるのは 1.5 秒続いてから。どちらも滑らかに寄せる）
    var needV = A.vmax, needP = -Infinity, lowP = 0, i, all = [A].concat(snaps.map(function (o) { return o.A; }));
    all.forEach(function (X) {
      if (X.vmax > needV) needV = X.vmax;
      for (var j = 0; j < X.n; j++) {
        var pv = disp(X, j);
        if (pv > needP) needP = pv;
        if (pv < lowP) lowP = pv;
      }
    });
    var key = sideKey + (tm ? 'T' : 'A');
    var vMaxT = plot.autoMax(st, key + 'V', needV * 1.12 + 5, S.vStep, S.vFloor);
    var pMaxT = plot.autoMax(st, key + 'P', needP * 1.12 + 2, S.pStep, S.pFloor);
    var pMinT = lowP < -0.5 ? -plot.autoMax(st, key + 'Pn', -lowP + 1, 5, 5) : 0;
    var still = env.exporting || reducedMotion();     // 動きを減らす設定では、軸の寄せも回る点も止める
    var vMax = plot.easeTo(st, key + 'Ve', vMaxT, still);
    var pMax = plot.easeTo(st, key + 'Pe', pMaxT, still);
    var pMin = plot.easeTo(st, key + 'Pne', pMinT, still);

    // ---- 凡例（いまの拍と記録だけ。補助の線は線のそばに名前を書く）
    var legend = [{ text: 'いまの拍', color: col, lw: env.lw * 1.8 }];
    if (env.w < 460 && !snaps.length) legend = [];     // 小さな図で記録が無いときは、ループが 1 つなので省く
    snaps.forEach(function (o) {
      legend.push({ text: '記録 ' + o.s.name, color: th.snaps[o.k], dash: plot.SNAP_DASH[o.k], lw: env.lw * 1.15 });
    });
    // エネルギーの値（計算の集計。無ければ図から求めた値）
    var swV = fin(A.sw) ? A.sw : A.area;
    var peV = fin(A.pe) ? A.pe : A.peFig;    // 右室は計算に無いので、図の領域から求める
    function J(v) { return fin(v) ? (v * MMHG_ML_TO_J).toFixed(2) : '—'; }
    // スマートフォンなど小さな図：数値の札を図の中に置かず、題と凡例に入れる
    var tiny = env.w < 460 || env.h < 280;
    if (energy) {
      legend.push({ text: '1 回仕事量' + (tiny ? ' ' + J(swV) + ' J' : ''), color: col, fill: true });
      legend.push({ text: '位置エネルギー' + (tiny ? ' ' + J(peV) + ' J' : ''), color: th.aux, fill: true });
    }

    // 逆流が 1 mL/拍 を超えるときは、1 回拍出量と駆出率が逆流を含むことを断り、前へ出る 1 回拍出量を足す
    var regTot = sideKey === 'lv' ? Math.abs(fin(b.regAo) ? b.regAo : 0) + Math.abs(fin(b.regMv) ? b.regMv : 0)
      : Math.abs(fin(b.regTv) ? b.regTv : 0) + Math.abs(fin(b.regPv) ? b.regPv : 0);
    var svFwd = sideKey === 'lv' ? b.svFwd : b.rvSvFwd;
    var withReg = regTot > 1;
    var efLab = withReg ? '駆出率（逆流を含む）' : '駆出率', svLab = withReg ? '1 回拍出量（逆流を含む）' : '1 回拍出量';
    var efTxt = fin(A.ef) ? (A.ef * 100).toFixed(0) : '—';
    // 1 行で出すときの駆出率と 1 回拍出量（逆流があるときは、どちらも逆流を含むと断る）
    // 換気があるとき（拍ごとの値が数値の帯の周期の平均と違って見えるとき）は、1 拍の値だと分かるよう「この拍：」を頭に付ける
    var perBeat = !!(b && b.vent && b.vent !== 'none');
    var efSvLine = (perBeat ? 'この拍：' : '') + '駆出率 ' + efTxt + '%・1 回拍出量 ' + num(A.sv, 0) + ' mL' + (withReg ? '（ともに逆流を含む）' : '');
    // 小さな図の題：1 行目に駆出率と 1 回拍出量、2 行目に（あれば）前へ出る 1 回拍出量と圧容積面積
    var tinyL2 = [];
    if (withReg && fin(svFwd)) tinyL2.push('前へ出る 1 回拍出量 ' + svFwd.toFixed(0) + ' mL');
    if (energy) tinyL2.push('圧容積面積 ' + J(fin(A.pva) ? A.pva : swV + peV) + ' J');
    // 縦軸の名前：図の高さに入らないとき（講義向けの大きな文字・低い枠）は短くする
    var yLab = tiny ? (tm ? '経壁圧（mmHg）' : '圧（mmHg）') : tm ? S.name + 'の経壁圧（mmHg）' : S.name + 'の圧（mmHg、大気圧基準）';
    ctx.save(); ctx.font = plot.fz(env.fs * 0.95) + 'px ' + plot.FONT_UI;
    if (!tiny && ctx.measureText(yLab).width > env.h - env.fs * 8) yLab = tm ? '経壁圧（mmHg）' : '圧（mmHg）';
    ctx.restore();
    var spec = {
      w: env.w, h: env.h, theme: th, fs: env.fs, lw: env.lw,
      x: { min: 0, max: vMax, label: S.name + 'の容量（mL）' },
      y: { min: pMin, max: pMax, label: yLab, short: 'mmHg' },
      legend: legend, legendPos: 'top',
      title: null
    };
    if (tiny) {
      // 小さな図の題（入りきらなければ省略記号で切る。幅は図の枠の幅の見積もり）
      ctx.save(); ctx.font = '600 ' + plot.fz(env.fs) + 'px ' + plot.FONT_UI;
      var twT = env.w - env.fs * 5.2;
      spec.title = plot.fitText(ctx, efSvLine, twT) + (tinyL2.length ? '\n' + plot.fitText(ctx, tinyL2.join('・'), twT) : '');
      ctx.restore();
    }
    var p = plot.plot(ctx, spec);
    if (!p) return;
    var small = tiny || (p.x1 - p.x0) < 330 || (p.y0 - p.y1) < 200;
    var lwAux = Math.max(1, env.lw * 0.75);

    // ---- 補助の線の形（データの値）。描くのは後で。数値の札の置き場所を決めるのにも使う
    var espLine = null, labelESP = null, dia = null, labelEDP = null;
    if (fin(A.slope) && A.slope > 0) {
      var vTop = A.v0 + (pMax - (tm ? 0 : A.extEs)) / A.slope;
      var vEnd = Math.min(vTop, vMax);
      espLine = [[A.v0, espvrAt(A, A.v0)], [vEnd, espvrAt(A, vEnd)]];
      // 名前は線の上の方（収縮末期の点より上）
      var vLab = A.es.v + (vEnd - A.es.v) * 0.55;
      labelESP = [vLab, espvrAt(A, vLab)];
    }
    if (A.rel) {
      dia = [];
      var nn = 80, vLo = Math.max(0, A.v0 + A.shift), vHi = vMax, lastIn = null;
      for (i = 0; i <= nn; i++) {
        var v1 = vLo + (vHi - vLo) * i / nn, pv1 = edpvrAt(A, v1);
        if (!fin(pv1)) continue;
        dia.push([v1, pv1]);
        if (pv1 < pMax * 0.9) lastIn = [v1, pv1];
        if (pv1 > pMax * 1.2) break;
      }
      labelEDP = lastIn;
    }
    var edvLine = fin(A.ed.v) ? A.ed.v : A.vmax;
    var eaLine = [[edvLine, 0], [A.es.v, esDisp(A)]];
    var labelEA = [edvLine - (edvLine - A.es.v) * 0.3, esDisp(A) * 0.3];

    // ---- 数値の札の中身
    function makeRows() {
      var r = [];
      if (tm) r.push({ head: '経壁圧 ＝ ' + S.name + 'の圧 − 胸腔内圧 − 心膜の圧', color: th.ink2 });
      if (perBeat) r.push({ head: 'この拍の値', color: th.ink2 });
      r.push({ label: efLab, value: fin(A.ef) ? (A.ef * 100).toFixed(0) : null, unit: '%' });
      r.push({ label: svLab, value: fin(A.sv) ? A.sv.toFixed(0) : null, unit: 'mL' });
      if (withReg) r.push({ label: '前へ出る 1 回拍出量', value: fin(svFwd) ? svFwd.toFixed(0) : null, unit: 'mL' });
      if (!small) {
        r.push({ label: '収縮末期エラスタンス', value: fin(A.slope) ? A.slope.toFixed(2) : null, unit: 'mmHg/mL' });
        r.push({ label: '実効動脈エラスタンス', value: fin(A.ea) ? A.ea.toFixed(2) : null, unit: 'mmHg/mL' });
        if (A.eaFwd != null && Math.abs(A.eaFwd - A.ea) > 0.05) {
          r.push({ label: '同（前方の 1 回拍出量で）', value: A.eaFwd.toFixed(2), unit: 'mmHg/mL' });
        }
      }
      if (energy) {
        var swJ = fin(A.sw) ? A.sw : A.area;
        var peJ = fin(A.pe) ? A.pe : A.peFig;
        var pvaJ = fin(A.pva) ? A.pva : (fin(swJ) && fin(peJ) ? swJ + peJ : NaN);
        r.push({ label: '1 回仕事量', value: fin(swJ) ? (swJ * MMHG_ML_TO_J).toFixed(2) : null, unit: 'J', swatch: { color: col, fill: true, alpha: 0.4 } });
        r.push({ label: fin(A.pe) ? '位置エネルギー' : '位置エネルギー（図から）', value: fin(peJ) ? (peJ * MMHG_ML_TO_J).toFixed(2) : null, unit: 'J', swatch: { color: th.aux, fill: true, alpha: 0.5 } });
        r.push({ label: '圧容積面積', value: fin(pvaJ) ? (pvaJ * MMHG_ML_TO_J).toFixed(2) : null, unit: 'J' });
      }
      if (!tm && !small) {
        var lift = (A.extEs + A.extEd) / 2;
        if (Math.abs(lift) >= 3) r.push({ label: '胸腔内圧＋心膜の圧', value: lift.toFixed(0), unit: 'mmHg', labelColor: th.ink3 });
      }
      return r;
    }
    // ---- 数値の札の置き場所：ループ・記録のループ・圧容積関係の線・実効動脈エラスタンスの線を避けた隅。
    // 置ける隅が無ければ、図の上の行に 1 行で出す（入る項目だけ）
    var rows = tiny ? [] : makeRows(), boxCorner = null;
    if (!tiny) {
      var closed = function (X) { var q = loopPts(X); if (closable(X)) q.push(q[0]); return q; };
      var obst = [closed(A), espLine, dia, eaLine].concat(snaps.map(function (o) { return closed(o.A); }));
      var boxOpt = { size: env.fs * (small ? 0.78 : 0.84), maxW: (p.x1 - p.x0) * (small ? 0.62 : 0.5) };
      ['tr', 'tl', 'br', 'bl'].some(function (c) {
        var o = { corner: c, dry: true }; for (var k in boxOpt) o[k] = boxOpt[k];
        var r = p.panel(rows, o);
        if (!r || r.h > (p.y0 - p.y1) - 4 || r.w > (p.x1 - p.x0) - 4) return false;
        if (hitsAny(p, obst, { x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 })) return false;
        boxCorner = c; return true;
      });
      if (!boxCorner) {
        // 1 行の題に入る項目だけ並べる
        // 逆流があるときは 2 行（2 行目の頭に前へ出る 1 回拍出量）。無いときは 1 行
        var items = [];
        if (energy) items.push('圧容積面積 ' + J(fin(A.pva) ? A.pva : swV + peV) + ' J');
        if (fin(A.slope)) items.push('収縮末期エラスタンス ' + A.slope.toFixed(2) + ' mmHg/mL');
        if (fin(A.ea)) items.push('実効動脈エラスタンス ' + A.ea.toFixed(2) + ' mmHg/mL');
        ctx.save();
        ctx.font = '600 ' + plot.fz(env.fs) + 'px ' + plot.FONT_UI;
        var tw = p.x1 - p.x0;
        var fill = function (t) {
          while (items.length && ctx.measureText(t + '・' + items[0]).width <= tw) t += '・' + items.shift();
          return ctx.measureText(t).width > tw ? plot.fitText(ctx, t, tw) : t;
        };
        var t = fill(efSvLine);
        if (withReg && fin(svFwd)) t += '\n' + fill('前へ出る 1 回拍出量 ' + svFwd.toFixed(0) + ' mL');
        ctx.restore();
        spec.title = t;
        p = plot.plot(ctx, spec);       // 題の行のぶん、図を描き直す
        if (!p) return;
        rows = [];
      }
    }

    p.clip();

    // ---- エネルギー（ループの面積と、収縮末期の位置エネルギー）
    var peArea = NaN, peCentroid = null;
    if (energy && fin(A.slope) && A.rel) {
      if (closable(A)) p.area(loopPts(A), { color: col, alpha: 0.2 });
      // 収縮末期圧容積関係（無負荷容量 → 収縮末期の点）、収縮末期の容量で縦に下りて拡張末期圧容積関係、それに沿って無負荷容量へ戻る
      var vEs = A.es.v, pe = A.peTm.map(function (q) { return [q[0], q[1] + (tm ? 0 : (q[2] === 'es' ? A.extEs : A.extEd))]; });
      p.area(pe, { color: th.aux, alpha: 0.32 });
      peArea = A.peFig;
      peCentroid = [A.v0 + (vEs - A.v0) * 0.62, (tm ? 0 : A.extEs) + A.esTm * 0.42];
    }

    // ---- 補助の線（細い実線。記録の線種と紛れないように）
    if (espLine) p.line(espLine, { color: th.aux, lw: lwAux * 1.15 });
    if (dia) p.line(dia, { color: th.aux, lw: lwAux * 1.15 });
    // 実効動脈エラスタンス：拡張末期容量（圧 0）から収縮末期の点へ
    p.line(eaLine, { color: th.ink2, lw: lwAux, dash: null });

    // ---- 記録のループ
    snaps.forEach(function (o) {
      p.line(loopPts(o.A), { color: th.snaps[o.k], dash: plot.SNAP_DASH[o.k], lw: env.lw * 1.15, close: closable(o.A) });
    });

    // ---- いまのループ
    var cur = loopPts(A);
    p.line(cur, { color: col, lw: env.lw * 1.8, close: closable(A) });

    // ---- 弁の開閉の印
    var showValveText = !small;
    A.marks.forEach(function (mk) {
      // 閉鎖は塗ったひし形、開放は白抜きの丸
      if (mk.open) p.dot(A.V[mk.i], disp(A, mk.i), { color: th.paper, ring: th.ink, r: env.lw * 1.25, ringW: env.lw * 0.9 });
      else p.dot(A.V[mk.i], disp(A, mk.i), { color: th.ink, r: env.lw * 1.15, shape: 'diamond', ringW: env.lw * 0.6 });
    });

    // ---- 収縮末期（丸）と拡張末期（四角）
    p.dot(A.es.v, esDisp(A), { color: th.eq, r: env.lw * 2.0 });
    p.dot(A.ed.v, edDisp(A), { color: th.eq, r: env.lw * 1.9, shape: 'square' });

    // ---- 回る点（短い尾）。書き出しと、動きを減らす設定では描かない（ループは拍ごとに更新される）
    var now = env.now;
    if (!still && now && now.I && now.V && now.P) {
      var idx = sideKey === 'lv' ? now.I.LV : now.I.RV;
      var nv = now.V[idx], np = now.P[idx];
      if (fin(nv) && fin(np)) {
        // 経壁圧：いまの胸腔内圧と心膜の圧を引く（ループの線も点ごとに引いている）
        if (tm) np -= (fin(now.pit) ? now.pit : 0) + (fin(now.pperi) ? now.pperi : A.pperi);
        // 尾は直前の拍の時系列から、いまの拍の中の時刻の手前 0.12 秒ぶんを取る（コマの間隔に左右されず、ループの形に沿う）
        var wt = b.wave && b.wave.t, tc = now.tc, tail = [];
        // 状態が跳んだとき（基準に戻す・病態を当てる・まとめて進めた直後）は、描いている拍といまの点が
        // 別の状態のものになりうる。そのときは尾を描かない（前の位置から直線でつながるのを防ぐ）。
        // いまの時刻が描いている拍の終わりより前（時間が戻った）か、次の拍を越えて先へ進んでいる。
        var jumped = fin(now.t) && fin(b.t) && fin(b.T) && (now.t < b.t - 1e-6 || now.t - b.t > b.T * 1.05 + 0.05);
        if (!jumped && wt && wt.length === A.n && fin(tc)) {
          var Tw = wt[A.n - 1], span = 0.12;
          for (i = 0; i < A.n; i++) {
            var age = tc - wt[i];
            if (age < 0) age += Tw + (wt[1] - wt[0]);
            if (age >= 0 && age <= span) tail.push([age, A.V[i], disp(A, i)]);
          }
          tail.sort(function (a1, a2) { return a2[0] - a1[0]; });
          // 尾のいちばん新しい点といまの点、尾の隣どうしの点が離れすぎている（図の幅・高さの 12% を超える）ときも、つなぎ直す
          var gapPx = 0.12 * Math.min(p.x1 - p.x0, p.y0 - p.y1);
          var far = function (q1, q2) { return Math.hypot(p.X(q1[1]) - p.X(q2[1]), p.Y(q1[2]) - p.Y(q2[2])) > gapPx; };
          for (i = 1; i < tail.length && tail.length; i++) if (far(tail[i - 1], tail[i])) { tail = []; break; }
          if (tail.length && far(tail[tail.length - 1], [0, nv, np])) tail = [];
        }
        tail.push([0, nv, np]);
        var segs = 6;
        for (var sg = 0; sg < segs; sg++) {
          var part = tail.filter(function (q) { return q[0] <= 0.12 * (segs - sg) / segs + 1e-9 && q[0] >= 0.12 * (segs - sg - 1) / segs - 0.005; });
          if (part.length > 1) p.line(part.map(function (q) { return [q[1], q[2]]; }),
            { color: col, lw: env.lw * (1.4 + 2.2 * (sg + 1) / segs), alpha: 0.12 + 0.55 * (sg + 1) / segs });
        }
        p.dot(nv, np, { color: col, r: env.lw * 2.5 });
      }
    }
    p.unclip();

    // ---- 数値の札（線を避けた隅。置けなければ上の題の行に出してある）
    if (boxCorner && rows.length) {
      var bo = { corner: boxCorner, size: env.fs * (small ? 0.78 : 0.84), maxW: (p.x1 - p.x0) * (small ? 0.62 : 0.5) };
      p.panel(rows, bo);
    }

    // ---- 注記。優先順位：数値（収縮末期・拡張末期）＞ 時相の名前 ＞ 線の名前 ＞ 弁の名前・記録の名前・位置エネルギー。
    // どれも、先に置いた注記・数値の札と重なるなら省く（optional）。数値の注記は、長い形が入らなければ短い形にする。
    var nfs = env.fs * (small ? 0.74 : 0.8);
    function noteTry(xv, yv, texts, o) {
      for (var q = 0; q < texts.length; q++) {
        if (!texts[q]) continue;
        p.note(xv, yv, texts[q], o);
        if (p.lastNote) return true;
      }
      return false;
    }
    var ALL4 = function (first) { var a = [first, 'right', 'above', 'left', 'below']; return a.filter(function (x, k) { return a.indexOf(x) === k; }); };
    if (!tiny) {
      noteTry(A.es.v, esDisp(A), [small ? null : '収縮末期 ' + num(A.es.v, 0) + ' mL・' + num(esDisp(A), 0) + ' mmHg', '収縮末期'],
        { color: th.ink, box: true, size: nfs, anchor: ['left', 'above', 'below', 'right'], optional: true });
      noteTry(A.ed.v, edDisp(A), [small ? null : '拡張末期 ' + num(A.ed.v, 0) + ' mL・' + num(edDisp(A), 0) + ' mmHg', '拡張末期'],
        { color: th.ink, box: true, size: nfs, anchor: ['right', 'below', 'above', 'left'], optional: true });
    }

    // 4 つの時相（弁の印のあいだの中ほど）
    var mk = {};
    A.marks.forEach(function (q) { mk[q.key] = q.i; });
    var k1 = S.valves[0].key, k2 = S.valves[1].key, k3 = S.valves[2].key, k4 = S.valves[3].key;
    // 時相の名前の位置：等容の 2 つは両端の弁の印の中点、駆出は圧が最高の時点、充満は圧が最低の時点
    function between(a, c) {
      if (a == null || c == null) return null;
      return [(A.V[a] + A.V[c]) / 2, (disp(A, a) + disp(A, c)) / 2];
    }
    function extreme(a, c, hi) {
      if (a == null || c == null) return null;
      var len = (c - a + A.n) % A.n, bi = -1, bv = hi ? -Infinity : Infinity;
      for (var q = 0; q <= len; q++) {
        var ii = (a + q) % A.n, pv = disp(A, ii);
        if (hi ? pv > bv : pv < bv) { bv = pv; bi = ii; }
      }
      return bi >= 0 ? [A.V[bi], bv] : null;
    }
    // 駆出の名前：圧が最高の時点が駆出の端に寄っているとき（速い心房細動などで、最高が収縮末期の角に来る）は、
    // 角の注記や縦の線に掛からないよう、駆出の容量の中ほどに置く（容量で見て開放・閉鎖から 20% 以内なら）
    function ejectAt(a, c) {
      var at = extreme(a, c, true);
      if (!at || a == null || c == null) return at;
      var va = A.V[a], vc = A.V[c], span = Math.abs(va - vc);
      if (!(span > 3)) return at;
      var f = Math.abs(at[0] - va) / span;           // 容量で見た位置（0 ＝ 開放、1 ＝ 閉鎖）
      if (f > 0.2 && f < 0.8) return at;
      // 駆出の中で、容量が開放と閉鎖の中ほどにいちばん近い点
      var len = (c - a + A.n) % A.n, vm = (va + vc) / 2, q, ii, bi = -1, bd = Infinity;
      for (q = 0; q <= len; q++) { ii = (a + q) % A.n; if (Math.abs(A.V[ii] - vm) < bd) { bd = Math.abs(A.V[ii] - vm); bi = ii; } }
      return bi >= 0 ? [A.V[bi], disp(A, bi)] : at;
    }
    var phases = [
      { at: extreme(mk[k4], mk[k1], false), text: '充満', anchor: ['below', 'above', 'right', 'left'] },
      { at: between(mk[k1], mk[k2]), text: '等容収縮', anchor: ['right', 'left', 'above', 'below'] },
      { at: ejectAt(mk[k2], mk[k3]), text: '駆出', anchor: ['above', 'below', 'right', 'left'] },
      { at: between(mk[k3], mk[k4]), text: '等容弛緩', anchor: ['left', 'right', 'below', 'above'] }
    ];
    phases.forEach(function (ph) {
      if (!ph.at) return;
      p.note(ph.at[0], ph.at[1], ph.text, { color: col, weight: 600, size: nfs, anchor: ph.anchor, offset: env.fs * 0.55, optional: true });
    });
    // ここから先の注記（線の名前・弁の名前）は、ループの外形を避ける（時相の名前は先に置いてあるので影響しない）
    p.avoid({ x: p.X(A.vmin), y: p.Y(A.pmax - (tm ? A.extEs : 0)), w: p.X(A.vmax) - p.X(A.vmin), h: p.Y(A.pmin) - p.Y(A.pmax) });
    if (labelESP) p.note(labelESP[0], labelESP[1], '収縮末期圧容積関係', { color: th.ink3, size: nfs, box: true, anchor: ['right', 'left', 'below', 'above'], optional: true });
    if (labelEDP) p.note(labelEDP[0], labelEDP[1], '拡張末期圧容積関係', { color: th.ink3, size: nfs, box: true, anchor: ['left', 'above', 'below'], optional: true });
    if (labelEA && !small) p.note(labelEA[0], labelEA[1], '実効動脈エラスタンス', { color: th.ink2, size: nfs, box: true, anchor: ['right', 'left', 'above'], optional: true });
    if (showValveText) {
      A.marks.forEach(function (q) {
        p.note(A.V[q.i], disp(A, q.i), q.text, { color: th.ink2, size: nfs * 0.9, anchor: q.anchor, offset: env.fs * 0.6, optional: true });
      });
    }
    // 記録の名前（拡張末期のそば。いまの状態の注記と重なるなら別の向き、それでも重なるなら省く。凡例にも名前がある）
    snaps.forEach(function (o) {
      p.note(o.A.ed.v, edDisp(o.A), o.s.name, { color: th.snaps[o.k], weight: 700, box: true, size: env.fs * 0.9, anchor: ALL4('right'), optional: true });
    });
    if (energy && peCentroid && !small) {
      p.note(peCentroid[0], peCentroid[1], '位置エネルギー', { color: th.ink2, size: nfs * 0.92, box: true, boxAlpha: 0.6, anchor: ['left', 'below'], optional: true });
    }

    // ---- ポインターで容量と圧を読む
    if (env.hover && !env.exporting) {
      var hx = env.hover.x, hy = env.hover.y;
      if (hx >= p.x0 && hx <= p.x1 && hy >= p.y1 && hy <= p.y0) {
        var c2 = p.ctx;
        c2.save();
        c2.strokeStyle = th.axis; c2.lineWidth = 1; c2.setLineDash([3, 3]);
        c2.beginPath(); c2.moveTo(hx, p.y1); c2.lineTo(hx, p.y0); c2.moveTo(p.x0, hy); c2.lineTo(p.x1, hy); c2.stroke();
        c2.restore();
        var hv = p.invX(hx), hp = p.invY(hy);
        p.note(hv, hp, '容量 ' + hv.toFixed(0) + ' mL・' + (tm ? '経壁圧 ' : '圧 ') + hp.toFixed(0) + ' mmHg',
          { color: th.ink, box: true, boxAlpha: 0.95, size: env.fs * 0.85 });
      }
    }
    p.done();

    // 照合用（試験から読む。描画には使わない）
    st.check = {
      side: sideKey, tm: tm, area: A.area, sw: A.sw, pe: A.pe, pva: A.pva, peArea: peArea,
      slope: A.slope, eesModel: A.eesModel, eesMeas: A.eesMeas,
      es: { v: A.es.v, p: A.es.p, disp: esDisp(A), line: espvrAt(A, A.es.v), loop: A.iEs >= 0 ? disp(A, A.iEs) : null, loopV: A.iEs >= 0 ? A.V[A.iEs] : null },
      ed: { v: A.ed.v, p: A.ed.p, disp: edDisp(A), curve: edpvrAt(A, A.ed.v), loop: A.iEd >= 0 ? disp(A, A.iEd) : null, loopV: A.iEd >= 0 ? A.V[A.iEd] : null },
      sim: { esv: b[S.esv], esp: b[S.esp] }, extEs: A.extEs, extEd: A.extEd, vsEd: A.vsEd,
      axis: [vMax, pMin, pMax]
    };
  }

  function describe(env) {
    var b = env.beat;
    if (!b) return '';
    var rv = env.opts.side === 'rv';
    var head = (rv ? '右室' : '左室') + (env.opts.tm ? '、経壁圧' : '、大気圧基準') + '。';
    return rv
      ? head + '拡張末期容量 ' + num(b.rvEdv, 0) + ' mL、収縮末期容量 ' + num(b.rvEsv, 0) + ' mL、1 回拍出量 ' + num(b.rvSv, 0) + ' mL'
      : head + '拡張末期容量 ' + num(b.edv, 0) + ' mL、収縮末期容量 ' + num(b.esv, 0) + ' mL、駆出率 '
        + (fin(b.ef) ? (b.ef * 100).toFixed(0) : '—') + '%、1 回仕事量 ' + (fin(b.swLv) ? (b.swLv * MMHG_ML_TO_J).toFixed(2) : '—') + ' J';
  }

  App.registerView({
    id: 'lv-loop',
    name: '圧容積ループ',
    group: '心室',
    kind: 'canvas',
    controls: [
      { id: 'side', type: 'segment', label: '心室', value: 'lv', options: [{ value: 'lv', label: '左心系' }, { value: 'rv', label: '右心系' }] },
      // 切ると大気圧基準、入れると経壁圧（胸腔内圧と心膜の圧を引いた圧）。見出しの幅に収めるため 1 つの切り替えにする
      { id: 'tm', type: 'toggle', label: '経壁圧', value: false },
      { id: 'energy', type: 'toggle', label: 'エネルギー', value: false }
    ],
    pointer: { hover: true },
    reading: {
      simple: '横が心室の中の血液の量、縦がその中の圧です。1 拍のあいだに点は反時計回りに 1 周します。'
        + '右下の角で弁が切り替わって押し出しが始まり（等容収縮）、上の辺で血液を送り出し（駆出）、左上の角で押し出しが終わり（収縮末期）、'
        + '左の辺で力が抜け（等容弛緩）、下の辺でふたたび血液がたまります（充満）。囲まれた面積が、その 1 拍で心室がした仕事の大きさです。',
      precise: '圧容積ループです。収縮末期の点を通る直線（収縮末期圧容積関係）の傾きが収縮末期エラスタンスで、収縮の強さを表します。'
        + 'この図の直線は、経壁圧 ÷（容量 − 無負荷容量）が最大になる時点を収縮末期とし、その点と無負荷容量を結んだものなので、点は必ず線の上に乗ります。'
        + '傾きは心室中隔を介した相互作用を含む「心室全体として見える」値です。'
        + '拡張末期の点を通る曲線が拡張末期圧容積関係で、心室の硬さを表します。'
        + '拡張末期容量と収縮末期の点を結ぶ直線の傾き（符号を除く）が実効動脈エラスタンス（収縮末期圧 ÷ 1 回拍出量）で、動脈側の負荷を表します。'
        + '「エネルギー」を入れると、ループの面積（1 回仕事量）と、収縮末期圧容積関係・拡張末期圧容積関係・収縮末期の点で囲まれる領域（位置エネルギー）を塗り分け、'
        + '和である圧容積面積（心筋の酸素消費量とよく比例する）を出します。値は計算部分が経壁圧で数えたものです。'
        + '「経壁圧」を切ったとき（大気圧基準）は測ったままの圧で、胸腔内圧と心膜の圧のぶんだけ全体が持ち上がります（心タンポナーデや呼気終末陽圧で目立つ）。'
        + '「経壁圧」を入れると、それを引いた、心筋の壁にかかる圧で描きます。',
      axes: [
        { name: '横軸', text: '心室の容量（mL）。0 は心室が空の状態です。' },
        { name: '縦軸', text: '心室の圧（mmHg）。見出しの「経壁圧」で、大気圧基準と経壁圧を切り替えます。' },
        { name: '線と印', text: '太い実線がいまの拍、記録 A は破線、B は一点鎖線、C は点線です。細い灰色の直線と曲線が圧容積関係、細い濃い線が実効動脈エラスタンス。大きな丸が収縮末期、大きな四角が拡張末期、小さな塗ったひし形が弁の閉鎖、小さな白抜きの丸が弁の開放です。' }
      ]
    },
    describe: describe,
    draw: draw
  });
})();
