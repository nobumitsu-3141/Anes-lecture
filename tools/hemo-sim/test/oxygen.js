/* 酸素の需給（仕様 3.3、3.6 の 8） */
'use strict';
module.exports = function (t, u) {
  var O2 = u.O2;

  t.section('酸素解離曲線の式（Severinghaus 1979）');
  [20, 27, 40, 60, 100].forEach(function (p) {
    var s = O2.satFromPo2(p);
    var back = O2.po2FromSat(s);
    t.ok(Math.abs(back - p) / p < 0.02,
      '酸素分圧 ' + p + ' mmHg → 飽和度 ' + (s * 100).toFixed(1) + '% → 戻すと ' + back.toFixed(1) + ' mmHg（2% 以内）');
  });
  // 飽和度が 99% を超えるあたりでは、飽和度から分圧を求める式の精度が落ちる。
  // 曲線がほぼ平らなので、わずかな飽和度の違いが大きな分圧の違いになるため。
  var hiBack = O2.po2FromSat(O2.satFromPo2(150));
  t.log('酸素分圧 150 mmHg の往復：' + hiBack.toFixed(1) + ' mmHg（高い側は曲線が平らで誤差が大きい）');
  t.ok(Math.abs(hiBack - 150) / 150 < 0.08, '酸素分圧 150 mmHg の往復が 8% 以内');
  var p50 = O2.po2FromSat(0.5);
  t.log('飽和度 50% に対応する酸素分圧 ' + p50.toFixed(1) + ' mmHg');
  t.ok(p50 > 25 && p50 < 29, '飽和度 50% の酸素分圧が 25〜29 mmHg（標準の血液の P50）');
  t.ok(O2.satFromPo2(100) > 0.96 && O2.satFromPo2(100) < 0.99, '酸素分圧 100 mmHg で飽和度 96〜99%');

  t.section('出典つきの定数（仕様 3.3、B6）');
  t.log('酸素摂取率の境目 ' + O2.CONST.erMax + '（Ronco 1993 の臨界の酸素摂取率 ' +
    O2.CONST.ronco.erCritNonSepsis + '〜' + O2.CONST.ronco.erCritSepsis + ' に合わせた値）、' +
    'ヘモグロビン 1 g あたり ' + O2.CONST.hufner + ' mL、' +
    '混合静脈血酸素飽和度の正常範囲 ' + O2.CONST.svo2Normal.join('〜') + '%');
  t.near(O2.CONST.erMax, 0.6, 1e-12, '酸素摂取率の境目が 0.6');
  t.near(O2.DEFAULTS.erMax, O2.CONST.erMax, 1e-12, '既定値が定数と同じ');
  t.ok(O2.CONST.ronco.pmid === '8411504' && /Ronco/.test(O2.CONST.ronco.cite),
    '境目の出典（Ronco 1993、PMID 8411504）が定数に入っている');
  t.ok(O2.CONST.erMax >= O2.CONST.ronco.erCritNonSepsis - 0.02 &&
    O2.CONST.erMax <= O2.CONST.ronco.erCritSepsis + 0.02,
    '境目が報告された臨界の酸素摂取率の範囲にある');
  t.ok(O2.CONST.erMax < O2.CONST.ronco.erMaxSepsis,
    '境目は報告された最大の摂取率（' + O2.CONST.ronco.erMaxSepsis + '）より小さい');
  t.near(O2.CONST.hufner, 1.34, 1e-12, 'ヘモグロビン 1 g あたりの酸素結合量が 1.34 mL/g');
  t.ok(O2.CONST.svo2Normal[0] === 65 && O2.CONST.svo2Normal[1] === 75,
    '混合静脈血酸素飽和度の正常範囲が 65〜75%');
  t.ok(O2.CONST.severinghaus.satError === 0.0055, '酸素解離曲線の式の誤差（飽和度 ±0.0055）が入っている');
  t.ok(O2.CONST.do2CritPerBsa === 330, '麻酔下のヒトの臨界の酸素運搬量の目安（330 mL/分/m^2）が入っている');
  // 境目を下げた分、同じ需要なら臨界の酸素運搬量は上がる
  var critNow = O2.compute(5.2, { hb: 14, sao2: 98, vo2: 250 }).do2Critical;
  t.near(critNow, 250 / 0.6, 1e-9, '需要 250 mL/分のときの臨界の酸素運搬量が 417 mL/分');
  t.ok(critNow > 250 / 0.7, '第 1 パス（境目 0.7）より臨界の酸素運搬量が上がった');

  t.section('基準の状態');
  var r = O2.compute(5.2, { hb: 14, sao2: 98, vo2: 250 });
  t.log('動脈血酸素含量 ' + r.cao2.toFixed(1) + ' mL/dL、酸素運搬量 ' + r.do2.toFixed(0) +
    ' mL/分、摂取率 ' + (r.er * 100).toFixed(1) + '%、混合静脈血酸素飽和度 ' + r.svo2.toFixed(1) + '%');
  t.ok(r.cao2 > 18 && r.cao2 < 21, '動脈血酸素含量 18〜21 mL/dL');
  t.ok(r.do2 > 900 && r.do2 < 1150, '酸素運搬量 900〜1150 mL/分');
  t.ok(r.er > 0.2 && r.er < 0.3, '酸素摂取率 20〜30%');
  t.ok(r.svo2 > 68 && r.svo2 < 78, '混合静脈血酸素飽和度 68〜78%');
  t.ok(!r.limited, '供給依存ではない');

  t.section('Fick の式との整合');
  var back = r.flow * (r.cao2 - r.cvo2) * 10;
  t.near(back, r.vo2, 1e-6, '流量 ×（動脈 − 静脈）の酸素含量 ×10 ＝ 消費量');
  t.near(r.do2, r.flow * r.cao2 * 10, 1e-9, '運搬量 ＝ 流量 × 動脈血酸素含量 ×10');
  t.near(r.er, r.vo2 / r.do2, 1e-12, '摂取率 ＝ 消費量 / 運搬量');
  var cv = O2.content(r.hb, r.svo2 / 100, r.pvo2);
  t.near(cv, r.cvo2, 0.05, '混合静脈血の飽和度と分圧から含量を組み立て直せる');

  t.section('運搬量を下げていくと供給依存になる');
  var rows = [5.2, 4.0, 3.0, 2.2, 1.8, 1.4, 1.0];
  var firstLimited = null;
  rows.forEach(function (f) {
    var x = O2.compute(f, { hb: 14, sao2: 98, vo2: 250 });
    t.log('流量 ' + f.toFixed(1) + ' L/分：運搬量 ' + x.do2.toFixed(0) + '、消費量 ' + x.vo2.toFixed(0) +
      '、摂取率 ' + (x.er * 100).toFixed(0) + '%、混合静脈血酸素飽和度 ' + x.svo2.toFixed(0) +
      '%' + (x.limited ? '  ← 供給依存（不足 ' + x.deficit.toFixed(0) + ' mL/分）' : ''));
    if (x.limited && firstLimited === null) firstLimited = f;
  });
  t.ok(firstLimited !== null, '流量を下げると供給依存になる（' + firstLimited + ' L/分で）');
  var low = O2.compute(1.0, { hb: 14, sao2: 98, vo2: 250 });
  t.near(low.er, low.erMax, 1e-9, '供給依存では摂取率が上限に張りつく');
  t.ok(low.vo2 < 250 && low.deficit > 0, '消費量が需要より少なくなり、不足分が出る');
  t.near(low.vo2, low.erMax * low.do2, 1e-9, '供給依存では消費量 ＝ 上限 × 運搬量');
  var mid = O2.compute(5.2, { hb: 14, sao2: 98, vo2: 250 });
  t.ok(Math.abs(mid.do2Critical - 250 / mid.erMax) < 1e-9, '摂取率の上限から臨界運搬量を出せる');

  t.section('貧血・低酸素・需要の増加');
  var an = O2.compute(5.2, { hb: 7, sao2: 98, vo2: 250 });
  t.ok(an.do2 < r.do2 * 0.6 && an.svo2 < r.svo2, '貧血 → 運搬量↓・混合静脈血酸素飽和度↓');
  var hx = O2.compute(5.2, { hb: 14, sao2: 85, vo2: 250 });
  t.ok(hx.do2 < r.do2 && hx.pao2 < r.pao2 && hx.svo2 < r.svo2, '低酸素血症 → 運搬量↓・酸素分圧↓');
  var hi = O2.compute(5.2, { hb: 14, sao2: 98, vo2: 500 });
  t.ok(hi.er > r.er && hi.svo2 < r.svo2, '需要が増えると摂取率↑・混合静脈血酸素飽和度↓');

  t.section('端の条件でも壊れない');
  [[0, {}], [5.2, { hb: 0 }], [5.2, { sao2: 0 }], [-3, {}], [5.2, { vo2: 0 }], [0.01, { hb: 3, sao2: 60, vo2: 400 }]]
    .forEach(function (c) {
      var x = O2.compute(c[0], c[1]);
      var allFinite = Object.keys(x).every(function (k) { return typeof x[k] !== 'number' || isFinite(x[k]); });
      t.ok(allFinite && x.svo2 >= 0 && x.svo2 <= 100,
        '流量 ' + c[0] + ' ' + JSON.stringify(c[1]) + ' でも有限で、飽和度が 0〜100%');
    });

  t.section('シミュレーターの流量とつなぐ');
  var s = u.settled({}, null, 160, 0.0008);
  var o = O2.compute(s.cycle.flow, { hb: 14, sao2: 98, vo2: 250 });
  t.log('心拍出量 ' + s.cycle.flow.toFixed(2) + ' L/分 → 混合静脈血酸素飽和度 ' + o.svo2.toFixed(1) + '%');
  t.ok(o.svo2 > 65 && o.svo2 < 80, '基準の循環で混合静脈血酸素飽和度 65〜80%');
  var sh = u.settled({ tbv: 3800 }, null, 160, 0.0008);
  var oh = O2.compute(sh.cycle.flow, { hb: 14, sao2: 98, vo2: 250 });
  t.ok(oh.svo2 < o.svo2 - 8, '出血で混合静脈血酸素飽和度が下がる（' + oh.svo2.toFixed(1) + '%）');
  var se = u.settled({ eesLv: u.Sim.DEFAULTS.eesLv * 0.3, ecmo: 3 }, null, 160, 0.0008);
  var oe = O2.compute(se.cycle.flow, { hb: 14, sao2: 98, vo2: 250 });
  t.ok(oe.flow > se.cycle.co, '補助循環を含む全身への流量で酸素運搬量を計算する');
};
