/* 弁膜症と調律（仕様 3.2 c・d、3.6 の 7） */
'use strict';
module.exports = function (t, u) {
  var Sim = u.Sim;
  var B = u.run({});
  var m, s;

  t.section('弁膜症');
  m = u.run({ as: 1 }); u.line('大動脈弁狭窄', m);
  s = m._s;
  var grad = 0;
  s.advance(1.0, 0.001, function (x) { var g = x.P[0] - x.P[4]; if (g > grad) grad = g; });
  t.log('最大圧較差 ' + grad.toFixed(0) + ' mmHg');
  t.ok(grad > 40 && m.esp > B.esp + 20, '大動脈弁狭窄 → 左室と大動脈の圧較差・左室収縮期圧↑');

  m = u.run({ mr: 1 }); u.line('僧帽弁逆流', m);
  t.ok(m.regMv > 20 && m.svTotal > m.svFwd + 20 && m.pla > B.pla,
    '僧帽弁逆流 → 逆流量・全拍出 > 前方拍出・左房圧↑');

  m = u.run({ ar: 1 }); u.line('大動脈弁逆流', m);
  t.ok(m.regAo > 20 && m.edv > B.edv && m.pp > B.pp, '大動脈弁逆流 → 逆流量・拡張末期容量↑・脈圧↑');

  m = u.run({ ms: 1 }); u.line('僧帽弁狭窄', m);
  t.ok(m.pla > B.pla + 5 && m.edv < B.edv, '僧帽弁狭窄 → 左房圧↑・拡張末期容量↓');

  t.section('三尖弁逆流');
  var tr0 = u.run({ tr: 0 }), tr5 = u.run({ tr: 0.5 }), tr9 = u.run({ tr: 0.9 });
  u.line('三尖弁逆流 0.9', tr9);
  t.log('逆流量 0 / 0.5 / 0.9：' + tr0.regTv.toFixed(1) + ' / ' + tr5.regTv.toFixed(1) + ' / ' + tr9.regTv.toFixed(1) + ' mL');
  t.ok(tr0.regTv < 0.5, '三尖弁逆流なしでは逆流量がほぼ 0');
  t.ok(tr9.regTv > tr5.regTv && tr5.regTv > 1, '逆流の程度を上げると逆流量が増える');
  t.ok(tr9.cvp > B.cvp && tr9.co < B.co, '三尖弁逆流 → 中心静脈圧↑・肺を通る流量↓');
  t.ok(tr9.rvEdv > B.rvEdv, '右室が拡大する');

  t.section('右心系の弁（B2：4 つの弁を対称に）');
  // 三尖弁狭窄 ts
  var ts0 = u.run({ ts: 0 }), ts1 = u.run({ ts: 1 });
  u.line('三尖弁狭窄', ts1);
  t.log('三尖弁の平均圧較差 0 / 1：' + ts0.valves.tv.meanGrad.toFixed(2) + ' / ' + ts1.valves.tv.meanGrad.toFixed(2) + ' mmHg');
  t.ok(ts1.valves.tv.meanGrad > ts0.valves.tv.meanGrad + 1,
    '三尖弁狭窄 → 右房と右室の平均圧較差↑');
  t.ok(ts1.cvp > B.cvp + 1 && ts1.rvEdv < B.rvEdv,
    '三尖弁狭窄 → 中心静脈圧↑・右室拡張末期容量↓（' + ts1.cvp.toFixed(1) + ' mmHg、' + ts1.rvEdv.toFixed(0) + ' mL）');
  t.ok(ts1.co < B.co, '三尖弁狭窄 → 肺を通る流量↓');

  // 肺動脈弁狭窄 ps
  var ps1 = u.run({ ps: 1 });
  u.line('肺動脈弁狭窄', ps1);
  var pgrad = 0;
  ps1._s.advance(1.0, 0.001, function (x) { var g = x.P[2] - x.P[6]; if (g > pgrad) pgrad = g; });
  t.log('右室と肺動脈の最大圧較差 ' + pgrad.toFixed(1) + ' mmHg、平均圧較差 ' + ps1.valves.pv.meanGrad.toFixed(1));
  t.ok(pgrad > 15 && ps1.valves.pv.meanGrad > 5, '肺動脈弁狭窄 → 右室と肺動脈の圧較差↑');
  t.ok(ps1.rvEsp > B.rvEsp + 10, '肺動脈弁狭窄 → 右室収縮期圧↑（' + ps1.rvEsp.toFixed(0) + ' mmHg）');
  t.ok(ps1.pasys < B.pasys, '肺動脈弁狭窄 → 肺動脈収縮期圧↓（' + ps1.pasys.toFixed(0) + '）');

  // 肺動脈弁逆流 pr
  var pr0 = u.run({ pr: 0 }), pr5 = u.run({ pr: 0.5 }), pr9 = u.run({ pr: 0.9 });
  u.line('肺動脈弁逆流 0.9', pr9);
  t.log('肺動脈弁の逆流量 0 / 0.5 / 0.9：' + pr0.valves.pv.reg.toFixed(1) + ' / ' +
    pr5.valves.pv.reg.toFixed(1) + ' / ' + pr9.valves.pv.reg.toFixed(1) + ' mL/拍');
  t.ok(pr0.valves.pv.reg < 0.5, '肺動脈弁逆流なしでは逆流量がほぼ 0');
  t.ok(pr9.valves.pv.reg > pr5.valves.pv.reg && pr5.valves.pv.reg > 1, '程度を上げると逆流量が増える');
  t.ok(pr9.rvEdv > B.rvEdv && pr9.valves.pv.regFrac > 0.1,
    '肺動脈弁逆流 → 右室拡大（' + pr9.rvEdv.toFixed(0) + ' mL、逆流率 ' +
    (pr9.valves.pv.regFrac * 100).toFixed(0) + '%）');
  t.ok(pr9.padia < B.padia, '肺動脈弁逆流 → 肺動脈拡張期圧↓（' + pr9.padia.toFixed(1) + '）');

  t.section('弁ごとの集計（順流・逆流・逆流率・平均圧較差。A の 5 と B8）');
  [['基準', {}], ['大動脈弁狭窄', { as: 1 }], ['僧帽弁逆流', { mr: 1 }],
  ['三尖弁狭窄', { ts: 1 }], ['肺動脈弁逆流', { pr: 0.9 }]].forEach(function (c) {
    var x = u.run(c[1]);
    var v = x.valves;
    t.log(u.pad(c[0], 14) +
      ['av', 'mv', 'tv', 'pv'].map(function (k) {
        return k + ' 順 ' + v[k].fwd.toFixed(0) + ' 逆 ' + v[k].reg.toFixed(0) +
          ' 率 ' + (v[k].regFrac * 100).toFixed(0) + '% 圧較差 ' + v[k].meanGrad.toFixed(1);
      }).join(' / '));
    t.ok(['av', 'mv', 'tv', 'pv'].every(function (k) {
      return isFinite(v[k].fwd) && isFinite(v[k].reg) && v[k].reg >= -1e-9 &&
        v[k].regFrac >= 0 && v[k].regFrac <= 1 && isFinite(v[k].meanGrad);
    }), c[0] + '：4 つの弁すべてに順流・逆流・逆流率・平均圧較差が入る');
  });
  // 時系列の記録を切っていても拍ごとの集計に出る（B8 の依頼）
  var noTrace = new Sim({ ms: 1 });
  noTrace.trace = false;
  noTrace.settle(160, 0.001, 0.0005);
  t.ok(noTrace.lastBeat.wave === null && noTrace.lastBeat.valves.mv.meanGrad > 2,
    '時系列を記録していなくても僧帽弁の平均圧較差が出る（' +
    noTrace.lastBeat.valves.mv.meanGrad.toFixed(2) + ' mmHg）');
  // 狭窄の圧較差は順方向に流れているあいだだけで平均している
  t.ok(noTrace.lastBeat.valves.mv.tFwd > 0 && noTrace.lastBeat.valves.mv.tFwd < noTrace.T,
    '平均圧較差は順流のあいだ（' + noTrace.lastBeat.valves.mv.tFwd.toFixed(3) + ' 秒）だけで平均している');

  t.section('逆流率の定義（第 5 回の修正 F1）');
  /* 逆流率 ＝ 逆流量 ÷ 逆流のある弁を通る 1 回拍出量（心エコーの指針 Zoghbi 2017）。
   * 模型では「その弁を順方向に通った量」が分母で、これは
   * 「正味の前向きの 1 回拍出量 ＋ 逆流量」に等しい。 */
  [['大動脈弁逆流', { ar: 1 }, 'av'], ['僧帽弁逆流', { mr: 1 }, 'mv'], ['三尖弁逆流', { tr: 1 }, 'tv']].forEach(function (c) {
    var x = u.run(c[1]);
    var v = x.valves[c[2]];
    var want = v.reg / (v.net + v.reg);     // net ＝ 正味の前向きの 1 回拍出量
    t.log(c[0] + '：逆流 ' + v.reg.toFixed(1) + ' mL、前向き ' + v.net.toFixed(1) +
      ' mL、逆流率 ' + (v.regFrac * 100).toFixed(1) + '%（定義どおりなら ' + (want * 100).toFixed(1) + '%）');
    t.ok(v.reg > 20 && Math.abs(v.regFrac - want) <= 0.01 * want,
      c[0] + '：逆流率が「逆流量 ÷（正味の前向きの 1 回拍出量 ＋ 逆流量）」と 1% 以内で一致する');
    t.ok(v.regFrac > 0.25, c[0] + '：つまみ 1 で逆流率が 25% を超える（' + (v.regFrac * 100).toFixed(0) + '%）');
    // 逆流を入れていない弁は 0
    var others = ['av', 'mv', 'tv', 'pv'].filter(function (k) { return k !== c[2]; });
    t.ok(others.every(function (k) { return x.valves[k].regFrac < 0.02; }),
      c[0] + '：逆流を入れていない弁の逆流率はほぼ 0（' +
      others.map(function (k) { return k + ' ' + (x.valves[k].regFrac * 100).toFixed(1) + '%'; }).join('、') + '）');
  });
  // 逆流のつまみは計算の側では頭打ちにしていない（内容の担当が 0〜2.5 まで使う）
  [['ar', 'av'], ['mr', 'mv'], ['tr', 'tv']].forEach(function (c) {
    var p1 = {}, p2 = {};
    p1[c[0]] = 1; p2[c[0]] = 2.5;
    var a = u.run(p1), b = u.run(p2);
    t.ok(b.valves[c[1]].reg > a.valves[c[1]].reg && isFinite(b.map) && b._s.warnings.length === 0,
      c[0] + ' を 2.5 にしても頭打ちにならず、警告も出ない（逆流量 ' +
      a.valves[c[1]].reg.toFixed(0) + ' → ' + b.valves[c[1]].reg.toFixed(0) + ' mL）');
  });

  t.section('心房細動');
  var af = new Sim({ rhythm: 'af', hr: 100 });
  af.settle(120);
  var iv = [];
  var nb = af.beatCount;
  while (af.beatCount - nb < 40) { var c0 = af.beatCount; af.step(0.001); if (af.beatCount !== c0) iv.push(af.lastBeat.T); }
  var mn = Math.min.apply(null, iv), mx = Math.max.apply(null, iv), avg = iv.reduce(function (a, b) { return a + b; }, 0) / iv.length;
  t.log('拍の間隔：最小 ' + mn.toFixed(3) + ' 秒、最大 ' + mx.toFixed(3) + ' 秒、平均 ' + avg.toFixed(3) + ' 秒（設定 ' + (60 / 100).toFixed(3) + ' 秒）');
  t.ok(mx - mn > 0.15, '拍ごとの間隔がばらつく');
  t.ok(mx <= 0.6 * 1.36 && mn >= 0.6 * 0.64, '間隔のばらつきが平均の ±35% の範囲に収まる');
  t.near(avg, 0.6, 0.05, '間隔の平均が設定の心拍数に合う');
  t.ok(af.e.atrial === 0, '心房細動では心房の収縮がない');
  var afSv = af.lastBeat.svTotal;
  t.ok(afSv > 0 && isFinite(afSv), '心房細動でも 1 回拍出量が有限');

  // 同じ種なら同じ結果
  function afSeq(seed) {
    var x = new Sim({ rhythm: 'af', hr: 100, seed: seed });
    x.settle(40);
    var out = [], n0 = x.beatCount;
    while (x.beatCount - n0 < 10) { var k = x.beatCount; x.step(0.001); if (x.beatCount !== k) out.push(x.lastBeat.T.toFixed(6)); }
    return out.join(',');
  }
  t.ok(afSeq(1234) === afSeq(1234), '同じ種なら同じ間隔の並びになる');
  t.ok(afSeq(1234) !== afSeq(5678), '種を変えると並びが変わる');
  var afc = new Sim({ rhythm: 'af', hr: 100 }); afc.settle(60);
  var cp = afc.copy();
  t.ok(cp.rngSeed === afc.rngSeed, '複製でも種が引き継がれる');

  t.section('心房細動の周期平均（独立検証 F5・まとめ役の追記 3）');
  // 周期平均の心拍数は「窓の拍数 ÷ 窓の長さ」。拍ごとの心拍数（60÷その拍の長さ）を
  // 単純平均すると、間隔がばらつくぶん必ず設定より高く出る。
  function spread(a) { return Math.max.apply(null, a) - Math.min.apply(null, a); }
  [70, 130, 180].forEach(function (hr) {
    var x = u.settled({ rhythm: 'af', hr: hr }, null, 200, 0.0005);
    var hrs = [], cos = [], hrsS = [], cosS = [], mean = 0;
    for (var w = 0; w < 12; w++) {
      var n = x.cycleCount;
      while (x.cycleCount === n) x.step(0.001);
      hrs.push(x.cycle.hr); cos.push(x.cycle.co);
      hrsS.push(x.cycle.hrSmooth); cosS.push(x.cycle.coSmooth);
      mean += x.cycle.hr / 12;
    }
    t.log('設定 ' + hr + '：周期平均の心拍数 ' + Math.min.apply(null, hrs).toFixed(1) + '〜' +
      Math.max.apply(null, hrs).toFixed(1) + '（平均 ' + mean.toFixed(1) +
      '、拍ごとの平均 ' + x.cycle.hrMeanBeat.toFixed(1) + '、移動平均の幅 ' + spread(hrsS).toFixed(1) +
      '）、心拍出量の幅 ' + spread(cos).toFixed(2) + ' L/分（移動平均 ' + spread(cosS).toFixed(2) +
      '）、窓 ' + x._cycNb + ' 拍');
    t.ok(Math.abs(mean - hr) < hr * 0.04,
      '設定 ' + hr + '：周期平均の心拍数の平均が設定に近い（' + mean.toFixed(1) + '）');
    t.ok(x.cycle.hrMeanBeat >= x.cycle.hr - 1e-9,
      '設定 ' + hr + '：拍ごとの平均（旧定義）は必ず高めに出る');
    t.ok(x._cycNb >= 16, '設定 ' + hr + '：周期平均の窓が 16 拍以上（' + x._cycNb + ' 拍）');
    t.ok(spread(hrsS) < spread(hrs), '設定 ' + hr + '：移動平均のほうが心拍数のちらつきが小さい');
    /* ちらつきがもともと小さい（0.3 L/分 未満）ときは、移動平均の効き目が丸めの差に埋もれる。
     * 第 8 回の較正で静脈側が硬くなり、拍ごとのばらつきが小さくなったため条件を付けた。 */
    t.ok(spread(cos) < 0.3 || spread(cosS) < spread(cos),
      '設定 ' + hr + '：移動平均のほうが心拍出量のちらつきが小さい（もとの幅 ' + spread(cos).toFixed(2) + ' L/分）');
  });
  // 窓を長くした効果：平衡点が面からずれにくくなる（まとめ役の追記 3 の実測 0.077 L/分）
  var afw = u.settled({ rhythm: 'af', hr: 130 }, null, 240, 0.0005);
  var offWorst = 0;
  for (var w2 = 0; w2 < 10; w2++) {
    var nc = afw.cycleCount;
    while (afw.cycleCount === nc) afw.step(0.001);
    var sfw = u.Eq.surface(afw, afw.cycle);
    var d = Math.abs(sfw.co(afw.cycle.rap, afw.cycle.lap) - afw.cycle.co);
    if (d > offWorst) offWorst = d;
  }
  t.ok(offWorst < 0.08, "心房細動 130 で平衡点と面の差が 0.08 L/分 未満（" + offWorst.toFixed(3) + "）");
  // 洞調律では窓の決め方を変えていない
  var sinus = u.settled({ hr: 100, vent: 'ppv' }, null, 120, 0.0008);
  t.near(sinus.cycle.hr, 100, 1.5, '洞調律では周期平均の心拍数が設定どおり');
};
