/* 第 4 回の修正：心房細動の拍の区切り（D1）・落ち着きの判定を 1 か所に（D2）・
 * 心内膜下の需給の比（E1）・正常の弁の圧較差（E2）・反射の頻脈の上限（E3） */
'use strict';
module.exports = function (t, u) {
  var Sim = u.Sim, I = Sim.IDX;

  // ------------------------------------------------------------ D1
  /* 区切りをはさむ 1 歩：区切りを越えたステップと、新しい拍の長さで計算する最初の 1 歩の両方を
   * 「区切り側」に数える。拍の中の 1 歩あたりの最大の変化（駆出の立ち上がり）と比べる。 */
  function jumps(params, secs) {
    var s = new Sim(params);
    s.trace = false;
    var prevL = null, prevR = null, bc = s.beatCount, after = false;
    var r = { inL: 0, inR: 0, bdL: 0, bdR: 0, beats: 0, actMax: 0 };
    var n = Math.round(secs / 0.001);
    for (var i = 0; i < n; i++) {
      // 区切りの直前の活性化（いまの拍の終わり tc ＝ T の値）
      var endAct = s._actV(s.T);
      s.step(0.001);
      var L = s.P[I.LV], R = s.P[I.RV], cross = s.beatCount !== bc;
      if (cross) {
        // 区切りの直後（新しい拍の tc ＝ 0）の活性化と比べる
        r.actMax = Math.max(r.actMax, Math.abs(s._actV(0) - endAct));
        r.beats++;
      }
      if (prevL !== null) {
        var dL = Math.abs(L - prevL), dR = Math.abs(R - prevR);
        if (cross || after) { r.bdL = Math.max(r.bdL, dL); r.bdR = Math.max(r.bdR, dR); }
        else { r.inL = Math.max(r.inL, dL); r.inR = Math.max(r.inR, dR); }
      }
      after = cross; bc = s.beatCount; prevL = L; prevR = R;
    }
    return r;
  }
  t.section('心房細動で拍の区切りに心室の圧が跳ばない（D1）');
  /* 変更前は、心拍数 110・ばらつき 0.3 で区切りの 1 歩の左室圧の変化が最大 83 mmHg
   * （拍の中の最大は 2.6 mmHg）、150・0.3 では 190 mmHg あった。 */
  [[110, 0.3, 'none'], [150, 0.3, 'none'], [110, 0.15, 'ppv'], [150, 0.3, 'ppv']].forEach(function (c) {
    var r = jumps({ rhythm: 'af', hr: c[0], afVar: c[1], vent: c[2], seed: 4242 }, 20);
    var lab = '心房細動 ' + c[0] + '/分・ばらつき ' + c[1] + '・' + (c[2] === 'ppv' ? '陽圧換気' : '無呼吸');
    t.ok(r.bdL <= r.inL && r.bdR <= r.inR, lab + '：区切りの 1 歩（左室 ' + r.bdL.toFixed(2) + '・右室 ' +
      r.bdR.toFixed(2) + ' mmHg）が拍の中の最大（' + r.inL.toFixed(2) + '・' + r.inR.toFixed(2) + '）を超えない');
    t.ok(r.actMax < 1e-9, lab + '：活性化が区切りで連続（' + r.beats + ' 拍で最大の差 ' + r.actMax.toExponential(1) + '）');
  });
  var rr = jumps({ tbv: 4000, reflex: 1, hr: 100 }, 30);
  t.ok(rr.bdL <= rr.inL && rr.actMax < 1e-9, '反射で心拍数が動いている途中（出血 1000 mL・反射 1・心拍数 100、最初の 30 秒）：' +
    '区切りの 1 歩 ' + rr.bdL.toFixed(2) + ' ≦ 拍の中の最大 ' + rr.inL.toFixed(2) + ' mmHg、活性化は連続');

  t.section('洞調律で心拍数が一定なら前の拍の長さ ＝ いまの拍の長さ（D1。第 3 回までと同じ式）');
  [{}, { hr: 150 }, { hr: 40 }, { vent: 'ppv' }].forEach(function (p) {
    var s = new Sim(p), same = true;
    s.trace = false;
    for (var i = 0; i < 6000; i++) { s.step(0.001); if (s.Tprev !== s.T) same = false; }
    t.ok(same, JSON.stringify(p) + '：6 秒のあいだ Tprev ＝ T（持ち越しの項は変更前と 1 ビットも違わない）');
  });
  var af0 = new Sim({ rhythm: 'af', hr: 110, afVar: 0.3, seed: 7 });
  af0.trace = false;
  af0.advance(5, 0.001);
  var snapA = af0.snapshot();
  t.ok(snapA.Tprev === af0.Tprev && Sim.fromSnapshot(snapA).Tprev === af0.Tprev && af0.copy().Tprev === af0.Tprev,
    'snapshot・fromSnapshot・copy で前の拍の長さが往復する');
  delete snapA.Tprev;
  var oldA = Sim.fromSnapshot(snapA);
  t.ok(oldA.Tprev === oldA.T, '前の拍の長さが無い古い snapshot は、いまの拍と同じ長さとして読む');
  af0.reset();
  t.ok(af0.Tprev === af0.T, 'reset で前の拍の長さ ＝ いまの拍の長さ');

  // ------------------------------------------------------------ D2
  t.section('settle() は settleJob を最後まで回すだけ（D2。結果が完全に同じ）');
  function sameState(a, b) {
    for (var i = 0; i < a.V.length; i++) if (a.V[i] !== b.V[i]) return false;
    return a.t === b.t && a.beatCount === b.beatCount && a.s === b.s && a.sVen === b.sVen;
  }
  [['無呼吸', {}], ['陽圧換気・出血 800 mL・反射 0.5', { vent: 'ppv', tbv: 4200, reflex: 0.5 }],
    ['心房細動 110・自発呼吸', { rhythm: 'af', hr: 110, vent: 'spont', seed: 99 }]].forEach(function (c) {
    var a = new Sim(c[1]), b = new Sim(c[1]);
    a.trace = false; b.trace = false;
    a.settle();
    var job = b.settleJob(), calls = 0, prevRatio = 0, mono = true, inRange = true;
    while (!job.step(3).done && calls < 1e5) {
      calls++;
      if (job.ratio < prevRatio) mono = false;
      if (!(job.ratio >= 0 && job.ratio < 1)) inRange = false;
      prevRatio = job.ratio;
    }
    t.ok(sameState(a, b) && JSON.stringify(a.settleInfo) === JSON.stringify(b.settleInfo),
      c[0] + '：小分け（' + calls + ' 回）と一括で状態と settleInfo が完全に同じ（' + a.settleInfo.beats + ' 拍・' + a.settleInfo.reason + '）');
    t.ok(mono && inRange && job.ratio === 1, c[0] + '：進み具合は 0〜1 で後戻りせず、終わると 1');
    if (c[1].rhythm === 'af') t.ok(a.settleInfo.converged, c[0] + '：既定の上限（心房細動は 200 拍）で落ち着く');
    t.ok(job.converged === a.settleInfo.converged && job.beats === a.settleInfo.beats && job.reason === a.settleInfo.reason,
      c[0] + '：job の converged・beats・reason が settleInfo と同じ');
  });
  var tim = new Sim({ tbv: 4000, reflex: 1 });
  tim.trace = false;
  var tj = tim.settleJob(), t0 = Date.now();
  tj.step(20);
  var el = Date.now() - t0;
  t.ok(!tj.done && tj.beats > 0 && el < 200, 'step(20) は時計で区切って戻る（' + el + ' ミリ秒で ' + tj.beats + ' 拍、まだ途中）');

  t.section('打ち切りの理由（D2）');
  var mb = new Sim({ tbv: 4000, reflex: 1 });
  mb.trace = false;
  mb.settle(10);
  t.ok(mb.settleInfo.reason === 'maxBeats' && mb.settleInfo.converged === false && mb.settleInfo.beats === 10,
    '拍数の上限で止まったら reason ＝ maxBeats・converged ＝ false');
  var ok0 = new Sim({});
  ok0.trace = false;
  ok0.settle();
  t.ok(ok0.settleInfo.reason === 'steady' && ok0.settleInfo.converged === true, '落ち着いたら reason ＝ steady');

  t.section('周期ごとの「落ち着いているか」（cycle.steady。D2）');
  var cs = new Sim({ vent: 'ppv', tbv: 4200, reflex: 0.5 });
  cs.trace = false;
  cs.advance(3, 0.001);
  var m0 = cs.cycle.steady;
  t.ok(m0 && typeof m0.ok === 'boolean' && m0.method === 'cycle' && 'drift' in m0 && 'reflexRemain' in m0 && 'tolAbs' in m0,
    'cycle.steady に ok・drift・reflexRemain・tolAbs・method がある');
  t.ok(m0.ok === false, '反射が動き始めたばかりの周期は ok ＝ false');
  cs.settle();
  var m1 = cs.cycle.steady;
  t.ok(m1.ok === true && Sim.steadyJudge(m1, 0.002).ok === true && m1.reflexRemain <= 0.01,
    '落ち着いたあとの周期は ok ＝ true（steadyJudge と同じ答え、反射の残りの動き ' + m1.reflexRemain.toFixed(4) + '）');
  var ap = new Sim({});
  ap.trace = false;
  ap.settle();
  t.ok(ap.cycle.steady.allow === 0 && Sim.steadyNeed(ap.cycle.steady, ap.cycle) === 3,
    '無呼吸の判定は変えていない（換気の許容 0・3 周期続けて）');

  t.section('換気があっても落ち着いたものは「落ち着いた」と判定する（D2）');
  /* 変更前は、陽圧換気・自発呼吸の状態の多くで、値は落ち着いているのに 200 拍まで converged が偽だった
   * （周期の長さが呼吸の周期とぴったり合わず、周期平均が呼吸の位相で揺れるため）。 */
  function avgT(s, secs) {
    var nc = s.cycleCount, m = 0, c = 0, d = 0;
    while (d < secs) { s.step(0.001); if (s.cycleCount !== nc) { nc = s.cycleCount; m += s.cycle.map * s.cycle.dur; c += s.cycle.co * s.cycle.dur; d += s.cycle.dur; } }
    return { map: m / d, co: c / d };
  }
  [['陽圧換気', { vent: 'ppv', peepCm: 5 }], ['自発呼吸', { vent: 'spont' }],
    ['陽圧換気・出血 800 mL・反射 0.35', { vent: 'ppv', tbv: 4200, reflex: 0.35 }],
    ['自発呼吸・心嚢液 200 mL・反射 1', { vent: 'spont', effusion: 200, reflex: 1 }],
    ['陽圧換気・心拍数 95・反射 0.5', { vent: 'ppv', hr: 95, ras: 0.5, reflex: 0.5 }]].forEach(function (c) {
    var s = new Sim(c[1]);
    s.trace = false;
    s.settle(200);
    var info = s.settleInfo;
    var a = avgT(Sim.fromSnapshot(s.snapshot(), false), 60);
    while (s.beatCount < 400) s.step(0.001);
    var b = avgT(s, 60);
    var dm = (a.map / b.map - 1) * 100, dc = (a.co / b.co - 1) * 100;
    t.ok(info.converged && info.beats <= 200 && Math.abs(dm) < 0.5 && Math.abs(dc) < 0.5,
      c[0] + '：' + info.beats + ' 拍で落ち着いたと判定、そのときの 60 秒平均が 400 拍後と 0.5% 以内（平均動脈圧 ' +
      dm.toFixed(2) + '%・流量 ' + dc.toFixed(2) + '%）');
  });

  t.section('心房細動でも「これ以上待っても変わらない」を判定する（D2）');
  [['心房細動 85・自発呼吸', { rhythm: 'af', hr: 85, vent: 'spont' }],
    ['心房細動 125・自発呼吸', { rhythm: 'af', hr: 125, vent: 'spont' }],
    ['心房細動 150・無呼吸', { rhythm: 'af', hr: 150 }]].forEach(function (c) {
    var s = new Sim(c[1]);
    s.trace = false;
    s.settle(200);
    t.ok(s.settleInfo.converged && s.settleInfo.beats <= 200 && s.cycle.steady.method === 'af',
      c[0] + '：' + s.settleInfo.beats + ' 拍で落ち着いたと判定（判定の方法 af）');
  });

  // ------------------------------------------------------------ E1
  t.section('心内膜下の需給の比が心房細動で跳ねない（E1）');
  function o2run(p, beats) {
    var s = new Sim(p);
    s.trace = false;
    s.settle(200);
    var nb = s.beatCount, nc = s.cycleCount, r = { nul: 0, big: 0, cmin: Infinity, cmax: -Infinity, sumOk: true };
    while (s.beatCount - nb < beats) {
      var pb = s.beatCount;
      s.step(0.001);
      if (s.beatCount !== pb) {
        var m = s.lastBeat;
        if (m.dptiSpti === null) r.nul++; else if (!(m.dptiSpti < 5)) r.big++;
        if ((m.dptiSpti === null) !== (m.sevr === null)) r.sumOk = false;
      }
      if (s.cycleCount !== nc) {
        nc = s.cycleCount;
        var c = s.cycle;
        r.cmin = Math.min(r.cmin, c.dptiSpti); r.cmax = Math.max(r.cmax, c.dptiSpti);
        if (Math.abs(c.dptiSpti - c.dpti / c.spti) > 1e-12 || c.sevr !== c.dptiSpti || c.rvSupplyRatio !== c.rvSupplyDemand) r.sumOk = false;
      }
    }
    r.s = s;
    return r;
  }
  [['心房細動 85・自発呼吸', { rhythm: 'af', hr: 85, vent: 'spont', seed: 5 }],
    ['心房細動 125・自発呼吸', { rhythm: 'af', hr: 125, vent: 'spont', seed: 5 }],
    ['心房細動 150・無呼吸', { rhythm: 'af', hr: 150, seed: 5 }],
    ['洞調律（基準）', {}], ['頻脈 150', { hr: 150 }]].forEach(function (c) {
    var r = o2run(c[1], 150);
    t.ok(r.cmin >= 0.2 && r.cmax <= 3 && r.big === 0 && r.sumOk,
      c[0] + '：周期の比 ' + r.cmin.toFixed(2) + '〜' + r.cmax.toFixed(2) + '（0.2〜3）、拍の比は 5 未満か null（null ' + r.nul + ' 拍）');
  });
  var afq = o2run({ rhythm: 'af', hr: 150, seed: 5 }, 150);
  t.ok(afq.nul > 0 && afq.s.lastBeat.rvSupplyDemand !== undefined,
    '収縮期の短い拍では拍の比が null になる（心房細動 150：150 拍中 ' + afq.nul + ' 拍）');
  var sn = o2run({}, 20);
  t.ok(sn.nul === 0 && Math.abs(sn.s.cycle.dptiSpti - sn.s.lastBeat.dptiSpti) < 1e-12,
    '洞調律・無呼吸（1 拍 ＝ 1 周期）では null は出ず、周期の比 ＝ 拍の比');

  // ------------------------------------------------------------ E2
  t.section('正常の弁の圧較差（E2）');
  var base = u.settled({}, null, 120, 0.0005);
  var va = base.lastBeat.valves;
  t.ok(va.av.meanGrad >= 3 && va.av.meanGrad <= 4, '大動脈弁の平均圧較差 ' + va.av.meanGrad.toFixed(2) + ' mmHg（3〜4。変更前 10.8）');
  t.ok(va.pv.meanGrad >= 2 && va.pv.meanGrad <= 3.5, '肺動脈弁の平均圧較差 ' + va.pv.meanGrad.toFixed(2) + ' mmHg（2〜3.5。変更前 5.4）');
  var D = Sim.DEFAULTS;
  t.ok(D.rcs === 0.010 && D.rcp === 0.010 && D.eesLv === 2.6495 && D.eesRv === 0.4444,
    '既定値 rcs 0.010・rcp 0.010・eesLv 2.6495・eesRv 0.4444');
  var c0 = base.cycle;
  /* 第 8 回の静脈側の較正でも、基準の血圧・心拍数・心拍出量・拡張末期容量は保った。
   * 中心静脈圧（4.25 → 3.12）と左房圧（8.24 → 7.99）だけは、平均体血管充満圧を
   * ヒトの実測に合わせたぶん下がる（圧較差 2.8 → 11.6 mmHg）。 */
  [['収縮期血圧', c0.sbp, 109.1], ['拡張期血圧', c0.dbp, 66.7], ['平均動脈圧', c0.map, 88.50], ['心拍数', c0.hr, 70],
    ['心拍出量', c0.co, 5.320], ['中心静脈圧', c0.rap, 3.12], ['左房圧', c0.lap, 7.99], ['左室拡張末期容量', c0.edv, 126.2]].forEach(function (k) {
    var d = (k[1] / k[2] - 1) * 100;
    t.ok(Math.abs(d) <= 0.5, '基準の' + k[0] + ' ' + k[1].toFixed(2) + '（控え ' + k[2] + '、' + d.toFixed(2) + '%）が ±0.5% 以内');
  });

  // ------------------------------------------------------------ E3
  t.section('反射の頻脈の上限（E3）');
  t.ok(Sim.REFLEX_HR.up === 0.9 && Sim.REFLEX_HR.down === 0.5, '心拍数の係数：上がる側 0.9・下がる側 0.5');
  var hs = new Sim({ tbv: 3800, reflex: 1 });
  hs.trace = false;
  hs.settle(400, 0.001, 0.0008);
  var ho = hs.reflexOutputs();
  t.near(ho.hrMul, 1 + 0.9 * ho.gain * ho.sHr, 1e-12, '出力が正のとき 倍率 ＝ 1 ＋ 0.9 × 利得 × 出力');
  t.ok(hs.cycle.hr > 100, '出血 1200 mL・反射 1 で心拍数 ' + hs.cycle.hr.toFixed(1) + '/分（変更前は 89.5/分）');
  var ls = new Sim({ tbv: 6200, reflex: 1 });
  ls.trace = false;
  ls.settle(400, 0.001, 0.0008);
  var lo = ls.reflexOutputs();
  t.ok(lo.sHr < 0, '輸液過多では出力が負（' + lo.sHr.toFixed(3) + '）');
  t.near(lo.hrMul, 1 + 0.5 * lo.gain * lo.sHr, 1e-12, '出力が負のとき 倍率 ＝ 1 ＋ 0.5 × 利得 × 出力');
  var z = new Sim({ reflex: 1 });
  z.s = 1e-12; var up = z.reflexOutputs().hrMul;
  z.s = -1e-12; var dn = z.reflexOutputs().hrMul;
  z.s = 0; var at0 = z.reflexOutputs().hrMul;
  t.ok(at0 === 1 && Math.abs(up - 1) < 1e-11 && Math.abs(dn - 1) < 1e-11, '出力 0 で連続（倍率 1）');

  // ------------------------------------------------------------ D4
  t.section('古典的な静脈還流曲線を計算の側から出す（D4）');
  var Eq = u.Eq;
  [['基準', {}], ['出血 800 mL', { tbv: 4200 }], ['陽圧換気・PEEP 10', { vent: 'ppv', peepCm: 10 }],
    ['左室脱血 3 L/分', { lvad: 3 }], ['左心不全', { eesLv: 0.8 }]].forEach(function (c) {
    var s = u.settled(c[1], null, 200, 0.0005), g = Eq.guyton2d(s), k = g.classic;
    t.ok(k && Math.abs(k.f(s.cycle.rap) - s.cycle.co) < 1e-9 && k.rap === s.cycle.rap && k.co === s.cycle.co,
      c[0] + '：古典の線がいまの平衡点を通る');
    t.near(k.slope, -0.06 / g.rvr, 1e-12, c[0] + '：傾き ＝ −0.06 ÷ 静脈還流抵抗（L/分 per mmHg）');
    t.near(k.zeroRap, g.pmsfSys, 0.05, c[0] + '：静脈脱血・動脈送血が無ければ流量 0 の右房圧 ≒ 体循環の平均充満圧');
    t.ok(k.points.length === g.points.length && k.points.every(function (q) { return q.co >= 0 && isFinite(q.co); }) &&
      Math.abs(k.plateau - k.f(-12)) < 1e-9, c[0] + '：点の並びは面の切り口と同じ格子、右房圧が負の側で頭打ち（' + k.plateau.toFixed(2) + ' L/分）');
  });
  var va = u.settled({ ecmo: 3 }, null, 200, 0.0005), gv = Eq.guyton2d(va), kv = gv.classic;
  t.ok(Math.abs(kv.f(va.cycle.rap) - va.cycle.co) < 1e-9 && Math.abs(kv.zeroRap - gv.pmsfSys) > 0.3,
    '静脈脱血・動脈送血 3 L/分：線は平衡点を通り、流量 0 の右房圧（' + kv.zeroRap.toFixed(2) + '）は体循環の平均充満圧（' +
    gv.pmsfSys.toFixed(2) + '）からずれる');
  var g0 = Eq.guyton2d(u.settled({}, null, 120, 0.0005));
  t.ok(typeof g0.vr === 'function' && typeof g0.vrSys === 'function' && isFinite(g0.plateau) && isFinite(g0.pmsfPlane),
    '既存の項目（vr・vrSys・plateau・pmsfPlane）はそのまま');
};
