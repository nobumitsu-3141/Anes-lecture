/* 乱数試験：画面のつまみの範囲内で 300 組（種固定）（仕様 3.6 の 9） */
'use strict';
module.exports = function (t, u) {
  var Sim = u.Sim, O2 = u.O2, Eq = u.Eq, D = Sim.DEFAULTS;

  // 画面のつまみで動かせる範囲（最小, 最大）
  var RANGES = {
    hr: [30, 200], tbv: [3200, 7000], vu: [2500, 4200],
    ras: [0.25, 2.4], rvs: [0.02, 0.2], cas: [0.6, 2.6], cvs: [50, 200],
    rap: [0.02, 0.5], cap: [1.5, 8], cvp: [5, 25],
    eesLv: [0.5, 6], eesRv: [0.08, 1.2], stiffLv: [0.5, 3], stiffRv: [0.5, 3],
    relax: [0.6, 2.5],
    as: [0, 1], ar: [0, 1], ms: [0, 1], mr: [0, 1], tr: [0, 1],
    // 第 2 パスで足したつまみ（独立検証 V4）。弁 4 つ・中隔・バルーン。
    ts: [0, 1], ps: [0, 1], pr: [0, 1],
    esSys: [10, 120], esDia: [0.3, 4],
    iabpVol: [20, 50], iabpRise: [0.02, 0.12],
    reflexSet: [55, 115],
    effusion: [0, 500],
    peepCm: [0, 25], vt: [150, 900], rr: [4, 40], tiFrac: [0.15, 0.6],
    cl: [15, 250], ccw: [30, 300], raw: [2, 60],
    ecmo: [0, 7], lvad: [0, 7],
    mapSet: [50, 120]
  };
  var VENTS = ['none', 'spont', 'ppv'];
  var RHY = ['sinus', 'af'];

  // 擬似乱数（種を固定）
  var seed = 987654321;
  function rnd() { seed = (seed * 48271) % 2147483647; return seed / 2147483647; }
  function pick(k) { var r = RANGES[k]; return r[0] + rnd() * (r[1] - r[0]); }

  var N = 300;
  var bad = [], worstVol = 0, minVol = Infinity, faults = 0;
  for (var i = 0; i < N; i++) {
    var p = {};
    for (var k in RANGES) p[k] = pick(k);
    /* 無負荷血液量の上限は effective() の丸めと同じ tbv−400 まで広げる
     * （負荷血液量が下限に当たる状態＝独立検証 V1 の範囲も試す）。 */
    p.vu = Math.min(p.vu, p.tbv - 400);
    p.vent = VENTS[Math.floor(rnd() * 3)];
    p.rhythm = RHY[Math.floor(rnd() * 2)];
    p.reflex = rnd();                       // 0〜1 の連続値（独立検証 V4）
    p.septOn = rnd() < 0.15 ? 0 : 1;
    p.iabp = rnd() < 0.25 ? rnd() : 0;
    p.disconnect = rnd() < 0.1 ? 1 : 0;
    p.atrial = rnd() < 0.1 ? 0 : 1;
    p.seed = 1000 + i;
    var s = new Sim(p);
    s.advance(14, 0.001);
    var m = s.lastBeat, cy = s.cycle;
    var why = null;
    if (s.fault) { faults++; }
    for (var j = 0; j < 8; j++) {
      if (!isFinite(s.V[j])) why = '容量が非数（' + j + '）';
      else if (s.V[j] < 0) why = '容量が負（' + j + '）';
    }
    if (!why && !isFinite(s.VL)) why = '肺の気量が非数';
    // 比べる相手は「最後に反映した指示値」。反射は無負荷血液量を毎瞬動かすので、
    // 進めたあとの指示値と比べると 1 ステップぶんの差が残り、保存の検査にならない。
    var target = s.sbvApplied;
    var rel = Math.abs(s.totalVolume() - target) / target;
    if (rel > worstVol) worstVol = rel;
    if (!why && rel > 1e-9) why = '血液量の保存が崩れた（相対誤差 ' + rel.toExponential(2) + '）';
    if (!why && m) {
      ['map', 'flow', 'co', 'svTotal', 'edv', 'esv', 'ef', 'cvp', 'pla', 'pam', 'edp', 'svr', 'pvr', 'coupling', 'pva']
        .forEach(function (key) { if (!isFinite(m[key])) why = '指標 ' + key + ' が非数'; });
    }
    if (!why && cy) {
      ['rap', 'raPos', 'lap', 'co', 'flow', 'pit', 'vVasc', 'vHeart', 'ppv', 'svv']
        .forEach(function (key) { if (!isFinite(cy[key])) why = '周期平均 ' + key + ' が非数'; });
    }
    if (!why) {
      var o = O2.compute(Math.max(cy ? cy.flow : 0, 0), { hb: 5 + rnd() * 13, sao2: 70 + rnd() * 30, vo2: 120 + rnd() * 500 });
      if (!isFinite(o.do2) || !isFinite(o.svo2) || o.svo2 < -0.001 || o.svo2 > 100.001) why = '酸素の指標が壊れた';
    }
    if (why) bad.push({ i: i, why: why, p: p });
    if (m && isFinite(m.flow)) minVol = Math.min(minVol, m.flow);
  }

  t.log(N + ' 組を試した。非数で立て直した回数 ' + faults + '、血液量の最大の相対誤差 ' + worstVol.toExponential(2));
  if (bad.length) {
    bad.slice(0, 5).forEach(function (b) {
      t.log('  問題 ' + b.i + '：' + b.why + ' ' + JSON.stringify(b.p));
    });
  }
  t.ok(bad.length === 0, 'すべての組で、非数なし・容量は負にならない・保存される・指標が有限（問題 ' + bad.length + ' 件）');
  t.ok(faults === 0, '乱数試験の範囲では非数による立て直しが起きない（' + faults + ' 回）');

  t.section('端の値だけを集めた組み合わせ');
  var extremes = [
    { hr: 200, tbv: 3200, vu: 2600, ras: 0.25, ecmo: 7, lvad: 7, vent: 'ppv', peepCm: 25, vt: 900, rr: 40 },
    { hr: 30, tbv: 7000, vu: 2500, ras: 2.4, effusion: 500, as: 1, ms: 1, mr: 1, ar: 1, tr: 1 },
    { eesLv: 0.5, eesRv: 0.08, stiffLv: 3, stiffRv: 3, relax: 2.5, rap: 0.5, vent: 'spont', peepCm: 25 },
    { tbv: 3200, vu: 2600, ecmo: 7, vent: 'ppv', peepCm: 25, cl: 15, ccw: 30, raw: 60, rr: 40, reflex: 1 },
    { tbv: 7000, vu: 2500, cvs: 50, cas: 0.6, hr: 200, rhythm: 'af', lvad: 7 }
  ];
  extremes.forEach(function (p, idx) {
    var s = new Sim(p);
    s.advance(16, 0.001);
    var okAll = isFinite(s.totalVolume()) && isFinite(s.VL);
    for (var j = 0; j < 8; j++) if (!isFinite(s.V[j]) || s.V[j] < 0) okAll = false;
    var m = s.lastBeat;
    if (!m || !isFinite(m.map) || !isFinite(m.flow)) okAll = false;
    var tgt = s.sbvApplied;
    okAll = okAll && Math.abs(s.totalVolume() - tgt) / tgt < 1e-9 && Math.abs(s.volLeak) < 1e-6;
    t.ok(okAll, '端の組み合わせ ' + (idx + 1) + ' でも壊れない（血圧 ' +
      (m && isFinite(m.map) ? m.map.toFixed(0) : '?') + '、流量 ' + (m && isFinite(m.flow) ? m.flow.toFixed(2) : '?') + '）');
  });

  t.section('端の状態からの掃引');
  var se = new Sim({ tbv: 3400, vu: 2800, eesLv: 0.8, vent: 'ppv', peepCm: 15 });
  se.settle(120);
  var sw = Eq.sweep(se, {});
  t.ok(sw.points.length >= 6 && sw.points.every(function (q) { return isFinite(q.co) && isFinite(q.rap) && isFinite(q.lap); }),
    '厳しい条件からでも掃引が有限の点を返す（' + sw.points.length + ' 点、' + sw.ms.toFixed(0) + ' ミリ秒）');
};
