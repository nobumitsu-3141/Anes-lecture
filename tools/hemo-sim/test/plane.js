/* 循環平衡：静脈還流平面の式が成り立つか（仕様 3.4、3.6 の 2） */
'use strict';
module.exports = function (t, u) {
  var Eq = u.Eq, D = u.Sim.DEFAULTS;
  var TOL = 2.0;      // 残差の許容（mL）

  var cases = [
    ['基準', {}],
    ['出血 1 L（右房圧が負）', { tbv: 4000 }],
    ['出血 1.4 L（右房圧が負）', { tbv: 3600 }],
    ['輸液 ＋1 L', { tbv: 6000 }],
    ['静脈拡張', { vu: D.vu + 600 }],
    ['左心不全', { eesLv: D.eesLv * 0.3 }],
    ['左心不全＋輸液', { eesLv: D.eesLv * 0.3, tbv: 5700, hr: 85 }],
    ['右心不全', { eesRv: D.eesRv * 0.3 }],
    ['タンポナーデ', { effusion: 250 }],
    ['肺塞栓', { rap: D.rap * 7, hr: 100 }],
    ['PEEP 10（無呼吸）', { peepCm: 10 }],
    ['陽圧換気', { vent: 'ppv' }],
    ['陽圧換気＋PEEP 8', { vent: 'ppv', peepCm: 8 }],
    ['陽圧換気＋内因性 PEEP', { vent: 'ppv', rr: 30, raw: 25 }],
    ['自発呼吸', { vent: 'spont' }],
    ['自発呼吸＋CPAP 8', { vent: 'spont', peepCm: 8 }],
    ['静脈脱血・動脈送血 3 L', { eesLv: D.eesLv * 0.3, ecmo: 3 }],
    ['左室脱血 3 L', { eesLv: D.eesLv * 0.3, lvad: 3 }],
    ['僧帽弁逆流', { mr: 1 }],
    ['大動脈弁逆流', { ar: 1 }],
    ['三尖弁逆流', { tr: 0.9 }],
    ['僧帽弁狭窄', { ms: 1 }],
    ['頻脈 150', { hr: 150 }],
    ['徐脈 45', { hr: 45 }],
    ['心房細動', { rhythm: 'af', hr: 110 }],
    ['出血＋陽圧換気', { tbv: 4200, vent: 'ppv' }],
    ['出血＋反射', { tbv: 4200, reflex: 1 }]
  ];

  t.section('平面の式 Vvasc ＝ Cs·raPos ＋ Cp·(LAP − pit) ＋ CO·W ＋ Qecmo·cas·ras');
  t.log(u.pad('条件', 24) + u.pad('RAP', 8) + u.pad('raPos', 8) + u.pad('LAP', 8) + u.pad('pit', 7) + u.pad('CO', 7) + u.pad('Vvasc', 8) + '残差(mL)');
  var worst = 0, worstName = '';
  cases.forEach(function (c) {
    var s = u.settled(c[1], null, 200, 0.0005);
    var r = Eq.residual(s, { beats: 24, cycles: 8 });
    var m = r.mean;
    t.log(u.pad(c[0], 24) + u.pad(m.rap.toFixed(2), 8) + u.pad(m.raPos.toFixed(2), 8) +
      u.pad(m.lap.toFixed(2), 8) + u.pad(m.pit.toFixed(2), 7) + u.pad(m.co.toFixed(2), 7) +
      u.pad(m.vVasc.toFixed(0), 8) + r.residual.toFixed(2));
    if (Math.abs(r.residual) > Math.abs(worst)) { worst = r.residual; worstName = c[0]; }
    t.ok(Math.abs(r.residual) < TOL, c[0] + '：残差 ' + r.residual.toFixed(2) + ' mL（< ' + TOL + '）');
  });
  t.log('いちばん大きい残差 ' + worst.toFixed(2) + ' mL（' + worstName + '）');
  t.ok(cases.length >= 15, '条件の数が 15 以上（' + cases.length + ' 条件）');

  t.section('中隔を介した相互作用を入れても平面の式は変わらない');
  // 平面の式は血管の性質だけから来るので、心臓の中の話（中隔）で残差は変わらないはず。
  [['急性の右室圧負荷', { rap: D.rap * 8, eesRv: D.eesRv * 0.7, hr: 100 }],
  ['タンポナーデ', { effusion: 250 }],
  ['左室脱血 6 L/分', { eesLv: D.eesLv * 0.3, lvad: 6 }],
  ['右室圧負荷＋陽圧換気', { rap: D.rap * 6, vent: 'ppv', peepCm: 8 }]].forEach(function (c) {
    var on = u.settled(c[1], null, 200, 0.0005);
    var offP = {}, k;
    for (k in c[1]) offP[k] = c[1][k];
    offP.septOn = 0;
    var off = u.settled(offP, null, 200, 0.0005);
    var rOn = Eq.residual(on, { beats: 24, cycles: 8 });
    var rOff = Eq.residual(off, { beats: 24, cycles: 8 });
    t.log(u.pad(c[0], 22) + '中隔あり 残差 ' + rOn.residual.toFixed(2) + ' mL（Vs の拡張末期 ' +
      on.lastBeat.vsept.ed.toFixed(2) + ' mL）/ 中隔なし 残差 ' + rOff.residual.toFixed(2) + ' mL');
    t.ok(Math.abs(rOn.residual) < TOL, c[0] + '（中隔あり）：残差 ' + rOn.residual.toFixed(2) + ' mL（< ' + TOL + '）');
    t.ok(Math.abs(rOff.residual) < TOL, c[0] + '（中隔なし）：残差 ' + rOff.residual.toFixed(2) + ' mL（< ' + TOL + '）');
  });

  t.section('画面が使う周期平均（sim.cycle）からの残差');
  // 画面は重い meanState ではなく sim.cycle を使う。窓が呼吸周期の整数倍から
  // 半拍ぶんずれるので残差はこちらのほうが大きいが、流量に直すと十分小さいことを示す。
  [['基準', {}], ['陽圧換気', { vent: 'ppv' }], ['自発呼吸', { vent: 'spont' }],
  ['内因性 PEEP', { vent: 'ppv', rr: 30, raw: 25 }], ['心房細動', { rhythm: 'af', hr: 110 }],
  ['心房細動＋陽圧換気', { rhythm: 'af', hr: 110, vent: 'ppv' }]].forEach(function (c) {
    var s = u.settled(c[1], null, 220, 0.0005);
    var sf = Eq.surface(s);
    var coErr = Math.abs(sf.residual) / sf.W * 60 / 1000;     // 残差を流量に直す（L/分）
    t.log(u.pad(c[0], 22) + '残差 ' + sf.residual.toFixed(2) + ' mL ＝ 流量にして ' + coErr.toFixed(3) + ' L/分');
    t.ok(coErr < 0.1, c[0] + '：周期平均からの残差が流量にして 0.1 L/分 未満');
  });

  t.section('右房圧が負のときの扱い');
  var bleed = u.settled({ tbv: 3600 }, null, 200, 0.0005);
  var mb = Eq.meanState(bleed, { beats: 24 });
  t.log('平均右房圧 ' + mb.rap.toFixed(2) + ' mmHg、raPos ' + mb.raPos.toFixed(2) + ' mmHg');
  t.ok(mb.rap < 0, '出血で平均右房圧が負になる条件になっている');
  t.ok(mb.raPos >= 0 && mb.raPos > mb.rap, 'raPos は 0 以上で、平均右房圧より大きい');
  // raPos を使わずに平均右房圧をそのまま入れると残差が大きくなることを示す
  var cf = Eq.coefficients(bleed.e, mb);
  var badPred = cf.Cs * mb.rap + cf.Cp * (mb.lap - mb.pit) + mb.qMean.pul * cf.W;
  t.ok(Math.abs(mb.vVasc - badPred) > 50,
    '平均右房圧をそのまま使うと残差が大きい（' + (mb.vVasc - badPred).toFixed(0) + ' mL）ので raPos が必要');

  t.section('平面の係数と原法との対応');
  var s0 = u.settled({}, null, 200, 0.0005);
  var sf = Eq.surface(s0);
  t.log('Cs ' + sf.Cs.toFixed(2) + ' / Cp ' + sf.Cp.toFixed(2) + ' / Ws ' + sf.Ws.toFixed(2) +
    ' / Wp ' + sf.Wp.toFixed(2) + ' / W ' + sf.W.toFixed(2) + ' / Gs ' + sf.Gs.toFixed(2) + ' / Gp ' + sf.Gp.toFixed(2));
  t.near(sf.Gs, sf.Cs / sf.W, 1e-9, 'Gs ＝ Cs/W');
  t.near(sf.Gp, sf.Cp / sf.W, 1e-9, 'Gp ＝ Cp/W');
  t.ok(sf.Gs > sf.Gp, '体循環のほうが右房圧に対する感度が大きい（原法と同じ向き）');
  t.near(sf.co(s0.cycle.rap, s0.cycle.lap), s0.cycle.co, 0.25, '平面の式がいまの平衡点の流量を再現する');

  t.section('平面の傾きの向き');
  t.ok(sf.co(s0.cycle.rap + 2, s0.cycle.lap) < sf.co(s0.cycle.rap, s0.cycle.lap),
    '右房圧が上がると平面の示す流量は減る');
  t.ok(sf.co(s0.cycle.rap, s0.cycle.lap + 2) < sf.co(s0.cycle.rap, s0.cycle.lap),
    '左房圧が上がると平面の示す流量は減る');
  var r2 = sf.rapOf(s0.cycle.co, s0.cycle.lap);
  t.ok(r2 !== null && Math.abs(r2 - s0.cycle.rap) < 0.3, '流量と左房圧から右房圧を逆算できる');

  t.section('raPos の滑らかな「ひざ」');
  var f = sf.raPosOf;
  t.ok(f(5) > 4.9 && f(5) < 5.1, '十分正のところでは raPos ≒ 平均右房圧');
  t.ok(f(-5) >= 0 && f(-5) < 0.6, '十分負のところでは raPos ≒ 0');
  t.ok(f(0) > 0 && f(0) < 1.5, '0 付近では中間の値になる（ひざ）');
  var mono = true;
  for (var x = -8; x < 12; x += 0.25) if (f(x + 0.25) < f(x) - 1e-9) mono = false;
  t.ok(mono, 'raPos は平均右房圧について単調に増える');

  t.section('古典的な図（右房圧と流量）');
  var g = Eq.guyton2d(s0);
  t.log('体循環の平均充満圧 ' + g.pmsfSys.toFixed(1) + ' mmHg、静脈還流抵抗 ' + g.rvr.toFixed(3) +
    ' mmHg·秒/mL、頭打ちの高さ ' + g.plateau.toFixed(2) + ' L/分');
  t.near(g.rvr, s0.e.rvs + s0.e.ras * s0.e.cas / (s0.e.cas + s0.e.cvs), 1e-9, '静脈還流抵抗の式が合っている');
  t.near(g.vr(s0.cycle.rap), s0.cycle.co, 0.1, '静脈還流曲線がいまの平衡点を通る');
  t.ok(g.vr(s0.cycle.rap + 3) < g.vr(s0.cycle.rap), '右房圧が上がると還流量が減る');
  t.ok(g.plateau > g.vr(0), '右房圧が 0 より下がると頭打ちになる');
  // 曲線（平面の切り口）が流量 0 と交わる右房圧は pmsfPlane。
  // 体循環だけの式 vrSys は pmsfSys で 0 になる（別の量なので別に確かめる）。
  t.near(g.vr(g.pmsfPlane), 0, 0.05, '右房圧が pmsfPlane に等しいと曲線の還流量が 0');
  t.near(g.vrSys(g.pmsfSys), 0, 0.05, '体循環だけの式は平均充満圧で還流量が 0');

  t.section('古典的な図の曲線が、補助循環・換気・出血・バルーンでも平衡点を通る（独立検証 F2）');
  // 第 1 パスは体循環だけの式で曲線を作っていたため、静脈脱血・動脈送血があると
  // 曲線が心拍出量から最大 0.57 L/分ずれていた。
  [['基準', {}],
  ['静脈脱血・動脈送血 3 L/分', { eesLv: D.eesLv * 0.3, ecmo: 3 }],
  ['静脈脱血・動脈送血 4 L/分＋出血', { eesLv: D.eesLv * 0.3, ecmo: 4, tbv: 4200 }],
  ['静脈脱血・動脈送血 2 L/分＋左室脱血 2 L/分', { eesLv: D.eesLv * 0.3, ecmo: 2, lvad: 2 }],
  ['静脈脱血・動脈送血 3 L/分＋陽圧換気', { eesLv: D.eesLv * 0.3, ecmo: 3, vent: 'ppv', peepCm: 8 }],
  ['左室脱血 4 L/分', { eesLv: D.eesLv * 0.3, lvad: 4 }],
  ['出血 1 L', { tbv: 4000 }],
  ['陽圧換気＋PEEP 10', { vent: 'ppv', peepCm: 10 }],
  ['大動脈内バルーンパンピング', { eesLv: D.eesLv * 0.4, iabp: 1 }]].forEach(function (c) {
    var s = u.settled(c[1], null, 220, 0.0005);
    var m = Eq.meanState(s, { beats: 24, cycles: 8 });
    var gg = Eq.guyton2d(s, m);
    var d = gg.vr(m.rap) - m.co;
    var dSys = gg.vrSys(m.rap) - m.co;
    t.log(u.pad(c[0], 32) + 'CO ' + m.co.toFixed(2) + ' / 体循環の流量 ' + m.flow.toFixed(2) +
      ' / 曲線 ' + gg.vr(m.rap).toFixed(2) + '（差 ' + d.toFixed(3) + '）' +
      ' / 体循環だけの式 ' + gg.vrSys(m.rap).toFixed(2) + '（差 ' + dSys.toFixed(3) + '）');
    t.ok(Math.abs(d) < 0.1, c[0] + '：曲線が平衡点を通る（差 ' + d.toFixed(3) + ' L/分 < 0.1）');
  });
};
