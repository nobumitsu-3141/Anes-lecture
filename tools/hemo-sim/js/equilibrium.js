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
      raPos: 0, pit: 0, rapEff: 0, vl: 0,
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
    return r;
  }

  function accumulate(acc, s) {
    var i, k, P = s.P, V = s.V;
    for (i = 0; i < 8; i++) { acc.V[i] += V[i]; acc.P[i] += P[i]; }
    acc.raPos += P[I.RA] > 0 ? P[I.RA] : 0;
    acc.pit += s.pit; acc.rapEff += s.rapEff; acc.vl += s.VL;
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
    var pit = m.pit, lap = m.lap, raPos = m.raPos;
    var raf = raPosFn(m);

    var out = {
      Cs: c.Cs, Cp: c.Cp, Ws: c.Ws, Wp: c.Wp, W: c.W, Gs: c.Gs, Gp: c.Gp,
      rapEff: c.rapEff, Vvasc: vVasc, Vheart: vHeart, pit: pit, ecmoTerm: ecmoTerm,
      // 平面の式の残差（mL）。0 に近いほど式が成り立っている。
      residual: vVasc - (c.Cs * raPos + c.Cp * (lap - pit) + coMls * c.W + ecmoTerm),
      raPosOf: raf,
      // 平均右房圧 rap・平均左房圧 lap のときに平面が示す流量（L/分）
      co: function (rap, lapArg) {
        var q = (vVasc - ecmoTerm - c.Cs * raf(rap) - c.Cp * (lapArg - pit)) / c.W;
        return q * MLS_TO_LPM;
      },
      // 流量と左房圧から右房圧を逆算する（表示用）。見つからなければ null。
      rapOf: function (coLpm, lapArg) {
        var want = coLpm / MLS_TO_LPM;
        var lo = -20, hi = 60, i, mid;
        var f = function (r) {
          return (vVasc - ecmoTerm - c.Cs * raf(r) - c.Cp * (lapArg - pit)) / c.W - want;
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
    return { residual: m.vVasc - pred, mean: m, coef: c, predicted: pred };
  }

  // ------------------------------------------------------------ 統合心拍出量曲線

  // 負荷血液量がこれを下回る点は掃引しない。
  // sim.js の effective() が無負荷血液量を tbv−400 までに丸めるので、
  // これより下の点はすべて同じ状態になり、点が重なってしまうため。
  var SBV_FLOOR = 450;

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
    return out;
  }

  /* 統合心拍出量曲線の掃引。
   * 「いま効いている値」（薬と反射の上乗せを含む）を固定したうえで反射を切り、
   * 負荷血液量だけを変えて各点の定常状態を求める。
   * state：Sim か snapshot（Worker から呼ぶときは snapshot）。
   * opts: { deltas, dt, maxBeats, tol, trace } */
  function sweep(state, opts) {
    opts = opts || {};
    var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    var src = (state && state.V && state.step) ? state : Sim.fromSnapshot(state);
    var e = src.e;
    var fixed = {}, k;
    for (k in e) fixed[k] = e[k];
    fixed.reflex = 0;                       // 反射は切る（薬の上乗せは e に含まれている）
    var seed0 = {
      p: fixed, mods: {}, V: Array.prototype.slice.call(src.V), VL: src.VL,
      tc: src.tc, tResp: src.tResp, s: 0, mapEma: src.mapEma, seed: src.rngSeed
    };
    var c = Sim.fromSnapshot(seed0);
    c.trace = !!opts.trace;

    var deltas = (opts.deltas || defaultDeltas(e)).slice().sort(function (a, b) { return a - b; });
    var dt = opts.dt || 0.002;
    var maxBeats = opts.maxBeats || 30;
    var tol = opts.tol || 0.004;
    var base = e.tbv;
    var zero = nearestIndex(deltas, 0);

    // まず現在（dv ≒ 0）で落ち着かせ、そこから上下へ順に進める（前の点から続けるので速い）
    var pts = new Array(deltas.length);
    c.p.tbv = base + deltas[zero];
    c.e = c.effective();
    c.settle(maxBeats, dt, tol);
    pts[zero] = readPoint(c, deltas[zero]);
    var mid = c.snapshot();

    var i;
    for (i = zero + 1; i < deltas.length; i++) {
      c.p.tbv = base + deltas[i];
      if (c.p.tbv - c.p.vu < SBV_FLOOR) { pts[i] = null; continue; }
      c.e = c.effective();
      c.settle(maxBeats, dt, tol);
      pts[i] = readPoint(c, deltas[i]);
    }
    c = Sim.fromSnapshot(mid);
    c.trace = !!opts.trace;
    for (i = zero - 1; i >= 0; i--) {
      c.p.tbv = base + deltas[i];
      if (c.p.tbv - c.p.vu < SBV_FLOOR) { pts[i] = null; continue; }
      c.e = c.effective();
      c.settle(maxBeats, dt, tol);
      pts[i] = readPoint(c, deltas[i]);
    }

    var out = [];
    for (i = 0; i < pts.length; i++) if (pts[i]) out.push(pts[i]);
    var t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    return { points: out, ms: t1 - t0, base: base, vu: e.vu };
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
      vVasc: cy.vVasc, vHeart: cy.vHeart, pit: cy.pit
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
   * 静脈還流曲線：体循環だけの平均充満圧 pmsfSys から、
   *   還流量 ＝ (pmsfSys − raPos(右房圧)) / 静脈還流抵抗
   * 右房圧が 0 より下がると大静脈がつぶれるので頭打ちになる。 */
  function guyton2d(sim, mean) {
    var e = sim.e, m = mean || sim.cycle;
    if (!m) return null;
    var vSys = m.vMean ? (m.vMean[I.AS] + m.vMean[I.VS]) : 0;
    var pmsf = vSys / (e.cas + e.cvs);
    var rvr = e.rvs + e.ras * e.cas / (e.cas + e.cvs);
    var raf = raPosFn(m);
    var vr = function (rap) { return (pmsf - raf(rap)) / rvr * MLS_TO_LPM; };
    var pts = [], r;
    for (r = -8; r <= 24.001; r += 0.5) pts.push({ rap: r, vr: Math.max(vr(r), 0) });
    return {
      pmsfSys: pmsf, rvr: rvr, plateau: vr(-8),
      vr: vr, points: pts, raPosOf: raf
    };
  }

  return {
    meanState: meanState,
    surface: surface,
    coefficients: coefficients,
    point: point,
    residual: residual,
    sweep: sweep,
    intersect: intersect,
    distanceToCurve: distanceToCurve,
    guyton2d: guyton2d,
    raPosFn: raPosFn,
    defaultDeltas: defaultDeltas,
    DEFAULT_DELTAS: DEFAULT_DELTAS
  };
});
