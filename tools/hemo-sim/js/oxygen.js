/* 酸素の需給（運搬量・消費量・摂取率・混合静脈血酸素飽和度）
 *
 * 単位：ヘモグロビン g/dL、飽和度 %、酸素含量 mL/dL、流量 L/分、
 *       酸素運搬量・消費量 mL/分、酸素分圧 mmHg。
 *
 * 出典（抄録または本文で確認したもの）
 *  - 酸素解離曲線の式（飽和度と酸素分圧の相互変換）：
 *      Severinghaus JW. Simple, accurate equations for human blood O2 dissociation
 *      computations. J Appl Physiol 1979;46(3):599-602. doi:10.1152/jappl.1979.46.3.599
 *      S  = 1 / (23400/(P^3 + 150P) + 1)
 *      lnP = 0.385·ln(1/S − 1)^(−1) + 3.32 − 1/(72S) − 0.17·S^6
 *      標準条件（pH 7.40・37 ℃）の曲線で、飽和度の誤差は ±0.0055 以内（抄録）。
 *  - 酸素摂取率の境目 0.6：Ronco JJ ら JAMA 1993;270:1724-30（PMID 8411504）。
 *      生命維持の中止中にひとりずつ求めた臨界の酸素摂取率は 0.61 ± 0.05（敗血症）・
 *      0.59 ± 0.16（非敗血症）、最大の摂取率は 0.74 ± 0.08・0.80 ± 0.11、
 *      臨界の酸素運搬量は 3.8 ± 1.5・4.5 ± 1.3 mL/分/kg。
 *  - 混合静脈血酸素飽和度の正常範囲 65〜75%（Crit Care 2011 の総説、本文で確認）。
 * モデルの仮定（この実装で決めた扱い。上の出典そのものではない）
 *  - 境目より下では「摂取率が境目の値のまま、消費量が運搬量に比例する」とする。
 *    実際には摂取率は最大値（0.74〜0.80）までさらに上がる。
 *  - ヘモグロビン 1 g が結びつける酸素の量 1.34 mL/g（臨床で多用。理論値は 1.39、
 *    論文によっては 1.36）。出典は確認していない。
 *  - 血漿に溶ける酸素 0.003 mL/dL/mmHg（出典は確認していない）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HemoO2 = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONST = {
    // 出典を確認したもの
    severinghaus: {
      doi: '10.1152/jappl.1979.46.3.599',
      cite: 'Severinghaus JW. J Appl Physiol 1979;46:599-602',
      satError: 0.0055     // 飽和度の誤差の上限（抄録）
    },
    ronco: {
      pmid: '8411504',
      cite: 'Ronco JJ et al. JAMA 1993;270:1724-30',
      erCritSepsis: 0.61, erCritNonSepsis: 0.59,   // 臨界の酸素摂取率（平均）
      erMaxSepsis: 0.74, erMaxNonSepsis: 0.80,     // 最大の酸素摂取率（平均）
      do2CritPerKgSepsis: 3.8, do2CritPerKgNonSepsis: 4.5  // 臨界の酸素運搬量（mL/分/kg）
    },
    // 麻酔下のヒトの臨界の酸素運搬量（注釈用。Shibutani 1983、二次資料として引用）
    do2CritPerBsa: 330,    // mL/分/m^2
    // 混合静脈血酸素飽和度の正常範囲（%。Crit Care 2011 の総説）
    svo2Normal: [65, 75],
    // モデルの仮定（出典は未確認）
    hufner: 1.34,          // mL O2 / g Hb（臨床で多用。理論値 1.39、論文により 1.36）
    dissolved: 0.003,      // mL O2 / dL / mmHg（モデルの仮定）
    // 酸素摂取率の境目。これを超えると消費量が運搬量に依存する（供給依存）。
    // Ronco 1993 の臨界の酸素摂取率 0.59〜0.61 に合わせて 0.6 とした。
    erMax: 0.6,
    /* 心内膜下の酸素の供給と需要の目安（Hoffman & Buckberg 2014、
     * doi:10.1161/JAHA.113.000285。まとめ役が本文で確認）。
     *   ratioCrit         肥大のない心臓で、拡張期圧時間係数 ÷ 収縮期圧時間係数 が
     *                     これを下回ると心内膜下虚血の可能性が高い
     *   ratioCritHyper    心肥大・拡大が強いときの目安
     *   corrCrit          動脈血酸素含量（mL/dL）を掛けた補正値での目安
     *   corrCritHyper     同上（肥大・拡大が強いとき）
     *   rvDog             右室の目安（イヌの実験値。ヒトの値ではない）：
     *                     正常・軽〜中等度の圧負荷・重度の圧負荷 */
    subendo: {
      doi: '10.1161/JAHA.113.000285',
      cite: 'Hoffman JIE, Buckberg GD. J Am Heart Assoc 2014;3:e000285',
      ratioCrit: 0.45, ratioCritHyper: 0.8,
      corrCrit: 9, corrCritHyper: 16,
      rvDog: { normal: 10, moderate: 5.6, severe: 2.4 }
    }
  };

  var DEFAULTS = {
    hb: 14,       // ヘモグロビン（g/dL）
    sao2: 98,     // 動脈血酸素飽和度（%）
    vo2: 250,     // 酸素の需要（mL/分）
    erMax: CONST.erMax
  };

  // 飽和度（0〜1）→ 酸素分圧（mmHg）。Severinghaus 1979 の逆関数。
  function po2FromSat(s) {
    if (!(s > 0)) return 0;
    if (s >= 0.9999) s = 0.9999;
    var inv = 1 / (1 / s - 1);                   // (1/S − 1)^(−1)
    var lnP = 0.385 * Math.log(inv) + 3.32 - 1 / (72 * s) - 0.17 * Math.pow(s, 6);
    var p = Math.exp(lnP);
    return isFinite(p) ? p : 0;
  }

  // 酸素分圧（mmHg）→ 飽和度（0〜1）。Severinghaus 1979。
  function satFromPo2(p) {
    if (!(p > 0)) return 0;
    return 1 / (23400 / (p * p * p + 150 * p) + 1);
  }

  // 酸素含量（mL/dL）
  function content(hb, sat, po2) {
    return CONST.hufner * hb * sat + CONST.dissolved * po2;
  }

  /* 酸素の需給を計算する。
   * opts: { hb, sao2（%）, vo2（mL/分）, erMax }
   * flowLpm: 全身へ流れる量（補助循環を含む、L/分）
   * 戻り値：
   *   cao2  動脈血酸素含量（mL/dL）、pao2 動脈血酸素分圧（mmHg）
   *   do2   酸素運搬量（mL/分）、vo2 実際の消費量、vo2Demand 需要
   *   er    酸素摂取率（0〜1）、cvo2 混合静脈血酸素含量、svo2 混合静脈血酸素飽和度（%）
   *   pvo2  混合静脈血酸素分圧（mmHg）
   *   limited 供給依存かどうか、deficit 不足分（mL/分） */
  function compute(flowLpm, opts) {
    var o = {}, k;
    for (k in DEFAULTS) o[k] = DEFAULTS[k];
    if (opts) for (k in opts) if (opts[k] != null) o[k] = opts[k];
    var hb = Math.max(o.hb, 1);
    var sat = Math.min(Math.max(o.sao2, 1), 100) / 100;
    var flow = Math.max(flowLpm, 0);
    var erMax = Math.min(Math.max(o.erMax, 0.05), 1);

    var pao2 = po2FromSat(sat);
    var cao2 = content(hb, sat, pao2);
    var do2 = flow * cao2 * 10;                   // L/分 × mL/dL × 10 ＝ mL/分

    var demand = Math.max(o.vo2, 0);
    var limited = false, used = demand;
    if (do2 <= 0) { used = 0; limited = demand > 0; }
    else if (demand > erMax * do2) { used = erMax * do2; limited = true; }
    var deficit = demand - used;

    // Fick の式：消費量 ＝ 流量 ×（動脈 − 静脈）の酸素含量
    var cvo2 = flow > 1e-6 ? cao2 - used / (10 * flow) : 0;
    if (cvo2 < 0) cvo2 = 0;
    // 溶存分を差し引いて飽和度を出す（2 回だけ繰り返して分圧と整合させる）
    var svo2 = cvo2 / (CONST.hufner * hb);
    var pvo2 = po2FromSat(Math.min(svo2, 1));
    for (var i = 0; i < 3; i++) {
      svo2 = (cvo2 - CONST.dissolved * pvo2) / (CONST.hufner * hb);
      if (svo2 < 0) svo2 = 0;
      if (svo2 > 1) svo2 = 1;
      pvo2 = po2FromSat(svo2);
    }
    var er = do2 > 0 ? used / do2 : 0;

    return {
      hb: hb, sao2: sat * 100, pao2: pao2, cao2: cao2,
      flow: flow, do2: do2,
      vo2Demand: demand, vo2: used, deficit: deficit, limited: limited,
      er: er, erMax: erMax,
      cvo2: cvo2, svo2: svo2 * 100, pvo2: pvo2,
      // 教育用の目安：運搬量がこの値を下回ると摂取率の上限に当たる（mL/分）
      do2Critical: demand / erMax,
      // 心内膜下の供給と需要（opts.dptiSpti を渡したときだけ。表示用）
      subendo: o.dptiSpti != null ? subendo(o.dptiSpti, cao2, o.hypertrophy) : null
    };
  }

  /* 心内膜下の酸素の供給と需要（表示用）。
   *   ratio      拡張期圧時間係数 ÷ 収縮期圧時間係数（sim の lastBeat.dptiSpti）
   *   cao2       動脈血酸素含量（mL/dL。compute の戻り値の cao2）
   *   hypertrophy 真なら心肥大・拡大が強いときの目安を使う
   * 戻り値：corrected ＝ ratio × cao2（貧血や低酸素で供給側が下がることが見える）、
   * crit・critCorrected ＝ 目安の値、low ＝ 目安を下回っているか。
   * 冠動脈の狭窄・心筋の重さ・壁応力・収縮性は考慮していない（同論文が述べる限界）。 */
  function subendo(ratio, cao2, hypertrophy) {
    var c = CONST.subendo;
    var crit = hypertrophy ? c.ratioCritHyper : c.ratioCrit;
    var critC = hypertrophy ? c.corrCritHyper : c.corrCrit;
    var r = isFinite(ratio) ? ratio : 0;
    var corrected = r * (isFinite(cao2) ? cao2 : 0);
    return {
      ratio: r, cao2: cao2, corrected: corrected,
      crit: crit, critCorrected: critC,
      low: r < crit, lowCorrected: corrected < critC,
      hypertrophy: !!hypertrophy, cite: c.cite
    };
  }

  return {
    compute: compute,
    subendo: subendo,
    content: content,
    po2FromSat: po2FromSat,
    satFromPo2: satFromPo2,
    CONST: CONST,
    DEFAULTS: DEFAULTS
  };
});
