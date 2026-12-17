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
};
