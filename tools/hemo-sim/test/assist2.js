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
  t.log('出力：利得 ' + out.gain + '、成分 ' + out.sHr.toFixed(3) + ' / ' + out.sRes.toFixed(3) + ' / ' +
    out.sCon.toFixed(3) + ' / ' + out.sVen.toFixed(3) + '、心拍数の倍率 ' + out.hrMul.toFixed(3) +
    '、体血管抵抗の倍率 ' + out.rasMul.toFixed(3) + '、収縮性の倍率 ' + out.eesMul.toFixed(3) +
    '、無負荷血液量への加算 ' + out.vuAdd.toFixed(0) + ' mL');
  t.ok(out.gain === 0.5 && out.s > 0 && out.hrMul > 1 && out.rasMul > 1 && out.eesMul > 1 &&
    out.vuAdd < 0, '出血では心拍数・抵抗・収縮性が上がり、無負荷血液量が動員される');
  // 心拍数は上がる側の係数 0.9・下がる側 0.5（第 4 回の修正 E3）
  t.near(out.hrMul, 1 + (out.sHr > 0 ? 0.9 : 0.5) * out.gain * out.sHr, 1e-12, '心拍数の倍率が式どおり（心拍数の成分から）');
  t.near(out.vuAdd, -700 * out.gain * out.sVen, 1e-12, '無負荷血液量への加算が式どおり（無負荷血液量の成分から）');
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

  // ------------------------------------- C1 反射の成分ごとの応答（第 3 回の修正）
  t.section('反射の出力は成分ごとに応答の速さが違う（C1）');
  var tau = Sim.REFLEX_TAU;
  t.ok(tau && tau.hr === 3 && tau.res === 6 && tau.con === 8 && tau.ven === 20,
    '時定数は 心拍数 3・体血管抵抗 6・収縮性 8・無負荷血液量 20 秒');
  /* 反射を入れた直後の応答の順序：心拍数の成分がいちばん早く、無負荷血液量がいちばん遅い。
   * 同じ向かう先へ違う速さで近づくので、どの時刻でも |s_hr| > |s_res| > |s_con| > |s_ven|。 */
  var ord = new Sim({ tbv: 4200, reflex: 0, mapSet: 90 });
  ord.trace = false;
  ord.settle(80, 0.001, 0.0008);
  ord.set('reflex', 1);
  var ordT0 = ord.t, ordOk = true, ordLog = [];
  /* 向かう先そのものが（血圧が戻るにつれて）動くので、速い成分は行き過ぎてから戻る。
   * 「順序」を見るのは、向かう先がまだ大きく動かない最初の数秒。
   * そのあとの様子は下の 30 秒の値で記録しておく。 */
  [1, 2, 3].forEach(function (sec) {
    ord.advance(ordT0 + sec - ord.t, 0.001);
    var o = ord.reflexOutputs();
    ordLog.push(sec + ' 秒：' + o.sHr.toFixed(3) + ' / ' + o.sRes.toFixed(3) + ' / ' +
      o.sCon.toFixed(3) + ' / ' + o.sVen.toFixed(3));
    if (!(o.sHr > o.sRes && o.sRes > o.sCon && o.sCon > o.sVen && o.sVen > 0)) ordOk = false;
  });
  ord.advance(ordT0 + 30 - ord.t, 0.001);
  var o30 = ord.reflexOutputs();
  ordLog.push('30 秒：' + o30.sHr.toFixed(3) + ' / ' + o30.sRes.toFixed(3) + ' / ' +
    o30.sCon.toFixed(3) + ' / ' + o30.sVen.toFixed(3));
  t.log('反射を入れてからの出力（心拍数 / 体血管抵抗 / 収縮性 / 無負荷血液量）：' + ordLog.join('、'));
  t.ok(ordOk, '心拍数の成分が先に動き、無負荷血液量の成分が最後（入れてから 1・2・3 秒）');
  t.ok(o30.sVen < o30.sHr * 1.05, '30 秒の時点でも無負荷血液量の成分は心拍数の成分に追いついていない（' +
    o30.sVen.toFixed(3) + ' と ' + o30.sHr.toFixed(3) + '）');
  var oEnd = ord.reflexOutputs();
  t.ok(Math.abs(oEnd.hrMul - (1 + (oEnd.sHr > 0 ? 0.9 : 0.5) * oEnd.gain * oEnd.sHr)) < 1e-12 &&
    Math.abs(oEnd.rasMul - (1 + 0.6 * oEnd.gain * oEnd.sRes)) < 1e-12 &&
    Math.abs(oEnd.eesMul - (1 + 0.4 * oEnd.gain * oEnd.sCon)) < 1e-12 &&
    Math.abs(oEnd.vuAdd - (-700 * oEnd.gain * oEnd.sVen)) < 1e-12,
    '倍率・加算が成分ごとの実際の出力から作られている');
  // 反射を入れた瞬間に値が跳ばない（4 成分とも 0 から始まる）
  var jmp = new Sim({ tbv: 4200, reflex: 0, mapSet: 90 });
  jmp.trace = false;
  jmp.settle(80, 0.001, 0.0008);
  var coBefore = jmp.cycle.co;
  jmp.set('reflex', 1);
  var j0 = jmp.reflexOutputs();
  t.ok(j0.sHr === 0 && j0.sRes === 0 && j0.sCon === 0 && j0.sVen === 0 &&
    j0.hrMul === 1 && j0.rasMul === 1 && j0.eesMul === 1 && j0.vuAdd === 0,
    '反射を入れた瞬間は 4 成分とも 0（効き目が跳ばない）');
  jmp.advance(1.2, 0.001);
  t.ok(Math.abs(jmp.lastBeat.co - coBefore) / coBefore < 0.05,
    '入れた直後の 1 拍で流量が 5% 以上跳ばない（' + coBefore.toFixed(3) + ' → ' + jmp.lastBeat.co.toFixed(3) + '）');

  t.section('反射の利得が高くても振動しない（C1）');
  /* 変更前（成分を分ける前）は、出血 1 L・利得 1 の無呼吸で拍ごとの平均動脈圧が
   * 58.8〜104.3 mmHg（周期 約 10 秒）で振動していた。成分ごとに時定数を分けたあとは、
   * 下の条件のどれでも 60 秒の幅が 1 mmHg を超えない。 */
  function mapBand(params, seconds) {
    var s = new Sim(params);
    s.trace = false;
    s.settle();
    var lo = Infinity, hi = -Infinity, last = s.beatCount, t0 = s.t;
    while (s.t - t0 < (seconds || 60)) {
      s.advance(0.05, 0.001);
      if (s.beatCount !== last) { last = s.beatCount; lo = Math.min(lo, s.lastBeat.map); hi = Math.max(hi, s.lastBeat.map); }
    }
    return { lo: lo, hi: hi, band: hi - lo, s: s };
  }
  [['出血 800 mL・利得 1', { tbv: 4200, reflex: 1 }],
    ['出血 1000 mL・利得 0.7', { tbv: 4000, reflex: 0.7 }],
    ['出血 1000 mL・利得 1', { tbv: 4000, reflex: 1 }],
    ['出血 1200 mL・利得 1', { tbv: 3800, reflex: 1 }],
    ['心嚢液 300 mL・利得 1', { effusion: 300, reflex: 1 }],
    ['血管拡張・利得 1', { vu: 4300, ras: D.ras * 0.5, reflex: 1 }],
    ['左心不全・利得 1', { eesLv: 0.9, reflex: 1 }]].forEach(function (c) {
    var r = mapBand(c[1]);
    t.ok(r.band < 1, '無呼吸・' + c[0] + '：拍ごとの平均動脈圧の幅が 1 mmHg 未満（' +
      r.lo.toFixed(1) + '〜' + r.hi.toFixed(1) + '、幅 ' + r.band.toFixed(2) + '）');
  });

  t.section('反射つきの落ち着いた値（C1 の値を第 4 回の E2・E3、第 8 回の較正で更新）');
  /* 第 3 回では「成分を分ける前（1 つの出力・時定数 3 秒）の実測値と 0.5% 以内」を見ていた。
   * 第 4 回の修正で、正常の弁の抵抗（E2）と反射の頻脈の係数（E3、上がる側 0.5 → 0.9）を変えたので、
   * 落ち着いた値そのものが変わった。ここでは変更後の実測値（lab の e3 の測定と同じ条件）を控え、
   * 意図しない変化が入ったら落ちるようにしている。括弧は第 3 回の値（平均動脈圧・流量）。
   *   出血 800・0.35（78.19・4.377）、出血 800・1（84.66・4.590）、出血 1000・0.35（72.06・3.834）、
   *   心嚢液 200・1（83.64・4.049）、心嚢液 300・1（76.28・2.951）、血管拡張・1（77.95・6.898）、
   *   左心不全・1（83.37・4.143）
   * 第 8 回の静脈側の較正（血管コンプライアンスを半分にして平均体血管充満圧をヒトの実測に合わせた）で
   * もう一度変わった。同じ出血量でも平均充満圧の下がり方が倍になるので、出血の段は前より重く出る。
   * 第 4〜7 回の値：出血 800・0.35（79.13・4.474）、出血 800・1（85.17・4.683）、
   * 出血 1000・0.35（72.87・3.906）、心嚢液 200・1（84.70・4.233）、心嚢液 300・1（78.08・3.182）、
   * 血管拡張・1（79.21・7.245）、左心不全・1（84.36・4.321） */
  [['出血 800 mL・利得 0.35', { tbv: 4200, reflex: 0.35 }, 71.81, 3.812],
    ['出血 800 mL・利得 1', { tbv: 4200, reflex: 1 }, 81.74, 4.156],
    ['出血 1000 mL・利得 0.35', { tbv: 4000, reflex: 0.35 }, 55.21, 2.895],
    ['心嚢液 200 mL・利得 1', { effusion: 200, reflex: 1 }, 85.89, 4.344],
    ['心嚢液 300 mL・利得 1', { effusion: 300, reflex: 1 }, 81.19, 3.411],
    ['血管拡張・利得 1', { vu: 4300, ras: D.ras * 0.5, reflex: 1 }, 77.21, 6.527],
    ['左心不全・利得 1', { eesLv: 0.9, reflex: 1 }, 84.73, 4.376]].forEach(function (c) {
    var s = new Sim(c[1]);
    s.trace = false;
    s.settle(400, 0.001, 0.0008);
    var dm = Math.abs(s.cycle.map - c[2]) / c[2], dc = Math.abs(s.cycle.co - c[3]) / c[3];
    t.ok(dm < 0.005 && dc < 0.005, c[0] + '：平均動脈圧 ' + s.cycle.map.toFixed(2) + '（控え ' + c[2] +
      '）・流量 ' + s.cycle.co.toFixed(3) + '（控え ' + c[3] + '）が 0.5% 以内');
  });

  t.section('settle は遅い成分が動いている途中で打ち切らない（C1）');
  var st1 = new Sim({ tbv: 4000, reflex: 1 });
  st1.trace = false;
  st1.settle();
  t.ok(st1.settleInfo.converged, '出血 1000 mL・利得 1 で落ち着いたと判定される（' + st1.settleInfo.beats + ' 拍）');
  var o1 = st1.reflexOutputs();
  t.ok(Math.abs(o1.sVen - o1.sHr) < 0.02,
    '落ち着いたとき、遅い成分と速い成分の出力がほぼそろっている（' + o1.sVen.toFixed(3) + ' と ' + o1.sHr.toFixed(3) + '）');
  // そのまま 60 秒進めても流量が動かない（本当に定常）
  var coS = st1.cycle.co;
  st1.advance(60, 0.001);
  t.ok(Math.abs(st1.cycle.co - coS) / coS < 0.01,
    'さらに 60 秒進めても流量が 1% 以上動かない（' + coS.toFixed(3) + ' → ' + st1.cycle.co.toFixed(3) + '）');

  t.section('成分ごとの出力が snapshot で往復する（C1）');
  var rt = new Sim({ tbv: 4000, reflex: 1 });
  rt.trace = false;
  rt.advance(12, 0.001);          // わざと過渡の途中（4 成分の値がばらばら）で写す
  var ro1 = rt.reflexOutputs();
  var rt2 = Sim.fromSnapshot(rt.snapshot());
  var ro2 = rt2.reflexOutputs();
  t.ok(ro1.sHr !== ro1.sVen, '過渡の途中では成分の値がそろっていない（' + ro1.sHr.toFixed(3) + ' と ' + ro1.sVen.toFixed(3) + '）');
  t.ok(Math.abs(ro1.sHr - ro2.sHr) < 1e-12 && Math.abs(ro1.sRes - ro2.sRes) < 1e-12 &&
    Math.abs(ro1.sCon - ro2.sCon) < 1e-12 && Math.abs(ro1.sVen - ro2.sVen) < 1e-12,
    'snapshot → fromSnapshot で 4 成分とも同じ値に戻る');
  var cp = rt.copy();
  t.ok(Math.abs(cp.sVen - rt.sVen) < 1e-12, 'copy() でも同じ');
  // 古い形（s しか無い snapshot）は 4 成分とも s として読む
  var oldSnap = rt.snapshot();
  delete oldSnap.sRes; delete oldSnap.sCon; delete oldSnap.sVen;
  var rt3 = Sim.fromSnapshot(oldSnap);
  t.ok(rt3.sRes === rt3.s && rt3.sCon === rt3.s && rt3.sVen === rt3.s,
    '第 2 段までの snapshot（s だけ）は 4 成分とも s として読む');
  // 反射を切ると 4 成分とも 0 へ戻る
  rt.set('reflex', 0);
  rt.advance(200, 0.001);          // いちばん遅い成分（20 秒）が 1e-4 を切るまで
  t.ok(rt.s === 0 && rt.sRes === 0 && rt.sCon === 0 && rt.sVen === 0,
    '反射を切ると 4 成分とも 0 に戻る');
  rt.reset();
  t.ok(rt.s === 0 && rt.sRes === 0 && rt.sCon === 0 && rt.sVen === 0, 'reset で 4 成分とも 0');
  var rs = new Sim({ tbv: 4000, reflex: 1 });
  rs.trace = false;
  rs.advance(10, 0.001);
  rs.reseed(12345);
  t.ok(isFinite(rs.sVen) && rs.sVen !== 0, 'reseed は反射の出力を壊さない');

  t.section('掃引は成分ごとの「いま効いている値」を固定する（C1）');
  var sw0 = new Sim({ tbv: 4000, reflex: 1 });
  sw0.trace = false;
  sw0.advance(12, 0.001);
  // effective() は 1 ステップ前の成分の値で作られているので、ここで作り直してから比べる
  var eNow = sw0.effective(), oNow = sw0.reflexOutputs();
  var dNow = Sim.DEFAULTS;
  t.ok(Math.abs(eNow.hr - dNow.hr * oNow.hrMul) < 1e-9 &&
    Math.abs(eNow.ras - dNow.ras * oNow.rasMul) < 1e-9 &&
    Math.abs(eNow.vu - (dNow.vu + oNow.vuAdd)) < 1e-9,
    '「いま効いている値」が成分ごとの倍率・加算と一致する');
  var swT = Eq.sweep(sw0, {});
  var p0 = null;
  swT.points.forEach(function (pt) { if (Math.abs(pt.dv) < 1e-9) p0 = pt; });
  t.ok(p0 != null && isFinite(p0.co), '過渡の途中でも掃引の差 0 の点が求まる（流量 ' + (p0 ? p0.co.toFixed(3) : '—') + ' L/分）');
  var swSettled = new Sim({ tbv: 4000, reflex: 1 });
  swSettled.trace = false;
  swSettled.settle();
  var swS = Eq.sweep(swSettled, {}), pS = null;
  swS.points.forEach(function (pt) { if (Math.abs(pt.dv) < 1e-9) pS = pt; });
  t.ok(Math.abs(pS.co - swSettled.cycle.co) < 0.02,
    '落ち着いたあとの掃引は平衡点を通る（曲線 ' + pS.co.toFixed(3) + '、周期平均 ' + swSettled.cycle.co.toFixed(3) + ' L/分）');
  t.log('過渡の途中に求めた曲線の差 0 の点は ' + p0.co.toFixed(3) + ' L/分で、そのときの周期平均（' +
    sw0.cycle.co.toFixed(3) + '）とは ' + Math.abs(p0.co - sw0.cycle.co).toFixed(3) +
    ' L/分 違う（反射が動いている途中なので、曲線は「いまの効き目で固定した世界」の平衡を指す）');
};
