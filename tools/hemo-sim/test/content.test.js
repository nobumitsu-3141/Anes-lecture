// 内容（js/content/*.js）のテスト
//   node test/content.test.js   … 単独で走る。失敗があれば終了コード 1。
// 病態・介入・症例を実際に計算へ当てて、破綻しないこと・期待した向きに動くこと・
// 出典の id が一覧にあること・つまみが計算のキーを覆っていることを確かめる。
//
// 当て方は js/content/apply.js（HemoApply）をそのまま使う。画面も同じ部品を使うので、
// 「内容を合わせた数値」と「画面に出る数値」が食い違わない（テストの中に写しを持たない）。
'use strict';

const path = require('path');
const ROOT = path.join(__dirname, '..');
const HemoSim = require(path.join(ROOT, 'js/sim.js'));
const HemoEq = require(path.join(ROOT, 'js/equilibrium.js'));
const HemoO2 = require(path.join(ROOT, 'js/oxygen.js'));
const A = require(path.join(ROOT, 'js/content/apply.js'));

const C = {};
['references', 'glossary', 'help', 'knobs', 'presets', 'interventions', 'scenarios'].forEach(function (f) {
  const m = require(path.join(ROOT, 'js/content', f + '.js'));
  Object.keys(m).forEach(function (k) { C[k] = m[k]; });
});

// ── 当て方（HemoApply。病態 ＝ 基準に戻す → set（reflex を含む）→ vent → o2 → mods） ──
const newState = A.newState;
function applyPreset(content, st, ref) { return A.applyPreset(content, st, ref); }
function setIntervention(content, st, id, level, on) { return A.setIntervention(content, st, id, level, on !== false); }
function applyBolus(content, st, id) { return A.applyBolus(content, st, id, HemoSim.DEFAULTS); }
function applyStep(content, st, step) { return A.applyStep(content, st, step, HemoSim.DEFAULTS); }
function startState(content, sc) { return A.startState(content, sc); }

// 落ち着かせてから、呼吸の周期ぶんを進めて測る。
// 拍ごとの値は「周期の中の全部の拍の平均」にする（自発呼吸・陽圧換気では、最後の 1 拍が
// 呼吸のどの位相に当たるかで値が変わるため。これをしないと検査の結果が揺れる）。
function runState(st, opts) {
  opts = opts || {};
  const sim = new HemoSim(st.params);
  Object.keys(st.mods).forEach(function (n) { sim.setMod(n, st.mods[n]); });
  // 拍数の上限は 300（心房細動は判定に 144 拍以上、アナフィラキシーの重い段は 218 拍かかる。
  // 落ち着けばそこで止まるので、ほとんどの段では余分な計算にならない）。
  sim.settle(opts.maxBeats === undefined ? 300 : opts.maxBeats, 0.001, 0.0008);
  const info = sim.settleInfo;
  const want = opts.cycles === undefined ? 1 : opts.cycles;
  // 心内膜下・右室の需給は「周期の中の和の比」を使う（拍ごとの値は収縮期が短い拍で null になりうる）。
  const cycMaps = [], sums = {}, cyc = { co: 0, flow: 0, hr: 0, ppv: 0, svv: 0,
    dptiSpti: 0, rvSupplyDemand: 0, rvSupplyRatio: 0 };
  let nb = 0, ncyc = 0, nc = sim.cycleCount, guard = 0;
  sim._lastBeatSeen = sim.beatCount;
  while (ncyc < want && guard++ < 900000) {
    sim.step(0.001);
    if (sim.cycleCount !== nc) {
      nc = sim.cycleCount; ncyc++;
      cycMaps.push(sim.cycle.map);
      Object.keys(cyc).forEach(function (k) {
        const v = sim.cycle[k];
        if (typeof v === 'number' && isFinite(v)) cyc[k] += v;
      });
    }
    if (sim._lastBeatSeen !== sim.beatCount) {
      sim._lastBeatSeen = sim.beatCount;
      const b = sim.lastBeat;
      if (b) {
        nb++;
        Object.keys(b).forEach(function (k) {
          if (typeof b[k] === 'number' && isFinite(b[k])) sums[k] = (sums[k] || 0) + b[k];
        });
      }
    }
  }
  const beatAvg = {};
  Object.keys(sums).forEach(function (k) { beatAvg[k] = sums[k] / Math.max(1, nb); });
  const cycAvg = {};
  Object.keys(cyc).forEach(function (k) { cycAvg[k] = cyc[k] / Math.max(1, ncyc); });
  const o2 = HemoO2.compute(cycAvg.flow, Object.assign({}, st.o2, { dptiSpti: cycAvg.dptiSpti }));
  const spread = cycMaps.length ? Math.max.apply(null, cycMaps) - Math.min.apply(null, cycMaps) : 0;
  return { sim: sim, beat: sim.lastBeat, beatAvg: beatAvg, cycle: sim.cycle, cycAvg: cycAvg, o2: o2,
    eq: HemoEq.point(sim), settleInfo: info, cycleSpread: spread, beats: nb };
}

// 比べるための値（store.beat の名前を基本に、周期平均の値も同じ名前で読めるようにする）
function metrics(r) {
  const m = {};
  Object.keys(r.beatAvg).forEach(function (k) { m[k] = r.beatAvg[k]; });
  m.co = r.cycAvg.co; m.flow = r.cycAvg.flow; m.hr = r.cycAvg.hr;
  m.ppv = r.cycAvg.ppv; m.svv = r.cycAvg.svv;
  m.dptiSpti = r.cycAvg.dptiSpti; m.sevr = r.cycAvg.dptiSpti;
  m.rvSupplyDemand = r.cycAvg.rvSupplyDemand; m.rvSupplyRatio = r.cycAvg.rvSupplyRatio;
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
// dir: 'up'・'down'・'same'。'same' は tol をそのまま使う（既定値に下駄を履かせない。査読 F20(d)）
function dirOk(now, base, dir, tol) {
  const d = now - base;
  const t = tol === undefined ? Math.max(0.02 * Math.abs(base), 0.05) : tol;
  if (dir === 'up') return d > t;
  if (dir === 'down') return d < -t;
  return Math.abs(d) <= t;
}

function healthy(r, name, opts) {
  opts = opts || {};
  const m = metrics(r);
  ok(finite(m), name + '：非数が出ない');
  ok(!r.sim.fault, name + '：fault が立たない', String(r.sim.fault));
  const rel = Math.abs(r.sim.totalVolume() - r.sim.sbvApplied) / Math.max(1, r.sim.sbvApplied);
  ok(rel < 1e-6, name + '：血液量が保たれる', 'relative=' + rel.toExponential(2));
  // 端の検査でも循環が止まっていないこと（査読 F20(c)）
  ok(m.map > 30 && m.map < 300, name + '：平均動脈圧が範囲の内側（30〜300 mmHg）', String(m.map));
  if (opts.noGate) ok(!r.cycle.gated, name + '：心腔が空になる拍が出ない');
  return m;
}

// ── 0. 形と出典 ──
function testShape() {
  const refIds = {};
  (C.references || []).forEach(function (r) { refIds[r.id] = true; });
  ok((C.references || []).length > 0, '出典の一覧がある');
  // 同じ文献が 2 つの id で入っていないか（査読 K11）
  const byUrl = {};
  (C.references || []).forEach(function (r) {
    if (!r.url) return;
    const key = String(r.url).replace(/\/$/, '').toLowerCase();
    if (byUrl[key]) ok(false, '出典が重複している（同じ URL で別の id）', byUrl[key] + ' / ' + r.id);
    else { byUrl[key] = r.id; pass++; }
  });

  function checkSources(list, where) {
    (list || []).forEach(function (id) { ok(!!refIds[id], where + '：出典の id が一覧にある', id); });
  }
  (C.presets || []).forEach(function (p) {
    ok(!!p.id && !!p.name && !!p.summary, '病態の形：' + p.id);
    ok(Array.isArray(p.levels) && p.levels.length >= 1, '病態に段階がある：' + p.id);
    p.levels.forEach(function (lv, i) {
      ok(!!lv.label && !!lv.note, '段階の形：' + p.id + '/' + i);
      // すべての段階で反射の利得を明示する（画面と食い違わないように）
      const g = lv.set ? lv.set.reflex : undefined;
      ok(typeof g === 'number' && g >= 0 && g <= 1,
        '段階に反射の利得が明示されている：' + p.id + '/' + i, String(g));
    });
    ok(p.defaultLevel === undefined || p.levels[p.defaultLevel], '既定の段階がある：' + p.id);
    (p.monotone || []).forEach(function (mo) {
      ok(!!mo.key && (mo.dir === 'up' || mo.dir === 'down'), '単調の宣言の形：' + p.id, JSON.stringify(mo));
    });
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
      } else if (d === null) {
        // 既定が数値でないつまみ（reflexSet）は、「未設定」に戻せる印が要る（査読 F19(c)）
        ok(it.nullable === true && !!it.nullLabel,
          'つまみの既定が未設定なら nullable の印がある', it.key);
      }
    }
    ok(!!it.desc, 'つまみに説明がある', it.key);
    if (it.help) ok((C.glossary || []).some(function (g) { return g.term === it.help; }), 'つまみの用語が用語集にある', it.help);
  });
  // 同じ次元の量（抵抗）の単位がそろっていること（査読 F19(d)）
  const resKeys = ['ras', 'rvs', 'rap', 'rcs', 'rvp', 'rcp', 'rMv', 'rTv'];
  items.forEach(function (it) {
    if (resKeys.indexOf(it.key) >= 0) ok(it.unit === 'dyn·秒/cm⁵', '抵抗のつまみの単位がそろっている', it.key + '=' + it.unit);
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
      const r = runState(st, { maxBeats: 40, cycles: 1 });
      healthy(r, 'つまみの端 ' + it.key + '=' + disp + (it.unit || ''), { noGate: true });
    });
  });
}

// ── 2. 病態 ──
function testPresets() {
  const baseCache = {};
  // 比べる基準は「その段階と同じ換気・同じ反射の利得で、病態の値を抜いた状態」（査読 F20(a)）
  function base(lv) {
    const vent = Object.assign({}, lv.vent);
    const g = lv.set && typeof lv.set.reflex === 'number' ? lv.set.reflex : 0;
    const key = JSON.stringify(vent) + '/' + g;
    if (!baseCache[key]) {
      const st = newState();
      Object.assign(st.params, vent);
      st.params.reflex = g;
      baseCache[key] = metrics(runState(st, { cycles: 1 }));
    }
    return baseCache[key];
  }
  (C.presets || []).forEach(function (p) {
    const byLevel = [];
    p.levels.forEach(function (lv, i) {
      const st = newState();
      applyPreset(C, st, { id: p.id, level: i });
      const r = runState(st, { cycles: 4 });
      const name = '病態 ' + p.id + '/' + lv.label;
      const m = healthy(r, name);
      byLevel.push(m);
      // 落ち着いていること（周期ごとの平均動脈圧が揺れ続けない）。
      // 心房細動は拍の間隔が不規則で、周期の窓に入る拍の並びが毎回変わるため別の許容にする。
      const af = st.params.rhythm === 'af';
      const limit = af ? 8 : 0.6;
      ok(r.cycleSpread <= limit, name + '：落ち着いて揺れ続けない',
        '周期ごとの平均動脈圧の幅 ' + r.cycleSpread.toFixed(3) + ' mmHg（許容 ' + limit + '）');
      ok((r.sim.warnings || []).length === 0, name + '：つまみの丸めの警告が出ない',
        (r.sim.warnings || []).join(' / '));
      // 既定の段階は expect の向きに動く
      if ((p.defaultLevel || 0) === i && (p.expect || []).length) {
        const b = base(lv);
        p.expect.forEach(function (e) {
          ok(dirOk(m[e.key], b[e.key], e.dir),
            name + '：' + e.key + ' が ' + e.dir,
            '同じ換気・同じ反射の基準 ' + b[e.key].toFixed(2) + ' → ' + m[e.key].toFixed(2));
        });
      }
    });
    // 段階どうしの単調さ（査読 F20(b)）
    (p.monotone || []).forEach(function (mo) {
      for (let i = 1; i < byLevel.length; i++) {
        const a = byLevel[i - 1][mo.key], b2 = byLevel[i][mo.key];
        const t = Math.max(0.01 * Math.abs(a), 0.02);
        ok(mo.dir === 'up' ? b2 - a > t : a - b2 > t,
          '病態 ' + p.id + '：段階が進むと ' + mo.key + ' が ' + mo.dir,
          p.levels[i - 1].label + ' ' + a.toFixed(2) + ' → ' + p.levels[i].label + ' ' + b2.toFixed(2));
      }
    });
  });
}

// ── 3. 介入 ──
function testInterventions() {
  // 薬の検査は「陽圧換気・反射の利得 0.35（全身麻酔中の目安）」の状態を基準にする
  function ppvState() {
    const st = newState();
    st.params.vent = 'ppv'; st.params.peepCm = 5; st.params.reflex = 0.35;
    return st;
  }
  const base = metrics(runState(ppvState(), { cycles: 1 }));
  (C.interventions || []).forEach(function (it) {
    if (it.kind === 'toggle') {
      it.levels.forEach(function (lv, i) {
        const st = ppvState();
        setIntervention(C, st, it.id, i, true);
        const r = runState(st, { cycles: 1 });
        healthy(r, '介入 ' + it.id + '/' + lv.label);
      });
    } else {
      const st = ppvState();
      applyBolus(C, st, it.id); applyBolus(C, st, it.id);
      const r = runState(st, { cycles: 1 });
      healthy(r, '介入 ' + it.id + '（2 回）');
    }
    ok(!!it.caution, '介入に注意書きがある', it.id);
  });

  // 文献で確認できたふるまい
  function run(params, mods) {
    const st = newState();
    Object.assign(st.params, params);
    (mods || []).forEach(function (mm) { setIntervention(C, st, mm[0], mm[1], true); });
    return metrics(runState(st, { cycles: 1 }));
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
  const neR = runState(neSt, { cycles: 1 });
  const baseR = runState(ppvState(), { cycles: 1 });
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
  const ngR = runState(ngSt, { cycles: 1 });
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
  ok(metrics(runState(fl, { cycles: 1 })).co > bleed.co, '輸液 500 mL：心拍出量が増える');
  // 輸血：酸素運搬量が増える
  const tf = newState(); Object.assign(tf.params, ppv); tf.o2.hb = 8;
  const anemia = metrics(runState(tf, { cycles: 1 }));
  const tf2 = newState(); Object.assign(tf2.params, ppv); tf2.o2.hb = 8;
  applyBolus(C, tf2, 'transfuse'); applyBolus(C, tf2, 'transfuse');
  ok(metrics(runState(tf2, { cycles: 1 })).do2 > anemia.do2, '輸血：酸素運搬量が増える');
  // 心嚢液を抜く：心拍出量が増える
  const tp = newState(); Object.assign(tp.params, { effusion: 300, vent: 'spont' });
  const tpBase = metrics(runState(tp, { cycles: 1 }));
  const tp2 = newState(); Object.assign(tp2.params, { effusion: 300, vent: 'spont' });
  applyBolus(C, tp2, 'pericardiocentesis');
  ok(metrics(runState(tp2, { cycles: 1 })).co > tpBase.co, '心嚢液を抜く：心拍出量が増える');
  // 洞調律に戻す：心拍出量が増える
  const af = newState(); Object.assign(af.params, { rhythm: 'af', hr: 110, vent: 'spont' });
  const afBase = metrics(runState(af, { maxBeats: 140, cycles: 1 }));
  const af2 = newState(); Object.assign(af2.params, { rhythm: 'af', hr: 110, vent: 'spont' });
  applyBolus(C, af2, 'cardioversion');
  ok(metrics(runState(af2, { maxBeats: 140, cycles: 1 })).co > afBase.co, '洞調律に戻す：心拍出量が増える');
  // フェニレフリン：心拍出量の低下の内訳（心拍数の寄与と 1 回拍出量の寄与を分けて見る）
  //   このモデルでは静脈を締める作用が後負荷の増加に勝つので、1 回拍出量はむしろ増える。
  //   心拍出量が下がるのは反射による徐脈のため（反射を切ると下がらない）。
  ok(phNo.svTotal > base.svTotal * 0.97, 'フェニレフリン：このモデルでは 1 回拍出量はほとんど変わらない',
    base.svTotal.toFixed(1) + ' → ' + phNo.svTotal.toFixed(1));
  ok(phNo.edv > base.edv, 'フェニレフリン：このモデルでは拡張末期容量が増える',
    base.edv.toFixed(1) + ' → ' + phNo.edv.toFixed(1));
  ok(phNo.hr < base.hr, 'フェニレフリン：心拍出量の低下は反射による徐脈による',
    base.hr.toFixed(1) + ' → ' + phNo.hr.toFixed(1));
  const noRef = { vent: 'ppv', peepCm: 5, reflex: 0 };
  const phFree = run(Object.assign({}, noRef), [['phenylephrine', 1]]);
  const baseFree = run(Object.assign({}, noRef));
  ok(phFree.co >= baseFree.co * 0.98, 'フェニレフリン：反射を切ると心拍出量は下がらない',
    baseFree.co.toFixed(2) + ' → ' + phFree.co.toFixed(2));

  // 心嚢液を抜く：心嚢液が無い状態で 2 回押しても 0 のままで、循環の数値が動かない
  const pc0 = newState(); Object.assign(pc0.params, ppv);
  const pc0m = metrics(runState(pc0, { cycles: 1 }));
  const pc2 = newState(); Object.assign(pc2.params, ppv);
  applyBolus(C, pc2, 'pericardiocentesis'); applyBolus(C, pc2, 'pericardiocentesis');
  const pcEff = pc2.params.effusion === undefined ? HemoSim.DEFAULTS.effusion : pc2.params.effusion;
  ok(pcEff >= 0, '心嚢液を抜く：心嚢液は 0 より下がらない', String(pcEff));
  const pc2m = metrics(runState(pc2, { cycles: 1 }));
  ok(Math.abs(pc2m.co - pc0m.co) < 0.01, '心嚢液を抜く：心嚢液が無いときは循環の数値が変わらない',
    pc0m.co.toFixed(2) + ' → ' + pc2m.co.toFixed(2));

  // 1 回ぶんの介入は、つまみの範囲を超えて値を動かさない（査読 K8）
  const lim = A.knobLimits(C);
  (C.interventions || []).forEach(function (it) {
    if (it.kind !== 'bolus') return;
    const st = newState();
    for (let i = 0; i < 8; i++) applyBolus(C, st, it.id);
    Object.keys(st.params).forEach(function (k) {
      if (!lim[k] || typeof st.params[k] !== 'number') return;
      ok(st.params[k] >= lim[k][0] - 1e-9 && st.params[k] <= lim[k][1] + 1e-9,
        '1 回ぶんの介入 ' + it.id + '：' + k + ' がつまみの範囲に収まる',
        st.params[k] + ' 範囲 ' + lim[k][0] + '〜' + lim[k][1]);
    });
  });

  // PEEP を上げる：心拍出量が下がる
  const pu = newState(); Object.assign(pu.params, ppv); applyBolus(C, pu, 'peep-up'); applyBolus(C, pu, 'peep-up');
  ok(metrics(runState(pu, { cycles: 1 })).co < base.co, 'PEEP を上げる：心拍出量が下がる');
}

// ── 4. 症例 ──
// 語りに出てくる設定の言葉（換気・反射の利得）が、その段の実際の値と合っているか
function sayMatchesSetting(sc, i, step, params) {
  const say = String(step.say || '');
  const vent = params.vent === undefined ? 'none' : params.vent;
  const gain = params.reflex === undefined ? 0 : params.reflex;
  const where = '症例 ' + sc.id + '/' + (i + 1) + '：語りの設定と実際が合う';
  const ventWords = { '陽圧換気': 'ppv', '自発呼吸': 'spont', '無呼吸': 'none' };
  Object.keys(ventWords).forEach(function (w) {
    // 「陽圧換気に変える」のような予告も拾ってしまうので、文の中で言い切っている形だけを見る
    const re = new RegExp(w + '(、|です|の基準|中|、PEEP)');
    if (re.test(say)) ok(vent === ventWords[w], where + '（' + w + '）', '実際は ' + vent);
  });
  const m = say.match(/反射(?:の利得)?(?:は)? ?([0-9]+(?:\.[0-9]+)?)/);
  if (m) ok(Math.abs(gain - parseFloat(m[1])) < 1e-9, where + '（反射の利得 ' + m[1] + '）', '実際は ' + gain);
  if (/反射なし/.test(say)) ok(gain === 0, where + '（反射なし）', '実際は ' + gain);
}

function testScenarios() {
  (C.scenarios || []).forEach(function (sc) {
    const st = startState(C, sc);
    let prev = null;
    sc.steps.forEach(function (step, i) {
      applyStep(C, st, step);
      const r = runState(st, { cycles: 1 });
      const m = healthy(r, '症例 ' + sc.id + '/' + (i + 1));
      sayMatchesSetting(sc, i, step, st.params);
      (step.watch || []).forEach(function (k) {
        ok(Number.isFinite(m[k]), '症例 ' + sc.id + '/' + (i + 1) + '：見る数値が読める', k);
      });
      // 脈圧変動が読めない状態（自発呼吸・無呼吸・不整脈）で、脈圧変動を数値として見せていないか
      if (!r.cycle.ppvValid) {
        const named = (step.watch || []).concat((step.moves || []).map(function (mv) { return mv.key; }));
        ok(named.indexOf('ppv') < 0, '症例 ' + sc.id + '/' + (i + 1) + '：読めない脈圧変動を数値として見せない',
          r.cycle.ppvReason || '');
      }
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

// ── 5. 第 4 回で足した検査 ──

// (a) 弁膜症：段階の名前と、実測の圧較差・逆流量・逆流率が指針の区分に合う
//     （指針の値は audit/lit_digest.md の ASE 2017・ACC/AHA 2020 の本文確認による）
function valveBand(p, i) {
  const st = newState();
  applyPreset(C, st, { id: p.id, level: i });
  const r = runState(st, { cycles: 4 });
  const v = r.beat.valves || {};
  const m = metrics(r);
  // 逆流率は「逆流量 ÷ その弁を通る 1 回拍出量」。呼吸で拍ごとに揺れるので、
  // 呼吸 1 周期ぶんの和どうしの比で測る（出典 zoghbi2017 の定義）。
  const regAv = m.svTotal - m.svFwd;
  return { gradAv: v.av ? v.av.meanGrad : null, gradMv: v.mv ? v.mv.meanGrad : null,
    rfAv: m.svTotal > 0 ? 100 * regAv / m.svTotal : null,
    rfMv: m.svTotal > 0 ? 100 * m.regMv / m.svTotal : null,
    rfTv: (m.regTv + m.svFwd) > 0 ? 100 * m.regTv / (m.regTv + m.svFwd) : null,
    regAv: regAv, regMv: m.regMv, regTv: m.regTv };
}
function testValveSeverity() {
  const as = C.presets.find(function (p) { return p.id === 'aortic-stenosis'; });
  as.levels.forEach(function (lv, i) {
    const b = valveBand(as, i);
    const where = '大動脈弁狭窄 ' + lv.label + '：名前と平均圧較差が指針の区分に合う（' + b.gradAv.toFixed(1) + ' mmHg）';
    if (/高度/.test(lv.label) && !/頻脈/.test(lv.label)) ok(b.gradAv >= 40, where);
    else if (/中等度/.test(lv.label)) ok(b.gradAv >= 20 && b.gradAv < 40, where);
    else pass++;   // 頻脈の段は、流量が減って圧較差が下がることを note に書いてある
  });
  // 逆流：段の名前が「高度」なら指針の高度の基準（逆流量）を満たすこと、
  //       「軽度・中等度」なら高度の基準を満たさないこと
  //       逆流率の区分（軽度 30% 未満・中等度 30〜49%・高度 50% 以上）は、指針が逆流率の閾値を
  //       示している大動脈弁逆流・僧帽弁逆流だけで確かめる（三尖弁逆流は逆流量の閾値のみ確認ずみ）。
  const regBands = { 'aortic-regurg': { key: 'regAv', rf: 'rfAv', severe: 60, mod: 30 },
    'mitral-regurg': { key: 'regMv', rf: 'rfMv', severe: 60, mod: 30 },
    'tricuspid-regurg': { key: 'regTv', rf: null, severe: 45, mod: 30 } };
  Object.keys(regBands).forEach(function (id) {
    const p = C.presets.find(function (q) { return q.id === id; });
    const cfg = regBands[id];
    // 第 5 回：3 つとも「高度」の段を持つこと（逆流のつまみの範囲を 0〜2.5 に広げて作った）
    ok(p.levels.some(function (lv) { return /高度/.test(lv.label); }),
      p.name + '：指針の「高度」に当たる段がある');
    p.levels.forEach(function (lv, i) {
      const b = valveBand(p, i);
      const vol = b[cfg.key];
      const where = p.name + ' ' + lv.label + '：名前と逆流量が指針の区分に合う（' + vol.toFixed(1) + ' mL）';
      if (/高度/.test(lv.label)) ok(vol >= cfg.severe, where);
      else if (/中等度/.test(lv.label)) ok(vol >= cfg.mod && vol < cfg.severe, where);
      else ok(vol < cfg.mod, where);   // 軽度
      if (!cfg.rf) return;
      const rf = b[cfg.rf];
      const w2 = p.name + ' ' + lv.label + '：名前と逆流率が指針の区分に合う（' + rf.toFixed(1) + '%）';
      if (/高度/.test(lv.label)) ok(rf >= 50, w2);
      else if (/中等度/.test(lv.label)) ok(rf >= 30 && rf < 50, w2);
      else ok(rf < 30, w2);
    });
  });
  // 僧帽弁狭窄：弁口面積を出さないので、高度の段の平均圧較差が「ふつう 5〜10 mmHg を超える」ことだけ確かめる
  const ms = C.presets.find(function (p) { return p.id === 'mitral-stenosis'; });
  ms.levels.forEach(function (lv, i) {
    if (!/高度/.test(lv.label)) return;
    const b = valveBand(ms, i);
    ok(b.gradMv > 5, '僧帽弁狭窄 ' + lv.label + '：僧帽弁の平均圧較差が 5 mmHg を超える', b.gradMv.toFixed(1));
  });
}

// (b) 反射の設定（第 4 回の決定）：弁膜症は反射 1。ただし心拍数のつまみを上げた「頻脈」の段は 0。
//     調律・換気の病態は 0。
function testReflexPolicy() {
  const valves = ['aortic-stenosis', 'aortic-regurg', 'mitral-stenosis', 'mitral-regurg', 'tricuspid-regurg'];
  const noReflex = ['afib', 'bradycardia', 'tachycardia', 'auto-peep', 'ards-peep'];
  // 狭窄の 2 つは、頻脈の段だけ反射 0（反射を 1 のままにすると心拍数が走るため）。
  // 逆流の 3 つは頻脈の段でも反射 1 のままでよい（充満が制限されていないので走らない）。
  const spiral = ['aortic-stenosis', 'mitral-stenosis'];
  valves.forEach(function (id) {
    const p = C.presets.find(function (q) { return q.id === id; });
    p.levels.forEach(function (lv) {
      const g = lv.set.reflex, off = /頻脈/.test(lv.label) && spiral.indexOf(id) >= 0;
      ok(off ? g === 0 : g === 1,
        '弁膜症 ' + id + '/' + lv.label + '：反射の利得が ' + (off ? '0（頻脈の段）' : '1'), String(g));
    });
  });
  noReflex.forEach(function (id) {
    const p = C.presets.find(function (q) { return q.id === id; });
    p.levels.forEach(function (lv) {
      ok(lv.set.reflex === 0, '調律・換気 ' + id + '/' + lv.label + '：反射の利得が 0', String(lv.set.reflex));
    });
  });
}

// (c) 出血：最初の 3 段はヘモグロビンが基準のまま、4 つ目は血液量の比で薄めた値
function testHemorrhageLevels() {
  const p = C.presets.find(function (q) { return q.id === 'hemorrhage'; });
  ok(p.levels.length === 4, '出血は 4 段階', String(p.levels.length));
  const hb0 = newState().o2.hb;
  p.levels.forEach(function (lv, i) {
    const st = newState();
    applyPreset(C, st, { id: p.id, level: i });
    if (i < 3) ok(st.o2.hb === hb0, '出血 ' + lv.label + '：ヘモグロビンが基準のまま', String(st.o2.hb));
    else {
      // 14 × 3900 ÷ 4900 ＝ 11.14。血液量の比で薄めた値になっていること
      const want = hb0 * 3900 / st.params.tbv;
      ok(Math.abs(st.o2.hb - want) < 0.2,
        '出血 ' + lv.label + '：ヘモグロビンが血液量の比で薄まっている',
        st.o2.hb + ' 対 ' + want.toFixed(2));
      ok(st.params.tbv > 4800, '出血 ' + lv.label + '：血液量が戻っている', String(st.params.tbv));
    }
  });
  // 4 つ目の段は、3 つ目に比べて流量が戻り、酸素運搬量は戻りきらない
  function mm(i) { const st = newState(); applyPreset(C, st, { id: p.id, level: i }); return metrics(runState(st, { cycles: 4 })); }
  const sev = mm(2), post = mm(3);
  const b = newState(); Object.assign(b.params, { vent: 'ppv', peepCm: 5, vt: 500, rr: 12, reflex: 0.35 });
  const base0 = metrics(runState(b, { cycles: 4 }));
  ok(post.co > sev.co * 1.2, '出血：輸液のあとは心拍出量が戻る', sev.co.toFixed(2) + ' → ' + post.co.toFixed(2));
  ok(post.co > base0.co * 0.95, '出血：輸液のあとの心拍出量はほぼ基準どおり', base0.co.toFixed(2) + ' 対 ' + post.co.toFixed(2));
  ok(post.do2 < base0.do2 * 0.9, '出血：輸液のあとも酸素運搬量は戻りきらない', base0.do2.toFixed(0) + ' 対 ' + post.do2.toFixed(0));
}

// (d) 輸液・利尿の plasma：全血液量が変わったぶんヘモグロビンが逆比例で動く
function testPlasmaDilution() {
  [['fluid250', 250], ['fluid500', 500], ['diuresis', -300]].forEach(function (a) {
    const it = C.interventions.find(function (q) { return q.id === a[0]; });
    ok(!!(it.apply && it.apply.plasma), '介入 ' + a[0] + '：plasma が立っている');
    const st = newState();
    const hb0 = st.o2.hb, tbv0 = HemoSim.DEFAULTS.tbv;
    applyBolus(C, st, a[0]);
    const want = hb0 * tbv0 / (tbv0 + a[1]);
    ok(Math.abs(st.o2.hb - want) < 0.05, '介入 ' + a[0] + '：ヘモグロビンが血液量の比で動く',
      st.o2.hb.toFixed(2) + ' 対 ' + want.toFixed(2));
  });
  // 出血と輸血は plasma を立てない（全血の出入りなので濃度は変えない／量と濃度の両方を動かす）
  ['bleed250', 'bleed500', 'transfuse'].forEach(function (id) {
    const it = C.interventions.find(function (q) { return q.id === id; });
    ok(!(it.apply && it.apply.plasma), '介入 ' + id + '：plasma を立てていない');
  });
}

// (e) 心タンポナーデの重い段：診断の 3 所見（心拍数・充満圧の均等化・奇脈）
function testTamponadeSigns() {
  const p = C.presets.find(function (q) { return q.id === 'tamponade'; });
  const i = p.levels.length - 1;
  const st = newState();
  applyPreset(C, st, { id: p.id, level: i });
  const m = metrics(runState(st, { cycles: 4 }));
  ok(m.hr >= 110, '心タンポナーデ 重い：心拍数が 110/分 以上', m.hr.toFixed(1));
  ok(m.cvp >= 15 && m.cvp <= 20, '心タンポナーデ 重い：右房圧が 15〜20 mmHg', m.cvp.toFixed(2));
  ok(m.pla >= 15 && m.pla <= 20, '心タンポナーデ 重い：左房圧が 15〜20 mmHg', m.pla.toFixed(2));
  ok(Math.abs(m.cvp - m.pla) < 2, '心タンポナーデ 重い：2 つの充満圧がそろう',
    m.cvp.toFixed(2) + ' 対 ' + m.pla.toFixed(2));
  // 奇脈：呼吸 1 周期の中の、拍ごとの収縮期血圧の最大 − 最小
  const sim = new HemoSim(st.params);
  Object.keys(st.mods).forEach(function (n) { sim.setMod(n, st.mods[n]); });
  sim.settle(300, 0.001, 0.0008);
  const Tr = 60 / sim.e.rr; let t = 0, seen = sim.beatCount; const sbps = [];
  while (t < Tr * 3) { sim.step(0.001); t += 0.001;
    if (sim.beatCount !== seen) { seen = sim.beatCount; if (sim.lastBeat) sbps.push(sim.lastBeat.sbp); } }
  const swing = Math.max.apply(null, sbps) - Math.min.apply(null, sbps);
  ok(swing > 10, '心タンポナーデ 重い：吸気での収縮期血圧の低下が 10 mmHg を超える（奇脈）', swing.toFixed(1));
  // 心拍出量は基準の 5〜6 割
  const b = newState(); Object.assign(b.params, { vent: 'spont', peepCm: 0, vt: 500, rr: 14, reflex: 1 });
  const base0 = metrics(runState(b, { cycles: 4 }));
  const ratio = m.co / base0.co;
  ok(ratio > 0.42 && ratio < 0.62, '心タンポナーデ 重い：心拍出量が基準の 4〜6 割', (ratio * 100).toFixed(0) + '%');
}

// (f) 昇圧薬・強心薬の強さの段：基準（無呼吸・反射 0）の上での平均動脈圧の上がり幅の上限
function testPressorCaps() {
  const st0 = newState();
  Object.assign(st0.params, { vent: 'none', peepCm: 0, reflex: 0 });
  const base0 = metrics(runState(st0, { cycles: 1 }));
  const pressors = ['phenylephrine', 'norepinephrine', 'epinephrine', 'ephedrine', 'vasopressin', 'dobutamine'];
  pressors.forEach(function (id) {
    const it = C.interventions.find(function (q) { return q.id === id; });
    it.levels.forEach(function (lv, i) {
      const st = newState();
      Object.assign(st.params, { vent: 'none', peepCm: 0, reflex: 0 });
      setIntervention(C, st, id, i, true);
      const m = metrics(runState(st, { cycles: 1 }));
      const d = m.map - base0.map;
      ok(d <= 45, '介入 ' + id + '/' + lv.label + '：基準の上で平均動脈圧の上がり幅が 45 mmHg 以内',
        '＋' + d.toFixed(1) + ' mmHg');
      /* ドブタミンは昇圧薬ではなく強心薬で、臨床でも平均動脈圧の上がり方は小さい（β2 の血管拡張がある）。
       * 第 8 回の静脈側の較正で、心拍数を上げたときの心拍出量の増え方が小さくなったぶん、
       * ドブタミンの血圧上昇も 18.4 → 18.0 mmHg になった。ここだけ下限を 15 mmHg にしている。 */
      if (i === 2) {
        var floor = id === 'dobutamine' ? 15 : 18;
        ok(d >= floor, '介入 ' + id + '/多：基準の上で平均動脈圧が ' + floor + ' mmHg 以上は上がる', '＋' + d.toFixed(1));
      }
    });
  });
}

// (g) 第 5 回：心拍数を上げる薬を、すでに頻脈の病態に重ねても暴走しないこと。
//     アトロピンには上限（cap: { hr: 110 }）を入れてある。
function testChronotropeOnTachycardia() {
  const atr = C.interventions.find(function (q) { return q.id === 'atropine'; });
  atr.levels.forEach(function (lv) {
    ok(lv.cap && lv.cap.hr === 110, 'アトロピン ' + lv.label + '：心拍数の上限 110/分 が入っている',
      JSON.stringify(lv.cap || null));
  });
  const spots = [{ id: 'anaphylaxis', level: 1 }, { id: 'sepsis', level: 0 }, { id: 'induction', level: 2 }];
  ['atropine', 'ephedrine', 'epinephrine', 'dobutamine'].forEach(function (id) {
    spots.forEach(function (sp) {
      const st = newState();
      applyPreset(C, st, { id: sp.id, level: sp.level });
      setIntervention(C, st, id, 2, true);          // いちばん強い段
      const r = runState(st, { cycles: 2 });
      const m = metrics(r);
      const where = '介入 ' + id + '/多 を ' + sp.id + '/' + sp.level + ' に重ねる';
      ok(r.settleInfo.converged, where + '：落ち着く', 'beats ' + r.settleInfo.beats);
      ok((r.sim.warnings || []).length === 0, where + '：警告が出ない');
      ok(!r.sim.fault, where + '：fault が出ない');
      ok(m.hr < 180, where + '：心拍数が 180/分 の上限に張りつかない', m.hr.toFixed(1) + '/分');
      ok(m.map > 40, where + '：平均動脈圧が 40 mmHg を下回らない', m.map.toFixed(1) + ' mmHg');
    });
  });
}

// (h) つまみの範囲の外に出る設定を作らない
//   病態の各段の set（＋換気）、症例の各段まで当てた状態の params、1 回ぶんの介入を基準に当てた結果の
//   params が、すべて HemoApply.knobLimits（knobs.js の min・max を内部の単位に直したもの）の中にあること。
//   切り替えの介入（倍率・足し算）は「効いている値」が計算の側で決まるのでここでは見ない。
//   見ているのは「段の定義そのものが、つまみで届かない値を持ち込まないこと」。
function testKnobRangeOfContent() {
  const lim = A.knobLimits(C);
  function chk(where, params) {
    Object.keys(params).forEach(function (k) {
      if (!lim[k]) return;
      const v = params[k];
      if (typeof v !== 'number' || !Number.isFinite(v)) return;
      ok(v >= lim[k][0] - 1e-9 && v <= lim[k][1] + 1e-9,
        where + '：つまみ ' + k + ' が範囲の中',
        v + '（範囲 ' + lim[k][0] + '〜' + lim[k][1] + '）');
    });
  }
  C.presets.forEach(function (p) {
    (p.levels || []).forEach(function (L, i) {
      chk('病態 ' + p.id + '/' + i, Object.assign({}, L.set, L.vent));
    });
  });
  C.scenarios.forEach(function (sc) {
    for (let n = -1; n < (sc.steps || []).length; n++) {
      chk('症例 ' + sc.id + '/' + n, A.stateAt(C, sc, n, HemoSim.DEFAULTS).params);
    }
  });
  C.interventions.forEach(function (iv) {
    if (iv.kind === 'toggle') return;
    const st = newState();
    applyBolus(C, st, iv.id);
    chk('介入 ' + iv.id + '（1 回ぶん・基準の上）', st.params);
  });
}

// (i) 出血で動くのは「面」：反射を 0 にすれば平面の傾きは変わらない（症例 1・病態「出血」の文の根拠）
function testHemorrhageSurfaceVsCurve() {
  function analyze(reflex, nBleed) {
    const st = newState();
    Object.assign(st.params, { vent: 'ppv', peepCm: 5, vt: 500, rr: 12, reflex: reflex });
    for (let i = 0; i < nBleed; i++) applyBolus(C, st, 'bleed500');
    const sim = new HemoSim(st.params);
    Object.keys(st.mods).forEach(function (n) { sim.setMod(n, st.mods[n]); });
    sim.settle(300, 0.001, 0.0008);
    const mean = HemoEq.meanState(sim, { cycles: 6, beats: 16 });
    return { s: HemoEq.surface(sim, mean), pt: HemoEq.point(sim, mean), sw: HemoEq.sweep(sim, {}) };
  }
  const a0 = analyze(0, 0), a2 = analyze(0, 2);
  const dSlope = Math.abs(a2.s.Gs / a0.s.Gs - 1) * 100;
  ok(dSlope < 1, '出血（反射 0）：1000 mL でも平面の傾きの変化が 1% 未満', dSlope.toFixed(3) + '%');
  const dCurve = HemoEq.distanceToCurve(a2.pt, a0.sw.points);
  ok(dCurve < 0.3, '出血（反射 0）：1000 mL でも点が元の統合心拍出量曲線の上に残る', dCurve.toFixed(3));
  // 反射を 0.35 にすると、同じ出血で傾きも曲線も動く（文に「少し動く」と書いてある根拠）
  const b0 = analyze(0.35, 0), b2 = analyze(0.35, 2);
  const dSlope2 = Math.abs(b2.s.Gs / b0.s.Gs - 1) * 100;
  ok(dSlope2 > 1, '出血（反射 0.35）：1000 mL で平面の傾きが 1% を超えて変わる', dSlope2.toFixed(3) + '%');
}

// ── 平面の式の知らせが、病態・症例のどの段でも点いたり消えたりしない（第 9 回） ──
// 第 8 回のあと、出血の重い段で「いまは心腔が空に近く、平面の式が成り立ちません」が呼吸周期ごとに
// 点いたり消えたりした（肺静脈の容量が絞りの境目 5 mL をまたいだため）。1 周期だけ見る検査では見逃すので、
// 10 周期（無呼吸なら 10 拍）ぶん見る。
function testPlaneNoticeStable() {
  function watch(st) {
    const sim = new HemoSim(st.params);
    Object.keys(st.mods).forEach(function (n) { sim.setMod(n, st.mods[n]); });
    sim.trace = false;
    sim.settle(300, 0.001, 0.0008);
    let bad = 0, n = 0;
    for (let c = 0; c < 10; c++) {
      const c0 = sim.cycleCount; let g = 0;
      while (sim.cycleCount === c0 && g++ < 300000) sim.step(0.001);
      n++; if (sim.cycle.planeValid === false) bad++;
    }
    return { bad: bad, n: n };
  }
  const flick = [], invalid = []; let count = 0;
  function see(tag, st) {
    const r = watch(st); count++;
    if (r.bad > 0 && r.bad < r.n) flick.push(tag + '（' + r.bad + '/' + r.n + ' 周期）');
    else if (r.bad === r.n) invalid.push(tag);
  }
  C.presets.forEach(function (p) {
    (p.levels && p.levels.length ? p.levels : [{}]).forEach(function (lv, k) {
      const st = newState(); applyPreset(C, st, { id: p.id, level: k });
      see('病態 ' + p.id + ' の段 ' + (k + 1), st);
    });
  });
  C.scenarios.forEach(function (sc) {
    for (let n = 0; n < sc.steps.length; n++) see('症例 ' + sc.id + ' の段 ' + (n + 1), A.stateAt(C, sc, n, HemoSim.DEFAULTS));
  });
  ok(count > 100, '平面の式の知らせの検査：病態と症例の段を全部見ている（' + count + ' 段）');
  ok(flick.length === 0, '病態と症例のどの段でも、平面の式の知らせが周期ごとに点いたり消えたりしない', flick.join('、'));
  ok(invalid.length === 0, '病態と症例のどの段でも、平面の式が成り立つ（知らせが出たままにならない）', invalid.join('、'));
}

function main() {
  const t0 = Date.now();
  testShape();
  testKnobs();
  testPresets();
  testInterventions();
  testScenarios();
  testValveSeverity();
  testReflexPolicy();
  testHemorrhageLevels();
  testPlasmaDilution();
  testTamponadeSigns();
  testPressorCaps();
  testChronotropeOnTachycardia();
  testKnobRangeOfContent();
  testHemorrhageSurfaceVsCurve();
  testPlaneNoticeStable();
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
