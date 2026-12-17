/* 第 5 回の修正
 *   F2  上乗せごとの上限（cap）と、反射による頻脈の上限（180/分）
 *   F3  settleJob()・settle() の既定の拍数の上限
 *   F4  時刻と拍・周期の番号を付け替える入口（rebaseClock）
 * （F1 の逆流率は test/valves.js、F5 の「数値から始める」は test/patient.test.js） */
'use strict';
module.exports = function (t, u) {
  var Sim = u.Sim;

  t.section('F2-1 上乗せごとの上限（cap）');
  // 上限まではふつうに上がる
  var c1 = new Sim({ hr: 70 });
  c1.setMod('atropine', { mul: { hr: 1.4 }, cap: { hr: 90 } });
  c1.e = c1.effective();
  t.near(c1.e.hr, 90, 1e-9, '70 × 1.4 ＝ 98 は上限 90 に戻る');
  // 上限に届かなければそのまま
  var c2 = new Sim({ hr: 60 });
  c2.setMod('atropine', { mul: { hr: 1.4 }, cap: { hr: 90 } });
  c2.e = c2.effective();
  t.near(c2.e.hr, 84, 1e-9, '60 × 1.4 ＝ 84 は上限 90 に届かないのでそのまま');
  // もともと上限より上なら、その上乗せは効かない（下げない）
  var c3 = new Sim({ hr: 138 });
  c3.setMod('atropine', { mul: { hr: 1.4 }, cap: { hr: 100 } });
  c3.e = c3.effective();
  t.near(c3.e.hr, 138, 1e-9, 'もともと上限より上なら、その上乗せでは下がらない（138 のまま）');
  // 加算にも効く・上限のないキーには効かない
  var c4 = new Sim({ hr: 70, ras: 0.93 });
  c4.setMod('x', { add: { hr: 50 }, mul: { ras: 2 }, cap: { hr: 100 } });
  c4.e = c4.effective();
  t.ok(Math.abs(c4.e.hr - 100) < 1e-9 && Math.abs(c4.e.ras - 1.86) < 1e-9,
    '加算にも上限が効き、上限を書いていないキー（体血管抵抗）はそのまま');
  // cap の無い上乗せは今までと完全に同じ（上限を十分高くした場合と差 0）
  function runMod(mod) {
    var s = new Sim({ hr: 70, reflex: 1 });
    s.setMod('m', mod);
    s.trace = false;
    s.settle(120, 0.001, 0.0008);
    var b = s.lastBeat;
    return [b.map, b.co, b.hr, b.sbp, b.dbp, b.pla, b.cvp, b.edv];
  }
  var noCap = runMod({ mul: { hr: 1.2 }, add: { ras: 0.1 } });
  var hiCap = runMod({ mul: { hr: 1.2 }, add: { ras: 0.1 }, cap: { hr: 1e6 } });
  var worst = 0;
  for (var i = 0; i < noCap.length; i++) worst = Math.max(worst, Math.abs(noCap[i] - hiCap[i]));
  t.ok(worst === 0, 'cap の無い上乗せは、上限を十分高くした場合と差 0（最大差 ' + worst + '）');

  // snapshot・fromSnapshot で cap が保たれる
  var cs = new Sim({ hr: 70 });
  cs.setMod('atropine', { mul: { hr: 1.4 }, cap: { hr: 90 } });
  var snap = cs.snapshot();
  var cs2 = Sim.fromSnapshot(snap, false);
  t.ok(snap.mods.atropine.cap && snap.mods.atropine.cap.hr === 90 &&
    cs2.mods.atropine.cap && cs2.mods.atropine.cap.hr === 90 &&
    Math.abs(cs2.e.hr - 90) < 1e-9,
    'snapshot と fromSnapshot で cap が保たれる（復元後の心拍数 ' + cs2.e.hr.toFixed(1) + '/分）');
  // 複製でも保たれる
  t.ok(cs.copy().mods.atropine.cap.hr === 90, 'copy() でも cap が保たれる');

  t.section('F2-2 反射による頻脈の上限（180/分。モデルの仮定）');
  t.ok(Sim.REFLEX_HR.max === 180, 'Sim.REFLEX_HR.max が 180（読むだけ）');
  // 極端な条件（心タンポナーデ＋出血）で反射 1
  var ex = new Sim({ reflex: 1, effusion: 600, tbv: 3600, hr: 95 });
  ex.trace = false;
  ex.settle();
  t.log('心タンポナーデ 600 mL ＋ 出血（全血液量 3600 mL）・心拍数のつまみ 95・反射 1：' +
    '心拍数 ' + ex.lastBeat.hr.toFixed(1) + '/分、平均動脈圧 ' + ex.lastBeat.map.toFixed(1) + ' mmHg、' +
    '反射の倍率 ' + ex.reflexOutputs().hrMul.toFixed(3));
  t.ok(ex.e.hr <= 180 + 1e-9 && ex.lastBeat.hr <= 182,
    '極端な条件で反射 1 にしても 180/分 を超えない（' + ex.e.hr.toFixed(1) + '/分）');
  t.ok(Math.abs(ex.e.hr - ex.reflexOutputs().hrMul * 95) < 1e-6,
    'reflexOutputs().hrMul は上限を当てたあとの実際の倍率（つまみ × 倍率 ＝ いま効いている心拍数）');
  // つまみ自体が 180 より上なら、つまみの値のまま
  var hi = new Sim({ reflex: 1, hr: 200, tbv: 3600 });
  hi.trace = false;
  hi.settle(60, 0.001, 0.002);
  t.ok(Math.abs(hi.e.hr - 200) < 1e-9 && Math.abs(hi.reflexOutputs().hrMul - 1) < 1e-9,
    'つまみ 200/分・反射 1 では 200 のまま（倍率 1）');
  // 反射が上限に当たっていない状態では、倍率は上がる側の係数どおり
  var md = new Sim({ reflex: 1, tbv: 4200 });
  md.trace = false;
  md.settle(120, 0.001, 0.0008);
  var ro = md.reflexOutputs();
  t.ok(md.e.hr < 180 && Math.abs(ro.hrMul - (1 + Sim.REFLEX_HR.up * ro.gain * ro.s)) < 1e-9,
    '上限に当たらない範囲では倍率が 1 ＋ 0.9 × 利得 × 出力 のまま（' + md.e.hr.toFixed(1) + '/分）');

  t.section('F3 落ち着かせる拍数の既定');
  // set の直後でも心房細動として扱う（this.e ではなく、つまみと上乗せから決める）
  var af = new Sim({});
  af.set('rhythm', 'af');
  t.ok(af.settleJob().maxBeats >= 200,
    "sim.set('rhythm','af') の直後でも既定の上限が 200 拍以上（" + af.settleJob().maxBeats + ' 拍）');
  // 上乗せで反射を入れた場合も同じ（p を見る）
  var r0 = new Sim({});
  t.ok(r0.settleJob().maxBeats === 80, '無呼吸・反射なしの既定は 80 拍のまま');
  // 頻脈では「120 秒ぶんの拍数」が効く
  var fast = new Sim({ hr: 150, reflex: 1 });
  t.ok(fast.settleJob().maxBeats === 300,
    '心拍数 150/分・反射ありの既定は 300 拍（120 秒ぶん。' + fast.settleJob().maxBeats + ' 拍）');
  var slow = new Sim({ hr: 70, reflex: 1 });
  t.ok(slow.settleJob().maxBeats === 200,
    '心拍数 70/分・反射ありの既定は 200 拍（140 拍ぶんより大きいほう）');
  // 明示した値は変わらない
  t.ok(fast.settleJob({ maxBeats: 100 }).maxBeats === 100, '明示した maxBeats はそのまま');
  // 心拍数が上がれば上限も上がる（反射で頻脈になる状態）
  var an = new Sim({ hr: 95, reflex: 0.5, ras: 0.35, tbv: 4300 });
  an.trace = false;
  var job = an.settleJob();
  var start = job.maxBeats;
  job.step();
  t.log('反射で頻脈になる状態：既定の上限 ' + start + ' → ' + job.maxBeats + ' 拍、' +
    '止まったのは ' + job.beats + ' 拍（' + job.reason + '）、心拍数 ' + an.lastBeat.hr.toFixed(1) + '/分');
  t.ok(job.maxBeats >= start, '心拍数が上がれば既定の上限も上がる（後戻りしない）');
  t.ok(job.converged, '反射で頻脈になる状態でも既定のままで落ち着いたと判定できる');

  t.section('F4 時刻と拍・周期の番号の付け替え（rebaseClock）');
  /* 付け替えた計算と付け替えない計算を 30 秒進めて、圧・容量が差 0（時刻だけが平行移動）。 */
  [['陽圧換気', { vent: 'ppv', peepCm: 5 }], ['自発呼吸', { vent: 'spont' }],
    ['心房細動', { rhythm: 'af' }], ['反射あり', { reflex: 1, tbv: 4500 }]].forEach(function (c) {
    var s0 = new Sim(c[1]);
    s0.trace = false;
    s0.settle(60, 0.001, 0.002);
    var sp = s0.snapshot();
    var a = Sim.fromSnapshot(sp, false);
    var b = Sim.fromSnapshot(sp, false);
    var off = 1234.5;
    b.rebaseClock({ t: a.t + off, beatCount: 1000, cycleCount: 77 });
    t.ok(Math.abs(b.t - (a.t + off)) < 1e-12 && b.beatCount === 1000 && b.cycleCount === 77,
      c[0] + '：時刻と拍・周期の番号が指定の値になる');
    var wP = 0, wV = 0, wT = 0, wVL = 0, n = 0;
    for (var k = 0; k < 30000; k++) {
      a.step(0.001); b.step(0.001);
      for (var q = 0; q < Sim.NS; q++) {
        var dp = Math.abs(a.P[q] - b.P[q]), dv = Math.abs(a.V[q] - b.V[q]);
        if (dp > wP) wP = dp;
        if (dv > wV) wV = dv;
      }
      var dvl = Math.abs(a.VL - b.VL);
      if (dvl > wVL) wVL = dvl;
      var dt0 = Math.abs((b.t - a.t) - off);
      if (dt0 > wT) wT = dt0;
      n++;
    }
    t.log(c[0] + '：30 秒（' + n + ' ステップ）で 圧の最大差 ' + wP.toExponential(1) +
      '、容量の最大差 ' + wV.toExponential(1) + '、肺の気量の最大差 ' + wVL.toExponential(1) +
      '、拍 ' + (a.beatCount) + ' と ' + (b.beatCount - 1000) + '、乱数の状態 ' + a.rngA + '・' + b.rngA);
    t.ok(wP === 0 && wV === 0 && wVL === 0,
      c[0] + '：付け替えても圧・容量・肺の気量が差 0（換気の位相も乱数の列も変わらない）');
    t.ok(wT < 1e-9, c[0] + '：時刻の差は平行移動のまま（最大のずれ ' + wT.toExponential(1) + ' 秒）');
    t.ok(a.beatCount === b.beatCount - 1000 && a.rngA === b.rngA,
      c[0] + '：拍の番号の進み方と乱数の状態も同じ');
  });
  // 画面がいまやっている「直接ずらす」やり方と同じ結果になる（入口に置き換えてよい）
  var ds = new Sim({ vent: 'ppv' });
  ds.trace = false;
  ds.settle(60, 0.001, 0.002);
  var sp2 = ds.snapshot();
  var m1 = Sim.fromSnapshot(sp2, false), m2 = Sim.fromSnapshot(sp2, false);
  var offs = 321.0;
  m1.t += offs; m1.beat.t0 += offs; m1._cyc.t0 += offs; m1.beatCount = 500; m1.cycleCount = 33;
  m2.rebaseClock({ t: m2.t + offs, beatCount: 500, cycleCount: 33 });
  var same = m1.t === m2.t && m1.beat.t0 === m2.beat.t0 && m1._cyc.t0 === m2._cyc.t0 &&
    m1.beatCount === m2.beatCount && m1.cycleCount === m2.cycleCount;
  m1.advance(10, 0.001); m2.advance(10, 0.001);
  t.ok(same && m1.lastBeat.map === m2.lastBeat.map && m1.lastBeat.t === m2.lastBeat.t,
    '画面がいまやっている「直接ずらす」やり方と同じ結果になる（入口に置き換えられる）');
};
