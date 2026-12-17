// 内容（js/content/*.js）のテスト
//   node test/content.test.js   … 単独で走る。失敗があれば終了コード 1。
// 病態・介入・症例を実際に計算へ当てて、破綻しないこと・期待した向きに動くこと・
// 出典の id が一覧にあること・つまみが計算のキーを覆っていることを確かめる。
'use strict';

const path = require('path');
const ROOT = path.join(__dirname, '..');
const HemoSim = require(path.join(ROOT, 'js/sim.js'));
const HemoEq = require(path.join(ROOT, 'js/equilibrium.js'));
const HemoO2 = require(path.join(ROOT, 'js/oxygen.js'));

const C = {};
['references', 'glossary', 'help', 'knobs', 'presets', 'interventions', 'scenarios'].forEach(function (f) {
  const m = require(path.join(ROOT, 'js/content', f + '.js'));
  Object.keys(m).forEach(function (k) { C[k] = m[k]; });
});

const O2_BASE = { hb: 14, sao2: 98, vo2: 250 };

// ── 当て方（画面と同じ順序：基準に戻す → set → vent → o2 → mods） ──

function newState() {
  return { params: {}, o2: Object.assign({}, O2_BASE), mods: {} };
}

function applyPreset(content, st, ref) {
  const p = (content.presets || []).filter(function (x) { return x.id === ref.id; })[0];
  if (!p) throw new Error('病態が見つからない: ' + ref.id);
  const lv = p.levels[ref.level === undefined ? (p.defaultLevel || 0) : ref.level];
  if (!lv) throw new Error('段階が見つからない: ' + ref.id + '/' + ref.level);
  st.params = {};
  st.o2 = Object.assign({}, O2_BASE);
  st.mods = {};
  Object.assign(st.params, lv.set || {}, lv.vent || {});
  Object.assign(st.o2, lv.o2 || {});
  Object.keys(lv.mods || {}).forEach(function (n) { st.mods[n] = lv.mods[n]; });
  return st;
}

function findIntervention(content, id) {
  const it = (content.interventions || []).filter(function (x) { return x.id === id; })[0];
  if (!it) throw new Error('介入が見つからない: ' + id);
  return it;
}

function setIntervention(content, st, id, level, on) {
  const it = findIntervention(content, id);
  if (!on) { delete st.mods[it.name]; return st; }
  const lv = (it.levels || [])[level === undefined ? (it.defaultLevel || 0) : level];
  if (!lv) throw new Error('介入の段階が見つからない: ' + id + '/' + level);
  st.mods[it.name] = { mul: lv.mul || {}, add: lv.add || {} };
  return st;
}

function applyBolus(content, st, id) {
  const it = findIntervention(content, id);
  const ap = it.apply || {};
  Object.keys(ap.add || {}).forEach(function (k) {
    const base = st.params[k] !== undefined ? st.params[k] : HemoSim.DEFAULTS[k];
    st.params[k] = base + ap.add[k];
  });
  Object.keys(ap.set || {}).forEach(function (k) { st.params[k] = ap.set[k]; });
  Object.keys(ap.min || {}).forEach(function (k) {
    const base = st.params[k] !== undefined ? st.params[k] : HemoSim.DEFAULTS[k];
    if (base < ap.min[k]) st.params[k] = ap.min[k];
  });
  if (ap.o2) {
    Object.keys(ap.o2.add || {}).forEach(function (k) { st.o2[k] = st.o2[k] + ap.o2.add[k]; });
    Object.keys(ap.o2.set || {}).forEach(function (k) { st.o2[k] = ap.o2.set[k]; });
  }
  return st;
}

function applyStep(content, st, step) {
  const ap = step.apply || {};
  if (ap.preset) applyPreset(content, st, ap.preset);
  Object.assign(st.params, ap.set || {});
  (ap.interventions || []).forEach(function (iv) { setIntervention(content, st, iv.id, iv.level, iv.on !== false); });
  (ap.bolus || []).forEach(function (id) { applyBolus(content, st, id); });
  Object.assign(st.o2, ap.o2 || {});
  return st;
}

function startState(content, sc) {
  const st = newState();
  if (sc.start && sc.start.preset) applyPreset(content, st, sc.start.preset);
  Object.assign(st.params, (sc.start && sc.start.set) || {});
  Object.assign(st.o2, (sc.start && sc.start.o2) || {});
  return st;
}

function runState(st, opts) {
  opts = opts || {};
  const sim = new HemoSim(st.params);
  Object.keys(st.mods).forEach(function (n) { sim.setMod(n, st.mods[n]); });
  sim.settle(opts.maxBeats || 110, 0.001, 0.0008);
  sim.advance(opts.extra === undefined ? 8 : opts.extra, 0.001);
  const b = sim.lastBeat, c = sim.cycle;
  const o2 = HemoO2.compute(c.flow, Object.assign({}, st.o2, { dptiSpti: b.dptiSpti }));
  return { sim: sim, beat: b, cycle: c, o2: o2, eq: HemoEq.point(sim) };
}

// 比べるための値（store.beat の名前を基本に、周期平均の値も同じ名前で読めるようにする）
function metrics(r) {
  const m = {};
  Object.keys(r.beat).forEach(function (k) { if (typeof r.beat[k] === 'number') m[k] = r.beat[k]; });
  m.co = r.cycle.co; m.flow = r.cycle.flow; m.hr = r.cycle.hr;
  m.ppv = r.cycle.ppv; m.svv = r.cycle.svv;
  m.do2 = r.o2.do2; m.svo2 = r.o2.svo2; m.er = r.o2.er;
  return m;
}

function finite(m) {
  return Object.keys(m).every(function (k) { return Number.isFinite(m[k]); });
}

// ── 試験の枠組み ──
let pass = 0; const fails = [];
function ok(cond, name, detail) {
  if (cond) { pass++; } else { fails.push(name + (detail ? ' … ' + detail : '')); }
}
function dirOk(now, base, dir, tol) {
  const d = now - base;
  const t = tol === undefined ? Math.max(0.02 * Math.abs(base), 0.05) : tol;
  if (dir === 'up') return d > t;
  if (dir === 'down') return d < -t;
  return Math.abs(d) <= Math.max(t, 0.1 * Math.abs(base));
}

function healthy(r, name) {
  const m = metrics(r);
  ok(finite(m), name + '：非数が出ない');
  ok(!r.sim.fault, name + '：fault が立たない', String(r.sim.fault));
  const rel = Math.abs(r.sim.totalVolume() - r.sim.sbvApplied) / Math.max(1, r.sim.sbvApplied);
  ok(rel < 1e-6, name + '：血液量が保たれる', 'relative=' + rel.toExponential(2));
  const lim = /つまみの端/.test(name) ? [20, 400] : [5, 300];
  ok(m.map > lim[0] && m.map < lim[1], name + '：平均動脈圧が範囲の内側', String(m.map));
  return m;
}

// ── 0. 形と出典 ──
function testShape() {
  const refIds = {};
  (C.references || []).forEach(function (r) { refIds[r.id] = true; });
  ok((C.references || []).length > 0, '出典の一覧がある');

  function checkSources(list, where) {
    (list || []).forEach(function (id) { ok(!!refIds[id], where + '：出典の id が一覧にある', id); });
  }
  (C.presets || []).forEach(function (p) {
    ok(!!p.id && !!p.name && !!p.summary, '病態の形：' + p.id);
    ok(Array.isArray(p.levels) && p.levels.length >= 1, '病態に段階がある：' + p.id);
    p.levels.forEach(function (lv, i) { ok(!!lv.label && !!lv.note, '段階の形：' + p.id + '/' + i); });
    ok(p.defaultLevel === undefined || p.levels[p.defaultLevel], '既定の段階がある：' + p.id);
    checkSources(p.sources, '病態 ' + p.id);
  });
  (C.interventions || []).forEach(function (it) {
    ok(!!it.id && !!it.name && !!it.summary, '介入の形：' + it.id);
    ok(it.kind === 'toggle' || it.kind === 'bolus', '介入の種類：' + it.id, it.kind);
    if (it.kind === 'toggle') ok(Array.isArray(it.levels) && it.levels.length >= 1, '介入に段階がある：' + it.id);
    else ok(!!it.apply, '1 回ぶんの介入に apply がある：' + it.id);
    checkSources(it.sources, '介入 ' + it.id);
  });
  (C.scenarios || []).forEach(function (sc) {
    ok(!!sc.id && !!sc.title && !!sc.intro, '症例の形：' + sc.id);
    ok(sc.steps.length >= 4 && sc.steps.length <= 7, '症例の段は 4〜7：' + sc.id, String(sc.steps.length));
    sc.steps.forEach(function (st, i) {
      ok(!!st.title && !!st.say && !!st.ask && !!st.wrap, '段の形：' + sc.id + '/' + i);
      ok(Array.isArray(st.watch) && st.watch.length > 0, '段に見る数値がある：' + sc.id + '/' + i);
      ok(Array.isArray(st.look) && st.look.length > 0, '段に見る図がある：' + sc.id + '/' + i);
      (st.look || []).forEach(function (lk) {
        ok(!!(C.readings || {})[lk.view], '図の読み方がある：' + sc.id + '/' + i, lk.view);
      });
    });
    ok((sc.takeaways || []).length >= 2, '持ち帰りが 2 つ以上：' + sc.id);
    checkSources(sc.sources, '症例 ' + sc.id);
  });
  (C.presets || []).forEach(function (p) {
    (p.look || []).forEach(function (lk) { ok(!!(C.readings || {})[lk.view], '病態の図の読み方がある：' + p.id, lk.view); });
  });
  // 用語集：略語にフルスペルがある
  (C.glossary || []).forEach(function (g) {
    if (g.abbr) ok(!!g.en, '略語にフルスペルがある：' + g.term);
  });
}

// ── 1. つまみ ──
function testKnobs() {
  const items = [];
  (C.knobs || []).forEach(function (g) {
    ok(!!g.name && Array.isArray(g.items), 'つまみのまとまりの形', g.name);
    g.items.forEach(function (it) { items.push(it); });
  });
  const keys = items.map(function (i) { return i.key; });
  Object.keys(HemoSim.DEFAULTS).forEach(function (k) {
    ok(keys.indexOf(k) >= 0, 'つまみが計算のキーを覆っている', k);
  });
  items.forEach(function (it) {
    ok(it.key in HemoSim.DEFAULTS, 'つまみのキーが計算にある', it.key);
    ok(!!it.lab, 'つまみに名前がある', it.key);
    if (it.type === 'segment') {
      ok(Array.isArray(it.options) && it.options.length >= 2, '選ぶつまみに選択肢がある', it.key);
    } else if (it.type !== 'check') {
      ok(typeof it.min === 'number' && typeof it.max === 'number' && it.min < it.max, 'つまみに範囲がある', it.key);
      ok(typeof it.step === 'number' && it.step > 0, 'つまみに刻みがある', it.key);
      ok(!!it.unit || it.unit === '', 'つまみに単位がある', it.key);
      const d = HemoSim.DEFAULTS[it.key];
      if (typeof d === 'number' && it.key !== 'seed') {
        const k = it.k || 1;        // min・max は表示の単位なので、既定値も換算してから比べる
        const dd = d * k;
        ok(dd >= it.min - 1e-9 && dd <= it.max + 1e-9, 'つまみの範囲が既定値を含む',
          it.key + ' 既定=' + d + (it.k ? '（表示 ' + dd + '）' : '') + ' 範囲=' + it.min + '〜' + it.max);
      }
    }
    ok(!!it.desc, 'つまみに説明がある', it.key);
    if (it.help) ok((C.glossary || []).some(function (g) { return g.term === it.help; }), 'つまみの用語が用語集にある', it.help);
  });
  (C.oxygenKnobs || []).forEach(function (it) {
    ok(['hb', 'sao2', 'vo2'].indexOf(it.key) >= 0, '酸素のつまみのキー', it.key);
    ok(it.min < it.max && it.step > 0, '酸素のつまみの範囲', it.key);
  });
  ok((C.oxygenKnobs || []).length === 3, '酸素のつまみは 3 つ');

  // 範囲の端でも破綻しないこと（1 つずつ端に振る）
  items.forEach(function (it) {
    if (it.type === 'segment' || it.type === 'check' || it.key === 'seed') return;
    [it.min, it.max].forEach(function (disp) {
      const v = disp / (it.k || 1);   // 表示の単位 → 計算の内部の単位
      const st = newState();
      st.params[it.key] = v;
      if (it.key === 'vu') st.params.tbv = Math.max(HemoSim.DEFAULTS.tbv, v + 450);
      if (it.key === 'tbv' && v < HemoSim.DEFAULTS.vu + 450) st.params.vu = v - 450;
      const r = runState(st, { maxBeats: 40, extra: 4 });
      healthy(r, 'つまみの端 ' + it.key + '=' + disp + (it.unit || ''));
    });
  });
}

// ── 2. 病態 ──
function testPresets() {
  const baseByGain = {};
  function base(gain) {
    if (!baseByGain[gain]) {
      const st = newState(); st.params.reflex = gain;
      baseByGain[gain] = metrics(runState(st));
    }
    return baseByGain[gain];
  }
  (C.presets || []).forEach(function (p) {
    p.levels.forEach(function (lv, i) {
      const st = newState();
      applyPreset(C, st, { id: p.id, level: i });
      const r = runState(st);
      const m = healthy(r, '病態 ' + p.id + '/' + lv.label);
      // 既定の段階は expect の向きに動く
      if ((p.defaultLevel || 0) === i && (p.expect || []).length) {
        const gain = st.params.reflex === undefined ? 0 : st.params.reflex;
        const b = base(gain);
        p.expect.forEach(function (e) {
          ok(dirOk(m[e.key], b[e.key], e.dir),
            '病態 ' + p.id + '：' + e.key + ' が ' + e.dir,
            '基準 ' + b[e.key].toFixed(2) + ' → ' + m[e.key].toFixed(2));
        });
      }
    });
  });
}

// ── 3. 介入 ──
function testInterventions() {
  // 薬の検査は「陽圧換気・反射の利得 0.35（全身麻酔中の目安）」の状態を基準にする
  const st0 = newState(); st0.params.vent = 'ppv'; st0.params.peepCm = 5; st0.params.reflex = 0.35;
  const base = metrics(runState(st0));
  (C.interventions || []).forEach(function (it) {
    if (it.kind === 'toggle') {
      it.levels.forEach(function (lv, i) {
        const st = newState(); st.params.vent = 'ppv'; st.params.peepCm = 5; st.params.reflex = 0.35;
        setIntervention(C, st, it.id, i, true);
        const r = runState(st);
        healthy(r, '介入 ' + it.id + '/' + lv.label);
      });
    } else {
      const st = newState(); st.params.vent = 'ppv'; st.params.peepCm = 5; st.params.reflex = 0.35;
      applyBolus(C, st, it.id); applyBolus(C, st, it.id);
      const r = runState(st);
      healthy(r, '介入 ' + it.id + '（2 回）');
    }
    ok(!!it.caution, '介入に注意書きがある', it.id);
  });

  // 文献で確認できたふるまい
  function run(params, mods) {
    const st = newState();
    Object.assign(st.params, params);
    (mods || []).forEach(function (mm) { setIntervention(C, st, mm[0], mm[1], true); });
    return metrics(runState(st));
  }
  const ppv = { vent: 'ppv', peepCm: 5, reflex: 0.35 };
  // フェニレフリン：前負荷に依存しない状態では心拍出量が下がる
  const phNo = run(Object.assign({}, ppv), [['phenylephrine', 1]]);
  ok(phNo.map > base.map, 'フェニレフリン：血圧が上がる', base.map.toFixed(1) + ' → ' + phNo.map.toFixed(1));
  ok(phNo.co < base.co, 'フェニレフリン：前負荷に依存しない状態では心拍出量が下がる',
    base.co.toFixed(2) + ' → ' + phNo.co.toFixed(2));
  // フェニレフリン：前負荷に依存する状態では下がらない（下がり方が小さい）
  const bleed = run(Object.assign({ tbv: 4250 }, ppv));
  const phYes = run(Object.assign({ tbv: 4250 }, ppv), [['phenylephrine', 1]]);
  const dNo = (phNo.co - base.co) / base.co, dYes = (phYes.co - bleed.co) / bleed.co;
  ok(dYes > dNo, 'フェニレフリン：前負荷に依存する状態のほうが心拍出量の下がり方が小さい',
    '依存なし ' + (dNo * 100).toFixed(1) + '% / 依存あり ' + (dYes * 100).toFixed(1) + '%');
  // ノルアドレナリン：充満圧が上がる
  const neSt = newState(); Object.assign(neSt.params, ppv); setIntervention(C, neSt, 'norepinephrine', 1, true);
  const neR = runState(neSt);
  const baseR = runState(st0);
  ok(neR.sim.meanFillingPressureSys() > baseR.sim.meanFillingPressureSys(),
    'ノルアドレナリン：体循環の平均充満圧が上がる',
    baseR.sim.meanFillingPressureSys().toFixed(2) + ' → ' + neR.sim.meanFillingPressureSys().toFixed(2));
  const ne = metrics(neR);
  ok(ne.map > base.map, 'ノルアドレナリン：血圧が上がる');
  // ノルアドレナリン：前負荷に依存する状態では心拍出量が増える
  const neYes = run(Object.assign({ tbv: 4250 }, ppv), [['norepinephrine', 1]]);
  ok(neYes.co > bleed.co, 'ノルアドレナリン：前負荷に依存する状態では心拍出量が増える',
    bleed.co.toFixed(2) + ' → ' + neYes.co.toFixed(2));
  // ニトログリセリン：充満圧と左房圧が下がる
  const ngSt = newState(); Object.assign(ngSt.params, ppv); setIntervention(C, ngSt, 'nitroglycerin', 1, true);
  const ngR = runState(ngSt);
  ok(ngR.sim.meanFillingPressureSys() < baseR.sim.meanFillingPressureSys(), 'ニトログリセリン：平均充満圧が下がる');
  ok(metrics(ngR).pla < base.pla, 'ニトログリセリン：左房圧が下がる');
  // ドブタミン：心拍出量が増える／ニカルジピン：血圧と体血管抵抗が下がる
  const dob = run(Object.assign({}, ppv), [['dobutamine', 1]]);
  ok(dob.co > base.co, 'ドブタミン：心拍出量が増える');
  const nic = run(Object.assign({}, ppv), [['nicardipine', 1]]);
  ok(nic.map < base.map && nic.svr < base.svr, 'ニカルジピン：血圧と体血管抵抗が下がる');
  // ミルリノンはドブタミンより血圧の上がり方が小さい（文献の向き）
  const mil = run(Object.assign({}, ppv), [['milrinone', 1]]);
  ok((mil.map - base.map) < (dob.map - base.map), 'ミルリノン：血圧の上がり方がドブタミンより小さい',
    'ミルリノン ' + (mil.map - base.map).toFixed(1) + ' / ドブタミン ' + (dob.map - base.map).toFixed(1));
  ok(mil.pla < dob.pla, 'ミルリノン：左房圧がドブタミンより低い');
  // 吸入一酸化窒素：肺血管抵抗が下がる
  const noo = run({ vent: 'ppv', peepCm: 5, rap: 0.3 }, [['inhaled-no', 1]]);
  const phBase = run({ vent: 'ppv', peepCm: 5, rap: 0.3 });
  ok(noo.pvr < phBase.pvr, '吸入一酸化窒素：肺血管抵抗が下がる');
  // 下肢挙上・輸液：前負荷が増える
  const lr = run(Object.assign({ tbv: 4250 }, ppv), [['legraise', 1]]);
  ok(lr.co > bleed.co, '下肢挙上：心拍出量が増える');
  const fl = newState(); Object.assign(fl.params, { tbv: 4250 }, ppv); applyBolus(C, fl, 'fluid500');
  ok(metrics(runState(fl)).co > bleed.co, '輸液 500 mL：心拍出量が増える');
  // 輸血：酸素運搬量が増える
  const tf = newState(); Object.assign(tf.params, ppv); tf.o2.hb = 8;
  const anemia = metrics(runState(tf));
  const tf2 = newState(); Object.assign(tf2.params, ppv); tf2.o2.hb = 8;
  applyBolus(C, tf2, 'transfuse'); applyBolus(C, tf2, 'transfuse');
  ok(metrics(runState(tf2)).do2 > anemia.do2, '輸血：酸素運搬量が増える');
  // 心嚢液を抜く：心拍出量が増える
  const tp = newState(); Object.assign(tp.params, { effusion: 300, vent: 'spont' });
  const tpBase = metrics(runState(tp));
  const tp2 = newState(); Object.assign(tp2.params, { effusion: 300, vent: 'spont' });
  applyBolus(C, tp2, 'pericardiocentesis');
  ok(metrics(runState(tp2)).co > tpBase.co, '心嚢液を抜く：心拍出量が増える');
  // 洞調律に戻す：心拍出量が増える
  const af = newState(); Object.assign(af.params, { rhythm: 'af', hr: 110, vent: 'spont' });
  const afBase = metrics(runState(af, { maxBeats: 140, extra: 20 }));
  const af2 = newState(); Object.assign(af2.params, { rhythm: 'af', hr: 110, vent: 'spont' });
  applyBolus(C, af2, 'cardioversion');
  ok(metrics(runState(af2, { maxBeats: 140, extra: 20 })).co > afBase.co, '洞調律に戻す：心拍出量が増える');
  // フェニレフリン：心拍出量の低下の内訳（心拍数の寄与と 1 回拍出量の寄与を分けて見る）
  //   このモデルでは静脈を締める作用が後負荷の増加に勝つので、1 回拍出量はむしろ増える。
  //   心拍出量が下がるのは反射による徐脈のため（反射を切ると下がらない）。
  ok(phNo.svTotal > base.svTotal, 'フェニレフリン：このモデルでは 1 回拍出量は下がらない',
    base.svTotal.toFixed(1) + ' → ' + phNo.svTotal.toFixed(1));
  ok(phNo.hr < base.hr, 'フェニレフリン：心拍出量の低下は反射による徐脈による',
    base.hr.toFixed(1) + ' → ' + phNo.hr.toFixed(1));
  const noRef = { vent: 'ppv', peepCm: 5, reflex: 0 };
  const phFree = run(Object.assign({}, noRef), [['phenylephrine', 1]]);
  const baseFree = run(Object.assign({}, noRef));
  ok(phFree.co >= baseFree.co * 0.98, 'フェニレフリン：反射を切ると心拍出量は下がらない',
    baseFree.co.toFixed(2) + ' → ' + phFree.co.toFixed(2));

  // 心嚢液を抜く：心嚢液が無い状態で 2 回押しても 0 のままで、循環の数値が動かない
  const pc0 = newState(); Object.assign(pc0.params, ppv);
  const pc0m = metrics(runState(pc0));
  const pc2 = newState(); Object.assign(pc2.params, ppv);
  applyBolus(C, pc2, 'pericardiocentesis'); applyBolus(C, pc2, 'pericardiocentesis');
  const pcEff = pc2.params.effusion === undefined ? HemoSim.DEFAULTS.effusion : pc2.params.effusion;
  ok(pcEff >= 0, '心嚢液を抜く：心嚢液は 0 より下がらない', String(pcEff));
  const pc2m = metrics(runState(pc2));
  ok(Math.abs(pc2m.co - pc0m.co) < 0.01, '心嚢液を抜く：心嚢液が無いときは循環の数値が変わらない',
    pc0m.co.toFixed(2) + ' → ' + pc2m.co.toFixed(2));

  // PEEP を上げる：心拍出量が下がる
  const pu = newState(); Object.assign(pu.params, ppv); applyBolus(C, pu, 'peep-up'); applyBolus(C, pu, 'peep-up');
  ok(metrics(runState(pu)).co < base.co, 'PEEP を上げる：心拍出量が下がる');
}

// ── 4. 症例 ──
function testScenarios() {
  (C.scenarios || []).forEach(function (sc) {
    const st = startState(C, sc);
    let prev = null;
    sc.steps.forEach(function (step, i) {
      applyStep(C, st, step);
      const r = runState(st);
      const m = healthy(r, '症例 ' + sc.id + '/' + (i + 1));
      (step.watch || []).forEach(function (k) {
        ok(Number.isFinite(m[k]), '症例 ' + sc.id + '/' + (i + 1) + '：見る数値が読める', k);
      });
      (step.moves || []).forEach(function (mv) {
        if (!prev) return;
        ok(dirOk(m[mv.key], prev[mv.key], mv.dir, mv.tol),
          '症例 ' + sc.id + '/' + (i + 1) + '：' + mv.key + ' が ' + mv.dir,
          prev[mv.key].toFixed(2) + ' → ' + m[mv.key].toFixed(2));
        ok((step.watch || []).indexOf(mv.key) >= 0,
          '症例 ' + sc.id + '/' + (i + 1) + '：向きを書いた数値は watch にもある', mv.key);
      });
      prev = m;
    });
  });
}

function main() {
  const t0 = Date.now();
  testShape();
  testKnobs();
  testPresets();
  testInterventions();
  testScenarios();
  const sec = ((Date.now() - t0) / 1000).toFixed(1);
  if (fails.length) {
    console.log('失敗 ' + fails.length + ' 件：');
    fails.forEach(function (f) { console.log('  × ' + f); });
  }
  console.log('内容のテスト：' + pass + ' 件合格、' + fails.length + ' 件失敗（' + sec + ' 秒）');
  process.exit(fails.length ? 1 : 0);
}

module.exports = { C, newState, applyPreset, applyStep, applyBolus, setIntervention, startState, runState, metrics };

if (require.main === module) main();
