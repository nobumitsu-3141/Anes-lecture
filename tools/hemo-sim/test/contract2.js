/* 第 2 パスで直した「約束」の検査
 * （第 1 版の監査 F01〜F18 と、第 1 パスの独立検証 F1〜F13 に 1 件ずつ対応する） */
'use strict';
module.exports = function (t, u) {
  var Sim = u.Sim, Eq = u.Eq, D = Sim.DEFAULTS;

  // ---------------------------------------------------------- 刻み（F11・検証 F1）
  t.section('大きな刻みを渡しても破綻しない（第 1 版 F11・独立検証 F1）');
  function runDt(dt, p, sec) {
    var s = new Sim(p || {});
    s.trace = false;
    s.settle(60, 0.001, 0.002);
    var v0 = s.totalVolume();
    s.advance(sec || 12, dt);
    var vmin = Infinity, i;
    for (i = 0; i < Sim.NS; i++) if (s.V[i] < vmin) vmin = s.V[i];
    return {
      s: s, co: s.cycle.co, map: s.cycle.map, vmin: vmin,
      cons: Math.abs(s.totalVolume() - v0) / v0, faults: s.faultCount, sub: s.substeps
    };
  }
  [[0.001, '刻み 1 ミリ秒'], [0.002, '刻み 2 ミリ秒'], [1 / 60, '画面 1 コマ（16.7 ミリ秒）'],
  [0.033, '2 コマ（33 ミリ秒）'], [0.1, '100 ミリ秒']].forEach(function (c) {
    var base = runDt(c[0], {});
    var ppv = runDt(c[0], { vent: 'ppv', peepCm: 8 });
    t.log(u.pad(c[1], 26) + '基準：流量 ' + base.co.toFixed(2) + '、血圧 ' + base.map.toFixed(1) +
      '、保存の相対誤差 ' + base.cons.toExponential(1) + '、最小容量 ' + base.vmin.toFixed(1) +
      ' ／ 陽圧換気：流量 ' + ppv.co.toFixed(2) + '、保存 ' + ppv.cons.toExponential(1) +
      '、細分 ' + ppv.sub + ' 回');
    t.ok(base.co > 4.5 && base.co < 6 && base.map > 70 && base.map < 110,
      c[1] + '：基準の流量・血圧が妥当な範囲（' + base.co.toFixed(2) + ' L/分、' + base.map.toFixed(0) + ' mmHg）');
    t.ok(ppv.co > 4 && ppv.co < 6, c[1] + '：陽圧換気でも流量が妥当（' + ppv.co.toFixed(2) + ' L/分）');
    t.ok(base.cons < 1e-9 && ppv.cons < 1e-9, c[1] + '：血液量が保存される');
    t.ok(base.vmin > -1e-6 && ppv.vmin > -1e-6, c[1] + '：容量が負にならない');
    t.ok(base.faults === 0 && ppv.faults === 0, c[1] + '：立て直し（fault）が起きない');
  });
  // 1 ミリ秒で進めた答えと、画面 1 コマで進めた答えが近い
  var fine = runDt(0.001, { vent: 'ppv' }), frame = runDt(1 / 60, { vent: 'ppv' });
  t.ok(Math.abs(fine.co - frame.co) < 0.15,
    '画面 1 コマで進めても答えが 1 ミリ秒のときと近い（' + fine.co.toFixed(3) + ' 対 ' + frame.co.toFixed(3) + ' L/分）');
  t.ok(Sim.LIMITS.dtMax === 0.002, '内部の 1 ステップの上限が公開されている（' + Sim.LIMITS.dtMax + ' 秒）');

  t.section('advance が頼まれた時間ぶん進む（端数を持ち越す）');
  var adv = new Sim({});
  adv.trace = false;
  var t0 = adv.t;
  for (var f = 0; f < 60; f++) adv.advance(1 / 60, 0.001);
  t.near(adv.t - t0, 1.0, 1e-9, '1/60 秒を 60 回で、ちょうど 1 秒進む');
  t.ok(Math.abs(adv.advanced - 1 / 60) <= 0.001 + 1e-12,
    '実際に進んだ秒数が sim.advanced に入る（' + adv.advanced.toFixed(4) + ' 秒。端数は次回へ持ち越す）');
  var adv2 = new Sim({});
  adv2.advance(0, 0.001);
  t.ok(adv2.advanced === 0 && adv2.t === 0, '0 秒を渡しても壊れない');

  // ------------------------------------------- 複製と保存（F14・検証 F4）
  t.section('snapshot → fromSnapshot が「逆」になっている（第 1 版 F14・独立検証 F4）');
  [['基準', {}], ['陽圧換気', { vent: 'ppv', peepCm: 6 }],
  ['心房細動', { rhythm: 'af', hr: 130 }],
  ['心房細動＋陽圧換気', { rhythm: 'af', hr: 130, vent: 'ppv' }],
  ['反射あり', { reflex: 0.5, tbv: 4400 }],
  ['補助循環', { eesLv: D.eesLv * 0.3, ecmo: 3, lvad: 1 }]].forEach(function (c) {
    var a = new Sim(c[1]);
    a.trace = false;
    a.settle(80, 0.001, 0.002);
    a.advance(13.37, 0.001);                 // 拍の途中・呼吸の途中で止める
    var b = Sim.fromSnapshot(a.snapshot());
    b.trace = false;
    var Tdiff = Math.abs(a.T - b.T);
    a.advance(6, 0.001); b.advance(6, 0.001);
    var dv = 0, i;
    for (i = 0; i < Sim.NS; i++) dv = Math.max(dv, Math.abs(a.V[i] - b.V[i]));
    var dT = Math.abs(a.T - b.T), dp = 0;
    for (i = 0; i < Sim.NS; i++) dp = Math.max(dp, Math.abs(a.P[i] - b.P[i]));
    t.log(u.pad(c[0], 22) + '復元直後の拍の長さの差 ' + Tdiff.toExponential(1) +
      ' 秒、6 秒進めたあとの容量の差 ' + dv.toExponential(2) + ' mL、圧の差 ' +
      dp.toExponential(2) + ' mmHg、拍の長さの差 ' + dT.toExponential(2) + ' 秒');
    t.ok(Tdiff < 1e-12, c[0] + '：いま進んでいる拍の長さが復元される');
    // 拍・周期の「途中までの集計」は snapshot に入らないので、ここでは状態量（容量・圧・
    // 拍の長さ）が一致することを確かめる（周期平均は窓の切れ目がずれるため一致しない）。
    t.ok(dv < 1e-9 && dp < 1e-9 && dT < 1e-12,
      c[0] + '：往復のあと同じだけ進めると軌道が一致する');
  });
  var cp = (function () {
    var x = new Sim({ rhythm: 'af', hr: 120 });
    x.settle(60, 0.001, 0.002);
    x.advance(3.3, 0.001);
    var y = x.copy();
    x.advance(5, 0.001); y.advance(5, 0.001);
    var d = 0;
    for (var i2 = 0; i2 < Sim.NS; i2++) d = Math.max(d, Math.abs(x.V[i2] - y.V[i2]));
    return d;
  })();
  t.ok(cp < 1e-9, 'copy() でも心房細動の拍の並びが一致する（容量の差 ' + cp.toExponential(1) + ' mL）');
  // 種から始め直す入口（B8 の依頼）
  var rs = new Sim({ rhythm: 'af', hr: 110 });
  rs.settle(40, 0.001, 0.002);
  /* 拍の切れ目ごとに「次の拍の長さ（擬似乱数で決めた計画値）」を集める。
   * lastBeat.T は実際にかかった時間なので、刻みの切り上げで ±1 ミリ秒ずれる。 */
  function nextIntervals(s, n) {
    var out = [], k;
    while (out.length < n) { k = s.beatCount; s.step(0.001); if (s.beatCount !== k) out.push(s.T); }
    return out.join(',');
  }
  var seq1 = nextIntervals(rs, 7);
  rs.reseed(12345);
  var seqA = nextIntervals(rs, 7);
  rs.reseed(12345);
  var seqB = nextIntervals(rs, 7);
  /* いまの拍の長さは種を入れ直す前に決まっており、次の 1 拍は「実際にかかった時間」が
   * 刻みの切り上げで ±1 ミリ秒ずれるので、3 拍目からを比べる。 */
  function tail(x) { return x.split(',').slice(2).join(','); }
  t.ok(tail(seqA) === tail(seqB) && tail(seqA) !== tail(seq1),
    'reseed(種) で同じ拍の並びを繰り返せる');

  // ------------------------------------------- 収縮末期の点（F08・検証 F6）
  t.section('収縮末期の点が収縮末期圧容積関係の線の上に乗る（第 1 版 F08・独立検証 F6）');
  t.log(u.pad('条件', 18) + u.pad('esv', 8) + u.pad('esPoint.v', 11) + u.pad('差', 8) +
    u.pad('点の経壁圧', 11) + u.pad('線の圧', 10) + '差(mmHg)');
  [['基準', {}], ['大動脈弁狭窄', { as: 1 }], ['僧帽弁逆流', { mr: 1 }], ['大動脈弁逆流', { ar: 1 }],
  ['僧帽弁狭窄', { ms: 1 }], ['左心不全', { eesLv: D.eesLv * 0.3 }], ['タンポナーデ', { effusion: 250 }],
  ['陽圧換気', { vent: 'ppv', peepCm: 8 }], ['頻脈 150', { hr: 150 }],
  ['左室脱血 5 L/分', { eesLv: D.eesLv * 0.3, lvad: 5 }]].forEach(function (c) {
    var s = u.settled(c[1], null, 200, 0.0005);
    var m = s.lastBeat, pt = m.esPoint;
    var line = m.espvr.ees * (pt.v - m.espvr.v0) + m.espvr.p0;
    t.log(u.pad(c[0], 18) + u.pad(m.esv.toFixed(1), 8) + u.pad(pt.v.toFixed(1), 11) +
      u.pad((pt.v - m.esv).toFixed(1), 8) + u.pad(pt.ptm.toFixed(1), 11) +
      u.pad(line.toFixed(1), 10) + (pt.ptm - line).toFixed(2));
    t.ok(Math.abs(pt.ptm - line) < 0.5,
      c[0] + '：収縮末期の点が線の上に乗る（差 ' + (pt.ptm - line).toFixed(3) + ' mmHg）');
    t.ok(Math.abs(pt.act - 1) < 2e-3,
      c[0] + '：収縮末期の点は活性がほぼ最大（' + pt.act.toFixed(4) + '）の時刻で取っている');
    t.ok(m.edPoint && isFinite(m.edPoint.v) && isFinite(m.edPoint.ptm) &&
      m.rvEsPoint && isFinite(m.rvEsPoint.ptm), c[0] + '：拡張末期の点・右室の点も入る');
  });

  // ------------------------------------------- 指標の定義（F09・検証 F7）
  t.section('1 回拍出量と実効動脈エラスタンスの定義（第 1 版 F09・独立検証 F7）');
  [['基準', {}], ['僧帽弁逆流', { mr: 1 }], ['大動脈弁逆流', { ar: 1 }],
  ['左室脱血 3 L/分', { eesLv: D.eesLv * 0.3, lvad: 3 }],
  ['静脈脱血・動脈送血 3 L/分', { eesLv: D.eesLv * 0.3, ecmo: 3 }]].forEach(function (c) {
    var m = u.run(c[1], null, 200);
    t.log(u.pad(c[0], 24) + '全量 ' + m.svTotal.toFixed(1) + ' / 前方 ' + m.svFwd.toFixed(1) +
      ' / 自己心拍出 ' + m.coNative.toFixed(2) + ' / 肺を通る ' + m.co.toFixed(2) +
      ' / 全身 ' + m.flow.toFixed(2) + '、Ea(全量) ' + m.eaTotal.toFixed(2) +
      ' / Ea(前方) ' + m.eaFwd.toFixed(2));
    t.ok(m.svTotal >= m.svFwd - 1e-9, c[0] + '：全量 ≧ 前方への量');
    t.ok(Math.abs(m.eaTotal - m.esp / m.svTotal) < 1e-9 &&
      Math.abs(m.eaFwd - m.esp / m.svFwd) < 1e-9, c[0] + '：Ea の 2 つの定義が式どおり');
    t.ok(m.couplingFwd >= m.coupling - 1e-12, c[0] + '：前方で割った結合の指標のほうが大きい');
  });
  var mr = u.run({ mr: 1 }, null, 200);
  t.ok(mr.eaFwd > mr.eaTotal + 0.3,
    '僧帽弁逆流では前方拍出で割った実効動脈エラスタンスのほうが大きい（' +
    mr.eaFwd.toFixed(2) + ' 対 ' + mr.eaTotal.toFixed(2) + '）');

  // ------------------------------------------- 脈圧変動（F10）
  t.section('脈圧変動が読めない理由を返す（第 1 版 F10）');
  [['無呼吸', {}, '無呼吸'], ['自発呼吸', { vent: 'spont' }, '自発呼吸'],
  ['心房細動＋陽圧換気', { rhythm: 'af', hr: 110, vent: 'ppv' }, '心房細動'],
  ['心房細動＋自発呼吸', { rhythm: 'af', hr: 110, vent: 'spont' }, '心房細動'],
  ['回路を外す', { vent: 'ppv', disconnect: 1 }, '無呼吸']].forEach(function (c) {
    var s = u.settled(c[1], null, 160, 0.0008);
    t.ok(s.cycle.ppvValid === false && typeof s.cycle.ppvReason === 'string' &&
      s.cycle.ppvReason.indexOf(c[2]) >= 0,
      c[0] + '：読めない理由が返る（' + s.cycle.ppvReason + '）');
    t.ok(s.cycle.ppv != null, c[0] + '：値そのものは残る（黙って消さない）');
  });
  var ok1 = u.settled({ vent: 'ppv', tbv: 4200 }, null, 200, 0.0005);
  t.ok(ok1.cycle.ppvValid === true && ok1.cycle.ppvReason === null,
    '陽圧換気・洞調律では「読める」と返る（脈圧変動 ' + ok1.cycle.ppv.toFixed(1) + '%）');
  // 呼吸数・心拍数を変えても、同じ循環の状態なら脈圧変動は大きく変わらない
  var ppvs = [];
  [[12, 70], [12, 100], [20, 70], [20, 100], [8, 55]].forEach(function (c) {
    var s = u.settled({ vent: 'ppv', tbv: 4200, rr: c[0], hr: c[1] }, null, 240, 0.0005);
    /* 心拍と呼吸の周期は割り切れないので、脈圧変動（直近 4 周期の平均）は落ち着いたあとも
     * 呼吸と心拍の位相のうなり（周期 数十秒）で ±1.5% ほどゆっくり揺れる。settle が止まる位相で
     * 値が変わらないように、落ち着いたあとの 12 周期の平均で比べる（第 4 回の修正 D2 で
     * 換気中の settle が早く止まるようになったため。変更前は止まる位置がたまたま揃っていた）。 */
    var nc = s.cycleCount, k = 0, sum = 0;
    while (k < 12) { s.step(0.001); if (s.cycleCount !== nc) { nc = s.cycleCount; k++; sum += s.ppv; } }
    var pv = sum / 12;
    ppvs.push(pv);
    t.log('呼吸数 ' + c[0] + '・心拍数 ' + c[1] + '：脈圧変動 ' + pv.toFixed(1) + '%（落ち着いたあと 12 周期の平均）、窓の拍数 ' + s._cycNb);
  });
  var spread = Math.max.apply(null, ppvs) - Math.min.apply(null, ppvs);
  t.ok(spread < 6, '呼吸数・心拍数を変えても脈圧変動の幅が 6% 未満（' + spread.toFixed(1) + '%）');

  // ------------------------------------------- settle（F12）
  t.section('落ち着いたかどうかを返す（第 1 版 F12）');
  var se = new Sim({});
  se.trace = false;
  se.settle(200, 0.001, 0.0005);
  t.ok(se.settleInfo && se.settleInfo.converged === true && se.settleInfo.beats > 0 &&
    se.settleInfo.drift != null,
    'settle が {converged, beats, drift} を返す（' + se.settleInfo.beats + ' 拍、drift ' +
    se.settleInfo.drift.toExponential(1) + '）');
  var se2 = new Sim({ vent: 'ppv', tbv: 4000 });
  se2.trace = false;
  se2.settle(3, 0.001, 1e-6);
  t.ok(se2.settleInfo.converged === false,
    '打ち切られたときは converged が偽（' + se2.settleInfo.beats + ' 拍で打ち切り）');
  var seV = new Sim({ vent: 'ppv' });
  seV.trace = false;
  seV.settle(200, 0.001, 0.0005);
  t.ok(seV.settleInfo.converged === true, '換気中は呼吸周期の平均で落ち着きを判定する');

  // ------------------------------------------- 設定の食い違い（F13）
  t.section('ありえない設定を丸めたら理由を残す（第 1 版 F13）');
  var w1 = new Sim({ tbv: 5000, vu: 4900 });
  w1.settle(10, 0.001, 0.01);
  t.ok(w1.warnings.length > 0 && w1.warnings.join('／').indexOf('無負荷血液量') >= 0,
    '無負荷血液量が総血液量に近すぎると警告が出る（' + w1.warnings.join('／') + '）');
  var w2 = new Sim({ hr: 400, rr: 200 });
  w2.settle(5, 0.001, 0.01);
  t.ok(w2.warnings.join('／').indexOf('心拍数') >= 0 && w2.warnings.join('／').indexOf('呼吸数') >= 0,
    '心拍数・呼吸数の丸めも警告に出る（' + w2.warnings.join('／') + '）');
  var w0 = new Sim({});
  w0.settle(10, 0.001, 0.01);
  t.ok(w0.warnings.length === 0, 'ふつうの設定では警告が出ない');

  // ------------------------------------------- 負にできないつまみ（第 3 回の修正 C2）
  t.section('負になると物理的におかしいつまみは 0（または小さな正の値）に丸める（C2）');
  /* 介入「心嚢液を 100 mL 抜く」を心嚢液 0 の状態で押すと、上乗せ（add）で負になる。
   * 負の心嚢液は心膜の圧を下げて「循環が良くなる」ので、0 に丸めて理由を残す。 */
  var negE = new Sim({ effusion: 0 });
  negE.trace = false;
  negE.setMod('心嚢穿刺', { add: { effusion: -100 } });
  negE.settle(60, 0.001, 0.002);
  var plain = new Sim({ effusion: 0 });
  plain.trace = false;
  plain.settle(60, 0.001, 0.002);
  t.ok(negE.e.effusion === 0, '心嚢液が 0 未満にならない（' + negE.e.effusion + '）');
  t.ok(negE.warnings.join('／').indexOf('心嚢液') >= 0,
    '丸めた理由が sim.warnings に入る（' + negE.warnings.join('／') + '）');
  t.near(negE.cycle.co, plain.cycle.co, 1e-9, '心嚢液 0 と同じ結果になる（循環が良くならない）');

  /* ほかの「負にすると物理的におかしい」つまみも同じ見方で丸める。
   * 0 で割るもの（抵抗・コンプライアンス）は 0 ではなく小さな正の値が下限。 */
  var negCases = [
    ['effusion', -50, 0, '心嚢液'],
    ['as', -0.5, 0, '大動脈弁狭窄'], ['ar', -0.5, 0, '大動脈弁逆流'],
    ['ms', -0.5, 0, '僧帽弁狭窄'], ['mr', -0.5, 0, '僧帽弁逆流'],
    ['ts', -0.5, 0, '三尖弁狭窄'], ['tr', -0.5, 0, '三尖弁逆流'],
    ['ps', -0.5, 0, '肺動脈弁狭窄'], ['pr', -0.5, 0, '肺動脈弁逆流'],
    ['ecmo', -2, 0, '静脈脱血・動脈送血の流量'], ['lvad', -2, 0, '左室脱血の流量'],
    ['iabpVol', -10, 0, 'バルーンの容量'], ['peepCm', -5, 0, 'PEEP'], ['vt', -100, 0, '1 回換気量'],
    ['afVar', -0.2, 0, '心房細動の間隔のばらつき'],
    ['eesLv', -1, 0, '左室の収縮末期エラスタンス'], ['eesRv', -1, 0, '右室の収縮末期エラスタンス'],
    ['eesLa', -1, 0, '左房のエラスタンス'], ['eesRa', -1, 0, '右房のエラスタンス'],
    ['periV0', -10, 0, '心膜の無負荷容量'],
    ['ras', -1, 1e-3, '体血管抵抗'], ['rvs', -1, 1e-3, '静脈還流の抵抗'], ['rap', -1, 1e-3, '肺血管抵抗'],
    ['cas', -1, 0.01, '動脈コンプライアンス'], ['cvs', -1, 0.01, '静脈コンプライアンス'],
    ['stiffLv', -1, 0.05, '左室の拡張期の硬さ'], ['relax', -1, 0.05, '弛緩の時間の倍率']
  ];
  var negBad = [], negNoWarn = [];
  negCases.forEach(function (c) {
    var p = {};
    p[c[0]] = c[1];
    var s = new Sim(p);
    if (s.e[c[0]] !== c[2]) negBad.push(c[0] + ' → ' + s.e[c[0]] + '（' + c[2] + ' のはず）');
    if (s.warnings.join('／').indexOf(c[3]) < 0) negNoWarn.push(c[0]);
  });
  t.ok(negBad.length === 0, negCases.length + ' 個のつまみが下限に丸められる' +
    (negBad.length ? '（違ったもの：' + negBad.join('、') + '）' : ''));
  t.ok(negNoWarn.length === 0, 'どれも理由が sim.warnings に残る' +
    (negNoWarn.length ? '（残らなかったもの：' + negNoWarn.join('、') + '）' : ''));
  // 丸めたあとも計算が破綻しない（20 秒進めて非数が出ない）
  var negRun = new Sim({ effusion: -200, ras: -1, cas: -1, eesLv: -1, mr: -0.5, peepCm: -5, vent: 'ppv' });
  negRun.trace = false;
  negRun.advance(20, 0.001);
  var negFin = isFinite(negRun.lastBeat.map) && isFinite(negRun.lastBeat.co) && negRun.fault === null;
  t.ok(negFin, '負の値をまとめて渡しても非数にならない（平均動脈圧 ' + negRun.lastBeat.map.toFixed(1) + '）');
  // 正の値はそのまま（余計な丸めをしない）
  var posOk = new Sim({ effusion: 100, as: 0.3, ras: 1.2, cas: 2, iabpVol: 40 });
  t.ok(posOk.e.effusion === 100 && posOk.e.as === 0.3 && posOk.e.ras === 1.2 &&
    posOk.e.cas === 2 && posOk.e.iabpVol === 40 && posOk.warnings.length === 0,
    'ふつうの正の値には何もしない');

  // ------------------------------------------- 平均循環充満圧（F16・検証 F8）
  t.section('平均循環充満圧が胸腔内圧・心膜・心嚢液を含む（第 1 版 F16・独立検証 F8）');
  var mfpBase = u.settled({}, null, 160, 0.0008);
  var rows = [['基準', {}], ['PEEP 15', { peepCm: 15 }], ['自発呼吸＋CPAP 15', { vent: 'spont', peepCm: 15 }],
  ['心嚢液 300 mL', { effusion: 300 }], ['輸液 ＋1 L', { tbv: 6000 }], ['出血 1.4 L', { tbv: 3600 }]];
  var vals = {};
  rows.forEach(function (c) {
    var s = u.settled(c[1], null, 160, 0.0008);
    var mfp = s.meanFillingPressure(), sys = s.meanFillingPressureSys();
    vals[c[0]] = mfp;
    t.log(u.pad(c[0], 22) + '平均循環充満圧 ' + mfp.toFixed(2) + ' mmHg（体循環だけ ' + sys.toFixed(2) +
      '、胸腔内圧 ' + s.cycle.pit.toFixed(2) + '、心嚢内圧 ' + s.cycle.pperi.toFixed(2) + '）');
    t.ok(isFinite(mfp) && mfp > -10 && mfp < 60, c[0] + '：平均循環充満圧が妥当な値');
  });
  t.ok(vals['PEEP 15'] > vals['基準'] + 0.5,
    'PEEP を上げると平均循環充満圧が上がる（' + vals['基準'].toFixed(2) + ' → ' + vals['PEEP 15'].toFixed(2) + '）');
  t.ok(vals['心嚢液 300 mL'] > vals['基準'] + 0.5,
    '心嚢液を入れると平均循環充満圧が上がる（' + vals['心嚢液 300 mL'].toFixed(2) + '）');
  t.ok(vals['輸液 ＋1 L'] > vals['基準'] && vals['出血 1.4 L'] < vals['基準'],
    '輸液で上がり、出血で下がる');
  // 体循環だけの値（負荷血液量 ÷ コンプライアンス）とは別の名前で返す
  t.ok(Math.abs(mfpBase.meanFillingPressure() - mfpBase.meanFillingPressureSys()) > 0.05,
    '心臓と肺を含む値と、体循環だけの値が別の量として返る（' +
    mfpBase.meanFillingPressure().toFixed(2) + ' と ' + mfpBase.meanFillingPressureSys().toFixed(2) + '）');
  // いちばん低い平均圧（右房）といちばん高い平均圧（大動脈）のあいだにある
  t.ok(mfpBase.meanFillingPressure() > mfpBase.cycle.rap &&
    mfpBase.meanFillingPressure() < mfpBase.cycle.map,
    '平均循環充満圧が平均右房圧と平均動脈圧のあいだにある');

  // ------------------------------------------- 平面が成り立たない状態（検証 F3）
  t.section('平面の式が成り立たない状態の旗（独立検証 F3）');
  var okS = u.settled({}, null, 160, 0.0008);
  t.ok(okS.cycle.planeValid === true && okS.cycle.gated === false && okS.cycle.vMin > 5,
    'ふつうの状態では planeValid が真（いちばん小さい容量 ' + okS.cycle.vMin.toFixed(1) + ' mL）');
  var col = u.settled({ tbv: 3000, vu: 2500, effusion: 400, lvad: 7, hr: 180 }, null, 200, 0.002);
  t.log('崩壊に近い状態：流量 ' + col.cycle.flow.toFixed(2) + ' L/分、いちばん小さい容量 ' +
    (col.cycle.vMin != null ? col.cycle.vMin.toFixed(2) : '—') + ' mL、絞り ' + col.cycle.gated);
  t.ok(col.cycle.gated === true && col.cycle.planeValid === false,
    '部屋が空に近づいて流出が絞られると planeValid が偽になる');
  var sfc = Eq.surface(col, col.cycle);
  t.ok(sfc.valid === false && sfc.gated === true, 'surface() の戻り値にも旗が入る');

  /* 絞りがかすめただけでは、式は崩れない（第 9 回）。
   * 第 8 回で肺の押し出しを入れたあと、出血の重い段で肺静脈の容量が吸気の終わりに 4.1〜5.4 mL になり、
   * 絞りの境目（5 mL）を周期ごとにまたいで、図の「式が成り立ちません」が点いたり消えたりした。
   * 判定は「絞りが平面を流量で 0.05 L/分 より大きくずらしたか」で決める。 */
  t.ok(Sim.PLANE_TOL === 0.05, '式が成り立たないとする境目は、平面のずれ 0.05 L/分（Sim.PLANE_TOL）');
  function watchPlane(sim, cycles) {
    var r = { n: 0, gated: 0, invalid: 0, maxFlow: 0, vMin: Infinity }, c, c0, g;
    for (c = 0; c < cycles; c++) {
      c0 = sim.cycleCount; g = 0;
      while (sim.cycleCount === c0 && g++ < 300000) sim.step(0.001);
      r.n++;
      if (sim.cycle.gated) r.gated++;
      if (sim.cycle.planeValid === false) r.invalid++;
      if (Math.abs(sim.cycle.gateShiftFlow) > r.maxFlow) r.maxFlow = Math.abs(sim.cycle.gateShiftFlow);
      if (sim.cycle.vMin < r.vMin) r.vMin = sim.cycle.vMin;
    }
    return r;
  }
  var ppvLow = { reflex: 0.35, vent: 'ppv', peepCm: 5, vt: 500, rr: 12 };
  function withP(o) { var q = {}, k; for (k in ppvLow) q[k] = ppvLow[k]; for (k in o) q[k] = o[k]; return q; }
  var okW = watchPlane(u.settled({}, null, 160, 0.0008), 6);
  t.ok(okW.gated === 0 && okW.invalid === 0 && okW.maxFlow === 0, 'ふつうの状態では、絞りが平面をずらした量がちょうど 0');
  var graze = watchPlane(u.settled(withP({ tbv: 4000 }), null, 400, 0.0008), 12);
  t.log('絞りが毎周期かすめる状態（陽圧換気で 1000 mL の出血）：絞り ' + graze.gated + '/12 周期、式が不成立 ' + graze.invalid +
    '/12、いちばん小さい容量 ' + graze.vMin.toFixed(2) + ' mL、平面のずれ ' + graze.maxFlow.toFixed(4) + ' L/分');
  t.ok(graze.gated === 12 && graze.invalid === 0 && graze.maxFlow < 0.02,
    '絞りが毎周期かすめても、平面のずれが小さければ planeValid は真のまま');
  var sev = watchPlane(u.settled(withP({ tbv: 3900, vu: 3500 }), null, 400, 0.0008), 12);
  t.log('出血の重い段：絞り ' + sev.gated + '/12 周期、式が不成立 ' + sev.invalid + '/12、いちばん小さい容量 ' +
    sev.vMin.toFixed(2) + ' mL、平面のずれ ' + sev.maxFlow.toFixed(4) + ' L/分');
  t.ok(sev.invalid === 0 && sev.maxFlow < 0.01, '出血の重い段で、planeValid が周期ごとに変わらない（図の知らせが点滅しない）');
  var deepSim = u.settled(withP({ tbv: 3900, peepCm: 15, vt: 800 }), null, 400, 0.0008);
  var deep = watchPlane(deepSim, 12);
  t.log('絞りが深い状態（出血 ＋ PEEP 15 ＋ 1 回換気量 800 mL）：式が不成立 ' + deep.invalid + '/12、平面のずれ ' + deep.maxFlow.toFixed(3) + ' L/分');
  t.ok(deep.invalid === 12 && deep.maxFlow > 0.1, '絞りが平面を 0.05 L/分 より大きくずらすと、毎周期 planeValid が偽');
  var deepMean = Eq.meanState(deepSim, {}), deepSurf = Eq.surface(deepSim, deepMean);
  t.log('同じ状態を長く平均：絞りが平面をずらした量 ' + deepSurf.gateShift.toFixed(3) + ' mL、平面の式の残差 ' + deepSurf.residual.toFixed(3) + ' mL');
  t.ok(deepSurf.valid === false && Math.abs(deepSurf.gateShift - deepSurf.residual) < 0.5,
    '絞りが平面をずらした量（gateShift）が、平面の式の残差に一致する');
  var grazeSim = u.settled(withP({ tbv: 4000 }), null, 400, 0.0008);
  var grazeSurf = Eq.surface(grazeSim, Eq.meanState(grazeSim, {}));
  t.ok(grazeSurf.valid === true && grazeSurf.gated === true && Math.abs(grazeSurf.gateShift - grazeSurf.residual) < 0.5,
    'meanState と surface() も同じ判定になる（絞りはかすめたが、式は成り立つ）');
  t.ok(Math.abs(col.totalVolume() - col.sbvApplied) / col.sbvApplied < 1e-9,
    '崩壊に近い状態でも血液量は保存される');

  // ------------------------------------------- 補助循環の吸い付き（検証 F13）
  t.section('補助循環が設定どおり流れないときの旗（独立検証 F13）');
  var suck = u.settled({ effusion: 500, lvad: 7 }, null, 200, 0.002);
  t.log('心嚢液 500 mL ＋ 左室脱血 7 L/分：全身の流量 ' + suck.cycle.flow.toFixed(2) +
    ' L/分、左室脱血の実際 ' + suck.cycle.lvad.toFixed(2) + ' L/分');
  t.ok(suck.cycle.assistLimited === true,
    '脱血が追いつかない（吸い付き）ときに旗が立つ');
  t.ok(suck.warnings.join('／').indexOf('補助循環') >= 0, '警告にも理由が出る');
  var okA = u.settled({ lvad: 4 }, null, 200, 0.0008);
  t.ok(okA.cycle.assistLimited === false, 'ふつうに流れているときは旗が立たない');

  // ------------------------------------------- 掃引を小分けに（F15・追記 4）
  t.section('掃引を小分けに進められる（第 1 版 F15・まとめ役の追記 4）');
  [['基準', {}], ['陽圧換気', { vent: 'ppv', peepCm: 8 }],
  ['静脈脱血・動脈送血 3 L/分', { eesLv: D.eesLv * 0.3, ecmo: 3 }]].forEach(function (c) {
    var s = u.settled(c[1], null, 160, 0.0008);
    var all = Eq.sweep(s);
    var it = Eq.sweepSteps(s);
    var calls = 0, worst = 0;
    while (!it.done) {
      var t1 = Date.now();
      it.next();
      var d = Date.now() - t1;
      if (d > worst) worst = d;
      calls++;
      if (calls > 500) break;
    }
    var same = all.points.length === it.points.length && all.points.every(function (p, i) {
      return Math.abs(p.co - it.points[i].co) < 1e-12 && Math.abs(p.rap - it.points[i].rap) < 1e-12;
    });
    t.log(u.pad(c[0], 24) + '一括 ' + all.ms.toFixed(0) + ' ミリ秒 ／ 小分け ' + calls +
      ' 回（いちばん長い 1 回 ' + worst + ' ミリ秒）、点 ' + all.points.length + ' 個');
    t.ok(same, c[0] + '：小分けに進めても一括と同じ結果になる');
    t.ok(calls > 1 && worst < 150, c[0] + '：1 回の呼び出しが短い時間で返る（最大 ' + worst + ' ミリ秒）');
  });

  // ------------------------------------------- つまみの次元の表（B8）
  t.section('つまみの次元の表（B8 の依頼）');
  var miss = Object.keys(D).filter(function (k) { return !(k in Sim.UNITS); });
  var extra = Object.keys(Sim.UNITS).filter(function (k) { return !(k in D); });
  t.ok(miss.length === 0, 'すべてのつまみが HemoSim.UNITS にある（足りないもの：' + (miss.join('・') || 'なし') + '）');
  t.ok(extra.length === 0, 'UNITS に余分なキーがない（余分：' + (extra.join('・') || 'なし') + '）');
  var allowed = ['容量', 'コンプライアンス', '抵抗', 'エラスタンス', '指数', '圧', '流量', '時間',
    '時間の逆数', '無次元', '選択'];
  var badUnit = Object.keys(Sim.UNITS).filter(function (k) { return allowed.indexOf(Sim.UNITS[k]) < 0; });
  t.ok(badUnit.length === 0, '次元の名前が決めた語彙の中にある（外れ：' + (badUnit.join('・') || 'なし') + '）');
  ['septOn', 'esSys', 'esDia', 'iabp', 'iabpVol', 'ts', 'ps', 'pr', 'reflexSet'].forEach(function (k) {
    t.ok(Sim.UNITS[k] != null, '第 2 パスで足したつまみ ' + k + ' も表にある（' + Sim.UNITS[k] + '）');
  });
  t.ok(Sim.BODY.weightKg === 70 && Sim.BODY.heightCm === 170 &&
    Math.abs(Sim.BODY.bsa - 1.82) < 0.01,
    '基準モデルの体格が公開されている（70 kg・170 cm・体表面積 ' + Sim.BODY.bsa.toFixed(2) + ' m²）');

  t.section('sim.p に直接足したキーも拾う（独立検証 V8）');
  var kc = u.settled({}, null, 60, 0.002);
  kc.p.myNewKnob = 5;                       // set() を使わない直接代入
  t.ok(kc.effective().myNewKnob === 5, 'sim.p に直接足したキーが「いま効いている値」に入る');
  kc.set('myNewKnob2', 7);
  t.ok(kc.effective().myNewKnob2 === 7, 'sim.set() で足したキーも入る（従来どおり）');
  kc.p.myNewKnob = 9;
  t.ok(kc.effective().myNewKnob === 9, '既存キーの直接代入も従来どおり効く');
  // 速さが落ちていないこと（キーの数の比較だけなので目標のまま）
  var kt = u.settled({}, null, 40, 0.002), t0 = Date.now();
  kt.advance(10, 0.001);
  var kms = Date.now() - t0;
  t.ok(kms < 400, 'キーの数を毎回数えても 10 秒ぶんの計算が 400 ミリ秒未満（' + kms + ' ミリ秒）');

  t.section('図の担当が待っている名前（修正の段）');
  var gb = u.run({}, null, 200);
  ['sevr', 'rvSupplyRatio', 'peRv', 'pvaRv', 'rvEaFwd', 'rvEesMeasured', 'dpti', 'spti',
   'sbpEject', 'diaAug', 'dbpDeflate'].forEach(function (k) {
    t.ok(typeof gb[k] === 'number' && isFinite(gb[k]), '拍ごとの集計に ' + k + ' がある（' + u.fmt(gb[k]) + '）');
  });
  t.near(gb.sevr, gb.dptiSpti, 1e-12, 'sevr は dptiSpti と同じ値');
  t.near(gb.rvSupplyRatio, gb.rvSupplyDemand, 1e-12, 'rvSupplyRatio は rvSupplyDemand と同じ値');
  t.near(gb.rvEesMeasured, gb.eesRvMeasured, 1e-12, 'rvEesMeasured は eesRvMeasured と同じ値');
  var gw = new Sim({});
  gw.trace = true; gw.settle(80, 0.001); gw.advance(1);
  t.ok(gw.lastBeat.wave && gw.lastBeat.wave.pperi && gw.lastBeat.wave.pperi.length > 10,
    '1 拍ぶんの時系列に心膜の圧 pperi がある（' + (gw.lastBeat.wave.pperi ? gw.lastBeat.wave.pperi.length : 0) + ' 点）');
  t.near(gw.lastBeat.wave.pperi.length, gw.lastBeat.wave.pLv.length, 0,
    '心膜の圧の点の数がほかの時系列と同じ');

  /* 収縮末期の位置エネルギーと圧容積面積は、同じ時点の圧と容量の組（esPoint）から作る
   * （esv は拍の中の最小容量で別の時点になりうるため。図の担当の依頼 2）。
   * 旧定義は peEsv・pvaEsv に残してある。 */
  t.section('位置エネルギー・圧容積面積が同じ時点の組から作られる');
  [['基準', {}], ['大動脈弁狭窄', { as: 1 }], ['僧帽弁逆流', { mr: 1 }], ['左室脱血', { lvad: 4 }]].forEach(function (cs) {
    var m = u.run(cs[1], null, 200);
    var e = m._s.e;
    var x = m.esPoint.v - e.v0Lv;
    var tri = m.esPoint.ptm * x / 2 - e.aLv * ((Math.exp(e.bLv * e.stiffLv * x) - 1) / (e.bLv * e.stiffLv) - x);
    t.log(u.pad(cs[0], 14) + 'esv ' + m.esv.toFixed(2) + '／esPoint.v ' + m.esPoint.v.toFixed(2) +
      '  pe ' + m.pe.toFixed(0) + '（旧 ' + m.peEsv.toFixed(0) + '）  pva ' + m.pva.toFixed(0) +
      '（旧 ' + m.pvaEsv.toFixed(0) + '）');
    t.near(m.pe, Math.max(tri, 0), 1e-6, cs[0] + '：pe が esPoint から計算した三角の面積と一致');
    t.near(m.pva, m.swLv + m.pe, 1e-9, cs[0] + '：pva ＝ 1 回仕事 ＋ pe');
    t.ok(m.pe > 0 && m.pva > m.swLv, cs[0] + '：pe が正で、圧容積面積が 1 回仕事より大きい');
    t.ok(isFinite(m.peEsv) && isFinite(m.pvaEsv), cs[0] + '：旧定義の値も残っている');
    t.ok(m.pvaRate > 0 && Math.abs(m.pvaRate - m.pva * m.hr) < 1e-6, cs[0] + '：pvaRate ＝ pva × 心拍数');
  });
};
