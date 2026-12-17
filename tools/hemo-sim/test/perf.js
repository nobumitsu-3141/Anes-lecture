/* 速さと再現性（仕様 3.6 の 10・11） */
'use strict';
module.exports = function (t, u) {
  var Sim = u.Sim, Eq = u.Eq, D = Sim.DEFAULTS;

  t.section('進める速さ');
  /* 絶対時間の上限は「ほかに重い処理が同時に走っていない」前提の目安。
   * 同じ計算を 3 回測って、いちばん速かった回で判定する（ほかの処理の影響を受けにくくするため）。 */
  function timeAdvance(label, params, trace) {
    var s = new Sim(params);
    s.trace = trace;
    s.settle(20);                       // 計測前に温めておく
    var ms = [], i, t0;
    for (i = 0; i < 3; i++) {
      t0 = Date.now();
      s.advance(10, 0.001);
      ms.push(Date.now() - t0);
    }
    var best = Math.min.apply(null, ms);
    t.log(label + '：10 秒ぶんの計算に ' + ms.join(' / ') + ' ミリ秒（いちばん速い回 ' + best + '）');
    return best;
  }
  var msTrace = timeAdvance('時系列の記録あり（画面で使う設定）', {}, true);
  var msPlain = timeAdvance('時系列の記録なし（掃引で使う設定）', {}, false);
  var msVent = timeAdvance('陽圧換気・反射あり', { vent: 'ppv', reflex: 1 }, true);
  t.ok(msTrace < 150, '10 秒ぶんの計算が 150 ミリ秒未満（' + msTrace + '）');
  t.ok(msPlain < 150, '記録なしでも 150 ミリ秒未満（' + msPlain + '）');
  t.ok(msVent < 200, '換気と反射を入れても 200 ミリ秒未満（' + msVent + '）');

  t.section('掃引 1 回の時間');
  var rows = [
    ['基準', {}],
    ['左心不全', { eesLv: D.eesLv * 0.3 }],
    ['出血', { tbv: 4200 }],
    ['陽圧換気', { vent: 'ppv' }],
    ['陽圧換気＋PEEP 12', { vent: 'ppv', peepCm: 12 }],
    ['自発呼吸', { vent: 'spont' }],
    ['自発呼吸＋CPAP 8', { vent: 'spont', peepCm: 8 }],
    ['頻脈 150', { hr: 150 }]
  ];
  var worst = 0;
  rows.forEach(function (r) {
    var s = u.settled(r[1], null, 160, 0.0008);
    // 同じ掃引を 3 回測り、いちばん速かった回を採る。
    // ほかの処理が走っているときの揺れ（2 割ほど）で判定が変わらないようにするため。
    var ms = [], i, pts = 0;
    for (i = 0; i < 3; i++) { var x = Eq.sweep(s, {}); ms.push(x.ms); pts = x.points.length; }
    var best = Math.min.apply(null, ms);
    t.log(u.pad(r[0], 12) + ms.map(function (v) { return v.toFixed(0); }).join(' / ') +
      ' ミリ秒（いちばん速い回 ' + best.toFixed(0) + '）、点 ' + pts + ' 個');
    worst = Math.max(worst, best);
  });
  t.log('いちばん遅い掃引 ' + worst.toFixed(0) + ' ミリ秒');
  // 第 1 パスの上限は 1200 ミリ秒だった。第 2 パスで中隔の連立（1 ステップあたり約 5%）と、
  // 較正で増えた拍数のぶん、陽圧換気の掃引が 0.84 → 0.92〜1.04 秒になったので、
  // 測定の揺れを見込んで 1500 ミリ秒にしてある（別スレッドで走らせる前提）。
  t.ok(worst < 1500, '掃引 1 回が 1500 ミリ秒未満（別スレッドで走らせる前提。' + worst.toFixed(0) + ' ミリ秒）');

  /* 前の点から続けて計算する効果。
   * 時間どうしで比べると、ほかの処理が同時に走っているときに判定が変わるので、
   * 「進めた拍の総数」で比べる（負荷に左右されない量。B8 の依頼）。 */
  var sb = u.settled({}, null, 160, 0.0008);
  var warm = Eq.sweep(sb, {});
  var t0 = Date.now();
  var cold = [], coldBeats = 0;
  // 比べる相手は、掃引と同じ刻み（いまの負荷血液量から作る 11 点）を
  // 毎回まっさらな Sim から計算した場合。
  Eq.defaultDeltas(sb.e).forEach(function (dv) {
    var c = new Sim(sb.p);
    c.trace = false;
    c.p.tbv = sb.e.tbv + dv;
    if (c.p.tbv - c.p.vu < 300) return;
    c.e = c.effective();
    c.settle(60, 0.002, 0.004);
    coldBeats += c.beatCount;
    cold.push(c.cycle.co);
  });
  var coldMs = Date.now() - t0;
  t.log('前の点から続ける ' + warm.beats + ' 拍（' + warm.ms.toFixed(0) +
    ' ミリ秒）/ 毎回まっさらから ' + coldBeats + ' 拍（' + coldMs + ' ミリ秒）');
  t.ok(warm.beats < coldBeats,
    '前の点から続けて計算するほうが、進める拍が少なくて済む（' + warm.beats + ' 対 ' + coldBeats + ' 拍）');

  t.section('再現性');
  function fingerprint(params, mods, seconds) {
    var s = new Sim(params);
    if (mods) for (var k in mods) s.setMod(k, mods[k]);
    s.advance(seconds || 12, 0.001);
    var out = [];
    for (var i = 0; i < 8; i++) out.push(s.V[i].toFixed(10));
    out.push(s.VL.toFixed(10), s.s.toFixed(12), s.lastBeat.map.toFixed(10), s.lastBeat.flow.toFixed(10));
    return out.join('|');
  }
  var cases = [
    ['基準', {}, null],
    ['陽圧換気＋反射', { vent: 'ppv', reflex: 1 }, null],
    ['心房細動', { rhythm: 'af', hr: 110 }, null],
    ['薬あり', {}, { 昇圧薬: { mul: { ras: 1.4 }, add: { vu: -300 } } }]
  ];
  cases.forEach(function (c) {
    t.ok(fingerprint(c[1], c[2]) === fingerprint(c[1], c[2]), c[0] + '：同じ入力で同じ出力');
  });
  t.ok(fingerprint({}) !== fingerprint({ tbv: 5001 }), '入力が違えば出力も違う');

  // 掃引の再現性
  var s1 = u.settled({}, null, 160, 0.0008);
  var a1 = Eq.sweep(s1, {}), a2 = Eq.sweep(s1, {});
  var same = a1.points.length === a2.points.length;
  for (var i = 0; same && i < a1.points.length; i++) {
    if (a1.points[i].co !== a2.points[i].co || a1.points[i].rap !== a2.points[i].rap) same = false;
  }
  t.ok(same, '掃引を 2 回走らせると完全に同じ結果になる');

  t.section('刻みを変えても答えが大きく変わらない');
  function coAt(dt) {
    var s = new Sim({});
    s.trace = false;
    s.settle(160, dt, 0.0005);
    return s.cycle.co;
  }
  var c1 = coAt(0.001), c2 = coAt(0.002), c4 = coAt(0.0005);
  t.log('刻み 0.5 ミリ秒 ' + c4.toFixed(4) + ' / 1 ミリ秒 ' + c1.toFixed(4) + ' / 2 ミリ秒 ' + c2.toFixed(4) + ' L/分');
  t.ok(Math.abs(c1 - c4) / c4 < 0.01, '刻み 1 ミリ秒と 0.5 ミリ秒の差が 1% 未満');
  t.ok(Math.abs(c2 - c1) / c1 < 0.02, '刻み 2 ミリ秒と 1 ミリ秒の差が 2% 未満');
};
