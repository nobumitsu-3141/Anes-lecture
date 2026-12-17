/* 循環シミュレーター 第 2 版：図の舞台（パネル）
 *
 * パネルの組み立て、図の選び直し、大きく表示、スマートフォンでの 1 枚ずつの切り替え、
 * 描画で図に渡すもの（env）、ポインター・キー操作の受け渡し、毎コマの描画。
 */
(function () {
  'use strict';
  var ui = window.HemoApp._ui, store = ui.store, u = ui.util;
  var $ = u.$, el = u.el, clear = u.clear, clamp = u.clamp;

  var panels = [];

  // まだ登録されていない図が指定されたら、最初の図に落とす
  function fallbackViewId(wanted) {
    return ui.viewById[wanted] ? wanted : (ui.views[0] && ui.views[0].id);
  }

  // 図ごと・パネルごとに持ち越す入れ物（視点の向き、軸の目盛りの上限など）。図を選び直しても混ざらない。
  function viewState(panel, viewId) {
    var s = panel.states[viewId];
    if (!s) s = panel.states[viewId] = {};
    return s;
  }

  function makeEnv(panel, w, h, exporting) {
    var def = ui.viewById[panel.viewId];
    var th = exporting ? window.PlotKit.paperTheme() : ui.shell.colors();
    var lec = store.prefs.lecture && !exporting;
    // 図の中の文字は 11px 以上（docs/UI.md）
    var fs = exporting ? ui.shell.EXPORT.fs : Math.max(11, Math.min(14.5, w / 32)) * (lec ? 1.3 : 1);
    var lw = exporting ? ui.shell.EXPORT.lw : Math.max(1.5, fs / 7.2) * (lec ? 1.25 : 1);
    return {
      w: w, h: h, fs: fs, lw: lw,
      theme: th, colors: th,
      exporting: !!exporting,
      lecture: !!lec,
      store: store,
      beat: store.beat,
      // 呼吸 1 周期ぶんの平均（store.avg。図は (env.avg || store.cycle) と読む）
      avg: store.avg,
      waves: store.waves,
      snapshots: store.snapshots,
      history: store.history,
      curve: store.curve,
      now: ui.engine.now(),
      params: ui.engine.params(),
      effective: ui.engine.effective(),
      opts: store.viewOpts[panel.viewId] || {},
      pointer: viewState(panel, panel.viewId),
      hover: exporting ? null : panel.hover || null,
      focused: !exporting && !!panel.canvas && document.activeElement === panel.canvas,
      app: ui.api,
      plot: window.PlotKit,
      wanted: panel.wanted || panel.viewId
    };
  }

  function buildPanels() {
    var host = $('panels');
    clear(host);
    panels = [];
    var n = store.prefs.layout;
    host.setAttribute('data-layout', String(n));
    for (var i = 0; i < n; i++) {
      var wanted = store.prefs.panels[i] || ui.views[0].id;
      var p = buildPanel(host, i, fallbackViewId(wanted));
      p.wanted = wanted;
      panels.push(p);
    }
    store.mobilePanel = clamp(store.mobilePanel, 0, panels.length - 1);
    syncVisibility();
  }

  function buildPanel(host, index, viewId) {
    var panel = { index: index, viewId: viewId, states: {}, hover: null };
    var box = el('section', 'panel');
    box.setAttribute('aria-label', 'パネル ' + (index + 1));
    var head = el('div', 'panel-head');
    var pick = el('select', 'pick');
    pick.setAttribute('aria-label', 'パネル ' + (index + 1) + ' に表示する図');
    pick.id = 'panel-view-' + index;
    panel.pick = pick;
    fillPick(panel);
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

  function fillPick(panel) {
    var pick = panel.pick, groups = {};
    clear(pick);
    ui.views.forEach(function (v) {
      if (v.hidden) return;
      var g = groups[v.group];
      if (!g) { g = groups[v.group] = el('optgroup'); g.label = v.group; pick.appendChild(g); }
      var o = el('option', null, v.name);
      o.value = v.id;
      g.appendChild(o);
    });
    pick.value = panel.viewId;
  }

  function mountPanelView(panel) {
    var def = ui.viewById[panel.viewId];
    clear(panel.body);
    clear(panel.opts);
    panel.canvas = null;
    panel.dom = null;
    panel.hover = null;
    panel._ariaBeat = -1;
    if (!def) return;
    (def.controls || []).forEach(function (c) { panel.opts.appendChild(buildViewControl(def, c)); });
    // 大きく表示・画像で保存・読み方。見出しに入りきらないときは 1 つのボタン（図の操作）にまとめる。
    var actions = [
      ['大きく表示', 'expand', function () { soloPanel(panel); }],
      ['画像で保存', 'save', function () { ui.shell.exportPanel(panel); }],
      ['この図の読み方', 'help', function () { openReading(def); }]
    ];
    var tools = el('div', 'tools');
    actions.forEach(function (a) { tools.appendChild(iconBtn(a[0], a[1], a[2])); });
    panel.opts.appendChild(tools);
    var more = iconBtn('図の操作', 'more', function () { openToolsMenu(more, actions); });
    more.classList.add('tools-more');
    more.setAttribute('aria-haspopup', 'true');
    panel.opts.appendChild(more);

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
      seg.setAttribute('role', 'group');
      if (c.label) seg.setAttribute('aria-label', c.label);
      c.options.forEach(function (o) {
        var b = el('button', 'btn small', o.label);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(state[c.id] === o.value));
        b.onclick = function () {
          state[c.id] = o.value;
          // すでに選ばれている値をもう一度押したときも図に知らせる（押した回数。3 次元の図の「その向きへ戻す」に使う）
          state[c.id + 'Tap'] = (state[c.id + 'Tap'] || 0) + 1;
          Array.prototype.forEach.call(seg.children, function (x) { x.setAttribute('aria-pressed', String(x === b)); });
          ui.draw(true);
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
      state[c.id + 'Tap'] = (state[c.id + 'Tap'] || 0) + 1;
      btn.setAttribute('aria-pressed', String(!!state[c.id]));
      ui.draw(true);
    };
    return btn;
  }

  var ICONS = {
    expand: 'M4 9V4h5M16 11v5h-5M4 4l5.5 5.5M16 16l-5.5-5.5',
    save: 'M10 3v9m0 0 3.2-3.2M10 12 6.8 8.8M3.5 14.5v2h13v-2',
    help: 'M7.2 7.4a2.8 2.8 0 1 1 3.4 2.7c-.5.1-.6.6-.6 1v.6M10 15.2h.01M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15Z',
    more: 'M4.5 10h.01M10 10h.01M15.5 10h.01'
  };

  // 見出しに入りきらないときの、図の操作の小さなメニュー（パネルは角を切り取るので body に置く）
  var toolsMenu = null;
  function closeToolsMenu(refocus) {
    if (!toolsMenu) return;
    var m = toolsMenu;
    toolsMenu = null;
    m.el.parentNode.removeChild(m.el);
    document.removeEventListener('pointerdown', m.outside, true);
    document.removeEventListener('keydown', m.key, true);
    m.btn.setAttribute('aria-expanded', 'false');
    if (refocus) m.btn.focus();
  }
  function openToolsMenu(btn, actions) {
    if (toolsMenu) { var same = toolsMenu.btn === btn; closeToolsMenu(false); if (same) return; }
    var box = el('div', 'menu tools-menu');
    actions.forEach(function (a) {
      var b = el('button', 'btn menu-item', a[0]);
      b.type = 'button';
      b.onclick = function () { closeToolsMenu(false); a[2](); };
      box.appendChild(b);
    });
    document.body.appendChild(box);
    var r = btn.getBoundingClientRect();
    box.style.position = 'fixed';
    box.style.top = Math.round(r.bottom + 4) + 'px';
    box.style.left = Math.round(Math.max(8, Math.min(r.right - box.offsetWidth, window.innerWidth - box.offsetWidth - 8))) + 'px';
    box.style.right = 'auto';
    btn.setAttribute('aria-expanded', 'true');
    toolsMenu = {
      el: box, btn: btn,
      outside: function (ev) { if (!box.contains(ev.target) && ev.target !== btn && !btn.contains(ev.target)) closeToolsMenu(false); },
      key: function (ev) { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeToolsMenu(true); } }
    };
    document.addEventListener('pointerdown', toolsMenu.outside, true);
    document.addEventListener('keydown', toolsMenu.key, true);
    box.querySelector('button').focus();
  }

  // 見出しが 1 段に入りきらないときは、図の操作をまとめる。それでも入らなければ 2 段に折り返す。
  function fitHead(panel) {
    var head = panel.opts.parentNode;
    head.classList.remove('compact', 'wrap');
    if (head.scrollWidth <= head.clientWidth + 1) return;
    head.classList.add('compact');
    if (head.scrollWidth <= head.clientWidth + 1) return;
    head.classList.add('wrap');
  }
  function fitHeads() { panels.forEach(function (p) { if (p.box.getClientRects().length) fitHead(p); }); }
  function iconBtn(label, icon, fn) {
    var b = el('button', 'btn small icon');
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    var svg = u.svg('svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('aria-hidden', 'true');
    var path = u.svg('path');
    path.setAttribute('d', ICONS[icon]);
    svg.appendChild(path);
    b.appendChild(svg);
    b.onclick = fn;
    return b;
  }

  /* ---- ポインター・キー操作を図に渡す（docs/UI.md 4 章） ----
   * 指ごとに位置を持つ。1 本なら drag、2 本なら pinch だけ（drag は止める）。
   * dbl は pointerup の時刻と位置（300 ミリ秒・10px 以内）で判定する（タッチでは dblclick が出ないことがある）。 */
  function wirePointer(panel, def) {
    var cv = panel.canvas, P = def.pointer;
    if (!P) return;
    if (P.drag || P.pinch) cv.style.touchAction = 'none';
    if (P.key) cv.tabIndex = 0;
    var pts = {}, count = 0, moved = 0, pinchD = 0, lastTap = null;
    function env() { return makeEnv(panel, cv.clientWidth, cv.clientHeight, false); }
    function local(ev) { var r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
    function twoFingers() {
      var ids = Object.keys(pts), a = pts[ids[0]], b = pts[ids[1]];
      var r = cv.getBoundingClientRect();
      return { d: Math.hypot(a.x - b.x, a.y - b.y), c: { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top } };
    }

    cv.addEventListener('pointerdown', function (ev) {
      if (ev.button > 0) return;
      pts[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      count = Object.keys(pts).length;
      try { cv.setPointerCapture(ev.pointerId); } catch (e) { /* 無くても動く */ }
      if (count === 1) { moved = 0; if (P.down) P.down(local(ev), env()); }
      if (count === 2) pinchD = twoFingers().d;
      ui.draw(true);
    });
    cv.addEventListener('pointermove', function (ev) {
      var q = pts[ev.pointerId];
      if (q) {
        var dx = ev.clientX - q.x, dy = ev.clientY - q.y;
        q.x = ev.clientX; q.y = ev.clientY;
        if (count >= 2) {
          var t = twoFingers();
          if (P.pinch && pinchD > 0 && t.d > 0) P.pinch(t.d / pinchD, t.c, env());
          pinchD = t.d;
          moved += 100;
        } else {
          moved += Math.abs(dx) + Math.abs(dy);
          if (P.drag) P.drag(dx, dy, env());
        }
        ui.draw(true);
      }
      if (P.hover && ev.pointerType !== 'touch') { panel.hover = local(ev); ui.draw(true); }
    });
    function end(ev) {
      if (!pts[ev.pointerId]) return;
      delete pts[ev.pointerId];
      count = Object.keys(pts).length;
      if (count === 1) pinchD = 0;
      if (count > 0) return;
      if (P.up) P.up(env());
      if (P.dbl && ev.type === 'pointerup' && moved < 10) {
        var pos = local(ev), t = (window.performance || Date).now();
        if (lastTap && t - lastTap.t < 300 && Math.hypot(pos.x - lastTap.x, pos.y - lastTap.y) < 10) {
          P.dbl(pos, env()); lastTap = null;
        } else lastTap = { t: t, x: pos.x, y: pos.y };
      }
      ui.draw(true);
    }
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('pointerleave', function () { if (panel.hover) { panel.hover = null; ui.draw(true); } });
    // ホイール：ページが縦にスクロールしない広い画面ではいつも図へ。狭い画面では、図にフォーカスがあるか Ctrl・Alt のときだけ。
    cv.addEventListener('wheel', function (ev) {
      if (!P.wheel) return;
      var pageScrolls = window.matchMedia && window.matchMedia('(max-width: 1023px)').matches;
      if (pageScrolls && !(ev.ctrlKey || ev.altKey || document.activeElement === cv)) return;
      ev.preventDefault();
      P.wheel(ev.deltaY, env());
      ui.draw(true);
    }, { passive: false });
    if (P.key) {
      cv.addEventListener('keydown', function (ev) {
        if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
        if (P.key(ev.key, env())) { ev.preventDefault(); ev.stopPropagation(); ui.draw(true); }
      });
      cv.addEventListener('focus', function () { ui.draw(true); });
      cv.addEventListener('blur', function () { ui.draw(true); });
    }
  }

  function setPanelView(index, viewId) {
    var panel = panels[index];
    panel.viewId = viewId;
    panel.wanted = viewId;
    if (panel.pick.value !== viewId) panel.pick.value = viewId;   // 外から呼ばれたときも見出しを合わせる
    store.prefs.panels[index] = viewId;
    ui.shell.savePrefs();
    mountPanelView(panel);
    fitHead(panel);
    ui.draw(true);
  }

  function setLayout(n) {
    if (document.body.classList.contains('solo')) leaveSolo();
    store.prefs.layout = n;
    ui.shell.savePrefs();
    buildPanels();
    ui.shell.syncTopbar();
    ui.draw(true);
  }

  var soloState = null;
  function soloPanel(panel) {
    if (document.body.classList.contains('solo')) { leaveSolo(); return; }
    document.body.classList.add('solo');
    soloState = { layout: store.prefs.layout, panels: store.prefs.panels.slice() };
    store.prefs.layout = 1;
    store.prefs.panels = [panel.viewId].concat(soloState.panels.filter(function (v) { return v !== panel.viewId; }));
    buildPanels();
    ui.shell.syncTopbar();
    ui.draw(true);
  }
  function leaveSolo() {
    if (!soloState) return;
    document.body.classList.remove('solo');
    store.prefs.layout = soloState.layout;
    store.prefs.panels = soloState.panels;
    soloState = null;
    buildPanels();
    ui.shell.syncTopbar();
    ui.draw(true);
  }

  // スマートフォンでは 1 枚ずつ。表示中のパネルにだけ data-current を付け、ほかは CSS で隠す。
  function syncVisibility() {
    var narrow = ui.shell.isNarrow();
    $('mobileNav').hidden = !narrow || panels.length <= 1;
    var k = clamp(store.mobilePanel, 0, panels.length - 1);
    panels.forEach(function (p, i) {
      if (i === k) p.box.setAttribute('data-current', ''); else p.box.removeAttribute('data-current');
    });
    var cur = panels[k], def = cur && ui.viewById[cur.viewId];
    $('mobileLabel').textContent = (k + 1) + ' / ' + panels.length + (def ? '　' + def.name : '');
    closeToolsMenu(false);
    fitHeads();
  }
  function stepMobile(d) {
    store.mobilePanel = (store.mobilePanel + d + panels.length) % panels.length;
    syncVisibility();
    ui.draw(true);
  }

  /* 図の読み方：js/content/help.js の HemoContent.readings[図のid] を正とし、
   * そこに無い図だけ、図のモジュールの reading を使う。 */
  function readingOf(def) {
    var c = ui.data && ui.data.readings ? ui.data.readings() : {};
    // 圧容積ループを右心系で見ているときは、右室の項（rv-loop）があればそちらを出す（図の別名。docs/UI.md）
    var o = store.viewOpts[def.id] || {};
    if (def.id === 'lv-loop' && o.side === 'rv' && c['rv-loop']) return c['rv-loop'];
    return c[def.id] || def.reading || {};
  }

  /* 図の切り替え（store.viewOpts）を外から変える（図の別名 rv-loop → 圧容積ループの右心系など）。
   * その図を出しているパネルの見出しのボタンも合わせる。 */
  function setViewOpts(viewId, opts) {
    var o = store.viewOpts[viewId] || (store.viewOpts[viewId] = {}), k;
    for (k in opts) o[k] = opts[k];
    panels.forEach(function (p) { if (p.viewId === viewId) { mountPanelView(p); fitHead(p); } });
    ui.draw(true);
  }

  function openReading(def) {
    var r = readingOf(def);
    ui.shell.openDialog({
      title: def.name + '：この図の読み方',
      build: function (body) {
        function list(title, items) {
          if (!items || !items.length) return;
          body.appendChild(el('h3', null, title));
          var ul = el('ul', 'reading-list');
          items.forEach(function (t) { ul.appendChild(el('li', null, typeof t === 'string' ? t : (t.text || ''))); });
          body.appendChild(ul);
        }
        body.appendChild(el('h3', null, 'やさしい説明'));
        body.appendChild(el('p', null, r.simple || '（この図の読み方は、これから入ります）'));
        body.appendChild(el('h3', null, '正確な説明'));
        body.appendChild(el('p', null, r.precise || '（これから入ります）'));
        if (r.axes && r.axes.length) {
          body.appendChild(el('h3', null, '軸と線'));
          var dl = el('dl');
          r.axes.forEach(function (a) { dl.appendChild(el('dt', null, a.name)); dl.appendChild(el('dd', null, a.text)); });
          body.appendChild(dl);
        }
        list('見どころ', r.points);
        list('この図の限界', r.limits);
        if (r.sources && r.sources.length) {
          var p = ui.controls.sourceLinks(r.sources);
          if (p) body.appendChild(p);
          var more = el('button', 'btn small quiet', 'この図の出典を一覧で見る');
          more.type = 'button';
          more.onclick = function () { ui.shell.openReferences(r.sources); };
          body.appendChild(more);
        }
      }
    });
  }

  // 図が後から登録された・置き換わったとき（準備中 → 本物）
  function onViewsChanged() {
    panels.forEach(function (p) {
      fillPick(p);
      if (p.wanted && ui.viewById[p.wanted] && (p.viewId !== p.wanted || ui.viewById[p.wanted] !== p.def)) {
        p.viewId = p.wanted;
        mountPanelView(p);
      }
    });
    fitHeads();
    ui.draw(true);
  }

  /* ---- 描画 ---- */

  function panelVisible(panel) { return panel.box.getClientRects().length > 0 && panel.box.offsetParent !== null; }

  function drawAll(force) {
    for (var i = 0; i < panels.length; i++) {
      var panel = panels[i], def = ui.viewById[panel.viewId];
      panel.def = def;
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
      try { def.draw(fitted.ctx, env); } catch (err) { drawError(fitted.ctx, fitted.w, fitted.h, def, err); }
      // 読み上げの説明は拍ごとに更新する（毎コマ変えると読み上げがあふれる）
      var bi = store.beat ? store.beat.beatIndex : 0;
      if (def.describe && panel._ariaBeat !== bi) {
        panel._ariaBeat = bi;
        var d = '';
        try { d = def.describe(env) || ''; } catch (e) { d = ''; }
        panel.canvas.setAttribute('aria-label', def.name + (d ? '。' + d : ''));
      }
    }
  }

  function drawError(ctx, w, h, def, err) {
    var c = ui.shell.colors();
    ctx.fillStyle = c.paper;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = c.danger;
    ctx.font = '13px ' + window.PlotKit.FONT_UI;
    ctx.textAlign = 'center';
    ctx.fillText(def.name + ' を描けませんでした', w / 2, h / 2);
    if (window.console) console.error('[view ' + def.id + ']', err);
  }

  ui.panels = {
    list: function () { return panels; },
    makeEnv: makeEnv, buildPanels: buildPanels, setLayout: setLayout, setPanelView: setPanelView,
    soloPanel: soloPanel, leaveSolo: leaveSolo, syncVisibility: syncVisibility, stepMobile: stepMobile,
    onViewsChanged: onViewsChanged, drawAll: drawAll, fitHeads: fitHeads, setViewOpts: setViewOpts
  };
})();
