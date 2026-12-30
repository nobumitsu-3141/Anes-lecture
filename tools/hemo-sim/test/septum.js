/* 心室中隔を介した直接の相互作用（B1）
 *
 * 確かめること：連立の解き方（Newton 法と二分法）、微分の式、数値の安定性、速さ、
 * 集計（vsept）、`septOn: 0` で中隔なしにできること、ふるまいの向き。
 */
'use strict';
module.exports = function (t, u) {
  var Sim = u.Sim, D = Sim.DEFAULTS;

  function st(p, beats) { return u.settled(p, null, beats || 220, 0.0005); }
  function merge(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }

  // テスト側で独立に書いた心室の経壁圧（sim.js の実装と同じ式）
  function ventP(v, act, ees, v0, a, b) {
    var x = v - v0;
    return act * ees * x + (1 - act) * a * (Math.exp(Math.min(b * x, 40)) - 1);
  }
  function ventE(v, act, ees, v0, a, b) {       // 解析的な dP/dV
    var x = v - v0, bx = b * x;
    return act * ees + (1 - act) * a * b * (bx < 40 ? Math.exp(bx) : 0);
  }
  function esOf(e, act) { return e.esDia + (e.esSys - e.esDia) * act; }

  /* いまの容量で連立の残差 g(Vs) を、テスト側で書いた式から求め直す。
   * step() のあとは内部の圧が「中点」の容量のものになっているので、
   * いまの容量でもう一度微分を評価してから（＝中隔を解き直してから）比べる。 */
  var scratch = new Float64Array(Sim.NS);
  function residual(s) {
    s._deriv(s.V, s.VL, s.tc, s.tResp, scratch);
    var e = s.e, act = s.ev, vs = s.vsept;
    return ventP(s.V[0] - vs, act, e.eesLvFw, e.v0Lv, e.aLv, e.bLv * e.stiffLv) -
      ventP(s.V[2] + vs, act, e.eesRvFw, e.v0Rv, e.aRv, e.bRv * e.stiffRv) - esOf(e, act) * vs;
  }

  t.section('連立の残差（拍のあいだずっと g(Vs) ≒ 0）');
  [['基準', {}], ['急性の右室圧負荷', { rap: D.rap * 8, eesRv: D.eesRv * 0.7, hr: 100 }],
  ['タンポナーデ', { effusion: 250 }], ['左室脱血 6 L/分', { eesLv: D.eesLv * 0.3, lvad: 6 }],
  ['陽圧換気＋PEEP 12', { vent: 'ppv', peepCm: 12 }], ['頻脈 180', { hr: 180 }],
  ['大動脈弁狭窄', { as: 1 }], ['僧帽弁逆流', { mr: 1 }]].forEach(function (c) {
    var s = st(c[1], 160);
    var worst = 0, worstPair = 0, n = 0;
    while (n++ < 3000) {
      s.step(0.001);
      var r = Math.abs(residual(s));      // 中で微分を解き直してから比べる
      if (r > worst) worst = r;
      // 圧の整合：左室の経壁圧 − 右室の経壁圧 ＝ Es(t)·Vs
      var dp = (s.P[0] - s.pit - s.pperi) - (s.P[2] - s.pit - s.pperi);
      var d2 = Math.abs(dp - esOf(s.e, s.ev) * s.vsept);
      if (d2 > worstPair) worstPair = d2;
    }
    t.ok(worst < 1e-6, c[0] + '：連立の残差の最大 ' + worst.toExponential(2) + ' mmHg（< 1e-6）');
    t.ok(worstPair < 1e-6, c[0] + '：左室と右室の経壁圧の差 ＝ Es(t)·Vs（ずれ ' + worstPair.toExponential(2) + ' mmHg）');
  });

  t.section('微分の式（解析的な dP/dV）と、中隔を含めた実効のエラスタンス');
  var s0 = st({});
  // 数値微分と解析的な微分を比べる（左室・右室それぞれ、拍の途中の活性で）
  var e0 = s0.e, act0 = s0.ev, h = 1e-4;
  var vL = s0.V[0] - s0.vsept;
  var numL = (ventP(vL + h, act0, e0.eesLvFw, e0.v0Lv, e0.aLv, e0.bLv) -
    ventP(vL - h, act0, e0.eesLvFw, e0.v0Lv, e0.aLv, e0.bLv)) / (2 * h);
  var anaL = ventE(vL, act0, e0.eesLvFw, e0.v0Lv, e0.aLv, e0.bLv);
  t.ok(Math.abs(numL - anaL) < 1e-6 * Math.max(1, Math.abs(anaL)),
    '左室自由壁の dP/dV：数値微分 ' + numL.toFixed(6) + ' と解析の式 ' + anaL.toFixed(6) + ' が一致');

  // 心室全体の実効のエラスタンス ＝ 自由壁 ×（相手の自由壁 ＋ 中隔）÷（自由壁 ＋ 相手 ＋ 中隔）
  var bEes = s0.lastBeat.ees, fw = s0.lastBeat.eesFw;
  var pred = fw * (s0.e.eesRvFw + D.esSys) / (fw + s0.e.eesRvFw + D.esSys);
  t.near(bEes, pred, 1e-9, '実効の収縮末期エラスタンスが式どおり（' + bEes.toFixed(3) + ' mmHg/mL）');
  t.ok(bEes < fw, '実効の値は自由壁の値より小さい（自由壁 ' + fw.toFixed(2) + '）');
  // つまみ eesLv は「心室全体」の意味なので、ループから読める実効の値と一致する
  t.near(bEes, D.eesLv, 0.05 * D.eesLv, 'つまみ eesLv と実効の収縮末期エラスタンスが 5% 以内で一致');
  // 相手の心室の圧が自分に及ぶ割合（利得）＝ 自由壁 ÷（自由壁 ＋ 中隔）
  var gainRtoL = fw / (fw + D.esSys), gainLtoR = s0.e.eesRvFw / (s0.e.eesRvFw + D.esSys);
  t.log('収縮期の利得：右室→左室 ' + gainRtoL.toFixed(3) + '、左室→右室 ' + gainLtoR.toFixed(3) +
    '（実測は 0.126〜0.146 と 0.065〜0.08）');
  t.ok(gainRtoL > 0.10 && gainRtoL < 0.17, '右室→左室の利得が実測の範囲にある（0.126〜0.146）');
  // 左室→右室の利得は、このモデルの右室自由壁（0.48 mmHg/mL）がイヌの実測（2.9）に比べて
  // 中隔に対して相対的に弱いので、実測（0.065〜0.08）より小さくなる。
  t.ok(gainLtoR > 0.01 && gainLtoR < 0.08,
    '左室→右室の利得が 0.01〜0.08（実測の 0.065〜0.08 より小さめ。右室自由壁が相対的に弱いため）');

  t.section('解き方が頑丈（出発点を変えても同じ解。外れたら二分法）');
  var sA = st({ rap: D.rap * 6, hr: 95 }, 160);
  var ref = [];
  var copyA = sA.copy();
  copyA.advance(0.3, 0.001);
  var vsRef = copyA.vsept;
  [0, 200, -200, 1e6, NaN].forEach(function (guess) {
    var c = sA.copy();
    c.vsept = guess;                       // わざと出鱈目な出発点にする
    c.advance(0.3, 0.001);
    ref.push(c.vsept);
    t.ok(Math.abs(c.vsept - vsRef) < 1e-6,
      '出発点 ' + guess + ' からでも同じ解に行き着く（差 ' + Math.abs(c.vsept - vsRef).toExponential(2) + ' mL）');
  });
  // 中隔が極端に硬い／柔らかいときも解ける
  [[1e4, 1e3], [0.02, 0.01], [1e-9, 1e-9]].forEach(function (pair2) {
    var c = st({ esSys: pair2[0], esDia: pair2[1] }, 120);
    var worst = 0, n = 0;
    // 中隔のばねをほとんど 0 にすると、両心室が 1 つの袋のようになって変位が極端に大きくなり
    // （Vs が 100 mL を超える）、圧の引き算で桁落ちも起きる。そこで残差は圧の大きさに対する
    // 相対で、1e-4（40 mmHg に対して 4e-3 mmHg）まで許す。生理的な設定ではない端の確認。
    while (n++ < 900) {
      c.step(0.001);
      worst = Math.max(worst, Math.abs(residual(c)) / Math.max(1, Math.abs(c.P[0])));
    }
    t.ok(isFinite(c.vsept) && worst < 1e-4,
      '中隔のエラスタンス ' + pair2[0] + '/' + pair2[1] + ' でも解ける（相対の残差 ' + worst.toExponential(2) +
      '、Vs ' + c.vsept.toFixed(3) + ' mL）');
  });
  t.log('二分法に落ちた回数：基準 ' + s0._septBisect + '、右室圧負荷 ' + sA._septBisect +
    '（0 なら Newton 法だけで解けている）');

  t.section('中隔を切る（septOn: 0）');
  var off = st({ septOn: 0 });
  t.ok(off.vsept === 0 && off.lastBeat.vsept.min === 0 && off.lastBeat.vsept.max === 0,
    'septOn 0 では Vs が常に 0');
  t.near(off.lastBeat.ees, off.e.eesLv, 1e-12, 'septOn 0 では実効のエラスタンス ＝ つまみの値');
  t.ok(off.lastBeat.map > 70 && off.lastBeat.flow > 4 && isFinite(off.cycle.co),
    'septOn 0 でも循環が成り立つ（血圧 ' + off.lastBeat.map.toFixed(0) + '、流量 ' + off.lastBeat.flow.toFixed(2) + ' L/分）');
  var offH = st({ septOn: 0, tbv: 4000, vent: 'ppv', effusion: 150 });
  t.ok(isFinite(offH.cycle.co) && Math.abs(offH.totalVolume() - offH.sbvApplied) / offH.sbvApplied < 1e-9,
    'septOn 0 の厳しい条件でも保存される');

  t.section('数値の安定性（刻みを変えても答えが変わらない）');
  function at(dt, p) {
    var s = new Sim(p || {});
    s.trace = false;
    s.settle(200, dt, 0.0005);
    return { co: s.cycle.co, vs: s.cycle.vsept };
  }
  var d05 = at(0.0005), d10 = at(0.001), d20 = at(0.002);
  t.log('刻み 0.5/1/2 ミリ秒：流量 ' + d05.co.toFixed(4) + '/' + d10.co.toFixed(4) + '/' + d20.co.toFixed(4) +
    ' L/分、Vs の平均 ' + d05.vs.toFixed(3) + '/' + d10.vs.toFixed(3) + '/' + d20.vs.toFixed(3) + ' mL');
  t.ok(Math.abs(d10.co - d05.co) / d05.co < 0.01, '流量：刻み 1 と 0.5 ミリ秒の差が 1% 未満');
  t.ok(Math.abs(d20.co - d10.co) / d10.co < 0.02, '流量：刻み 2 と 1 ミリ秒の差が 2% 未満');
  t.ok(Math.abs(d10.vs - d05.vs) < 0.05, 'Vs：刻み 1 と 0.5 ミリ秒の差が 0.05 mL 未満');
  t.ok(Math.abs(d20.vs - d10.vs) < 0.15, 'Vs：刻み 2 と 1 ミリ秒の差が 0.15 mL 未満');
  var hard = at(0.001, { rap: D.rap * 8, eesRv: D.eesRv * 0.5, hr: 120 });
  var hard2 = at(0.0005, { rap: D.rap * 8, eesRv: D.eesRv * 0.5, hr: 120 });
  t.ok(Math.abs(hard.vs - hard2.vs) < 0.1, '右室圧負荷でも刻みによらず同じ Vs（' + hard.vs.toFixed(3) + ' / ' + hard2.vs.toFixed(3) + '）');

  t.section('極端な条件でも破綻しない・保存される');
  [['右室圧負荷＋タンポナーデ＋頻脈', { rap: D.rap * 9, effusion: 300, hr: 190, eesRv: D.eesRv * 0.4 }],
  ['左室脱血 7 L/分＋出血', { lvad: 7, tbv: 3600, eesLv: D.eesLv * 0.3 }],
  ['中隔が極端に柔らかい＋陽圧換気', { esSys: 0.5, esDia: 0.05, vent: 'ppv', peepCm: 20 }],
  ['心嚢液 500＋自発呼吸', { effusion: 500, vent: 'spont', vt: 800 }],
  ['右室収縮性ほぼ 0', { eesRv: 0.05, rap: D.rap * 4 }]].forEach(function (c) {
    var s = new Sim(c[1]);
    s.advance(20, 0.001);
    var ok = isFinite(s.totalVolume()) && isFinite(s.vsept) && s.fault === null;
    for (var i = 0; i < 8; i++) if (!isFinite(s.V[i]) || s.V[i] < 0) ok = false;
    ok = ok && Math.abs(s.totalVolume() - s.sbvApplied) / s.sbvApplied < 1e-9 && Math.abs(s.volLeak) < 1e-6;
    t.ok(ok, c[0] + '：非数なし・容量は負にならない・保存される（Vs ' + s.vsept.toFixed(2) + ' mL）');
  });

  t.section('速さ（中隔の連立の重さ）');
  /* 絶対時間の上限（10 秒ぶんが 150 ミリ秒未満）は **まっさらなプロセスで測る** ことが前提なので、
   * `test/perf.js` に移した（このファイルは 1 つのプロセスでまとめて走るため、終盤では
   * 積み上がった山の掃除に時間を取られて 1.5 倍ほど遅く出る。第 3 回の修正 C3）。
   * ここでは、ほかの処理の影響を受けにくい量（連立の反復の回数・中隔なしに対する比）で見る。
   * どちらも「連立の手順が無駄になった」ときには落ち、機械の負荷では落ちない。 */
  function timeIt(p) {
    var s = new Sim(p);
    s.trace = false;
    s.settle(20);
    var ms = [], iter = 0, i, t0;
    for (i = 0; i < 6; i++) {
      s._septIter = 0;
      t0 = Date.now();
      s.advance(10, 0.001);
      ms.push(Date.now() - t0);
      iter = s._septIter / 20000;   // 中点法なので 1 ステップにつき 2 回解く
    }
    return { ms: Math.min.apply(null, ms), all: ms, iter: iter, bisect: s._septBisect };
  }
  var tOn = timeIt({}), tOff = timeIt({ septOn: 0 }), tHard = timeIt({ rap: D.rap * 8, vent: 'ppv', hr: 140 });
  t.log('中隔あり ' + tOn.all.join(' / ') + ' ミリ秒（1 回の連立あたり ' + tOn.iter.toFixed(2) + ' 反復）、' +
    '中隔なし ' + tOff.ms + ' ミリ秒、右室圧負荷＋陽圧換気＋頻脈 ' + tHard.ms + ' ミリ秒');
  t.ok(tOn.ms < tOff.ms * 2, '中隔の連立を入れても、中隔なしの 2 倍未満の時間で進む（' +
    tOn.ms + ' 対 ' + tOff.ms + ' ミリ秒）');
  t.ok(tHard.ms < tOff.ms * 2.5, '厳しい条件でも中隔なしの 2.5 倍未満（' + tHard.ms + ' 対 ' + tOff.ms + ' ミリ秒）');
  t.ok(tOn.iter < 4, '連立 1 回あたりの反復が 4 回未満（' + tOn.iter.toFixed(2) + '）');
  t.ok(tHard.iter < 5, '厳しい条件でも連立 1 回あたりの反復が 5 回未満（' + tHard.iter.toFixed(2) + '）');
  t.ok(tOn.bisect === 0 && tHard.bisect === 0, '二分法に落ちずに解けている');

  t.section('集計に Vs が出る');
  var vb = s0.lastBeat.vsept;
  t.log('基準の Vs：最小 ' + vb.min.toFixed(2) + '、最大 ' + vb.max.toFixed(2) +
    '、拡張末期 ' + vb.ed.toFixed(2) + '、拍平均 ' + vb.mean.toFixed(2) + ' mL');
  t.ok(vb.max > vb.min && isFinite(vb.ed) && isFinite(vb.mean), '拍内の最小・最大・拡張末期・平均が取れている');
  t.ok(vb.max > 0 && vb.ed > 0, '基準では収縮期に右室側へ張り出す（Vs > 0）');
  t.ok(isFinite(s0.cycle.vsept), '周期平均にも Vs が入る');
  t.ok(s0.lastBeat.wave && s0.lastBeat.wave.vsept.length === s0.lastBeat.wave.t.length,
    '1 拍ぶんの時系列に Vs が入る（' + (s0.lastBeat.wave ? s0.lastBeat.wave.vsept.length : 0) + ' 点）');

  t.section('ふるまい：急性の右室圧負荷');
  var baseOn = st({}), baseOff = st({ septOn: 0 });
  var ovOn = st({ rap: D.rap * 8, eesRv: D.eesRv * 0.7, hr: 100 });
  var ovOff = st({ septOn: 0, rap: D.rap * 8, eesRv: D.eesRv * 0.7, hr: 100 });
  t.log('中隔あり：LVEDV ' + baseOn.lastBeat.edv.toFixed(0) + '→' + ovOn.lastBeat.edv.toFixed(0) +
    '、RVEDV ' + baseOn.lastBeat.rvEdv.toFixed(0) + '→' + ovOn.lastBeat.rvEdv.toFixed(0) +
    '、Vs(拡張末期) ' + baseOn.lastBeat.vsept.ed.toFixed(2) + '→' + ovOn.lastBeat.vsept.ed.toFixed(2) + ' mL');
  t.log('中隔なし：LVEDV ' + baseOff.lastBeat.edv.toFixed(0) + '→' + ovOff.lastBeat.edv.toFixed(0) +
    '、RVEDV ' + baseOff.lastBeat.rvEdv.toFixed(0) + '→' + ovOff.lastBeat.rvEdv.toFixed(0));
  t.ok(ovOn.lastBeat.vsept.ed < 0 && ovOn.lastBeat.vsept.ed < baseOn.lastBeat.vsept.ed - 3,
    '右室圧負荷で Vs の拡張末期の値が左室側（負）へ動く（' + ovOn.lastBeat.vsept.ed.toFixed(2) + ' mL）');
  t.ok((ovOn.lastBeat.rvEdv - baseOn.lastBeat.rvEdv) > (ovOff.lastBeat.rvEdv - baseOff.lastBeat.rvEdv),
    '右室の拡大は中隔ありのほうが大きい（' + (ovOn.lastBeat.rvEdv - baseOn.lastBeat.rvEdv).toFixed(1) +
    ' 対 ' + (ovOff.lastBeat.rvEdv - baseOff.lastBeat.rvEdv).toFixed(1) + ' mL）');
  // 同じ左室容量に対する拡張末期圧が高くなる（左室の拡張期の圧容積関係が上へ寄る）
  var eOn = ovOn.e, slope = ventE(ovOff.lastBeat.edv - eOn.v0Lv + eOn.v0Lv, 0, eOn.eesLvFw, eOn.v0Lv, eOn.aLv, eOn.bLv);
  var edpOffAt = ovOff.lastBeat.edp + slope * (ovOn.lastBeat.edv - ovOff.lastBeat.edv);
  t.log('左室容量をそろえたときの拡張末期圧：中隔あり ' + ovOn.lastBeat.edp.toFixed(2) +
    ' 対 中隔なし ' + edpOffAt.toFixed(2) + ' mmHg');
  t.ok(ovOn.lastBeat.edp > edpOffAt + 0.1,
    '同じ左室容量なら中隔ありのほうが拡張末期圧が高い（圧容積関係が上へ寄る）');
  t.ok(ovOn.lastBeat.pam < 41,
    '平均肺動脈圧が 40 mmHg を大きく超えない（' + ovOn.lastBeat.pam.toFixed(1) + ' mmHg）');

  t.section('ふるまい：肺動脈を急に絞った直後の数拍と落ち着いた後（直接の効果と直列の効果）');
  function squeeze(sept) {
    var s = st({ septOn: sept });
    var ed0 = s.lastBeat.edv, vs0 = s.lastBeat.vsept.ed;
    s.p.rap = D.rap * 8; s.e = s.effective();
    var rows = [], n0 = s.beatCount;
    while (s.beatCount - n0 < 3) { var k = s.beatCount; s.step(0.001); if (s.beatCount !== k) rows.push(s.lastBeat); }
    var direct = rows[1].edv - ed0;              // 2 拍目まで＝直接の効果
    s.settle(260, 0.001, 0.0005);
    var total = s.lastBeat.edv - ed0;
    return { direct: direct, total: total, series: total - direct, vs0: vs0, vs: s.lastBeat.vsept.ed };
  }
  var qOn = squeeze(1), qOff = squeeze(0);
  t.log('中隔あり：2 拍目までの左室拡張末期容量の変化 ' + qOn.direct.toFixed(1) +
    ' mL、落ち着くまで合計 ' + qOn.total.toFixed(1) + ' mL（残り ' + qOn.series.toFixed(1) + ' mL が直列の効果）、' +
    'Vs ' + qOn.vs0.toFixed(2) + '→' + qOn.vs.toFixed(2) + ' mL');
  t.log('中隔なし：2 拍目まで ' + qOff.direct.toFixed(1) + ' mL、合計 ' + qOff.total.toFixed(1) + ' mL');
  /* 「2 拍目までの変化」には中隔を介さない成分（肺を通る分の減り始め）も入っている。
   * 中隔を介した直接の効果は、中隔ありとなしの差で取り出す（Slinker 1986 が比べたのもこの量）。
   * 心膜を閉じたイヌでは、直接の効果は直列の効果の 1/2（拡張末期）とされる。 */
  var septDirect = Math.abs(qOn.direct - qOff.direct);
  t.log('中隔を介した直接の効果 ' + septDirect.toFixed(1) + ' mL（直列の効果 ' + Math.abs(qOn.series).toFixed(1) + ' mL の ' +
    (septDirect / Math.abs(qOn.series) * 100).toFixed(0) + '%）');
  t.ok(septDirect < Math.abs(qOn.series),
    '中隔を介した直接の効果が、落ち着くまでの残り（直列の効果）を上回らない');
  t.ok(Math.abs(qOn.direct) > Math.abs(qOff.direct),
    '直後の変化は中隔ありのほうが大きい（' + qOn.direct.toFixed(1) + ' 対 ' + qOff.direct.toFixed(1) + ' mL）');

  t.section('ふるまい：タンポナーデ＋自発呼吸（奇脈）');
  function pulsus(p) {
    var s = st(p, 260);
    var mx = -1e9, mn = 1e9, n0 = s.beatCount;
    while (s.beatCount - n0 < 30) {
      var k = s.beatCount; s.step(0.001);
      if (s.beatCount !== k) { var b = s.lastBeat.sbp; if (b > mx) mx = b; if (b < mn) mn = b; }
    }
    return { swing: mx - mn, sbp: mx, co: s.cycle.co };
  }
  var tamOn = pulsus({ effusion: 250, vent: 'spont', vt: 600, rr: 14 });
  var tamOff = pulsus({ septOn: 0, effusion: 250, vent: 'spont', vt: 600, rr: 14 });
  t.log('奇脈（収縮期圧の呼吸性の振れ）：中隔あり ' + tamOn.swing.toFixed(2) +
    ' mmHg、中隔なし ' + tamOff.swing.toFixed(2) + ' mmHg');
  t.ok(tamOn.swing >= tamOff.swing, '奇脈が中隔なしより小さくならない（中隔ありのほうが大きい向き）');
  var tamNoResp = pulsus({ effusion: 250 });
  t.ok(tamOn.swing > tamNoResp.swing + 2, '自発呼吸があると振れが大きくなる（無呼吸 ' + tamNoResp.swing.toFixed(2) + ' mmHg）');

  t.section('ふるまい：左室脱血（LVAD）を強くする');
  var prev = null, mono = true, rows = [];
  [0, 2, 4, 6].forEach(function (q) {
    var s = st({ eesLv: D.eesLv * 0.3, lvad: q });
    var m = s.lastBeat;
    rows.push('  LVAD ' + q + ' L/分：Vs(拡張末期) ' + m.vsept.ed.toFixed(2) + ' mL、左室拡張末期容量 ' +
      m.edv.toFixed(0) + '、右室拡張末期圧 ' + m.rvEdp.toFixed(2) + ' mmHg、右室の 1 回拍出量 ' + m.rvSv.toFixed(1) + ' mL');
    if (prev !== null && m.vsept.ed > prev + 1e-6) mono = false;
    prev = m.vsept.ed;
  });
  rows.forEach(function (r) { t.log(r); });
  t.ok(mono, '左室脱血を強くするほど Vs が左室側へ動く（単調）');
  var lv6 = st({ eesLv: D.eesLv * 0.3, lvad: 6 });
  var lv6off = st({ eesLv: D.eesLv * 0.3, lvad: 6, septOn: 0 });
  t.ok(lv6.lastBeat.vsept.ed < 0, '左室脱血 6 L/分で Vs が左室側（負）になる（' + lv6.lastBeat.vsept.ed.toFixed(2) + ' mL）');
  t.ok(lv6.lastBeat.rvEdp < lv6off.lastBeat.rvEdp + 1e-9,
    '中隔が左へ寄ると、同じ条件での右室拡張末期圧が中隔なしより高くならない（右室の圧容積関係が動く：' +
    lv6.lastBeat.rvEdp.toFixed(2) + ' 対 ' + lv6off.lastBeat.rvEdp.toFixed(2) + ' mmHg）');
};
