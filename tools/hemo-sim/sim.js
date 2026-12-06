/* 循環シミュレーターの計算部分（教育用）
 *
 * 4 つの心腔を「硬さが 1 拍の中で変わる袋」（時変エラスタンス）で表し、
 * 体循環と肺循環を「抵抗」と「コンプライアンス」をつないだ閉じた輪で表す。
 * 圧は mmHg、容量は mL、時間は秒、流量は mL/秒。抵抗は mmHg・秒/mL。
 *
 * 状態（8 つの容量）: 左室, 左房, 右室, 右房, 体動脈, 体静脈, 肺動脈, 肺静脈
 * 血管の容量は「負荷血液量」（壁を押し広げている分）だけを持つ。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HemoSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LV = 0, LA = 1, RV = 2, RA = 3, AS = 4, VS = 5, AP = 6, VP = 7, NS = 8;

  var DEFAULTS = {
    hr: 70,            // 心拍数（/分）
    tbv: 5000,         // 全血液量（mL）
    vu: 3335,          // 無負荷血液量（mL）
    // 体循環
    ras: 0.93,         // 細動脈の抵抗（体血管抵抗の大部分）
    rcs: 0.03,         // 大動脈起始部の抵抗（特性インピーダンスに相当）
    rvs: 0.06,         // 静脈還流の抵抗
    cas: 1.35,         // 動脈コンプライアンス
    cvs: 110,          // 静脈コンプライアンス
    // 肺循環
    rap: 0.055, rcp: 0.02, rvp: 0.015, cap: 4.2, cvp: 12,
    // 心腔：ees 収縮末期エラスタンス, v0 無負荷容量, a・b 拡張期の圧容量関係 P = a(exp(b(V−v0))−1)
    eesLv: 2.63, v0Lv: 10, aLv: 1.72, bLv: 0.0168,
    eesRv: 0.48, v0Rv: 15, aRv: 1.63, bRv: 0.014,
    eesLa: 0.21, v0La: 5, aLa: 0.45, bLa: 0.045,
    eesRa: 0.40, v0Ra: 5, aRa: 0.40, bRa: 0.045,
    stiffLv: 1,        // 左室の拡張期の硬さ（b の倍率）
    stiffRv: 1,
    relax: 1,          // 弛緩にかかる時間の倍率（大きいほど遅い）
    atrial: 1,         // 心房収縮（1 あり, 0 なし）
    // 弁（0 正常 〜 1 重症）
    rMv: 0.0025, rTv: 0.0025,
    as: 0, ar: 0, ms: 0, mr: 0,
    // 胸腔内圧
    vent: 'none',      // 'none' 無呼吸, 'spont' 自発呼吸, 'ppv' 陽圧換気
    pitBase: -2,       // 呼気終末の胸腔内圧
    pitSwing: 4,       // 1 回の換気による胸腔内圧の振れ幅
    peep: 0,           // PEEP などによる胸腔内圧の持続的な上昇
    rr: 12,            // 呼吸数（/分）
    pvrLung: 0.04,     // 胸腔内圧 1 mmHg 上昇あたりの肺血管抵抗の増加率（陽圧時）
    // 心膜
    effusion: 0,       // 心嚢液（mL）
    periV0: 271, periPhi: 70,
    // 補助循環（L/分）
    ecmo: 0,           // 静脈から脱血して動脈へ送血
    lvad: 0,           // 左室から脱血して大動脈へ送血
    // 圧受容器反射
    reflex: 0, mapSet: 90
  };

  var TREL = 0.14;   // 心室の弛緩にかかる時間（秒）

  function clone(o) { var r = {}; for (var k in o) r[k] = o[k]; return r; }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }

  // 弁を通る流量。dp>0 が順方向。順方向は 線形抵抗 r ＋ 狭窄（流量の 2 乗に比例する圧損 k）。
  // 逆方向は逆流のコンダクタンス g（mL/秒/mmHg）。
  function valveFlow(dp, r, k, g) {
    if (dp > 0) {
      if (k > 1e-9) return (-r + Math.sqrt(r * r + 4 * k * dp)) / (2 * k);
      return dp / r;
    }
    return g * dp;
  }

  function Sim(params) {
    this.p = clone(DEFAULTS);
    if (params) for (var k in params) this.p[k] = params[k];
    this.mods = {};      // 薬などの上乗せ（name -> {key: 倍率 or 加算}）
    this.reset();
  }

  Sim.DEFAULTS = DEFAULTS;
  Sim.IDX = { LV: LV, LA: LA, RV: RV, RA: RA, AS: AS, VS: VS, AP: AP, VP: VP };

  Sim.prototype.reset = function () {
    var p = this.p;
    this.t = 0;          // 経過時間
    this.tc = 0;         // 拍の中の時間
    this.tr = 0;         // 呼吸の中の時間
    this.s = 0;          // 反射の出力（−0.6〜1）
    this.mapEma = p.mapSet;
    this.e = this.effective();
    this.T = 60 / this.e.hr;
    var V = new Float64Array(NS);
    V[LV] = 110; V[LA] = 55; V[RV] = 120; V[RA] = 50;
    V[AS] = p.cas * 85; V[AP] = p.cap * 14; V[VP] = p.cvp * 9;
    var rest = (this.e.tbv - this.e.vu) - (V[LV] + V[LA] + V[RV] + V[RA] + V[AS] + V[AP] + V[VP]);
    V[VS] = Math.max(rest, 20);
    this.V = V;
    this.sbvApplied = this.e.tbv - this.e.vu;
    this.P = new Float64Array(NS);
    this.Q = { av: 0, mv: 0, tv: 0, pv: 0, sys: 0, vr: 0, pul: 0, pvla: 0, ecmo: 0, lvad: 0 };
    this.pit = p.pitBase; this.pperi = 0;
    this.beat = null; this.lastBeat = null; this.beatCount = 0;
    this._startBeat();
    this.resp = { ppMax: -1, ppMin: 1e9, svMax: -1, svMin: 1e9, n: 0 };
    this.ppv = 0; this.svv = 0;
  };

  // 薬や反射を上乗せした「いま効いている値」
  Sim.prototype.effective = function () {
    var p = this.p, e = clone(p), name, m, k;
    for (name in this.mods) {
      m = this.mods[name];
      for (k in m.mul) e[k] *= m.mul[k];
      for (k in m.add) e[k] += m.add[k];
    }
    if (p.reflex) {
      var s = this.s || 0;
      e.hr *= (1 + 0.5 * s);
      e.ras *= (1 + 0.6 * s);
      e.eesLv *= (1 + 0.4 * s);
      e.eesRv *= (1 + 0.4 * s);
      e.vu -= 700 * s;                 // 無負荷血液量を負荷血液量へ動員（約 10 mL/kg）
    }
    e.hr = clamp(e.hr, 20, 220);
    e.vu = clamp(e.vu, 500, e.tbv - 400);
    return e;
  };

  Sim.prototype.set = function (key, value) { this.p[key] = value; };
  Sim.prototype.setMod = function (name, mod) { if (mod) this.mods[name] = mod; else delete this.mods[name]; };

  // 胸腔内圧（時刻 tr は呼吸周期の中の時間）
  Sim.prototype._pit = function (e) {
    var base = e.pitBase + e.peep;
    if (e.vent === 'none') return base;
    var Tr = 60 / e.rr, ph = this.tr / Tr, w;
    var ti = 0.35;                                     // 吸気の割合
    if (ph < ti) w = 0.5 * (1 - Math.cos(Math.PI * ph / ti));
    else if (ph < ti + 0.25) w = 0.5 * (1 + Math.cos(Math.PI * (ph - ti) / 0.25));
    else w = 0;
    return e.vent === 'ppv' ? base + e.pitSwing * w : base - e.pitSwing * w;
  };

  function actV(tau, Tes, Trel) {               // 心室の活性化（0〜1）
    if (tau < 0) return 0;
    if (tau < Tes) return 0.5 * (1 - Math.cos(Math.PI * tau / Tes));
    if (tau < Tes + Trel) return 0.5 * (1 + Math.cos(Math.PI * (tau - Tes) / Trel));
    return 0;
  }
  function actA(tau, Ta) {                       // 心房の活性化
    if (tau < 0 || tau >= Ta) return 0;
    var s = Math.sin(Math.PI * tau / Ta);
    return s * s;
  }

  // 容量 V と時刻から圧と流量、容量の変化率を求める
  Sim.prototype._deriv = function (V, tc, out) {
    var e = this.e, T = this.T, P = this.P, Q = this.Q;
    var k = Math.sqrt(T / 0.857);
    // 収縮は心拍数が上がっても短くなりにくく、弛緩にかかる時間はほぼ一定。
    // 頻脈では弛緩が次の拍に食い込み（不完全弛緩）、充満が妨げられる。
    var Tes = 0.16 + 0.14 * T, Trel = TREL * e.relax, tav = 0.14 * k, Ta = 0.17 * k;
    var ev = Math.max(actV(tc - tav, Tes, Trel), actV(tc + T - tav, Tes, Trel));
    var ea = e.atrial ? actA(tc, Ta) : 0;

    var pit = this._pit(e);
    var vh = V[LV] + V[LA] + V[RV] + V[RA] + e.effusion;
    var pperi = Math.exp((vh - e.periV0) / e.periPhi) - Math.exp(-e.periV0 / e.periPhi);
    if (pperi < 0) pperi = 0;
    var ext = pit + pperi;

    function chamber(v, act, ees, v0, a, b) {
      var x = v - v0;
      return act * ees * x + (1 - act) * a * (Math.exp(b * x) - 1) + ext;
    }
    P[LV] = chamber(V[LV], ev, e.eesLv, e.v0Lv, e.aLv, e.bLv * e.stiffLv);
    P[RV] = chamber(V[RV], ev, e.eesRv, e.v0Rv, e.aRv, e.bRv * e.stiffRv);
    P[LA] = chamber(V[LA], ea, e.eesLa, e.v0La, e.aLa, e.bLa);
    P[RA] = chamber(V[RA], ea, e.eesRa, e.v0Ra, e.aRa, e.bRa);
    P[AS] = V[AS] / e.cas;
    P[VS] = V[VS] / e.cvs;
    P[AP] = V[AP] / e.cap + pit;
    P[VP] = V[VP] / e.cvp + pit;

    var rap = e.rap;
    if (e.vent === 'ppv' || e.peep > 0) rap *= 1 + e.pvrLung * Math.max(0, pit - e.pitBase);

    Q.av = valveFlow(P[LV] - P[AS], e.rcs, e.as * e.as * 0.65e-3, 2.0 * e.ar);
    Q.mv = valveFlow(P[LA] - P[LV], e.rMv, e.ms * e.ms * 8e-4, 2.0 * e.mr);
    Q.tv = valveFlow(P[RA] - P[RV], e.rTv, 0, 0);
    Q.pv = valveFlow(P[RV] - P[AP], e.rcp, 0, 0);
    Q.sys = (P[AS] - P[VS]) / e.ras;
    Q.vr = (P[VS] - Math.max(P[RA], 0)) / e.rvs;       // 右房圧が大気圧より低いと大静脈がつぶれて頭打ち
    Q.pul = (P[AP] - P[VP]) / rap;
    Q.pvla = (P[VP] - P[LA]) / e.rvp;
    Q.ecmo = e.ecmo > 0 ? e.ecmo * 1000 / 60 * clamp((V[VS] - 100) / 200, 0, 1) : 0;
    Q.lvad = e.lvad > 0 ? e.lvad * 1000 / 60 * clamp((V[LV] - e.v0Lv - 5) / 20, 0, 1) : 0;

    out[LV] = Q.mv - Q.av - Q.lvad;
    out[LA] = Q.pvla - Q.mv;
    out[RV] = Q.tv - Q.pv;
    out[RA] = Q.vr - Q.tv;
    out[AS] = Q.av - Q.sys + Q.ecmo + Q.lvad;
    out[VS] = Q.sys - Q.vr - Q.ecmo;
    out[AP] = Q.pv - Q.pul;
    out[VP] = Q.pul - Q.pvla;
    this.pit = pit; this.pperi = pperi; this.ev = ev;
  };

  Sim.prototype._startBeat = function () {
    this.beat = {
      t0: this.t, lvV: [], lvP: [], rvV: [], rvP: [],
      lvMax: -1e9, lvMin: 1e9, rvMax: -1e9, rvMin: 1e9,
      pasMax: -1e9, pasMin: 1e9, papMax: -1e9, papMin: 1e9,
      sPas: 0, sPra: 0, sPla: 0, sPap: 0, sPvs: 0, sVsys: 0, sPit: 0, sPperi: 0, n: 0,
      fwdAo: 0, regAo: 0, fwdMv: 0, regMv: 0, fwdPv: 0, sysFlow: 0, ecmoFlow: 0, lvadFlow: 0,
      esRatio: -1, esp: 0, esv: 0, edp: 0, edv: 0, rvEsRatio: -1, rvEsp: 0, swLv: 0, swRv: 0,
      k: 0
    };
  };

  Sim.prototype._endBeat = function () {
    var b = this.beat, e = this.e, n = b.n || 1, T = this.t - b.t0;
    var m = {
      hr: 60 / T,
      edv: b.lvMax, esv: b.lvMin, svTotal: b.lvMax - b.lvMin,
      svFwd: b.fwdAo + b.regAo,                       // 大動脈弁を正味で通った量（逆流を差し引く）
      regAo: -b.regAo, regMv: -b.regMv,
      rvEdv: b.rvMax, rvEsv: b.rvMin, rvSv: b.rvMax - b.rvMin,
      sbp: b.pasMax, dbp: b.pasMin, map: b.sPas / n,
      pasys: b.papMax, padia: b.papMin, pam: b.sPap / n,
      cvp: b.sPra / n, pla: b.sPla / n, pvs: b.sPvs / n,
      edp: b.edp, esp: b.esp, rvEsp: b.rvEsp,
      pit: b.sPit / n, pperi: b.sPperi / n,
      ecmo: b.ecmoFlow / T * 60 / 1000, lvad: b.lvadFlow / T * 60 / 1000,
      swLv: b.swLv, swRv: b.swRv
    };
    m.ef = m.edv > 0 ? m.svTotal / m.edv : 0;
    m.rvEf = m.rvEdv > 0 ? m.rvSv / m.rvEdv : 0;
    m.coNative = m.svFwd / T * 60 / 1000;             // 自己心拍出量（L/分）
    m.flow = b.sysFlow / T * 60 / 1000;               // 体循環を流れた量（L/分）
    m.pp = m.sbp - m.dbp;
    m.svr = m.flow > 0.05 ? (m.map - m.cvp) / m.flow * 80 : 0;      // dyn・秒/cm^5
    var qp = b.fwdPv / T * 60 / 1000;                 // 肺循環を流れた量（L/分）
    m.pvr = qp > 0.05 ? (m.pam - m.pla) / qp * 80 : 0;
    m.ea = m.svTotal > 1 ? m.esp / m.svTotal : 0;     // 実効動脈エラスタンス
    m.ees = e.eesLv;
    m.coupling = m.ees > 0 ? m.ea / m.ees : 0;
    // 収縮末期の位置エネルギー（ループの左側の三角）と圧容量面積
    var x = Math.max(m.esv - e.v0Lv, 0), bb = e.bLv * e.stiffLv;
    var pe = (m.esp - m.pit - m.pperi) * x / 2 - e.aLv * ((Math.exp(bb * x) - 1) / bb - x);
    m.pe = Math.max(pe, 0);
    m.pva = m.swLv + m.pe;
    m.pmsfSys = (b.sVsys / n) / (e.cas + e.cvs);      // 体循環の平均充満圧
    m.rvr = e.rvs + e.ras * e.cas / (e.cas + e.cvs);  // 静脈還流に対する抵抗
    m.lvV = b.lvV; m.lvP = b.lvP; m.rvV = b.rvV; m.rvP = b.rvP;
    this.lastBeat = m;
    this.beatCount++;

    // 呼吸 1 周期ぶんの脈圧・1 回拍出量の変動
    var r = this.resp;
    if (m.pp > r.ppMax) r.ppMax = m.pp;
    if (m.pp < r.ppMin) r.ppMin = m.pp;
    if (m.svTotal > r.svMax) r.svMax = m.svTotal;
    if (m.svTotal < r.svMin) r.svMin = m.svTotal;
    r.n++;
    m.ppv = this.ppv; m.svv = this.svv;
  };

  Sim.prototype._endResp = function () {
    var r = this.resp;
    if (r.n >= 2 && this.e.vent !== 'none') {
      this.ppv = (r.ppMax - r.ppMin) / ((r.ppMax + r.ppMin) / 2) * 100;
      this.svv = (r.svMax - r.svMin) / ((r.svMax + r.svMin) / 2) * 100;
    } else if (this.e.vent === 'none') { this.ppv = 0; this.svv = 0; }
    this.resp = { ppMax: -1, ppMin: 1e9, svMax: -1, svMin: 1e9, n: 0 };
  };

  var k1 = new Float64Array(NS), k2 = new Float64Array(NS), Vm = new Float64Array(NS);

  // 1 ステップ進める（中点法）
  Sim.prototype.step = function (dt) {
    var V = this.V, i, e = this.e;

    // 血液量・無負荷血液量の変化は体静脈に出し入れする
    var sbv = e.tbv - e.vu;
    if (sbv !== this.sbvApplied) {
      V[VS] += sbv - this.sbvApplied;
      if (V[VS] < 5) V[VS] = 5;
      this.sbvApplied = sbv;
    }

    this._deriv(V, this.tc, k1);
    for (i = 0; i < NS; i++) Vm[i] = V[i] + 0.5 * dt * k1[i];
    var trSave = this.tr; this.tr = trSave + 0.5 * dt;
    this._deriv(Vm, this.tc + 0.5 * dt, k2);
    this.tr = trSave;
    var dLv = dt * k2[LV], dRv = dt * k2[RV];
    for (i = 0; i < NS; i++) { V[i] += dt * k2[i]; if (V[i] < 0.5) V[i] = 0.5; }

    // 拍の集計（中点での圧と流量を使う）
    var b = this.beat, P = this.P, Q = this.Q;
    b.n++;
    b.sPas += P[AS]; b.sPra += P[RA]; b.sPla += P[LA]; b.sPap += P[AP]; b.sPvs += P[VS];
    b.sVsys += V[AS] + V[VS]; b.sPit += this.pit; b.sPperi += this.pperi;
    if (P[AS] > b.pasMax) b.pasMax = P[AS];
    if (P[AS] < b.pasMin) b.pasMin = P[AS];
    if (P[AP] > b.papMax) b.papMax = P[AP];
    if (P[AP] < b.papMin) b.papMin = P[AP];
    if (V[LV] > b.lvMax) { b.lvMax = V[LV]; }
    if (V[LV] < b.lvMin) b.lvMin = V[LV];
    if (V[RV] > b.rvMax) b.rvMax = V[RV];
    if (V[RV] < b.rvMin) b.rvMin = V[RV];
    if (Q.av > 0) b.fwdAo += Q.av * dt; else b.regAo += Q.av * dt;
    if (Q.mv > 0) b.fwdMv += Q.mv * dt; else b.regMv += Q.mv * dt;
    b.fwdPv += Q.pv * dt; b.sysFlow += Q.sys * dt; b.ecmoFlow += Q.ecmo * dt; b.lvadFlow += Q.lvad * dt;
    b.swLv -= (P[LV] - this.pit - this.pperi) * dLv;          // ∮ P dV（経壁圧で数える）
    b.swRv -= (P[RV] - this.pit - this.pperi) * dRv;
    var ptm = P[LV] - this.pit - this.pperi, x = V[LV] - e.v0Lv;
    if (x > 1 && this.ev > 0.3) {
      var ratio = ptm / x;
      if (ratio > b.esRatio) { b.esRatio = ratio; b.esp = P[LV]; b.esvAtEs = V[LV]; }
    }
    var xr = V[RV] - e.v0Rv;
    if (xr > 1 && this.ev > 0.3) {
      var rr2 = (P[RV] - this.pit - this.pperi) / xr;
      if (rr2 > b.rvEsRatio) { b.rvEsRatio = rr2; b.rvEsp = P[RV]; }
    }
    if ((b.k++ & 1) === 0) { b.lvV.push(V[LV]); b.lvP.push(P[LV]); b.rvV.push(V[RV]); b.rvP.push(P[RV]); }

    // 反射
    this.mapEma += (P[AS] - this.mapEma) * dt / 1.5;
    if (this.p.reflex) {
      var target = clamp((this.p.mapSet - this.mapEma) / 20, -0.6, 1);
      this.s += (target - this.s) * dt / 3;
    } else if (this.s !== 0) {
      this.s += (0 - this.s) * dt / 3;
      if (Math.abs(this.s) < 1e-4) this.s = 0;
    }

    this.t += dt; this.tc += dt; this.tr += dt;

    // 心室が収縮を始める直前の圧と容量を「拡張末期」とする
    var tav = 0.14 * Math.sqrt(this.T / 0.857);
    if (!b.edSet && this.tc >= tav) { b.edSet = true; b.edp = P[LV]; b.edv = V[LV]; }

    if (this.tc >= this.T) {
      this._endBeat();
      this.tc -= this.T;
      this.e = this.effective();
      this.T = 60 / this.e.hr;
      this._startBeat();
    } else {
      // 拍の途中でも、心拍数以外の変更はすぐ効かせる
      var hrKeep = this.e.hr;
      this.e = this.effective();
      this.e.hr = hrKeep;
    }
    var Tr = 60 / this.e.rr;
    if (this.tr >= Tr) { this.tr -= Tr; this._endResp(); }
  };

  Sim.prototype.advance = function (seconds, dt, onStep) {
    dt = dt || 0.001;
    var n = Math.round(seconds / dt);
    for (var i = 0; i < n; i++) { this.step(dt); if (onStep) onStep(this, i); }
  };

  // 定常状態になるまで拍を進める（最大 maxBeats 拍）
  Sim.prototype.settle = function (maxBeats, dt) {
    dt = dt || 0.001;
    maxBeats = maxBeats || 60;
    var prev = -1, stable = 0, start = this.beatCount, guard = 0;
    while (this.beatCount - start < maxBeats && guard++ < 4e6) {
      var c = this.beatCount;
      this.step(dt);
      if (this.beatCount !== c) {
        var co = this.lastBeat.flow;
        if (prev >= 0 && Math.abs(co - prev) < 0.004 * Math.max(co, 0.5)) stable++; else stable = 0;
        prev = co;
        if (stable >= 4 && this.e.vent === 'none' && !this.p.reflex) break;
      }
    }
    return this.lastBeat;
  };

  Sim.prototype.totalVolume = function () {
    var s = 0; for (var i = 0; i < NS; i++) s += this.V[i]; return s;
  };

  // 心臓を止めて全体の圧がそろったと仮定したときの圧（平均循環充満圧）
  Sim.prototype.meanFillingPressure = function () {
    var e = this.e, sbv = this.totalVolume();
    function vol(P) {
      function ch(v0, a, b) { return v0 + Math.log(P / a + 1) / b; }
      return (e.cas + e.cvs + e.cap + e.cvp) * P +
        ch(e.v0Lv, e.aLv, e.bLv * e.stiffLv) + ch(e.v0Rv, e.aRv, e.bRv * e.stiffRv) +
        ch(e.v0La, e.aLa, e.bLa) + ch(e.v0Ra, e.aRa, e.bRa);
    }
    var lo = 0, hi = 80;
    for (var i = 0; i < 50; i++) { var mid = (lo + hi) / 2; if (vol(mid) > sbv) hi = mid; else lo = mid; }
    return (lo + hi) / 2;
  };

  Sim.prototype.copy = function () {
    var c = new Sim(this.p);
    for (var name in this.mods) c.mods[name] = this.mods[name];
    c.V.set(this.V); c.t = 0; c.tc = this.tc; c.tr = this.tr; c.s = this.s; c.mapEma = this.mapEma;
    c.e = c.effective(); c.T = 60 / c.e.hr; c.sbvApplied = c.e.tbv - c.e.vu;
    return c;
  };

  // 心機能曲線：血液量だけを変えて定常状態を求め、（右房圧, 流量）の点を並べる
  Sim.prototype.functionCurve = function (deltas) {
    deltas = deltas || [-1400, -1000, -700, -400, -200, 0, 300, 700, 1200, 1800];
    var pts = [];
    for (var i = 0; i < deltas.length; i++) {
      var c = this.copy();
      c.p.reflex = 0; c.s = 0;
      // 換気による胸腔内圧の振れは、その平均ぶんを持続的な上昇として扱う
      if (this.e.vent === 'ppv') c.p.peep = this.p.peep + 0.3 * this.e.pitSwing;
      else if (this.e.vent === 'spont') c.p.peep = this.p.peep - 0.3 * this.e.pitSwing;
      c.p.vent = 'none';
      c.p.tbv = this.e.tbv + deltas[i]; c.p.vu = this.e.vu;
      if (c.p.tbv - c.p.vu < 500) continue;
      c.e = c.effective();
      var m = c.settle(45, 0.002);
      if (m) pts.push({ rap: m.cvp, flow: m.coNative });
    }
    pts.sort(function (a, b) { return a.rap - b.rap; });
    return pts;
  };

  return Sim;
});
