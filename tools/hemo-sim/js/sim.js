/* 循環シミュレーターの計算モデル（教育用・第 2 版）
 *
 * 4 つの心腔を「硬さが 1 拍の中で変わる袋」（時変エラスタンス）で表し、
 * 体循環と肺循環を「抵抗」と「コンプライアンス」をつないだ閉じた輪で表す。
 * これに肺の気量（換気）を 1 つの状態として足している。
 *
 * 単位：圧 mmHg、容量 mL、時間 秒、流量 mL/秒、抵抗 mmHg·秒/mL、
 *       コンプライアンス mL/mmHg。気道・胸腔の入力は cmH2O（1 mmHg ＝ 1.36 cmH2O）。
 *       肺のコンプライアンスだけは臨床の単位 mL/cmH2O、気道抵抗は cmH2O·秒/L。
 *
 * 状態：血液の容量 8 つ（左室・左房・右室・右房・体動脈・体静脈・肺動脈・肺静脈）
 *       ＋ 肺の気量 VL（弛緩時の機能的残気量からの増分、mL）
 * 血管の容量は「負荷血液量」（壁を押し広げている分）だけを持つ。
 *
 * 血液量の保存：どの流れも「出る側」と「入る側」に同じ数値で現れるので、
 * 流れだけでは総量が変わらない。容量が空に近づいたときは流れ自体を絞る
 * （流量を 0 へ向かわせる）ので、容量が負になることもない。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HemoSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LV = 0, LA = 1, RV = 2, RA = 3, AS = 4, VS = 5, AP = 6, VP = 7, NS = 8;

  var CMH2O_PER_MMHG = 1.36;   // 1 mmHg ＝ 1.36 cmH2O

  var DEFAULTS = {
    hr: 70,            // 心拍数（/分）
    tbv: 5000,         // 全血液量（mL）
    vu: 3700,          // 無負荷血液量（mL）。tbv − vu が「負荷血液量」
    // 体循環
    ras: 0.93,         // 細動脈の抵抗（体血管抵抗の大部分）
    rcs: 0.03,         // 大動脈起始部の抵抗（特性インピーダンスに相当）
    rvs: 0.02,         // 静脈還流の抵抗（基準で「平均充満圧 − 右房圧」が約 3 mmHg になる値）
    cas: 1.35,         // 動脈コンプライアンス
    cvs: 110,          // 静脈コンプライアンス
    // 肺循環
    rap: 0.055,        // 肺細動脈の抵抗（肺気量の影響を受ける前の値）
    rcp: 0.02, rvp: 0.015, cap: 4.2, cvp: 12,
    // 心腔：ees 収縮末期エラスタンス, v0 無負荷容量, a・b 拡張期の圧容量関係 P = a(exp(b(V−v0))−1)
    // eesLv・eesRv は「自由壁」のエラスタンス。中隔を入れると心室全体の実効の値は
    // 自由壁 ×（相手の自由壁 ＋ 中隔）÷（自由壁 ＋ 相手の自由壁 ＋ 中隔）になるので、
    // 第 1 パスの実効の値（左室 2.63）を保つために自由壁の値を約 15% 上げてある。
    eesLv: 3.019, v0Lv: 10, aLv: 1.72, bLv: 0.0168,
    eesRv: 0.48, v0Rv: 15, aRv: 1.63, bRv: 0.014,
    eesLa: 0.21, v0La: 5, aLa: 0.45, bLa: 0.045,
    eesRa: 0.40, v0Ra: 5, aRa: 0.40, bRa: 0.045,
    stiffLv: 1,        // 左室の拡張期の硬さ（b の倍率）
    stiffRv: 1,
    // 心室中隔を介した直接の相互作用（3 つのエラスタンス：左室自由壁・右室自由壁・中隔）
    septOn: 1,         // 1 で中隔を介した相互作用を入れる（0 で切る）
    esSys: 20.6,       // 収縮期の中隔のエラスタンス（mmHg/mL。左室自由壁の約 6.8 倍：
                       // 中隔 ÷ 左室自由壁の比をイヌの実測から借りた「モデルの仮定」）
    esDia: 1.4,        // 拡張期の中隔のエラスタンス（mmHg/mL。実測を確認できていない。
                       // 「拡張期も中隔と左室自由壁の硬さの比が収縮期と同じ」と仮定し、
                       // 基準の拡張末期の左室の dP/dV（約 0.2 mmHg/mL）の 6.8 倍とした）
    relax: 1,          // 弛緩にかかる時間の倍率（大きいほど遅い）
    atrial: 1,         // 心房収縮（1 あり, 0 なし）
    // 弁。狭窄 as/ms は 0〜1、逆流 ar/mr/tr も 0〜1
    rMv: 0.0025,       // 僧帽弁の順方向の抵抗
    rTv: 0.0025,       // 三尖弁の順方向の抵抗
    as: 0, ar: 0, ms: 0, mr: 0, tr: 0,
    // 調律
    rhythm: 'sinus',   // 'sinus' 洞調律 / 'af' 心房細動
    afVar: 0.35,       // 心房細動での拍ごとの間隔のばらつき（平均の ±35%）
    seed: 20261217,    // 擬似乱数の種（同じ種なら同じ結果）
    // 換気
    vent: 'none',      // 'none' 無呼吸 / 'spont' 自発呼吸 / 'ppv' 陽圧換気
    peepCm: 0,         // 呼気終末陽圧または持続陽圧（cmH2O）
    vt: 500,           // 1 回換気量（mL）
    rr: 12,            // 呼吸数（/分）
    tiFrac: 0.33,      // 呼吸周期に占める吸気時間の割合
    cl: 110,           // 肺のコンプライアンス（mL/cmH2O。麻酔・筋弛緩下の正常成人：肺のエラスタンス 9.3 cmH2O/L）
    ccw: 180,          // 胸壁のコンプライアンス（mL/cmH2O。同じく胸壁のエラスタンス 5.6 cmH2O/L）
    raw: 10,           // 気道抵抗（cmH2O·秒/L）
    pitBase: -2,       // 弛緩時（気量が機能的残気量）の胸腔内圧（mmHg）
    pvrLungK: 0.0403,  // 経肺圧 1 cmH2O あたりの肺血管抵抗の増加率（モデルの仮定。
                       // 「正常の肺で PEEP 10 cmH2O のとき肺血管抵抗が約 25% 増える」から逆算：
                       // PL ＝ 10·crs/cl ＝ 6.21 cmH2O、0.25 ÷ 6.21 ＝ 0.0403）
    disconnect: 0,     // 1 で回路を外す（送気なし・PEEP 0）
    // 心膜
    effusion: 0,       // 心嚢液（mL）
    periV0: 271, periPhi: 70,
    // 補助循環（L/分）
    ecmo: 0,           // 静脈から脱血して動脈へ送血（静脈脱血・動脈送血）
    lvad: 0,           // 左室から脱血して大動脈へ送血
    // 圧受容器反射
    reflex: 0, mapSet: 90
  };

  var TREL = 0.14;     // 心室の弛緩にかかる時間（秒）
  var GBAND = 5;       // 容量がこの値（mL）を下回ると流出を比例して絞る
  var EXPMAX = 40;     // exp の引数の上限（無限大を出さないため）
  var PPV_WIN = 4;         // 脈圧変動を平均する呼吸周期の数
  var CYCLE_MIN_BEATS = 4;  // 周期平均の窓に最低限入れる拍数
  var AF_CYCLE_BEATS = 8;   // 心房細動のときに周期平均へまとめる拍数

  function clone(o) { var r = {}, k; for (k in o) r[k] = o[k]; return r; }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function expc(x) { return Math.exp(x < EXPMAX ? x : EXPMAX); }
  function finite(x) { return typeof x === 'number' && isFinite(x); }
  function mean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; }

  // 擬似乱数（mulberry32）。種を固定すれば同じ並びになる。
  function makeRng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 弁を通る流量。dp>0 が順方向。
  // 順方向は 線形抵抗 r ＋ 狭窄（流量の 2 乗に比例する圧損 k）。
  // 逆方向は逆流のコンダクタンス g（mL/秒/mmHg）。
  function valveFlow(dp, r, k, g) {
    if (dp > 0) {
      if (k > 1e-9) return (-r + Math.sqrt(r * r + 4 * k * dp)) / (2 * k);
      return dp / r;
    }
    return g * dp;
  }

  // 容量が空に近いときの絞り（0〜1）
  function gate(v) { return v >= GBAND ? 1 : (v <= 0 ? 0 : v / GBAND); }
  // q>0 なら src から dst へ流れる。流出側の容量で絞る。
  function thr(q, vsrc, vdst) { return q > 0 ? q * gate(vsrc) : q * gate(vdst); }

  function Sim(params) {
    this.p = clone(DEFAULTS);
    if (params) for (var k in params) this.p[k] = params[k];
    this.mods = {};      // 薬などの上乗せ（name -> {mul:{key:倍率}, add:{key:加算}}）
    this.trace = true;   // 1 拍ぶんの時系列を記録するか（掃引では切って速くする）
    this.reset();
  }

  Sim.VERSION = 2;
  Sim.DEFAULTS = DEFAULTS;
  Sim.IDX = { LV: LV, LA: LA, RV: RV, RA: RA, AS: AS, VS: VS, AP: AP, VP: VP };
  Sim.NS = NS;
  Sim.CMH2O_PER_MMHG = CMH2O_PER_MMHG;

  // ---------------------------------------------------------------- 初期化

  Sim.prototype.reset = function () {
    var p = this.p;
    this.t = 0;            // 経過時間（秒）
    this.tc = 0;           // 拍の中の時間（秒）
    this.tResp = 0;        // 呼吸周期の中の時間（秒）
    this.s = 0;            // 反射の出力（−0.6〜1）
    this.mapEma = p.mapSet;
    this.rngSeed = p.seed >>> 0;
    this.rng = makeRng(this.rngSeed);
    this.e = this.effective();
    this.T = 60 / this.e.hr;
    this.Tnext = this.T;
    var V = new Float64Array(NS);
    V[LV] = 110; V[LA] = 55; V[RV] = 120; V[RA] = 50;
    V[AS] = p.cas * 85; V[AP] = p.cap * 14; V[VP] = p.cvp * 9;
    var rest = (this.e.tbv - this.e.vu) - (V[LV] + V[LA] + V[RV] + V[RA] + V[AS] + V[AP] + V[VP]);
    V[VS] = Math.max(rest, 20);
    this.V = V;
    this.sbvApplied = this.totalVolume();
    this.VL = this._vpeep(this.e);     // 肺の気量は PEEP での平衡気量から始める
    this.P = new Float64Array(NS);
    this.Q = { av: 0, mv: 0, tv: 0, pv: 0, sys: 0, vr: 0, pul: 0, pvla: 0, ecmo: 0, lvad: 0, gas: 0 };
    this.pit = this._pit(this.e, this.VL);
    this.pperi = 0; this.ev = 0; this.rapEff = this.e.rap;
    this.vsept = 0;          // 心室中隔の変位（mL。正なら右室側へ張り出す）
    this._septIter = 0;      // 中隔の連立を解いた反復の総数（速さの検査用）
    this._septPL = null; this._septPR = null;   // 連立を解いたときの左室・右室の経壁圧
    this._septBisect = 0;    // 二分法に切り替えた回数（同上）
    this.paw = 0; this.palv = 0;
    this.volLeak = 0;      // 流れ以外で出入りした量のうち、指示されていない分（検査用）
    this.fault = null;     // 非数が出たときの理由
    this.faultCount = 0;
    this.beatCount = 0; this.cycleCount = 0;
    this.lastBeat = null; this.cycle = null;
    this.vent = null;      // 換気の表示用まとめ
    this._startBeat();
    this._startCycle();
    this._respMark = { pawMax: -1e9, plateau: 0, peepTot: 0, plateauSet: false };
    this.ppv = 0; this.svv = 0; this.ppvRaw = 0; this.svvRaw = 0;
    this._ppvHist = []; this._svvHist = [];
    this._safe = null;
    this._snapSafe();
    return this;
  };

  // 薬や反射を上乗せした「いま効いている値」
  Sim.prototype.effective = function () {
    var p = this.p, e = clone(p), name, m, k;
    for (name in this.mods) {
      m = this.mods[name];
      if (m.mul) for (k in m.mul) e[k] *= m.mul[k];
      if (m.add) for (k in m.add) e[k] += m.add[k];
    }
    if (p.reflex) {
      var s = this.s || 0;
      e.hr *= (1 + 0.5 * s);
      e.ras *= (1 + 0.6 * s);
      e.eesLv *= (1 + 0.4 * s);
      e.eesRv *= (1 + 0.4 * s);
      e.vu -= 700 * s;                 // 無負荷血液量を負荷血液量へ動員（約 10 mL/kg）
    }
    if (e.rhythm === 'af') e.atrial = 0;   // 心房細動では心房の収縮がない
    e.hr = clamp(e.hr, 20, 220);
    e.rr = clamp(e.rr, 2, 60);
    e.tiFrac = clamp(e.tiFrac, 0.1, 0.8);
    e.cl = Math.max(e.cl, 5);
    e.ccw = Math.max(e.ccw, 5);
    e.raw = Math.max(e.raw, 0.5);
    e.vu = clamp(e.vu, 500, e.tbv - 400);
    return e;
  };

  Sim.prototype.set = function (key, value) { this.p[key] = value; return this; };
  Sim.prototype.setMod = function (name, mod) {
    if (mod) this.mods[name] = mod; else delete this.mods[name];
    return this;
  };

  // ---------------------------------------------------------------- 換気

  // 呼吸器系のコンプライアンス（mL/cmH2O）：肺と胸壁の直列
  Sim.prototype._crs = function (e) { return e.cl * e.ccw / (e.cl + e.ccw); };
  // いま効いている PEEP（回路を外していれば 0）
  Sim.prototype._peep = function (e) { return e.disconnect ? 0 : e.peepCm; };
  // PEEP での平衡気量（mL）
  Sim.prototype._vpeep = function (e) { return this._peep(e) * this._crs(e); };

  // 肺の気量の変化率（mL/秒）。吸気は送気、呼気は受動。
  Sim.prototype._gasFlow = function (e, VL, tResp) {
    var crs = this._crs(e), Vpeep = this._peep(e) * crs;
    var tau = e.raw * crs / 1000;                 // 時定数（秒）＝ 気道抵抗 × コンプライアンス
    if (tau < 0.02) tau = 0.02;
    var passive = -(VL - Vpeep) / tau;            // 受動的な呼出
    if (e.disconnect || e.vent === 'none') return passive;
    var Tr = 60 / e.rr, Ti = Tr * e.tiFrac;
    if (tResp < Ti) {
      // 陽圧換気（量規定）は一定流量。自発呼吸は滑らかに（正弦の半周期）。
      if (e.vent === 'ppv') return e.vt / Ti;
      return (Math.PI * e.vt / (2 * Ti)) * Math.sin(Math.PI * tResp / Ti);
    }
    return passive;
  };

  // 胸腔内圧（mmHg）。
  // 陽圧換気・無呼吸：肺が膨らむと胸壁が押し広げられる分だけ上がる → VL/ccw
  // 自発呼吸：気道に PEEP がかかり、肺が自分の弾性で引く → peep − VL/cl
  // どちらも気量が PEEP の平衡値にあるとき、PEEP の伝わる割合は cl/(cl+ccw)。
  Sim.prototype._pit = function (e, VL) {
    if (e.vent === 'spont') return e.pitBase + (this._peep(e) - VL / e.cl) / CMH2O_PER_MMHG;
    return e.pitBase + (VL / e.ccw) / CMH2O_PER_MMHG;
  };

  // ---------------------------------------------------------------- 心腔の活性化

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

  // ---------------------------------------------------------------- 心室中隔

  /* 心室中隔を介した直接の相互作用（3 つのエラスタンスの考え方）
   *
   * 中隔の変位を「容量」で表した量 Vs（mL。正なら右室側へ張り出している）を、
   * 状態としてではなく、その都度解く量として扱う。
   *   左室自由壁が囲む容量 ＝ VLV − Vs、 右室自由壁が囲む容量 ＝ VRV ＋ Vs
   *   中隔は時変のばね：左室の経壁圧 − 右室の経壁圧 ＝ Es(t)·Vs
   *   Es(t) ＝ esDia ＋ (esSys − esDia)·収縮の活性
   * 解くべき式（単位はすべて mmHg）：
   *   g(Vs) ＝ fL(VLV − Vs) − fR(VRV ＋ Vs) − Es·Vs ＝ 0
   * fL・fR は心室の経壁圧（能動＋受動）。g は Vs について単調減少なので解は 1 つ。
   * 前の時刻の解から Newton 法で進め、区間から外れたら二分法に切り替える。
   * 心膜の圧は心臓全体の容量で決まるので Vs では変わらない（両室で打ち消すため）。
   *
   * 根拠：Maughan 1987（イヌの摘出心、収縮末期）は、左室自由壁 6.8・中隔 47.2／44.6・
   * 右室自由壁 2.9 mmHg/mL と測り、相手の心室の圧が自分に及ぶ割合（利得）を
   * 右室→左室 0.146・0.126、左室→右室 0.08・0.065 とした。上の式では利得は
   * 「自由壁 ÷（自由壁 ＋ 中隔）」になり、実測とほぼ合う。
   * 既定値は「中隔 ÷ 左室自由壁の比をイヌの値（約 6.8 倍）から借りた」モデルの仮定。
   * 拡張期の中隔の硬さ esDia は実測値を確認できていない（モデルの仮定）。
   */

  var SEPT_LIM = 300;      // Vs の探索範囲（mL）。これを超える変位は起こらない。

  /* 中隔のばねを介した合成で、心室全体として外から見えるエラスタンス（mmHg/mL）。
   *   実効 ＝ 自由壁 ×（相手の自由壁 ＋ 中隔）÷（自由壁 ＋ 相手の自由壁 ＋ 中隔）
   * 中隔を切っている（septOn 0）ときは自由壁の値そのもの。 */
  function septEff(e, own, other, es) {
    if (!e.septOn) return own;
    var d = own + other + es;
    return d > 1e-9 ? own * (other + es) / d : own;
  }

  // 心室の経壁圧（mmHg）。act 収縮の活性、ees 収縮末期エラスタンス、
  // v0 無負荷容量、a・b 拡張期の圧容量関係 P ＝ a(exp(b(V−v0))−1)
  function ventP(v, act, ees, v0, a, b) {
    var x = v - v0;
    return act * ees * x + (1 - act) * a * (expc(b * x) - 1);
  }
  // 同じ式の容量についての微分 dP/dV（mmHg/mL）。解析的に書く。
  // exp の引数を上限で止めている範囲では、受動成分の傾きは 0 として扱う。
  function ventE(v, act, ees, v0, a, b) {
    var x = v - v0, bx = b * x;
    var ex = bx < EXPMAX ? Math.exp(bx) : 0;
    return act * ees + (1 - act) * a * b * ex;
  }

  /* 中隔の変位 Vs（mL）を解く。guess は前の時刻の値（ここから Newton 法で始める）。
   * 解けたら this._septPL・this._septPR に、そのときの左室・右室の経壁圧（mmHg）を入れる
   * （微分の計算で同じ式をもう一度評価しなくて済むように）。
   * this._septIter に反復回数、this._septBisect に二分法に落ちた回数を足す（速さの検査用）。
   *
   * g(Vs) ＝ fL(VLV − Vs) − fR(VRV ＋ Vs) − Es·Vs、
   * dg/dVs ＝ −( EL(VLV − Vs) ＋ ER(VRV ＋ Vs) ＋ Es ) ＜ 0（単調減少）。
   * 圧と傾きを 1 回の評価でまとめて出す（exp の呼び出しを半分にするため）。 */
  Sim.prototype._solveSept = function (e, vlv, vrv, act, guess) {
    var es = e.esDia + (e.esSys - e.esDia) * act;
    if (!(es > 1e-6)) es = 1e-6;                 // ばねが 0 だと解が定まらないため
    var bL = e.bLv * e.stiffLv, bR = e.bRv * e.stiffRv;
    var pas = 1 - act;                           // 受動成分の重み
    var aL = pas * e.aLv, aR = pas * e.aRv;
    var kL = act * e.eesLv, kR = act * e.eesRv;
    var lo = -SEPT_LIM, hi = SEPT_LIM;
    var vs = finite(guess) ? clamp(guess, lo, hi) : 0;
    var i, gv = 0, dgv = 0, next, pL = 0, pR = 0;
    var x, bx, ex, nIter = 0, done = false;
    for (i = 0; i < 12; i++) {
      // 左室自由壁（容量 VLV − Vs）
      x = vlv - vs - e.v0Lv; bx = bL * x;
      ex = bx < EXPMAX ? Math.exp(bx) : Math.exp(EXPMAX);
      pL = kL * x + aL * (ex - 1);
      dgv = kL + (bx < EXPMAX ? aL * bL * ex : 0);
      // 右室自由壁（容量 VRV ＋ Vs）
      x = vrv + vs - e.v0Rv; bx = bR * x;
      ex = bx < EXPMAX ? Math.exp(bx) : Math.exp(EXPMAX);
      pR = kR * x + aR * (ex - 1);
      dgv = -(dgv + kR + (bx < EXPMAX ? aR * bR * ex : 0) + es);
      gv = pL - pR - es * vs;
      nIter = i + 1;
      if (!finite(gv)) break;
      if (gv > 0) lo = vs; else hi = vs;          // 単調減少なので区間を詰められる
      // 残差が 1e-8 mmHg なら、Vs の誤差は 1e-9 mL 程度（dg は 2 mmHg/mL 以上）
      if (Math.abs(gv) < 1e-8) { done = true; break; }
      next = finite(dgv) && dgv < -1e-12 ? vs - gv / dgv : 0.5 * (lo + hi);
      if (!(next > lo && next < hi)) next = 0.5 * (lo + hi);   // 外れたら二分法の一歩
      if (Math.abs(next - vs) < 1e-12) { vs = next; done = true; break; }
      vs = next;
    }
    this._septIter += nIter;
    if (done) { this._septPL = pL; this._septPR = pR; return vs; }
    // 収束しなかったときは二分法で確実に詰める（区間の符号は上で確かめてある）
    this._septBisect++;
    var bLv = bL, bRv = bR;
    var f = function (v) {
      return ventP(vlv - v, act, e.eesLv, e.v0Lv, e.aLv, bLv) -
        ventP(vrv + v, act, e.eesRv, e.v0Rv, e.aRv, bRv) - es * v;
    };
    for (i = 0; i < 60; i++) {
      vs = 0.5 * (lo + hi);
      gv = f(vs);
      if (!finite(gv)) break;
      if (gv > 0) lo = vs; else hi = vs;
    }
    vs = 0.5 * (lo + hi);
    this._septPL = ventP(vlv - vs, act, e.eesLv, e.v0Lv, e.aLv, bLv);
    this._septPR = ventP(vrv + vs, act, e.eesRv, e.v0Rv, e.aRv, bRv);
    return vs;
  };

  // ---------------------------------------------------------------- 微分

  // 容量 V・肺気量 VL・拍内時刻 tc・呼吸内時刻 tResp から、圧と流量、容量の変化率を求める。
  Sim.prototype._deriv = function (V, VL, tc, tResp, out) {
    var e = this.e, T = this.T, P = this.P, Q = this.Q;
    var k = Math.sqrt(T / 0.857);
    // 収縮は心拍数が上がっても短くなりにくく、弛緩にかかる時間はほぼ一定。
    // 頻脈では弛緩が次の拍に食い込み（不完全弛緩）、充満が妨げられる。
    var Tes = 0.16 + 0.14 * T, Trel = TREL * e.relax, tav = 0.14 * k, Ta = 0.17 * k;
    var ev = Math.max(actV(tc - tav, Tes, Trel), actV(tc + T - tav, Tes, Trel));
    var ea = e.atrial ? actA(tc, Ta) : 0;

    var pit = this._pit(e, VL);
    var vh = V[LV] + V[LA] + V[RV] + V[RA] + e.effusion;
    var pperi = expc((vh - e.periV0) / e.periPhi) - Math.exp(-e.periV0 / e.periPhi);
    if (!(pperi > 0)) pperi = 0;
    var ext = pit + pperi;                       // 心腔の外からかかる圧

    function chamber(v, act, ees, v0, a, b) {
      var x = v - v0;
      return act * ees * x + (1 - act) * a * (expc(b * x) - 1) + ext;
    }
    // 心室中隔の変位（mL）。正なら右室側へ張り出す。
    // 中隔を切っている（septOn 0）ときは 0 として、自由壁の容量＝心室の容量になる。
    var vs = 0;
    if (e.septOn) {
      vs = this._solveSept(e, V[LV], V[RV], ev, this.vsept);
      if (!finite(vs)) { vs = 0; this._septPL = null; }
    }
    this.vsept = vs;
    if (e.septOn && this._septPL !== null) {
      // 連立を解いたときに求めた経壁圧をそのまま使う
      P[LV] = this._septPL + ext;
      P[RV] = this._septPR + ext;
    } else {
      P[LV] = ventP(V[LV] - vs, ev, e.eesLv, e.v0Lv, e.aLv, e.bLv * e.stiffLv) + ext;
      P[RV] = ventP(V[RV] + vs, ev, e.eesRv, e.v0Rv, e.aRv, e.bRv * e.stiffRv) + ext;
    }
    P[LA] = chamber(V[LA], ea, e.eesLa, e.v0La, e.aLa, e.bLa);
    P[RA] = chamber(V[RA], ea, e.eesRa, e.v0Ra, e.aRa, e.bRa);
    P[AS] = V[AS] / e.cas;
    P[VS] = V[VS] / e.cvs;
    P[AP] = V[AP] / e.cap + pit;                 // 肺の血管は胸腔の中にある
    P[VP] = V[VP] / e.cvp + pit;

    // 肺血管抵抗は肺気量（経肺圧 PL ＝ VL/cl）で決まる
    var PL = VL / e.cl;
    var rapEff = e.rap * (1 + e.pvrLungK * PL);
    if (rapEff < 1e-4) rapEff = 1e-4;

    var qav = valveFlow(P[LV] - P[AS], e.rcs, e.as * e.as * 0.65e-3, 2.0 * e.ar);
    var qmv = valveFlow(P[LA] - P[LV], e.rMv, e.ms * e.ms * 8e-4, 2.0 * e.mr);
    // 三尖弁逆流の逆流コンダクタンスは、僧帽弁より大きめに取る。
    // 右室の収縮期圧は左室よりずっと低いので、同じ値では逆流量が小さくなりすぎるため。
    var qtv = valveFlow(P[RA] - P[RV], e.rTv, 0, 8.0 * e.tr);
    var qpv = valveFlow(P[RV] - P[AP], e.rcp, 0, 0);
    Q.av = thr(qav, V[LV], V[AS]);
    Q.mv = thr(qmv, V[LA], V[LV]);
    Q.tv = thr(qtv, V[RA], V[RV]);
    Q.pv = thr(qpv, V[RV], V[AP]);
    Q.sys = thr((P[AS] - P[VS]) / e.ras, V[AS], V[VS]);
    // 右房圧が大気圧より低いと大静脈がつぶれて還流が頭打ちになる
    Q.vr = thr((P[VS] - Math.max(P[RA], 0)) / e.rvs, V[VS], V[RA]);
    Q.pul = thr((P[AP] - P[VP]) / rapEff, V[AP], V[VP]);
    Q.pvla = thr((P[VP] - P[LA]) / e.rvp, V[VP], V[LA]);
    Q.ecmo = e.ecmo > 0 ? e.ecmo * 1000 / 60 * clamp((V[VS] - 100) / 200, 0, 1) : 0;
    Q.lvad = e.lvad > 0 ? e.lvad * 1000 / 60 * clamp((V[LV] - e.v0Lv - 5) / 20, 0, 1) : 0;
    Q.gas = this._gasFlow(e, VL, tResp);

    out[LV] = Q.mv - Q.av - Q.lvad;
    out[LA] = Q.pvla - Q.mv;
    out[RV] = Q.tv - Q.pv;
    out[RA] = Q.vr - Q.tv;
    out[AS] = Q.av - Q.sys + Q.ecmo + Q.lvad;
    out[VS] = Q.sys - Q.vr - Q.ecmo;
    out[AP] = Q.pv - Q.pul;
    out[VP] = Q.pul - Q.pvla;

    this.pit = pit; this.pperi = pperi; this.ev = ev; this.ea = ea; this.rapEff = rapEff;
    // 表示用の気道内圧（cmH2O）。肺胞の圧 ＋ 気道抵抗による圧の差。
    this.palv = VL / this._crs(e);
    var paw = this.palv + e.raw * Q.gas / 1000;
    var peep = this._peep(e);
    this.paw = (Q.gas < 0 && paw < peep) ? peep : paw;
    return Q.gas;
  };

  // ---------------------------------------------------------------- 拍ごとの集計

  Sim.prototype._startBeat = function () {
    var b = {
      t0: this.t, n: 0, k: 0,
      lvMax: -1e9, lvMin: 1e9, rvMax: -1e9, rvMin: 1e9,
      pasMax: -1e9, pasMin: 1e9, papMax: -1e9, papMin: 1e9,
      sV: new Float64Array(NS), sP: new Float64Array(NS),
      sRaPos: 0, sPit: 0, sPperi: 0, sRapEff: 0, sVL: 0, sVs: 0,
      vsMin: 1e9, vsMax: -1e9, vsEd: 0,
      qInt: { av: 0, mv: 0, tv: 0, pv: 0, sys: 0, vr: 0, pul: 0, pvla: 0, ecmo: 0, lvad: 0 },
      fwdAo: 0, regAo: 0, fwdMv: 0, regMv: 0, fwdTv: 0, regTv: 0, fwdPv: 0,
      esRatio: -1, esp: 0, esv: 0, edp: 0, edv: 0, rvEsRatio: -1, rvEsp: 0, rvEdp: 0,
      swLv: 0, swRv: 0, edSet: false,
      valveT: { avOpen: -1, avClose: -1, mvOpen: -1, mvClose: -1, pvOpen: -1, pvClose: -1, tvOpen: -1, tvClose: -1 },
      raDev: [],
      wave: this.trace ? {
        t: [], pLv: [], pAo: [], pLa: [], vLv: [], qAv: [], qMv: [],
        pRv: [], pPa: [], pRa: [], vRv: [], qPv: [], qTv: [], paw: [], pit: [], vsept: []
      } : null
    };
    this.beat = b;
  };

  Sim.prototype._endBeat = function () {
    var b = this.beat, e = this.e, n = b.n || 1, T = this.t - b.t0;
    if (T <= 0) T = this.T;
    var i, m = {
      t: this.t, T: T, hr: 60 / T,
      edv: b.lvMax, esv: b.lvMin, svTotal: b.lvMax - b.lvMin,
      svFwd: b.fwdAo + b.regAo,                       // 大動脈弁を正味で通った量（逆流を差し引く）
      regAo: -b.regAo, regMv: -b.regMv, regTv: -b.regTv,
      rvEdv: b.rvMax, rvEsv: b.rvMin, rvSv: b.rvMax - b.rvMin,
      sbp: b.pasMax, dbp: b.pasMin, map: b.sP[AS] / n,
      pasys: b.papMax, padia: b.papMin, pam: b.sP[AP] / n,
      cvp: b.sP[RA] / n, raPos: b.sRaPos / n, pla: b.sP[LA] / n, pvs: b.sP[VS] / n,
      pap: b.sP[AP] / n, pvp: b.sP[VP] / n,
      edp: b.edp, esp: b.esp, rvEsp: b.rvEsp, rvEdp: b.rvEdp,
      pit: b.sPit / n, pperi: b.sPperi / n, rapEff: b.sRapEff / n, vl: b.sVL / n,
      // 心室中隔の変位（mL。正なら右室側へ張り出す）
      vsept: { min: b.vsMin, max: b.vsMax, ed: b.vsEd, mean: b.sVs / n },
      swLv: b.swLv, swRv: b.swRv,
      valveT: b.valveT,
      vMean: [], qMean: {}
    };
    for (i = 0; i < NS; i++) m.vMean.push(b.sV[i] / n);
    for (var key in b.qInt) m.qMean[key] = b.qInt[key] / T;      // 拍平均の流量（mL/秒）
    m.ecmo = m.qMean.ecmo * 60 / 1000; m.lvad = m.qMean.lvad * 60 / 1000;
    m.ef = m.edv > 0 ? m.svTotal / m.edv : 0;
    m.rvEf = m.rvEdv > 0 ? m.rvSv / m.rvEdv : 0;
    m.coNative = m.svFwd / T * 60 / 1000;             // 自己心拍出量（L/分）
    m.flow = m.qMean.sys * 60 / 1000;                 // 体循環を流れた量（L/分）
    m.co = m.qMean.pul * 60 / 1000;                   // 心臓と肺を通る流量（L/分）
    m.pp = m.sbp - m.dbp;
    m.svr = m.flow > 0.05 ? (m.map - m.cvp) / m.flow * 80 : 0;      // dyn·秒/cm^5
    var qp = m.qMean.pul * 60 / 1000;
    m.pvr = qp > 0.05 ? (m.pam - m.pla) / qp * 80 : 0;
    m.cpp = m.dbp - m.edp;                            // 冠灌流圧の目安
    m.ea = m.svTotal > 1 ? m.esp / m.svTotal : 0;     // 実効動脈エラスタンス
    // 収縮末期エラスタンス。eesLv・eesRv は「自由壁」の値なので、
    // 心室全体として外から見える実効の値は中隔のばねを介した合成になる：
    //   実効 ＝ 自由壁 ×（相手の自由壁 ＋ 中隔）÷（自由壁 ＋ 相手の自由壁 ＋ 中隔）
    // 画面やループの図が使う m.ees はこの実効の値（中隔を切れば自由壁の値そのもの）。
    m.eesFw = e.eesLv; m.eesRvFw = e.eesRv;
    m.ees = septEff(e, e.eesLv, e.eesRv, e.esSys);
    m.eesRvEff = septEff(e, e.eesRv, e.eesLv, e.esSys);
    m.coupling = m.ees > 0 ? m.ea / m.ees : 0;
    // 収縮末期の位置エネルギー（ループの左側の三角）と圧容量面積
    var x = Math.max(m.esv - e.v0Lv, 0), bb = e.bLv * e.stiffLv;
    var pe = (m.esp - m.pit - m.pperi) * x / 2 - e.aLv * ((expc(bb * x) - 1) / bb - x);
    m.pe = Math.max(pe, 0);
    m.pva = m.swLv + m.pe;
    m.pmsfSys = (m.vMean[AS] + m.vMean[VS]) / (e.cas + e.cvs);   // 体循環の平均充満圧
    m.rvr = e.rvs + e.ras * e.cas / (e.cas + e.cvs);             // 静脈還流に対する抵抗
    m.raDev = b.raDev;
    m.wave = b.wave;
    m.ppv = this.ppv; m.svv = this.svv;
    // 古い名前（第 1 版との互換）
    m.lvV = b.wave ? b.wave.vLv : null;
    m.lvP = b.wave ? b.wave.pLv : null;
    m.rvV = b.wave ? b.wave.vRv : null;
    m.rvP = b.wave ? b.wave.pRv : null;
    this.lastBeat = m;
    this.beatCount++;

    // 呼吸 1 周期ぶんの脈圧・1 回拍出量の変動
    var c = this._cyc;
    if (m.pp > c.ppMax) c.ppMax = m.pp;
    if (m.pp < c.ppMin) c.ppMin = m.pp;
    if (m.svTotal > c.svMax) c.svMax = m.svTotal;
    if (m.svTotal < c.svMin) c.svMin = m.svTotal;
    c.beats++;
    c.sSv += m.svTotal; c.sHr += m.hr; c.sSbp += m.sbp; c.sDbp += m.dbp;
    c.sEdv += m.edv; c.sEsv += m.esv; c.sEf += m.ef; c.sEdp += m.edp;
    return m;
  };

  // ---------------------------------------------------------------- 周期平均

  Sim.prototype._startCycle = function () {
    this._cyc = {
      t0: this.t, n: 0,
      sV: new Float64Array(NS), sP: new Float64Array(NS),
      sRaPos: 0, sPit: 0, sRapEff: 0, sVL: 0, sPperi: 0, sVs: 0,
      qInt: { av: 0, mv: 0, tv: 0, pv: 0, sys: 0, vr: 0, pul: 0, pvla: 0, ecmo: 0, lvad: 0 },
      ppMax: -1e9, ppMin: 1e9, svMax: -1e9, svMin: 1e9, beats: 0, resp: 0,
      sSv: 0, sHr: 0, sSbp: 0, sDbp: 0, sEdv: 0, sEsv: 0, sEf: 0, sEdp: 0
    };
    // 窓に入れる拍数を決める。
    // 呼吸 1 周期（拍が少なすぎるときはその整数倍）にいちばん近い拍数にすることで、
    // 拍の切れ目でそろえながら、呼吸の位相のずれも小さく抑える。
    var e = this.e, Tr = 60 / e.rr, T = this.T || 0.857;
    if (e.vent === 'none' || e.disconnect) {
      // 無呼吸では 1 拍を 1 周期とみなす。
      // ただし心房細動は拍ごとに間隔が変わり、1 拍では定常状態を代表できないので、
      // 何拍かまとめて平均する（平衡点の表示が拍ごとに飛ばないようにするため）。
      this._cycNb = e.rhythm === 'af' ? AF_CYCLE_BEATS : 1;
    } else {
      var k = Math.max(1, Math.ceil(CYCLE_MIN_BEATS * T / Tr));
      this._cycNb = Math.max(2, Math.round(k * Tr / T));
      if (e.rhythm === 'af') this._cycNb = Math.max(this._cycNb, AF_CYCLE_BEATS);
    }
  };

  // 周期（換気中は呼吸 1 周期、無呼吸では 1 拍）の平均をまとめる
  Sim.prototype._endCycle = function () {
    var c = this._cyc, e = this.e, n = c.n || 1, dur = this.t - c.t0, i;
    if (dur <= 0) dur = 1e-6;
    var nb = c.beats || 1;
    var cy = {
      t: this.t, dur: dur, beats: c.beats,
      rap: c.sP[RA] / n, raPos: c.sRaPos / n, lap: c.sP[LA] / n,
      pas: c.sP[AS] / n, pap: c.sP[AP] / n, pvp: c.sP[VP] / n, pvs: c.sP[VS] / n,
      pit: c.sPit / n, pperi: c.sPperi / n, rapEff: c.sRapEff / n, vl: c.sVL / n,
      vsept: c.sVs / n,
      vMean: [], qMean: {},
      hr: c.sHr / nb, sv: c.sSv / nb, sbp: c.sSbp / nb, dbp: c.sDbp / nb,
      edv: c.sEdv / nb, esv: c.sEsv / nb, ef: c.sEf / nb, edp: c.sEdp / nb
    };
    cy.map = cy.pas;
    for (i = 0; i < NS; i++) cy.vMean.push(c.sV[i] / n);
    for (var key in c.qInt) cy.qMean[key] = c.qInt[key] / dur;
    cy.co = cy.qMean.pul * 60 / 1000;          // 心臓と肺を通る流量（L/分）
    cy.flow = cy.qMean.sys * 60 / 1000;        // 全身へ流れた量（補助循環を含む、L/分）
    cy.ecmo = cy.qMean.ecmo * 60 / 1000;
    cy.lvad = cy.qMean.lvad * 60 / 1000;
    cy.vHeart = cy.vMean[LV] + cy.vMean[LA] + cy.vMean[RV] + cy.vMean[RA];
    cy.vVasc = cy.vMean[AS] + cy.vMean[VS] + cy.vMean[AP] + cy.vMean[VP];
    // 実効の肺血管抵抗（周期平均の圧差を周期平均の流量で割ったもの）
    cy.rapMean = cy.qMean.pul > 1e-6 ? (cy.pap - cy.pvp) / cy.qMean.pul : cy.rapEff;
    // 脈圧変動・1 回拍出量変動（%）。
    // 心拍と呼吸の周期は割り切れないので、1 周期だけで出すと拍の当たり方で値が揺れる。
    // 実際のモニターと同じように、直近いくつかの呼吸周期の平均を表示値にする。
    if (c.beats >= 2 && e.vent !== 'none' && !e.disconnect) {
      var pm = (c.ppMax + c.ppMin) / 2, sm = (c.svMax + c.svMin) / 2;
      this.ppvRaw = pm > 1e-6 ? (c.ppMax - c.ppMin) / pm * 100 : 0;
      this.svvRaw = sm > 1e-6 ? (c.svMax - c.svMin) / sm * 100 : 0;
      this._ppvHist.push(this.ppvRaw); this._svvHist.push(this.svvRaw);
      while (this._ppvHist.length > PPV_WIN) this._ppvHist.shift();
      while (this._svvHist.length > PPV_WIN) this._svvHist.shift();
      this.ppv = mean(this._ppvHist); this.svv = mean(this._svvHist);
    } else if (e.vent === 'none' || e.disconnect) {
      this.ppv = 0; this.svv = 0; this.ppvRaw = 0; this.svvRaw = 0;
      this._ppvHist.length = 0; this._svvHist.length = 0;
    }
    cy.ppv = this.ppv; cy.svv = this.svv; cy.ppvRaw = this.ppvRaw; cy.svvRaw = this.svvRaw;
    cy.raDev = this.lastBeat ? this.lastBeat.raDev : [];
    this.cycle = cy;
    this.cycleCount++;
    this._startCycle();
    return cy;
  };

  // ---------------------------------------------------------------- 1 ステップ

  var k1 = new Float64Array(NS), k2 = new Float64Array(NS), Vm = new Float64Array(NS);

  // 指示された負荷血液量に合わせる（増えた分は体静脈へ、減る分は各部屋から比例して引く）
  Sim.prototype._applyVolume = function (target) {
    var V = this.V, i, cur = 0;
    for (i = 0; i < NS; i++) cur += V[i];
    var delta = target - cur;
    if (Math.abs(delta) < 1e-12) { this.sbvApplied = target; return; }
    // 指示されていない分（＝計算の誤差や絞りで動いた分）を記録しておく
    this.volLeak += delta - (target - this.sbvApplied);
    if (delta > 0) {
      V[VS] += delta;                       // 増えた分は体静脈へ入れる
    } else {
      // 減る分はまず体静脈から引き、足りなければ各部屋から容量に比例して引く
      var need = -delta;
      var fromVs = Math.min(need, V[VS] > 0 ? V[VS] : 0);
      V[VS] -= fromVs;
      need -= fromVs;
      if (need > 1e-12) {
        var cap = 0;
        for (i = 0; i < NS; i++) cap += V[i] > 0 ? V[i] : 0;
        if (cap > 0) {
          var f = Math.min(1, need / cap);
          for (i = 0; i < NS; i++) if (V[i] > 0) V[i] -= f * V[i];
        }
      }
    }
    this.sbvApplied = target;
  };

  Sim.prototype._snapSafe = function () {
    var i, ok = isFinite(this.VL) && isFinite(this.s) && isFinite(this.mapEma);
    for (i = 0; i < NS && ok; i++) if (!isFinite(this.V[i]) || this.V[i] < -1e-9) ok = false;
    if (!ok) return false;
    if (!this._safe) this._safe = { V: new Float64Array(NS) };
    this._safe.V.set(this.V);
    this._safe.VL = this.VL; this._safe.s = this.s; this._safe.mapEma = this.mapEma;
    this._safe.tc = this.tc; this._safe.tResp = this.tResp; this._safe.T = this.T;
    this._safe.sbvApplied = this.sbvApplied;
    return true;
  };

  Sim.prototype._restoreSafe = function (why) {
    this.fault = why; this.faultCount++;
    if (this._safe) {
      this.V.set(this._safe.V);
      this.VL = this._safe.VL; this.s = this._safe.s; this.mapEma = this._safe.mapEma;
      this.tc = this._safe.tc; this.tResp = this._safe.tResp; this.T = this._safe.T;
      this.sbvApplied = this._safe.sbvApplied;
    } else {
      this.reset();
    }
    this._startBeat(); this._startCycle();
  };

  // 1 ステップ進める（中点法）
  Sim.prototype.step = function (dt) {
    var V = this.V, i, e = this.e;

    this._applyVolume(e.tbv - e.vu);

    var gas1 = this._deriv(V, this.VL, this.tc, this.tResp, k1);
    for (i = 0; i < NS; i++) Vm[i] = V[i] + 0.5 * dt * k1[i];
    var VLm = this.VL + 0.5 * dt * gas1;
    this._deriv(Vm, VLm, this.tc + 0.5 * dt, this.tResp + 0.5 * dt, k2);
    var gas2 = this.Q.gas;
    var dLv = dt * k2[LV], dRv = dt * k2[RV];
    for (i = 0; i < NS; i++) V[i] += dt * k2[i];
    this.VL += dt * gas2;
    if (this.VL < 0) this.VL = 0;                    // 気量は機能的残気量より下げない

    // ---- 拍の集計（中点での圧と流量を使う）
    var b = this.beat, c = this._cyc, P = this.P, Q = this.Q, key;
    b.n++; c.n++;
    for (i = 0; i < NS; i++) { b.sV[i] += V[i]; b.sP[i] += P[i]; c.sV[i] += V[i]; c.sP[i] += P[i]; }
    var raPos = P[RA] > 0 ? P[RA] : 0;
    b.sRaPos += raPos; c.sRaPos += raPos;
    b.sPit += this.pit; c.sPit += this.pit;
    b.sPperi += this.pperi; c.sPperi += this.pperi;
    b.sRapEff += this.rapEff; c.sRapEff += this.rapEff;
    b.sVL += this.VL; c.sVL += this.VL;
    b.sVs += this.vsept; c.sVs += this.vsept;
    if (this.vsept > b.vsMax) b.vsMax = this.vsept;
    if (this.vsept < b.vsMin) b.vsMin = this.vsept;
    for (key in b.qInt) { var q = Q[key] * dt; b.qInt[key] += q; c.qInt[key] += q; }
    if (P[AS] > b.pasMax) b.pasMax = P[AS];
    if (P[AS] < b.pasMin) b.pasMin = P[AS];
    if (P[AP] > b.papMax) b.papMax = P[AP];
    if (P[AP] < b.papMin) b.papMin = P[AP];
    if (V[LV] > b.lvMax) b.lvMax = V[LV];
    if (V[LV] < b.lvMin) b.lvMin = V[LV];
    if (V[RV] > b.rvMax) b.rvMax = V[RV];
    if (V[RV] < b.rvMin) b.rvMin = V[RV];
    if (Q.av > 0) b.fwdAo += Q.av * dt; else b.regAo += Q.av * dt;
    if (Q.mv > 0) b.fwdMv += Q.mv * dt; else b.regMv += Q.mv * dt;
    if (Q.tv > 0) b.fwdTv += Q.tv * dt; else b.regTv += Q.tv * dt;
    b.fwdPv += Q.pv * dt;
    b.swLv -= (P[LV] - this.pit - this.pperi) * dLv;          // ∮ P dV（経壁圧で数える）
    b.swRv -= (P[RV] - this.pit - this.pperi) * dRv;
    // 弁の開閉の時刻（流量の符号が変わった瞬間）
    this._valveTime(b.valveT, 'av', Q.av);
    this._valveTime(b.valveT, 'mv', Q.mv);
    this._valveTime(b.valveT, 'pv', Q.pv);
    this._valveTime(b.valveT, 'tv', Q.tv);
    // 収縮末期（経壁圧／容量の比が最大になる点）
    var ptm = P[LV] - this.pit - this.pperi, x = V[LV] - e.v0Lv;
    if (x > 1 && this.ev > 0.3) {
      var ratio = ptm / x;
      if (ratio > b.esRatio) { b.esRatio = ratio; b.esp = P[LV]; b.esv = V[LV]; }
    }
    var xr = V[RV] - e.v0Rv;
    if (xr > 1 && this.ev > 0.3) {
      var rr2 = (P[RV] - this.pit - this.pperi) / xr;
      if (rr2 > b.rvEsRatio) { b.rvEsRatio = rr2; b.rvEsp = P[RV]; }
    }
    // 時系列は 4 ステップに 1 回だけ記録する（刻み 1 ミリ秒なら 4 ミリ秒ごと）
    if ((b.k++ & 3) === 0) {
      b.raDev.push(P[RA]);
      if (b.wave) {
        var w = b.wave;
        w.t.push(this.t - b.t0);
        w.pLv.push(P[LV]); w.pAo.push(P[AS]); w.pLa.push(P[LA]); w.vLv.push(V[LV]);
        w.qAv.push(Q.av); w.qMv.push(Q.mv);
        w.pRv.push(P[RV]); w.pPa.push(P[AP]); w.pRa.push(P[RA]); w.vRv.push(V[RV]);
        w.qPv.push(Q.pv); w.qTv.push(Q.tv);
        w.paw.push(this.paw); w.pit.push(this.pit); w.vsept.push(this.vsept);
      }
    }
    // 換気の表示用
    var rm = this._respMark;
    if (this.paw > rm.pawMax) rm.pawMax = this.paw;

    // ---- 反射
    this.mapEma += (P[AS] - this.mapEma) * dt / 1.5;
    if (this.p.reflex) {
      var target = clamp((this.p.mapSet - this.mapEma) / 20, -0.6, 1);
      this.s += (target - this.s) * dt / 3;
    } else if (this.s !== 0) {
      this.s += (0 - this.s) * dt / 3;
      if (Math.abs(this.s) < 1e-4) this.s = 0;
    }

    this.t += dt; this.tc += dt; this.tResp += dt;

    // 心室が収縮を始める直前の圧と容量を「拡張末期」とする
    var tav = 0.14 * Math.sqrt(this.T / 0.857);
    if (!b.edSet && this.tc >= tav) {
      b.edSet = true; b.edp = P[LV]; b.edv = V[LV]; b.rvEdp = P[RV]; b.vsEd = this.vsept;
    }

    // ---- 呼吸周期の区切り（拍の区切りより先に見る）
    var Tr = 60 / this.e.rr, Ti = Tr * this.e.tiFrac;
    if (!rm.plateauSet && this.tResp >= Ti) { rm.plateauSet = true; rm.plateau = this.palv; }
    if (this.tResp >= Tr) {
      this.tResp -= Tr;
      var peep = this._peep(this.e);
      this.vent = {
        peak: rm.pawMax, plateau: rm.plateau, peepSet: peep,
        peepTotal: this.palv, peepI: Math.max(0, this.palv - peep),
        driving: rm.plateau - this.palv, vt: this.e.vt, rr: this.e.rr,
        crs: this._crs(this.e), pl: this.VL / this.e.cl
      };
      rm.pawMax = -1e9; rm.plateauSet = false;
      this._cyc.resp++;
    }

    // ---- 拍の区切り
    var beatEnd = this.tc >= this.T;
    if (beatEnd) {
      this._endBeat();
      this.tc -= this.T;
      this.e = this.effective();
      this.T = this._nextPeriod();
      this._startBeat();
      if (!this._checkFinite()) return;
      this._snapSafe();
    } else {
      // 拍の途中でも、心拍数以外の変更はすぐ効かせる
      var hrKeep = this.e.hr;
      this.e = this.effective();
      this.e.hr = hrKeep;
    }

    // ---- 周期平均の区切り
    // 圧も容量も拍の中で大きく動くので、平均の窓は必ず「拍の切れ目から拍の切れ目まで」にする。
    // 換気があるときは、呼吸 1 周期（拍が足りなければその整数倍）にいちばん近い拍数で閉じる。
    // 無呼吸では 1 拍を 1 周期とみなす。
    // 最初の 1 拍だけは、周期の長さを待たずに周期平均を作っておく
    // （画面が sim.cycle を読むときに中身が無い状態を作らないため）。
    if (beatEnd && (this._cyc.beats >= this._cycNb || !this.cycle)) this._endCycle();
  };

  Sim.prototype._valveTime = function (vt, name, q) {
    var openKey = name + 'Open', closeKey = name + 'Close';
    var prev = this['_q' + name];
    if (prev !== undefined) {
      if (prev <= 0 && q > 0 && vt[openKey] < 0) vt[openKey] = this.tc;
      if (prev > 0 && q <= 0 && vt[closeKey] < 0) vt[closeKey] = this.tc;
    }
    this['_q' + name] = q;
  };

  // 次の拍の長さ（心房細動では平均の ±afVar の範囲でばらつく）
  Sim.prototype._nextPeriod = function () {
    var base = 60 / this.e.hr;
    if (this.e.rhythm !== 'af') return base;
    var u = this.rng();
    return base * (1 + this.e.afVar * (2 * u - 1));
  };

  Sim.prototype._checkFinite = function () {
    var i, bad = false;
    if (!finite(this.VL) || !finite(this.s) || !finite(this.mapEma)) bad = true;
    for (i = 0; i < NS && !bad; i++) if (!finite(this.V[i]) || this.V[i] < -1e-6) bad = true;
    if (bad) { this._restoreSafe('状態に非数または負の容量が出たため、直前の健全な状態に戻しました'); return false; }
    return true;
  };

  // ---------------------------------------------------------------- 進める

  Sim.prototype.advance = function (seconds, dt, onStep) {
    dt = dt || 0.001;
    var n = Math.round(seconds / dt);
    for (var i = 0; i < n; i++) { this.step(dt); if (onStep) onStep(this, i); }
    return this.lastBeat;
  };

  // 定常状態になるまで進める。
  // 換気中は呼吸 1 周期の平均の流量で、無呼吸では 1 拍ごとの流量で落ち着きを判定する。
  Sim.prototype.settle = function (maxBeats, dt, tol) {
    dt = dt || 0.001;
    maxBeats = maxBeats || 80;
    tol = tol || 0.002;
    var prev = -1, stable = 0, start = this.beatCount, guard = 0;
    var nc = this.cycleCount;
    var maxSteps = Math.ceil(maxBeats * 3.2 / dt);
    while (this.beatCount - start < maxBeats && guard++ < maxSteps) {
      this.step(dt);
      if (this.cycleCount !== nc) {
        nc = this.cycleCount;
        var co = this.cycle.co;
        if (prev >= 0 && Math.abs(co - prev) < tol * Math.max(co, 0.5)) stable++; else stable = 0;
        prev = co;
        if (stable >= 3) break;
      }
    }
    return this.lastBeat;
  };

  // ---------------------------------------------------------------- 補助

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
    for (var i = 0; i < 60; i++) { var mid = (lo + hi) / 2; if (vol(mid) > sbv) hi = mid; else lo = mid; }
    return (lo + hi) / 2;
  };

  // いまの状態をそのまま持つ複製（掃引や記録に使う）
  Sim.prototype.copy = function () {
    var c = new Sim(this.p);
    for (var name in this.mods) c.mods[name] = this.mods[name];
    c.trace = this.trace;
    c.V.set(this.V);
    c.VL = this.VL;
    c.t = 0; c.tc = this.tc; c.tResp = this.tResp; c.s = this.s; c.mapEma = this.mapEma;
    c.rngSeed = this.rngSeed; c.rng = makeRng(this.rngSeed);
    c.e = c.effective(); c.T = 60 / c.e.hr;
    c.sbvApplied = c.totalVolume();
    c._startBeat(); c._startCycle(); c._snapSafe();
    return c;
  };

  // Worker とのやり取り用（構造化複製できる素のオブジェクト）
  Sim.prototype.snapshot = function () {
    return {
      p: clone(this.p), mods: JSON.parse(JSON.stringify(this.mods)),
      V: Array.prototype.slice.call(this.V), VL: this.VL,
      tc: this.tc, tResp: this.tResp, s: this.s, mapEma: this.mapEma, seed: this.rngSeed
    };
  };

  Sim.fromSnapshot = function (snap) {
    if (!snap || typeof snap !== 'object' || !snap.p) throw new Error('snapshot の形が違います');
    if (!snap.V || snap.V.length !== NS) throw new Error('snapshot の容量の数が ' + NS + ' ではありません');
    for (var q = 0; q < NS; q++) if (!finite(snap.V[q])) throw new Error('snapshot の容量に数でない値があります');
    if (!finite(snap.VL)) throw new Error('snapshot の肺の気量が数ではありません');
    var s = new Sim(snap.p);
    var name;
    for (name in snap.mods || {}) s.mods[name] = snap.mods[name];
    for (var i = 0; i < NS; i++) s.V[i] = snap.V[i];
    s.VL = snap.VL;
    s.tc = snap.tc || 0; s.tResp = snap.tResp || 0; s.s = snap.s || 0;
    s.mapEma = snap.mapEma != null ? snap.mapEma : s.p.mapSet;
    s.rngSeed = (snap.seed || s.p.seed) >>> 0; s.rng = makeRng(s.rngSeed);
    s.e = s.effective(); s.T = 60 / s.e.hr;
    s.sbvApplied = s.totalVolume();
    s._startBeat(); s._startCycle(); s._snapSafe();
    return s;
  };

  return Sim;
});
