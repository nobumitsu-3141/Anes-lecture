/* 圧受容器反射（B3）と大動脈内バルーンパンピング（B5） */
'use strict';
module.exports = function (t, u) {
  var Sim = u.Sim, Eq = u.Eq, D = Sim.DEFAULTS;

  // ------------------------------------------------------------ B3 反射
  t.section('反射は 0〜1 の連続値（B3）');
  var baseMap = u.settled({}, null, 200, 0.0005).cycle.map;
  // 麻酔導入に相当する変化（静脈拡張＋動脈拡張＋収縮性の軽い低下＋陽圧換気）
  var induction = {
    vu: D.vu + 600, ras: D.ras * 0.7, eesLv: D.eesLv * 0.85, eesRv: D.eesRv * 0.85,
    vent: 'ppv', peepCm: 5
  };
  function induce(g) {
    var p = {}, k;
    for (k in induction) p[k] = induction[k];
    p.reflex = g; p.mapSet = baseMap;
    return u.settled(p, null, 300, 0.0005);
  }
  var drops = {};
  [0, 0.2, 0.35, 0.5, 1].forEach(function (g) {
    var s = induce(g);
    var drop = (1 - s.cycle.map / baseMap) * 100;
    drops[g] = drop;
    t.log('利得 ' + g + '：平均動脈圧 ' + baseMap.toFixed(1) + ' → ' + s.cycle.map.toFixed(1) +
      '（低下 ' + drop.toFixed(1) + '%）、心拍数 ' + s.cycle.hr.toFixed(0) +
      '、流量 ' + s.cycle.co.toFixed(2) + ' L/分、反射の出力 s ' + s.cycle.reflexOut.s.toFixed(3));
  });
  t.ok(drops[0] > drops[0.2] && drops[0.2] > drops[0.35] && drops[0.35] > drops[0.5] &&
    drops[0.5] > drops[1], '利得を上げるほど血圧の低下が小さくなる（単調）');
  t.ok(drops[0.35] > 20 && drops[0.35] < 35,
    '利得 0.35（全身麻酔中の目安）で平均動脈圧の低下が 20〜35%（' + drops[0.35].toFixed(1) + '%）');

  t.section('真偽値でも動く・目標を指定できる（B3）');
  var rTrue = u.settled({ reflex: true, tbv: 4200 }, null, 200, 0.0005);
  var rOne = u.settled({ reflex: 1, tbv: 4200 }, null, 200, 0.0005);
  var rFalse = u.settled({ reflex: false, tbv: 4200 }, null, 200, 0.0005);
  var rZero = u.settled({ reflex: 0, tbv: 4200 }, null, 200, 0.0005);
  t.ok(Math.abs(rTrue.cycle.co - rOne.cycle.co) < 1e-12, 'reflex: true は 1 と同じ');
  t.ok(Math.abs(rFalse.cycle.co - rZero.cycle.co) < 1e-12, 'reflex: false は 0 と同じ');
  t.ok(rTrue.reflexGain() === 1 && rFalse.reflexGain() === 0 &&
    new Sim({ reflex: 2 }).reflexGain() === 1 && new Sim({ reflex: -1 }).reflexGain() === 0,
    '利得は 0〜1 に丸められる');
  var rSet = u.settled({ reflex: 0.6, reflexSet: 70, tbv: 4200 }, null, 300, 0.0005);
  t.log('目標 70 mmHg：平均動脈圧 ' + rSet.cycle.map.toFixed(1) + '、反射の出力 s ' +
    rSet.cycle.reflexOut.s.toFixed(3) + '（目標 ' + rSet.cycle.reflexOut.target + '）');
  t.ok(rSet.cycle.reflexOut.target === 70, 'reflexSet が目標として使われる');
  var rHigh = u.settled({ reflex: 0.6, reflexSet: 110, tbv: 4200 }, null, 300, 0.0005);
  t.ok(rHigh.cycle.map > rSet.cycle.map + 3,
    '目標を高くすると血圧が高めに保たれる（' + rSet.cycle.map.toFixed(1) + ' → ' + rHigh.cycle.map.toFixed(1) + '）');
  var rCap = new Sim({ reflex: 0.5, mapSet: null, reflexSet: null, tbv: 4200 });
  rCap.trace = false;
  rCap.settle(200, 0.001, 0.0005);
  t.ok(rCap.reflexTargetMap() != null && isFinite(rCap.reflexTargetMap()),
    '目標が null なら「反射を入れた瞬間の平均動脈圧」を目標にする（' +
    rCap.reflexTargetMap().toFixed(1) + ' mmHg）');

  t.section('反射の出力を集計に出す（B3）');
  var ro = u.settled({ reflex: 0.5, tbv: 4200, mapSet: 90 }, null, 300, 0.0005);
  var out = ro.cycle.reflexOut;
  t.log('出力：利得 ' + out.gain + '、s ' + out.s.toFixed(3) + '、心拍数の倍率 ' + out.hrMul.toFixed(3) +
    '、体血管抵抗の倍率 ' + out.rasMul.toFixed(3) + '、収縮性の倍率 ' + out.eesMul.toFixed(3) +
    '、無負荷血液量への加算 ' + out.vuAdd.toFixed(0) + ' mL');
  t.ok(out.gain === 0.5 && out.s > 0 && out.hrMul > 1 && out.rasMul > 1 && out.eesMul > 1 &&
    out.vuAdd < 0, '出血では心拍数・抵抗・収縮性が上がり、無負荷血液量が動員される');
  t.near(out.hrMul, 1 + 0.5 * out.gain * out.s, 1e-12, '心拍数の倍率が式どおり');
  t.near(out.vuAdd, -700 * out.gain * out.s, 1e-12, '無負荷血液量への加算が式どおり');
  t.ok(ro.lastBeat.reflexOut != null, '拍ごとの集計にも入る');
  t.ok(Math.abs(ro.cycle.hr - D.hr * out.hrMul) < 2,
    '集計の心拍数が「設定 × 倍率」と合う（' + ro.cycle.hr.toFixed(1) + '）');
  // 利得 0 では反射の出力が 0 に戻る
  var ro0 = u.settled({ reflex: 0, tbv: 4200 }, null, 200, 0.0005);
  t.ok(ro0.cycle.reflexOut.s === 0 && ro0.cycle.reflexOut.gain === 0 &&
    ro0.cycle.reflexOut.target === null, '反射を切ると出力が 0 になる');

  // ------------------------------------------------------------ B5 バルーン
  t.section('大動脈内バルーンパンピング：圧の形（B5）');
  /* 1 拍のあいだの大動脈圧を、駆出中（大動脈弁が開いてから閉じるまで）と
   * それ以外（拡張期）に分けて見る。 */
  function landmarks(p) {
    var s = u.settled(p, null, 220, 0.0005);
    s.trace = true;
    var n = s.beatCount;
    while (s.beatCount === n) s.step(0.001);
    var m = s.lastBeat, w = m.wave;
    var open = m.valveT.avOpen, close = m.valveT.avClose;
    var ejPeak = -1e9, preEj = null, diaPeak = -1e9, i;
    for (i = 0; i < w.t.length; i++) {
      var tt = w.t[i], pao = w.pAo[i];
      if (open >= 0 && tt >= open && (close < 0 || tt <= close)) {
        if (pao > ejPeak) ejPeak = pao;
      } else if (pao > diaPeak) diaPeak = pao;
      if (open >= 0 && tt <= open) preEj = pao;
    }
    return {
      s: s, m: m, ejPeak: ejPeak, preEj: preEj, diaPeak: diaPeak,
      dbp: m.dbp, map: m.map, sv: m.svTotal, co: s.cycle.co, ratio: m.dptiSpti
    };
  }
  [['基準', {}], ['左心不全', { eesLv: D.eesLv * 0.3 }],
  ['心原性ショック', { eesLv: D.eesLv * 0.2, tbv: 5200 }]].forEach(function (c) {
    var off = landmarks(c[1]);
    var onP = {}, k;
    for (k in c[1]) onP[k] = c[1][k];
    onP.iabp = 1;
    var on = landmarks(onP);
    t.log(u.pad(c[0], 14) + '駆出中の最高圧 ' + off.ejPeak.toFixed(0) + ' → ' + on.ejPeak.toFixed(0) +
      '、駆出開始時 ' + off.preEj.toFixed(0) + ' → ' + on.preEj.toFixed(0) +
      '、拡張期の最高圧 ' + off.diaPeak.toFixed(0) + ' → ' + on.diaPeak.toFixed(0) +
      '、1 回拍出量 ' + off.sv.toFixed(1) + ' → ' + on.sv.toFixed(1) +
      '、流量 ' + off.co.toFixed(2) + ' → ' + on.co.toFixed(2) +
      '、DPTI/SPTI ' + off.ratio.toFixed(2) + ' → ' + on.ratio.toFixed(2));
    t.ok(on.diaPeak > off.diaPeak + 5, c[0] + '：拡張期の圧が上がる（＋' +
      (on.diaPeak - off.diaPeak).toFixed(1) + ' mmHg）');
    t.ok(on.preEj < off.preEj - 5, c[0] + '：駆出開始時の大動脈圧が下がる（−' +
      (off.preEj - on.preEj).toFixed(1) + ' mmHg）');
    t.ok(on.ejPeak < off.ejPeak - 2, c[0] + '：駆出中の最高圧（収縮期圧）が下がる（−' +
      (off.ejPeak - on.ejPeak).toFixed(1) + ' mmHg）');
    t.ok(on.sv > off.sv, c[0] + '：1 回拍出量が増える');
    t.ok(on.ratio > off.ratio, c[0] + '：心内膜下の供給と需要の指標が上がる');
    t.ok(on.m.eaFwd < off.m.eaFwd, c[0] + '：実効動脈エラスタンス（後負荷）が下がる（' +
      off.m.eaFwd.toFixed(2) + ' → ' + on.m.eaFwd.toFixed(2) + '）');
  });

  t.section('バルーンの効きの大きさと設定（B5）');
  var hfOff = u.settled({ eesLv: D.eesLv * 0.3 }, null, 220, 0.0005);
  var hfOn = u.settled({ eesLv: D.eesLv * 0.3, iabp: 1 }, null, 220, 0.0005);
  var gain = hfOn.cycle.co - hfOff.cycle.co;
  t.log('左心不全での流量の増え方 ' + gain.toFixed(2) + ' L/分（総説の目安 ＋0.5〜1.0 L/分）');
  t.ok(gain > 0.2 && gain < 1.2, '流量の増え方が総説の目安と同じ桁（' + gain.toFixed(2) + ' L/分）');
  var sysDrop = (1 - hfOn.lastBeat.sbp / hfOff.lastBeat.sbp) * 100;
  t.log('（参考）集計の収縮期圧は拡張期の増強を拾うので ' + hfOff.lastBeat.sbp.toFixed(0) +
    ' → ' + hfOn.lastBeat.sbp.toFixed(0) + ' mmHg（' + (-sysDrop).toFixed(1) + '%）になる');
  var vol0 = u.settled({ eesLv: D.eesLv * 0.3, iabp: 1, iabpVol: 20 }, null, 220, 0.0005);
  var vol50 = u.settled({ eesLv: D.eesLv * 0.3, iabp: 1, iabpVol: 50 }, null, 220, 0.0005);
  t.log('バルーンの容量 20 / 40 / 50 mL：流量 ' + vol0.cycle.co.toFixed(2) + ' / ' +
    hfOn.cycle.co.toFixed(2) + ' / ' + vol50.cycle.co.toFixed(2) + ' L/分、' +
    '平均の体積 ' + vol0.cycle.iabp.toFixed(1) + ' / ' + hfOn.cycle.iabp.toFixed(1) + ' / ' +
    vol50.cycle.iabp.toFixed(1) + ' mL');
  t.ok(vol0.cycle.co < hfOn.cycle.co && hfOn.cycle.co < vol50.cycle.co,
    'バルーンが大きいほど効きが大きい（単調）');
  t.ok(hfOn.cycle.iabp > 0 && hfOn.cycle.iabp < D.iabpVol,
    '周期平均の体積が 0 とバルーンの容量のあいだにある（' + hfOn.cycle.iabp.toFixed(1) + ' mL）');
  t.ok(hfOn.lastBeat.iabpMax > D.iabpVol * 0.95 && hfOn.lastBeat.iabpMax <= D.iabpVol + 1e-9,
    '拍の中でいっぱいまで膨らむ（最大 ' + hfOn.lastBeat.iabpMax.toFixed(1) + ' mL）');
  var off0 = u.settled({ eesLv: D.eesLv * 0.3, iabp: 0, iabpVol: 40 }, null, 220, 0.0005);
  t.ok(off0.cycle.iabp === 0 && Math.abs(off0.cycle.co - hfOff.cycle.co) < 1e-12,
    'iabp: 0 ではバルーンが無いときと完全に同じ');

  t.section('バルーンを入れても血液量は保存され、平面の式が成り立つ（B5）');
  [['基準＋バルーン', { iabp: 1 }],
  ['左心不全＋バルーン', { eesLv: D.eesLv * 0.3, iabp: 1 }],
  ['左心不全＋バルーン＋陽圧換気', { eesLv: D.eesLv * 0.3, iabp: 1, vent: 'ppv', peepCm: 8 }],
  ['バルーン 50 mL＋出血', { eesLv: D.eesLv * 0.3, iabp: 1, iabpVol: 50, tbv: 4400 }],
  ['バルーン＋静脈脱血・動脈送血', { eesLv: D.eesLv * 0.3, iabp: 1, ecmo: 2 }]].forEach(function (c) {
    var s = u.settled(c[1], null, 220, 0.0005);
    var r = Eq.residual(s, { beats: 24, cycles: 8 });
    var sf = Eq.surface(s, r.mean);
    t.log(u.pad(c[0], 30) + '平面の残差 ' + r.residual.toFixed(2) + ' mL（バルーンの項 ' +
      sf.iabpTerm.toFixed(1) + ' mL）');
    t.ok(Math.abs(r.residual) < 2.0, c[0] + '：平面の式の残差が 2 mL 未満');
    t.ok(sf.iabpTerm > 0, c[0] + '：平面の式にバルーンの項が入る');
    t.ok(Math.abs(s.totalVolume() - s.sbvApplied) / s.sbvApplied < 1e-9,
      c[0] + '：血液量が保存される（バルーンは血液量を変えない）');
    var g = Eq.guyton2d(s, r.mean);
    t.ok(Math.abs(g.vr(r.mean.rap) - r.mean.co) < 0.1,
      c[0] + '：古典的な図の曲線が平衡点を通る');
  });
  // 掃引もできる
  var swp = Eq.sweep(u.settled({ eesLv: D.eesLv * 0.3, iabp: 1 }, null, 220, 0.0005));
  t.ok(swp.points.length >= 8 && swp.points.every(function (p) { return isFinite(p.co) && p.co > 0; }),
    'バルーンを入れても統合心拍出量曲線の掃引ができる（' + swp.points.length + ' 点）');

  /* バルーン中は sbp・dbp の意味が変わるので、意味の変わらない名前を使う（独立検証 V2）。
   * sbpEject 駆出中の最高圧、diaAug 駆出していないあいだの最高圧（拡張期増強）、
   * dbpDeflate 駆出が始まる直前の圧（しぼんだ直後）。 */
  t.section('バルーン中でも意味の変わらない大動脈圧（独立検証 V2）');
  function aoSet(label, params) {
    var off = u.settled(params, null, 220, 0.0005).lastBeat;
    var p2 = {}, k;
    for (k in params) p2[k] = params[k];
    p2.iabp = 1;
    var on = u.settled(p2, null, 220, 0.0005).lastBeat;
    t.log(u.pad(label, 14) + 'バルーンなし sbp ' + off.sbp.toFixed(1) + '／駆出中 ' + off.sbpEject.toFixed(1) +
      '／拡張期 ' + off.diaAug.toFixed(1) + '／駆出直前 ' + off.dbpDeflate.toFixed(1) +
      '  →  あり sbp ' + on.sbp.toFixed(1) + '／駆出中 ' + on.sbpEject.toFixed(1) +
      '／拡張期 ' + on.diaAug.toFixed(1) + '／駆出直前 ' + on.dbpDeflate.toFixed(1));
    // バルーンが無いときは「駆出中の最高圧」＝ 収縮期血圧
    t.near(off.sbpEject, off.sbp, 0.02, label + '：バルーンなしでは駆出中の最高圧 ＝ sbp');
    t.ok(off.dbpDeflate > off.dbp - 0.01 && off.dbpDeflate < off.sbp,
      label + '：バルーンなしの駆出直前の圧が拡張期圧のあたりにある（' + off.dbpDeflate.toFixed(1) + '）');
    // バルーンを入れると sbp は拡張期増強の圧に化け、駆出中の最高圧は下がる
    t.ok(on.sbp > off.sbp, label + '：バルーンで拍の最大値（sbp）は上がる（' + off.sbp.toFixed(1) + ' → ' + on.sbp.toFixed(1) + '）');
    t.near(on.sbp, on.diaAug, 0.02, label + '：バルーン中は sbp が拡張期増強の最高圧と同じ');
    t.ok(on.sbpEject < off.sbpEject - 2,
      label + '：バルーンで駆出中の最高圧は下がる（' + off.sbpEject.toFixed(1) + ' → ' + on.sbpEject.toFixed(1) + '）');
    t.ok(on.dbpDeflate < off.dbpDeflate - 2,
      label + '：バルーンで駆出が始まる直前の圧が下がる（' + off.dbpDeflate.toFixed(1) + ' → ' + on.dbpDeflate.toFixed(1) + '）');
    t.ok(on.diaAug > on.sbpEject, label + '：バルーン中は拡張期増強の圧が駆出中の最高圧より高い');
    // 時系列を切っていても出る（掃引の中でも使える）
    t.ok(isFinite(on.sbpEject) && isFinite(on.diaAug) && isFinite(on.dbpDeflate),
      label + '：時系列を記録していなくても 3 つとも有限値');
    return { off: off, on: on };
  }
  var aoBase = aoSet('基準', {});
  aoSet('左心不全', { eesLv: D.eesLv * 0.22 });
  // 駆出中の最高圧の低下は総説の目安（最大で約 10%）の向き
  t.ok(aoBase.on.sbpEject < aoBase.off.sbpEject * 0.95,
    '基準でバルーンにより駆出中の最高圧が 5% 以上下がる（' +
    ((1 - aoBase.on.sbpEject / aoBase.off.sbpEject) * 100).toFixed(1) + '%）');
};
