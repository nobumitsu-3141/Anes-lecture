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
      eaFwd: ['eaFwd'], sepSign: 1, qOut: 'qAv', qIn: 'qMv', outName: '大動脈弁', reg: ['regAo', 'regMv'], svFwd: 'svFwd',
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
      eaFwd: ['rvEaFwd'], sepSign: -1, qOut: 'qPv', qIn: 'qTv', outName: '肺動脈弁', reg: ['regTv', 'regPv'], svFwd: 'rvSvFwd',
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
    if (!ed) {   // 右室の拡張末期容量しか無いときは、容量が最大の時点（つないだループでは駆出の前まで）
      var vmx = -Infinity, iTo = b._edTo != null ? Math.min(n - 1, b._edTo) : n - 1;
      for (i = 0; i <= iTo; i++) if (V[i] > vmx) { vmx = V[i]; iEd = i; }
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

    /* 弁の開閉：1 拍の時系列の流量から求め直す（plot-kit の beat.valves。1 拍の図と同じ決め方）。
     * つないだループ（前の拍の収縮の始まり → この拍の収縮の始まり）では、頭が房室弁の閉鎖。
     * 流量の時系列が無いときだけ、計算の valveT を使う。 */
    var marks = [], VV = null, BKt = window.PlotKit && window.PlotKit.beat;
    var qo = w[S.qOut], qi = w[S.qIn];
    if (BKt && qo && qi && qo.length === n && qi.length === n) {
      VV = BKt.valves({ qOut: qo, qIn: qi, pV: P, n: n, dt: w.t && n > 1 ? (w.t[n - 1] - w.t[0]) / (n - 1) : 0.001, circular: !b._loop });
      if (b._loop && b._cut !== 'rise') VV.inClose = 0;
      else if (b._loop) {
        // 圧の立ち上がりで切ったつないだループ：房室弁は終わりのほう（次の収縮の前）で閉じる。いちばん後ろの開→閉
        VV.inClose = -1;
        for (var zc = n - 1; zc > Math.max(0, VV.inOpen); zc--) if (VV.inMask[zc - 1] && !VV.inMask[zc]) { VV.inClose = zc; break; }
      }
      var at = [VV.inClose, VV.outOpen, VV.outClose, VV.inOpen];
      S.valves.forEach(function (vv, k) {
        if (at[k] >= 0 && at[k] < n) marks.push({ key: vv.key, i: at[k], text: vv.text, open: vv.open, anchor: vv.anchor });
      });
    } else {
      var vt = b.valveT || {};
      S.valves.forEach(function (vv) {
        var k = nearestIndex(w.t, vt[vv.key]);
        if (k >= 0) marks.push({ key: vv.key, i: k, text: vv.text, open: vv.open, anchor: vv.anchor });
      });
    }
    var ejected = VV ? VV.ejected : b.ejected !== false;

    // 1 回拍出量・駆出率（無ければ容量から）
    var vmin = Infinity, vmax = -Infinity, pmin = Infinity, pmax = -Infinity;
    for (i = 0; i < n; i++) {
      if (V[i] < vmin) vmin = V[i]; if (V[i] > vmax) vmax = V[i];
      if (P[i] < pmin) pmin = P[i]; if (P[i] > pmax) pmax = P[i];
    }
    // 図から求めるとき：拡張末期の容量 − いちばん小さい容量（つないだループの終わりは次の拍の拡張末期なので、最大は使わない）
    var sv = fin(b[S.sv]) ? b[S.sv] : (fin(ed.v) ? ed.v : vmax) - vmin;
    var edvA = fin(b[S.edv]) ? b[S.edv] : fin(ed.v) ? ed.v : vmax;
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

    /* 計算の「拡張末期」の点は、心室が収縮を始める直前の時点（拡張末期圧容積関係の上に乗る）。頻脈に弁の狭窄が
     * 重なった状態などでは、そのあとも房室弁が閉じるまで充満が続き、数値の拡張末期容量（その拍の最大の容量＝ループの
     * 右下の角）と離れる。離れが大きいとき（3 mL と 1 回拍出量の 5% の大きいほうを超える）は、四角の名前を
     * 「心室の興奮開始」にし、実効動脈エラスタンスの線は数値の拡張末期容量から引く（傾きが 収縮末期圧 ÷ 1 回拍出量 になる）。
     * 「収縮の開始」とは呼ばない：前の拍の弛緩が残る状態では、この時点のあともしばらく圧が下がり、力学的な収縮（圧の立ち上がり）は
     * もっと後になる。図の読み方では、ループの始まりを「房室弁が閉じた時点」と書き、この点と言葉を分ける。 */
    var edLate = null;
    if (edFromSim && fin(b[S.edv]) && fin(sv) && b[S.edv] - ed.v > Math.max(3, 0.05 * sv)) edLate = { v: b[S.edv], gap: b[S.edv] - ed.v };

    var out = {
      V: V, P: P, ext: ext, n: n, rel: rel, v0: v0, pperi: pperi,
      es: es, iEs: iEs, extEs: extEs, esTm: esTm, slope: slope,
      ed: ed, iEd: iEd, extEd: extEd, shift: shift, vsEd: vsEd, edLate: edLate,
      marks: marks, VV: VV, ejected: ejected, src: b._src || b, loop: !!b._loop,
      sv: sv, ef: ef, ea: ea, eaFwd: fin(eaFwd) ? eaFwd : null,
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

  function cached(st, key, b, S, prev, irregular, live, hold) {
    var c = st[key];
    var nLive = live && live.t ? live.t.length : -1;
    // 進行中の拍とつなぐときは、終わりが決まるまで（伸びているあいだ）は記録が伸びるたびに作り直す
    if (c && c.b === b && c.prev === (prev || null) && c.irr === !!irregular && c.live === !!live && (!live || c.done || c.nLive === nLive)) return c.a;
    var a = null;
    if (live) {
      var LL = composeLive(b, live, S, irregular);
      /* 拍が替わった直後で、新しい拍の心室がまだ弛緩の途中（充満が始まっていない）なら、すぐ前の拍の輪を出し続ける。
       * 速い心拍では拍の窓より弛緩が長く、ここで描き替えると輪の下半分（弛緩の残りと充満）が毎拍一瞬だけ消えて点滅する。
       * 出し続けるのは、再生中（hold）で、覚えている輪が「すぐ前の拍」のものであるときだけ。
       * 一時停止中の「1 拍進める」は拍の替わり目ちょうどで止まるので、条件を付けないと、押すたびに古い輪を返して
       * 輪と札が止めたときの拍のまま固まる（数値の帯と 1 拍の図だけが先へ進む）。 */
      if (hold && LL && LL._preFill && c && c.live && c.a && !c.a.grow && c.b && fin(c.b.beatIndex) && fin(b.beatIndex)
        && b.beatIndex === c.b.beatIndex + 1) return c.a;
      if (LL) a = analyze(LL, S);
      if (a) {
        st[key] = { b: b, prev: prev || null, irr: !!irregular, live: true, nLive: nLive, done: !LL._grow, a: a };
        a.grow = !!LL._grow;
        return a;
      }
    }
    if (!a && prev) {
      var L = composeLoop(prev, b, S, irregular);
      if (L) a = analyze(L, S);
    }
    if (!a) a = analyze(b, S);
    st[key] = { b: b, prev: prev || null, irr: !!irregular, live: !!live, nLive: nLive, done: false, a: a };
    return a;
  }

  /* ---------- 1 拍の切り方：心室の収縮の始まりから、次の収縮の始まりまで ----------
   * 計算の拍の窓は「心房の興奮から次の心房の興奮まで」で、両端が拡張期の途中にある。呼吸で前負荷が動く状態では
   * 両端の容量がずれて直線で結ばれ、速い心房細動では弛緩の線が途中で切れる。図では、隣り合う前の拍の時系列を
   * つなぎ、「前の拍の収縮の始まり（房室弁の閉鎖）」から「この拍の収縮の始まり」までを 1 つのループにする。
   * 計算の拍の区切りは変えない。数値の札は、描いたループの収縮を含む拍（多くは前の拍）の値を使う。
   * ふだんは composeLive（1 拍の図と同じ拍 k → 進行中の拍 k＋1 の収縮の始まり）を使い、これは進行中の拍の記録が無いときの予備。
   * 心房細動（不規則な調律）では、収縮末期・拡張末期・1 回拍出量・駆出率・エネルギーを描いたループから求める
   * （計算の拍の窓で集計した値は、短い拍で収縮が窓をまたぐと、描いたループと食い違うため）。
   * つなげないとき（前の拍が無い・隣り合わない・駆出が 2 つ見つからない）は null（今までの 1 拍の窓で描く）。 */
  var WKEYS_EXTRA = ['pit', 'pperi', 'vsept'];
  function composeLoop(pb, cb, S, irregular) {
    var BKt = window.PlotKit && window.PlotKit.beat;
    var w1 = pb && pb.wave, w2 = cb && cb.wave;
    if (!BKt || !w1 || !w2 || !w1.t || !w2.t) return null;
    var n1 = w1.t.length, n2 = w2.t.length, n = n1 + n2;
    var keys = [S.vKey, S.pKey, S.qOut, S.qIn];
    for (var k = 0; k < keys.length; k++) {
      if (!w1[keys[k]] || !w2[keys[k]] || w1[keys[k]].length !== n1 || w2[keys[k]].length !== n2) return null;
    }
    function cat(key) { return Array.prototype.slice.call(w1[key]).concat(Array.prototype.slice.call(w2[key])); }
    var qo = cat(S.qOut), qi = cat(S.qIn), pV = cat(S.pKey);
    var dt = n1 > 1 ? (w1.t[n1 - 1] - w1.t[0]) / (n1 - 1) : 0.001;
    var mo = BKt.openMask(qo, n), mi = BKt.openMask(qi, n);
    // 駆出の区間（半月弁が開いている区間のうち、心室の圧が収縮の高さまで上がるもの。心房収縮で一瞬開くものは数えない）
    var lo = Infinity, hi = -Infinity, i;
    for (i = 0; i < n; i++) { if (pV[i] < lo) lo = pV[i]; if (pV[i] > hi) hi = pV[i]; }
    var runs = [], j;
    i = 0;
    while (i < n) {
      if (!mo[i]) { i++; continue; }
      j = i; var pk = -Infinity;
      while (j < n && mo[j]) { if (pV[j] > pk) pk = pV[j]; j++; }
      if (pk >= lo + 0.5 * (hi - lo)) runs.push({ s: i, e: j });
      i = j;
    }
    if (runs.length < 2) return null;
    // 収縮の始まり：駆出の直前で房室弁が最後に閉じた時刻（前の駆出の終わりより前へは探さない）。
    // 探し始めは、駆出の区間の前半で心室の圧の傾きが最大の時点（心房収縮で半月弁が先に開く拍に備える。plot-kit の beat.valves と同じ）
    function startOf(r, floor) {
      var from = r.s, best = -Infinity;
      for (var z = r.s; z <= Math.min(n - 2, r.s + Math.floor((r.e - r.s) / 2)); z++) {
        var d = pV[z + 1] - pV[Math.max(0, z - 1)];
        if (d > best) { best = d; from = z; }
      }
      for (var x = from - 1; x >= floor; x--) if (mi[x]) return x + 1;
      return -1;
    }
    // 房室弁の閉鎖が見つからないとき（重い大動脈弁逆流で、房室弁が拡張期のうちに閉じたまま窓の頭をまたぐ）は、
    // 両端とも「心室の圧が上がり始めた時刻」で切る（両端の決め方をそろえる）
    function riseOf(r) {
      var dmax = 0, z, iAn = r.s;
      for (z = 1; z < n - 1; z++) { var d0 = pV[z + 1] - pV[z - 1]; if (d0 > dmax) dmax = d0; }
      var bestD = -Infinity;
      for (z = Math.max(1, r.s); z <= Math.min(n - 2, r.s + Math.floor((r.e - r.s) / 2)); z++) { var d1 = pV[z + 1] - pV[z - 1]; if (d1 > bestD) { bestD = d1; iAn = z; } }
      for (z = iAn; z > 1; z--) if (!(pV[z] - pV[z - 2] > dmax * 0.03)) return z;
      return -1;
    }
    var rB = runs[runs.length - 1], rA = runs[runs.length - 2];
    var floorA = runs.length >= 3 ? runs[runs.length - 3].e : 0;
    var ia = startOf(rA, floorA), ib = startOf(rB, rA.e), cut = 'close';
    if (ia <= 0 || ib <= 0) { ia = riseOf(rA); ib = riseOf(rB); cut = 'rise'; }
    if (ia <= 0 || ib <= ia + 8) return null;     // 頭が窓の頭に掛かるときはつながない
    // つないだ時系列
    var T1 = fin(pb.T) ? pb.T : w1.t[n1 - 1] + dt, w = { t: [] };
    for (i = ia; i <= ib; i++) w.t.push(i < n1 ? w1.t[i] : T1 + w2.t[i - n1]);
    keys.concat(WKEYS_EXTRA).forEach(function (key) {
      if (!w1[key] || !w2[key] || w1[key].length !== n1 || w2[key].length !== n2) return;
      var a = [];
      for (var q = ia; q <= ib; q++) a.push(q < n1 ? w1[key][q] : w2[key][q - n1]);
      w[key] = a;
    });
    // 札の値は、描いたループの駆出が始まる拍の値
    var src = rA.s < n1 ? pb : cb;
    var L = Object.create(src);
    L.wave = w; L._loop = true; L._cut = cut; L._src = src; L._edTo = rA.s - ia;
    // 古い形の名前（wave が無いときの予備）は使わない
    L[S.oldV] = null; L[S.oldP] = null;
    if (irregular) {
      // 不規則な調律：点と値を描いたループから求める（計算の拍の窓の集計を使わない）
      S.esPoint.concat(S.edPoint).forEach(function (nm) { L[nm] = null; });
      [S.edv, S.edp, S.sv, S.ef, S.sw, S.pe, S.pva, 'ea'].forEach(function (nm) { L[nm] = null; });
    }
    return L;
  }

  /* ---------- 1 拍の図と同じ拍を描く：最後に終わった拍 k の収縮の始まり → 拍 k＋1 の収縮の始まり ----------
   * 拍 k＋1 の頭（収縮の始まりまでの 0.1〜0.2 秒ぶん）は、計算の進行中の拍の時系列（sim.beat.wave。回る点と同じ値の記録）から取る。
   * 拍 k＋1 の収縮がまだ始まっていない間は、ループの終わりを「いま」の点まで描く（_grow が真。充満の線に沿って伸び、
   * 収縮の始まりで終わりが決まる）。数値の札は拍 k の値なので、1 拍の図・数値の帯と同じ拍になる。
   * 使えないとき（進行中の拍の記録が無い・拍の番号が隣り合わない・駆出が見つからない）は null（前の拍とつなぐ今までの描き方へ）。 */
  function composeLive(cb, w2, S, irregular) {
    var BKt = window.PlotKit && window.PlotKit.beat;
    var w1 = cb && cb.wave;
    if (!BKt || !w1 || !w2 || !w1.t || !w2.t) return null;
    var n1 = w1.t.length, n2 = w2.t.length, n = n1 + n2, i;
    var keys = [S.vKey, S.pKey, S.qOut, S.qIn];
    for (var k = 0; k < keys.length; k++) {
      if (!w1[keys[k]] || !w2[keys[k]] || w1[keys[k]].length !== n1 || w2[keys[k]].length < n2) return null;
    }
    function cat(key) { var a = Array.prototype.slice.call(w1[key]); for (var q = 0; q < n2; q++) a.push(w2[key][q]); return a; }
    var qo = cat(S.qOut), qi = cat(S.qIn), pV = cat(S.pKey);
    var dt = n1 > 1 ? (w1.t[n1 - 1] - w1.t[0]) / (n1 - 1) : 0.001;
    var mo = BKt.openMask(qo, n), mi = BKt.openMask(qi, n);
    var lo = Infinity, hi = -Infinity, j;
    for (i = 0; i < n; i++) { if (pV[i] < lo) lo = pV[i]; if (pV[i] > hi) hi = pV[i]; }
    // 駆出の区間（composeLoop と同じ決め方）
    var runs = [];
    i = 0;
    while (i < n) {
      if (!mo[i]) { i++; continue; }
      j = i; var pk = -Infinity;
      while (j < n && mo[j]) { if (pV[j] > pk) pk = pV[j]; j++; }
      if (pk >= lo + 0.5 * (hi - lo)) runs.push({ s: i, e: j });
      i = j;
    }
    // 拍 k の駆出：拍 k の窓の中で始まる最後の駆出（窓の頭で開いたままのもの＝前の拍の駆出の続きは除く）
    var iA = -1;
    for (k = 0; k < runs.length; k++) if (runs[k].s > 0 && runs[k].s < n1) iA = k;
    if (iA < 0) return null;
    var rA = runs[iA], rB = runs[iA + 1] || null;
    function startOf(r, floor) {
      var from = r.s, best = -Infinity;
      for (var z = r.s; z <= Math.min(n - 2, r.s + Math.floor((r.e - r.s) / 2)); z++) {
        var d = pV[z + 1] - pV[Math.max(0, z - 1)];
        if (d > best) { best = d; from = z; }
      }
      for (var x = from - 1; x >= floor; x--) if (mi[x]) return x + 1;
      return -1;
    }
    var dmax = 0;
    for (i = 1; i < n1 - 1; i++) { var d0 = pV[i + 1] - pV[i - 1]; if (d0 > dmax) dmax = d0; }
    function riseOf(r) {
      var z, iAn = r.s, bestD = -Infinity;
      for (z = Math.max(1, r.s); z <= Math.min(n - 2, r.s + Math.floor((r.e - r.s) / 2)); z++) { var d1 = pV[z + 1] - pV[z - 1]; if (d1 > bestD) { bestD = d1; iAn = z; } }
      for (z = iAn; z > 1; z--) if (!(pV[z] - pV[z - 2] > dmax * 0.03)) return z;
      return -1;
    }
    var floorA = iA >= 1 ? runs[iA - 1].e : 0;
    var ia = startOf(rA, floorA), cut = 'close';
    if (ia <= 0) { ia = riseOf(rA); cut = 'rise'; }
    if (ia <= 0) return null;
    // 終わり：拍 k＋1 の収縮の始まり。まだ駆出の区間として数えられないうち（等容収縮の途中）は、
    // 房室弁が閉じたあと圧が上がり始めていれば、その閉鎖（圧の立ち上がりで切るときは立ち上がり）を終わりにする
    var ib = -1, grow = false, minR = Math.max(2, 0.05 * (hi - lo));
    if (rB) ib = cut === 'close' ? startOf(rB, rA.e) : riseOf(rB);
    if (ib <= 0) {
      var last = n - 1, from0 = Math.max(rA.e, n1 - 1);
      if (cut === 'close') {
        var icl = -1;
        for (var x = last; x > from0; x--) { if (mi[x]) break; if (mi[x - 1]) { icl = x; break; } }
        if (icl > 0 && !mi[last] && pV[last] - pV[icl] > minR) ib = icl;
      } else {
        // 圧の立ち上がり：いまから前へ、圧が上がり続けている所をたどる
        var z2 = last;
        while (z2 - 2 > from0 && pV[z2] - pV[z2 - 2] > dmax * 0.03) z2--;
        if (z2 < last && pV[last] - pV[z2] > minR) ib = z2;
      }
      if (ib <= 0) { ib = last; grow = true; }
    }
    if (ib <= ia + 8) return null;
    // 伸びている途中で、拍 k の駆出のあと房室弁がまだ 1 度も開いていない（弛緩の途中）かどうか
    var preFill = false;
    if (grow) { preFill = true; for (i = rA.e; i <= ib; i++) if (mi[i]) { preFill = false; break; } }
    var T1 = fin(cb.T) ? cb.T : w1.t[n1 - 1] + dt, w = { t: [] };
    for (i = ia; i <= ib; i++) w.t.push(i < n1 ? w1.t[i] : T1 + w2.t[i - n1]);
    keys.concat(WKEYS_EXTRA).forEach(function (key) {
      if (!w1[key] || !w2[key] || w1[key].length !== n1 || w2[key].length < n2) return;
      var a = [];
      for (var q = ia; q <= ib; q++) a.push(q < n1 ? w1[key][q] : w2[key][q - n1]);
      w[key] = a;
    });
    var L = Object.create(cb);
    L.wave = w; L._loop = true; L._cut = cut; L._src = cb; L._edTo = rA.s - ia; L._grow = grow; L._preFill = preFill;
    L[S.oldV] = null; L[S.oldP] = null;
    if (irregular) {
      S.esPoint.concat(S.edPoint).forEach(function (nm) { L[nm] = null; });
      [S.edv, S.edp, S.sv, S.ef, S.sw, S.pe, S.pva, 'ea'].forEach(function (nm) { L[nm] = null; });
    }
    return L;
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
    /* 隣り合う前の拍を 1 つ覚える（beatIndex で確かめる。開いた直後・まとめて進めた直後・落ち着かせた直後・
     * 図を隠していたあとは、隣り合わないので今までの 1 拍の窓で描く） */
    if (b && st._lastB !== b) {
      var lb = st._lastB;
      if (lb && fin(lb.beatIndex) && fin(b.beatIndex) && b.beatIndex === lb.beatIndex) { /* 同じ拍の作り直し：前の拍はそのまま */ }
      else st._prevB = lb && fin(lb.beatIndex) && fin(b.beatIndex) && b.beatIndex === lb.beatIndex + 1 ? lb : null;
      st._lastB = b;
    }
    var irregular = !!(b && b.rhythm === 'af') || !!(env.effective && env.effective.rhythm === 'af');
    // 進行中の拍の時系列（拍 k＋1 の頭）。計算の拍の番号が、この拍のすぐ次のときだけ使う
    var simO = env.store && env.store.sim, liveW = null;
    if (b && simO && simO.beat && simO.beat.wave && fin(b.beatIndex) && simO.beatCount === b.beatIndex) liveW = simO.beat.wave;
    // 前の拍の輪を出し続けてよいのは再生中だけ（一時停止中・「1 拍進める」の直後は、1 拍の図と同じ拍の輪を描く）
    var holdOk = !!(env.store && env.store.running);
    var A = b ? cached(st, '_a' + sideKey, b, S, st._prevB, irregular, liveW, holdOk) : null;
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
    var snapsAll = (env.snapshots || []).map(function (s, k) {
      return { s: s, k: k, A: s && s.beat ? cached(st, '_s' + sideKey + k, s.beat, S) : null };
    });
    var snaps = snapsAll.filter(function (o) { return o.A; });
    // 形（時系列）を持たない記録（持ち越しで軽い形になったもの）は重ねられない。凡例に薄い色で断る
    var snapsNoShape = snapsAll.filter(function (o) { return !o.A && o.s && o.s.name; });

    // 表示の圧：大気圧基準ならそのまま、経壁圧なら胸腔内圧と心膜の圧を引く
    function disp(X, i) { return tm ? X.P[i] - X.ext[i] : X.P[i]; }
    function loopPts(X) {
      var pts = new Array(X.n);
      for (var i = 0; i < X.n; i++) pts[i] = [X.V[i], disp(X, i)];
      return pts;
    }
    /* ループを閉じてよいか。拍の頭と終わりの点が離れているときは閉じない（両端を直線で結ばない）。
     *   圧の差が 10 mmHg 以上かつループの圧の幅の 12% を超える（1 拍の窓で描く速い心房細動で、拍の区切りが収縮の途中に来る拍）
     *   容量の差が 1 回拍出量の 5% か 3 mL の大きいほうを超える（呼吸で拡張末期容量が拍ごとに動く・弛緩しきらないうちに次の収縮が始まる）
     * 面の塗りも同じ判定。 */
    // fill が真のとき（面の塗り）は、伸びている途中のループも容量の差だけで決める（塗りが拍ごとに消えないように）
    function closable(X, fill) {
      var n = X.n;
      if (n < 3) return true;
      if (X.grow && !fill) return false;      // 終わりが「いま」の点：まだ閉じない
      var dp = Math.abs(disp(X, n - 1) - disp(X, 0));
      if (dp >= 10 && dp > 0.12 * Math.max(1, X.pmax - X.pmin)) return false;
      // 容量の差：両端の容量が 1 回拍出量の 5% か 3 mL の大きいほうを超えてずれるときは閉じない（直線で結ばない）
      var dv = Math.abs(X.V[n - 1] - X.V[0]), lim = Math.max(3, 0.05 * (fin(X.sv) ? Math.abs(X.sv) : 0));
      return !(dv > lim);
    }
    // 記録の輪：両端は充満の線の上にあるので、結んで閉じる（止まった絵なので切れ目を見せない）。圧が跳ぶ拍の窓だけは閉じない
    function closableSnap(X) {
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
    if (env.w < 460 && !snaps.length && !(env.snapshots || []).length) legend = [];     // 小さな図で記録が無いときは、ループが 1 つなので省く
    snaps.forEach(function (o) {
      legend.push({ text: '記録 ' + o.s.name, color: th.snaps[o.k], dash: plot.SNAP_DASH[o.k], lw: env.lw * 1.15 });
    });
    snapsNoShape.forEach(function (o) {
      legend.push({ text: '記録 ' + o.s.name + '（形は持ち越していません）', color: th.ink3, textColor: th.ink3, marker: 'none' });
    });
    // 切れ目の凡例：ループが閉じない拍があったら、その後 20 拍は凡例に出しておく（拍ごとに出たり消えたりして図が動かないように）
    if (!closable(A) && !A.grow && fin(b.beatIndex)) st._openAt = b.beatIndex;
    var gapAge = fin(st._openAt) && fin(b.beatIndex) ? b.beatIndex - st._openAt : -1;
    if (gapAge >= 0 && gapAge < 20 && legend.length) {
      legend.push({ text: '点線＝次の拍との拡張末期容量の差', color: col, dash: [env.lw * 0.9, env.lw * 2.1], lw: Math.max(1, env.lw * 0.8) });
    }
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
    // 札の値は、描いたループの収縮を含む拍（つないだループでは多くは前の拍）の集計
    var bs = A.src || b;
    var regTot = Math.abs(fin(bs[S.reg[0]]) ? bs[S.reg[0]] : 0) + Math.abs(fin(bs[S.reg[1]]) ? bs[S.reg[1]] : 0);
    var svFwd = bs[S.svFwd];
    var withReg = regTot > 1;
    // 動脈弁が 1 度も開かない拍（左室からの脱血が多いときなど）：1 回拍出量は補助が運んだぶん。実効動脈エラスタンスは出さない
    var noEj = !A.ejected;
    var efLab = noEj ? '駆出率（補助が運んだぶんを含む）' : withReg ? '駆出率（逆流を含む）' : '駆出率';
    var svLab = noEj ? '1 回拍出量（補助が運んだぶんを含む）' : withReg ? '1 回拍出量（逆流を含む）' : '1 回拍出量';
    var efTxt = fin(A.ef) ? (A.ef * 100).toFixed(0) : '—';
    // 1 行で出すときの駆出率と 1 回拍出量（逆流があるときは、どちらも逆流を含むと断る）
    // 換気があるとき（拍ごとの値が数値の帯の周期の平均と違って見えるとき）は、1 拍の値だと分かるよう「この拍：」を頭に付ける
    var perBeat = !!(b && b.vent && b.vent !== 'none');
    var efSvCore = '駆出率 ' + efTxt + '%・1 回拍出量 ' + num(A.sv, 0) + ' mL';
    var efSvNote = noEj ? '（ともに補助が運んだぶんを含む）' : withReg ? '（ともに逆流を含む）' : '';
    var efSvLine = (perBeat ? 'この拍：' : '') + efSvCore + efSvNote;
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
      // 入らなければ、断りを短い形（「（逆流込み）」）にし、それでも入らなければ「この拍：」を省く（省略記号で切らない）
      var shortNote = noEj ? '（補助込み）' : withReg ? '（逆流込み）' : '';
      var cands = [efSvLine, (perBeat ? 'この拍：' : '') + efSvCore + shortNote, efSvCore + shortNote, efSvCore];
      var line1 = null;
      for (var ci = 0; ci < cands.length && line1 == null; ci++) if (ctx.measureText(cands[ci]).width <= twT) line1 = cands[ci];
      spec.title = (line1 != null ? line1 : plot.fitText(ctx, efSvLine, twT)) + (tinyL2.length ? '\n' + plot.fitText(ctx, tinyL2.join('・'), twT) : '');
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
    var edvLine = A.edLate ? A.edLate.v : fin(A.ed.v) ? A.ed.v : A.vmax;
    // 動脈弁が開かない拍では実効動脈エラスタンスの線を引かない（意味の無い値なので）
    var eaLine = noEj ? null : [[edvLine, 0], [A.es.v, esDisp(A)]];
    var labelEA = noEj ? null : [edvLine - (edvLine - A.es.v) * 0.3, esDisp(A) * 0.3];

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
        if (!noEj) r.push({ label: '実効動脈エラスタンス', value: fin(A.ea) ? A.ea.toFixed(2) : null, unit: 'mmHg/mL' });
        if (!noEj && A.eaFwd != null && A.eaFwd > 0 && Math.abs(A.eaFwd - A.ea) > 0.05) {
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
      var closed = function (X, snap) { var q = loopPts(X); if (snap ? closableSnap(X) : closable(X, true)) q.push(q[0]); return q; };
      var obst = [closed(A), espLine, dia, eaLine].concat(snaps.map(function (o) { return closed(o.A, true); }));
      var boxOpt = { size: env.fs * (small ? 0.78 : 0.84), maxW: (p.x1 - p.x0) * (small ? 0.62 : 0.5) };
      // 置き場は前のコマの隅を先に試す（ループが伸びる途中で札が隅から隅へ跳ばないように）
      var corners = ['tr', 'tl', 'br', 'bl'];
      if (st._boxCorner && corners.indexOf(st._boxCorner) > 0) corners = [st._boxCorner].concat(corners.filter(function (c) { return c !== st._boxCorner; }));
      corners.some(function (c) {
        var o = { corner: c, dry: true }; for (var k in boxOpt) o[k] = boxOpt[k];
        var r = p.panel(rows, o);
        if (!r || r.h > (p.y0 - p.y1) - 4 || r.w > (p.x1 - p.x0) - 4) return false;
        if (hitsAny(p, obst, { x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 })) return false;
        boxCorner = c; st._boxCorner = c; return true;
      });
      if (!boxCorner) {
        // 1 行の題に入る項目だけ並べる
        // 逆流があるときは 2 行（2 行目の頭に前へ出る 1 回拍出量）。無いときは 1 行
        var items = [];
        if (energy) items.push('圧容積面積 ' + J(fin(A.pva) ? A.pva : swV + peV) + ' J');
        if (fin(A.slope)) items.push('収縮末期エラスタンス ' + A.slope.toFixed(2) + ' mmHg/mL');
        if (fin(A.ea) && !noEj) items.push('実効動脈エラスタンス ' + A.ea.toFixed(2) + ' mmHg/mL');
        ctx.save();
        ctx.font = '600 ' + plot.fz(env.fs) + 'px ' + plot.FONT_UI;
        var tw = p.x1 - p.x0;
        var fill = function (t) {
          while (items.length && ctx.measureText(t + '・' + items[0]).width <= tw) t += '・' + items.shift();
          return ctx.measureText(t).width > tw ? plot.fitText(ctx, t, tw) : t;
        };
        // 入らなければ、断りを短い形（「（逆流込み）」）にし、それでも入らなければ「この拍：」を省く（小さな図の題と同じ。省略記号で切らない）
        var shortNoteB = noEj ? '（補助込み）' : withReg ? '（逆流込み）' : '';
        var candsB = [efSvLine, (perBeat ? 'この拍：' : '') + efSvCore + shortNoteB, efSvCore + shortNoteB, efSvCore], head0 = efSvLine;
        for (var cb = 0; cb < candsB.length; cb++) if (ctx.measureText(candsB[cb]).width <= tw) { head0 = candsB[cb]; break; }
        var t = fill(head0);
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
      if (closable(A, true)) p.area(loopPts(A), { color: col, alpha: 0.2 });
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
    if (eaLine) p.line(eaLine, { color: th.ink2, lw: lwAux, dash: null });

    // ---- 記録のループ
    snaps.forEach(function (o) {
      p.line(loopPts(o.A), { color: th.snaps[o.k], dash: plot.SNAP_DASH[o.k], lw: env.lw * 1.15, close: closableSnap(o.A) });
    });

    // ---- いまのループ
    var cur = loopPts(A);
    var curClosed = closable(A);
    p.line(cur, { color: col, lw: env.lw * 1.8, close: curClosed });
    /* 切れ目：ループが閉じないとき（呼吸や心房細動で、次の拍の拡張末期容量がこの拍と違う）は、終わりの点に白抜きの三角を置き、
     * 始まり（この拍の収縮の始まり）と終わり（次の拍の収縮の始まり）を細い点線で結ぶ。
     * 終わりが「いま」の点（伸びている途中）のときは、回る点がその端にいるので印を置かない（動きを止めているときは三角だけ） */
    var endMark = !curClosed && (!A.grow || still);
    if (endMark) {
      if (!A.grow) p.line([cur[A.n - 1], cur[0]], { color: col, lw: Math.max(1, env.lw * 0.8), dash: [env.lw * 0.9, env.lw * 2.1], alpha: 0.9 });
      p.dot(cur[A.n - 1][0], cur[A.n - 1][1], { color: th.paper, ring: col, r: env.lw * 1.7, ringW: env.lw * 0.95, shape: 'triangle' });
    }
    var endPx = endMark ? [p.X(cur[A.n - 1][0]), p.Y(cur[A.n - 1][1])] : null;
    if (endPx) { var er = env.lw * 2.6; p.avoid({ x: endPx[0] - er, y: endPx[1] - er, w: er * 2, h: er * 2 }); }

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
        /* 尾は、描いてきた「いまの点」そのものの道筋（直近 0.12 秒）。描いているループは前の拍の収縮を含むので、
         * ループの時系列から尾を作ると、心房細動などで拍ごとに形が違うときに、点と離れた所に線が出る。
         * 時刻が戻った・0.25 秒より空いた（基準に戻す・病態を当てる・まとめて進めた）・心室や基準を切り替えたときは、道筋を捨てる。 */
        var hist = st._trail || (st._trail = []), lastH = hist[hist.length - 1], tail = [];
        var tag = sideKey + (tm ? 'T' : 'A');
        if (lastH && (!fin(now.t) || now.t < lastH.t - 1e-9 || now.t - lastH.t > 0.25 || lastH.tag !== tag)) { hist.length = 0; lastH = null; }
        if (fin(now.t) && (!lastH || now.t > lastH.t + 1e-6)) hist.push({ t: now.t, v: nv, p: np, tag: tag });
        while (hist.length && now.t - hist[0].t > 0.12 + 1e-9) hist.shift();
        // 隣どうしの点が離れすぎている（図の幅・高さの 12% を超える。状態が跳んだ）ときは、そこから前を捨てる
        var gapPx = 0.12 * Math.min(p.x1 - p.x0, p.y0 - p.y1);
        var far = function (q1, q2) { return Math.hypot(p.X(q1.v) - p.X(q2.v), p.Y(q1.p) - p.Y(q2.p)) > gapPx; };
        for (i = hist.length - 1; i > 0; i--) if (far(hist[i - 1], hist[i])) { hist.splice(0, i); break; }
        for (i = 0; i < hist.length - 1; i++) tail.push([now.t - hist[i].t, hist[i].v, hist[i].p]);
        tail.push([0, nv, np]);
        // 隣り合う点を 1 本ずつ結び、新しいほど太く濃く（点の間隔はコマの間隔なので、間を空けない）
        for (var sg = 0; sg < tail.length - 1; sg++) {
          var fr = 1 - Math.min(1, (tail[sg][0] + tail[sg + 1][0]) / 2 / 0.12);
          p.line([[tail[sg][1], tail[sg][2]], [tail[sg + 1][1], tail[sg + 1][2]]],
            { color: col, lw: env.lw * (1.4 + 2.2 * fr), alpha: 0.12 + 0.55 * fr });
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
      // 四角がループの右下の角から離れているとき（A.edLate）は「心室の興奮開始」と呼ぶ（数値の拡張末期容量＝右下の角 と区別する）
      var edName = A.edLate ? '心室の興奮開始' : '拡張末期';
      noteTry(A.ed.v, edDisp(A), [small ? null : edName + ' ' + num(A.ed.v, 0) + ' mL・' + num(edDisp(A), 0) + ' mmHg', edName],
        { color: th.ink, box: true, size: nfs, anchor: ['right', 'below', 'above', 'left'], optional: true });
    }

    // 時相（弁の印のあいだ）。名前は、その区間で心室の容量が動いた量で決める（plot-kit の beat.phaseName。1 拍の図と共有）
    var mk = {};
    A.marks.forEach(function (q) { mk[q.key] = q.i; });
    var k1 = S.valves[0].key, k2 = S.valves[1].key, k3 = S.valves[2].key, k4 = S.valves[3].key;
    var BKn = plot.beat;
    function spanIx(a, c) { return (c - a + A.n) % A.n; }
    // 区間の中で、圧が両端の中ほどにいちばん近い点（等容の縦の線なら線の中ほど、斜めの辺なら辺の上）
    function between(a, c) {
      if (a == null || c == null) return null;
      var target = (disp(A, a) + disp(A, c)) / 2, len = spanIx(a, c), bi = a, bd = Infinity;
      for (var q = 0; q <= len; q++) {
        var ii = (a + q) % A.n, d = Math.abs(disp(A, ii) - target);
        if (d < bd) { bd = d; bi = ii; }
      }
      return [A.V[bi], disp(A, bi)];
    }
    // 収縮・弛緩の辺の名前の位置：高さは辺の中ほど、横は辺のいちばん外（収縮の側は容量の最大、弛緩の側は最小）。
    // 逆流で辺が斜めになっても、外へ向けて置けば名前が辺に掛からない
    function sideAt(a, c, outer) {
      var at = between(a, c);
      if (!at) return null;
      var len = spanIx(a, c), v = at[0];
      for (var q = 0; q <= len; q++) { var vv = A.V[(a + q) % A.n]; if (outer > 0 ? vv > v : vv < v) v = vv; }
      return [v, at[1]];
    }
    function extreme(a, c, hi) {
      if (a == null || c == null) return null;
      var len = spanIx(a, c), bi = -1, bv = hi ? -Infinity : Infinity;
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
      var va = A.V[a], vc = A.V[c], sp = Math.abs(va - vc);
      if (!(sp > 3)) return at;
      var f = Math.abs(at[0] - va) / sp;           // 容量で見た位置（0 ＝ 開放、1 ＝ 閉鎖）
      if (f > 0.2 && f < 0.8) return at;
      // 駆出の中で、容量が開放と閉鎖の中ほどにいちばん近い点
      var len = spanIx(a, c), vm = (va + vc) / 2, q, ii, bi = -1, bd = Infinity;
      for (q = 0; q <= len; q++) { ii = (a + q) % A.n; if (Math.abs(A.V[ii] - vm) < bd) { bd = Math.abs(A.V[ii] - vm); bi = ii; } }
      return bi >= 0 ? [A.V[bi], disp(A, bi)] : at;
    }
    var cause = withReg ? 'reg' : (sideKey === 'lv' && fin(bs.lvad) && bs.lvad > 0.05 ? 'assist' : null);
    // 区間で容量が動いた量（ループの端をまたぐときは、端の段差を数えない）
    function dV(a, c) { return a == null || c == null ? NaN : BKn && BKn.dvSpan ? BKn.dvSpan(A.V, a, c) : A.V[c] - A.V[a]; }
    var phases;
    if (noEj) {
      // 動脈弁が開かない拍：「充満」と「収縮（○○弁は開かない）」の 2 つ
      phases = [
        { at: extreme(mk[k4], mk[k1], false), text: '充満', anchor: ['below', 'above', 'right', 'left'] },
        { at: extreme(mk[k1], mk[k4], true), text: BKn ? BKn.phaseName('noej', 0, 0, { outName: S.outName }) : '収縮', anchor: ['above', 'right', 'left', 'below'] }
      ];
    } else {
      // 収縮の側は「収縮の始まり（圧の立ち上がり）」で 2 つに分ける：房室弁の閉鎖 → 収縮の始まり（大動脈弁逆流で満ちる区間）、
      // 収縮の始まり → 動脈弁の開放（等容収縮）
      var rise = A.VV && A.VV.rise >= 0 && mk[k1] != null && mk[k2] != null && spanIx(mk[k1], A.VV.rise) < spanIx(mk[k1], mk[k2]) ? A.VV.rise : mk[k1];
      var was = st._isoWas || (st._isoWas = {}), mem = st._isoMem || (st._isoMem = {}), bid = bs.beatIndex;
      var sdv = function (key, v) { return BKn && BKn.steady ? BKn.steady(mem, sideKey + key, v, bid) : v; };
      var nmIvc = BKn ? BKn.phaseName('ivc', sdv('ivc', dV(rise, mk[k2])), A.sv, { cause: cause, was: was.ivc }) : '等容収縮';
      var nmIvr = BKn ? BKn.phaseName('ivr', sdv('ivr', dV(mk[k3], mk[k4])), A.sv, { cause: cause, was: was.ivr }) : '等容弛緩';
      var nmFillReg = BKn && cause === 'reg' && rise !== mk[k1] ? BKn.phaseName('dclosed', sdv('fill', dV(mk[k1], rise)), A.sv, { cause: cause, was: was.fill }) : null;
      was.ivc = nmIvc !== '等容収縮'; was.ivr = nmIvr !== '等容弛緩'; was.fill = !!nmFillReg;
      // 等容収縮の名前の位置。この拍に等容収縮が無くても（動脈弁が収縮の始まりと同じ標本で開く）、直近 10 拍のうちにあれば、
      // 動脈弁が開いた角に名前を残す（拍ごとに出たり消えたりしないように）
      var ivcAt = function () {
        if (mk[k2] == null || rise == null) return null;
        if (spanIx(rise, mk[k2]) >= 1) { if (fin(bid)) st._ivcSeen = bid; return sideAt(rise, mk[k2], 1); }
        return fin(bid) && fin(st._ivcSeen) && bid - st._ivcSeen >= 0 && bid - st._ivcSeen <= 10 ? [A.V[mk[k2]], disp(A, mk[k2])] : null;
      };
      phases = [
        { at: extreme(mk[k4], mk[k1], false), text: '充満', anchor: ['below', 'above', 'right', 'left'] },
        // 動脈弁が収縮の始まりと同じ標本で開く拍（徐脈の右室で、心房収縮で肺動脈弁が先に開くなど）は等容収縮が無いので、名前を付けない。
        // 短くてもある拍は名前を出す（線に掛かるときは引き出し線で外へ）
        { at: ivcAt(), text: nmIvc, side: true, anchor: ['right', 'left', 'above', 'below'] },
        { at: ejectAt(mk[k2], mk[k3]), text: '駆出', anchor: ['above', 'below', 'right', 'left'] },
        { at: sideAt(mk[k3], mk[k4], -1), text: nmIvr, side: true, anchor: ['left', 'right', 'below', 'above'] }
      ];
      if (nmFillReg) phases.push({ at: between(mk[k1], rise), text: nmFillReg, anchor: ['right', 'below', 'left', 'above'] });
    }
    A.phaseNames = phases.map(function (ph) { return ph.text; });
    // 時相の名前は、ループの線に掛かる所・ループの内側（収縮・弛緩の辺の名前）には置かない（狭い図で入らなければ省く）
    var loopPx = cur.map(function (q) { return [p.X(q[0]), p.Y(q[1])]; });
    function insideLoop(x, y) {
      var inside = false, n2 = loopPx.length, i2, j2;
      for (i2 = 0, j2 = n2 - 1; i2 < n2; j2 = i2++) {
        var xi = loopPx[i2][0], yi = loopPx[i2][1], xj = loopPx[j2][0], yj = loopPx[j2][1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    }
    /* 時相の名前は落とさない。置き方：
     *   1) 前のコマで置いた場所（点からのずれ）を先に試す（拍ごとに動かさない。段・図・大きさを変えたときだけ決め直す）
     *   2) 向きの 4 つ（ph.anchor の順）
     *   3) ループの外へ向けて、短い引き出し線つき
     * 避けるもの：いまのループの線・収縮末期圧容積関係の線・実効動脈エラスタンスの線、先に置いた注記と数値の札、
     * ループの内側（収縮・弛緩の辺の名前と、引き出し線つきの名前）。
     * 置く順は、病態に固有の名前 ＞ 等容の 2 つ ＞ 駆出・充満。ごく小さい図（tiny）でどこにも置けないときだけ、駆出・充満は省く。 */
    var STD = { '充満': 2, '駆出': 2, '等容収縮': 1, '等容弛緩': 1 };
    var phKey = [sideKey, tm ? 'T' : 'A', Math.round(env.w), Math.round(env.h), env.lecture ? 'L' : '', energy ? 'E' : '',
      (function () { var mk2 = env.store && env.store.marks; var lm = mk2 && mk2.length ? mk2[mk2.length - 1] : null; return lm ? lm.beat + ':' + lm.text : ''; })()].join('|');
    var phMem = st._phMem && st._phMem.key === phKey ? st._phMem : (st._phMem = { key: phKey, pos: {} });
    var cxL = (p.X(A.vmin) + p.X(A.vmax)) / 2, cyL = (p.Y(Math.max.apply(null, cur.map(function (q) { return q[1]; }))) + p.Y(Math.min.apply(null, cur.map(function (q) { return q[1]; })))) / 2;
    var avoidLines = [cur, espLine, eaLine];
    // 終わりの印（白抜きの三角）と点線も、名前で隠さない
    if (endPx && !A.grow) avoidLines.push([cur[A.n - 1], cur[0]]);
    phases.map(function (ph, k) { return { ph: ph, k: k, pri: STD[ph.text] != null ? STD[ph.text] : 0 }; })
      .sort(function (a, c) { return a.pri - c.pri || a.k - c.k; })
      .forEach(function (o) {
        var ph = o.ph;
        if (!ph.at) return;
        var side = ph.side, ax = p.X(ph.at[0]), ay = p.Y(ph.at[1]);
        // 外へ向かう向き（ループの中心から点へ）。それを中心に ±30・60・90 度、離す距離を 3 段
        var ux = ax - cxL, uy = ay - cyL, ul = Math.hypot(ux, uy);
        if (!(ul > 1)) { ux = 0; uy = -1; } else { ux /= ul; uy /= ul; }
        var leaders = [];
        [0.9, 1.8, 2.9].forEach(function (dd) {
          [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180].forEach(function (deg) {
            var a = deg * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
            leaders.push({ ux: ux * c - uy * sn, uy: ux * sn + uy * c, d: dd * nfs });
          });
        });
        var prev = phMem.pos[ph.text];
        p.note(ph.at[0], ph.at[1], ph.text, { color: col, weight: 600, size: nfs, anchor: ph.anchor, offset: env.fs * 0.55,
          prefer: prev || null, leaders: leaders, leaderColor: col,
          optional: tiny && o.pri === 2,
          // 重さ：いまのループの線に掛かる 60、圧容積関係・実効動脈エラスタンスの線・点線 25、収縮・弛緩の辺の名前がループの内側 30
          // （どこにも空きが無いときに、ループの線を隠す所より、細い線に掛かる所を選ぶ）
          reject: function (r) {
            var pen = 0;
            if (hitsAny(p, [cur], r)) pen += 60;
            else if (hitsAny(p, avoidLines.slice(1), r)) pen += 25;
            if (side && insideLoop(r.x + r.w / 2, r.y + r.h / 2)) pen += 30;
            return pen;
          } });
        if (p.lastNote) phMem.pos[ph.text] = { dx: p.lastNote.dx, dy: p.lastNote.dy, leader: !!p.lastNote.leader };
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
      axis: [vMax, pMin, pMax],
      loop: A.loop, grow: !!A.grow, closed: closable(A), n: A.n, dvEnds: A.V[A.n - 1] - A.V[0], dpEnds: disp(A, A.n - 1) - disp(A, 0),
      marks: A.marks.map(function (q) { return [q.key, q.i]; }), phases: A.phaseNames || null, noEj: noEj, sv: A.sv, ef: A.ef,
      beatIndex: b.beatIndex, srcIndex: bs.beatIndex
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
        + '「経壁圧」を入れると、それを引いた、心筋の壁にかかる圧で描きます。'
        + '1 つのループは、1 拍の図と同じ拍（最後に終わった拍）の、房室弁が閉じた時点（等容収縮の始まり。ループの右下の角）から、次の拍で房室弁が閉じる時点までです。'
        + '次の拍で房室弁が閉じるまでは、ループの終わりを回る点の位置まで描きます（充満の線に沿って伸び、房室弁が閉じた所で終わりが決まります）。'
        + '速い心拍で拍が替わった直後、心室がまだ弛緩しているあいだは、前の拍のループを出したままにします（再生中のごく短い時間です）。'
        + '呼吸で拡張末期容量が拍ごとに動くときや、心房細動で拍の長さがばらつくときは、両端の容量がずれるので、ループを閉じずに描きます。'
        + 'そのときは終わりの点に小さな白抜きの三角を置き、始まりと終わりを細い点線で結びます（点線＝次の拍との拡張末期容量の差）。'
        + 'ずれは、呼吸のある状態の右室や心房細動では 10〜30 mL になることがあります。次の拍の拡張末期容量が小さければ充満の線は拡張末期の四角の手前で終わり、'
        + '大きければ四角を越えて右へ伸びます。'
        + '四角は、心室の興奮が始まる時点（このモデルで、心室の収縮の働きが立ち上がり始める時点）で、ふつうは右下の角とほぼ重なります。'
        + '頻脈に弁の狭窄が重なった状態などでは、興奮が始まったあとも房室弁が閉じるまで充満が続くので、四角が右下の角から離れます。'
        + 'そのときは四角の名前を「心室の興奮開始」とし、数値の拡張末期容量（その拍の最大の容量。右下の角）と区別します。'
        + '頻脈で前の拍の弛緩が終わりきらないうちに次の興奮が始まる状態では、四角のあともしばらく圧が下がり続けます。'
        + '数値の札は、描いているループの拍（1 拍の図と同じ拍）の値です。回る点は、いま進んでいる次の拍の位置なので、次の拍の収縮が始まると、'
        + 'ループの終わりの点から上へ進み、拍ごとに形が違うときはループの線から離れて動きます。'
        + '時相の名前は、置き場が無いときは短い引き出し線でループの外に出します。'
        + '弁の印は、弁を通る流量の向きが変わった時点です。逆流や補助の脱血で、弁がすべて閉じているはずの区間に容量が動くとき（1 回拍出量の 5% か 3 mL を超えるとき）は、'
        + '時相を「等容」と呼ばず、「収縮の始まり（逆流あり）」「弛緩（逆流あり）」「逆流で満ちる」（大動脈弁逆流で、房室弁が閉じたあとも逆流で満ちていく区間）などと呼びます。'
        + '動脈弁が 1 度も開かない拍（左室からの脱血が多いときなど）は、「充満」と「収縮（大動脈弁は開かない）」の 2 つに分け、1 回拍出量は補助が運んだぶんを含むと断り、実効動脈エラスタンスは出しません。',
      axes: [
        { name: '横軸', text: '心室の容量（mL）。0 は心室が空の状態です。' },
        { name: '縦軸', text: '心室の圧（mmHg）。見出しの「経壁圧」で、大気圧基準と経壁圧を切り替えます。' },
        { name: '線と印', text: '太い実線がいまの拍、記録 A は破線、B は一点鎖線、C は点線です（記録のループは両端を結んで閉じて描きます。形を持ち越していない記録は重ねられないので、凡例に「形は持ち越していません」と出ます）。細い灰色の直線と曲線が圧容積関係、細い濃い線が実効動脈エラスタンス。大きな丸が収縮末期、大きな四角が拡張末期（右下の角から離れるときは「心室の興奮開始」）、小さな塗ったひし形が弁の閉鎖、小さな白抜きの丸が弁の開放、小さな白抜きの三角が閉じないループの終わり、それと始まりを結ぶ細い点線が次の拍との拡張末期容量の差です。' }
      ]
    },
    describe: describe,
    draw: draw,
    // 試験のために解析を読めるようにしておく（読むだけ。画面からは使わない）
    debug: { analyze: analyze, compose: composeLoop, composeLive: composeLive, sides: SIDES }
  });
})();
