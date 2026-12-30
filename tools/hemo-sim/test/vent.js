/* 換気（仕様 3.2 b、3.6 の 5・6） */
'use strict';
module.exports = function (t, u) {
  var Sim = u.Sim, D = Sim.DEFAULTS;
  var K = 1.36;                      // 1 mmHg ＝ 1.36 cmH2O

  function st(p, beats) { return u.settled(p, null, beats || 160, 0.0005); }

  t.section('PEEP が胸腔に伝わる割合');
  var base = st({});
  var p10 = st({ peepCm: 10 });
  var pred = 10 * D.cl / (D.cl + D.ccw) / K;
  t.log('無呼吸の胸腔内圧 ' + base.cycle.pit.toFixed(3) + ' → PEEP 10 で ' + p10.cycle.pit.toFixed(3) + ' mmHg');
  t.near(p10.cycle.pit - base.cycle.pit, pred, 0.02, 'PEEP 10 cmH2O での上昇が 10·cl/(cl+ccw)/1.36 に一致');

  var stiff = st({ peepCm: 10, cl: 40 });
  var predStiff = 10 * 40 / (40 + D.ccw) / K;
  t.near(stiff.cycle.pit - base.cycle.pit, predStiff, 0.02, '肺が硬い（cl 40）と伝わりにくい');
  t.ok(stiff.cycle.pit < p10.cycle.pit, '肺が硬いほうが胸腔内圧の上昇が小さい');

  var soft = st({ peepCm: 10, ccw: 300 });
  t.ok(soft.cycle.pit < p10.cycle.pit, '胸壁が柔らかい（ccw 300）と伝わりにくい');

  t.section('呼吸器系のコンプライアンスと平衡気量');
  var crs = D.cl * D.ccw / (D.cl + D.ccw);
  t.near(p10.cycle.vl, 10 * crs, 2, 'PEEP 10 での平衡気量が peepCm·crs（crs ＝ ' + crs.toFixed(1) + ' mL/cmH2O）');
  t.near(base.cycle.vl, 0, 0.5, '無呼吸・PEEP 0 では肺の気量の増分が 0');

  t.section('内因性 PEEP');
  var trap = st({ vent: 'ppv', rr: 30, raw: 25 });
  t.log('呼吸数 30・気道抵抗 25：最高気道内圧 ' + trap.vent.peak.toFixed(1) +
    '、プラトー圧 ' + trap.vent.plateau.toFixed(1) +
    '、総 PEEP ' + trap.vent.peepTotal.toFixed(2) +
    '、内因性 PEEP ' + trap.vent.peepI.toFixed(2) +
    '、駆動圧 ' + trap.vent.driving.toFixed(1) + ' cmH2O');
  t.ok(trap.vent.peepI > 2, '呼吸数と気道抵抗を上げると内因性 PEEP が生じる（' + trap.vent.peepI.toFixed(2) + ' cmH2O）');
  var normalVent = st({ vent: 'ppv' });
  t.ok(normalVent.vent.peepI < 0.5, '通常の設定では内因性 PEEP がほとんど出ない（' + normalVent.vent.peepI.toFixed(2) + '）');
  var off = st({ vent: 'ppv', rr: 30, raw: 25, disconnect: 1 });
  t.ok(off.vent.peepI < 0.01 && Math.abs(off.cycle.pit - D.pitBase) < 0.01,
    '回路を外すと内因性 PEEP が消え、胸腔内圧が弛緩時に戻る');
  t.ok(trap.cycle.co < normalVent.cycle.co, '内因性 PEEP があると流量が減る');
  t.ok(trap.vent.peak > trap.vent.plateau + 5, '気道抵抗が高いと最高気道内圧がプラトー圧より十分高い');

  t.section('陽圧換気と自発呼吸の向き');
  var ppv = st({ vent: 'ppv' }), spont = st({ vent: 'spont' });
  t.log('無呼吸 ' + base.cycle.co.toFixed(2) + ' / 陽圧換気 ' + ppv.cycle.co.toFixed(2) + ' / 自発呼吸 ' + spont.cycle.co.toFixed(2) + ' L/分');
  t.ok(ppv.cycle.pit > base.cycle.pit, '陽圧換気では平均胸腔内圧が上がる');
  t.ok(spont.cycle.pit < base.cycle.pit, '自発呼吸では平均胸腔内圧が下がる');
  t.ok(spont.cycle.co >= ppv.cycle.co, '自発呼吸のほうが陽圧換気より流量が多い');
  var peep12 = st({ vent: 'ppv', peepCm: 12 });
  t.ok(peep12.cycle.co < ppv.cycle.co && peep12.cycle.rap > ppv.cycle.rap,
    'PEEP を上げると流量↓・右房圧↑');
  var bleed = st({ vent: 'ppv', peepCm: 12, tbv: 4200 }), bleed0 = st({ tbv: 4200, vent: 'ppv' });
  t.ok((bleed0.cycle.co - bleed.cycle.co) / bleed0.cycle.co > (ppv.cycle.co - peep12.cycle.co) / ppv.cycle.co,
    '循環血液量が少ないほど陽圧の影響が大きい');

  /* 第 8 回の較正で静脈還流の圧較差がヒトの実測の幅（約 11 mmHg）になったため、
   * 右房圧が少し上がったときの流量の減り方は前より小さくなった。輸液が足りている人では
   * 気道内圧 20 cmH2O までかけても心拍出量が変わらなかったという報告（van den Berg 2002、
   * 心臓手術後 42 人）と向きは合う。出血があるときに大きく減ることのほうを見る。 */
  t.section('PEEP 10 cmH2O での心拍出量の低下（正常血液量では小さい。半減しない）');
  var ppv0 = st({ vent: 'ppv' }), ppv10 = st({ vent: 'ppv', peepCm: 10 });
  var drop = (1 - ppv10.cycle.co / ppv0.cycle.co) * 100;
  t.log('陽圧換気 ' + ppv0.cycle.co.toFixed(2) + ' → PEEP 10 で ' + ppv10.cycle.co.toFixed(2) +
    ' L/分（低下 ' + drop.toFixed(1) + '%）');
  t.ok(drop > 3 && drop < 22, 'PEEP 10 での低下が 3〜22%（' + drop.toFixed(1) + '%）');
  var bleedDrop = (1 - st({ vent: 'ppv', peepCm: 10, tbv: 4200 }).cycle.co /
    st({ vent: 'ppv', tbv: 4200 }).cycle.co) * 100;
  t.ok(bleedDrop > drop, '出血があると PEEP の影響が大きくなる（' + bleedDrop.toFixed(1) + '%）');

  t.section('肺気量と肺血管抵抗');
  t.near(p10.cycle.rapMean / D.rap, 1 + D.pvrLungK * (10 * crs / D.cl), 0.03,
    'PEEP 10 での実効の肺血管抵抗が rap·(1 + pvrLungK·PL) に一致');
  t.ok(p10.cycle.rapMean > base.cycle.rapMean, 'PEEP で実効の肺血管抵抗が上がる');

  t.section('脈圧変動（1 回換気量 8 mL/kg と 6 mL/kg、70 kg）');
  var vt8 = 8 * 70, vt6 = 6 * 70;
  var n8 = st({ vent: 'ppv', vt: vt8 }, 200);
  var h8a = st({ vent: 'ppv', vt: vt8, tbv: 5000 - 800 }, 200);
  var h8b = st({ vent: 'ppv', vt: vt8, tbv: 5000 - 1000 }, 200);
  var n6 = st({ vent: 'ppv', vt: vt6 }, 200);
  var h6 = st({ vent: 'ppv', vt: vt6, tbv: 5000 - 1000 }, 200);
  t.log('1 回換気量 ' + vt8 + ' mL：正常 ' + n8.ppv.toFixed(1) + '%、出血 800 mL ' + h8a.ppv.toFixed(1) + '%、出血 1000 mL ' + h8b.ppv.toFixed(1) + '%');
  t.log('1 回換気量 ' + vt6 + ' mL：正常 ' + n6.ppv.toFixed(1) + '%、出血 1000 mL ' + h6.ppv.toFixed(1) + '%');
  t.ok(n8.ppv < 13, '正常血液量では脈圧変動が 13% 未満（' + n8.ppv.toFixed(1) + '%）');
  t.ok(h8a.ppv > 13, '出血 800 mL（反射なし）で 13% 超（' + h8a.ppv.toFixed(1) + '%）');
  t.ok(h8b.ppv > 13, '出血 1000 mL（反射なし）で 13% 超（' + h8b.ppv.toFixed(1) + '%）');
  t.ok(n6.ppv < n8.ppv && h6.ppv < h8b.ppv, '1 回換気量を 6 mL/kg に下げると脈圧変動が小さくなる');
  t.ok(h8b.svv > n8.svv, '1 回拍出量変動も出血で大きくなる');
  t.ok(base.ppv === 0, '無呼吸では脈圧変動を 0 とする');

  t.section('自発呼吸のときの気道内圧と肺胞の圧（まとめ役の追記 2）');
  // 自発呼吸では、気道の入口の圧は設定の持続陽圧のままで動かない。
  // 肺胞の圧は吸気でそれより低く、呼気で高くなる（＝ 入口の圧 − 気道抵抗 × 流量）。
  function swing(p, beats) {
    var s = st(p, beats || 60);
    var r = { pawMin: 1e9, pawMax: -1e9, palvMin: 1e9, palvMax: -1e9, pitMin: 1e9, pitMax: -1e9 };
    var n = Math.ceil(60 / (p.rr || D.rr) * 2 / 0.001);
    for (var i = 0; i < n; i++) {
      s.step(0.001);
      if (s.paw < r.pawMin) r.pawMin = s.paw;
      if (s.paw > r.pawMax) r.pawMax = s.paw;
      if (s.palv < r.palvMin) r.palvMin = s.palv;
      if (s.palv > r.palvMax) r.palvMax = s.palv;
      if (s.pit < r.pitMin) r.pitMin = s.pit;
      if (s.pit > r.pitMax) r.pitMax = s.pit;
    }
    r.sim = s;
    return r;
  }
  var sp0 = swing({ vent: 'spont' });
  t.log('自発呼吸 PEEP 0：気道内圧 ' + sp0.pawMin.toFixed(2) + '〜' + sp0.pawMax.toFixed(2) +
    '、肺胞の圧 ' + sp0.palvMin.toFixed(2) + '〜' + sp0.palvMax.toFixed(2) + ' cmH2O');
  t.ok(Math.abs(sp0.pawMax) < 1e-9 && Math.abs(sp0.pawMin) < 1e-9,
    '自発呼吸（PEEP 0）では気道内圧が 0 のまま動かない');
  t.ok(sp0.palvMin < -0.5, '吸気では肺胞の圧が気道の入口より低い（最小 ' + sp0.palvMin.toFixed(2) + ' cmH2O）');
  t.ok(sp0.palvMax > 0.5, '呼気では肺胞の圧が気道の入口より高い（最大 ' + sp0.palvMax.toFixed(2) + ' cmH2O）');
  var sp8 = swing({ vent: 'spont', peepCm: 8 });
  t.near(sp8.pawMax, 8, 1e-9, '持続陽圧 8 cmH2O では気道内圧が 8 のまま');
  t.near(sp8.pawMin, 8, 1e-9, '持続陽圧 8 cmH2O では気道内圧が下がりもしない');
  t.ok(sp8.palvMin < 8 - 0.5 && sp8.palvMax > 8 + 0.5,
    '持続陽圧 8 でも肺胞の圧は 8 の上下に振れる（' + sp8.palvMin.toFixed(2) + '〜' + sp8.palvMax.toFixed(2) + '）');
  t.ok(sp0.sim.vent.plateau === null && sp0.sim.vent.driving === null,
    '自発呼吸ではプラトー圧・駆動圧が null（意味を持たないため）');
  t.ok(st({ vent: 'ppv' }).vent.plateau !== null, '陽圧換気ではプラトー圧が数値で返る');
  // 循環への効き方（胸腔内圧）は変えていないことを確かめる
  t.ok(sp0.pitMax < 0 && sp0.pitMin < sp0.pitMax,
    '自発呼吸の胸腔内圧は負のまま呼吸性に振れる（' + sp0.pitMin.toFixed(2) + '〜' + sp0.pitMax.toFixed(2) + ' mmHg）');
  // （sp0 は spont よりさらに 2 呼吸ぶん進めてあるので、周期平均のわずかな違いは許す）
  t.near(sp0.sim.cycle.pit, spont.cycle.pit, 0.05, '表示の修正で平均胸腔内圧は変わらない');
  t.near(sp0.sim.cycle.co, spont.cycle.co, 0.02, '表示の修正で心拍出量は変わらない');
  // 陽圧換気では従来どおり「気道内圧 ≧ 肺胞の圧 ≧ PEEP」
  var pv = swing({ vent: 'ppv', peepCm: 5 });
  t.ok(pv.pawMax > pv.palvMax && pv.palvMin >= 5 - 0.1,
    '陽圧換気では気道内圧が肺胞の圧より高く、肺胞の圧が PEEP を下回らない');
};
