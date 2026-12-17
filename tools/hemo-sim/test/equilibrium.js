/* 循環平衡：統合心拍出量曲線と平衡点（仕様 3.4、3.6 の 3・4・10） */
'use strict';
module.exports = function (t, u) {
  var Eq = u.Eq, Sim = u.Sim, D = Sim.DEFAULTS;

  t.section('掃引の形と速さ');
  var s0 = u.settled({}, null, 200, 0.0005);
  var sw = Eq.sweep(s0, {});
  t.log('点の数 ' + sw.points.length + '、所要時間 ' + sw.ms.toFixed(0) + ' ミリ秒');
  t.log('(血液量の差, 右房圧, 左房圧, 流量)：' + sw.points.map(function (p) {
    return '(' + p.dv + ', ' + p.rap.toFixed(1) + ', ' + p.lap.toFixed(1) + ', ' + p.co.toFixed(2) + ')';
  }).join(' '));
  t.ok(sw.points.length >= 10, '点が 10 個以上とれる');
  t.ok(sw.ms < 1200, '掃引 1 回が 1200 ミリ秒未満（' + sw.ms.toFixed(0) + ' ミリ秒）');
  var mono = true, monoLap = true;
  for (var i = 1; i < sw.points.length; i++) {
    if (sw.points[i].co < sw.points[i - 1].co - 0.03) mono = false;
    if (sw.points[i].lap < sw.points[i - 1].lap - 0.05) monoLap = false;
  }
  t.ok(mono, '血液量を増やすほど流量が増える（単調）');
  t.ok(monoLap, '血液量を増やすほど左房圧が上がる（単調）');
  t.ok(sw.points.every(function (p) { return isFinite(p.rap) && isFinite(p.lap) && isFinite(p.co); }),
    'すべての点が有限値');

  t.section('平衡点が統合心拍出量曲線の上にある');
  function onCurve(label, params, mods) {
    var s = u.settled(params, mods, 200, 0.0005);
    var pt = Eq.point(s);
    var r = Eq.sweep(s, {});
    var d = Eq.distanceToCurve(pt, r.points);
    var hit = Eq.intersect(Eq.surface(s), r.points);
    t.log(u.pad(label, 22) + '平衡点 (' + pt.rap.toFixed(2) + ', ' + pt.lap.toFixed(2) + ', ' + pt.co.toFixed(2) +
      ')  曲線までの距離 ' + d.toFixed(3) +
      (hit ? '  平面との交点 (' + hit.rap.toFixed(2) + ', ' + hit.lap.toFixed(2) + ', ' + hit.co.toFixed(2) + ')' : '  交点なし') +
      '  ' + r.ms.toFixed(0) + ' ミリ秒');
    t.ok(d < 0.6, label + '：平衡点から曲線までの距離が小さい（' + d.toFixed(3) + '）');
    if (hit) {
      t.ok(Math.abs(hit.co - pt.co) < 0.35, label + '：平面と曲線の交点がいまの流量に一致（差 ' + Math.abs(hit.co - pt.co).toFixed(3) + ' L/分）');
    } else {
      t.ok(false, label + '：平面と曲線の交点が見つかる');
    }
    return { s: s, pt: pt, r: r };
  }
  onCurve('基準', {});
  onCurve('出血 800 mL', { tbv: 4200 });
  /* 負荷血液量が掃引の下限（SBV_FLOOR）に当たる状態でも、現在の点が掃引に残る
   * （独立検証 V1：下限が effective() の丸め（tbv−400）より大きかったため、
   * 出血 1 L 以上では現在の点そのものが落ち、交点が求まらなかった）。 */
  onCurve('出血 1 L', { tbv: 4000 });
  onCurve('出血 1.4 L', { tbv: 3600 });
  onCurve('強い静脈拡張', { vu: 4600 });
  onCurve('出血 2 L＋反射 0.5', { tbv: 3000, reflex: 0.5 });
  onCurve('左心不全', { eesLv: D.eesLv * 0.3 });
  onCurve('反射あり（出血）', { tbv: 4200, reflex: 1 });
  onCurve('薬あり', {}, { 昇圧薬: { mul: { ras: 1.4 }, add: { vu: -300 } } });
  onCurve('陽圧換気', { vent: 'ppv' });
  onCurve('静脈脱血・動脈送血', { eesLv: D.eesLv * 0.3, ecmo: 3 });

  t.section('負荷血液量が下限に当たっても現在の点が残る（独立検証 V1）');
  [['出血 1 L', { tbv: 4000 }], ['出血 1.4 L', { tbv: 3600 }], ['強い静脈拡張', { vu: 4600 }]].forEach(function (cs) {
    var sf = u.settled(cs[1], null, 200, 0.0005);
    var rf = Eq.sweep(sf, {});
    var zeroPt = null;
    rf.points.forEach(function (q) { if (Math.abs(q.dv) < 1e-9) zeroPt = q; });
    t.ok(zeroPt != null, cs[0] + '：掃引に血液量の差 0 の点（いまの状態）が含まれる（' + rf.points.length + ' 点）');
    if (zeroPt) t.near(zeroPt.co, sf.cycle.co, 0.05, cs[0] + '：その点の流量がいまの流量と一致');
    t.ok(rf.points.length >= 4, cs[0] + '：点が 4 個以上とれる（' + rf.points.length + ' 点）');
    t.ok(Eq.intersect(Eq.surface(sf), rf.points) != null, cs[0] + '：平面と曲線の交点が求まる');
    var dup = false;
    for (var q = 1; q < rf.points.length; q++) if (Math.abs(rf.points[q].dv - rf.points[q - 1].dv) < 1e-9) dup = true;
    t.ok(!dup, cs[0] + '：同じ血液量の点が重なっていない');
  });
  // 掃引の下限は effective() の丸め（tbv − 400）と同じで、そこから下は同じ状態になる
  var fl = u.settled({ tbv: 4000 }, null, 200, 0.0005);
  t.near(fl.e.tbv - fl.e.vu, 400, 1e-6, '出血 1 L では負荷血液量が丸めの下限 400 mL になる');
  t.ok(fl.warnings.length > 0, 'その丸めが sim.warnings に出る（' + (fl.warnings[0] || '') + '）');
  t.ok(Eq.sweep(fl, {}).floorHit === true, '掃引が「下限に当たった」ことを floorHit で知らせる');

  t.section('反射を入れても曲線がずれない（いま効いている値で固定する）');
  var sr = u.settled({ tbv: 4200, reflex: 1 }, null, 220, 0.0005);
  var swr = Eq.sweep(sr, {});
  t.ok(swr.points.length >= 8, '反射ありでも掃引できる');
  var hrs = swr.points.map(function (p) { return p.hr; });
  t.ok(Math.max.apply(null, hrs) - Math.min.apply(null, hrs) < 1,
    '掃引の各点で心拍数が動かない（反射を切って固定している。幅 ' + (Math.max.apply(null, hrs) - Math.min.apply(null, hrs)).toFixed(2) + '）');
  t.near(swr.points[nearestDv(swr.points)].co, sr.cycle.co, 0.3, '血液量の差 0 の点がいまの流量に一致する');

  t.section('左心不全では左房圧だけが大きく上がる（仕様 3.6 の 4）');
  var base = u.settled({}, null, 200, 0.0005);
  /* eesLv は「心室全体の収縮末期エラスタンス」なので、倍率はそのまま心室全体に効く
   * （第 1 パスと同じ意味。下で 5% 以内の一致を確かめる）。
   * ここは「重い左心不全で左房圧だけが大きく上がる」ことを見る節なので、倍率は 0.22 を使う。
   * 第 1 段の較正（rvs 0.06 → 0.02、vu 3335 → 3700）で還流の圧較差が小さくなったぶん、
   * 同じ倍率でも左房圧の上がり方が小さくなっており、0.3 では ＋6.7 mmHg にしかならない
   * （倍率と左房圧の上がり方：0.3 → ＋6.7、0.25 → ＋7.9、0.22 → ＋8.8 mmHg）。 */
  var hfMul = 0.22;
  var hf = u.settled({ eesLv: D.eesLv * hfMul }, null, 200, 0.0005);
  t.log('左心不全（倍率 ' + hfMul + '）の実効の収縮末期エラスタンス ' + hf.lastBeat.ees.toFixed(2) +
    ' mmHg/mL（基準 ' + base.lastBeat.ees.toFixed(2) + '、つまみの設定 ' + hf.e.eesLv.toFixed(2) + '）');
  t.near(hf.lastBeat.ees, D.eesLv * hfMul, 0.05 * D.eesLv * hfMul,
    '倍率がそのまま心室全体の実効の値に効く（5% 以内）');
  var hf3 = u.settled({ eesLv: D.eesLv * 0.3 }, null, 200, 0.0005);
  t.near(hf3.lastBeat.ees, D.eesLv * 0.3, 0.05 * D.eesLv * 0.3,
    '倍率 0.3 でも心室全体の実効の値に 5% 以内で一致する（つまみの意味が「心室全体」に戻っている）');
  t.log('基準：右房圧 ' + base.cycle.rap.toFixed(2) + '、左房圧 ' + base.cycle.lap.toFixed(2) +
    ' → 左心不全：右房圧 ' + hf.cycle.rap.toFixed(2) + '、左房圧 ' + hf.cycle.lap.toFixed(2));
  t.ok(hf.cycle.lap - base.cycle.lap > 8, '左房圧が 8 mmHg 以上上がる（' + (hf.cycle.lap - base.cycle.lap).toFixed(2) + '）');
  t.ok(hf.cycle.rap - base.cycle.rap < 3, '右房圧の上昇は 3 mmHg 未満（' + (hf.cycle.rap - base.cycle.rap).toFixed(2) + '）');
  t.ok(Math.abs(base.totalVolume() - hf.totalVolume()) < 1e-6, '総血液量は同じ');

  t.section('右心不全では右房圧が上がり左房圧は上がらない');
  var rhf = u.settled({ eesRv: D.eesRv * 0.3 }, null, 200, 0.0005);
  /* 第 4 回の修正 E2 で肺動脈起始部の抵抗 rcp を 0.02 → 0.010 に下げたので、同じ倍率 0.3 での
   * 右房圧の上がり方は 1.54 → 1.46 mmHg に少し小さくなった（下限を 1.5 → 1.2 に）。 */
  t.ok(rhf.cycle.rap - base.cycle.rap > 1.2, '右房圧が上がる（' + (rhf.cycle.rap - base.cycle.rap).toFixed(2) + '）');
  t.ok(rhf.cycle.lap < base.cycle.lap, '左房圧は下がる（' + rhf.cycle.lap.toFixed(2) + '）');

  t.section('Worker と同じ入口（snapshot からの掃引）');
  var snap = base.snapshot();
  var swSnap = Eq.sweep(snap, {});
  var swDirect = Eq.sweep(base, {});
  t.ok(swSnap.points.length === swDirect.points.length, 'snapshot から呼んでも同じ数の点が返る');
  var same = true;
  for (var j = 0; j < swSnap.points.length; j++) {
    if (Math.abs(swSnap.points[j].co - swDirect.points[j].co) > 1e-9) same = false;
  }
  t.ok(same, 'snapshot から呼んでも結果が完全に一致する（Worker と画面側で同じ結果になる）');
  t.ok(JSON.stringify(snap).length > 100 && isFinite(snap.VL), 'snapshot は構造化複製できる素のオブジェクト');

  function nearestDv(pts) {
    var bi = 0, bd = Infinity;
    for (var k = 0; k < pts.length; k++) if (Math.abs(pts[k].dv) < bd) { bd = Math.abs(pts[k].dv); bi = k; }
    return bi;
  }
};
