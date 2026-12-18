/* 循環シミュレーター 第 2 版：計算に触る薄い層（engine）
 *
 * sim の形を知っているのは、このファイルだけ。計算を差し替えるときは、ここだけを直す。
 * 画面（app-shell.js・app-controls.js）と図（js/views/*.js）は、store.beat・store.eq などの
 * そろえた名前（docs/UI.md 6 章）だけを読む。
 *
 * 使う計算（docs/ARCHITECTURE.md）：
 *   HemoSim（js/sim.js）       1 ミリ秒刻みで進める本体
 *   HemoEq（js/equilibrium.js） 静脈還流平面・平衡点・統合心拍出量曲線
 *   HemoO2（js/oxygen.js）      酸素の需給
 *   js/worker.js                曲線の掃引を別スレッドで（使えなければ画面側で 1 点ずつ）
 * 外の計算のモジュールを探す場所は、ここの EXT の 1 か所だけにする。
 */
(function () {
  'use strict';
  var ui = window.HemoApp._ui, store = ui.store, u = ui.util;
  var DT = 0.001;            // 計算の刻み（秒）。大きな時間もこの刻みで進める
  var WAVE_EVERY = 5;        // 波形は 5 ステップ（5 ミリ秒）ごとに記録する
  var TRAIL_MAX = 120;       // 平衡点の道筋に残す周期の数
  var SBV_FLOOR = 450;       // 負荷血液量がこれを下回る掃引の点は求めない（js/equilibrium.js の SBV_FLOOR と同じ値）
  var CHUNK_MS = 30;         // 画面側で曲線を計算するとき、1 回に進める時間の目安（ミリ秒）
  var POINT_TIMEOUT = 6000;  // Worker が 1 点にこれ以上かかったら、無応答として画面側の計算に切り替える（ミリ秒）
  var SETTLE_MS = 8;        // 「落ち着くまで進める」の 1 コマの計算の目安（ミリ秒。拍の集計を足して 12 ミリ秒前後）
  var RING_MAX = 64;         // 平均の窓のために残す拍の数（呼吸 1 周期ぶんの拍より多ければよい）
  /* store.avg の作り方（store.cycle の名前 → 拍の記録 lastBeat の名前） */
  var AVG_TIME = {           // 拍の長さで重みをつけた平均（時間の平均）
    pas: 'map', rap: 'cvp', raPos: 'raPos', lap: 'pla', pap: 'pap', pvp: 'pvp', pvs: 'pvs',
    pit: 'pit', pperi: 'pperi', rapEff: 'rapEff', vl: 'vl'
  };
  var AVG_MEAN = {           // 拍の単純平均（周期平均の作り方と同じ）
    sv: 'svTotal', sbp: 'sbp', dbp: 'dbp', edv: 'edv', esv: 'esv', ef: 'ef', edp: 'edp', hrMeanBeat: 'hr',
    // ここから下は store.cycle に無い（数値の帯・症例の表のために足す）
    papSys: 'pasys', papDia: 'padia', svFwd: 'svFwd', regAo: 'regAo', regMv: 'regMv', regTv: 'regTv'
  };
  var AVG_SUM = { dpti: 'dpti', spti: 'spti', rvSupply: 'rvSupply', rvDemand: 'rvDemand' };   // 窓の中の和

  // 外の計算のモジュール（読み込まれていなければ null）
  var EXT = {
    sim: function () { return window.HemoSim || null; },
    eq: function () { return (window.HemoEq && window.HemoEq.sweep) ? window.HemoEq : null; },
    o2: function () { return (window.HemoO2 && window.HemoO2.compute) ? window.HemoO2 : null; },
    apply: function () { return (window.HemoApply && window.HemoApply.applyPreset) ? window.HemoApply : null; }
  };

  function now() { return (window.performance || Date).now(); }
  // 手が空いたときに 1 つ実行する（無ければ次のタスクで）
  function idle(fn) {
    if (window.requestIdleCallback) window.requestIdleCallback(fn, { timeout: 250 });
    else setTimeout(fn, 0);
  }
  // 素のオブジェクトの写し（配列・型付き配列・入れ子も写す。関数はそのまま持つ）
  function copyDeep(x) {
    if (x == null || typeof x !== 'object') return x;
    if (ArrayBuffer.isView(x)) return Array.prototype.slice.call(x);
    if (Array.isArray(x)) return x.map(copyDeep);
    var o = {}, k;
    for (k in x) o[k] = copyDeep(x[k]);
    return o;
  }
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  /* 上乗せ（介入）の写し。項目を決め打ちにせず中身をそのまま深く写す（mul・add のほか cap なども落とさない）。
   * mul・add が無ければ空の表を置く（計算の setMod が前提にしている形）。 */
  function copyMod(m) {
    var o = copyDeep(m);
    if (!o.mul) o.mul = {};
    if (!o.add) o.add = {};
    return o;
  }

  var engine = {
    Sim: null,
    Eq: null,
    Apply: null,
    defaults: null,
    stepCarry: 0,        // 1 ミリ秒に満たない残りの時間（次のコマに持ち越す）
    stepCount: 0,
    beatSeen: 0,
    cycleSeen: 0,
    curveJob: 0,
    worker: undefined,   // undefined：まだ試していない、null：使えない
    lastStep: { ms: 0, steps: 0 },

    start: function () {
      this.Sim = EXT.sim();
      this.Eq = EXT.eq();
      if (!this.Sim) throw new Error('計算（js/sim.js）が読み込まれていません');
      this.defaults = this.Sim.DEFAULTS;
      store.sim = new this.Sim();
      store.eq = {
        point: null, surface: null,
        curve: { points: [], pending: true, ms: 0, stamp: 0 },
        guyton: null, trail: [], measured: null
      };
      store.cycle = null; store.vent = null; store.o2 = null;
      this.Apply = EXT.apply();
      if (!this.Apply) throw new Error('当て方の部品（js/content/apply.js）が読み込まれていません');
      store.applied = this.Apply.newState();
      store.avg = null; store.disp = null;
      this.ring = []; this.ringSeen = store.sim.beatCount;
      /* 開いた直後の基準：落ち着くまで進めて（判定は計算の settleJob と同じ）、その状態を控える。
       * 「基準に戻す」・病態・症例の始まり・「数値から始める」は、この控えから計算を作り直してから当てる
       * （前の病態の血液の分布や反射の成分が残らない。docs/UI.md「落ち着かせ方」）。 */
      this.settleNow();
      this.advance(6);     // 波形の記録を満たしてから開く（空の殻で開かない）
      this.baseSnap = store.sim.snapshot();
      /* 開いた直後の画面も「基準に戻す」と同じ道筋（控えから作り直して、基準の状態を当てて、落ち着かせる）で
       * 作る。こうすると開いた直後と基準に戻した直後で、数値の帯の文字が同じになる（四捨五入の境目をまたがない）。
       * 波形の記録（store.waves）は計算を作り直しても残る。 */
      this.applyState(this.Apply.newState(), null, { fresh: true });
      this.settleNow();
    },

    /* 控えておいた基準の状態から計算を作り直す。時刻と拍・周期の番号は前の計算から引き継ぐ
     * （経過の図と波形の時間軸を続けるため）。Sim.fromSnapshot は時刻 0 から始めるので、
     * 計算の公式の入口 sim.rebaseClock で時刻と番号を付け替える（内部の拍・周期の始まりの時刻も一緒に動く）。 */
    freshSim: function () {
      var old = store.sim, s = this.Sim.fromSnapshot(this.baseSnap, old.trace);
      s.rebaseClock({ t: (old.t || 0) + s.t, beatCount: old.beatCount, cycleCount: old.cycleCount });
      store.sim = s;
      this.stepCarry = 0;
      this.beatSeen = s.beatCount; this.cycleSeen = s.cycleCount; this.ringSeen = s.beatCount;
      this.ring = [];
      this._notOk = 0;
      return s;
    },

    /* ページの持ち越し（docs/UI.md「状態の持ち越し」）。「いまの状態」を素の JSON で渡す・戻す。
     * 「数値から始める」の入力と入力の点（store.eq.measured）は入れない。
     * 古い形（{ p, mods, o2 }：つまみの値をそのまま並べたもの）が来ても落ちない。 */
    capturePlain: function () {
      var st = this.state(), out = { v: 2, state: null, base: store.scenario.base, adjusted: !!store.scenario.adjusted };
      try { out.state = JSON.parse(JSON.stringify(st)); } catch (err) { out.state = null; }
      return out;
    },
    restorePlain: function (d) {
      if (!d || typeof d !== 'object') return false;
      var A = this.Apply, st = A.newState(), k, src = d.state;
      if (src && typeof src === 'object' && src.params && typeof src.params === 'object') {
        for (k in src.params) if (this.has(k)) st.params[k] = src.params[k];
        A.applyO2(st, src.o2);
        if (src.mods && typeof src.mods === 'object') {
          for (k in src.mods) if (src.mods[k]) st.mods[k] = copyMod(src.mods[k]);
        }
        if (src.preset && src.preset.id) st.preset = { id: String(src.preset.id), level: src.preset.level | 0 };
        if (src.on && typeof src.on === 'object') for (k in src.on) if (fin(src.on[k])) st.on[k] = src.on[k];
        if (src.counts && typeof src.counts === 'object') for (k in src.counts) if (fin(src.counts[k])) st.counts[k] = src.counts[k];
      } else if (d.p && typeof d.p === 'object') {
        // 古い形：基準と違うつまみだけを「いまの状態」に移す
        for (k in d.p) {
          if (!this.has(k)) continue;
          var v = d.p[k];
          if (typeof v !== typeof this.defaults[k]) continue;
          if (typeof v === 'number' && !isFinite(v)) continue;
          if (v !== this.defaults[k]) st.params[k] = v;
        }
        A.applyO2(st, d.o2);
        if (d.mods && typeof d.mods === 'object') {
          for (k in d.mods) if (d.mods[k]) st.mods[k] = copyMod(d.mods[k]);
        }
      } else return false;
      this.applyState(st, typeof d.base === 'string' ? d.base : null, { quiet: true, fresh: true });
      store.scenario.adjusted = !!d.adjusted;
      this.settleNow();
      this.advance(6);
      return true;
    },

    params: function () { return store.sim.p; },
    effective: function () { return store.sim.e; },
    mods: function () { return store.sim.mods; },
    has: function (key) { return Object.prototype.hasOwnProperty.call(store.sim.p, key); },
    defaultOf: function (key) { return this.defaults[key]; },

    /* つまみを手で動かしたとき：計算へ直に入れ、「いまの状態」の params にも書く
     * （次に介入を重ねたときに消えないように）。 */
    set: function (key, value) {
      this.cancelSettle();                 // 落ち着かせている途中なら、その仕事はやめる
      store.sim.set(key, value);
      var st = this.state();
      if (value === this.defaults[key]) delete st.params[key];   // 基準と同じなら「差」から外す
      else st.params[key] = value;
      store.scenario.adjusted = true;
      this.touch();
    },
    setMod: function (name, mod) { store.sim.setMod(name, mod); },

    // 画面の単位で書いた値を、計算の内部の単位に直す（つまみの定義の k を使う）。計算に無いキーは捨てる。
    toInternal: function (set) {
      var out = {}, k, conv = ui.data ? ui.data.knobK : function () { return 1; };
      for (k in set) {
        if (!this.has(k)) continue;
        var v = set[k];
        out[k] = typeof v === 'number' ? v / conv(k) : v;
      }
      return out;
    },

    /* ---- 「いまの状態」（HemoApply の状態の形）----
     * 病態・介入・症例・基準に戻すは、すべて HemoApply でこの状態を作り直し、applyState で計算へ流す。
     * 画面の中に当て方の写しは持たない（js/content/apply.js が唯一の当て方）。 */
    state: function () { return store.applied || (store.applied = this.Apply.newState()); },

    // HemoApply に渡す内容（病態・介入・つまみの範囲）
    content: function () {
      return {
        presets: (ui.data && ui.data.presets()) || [],
        interventions: (ui.data && ui.data.interventions()) || [],
        knobs: (ui.data && ui.data.knobs()) || []
      };
    },

    /* 「いまの状態」を計算へ流し込む。
     *   1. つまみをすべて基準（engine.defaults）に戻す（reflex も例外にしない）
     *   2. st.params を当てる（新しいキーは sim.set。docs/ARCHITECTURE.md 1.2）
     *   3. 介入（sim.mods）を st.mods と同じにする（足し込みではなく置き換え）
     *   4. 酸素の入力を st.o2 と同じにする
     * name を渡すと状態の名前にして、経過の図へ印を残す。 */
    applyState: function (st, name, opts) {
      var k, o = opts || {};
      this.cancelSettle();                 // 古い「落ち着くまで進める」が新しい状態を進め続けない
      if (o.fresh && this.baseSnap) this.freshSim();
      store.applied = st;
      for (k in this.defaults) store.sim.set(k, this.defaults[k]);
      for (k in st.params) store.sim.set(k, st.params[k]);
      store.sim.mods = {};
      for (k in st.mods) store.sim.setMod(k, copyMod(st.mods[k]));
      this.syncOxygen();
      var b = store.beat, r = store.o2;
      if (b && r) { b.cao2 = r.cao2; b.do2 = r.do2; b.vo2 = r.vo2; b.er = r.er; b.svo2 = r.svo2; }
      if (name != null) {
        store.scenario.base = name || '正常';
        store.scenario.adjusted = false;
        if (!o.quiet) store.marks.push({ beat: store.sim.beatCount, text: name || '基準' });
      }
      store.eq.measured = null;          // 「数値から始める」の入力の点は、別の状態にしたら消す
      this.touch();
      store.emit('preset');
      return st;
    },

    // 病態を当てる（{ id, level }）。すべて基準に戻してから、その段階の値になる。
    applyPresetRef: function (ref, name) {
      var st = this.Apply.applyPreset(this.content(), this.Apply.newState(), ref);
      return this.applyState(st, name, { fresh: true });
    },

    // 病態：画面の単位で書いた set を当てる（HemoApp.applyPreset の約束。外から使う入口）
    applyPreset: function (set, name) {
      var st = this.Apply.newState(), s = this.toInternal(set || {}), k;
      for (k in s) st.params[k] = s[k];
      return this.applyState(st, name || '正常', { fresh: true });
    },

    // 切り替えの介入を入れる・切る（内容の id と段階で指定する）
    setInterventionById: function (id, level, on) {
      var st = this.state();
      this.Apply.setIntervention(this.content(), st, id, level, on !== false);
      return this.applyState(st, null);
    },

    // 1 回ぶんの介入（つまみの範囲で止まる。HemoApply が止める）
    applyBolusById: function (id) {
      var st = this.state();
      this.Apply.applyBolus(this.content(), st, id, this.defaults);
      this.applyState(st, null);
      store.scenario.adjusted = true;
      return st;
    },

    // 酸素の入力：{ hb: 12 }（そのまま）・{ set: {…} }・{ add: { hb: 1 } }（足す）
    applyOxygen: function (o) {
      if (!o) return;
      this.Apply.applyO2(this.state(), o);
      this.syncOxygen();
      var b = store.beat, r = store.o2;
      if (b) { b.cao2 = r.cao2; b.do2 = r.do2; b.vo2 = r.vo2; b.er = r.er; b.svo2 = r.svo2; }
    },

    /* すべて基準に戻す：開いた直後と同じ、落ち着いた基準の状態にする（計算の状態も作り直す）。
     * 控えから作り直すので、数分の 1 秒で落ち着いたと判定される（数拍）。経過の図の印と時間は続ける。 */
    resetAll: function () {
      var st = this.applyState(this.Apply.newState(), '正常', { fresh: true });
      this.settleNow();
      return st;
    },

    /* 反射が、どの成分をどれだけ動かしているか（いま効いている値 ÷ つまみの値）。
     * 反射が切のときや、差が無いときは空の配列。 */
    reflexParts: function () {
      var p = store.sim.p, e = store.sim.e, out = [], b = store.beat;
      if (!p.reflex) return out;
      var r = (b && b.reflexOut) || (typeof store.sim.reflexOutputs === 'function' ? store.sim.reflexOutputs() : null);
      if (r) {
        [['心拍数', r.hrMul, 'mul'], ['収縮性', r.eesMul, 'mul'], ['体血管抵抗', r.rasMul, 'mul'],
          ['無負荷血液量', r.vuAdd, 'add']].forEach(function (c) {
          if (!fin(c[1])) return;
          var pct = c[2] === 'mul' ? (c[1] - 1) * 100 : (c[1] / Math.max(1, p.vu)) * 100;
          if (Math.abs(pct) < 0.5) return;
          out.push({ key: c[0], label: c[0], from: NaN, to: c[1], pct: pct });
        });
        return out;
      }
      [['hr', '心拍数', '/分', 0], ['eesLv', '左室の収縮性', 'mmHg/mL', 2],
        ['ras', '体血管抵抗', '', 0], ['vu', '無負荷血液量', 'mL', 0]].forEach(function (c) {
        var a = p[c[0]], b = e[c[0]];
        if (!fin(a) || !fin(b) || a === 0) return;
        var pct = (b - a) / Math.abs(a) * 100;
        if (Math.abs(pct) < 0.5) return;
        out.push({ key: c[0], label: c[1], from: a, to: b, pct: pct });
      });
      return out;
    },

    /* 操作した時刻（計算の中の時間）を控える。操作の直後は、落ち着きの判定（2 周期ぶんの履歴が要る）が
     * まだ「変化の途中」を返せないので、この控えからの呼吸 2 周期ぶんは無条件で「変化の途中」とする。 */
    touch: function () { store.changedAt = store.sim ? store.sim.t : null; },
    untouch: function () { store.changedAt = null; },
    // 操作の直後（呼吸 2 周期ぶん）かどうか
    justChanged: function () {
      var sim = store.sim;
      if (!sim || store.changedAt == null) return false;
      var rr = sim.e && fin(sim.e.rr) && sim.e.rr > 0 ? sim.e.rr : 12;
      var dt = sim.t - store.changedAt;
      return dt >= 0 && dt < 2 * (60 / rr);
    },

    /* まだ落ち着いていない（変化の途中）か：計算が周期ごとに出す cycle.steady（settle と同じ材料・同じ式。
     * docs/ARCHITECTURE.md 9.2）で決める。換気中のうなりで 1 周期だけ外れることがあるので、
     * 2 周期続けて外れたら「変化の途中」とし、1 周期でも満たせば消す。
     * reflex：反射の成分（いちばん遅いのは静脈の調節。時定数 20 秒）がまだ動いているか。flow：流量がまだ動いているか。 */
    steady: function () {
      var c = store.cycle, st = c && c.steady, fresh = this.justChanged();
      if (!st) return { settling: fresh, flow: false, reflex: false, fresh: fresh };
      this._notOk = st.ok ? 0 : (this._notOk || 0) + 1;
      return { settling: this._notOk >= 2 || fresh, flow: !st.flowOk, reflex: !!st.reflexOn && !st.reflexOk,
        ok: !!st.ok && !fresh, fresh: fresh };
    },

    // 「数値から始める」の結果をそのまま当てる（値は計算の内部の単位）
    // 合わせ込みは介入なし・基準からの状態で行うので、「いまの状態」を作り直して当てる
    // （そのあとで病態を当てれば、合わせた値は残らない）。
    applyParams: function (params, name) {
      var st = this.Apply.newState(), k;
      for (k in params) if (this.has(k)) st.params[k] = params[k];
      return this.applyState(st, name || '入力した数値に合わせた状態', { fresh: true });
    },

    /* 時間を進める。1 ミリ秒刻みで sim.advance を呼ぶ（端数は次に持ち越す）。
     * 波形の記録もここで行う。拍が変わったら true。 */
    advance: function (seconds) {
      var sim = store.sim, self = this, t0 = now();
      var total = seconds + this.stepCarry, n = Math.floor(total / DT + 1e-9);
      this.stepCarry = Math.max(0, total - n * DT);
      if (n > 0) sim.advance(n * DT, DT, function () { self.onStep(); });
      this.lastStep = { ms: now() - t0, steps: n };
      if (sim.fault) this.onFault(sim.fault);
      var beat = sim.beatCount !== this.beatSeen;
      if (beat) this.sync(sim.cycleCount !== this.cycleSeen);
      return beat;
    },

    // 非数などで拍を捨てたとき：理由を store.fault に残し、画面の下に短く知らせる（続けて出たときは間を置く）
    onFault: function (why) {
      store.sim.fault = null;
      store.fault = { reason: String(why), beat: store.sim.beatCount, at: Date.now() };
      var t = now();
      if (!this.faultToastAt || t - this.faultToastAt > 8000) {
        this.faultToastAt = t;
        if (ui.shell) ui.shell.toast('計算が不安定になったため、直前の拍に戻しました（' + store.fault.reason + '）。条件を少し戻してください。');
      }
      store.emit('fault');
    },

    // 1 ステップごと：波形の記録（5 ステップに 1 回）と、拍が終わったら拍の記録（数値の帯の平均・経過の図）
    onStep: function () {
      if (++this.stepCount >= WAVE_EVERY) { this.stepCount = 0; this.record(); }
      var sim = store.sim;
      if (sim.beatCount !== this.ringSeen) { this.ringSeen = sim.beatCount; this.pushBeat(sim.lastBeat); }
    },

    // 拍の記録：平均の窓（store.avg）に入れ、経過の図の履歴（拍ごとの値）にも足す
    pushBeat: function (m) {
      if (!m) return;
      var ring = this.ring;
      ring.push(m);
      if (ring.length > RING_MAX) ring.splice(0, ring.length - RING_MAX);
      var o = store.o2;
      store.history.push({
        // t：拍が終わった時刻（秒。図が時間の軸を作るのに使う）
        i: store.sim.beatCount, t: m.t, map: m.map, sbp: m.sbp, dbp: m.dbp, co: m.coNative,
        cvp: m.cvp, lap: m.pla, pmsf: m.pmsfSys, hr: m.hr, sv: m.svTotal,
        do2: o ? o.do2 : NaN, svo2: o ? o.svo2 : NaN, ppv: m.ppv, pit: m.pit
      });
      if (store.history.length > 900) store.history.splice(0, store.history.length - 900);
    },

    record: function () {
      var sim = store.sim, w = store.waves, P = sim.P, I = this.Sim.IDX, i = w.i;
      w.t[i] = sim.t;
      w.pas[i] = P[I.AS]; w.plv[i] = P[I.LV]; w.pla[i] = P[I.LA];
      w.pap[i] = P[I.AP]; w.prv[i] = P[I.RV]; w.pra[i] = P[I.RA];
      w.pit[i] = sim.pit;
      w.paw[i] = fin(sim.paw) ? sim.paw : NaN;     // 気道内圧（cmH₂O）
      w.i = (i + 1) % w.N;
      if (w.n < w.N) w.n++;
    },

    // 圧容積関係（図が sim の内部の名前を読まなくて済むように、ここで beat に載せる）
    relations: function () {
      var e = store.sim.e;
      return {
        lv: { ees: e.eesLv, v0: e.v0Lv, a: e.aLv, b: e.bLv * (e.stiffLv || 1) },
        rv: { ees: e.eesRv, v0: e.v0Rv, a: e.aRv, b: e.bRv * (e.stiffRv || 1) }
      };
    },

    /* 拍の集計を、画面と図が使う形にそろえる。周期が変わっていれば（newCycle）、
     * 周期平均・換気・循環平衡も更新する。 */
    sync: function (newCycle) {
      var sim = store.sim, m = sim.lastBeat;
      if (!m) return;                     // 最初の 1 拍が終わるまでは何もない
      this.beatSeen = sim.beatCount;
      if (newCycle || !store.cycle) this.syncCycle();

      var e = sim.e, rel = this.relations(), b = {}, k;
      // docs/ARCHITECTURE.md 1.4 の項目を同じ名前で全部載せる（wave・valveT なども）
      for (k in m) b[k] = m[k];
      // docs/UI.md 6 章の名前（重なるものはこちらの意味を優先する）
      b.co = m.coNative; b.flow = m.flow; b.sv = m.svTotal;
      b.lap = m.pla; b.papSys = m.pasys; b.papDia = m.padia; b.papMean = m.pam;
      b.lvV = m.lvV || (m.wave && m.wave.vLv); b.lvP = m.lvP || (m.wave && m.wave.pLv);
      b.rvV = m.rvV || (m.wave && m.wave.vRv); b.rvP = m.rvP || (m.wave && m.wave.pRv);
      b.lvRel = rel.lv; b.rvRel = rel.rv;
      b.vent = e.vent; b.beatIndex = sim.beatCount;
      if (!fin(b.cpp)) b.cpp = m.dbp - m.edp;   // 冠灌流圧の目安（大動脈拡張期圧 − 左室拡張末期圧）
      // 平均循環充満圧（計算が関数で出す。あれば拍の集計に載せる）
      if (typeof sim.meanFillingPressure === 'function') {
        try { b.pmcf = sim.meanFillingPressure(); } catch (err) { /* 無ければ出さない */ }
      }

      store.avg = this.average();
      this.syncOxygen();
      var o = store.o2;
      b.cao2 = o.cao2; b.do2 = o.do2; b.vo2 = o.vo2; b.er = o.er; b.svo2 = o.svo2;
      store.beat = b;
      store.disp = this.display(b, store.avg);
    },

    /* 呼吸 1 周期ぶんの平均（store.avg。docs/UI.md「数値の帯の平均」）。
     * 直近 N 拍（N ＝ store.cycle.beats。無呼吸では 1 拍、換気中は呼吸 1 周期ぶんの拍）を拍ごとに平均し直す。
     * キーと単位は store.cycle と同じ。周期が閉じた拍では store.cycle と同じ値になる。
     *   時間の平均（圧・流量・容量）：拍の長さ T で重みをつけた平均（周期平均と同じ積分の比）
     *   拍の値（収縮期・拡張期・1 回拍出量・拡張末期容量など）：拍の単純平均（周期平均と同じ）
     *   心拍数：60 × 拍数 ÷ 窓の長さ。心筋の需給：窓の中の和と、和どうしの比
     *   拍の記録から作れないもの（脈圧変動・cycle.steady・反射の出力など）：store.cycle の値をそのまま */
    average: function () {
      var c = store.cycle;
      if (!c) return null;
      var a = {}, k, i, j;
      for (k in c) a[k] = c[k];
      var n = Math.max(1, c.beats | 0), r = this.ring.slice(-n);
      n = r.length;
      if (!n) return a;
      var TW = AVG_TIME, MEAN = AVG_MEAN, SUM = AVG_SUM;
      var sT = 0, tw = {}, mean = {}, sum = {}, q = {}, vm = null, vs = 0, ib = 0;
      for (k in TW) tw[k] = 0;
      for (k in MEAN) mean[k] = 0;
      for (k in SUM) sum[k] = 0;
      for (i = 0; i < n; i++) {
        var m = r[i], T = m.T > 0 ? m.T : 0;
        sT += T;
        for (k in TW) tw[k] += (fin(m[TW[k]]) ? m[TW[k]] : 0) * T;
        for (k in MEAN) mean[k] += fin(m[MEAN[k]]) ? m[MEAN[k]] : 0;
        for (k in SUM) sum[k] += fin(m[SUM[k]]) ? m[SUM[k]] : 0;
        for (k in m.qMean) q[k] = (q[k] || 0) + (fin(m.qMean[k]) ? m.qMean[k] : 0) * T;
        if (m.vMean) {
          if (!vm) { vm = []; for (j = 0; j < m.vMean.length; j++) vm.push(0); }
          for (j = 0; j < m.vMean.length; j++) vm[j] += m.vMean[j] * T;
        }
        vs += (m.vsept && fin(m.vsept.mean) ? m.vsept.mean : 0) * T;
        ib += (fin(m.iabpMean) ? m.iabpMean : 0) * T;
      }
      if (!(sT > 0)) return a;
      for (k in TW) a[k] = tw[k] / sT;
      for (k in MEAN) a[k] = mean[k] / n;
      for (k in SUM) a[k] = sum[k];
      a.map = a.pas;
      a.qMean = {};
      for (k in q) a.qMean[k] = q[k] / sT;
      if (vm) { a.vMean = vm.map(function (v) { return v / sT; }); }
      a.vsept = vs / sT; a.iabp = ib / sT;
      a.t = r[n - 1].t; a.dur = sT; a.beats = n;
      a.hr = 60 * n / sT;
      var Q = a.qMean;
      a.co = fin(Q.pul) ? Q.pul * 60 / 1000 : c.co;
      a.flow = fin(Q.sys) ? Q.sys * 60 / 1000 : c.flow;
      a.ecmo = fin(Q.ecmo) ? Q.ecmo * 60 / 1000 : c.ecmo;
      a.lvad = fin(Q.lvad) ? Q.lvad * 60 / 1000 : c.lvad;
      var I = this.Sim.IDX;
      if (a.vMean && I) {
        a.vHeart = a.vMean[I.LV] + a.vMean[I.LA] + a.vMean[I.RV] + a.vMean[I.RA];
        a.vVasc = a.vMean[I.AS] + a.vMean[I.VS] + a.vMean[I.AP] + a.vMean[I.VP];
      }
      a.rapMean = Q.pul > 1e-6 ? (a.pap - a.pvp) / Q.pul : c.rapMean;
      /* 弁の集計も窓の中でまとめ直す（数値の一覧の逆流量・逆流率・平均圧較差が、帯と同じ「呼吸 1 周期ぶん」になる）。
       *   順流・逆流：拍の単純平均（mL/拍）
       *   逆流率：窓の中の逆流の和 ÷ 順流の和（拍ごとの比の平均にしない。呼吸で順流が拍ごとに動く右心系で差が出る）
       *   平均圧較差：順方向に流れていた時間で重みをつけた平均 */
      var VK = ['av', 'mv', 'tv', 'pv'], vacc = null;
      for (i = 0; i < n; i++) {
        var vv = r[i].valves;
        if (!vv) continue;
        if (!vacc) { vacc = {}; for (j = 0; j < VK.length; j++) vacc[VK[j]] = { fwd: 0, reg: 0, g: 0, t: 0, n: 0 }; }
        for (j = 0; j < VK.length; j++) {
          var x = vv[VK[j]], acc = vacc[VK[j]];
          if (!x) continue;
          acc.fwd += fin(x.fwd) ? x.fwd : 0; acc.reg += fin(x.reg) ? x.reg : 0;
          if (fin(x.meanGrad) && fin(x.tFwd) && x.tFwd > 0) { acc.g += x.meanGrad * x.tFwd; acc.t += x.tFwd; }
          acc.n++;
        }
      }
      if (vacc) {
        a.valves = {};
        for (j = 0; j < VK.length; j++) {
          var ac = vacc[VK[j]];
          if (!ac.n) continue;
          a.valves[VK[j]] = {
            fwd: ac.fwd / ac.n, reg: ac.reg / ac.n, net: (ac.fwd - ac.reg) / ac.n,
            regFrac: ac.fwd > 1e-9 ? Math.min(1, Math.max(0, ac.reg / ac.fwd)) : 0,
            meanGrad: ac.t > 1e-9 ? ac.g / ac.t : 0, tFwd: ac.t / ac.n
          };
        }
      }
      a.dptiSpti = a.spti > 1e-6 ? a.dpti / a.spti : null;
      a.rvSupplyDemand = a.rvDemand > 1e-6 ? a.rvSupply / a.rvDemand : null;
      a.sevr = a.dptiSpti; a.rvSupplyRatio = a.rvSupplyDemand;
      return a;
    },

    /* 数値の帯・すべての数値・症例の表・記録の比較が読む「表示の拍」（store.disp）。
     * store.beat（拍ごとの値。図が使う）を下敷きにして、平均できる量を store.avg の値に置き換えたもの。
     * 名前は store.beat と同じ（docs/UI.md 6 章）。 */
    display: function (b, a) {
      var d = Object.create(b);
      if (!a) return d;
      d.sbp = a.sbp; d.dbp = a.dbp; d.map = a.map; d.pp = a.sbp - a.dbp; d.hr = a.hr;
      d.co = a.co; d.flow = a.flow; d.sv = a.sv; d.svTotal = a.sv;
      d.cvp = a.rap; d.raPos = a.raPos; d.lap = a.lap; d.pla = a.lap;
      d.papMean = a.pap; d.pam = a.pap; d.pap = a.pap; d.papSys = a.papSys; d.papDia = a.papDia;
      d.pasys = a.papSys; d.padia = a.papDia;
      d.pvp = a.pvp; d.pvs = a.pvs; d.pit = a.pit; d.pperi = a.pperi;
      d.edv = a.edv; d.esv = a.esv; d.ef = a.ef; d.edp = a.edp;
      d.svFwd = a.svFwd; d.regAo = a.regAo; d.regMv = a.regMv; d.regTv = a.regTv;
      d.svr = a.flow > 0.05 ? (a.map - a.rap) / a.flow * 80 : 0;
      d.pvr = a.co > 0.05 ? (a.pap - a.lap) / a.co * 80 : 0;
      d.cpp = a.dbp - a.edp;
      d.dpti = a.dpti; d.spti = a.spti; d.dptiSpti = a.dptiSpti; d.sevr = a.sevr;
      d.rvSupply = a.rvSupply; d.rvDemand = a.rvDemand;
      d.rvSupplyDemand = a.rvSupplyDemand; d.rvSupplyRatio = a.rvSupplyRatio;
      d.ppv = a.ppv; d.svv = a.svv;
      if (a.valves) d.valves = a.valves;      // 逆流量・逆流率・平均圧較差も呼吸 1 周期ぶん（逆流率は和どうしの比）
      d.averaged = true;
      return d;
    },

    // 周期平均（sim.cycle）・換気（sim.vent）・循環平衡（store.eq）
    syncCycle: function () {
      var sim = store.sim, Eq = this.Eq, eq = store.eq;
      this.cycleSeen = sim.cycleCount;
      if (!sim.cycle) return;
      store.cycle = copyDeep(sim.cycle);
      store.vent = sim.vent ? copyDeep(sim.vent) : null;
      if (Eq) {
        try {
          eq.point = Eq.point(sim);
          eq.surface = Eq.surface(sim);
          eq.guyton = Eq.guyton2d(sim);
        } catch (err) {
          if (window.console) console.warn('[eq] ' + (err && err.message || err));
        }
        if (eq.point && fin(eq.point.rap) && fin(eq.point.co)) {
          eq.trail.push({ rap: eq.point.rap, lap: eq.point.lap, co: eq.point.co, beat: sim.beatCount });
          if (eq.trail.length > TRAIL_MAX) eq.trail.splice(0, eq.trail.length - TRAIL_MAX);
        }
      }
      store.steady = this.steady();
      if (this.settleRun) store.steady.settling = false;     // 落ち着かせている最中は、ボタンの進み具合で見せる
      // 計算が立て直しや丸めをしたときの知らせ（計算が sim.warnings を持つようになれば、そのまま画面に出る）
      store.warnings = (sim.warnings && sim.warnings.length) ? sim.warnings.slice() : null;
      this.watchReflex();
    },

    // 酸素の需給：HemoO2.compute(全身への流量, 入力) に入力を足したもの（store.o2）
    oxygenInput: function () { return this.state().o2; },
    syncOxygen: function () {
      var o = this.oxygenInput(), O2 = EXT.o2();
      // 数値の帯と同じ時点の量にそろえる：呼吸 1 周期ぶんの平均（store.avg）の流量と心筋の需給を使う
      var a = store.avg || store.cycle;
      var flow = a && fin(a.flow) ? a.flow : (store.sim.lastBeat ? store.sim.lastBeat.flow : 0);
      var r = null;
      if (O2) {
        try {
          r = O2.compute(flow, {
            hb: o.hb, sao2: o.sao2, vo2: o.vo2,
            // 心筋の需給（周期の値。拍ごとの値は収縮期の短い拍で null になる）
            dptiSpti: a && fin(a.dptiSpti) ? a.dptiSpti : undefined
          });
        } catch (err) { r = null; }
      }
      if (!r) {
        // 酸素の計算が無いとき：Fick の式だけの仮の値
        var cao2 = 1.34 * o.hb * (o.sao2 / 100), do2 = flow * cao2 * 10;
        var er = do2 > 0 ? u.clamp(o.vo2 / do2, 0, 1) : 1;
        r = { cao2: cao2, do2: do2, vo2: o.vo2, vo2Demand: o.vo2, er: er, svo2: u.clamp((o.sao2 / 100) * (1 - er) * 100, 0, 100), flow: flow, provisional: true };
      }
      r.hb = o.hb; r.sao2 = o.sao2; r.vo2Demand = r.vo2Demand != null ? r.vo2Demand : o.vo2;
      r.input = { hb: o.hb, sao2: o.sao2, vo2: o.vo2 };
      store.o2 = r;
    },
    // 酸素の入力を変えたとき（拍を待たずに数値を合わせる）。「いまの状態」にも書く。
    setOxygen: function (key, value) {
      var o = {};
      o[key] = value;
      this.Apply.applyO2(this.state(), o);
      this.syncOxygen();
      var b = store.beat, o = store.o2;
      if (b) { b.cao2 = o.cao2; b.do2 = o.do2; b.vo2 = o.vo2; b.er = o.er; b.svo2 = o.svo2; }
    },

    /* 落ち着くまで進める（docs/UI.md「落ち着かせ方」）。判定は計算の sim.settleJob（Node の sim.settle() と同じ）。
     * 画面を固めないよう、1 コマに SETTLE_MS ミリ秒ずつ進める。進み具合は job.ratio（0〜1）。
     * 途中で別の操作（つまみ・病態・介入・基準に戻す・一時停止の解除・1 拍進める）があれば cancelSettle でやめる。
     *   o.onTick()          1 コマ進めるたび
     *   o.onDone(info)      終わったとき（info ＝ sim.settleInfo ＋ ms：押してから終わるまでの実時間）
     *   o.onCancel()        やめたとき */
    // ステップごとの記録（波形・拍）を、settleJob が直接呼ぶ sim.step にも付ける（終わったら外す）
    hookSteps: function (sim) {
      var self = this, base = Object.getPrototypeOf(sim).step;
      sim.step = function (dt) { base.call(this, dt); self.onStep(); };
      return function () { delete sim.step; };
    },
    afterSteps: function () {
      var sim = store.sim;
      if (sim.fault) this.onFault(sim.fault);
      if (sim.beatCount !== this.beatSeen) this.sync(sim.cycleCount !== this.cycleSeen);
    },
    /* その場で最後まで（起動・基準に戻す。控えから作り直した直後は数拍で終わる）。
     * 落ち着くのが呼吸 1 周期より早いと、計算の換気のまとめ（sim.vent）がまだ作られていないことがある
     * （呼吸周期が閉じたときに作られる）ので、そのときは呼吸 1 周期ぶんだけ足して進める。 */
    settleNow: function () {
      var sim = store.sim, unhook = this.hookSteps(sim);
      try { sim.settleJob({ dt: DT }).step(); } finally { unhook(); }
      if (!sim.vent) {
        var rr = sim.e && fin(sim.e.rr) && sim.e.rr > 0 ? sim.e.rr : 12, guard = Math.ceil(60 / rr / DT) + 200;
        unhook = this.hookSteps(sim);
        try { while (!sim.vent && guard-- > 0) sim.step(DT); } finally { unhook(); }
      }
      this.untouch();
      this.sync(true);
      return sim.settleInfo;
    },
    settle: function (o) {
      o = o || {};
      this.cancelSettle();
      var self = this, sim = store.sim, t0 = now();
      var job = sim.settleJob({ dt: DT });
      var run = this.settleRun = { job: job, o: o, sim: sim, t0: t0, frames: 0, maxChunk: 0 };
      var label = '落ち着くまで進めています';
      this.settleBusy = { label: label, ratio: 0, kind: 'settle' };
      this.syncBusy();
      function chunk() {
        if (self.settleRun !== run) return;                     // やめた・別の仕事に替わった
        if (store.sim !== sim) { self.cancelSettle(); return; }
        var c0 = now(), unhook = self.hookSteps(sim);
        try { job.step(SETTLE_MS); } finally { unhook(); }
        self.afterSteps();
        run.frames++;
        run.maxChunk = Math.max(run.maxChunk, now() - c0);
        if (!job.done) {
          self.settleBusy = { label: label, ratio: job.ratio, kind: 'settle', beats: job.beats, maxBeats: job.maxBeats };
          self.syncBusy();
          if (o.onTick) o.onTick(job);
          requestAnimationFrame(chunk);
          return;
        }
        self.settleRun = null;
        self.settleBusy = null;
        self.untouch();
        store.steady = self.steady();
        var info = {}, k, si = sim.settleInfo || {};
        for (k in si) info[k] = si[k];
        info.ms = now() - t0; info.frames = run.frames; info.maxChunk = run.maxChunk; info.maxBeats = job.maxBeats;
        self.lastSettle = info;
        self.syncBusy();
        if (o.onDone) o.onDone(info);
      }
      requestAnimationFrame(chunk);
      return job;
    },
    cancelSettle: function () {
      var run = this.settleRun;
      if (!run) return false;
      this.settleRun = null;
      this.settleBusy = null;
      this.syncBusy();
      if (run.o.onCancel) run.o.onCancel();
      return true;
    },
    settling: function () { return !!this.settleRun; },

    // store.busy：落ち着くまで進めている最中はそちら、そうでなければ曲線の計算
    syncBusy: function () {
      var c = store.eq && store.eq.curve;
      store.busy = this.settleBusy || (c && c.pending && this.curveRun
        ? { label: '統合心拍出量曲線を計算しています', ratio: this.curveRun.done / Math.max(1, this.curveRun.n), kind: 'curve' }
        : null);
      store.emit('busy');
    },

    stepBeat: function () {
      this.cancelSettle();
      var sim = store.sim, start = sim.beatCount, guard = 0;
      while (sim.beatCount === start && guard++ < 6000) this.advance(DT);
      this.advance(DT);
    },

    // 記録（スナップショット）に残す中身（docs/UI.md 8 章）
    capture: function () {
      var b = store.beat, c = copyDeep(b), eq = store.eq, cur = eq.curve;
      // lvV などは wave の配列を指す別名。写したあとも同じ配列を指すようにする
      if (c.wave) { c.lvV = c.wave.vLv; c.lvP = c.wave.pLv; c.rvV = c.wave.vRv; c.rvP = c.wave.pRv; }
      var p = {}, sp = store.sim.p, k;
      for (k in sp) p[k] = sp[k];
      return {
        beat: c, params: p,
        eq: {
          point: copyDeep(eq.point), surface: eq.surface, guyton: eq.guyton,
          curve: cur && !cur.pending && cur.points.length ? { points: copyDeep(cur.points) } : null
        },
        cycle: copyDeep(store.cycle), o2: copyDeep(store.o2), vent: copyDeep(store.vent),
        // 数値の帯・比較の表が読む「表示の拍」と平均（store.disp・store.avg と同じ形。拍ごとの図は beat を読む）
        disp: plainDisp(store.disp), avg: copyDeep(store.avg)
      };
    },

    /* ---- 統合心拍出量曲線 ----
     * 画面を止めないよう、別スレッド（js/worker.js）か、1 点ずつ手の空いたときに計算する。
     * どちらの経路でも、同じ snapshot から 1 点ずつ計算する（Worker は HemoEq.sweep(snapshot, { deltas: [1 つ] })、
     * 画面側は同じ計算を HemoEq.sweepSteps で 30 ミリ秒前後に小分けしたもの）ので、結果は同じになる（点の数も値も）。
     * つまみを続けて動かしたときは、手が止まってから delay ミリ秒後に 1 回だけ計算する（古い依頼は id で捨てる）。
     * 計算し直しているあいだ store.eq.curve.pending が true で、points は前の曲線のまま。 */
    requestCurve: function (delay) {
      var self = this, cur = store.eq.curve;
      if (!cur.pending) { cur.pending = true; store.curveInfo.pending = true; store.emit('curve'); }
      if (this.curveTimer) clearTimeout(this.curveTimer);
      this.curveTimer = null;
      if (delay > 0) this.curveTimer = setTimeout(function () { self.curveTimer = null; self.startCurve(); }, delay);
      else this.startCurve();
    },

    startCurve: function () {
      var self = this, Eq = this.Eq, sim = store.sim, job = ++this.curveJob, t0 = now();
      var info = store.curveInfo;
      if (!Eq) { this.finishCurve(job, null, '曲線を求める計算（js/equilibrium.js）が読み込まれていません', t0); return; }
      var snap = sim.snapshot(), e = sim.e;
      var deltas = (Eq.DEFAULT_DELTAS || [-1400, -1100, -800, -550, -350, -180, 0, 200, 450, 750, 1150, 1800]).filter(function (d) {
        return d === 0 || e.tbv + d - e.vu >= SBV_FLOOR;
      });
      var run = this.curveRun = { job: job, n: deltas.length, done: 0, results: new Array(deltas.length), compute: 0, maxBlock: 0, via: {}, reflex: this.reflexSnapshot() };
      info.pending = true;
      this.syncBusy();

      function next(i) {
        if (job !== self.curveJob) return;                // あとの依頼が来ていたら打ち切る
        if (i >= deltas.length) { self.finishCurve(job, run, null, t0); return; }
        if (self.useWorker()) self.pointOnWorker(job, i, snap, deltas[i], function (res, err) { took(i, res, err, 'worker'); });
        else idle(function () { self.pointOnMain(job, i, snap, deltas[i], function (res, err) { took(i, res, err, 'main'); }); });
      }
      function took(i, res, err, via) {
        if (job !== self.curveJob) return;
        if (err) { self.finishCurve(job, null, err, t0); return; }
        run.results[i] = res.points || [];
        run.compute += res.ms || 0;
        run.via[via] = (run.via[via] || 0) + 1;
        run.done = i + 1;
        self.syncBusy();
        next(i + 1);
      }
      next(0);
    },

    // 画面側で 1 点（Worker が使えないとき）
    /* HemoEq.sweepSteps があれば、1 点を 30 ミリ秒前後の小分けで進める（1 回の停止を 30〜35 ミリ秒に抑える）。
     * 1 点ずつ同じ snapshot から始めるので、結果は Worker の経路（sweep を 1 点ずつ）と同じになる。 */
    pointOnMain: function (job, i, snap, d, cb) {
      if (job !== this.curveJob) return;
      var self = this, Eq = this.Eq, it, r, t0 = now();
      function block(ms) { if (self.curveRun && self.curveRun.job === job) self.curveRun.maxBlock = Math.max(self.curveRun.maxBlock, ms); }
      if (typeof Eq.sweepSteps !== 'function') {
        try { r = Eq.sweep(snap, { deltas: [d] }); } catch (err) { cb(null, String(err && err.message || err)); return; }
        block(now() - t0);
        cb({ points: r.points, ms: r.ms != null ? r.ms : now() - t0 });
        return;
      }
      try { it = Eq.sweepSteps(snap, { deltas: [d], chunkMs: CHUNK_MS }); } catch (err) { cb(null, String(err && err.message || err)); return; }
      block(now() - t0);
      function step() {
        if (job !== self.curveJob) return;
        var t1 = now();
        try { it.next(); } catch (err) { cb(null, String(err && err.message || err)); return; }
        block(now() - t1);
        if (!it.done) { idle(step); return; }
        cb({ points: it.points, ms: it.ms != null ? it.ms : now() - t0 });
      }
      idle(step);
    },

    // Worker で 1 点。応答が来なければ、Worker を捨てて画面側で同じ点を計算する。
    pointOnWorker: function (job, i, snap, d, cb) {
      var self = this, w = this.worker, id = job + ':' + i, settled = false;
      function fallback() {
        if (settled) return;
        settled = true;
        if (job !== self.curveJob) return;     // 打ち切った依頼の待ち時間切れは、Worker のせいではない
        self.dropWorker(w);
        idle(function () { self.pointOnMain(job, i, snap, d, cb); });
      }
      var timer = setTimeout(fallback, POINT_TIMEOUT);
      w.onmessage = function (ev) {
        var m = ev.data || {};
        if (m.id !== id || settled) return;
        settled = true;
        clearTimeout(timer);
        if (m.ok) cb({ points: m.points, ms: m.ms });
        else cb(null, m.error || '曲線の計算に失敗しました');
      };
      w.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); clearTimeout(timer); fallback(); };
      try { w.postMessage({ type: 'sweep', id: id, snapshot: snap, opts: { deltas: [d] } }); }
      catch (err) { clearTimeout(timer); fallback(); }
    },

    // 記録するときに計算し直しの最中なら、待たずにすぐ始めて、その依頼の番号を返す（届いたら記録に入れる）
    pinCurve: function () {
      if (!store.eq.curve.pending) return null;
      if (this.curveTimer || !this.curveRun) this.requestCurve(0);
      return this.curveJob;
    },

    finishCurve: function (job, run, err, t0) {
      if (job !== this.curveJob) return;
      var info = store.curveInfo, eq = store.eq, cur = eq.curve;
      this.curveRun = null;
      var points = [];
      if (run) run.results.forEach(function (list) { (list || []).forEach(function (p) { if (p) points.push(p); }); });
      points.sort(function (a, b) { return a.dv - b.dv; });
      info.pending = false;
      info.wall = Math.round(now() - t0);
      if (err || !points.length) {
        info.error = err ? String(err) : '曲線の点が得られませんでした';
        cur.pending = false;
        if (window.console) console.warn('[curve] ' + info.error);
      } else {
        info.error = null;
        info.ms = Math.round(run.compute);
        info.via = run.via.worker && !run.via.main ? 'worker' : (run.via.main && !run.via.worker ? 'main' : 'worker+main');
        info.maxBlock = Math.round(run.maxBlock);
        info.stamp++;
        eq.curve = { points: points, pending: false, ms: info.ms, stamp: info.stamp, via: info.via };
        store.curve = points.map(normPoint).sort(function (a, b) { return a.rap - b.rap; });
        this.curveAt = now();
        this.curveReflex = run.reflex;
        // 計算し直しの最中に記録したものには、届いた時点で入れる
        store.snapshots.forEach(function (s) {
          if (s.curveJob === job) {
            s.curve = store.curve.slice();
            if (s.eq) s.eq.curve = { points: copyDeep(points) };
            s.curveJob = null;
          }
        });
      }
      this.syncBusy();
      store.emit('curve');
      ui.draw(true);
    },

    /* 反射の出力（成分ごと）。計算の担当が成分ごとに応答の速さを分けたので、sim.s 1 つでは見張れない。
     * docs/ARCHITECTURE.md 1.9 の 4 つの倍率・加算を見る。 */
    reflexSnapshot: function () {
      var sim = store.sim;
      if (typeof sim.reflexOutputs !== 'function') return null;
      var r;
      try { r = sim.reflexOutputs(); } catch (err) { return null; }
      if (!r) return null;
      return { hrMul: r.hrMul, rasMul: r.rasMul, eesMul: r.eesMul, vuAdd: r.vuAdd };
    },

    // 反射が入っていると「いま効いている値」が動き続けるので、反射の出力が動いたら曲線を求め直す
    watchReflex: function () {
      var sim = store.sim, a = this.curveReflex, b = this.reflexSnapshot();
      // 落ち着かせている最中は求め直さない（終わったときに 1 回求める）
      if (!sim.p.reflex || store.eq.curve.pending || !a || !b || this.settleRun) return;
      // 倍率は 0.03（3%）、無負荷血液量への加算は 20 mL を「目立って動いた」とみなす
      var moved = Math.abs(b.hrMul - a.hrMul) > 0.03 || Math.abs(b.rasMul - a.rasMul) > 0.03
        || Math.abs(b.eesMul - a.eesMul) > 0.03 || Math.abs(b.vuAdd - a.vuAdd) > 20;
      if (moved && now() - (this.curveAt || 0) > 3000) this.requestCurve(0);
    },

    useWorker: function () {
      if (this.worker !== undefined) return !!this.worker;
      this.worker = null;
      if (!window.Worker || location.protocol === 'file:') return false;   // file:// では Worker を作れない
      try { this.worker = new Worker('js/worker.js'); } catch (err) { this.worker = null; }
      return !!this.worker;
    },
    dropWorker: function (w) {
      try { if (w) w.terminate(); } catch (err) { /* 止められなくても先へ進む */ }
      if (this.worker === w) this.worker = null;
    },

    // 瞬間の値（ループを回る点など。docs/UI.md 2 章と CONTRACT の 1 章）
    now: function () {
      var sim = store.sim, I = this.Sim.IDX;
      return {
        t: sim.t, V: sim.V, P: sim.P, I: I, pit: sim.pit, pperi: sim.pperi,
        Q: sim.Q, VL: sim.VL, paw: sim.paw, palv: sim.palv, ev: sim.ev, ea: sim.ea,
        tc: sim.tc, T: sim.T, tResp: sim.tResp, rapEff: sim.rapEff, vsept: sim.vsept
      };
    },

    // 内部の値のタブに出すもの
    internals: function () {
      var sim = store.sim, I = this.Sim.IDX, V = sim.V, e = sim.e;
      return {
        volumes: [
          ['左室', V[I.LV]], ['左房', V[I.LA]], ['右室', V[I.RV]], ['右房', V[I.RA]],
          ['体動脈', V[I.AS]], ['体静脈（負荷分）', V[I.VS]], ['肺動脈', V[I.AP]], ['肺静脈', V[I.VP]]
        ],
        vu: e.vu, tbv: e.tbv, reflex: sim.s, hr: e.hr, eesLv: e.eesLv, svr: e.ras * 1333,
        residual: store.eq.surface ? store.eq.surface.residual : NaN,
        W: store.eq.surface ? store.eq.surface.W : NaN,
        volLeak: sim.volLeak
      };
    }
  };

  // 表示の拍（store.beat を下敷きにしたもの）から、平均で置き換えた値だけを素のオブジェクトに写す
  function plainDisp(d) {
    if (!d) return null;
    var o = {}, k;
    for (k in d) if (Object.prototype.hasOwnProperty.call(d, k)) o[k] = copyDeep(d[k]);
    return o;
  }

  function normPoint(p) {
    var o = {}, k;
    for (k in p) o[k] = p[k];
    if (o.co == null) o.co = o.flow;
    if (o.flow == null) o.flow = o.co;
    return o;
  }

  ui.engine = engine;
})();
