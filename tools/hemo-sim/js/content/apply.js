// 病態・介入・症例の「当て方」（js/content/apply.js）
//
// 画面（js/app-*.js）と内容のテスト（test/content.test.js）が、同じこの部品を使う。
// 当て方が 2 か所にあると、内容を合わせた数値と画面に出る数値が食い違うため。
//
// 状態は素のオブジェクト 1 つで表す：
//   {
//     params: { 計算のキー: 値 },   // 基準（HemoSim.DEFAULTS）から変えたものだけ。計算の内部の単位
//     o2:     { hb, sao2, vo2 },    // 酸素の入力（いつも 3 つとも持つ）
//     mods:   { 介入の名前: { mul, add } },   // 切り替えの介入（入っているものだけ）
//     preset: { id, level } または null,      // いま下敷きにしている病態
//     on:     { 介入の id: 段階 },            // 入っている切り替えの介入と、その段階（0 始まり）
//     counts: { 介入の id: 回数 }             // 1 回ぶんの介入を押した回数
//   }
//
// 決まり
//   1. 病態を当てる ＝ すべて基準に戻してから、その段階の set → vent → o2 → mods を当てる。
//      反射の利得（reflex）も例外にしない。set に無ければ基準の値（0）になる。
//      酸素の入力も基準（O2_BASE）に戻してから当てる。入っていた介入と、押した回数も消える。
//   2. 症例の始まり ＝ start.preset を当て、そこへ start.set・start.o2 を重ねる。
//   3. 症例の段 ＝ apply.preset（あれば 1. と同じ）→ apply.set → apply.interventions → apply.bolus → apply.o2 の順に重ねる。
//   4. 1 回ぶんの介入 ＝ apply.add（足す）→ apply.set（その値にする）→ apply.min・apply.max（止める）
//      → つまみの範囲（knobs.js の min・max）で止める。酸素の入力は apply.o2 と、介入の直下の o2 の両方を見る。
//      apply.plasma が真なら「血球を含まない液の出入り」とみなし、全血液量（tbv）が変わったぶん、
//      ヘモグロビン濃度を逆比例で変える（輸液で薄まり、利尿で濃くなる。赤血球の量は変わらない）。
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HemoApply = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var O2_BASE = { hb: 14, sao2: 98, vo2: 250 };
  var O2_LIMITS = { hb: [1, 25], sao2: [50, 100], vo2: [20, 1500] };

  function assign(to) {
    for (var i = 1; i < arguments.length; i++) {
      var from = arguments[i], k;
      if (from) for (k in from) if (Object.prototype.hasOwnProperty.call(from, k)) to[k] = from[k];
    }
    return to;
  }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
  function find(list, id) {
    for (var i = 0; i < (list || []).length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function newState() {
    return { params: {}, o2: assign({}, O2_BASE), mods: {}, preset: null, on: {}, counts: {} };
  }
  function clone(st) {
    var c = newState(), n;
    assign(c.params, st.params); assign(c.o2, st.o2); assign(c.on, st.on); assign(c.counts, st.counts);
    for (n in st.mods) {
      c.mods[n] = { mul: assign({}, st.mods[n].mul), add: assign({}, st.mods[n].add) };
      if (st.mods[n].cap) c.mods[n].cap = assign({}, st.mods[n].cap);
    }
    c.preset = st.preset ? { id: st.preset.id, level: st.preset.level } : null;
    return c;
  }

  // 病態の段階を引く。ref は { id, level }（level を省くと既定の段階）
  function presetLevel(content, ref) {
    var p = find(content.presets, ref.id);
    if (!p) throw new Error('病態が見つからない: ' + ref.id);
    var n = (p.levels || []).length;
    var lv = fin(ref.level) ? ref.level : (fin(p.defaultLevel) ? p.defaultLevel : 0);
    lv = clamp(lv, 0, Math.max(0, n - 1));
    var one = (p.levels || [])[lv];
    if (!one) throw new Error('段階が見つからない: ' + ref.id + '/' + lv);
    return { preset: p, level: lv, one: one };
  }

  // 1. 病態を当てる（すべて基準に戻してから）
  function applyPreset(content, st, ref) {
    var r = presetLevel(content, ref), one = r.one, n;
    st.params = assign({}, one.set, one.vent);
    st.o2 = assign({}, O2_BASE);
    applyO2(st, one.o2);
    st.mods = {};
    for (n in (one.mods || {})) st.mods[n] = { mul: assign({}, one.mods[n].mul), add: assign({}, one.mods[n].add) };
    st.preset = { id: r.preset.id, level: r.level };
    st.on = {};
    st.counts = {};
    return st;
  }
  // すべて基準に戻す
  function reset(st) {
    st.params = {}; st.o2 = assign({}, O2_BASE); st.mods = {}; st.preset = null; st.on = {}; st.counts = {};
    return st;
  }

  // 酸素の入力：{ hb: 12 }（その値にする）・{ set: { hb: 12 } }・{ add: { hb: 1 } }（足す）のどれも受ける
  function plainO2(o) {
    var out = {}, k;
    if (o) for (k in o) if (k !== 'add' && k !== 'set' && fin(o[k])) out[k] = o[k];
    return out;
  }
  function clampO2(o) {
    for (var k in O2_LIMITS) if (fin(o[k])) o[k] = clamp(o[k], O2_LIMITS[k][0], O2_LIMITS[k][1]);
    return o;
  }
  function applyO2(st, o) {
    if (!o) return st;
    var k;
    assign(st.o2, plainO2(o));
    if (o.set) for (k in o.set) if (fin(o.set[k])) st.o2[k] = o.set[k];
    if (o.add) for (k in o.add) if (fin(o.add[k])) st.o2[k] = (fin(st.o2[k]) ? st.o2[k] : O2_BASE[k]) + o.add[k];
    clampO2(st.o2);
    return st;
  }

  // 切り替えの介入を入れる・切る。level を省くと既定の段階
  function setIntervention(content, st, id, level, on) {
    var it = find(content.interventions, id);
    if (!it) throw new Error('介入が見つからない: ' + id);
    if (on === false) { delete st.mods[it.name]; delete st.on[it.id]; return st; }
    var n = (it.levels || []).length;
    var lv = fin(level) ? level : (fin(st.on[it.id]) ? st.on[it.id] : (fin(it.defaultLevel) ? it.defaultLevel : 0));
    lv = clamp(lv, 0, Math.max(0, n - 1));
    var one = (it.levels || [])[lv] || it;        // 段階を持たない介入は、直下の mul・add を使う
    var mod = { mul: assign({}, one.mul), add: assign({}, one.add) };
    // cap：この介入で上げてよい上限（例：アトロピンの心拍数）。計算の側（Sim.effective）が、
    // 上乗せのあとの値が上限を超えたら「上限」か「上乗せの前の値」の大きいほうへ戻す
    if (one.cap) mod.cap = assign({}, one.cap);
    st.mods[it.name] = mod;
    st.on[it.id] = lv;
    return st;
  }

  // つまみの範囲（計算の内部の単位）。content.knobs の min・max（表示の単位）を k で割る
  function knobLimits(content) {
    var out = {};
    (content.knobs || []).forEach(function (g) {
      (g.items || []).forEach(function (it) {
        if (!fin(it.min) || !fin(it.max)) return;
        var k = fin(it.k) && it.k !== 0 ? it.k : 1;
        out[it.key] = [it.min / k, it.max / k];
      });
    });
    return out;
  }

  // 4. 1 回ぶんの介入。defaults は HemoSim.DEFAULTS（params に無いキーの元の値を引くため）
  function applyBolus(content, st, id, defaults) {
    var it = find(content.interventions, id);
    if (!it) throw new Error('介入が見つからない: ' + id);
    var ap = it.apply || {}, lim = knobLimits(content), k, touched = {};
    function cur(key) { return st.params[key] !== undefined ? st.params[key] : (defaults || {})[key]; }
    var tbvBefore = cur('tbv');                  // 足し引きの前の全血液量（apply.plasma で使う）
    for (k in (ap.add || {})) { st.params[k] = cur(k) + ap.add[k]; touched[k] = 1; }
    for (k in (ap.set || {})) { st.params[k] = ap.set[k]; touched[k] = 1; }
    for (k in (ap.min || {})) if (fin(cur(k)) && cur(k) < ap.min[k]) { st.params[k] = ap.min[k]; touched[k] = 1; }
    for (k in (ap.max || {})) if (fin(cur(k)) && cur(k) > ap.max[k]) { st.params[k] = ap.max[k]; touched[k] = 1; }
    for (k in touched) if (lim[k] && fin(st.params[k])) st.params[k] = clamp(st.params[k], lim[k][0], lim[k][1]);
    // 血球を含まない液の出入り（輸液・利尿）：全血液量が変わったぶん、ヘモグロビン濃度が逆比例で変わる
    // （赤血球の量は変わらない。入れた液は全部血管内に残る、というモデルの仮定）
    if (ap.plasma && touched.tbv && fin(tbvBefore) && tbvBefore > 0 && fin(st.params.tbv) && st.params.tbv > 0 && fin(st.o2.hb)) {
      st.o2.hb = clamp(st.o2.hb * tbvBefore / st.params.tbv, O2_LIMITS.hb[0], O2_LIMITS.hb[1]);
    }
    applyO2(st, ap.o2);
    applyO2(st, it.o2);
    st.counts[it.id] = (st.counts[it.id] || 0) + 1;
    return st;
  }

  // 3. 症例の段
  function applyStep(content, st, step, defaults) {
    var ap = (step && step.apply) || {};
    if (ap.preset) applyPreset(content, st, typeof ap.preset === 'string' ? { id: ap.preset } : ap.preset);
    assign(st.params, ap.set);
    (ap.interventions || []).forEach(function (iv) { setIntervention(content, st, iv.id, iv.level, iv.on !== false); });
    (ap.bolus || []).forEach(function (id) { applyBolus(content, st, id, defaults); });
    applyO2(st, ap.o2);
    return st;
  }

  // 2. 症例の始まり
  function startState(content, sc) {
    var st = newState(), s = (sc && sc.start) || {};
    if (s.preset) applyPreset(content, st, typeof s.preset === 'string' ? { id: s.preset } : s.preset);
    assign(st.params, s.set);
    applyO2(st, s.o2);
    return st;
  }

  // 症例の n 段目（0 始まり）まで当てた状態。n ＝ −1 なら始まりの状態
  function stateAt(content, sc, n, defaults) {
    var st = startState(content, sc);
    for (var i = 0; i <= n && i < (sc.steps || []).length; i++) applyStep(content, st, sc.steps[i], defaults);
    return st;
  }

  return {
    O2_BASE: O2_BASE, O2_LIMITS: O2_LIMITS,
    newState: newState, clone: clone, reset: reset,
    presetLevel: presetLevel, applyPreset: applyPreset,
    applyO2: applyO2, setIntervention: setIntervention, knobLimits: knobLimits,
    applyBolus: applyBolus, applyStep: applyStep, startState: startState, stateAt: stateAt
  };
}));
