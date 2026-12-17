/* 血液量の保存と、非数（NaN）への備え（仕様 3.2 a・g、3.6 の 1） */
'use strict';
module.exports = function (t, u) {
  var Sim = u.Sim;

  t.section('長時間・条件を変え続けても総量が保存される');
  var s = new Sim({});
  s.settle(40);
  // 擬似乱数で条件を変えながら 120 秒ぶん進める
  var seed = 7, rnd = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  var worst = 0, worstWhere = '';
  var keys = ['hr', 'ras', 'eesLv', 'eesRv', 'stiffLv', 'tbv', 'vu', 'effusion', 'ecmo', 'lvad', 'mr', 'ar', 'as', 'ms', 'tr', 'peepCm', 'vt', 'rr'];
  for (var i = 0; i < 120; i++) {
    var k = keys[Math.floor(rnd() * keys.length)];
    switch (k) {
      case 'hr': s.p.hr = 30 + rnd() * 160; break;
      case 'ras': s.p.ras = 0.3 + rnd() * 1.6; break;
      case 'eesLv': s.p.eesLv = 0.5 + rnd() * 4; break;
      case 'eesRv': s.p.eesRv = 0.1 + rnd() * 0.9; break;
      case 'stiffLv': s.p.stiffLv = 0.6 + rnd() * 2; break;
      case 'tbv': s.p.tbv = 3400 + rnd() * 3200; break;
      case 'vu': s.p.vu = 2600 + rnd() * 1000; break;
      case 'effusion': s.p.effusion = rnd() * 400; break;
      case 'ecmo': s.p.ecmo = rnd() < 0.5 ? 0 : rnd() * 6; break;
      case 'lvad': s.p.lvad = rnd() < 0.5 ? 0 : rnd() * 6; break;
      case 'mr': s.p.mr = rnd() < 0.5 ? 0 : rnd(); break;
      case 'ar': s.p.ar = rnd() < 0.5 ? 0 : rnd(); break;
      case 'as': s.p.as = rnd() < 0.5 ? 0 : rnd(); break;
      case 'ms': s.p.ms = rnd() < 0.5 ? 0 : rnd(); break;
      case 'tr': s.p.tr = rnd() < 0.5 ? 0 : rnd(); break;
      case 'peepCm': s.p.peepCm = rnd() * 20; break;
      case 'vt': s.p.vt = 200 + rnd() * 700; break;
      case 'rr': s.p.rr = 6 + rnd() * 24; break;
    }
    if (i % 17 === 0) s.p.vent = ['none', 'ppv', 'spont'][Math.floor(rnd() * 3)];
    s.advance(1.0, 0.001);
    var target = s.sbvApplied;
    var rel = Math.abs(s.totalVolume() - target) / target;
    if (rel > worst) { worst = rel; worstWhere = 'i=' + i + ' key=' + k; }
  }
  t.log('最大の相対誤差 ' + worst.toExponential(2) + '（' + worstWhere + '）、指示外の出入り ' + s.volLeak.toExponential(2) + ' mL');
  t.ok(worst < 1e-9, '総血液量の相対誤差が 1e-9 以内');
  t.ok(Math.abs(s.volLeak) < 1e-6, '流れ以外で出入りした指示外の量が 1e-6 mL 未満（血液が湧かない）');
  var neg = false;
  for (var j = 0; j < 8; j++) if (!(s.V[j] >= 0)) neg = true;
  t.ok(!neg, 'どの部屋の容量も負にならない');

  t.section('極端な条件でも容量が負にならない（流出を絞る）');
  var hard = new Sim({ tbv: 3800, vu: 3400, ecmo: 6, hr: 200, ras: 0.3, mr: 1, ar: 1 });
  hard.advance(20, 0.001);
  var minV = Infinity;
  for (var q = 0; q < 8; q++) minV = Math.min(minV, hard.V[q]);
  t.log('いちばん小さい部屋の容量 ' + minV.toFixed(3) + ' mL、総量 ' + hard.totalVolume().toFixed(6) + ' mL（指示 ' + hard.sbvApplied.toFixed(6) + '）');
  t.ok(minV >= 0, '容量が負にならない');
  t.ok(Math.abs(hard.totalVolume() - hard.sbvApplied) / hard.sbvApplied < 1e-9, '極端な条件でも保存');

  t.section('反射を入れても血液が湧かない');
  var rf = new Sim({ tbv: 4200, reflex: 1, vent: 'ppv' });
  rf.advance(40, 0.001);
  t.log('指示外の出入り ' + rf.volLeak.toExponential(2) + ' mL、総量 ' + rf.totalVolume().toFixed(6) + ' mL（指示 ' + rf.sbvApplied.toFixed(6) + '）');
  t.ok(Math.abs(rf.totalVolume() - rf.sbvApplied) / rf.sbvApplied < 1e-9, '反射で無負荷血液量が動いても保存される');
  t.ok(Math.abs(rf.volLeak) < 1e-6, '指示外の出入りがない');

  t.section('非数への備え');
  var bad = new Sim({});
  bad.settle(20);
  var before = bad.lastBeat.flow;
  bad.V[0] = NaN;                       // わざと壊す
  bad.advance(2.0, 0.001);
  t.ok(bad.fault !== null, '非数を検出して理由を sim.fault に入れる（' + bad.fault + '）');
  t.ok(bad.totalVolume() > 0 && isFinite(bad.totalVolume()), '直前の健全な状態に戻って計算が続く');
  bad.advance(3.0, 0.001);
  t.ok(isFinite(bad.lastBeat.flow) && Math.abs(bad.lastBeat.flow - before) < 0.5, '戻したあとの流量がもとに近い');

  var bad2 = new Sim({});
  bad2.settle(20);
  bad2.VL = Infinity;
  bad2.advance(2.0, 0.001);
  t.ok(bad2.fault !== null && isFinite(bad2.VL), '肺の気量が無限大になっても立て直す');
};
