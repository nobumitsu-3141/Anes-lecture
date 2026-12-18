/* 循環シミュレーター 第 2 版：画面の中心（状態・図の登録・外への約束・描画の繰り返し・起動）
 *
 * 画面の制御は 7 つのファイルに分けてある（読み込みの順もこのとおり）。
 *   js/app.js           この文書。状態（store）、図の登録、HemoApp（外への約束）、描画の繰り返し、起動
 *   js/app-engine.js    計算に触る薄い層（engine）。sim の形を知っているのはここだけ
 *   js/app-data.js      定義のデータ（つまみ・病態・介入・数値の帯・すべての数値の表・入力の枠）
 *   js/app-shell.js     画面の殻（ダイアログ、報せ、メニュー、書き出し、配色と好み、数値の帯、上の帯、引き出し、キー）
 *   js/app-panels.js    図の舞台（パネル、図に渡す env、ポインター・キー操作の受け渡し、毎コマの描画）
 *   js/app-controls.js  操作の欄の中身（つまみ、病態と介入、症例、酸素）
 *   js/app-patient.js   操作の欄の「数値から始める」（入力・求め方の注釈・合わせ込み・結果）
 * ファイルどうしは HemoApp._ui（内部用。図のモジュールからは使わない）でつながる。
 *
 * 約束の詳細は docs/UI.md。
 */
(function () {
  'use strict';

  /* ---------- 小さな道具（ほかのファイルも ui.util から使う） ---------- */

  var util = {
    $: function (id) { return document.getElementById(id); },
    el: function (tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    },
    clear: function (node) { while (node.firstChild) node.removeChild(node.firstChild); },
    clamp: function (v, a, b) { return v < a ? a : (v > b ? b : v); },
    // 数値の文字列。丸めた結果が 0 になるときは負の符号を付けない（「-0.0」と出さない）
    f: function (x, d) {
      var t = (isFinite(x) ? x : 0).toFixed(d == null ? 0 : d);
      return /^-0(\.0*)?$/.test(t) ? t.slice(1) : t;
    },
    svg: function (tag) { return document.createElementNS('http://www.w3.org/2000/svg', tag); }
  };

  // 閲覧環境が <html data-theme> を付けて開いたときの値。「自動」ではこれを残す（消さない）。
  var hostTheme = document.documentElement.getAttribute('data-theme');

  /* ---------- 1. 状態（store） ---------- */

  var WAVE_N = 2400;        // 5 ミリ秒ごとに 12 秒ぶん
  function makeWaves() {
    var keys = ['t', 'pas', 'plv', 'pla', 'pap', 'prv', 'pra', 'pit', 'paw'], w = { keys: keys, n: 0, i: 0, N: WAVE_N };
    for (var k = 0; k < keys.length; k++) w[keys[k]] = new Float32Array(WAVE_N);
    return w;
  }

  var store = {
    sim: null,                 // 計算の本体（engine 以外からは触らない）
    beat: null,                // 直近の拍の集計（docs/UI.md 6 章の名前）
    cycle: null,               // 周期平均（換気中は呼吸 1 周期。docs/UI.md 6 章）
    avg: null,                 // 呼吸 1 周期ぶんの平均を拍ごとに更新したもの（store.cycle と同じキー。docs/UI.md 6 章）
    disp: null,                // 数値の帯・表が読む「表示の拍」（store.beat の名前で、平均できる量を avg に置き換えたもの）
    vent: null,                // 換気の表示用（peak・plateau・peepI・driving など）
    o2: null,                  // 酸素の需給（入力つき）
    eq: null,                  // 循環平衡 { point, surface, curve, guyton, trail, measured }
    waves: makeWaves(),        // 波形の記録（リングバッファ）
    history: [],               // 拍ごとの履歴（最大 900 拍）
    marks: [],                 // 操作の印 { beat, text }
    changedAt: null,           // 最後に操作した時刻（計算の中の秒）。直後の数周期を「変化の途中」とするため
    snapshots: [],             // 記録（最大 3 つ）
    scenario: { base: '正常', adjusted: false },
    running: true,
    speed: 1,
    busy: null,                // 重い計算の進み具合 { label, ratio }
    fault: null,
    curve: null,               // 心機能（統合心拍出量）曲線の点 [{ rap, co, flow }, ...]。届くまでは null
    curveInfo: { pending: false, stamp: 0, ms: 0, error: null },
    prefs: { theme: 'auto', layout: 4, panels: ['lv-loop', 'eq3d', 'waves', 'schematic'], lecture: false },
    prefsSaved: {},            // localStorage に残っていた項目（既定を選ぶときに使う）
    viewOpts: {},              // 図ごとの小さな操作の状態
    mobilePanel: 0,            // スマートフォンで表示中のパネル
    _subs: []
  };
  // 状態の変化の知らせ（what：'busy' 'curve' 'beat' 'snapshots' 'params' 'theme'）
  store.on = function (fn) { store._subs.push(fn); return fn; };
  store.emit = function (what) { for (var i = 0; i < store._subs.length; i++) store._subs[i](what, store); };
  store.snapColor = function (i) { return ['--s-a', '--s-b', '--s-c'][i % 3]; };

  /* ---------- 2. 図モジュールの登録 ---------- */

  var views = [], viewById = {};
  // 同じ id の 2 回目の登録は無視する。ただし「準備中」（placeholder: true）は、本物があとから来たら置き換える。
  function registerView(def) {
    if (!def || !def.id) return;
    var old = viewById[def.id];
    if (old && !(old.placeholder && !def.placeholder)) return;
    def.kind = def.kind || 'canvas';
    def.group = def.group || 'その他';
    def.controls = def.controls || [];
    if (old) views[views.indexOf(old)] = def; else views.push(def);
    viewById[def.id] = def;
    var o = store.viewOpts[def.id] || (store.viewOpts[def.id] = {});
    def.controls.forEach(function (c) { if (o[c.id] === undefined) o[c.id] = c.value; });
    if (ui.booted && ui.panels) ui.panels.onViewsChanged();
  }

  /* ---------- 3. 内部のつながり ---------- */

  var ui = {
    util: util,
    store: store,
    views: views,
    viewById: viewById,
    hostTheme: hostTheme,
    booted: false,
    engine: null,      // js/app-engine.js が入れる
    data: null,        // js/app-data.js が入れる
    shell: null,       // js/app-shell.js が入れる
    panels: null,      // js/app-panels.js が入れる
    controls: null,    // js/app-controls.js が入れる
    patient: null      // js/app-patient.js が入れる
  };

  /* ---------- 4. 外へ出す約束（図モジュールと内容のモジュールが使う） ---------- */

  function changed(mark) { ui.controls.syncKnobs(); ui.shell.syncTopbar(); ui.controls.onParamChange(mark || null); }

  var api = {
    _ui: ui,                     // 内部用（app-*.js どうしのつながり）。図のモジュールからは使わない
    store: store,
    get engine() { return ui.engine; },
    registerView: registerView,
    views: function () { return views.slice(); },
    view: function (id) { return viewById[id]; },
    set: function (key, value) { ui.engine.set(key, value); changed(); },
    setMod: function (name, mod) { ui.engine.setMod(name, mod); changed(); },
    // 値は画面の単位（つまみと同じ単位。内部の単位への換算は engine が行う）
    applyPreset: function (set, name) { ui.engine.applyPreset(set, name); changed(); },
    // 値は計算の内部の単位（js/patient.js の fit の結果をそのまま渡す）
    applyParams: function (params, name) { ui.engine.applyParams(params, name); changed(); },
    // 一時停止を解いたときは、落ち着かせている途中の仕事をやめる（実時間の再生に戻す）
    play: function (on) {
      if (on && !store.running) ui.engine.cancelSettle();
      store.running = !!on; loop.lastTs = 0; ui.shell.syncTopbar();
    },
    stepBeat: function () { ui.engine.stepBeat(); ui.shell.afterBeat(); draw(true); },
    settle: function (done) { ui.shell.settle(done); },
    snapshot: function () { ui.shell.takeSnapshot(); },
    toast: function (t) { ui.shell.toast(t); },
    dialog: function (o) { return ui.shell.openDialog(o); },
    // 落ち着くまで進めている最中は、次に描くコマまで待つ（図の動きの描き直しが計算の時間を食わないように）
    redraw: function () { if (ui.engine && ui.engine.settling()) loop.needDraw = true; else draw(true); },
    scenarioName: function () { return ui.shell.scenarioName(); },
    // 心機能（統合心拍出量）曲線の点 [{ rap, co, flow }, ...]（mmHg、L/分）。まだ届いていなければ null。
    curve: function () { if (!store.curve && !store.curveInfo.pending) ui.engine.requestCurve(0); return store.curve; },
    requestCurve: function () { ui.engine.requestCurve(0); },
    colors: function () { return ui.shell.colors(); },
    waveAt: function (key, index) { return store.waves[key][index]; },
    // 波形のリングバッファを古い順にたどる
    eachWave: function (fn) {
      var w = store.waves, first = (w.i - w.n + w.N) % w.N, j, i;
      for (j = 0; j < w.n; j++) { i = (first + j) % w.N; if (fn(i, j) === false) break; }
    }
  };
  window.HemoApp = api;

  /* ---------- 5. 描画の繰り返し ---------- */

  var loop = { lastTs: 0, needDraw: true };

  function draw(force) {
    if (force) loop.needDraw = true;
    if (!loop.needDraw || !ui.booted) return;
    loop.needDraw = false;
    ui.panels.drawAll(!!force);
  }

  function tick(ts) {
    if (ui.engine.settling()) {
      // 落ち着くまで進めている最中は、その仕事だけが計算を進める（ここでは進めない）。
      // 図は 3 コマに 1 回描き直す（描く時間を計算に回して、待ち時間を短くする。画面は止まって見えない）
      loop.settleFrame = (loop.settleFrame || 0) + 1;
      loop.needDraw = true;
      if (loop.settleFrame % 3) { loop.lastTs = ts; requestAnimationFrame(tick); return; }
    } else if (store.running && !document.hidden) {
      var dt = loop.lastTs ? Math.min((ts - loop.lastTs) / 1000, 0.05) : 0.016;
      if (ui.engine.advance(dt * store.speed)) ui.shell.afterBeat(true);
      loop.needDraw = true;
    }
    loop.lastTs = ts;
    draw();
    requestAnimationFrame(tick);
  }

  ui.draw = draw;
  ui.loop = loop;
  ui.api = api;

  /* ---------- 6. はじまり ---------- */

  /* ページの持ち越し：ページが新しい版に置き換わると、開いている人の画面は読み込み直される。
   * window.claude.hot があれば、いまの状態（つまみ・介入・病態と段階・酸素の入力・図の並び・症例の位置・記録 A・B・C の軽い形）を
   * 素の JSON で渡し、読み込み直したあとに戻す。無い環境（file:// など）では何もしない。
   * 「数値から始める」の入力した数値は入れない（保存しない約束）。 */
  function captureState() {
    var st = {};
    try {
      st = {
        v: 1,
        engine: ui.engine.capturePlain(),
        prefs: { layout: store.prefs.layout, panels: store.prefs.panels.slice(), lecture: !!store.prefs.lecture },
        controls: ui.controls.getState ? ui.controls.getState() : null,
        snaps: ui.shell.packSnapshots ? ui.shell.packSnapshots() : [],      // 記録 A・B・C（軽い形。docs/UI.md 12 章）
        tab: ui.controls.currentTab ? ui.controls.currentTab() : null,
        running: !!store.running,
        mobilePanel: store.mobilePanel
      };
    } catch (e) { st = {}; }
    return st;
  }

  function boot(data) {
    var sh = ui.shell, ct = ui.controls;
    data = (data && typeof data === 'object' && data.v === 1) ? data : null;
    sh.loadPrefs();
    if (data && data.prefs) {
      if ([1, 2, 4].indexOf(data.prefs.layout) >= 0) store.prefs.layout = data.prefs.layout;
      if (Array.isArray(data.prefs.panels)) store.prefs.panels = data.prefs.panels.filter(function (x) { return typeof x === 'string'; }).slice(0, 4);
    }
    sh.initTheme();
    ui.engine.start();
    if (data && data.engine) { try { ui.engine.restorePlain(data.engine); } catch (e) { /* 戻せなければ基準のまま */ } }
    if (data && typeof data.running === 'boolean') store.running = data.running;
    if (data && typeof data.mobilePanel === 'number') store.mobilePanel = data.mobilePanel;
    if (data && data.snaps) { try { sh.restoreSnapshots(data.snaps); } catch (e) { store.snapshots = []; } }
    ui.booted = true;

    sh.buildReadout();
    sh.buildTopbar();
    ct.buildControls();
    if (data && data.controls && ct.setState) { try { ct.setState(data.controls); } catch (e) { /* 無視 */ } }
    if (data && data.tab && ct.selectControlTab) { try { ct.selectControlTab(data.tab); } catch (e) { /* 無視 */ } }
    ui.panels.buildPanels();
    sh.syncTheme();
    sh.afterBeat();
    sh.syncTopbar();
    sh.syncDrawerTabs();
    sh.wireGlobal();
    ui.engine.requestCurve();

    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { ui.panels.fitHeads(); draw(true); });
    requestAnimationFrame(tick);
    window.__hemo = api;     // 自動テストと確認用
  }

  var started = false;
  function start(data) {
    if (started) return;
    started = true;
    boot(data);
  }
  function begin() {
    var hot = window.claude && window.claude.hot;
    if (hot && typeof hot.snapshot === 'function') {
      try { hot.snapshot(captureState); } catch (e) { /* 持ち越しは無くても動く */ }
    }
    if (hot && typeof hot.ready === 'function') {
      try { hot.ready(start); } catch (e) { start({}); }
      setTimeout(function () { start({}); }, 3000);     // 返事が来なければ、基準の状態で始める
    } else start((hot && hot.data) || {});
  }
  ui.captureState = captureState;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin);
  else setTimeout(begin, 0);
})();
