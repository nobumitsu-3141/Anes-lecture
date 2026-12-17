/* 補助循環・圧受容器反射・心膜・薬の上乗せ（第 1 版から引き継ぎ） */
'use strict';
module.exports = function (t, u) {
  var D = u.Sim.DEFAULTS;
  var B = u.run({});
  var m;

  t.section('心膜とタンポナーデ');
  m = u.run({ effusion: 250 }); u.line('心嚢液 250', m);
  t.ok(m.flow < B.flow * 0.8 && m.cvp > B.cvp + 4 && m.edv < B.edv && Math.abs(m.cvp - m.pla) < 4,
    'タンポナーデ → 流量↓・中心静脈圧↑・拡張末期容量↓・左右の充満圧が近づく');
  t.ok(m.pperi > B.pperi + 4, '心嚢内圧が上がる（' + m.pperi.toFixed(1) + ' mmHg）');

  t.section('補助循環');
  var hf = u.run({ eesLv: D.eesLv * 0.3 }); u.line('左心不全', hf);
  m = u.run({ eesLv: D.eesLv * 0.3, ecmo: 3 }); u.line(' ＋静脈脱血・動脈送血 3L', m);
  t.ok(m.map > hf.map && m.cvp < hf.cvp && m.flow > hf.flow && m.coNative < hf.coNative,
    '送血で血圧・全流量↑、中心静脈圧↓、自己拍出↓');
  t.ok(m.esv > hf.esv, '後負荷が上がり左室の収縮末期容量が増える');
  t.near(m.ecmo, 3, 0.2, '設定どおりの流量が流れている');

  m = u.run({ eesLv: D.eesLv * 0.3, lvad: 3 }); u.line(' ＋左室脱血 3L', m);
  t.ok(m.edv < hf.edv && m.pla < hf.pla && m.map > hf.map,
    '左室から脱血すると左室が小さくなり左房圧↓・血圧↑');
  t.near(m.lvad, 3, 0.3, '設定どおりの流量が流れている');

  t.section('圧受容器反射');
  var b0 = u.run({ tbv: 4200 });
  m = u.run({ tbv: 4200, reflex: 1, mapSet: B.map }, null, 150); u.line('出血＋反射', m);
  t.ok(m.map > b0.map && m.hr > 75, '反射ありで血圧が保たれ心拍数↑');
  t.ok(m.pmsfSys > b0.pmsfSys, '無負荷血液量が動員されて平均充満圧が上がる');
  m = u.run({ reflex: 1, mapSet: B.map }, null, 120);
  t.ok(Math.abs(m.map - B.map) < 2 && Math.abs(m.hr - 70) < 3, '基準では反射を入れても変わらない');

  t.section('薬の上乗せ（mods）');
  var mods = { 昇圧薬: { mul: { ras: 1.4 }, add: { vu: -300 } } };
  m = u.run({}, mods);
  u.line('昇圧薬', m);
  t.ok(m.map > B.map + 10, '血管を締めて血液を動員すると血圧が上がる');
  var inotrope = { 強心薬: { mul: { eesLv: 1.5, eesRv: 1.3 }, add: { hr: 10 } } };
  m = u.run({ eesLv: D.eesLv * 0.3 }, inotrope);
  t.ok(m.flow > hf.flow && m.pla < hf.pla, '強心薬で流量↑・左房圧↓');
  var s2 = u.settled({}, mods);
  s2.setMod('昇圧薬', null);
  s2.settle(120);
  t.near(s2.lastBeat.map, B.map, 1.5, '上乗せを外すともとに戻る');

  t.section('複製と落ち着くまで進める');
  var a = u.settled({ tbv: 5300 });
  var c = a.copy();
  c.settle(40);
  t.near(c.lastBeat.flow, a.lastBeat.flow, 0.05, '複製してから進めても同じ状態を保つ');
  t.ok(c !== a && c.V !== a.V, '複製は別の実体');
  var before = a.lastBeat.flow;
  a.p.tbv = 4300; a.settle(120);
  t.ok(a.lastBeat.flow < before, '条件を変えて落ち着かせると新しい定常状態になる');
  t.ok(Math.abs(c.lastBeat.flow - before) < 0.1, 'もとの複製は影響を受けない');
};
