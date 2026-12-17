/* 循環シミュレーター 第 2 版：画面全体の制御
 *
 * 役割
 *   - 状態を 1 か所（HemoApp.store）に集める。図や操作の欄はそこを読み、変更は HemoApp に頼む。
 *   - 計算（sim）に触る場所を 1 つの薄い層（HemoApp.engine）に集める。計算の差し替えに備える。
 *   - 図モジュール（js/views/*.js）を HemoApp.registerView で受け取り、パネルに並べる。
 *
 * 約束の詳細は docs/UI.md。
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function f(x, d) { return (isFinite(x) ? x : 0).toFixed(d == null ? 0 : d); }

  /* ============================================================
     1. 状態（store）
     ============================================================ */

  var WAVE_N = 2400, WAVE_DT = 0.005;        // 5 ミリ秒ごとに 12 秒ぶん
  function makeWaves() {
    var keys = ['t', 'pas', 'plv', 'pla', 'pap', 'prv', 'pra', 'pit', 'paw'], w = { keys: keys, n: 0, i: 0, N: WAVE_N };
    for (var k = 0; k < keys.length; k++) w[keys[k]] = new Float32Array(WAVE_N);
    return w;
  }

  var store = {
    sim: null,                 // 計算の本体（engine 以外からは触らない）
    beat: null,                // 直近の拍の集計（下の 2 章でそろえた形）
    waves: makeWaves(),        // 波形の記録（リングバッファ）
    history: [],               // 拍ごとの履歴（最大 900 拍）
    marks: [],                 // 操作の印 { beat, text }
    snapshots: [],             // 記録（最大 3 つ）
    scenario: { base: '正常', adjusted: false },
    running: true,
    speed: 1,
    busy: null,                // 重い計算の進み具合 { label, ratio }
    fault: null,
    prefs: { theme: 'auto', layout: 4, panels: ['lv-loop', 'eq3d', 'waves', 'schematic'] },
    viewOpts: {},              // 図ごとの小さな操作の状態
    mobilePanel: 0,            // スマートフォンで表示中のパネル
    _subs: []
  };
  store.on = function (fn) { store._subs.push(fn); return fn; };
  store.emit = function (what) { for (var i = 0; i < store._subs.length; i++) store._subs[i](what, store); };
  store.snapColor = function (i) { return ['--s-a', '--s-b', '--s-c'][i % 3]; };

  /* ============================================================
     2. 計算に触る薄い層（engine）
        ここだけが sim の形を知る。第 2 版の計算に差し替えるときは、この章だけを直す。
     ============================================================ */

  var engine = {
    Sim: null,
    defaults: null,
    accum: 0,
    beatSeen: 0,

    start: function () {
      this.Sim = window.HemoSim;
      this.defaults = this.Sim.DEFAULTS;
      store.sim = new this.Sim();
      store.sim.settle(40);
      this.sync();
      this.advance(6);     // 波形の記録を満たしてから開く（空の殻で開かない）
    },

    params: function () { return store.sim.p; },
    effective: function () { return store.sim.e; },
    mods: function () { return store.sim.mods; },
    has: function (key) { return Object.prototype.hasOwnProperty.call(store.sim.p, key); },

    set: function (key, value) {
      store.sim.set(key, value);
      store.scenario.adjusted = true;
    },
    setMod: function (name, mod) { store.sim.setMod(name, mod); },

    // 病態：すべて基準に戻してから、その病態の値を当てる
    applyPreset: function (set, name) {
      var p = store.sim.p, k, keepReflex = p.reflex;
      for (k in this.defaults) p[k] = this.defaults[k];
      for (k in set) p[k] = set[k];
      p.reflex = keepReflex;
      store.sim.mods = {};
      store.scenario.base = name || '正常';
      store.scenario.adjusted = false;
      store.marks.push({ beat: store.sim.beatCount, text: name || '基準' });
    },

    resetAll: function () { this.applyPreset({}, '正常'); store.sim.p.reflex = 0; },

    // いまの状態をそのまま基準として採り直す（「数値から始める」から使う）
    applyParams: function (params, name) {
      var p = store.sim.p, k;
      for (k in params) if (Object.prototype.hasOwnProperty.call(p, k)) p[k] = params[k];
      store.scenario.base = name || '入力した数値に合わせた状態';
      store.scenario.adjusted = false;
      store.marks.push({ beat: store.sim.beatCount, text: store.scenario.base });
    },

    // 時間を進める。波形と履歴の記録もここで行う。
    advance: function (seconds) {
      var sim = store.sim, dt = 0.001, n = Math.round(seconds / dt), i;
      for (i = 0; i < n; i++) {
        sim.step(dt);
        this.accum += dt;
        if (this.accum >= WAVE_DT - 1e-9) { this.accum = 0; this.record(); }
      }
      if (sim.beatCount !== this.beatSeen) {
        this.beatSeen = sim.beatCount;
        this.sync();
        return true;
      }
      return false;
    },

    record: function () {
      var sim = store.sim, w = store.waves, P = sim.P, I = this.Sim.IDX, i = w.i;
      w.t[i] = sim.t;
      w.pas[i] = P[I.AS]; w.plv[i] = P[I.LV]; w.pla[i] = P[I.LA];
      w.pap[i] = P[I.AP]; w.prv[i] = P[I.RV]; w.pra[i] = P[I.RA];
      w.pit[i] = sim.pit;
      w.paw[i] = sim.paw != null ? sim.paw : NaN;     // 気道内圧は第 2 版の計算から
      w.i = (i + 1) % w.N;
      if (w.n < w.N) w.n++;
    },

    // 拍の集計を、画面と図が使う形にそろえる
    sync: function () {
      var m = store.sim.lastBeat;
      if (!m) return;
      var sim = store.sim, e = sim.e;
      var co = m.coNative, flow = m.flow;
      var b = {
        hr: m.hr, sbp: m.sbp, dbp: m.dbp, map: m.map, pp: m.pp,
        co: co, flow: flow, sv: m.svTotal, svFwd: m.svFwd, ef: m.ef,
        edv: m.edv, esv: m.esv, edp: m.edp, esp: m.esp,
        rvEdv: m.rvEdv, rvEsv: m.rvEsv, rvSv: m.rvSv, rvEf: m.rvEf, rvEsp: m.rvEsp,
        cvp: m.cvp, lap: m.pla, papSys: m.pasys, papDia: m.padia, papMean: m.pam,
        svr: m.svr, pvr: m.pvr, ea: m.ea, ees: m.ees, coupling: m.coupling,
        pit: m.pit, pperi: m.pperi, ppv: m.ppv, svv: m.svv,
        pmsfSys: m.pmsfSys, rvr: m.rvr, swLv: m.swLv, pva: m.pva,
        regAo: m.regAo, regMv: m.regMv, ecmo: m.ecmo, lvad: m.lvad,
        lvV: m.lvV, lvP: m.lvP, rvV: m.rvV, rvP: m.rvP,
        vent: e.vent, beatIndex: sim.beatCount
      };
      // 冠灌流圧の目安（大動脈拡張期圧 − 左室拡張末期圧）
      b.cpp = m.dbp - m.edp;
      // 酸素：第 2 版では js/oxygen.js に移す。いまは Fick の式だけの仮の計算。
      var ox = engine.oxygen(b);
      b.cao2 = ox.cao2; b.do2 = ox.do2; b.vo2 = ox.vo2; b.er = ox.er; b.svo2 = ox.svo2;
      store.beat = b;
      store.history.push({
        i: sim.beatCount, map: b.map, sbp: b.sbp, dbp: b.dbp, co: b.co,
        cvp: b.cvp, lap: b.lap, pmsf: b.pmsfSys, hr: b.hr, sv: b.sv, do2: b.do2, svo2: b.svo2
      });
      if (store.history.length > 900) store.history.splice(0, store.history.length - 900);
      store.fault = store.sim.fault || null;
    },

    // 酸素の需給（js/oxygen.js が入ったらそちらに任せる）
    oxygen: function (b) {
      var o = store.oxyInput || (store.oxyInput = { hb: 14, sao2: 98, vo2: 250 });
      if (window.HemoOxygen && window.HemoOxygen.compute) {
        return window.HemoOxygen.compute({ hb: o.hb, sao2: o.sao2, vo2: o.vo2, flow: b.flow });
      }
      var cao2 = 1.34 * o.hb * (o.sao2 / 100);
      var do2 = b.flow * cao2 * 10;
      var er = do2 > 0 ? clamp(o.vo2 / do2, 0, 1) : 1;
      var svo2 = (o.sao2 / 100 - (do2 > 0 ? o.vo2 / (b.flow * 1.34 * o.hb * 10) : 1)) * 100;
      return { cao2: cao2, do2: do2, vo2: o.vo2, er: er, svo2: clamp(svo2, 0, 100) };
    },

    // 落ち着くまで進める（画面を固めないよう小分けにする）
    settleChunks: function (onDone) {
      var self = this, target = 25, done = 0;
      store.busy = { label: '落ち着くまで進めています', ratio: 0 };
      store.emit('busy');
      function chunk() {
        var t0 = (window.performance || Date).now();
        while (done < target && (window.performance || Date).now() - t0 < 12) {
          self.advance(0.5);
          done++;
        }
        store.busy = { label: '落ち着くまで進めています', ratio: done / target };
        store.emit('busy');
        if (done < target) requestAnimationFrame(chunk);
        else { store.busy = null; store.emit('busy'); if (onDone) onDone(); }
      }
      requestAnimationFrame(chunk);
    },

    stepBeat: function () {
      var sim = store.sim, start = sim.beatCount, guard = 0;
      while (sim.beatCount === start && guard++ < 6000) this.advance(0.001);
      this.advance(0.001);
    },

    // 記録（スナップショット）に残す中身
    capture: function () {
      var b = store.beat, c = {}, k;
      for (k in b) c[k] = b[k];
      ['lvV', 'lvP', 'rvV', 'rvP'].forEach(function (key) { if (b[key]) c[key] = Array.prototype.slice.call(b[key]); });
      var p = {}, sp = store.sim.p;
      for (k in sp) p[k] = sp[k];
      return { beat: c, params: p };
    },

    // 静脈還流・心機能の曲線（第 2 版では js/equilibrium.js の sweep に置き換える）
    curve: function () {
      try {
        if (window.HemoEquilibrium && window.HemoEquilibrium.sweep) return window.HemoEquilibrium.sweep(store.sim);
        return store.sim.functionCurve();
      } catch (err) { return null; }
    },

    // 瞬間の値（ループを回る点など）
    now: function () {
      var sim = store.sim, I = this.Sim.IDX;
      return { t: sim.t, V: sim.V, P: sim.P, I: I, pit: sim.pit, pperi: sim.pperi };
    }
  };

  /* ============================================================
     3. 図モジュールの登録
     ============================================================ */

  var views = [], viewById = {};
  function registerView(def) {
    if (!def || !def.id) return;
    if (viewById[def.id]) return;
    def.kind = def.kind || 'canvas';
    def.group = def.group || 'その他';
    def.controls = def.controls || [];
    views.push(def);
    viewById[def.id] = def;
    // 図ごとの小さな操作の初期値
    var o = store.viewOpts[def.id] || (store.viewOpts[def.id] = {});
    def.controls.forEach(function (c) { if (o[c.id] === undefined) o[c.id] = c.value; });
  }

  /* ============================================================
     4. ダイアログ（ページの中に作る）
     ============================================================ */

  var dialogStack = [];
  function openDialog(opts) {
    var scrim = el('div', 'scrim');
    var box = el('div', 'dialog');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', opts.title || '');
    var head = el('div', 'dialog-head');
    head.appendChild(el('h2', null, opts.title || ''));
    var close = el('button', 'btn small', '閉じる');
    close.type = 'button';
    head.appendChild(close);
    var body = el('div', 'dialog-body');
    if (opts.build) opts.build(body);
    box.appendChild(head); box.appendChild(body); scrim.appendChild(box);
    document.body.appendChild(scrim);

    var prev = document.activeElement;
    function shut() {
      if (scrim.parentNode) scrim.parentNode.removeChild(scrim);
      document.removeEventListener('keydown', onKey, true);
      dialogStack.pop();
      if (prev && prev.focus) prev.focus();
    }
    function focusables() {
      return Array.prototype.filter.call(
        box.querySelectorAll('button, [href], input, select, textarea, [tabindex]'),
        function (n) { return !n.disabled && n.offsetParent !== null; });
    }
    function onKey(ev) {
      if (dialogStack[dialogStack.length - 1] !== shut) return;
      if (ev.key === 'Escape') { ev.preventDefault(); shut(); return; }
      if (ev.key === 'Tab') {                      // フォーカスをダイアログの中に閉じ込める
        var list = focusables();
        if (!list.length) return;
        var first = list[0], last = list[list.length - 1];
        if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
        else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
      }
    }
    close.onclick = shut;
    scrim.addEventListener('pointerdown', function (ev) { if (ev.target === scrim) shut(); });
    document.addEventListener('keydown', onKey, true);
    dialogStack.push(shut);
    close.focus();
    return shut;
  }

  var toastTimer = null;
  function toast(text) {
    var t = $('toast');
    t.textContent = text;
    t.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3600);
  }

  /* ============================================================
     5. 画像で保存
     ============================================================ */

  var downloads = null;
  if (window.claude && typeof window.claude.use === 'function') {
    try {
      Promise.resolve(window.claude.use('downloads')).then(
        function (d) { downloads = d || null; }, function () { downloads = null; });
    } catch (e) { downloads = null; }
  }

  function exportPanel(panel) {
    var def = viewById[panel.viewId];
    if (!def || def.kind !== 'canvas') { toast('この図は画像で保存できません（表の図です）。'); return; }
    var cv = document.createElement('canvas');
    var W = 1280, H = 900, s = 2;
    cv.width = W * s; cv.height = H * s;
    var ctx = cv.getContext('2d');
    ctx.setTransform(s, 0, 0, s, 0, 0);
    def.draw(ctx, makeEnv(panel, W, H, true));
    var name = def.name + '_' + scenarioName() + '.png';
    name = name.replace(/[\\/:*?"<>|\s]+/g, '_');
    function fallback() {
      openDialog({
        title: '画像', build: function (body) {
          body.appendChild(el('p', null, 'この環境では直接保存できませんでした。画像を長押し（または右クリック）して保存してください。'));
          var wrap = el('div', 'stage-img');
          var img = el('img');
          img.alt = def.name + 'の画像';
          img.src = cv.toDataURL('image/png');
          wrap.appendChild(img);
          body.appendChild(wrap);
        }
      });
    }
    if (!downloads) { fallback(); return; }
    cv.toBlob(function (blob) {
      if (!blob) { fallback(); return; }
      Promise.resolve(downloads.save({ filename: name, data: blob })).then(
        function () { toast('画像を保存しました。'); },
        function (err) { if (!(err && err.code === 'declined')) fallback(); });
    }, 'image/png');
  }

  /* ============================================================
     6. 配色
     ============================================================ */

  var colors = null;
  function refreshColors() {
    colors = window.PlotKit.readTheme(document.documentElement);
    draw(true);
  }
  function applyTheme(mode) {
    store.prefs.theme = mode;
    if (mode === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', mode);
    savePrefs();
    refreshColors();
    syncTopbar();
  }
  function savePrefs() {
    try {
      localStorage.setItem('hemo-sim-prefs', JSON.stringify({
        theme: store.prefs.theme, layout: store.prefs.layout, panels: store.prefs.panels, speed: store.speed
      }));
    } catch (e) { /* 保存できなくても動く */ }
  }
  function loadPrefs() {
    try {
      var raw = localStorage.getItem('hemo-sim-prefs');
      if (!raw) return;
      var p = JSON.parse(raw);
      if (p.theme) store.prefs.theme = p.theme;
      if (p.layout) store.prefs.layout = p.layout;
      if (p.speed) store.speed = p.speed;
      if (p.panels && p.panels.length) store.prefs.panels = p.panels;
    } catch (e) { /* 壊れていたら既定のまま */ }
  }

  /* ============================================================
     7. パネル（図の舞台）
     ============================================================ */

  var panels = [];

  // まだ登録されていない図が指定されたら、最初の図に落とす
  function fallbackViewId(wanted) {
    return viewById[wanted] ? wanted : (views[0] && views[0].id);
  }

  function makeEnv(panel, w, h, exporting) {
    var def = viewById[panel.viewId];
    var th = exporting ? window.PlotKit.paperTheme() : colors;
    var fs = exporting ? 19 : Math.max(10.5, Math.min(14.5, w / 32));
    return {
      w: w, h: h, fs: fs,
      lw: exporting ? 2.4 : Math.max(1.5, fs / 7.2),
      theme: th, colors: th,
      exporting: !!exporting,
      store: store,
      beat: store.beat,
      waves: store.waves,
      snapshots: store.snapshots,
      history: store.history,
      now: engine.now(),
      params: engine.params(),
      effective: engine.effective(),
      opts: store.viewOpts[panel.viewId] || {},
      pointer: panel.pointer || {},
      app: api,
      plot: window.PlotKit,
      wanted: def && def.wanted ? def.wanted : panel.viewId
    };
  }

  function buildPanels() {
    var host = $('panels');
    clear(host);
    panels = [];
    var n = store.prefs.layout;
    host.setAttribute('data-layout', String(n));
    for (var i = 0; i < n; i++) {
      var viewId = fallbackViewId(store.prefs.panels[i] || views[0].id);
      panels.push(buildPanel(host, i, viewId));
    }
    syncPanelVisibility();
  }

  function buildPanel(host, index, viewId) {
    var panel = { index: index, viewId: viewId, pointer: {} };
    var box = el('section', 'panel');
    var head = el('div', 'panel-head');

    var pick = el('select', 'pick');
    pick.setAttribute('aria-label', 'パネル ' + (index + 1) + ' に表示する図');
    pick.id = 'panel-view-' + index;
    var groups = {};
    views.forEach(function (v) {
      if (v.hidden) return;
      var g = groups[v.group];
      if (!g) { g = groups[v.group] = el('optgroup'); g.label = v.group; pick.appendChild(g); }
      var o = el('option', null, v.name);
      o.value = v.id;
      g.appendChild(o);
    });
    pick.value = viewId;
    pick.onchange = function () { setPanelView(index, pick.value); };
    head.appendChild(pick);

    var opts = el('div', 'opts');
    panel.opts = opts;
    head.appendChild(opts);
    box.appendChild(head);

    var body = el('div', 'panel-body');
    panel.body = body;
    box.appendChild(body);
    host.appendChild(box);
    panel.box = box;
    mountPanelView(panel);
    return panel;
  }

  function mountPanelView(panel) {
    var def = viewById[panel.viewId];
    clear(panel.body);
    clear(panel.opts);
    panel.canvas = null;
    panel.dom = null;

    if (!def) return;
    // 図ごとの小さな操作をパネルの見出しに出す
    (def.controls || []).forEach(function (c) { panel.opts.appendChild(buildViewControl(def, c)); });
    panel.opts.appendChild(iconBtn('大きく表示', 'expand', function () { soloPanel(panel); }));
    panel.opts.appendChild(iconBtn('画像で保存', 'save', function () { exportPanel(panel); }));
    panel.opts.appendChild(iconBtn('この図の読み方', 'help', function () { openReading(def); }));

    if (def.kind === 'dom') {
      var host = el('div', 'dom-view');
      panel.dom = host;
      panel.body.appendChild(host);
      if (def.mount) def.mount(host, makeEnv(panel, panel.body.clientWidth || 600, panel.body.clientHeight || 400, false));
    } else {
      var cv = el('canvas');
      cv.setAttribute('role', 'img');
      cv.setAttribute('aria-label', def.name);
      panel.canvas = cv;
      panel.body.appendChild(cv);
      wirePointer(panel, def);
    }
  }

  function buildViewControl(def, c) {
    var state = store.viewOpts[def.id];
    if (c.type === 'segment') {
      var seg = el('div', 'segmented');
      c.options.forEach(function (o) {
        var b = el('button', 'btn small', o.label);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(state[c.id] === o.value));
        b.onclick = function () {
          state[c.id] = o.value;
          Array.prototype.forEach.call(seg.children, function (x) {
            x.setAttribute('aria-pressed', String(x === b));
          });
          draw(true);
        };
        seg.appendChild(b);
      });
      return seg;
    }
    var btn = el('button', 'btn small', c.label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(!!state[c.id]));
    btn.onclick = function () {
      state[c.id] = !state[c.id];
      btn.setAttribute('aria-pressed', String(!!state[c.id]));
      draw(true);
    };
    return btn;
  }

  var ICONS = {
    expand: 'M4 9V4h5M16 11v5h-5M4 4l5.5 5.5M16 16l-5.5-5.5',
    save: 'M10 3v9m0 0 3.2-3.2M10 12 6.8 8.8M3.5 14.5v2h13v-2',
    help: 'M7.2 7.4a2.8 2.8 0 1 1 3.4 2.7c-.5.1-.6.6-.6 1v.6M10 15.2h.01M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15Z'
  };
  function iconBtn(label, icon, fn) {
    var b = el('button', 'btn small icon');
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICONS[icon]);
    svg.appendChild(path);
    b.appendChild(svg);
    b.onclick = fn;
    return b;
  }

  // ポインター操作（ドラッグ、ホイール、タッチ）を図に渡す
  function wirePointer(panel, def) {
    var cv = panel.canvas, dragging = false, lx = 0, ly = 0;
    cv.addEventListener('pointerdown', function (ev) {
      if (!def.pointer) return;
      dragging = true; lx = ev.clientX; ly = ev.clientY;
      cv.setPointerCapture(ev.pointerId);
      if (def.pointer.down) def.pointer.down(local(ev), makeEnv(panel, cv.clientWidth, cv.clientHeight, false));
      draw(true);
    });
    cv.addEventListener('pointermove', function (ev) {
      var env = null;
      if (dragging && def.pointer && def.pointer.drag) {
        env = makeEnv(panel, cv.clientWidth, cv.clientHeight, false);
        def.pointer.drag(ev.clientX - lx, ev.clientY - ly, env);
        lx = ev.clientX; ly = ev.clientY;
        draw(true);
      }
      if (def.pointer && def.pointer.hover) {
        panel.hover = local(ev);
        draw(true);
      }
    });
    function end(ev) {
      dragging = false;
      if (def.pointer && def.pointer.up) def.pointer.up(makeEnv(panel, cv.clientWidth, cv.clientHeight, false));
    }
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('pointerleave', function () { panel.hover = null; draw(true); });
    cv.addEventListener('wheel', function (ev) {
      if (!def.pointer || !def.pointer.wheel) return;
      ev.preventDefault();
      def.pointer.wheel(ev.deltaY, makeEnv(panel, cv.clientWidth, cv.clientHeight, false));
      draw(true);
    }, { passive: false });
    function local(ev) {
      var r = cv.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    }
  }

  function setPanelView(index, viewId) {
    var panel = panels[index];
    panel.viewId = viewId;
    store.prefs.panels[index] = viewId;
    savePrefs();
    mountPanelView(panel);
    draw(true);
  }

  function soloPanel(panel) {
    if (document.body.classList.contains('solo')) { leaveSolo(); return; }
    document.body.classList.add('solo');
    soloState = { layout: store.prefs.layout, panels: store.prefs.panels.slice(), viewId: panel.viewId };
    store.prefs.layout = 1;
    store.prefs.panels = [panel.viewId].concat(soloState.panels.filter(function (v) { return v !== panel.viewId; }));
    buildPanels();
    syncTopbar();
    draw(true);
  }
  var soloState = null;
  function leaveSolo() {
    if (!soloState) return;
    document.body.classList.remove('solo');
    store.prefs.layout = soloState.layout;
    store.prefs.panels = soloState.panels;
    soloState = null;
    buildPanels();
    syncTopbar();
    draw(true);
  }

  function syncPanelVisibility() {
    // スマートフォンでは 1 枚ずつ切り替える（CSS で 2 枚目以降を隠し、順番を入れ替える）
    var narrow = window.matchMedia('(max-width: 599px)').matches;
    $('mobileNav').hidden = !narrow || store.prefs.layout === 1;
    if (!narrow) return;
    var k = clamp(store.mobilePanel, 0, panels.length - 1);
    panels.forEach(function (p, i) { p.box.style.order = String((i - k + panels.length) % panels.length); });
    $('mobileLabel').textContent = (k + 1) + ' / ' + panels.length;
  }

  function openReading(def) {
    var r = def.reading || {};
    openDialog({
      title: def.name + '：この図の読み方',
      build: function (body) {
        body.appendChild(el('h3', null, 'やさしい説明'));
        body.appendChild(el('p', null, r.simple || '（文言はこれから入ります）'));
        body.appendChild(el('h3', null, '正確な説明'));
        body.appendChild(el('p', null, r.precise || '（文言はこれから入ります）'));
        if (r.axes) {
          body.appendChild(el('h3', null, '軸と線'));
          var dl = el('dl');
          r.axes.forEach(function (a) {
            dl.appendChild(el('dt', null, a.name));
            dl.appendChild(el('dd', null, a.text));
          });
          body.appendChild(dl);
        }
      }
    });
  }

  /* ============================================================
     8. 数値の帯
     ============================================================ */

  var TILES = [
    { id: 'bp', lab: '血圧', unit: 'mmHg', alt: true, get: function (b) { return f(b.sbp) + '/' + f(b.dbp); }, sub: function (b) { return '平均 ' + f(b.map); }, diff: function (b) { return b.map; }, dd: 0, diffLab: '平均' },
    { id: 'hr', lab: '心拍数', unit: '/分', get: function (b) { return f(b.hr); }, diff: function (b) { return b.hr; }, dd: 0 },
    { id: 'co', lab: '心拍出量', unit: 'L/分', get: function (b) { return f(b.co, 1); }, diff: function (b) { return b.co; }, dd: 1 },
    { id: 'sv', lab: '1 回拍出量', unit: 'mL', get: function (b) { return f(b.sv); }, diff: function (b) { return b.sv; }, dd: 0 },
    { id: 'cvp', lab: '右房圧（中心静脈圧）', unit: 'mmHg', get: function (b) { return f(b.cvp, 1); }, diff: function (b) { return b.cvp; }, dd: 1 },
    { id: 'lap', lab: '左房圧', unit: 'mmHg', get: function (b) { return f(b.lap, 1); }, diff: function (b) { return b.lap; }, dd: 1 },
    { id: 'pap', lab: '肺動脈圧', unit: 'mmHg', alt: true, get: function (b) { return f(b.papSys) + '/' + f(b.papDia); }, sub: function (b) { return '平均 ' + f(b.papMean); }, diff: function (b) { return b.papMean; }, dd: 0, diffLab: '平均' },
    { id: 'svo2', lab: '混合静脈血酸素飽和度', unit: '%', get: function (b) { return f(b.svo2); }, diff: function (b) { return b.svo2; }, dd: 0 }
  ];
  var tileEls = {};

  function buildReadout() {
    var host = $('readout');
    clear(host);
    TILES.forEach(function (t) {
      var box = el('div', 'tile');
      box.appendChild(el('div', 'tile-lab', t.lab));
      var val = el('div', 'tile-val' + (t.alt ? ' alt' : ''));
      var num = el('span', 'n', '–');
      var unit = el('span', 'unit', t.unit);
      val.appendChild(num); val.appendChild(unit);
      box.appendChild(val);
      var diff = el('div', 'tile-diff', '');
      box.appendChild(diff);
      host.appendChild(box);
      tileEls[t.id] = { num: num, diff: diff, box: box };
    });
  }

  function updateReadout() {
    var b = store.beat;
    if (!b) return;
    var snap = store.snapshots[0];
    TILES.forEach(function (t) {
      var e = tileEls[t.id], parts = [];
      e.num.textContent = t.get(b);
      if (t.sub) parts.push(t.sub(b));
      if (snap) {
        var d = t.diff(b) - t.diff(snap.beat);
        var sign = d > 0 ? '＋' : d < 0 ? '−' : '±';
        parts.push('記録 ' + snap.name + ' と ' + (t.diffLab ? t.diffLab + ' ' : '') + sign + f(Math.abs(d), t.dd));
      }
      e.diff.textContent = parts.join('　');
    });
  }

  /* ============================================================
     9. つまみ（宣言的な定義から自動で作る）
        第 1 版の項目を引き継ぎ、第 2 版の換気のパラメータも書いてある。
        sim に無いキーは自動で出さない（計算の差し替えに追従する）。
     ============================================================ */

  var KNOBS = [
    { name: '血液と静脈', open: true, items: [
      { key: 'tbv', lab: '全血液量', unit: 'mL', min: 3500, max: 7000, step: 50, d: 0, desc: '出血・輸液で動く量。無負荷血液量との差が「血管を押し広げている血液量」になります。' },
      { key: 'vu', lab: '無負荷血液量', unit: 'mL', min: 2300, max: 4400, step: 25, d: 0, desc: '増やすと静脈が広がり、同じ血液量でも充満圧が下がります。' },
      { key: 'rvs', lab: '静脈還流の抵抗', unit: 'mmHg·分/L', min: 0.5, max: 4, step: 0.05, d: 2, k: 1 / 0.06 }
    ] },
    { name: '動脈', open: true, items: [
      { key: 'ras', lab: '体血管抵抗（細動脈）', unit: 'dyn·秒/cm⁵', min: 400, max: 3200, step: 20, d: 0, k: 1333 },
      { key: 'cas', lab: '動脈コンプライアンス', unit: 'mL/mmHg', min: 0.4, max: 3, step: 0.05, d: 2, desc: '小さいほど硬い動脈。脈圧が広がります。' }
    ] },
    { name: '心臓', open: true, items: [
      { key: 'hr', lab: '心拍数', unit: '/分', min: 30, max: 200, step: 1, d: 0 },
      { key: 'rhythm', type: 'segment', lab: '調律', options: [{ value: 'sinus', label: '洞調律' }, { value: 'af', label: '心房細動' }] },
      { key: 'eesLv', lab: '左室の収縮性', unit: 'mmHg/mL', min: 0.4, max: 6, step: 0.05, d: 2 },
      { key: 'stiffLv', lab: '左室の拡張期の硬さ', unit: '倍', min: 0.6, max: 3, step: 0.05, d: 2 },
      { key: 'relax', lab: '弛緩にかかる時間', unit: '倍', min: 0.7, max: 2.5, step: 0.05, d: 2 },
      { key: 'eesRv', lab: '右室の収縮性', unit: 'mmHg/mL', min: 0.1, max: 1.6, step: 0.02, d: 2 },
      { key: 'stiffRv', lab: '右室の拡張期の硬さ', unit: '倍', min: 0.6, max: 3, step: 0.05, d: 2 },
      { key: 'atrial', type: 'check', lab: '心房収縮' }
    ] },
    { name: '肺循環', items: [
      { key: 'rap', lab: '肺血管抵抗', unit: 'dyn·秒/cm⁵', min: 30, max: 900, step: 5, d: 0, k: 1333 },
      { key: 'pvrLungK', lab: '肺気量による肺血管抵抗の増え方', unit: '/cmH₂O', min: 0, max: 0.06, step: 0.002, d: 3, desc: 'モデルの仮定です。経肺圧 1 cmH₂O あたりの増加率。' }
    ] },
    { name: '呼吸と胸腔内圧', items: [
      { key: 'vent', type: 'segment', lab: '換気', options: [{ value: 'none', label: '無呼吸' }, { value: 'spont', label: '自発呼吸' }, { value: 'ppv', label: '陽圧換気' }] },
      { key: 'peepCm', lab: '呼気終末陽圧（positive end-expiratory pressure：PEEP）', unit: 'cmH₂O', min: 0, max: 20, step: 0.5, d: 1 },
      { key: 'vt', lab: '1 回換気量', unit: 'mL', min: 200, max: 900, step: 10, d: 0 },
      { key: 'rr', lab: '呼吸数', unit: '/分', min: 6, max: 35, step: 1, d: 0 },
      { key: 'tiFrac', lab: '吸気時間の割合', unit: '', min: 0.2, max: 0.6, step: 0.01, d: 2 },
      { key: 'cl', lab: '肺のコンプライアンス', unit: 'mL/cmH₂O', min: 20, max: 160, step: 5, d: 0 },
      { key: 'ccw', lab: '胸壁のコンプライアンス', unit: 'mL/cmH₂O', min: 60, max: 260, step: 5, d: 0 },
      { key: 'raw', lab: '気道抵抗', unit: 'cmH₂O·秒/L', min: 3, max: 40, step: 1, d: 0 },
      { key: 'pitSwing', lab: '1 回の換気による胸腔内圧の振れ幅', unit: 'mmHg', min: 1, max: 12, step: 0.5, d: 1, desc: '第 1 版の計算での簡易な表し方です。' },
      { key: 'peep', lab: '胸腔内圧の持続的な上昇', unit: 'mmHg', min: 0, max: 14, step: 0.5, d: 1, desc: '第 1 版の計算での簡易な表し方です。' },
      { key: 'disconnect', type: 'check', lab: '回路を外す' }
    ] },
    { name: '心膜', items: [
      { key: 'effusion', lab: '心嚢液', unit: 'mL', min: 0, max: 450, step: 10, d: 0 }
    ] },
    { name: '弁（0 正常 〜 100 重症）', items: [
      { key: 'as', lab: '大動脈弁狭窄', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 },
      { key: 'ar', lab: '大動脈弁逆流', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 },
      { key: 'ms', lab: '僧帽弁狭窄', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 },
      { key: 'mr', lab: '僧帽弁逆流', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 },
      { key: 'tr', lab: '三尖弁逆流', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 }
    ] },
    { name: '補助循環', items: [
      { key: 'ecmo', lab: '静脈から脱血して動脈へ送血', unit: 'L/分', min: 0, max: 5, step: 0.1, d: 1 },
      { key: 'lvad', lab: '左室から脱血して大動脈へ送血', unit: 'L/分', min: 0, max: 5, step: 0.1, d: 1 }
    ] },
    { name: '圧受容器反射', items: [
      { key: 'reflex', type: 'check', lab: '反射を入れる', desc: '血圧の低下に、心拍数・収縮性・血管の収縮で代償します。' },
      { key: 'mapSet', lab: '反射が目標にする平均血圧', unit: 'mmHg', min: 60, max: 110, step: 1, d: 0 }
    ] }
  ];

  var knobEls = {};

  function buildKnobs(host) {
    knobEls = {};
    KNOBS.forEach(function (g) {
      var items = g.items.filter(function (c) { return engine.has(c.key); });
      if (!items.length) return;
      var det = el('details', 'knob-group');
      det.open = !!g.open;
      det.appendChild(el('summary', null, g.name));
      var inner = el('div', 'inner');
      items.forEach(function (c) { inner.appendChild(buildKnob(c)); });
      det.appendChild(inner);
      host.appendChild(det);
    });
    syncKnobs();
  }

  function buildKnob(c) {
    var id = 'knob-' + c.key;
    if (c.type === 'segment') {
      var row = el('div', 'knob');
      var lab = el('label', null, c.lab);
      lab.htmlFor = id;
      row.appendChild(lab);
      row.appendChild(el('span', 'val', ''));
      var track = el('div', 'track');
      var seg = el('div', 'segmented');
      seg.id = id;
      c.options.forEach(function (o) {
        var b = el('button', 'btn small', o.label);
        b.type = 'button';
        b.dataset.v = o.value;
        b.onclick = function () { engine.set(c.key, o.value); onParamChange(c.lab + '：' + o.label); };
        seg.appendChild(b);
      });
      track.appendChild(seg);
      row.appendChild(track);
      knobEls[c.key] = { c: c, seg: seg };
      return row;
    }
    if (c.type === 'check') {
      var wrap = el('div', 'knob');
      var ck = el('label', 'check');
      var inp = el('input');
      inp.type = 'checkbox';
      inp.id = id;
      inp.onchange = function () { engine.set(c.key, inp.checked ? 1 : 0); onParamChange(c.lab); };
      ck.appendChild(inp);
      ck.appendChild(el('span', null, c.lab));
      wrap.appendChild(ck);
      if (c.desc) wrap.appendChild(el('div', 'desc', c.desc));
      knobEls[c.key] = { c: c, cb: inp };
      return wrap;
    }
    var row2 = el('div', 'knob');
    var l2 = el('label', null, c.lab);
    l2.htmlFor = id;
    row2.appendChild(l2);
    var out = el('output', 'val');
    out.htmlFor = id;
    row2.appendChild(out);
    var track2 = el('div', 'track');
    var range = el('input');
    range.type = 'range';
    range.id = id;
    range.min = c.min; range.max = c.max; range.step = c.step;
    range.setAttribute('aria-label', c.lab + '（' + c.unit + '）');
    range.oninput = function () {
      engine.set(c.key, parseFloat(range.value) / (c.k || 1));
      showKnobValue(c, out, parseFloat(range.value));
      onParamChange(null);
    };
    var reset = el('button', 'reset', '基準へ');
    reset.type = 'button';
    reset.title = c.lab + 'を基準値に戻す';
    reset.onclick = function () {
      engine.set(c.key, engine.defaults[c.key]);
      syncKnobs();
      onParamChange(c.lab + 'を基準へ');
    };
    track2.appendChild(range);
    track2.appendChild(reset);
    row2.appendChild(track2);
    // 基準値の目印
    var base = engine.defaults[c.key] * (c.k || 1);
    if (base >= c.min && base <= c.max) {
      var scale = el('div', 'scale');
      var tick = el('i');
      tick.style.left = ((base - c.min) / (c.max - c.min) * 100) + '%';
      scale.appendChild(tick);
      row2.appendChild(scale);
    }
    if (c.desc) row2.appendChild(el('div', 'desc', c.desc));
    knobEls[c.key] = { c: c, range: range, out: out, row: row2 };
    return row2;
  }

  function showKnobValue(c, out, v) {
    clear(out);
    out.appendChild(document.createTextNode(v.toFixed(c.d)));
    if (c.unit) out.appendChild(el('span', 'unit', c.unit));
  }

  function syncKnobs() {
    var p = engine.params(), key;
    for (key in knobEls) {
      var e = knobEls[key], c = e.c, v = p[key];
      if (e.seg) {
        Array.prototype.forEach.call(e.seg.children, function (b) {
          b.setAttribute('aria-pressed', String(b.dataset.v === String(v)));
        });
      } else if (e.cb) {
        e.cb.checked = !!v;
      } else {
        var ui = v * (c.k || 1);
        e.range.value = ui;
        showKnobValue(c, e.out, parseFloat(e.range.value));
        e.row.classList.toggle('off', Math.abs(ui - engine.defaults[key] * (c.k || 1)) < 1e-9);
      }
    }
    var drugHost = $('drugs');
    if (drugHost) {
      Array.prototype.forEach.call(drugHost.children, function (b) {
        b.setAttribute('aria-pressed', String(!!engine.mods()[b.dataset.name]));
      });
    }
  }

  var curveTimer = null;
  function onParamChange(markText) {
    if (markText) store.marks.push({ beat: store.sim.beatCount, text: markText });
    syncTopbar();
    if (curveTimer) clearTimeout(curveTimer);
    curveTimer = setTimeout(function () {
      curveTimer = null;
      store.curve = engine.curve();
      draw(true);
    }, 500);
  }

  /* ============================================================
     10. 病態と介入（内容は後で js/content/ に移す）
     ============================================================ */

  var PATHO = [
    { name: '正常', set: {} },
    { name: '出血 1 L', set: { tbv: 4000 } },
    { name: '麻酔導入', set: { vu: 3785, ras: 0.6975, eesLv: 2.2355, eesRv: 0.408, vent: 'ppv' } },
    { name: '脊髄くも膜下麻酔', set: { vu: 3935, ras: 0.744, vent: 'spont' } },
    { name: '敗血症', set: { ras: 0.465, vu: 3935, eesLv: 1.9725, hr: 105 } },
    { name: '左心不全（収縮の低下）', set: { eesLv: 0.789, tbv: 5700, hr: 85 } },
    { name: '拡張障害（硬い左室）', set: { stiffLv: 1.7, relax: 1.5 } },
    { name: '肺塞栓（右室の後負荷上昇）', set: { rap: 0.385, hr: 100 } },
    { name: 'タンポナーデ', set: { effusion: 250 } },
    { name: '大動脈弁狭窄', set: { as: 1, stiffLv: 1.4 } },
    { name: '大動脈弁逆流', set: { ar: 1 } },
    { name: '僧帽弁狭窄', set: { ms: 1 } },
    { name: '僧帽弁逆流', set: { mr: 1 } },
    { name: '心房細動（頻脈）', set: { atrial: 0, hr: 130 } }
  ];
  var DRUGS = [
    { name: 'ノルアドレナリン', mul: { ras: 1.5, eesLv: 1.2, eesRv: 1.2 }, add: { vu: -400 } },
    { name: 'フェニレフリン', mul: { ras: 1.5, rvs: 1.3 }, add: { vu: -200 } },
    { name: 'エフェドリン', mul: { ras: 1.2, eesLv: 1.2, eesRv: 1.2, hr: 1.15 }, add: { vu: -200 } },
    { name: 'ドブタミン', mul: { eesLv: 1.6, eesRv: 1.6, ras: 0.85, hr: 1.15, rvs: 0.9 }, add: {} },
    { name: 'ニトログリセリン', mul: { ras: 0.92 }, add: { vu: 400 } },
    { name: 'β遮断薬', mul: { hr: 0.75, eesLv: 0.85, eesRv: 0.85 }, add: {} },
    { name: 'アトロピン', mul: { hr: 1.3 }, add: {} },
    { name: '下肢挙上', mul: {}, add: { vu: -300 } }
  ];
  var VOLUMES = [
    { label: '輸液 ＋250 mL', d: 250 }, { label: '輸液 ＋500 mL', d: 500 },
    { label: '出血 −250 mL', d: -250 }, { label: '出血 −500 mL', d: -500 }
  ];

  function buildPresets(host) {
    host.appendChild(el('div', 'section-title', '病態（基準に戻してから、その病態にします）'));
    var g1 = el('div', 'pills');
    PATHO.forEach(function (p) {
      var b = el('button', 'btn', p.name);
      b.type = 'button';
      b.onclick = function () {
        engine.applyPreset(p.set, p.name);
        syncKnobs(); syncTopbar(); onParamChange(null);
        toast(p.name + ' にしました。数拍かけて変わります。');
      };
      g1.appendChild(b);
    });
    host.appendChild(g1);

    host.appendChild(el('div', 'section-title', '介入（いまの状態に重ねます。もう一度押すと外れます）'));
    var g2 = el('div', 'pills');
    g2.id = 'drugs';
    DRUGS.forEach(function (d) {
      var b = el('button', 'btn', d.name);
      b.type = 'button';
      b.dataset.name = d.name;
      b.setAttribute('aria-pressed', 'false');
      b.onclick = function () {
        var on = !!engine.mods()[d.name];
        engine.setMod(d.name, on ? null : { mul: d.mul, add: d.add });
        syncKnobs(); onParamChange((on ? '中止：' : '開始：') + d.name);
      };
      g2.appendChild(b);
    });
    host.appendChild(g2);

    host.appendChild(el('div', 'section-title', '血液量'));
    var g3 = el('div', 'pills');
    VOLUMES.forEach(function (v) {
      var b = el('button', 'btn', v.label);
      b.type = 'button';
      b.onclick = function () {
        engine.set('tbv', clamp(engine.params().tbv + v.d, 3500, 7000));
        syncKnobs(); onParamChange(v.label);
      };
      g3.appendChild(b);
    });
    host.appendChild(g3);

    host.appendChild(el('p', 'note caution',
      '薬の効果は「どの要素をどちらへ動かすか」だけを表した目安です。用量との対応はありません。輸液は全量が血管内に残るものとして扱っています。'));
  }

  /* ============================================================
     11. 数値から始める（バイタル・心エコーから推定）
        入力の枠と、推定の注釈の出し方をここで決める。推定の計算そのものは
        js/patient.js（別の担当）に任せ、無いあいだは直接計算できる分だけ出す。
     ============================================================ */

  var MEASURE = [
    { group: '体格', items: [
      { key: 'height', lab: '身長', unit: 'cm', how: '記録の値で構いません。' },
      { key: 'weight', lab: '体重', unit: 'kg', how: '記録の値で構いません。' },
      { key: 'sex', lab: '性別（1 男性／2 女性）', unit: '' },
      { key: 'age', lab: '年齢', unit: '歳' }
    ] },
    { group: 'バイタル（非侵襲）', open: true, items: [
      { key: 'hr', lab: '心拍数', unit: '/分', how: 'モニターの値。' },
      { key: 'sbpCuff', lab: '収縮期血圧（カフ）', unit: 'mmHg' },
      { key: 'dbpCuff', lab: '拡張期血圧（カフ）', unit: 'mmHg' },
      { key: 'spo2', lab: '経皮的酸素飽和度', unit: '%' },
      { key: 'hb', lab: 'ヘモグロビン', unit: 'g/dL' }
    ] },
    { group: '心エコー（経胸壁・経食道）', open: true, items: [
      { key: 'lvedv', lab: '左室の拡張末期容量', unit: 'mL', how: '心尖部二方向・ディスク法など。' },
      { key: 'lvesv', lab: '左室の収縮末期容量', unit: 'mL' },
      { key: 'ef', lab: '左室駆出率', unit: '%', how: '容量が分かるときは容量を優先します。' },
      { key: 'lvotD', lab: '左室流出路の径', unit: 'mm' },
      { key: 'lvotVti', lab: '左室流出路の速度時間積分', unit: 'cm' },
      { key: 'eWave', lab: '僧帽弁流入の E 波', unit: 'cm/秒' },
      { key: 'ePrime', lab: 'e′（中隔と側壁の平均）', unit: 'cm/秒' },
      { key: 'trVmax', lab: '三尖弁逆流の最高流速', unit: 'm/秒' },
      { key: 'ivcD', lab: '下大静脈の径', unit: 'mm' },
      { key: 'ivcCollapse', lab: '下大静脈の呼吸性変動', unit: '%' }
    ] },
    { group: '侵襲的な測定', items: [
      { key: 'artSbp', lab: '動脈ラインの収縮期圧', unit: 'mmHg' },
      { key: 'artDbp', lab: '動脈ラインの拡張期圧', unit: 'mmHg' },
      { key: 'artMap', lab: '動脈ラインの平均圧', unit: 'mmHg' },
      { key: 'cvp', lab: '中心静脈圧', unit: 'mmHg' },
      { key: 'papMean', lab: '肺動脈圧（平均）', unit: 'mmHg' },
      { key: 'pawp', lab: '肺動脈楔入圧', unit: 'mmHg' },
      { key: 'coTd', lab: '熱希釈法の心拍出量', unit: 'L/分' },
      { key: 'svo2', lab: '混合静脈血酸素飽和度', unit: '%' }
    ] },
    { group: '換気', items: [
      { key: 'ventMode', lab: '換気（0 無呼吸／1 自発／2 陽圧）', unit: '' },
      { key: 'peepCm', lab: '呼気終末陽圧（PEEP）', unit: 'cmH₂O' },
      { key: 'vt', lab: '1 回換気量', unit: 'mL' },
      { key: 'rr', lab: '呼吸数', unit: '/分' },
      { key: 'pplat', lab: 'プラトー圧', unit: 'cmH₂O' }
    ] }
  ];

  var SAMPLES = {
    '正常': { hr: 70, sbpCuff: 118, dbpCuff: 72, spo2: 98, hb: 14, lvedv: 130, lvesv: 52, lvotD: 21, lvotVti: 20, trVmax: 2.2, ivcD: 17, ivcCollapse: 60 },
    '左心不全': { hr: 92, sbpCuff: 102, dbpCuff: 68, spo2: 94, hb: 12.5, lvedv: 220, lvesv: 160, lvotD: 21, lvotVti: 13, eWave: 95, ePrime: 5, trVmax: 3.1, ivcD: 23, ivcCollapse: 20 },
    '出血': { hr: 118, sbpCuff: 92, dbpCuff: 62, spo2: 99, hb: 8.5, lvedv: 78, lvesv: 24, lvotD: 21, lvotVti: 13, ivcD: 9, ivcCollapse: 85 },
    '敗血症': { hr: 112, sbpCuff: 86, dbpCuff: 44, spo2: 95, hb: 10, lvedv: 150, lvesv: 60, lvotD: 21, lvotVti: 22, ivcD: 14, ivcCollapse: 45, svo2: 75 }
  };

  var measureInputs = {};

  function buildMeasure(host) {
    host.appendChild(el('p', 'note',
      'ふだんのバイタルや心エコーの数値を入れると、その状態に近いモデルを作ります。入れた項目だけを使います。'
      + '非侵襲の項目だけでも動きます。同じ量に侵襲的な測定があるときは、そちらを優先します。'));
    host.appendChild(el('div', 'section-title', '見本の数値'));
    var samp = el('div', 'pills');
    Object.keys(SAMPLES).forEach(function (name) {
      var b = el('button', 'btn small', name);
      b.type = 'button';
      b.onclick = function () {
        var s = SAMPLES[name], k;
        for (k in measureInputs) measureInputs[k].value = '';
        for (k in s) if (measureInputs[k]) measureInputs[k].value = String(s[k]);
        toast(name + ' の見本を入れました。');
      };
      samp.appendChild(b);
    });
    host.appendChild(samp);

    MEASURE.forEach(function (g) {
      var det = el('details', 'knob-group');
      det.open = !!g.open;
      det.appendChild(el('summary', null, g.group));
      var inner = el('div', 'inner');
      g.items.forEach(function (it) {
        var row = el('div', 'knob');
        var id = 'measure-' + it.key;
        var lab = el('label', null, it.lab);
        lab.htmlFor = id;
        row.appendChild(lab);
        var val = el('span', 'val');
        var inp = el('input');
        inp.type = 'number';
        inp.id = id;
        inp.step = 'any';
        inp.inputMode = 'decimal';
        inp.style.width = '7em';
        inp.style.font = 'inherit';
        inp.setAttribute('aria-label', it.lab + (it.unit ? '（' + it.unit + '）' : ''));
        val.appendChild(inp);
        if (it.unit) val.appendChild(el('span', 'unit', it.unit));
        row.appendChild(val);
        if (it.how) row.appendChild(el('div', 'desc', it.how));
        measureInputs[it.key] = inp;
        inner.appendChild(row);
      });
      det.appendChild(inner);
      host.appendChild(det);
    });

    var run = el('button', 'btn', 'この数値に合わせる');
    run.type = 'button';
    run.onclick = runFit;
    host.appendChild(run);
    var out = el('div');
    out.id = 'measureOut';
    host.appendChild(out);
    host.appendChild(el('p', 'note caution',
      '教育用の推定です。多くの仮定があり、個々の患者では大きく外れることがあります。治療の判断には使わないでください。'
      + '入力した数値は保存しません。'));
  }

  function measureValues() {
    var v = {}, k;
    for (k in measureInputs) {
      var s = measureInputs[k].value;
      if (s !== '' && isFinite(parseFloat(s))) v[k] = parseFloat(s);
    }
    return v;
  }

  // 入力から直接計算できる量（本来は js/patient.js の derive が返す）
  function deriveLocal(v) {
    var out = [];
    function add(o) { out.push(o); }
    var map = v.artMap;
    if (map == null && v.artSbp != null && v.artDbp != null) map = v.artDbp + (v.artSbp - v.artDbp) / 3;
    if (map == null && v.sbpCuff != null && v.dbpCuff != null) map = v.dbpCuff + (v.sbpCuff - v.dbpCuff) / 3;
    if (map != null) {
      add({
        key: 'map', name: '平均動脈圧', value: map, unit: 'mmHg',
        method: v.artMap != null ? '動脈ラインの実測値' : '拡張期血圧 ＋ 脈圧 ÷ 3',
        inputsUsed: v.artMap != null ? ['動脈ラインの平均圧'] : ['収縮期血圧', '拡張期血圧'],
        assumptions: v.artMap != null ? [] : ['心拍数がおおむね正常であること'],
        reliability: v.artMap != null ? '高' : '中', sourceIds: []
      });
    }
    if (v.lvotD != null && v.lvotVti != null) {
      var area = Math.PI * Math.pow(v.lvotD / 10 / 2, 2);
      var sv = area * v.lvotVti;
      add({
        key: 'sv', name: '1 回拍出量', value: sv, unit: 'mL',
        method: '左室流出路の断面積 × 速度時間積分',
        inputsUsed: ['左室流出路の径', '左室流出路の速度時間積分'],
        assumptions: ['流出路の断面が円であること', '計測の角度のずれが小さいこと'],
        reliability: '中', sourceIds: []
      });
      if (v.hr != null) {
        add({
          key: 'co', name: '心拍出量', value: sv * v.hr / 1000, unit: 'L/分',
          method: '1 回拍出量 × 心拍数',
          inputsUsed: ['1 回拍出量（推定）', '心拍数'], assumptions: [], reliability: '中', sourceIds: []
        });
      }
    } else if (v.lvedv != null && v.lvesv != null) {
      add({
        key: 'sv', name: '1 回拍出量', value: v.lvedv - v.lvesv, unit: 'mL',
        method: '左室の拡張末期容量 − 収縮末期容量',
        inputsUsed: ['左室の拡張末期容量', '左室の収縮末期容量'],
        assumptions: ['弁の逆流がないこと'], reliability: '中', sourceIds: []
      });
    }
    if (v.coTd != null) {
      add({
        key: 'co', name: '心拍出量', value: v.coTd, unit: 'L/分', method: '熱希釈法の実測値',
        inputsUsed: ['熱希釈法の心拍出量'], assumptions: [], reliability: '高', sourceIds: []
      });
    }
    if (v.cvp != null) {
      add({
        key: 'rap', name: '右房圧', value: v.cvp, unit: 'mmHg', method: '中心静脈圧の実測値',
        inputsUsed: ['中心静脈圧'], assumptions: ['基準点が正しく取られていること'], reliability: '高', sourceIds: []
      });
    }
    if (v.sbpCuff != null) {
      add({
        key: 'esp', name: '収縮末期圧', value: 0.9 * v.sbpCuff, unit: 'mmHg', method: '0.9 × 収縮期血圧',
        inputsUsed: ['収縮期血圧'], assumptions: ['係数 0.9 は文献の確認待ち（モデルの仮定）'], reliability: '中', sourceIds: []
      });
    }
    return out;
  }

  function runFit() {
    var v = measureValues(), out = $('measureOut');
    clear(out);
    if (!Object.keys(v).length) { out.appendChild(el('p', 'note caution', '数値がまだ入っていません。')); return; }

    var derived = deriveLocal(v);
    if (window.Patient && window.Patient.derive) {
      try { derived = window.Patient.derive(v) || derived; } catch (e) { /* 失敗したら直接計算の分だけ */ }
    }

    out.appendChild(el('div', 'section-title', '入力から直接求めた量（開くと求め方が出ます）'));
    derived.forEach(function (d) {
      var det = el('details', 'knob-group');
      var sum = el('summary', null,
        d.name + '：' + (typeof d.value === 'number' ? d.value.toFixed(Math.abs(d.value) < 10 ? 2 : 1) : d.value)
        + (d.unit ? ' ' + d.unit : '') + '（確かさ ' + (d.reliability || '不明') + '）');
      det.appendChild(sum);
      var inner = el('div', 'inner');
      var dl = el('dl');
      function pair(k, val) {
        if (!val || (val.length === 0)) return;
        dl.appendChild(el('dt', null, k));
        dl.appendChild(el('dd', null, Array.isArray(val) ? val.join('、') : String(val)));
      }
      pair('式・求め方', d.formula || d.method);
      pair('使った入力', d.inputsUsed);
      pair('仮定', d.assumptions);
      pair('確かさ', d.reliability);
      pair('出典', (d.sourceIds && d.sourceIds.length) ? d.sourceIds : '未記入（内容の担当が入れます）');
      inner.appendChild(dl);
      det.appendChild(inner);
      out.appendChild(det);
    });

    if (!(window.Patient && window.Patient.fit)) {
      out.appendChild(el('p', 'note',
        'モデルのパラメータを数値に合わせ込む計算（js/patient.js）はこれから入ります。'
        + '入ったあとは、ここに「入力した値｜モデルの再現値｜差」の対照表と、推定したパラメータごとの求め方の注釈が出ます。'));
      return;
    }
    var res;
    try { res = window.Patient.fit(v, {}); } catch (e) {
      out.appendChild(el('p', 'note caution', '合わせ込みに失敗しました：' + e.message));
      return;
    }
    renderFitResult(out, res);
  }

  function renderFitResult(out, res) {
    var tbl = el('table', 'grid');
    var cap = el('caption', null, '入力した値とモデルの再現値');
    tbl.appendChild(cap);
    var thead = el('thead'), trh = el('tr');
    ['項目', '入力', 'モデル', '差'].forEach(function (h, i) {
      var th = el('th', i ? 'num' : null, h);
      trh.appendChild(th);
    });
    thead.appendChild(trh); tbl.appendChild(thead);
    var tb = el('tbody');
    (res.targets || []).forEach(function (t) {
      var tr = el('tr');
      tr.appendChild(el('td', null, t.name + (t.unit ? '（' + t.unit + '）' : '')));
      tr.appendChild(el('td', 'num', f(t.target, 1)));
      tr.appendChild(el('td', 'num', f(t.reproduced, 1)));
      tr.appendChild(el('td', 'num', f(t.reproduced - t.target, 1)));
      tb.appendChild(tr);
    });
    tbl.appendChild(tb);
    out.appendChild(tbl);
    (res.warnings || []).forEach(function (w) { out.appendChild(el('p', 'note caution', w)); });
    var apply = el('button', 'btn', 'この状態で始める');
    apply.type = 'button';
    apply.onclick = function () {
      engine.applyParams(res.params, '入力した数値に合わせた状態');
      syncKnobs(); syncTopbar(); onParamChange(null);
      toast('入力した数値に合わせた状態にしました。');
    };
    out.appendChild(apply);
  }

  /* ============================================================
     12. 酸素のタブ（js/oxygen.js が入るまでは仮の計算）
     ============================================================ */

  function buildOxygen(host) {
    host.appendChild(el('p', 'note',
      '酸素の運搬量と消費量の釣り合いを見ます。酸素の計算（js/oxygen.js）が入るまでは、'
      + 'Fick の式だけを使った仮の値です。'));
    var o = store.oxyInput || (store.oxyInput = { hb: 14, sao2: 98, vo2: 250 });
    [
      { key: 'hb', lab: 'ヘモグロビン', unit: 'g/dL', min: 4, max: 20, step: 0.5, d: 1 },
      { key: 'sao2', lab: '動脈血酸素飽和度', unit: '%', min: 70, max: 100, step: 1, d: 0 },
      { key: 'vo2', lab: '酸素の需要', unit: 'mL/分', min: 100, max: 800, step: 10, d: 0 }
    ].forEach(function (c) {
      var row = el('div', 'knob');
      var id = 'oxy-' + c.key;
      var lab = el('label', null, c.lab);
      lab.htmlFor = id;
      row.appendChild(lab);
      var out = el('output', 'val');
      row.appendChild(out);
      var track = el('div', 'track');
      var r = el('input');
      r.type = 'range'; r.id = id; r.min = c.min; r.max = c.max; r.step = c.step;
      r.value = o[c.key];
      showKnobValue(c, out, o[c.key]);
      r.oninput = function () {
        o[c.key] = parseFloat(r.value);
        showKnobValue(c, out, o[c.key]);
        engine.sync();
        updateReadout();
        draw(true);
        renderOxyNumbers();
      };
      track.appendChild(r);
      row.appendChild(track);
      host.appendChild(row);
    });
    var box = el('div');
    box.id = 'oxyNumbers';
    host.appendChild(box);
    renderOxyNumbers();
  }

  function renderOxyNumbers() {
    var box = $('oxyNumbers');
    if (!box || !store.beat) return;
    var b = store.beat;
    clear(box);
    var t = el('table', 'grid'), tb = el('tbody');
    [
      ['動脈血酸素含量', f(b.cao2, 1), 'mL/dL'],
      ['酸素運搬量', f(b.do2), 'mL/分'],
      ['酸素消費量', f(b.vo2), 'mL/分'],
      ['酸素摂取率', f(b.er * 100), '%'],
      ['混合静脈血酸素飽和度', f(b.svo2), '%']
    ].forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('td', null, r[0]));
      tr.appendChild(el('td', 'num', r[1]));
      tr.appendChild(el('td', null, r[2]));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    box.appendChild(t);
  }

  /* ============================================================
     13. 症例でたどる（内容は後で js/content/cases.js から）
     ============================================================ */

  function buildCases(host) {
    var cases = (window.HemoContent && window.HemoContent.cases) || [
      { name: '（例）出血から輸液まで', steps: ['正常から始める', '出血 500 mL を 2 回', '反射を入れる', '輸液 500 mL'] }
    ];
    host.appendChild(el('p', 'note', '症例の筋書きに沿って、1 歩ずつ状態を変えながら図の変化を見ます。文言と筋書きは内容の担当が入れます。'));
    cases.forEach(function (c) {
      var det = el('details', 'knob-group');
      det.open = true;
      det.appendChild(el('summary', null, c.name));
      var inner = el('div', 'inner');
      (c.steps || []).forEach(function (s, i) {
        var row = el('div', 'knob');
        row.appendChild(el('label', null, (i + 1) + '. ' + (s.text || s)));
        var val = el('span', 'val');
        var b = el('button', 'btn small', 'この手順にする');
        b.type = 'button';
        b.disabled = !s.apply;
        b.onclick = function () {
          if (s.apply) { s.apply(api); syncKnobs(); onParamChange(s.text || ''); }
        };
        val.appendChild(b);
        row.appendChild(val);
        inner.appendChild(row);
      });
      det.appendChild(inner);
      host.appendChild(det);
    });
  }

  /* ============================================================
     14. 下の引き出し（すべての数値、記録の比較、内部の値）
     ============================================================ */

  var ALL_ROWS = [
    { g: '圧', rows: [
      ['収縮期血圧', function (b) { return f(b.sbp); }, 'mmHg'],
      ['拡張期血圧', function (b) { return f(b.dbp); }, 'mmHg'],
      ['平均血圧', function (b) { return f(b.map); }, 'mmHg'],
      ['脈圧', function (b) { return f(b.pp); }, 'mmHg'],
      ['右房圧（中心静脈圧）', function (b) { return f(b.cvp, 1); }, 'mmHg'],
      ['左房圧', function (b) { return f(b.lap, 1); }, 'mmHg'],
      ['肺動脈圧（収縮期／拡張期／平均）', function (b) { return f(b.papSys) + ' / ' + f(b.papDia) + ' / ' + f(b.papMean); }, 'mmHg'],
      ['左室の拡張末期圧', function (b) { return f(b.edp, 1); }, 'mmHg'],
      ['冠灌流圧の目安', function (b) { return f(b.cpp); }, 'mmHg'],
      ['平均充満圧（体循環）', function (b) { return f(b.pmsfSys, 1); }, 'mmHg'],
      ['胸腔内圧（平均）', function (b) { return f(b.pit, 1); }, 'mmHg'],
      ['心膜の圧（平均）', function (b) { return f(b.pperi, 1); }, 'mmHg']
    ] },
    { g: '流量と容量', rows: [
      ['心拍数', function (b) { return f(b.hr); }, '/分'],
      ['心拍出量', function (b) { return f(b.co, 2); }, 'L/分'],
      ['全身への流量（補助循環を含む）', function (b) { return f(b.flow, 2); }, 'L/分'],
      ['1 回拍出量', function (b) { return f(b.sv); }, 'mL'],
      ['前方への拍出量', function (b) { return f(b.svFwd); }, 'mL'],
      ['左室駆出率', function (b) { return f(b.ef * 100); }, '%'],
      ['左室の拡張末期容量', function (b) { return f(b.edv); }, 'mL'],
      ['左室の収縮末期容量', function (b) { return f(b.esv); }, 'mL'],
      ['右室の拡張末期容量', function (b) { return f(b.rvEdv); }, 'mL'],
      ['右室駆出率', function (b) { return f(b.rvEf * 100); }, '%'],
      ['大動脈弁の逆流量', function (b) { return f(b.regAo); }, 'mL'],
      ['僧帽弁の逆流量', function (b) { return f(b.regMv); }, 'mL']
    ] },
    { g: '負荷と仕事', rows: [
      ['体血管抵抗', function (b) { return f(b.svr); }, 'dyn·秒/cm⁵'],
      ['肺血管抵抗', function (b) { return f(b.pvr); }, 'dyn·秒/cm⁵'],
      ['実効動脈エラスタンス', function (b) { return f(b.ea, 2); }, 'mmHg/mL'],
      ['収縮末期エラスタンス', function (b) { return f(b.ees, 2); }, 'mmHg/mL'],
      ['後負荷 ÷ 収縮性', function (b) { return f(b.coupling, 2); }, ''],
      ['左室の仕事量（ループの面積）', function (b) { return f(b.swLv); }, 'mmHg·mL'],
      ['圧容量面積', function (b) { return f(b.pva); }, 'mmHg·mL'],
      ['脈圧変動', function (b) { return f(b.ppv); }, '%'],
      ['1 回拍出量変動', function (b) { return f(b.svv); }, '%']
    ] },
    { g: '酸素', rows: [
      ['動脈血酸素含量', function (b) { return f(b.cao2, 1); }, 'mL/dL'],
      ['酸素運搬量', function (b) { return f(b.do2); }, 'mL/分'],
      ['酸素消費量', function (b) { return f(b.vo2); }, 'mL/分'],
      ['酸素摂取率', function (b) { return f(b.er * 100); }, '%'],
      ['混合静脈血酸素飽和度', function (b) { return f(b.svo2); }, '%']
    ] }
  ];

  function renderAllNumbers(host) {
    var b = store.beat;
    clear(host);
    if (!b) return;
    var wrap = el('div', 'col2');
    ALL_ROWS.forEach(function (sec) {
      var t = el('table', 'grid');
      t.appendChild(el('caption', null, sec.g));
      var tb = el('tbody');
      sec.rows.forEach(function (r) {
        var tr = el('tr');
        tr.appendChild(el('td', null, r[0]));
        tr.appendChild(el('td', 'num', r[1](b)));
        tr.appendChild(el('td', null, r[2]));
        tb.appendChild(tr);
      });
      t.appendChild(tb);
      wrap.appendChild(t);
    });
    host.appendChild(wrap);
  }

  function renderCompare(host) {
    clear(host);
    if (!store.snapshots.length) {
      host.appendChild(el('p', 'note', 'まだ記録がありません。上の帯の「記録」で、いまの状態を残せます（最大 3 つ）。図には重ねて描かれます。'));
      return;
    }
    var t = el('table', 'grid');
    t.appendChild(el('caption', null, 'いまの状態と記録の比較'));
    var thead = el('thead'), tr = el('tr');
    tr.appendChild(el('th', null, '項目'));
    tr.appendChild(el('th', 'num', 'いま'));
    store.snapshots.forEach(function (s) { tr.appendChild(el('th', 'num', '記録 ' + s.name)); });
    thead.appendChild(tr);
    t.appendChild(thead);
    var tb = el('tbody');
    ALL_ROWS[0].rows.concat(ALL_ROWS[1].rows).forEach(function (r) {
      var row = el('tr');
      row.appendChild(el('td', null, r[0]));
      row.appendChild(el('td', 'num', r[1](store.beat)));
      store.snapshots.forEach(function (s) { row.appendChild(el('td', 'num', r[1](s.beat))); });
      tb.appendChild(row);
    });
    t.appendChild(tb);
    host.appendChild(t);
  }

  function renderInternals(host) {
    clear(host);
    var now = engine.now(), e = engine.effective(), I = now.I, b = store.beat;
    if (!b) return;
    var parts = [
      ['左室', now.V[I.LV]], ['左房', now.V[I.LA]], ['右室', now.V[I.RV]], ['右房', now.V[I.RA]],
      ['体動脈', now.V[I.AS]], ['体静脈（負荷分）', now.V[I.VS]], ['肺動脈', now.V[I.AP]], ['肺静脈', now.V[I.VP]]
    ];
    var t = el('table', 'grid');
    t.appendChild(el('caption', null, '血液の分布と内部の値'));
    var tb = el('tbody'), total = 0;
    parts.forEach(function (p) {
      total += p[1];
      var tr = el('tr');
      tr.appendChild(el('td', null, p[0]));
      tr.appendChild(el('td', 'num', f(p[1])));
      tr.appendChild(el('td', null, 'mL'));
      tb.appendChild(tr);
    });
    [
      ['負荷血液量の合計', f(total), 'mL'],
      ['無負荷血液量', f(e.vu), 'mL'],
      ['全血液量', f(e.tbv), 'mL'],
      ['右房の経壁圧', f(b.cvp - b.pit - b.pperi, 1), 'mmHg'],
      ['左室の拡張末期の経壁圧', f(b.edp - b.pit - b.pperi, 1), 'mmHg'],
      ['静脈還流に対する抵抗', f(b.rvr / 0.06, 2), 'mmHg·分/L'],
      ['反射の出力（−0.6〜1）', f(store.sim.s, 2), ''],
      ['いま効いている心拍数', f(e.hr), '/分'],
      ['いま効いている左室の収縮性', f(e.eesLv, 2), 'mmHg/mL'],
      ['いま効いている体血管抵抗', f(e.ras * 1333), 'dyn·秒/cm⁵']
    ].forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('td', null, r[0]));
      tr.appendChild(el('td', 'num', r[1]));
      tr.appendChild(el('td', null, r[2]));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    host.appendChild(t);
  }

  /* ============================================================
     15. 上の帯
     ============================================================ */

  function scenarioName() {
    var mods = Object.keys(engine.mods());
    return store.scenario.base
      + (store.scenario.adjusted ? '（調整）' : '')
      + (mods.length ? '＋' + mods.join('＋') : '')
      + (engine.params().reflex ? '＋反射' : '');
  }

  function syncTopbar() {
    $('stateName').textContent = scenarioName();
    var run = $('btnRun');
    run.setAttribute('aria-pressed', String(store.running));
    run.querySelector('.label').textContent = store.running ? '一時停止' : '再生';
    Array.prototype.forEach.call(document.querySelectorAll('[data-speed]'), function (b) {
      b.setAttribute('aria-pressed', String(parseFloat(b.dataset.speed) === store.speed));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-layout-btn]'), function (b) {
      b.setAttribute('aria-pressed', String(parseInt(b.dataset.layoutBtn, 10) === store.prefs.layout));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-theme-btn]'), function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.themeBtn === store.prefs.theme));
    });
    renderSnapChips();
    var busy = $('busy');
    busy.hidden = !store.busy;
    if (store.busy) busy.textContent = store.busy.label + ' ' + Math.round(store.busy.ratio * 100) + '%';
  }

  function renderSnapChips() {
    var host = $('snapChips');
    clear(host);
    store.snapshots.forEach(function (s, i) {
      var chip = el('span', 'snap-chip');
      var mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      mark.setAttribute('class', 'mark');
      mark.setAttribute('viewBox', '0 0 14 8');
      var line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      line.setAttribute('d', 'M0 4h14');
      line.setAttribute('stroke', 'var(' + store.snapColor(i) + ')');
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-dasharray', '4 3');
      mark.appendChild(line);
      chip.appendChild(mark);
      chip.appendChild(el('span', 'txt', s.name + '：' + s.label));
      var x = el('button', 'btn small quiet', '消す');
      x.type = 'button';
      x.setAttribute('aria-label', '記録 ' + s.name + ' を消す');
      x.onclick = function () {
        store.snapshots.splice(i, 1);
        store.snapshots.forEach(function (q, k) { q.name = 'ABC'.charAt(k); });
        syncTopbar(); updateReadout(); refreshDrawer(); draw(true);
      };
      chip.appendChild(x);
      host.appendChild(chip);
    });
  }

  function takeSnapshot() {
    if (store.snapshots.length >= 3) { toast('記録は 3 つまでです。どれかを消してください。'); return; }
    var cap = engine.capture();
    if (!store.curve) store.curve = engine.curve();
    store.snapshots.push({
      name: 'ABC'.charAt(store.snapshots.length),
      label: scenarioName(),
      beat: cap.beat,
      params: cap.params,
      curve: store.curve ? store.curve.slice() : null
    });
    syncTopbar(); updateReadout(); refreshDrawer(); draw(true);
    toast('いまの状態を記録しました。条件を変えると、図に重ねて比べられます。');
  }

  /* ============================================================
     16. 使い方・用語
     ============================================================ */

  function openHelp() {
    openDialog({
      title: '使い方',
      build: function (body) {
        body.appendChild(el('p', null, 'つまみや病態のボタンで条件を変えると、図と数値がその場で変わります。文言はこれから増えます。'));
        var dl = el('dl');
        [
          ['図を選ぶ', 'パネルの見出しで、表示する図を選べます。枚数は上の帯の 1・2・4 で変えられます。'],
          ['進行', '再生と一時停止、速度、1 拍進める、落ち着くまで進める（定常状態まで早送り）。'],
          ['記録と比較', '「記録」でいまの状態を残すと、図に重ねて描かれ、数値の帯に差が出ます（最大 3 つ）。'],
          ['画像で保存', '各パネルの保存ボタンで、白地・大きい文字の図を画像にします。'],
          ['キーボード', 'スペースで再生と一時停止、ピリオドで 1 拍進めます。'],
          ['この道具の限界', '教育用のモデルです。治療を決める道具ではありません。']
        ].forEach(function (r) {
          dl.appendChild(el('dt', null, r[0]));
          dl.appendChild(el('dd', null, r[1]));
        });
        body.appendChild(dl);
      }
    });
  }

  function openGlossary() {
    var terms = (window.HemoContent && window.HemoContent.glossary) || [
      { term: '前負荷', text: '心室が広がる元になる、拡張末期の容量や圧のこと。（文言はこれから整えます）' },
      { term: '後負荷', text: '心室が血液を出すときに逆らう負荷。ここでは実効動脈エラスタンスで表します。' },
      { term: '収縮末期エラスタンス', text: '収縮の強さを表す傾き。圧容量ループの左上の角を通る線の傾きです。' },
      { term: '呼気終末陽圧（positive end-expiratory pressure：PEEP）', text: '呼気の終わりにも気道に残す陽圧。' }
    ];
    openDialog({
      title: '用語',
      build: function (body) {
        var dl = el('dl');
        terms.forEach(function (t) {
          dl.appendChild(el('dt', null, t.term));
          dl.appendChild(el('dd', null, t.text));
        });
        body.appendChild(dl);
      }
    });
  }

  /* ============================================================
     17. 描画の繰り返し
     ============================================================ */

  var lastTs = 0, needDraw = true;

  function panelVisible(panel) {
    return panel.box.offsetParent !== null && panel.box.getClientRects().length > 0;
  }

  function draw(force) {
    if (force) needDraw = true;
    if (!needDraw) return;
    needDraw = false;
    for (var i = 0; i < panels.length; i++) {
      var panel = panels[i], def = viewById[panel.viewId];
      if (!def || !panelVisible(panel)) continue;
      if (def.kind === 'dom') {
        // DOM の図は拍ごと（と設定が変わったとき）だけ作り直す
        var tag = (store.beat ? store.beat.beatIndex : 0) + ':' + store.snapshots.length;
        if (panel._domTag !== tag || force) {
          panel._domTag = tag;
          if (def.update) def.update(panel.dom, makeEnv(panel, panel.body.clientWidth, panel.body.clientHeight, false));
        }
        continue;
      }
      var fitted = window.PlotKit.fit(panel.canvas);
      var env = makeEnv(panel, fitted.w, fitted.h, false);
      env.hover = panel.hover;
      try { def.draw(fitted.ctx, env); } catch (err) { drawError(fitted.ctx, fitted.w, fitted.h, def, err); }
    }
  }

  function drawError(ctx, w, h, def, err) {
    ctx.fillStyle = colors.paper;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = colors.danger;
    ctx.font = '13px ' + window.PlotKit.FONT_UI;
    ctx.textAlign = 'center';
    ctx.fillText(def.name + ' を描けませんでした', w / 2, h / 2);
    if (window.console) console.error('[view ' + def.id + ']', err);
  }

  function tick(ts) {
    if (store.running && !document.hidden) {
      var dt = lastTs ? Math.min((ts - lastTs) / 1000, 0.05) : 0.016;
      var advanced = engine.advance(dt * store.speed);
      if (advanced) { updateReadout(); refreshDrawerThrottled(); }
      needDraw = true;
    }
    lastTs = ts;
    draw();
    requestAnimationFrame(tick);
  }

  var drawerTimer = 0;
  function refreshDrawerThrottled() {
    if (drawerTimer) return;
    drawerTimer = setTimeout(function () { drawerTimer = 0; refreshDrawer(); }, 300);
  }

  /* ============================================================
     18. 引き出しとタブの組み立て
     ============================================================ */

  var drawerTab = 'all';
  function refreshDrawer() {
    var host = $('drawerBody');
    if ($('drawer').getAttribute('data-open') === 'false') return;
    if (drawerTab === 'all') renderAllNumbers(host);
    else if (drawerTab === 'compare') renderCompare(host);
    else renderInternals(host);
  }

  var controlTabs = [
    { id: 'knobs', label: 'つまみ', build: buildKnobs },
    { id: 'presets', label: '病態と介入', build: buildPresets },
    { id: 'cases', label: '症例でたどる', build: buildCases },
    { id: 'measure', label: '数値から始める', build: buildMeasure },
    { id: 'oxygen', label: '酸素', build: buildOxygen }
  ];

  function buildControls() {
    var tabsHost = $('controlTabs'), bodyHost = $('controlBody');
    clear(tabsHost); clear(bodyHost);
    controlTabs.forEach(function (t, i) {
      var b = el('button', 'btn', t.label);
      b.type = 'button';
      b.id = 'tab-' + t.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(i === 0));
      b.setAttribute('aria-controls', 'tabpanel-' + t.id);
      b.onclick = function () { selectControlTab(t.id); };
      tabsHost.appendChild(b);

      var panel = el('div');
      panel.id = 'tabpanel-' + t.id;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', 'tab-' + t.id);
      panel.hidden = i !== 0;
      bodyHost.appendChild(panel);     // 先に入れてから中身を作る（id で引けるように）
      t.build(panel);
    });
  }

  function selectControlTab(id) {
    controlTabs.forEach(function (t) {
      $('tab-' + t.id).setAttribute('aria-selected', String(t.id === id));
      $('tabpanel-' + t.id).hidden = t.id !== id;
    });
  }

  function buildTopbar() {
    $('btnRun').onclick = function () {
      store.running = !store.running;
      lastTs = 0;
      syncTopbar();
      draw(true);
    };
    $('btnBeat').onclick = function () { engine.stepBeat(); updateReadout(); refreshDrawer(); draw(true); };
    $('btnSettle').onclick = function () {
      engine.settleChunks(function () {
        store.curve = engine.curve();
        updateReadout(); refreshDrawer(); draw(true);
        toast('落ち着くまで進めました。');
      });
    };
    $('btnSnap').onclick = takeSnapshot;
    $('btnCompare').onclick = function () {
      $('drawer').setAttribute('data-open', 'true');
      drawerTab = 'compare';
      syncDrawerTabs();
      refreshDrawer();
    };
    $('btnHelp').onclick = openHelp;
    $('btnGlossary').onclick = openGlossary;
    $('btnReset').onclick = function () {
      engine.resetAll();
      syncKnobs(); syncTopbar(); onParamChange(null);
      toast('すべて基準に戻しました。');
    };
    Array.prototype.forEach.call(document.querySelectorAll('[data-speed]'), function (b) {
      b.onclick = function () { store.speed = parseFloat(b.dataset.speed); savePrefs(); syncTopbar(); };
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-layout-btn]'), function (b) {
      b.onclick = function () {
        if (document.body.classList.contains('solo')) leaveSolo();
        store.prefs.layout = parseInt(b.dataset.layoutBtn, 10);
        savePrefs();
        buildPanels();
        syncTopbar();
        draw(true);
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-theme-btn]'), function (b) {
      b.onclick = function () { applyTheme(b.dataset.themeBtn); };
    });
    $('mobilePrev').onclick = function () {
      store.mobilePanel = (store.mobilePanel - 1 + panels.length) % panels.length;
      syncPanelVisibility(); draw(true);
    };
    $('mobileNext').onclick = function () {
      store.mobilePanel = (store.mobilePanel + 1) % panels.length;
      syncPanelVisibility(); draw(true);
    };
    Array.prototype.forEach.call(document.querySelectorAll('[data-drawer-tab]'), function (b) {
      b.onclick = function () {
        var d = $('drawer');
        if (drawerTab === b.dataset.drawerTab && d.getAttribute('data-open') === 'true') {
          d.setAttribute('data-open', 'false');
        } else {
          drawerTab = b.dataset.drawerTab;
          d.setAttribute('data-open', 'true');
          refreshDrawer();
        }
        syncDrawerTabs();
      };
    });
  }

  function syncDrawerTabs() {
    var open = $('drawer').getAttribute('data-open') === 'true';
    Array.prototype.forEach.call(document.querySelectorAll('[data-drawer-tab]'), function (b) {
      b.setAttribute('aria-pressed', String(open && b.dataset.drawerTab === drawerTab));
    });
  }

  /* ============================================================
     19. 外へ出す約束（図モジュールと操作の欄が使う）
     ============================================================ */

  var api = {
    store: store,
    engine: engine,
    registerView: registerView,
    views: function () { return views.slice(); },
    view: function (id) { return viewById[id]; },
    set: function (key, value) { engine.set(key, value); syncKnobs(); onParamChange(null); },
    setMod: function (name, mod) { engine.setMod(name, mod); syncKnobs(); onParamChange(null); },
    applyPreset: function (set, name) { engine.applyPreset(set, name); syncKnobs(); syncTopbar(); onParamChange(null); },
    applyParams: function (params, name) { engine.applyParams(params, name); syncKnobs(); syncTopbar(); onParamChange(null); },
    play: function (on) { store.running = !!on; lastTs = 0; syncTopbar(); },
    stepBeat: function () { engine.stepBeat(); updateReadout(); draw(true); },
    settle: function (done) { engine.settleChunks(done); },
    snapshot: takeSnapshot,
    toast: toast,
    dialog: openDialog,
    redraw: function () { draw(true); },
    scenarioName: scenarioName,
    curve: function () { return store.curve || (store.curve = engine.curve()); },
    colors: function () { return colors; },
    waveAt: function (key, index) { return store.waves[key][index]; },
    // 波形のリングバッファを古い順にたどる
    eachWave: function (fn) {
      var w = store.waves, first = (w.i - w.n + w.N) % w.N, j, i;
      for (j = 0; j < w.n; j++) { i = (first + j) % w.N; if (fn(i, j) === false) break; }
    }
  };
  window.HemoApp = api;

  /* ============================================================
     20. はじまり
     ============================================================ */

  function boot() {
    loadPrefs();
    colors = window.PlotKit.readTheme(document.documentElement);
    engine.start();
    store.curve = engine.curve();

    buildReadout();
    buildTopbar();
    buildControls();
    buildPanels();
    applyTheme(store.prefs.theme);
    updateReadout();
    syncTopbar();
    syncDrawerTabs();
    refreshDrawer();

    // 配色の変化に追従する
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq.addEventListener) mq.addEventListener('change', refreshColors);
      var narrow = window.matchMedia('(max-width: 599px)');
      if (narrow.addEventListener) narrow.addEventListener('change', function () { syncPanelVisibility(); draw(true); });
    }
    new MutationObserver(refreshColors).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    window.addEventListener('resize', function () { syncPanelVisibility(); draw(true); });
    document.addEventListener('visibilitychange', function () { lastTs = 0; });
    document.addEventListener('keydown', function (ev) {
      if (dialogStack.length) return;
      var t = ev.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      if (ev.key === ' ') { ev.preventDefault(); $('btnRun').click(); }
      else if (ev.key === '.') { ev.preventDefault(); $('btnBeat').click(); }
      else if (ev.key === 'Escape' && document.body.classList.contains('solo')) leaveSolo();
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { draw(true); });
    }
    requestAnimationFrame(tick);
    window.__hemo = api;     // 自動テストと確認用
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
