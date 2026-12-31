/* 循環平衡（静脈還流平面・統合心拍出量曲線・古典的な図）
 *
 * 右房圧（RAP）・左房圧（LAP）・心拍出量（CO）の 3 次元空間で、
 *   ・血管の性質（どれだけ血液を蓄えられるか）が決める「静脈還流平面」
 *   ・心臓の性質（前負荷に応じてどれだけ送り出せるか）が決める「統合心拍出量曲線」
 * が交わる点が、いまの循環の落ち着き先（平衡点）になる、という見方を扱う。
 * 原法：Uemura ら「A novel framework of circulatory equilibrium」
 *   Am J Physiol Heart Circ Physiol 2004;286:H2376-85, doi:10.1152/ajpheart.00654.2003
 *   続報：同 2005;289:H301-7, doi:10.1152/ajpheart.01237.2004
 *
 * このモデルの血管は線形（コンプライアンスと抵抗）なので、定常状態の周期平均について
 * 次の式が厳密に成り立つ（単位：容量 mL、圧 mmHg、流量 mL/秒、抵抗 mmHg·秒/mL）。
 *
 *   Vvasc ＝ Cs·raPos ＋ Cp·(LAP − pit) ＋ CO·W ＋ Qecmo·cas·ras
 *     Cs ＝ cas + cvs                     体循環のコンプライアンスの和
 *     Cp ＝ cap + cvp                     肺循環のコンプライアンスの和
 *     Ws ＝ cvs·rvs + cas·(ras + rvs)     体循環の「流量 1 あたりに溜まる容量」
 *     Wp ＝ cvp·rvp + cap·(rapEff + rvp)  肺循環の同じ量
 *     W  ＝ Ws + Wp
 *     raPos ＝ max(右房圧, 0) の周期平均（右房圧が負だと大静脈がつぶれるため）
 *     pit ＝ 平均胸腔内圧、rapEff ＝ 肺気量の影響を含む実効の肺血管抵抗
 *     Qecmo ＝ 静脈脱血・動脈送血の流量、Vvasc ＝ 負荷血液量 − 4 心腔の中の血液量
 *
 * これを CO について解いたものが静脈還流平面：
 *   CO ＝ (Vvasc − Qecmo·cas·ras − Cs·raPos − Cp·(LAP − pit)) / W
 * 原法の CO = V/W − Gs·P_RA − Gp·P_LA に対応し、Gs = Cs/W、Gp = Cp/W。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim.js'));
  else root.HemoEq = factory(root.HemoSim);
})(typeof self !== 'undefined' ? self : this, function (Sim) {
  'use strict';

  var I = Sim.IDX;
  var MLS_TO_LPM = 60 / 1000;    // mL/秒 → L/分

  // ------------------------------------------------------------ 周期平均

  /* 複製を進めて、拍または呼吸の周期の整数倍で正確な平均を取る。
   * opts: { cycles: 平均する呼吸周期の数（換気時）, beats: 平均する拍数（無呼吸時）,
   *         dt: 刻み（既定 0.001）, settle: 先に落ち着かせる拍数（0 なら進めない） }
   * 戻り値：各部屋の平均容量 V[8]・平均圧 P[8]・平均流量 q・raPos・pit など。 */
  function meanState(sim, opts) {
    opts = opts || {};
    var dt = opts.dt || 0.001;
    var s = sim.copy();
    s.trace = false;
    if (opts.settle) s.settle(opts.settle, dt);
    var e = s.e;
    var ventOn = e.vent !== 'none' && !e.disconnect;
    var acc = {
      V: new Float64Array(8), P: new Float64Array(8),
      raPos: 0, pit: 0, rapEff: 0, vl: 0, iabp: 0, gated: false, vMin: Infinity, gShift: 0,
      q: { av: 0, mv: 0, tv: 0, pv: 0, sys: 0, vr: 0, pul: 0, pvla: 0, ecmo: 0, lvad: 0 }
    };
    var n = 0, i, k, g = 0, nb, start;
    // 平均を取る窓は「拍の切れ目から拍の切れ目まで」にそろえる。
    // 圧や容量は拍の中で大きく動くので、拍の途中で切ると平均が偏るため。
    // 換気があるときは、指定した呼吸周期の長さにいちばん近い拍数を使う。
    if (ventOn) {
      // 拍の整数倍かつ呼吸周期の整数倍に「いちばん近い」長さの窓を選ぶ。
      // 心拍と呼吸の周期は割り切れないので、両方のずれが小さくなる拍数を探す。
      var Tr = 60 / e.rr, want = (opts.cycles || 8) * Tr, T = s.T;
      var lo = Math.max(2, Math.round(want * 0.6 / T)), hi = Math.max(lo, Math.round(want * 1.6 / T));
      var bestErr = Infinity, cN, L, kk, err;
      nb = lo;
      for (cN = lo; cN <= hi; cN++) {
        L = cN * T; kk = Math.round(L / Tr);
        if (kk < 1) continue;
        err = Math.abs(L - kk * Tr);
        if (err < bestErr - 1e-12) { bestErr = err; nb = cN; }
      }
    } else {
      nb = opts.beats || 12;
      // 心房細動は拍の間隔がばらつき、厳密な周期にならないので長めに平均する
      if (e.rhythm === 'af') nb *= 4;
    }
    // まず拍の切れ目に合わせる
    var nb0 = s.beatCount;
    while (s.beatCount === nb0 && g++ < 2000000) s.step(dt);
    start = s.beatCount;
    while (s.beatCount - start < nb && g++ < 8000000) {
      s.step(dt); n++;
      accumulate(acc, s);
    }
    if (n === 0) n = 1;
    var r = { V: [], P: [], q: {}, n: n, sim: s };
    for (i = 0; i < 8; i++) { r.V.push(acc.V[i] / n); r.P.push(acc.P[i] / n); }
    for (k in acc.q) r.q[k] = acc.q[k] / n;
    r.qMean = r.q;
    r.raPos = acc.raPos / n; r.pit = acc.pit / n; r.rapEff = acc.rapEff / n; r.vl = acc.vl / n;
    r.iabp = acc.iabp / n;                 // バルーンの体積の平均（mL）
    r.gated = acc.gated; r.vMin = isFinite(acc.vMin) ? acc.vMin : null;
    r.rap = r.P[I.RA]; r.lap = r.P[I.LA]; r.map = r.P[I.AS];
    r.co = r.q.pul * MLS_TO_LPM;         // L/分
    r.flow = r.q.sys * MLS_TO_LPM;
    r.qsys = r.q.sys; r.qecmo = r.q.ecmo;
    r.vMean = r.V;
    r.raDev = s.lastBeat ? s.lastBeat.raDev : null;
    r.vVasc = r.V[I.AS] + r.V[I.VS] + r.V[I.AP] + r.V[I.VP];
    r.vHeart = r.V[I.LV] + r.V[I.LA] + r.V[I.RV] + r.V[I.RA];
    // 実効の肺血管抵抗：周期平均の圧差 ÷ 周期平均の流量
    r.rapMean = r.q.pul > 1e-9 ? (r.P[I.AP] - r.P[I.VP]) / r.q.pul : r.rapEff;
    /* 絞りが平面をずらした量（mL）と、それを流量に直したもの（L/分）。
     * 絞りがかすめただけ（gated は真）でも、ずれが小さければ式は成り立っているとする（sim.js の PLANE_TOL）。 */
    r.gateShift = acc.gShift / n;
    var wPlane = e.cvs * e.rvs + e.cas * (e.ras + e.rvs) + e.cvp * e.rvp + e.cap * (r.rapMean + e.rvp);
    r.gateShiftFlow = wPlane > 0 ? r.gateShift / wPlane * MLS_TO_LPM : 0;
    var tol = (s.constructor && s.constructor.PLANE_TOL != null) ? s.constructor.PLANE_TOL : 0.05;
    r.planeValid = Math.abs(r.gateShiftFlow) <= tol;
    return r;
  }

  function accumulate(acc, s) {
    var i, k, P = s.P, V = s.V;
    for (i = 0; i < 8; i++) { acc.V[i] += V[i]; acc.P[i] += P[i]; }
    acc.raPos += P[I.RA] > 0 ? P[I.RA] : 0;
    acc.pit += s.pit; acc.rapEff += s.rapEff; acc.vl += s.VL;
    acc.iabp += s.vIabp || 0;
    var vmin = V[0];
    for (i = 1; i < 8; i++) if (V[i] < vmin) vmin = V[i];
    if (vmin < acc.vMin) acc.vMin = vmin;
    if (vmin < 5) acc.gated = true;        // sim.js の GBAND。絞りが働いた（式が崩れたかどうかは gateShift で決める）
    acc.gShift += s.gateShift || 0;
    for (k in acc.q) acc.q[k] += s.Q[k];
  }

  // ------------------------------------------------------------ 平面

  /* 周期平均（sim.cycle か meanState の結果）から平面の係数を作る。
   * 引数 m は { rap, raPos, lap, pit, co（L/分 または mL/秒）, rapMean, vVasc, qMean }。 */
  function coefficients(e, m) {
    var Cs = e.cas + e.cvs;
    var Cp = e.cap + e.cvp;
    var rapEff = m.rapMean != null ? m.rapMean : e.rap;
    var Ws = e.cvs * e.rvs + e.cas * (e.ras + e.rvs);
    var Wp = e.cvp * e.rvp + e.cap * (rapEff + e.rvp);
    var W = Ws + Wp;
    return {
      Cs: Cs, Cp: Cp, Ws: Ws, Wp: Wp, W: W,
      Gs: Cs / W, Gp: Cp / W, rapEff: rapEff,
      casRas: e.cas * e.ras
    };
  }

  /* 静脈還流平面。sim の周期平均（sim.cycle）を使う。
   * 戻り値の co(rap, lap) は L/分。rap は「平均右房圧」を渡す（内部で raPos に直す）。 */
  function surface(sim, mean) {
    var e = sim.e;
    var m = mean || sim.cycle;
    if (!m) throw new Error('周期平均がまだありません（settle してください）');
    var co = m.co != null ? m.co : 0;
    var coMls = (m.qMean && m.qMean.pul != null) ? m.qMean.pul : co / MLS_TO_LPM;
    var qecmo = (m.qMean && m.qMean.ecmo != null) ? m.qMean.ecmo : (m.qecmo || 0);
    var c = coefficients(e, m);
    var vVasc = m.vVasc != null ? m.vVasc : 0;
    var vHeart = m.vHeart != null ? m.vHeart : 0;
    var ecmoTerm = qecmo * c.casRas;
    // 大動脈内バルーンパンピングの項（mL）。体動脈の圧は (血液の容量 ＋ バルーンの体積)/cas で
    // 決まるので、平均の血液量は cas·平均圧 − バルーンの体積の平均になる。
    var iabpTerm = (m.iabp != null ? m.iabp : 0);
    /* 肺が膨らんだときに肺静脈側から押し出される量（sim.js の vpSqueeze）。
     * 肺静脈の圧は (V + vpSqueeze·肺気量)/cvp + pit なので、容量に直すと
     * V[VP] ＝ cvp·(P − pit) − vpSqueeze·肺気量。式の左辺にこのぶんを足して戻す。 */
    var sqTerm = (e.vpSqueeze || 0) * (m.vl || 0);
    var vEff = vVasc + iabpTerm + sqTerm;   // 式の左辺に立つ「見かけの血管内容量」
    var pit = m.pit, lap = m.lap, raPos = m.raPos;
    var raf = raPosFn(m);

    var out = {
      Cs: c.Cs, Cp: c.Cp, Ws: c.Ws, Wp: c.Wp, W: c.W, Gs: c.Gs, Gp: c.Gp,
      rapEff: c.rapEff, Vvasc: vVasc, Vheart: vHeart, pit: pit, ecmoTerm: ecmoTerm,
      iabpTerm: iabpTerm, sqTerm: sqTerm,
      // 平面の式の残差（mL）。0 に近いほど式が成り立っている。
      residual: vEff - (c.Cs * raPos + c.Cp * (lap - pit) + coMls * c.W + ecmoTerm),
      // この周期平均で平面の式が成り立つ状態か（絞りが平面を 0.05 L/分 より大きくずらすと崩れたとする）
      valid: m.planeValid !== false, gated: !!m.gated,
      gateShift: m.gateShift != null ? m.gateShift : 0,
      gateShiftFlow: m.gateShiftFlow != null ? m.gateShiftFlow : 0,
      vMin: m.vMin != null ? m.vMin : null,
      raPosOf: raf,
      // 平均右房圧 rap・平均左房圧 lap のときに平面が示す流量（L/分）
      co: function (rap, lapArg) {
        var q = (vEff - ecmoTerm - c.Cs * raf(rap) - c.Cp * (lapArg - pit)) / c.W;
        return q * MLS_TO_LPM;
      },
      // 流量と左房圧から右房圧を逆算する（表示用）。見つからなければ null。
      rapOf: function (coLpm, lapArg) {
        var want = coLpm / MLS_TO_LPM;
        var lo = -20, hi = 60, i, mid;
        var f = function (r) {
          return (vEff - ecmoTerm - c.Cs * raf(r) - c.Cp * (lapArg - pit)) / c.W - want;
        };
        if (f(lo) < 0 || f(hi) > 0) return null;
        for (i = 0; i < 60; i++) { mid = (lo + hi) / 2; if (f(mid) > 0) lo = mid; else hi = mid; }
        return (lo + hi) / 2;
      }
    };
    return out;
  }

  /* 平均右房圧 → raPos（＝ max(右房圧,0) の周期平均）。
   * 拍の中の右房圧の揺れ（平均からのずれ）をそのまま平行移動して使うので、
   * 0 付近の「ひざ」が滑らかに表れる。揺れの記録がなければ max(rap,0) にする。 */
  function raPosFn(m) {
    var dev = null;
    var src = m.raDev;
    if (src && src.length > 3) {
      var i, sum = 0;
      for (i = 0; i < src.length; i++) sum += src[i];
      var mu = sum / src.length;
      dev = [];
      for (i = 0; i < src.length; i++) dev.push(src[i] - mu);
    }
    if (!dev) return function (rap) { return rap > 0 ? rap : 0; };
    return function (rap) {
      var i, s = 0, x;
      for (i = 0; i < dev.length; i++) { x = rap + dev[i]; if (x > 0) s += x; }
      return s / dev.length;
    };
  }

  // いまの平衡点（周期平均）
  function point(sim, mean) {
    var m = mean || sim.cycle;
    if (!m) return null;
    return {
      rap: m.rap, raPos: m.raPos, lap: m.lap,
      co: m.co != null ? m.co : (m.qMean ? m.qMean.pul * MLS_TO_LPM : 0),
      map: m.map, flow: m.flow
    };
  }

  /* 平面の式の残差（mL）を、長めの周期平均から正確に求める。検査用。 */
  function residual(sim, opts) {
    var m = meanState(sim, opts);
    var e = m.sim.e;
    var c = coefficients(e, m);
    var pred = c.Cs * m.raPos + c.Cp * (m.lap - m.pit) + m.qMean.pul * c.W + m.qecmo * c.casRas;
    var vEff = m.vVasc + (m.iabp || 0) + (e.vpSqueeze || 0) * (m.vl || 0);
    return { residual: vEff - pred, mean: m, coef: c, predicted: pred, valid: m.planeValid !== false };
  }

  // ------------------------------------------------------------ 統合心拍出量曲線

  /* 負荷血液量がこれを下回る点は掃引しない。
   * sim.js の effective() が無負荷血液量を tbv−400 までに丸めるので、
   * これより下の点はすべて同じ状態になり、点が重なってしまうため。
   * 第 2 パスの独立検証 V1：ここが 450 で effective() の丸めが 400 だったため、
   * 出血 1 L 以上（既定の無負荷血液量で tbv ≦ 4000）では**現在の点そのもの**が
   * 掃引から落ち、交点が求まらなかった。丸めと同じ 400 にそろえてある。 */
  var SBV_FLOOR = 400;

  // 掃引で使う負荷血液量の差（mL）。
  // 第 1 パスは固定の一覧だったが、負荷血液量が少ない状態（出血に反射が加わった状態など）では
  // 深い点がすべて SBV_FLOOR に当たって消え、点が足りなくなる。そこで、
  // 引ける範囲（SBV_FLOOR まで）を 5 等分（下ほど粗く）した負の側 ＋ 現在 ＋ 固定の正の側、
  // 合わせて 11 点を、そのときの負荷血液量から作る。
  // DEFAULT_DELTAS は第 1 パスからの互換のために残してある（固定の一覧が要るとき用）。
  var DEFAULT_DELTAS = [-1400, -1100, -800, -550, -350, -180, 0, 200, 450, 750, 1150, 1800];
  var POS_DELTAS = [200, 450, 750, 1150, 1800];
  var NEG_N = 5;             // 負の側の点の数
  var NEG_SHAPE = 1.6;       // 1 より大きいほど 0 の近くが密になる
  var NEG_MAX = 1400;        // いちばん深い点（mL）

  /* そのときの負荷血液量に合わせた掃引の刻みを作る。e は「いま効いている値」。 */
  function defaultDeltas(e) {
    var sbv = e.tbv - e.vu;
    var dmin = -Math.min(NEG_MAX, Math.max(sbv - SBV_FLOOR, 0));
    var out = [], i;
    for (i = NEG_N; i >= 1; i--) out.push(dmin * Math.pow(i / NEG_N, NEG_SHAPE));
    out.push(0);
    for (i = 0; i < POS_DELTAS.length; i++) out.push(POS_DELTAS[i]);
    // 負荷血液量が下限ぎりぎりだと負の側がすべて 0 に潰れるので、重なりを取り除く
    // （同じ点を何度も落ち着かせないため。dv ＝ 0 は必ず残す）。
    out.sort(function (a, b) { return a - b; });
    var uniq = [];
    for (i = 0; i < out.length; i++) {
      if (i === 0 || Math.abs(out[i] - out[i - 1]) > 1) uniq.push(out[i]);
      else if (out[i] === 0) uniq[uniq.length - 1] = 0;
    }
    return uniq;
  }

  /* 統合心拍出量曲線の掃引。
   * 「いま効いている値」（薬と反射の上乗せを含む）を固定したうえで反射を切り、
   * 負荷血液量だけを変えて各点の定常状態を求める。
   * state：Sim か snapshot（Worker から呼ぶときは snapshot）。
   * opts: { deltas, dt, maxBeats, tol, trace } */
  function now() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  function sweep(state, opts) {
    var it = sweepSteps(state, opts);
    while (!it.done) it.next();
    return { points: it.points, ms: it.ms, beats: it.beats, base: it.base, vu: it.vu,
      floorHit: it.floorHit };
  }

  /* 掃引を 1 点ずつ進められる入口（第 1 版の F15）。
   * Worker が使えない環境で、画面を止めずに小分けに計算するために使う。
   *   var it = HemoEq.sweepSteps(sim);
   *   function tick() { it.next(); draw(it.points); if (!it.done) requestAnimationFrame(tick); }
   * 進める順番・刻み・判定は `sweep` とまったく同じなので、最後まで回せば結果も同じ。
   *   it.total（点の数）、it.doneCount（終わった数）、it.points（いままでに得た点）、
   *   it.done（終わったか）、it.ms（かかった時間）、it.base、it.vu */
  function sweepSteps(state, opts) {
    opts = opts || {};
    var t0 = now(), elapsed = 0;
    var src = (state && state.V && state.step) ? state : Sim.fromSnapshot(state);
    var e = src.e;
    var fixed = {}, k;
    for (k in e) fixed[k] = e[k];
    fixed.reflex = 0;                       // 反射は切る（薬の上乗せは e に含まれている）
    var seed0 = {
      p: fixed, mods: {}, V: Array.prototype.slice.call(src.V), VL: src.VL,
      tc: src.tc, tResp: src.tResp, s: 0, mapEma: src.mapEma, seed: src.rngSeed,
      T: src.T, Tprev: src.Tprev, rngA: src.rngA
    };
    var c = Sim.fromSnapshot(seed0);
    c.trace = !!opts.trace;

    var deltas = (opts.deltas || defaultDeltas(e)).slice().sort(function (a, b) { return a - b; });
    // 負荷血液量が下限に当たっていて負の側が作れなかったか（独立検証 V1）
    var floorHit0 = (e.tbv - e.vu) <= SBV_FLOOR + 1e-6 || deltas[0] >= 0;
    var dt = opts.dt || 0.002;
    var maxBeats = opts.maxBeats || 30;
    var tol = opts.tol || 0.004;
    var base = e.tbv;
    var zero = nearestIndex(deltas, 0);
    var pts = new Array(deltas.length);
    // まず現在（dv ≒ 0）、次に増やす向き、そのあと差 0 の状態に戻して減らす向き
    var order = [zero], i;
    for (i = zero + 1; i < deltas.length; i++) order.push(i);
    for (i = zero - 1; i >= 0; i--) order.push(i);
    var firstDown = zero > 0 ? zero - 1 : -1;
    var mid = null, idx = 0;
    var chunkMs = opts.chunkMs != null ? opts.chunkMs : 30;   // 1 回の next() の目安（ミリ秒）
    var cur = null;        // いま落ち着かせている点の途中経過

    /* 1 点ぶんの落ち着かせは、Sim の settleJob（settle() と同じ仕事・同じ判定）で小分けに進める
     * （第 4 回の修正 D2 で、第 3 回まであった判定の写しをなくした）。最後まで回せば settle と同じ結果。 */
    function startPoint() {
      var j = order[idx];
      if (j === firstDown && mid) { c = Sim.fromSnapshot(mid, !!opts.trace); }
      c.p.tbv = base + deltas[j];
      /* 負荷血液量が下限を割る点は飛ばす。ただし**いまの状態の点（dv ＝ 0）は必ず残す**
       * （落とすと平衡点が曲線に乗らず、交点も求まらなくなる。独立検証 V1）。
       * 残したときは、その点だけ丸めが効いていることを旗で知らせる。 */
      if (c.p.tbv - c.p.vu < SBV_FLOOR) {
        if (j !== zero) {
          pts[j] = null;
          return null;
        }
        api.floorHit = true;
      }
      c.e = c.effective();
      return { j: j, job: c.settleJob({ maxBeats: maxBeats, dt: dt, tol: tol }) };
    }

    // 残りの時間 ms だけ進める。その点が終わったら true を返す。
    function advanceCycle(st, ms) {
      return st.job.step(ms).done;
    }

    function finishPoint(st) {
      api.beats += st.job.beats;    // 進めた拍の総数（時間に左右されない負荷の目安）
      // c.settleInfo は settleJob が置く（converged・beats・drift・tol・reason）
      pts[st.j] = readPoint(c, deltas[st.j]);
    }

    function collect() {
      var out = [];
      for (var q = 0; q < pts.length; q++) if (pts[q]) out.push(pts[q]);
      api.points = out;
      api.doneCount = idx;
    }

    var api = {
      total: order.length, doneCount: 0, done: order.length === 0,
      points: [], ms: 0, beats: 0, base: base, vu: e.vu, deltas: deltas,
      /* 負荷血液量が下限（SBV_FLOOR）に当たっている状態で掃引したか。
       * true のときは、曲線の負の側が短く（または 1 点に）なっている。 */
      floorHit: floorHit0,
      /* 続きを少しだけ進める。1 回の呼び出しは chunkMs（既定 30 ミリ秒）を目安に返る
       * （settleJob が 64 ステップごとに時計を読むので、目安を大きくは超えない）。 */
      next: function () {
        if (api.done) return api;
        var t1 = now();
        do {
          if (!cur) {
            cur = startPoint();
            if (!cur) {                    // 飛ばす点
              idx++;
              if (order[idx - 1] === zero) mid = c.snapshot();
              collect();
              if (idx >= order.length) { api.done = true; }
              continue;
            }
          }
          if (advanceCycle(cur, Math.max(1, chunkMs - (now() - t1)))) {
            finishPoint(cur);
            idx++;
            if (cur.j === zero) mid = c.snapshot();
            cur = null;
            collect();
            if (idx >= order.length) api.done = true;
          }
        } while (!api.done && now() - t1 < chunkMs);
        collect();
        elapsed += now() - t1;
        api.ms = elapsed;
        if (api.done) api.ms = now() - t0;
        return api;
      }
    };
    return api;
  }

  function nearestIndex(arr, x) {
    var best = 0, bd = Infinity;
    for (var i = 0; i < arr.length; i++) {
      var d = Math.abs(arr[i] - x);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  function readPoint(c, dv) {
    var cy = c.cycle, b = c.lastBeat;
    if (!cy || !b) return null;
    return {
      dv: dv, rap: cy.rap, raPos: cy.raPos, lap: cy.lap, co: cy.co,
      map: cy.map, sv: cy.sv, hr: cy.hr, flow: cy.flow,
      vVasc: cy.vVasc, vHeart: cy.vHeart, pit: cy.pit, vl: cy.vl
    };
  }

  /* 掃引の結果（折れ線）と平面の交点を探す。
   * 各点で「平面が示す流量 − 実際の流量」の符号が変わるところを線形に補間する。 */
  function intersect(surf, points) {
    if (!points || points.length < 2) return null;
    var f = function (p) { return surf.co(p.rap, p.lap) - p.co; };
    for (var i = 1; i < points.length; i++) {
      var a = points[i - 1], b = points[i], fa = f(a), fb = f(b);
      if ((fa <= 0 && fb >= 0) || (fa >= 0 && fb <= 0)) {
        var w = (fa === fb) ? 0.5 : fa / (fa - fb);
        return {
          rap: a.rap + w * (b.rap - a.rap),
          lap: a.lap + w * (b.lap - a.lap),
          co: a.co + w * (b.co - a.co),
          dv: a.dv + w * (b.dv - a.dv)
        };
      }
    }
    /* 符号が変わらないとき：負荷血液量が下限に当たって曲線の負の側が無い場合は、
     * 交点が端（差 0 の点）そのものになる。残差が十分小さい端の点は交点として返す
     * （独立検証 V1 の状態。0.05 L/分 ＝ 教育用の図では見分けられない差）。 */
    var bi = -1, bd = Infinity;
    for (i = 0; i < points.length; i++) {
      var d = Math.abs(f(points[i]));
      if (d < bd) { bd = d; bi = i; }
    }
    if (bi >= 0 && bd < 0.05) {
      return { rap: points[bi].rap, lap: points[bi].lap, co: points[bi].co, dv: points[bi].dv };
    }
    return null;
  }

  /* 平衡点が曲線の上に乗っているかの距離。
   * 右房圧・左房圧・流量の尺度をそろえてから（1 mmHg ＝ 1 と 1 L/分 ＝ 4 mmHg 相当）
   * 折れ線までの最短距離を返す。 */
  function distanceToCurve(pt, points, scaleCo) {
    if (!points || !points.length) return Infinity;
    var sc = scaleCo || 4;
    var best = Infinity, i;
    for (i = 1; i < points.length; i++) {
      best = Math.min(best, segDist(pt, points[i - 1], points[i], sc));
    }
    return best;
  }

  function segDist(p, a, b, sc) {
    var ax = a.rap, ay = a.lap, az = a.co * sc;
    var bx = b.rap, by = b.lap, bz = b.co * sc;
    var px = p.rap, py = p.lap, pz = p.co * sc;
    var dx = bx - ax, dy = by - ay, dz = bz - az;
    var len2 = dx * dx + dy * dy + dz * dz;
    var t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / len2 : 0;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    var qx = ax + t * dx - px, qy = ay + t * dy - py, qz = az + t * dz - pz;
    return Math.sqrt(qx * qx + qy * qy + qz * qz);
  }

  // ------------------------------------------------------------ 古典的な図

  /* 古典的な循環平衡（右房圧と流量の 2 次元）。
   *
   * 静脈還流曲線は、**静脈還流平面をいまの左房圧で切った線**として作る
   *   vr(rap) ＝ surface.co(rap, いまの左房圧)
   * これなら、補助循環（静脈脱血・動脈送血）・陽圧換気・出血・バルーンのどの条件でも、
   * 曲線が必ずいまの平衡点（右房圧, 心拍出量）を通る（第 1 版の F07・独立検証 F2）。
   * 体循環だけの式で別に作ると、送血のぶんや肺への血液の移動でずれる（最大 1.1 L/分）。
   *
   * 注記用に、体循環だけの古典的な式も `vrSys` として返す：
   *   vrSys(rap) ＝ (pmsfSys − raPos(rap)) / 静脈還流抵抗
   * こちらは「体循環を流れる量」を表すので、補助循環があると心拍出量とは一致しない。
   *
   * 返す線は 3 種類ある（どれが何かを取り違えないように）：
   *   vr・points[].vr・plateau・pmsfPlane …… 面の切り口（静脈還流平面をいまの左房圧で切った線）。
   *       左房圧・肺の血液量の変化まで含む。補助循環があっても平衡点を通る。
   *   vrSys・points[].vrSys・pmsfSys ……… 体循環だけの式（傾き −1÷静脈還流抵抗、切片 pmsfSys）。
   *       平衡点を通るとは限らない（補助循環・肺への血液の移動でずれる）。
   *   classic ………………………………………… 古典的な静脈還流曲線（第 4 回の修正 D4）。傾き −1÷静脈還流抵抗で
   *       **いまの平衡点を通る**ように平行移動した線。右房圧が負の側は raPos（大静脈がつぶれる頭打ち）で平らになる。
   *       図の担当が views/guyton2d.js の classicOf で計算していたものと同じ値。 */
  function guyton2d(sim, mean) {
    var e = sim.e, m = mean || sim.cycle;
    if (!m) return null;
    var vSys = m.vMean ? (m.vMean[I.AS] + m.vMean[I.VS]) : 0;
    var pmsf = vSys / (e.cas + e.cvs);
    var rvr = e.rvs + e.ras * e.cas / (e.cas + e.cvs);
    var raf = raPosFn(m);
    var surf = surface(sim, m);
    var lap = m.lap;
    var vr = function (rap) { return surf.co(rap, lap); };
    var vrSys = function (rap) { return (pmsf - raf(rap)) / rvr * MLS_TO_LPM; };
    var pts = [], r;
    for (r = -8; r <= 24.001; r += 0.5) pts.push({ rap: r, vr: Math.max(vr(r), 0), vrSys: Math.max(vrSys(r), 0) });
    // 曲線が流量 0 と交わる右房圧（この図での「平均充満圧」に当たる点）
    var zero = surf.rapOf(0, lap);
    var classic = classicLine(raf, rvr, m.rap, m.co != null ? m.co : 0);
    return {
      pmsfSys: pmsf, rvr: rvr, plateau: vr(-8),
      pmsfPlane: zero != null ? zero : pmsf,
      lap: lap, surface: surf,
      // この図で曲線と比べるべき流量（L/分）＝ 心臓と肺を通る流量
      coCompare: m.co != null ? m.co : 0,
      vr: vr, vrSys: vrSys, points: pts, raPosOf: raf,
      classic: classic,
      valid: surf.valid
    };
  }

  /* 古典的な静脈還流曲線（D4）：平衡点 (rap0, co0) を通り、傾き −1÷静脈還流抵抗。
   *   f(rap) ＝ co0 − (raPos(rap) − raPos(rap0)) × 0.06 ÷ rvr      （L/分）
   * raPos（拍の中の max(右房圧, 0) の平均）を使うので、右房圧が負の側で頭打ちになる。
   * 戻り値：
   *   slope    傾き（L/分 per mmHg。右房圧が十分正の範囲での値 ＝ −0.06 ÷ rvr）
   *   zeroRap  流量が 0 になる右房圧（mmHg）。静脈脱血・動脈送血が無ければ pmsfSys とほぼ同じ
   *   plateau  頭打ちの流量（右房圧 −30 mmHg での値。L/分）
   *   points   [{ rap, co }]（右房圧 −8〜24 mmHg、0.5 刻み。流量は負にしない）
   *   f        f(rap) の関数（流量は負にもなる）
   *   rap co   通る平衡点 */
  function classicLine(raf, rvr, rap0, co0) {
    if (!(rvr > 0) || !isFinite(rap0) || !isFinite(co0)) return null;
    var k = MLS_TO_LPM / rvr, r0 = raf(rap0);
    var f = function (rap) { return co0 - (raf(rap) - r0) * k; };
    // 流量 0 の右房圧：raPos(r) ＝ raPos(平衡点) ＋ 流量 ÷ k（raPos は単調に増えるので二分法）
    var want = r0 + co0 / k, lo = -30, hi = 120, i, mid, zeroRap = null;
    if (raf(hi) >= want) {
      for (i = 0; i < 60; i++) { mid = (lo + hi) / 2; if (raf(mid) < want) lo = mid; else hi = mid; }
      zeroRap = (lo + hi) / 2;
    }
    var pts = [], r;
    for (r = -8; r <= 24.001; r += 0.5) pts.push({ rap: r, co: Math.max(f(r), 0) });
    return { slope: -k, zeroRap: zeroRap, plateau: f(-30), points: pts, f: f, rap: rap0, co: co0 };
  }

  return {
    meanState: meanState,
    surface: surface,
    coefficients: coefficients,
    point: point,
    residual: residual,
    sweep: sweep,
    sweepSteps: sweepSteps,
    intersect: intersect,
    distanceToCurve: distanceToCurve,
    guyton2d: guyton2d,
    raPosFn: raPosFn,
    defaultDeltas: defaultDeltas,
    DEFAULT_DELTAS: DEFAULT_DELTAS
  };
});
