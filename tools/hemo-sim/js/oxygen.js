/* 酸素の需給（運搬量・消費量・摂取率・混合静脈血酸素飽和度）
 *
 * 単位：ヘモグロビン g/dL、飽和度 %、酸素含量 mL/dL、流量 L/分、
 *       酸素運搬量・消費量 mL/分、酸素分圧 mmHg。
 *
 * 出典（PubMed で確認）
 *  - 酸素解離曲線の式（飽和度と酸素分圧の相互変換）：
 *      Severinghaus JW. Simple, accurate equations for human blood O2 dissociation
 *      computations. J Appl Physiol 1979;46(3):599-602. doi:10.1152/jappl.1979.46.3.599
 *      S  = 1 / (23400/(P^3 + 150P) + 1)
 *      lnP = 0.385·ln(1/S − 1)^(−1) + 3.32 − 1/(72S) − 0.17·S^6
 * モデルの仮定（出典を確かめていない値。教育用の目安として置いている）
 *  - ヘモグロビン 1 g が結びつける酸素の量 1.34 mL/g
 *  - 血漿に溶ける酸素 0.003 mL/dL/mmHg
 *  - 酸素摂取率の上限 0.7（これを超えると消費量が運搬量に依存する）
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
      cite: 'Severinghaus JW. J Appl Physiol 1979;46:599-602'
    },
    // モデルの仮定（出典は未確認）
    hufner: 1.34,          // mL O2 / g Hb（モデルの仮定）
    dissolved: 0.003,      // mL O2 / dL / mmHg（モデルの仮定）
    erMax: 0.7             // 酸素摂取率の上限（モデルの仮定）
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
      do2Critical: demand / erMax
    };
  }

  return {
    compute: compute,
    content: content,
    po2FromSat: po2FromSat,
    satFromPo2: satFromPo2,
    CONST: CONST,
    DEFAULTS: DEFAULTS
  };
});
