/* 基準の状態が目標の範囲に入るか（仕様 3.5） */
'use strict';
module.exports = function (t, u) {
  var B = u.run({});
  u.line('基準', B);
  var s = B._s;

  t.section('基準値（成人 70 kg・無呼吸・反射なし）');
  t.ok(B.sbp > 105 && B.sbp < 120, '収縮期血圧 105〜120（' + B.sbp.toFixed(0) + '）');
  t.ok(B.dbp > 60 && B.dbp < 75, '拡張期血圧 60〜75（' + B.dbp.toFixed(0) + '）');
  t.ok(B.map > 85 && B.map < 95, '平均動脈圧 85〜95（' + B.map.toFixed(1) + '）');
  t.ok(Math.abs(B.hr - 70) < 0.5, '心拍数 70（' + B.hr.toFixed(1) + '）');
  t.ok(B.flow > 4.8 && B.flow < 5.6, '心拍出量 4.8〜5.6 L/分（' + B.flow.toFixed(2) + '）');
  t.ok(B.ef > 0.55 && B.ef < 0.65, '駆出率 55〜65%（' + (B.ef * 100).toFixed(0) + '）');
  t.ok(B.edv > 110 && B.edv < 150, '左室拡張末期容量 110〜150 mL（' + B.edv.toFixed(0) + '）');
  t.ok(B.cvp > 2 && B.cvp < 6, '中心静脈圧 2〜6（' + B.cvp.toFixed(1) + '）');
  t.ok(B.pam > 11 && B.pam < 19, '平均肺動脈圧 11〜19（' + B.pam.toFixed(1) + '）');
  t.ok(B.pla > 6 && B.pla < 12, '左房圧 6〜12（' + B.pla.toFixed(1) + '）');
  t.ok(B.edp > 6 && B.edp < 13, '左室拡張末期圧 6〜13（' + B.edp.toFixed(1) + '）');

  t.section('つじつま');
  t.ok(Math.abs(B.flow - B.coNative) < 0.05, '体循環の流量 ＝ 自己心拍出量');
  t.ok(Math.abs(B.co - B.flow) < 0.1, '肺を通る流量 ＝ 体循環の流量（補助循環なし）');
  var pmsf = s.meanFillingPressure();
  t.log('平均循環充満圧 ' + pmsf.toFixed(1) + ' mmHg、体循環だけの平均充満圧 ' + B.pmsfSys.toFixed(1) + ' mmHg');
  /* 第 8 回の較正：平均体血管充満圧をヒトの実測に合わせた（Maas 2009 の吸気ホールド法で 18.8±4.5、
   * 循環停止時の実測で 10〜15 mmHg 台）。全体の平均循環充満圧は肺循環も含むのでやや低く出る。 */
  t.ok(pmsf > 11 && pmsf < 20, '平均循環充満圧 11〜20 mmHg（ヒトの実測の範囲）');
  var vrPred = (B.pmsfSys - B.cvp) / B.rvr * 60 / 1000;
  t.ok(Math.abs(vrPred - B.flow) / B.flow < 0.12,
    '静脈還流の式の予測 ' + vrPred.toFixed(2) + ' と実際 ' + B.flow.toFixed(2) + ' が 12% 以内');
  t.ok(B.svr > 800 && B.svr < 1400, '体血管抵抗 800〜1400 dyn·秒/cm^5（' + B.svr.toFixed(0) + '）');
  t.ok(B.pvr > 40 && B.pvr < 160, '肺血管抵抗 40〜160 dyn·秒/cm^5（' + B.pvr.toFixed(0) + '）');
  t.ok(B.cpp > 45 && B.cpp < 70, '冠灌流圧の目安 45〜70 mmHg（' + B.cpp.toFixed(1) + '）');
  t.ok(B.coupling > 0.5 && B.coupling < 1.1, '実効動脈エラスタンス / 収縮末期エラスタンス 0.5〜1.1（' + B.coupling.toFixed(2) + '）');

  t.section('拍ごとの集計の中身');
  t.ok(B.vMean.length === 8 && B.vMean.every(function (x) { return isFinite(x) && x > 0; }),
    '8 つの部屋の拍平均の容量がすべて正の有限値');
  t.ok(isFinite(B.qMean.sys) && isFinite(B.qMean.pul) && isFinite(B.qMean.vr),
    '各経路の拍平均の流量が有限');
  t.ok(Math.abs(B.raPos - B.cvp) < 0.05, '右房圧が正のときは raPos ＝ 平均右房圧');
  t.ok(B.wave && B.wave.t.length > 30 && B.wave.pLv.length === B.wave.t.length,
    '1 拍ぶんの時系列が記録されている（' + (B.wave ? B.wave.t.length : 0) + ' 点）');
  var vt2 = B.valveT;
  t.ok(vt2.avOpen >= 0 && vt2.avClose > vt2.avOpen, '大動脈弁の開閉の時刻が取れている（開 ' + vt2.avOpen.toFixed(3) + ' 秒、閉 ' + vt2.avClose.toFixed(3) + ' 秒）');
  t.ok(B.rvEdp > 0 && B.rvEdp < 10, '右室の拡張末期圧 0〜10 mmHg（' + B.rvEdp.toFixed(1) + '）');
  t.ok(s.cycle && Math.abs(s.cycle.co - B.co) < 0.1, '無呼吸では周期平均が直近 1 拍と一致する');
};
