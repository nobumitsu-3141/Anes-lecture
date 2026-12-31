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
    /* 静脈側の較正（第 8 回）：平均体血管充満圧・静脈還流抵抗・血管コンプライアンスを
     * ヒトの実測に合わせ直した。前は Pmsf 7.0 mmHg（イヌの古典値）・静脈還流抵抗
     * 0.52 mmHg·分/L・血管コンプライアンス 1.82 mL/kg/mmHg で、圧較差（Pmsf − 右房圧）が
     * 2.8 mmHg しかなかった。圧較差が小さいと、右房圧が少し下がるだけで還流が大きく増えるので、
     * 心拍数だけを上げたときに心拍出量が増えすぎていた（限界の 14・15 番）。
     *   ヒトの実測：全身のコンプライアンス 0.97±0.49 mL/mmHg/kg、負荷血液量 1265±541 mL
     *   （Maas 2012 Anesth Analg 115:880、心臓手術後 15 人）。静脈還流抵抗 2.18±0.86 mmHg·分/L、
     *   Pmsf 18.8±4.5 mmHg（Maas 2009 Crit Care Med 37:912、12 人、吸気ホールド法）。
     *   循環停止時の実測は 10〜15 mmHg 台（Repessé 2015・Wijnberge 2020）。
     * 合わせたあと：Pmsf 14.7 mmHg・静脈還流抵抗 2.18・血管コンプライアンス 0.99 mL/kg/mmHg。
     * 基準の血圧・心拍出量・1 回拍出量・駆出率は前と同じに保つため、rvs と ras を合わせ直した。
     * 全血液量・無負荷血液量は変えていない（負荷血液量 1300 mL ＝ 18.6 mL/kg のまま）。 */
    ras: 0.85478,      // 細動脈の抵抗（体血管抵抗の大部分）
    /* 大動脈起始部の抵抗（特性インピーダンスに相当。正常の大動脈弁の圧較差もここで決まる）。
     * 第 4 回の修正 E2 で 0.03 → 0.010（基準の大動脈弁の平均圧較差 10.8 → 3.7 mmHg。正常はおおよそ 5 未満） */
    rcs: 0.010,
    rvs: 0.11046,      // 静脈還流の抵抗（基準で「平均充満圧 − 右房圧」が約 11.6 mmHg になる値）
    cas: 1.35,         // 動脈コンプライアンス
    cvs: 55,           // 静脈コンプライアンス（cas ＋ cvs ＋ cap ＋ cvp ＝ 69.6 mL/mmHg
                       //                     ＝ 0.99 mL/kg/mmHg。ヒトの実測 0.87〜0.98）
    // 肺循環
    rap: 0.055,        // 肺細動脈の抵抗（肺気量の影響を受ける前の値）
    // rcp：肺動脈起始部の抵抗。E2 で 0.02 → 0.010（基準の肺動脈弁の平均圧較差 5.4 → 2.8 mmHg）
    rcp: 0.010, rvp: 0.015, cap: 4.2, cvp: 9,
    /* 肺が膨らんだときに肺静脈側から押し出される血液の、肺気量に対する割合（第 8 回）。
     * 1 回換気量 560 mL で約 11 mL ぶんに当たり、肺静脈側の圧を約 1.2 mmHg 押し上げる。
     * 脈圧変動・1 回拍出量変動はこの成分と、右房圧の呼吸性の振れの両方から生まれる。 */
    vpSqueeze: 0.02,
    // 心腔：ees 収縮末期エラスタンス, v0 無負荷容量, a・b 拡張期の圧容積関係 P = a(exp(b(V−v0))−1)
    // eesLv・eesRv は「心室全体の収縮末期エラスタンス」（相手の心室の圧を一定にしたときの、
    // その心室の収縮末期圧容積関係の傾き）。ループから読める傾きと同じ意味で、
    // 画面のつまみもこの意味で使う。中隔のばねの模型が使う自由壁の値は
    // effective() が内部で逆算する（e.eesLvFw・e.eesRvFw）。
    // E2 で rcs・rcp を下げたぶん基準の出力が動かないように、2.6407 → 2.6495（＋0.33%）・
    // 0.4704 → 0.4444（−5.5%）に合わせ直した（基準の各値が ±0.5% 以内。ARCHITECTURE.md 9 章）。
    eesLv: 2.6495, v0Lv: 10, aLv: 1.72, bLv: 0.0168,
    eesRv: 0.4444, v0Rv: 15, aRv: 1.63, bRv: 0.014,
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
    // 弁。狭窄（as・ms・ts・ps）も逆流（ar・mr・tr・pr）も 0〜1。
    // 4 つの弁（大動脈弁 a・僧帽弁 m・三尖弁 t・肺動脈弁 p）を対称に扱う。
    rMv: 0.0025,       // 僧帽弁の順方向の抵抗
    rTv: 0.0025,       // 三尖弁の順方向の抵抗
    as: 0, ar: 0, ms: 0, mr: 0, ts: 0, tr: 0, ps: 0, pr: 0,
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
    // 大動脈内バルーンパンピング（B5）
    iabp: 0,           // 0 なし / 1 で 1:1（毎拍）
    iabpVol: 40,       // バルーンの容量（mL。成人の症例の 82% が 40 mL：二次資料）
    iabpRise: 0.06,    // 膨らむ・しぼむのにかかる時間（秒。滑らかに立ち上げるため）
    // 圧受容器反射（0〜1 の連続値。真偽値を渡しても 1/0 として働く）
    reflex: 0,         // 利得（0 切 / 1 健常な覚醒時 / 全身麻酔中の目安 0.3〜0.5）
    mapSet: 90,        // 目標の平均動脈圧（mmHg）
    reflexSet: null    // 目標を上書きしたいとき（null なら mapSet を使う。
                       // mapSet も null なら「反射を入れた瞬間の平均動脈圧」を目標にする）
  };

  // つまみの次元（体格による拡大縮小に使う。'容量' は体格に比例、'抵抗'・'エラスタンス'・
  // '指数' は反比例、'圧'・'無次元'・'流量'・'時間'・'選択' は不変、という使い分けを想定）
  var UNITS = {
    hr: '時間の逆数', tbv: '容量', vu: '容量',
    ras: '抵抗', rcs: '抵抗', rvs: '抵抗', cas: 'コンプライアンス', cvs: 'コンプライアンス',
    rap: '抵抗', rcp: '抵抗', rvp: '抵抗', cap: 'コンプライアンス', cvp: 'コンプライアンス',
    vpSqueeze: '無次元',
    eesLv: 'エラスタンス', v0Lv: '容量', aLv: '圧', bLv: '指数',
    eesRv: 'エラスタンス', v0Rv: '容量', aRv: '圧', bRv: '指数',
    eesLa: 'エラスタンス', v0La: '容量', aLa: '圧', bLa: '指数',
    eesRa: 'エラスタンス', v0Ra: '容量', aRa: '圧', bRa: '指数',
    stiffLv: '無次元', stiffRv: '無次元',
    septOn: '選択', esSys: 'エラスタンス', esDia: 'エラスタンス',
    relax: '無次元', atrial: '選択',
    rMv: '抵抗', rTv: '抵抗',
    as: '無次元', ar: '無次元', ms: '無次元', mr: '無次元',
    ts: '無次元', tr: '無次元', ps: '無次元', pr: '無次元',
    rhythm: '選択', afVar: '無次元', seed: '選択',
    vent: '選択', peepCm: '圧', vt: '容量', rr: '時間の逆数', tiFrac: '無次元',
    cl: 'コンプライアンス', ccw: 'コンプライアンス', raw: '抵抗', pitBase: '圧',
    pvrLungK: '無次元', disconnect: '選択',
    effusion: '容量', periV0: '容量', periPhi: '容量',
    ecmo: '流量', lvad: '流量',
    iabp: '選択', iabpVol: '容量', iabpRise: '時間',
    reflex: '無次元', mapSet: '圧', reflexSet: '圧'
  };

  var TREL = 0.14;     // 心室の弛緩にかかる時間（秒）
  var GBAND = 5;       // 容量がこの値（mL）を下回ると流出を比例して絞る
  /* 絞りが働いても、平面の式がすぐに崩れるわけではない。絞りが平面の位置を流量で
   * この値（L/分）より大きくずらしたときに、「式が成り立たない」と知らせる（_endCycle を参照）。
   * 0.05 L/分 は基準の心拍出量の 1%。 */
  var PLANE_TOL = 0.05;
  var EXPMAX = 40;     // exp の引数の上限（無限大を出さないため）
  // 刻みの約束（F11・独立検証 F1）。step(dt) は内部で DT_MAX 以下に分け、
  // それでも破綻しそうなステップは DT_MIN まで細かく分け直す。
  var DT_MAX = 0.002;  // 1 回の内部ステップの上限（秒）
  var DT_MIN = 2e-6;   // 細分の下限（秒）。これより細かくはしない。
  var PMAX = 1e4;      // 圧の上限（mmHg）。これを超えたら「生理学的にありえない」とみなす
  // 受動的な圧容積関係 a(exp(bx)−1) の上限（mmHg）。これを超えると接線（直線）に切り替える。
  // 指数のまま伸ばすと、心腔に 170 mL 入っただけで数百 mmHg になり、
  // 刻みをどれだけ細かくしても計算が破綻する（モデルの仮定として頭打ちにする）。
  var PSOFT = 150;     // 心腔の受動圧
  var PERI_SOFT = 60;  // 心膜（心嚢液を含む）の圧
  var PPV_WIN = 4;         // 脈圧変動を平均する呼吸周期の数
  var CYCLE_MIN_BEATS = 4;  // 周期平均の窓に最低限入れる拍数
  /* 心房細動のときに周期平均へまとめる拍数。拍の間隔が ±35% ばらつくので、
   * 8 拍では周期平均の心拍数・心拍出量・平衡点が窓ごとに大きく揺れる
   * （画面をつないだ実測で、平衡点が面から 0.077 L/分 ずれた）。
   * 24 拍にすると、周期平均の心拍出量の揺れが 0.66 → 0.24 L/分、
   * 平面の式の残差が ±13 → ±3 mL、平衡点と面の差が ±0.19 → ±0.04 L/分 に縮む
   * （lab/pass2b/af.js で実測）。 */
  var AF_CYCLE_BEATS = 24;
  // 拍ごとの心筋の需給の比を出す最小の収縮期の長さ（秒）。これより短い拍では null（E1）
  var SYS_MIN_T = 0.05;
  /* 圧受容器反射の成分ごとの応答の時定数（秒）。向かう先はどの成分も同じ（目標と平均動脈圧の差で
   * 決まる値）で、近づく速さだけを変える。成分（効果器）を分けて扱う考え方は文献の反射のモデル
   * （Ursino 1998）にならったが、**値（3・6・8・20 秒）はモデルの仮定**。
   * 1 つの出力で 4 つを同じ速さ（3 秒）で動かしていたときは、出血 1 L ＋ 利得 1 で
   * 約 10 秒周期の振動が収まらなかった（第 3 回の修正 C1）。 */
  var REFLEX_TAU = { hr: 3, res: 6, con: 8, ven: 20 };
  var REFLEX_TAUS = [REFLEX_TAU.hr, REFLEX_TAU.res, REFLEX_TAU.con, REFLEX_TAU.ven];
  /* 反射の心拍数の倍率（第 4 回の修正 E3）。上がる側と下がる側で係数を変える：
   *   出力 s > 0（頻脈の向き）：1 + 0.9 × 利得 × s（s の上限 1 で最大 1.9 倍。70 → 133/分）
   *   出力 s ≦ 0（徐脈の向き）：1 + 0.5 × 利得 × s（s の下限 −0.6 で最小 0.7 倍）
   * s ＝ 0 で連続（どちらも 1）。上がる側の 0.9 はモデルの仮定（重い出血・心タンポナーデで
   * 臨床で見る 120〜140/分 に届くように。ARCHITECTURE.md 1.9）。 */
  var REFLEX_HR_UP = 0.9, REFLEX_HR_DOWN = 0.5;
  function hrReflexMul(g, s) { return 1 + (s > 0 ? REFLEX_HR_UP : REFLEX_HR_DOWN) * g * s; }
  /* 反射だけで上げられる心拍数の上限（/分。第 5 回の修正 F2）。
   * 反射の倍率を掛けたあとの心拍数がこれを超えたら、「上限」と「反射を掛ける前の心拍数
   * （つまみ × 上乗せ）」の大きいほうにする（反射だけでは上限を超えない。つまみ自体が
   * 上限より上なら、つまみの値のまま）。
   * 成人の洞性頻脈の上限をおおまかに置いた**モデルの仮定**で、文献では確かめていない。 */
  var REFLEX_HR_MAX = 180;
  /* 反射を掛けたあとの、上限を当てたうえでの実際の倍率。
   * hrPre は反射を掛ける前の心拍数（つまみ × 上乗せ）。 */
  function hrReflexMulCapped(hrPre, g, s) {
    var mul = hrReflexMul(g, s);
    if (!(hrPre > 0)) return mul;
    var hr = hrPre * mul;
    if (hr > REFLEX_HR_MAX) hr = Math.max(hrPre, REFLEX_HR_MAX);
    return hr / hrPre;
  }
  /* 負になると物理的に意味を失うつまみの下限（第 3 回の修正 C2）。
   * 薬・介入の上乗せ（mods の add）で負になることがあるので（例：心嚢液 0 で「100 mL 抜く」）、
   * effective() で下限に丸めて、理由を sim.warnings に残す。
   * 0 で割るもの（抵抗・コンプライアンスなど）は 0 ではなく小さな正の値を下限にする。
   * 上限はここでは扱わない（非数は丸めずに通す：非数への備えは別にある）。 */
  var LOWER = [
    ['effusion', 0, '心嚢液'],
    ['as', 0, '大動脈弁狭窄'], ['ar', 0, '大動脈弁逆流'], ['ms', 0, '僧帽弁狭窄'], ['mr', 0, '僧帽弁逆流'],
    ['ts', 0, '三尖弁狭窄'], ['tr', 0, '三尖弁逆流'], ['ps', 0, '肺動脈弁狭窄'], ['pr', 0, '肺動脈弁逆流'],
    ['ecmo', 0, '静脈脱血・動脈送血の流量'], ['lvad', 0, '左室脱血の流量'],
    ['iabpVol', 0, 'バルーンの容量'], ['peepCm', 0, 'PEEP'], ['vt', 0, '1 回換気量'],
    ['afVar', 0, '心房細動の間隔のばらつき'], ['pvrLungK', 0, '肺気量による肺血管抵抗の増加率'],
    ['eesLv', 0, '左室の収縮末期エラスタンス'], ['eesRv', 0, '右室の収縮末期エラスタンス'],
    ['eesLa', 0, '左房のエラスタンス'], ['eesRa', 0, '右房のエラスタンス'], ['esDia', 0, '拡張期の中隔のエラスタンス'],
    ['periV0', 0, '心膜の無負荷容量'], ['periPhi', 1, '心膜の硬さの尺度'],
    ['ras', 1e-3, '体血管抵抗'], ['rcs', 1e-3, '大動脈起始部の抵抗'], ['rvs', 1e-3, '静脈還流の抵抗'],
    ['rap', 1e-3, '肺血管抵抗'], ['rcp', 1e-3, '肺動脈起始部の抵抗'], ['rvp', 1e-3, '肺静脈の抵抗'],
    ['rMv', 1e-4, '僧帽弁の抵抗'], ['rTv', 1e-4, '三尖弁の抵抗'],
    ['cas', 0.01, '動脈コンプライアンス'], ['cvs', 0.01, '静脈コンプライアンス'],
    ['cap', 0.01, '肺動脈のコンプライアンス'], ['cvp', 0.01, '肺静脈のコンプライアンス'],
    ['stiffLv', 0.05, '左室の拡張期の硬さ'], ['stiffRv', 0.05, '右室の拡張期の硬さ'], ['relax', 0.05, '弛緩の時間の倍率']
  ];

  /* 受動的な圧容積関係 a(exp(b·x)−1)（mmHg）。
   * soft（既定 PSOFT）を超えるところでは、その点の接線（直線）に切り替えて
   * 圧が指数的に発散しないようにする。値も傾きも soft の点でつながる。 */
  function passP(a, b, x, soft) {
    if (!(a > 0) || !(b > 0)) return 0;
    var p = a * (Math.exp(b * x) - 1);
    if (p <= soft) return p;                       // ふだんはこちら（追加の計算なし）
    var xs = Math.log(soft / a + 1) / b;           // 圧が soft になる容量
    return soft + b * (soft + a) * (x - xs);
  }
  // 同じ式の dP/dV（mmHg/mL）
  function passE(a, b, x, soft) {
    if (!(a > 0) || !(b > 0)) return 0;
    var ex = Math.exp(b * x);
    if (a * (ex - 1) <= soft) return a * b * ex;
    return b * (soft + a);
  }

  function clone(o) { var r = {}, k; for (k in o) r[k] = o[k]; return r; }

  /* clone と同じ（新しいオブジェクトに値を写す）だが、キーの一覧を覚えておいて
   * for-in を毎回やり直さない。effective() は 1 ステップごとに呼ばれるので、
   * ここが計算時間のいちばん大きな部分になっていた（まとめ役の追記 6）。
   * つまみを足し引きするとキーの数が変わるので、そのときは一覧を作り直す。 */
  /* つまみの写しを速く作る。キーの一覧を覚えておき、毎ステップの Object.keys を省く。
   * `sim.p.newKey = 値` と直接足されたキーも拾えるように、キーの**数**が変わっていたら
   * 一覧を作り直す（数の比較だけなので速さへの影響はほぼ無い。独立検証 V8）。
   * 数が同じまま名前だけ入れ替わる使い方（delete と追加を同時）には追随しないので、
   * 新しいキーは `sim.set(key, value)` を使うのが確実。 */
  function cloneFast(sim, o, hot) {
    var ks = sim._pKeys;
    // 毎ステップ数え直すと 1 割以上遅くなるので、`step()` から呼ばれる場合（hot）は
    // 16 回に 1 回だけ数える（新しいキーは 16 ステップ以内＝模型の時間で 16 ミリ秒以内に効く）。
    var check = !ks || sim._pKeysFor !== o;
    if (!check && (!hot || ((sim._pTick = (sim._pTick || 0) + 1) & 15) === 0)) {
      check = ks.length !== Object.keys(o).length;
    }
    if (check) {
      ks = sim._pKeys = Object.keys(o);
      sim._pKeysFor = o;
    }
    var r = {}, i;
    for (i = 0; i < ks.length; i++) r[ks[i]] = o[ks[i]];
    return r;
  }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function expc(x) { return Math.exp(x < EXPMAX ? x : EXPMAX); }
  function finite(x) { return typeof x === 'number' && isFinite(x); }
  function mean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; }

  /* 擬似乱数（mulberry32）。種を固定すれば同じ並びになる。
   * 進んだ状態は sim.rngA に置く（snapshot で往復させるため。独立検証 F4）。 */
  function makeRng(sim) {
    return function () {
      var a = (sim.rngA + 0x6D2B79F5) >>> 0;
      sim.rngA = a;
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
  Sim.PLANE_TOL = PLANE_TOL;   // 絞りが平面をこれ以上（L/分）ずらしたら、平面の式が成り立たないとする
  Sim.CMH2O_PER_MMHG = CMH2O_PER_MMHG;
  Sim.UNITS = UNITS;          // つまみの次元（体格による拡大縮小に使う）
  // 基準モデルの体格（成人 70 kg・170 cm。体表面積は Mosteller の式で約 1.82 m²）
  Sim.BODY = { weightKg: 70, heightCm: 170, bsa: Math.sqrt(70 * 170 / 3600) };
  Sim.LIMITS = { dtMax: DT_MAX, dtMin: DT_MIN, pMax: PMAX, pSoft: PSOFT, periSoft: PERI_SOFT };
  Sim.REFLEX_TAU = REFLEX_TAU;   // 反射の成分ごとの時定数（秒。読むだけ。1.9）
  // 反射の心拍数の係数と、反射だけで上げられる上限（/分。読むだけ。E3・F2）
  Sim.REFLEX_HR = { up: REFLEX_HR_UP, down: REFLEX_HR_DOWN, max: REFLEX_HR_MAX };

  // ---------------------------------------------------------------- 初期化

  Sim.prototype.reset = function () {
    var p = this.p;
    this.t = 0;            // 経過時間（秒）
    this.tc = 0;           // 拍の中の時間（秒）
    this.tResp = 0;        // 呼吸周期の中の時間（秒）
    this.s = 0;            // 反射の出力のうち心拍数の成分（−0.6〜1。時定数 3 秒）
    this.sRes = 0;         // 同じく体血管抵抗の成分（6 秒）
    this.sCon = 0;         // 同じく収縮性の成分（8 秒）
    this.sVen = 0;         // 同じく無負荷血液量（静脈）の成分（20 秒）
    this.mapEma = p.mapSet != null ? p.mapSet : 90;
    this.reflexTarget = null;   // 反射の目標の平均動脈圧（null ＝ まだ決めていない）
    this.warnings = [];    // 設定を黙って丸めたときの理由（F13・A の 8）
    this.rngSeed = p.seed >>> 0;
    this.rngA = this.rngSeed || 1;
    this.rng = makeRng(this);
    this.e = this.effective();
    this.T = 60 / this.e.hr;
    /* 前の拍の長さ（秒）。心室の活性化のうち「前の拍の収縮・弛緩の残り」は、
     * 前の拍の時刻（前の拍の長さ・tav・Tes）で評価する（第 4 回の修正 D1）。
     * 最初の拍には前の拍が無いので、いまの拍と同じ長さとして扱う。 */
    this.Tprev = this.T;
    this.Tnext = this.T;
    var V = new Float64Array(NS);
    V[LV] = 110; V[LA] = 55; V[RV] = 120; V[RA] = 50;
    V[AS] = p.cas * 85; V[AP] = p.cap * 14; V[VP] = p.cvp * 9;
    var rest = (this.e.tbv - this.e.vu) - (V[LV] + V[LA] + V[RV] + V[RA] + V[AS] + V[AP] + V[VP]);
    /* 体静脈には残りを入れる。負荷血液量が極端に小さい設定では残りが負になりうるので、
     * 20 mL を下限にする。このとき総量は一時的に「全血液量 − 無負荷血液量」を上回るが、
     * 最初のステップの `_applyVolume(tbv − vu)` が各部屋から比例して引いて合わせ直すので、
     * 保存は破れない（`sbvApplied` もそこで正しい値に直る）。意図どおりの動き。 */
    V[VS] = Math.max(rest, 20);
    this.V = V;
    this.sbvApplied = this.totalVolume();
    this.VL = this._vpeep(this.e);     // 肺の気量は PEEP での平衡気量から始める
    this.P = new Float64Array(NS);
    this.Q = { av: 0, mv: 0, tv: 0, pv: 0, sys: 0, vr: 0, pul: 0, pvla: 0, ecmo: 0, lvad: 0, gas: 0 };
    this.pit = this._pit(this.e, this.VL);
    this.pperi = 0; this.ev = 0; this.rapEff = this.e.rap;
    this.vIabp = 0;          // バルーンの体積（mL）
    this.vsept = 0;          // 心室中隔の変位（mL。正なら右室側へ張り出す）
    this.gateShift = 0;      // 絞りが平面をずらす量（mL。その瞬間の値。絞りが働いていなければ 0）
    this._septIter = 0;      // 中隔の連立を解いた反復の総数（速さの検査用）
    this._septPL = null; this._septPR = null;   // 連立を解いたときの左室・右室の経壁圧
    this._septBisect = 0;    // 二分法に切り替えた回数（同上）
    this.paw = 0; this.palv = 0;
    this.volLeak = 0;      // 流れ以外で出入りした量のうち、指示されていない分（検査用）
    this.fault = null;     // 非数が出たときの理由
    this.faultCount = 0;
    this.substeps = 0;     // 破綻しそうで細かく分け直した内部ステップの数（検査用）
    this.settleInfo = null;  // 直近の settle の結果 {converged, beats, drift, tol, reason}
    // 「落ち着いているか」の判定の材料（周期ごとに _endCycle が更新する。第 4 回の修正 D2）
    this._stPrevCo = null; this._stPrevS = null; this._stHist = []; this._stStreak = 0;
    this._vMinStep = Infinity; this._gateStep = false; this._assistStep = false;
    this.beatCount = 0; this.cycleCount = 0;
    this.lastBeat = null; this.cycle = null;
    this.vent = null;      // 換気の表示用まとめ
    this._startBeat();
    this._startCycle();
    this._respMark = { pawMax: -1e9, pawMin: 1e9, palvMin: 1e9, palvMax: -1e9,
      plateau: 0, peepTot: 0, plateauSet: false };
    this.ppv = 0; this.svv = 0; this.ppvRaw = 0; this.svvRaw = 0;
    this._ppvHist = []; this._svvHist = [];
    this._safe = null;
    this._snapSafe();
    return this;
  };

  // 薬や反射を上乗せした「いま効いている値」
  Sim.prototype.effective = function (hot) {
    var p = this.p, e = cloneFast(this, p, hot), name, m, k, pre;
    for (name in this.mods) {
      m = this.mods[name];
      /* `cap`（上乗せごとの上限。第 5 回の修正 F2）があるときは、この上乗せを当てる前の値を控える。
       * 当てたあとで上限を超えていたら、「上限」と「当てる前の値」の大きいほうへ戻す
       * （＝ この上乗せでは上限までしか上げられない。もともと上限より上なら、この上乗せは効かない）。
       * 例：アトロピンの「心拍数 × 1.4、ただし 100/分 まで」。 */
      pre = null;
      if (m.cap) { pre = {}; for (k in m.cap) pre[k] = e[k]; }
      if (m.mul) for (k in m.mul) e[k] *= m.mul[k];
      if (m.add) for (k in m.add) e[k] += m.add[k];
      if (m.cap) for (k in m.cap) { if (e[k] > m.cap[k]) e[k] = Math.max(pre[k], m.cap[k]); }
    }
    // 反射を掛ける前の心拍数（つまみ × 上乗せ）。反射の倍率の上限と画面の札が使う（F2）
    this._hrPreReflex = e.hr;
    // 圧受容器反射。利得 g は 0〜1 の連続値（真偽値を渡しても 1/0 として働く）。
    // 全身麻酔中の目安は 0.3〜0.5（心拍の反射の感度が 50〜73% 下がるという報告から。
    // 血管や静脈の成分まで同じ割合で下がるかは分からない：モデルの仮定として
    // すべての成分に同じ利得を掛ける）。
    // 出力は成分ごとに持つ（心拍数 s・体血管抵抗 sRes・収縮性 sCon・無負荷血液量 sVen。1.9）。
    var g = this.reflexGain();
    if (g > 0) {
      e.hr *= hrReflexMulCapped(e.hr, g, this.s || 0);   // 反射だけでは 180/分 を超えない（F2）
      e.ras *= (1 + 0.6 * g * (this.sRes || 0));
      e.eesLv *= (1 + 0.4 * g * (this.sCon || 0));
      e.eesRv *= (1 + 0.4 * g * (this.sCon || 0));
      e.vu -= 700 * g * (this.sVen || 0);   // 無負荷血液量を負荷血液量へ動員（約 10 mL/kg）
    }
    if (e.rhythm === 'af') e.atrial = 0;   // 心房細動では心房の収縮がない
    e.hr = this._clampWarn(e.hr, 20, 220, '心拍数');
    e.rr = this._clampWarn(e.rr, 2, 60, '呼吸数');
    e.tiFrac = clamp(e.tiFrac, 0.1, 0.8);
    e.cl = Math.max(e.cl, 5);
    e.ccw = Math.max(e.ccw, 5);
    e.raw = Math.max(e.raw, 0.5);
    e.vu = this._clampWarn(e.vu, 500, e.tbv - 400, '無負荷血液量');
    e.iabp = clamp(e.iabp || 0, 0, 1);
    for (var li = 0; li < LOWER.length; li++) {
      var lw = LOWER[li];
      if (e[lw[0]] < lw[1]) e[lw[0]] = this._clampWarn(e[lw[0]], lw[1], Infinity, lw[2]);
    }
    this._freeWalls(e);
    return e;
  };

  /* つまみ `eesLv`・`eesRv` は「心室全体の収縮末期エラスタンス」（相手の心室の圧を
   * 一定にしたときの、その心室の収縮末期圧容積関係の傾き）の意味。
   * 中隔のばねを介した模型が使うのは自由壁の値なので、ここで内部的に逆算して
   * `e.eesLvFw`・`e.eesRvFw` に入れる（画面のつまみの意味は変えない）。
   *   全体 EL ＝ fL(fR ＋ Es)/(fL ＋ fR ＋ Es)、ER ＝ fR(fL ＋ Es)/(fL ＋ fR ＋ Es)
   * を fL・fR について解く。片方を固定すると
   *   fL ＝ EL(fR ＋ Es)/(fR ＋ Es − EL)
   * と書けるので、交互に当てはめて数回繰り返せば十分な精度で収束する
   * （Es ≫ EL なので 2〜3 回で 1e-12）。 */
  Sim.prototype._freeWalls = function (e) {
    if (!e.septOn) { e.eesLvFw = e.eesLv; e.eesRvFw = e.eesRv; return; }
    // 1 ステップごとに解き直さなくて済むように、同じ 3 つの値なら前の答えを使う
    // （effective() は毎ステップ呼ばれるため。挙動は変わらない）。
    var ch = this._fwCache;
    if (ch && ch.el === e.eesLv && ch.er === e.eesRv && ch.es === e.esSys) {
      e.eesLvFw = ch.fl; e.eesRvFw = ch.fr; return;
    }
    var es = e.esSys;
    if (!(es > 1e-6)) es = 1e-6;
    var el = e.eesLv, er = e.eesRv, fl = el, fr = er, i, d;
    // 全体の値が中隔のばねに近づくと自由壁が発散するので、手前で頭打ちにする
    var cap = es * 0.9;
    if (el > cap) { el = this._clampWarn(el, 0, cap, '左室の収縮末期エラスタンス'); }
    if (er > cap) { er = this._clampWarn(er, 0, cap, '右室の収縮末期エラスタンス'); }
    if (!(el > 0) || !(er > 0)) { e.eesLvFw = el; e.eesRvFw = er; return; }
    for (i = 0; i < 12; i++) {
      d = fr + es - el; fl = d > 1e-9 ? el * (fr + es) / d : el;
      d = fl + es - er; fr = d > 1e-9 ? er * (fl + es) / d : er;
    }
    e.eesLvFw = fl > 0 ? fl : el;
    e.eesRvFw = fr > 0 ? fr : er;
    this._fwCache = { el: e.eesLv, er: e.eesRv, es: e.esSys, fl: e.eesLvFw, fr: e.eesRvFw };
  };

  // 反射の利得（0〜1）。true は 1、false・null は 0 として扱う。
  Sim.prototype.reflexGain = function () {
    var r = this.p.reflex;
    if (r === true) return 1;
    if (!r) return 0;
    r = Number(r);
    return isFinite(r) ? clamp(r, 0, 1) : 0;
  };

  /* 設定を範囲に丸めたときは、理由を sim.warnings に残す（黙って丸めない。A の 8）。 */
  Sim.prototype._clampWarn = function (x, lo, hi, name) {
    if (!(x >= lo)) { this._warn(name + 'が下限（' + fmtNum(lo) + '）に丸められました'); return lo; }
    if (!(x <= hi)) { this._warn(name + 'が上限（' + fmtNum(hi) + '）に丸められました'); return hi; }
    return x;
  };

  Sim.prototype._warn = function (msg) {
    if (!this.warnings) this.warnings = [];
    if (this.warnings.indexOf(msg) < 0 && this.warnings.length < 12) this.warnings.push(msg);
  };

  function fmtNum(x) {
    if (x !== 0 && Math.abs(x) < 0.01) return String(Number(x.toPrecision(2)));   // 0.001 などを 0.00 と出さない
    return Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(2);
  }

  /* つまみを 1 つ変える。`sim.p.key = 値` と同じだが、**新しいキーを足すときは
   * 必ずこちらを使う**（effective() がキーの一覧を覚えているため）。 */
  Sim.prototype.set = function (key, value) {
    if (!(key in this.p)) this._pKeys = null;
    this.p[key] = value;
    return this;
  };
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

  // ------------------------------------------------- 大動脈内バルーンパンピング

  /* バルーンの体積（mL）。拍の中の時刻 tc（秒）で決まる。
   * 拡張期の始まり（大動脈弁が閉じるころ）で膨らみ、等容収縮のあいだにしぼむ。
   * 立ち上がりは余弦で滑らかにする（急な段差は数値計算に悪いため）。
   * `iabp` は 0〜1（1 で 1:1 ＝ 毎拍。中間の値は補助の強さとして扱う）。 */
  Sim.prototype._iabpVol = function (e, tc) {
    var amp = e.iabp > 1 ? 1 : e.iabp;
    if (!(amp > 0) || !(e.iabpVol > 0)) return 0;
    var T = this.T, k = Math.sqrt(T / 0.857);
    var tav = 0.14 * k, Tes = 0.16 + 0.14 * T;
    var rise = clamp(e.iabpRise, 0.01, Math.max(0.02, T * 0.25));
    var tDe = tav;                                   // しぼみ始める時刻（等容収縮の始まり）
    var tIn = Math.min(tav + Tes, T - rise);         // 膨らみ始める時刻（拡張期の始まり）
    if (tIn < tDe + rise) tIn = tDe + rise;
    var f;
    if (tc < tDe) f = 1;                             // 前の拍から続く拡張期
    else if (tc < tDe + rise) f = 1 - (tc - tDe) / rise;
    else if (tc < tIn) f = 0;                        // 収縮期（しぼんでいる）
    else if (tc < tIn + rise) f = (tc - tIn) / rise;
    else f = 1;                                      // 拡張期（膨らんでいる）
    f = clamp(f, 0, 1);
    return e.iabpVol * amp * 0.5 * (1 - Math.cos(Math.PI * f));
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

  /* 拍の中の時刻 tc（秒）での心室の活性化（0〜1）。
   *   いまの拍の収縮      actV(tc − tav, Tes, Trel)        いまの拍の長さ T から tav・Tes
   *   前の拍の弛緩の残り  actV(tc + T前 − tav前, Tes前, Trel)  前の拍の長さ T前 から tav前・Tes前
   * 頻脈では弛緩が次の拍に食い込むので 2 つ目の項が要る。第 3 回までは 2 つ目の項も
   * いまの拍の T・tav・Tes で計算していたため、拍の長さが変わる区切り（心房細動、
   * 反射で心拍数が動いている途中）で活性化が不連続になり、心室の圧が 1 歩で
   * 数十〜180 mmHg 跳んでいた（第 4 回の修正 D1）。いまは区切りの直前の値
   * actV(T前 − tav前, Tes前, Trel) と直後の値が同じ式になり、連続する。
   * 弛緩の時間 Trel は拍の長さによらない（TREL × 弛緩の遅れの倍率）ので、いまの値を使う。
   * 心拍数が一定なら T前 ＝ T で、第 3 回までと 1 ビットも違わない。
   * 心房の活性化（actA）は拍の中の 0〜Ta（Ta ＝ 0.17·√(T/0.857) は常に T より短い）で
   * 0 に戻るので拍をまたがない。大動脈内バルーンの体積も拍の中の時刻だけで決まり、
   * 前の拍から持ち越す項は無い。 */
  Sim.prototype._actV = function (tc) {
    var T = this.T, k = Math.sqrt(T / 0.857);
    var Tes = 0.16 + 0.14 * T, Trel = TREL * this.e.relax, tav = 0.14 * k;
    var Tp = this.Tprev, TesP = Tes, tavP = tav;
    if (Tp !== T) {
      if (finite(Tp) && Tp > 0) { TesP = 0.16 + 0.14 * Tp; tavP = 0.14 * Math.sqrt(Tp / 0.857); }
      else Tp = T;
    }
    return Math.max(actV(tc - tav, Tes, Trel), actV(tc + Tp - tavP, TesP, Trel));
  };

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

  /* 収縮末期の位置エネルギー（圧容積ループの左側の三角から、拡張期圧容積関係より
   * 下の部分を引いたもの。mmHg·mL）。
   *   pt  同じ時点の圧と容量の組（esPoint。無ければ ptmFall・xFall を使う）
   *   v0・a・b  拡張期の圧容積関係 P ＝ a(exp(b(V−v0))−1) の係数 */
  function peTri(pt, v0, a, b, ptmFall, xFall) {
    var ptm = pt ? pt.ptm : ptmFall;
    var x = pt ? pt.v - v0 : xFall;
    if (!(x > 0) || !isFinite(ptm)) return 0;
    return ptm * x / 2 - a * ((expc(b * x) - 1) / b - x);
  }

  // 心室の経壁圧（mmHg）。act 収縮の活性、ees 収縮末期エラスタンス、
  // v0 無負荷容量、a・b 拡張期の圧容積関係 P ＝ a(exp(b(V−v0))−1)
  function ventP(v, act, ees, v0, a, b) {
    var x = v - v0;
    return act * ees * x + passP((1 - act) * a, b, x, PSOFT);
  }
  // 同じ式の容量についての微分 dP/dV（mmHg/mL）。解析的に書く。
  function ventE(v, act, ees, v0, a, b) {
    var x = v - v0;
    return act * ees + passE((1 - act) * a, b, x, PSOFT);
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
    var kL = act * e.eesLvFw, kR = act * e.eesRvFw;
    var lo = -SEPT_LIM, hi = SEPT_LIM;
    var vs = finite(guess) ? clamp(guess, lo, hi) : 0;
    var i, gv = 0, dgv = 0, next, pL = 0, pR = 0;
    var x, bx, ex, nIter = 0, done = false;
    for (i = 0; i < 12; i++) {
      // 左室自由壁（容量 VLV − Vs）
      x = vlv - vs - e.v0Lv;
      pL = kL * x + passP(aL, bL, x, PSOFT);
      dgv = kL + passE(aL, bL, x, PSOFT);
      // 右室自由壁（容量 VRV ＋ Vs）
      x = vrv + vs - e.v0Rv;
      pR = kR * x + passP(aR, bR, x, PSOFT);
      dgv = -(dgv + kR + passE(aR, bR, x, PSOFT) + es);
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
      return ventP(vlv - v, act, e.eesLvFw, e.v0Lv, e.aLv, bLv) -
        ventP(vrv + v, act, e.eesRvFw, e.v0Rv, e.aRv, bRv) - es * v;
    };
    for (i = 0; i < 60; i++) {
      vs = 0.5 * (lo + hi);
      gv = f(vs);
      if (!finite(gv)) break;
      if (gv > 0) lo = vs; else hi = vs;
    }
    vs = 0.5 * (lo + hi);
    this._septPL = ventP(vlv - vs, act, e.eesLvFw, e.v0Lv, e.aLv, bLv);
    this._septPR = ventP(vrv + vs, act, e.eesRvFw, e.v0Rv, e.aRv, bRv);
    return vs;
  };

  // ---------------------------------------------------------------- 微分

  // 容量 V・肺気量 VL・拍内時刻 tc・呼吸内時刻 tResp から、圧と流量、容量の変化率を求める。
  Sim.prototype._deriv = function (V, VL, tc, tResp, out) {
    var e = this.e, T = this.T, P = this.P, Q = this.Q;
    var k = Math.sqrt(T / 0.857);
    // 収縮は心拍数が上がっても短くなりにくく、弛緩にかかる時間はほぼ一定。
    // 頻脈では弛緩が次の拍に食い込み（不完全弛緩）、充満が妨げられる。
    // 前の拍の残りは前の拍の長さで評価する（_actV。第 4 回の修正 D1）。
    var Ta = 0.17 * k;
    var ev = this._actV(tc);
    var ea = e.atrial ? actA(tc, Ta) : 0;

    var pit = this._pit(e, VL);
    var vh = V[LV] + V[LA] + V[RV] + V[RA] + e.effusion;
    // 心膜（心嚢液を含む）の圧。指数のままだと心嚢液が多いときに数千 mmHg になり、
    // どんな刻みでも計算が破綻するので、PERI_SOFT を超えたら接線に切り替える。
    // passP(1, 1/phi, x) ＝ exp(x/phi) − 1 なので、もとの式 exp(x/phi) − exp(−V0/phi) は
    // passP ＋ 1 − exp(−V0/phi) に等しい（PERI_SOFT より下では完全に同じ値）。
    var pperi = passP(1, 1 / e.periPhi, vh - e.periV0, PERI_SOFT) +
      1 - Math.exp(-e.periV0 / e.periPhi);
    if (!(pperi > 0)) pperi = 0;
    var ext = pit + pperi;                       // 心腔の外からかかる圧

    function chamber(v, act, ees, v0, a, b) {
      var x = v - v0;
      return act * ees * x + passP((1 - act) * a, b, x, PSOFT) + ext;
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
      P[LV] = ventP(V[LV] - vs, ev, e.eesLvFw, e.v0Lv, e.aLv, e.bLv * e.stiffLv) + ext;
      P[RV] = ventP(V[RV] + vs, ev, e.eesRvFw, e.v0Rv, e.aRv, e.bRv * e.stiffRv) + ext;
    }
    P[LA] = chamber(V[LA], ea, e.eesLa, e.v0La, e.aLa, e.bLa);
    P[RA] = chamber(V[RA], ea, e.eesRa, e.v0Ra, e.aRa, e.bRa);
    // 大動脈内バルーンパンピング：体動脈の圧は「血液の容量 ＋ バルーンの体積」で決まる
    // （血液量は動かさない）。拡張期に膨らみ、等容収縮のあいだにしぼむ。
    var vb = this._iabpVol(e, tc);
    this.vIabp = vb;
    P[AS] = (V[AS] + vb) / e.cas;
    P[VS] = V[VS] / e.cvs;
    P[AP] = V[AP] / e.cap + pit;                 // 肺の血管は胸腔の中にある
    /* 肺が膨らむと、肺胞をとりまく毛細血管が押されて、肺静脈側から左房へ血液が押し出される。
     * 吸気で左室の前負荷が一時的に増える成分で、脈圧変動の「吸気で脈圧が上がる」側（ΔPPmax）を作る。
     * 押し出される量は肺気量に比例するとした（vpSqueeze。モデルの仮定）。
     * 無呼吸では肺気量が動かないので、この項は基準の値を 1 ビットも変えない。 */
    P[VP] = (V[VP] + e.vpSqueeze * VL) / e.cvp + pit;

    // 肺血管抵抗は肺気量（経肺圧 PL ＝ VL/cl）で決まる
    var PL = VL / e.cl;
    var rapEff = e.rap * (1 + e.pvrLungK * PL);
    if (rapEff < 1e-4) rapEff = 1e-4;

    // 弁は 4 つとも同じ形で扱う（狭窄 ＝ 流量の 2 乗に比例する圧損、逆流 ＝ コンダクタンス）。
    // 三尖弁・肺動脈弁の逆流コンダクタンスは、僧帽弁・大動脈弁より大きめに取る。
    // 右心系の圧は左心系よりずっと低いので、同じ値では逆流量が小さくなりすぎるため。
    var qav = valveFlow(P[LV] - P[AS], e.rcs, e.as * e.as * 0.65e-3, 2.0 * e.ar);
    var qmv = valveFlow(P[LA] - P[LV], e.rMv, e.ms * e.ms * 8e-4, 2.0 * e.mr);
    var qtv = valveFlow(P[RA] - P[RV], e.rTv, e.ts * e.ts * 8e-4, 8.0 * e.tr);
    var qpv = valveFlow(P[RV] - P[AP], e.rcp, e.ps * e.ps * 0.65e-3, 8.0 * e.pr);
    Q.av = thr(qav, V[LV], V[AS]);
    Q.mv = thr(qmv, V[LA], V[LV]);
    Q.tv = thr(qtv, V[RA], V[RV]);
    Q.pv = thr(qpv, V[RV], V[AP]);
    var qSysLin = (P[AS] - P[VS]) / e.ras;
    // 右房圧が大気圧より低いと大静脈がつぶれて還流が頭打ちになる
    var qVrLin = (P[VS] - Math.max(P[RA], 0)) / e.rvs;
    var qPvlaLin = (P[VP] - P[LA]) / e.rvp;
    Q.sys = thr(qSysLin, V[AS], V[VS]);
    Q.vr = thr(qVrLin, V[VS], V[RA]);
    Q.pul = thr((P[AP] - P[VP]) / rapEff, V[AP], V[VP]);
    Q.pvla = thr(qPvlaLin, V[VP], V[LA]);
    /* 絞りが平面をずらす量（mL）。平面の式は「圧の差 ＝ 抵抗 × 流量」を使って血管の圧を流量で
     * 書き直したものなので、絞りで流量が線形の式より小さくなったぶん（絞られた流量）に、
     * その上流にある血管のコンプライアンス × 抵抗を掛けた量だけ、式の左辺が右辺より大きくなる。
     * 肺動脈から肺静脈への流れの絞りは、実効の肺血管抵抗（平均の圧差 ÷ 平均の流量）に
     * 吸収されるので、ここには入らない。周期平均したものが平面の式の残差に一致する。 */
    this.gateShift = (e.cvs + e.cas) * e.rvs * (qVrLin - Q.vr) + e.cas * e.ras * (qSysLin - Q.sys) +
      (e.cvp + e.cap) * e.rvp * (qPvlaLin - Q.pvla);
    Q.ecmo = e.ecmo > 0 ? e.ecmo * 1000 / 60 * clamp((V[VS] - 100) / 200, 0, 1) : 0;
    Q.lvad = e.lvad > 0 ? e.lvad * 1000 / 60 * clamp((V[LV] - e.v0Lv - 5) / 20, 0, 1) : 0;
    Q.gas = this._gasFlow(e, VL, tResp);

    // 絞り（容量が GBAND を下回って流出を絞った）が働いたか、いちばん小さい部屋の容量はいくつか。
    // 平面の式はこの状態では成り立たないので、画面が図を描くかどうかの判断に使う。
    var vmin = V[LV];
    for (var vi = 1; vi < NS; vi++) if (V[vi] < vmin) vmin = V[vi];
    if (vmin < this._vMinStep) this._vMinStep = vmin;
    if (vmin < GBAND) this._gateStep = true;
    // 補助循環が設定どおり流れているか（左室や体静脈が空に近いと絞られる＝「吸い付き」）
    var want = (e.ecmo > 0 ? e.ecmo : 0) + (e.lvad > 0 ? e.lvad : 0);
    if (want > 0) {
      var got = (Q.ecmo + Q.lvad) * 60 / 1000;
      if (got < want * 0.9) this._assistStep = true;
    }

    out[LV] = Q.mv - Q.av - Q.lvad;
    out[LA] = Q.pvla - Q.mv;
    out[RV] = Q.tv - Q.pv;
    out[RA] = Q.vr - Q.tv;
    out[AS] = Q.av - Q.sys + Q.ecmo + Q.lvad;
    out[VS] = Q.sys - Q.vr - Q.ecmo;
    out[AP] = Q.pv - Q.pul;
    out[VP] = Q.pul - Q.pvla;

    this.pit = pit; this.pperi = pperi; this.ev = ev; this.ea = ea; this.rapEff = rapEff;
    /* 表示用の気道内圧・肺胞の圧（cmH2O）。
     * 陽圧換気・無呼吸：肺胞の圧は呼吸器系のコンプライアンスから（VL/crs）、
     *   気道内圧はそこに気道抵抗による圧の差を足したもの。
     * 自発呼吸：気道の入口の圧は設定の持続陽圧（PEEP）のままで動かない。
     *   肺胞の圧は、吸気では入口より気道抵抗のぶん低く、呼気では高くなる
     *   （肺胞の圧 ＝ 入口の圧 − 気道抵抗 × 流量）。模型の胸腔内圧の式
     *   pit ＝ peep − VL/cl は「肺胞の圧 ＝ peep」（抵抗を無視した静的な関係）に当たるので、
     *   ここで抵抗のぶんを足し引きしても、循環への効き方（pit）は変わらない。 */
    var peep = this._peep(e);
    if (e.vent === 'spont') {
      this.paw = peep;
      this.palv = peep - e.raw * Q.gas / 1000;
    } else {
      this.palv = VL / this._crs(e);
      var paw = this.palv + e.raw * Q.gas / 1000;
      this.paw = (Q.gas < 0 && paw < peep) ? peep : paw;
    }
    return Q.gas;
  };

  // ---------------------------------------------------------------- 拍ごとの集計

  /* 弁 1 つぶんのまとめ。
   *   fwd 順流の量（mL/拍）、reg 逆流の量（mL/拍、正の数）、
   *   regFrac 逆流率（逆流 ÷ その弁を順方向に通った量）、
   *   meanGrad 順方向に流れているあいだの平均圧較差（mmHg）、
   *   tFwd 順方向に流れていた時間（秒）
   * 逆流率の定義は心エコーの指針（Zoghbi 2017）の「逆流量 ÷ 逆流のある弁を通る 1 回拍出量」。
   * ここで `fwd` はその弁を順方向に通った量の全部（僧帽弁なら拡張期の流入、大動脈弁なら
   * 収縮期に出た量）で、逆流のぶんをすでに含むので、そのまま分母にする
   * （＝ 逆流 ÷（正味の前向きの 1 回拍出量 ＋ 逆流）。第 5 回の修正 F1。
   * 以前は分母を `順流 ＋ 逆流` としていて、逆流を二重に数えて小さく出ていた）。
   * 変化の途中の拍では 1 を超えうるので 0〜1 に丸める。 */
  function valveStat(fwd, reg, gradInt, tFwd) {
    return {
      fwd: fwd, reg: reg, net: fwd - reg,
      regFrac: fwd > 1e-9 ? clamp(reg / fwd, 0, 1) : 0,
      meanGrad: tFwd > 1e-9 ? gradInt / tFwd : 0,
      tFwd: tFwd
    };
  }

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
      fwdPvPos: 0, regPv: 0,
      gradAv: 0, tAv: 0, gradMv: 0, tMv: 0, gradTv: 0, tTv: 0, gradPv: 0, tPv: 0,
      sIabp: 0, iabpMax: 0,
      // バルーン使用時に sbp・dbp の意味が変わるので、意味の変わらない 3 つを別に数える
      // （駆出中の大動脈圧の最高値・駆出していないあいだの最高値・駆出が始まる直前の圧）
      ejMax: -1e9, diaMax: -1e9, preEjP: null, prevPas: null,
      dpti: 0, spti: 0, rvSpti: 0, rvSupply: 0, tSys: 0,
      sysOn: false, sysDone: false, ejected: false, evSysMax: 0,
      evMax: -1, esPt: null, rvEsPt: null, edPt: null, rvEdPt: null,
      esRatio: -1, esp: 0, esv: 0, edp: 0, edv: 0, rvEsRatio: -1, rvEsp: 0, rvEdp: 0,
      swLv: 0, swRv: 0, edSet: false,
      valveT: { avOpen: -1, avClose: -1, mvOpen: -1, mvClose: -1, pvOpen: -1, pvClose: -1, tvOpen: -1, tvClose: -1 },
      raDev: [],
      wave: this.trace ? {
        t: [], pLv: [], pAo: [], pLa: [], vLv: [], qAv: [], qMv: [],
        pRv: [], pPa: [], pRa: [], vRv: [], qPv: [], qTv: [], paw: [], pit: [], pperi: [], vsept: [],
        vIabp: []
      } : null
    };
    this.beat = b;
    // この拍のあいだに「絞り」が働いたか、いちばん小さい容量、補助循環が追いつかなかったか
    this._vMinStep = Infinity; this._gateStep = false; this._assistStep = false;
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
    // 実効動脈エラスタンス。分母は「容量の差（逆流を含む全拍出量）」。
    // 教科書の定義は大動脈へ出た 1 回拍出量（前方拍出量）なので、こちらも eaFwd として返す
    // （独立検証 F7・第 1 版の F09）。
    m.ea = m.svTotal > 1 ? m.esp / m.svTotal : 0;
    m.eaTotal = m.ea;
    m.eaFwd = m.svFwd > 1 ? m.esp / m.svFwd : 0;
    // 収縮末期エラスタンス。つまみ eesLv・eesRv は「心室全体」の値で、
    // 模型の内部で使う自由壁の値は effective() が逆算して e.eesLvFw・e.eesRvFw に入れる。
    //   実効 ＝ 自由壁 ×（相手の自由壁 ＋ 中隔）÷（自由壁 ＋ 相手の自由壁 ＋ 中隔）
    // なので m.ees はつまみの値とほぼ一致する（中隔を切れば完全に一致）。
    m.eesFw = e.eesLvFw; m.eesRvFw = e.eesRvFw;
    m.ees = septEff(e, e.eesLvFw, e.eesRvFw, e.esSys);
    m.eesRvEff = septEff(e, e.eesRvFw, e.eesLvFw, e.esSys);
    m.coupling = m.ees > 0 ? m.ea / m.ees : 0;
    m.couplingFwd = m.ees > 0 ? m.eaFwd / m.ees : 0;
    /* 図にそのまま打てる「同じ時点の圧と容量」の組と、その点から読める収縮末期エラスタンス。
     * esPoint.p は絶対圧、esPoint.ptm は経壁圧（絶対圧 − 胸腔内圧 − 心嚢内圧）。
     * 収縮末期圧容積関係の線 P ＝ ees·(V − v0Lv) は**経壁圧**で引く。 */
    m.esPoint = b.esPt; m.rvEsPoint = b.rvEsPt;
    m.edPoint = b.edPt; m.rvEdPoint = b.rvEdPt;
    m.eesMeasured = b.esPt ? b.esPt.ees : 0;
    m.eesRvMeasured = b.rvEsPt ? b.rvEsPt.ees : 0;
    m.rvEesMeasured = m.eesRvMeasured;         // 図の担当が待っている綴り（同じ値）
    // 右室の実効動脈エラスタンス（前方の 1 回拍出量で割ったもの。肺動脈弁の順流 − 逆流）
    m.rvSvFwd = b.fwdPvPos + b.regPv;
    m.rvEa = m.rvSv > 1 ? m.rvEsp / m.rvSv : 0;
    m.rvEaFwd = m.rvSvFwd > 1 ? m.rvEsp / m.rvSvFwd : 0;
    /* ループの図に引く収縮末期圧容積関係の線（経壁圧の座標）。
     *   経壁圧 ＝ ees·(容量 − v0) ＋ p0
     * 中隔を入れると、相手の心室の容量のぶんだけ線が上下に平行移動する：
     *   収縮末期（活性 1）で自由壁の式を連立して解くと
     *   P_LV ＝ Eeff·(V_LV − v0L) ＋ (fL·fR/S)·(V_RV − v0R)、S ＝ fL ＋ fR ＋ Es
     * なので、切片 p0 はその第 2 項（中隔を切れば 0）。この線の上に esPoint が乗る。 */
    var p0 = 0, p0Rv = 0;
    if (e.septOn && b.esPt) {
      var fL = e.eesLvFw, fR = e.eesRvFw, Ssep = fL + fR + e.esSys;
      if (Ssep > 1e-9) {
        p0 = fL * fR / Ssep * (b.esPt.vOther - e.v0Rv);
        p0Rv = fL * fR / Ssep * ((b.rvEsPt ? b.rvEsPt.vOther : 0) - e.v0Lv);
      }
    }
    m.espvr = { ees: m.ees, v0: e.v0Lv, p0: p0 };
    m.espvrRv = { ees: m.eesRvEff, v0: e.v0Rv, p0: p0Rv };
    // 弁ごとの順流・逆流・逆流率・平均圧較差（第 1 版の F09・B2）
    m.valves = {
      av: valveStat(b.fwdAo, -b.regAo, b.gradAv, b.tAv),
      mv: valveStat(b.fwdMv, -b.regMv, b.gradMv, b.tMv),
      tv: valveStat(b.fwdTv, -b.regTv, b.gradTv, b.tTv),
      pv: valveStat(b.fwdPvPos, -b.regPv, b.gradPv, b.tPv)
    };
    m.regPv = -b.regPv;
    /* 心筋の酸素の需給の指標（Hoffman & Buckberg 2014、doi:10.1161/JAHA.113.000285）。
     * 単位は mmHg·秒/拍。比 dptiSpti は心内膜下の供給と需要の目安で、
     * 肥大のない心臓では 0.45 未満で心内膜下虚血の可能性が高い（同論文）。
     * 冠動脈の狭窄・心筋の重さ・壁応力・収縮性は考慮していない（同論文が述べる限界）。 */
    m.dpti = b.dpti; m.spti = b.spti;
    m.rvSupply = b.rvSupply; m.rvDemand = b.rvSpti;
    /* 拍ごとの比は、収縮期がほとんど立たない拍（心房細動で前の拍の弛緩の途中に次の拍が
     * 来たときなど）では分母がほぼ 0 になり、数百〜数千の値になる。そういう拍では
     * 大きな数を黙って出さず null にする（第 4 回の修正 E1）。目安：
     *   収縮期の長さ tSys < 0.05 秒、または 収縮期の積分 < その拍の平均圧 × 0.05 秒
     *   （左室は平均動脈圧、右室は平均肺動脈圧で比べる）。
     * 周期の値（cycle.dptiSpti）は周期の中の和の比で出すので、こちらを使うのがよい。 */
    var sysShort = !(b.tSys >= SYS_MIN_T);
    m.dptiSpti = (!sysShort && b.spti >= Math.max(m.map, 1) * SYS_MIN_T) ? b.dpti / b.spti : null;
    m.rvSupplyDemand = (!sysShort && b.rvSpti >= Math.max(m.pam, 1) * SYS_MIN_T) ? b.rvSupply / b.rvSpti : null;
    // 図の担当が待っている別名（同じ値。dptiSpti・rvSupplyDemand と同一）
    m.sevr = m.dptiSpti;
    m.rvSupplyRatio = m.rvSupplyDemand;
    m.tSys = b.tSys;                                   // 収縮期の長さ（秒）
    m.rpp = m.hr * m.sbp;                              // 心拍数 × 収縮期血圧
    m.cppRv = m.sbp - (b.rvEsp || 0);                  // 右室側の冠灌流の目安
    // バルーンの体積（mL）
    m.iabpMean = b.sIabp / n; m.iabpMax = b.iabpMax;
    /* バルーン中でも意味が変わらない大動脈圧（独立検証 V2）。
     *   sbpEject  駆出中の大動脈圧の最高値（＝バルーンが無ければ収縮期血圧と同じ）
     *   diaAug    駆出していないあいだの最高値（バルーン中は拡張期増強の最高圧）
     *   dbpDeflate 駆出が始まる直前の圧（バルーン中はしぼんだ直後の圧）
     * バルーンを入れると sbp（拍の中の最大値）は拡張期増強の圧に、
     * dbp（最小値）はしぼんだ直後の圧に変わるので、画面はこちらを使う。 */
    m.sbpEject = b.ejMax > -1e8 ? b.ejMax : m.sbp;
    m.diaAug = b.diaMax > -1e8 ? b.diaMax : m.sbp;
    m.dbpDeflate = b.preEjP != null ? b.preEjP : m.dbp;
    m.ejected = !!b.ejected;
    // この拍で「絞り」が働いたか・いちばん小さい容量・補助循環が追いつかなかったか
    m.gated = this._gateStep; m.vMin = this._vMinStep;
    m.assistLimited = this._assistStep;
    if (this._assistStep) this._warn('補助循環が設定した流量まで流れていません（脱血側が空に近い＝吸い付き）');
    /* 収縮末期の位置エネルギー（ループの左側の三角）と圧容積面積。
     * 「同じ時点の圧と容量」の組（esPoint。経壁圧）から求める。esv は拍の中の最小容量で
     * 別の時点になりうるため、図の領域とずれていた（図の担当の依頼 2）。
     * 旧定義（esv・esp から）の値は peEsv・pvaEsv に残す。 */
    m.pe = Math.max(peTri(m.esPoint, e.v0Lv, e.aLv, e.bLv * e.stiffLv,
      m.esp - m.pit - m.pperi, m.esv - e.v0Lv), 0);
    m.pva = m.swLv + m.pe;
    m.peRv = Math.max(peTri(m.rvEsPoint, e.v0Rv, e.aRv, e.bRv * e.stiffRv,
      m.rvEsp - m.pit - m.pperi, m.rvEsv - e.v0Rv), 0);
    m.pvaRv = m.swRv + m.peRv;
    var x = Math.max(m.esv - e.v0Lv, 0), bb = e.bLv * e.stiffLv;
    m.peEsv = Math.max((m.esp - m.pit - m.pperi) * x / 2 - e.aLv * ((expc(bb * x) - 1) / bb - x), 0);
    m.pvaEsv = m.swLv + m.peEsv;
    m.pvaRate = m.pva * m.hr;       // 圧容積面積 × 心拍数（mmHg·mL/分。酸素消費の目安）
    m.pmsfSys = (m.vMean[AS] + m.vMean[VS]) / (e.cas + e.cvs);   // 体循環の平均充満圧
    m.rvr = e.rvs + e.ras * e.cas / (e.cas + e.cvs);             // 静脈還流に対する抵抗
    m.raDev = b.raDev;
    m.wave = b.wave;
    m.ppv = this.ppv; m.svv = this.svv;
    m.reflexOut = this.reflexOutputs();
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
    if (m.co > c.coMax) c.coMax = m.co;
    if (m.co < c.coMin) c.coMin = m.co;
    c.beats++;
    c.sSv += m.svTotal; c.sHr += m.hr; c.sSbp += m.sbp; c.sDbp += m.dbp;
    c.sEdv += m.edv; c.sEsv += m.esv; c.sEf += m.ef; c.sEdp += m.edp;
    c.sDpti += b.dpti; c.sSpti += b.spti; c.sRvSupply += b.rvSupply; c.sRvSpti += b.rvSpti;
    if (m.gated) c.gated = true;
    if (m.assistLimited) c.assist = true;
    if (m.vMin < c.vMin) c.vMin = m.vMin;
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
      sSv: 0, sHr: 0, sSbp: 0, sDbp: 0, sEdv: 0, sEsv: 0, sEf: 0, sEdp: 0,
      sIabp: 0, gated: false, assist: false, vMin: Infinity, sGate: 0,
      sDpti: 0, sSpti: 0, sRvSupply: 0, sRvSpti: 0,   // 心筋の需給の積分の和（E1）
      coMax: -1e9, coMin: 1e9            // 拍ごとの流量の幅（落ち着きの判定に使う。D2）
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
      var nb = Math.max(2, Math.round(k * Tr / T));
      // 心房細動では窓を長くするが、呼吸の位相がずれないように
      // 「呼吸周期ぶんの拍数」の整数倍のまま伸ばす。
      if (e.rhythm === 'af') nb *= Math.max(1, Math.ceil(AF_CYCLE_BEATS / nb));
      this._cycNb = nb;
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
      // 心拍数は「窓の中の拍数 ÷ 窓の長さ」で出す（＝ 60 ÷ 平均の拍間隔）。
      // 拍ごとの心拍数（60 ÷ その拍の長さ）を単純平均すると、間隔がばらつくとき
      // 必ず設定より高く出る（心房細動で ±35% なら ＋4.4%）ため（独立検証 F5）。
      hr: 60 * c.beats / dur,
      hrMeanBeat: c.sHr / nb,            // 第 1 パスまでの出し方（拍ごとの心拍数の平均）
      sv: c.sSv / nb, sbp: c.sSbp / nb, dbp: c.sDbp / nb,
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
    /* 脈圧変動が読めるかどうか（第 1 版の F10）。読めないときは理由を添える。
     * 値そのものは残す（黙って 0 にしない）。 */
    var why = null;
    if (e.vent === 'none' || e.disconnect) why = '無呼吸（陽圧換気がないと脈圧変動は読めません）';
    // 心房細動は換気の種類より先に見る（自発呼吸でも陽圧換気でも、揺れの主な原因は拍の間隔の不規則さ。
    // 「自発呼吸のため」とだけ返すと、拍ごとのばらつきを呼吸による変動と読ませてしまう）
    else if (e.rhythm === 'af') why = '心房細動（拍ごとの拍出量のばらつきが呼吸による変動と区別できません）';
    else if (e.vent === 'spont') why = '自発呼吸（胸腔内圧の動きが逆向きで、閾値は陽圧換気と同じには使えません）';
    else if (c.beats < 3) why = '呼吸 1 周期に入る拍が ' + c.beats + ' 拍（3 拍未満だと読めません）';
    cy.ppvValid = !why; cy.ppvReason = why;
    cy.iabp = c.sIabp / n;                    // バルーンの体積の周期平均（mL）
    /* 心筋の酸素の需給の比（第 4 回の修正 E1）。拍ごとの比の平均ではなく、
     * 周期の中の拍の積分の和どうしの比で出す（収縮期の短い拍で比が跳ねても平均が引きずられない）。
     *   dpti・spti・rvSupply・rvDemand：周期の中の和（mmHg·秒。拍数は cy.beats）
     *   dptiSpti（＝ sevr）＝ dpti ÷ spti、rvSupplyDemand（＝ rvSupplyRatio）＝ rvSupply ÷ rvDemand
     * 分母が 0（拍が無い）のときだけ null。 */
    cy.dpti = c.sDpti; cy.spti = c.sSpti; cy.rvSupply = c.sRvSupply; cy.rvDemand = c.sRvSpti;
    cy.dptiSpti = c.sSpti > 1e-6 ? c.sDpti / c.sSpti : null;
    cy.rvSupplyDemand = c.sRvSpti > 1e-6 ? c.sRvSupply / c.sRvSpti : null;
    cy.sevr = cy.dptiSpti; cy.rvSupplyRatio = cy.rvSupplyDemand;
    /* 平面の式が成り立つ状態かどうか（独立検証 F3）。
     * どこかの部屋が空に近づいて流出が絞られると、流れと圧の線形の関係が崩れる。
     * gated は「この周期のどこかで絞りが働いた」という事実だけを表す。
     * 絞りが一瞬かすめただけでは式はほとんど崩れないので（出血の重い段で 0.03 mL 未満）、
     * 式が成り立たないとするのは、絞りが平面を流量で PLANE_TOL より大きくずらしたときだけにする。
     * こうしないと、心拍と呼吸の重なり方しだいで、周期ごとに旗が立ったり消えたりする。 */
    cy.gated = c.gated; cy.vMin = isFinite(c.vMin) ? c.vMin : null;
    cy.assistLimited = c.assist;
    cy.gateShift = c.sGate / n;                       // 絞りが平面をずらした量（mL。式の残差に当たる）
    var wPlane = e.cvs * e.rvs + e.cas * (e.ras + e.rvs) + e.cvp * e.rvp + e.cap * (cy.rapMean + e.rvp);
    cy.gateShiftFlow = wPlane > 0 ? cy.gateShift / wPlane * 60 / 1000 : 0;   // 同じ量を流量に直したもの（L/分）
    cy.planeValid = Math.abs(cy.gateShiftFlow) <= PLANE_TOL;
    cy.hrSet = e.hr;
    /* 表示をさらに落ち着かせるための移動平均（指数移動平均。窓ごとの値のちらつきを
     * 画面側で平らにしなくて済むように）。心房細動では窓を長くしても ±5% 前後の
     * ばらつきが残るため（まとめ役の追記 3）。 */
    var ema = this._cycEma;
    if (!ema) { ema = this._cycEma = { hr: cy.hr, co: cy.co, map: cy.map }; }
    else {
      var w = 0.35;
      ema.hr += (cy.hr - ema.hr) * w;
      ema.co += (cy.co - ema.co) * w;
      ema.map += (cy.map - ema.map) * w;
    }
    cy.hrSmooth = ema.hr; cy.coSmooth = ema.co; cy.mapSmooth = ema.map;
    cy.reflexOut = this.reflexOutputs();
    cy.raDev = this.lastBeat ? this.lastBeat.raDev : [];
    // 落ち着いているか（settle と同じ材料・同じ式。第 4 回の修正 D2・ARCHITECTURE.md 9.2）
    cy.steady = this._steadyMaterial(cy, c);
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
    var i, ok = isFinite(this.VL) && isFinite(this.s) && isFinite(this.sRes) &&
      isFinite(this.sCon) && isFinite(this.sVen) && isFinite(this.mapEma);
    for (i = 0; i < NS && ok; i++) if (!isFinite(this.V[i]) || this.V[i] < -1e-9) ok = false;
    if (!ok) return false;
    if (!this._safe) this._safe = { V: new Float64Array(NS) };
    this._safe.V.set(this.V);
    this._safe.VL = this.VL; this._safe.s = this.s; this._safe.mapEma = this.mapEma;
    this._safe.sRes = this.sRes; this._safe.sCon = this.sCon; this._safe.sVen = this.sVen;
    this._safe.tc = this.tc; this._safe.tResp = this.tResp; this._safe.T = this.T;
    this._safe.Tprev = this.Tprev;
    this._safe.sbvApplied = this.sbvApplied;
    return true;
  };

  Sim.prototype._restoreSafe = function (why) {
    this.fault = why; this.faultCount++;
    if (this._safe) {
      this.V.set(this._safe.V);
      this.VL = this._safe.VL; this.s = this._safe.s; this.mapEma = this._safe.mapEma;
      this.sRes = this._safe.sRes; this.sCon = this._safe.sCon; this.sVen = this._safe.sVen;
      this.tc = this._safe.tc; this.tResp = this._safe.tResp; this.T = this._safe.T;
      this.Tprev = this._safe.Tprev;
      this.sbvApplied = this._safe.sbvApplied;
    } else {
      this.reset();
    }
    this._startBeat(); this._startCycle();
  };

  /* 1 ステップ進める。
   * 画面が 1 コマぶん（1/60 秒 ＝ 16.7 ミリ秒）をそのまま渡してもよいように、
   * 内部で DT_MAX（2 ミリ秒）以下に分けて進める（第 1 版の F11・独立検証 F1）。 */
  Sim.prototype.step = function (dt) {
    if (!finite(dt) || dt <= 0) dt = 0.001;
    this._stepBudget = 20000;          // 細分の予算（これを超えたら分けずに進める）
    if (dt <= DT_MAX) { this._stepSafe(dt); return; }
    var n = Math.ceil(dt / DT_MAX - 1e-12), h = dt / n;
    for (var i = 0; i < n; i++) this._stepSafe(h);
  };

  /* 1 ステップ試し、容量が負になる・圧が桁外れになるなど破綻しそうなときは、
   * そのステップを捨てて 8 分割して進め直す（細分は DT_MIN まで）。
   * 分割しても各ステップは保存則を満たすので、血液量は動かない。 */
  Sim.prototype._stepSafe = function (dt) {
    if (this._step1(dt, dt <= DT_MIN || this._stepBudget <= 0)) return;
    this.substeps++;
    this._stepBudget -= 8;
    var h = dt / 8;
    for (var i = 0; i < 8; i++) this._stepSafe(h);
  };

  // 1 ステップ進める（中点法）。force が偽のときは、破綻しそうなら何もせず false を返す。
  Sim.prototype._step1 = function (dt, force) {
    var V = this.V, i, e = this.e;

    this._applyVolume(e.tbv - e.vu);

    var gas1 = this._deriv(V, this.VL, this.tc, this.tResp, k1);
    for (i = 0; i < NS; i++) Vm[i] = V[i] + 0.5 * dt * k1[i];
    var VLm = this.VL + 0.5 * dt * gas1;
    this._deriv(Vm, VLm, this.tc + 0.5 * dt, this.tResp + 0.5 * dt, k2);
    var gas2 = this.Q.gas;
    var dLv = dt * k2[LV], dRv = dt * k2[RV];
    // 進めた先が「ありえない状態」でないかを先に確かめる（まだ V は書き換えない）
    if (!force) {
      var bad = !finite(gas2) || !finite(this.VL + dt * gas2);
      for (i = 0; i < NS && !bad; i++) {
        var vn = V[i] + dt * k2[i];
        if (!finite(vn) || vn < -1e-9) bad = true;
        if (!finite(this.P[i]) || Math.abs(this.P[i]) > PMAX) bad = true;
      }
      if (bad) return false;
    }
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
    c.sGate += this.gateShift;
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
    if (Q.pv > 0) b.fwdPvPos += Q.pv * dt; else b.regPv += Q.pv * dt;
    b.fwdPv += Q.pv * dt;
    // 弁ごとの平均圧較差（順方向に流れているあいだの圧の差の平均。mmHg）
    if (Q.av > 0) { b.gradAv += (P[LV] - P[AS]) * dt; b.tAv += dt; }
    if (Q.mv > 0) { b.gradMv += (P[LA] - P[LV]) * dt; b.tMv += dt; }
    if (Q.tv > 0) { b.gradTv += (P[RA] - P[RV]) * dt; b.tTv += dt; }
    if (Q.pv > 0) { b.gradPv += (P[RV] - P[AP]) * dt; b.tPv += dt; }
    // バルーンの体積（mL）
    b.sIabp += this.vIabp; if (this.vIabp > b.iabpMax) b.iabpMax = this.vIabp;
    c.sIabp += this.vIabp;
    /* 心筋の酸素の需給の指標（Hoffman & Buckberg 2014、doi:10.1161/JAHA.113.000285）
     * 収縮期圧時間係数 SPTI：僧帽弁が閉じてから大動脈弁が閉じるまでの左室圧の時間積分。
     * 拡張期圧時間係数 DPTI：それ以外（拡張期）の max(大動脈圧 − 左室圧, 0) の時間積分。
     * 単位はどちらも mmHg·秒/拍。 */
    /* 収縮期の区間は「活性化の始まり（僧帽弁の閉鎖に当たる時刻 tav）」から
     * 「大動脈弁の閉鎖」まで。頻脈では前の拍の弛緩が拍の初めに食い込んでいて
     * 活性化が 0 から始まらないので、流量の符号だけで判定すると収縮期を取り損ねる。
     * そこで入りは拍の中の時刻で決め、出口は大動脈弁の閉鎖（駆出が無ければ弛緩）で決める。 */
    var tavS = 0.14 * Math.sqrt(this.T / 0.857);
    if (!b.sysDone) {
      if (!b.sysOn) {
        if (this.tc >= tavS) { b.sysOn = true; b.evSysMax = this.ev; }
      } else {
        if (this.ev > b.evSysMax) b.evSysMax = this.ev;
        // 収縮期の終わり：大動脈弁の閉鎖。駆出が無い拍では、この拍の活性化が
        // いちばん高いところから十分下がったところを終わりとする。
        if ((b.ejected && Q.av <= 0) || (b.evSysMax > 0.3 && this.ev < 0.3 * b.evSysMax)) {
          b.sysOn = false; b.sysDone = true;
        }
      }
    }
    /* バルーン使用時にも意味が変わらない大動脈圧の指標（独立検証 V2）。
     *   ejMax  駆出中（大動脈弁が順方向に開いているあいだ）の最高圧
     *   diaMax 駆出していないあいだの最高圧（バルーン中は拡張期増強の最高圧）
     *   preEjP 駆出が始まる直前の圧（バルーン中はしぼんだ直後の圧）
     * バルーンを入れると pasMax が拡張期増強の、pasMin がしぼんだ直後の値に変わるため、
     * 画面はこの 3 つを使う（時系列を切っていても出る）。 */
    if (Q.av > 0) {
      if (!b.ejected && b.preEjP == null) b.preEjP = b.prevPas != null ? b.prevPas : P[AS];
      if (P[AS] > b.ejMax) b.ejMax = P[AS];
    } else {
      if (P[AS] > b.diaMax) b.diaMax = P[AS];
    }
    b.prevPas = P[AS];
    if (Q.av > 0) b.ejected = true;
    if (b.sysOn) {
      b.spti += P[LV] * dt;
      b.rvSpti += P[RV] * dt;
      b.tSys += dt;
    } else {
      b.dpti += Math.max(P[AS] - P[LV], 0) * dt;
    }
    // 右冠動脈は収縮期にも流れるので、供給側は 1 拍全体で見る（同論文）
    b.rvSupply += Math.max(P[AS] - P[RV], 0) * dt;
    b.swLv -= (P[LV] - this.pit - this.pperi) * dLv;          // ∮ P dV（経壁圧で数える）
    b.swRv -= (P[RV] - this.pit - this.pperi) * dRv;
    // 弁の開閉の時刻（流量の符号が変わった瞬間）
    this._valveTime(b.valveT, 'av', Q.av);
    this._valveTime(b.valveT, 'mv', Q.mv);
    this._valveTime(b.valveT, 'pv', Q.pv);
    this._valveTime(b.valveT, 'tv', Q.tv);
    // 収縮末期（経壁圧／容量の比が最大になる点）。
    // esp はこの時点の圧、esv は拍の中の最小の容量（臨床の定義）なので、別の時点になりうる。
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
    /* 図にそのまま打てる「同じ時点の圧と容量」の組（独立検証 F6・第 1 版の F08）。
     * 心室の活性化がいちばん高い時刻（＝収縮末期エラスタンスの定義そのものの時点）を取る。
     * この点は P ＝ Ees·(V − V0) の線の上に乗る（活性化が 1 なら受動成分が消えるため）。 */
    if (this.ev > b.evMax) {
      b.evMax = this.ev;
      b.esPt = { t: this.tc, v: V[LV], p: P[LV], ptm: ptm, vOther: V[RV], act: this.ev,
        ees: x > 1 ? ptm / x : 0 };
      b.rvEsPt = { t: this.tc, v: V[RV], p: P[RV], ptm: P[RV] - this.pit - this.pperi,
        vOther: V[LV], act: this.ev, ees: xr > 1 ? (P[RV] - this.pit - this.pperi) / xr : 0 };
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
        w.paw.push(this.paw); w.pit.push(this.pit); w.pperi.push(this.pperi);
        w.vsept.push(this.vsept);
        w.vIabp.push(this.vIabp);
      }
    }
    // 換気の表示用
    var rm = this._respMark;
    if (this.paw > rm.pawMax) rm.pawMax = this.paw;
    if (this.paw < rm.pawMin) rm.pawMin = this.paw;
    if (this.palv < rm.palvMin) rm.palvMin = this.palv;
    if (this.palv > rm.palvMax) rm.palvMax = this.palv;

    // ---- 反射（利得は effective() で掛ける。ここでは成分ごとの出力を動かすだけ）
    // 4 つの成分は同じ向かう先 target へ、それぞれの時定数で近づく（REFLEX_TAU）。
    // 反射を切ったときは、それぞれの時定数で 0 へ戻る（効き目は利得 0 で既に消えている）。
    this.mapEma += (P[AS] - this.mapEma) * dt / 1.5;
    var rgo;
    if (this.reflexGain() > 0) {
      var tgt = this.reflexTargetMap();
      rgo = clamp((tgt - this.mapEma) / 20, -0.6, 1);
    } else {
      this._capturedMap = null;
      rgo = 0;
    }
    if (rgo !== 0 || this.s !== 0 || this.sRes !== 0 || this.sCon !== 0 || this.sVen !== 0) {
      this.s += (rgo - this.s) * dt / REFLEX_TAU.hr;
      this.sRes += (rgo - this.sRes) * dt / REFLEX_TAU.res;
      this.sCon += (rgo - this.sCon) * dt / REFLEX_TAU.con;
      this.sVen += (rgo - this.sVen) * dt / REFLEX_TAU.ven;
      if (rgo === 0) {
        if (Math.abs(this.s) < 1e-4) this.s = 0;
        if (Math.abs(this.sRes) < 1e-4) this.sRes = 0;
        if (Math.abs(this.sCon) < 1e-4) this.sCon = 0;
        if (Math.abs(this.sVen) < 1e-4) this.sVen = 0;
      }
    }

    this.t += dt; this.tc += dt; this.tResp += dt;

    // 心室が収縮を始める直前の圧と容量を「拡張末期」とする
    var tav = 0.14 * Math.sqrt(this.T / 0.857);
    if (!b.edSet && this.tc >= tav) {
      b.edSet = true; b.edp = P[LV]; b.edv = V[LV]; b.rvEdp = P[RV]; b.vsEd = this.vsept;
      // 図に打つための「同じ時点の圧と容量」の組（経壁圧も添える）
      b.edPt = { t: this.tc, v: V[LV], p: P[LV], ptm: P[LV] - this.pit - this.pperi };
      b.rvEdPt = { t: this.tc, v: V[RV], p: P[RV], ptm: P[RV] - this.pit - this.pperi };
    }

    // ---- 呼吸周期の区切り（拍の区切りより先に見る）
    var Tr = 60 / this.e.rr, Ti = Tr * this.e.tiFrac;
    if (!rm.plateauSet && this.tResp >= Ti) { rm.plateauSet = true; rm.plateau = this.palv; }
    if (this.tResp >= Tr) {
      this.tResp -= Tr;
      var peep = this._peep(this.e);
      // 自発呼吸では「プラトー圧」「駆動圧」は意味を持たないので null にする
      // （気道の入口の圧は持続陽圧のままで、吸気の圧は患者の呼吸筋が作るため）。
      var sp = this.e.vent === 'spont';
      this.vent = {
        mode: this.e.vent, spont: sp,
        peak: rm.pawMax, plateau: sp ? null : rm.plateau, peepSet: peep,
        peepTotal: this.palv, peepI: Math.max(0, this.palv - peep),
        driving: sp ? null : rm.plateau - this.palv, vt: this.e.vt, rr: this.e.rr,
        crs: this._crs(this.e), pl: this.VL / this.e.cl,
        // 1 呼吸のあいだの気道内圧・肺胞の圧の振れ（cmH2O）
        pawMin: rm.pawMin, palvMin: rm.palvMin, palvMax: rm.palvMax,
        // 肺に溜まった気量から来る内因性 PEEP（cmH2O。自発呼吸でも読める）
        trapped: Math.max(0, (this.VL - this._vpeep(this.e)) / this._crs(this.e))
      };
      rm.pawMax = -1e9; rm.pawMin = 1e9; rm.palvMin = 1e9; rm.palvMax = -1e9;
      rm.plateauSet = false;
      this._cyc.resp++;
    }

    // ---- 拍の区切り
    var beatEnd = this.tc >= this.T;
    if (beatEnd) {
      this._endBeat();
      this.tc -= this.T;
      this.e = this.effective(true);
      this.Tprev = this.T;               // 終わった拍の長さを控える（D1）
      this.T = this._nextPeriod();
      this._startBeat();
      if (!this._checkFinite()) return true;
      this._snapSafe();
    } else {
      // 拍の途中でも、心拍数以外の変更はすぐ効かせる
      var hrKeep = this.e.hr;
      this.e = this.effective(true);
      this.e.hr = hrKeep;
    }

    // ---- 周期平均の区切り
    // 圧も容量も拍の中で大きく動くので、平均の窓は必ず「拍の切れ目から拍の切れ目まで」にする。
    // 換気があるときは、呼吸 1 周期（拍が足りなければその整数倍）にいちばん近い拍数で閉じる。
    // 無呼吸では 1 拍を 1 周期とみなす。
    // 最初の 1 拍だけは、周期の長さを待たずに周期平均を作っておく
    // （画面が sim.cycle を読むときに中身が無い状態を作らないため）。
    if (beatEnd && (this._cyc.beats >= this._cycNb || !this.cycle)) this._endCycle();
    return true;
  };

  /* 反射の目標の平均動脈圧（mmHg）。
   * `reflexSet` があればそれ、無ければ `mapSet`、どちらも null なら
   * 「反射を入れた瞬間の平均動脈圧」を目標にする。 */
  Sim.prototype.reflexTargetMap = function () {
    var p = this.p;
    if (p.reflexSet != null && isFinite(p.reflexSet)) return p.reflexSet;
    if (p.mapSet != null && isFinite(p.mapSet)) return p.mapSet;
    if (this._capturedMap == null) this._capturedMap = this.mapEma;
    return this._capturedMap;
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

  /* 拍の終わりの点検。非数・無限大・負の容量だけでなく、
   * 「生理学的にありえない桁の圧」（|P| > PMAX ＝ 1 万 mmHg）も破綻とみなす。
   * 有限でも桁外れの値が画面に出るのを防ぐため（独立検証 F1）。 */
  Sim.prototype._checkFinite = function () {
    var i, bad = false, why = '状態に非数または負の容量が出たため、直前の健全な状態に戻しました';
    if (!finite(this.VL) || !finite(this.s) || !finite(this.sRes) || !finite(this.sCon) ||
      !finite(this.sVen) || !finite(this.mapEma)) bad = true;
    for (i = 0; i < NS && !bad; i++) if (!finite(this.V[i]) || this.V[i] < -1e-6) bad = true;
    if (!bad) {
      for (i = 0; i < NS; i++) {
        if (!finite(this.P[i]) || Math.abs(this.P[i]) > PMAX) {
          bad = true;
          why = '圧が生理学的にありえない大きさ（1 万 mmHg 超）になったため、直前の健全な状態に戻しました';
          break;
        }
      }
    }
    if (bad) { this._restoreSafe(why); return false; }
    return true;
  };

  // ---------------------------------------------------------------- 進める

  /* 秒数ぶん進める。
   * 刻みで割り切れない端数は次回へ持ち越すので、1 コマ（1/60 秒）ずつ呼び続けても
   * 経過時間がずれない（第 1 版の F11 の 2 つめ）。実際に進んだ秒数は sim.advanced に入る。 */
  Sim.prototype.advance = function (seconds, dt, onStep) {
    dt = (finite(dt) && dt > 0) ? dt : 0.001;
    if (!(seconds > 0)) { this.advanced = 0; return this.lastBeat; }
    var total = seconds + (this._dtCarry || 0);
    var n = Math.floor(total / dt + 1e-9);
    this._dtCarry = total - n * dt;
    for (var i = 0; i < n; i++) { this.step(dt); if (onStep) onStep(this, i); }
    this.advanced = n * dt;
    return this.lastBeat;
  };

  // 擬似乱数を種から始め直す（心房細動で同じ拍の並びを繰り返し測るのに使う）
  Sim.prototype.reseed = function (seed) {
    this.rngSeed = (seed != null ? seed : this.p.seed) >>> 0;
    this.rngA = this.rngSeed || 1;
    return this;
  };

  /* 反射がいまどれだけ働いているか（画面に出すため）。
   * 倍率・加算は成分ごとの実際の出力から作る（effective() で掛けている値と同じ）。
   * `s` は心拍数の成分（＝ `sHr`。第 2 段までの名前を残してある）。
   * `go` は 4 成分が向かう先（いまの目標と平均動脈圧の差から決まる値）。 */
  Sim.prototype.reflexOutputs = function () {
    var g = this.reflexGain();
    var sh = this.s || 0, sr = this.sRes || 0, sc = this.sCon || 0, sv = this.sVen || 0;
    var tgt = g > 0 ? this.reflexTargetMap() : null;
    return {
      gain: g, s: sh, sHr: sh, sRes: sr, sCon: sc, sVen: sv, mapEma: this.mapEma,
      target: tgt,
      go: g > 0 ? clamp((tgt - this.mapEma) / 20, -0.6, 1) : 0,
      tau: { hr: REFLEX_TAU.hr, res: REFLEX_TAU.res, con: REFLEX_TAU.con, ven: REFLEX_TAU.ven },
      // 心拍数の倍率（上がる側 0.9・下がる側 0.5。E3）。180/分 の上限を当てたあとの実際の倍率（F2）
      hrMul: hrReflexMulCapped(this._hrPreReflex, g, sh),
      hrMax: REFLEX_HR_MAX,            // 反射だけで上げられる心拍数の上限（/分。F2）
      rasMul: 1 + 0.6 * g * sr,        // 体血管抵抗の倍率
      eesMul: 1 + 0.4 * g * sc,        // 収縮性（自由壁のエラスタンス）の倍率
      vuAdd: -700 * g * sv             // 無負荷血液量への加算（mL。負なら動員）
    };
  };

  // ---------------------------------------------------------------- 落ち着いたかの判定

  /* 「落ち着いているか」の判定は、この節の 2 つの関数だけで行う（第 4 回の修正 D2）。
   *   _steadyMaterial  周期平均を作るたび（_endCycle）に判定の材料を作り、cycle.steady に置く
   *   steadyJudge      材料と許容（tol）から、その周期が「落ち着いている」かを決める
   * settle()・settleJob()・掃引の各点（equilibrium.js）・画面の「変化の途中」の札は、
   * どれもこの 2 つを使う。式は ARCHITECTURE.md の 9.2 に書いた。 */

  var STEADY_TOL = 0.002;      // 既定の許容（流量の相対値。settle の既定と同じ）
  var STEADY_REFLEX = 0.01;    // 反射の成分の「残りの動き」の許容（出力の単位。−0.6〜1。第 3 回の C1 と同じ）
  var STEADY_AF_N = 3;         // 心房細動で比べる周期の数（直近 3 周期と、その前の 3 周期）

  function now() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  Sim.prototype._steadyMaterial = function (cy, c) {
    var e = this.e, dur = cy.dur > 0 ? cy.dur : 1, i;
    var sNow = [this.s || 0, this.sRes || 0, this.sCon || 0, this.sVen || 0];
    var drift = this._stPrevCo != null ? Math.abs(cy.co - this._stPrevCo) : null;
    /* 反射の成分の残りの動き：指数の近づき方なので
     *   残り ≒ 1 周期の動き × 時定数 ÷ 周期の長さ（4 成分の最大） */
    var remain = null;
    if (this._stPrevS) {
      remain = 0;
      for (i = 0; i < 4; i++) {
        var r = Math.abs(sNow[i] - this._stPrevS[i]) * REFLEX_TAUS[i] / dur;
        if (r > remain) remain = r;
      }
    }
    /* 換気があるとき：周期（呼吸 1 回にいちばん近い拍数）の長さが呼吸の周期と
     * ぴったり合わないぶん、周期平均は呼吸の位相によって揺れる。
     * 隣の周期との差のうち、この揺れで説明できる大きさ（上限の見積もり）：
     *   allow ＝ ずれ（|周期の長さ − k × 呼吸の周期| ÷ 周期の長さ）× 周期の中の拍ごとの流量の幅
     * 無呼吸（1 拍 ＝ 1 周期）では 0。 */
    var allow = 0, mis = 0, coRange = 0;
    if (e.vent !== 'none' && !e.disconnect && c && c.beats >= 2 && c.coMax > c.coMin) {
      var Tr = 60 / e.rr, kk = Math.max(1, Math.round(dur / Tr));
      mis = Math.abs(dur - kk * Tr) / dur;
      coRange = c.coMax - c.coMin;
      allow = mis * coRange;
    }
    // 心房細動用：直近 6 周期の流量
    var hist = this._stHist;
    hist.push(cy.co);
    while (hist.length > 2 * STEADY_AF_N) hist.shift();
    var af = null;
    if (e.rhythm === 'af' && hist.length >= 2 * STEADY_AF_N) {
      var m0 = 0, m1 = 0, v0 = 0, v1 = 0, n = STEADY_AF_N;
      for (i = 0; i < n; i++) { m0 += hist[i]; m1 += hist[n + i]; }
      m0 /= n; m1 /= n;
      for (i = 0; i < n; i++) { v0 += (hist[i] - m0) * (hist[i] - m0); v1 += (hist[n + i] - m1) * (hist[n + i] - m1); }
      // 2 つの組の中の散らばり（組の中だけで測るので、ゆっくりした傾きは散らばりに入らない）
      var sd = Math.sqrt((v0 + v1) / (2 * (n - 1)));
      af = { diff: Math.abs(m1 - m0), se: sd * Math.sqrt(2 / n), mean: m1 };
    }
    this._stPrevCo = cy.co; this._stPrevS = sNow;
    var mat = {
      drift: drift, reflexRemain: remain, reflexOn: this.reflexGain() > 0,
      allow: allow, mismatch: mis, coRange: coRange, co: cy.co,
      method: e.rhythm === 'af' ? 'af' : 'cycle', af: af
    };
    var j = steadyJudge(mat, STEADY_TOL);
    mat.ok = j.ok; mat.flowOk = j.flowOk; mat.reflexOk = j.reflexOk; mat.tolAbs = j.tolAbs; mat.measure = j.measure;
    this._stStreak = j.ok ? this._stStreak + 1 : 0;
    mat.streak = this._stStreak;
    return mat;
  };

  /* 材料 mat と許容 tol（流量の相対値）から、その周期が落ち着いているかを決める。
   *   洞調律など（method 'cycle'）：
   *     隣の周期との流量の差 drift ＜ tol × max(流量, 0.5) ＋ allow（換気の位相のぶん）
   *   心房細動（method 'af'）：
   *     |直近 3 周期の平均 − その前の 3 周期の平均| ＜ tol × max(流量, 0.5) ＋ 2 × 標準誤差
   *     （標準誤差は 2 つの組の中の散らばりから。拍ごとのばらつきで揺れる幅を許す）
   *   どちらも、反射が入っていれば「反射の成分の残りの動き ≦ 0.01」も要る（第 3 回の C1 と同じ）。
   *   （利得を掛けて緩める案は、血液量の少ない状態で無負荷血液量の残り数 mL が平均動脈圧を 0.8% 動かす
   *   ことがあったので採らなかった。）
   * 戻り値 { ok（両方とも満たす）, flowOk（流量の条件）, reflexOk（反射の条件。反射なしなら true）,
   *          tolAbs（流量の許容。L/分）, measure（比べた差。L/分） } */
  function steadyJudge(mat, tol) {
    var base = tol * Math.max(mat.co, 0.5), tolAbs = null, measure = null, flowOk = false;
    if (mat.method === 'af') {
      if (mat.af) { tolAbs = base + 2 * mat.af.se; measure = mat.af.diff; }
    } else if (mat.drift != null) {
      tolAbs = base + mat.allow; measure = mat.drift;
    }
    if (measure != null) flowOk = measure < tolAbs;
    var reflexOk = !mat.reflexOn || (mat.reflexRemain != null && mat.reflexRemain <= STEADY_REFLEX);
    return { ok: flowOk && reflexOk, flowOk: flowOk, reflexOk: reflexOk, tolAbs: tolAbs, measure: measure };
  }
  Sim.steadyJudge = steadyJudge;

  /* 何周期続けて満たしたら「落ち着いた」とするか。
   *   無呼吸（1 拍 ＝ 1 周期）：3 周期（第 3 回までと同じ）
   *   換気あり（1 周期 ＝ 呼吸 1 回ぶん、数拍〜十数拍）：PPV_WIN − 1 ＝ 3 周期。
   *     脈圧変動・1 回拍出量変動は直近 4 周期の平均なので、隣どうしの差が 3 回続けて小さければ、
   *     平均に入る 4 周期すべてが落ち着いた周期になる（2 回だと、落ち着く前の周期（変化の直後は
   *     30〜50% になる）が平均に残り、表示の値が高く出ることがあった）。
   *   心房細動：直近 6 周期を使う判定なので 1 回 */
  function steadyNeed(mat, cy) {
    if (mat.method === 'af') return 1;
    return (cy && cy.beats >= 2) ? PPV_WIN - 1 : 3;
  }
  Sim.steadyNeed = steadyNeed;

  /* 落ち着くまで進める仕事を、小分けに進められる形で作る（第 4 回の修正 D2）。
   *   var job = sim.settleJob({ maxBeats: 200, dt: 0.001, tol: 0.002 });   // どれも省略可
   *   function tick() { var r = job.step(8); draw(r.ratio); if (!r.done) requestAnimationFrame(tick); }
   * opts の既定は settle() と同じ（maxBeats は反射か心房細動があれば「200 拍と、いまの心拍数で
   * 120 秒ぶんの拍数の、大きいほう」・無ければ 80 拍、dt 0.001 秒、tol 0.002）。
   * 既定のときは心拍数が変われば上限も見直すので、`job.maxBeats` は進むにつれて増えることがある。
   * step(msBudget)：時計で msBudget ミリ秒ほど進めたら戻る（時刻は 64 ステップに 1 回だけ読む）。
   *   省略・Infinity なら最後まで進める。戻り値は job 自身で、次の項目が読める：
   *     done（終わったか）、converged（落ち着いたと判定したか）、beats（始めてから進めた拍数）、
   *     ratio（進み具合の目安 0〜1。後戻りしない）、reason（'steady'・'maxBeats'・'maxSteps'。
   *     終わるまでは null）、drift（最後に比べた流量の差。L/分）、cycles（始めてから閉じた周期の数）。
   *   終わったら sim.settleInfo に結果を置く（settle() と同じ形）。
   * 判定は、周期が閉じるたびに cycle.steady の材料を steadyJudge(材料, tol) にかけて行う。
   * 続けて満たす回数は steadyNeed（無呼吸 3 周期・換気あり 3 周期・心房細動 1 回。心房細動は
   * 始めてから 6 周期は待つ）。 */
  Sim.prototype.settleJob = function (opts) {
    opts = opts || {};
    var sim = this;
    var dt = opts.dt || 0.001;
    /* 既定の拍数の上限：反射があるとき（遅い成分が落ち着くまで 60〜80 秒）と心房細動のとき
     * （判定に 24 拍 × 6 周期 ＝ 144 拍以上が要る）は「200 拍と、いまの心拍数で 120 秒ぶんの
     * 拍数の、大きいほう」、それ以外は 80 拍（第 5 回の修正 F3）。
     * 拍数ではなく時間で決めるのは、頻脈の状態（反射で 138/分 になる段では 218 拍かかった）でも
     * 落ち着くまで待てるようにするため。上限に達する前に落ち着けばそこで止まるので、
     * ほかの状態の所要時間は変わらない。
     * 調律と心拍数は `this.e` ではなく、いまのつまみと上乗せから作り直した値で見る
     * （`sim.set('rhythm','af')` の直後は `this.e` がまだ古いため）。 */
    var ef = this.effective();
    var slow = this.reflexGain() > 0 || ef.rhythm === 'af';
    var maxBeats = opts.maxBeats || (slow ? 200 : 80);
    var dyn = !opts.maxBeats && slow;      // 既定（時間で決める）かどうか
    var tol = opts.tol || STEADY_TOL;
    var start = this.beatCount, nc = this.cycleCount, guard = 0, ncyc = 0, stable = 0;
    /* いまの心拍数で 120 秒ぶんの拍数（既定のときだけ。心拍数は進むにつれて変わるので
     * 拍ごとに見直す）。 */
    function beatLimit() {
      if (!dyn) return maxBeats;
      var hr = sim.e.hr;
      var byTime = (hr > 0 && isFinite(hr)) ? Math.ceil(120 * hr / 60) : 0;
      return byTime > maxBeats ? byTime : maxBeats;
    }
    var maxSteps = Math.ceil(beatLimit() * 3.2 / dt);
    var drift = Infinity, motion = 0;
    var job = {
      done: false, converged: false, beats: 0, ratio: 0, reason: null, drift: null, cycles: 0,
      maxBeats: beatLimit(), dt: dt, tol: tol,
      step: function (msBudget) {
        if (job.done) return job;
        var timed = msBudget != null && isFinite(msBudget);
        var t1 = timed ? now() : 0, k = 0, stop = false;
        while (!stop) {
          // 既定のときは心拍数の変化に合わせて上限を見直す（F3）
          var lim = beatLimit();
          if (lim > job.maxBeats) { job.maxBeats = lim; maxSteps = Math.ceil(lim * 3.2 / dt); }
          if (!(sim.beatCount - start < lim && guard++ < maxSteps)) {
            finish(sim.beatCount - start >= lim ? 'maxBeats' : 'maxSteps');
            break;
          }
          sim.step(dt);
          if (sim.cycleCount !== nc) {
            nc = sim.cycleCount; ncyc++;
            if (onCycle()) { finish('steady'); break; }
          }
          if (timed && (++k & 63) === 0 && now() - t1 >= msBudget) stop = true;
        }
        job.beats = sim.beatCount - start;
        if (!job.done) job.ratio = Math.max(job.ratio, Math.min(0.99, Math.max(job.beats / job.maxBeats, motion)));
        return job;
      }
    };
    // 周期が閉じたときの判定。落ち着いたら true
    function onCycle() {
      var mat = sim.cycle.steady, af = mat.method === 'af';
      var need = steadyNeed(mat, sim.cycle);
      /* 始めてから最初の周期は比べる相手が「始める前」の周期なので数えない
       * （第 3 回までの settle と同じ）。心房細動は 6 周期そろうまで待つ。 */
      var j = (ncyc >= (af ? 2 * STEADY_AF_N : 2)) ? steadyJudge(mat, tol) : { ok: false, flowOk: false, reflexOk: false, measure: null };
      if (j.measure != null) drift = j.measure;
      /* 流量の条件は need 周期続けて（＝ 過去の周期が落ち着いていたか）、
       * 反射の条件はいまの周期で（＝ これから残っている動きが小さいか）満たせばよい。 */
      stable = j.flowOk ? stable + 1 : 0;
      // 進み具合の目安：残りの動きが許容にどれだけ近いか（対数で 0〜0.9）＋ 続けて満たした回数
      var q = 0;
      if (j.measure != null && j.tolAbs > 0) {
        var x = Math.max(j.measure / j.tolAbs, 1);
        if (mat.reflexOn && mat.reflexRemain != null) x = Math.max(x, mat.reflexRemain / STEADY_REFLEX);
        q = 0.9 / (1 + Math.log(x) / Math.log(10));
      }
      motion = Math.max(motion, q + 0.1 * Math.min(stable, need) / need);
      return stable >= need && j.reflexOk;
    }
    function finish(reason) {
      job.done = true;
      job.converged = reason === 'steady';
      job.reason = reason;
      job.beats = sim.beatCount - start;
      job.cycles = ncyc;
      job.drift = isFinite(drift) ? drift : null;
      job.ratio = 1;
      // 落ち着いたかどうかを残す（第 1 版の F12：黙って過渡の状態を返さない）
      sim.settleInfo = {
        converged: job.converged, beats: job.beats, drift: job.drift, tol: tol, reason: reason
      };
    }
    return job;
  };

  /* 定常状態になるまで進める（settleJob を最後まで回すだけ。判定の式は上の 1 か所）。
   * 換気中は呼吸 1 周期の平均の流量で、無呼吸では 1 拍ごとの流量で落ち着きを判定する。
   * 反射が入っているときは、いちばん遅い成分（無負荷血液量。時定数 20 秒）が
   * 落ち着くまでに 60〜80 秒かかるので、既定の maxBeats を「200 拍と、いまの心拍数で 120 秒ぶんの
   * 拍数の、大きいほう」にする（心房細動も同じ。明示すればその値。第 5 回の修正 F3）。 */
  Sim.prototype.settle = function (maxBeats, dt, tol) {
    this.settleJob({ maxBeats: maxBeats, dt: dt, tol: tol }).step();
    return this.lastBeat;
  };


  // ---------------------------------------------------------------- 補助

  Sim.prototype.totalVolume = function () {
    var s = 0; for (var i = 0; i < NS; i++) s += this.V[i]; return s;
  };

  /* 心臓を止めて全体の圧がそろったと仮定したときの圧（平均循環充満圧、mmHg）。
   * モデルの式どおりに解く（第 1 版の F16・独立検証 F8）：
   *   体循環の血管 V ＝ C·P（胸腔の外）
   *   肺の血管     V ＝ C·(P − 胸腔内圧)
   *   心腔         経壁圧 ＝ P − 胸腔内圧 − 心嚢内圧 で、受動の圧容積関係から容量を逆に解く
   *   心嚢内圧は 4 心腔の容量 ＋ 心嚢液で決まるので、内側で繰り返して解く
   * 返すのは**絶対圧**。胸腔内圧（PEEP・自発呼吸）と心膜・心嚢液を含む。 */
  Sim.prototype.meanFillingPressure = function () {
    var e = this.e, sbv = this.totalVolume(), pit = this.pit;
    var periBase = 1 - Math.exp(-e.periV0 / e.periPhi);
    // 経壁圧 t のときの心腔の容量（受動の圧容積関係 P ＝ a(exp(b(V−v0))−1) の逆）
    function chVol(t, v0, a, b) {
      var x = t / a + 1;
      if (!(x > 1e-9)) x = 1e-9;
      var v = v0 + Math.log(x) / b;
      return v > 0 ? v : 0;
    }
    function vol(P) {
      var pperi = 0, i, vh = 0, t, pn;
      for (i = 0; i < 60; i++) {
        t = P - pit - pperi;
        vh = chVol(t, e.v0Lv, e.aLv, e.bLv * e.stiffLv) + chVol(t, e.v0Rv, e.aRv, e.bRv * e.stiffRv) +
          chVol(t, e.v0La, e.aLa, e.bLa) + chVol(t, e.v0Ra, e.aRa, e.bRa);
        pn = passP(1, 1 / e.periPhi, vh + e.effusion - e.periV0, PERI_SOFT) + periBase;
        if (!(pn > 0)) pn = 0;
        if (Math.abs(pn - pperi) < 1e-9) { pperi = pn; break; }
        pperi += 0.5 * (pn - pperi);          // 緩めて繰り返す（振動を防ぐため）
      }
      return (e.cas + e.cvs) * P + (e.cap + e.cvp) * (P - pit) + vh;
    }
    var lo = pit - 20, hi = 400;
    for (var i = 0; i < 80; i++) { var mid = (lo + hi) / 2; if (vol(mid) > sbv) hi = mid; else lo = mid; }
    return (lo + hi) / 2;
  };

  /* 体循環だけの平均充満圧（mmHg）。体動脈と体静脈の血液量 ÷ コンプライアンスの和。
   * 古典的な図の縦の切片に当たる量で、`lastBeat.pmsfSys` と同じ定義。 */
  Sim.prototype.meanFillingPressureSys = function () {
    var e = this.e, m = this.cycle;
    var v = (m && m.vMean) ? (m.vMean[AS] + m.vMean[VS]) : (this.V[AS] + this.V[VS]);
    return v / (e.cas + e.cvs);
  };

  /* 時刻と拍・周期の番号を付け替える（第 5 回の修正 F4）。
   *   sim.rebaseClock({ t: 123.4, beatCount: 456, cycleCount: 78 });   // どれも省略可
   * 控えから作り直した計算（`Sim.fromSnapshot`）で、経過の図の時間と拍の番号を
   * 前の計算から続けるための公式の入口。内部の名前（`beat.t0`・`_cyc.t0`）を
   * 外から触らなくて済むようにしてある。
   * 付け替えても、そのあとの波形（圧・容量・換気の位相・乱数の列）は、付け替えない場合と
   * **時刻の平行移動を除いて完全に一致する**：換気の位相は経過時間 `t` ではなく
   * 呼吸周期の中の時間 `tResp`（別に持っている）で決まり、拍の中の位相も `tc` で決まり、
   * 乱数は種と進んだ状態で決まるため。
   * 進行中の拍・周期の集計の基準の時刻と、直近の拍・周期の時刻も同じだけずらす
   * （時間の座標をそろえるため）。拍の長さ・容量・圧などの中身は変えない。 */
  Sim.prototype.rebaseClock = function (o) {
    o = o || {};
    if (o.t != null) {
      if (!finite(o.t)) throw new Error('rebaseClock の t が数ではありません');
      var d = o.t - this.t;
      this.t = o.t;
      if (this.beat && finite(this.beat.t0)) this.beat.t0 += d;
      if (this._cyc && finite(this._cyc.t0)) this._cyc.t0 += d;
      if (this.lastBeat && finite(this.lastBeat.t)) this.lastBeat.t += d;
      if (this.cycle && finite(this.cycle.t)) this.cycle.t += d;
    }
    if (o.beatCount != null) {
      if (!finite(o.beatCount)) throw new Error('rebaseClock の beatCount が数ではありません');
      this.beatCount = Math.round(o.beatCount);
    }
    if (o.cycleCount != null) {
      if (!finite(o.cycleCount)) throw new Error('rebaseClock の cycleCount が数ではありません');
      this.cycleCount = Math.round(o.cycleCount);
    }
    return this;
  };

  // いまの状態をそのまま持つ複製（掃引や記録に使う）
  Sim.prototype.copy = function () {
    return Sim.fromSnapshot(this.snapshot(), this.trace);
  };

  /* Worker とのやり取り用（構造化複製できる素のオブジェクト）。
   * 状態量のほかに、いま進んでいる拍の長さ `T`・擬似乱数の進んだ状態 `rngA`・
   * 直近の弁の流量の符号・脈圧変動の履歴も入れる（独立検証 F4・第 1 版の F14）。
   * 拍や周期の「途中までの集計」は入らない（往復の直後は集計がやり直しになる）。 */
  Sim.prototype.snapshot = function () {
    return {
      p: clone(this.p), mods: JSON.parse(JSON.stringify(this.mods)),
      V: Array.prototype.slice.call(this.V), VL: this.VL,
      tc: this.tc, tResp: this.tResp, s: this.s, mapEma: this.mapEma, seed: this.rngSeed,
      sRes: this.sRes, sCon: this.sCon, sVen: this.sVen,
      T: this.T, Tprev: this.Tprev, rngA: this.rngA, capturedMap: this._capturedMap,
      qSign: { av: this._qav, mv: this._qmv, tv: this._qtv, pv: this._qpv },
      ppvHist: this._ppvHist.slice(), svvHist: this._svvHist.slice(),
      ppv: this.ppv, svv: this.svv, ppvRaw: this.ppvRaw, svvRaw: this.svvRaw,
      dtCarry: this._dtCarry || 0
    };
  };

  Sim.fromSnapshot = function (snap, trace) {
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
    // 反射の成分ごとの出力。第 2 段までの snapshot（s 1 つだけ）は、4 成分とも s として読む
    s.sRes = finite(snap.sRes) ? snap.sRes : s.s;
    s.sCon = finite(snap.sCon) ? snap.sCon : s.s;
    s.sVen = finite(snap.sVen) ? snap.sVen : s.s;
    s.mapEma = snap.mapEma != null ? snap.mapEma : (s.p.mapSet != null ? s.p.mapSet : 90);
    s.rngSeed = (snap.seed || s.p.seed) >>> 0;
    s.rngA = finite(snap.rngA) ? (snap.rngA >>> 0) : (s.rngSeed || 1);
    s.rng = makeRng(s);
    s._capturedMap = snap.capturedMap != null ? snap.capturedMap : null;
    if (trace != null) s.trace = !!trace;
    s.e = s.effective();
    // いま進んでいる拍の長さを復元する（心房細動では拍ごとに違うため）
    s.T = finite(snap.T) && snap.T > 0 ? snap.T : 60 / s.e.hr;
    // 前の拍の長さ（D1）。古い snapshot に無ければ、いまの拍と同じ長さとして扱う
    s.Tprev = finite(snap.Tprev) && snap.Tprev > 0 ? snap.Tprev : s.T;
    if (snap.qSign) {
      if (finite(snap.qSign.av)) s._qav = snap.qSign.av;
      if (finite(snap.qSign.mv)) s._qmv = snap.qSign.mv;
      if (finite(snap.qSign.tv)) s._qtv = snap.qSign.tv;
      if (finite(snap.qSign.pv)) s._qpv = snap.qSign.pv;
    }
    if (snap.ppvHist) s._ppvHist = snap.ppvHist.slice();
    if (snap.svvHist) s._svvHist = snap.svvHist.slice();
    if (finite(snap.ppv)) s.ppv = snap.ppv;
    if (finite(snap.svv)) s.svv = snap.svv;
    if (finite(snap.ppvRaw)) s.ppvRaw = snap.ppvRaw;
    if (finite(snap.svvRaw)) s.svvRaw = snap.svvRaw;
    s._dtCarry = finite(snap.dtCarry) ? snap.dtCarry : 0;
    s.sbvApplied = s.totalVolume();
    s._startBeat(); s._startCycle(); s._snapSafe();
    return s;
  };

  return Sim;
});
