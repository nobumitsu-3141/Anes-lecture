/* 「数値から始める」（js/patient.js）のテスト。単独で走る：node test/patient.test.js
 * 失敗があれば終了コード 1。
 *
 * 考え方：既知のパラメータで架空の患者を作り、そのモデルの値から「測定値」を作って合わせ直す。
 *   (a) 侵襲的な値がそろった場合 → 仕様 9.5 の許容幅で再現すること
 *   (b) 非侵襲の値だけ（カフ・心拍数・心エコー）→ 推定の粗さで、本当の値とどこまで合うかを数値で示す
 *   (c) 入力が少ない場合 → 破綻しないこと
 * 架空の患者の値は実在の患者の数値ではない。基準の数値を直接書いた期待値は作らない
 * （計算部分の基準値が動いても通るように、期待値は架空の患者のモデルから作る）。
 */
'use strict';
var path = require('path');
var vm = require('vm');
var fs = require('fs');
var ROOT = path.join(__dirname, '..');
var Sim = require(path.join(ROOT, 'js/sim.js'));
var Eq = require(path.join(ROOT, 'js/equilibrium.js'));
var O2 = require(path.join(ROOT, 'js/oxygen.js'));
var P = require(path.join(ROOT, 'js/patient.js'));
var I = P._internal;

var pass = 0, fail = 0, failures = [];
function ok(cond, msg) {
  if (cond) { pass++; console.log('  OK   ' + msg); }
  else { fail++; failures.push(msg); console.log('  NG   ' + msg); }
  return !!cond;
}
function near(a, b, tol, msg) { return ok(isFinite(a) && Math.abs(a - b) <= tol, msg + '（' + f(a) + ' と ' + f(b) + '、差 ' + f(Math.abs(a - b)) + ' ≦ ' + tol + '）'); }
function f(x) { return typeof x === 'number' && isFinite(x) ? (Math.abs(x) >= 100 ? x.toFixed(1) : Math.abs(x) >= 1 ? x.toFixed(2) : x.toFixed(4)) : String(x); }
function section(s) { console.log('\n- ' + s); }
function rd(x, d) { var k = Math.pow(10, d || 0); return Math.round(x * k) / k; }
function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }
function noThrow(fn) { try { return { v: fn() }; } catch (err) { return { err: err }; } }
function allFinite(o) {
  for (var k in o) { var x = o[k]; if (typeof x === 'number' && !isFinite(x)) return k; }
  return null;
}

// ------------------------------------------------------------------ 架空の患者
function bsa(h, w) { return Math.sqrt(h * w / 3600); }
var CASES = [
  { id: 'normal', name: '正常', body: [170, 70, 'M'], rel: {}, abs: { hr: 70 } },
  { id: 'lvsys', name: '左心不全（収縮不全）', body: [168, 72, 'M'], rel: { eesLv: 0.38, stiffLv: 0.85, ras: 1.15, dvu: -450 }, abs: { hr: 92 } },
  { id: 'diast', name: '拡張障害', body: [158, 62, 'F'], rel: { stiffLv: 2.2, eesLv: 1.2, ras: 1.25, cas: 0.65, dvu: -150 }, abs: { hr: 72, relax: 1.5 } },
  { id: 'phrv', name: '肺高血圧・右心不全', body: [165, 60, 'F'], rel: { rap: 5, cap: 0.45, eesRv: 0.7, dvu: -300 }, abs: { hr: 88 } },
  { id: 'hem', name: '出血', body: [172, 68, 'M'], rel: { ras: 1.35, dvu: -250, dtbv: -1000 }, abs: { hr: 112 } },
  { id: 'sepsis', name: '敗血症様', body: [175, 75, 'M'], rel: { ras: 0.45, cas: 1.3, dvu: 350, eesLv: 1.1 }, abs: { hr: 108 } },
  { id: 'as', name: '大動脈弁狭窄', body: [160, 58, 'F'], rel: { eesLv: 1.15, stiffLv: 1.6, ras: 1.1 }, abs: { hr: 68, as: 0.9 } },
  { id: 'mr', name: '僧帽弁逆流', body: [170, 65, 'M'], rel: { stiffLv: 0.75, eesLv: 0.9, dvu: -250 }, abs: { hr: 84, mr: 0.9 } },
  { id: 'smallF', name: '小柄な女性', body: [150, 45, 'F'], rel: {}, abs: { hr: 78 } },
  { id: 'largeM', name: '大柄な男性', body: [190, 100, 'M'], rel: {}, abs: { hr: 62 } },
  { id: 'ppv', name: '陽圧換気中', body: [170, 70, 'M'], rel: { ras: 0.9, dvu: 200, cl: 0.7 }, abs: { hr: 75, vent: 'ppv', peepCm: 8, vt: 480, rr: 14 } },
  { id: 'af', name: '心房細動', body: [170, 70, 'M'], rel: { stiffLv: 1.3 }, abs: { hr: 105, rhythm: 'af' } }
];
function truthParams(c) {
  var k = bsa(c.body[0], c.body[1]) / bsa(170, 70);
  var p = I.scaleParams(Sim.DEFAULTS, k), key;
  for (key in c.rel) {
    if (key === 'dvu') p.vu += c.rel.dvu * k;
    else if (key === 'dtbv') p.tbv += c.rel.dtbv * k;     // 出血：失った分はすべて負荷血液量から
    else p[key] *= c.rel[key];
  }
  for (key in c.abs) p[key] = c.abs[key];
  return { p: p, k: k };
}
// 架空の患者を定常まで進めて測る（合わせ込みと同じ測り方）
function measureTruth(p) {
  var s = new Sim(p), g = 0;
  var wave = p.as > 0 || p.ms > 0, af = p.rhythm === 'af';
  s.trace = wave;
  var r = new I.Runner(s);
  r.startSettle(af ? 160 : 300, af ? 0.004 : 0.0002);
  while (!r.tick(50) && g++ < 1000);
  r.startMeasure(wave, af ? 6 : 1, af); g = 0;
  while (!r.tick(50) && g++ < 1000);
  var M = r.result();
  M.plateau = s.vent ? s.vent.plateau : null;
  return M;
}
// 測定値を作る。mode：a 侵襲がそろう／b 非侵襲だけ／c 血圧と心拍数だけ／c2 心エコーだけ／c3 血圧・心拍数・非侵襲の心拍出量計
function makeInputs(c, p, M, mode) {
  var h = c.body[0], w = c.body[1], sex = c.body[2], k = bsa(h, w) / bsa(170, 70);
  var hb = 13, sao2 = 98, o = O2.compute(M.flow, { hb: hb, sao2: sao2, vo2: 125 * bsa(h, w) });
  var base = { height: h, weight: w, sex: sex, hr: rd(M.hr), hb: hb, spo2: sao2 };
  if (p.rhythm === 'af') base.rhythm = 'af';
  if (p.vent === 'ppv') { base.vent = 'ppv'; base.anesth = 'ga'; base.peep = p.peepCm; base.vt = p.vt; base.rr = p.rr; base.pplat = rd(M.plateau, 1); }
  var d = rd(2.0 * Math.sqrt(k), 2);
  var echo = { lvedv: rd(M.edv), lvesv: rd(M.esv), lvotD: d, lvotVti: rd(M.sv / (0.785 * d * d), 1) };
  if (p.as > 0) echo.avMeanGrad = rd(M.avGrad);
  if (p.mr > 0) echo.mrRvol = rd(M.mrRvol);
  var inv = { artSbp: rd(M.sbp), artDbp: rd(M.dbp), artMap: rd(M.map), cvp: rd(M.rap, 1), paSys: rd(M.paSys), paDia: rd(M.paDia),
    paMean: rd(M.paMean, 1), pcwp: rd(M.lap, 1), tdCo: rd(M.co, 2), svo2: rd(o.svo2, 1), sao2: sao2 };
  // E/e′ は Nagueh の式の逆で作る（式どおりの架空の値）。下大静脈は 3 段階のどれかに当てはまる値。
  var ePrime = 10, ratio = Math.max((M.lap - 1.9) / 1.24, 3);
  var ivc = M.rap < 5 ? { ivcD: 15, ivcCollapse: 60 } : M.rap < 10 ? { ivcD: 18, ivcCollapse: 30 } : { ivcD: 24, ivcCollapse: 20 };
  var non = { sbp: rd(M.sbp), dbp: rd(M.dbp), mitralE: Math.min(Math.max(rd(ratio * ePrime), 20), 200), ePrimeLat: ePrime, ivcD: ivc.ivcD, ivcCollapse: ivc.ivcCollapse };
  if (M.paSys - M.rap > 4) non.trV = rd(Math.sqrt((M.paSys - M.rap) / 4), 2);
  function merge() { var r = {}; for (var i = 0; i < arguments.length; i++) for (var key in arguments[i]) r[key] = arguments[i][key]; return r; }
  if (mode === 'a') return merge(base, echo, inv);
  if (mode === 'b') return merge(base, echo, non);
  if (mode === 'c') return merge({ height: h, weight: w, sex: sex, sbp: rd(M.sbp), dbp: rd(M.dbp), hr: rd(M.hr) }, p.rhythm === 'af' ? { rhythm: 'af' } : {});
  if (mode === 'c2') return merge({ hr: rd(M.hr) }, echo);
  if (mode === 'c3') return { sbp: rd(M.sbp), dbp: rd(M.dbp), hr: rd(M.hr), nicoCo: rd(M.co, 1) };
  return {};
}
function tgt(r, key) { for (var i = 0; i < r.targets.length; i++) if (r.targets[i].key === key) return r.targets[i]; return null; }

var T0 = Date.now();
var timing = [];

// ------------------------------------------------------------------ 1. 形
section('1. 形（fields・samples・references・derive・fit の返り値）');
ok(Array.isArray(P.fields) && P.fields.length === 5, '入力の欄は 5 群（体格・バイタル・心エコー・侵襲的な測定・換気）');
var keys = {}, dup = false;
P.fields.forEach(function (g) { g.items.forEach(function (it) { if (keys[it.key]) dup = true; keys[it.key] = 1; }); });
ok(!dup, '入力の欄の key に重複が無い');
ok(P.fields.every(function (g) { return g.items.every(function (it) { return it.type === 'select' ? Array.isArray(it.options) : (it.min < it.max && it.unit !== undefined); }); }), '数の欄には min・max・単位、選ぶ欄には options がある');
var refIds = {};
P.references.forEach(function (r) { refIds[r.id] = 1; });
ok(P.references.every(function (r) { return r.id && r.authors && r.year && r.title && ['本文', '抄録', '二次'].indexOf(r.level) >= 0; }), '出典は id・著者・年・題・確認の段階（本文／抄録／二次）を持つ');
ok(P.samples.length >= 8, '見本は 8 つ以上（' + P.samples.length + '）');
['normal', 'lvsys', 'diast', 'phrv', 'hem', 'sepsis', 'as', 'mr'].forEach(function (id) {
  ok(P.samples.some(function (s) { return s.id === id; }), '見本に ' + id + ' がある');
});
ok(P.samples.every(function (s) { return Object.keys(s.inputs).every(function (k) { return keys[k]; }); }), '見本の入力の名前はすべて入力の欄にある');

// ------------------------------------------------------------------ 2. 式
section('2. derive：式の値（入力から手で計算した値と比べる）');
var d0 = P.derive({ height: 170, weight: 70, sex: 'M', hr: 70, sbp: 120, dbp: 80, lvedv: 120, lvesv: 50, lvotD: 2.0, lvotVti: 20,
  mitralE: 80, ePrimeLat: 10, trV: 2.5, ivcD: 18, ivcCollapse: 60, pep: 90, lvet: 300 });
function item(d, key) { for (var i = 0; i < d.items.length; i++) if (d.items[i].key === key) return d.items[i]; return null; }
near(item(d0, 'bsa').value, Math.sqrt(170 * 70 / 3600), 0.006, '体表面積（Mosteller）');
near(item(d0, 'bsa').alternatives[0].value, 0.007184 * Math.pow(70, 0.425) * Math.pow(170, 0.725), 0.006, '体表面積（Du Bois、比較）');
near(item(d0, 'bvNadler').value, (0.3669 * 1.7 * 1.7 * 1.7 + 0.03219 * 70 + 0.6041) * 1000, 1, '循環血液量の目安（Nadler、男性）');
near(item(d0, 'map').value, 80 + 40 / 3, 0.06, '平均動脈圧 ＝ 拡張期 ＋ 脈圧 ÷ 3');
near(item(d0, 'map').alternatives[0].value, 80 + (0.33 + 0.0012 * 70) * 40, 0.06, '心拍数で補正した式（Razminia、比較）');
near(item(d0, 'esp').value, 108, 0.06, '収縮末期圧 ＝ 0.9 × 収縮期');
near(item(d0, 'sv').value, 0.785 * 4 * 20, 0.06, '1 回拍出量 ＝ 0.785 × 径² × 速度時間積分（流出路を優先）');
ok(item(d0, 'sv').alternatives.some(function (a) { return a.value === 70; }), '左室容量の差（70 mL）は選ばなかった求め方として残る');
near(item(d0, 'rap').value, 3, 0, '下大静脈 18 mm・虚脱 60%（径 21 mm 以下かつ虚脱 50% 以上）→ 右房圧 3 mmHg');
near(item(d0, 'paSys').value, 4 * 2.5 * 2.5 + item(d0, 'rap').value, 0.06, '肺動脈収縮期圧 ＝ 4 × 流速² ＋ 右房圧');
near(item(d0, 'paMeanEst').value, 0.61 * item(d0, 'paSys').value + 2, 0.06, '平均肺動脈圧の推定 ＝ 0.61 × 収縮期 ＋ 2（Chemla）');
near(item(d0, 'lap').value, 1.24 * 8 + 1.9, 0.06, '左房圧 ＝ 1.24 × E/e′ ＋ 1.9（Nagueh）');
near(item(d0, 'ea').value, 108 / 62.8, 0.006, '実効動脈エラスタンス ＝ 収縮末期圧 ÷ 1 回拍出量');
var v0 = Sim.DEFAULTS.v0Lv;
near(item(d0, 'eesLv').value, 108 / (50 - v0), 0.006, '収縮末期エラスタンス ＝ 収縮末期圧 ÷（収縮末期容量 − V0）');
var ch = I.chenEes(120, 80, 62.8, (120 - 50) / 120, 90, 300);
var tN = 90 / 390, cc = [0.35695, -7.2266, 74.249, -307.39, 684.54, -856.92, 571.95, -159.1], ea2 = 0;
for (var ci = 0; ci < 8; ci++) ea2 += cc[ci] * Math.pow(tN, ci);
var en = 0.0275 - 0.165 * (70 / 120) + 0.3656 * (80 / (0.9 * 120)) + 0.515 * ea2;
near(ch.eesSb, (80 - en * 120 * 0.9) / (en * 62.8), 1e-9, '単拍法（Chen）の Ees(sb) を式どおりに計算');
near(ch.eesCorr, 0.86 * ch.eesSb + 0.40, 1e-12, '単拍法の換算 0.86 × Ees(sb) ＋ 0.40');
ok(item(d0, 'eesLv').alternatives.length === 2, '駆出前時間と駆出時間があるときだけ単拍法を比較に出す');
ok(item(P.derive({ sbp: 120, dbp: 80, lvesv: 50, lvedv: 120, lvotD: 2, lvotVti: 20, hr: 70 }), 'eesLv').alternatives.length === 0, '時間が無ければ単拍法は出さない');
near(item(d0, 'cart').value, 62.8 / 40, 0.006, '動脈コンプライアンスの初期値 ＝ 1 回拍出量 ÷ 脈圧');
near(item(d0, 'vo2').value, 125 * Math.sqrt(170 * 70 / 3600), 1, '酸素消費量 ＝ 125 × 体表面積');
var dF = P.derive({ height: 170, weight: 70, hr: 80, tdCo: 5, svo2: 70, sao2: 98, hb: 12, cvp: 8, artSbp: 120, artDbp: 70, artMap: 88 });
var caO = O2.content(12, 0.98, O2.po2FromSat(0.98)), cvO = O2.content(12, 0.70, O2.po2FromSat(0.70));
near(item(dF, 'vo2').value, 5 * (caO - cvO) * 10, 1, '混合静脈血酸素飽和度があれば Fick の式で酸素消費量を逆算');
near(item(dF, 'svr').value, (88 - 8) / 5 * 80, 1, '体血管抵抗 ＝ (平均動脈圧 − 右房圧) ÷ 心拍出量 × 80');
var dV = P.derive({ vent: 'ppv', peep: 5, vt: 500, pplat: 20 });
near(item(dV, 'crs').value, 500 / 15, 0.06, '呼吸器系のコンプライアンス ＝ 1 回換気量 ÷（プラトー圧 − PEEP）');
var rI = I.rapFromIvc;
ok(rI(15, 60).value === 3 && rI(15, 30).value === 8 && rI(25, 60).value === 8 && rI(25, 30).value === 15, '下大静脈の 3 段階（3・8・15 mmHg）');
var dP = P.derive({ pcwp: 12, mitralE: 100, ePrimeLat: 8, paMean: 20, tdCo: 5, hr: 80 });
near(item(dP, 'lap').value, 12, 0, '楔入圧があれば E/e′ より優先（侵襲 ＞ 非侵襲）');
ok(item(dP, 'lap').alternatives.length === 1, '選ばなかった E/e′ の値も残す');
near(item(dP, 'pvr').value, (20 - 12) / 5, 0.006, '肺血管抵抗 ＝ (平均肺動脈圧 − 左房圧) ÷ 心拍出量（Wood 単位）');
// 注釈の形
var okShape = d0.items.every(function (n) {
  return n.key && n.label && typeof n.method === 'string' && n.method.length > 5 && typeof n.formula === 'string' &&
    Array.isArray(n.inputsUsed) && Array.isArray(n.assumptions) && ['高', '中', '低'].indexOf(n.reliability) >= 0 &&
    typeof n.reliabilityWhy === 'string' && Array.isArray(n.sources) && n.sources.every(function (s) { return refIds[s]; }) && Array.isArray(n.alternatives);
});
ok(okShape, '注釈はすべて約束の形（key・label・method・formula・inputsUsed・assumptions・reliability・reliabilityWhy・sources・alternatives）で、出典の id は references にある');

// ------------------------------------------------------------------ 3. 条件で確かさを下げる・矛盾の警告
section('3. 当てにならない条件と、矛盾した入力の警告');
function hasWarn(d, word) { return d.warnings.some(function (w) { return w.text.indexOf(word) >= 0; }); }
var dI = P.derive({ vent: 'ppv', ivcD: 15, ivcCollapse: 60 });
ok(item(dI, 'rap').reliability === '低' && hasWarn(dI, '陽圧換気中の下大静脈'), '陽圧換気中の下大静脈による右房圧：確かさ「低」と警告');
var dE = P.derive({ anesth: 'ga', vent: 'ppv', mitralE: 100, ePrimeLat: 8 });
ok(item(dE, 'lap').reliability === '低' && hasWarn(dE, 'E/e′') && item(dE, 'lap').sources.indexOf('haji2014') >= 0, '麻酔・陽圧換気中の E/e′：確かさ「低」、警告、Haji 2014 を出典に');
var tE = I.buildTargets(dE);
ok(tE.filter(function (t) { return t.key === 'lap'; })[0].fit === false, 'その場合、合わせ込みの目標にせず比較の表示だけにする');
ok(I.buildTargets(dI).filter(function (t) { return t.key === 'rap'; })[0].fit === false, '陽圧換気中の下大静脈による右房圧も、比較の表示だけにする');
ok(hasWarn(P.derive({ rhythm: 'af', mitralE: 100, ePrimeLat: 8 }), '心房細動'), '心房細動の E/e′ に警告');
ok(hasWarn(P.derive({ sbp: 80, dbp: 120 }), '以下です'), '収縮期 ＜ 拡張期で警告');
ok(hasWarn(P.derive({ hr: 70, lvedv: 150, lvesv: 50, lvotD: 2.0, lvotVti: 20 }), '弁逆流の入力がありません'), '容量差（100）とドプラ（63）が 20% 以上違い、弁逆流の入力が無いと警告');
var dMr = P.derive({ hr: 70, lvedv: 150, lvesv: 50, lvotD: 2.0, lvotVti: 20, mrGrade: 'moderate' });
ok(!hasWarn(dMr, '弁逆流の入力がありません') && item(dMr, 'rvolEst') && Math.abs(item(dMr, 'rvolEst').value - 37) <= 1, '弁逆流の入力があれば、差を逆流量（約 37 mL）として説明する');
ok(hasWarn(P.derive({ pcwp: 25, paMean: 20 }), '楔入圧'), '楔入圧 ≧ 平均肺動脈圧で警告');
ok(hasWarn(P.derive({ cvp: 15, pcwp: 4 }), '5 mmHg 以上低く'), '左房圧が右房圧より極端に低いと注意');
ok(hasWarn(P.derive({ svo2: 99, spo2: 95 }), '混合静脈血酸素飽和度'), '混合静脈血 ≧ 動脈血の飽和度で警告');
ok(hasWarn(P.derive({ vent: 'ppv', vt: 500, peep: 10, pplat: 8 }), 'プラトー圧'), 'プラトー圧 ≦ PEEP で警告');
ok(hasWarn(P.derive({ vent: 'ppv' }), '2 割'), '陽圧換気では酸素消費量が麻酔中は 2 割ほど低い可能性を注意（自動では下げない）');
ok(hasWarn(P.derive({ hr: 70, tdCo: 5, trGrade: 'severe' }), '熱希釈'), '高度の三尖弁逆流で熱希釈法の注意');
var rC = P.fit({ hr: 70, sbp: 120, dbp: 70, lvedv: 150, lvesv: 50, lvotD: 2.0, lvotVti: 20 });
ok(rC.warnings.some(function (w) { return w.text.indexOf('優先') >= 0; }) && !tgt(rC, 'esv').fitted, '矛盾があるとき、合わせ込みはドプラを優先し、収縮末期容量は比較だけにする');

// ------------------------------------------------------------------ 4. 拡大縮小
section('4. 体格による拡大縮小（圧は同じ、流量・容量は比例）');
[0.8, 1.3].forEach(function (kk) {
  // 打ち切りの判定の差が残らないよう、両方とも同じ秒数だけ進めて比べる
  var a = new Sim(Sim.DEFAULTS); a.trace = false; a.advance(40, 0.001);
  var b = new Sim(I.scaleParams(Sim.DEFAULTS, kk)); b.trace = false; b.advance(40, 0.001);
  var ca = a.cycle, cb = b.cycle;
  near(cb.map, ca.map, 0.005, '比 ' + kk + '：平均動脈圧は同じ');
  near(cb.rap, ca.rap, 0.005, '比 ' + kk + '：右房圧は同じ');
  near(cb.lap, ca.lap, 0.005, '比 ' + kk + '：左房圧は同じ');
  near(cb.pap, ca.pap, 0.005, '比 ' + kk + '：肺動脈圧は同じ');
  near(cb.co / ca.co, kk, 1e-4 * kk, '比 ' + kk + '：心拍出量は比例');
  near(cb.edv / ca.edv, kk, 1e-4 * kk, '比 ' + kk + '：左室拡張末期容量は比例');
  near(b.totalVolume() / a.totalVolume(), kk, 1e-6 * kk, '比 ' + kk + '：負荷血液量は比例');
});
var sc = P.scale({ height: 150, weight: 45 });
near(sc.k, Math.sqrt(150 * 45 / 3600) / Math.sqrt(170 * 70 / 3600), 1e-12, '比は体表面積の比');
ok(P.scale({}).k === 1 && P.scale({}).fromInputs === false, '身長・体重が無ければ比 1（基準の体格）');

// ------------------------------------------------------------------ 5. 架空の患者から合わせ直す
var TOL = { map: 2, sbp: 4, dbp: 4, sv: 3, edv: 5, esv: 5, rap: 1, lap: 1.5, paMean: 2 };
var tableA = [], tableB = [], tableC = [];
section('5. (a) 侵襲的な値がそろった場合：仕様 9.5 の許容幅で再現する');
var truths = {};
CASES.forEach(function (c) {
  var tp = truthParams(c), M = measureTruth(tp.p);
  truths[c.id] = { p: tp.p, M: M };
  var inp = makeInputs(c, tp.p, M, 'a');
  var r = P.fit(inp);
  timing.push({ id: c.id, mode: 'a', ms: r.ms, it: r.iterations });
  var line = [];
  Object.keys(TOL).forEach(function (key) {
    var t = tgt(r, key);
    if (!t) return;
    ok(Math.abs(t.reproduced - t.target) <= TOL[key] + 0.051, c.name + '：' + t.label + ' 目標 ' + t.target + '、再現 ' + t.reproduced + '（±' + TOL[key] + '）');
    line.push([key, t.target, t.reproduced]);
  });
  ok(r.converged, c.name + '：収束した（' + r.iterations + ' 回、' + r.ms + ' ミリ秒）');
  ok(r.ms < 3000, c.name + '：所要時間 3 秒以内（' + r.ms + ' ミリ秒）');
  tableA.push({ c: c, r: r, M: M, p: tp.p });
});

section('5. (b) 非侵襲の値だけ（カフ・心拍数・心エコー）：本当の値とどこまで合うか');
CASES.forEach(function (c) {
  var tr = truths[c.id], inp = makeInputs(c, tr.p, tr.M, 'b');
  var r = P.fit(inp);
  timing.push({ id: c.id, mode: 'b', ms: r.ms, it: r.iterations });
  var bad = r.targets.filter(function (t) { return t.fitted && !t.ok; });
  ok(bad.length === 0, c.name + '：入力（推定値を含む）はすべて許容幅で再現' + (bad.length ? '（' + bad.map(function (t) { return t.key; }).join('、') + '）' : ''));
  var R = r.reproducedAll, M = tr.M;
  ok(Math.abs(R.co - M.co) < 0.3, c.name + '：心拍出量は流出路のドプラで本当の値の ±0.3 L/分 以内（' + f(R.co) + ' 対 ' + f(M.co) + '）');
  ok(Math.abs(R.map - M.map) < 3, c.name + '：平均動脈圧は本当の値の ±3 mmHg 以内（目標は収縮期と拡張期、' + f(R.map) + ' 対 ' + f(M.map) + '）');
  var rapItem = item(r.derived ? { items: r.derived } : P.derive(inp), 'rap');
  var inRange = rapItem && rapItem.range && M.rap >= rapItem.range[0] - 1 && M.rap <= rapItem.range[1] + 1;
  ok(c.id === 'hem' ? true : inRange, c.name + '：本当の右房圧 ' + f(M.rap) + ' は下大静脈の段階の範囲（' + (rapItem && rapItem.range ? rapItem.range.join('〜') : '—') + '）の近く' + (c.id === 'hem' ? '（出血では右房圧が 0 未満で範囲外になりうる。表に記録）' : ''));
  if (tr.p.vent === 'ppv') ok(r.warnings.some(function (w) { return w.text.indexOf('当てに') >= 0; }) && !tgt(r, 'rap').fitted && !tgt(r, 'lap').fitted, c.name + '：陽圧換気・麻酔中の下大静脈と E/e′ は警告し、比較の表示だけにする');
  tableB.push({ c: c, r: r, M: M, p: tr.p });
});

section('5. (c) 入力が少ない場合：破綻しない');
CASES.forEach(function (c) {
  var tr = truths[c.id];
  ['c', 'c2', 'c3'].forEach(function (mode) {
    var inp = makeInputs(c, tr.p, tr.M, mode);
    var out = noThrow(function () { return P.fit(inp); });
    var r = out.v;
    ok(!out.err && r && !r.error, c.name + '（' + mode + '）：例外なく結果が返る');
    if (!r || r.error) return;
    var badKey = allFinite(r.params);
    ok(!badKey && r.targets.every(function (t) { return t.reproduced == null || isFinite(t.reproduced); }), c.name + '（' + mode + '）：パラメータと再現値に非数が無い');
    ok(r.assumed.length > 0, c.name + '（' + mode + '）：基準値のままにした項目を assumed に並べる（' + r.assumed.length + ' 項目）');
    ok(r.counts.params <= r.counts.targets, c.name + '（' + mode + '）：合わせるパラメータの数（' + r.counts.params + '）が目標の数（' + r.counts.targets + '）を超えない');
    ok(r.converged || r.warnings.some(function (w) { return w.level === '警告' && w.text.indexOf('許容幅に入らなかった') >= 0; }), c.name + '（' + mode + '）：収束したか、合わなかった項目を警告している');
    timing.push({ id: c.id, mode: mode, ms: r.ms, it: r.iterations });
    if (mode === 'c') tableC.push({ c: c, r: r, M: tr.M });
  });
});

// ------------------------------------------------------------------ 6. 結果の約束
section('6. fit の返り値の約束');
var rN = tableA[0].r;
ok(rN.warnings[0].text.indexOf('治療の判断には使わない') >= 0 && rN.notice.indexOf('治療の判断') >= 0, '注意書き（治療の判断には使わない）が warnings の先頭と notice にある');
ok(rN.params && typeof rN.params.ras === 'number' && rN.params.mapSet === rd(rN.reproducedAll.map, 1), 'params は sim.p の形で、反射の目標値（mapSet）は合わせた平均動脈圧');
ok(rN.o2 && rN.o2.hb > 0 && rN.o2.sao2 > 0 && rN.o2.vo2 > 0, 'o2 に hb・sao2・vo2');
ok(rN.measured && isFinite(rN.measured.rap) && isFinite(rN.measured.lap) && isFinite(rN.measured.co), 'measured（入力の点）に rap・lap・co');
ok(rN.notes.some(function (n) { return n.key === 'checkPlane' && Math.abs(n.value) < 5; }), '検算：静脈還流平面の残差を notes に出す（' + rN.notes.filter(function (n) { return n.key === 'checkPlane'; })[0].value + ' mL）');
ok(rN.notes.some(function (n) { return n.key === 'checkBv'; }), '検算：総血液量と Nadler の目安の比を notes に出す');
ok(rN.notes.every(function (n) { return n.sources.every(function (s) { return refIds[s]; }); }), 'notes の出典の id はすべて references にある');
ok(rN.targets.every(function (t) { return 'target' in t && 'reproduced' in t && 'diff' in t && 'tolerance' in t && 'ok' in t && 'weight' in t && ['侵襲', '非侵襲', '推定'].indexOf(t.from) >= 0; }), 'targets の各行は target・reproduced・diff・tolerance・ok・weight・from を持つ');
// 画面が最初から計算し直しても同じ所に落ち着く
['normal', 'lvsys', 'hem'].forEach(function (id) {
  var r = tableA.filter(function (x) { return x.c.id === id; })[0].r;
  var s = new Sim(r.params); s.trace = false; s.settle(300, 0.001, 0.0002);
  near(s.cycle.map, r.reproducedAll.map, 0.5, id + '：結果の params で最初から計算しても平均動脈圧が同じ');
  near(s.cycle.lap, r.reproducedAll.lap, 0.3, id + '：同じく左房圧');
  near(s.cycle.co, r.reproducedAll.co, 0.05, id + '：同じく心拍出量');
});

// ------------------------------------------------------------------ 7. 再現性・小分け・壊れた入力
section('7. 再現性・小分けの入口・壊れた入力');
function strip(r) { var c = JSON.parse(JSON.stringify(r)); delete c.ms; return JSON.stringify(c); }
var inS = P.samples[2].inputs;
ok(strip(P.fit(inS)) === strip(P.fit(inS)), '同じ入力で同じ結果（所要時間を除いて完全に一致）');
var inAf = P.samples.filter(function (s) { return s.id === 'af'; })[0].inputs;
ok(strip(P.fit(inAf)) === strip(P.fit(inAf)), '心房細動でも同じ入力で同じ結果');
var job = P.fitJob(inS), maxStep = 0, nStep = 0, prog = [];
job = P.fitJob(inS, { onProgress: function (x) { prog.push(x); } });
while (!job.done) { var t1 = Date.now(); job.step(); maxStep = Math.max(maxStep, Date.now() - t1); nStep++; }
ok(strip(job.result) === strip(P.fit(inS)), 'fitJob を 1 回ずつ進めた結果は fit と完全に同じ');
ok(maxStep < 200, 'step() 1 回の最大は ' + maxStep + ' ミリ秒（' + nStep + ' 回。目安 50 ミリ秒前後、200 未満）');
ok(prog.length > 2 && prog[prog.length - 1] === 1 && prog.every(function (x, i) { return i === 0 || x >= prog[i - 1]; }), '途中経過は 0〜1 で増えていき、最後は 1');
var sig = { aborted: false }, j2 = P.fitJob(inS, { signal: sig }); j2.step(); j2.step(); sig.aborted = true; j2.step();
ok(j2.done && j2.result && j2.result.aborted, 'signal.aborted で中止できる');
var bads = [null, undefined, 'abc', 42, [], [1, 2], {}, { hr: 'abc' }, { hr: '1e9' }, { hr: -5 }, { height: 5000, weight: 70 },
  { sbp: NaN, dbp: Infinity }, { sex: 'X', rhythm: 'vf', vent: 'hfo' }, { hr: {} }, { lvedv: 50, lvesv: 80 }, { cvp: 30, pcwp: 2, tdCo: 1, hr: 180, sbp: 250, dbp: 20 },
  { hr: 30, sbp: 60, dbp: 55, tdCo: 15 }, { avMeanGrad: 120, ava: 0.3, hr: 40 }, { mrRvol: 200, mrGrade: 'severe', hr: 150 }];
bads.forEach(function (b, i) {
  var o = noThrow(function () { return { d: P.derive(b), r: P.fit(b) }; });
  ok(!o.err && o.v.r && !o.v.r.error && !allFinite(o.v.r.params), '壊れた・極端な入力 ' + i + '（' + JSON.stringify(b === undefined ? 'undefined' : b) + '）：落ちずに有限の結果' + (o.err ? '：' + o.err.message : ''));
});
var dS = P.derive({ sbp: '120', dbp: '８０', hr: ' 70 ' });
ok(item(dS, 'bp') && item(dS, 'bp').value === '120/80' && item(dS, 'hr').value === 70, '文字列の数（全角を含む）は数として読む');
ok(P.derive({ hr: 'abc' }).warnings.some(function (w) { return w.text.indexOf('数として読めなかった') >= 0; }), '数として読めない入力は使わず注意を出す');
ok(P.derive({ hr: 500 }).warnings.some(function (w) { return w.text.indexOf('範囲') >= 0; }), '範囲外の入力は使わず注意を出す');
var frozen = Object.freeze({ hr: 70, sbp: 120, dbp: 70 });
ok(!noThrow(function () { return P.fit(frozen); }).err, '入力のオブジェクトを書き換えない（凍結した入力でも動く）');

// ------------------------------------------------------------------ 8. 見本
section('8. 見本の入力をすべて合わせる');
var tableS = [];
P.samples.forEach(function (s) {
  var r = P.fit(s.inputs);
  var bad = r.targets.filter(function (t) { return t.fitted && !t.ok; });
  ok(r.converged && bad.length === 0, '見本「' + s.name + '」：収束し、すべて許容幅（' + r.iterations + ' 回、' + r.ms + ' ミリ秒）');
  timing.push({ id: 'sample:' + s.id, mode: 's', ms: r.ms, it: r.iterations });
  tableS.push({ s: s, r: r });
});

// ------------------------------------------------------------------ 9. Worker の入口
section('9. 別スレッドの入口（patient-worker.js）');
(function () {
  var posted = [], ctx = { console: console, setTimeout: function (fn) { queue.push(fn); }, Date: Date };
  var queue = [];
  ctx.self = ctx;
  ctx.postMessage = function (m) { posted.push(m); };
  ctx.importScripts = function () {
    for (var i = 0; i < arguments.length; i++) vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', arguments[i]), 'utf8'), ctx, { filename: arguments[i] });
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/patient-worker.js'), 'utf8'), ctx, { filename: 'patient-worker.js' });
  ctx.onmessage({ data: { type: 'fit', id: 7, inputs: P.samples[0].inputs } });
  var g = 0; while (queue.length && g++ < 10000) queue.shift()();
  var done = posted.filter(function (m) { return m.type === 'fit'; })[0];
  ok(done && done.ok && done.id === 7, 'Worker：{type:"fit"} に結果 {type:"fit", id, ok:true, result} を返す');
  ok(posted.some(function (m) { return m.type === 'progress' && m.id === 7 && m.ratio > 0; }), 'Worker：途中経過 {type:"progress", id, ratio, text} を返す');
  ok(done && strip(done.result) === strip(P.fit(P.samples[0].inputs)), 'Worker の結果は画面側で呼んだ fit と同じ');
  posted.length = 0;
  ctx.onmessage({ data: { type: 'fit', id: 8, inputs: P.samples[1].inputs } });
  ctx.onmessage({ data: { type: 'cancel', id: 8 } });
  g = 0; while (queue.length && g++ < 10000) queue.shift()();
  var c8 = posted.filter(function (m) { return m.type === 'fit' && m.id === 8; })[0];
  ok(c8 && c8.ok === false, 'Worker：中止の依頼で ok:false を返す');
})();

// ------------------------------------------------------------------ 表（報告用）
function row(cells, w) { return '| ' + cells.map(function (c, i) { return pad(c, w[i] || 6); }).join(' | ') + ' |'; }
console.log('\n=== (a) 侵襲的な値がそろった場合：入力｜再現値｜差 ===');
tableA.forEach(function (x) {
  console.log('[' + x.c.name + '] ' + x.r.targets.filter(function (t) { return t.fitted; }).map(function (t) { return t.key + ' ' + t.target + '|' + t.reproduced + '|' + t.diff; }).join('  '));
});
console.log('\n=== (b) 非侵襲だけ：本当の値（架空の患者）と合わせたモデルの差（モデル − 本当） ===');
console.log(row(['症例', '平均動脈圧', '右房圧', '左房圧', '心拍出量', '平均肺動脈圧', 'EDV', 'Ees 比', '負荷血液量 比'], [18, 9, 13, 13, 11, 12, 9, 7, 9]));
tableB.forEach(function (x) {
  var R = x.r.reproducedAll, M = x.M, Pp = x.r.params, p = x.p;
  function dd(a, b, n) { return (a - b >= 0 ? '+' : '') + (a - b).toFixed(n == null ? 1 : n); }
  console.log(row([x.c.name, dd(R.map, M.map), dd(R.rap, M.rap) + '（' + M.rap.toFixed(1) + '）', dd(R.lap, M.lap) + '（' + M.lap.toFixed(1) + '）', dd(R.co, M.co, 2), dd(R.paMean, M.paMean),
    dd(R.edv, M.edv), (Pp.eesLv / p.eesLv).toFixed(2), ((Pp.tbv - Pp.vu) / (p.tbv - p.vu)).toFixed(2)], [18, 9, 13, 13, 11, 12, 9, 7, 9]));
});
console.log('\n=== (c) 血圧と心拍数だけ：本当の値との差（モデル − 本当） ===');
tableC.forEach(function (x) {
  var R = x.r.reproducedAll, M = x.M;
  console.log(pad(x.c.name, 18) + ' 平均動脈圧 ' + (R.map - M.map).toFixed(1) + '  右房圧 ' + (R.rap - M.rap).toFixed(1) + '  左房圧 ' + (R.lap - M.lap).toFixed(1) + '  心拍出量 ' + (R.co - M.co).toFixed(2) + '  EDV ' + (R.edv - M.edv).toFixed(0));
});
console.log('\n=== 見本：入力｜再現値｜差 ===');
tableS.forEach(function (x) {
  console.log('[' + x.s.name + '] ' + x.r.ms + ' ミリ秒、' + x.r.iterations + ' 回：' + x.r.targets.map(function (t) { return t.label + ' ' + t.target + '|' + t.reproduced + '|' + (t.diff == null ? '—' : t.diff) + (t.fitted ? '' : '（比較のみ）'); }).join('；'));
});
var ms = timing.map(function (t) { return t.ms; }).sort(function (a, b) { return a - b; });
console.log('\n=== 所要時間（fit 1 回、Node） ===');
console.log('件数 ' + ms.length + '、中央値 ' + ms[Math.floor(ms.length / 2)] + ' ミリ秒、90 パーセンタイル ' + ms[Math.floor(ms.length * 0.9)] + '、最大 ' + ms[ms.length - 1] +
  '（' + timing.filter(function (t) { return t.ms === ms[ms.length - 1]; }).map(function (t) { return t.id + '/' + t.mode; }).join(',') + '）');
ok(ms[ms.length - 1] < 3000, 'すべての合わせ込みが 3 秒以内（最大 ' + ms[ms.length - 1] + ' ミリ秒）');

console.log('\n合計 ' + (pass + fail) + ' 件：成功 ' + pass + '、失敗 ' + fail + '（' + ((Date.now() - T0) / 1000).toFixed(1) + ' 秒）');
if (fail) { console.log('失敗：\n  ' + failures.join('\n  ')); process.exitCode = 1; }
