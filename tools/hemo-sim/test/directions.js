/* 1 つの要素だけを変えたときに、向きが生理学どおりか（第 1 版から引き継ぎ） */
'use strict';
module.exports = function (t, u) {
  var D = u.Sim.DEFAULTS;
  var B = u.run({});
  var m;

  t.section('前負荷・後負荷・収縮性');
  m = u.run({ tbv: 5500 }); u.line('輸液 +500', m);
  t.ok(m.svTotal > B.svTotal && m.cvp > B.cvp && m.edv > B.edv, '血液量↑ → 拡張末期容量・1 回拍出量・中心静脈圧↑');

  m = u.run({ tbv: 4000 }); u.line('出血 −1000', m);
  t.ok(m.flow < B.flow * 0.8 && m.map < B.map && m.cvp < B.cvp && m.pmsfSys < B.pmsfSys,
    '出血 → 平均充満圧・中心静脈圧・流量・血圧↓');

  m = u.run({ vu: D.vu + 500 }); u.line('静脈拡張', m);
  t.ok(m.flow < B.flow && m.pmsfSys < B.pmsfSys, '無負荷血液量↑ → 平均充満圧・流量↓');

  m = u.run({ ras: D.ras * 1.5 }); u.line('体血管抵抗 ×1.5', m);
  t.ok(m.map > B.map && m.svTotal < B.svTotal && m.esv > B.esv && m.ea > B.ea,
    '後負荷↑ → 血圧↑・1 回拍出量↓・収縮末期容量↑・実効動脈エラスタンス↑');

  m = u.run({ ras: D.ras * 0.6 }); u.line('体血管抵抗 ×0.6', m);
  t.ok(m.map < B.map && m.svTotal > B.svTotal, '後負荷↓ → 血圧↓・1 回拍出量↑');

  m = u.run({ eesLv: D.eesLv * 0.35 }); u.line('左室収縮性 ×0.35', m);
  t.ok(m.ef < 0.4 && m.esv > B.esv && m.edv > B.edv && m.pla > B.pla && m.flow < B.flow,
    '収縮性↓ → 駆出率↓・収縮末期容量↑・拡張末期容量↑・左房圧↑・流量↓');

  m = u.run({ eesLv: D.eesLv * 1.6 }); u.line('左室収縮性 ×1.6', m);
  t.ok(m.esv < B.esv && m.ef > B.ef, '収縮性↑ → 収縮末期容量↓・駆出率↑');

  m = u.run({ stiffLv: 1.6 }); u.line('左室の硬さ ×1.6', m);
  t.ok(m.edv < B.edv && m.pla > B.pla && m.svTotal < B.svTotal,
    '拡張期の硬さ↑ → 拡張末期容量↓・左房圧↑・1 回拍出量↓（圧は高いのに前負荷は低い）');

  m = u.run({ rap: D.rap * 5 }); u.line('肺血管抵抗 ×5', m);
  t.ok(m.pam > B.pam + 8 && m.rvEdv > B.rvEdv && m.cvp > B.cvp && m.flow < B.flow && m.edv < B.edv,
    '肺血管抵抗↑ → 肺動脈圧↑・右室拡大・中心静脈圧↑・流量↓・左室の充満↓');

  m = u.run({ atrial: 0 }); u.line('心房収縮なし', m);
  t.ok(m.svTotal < B.svTotal, '心房収縮なし → 1 回拍出量↓');

  m = u.run({ rvs: D.rvs * 2 }); u.line('静脈抵抗 ×2', m);
  t.ok(m.flow < B.flow && m.cvp < B.cvp, '静脈還流の抵抗↑ → 流量↓・中心静脈圧↓');

  m = u.run({ eesRv: D.eesRv * 0.3 }); u.line('右室収縮性 ×0.3', m);
  t.ok(m.cvp > B.cvp && m.pla < B.pla && m.flow < B.flow,
    '右心不全 → 中心静脈圧↑・左房圧↓・流量↓');

  t.section('心拍数と弛緩');
  var hrs = [40, 55, 70, 90, 110, 130, 150, 170, 190];
  var cos = hrs.map(function (h) { return u.run({ hr: h }).flow; });
  t.log('心拍数 ' + hrs.join(' '));
  t.log('流量   ' + cos.map(function (x) { return x.toFixed(1); }).join(' '));
  var peak = hrs[cos.indexOf(Math.max.apply(null, cos))];
  t.ok(peak >= 90 && peak <= 170, '流量が最大になる心拍数が 90〜170（' + peak + '）');
  t.ok(cos[0] < B.flow && cos[cos.length - 1] < Math.max.apply(null, cos), '徐脈と極端な頻脈で流量↓');
  var st = hrs.map(function (h) { return u.run({ hr: h, relax: 1.5 }).flow; });
  var peakSt = hrs[st.indexOf(Math.max.apply(null, st))];
  t.log('弛緩が遅い ' + st.map(function (x) { return x.toFixed(1); }).join(' '));
  t.ok(peakSt < peak, '弛緩が遅い心臓では最適な心拍数が低い（' + peakSt + '）');
};
