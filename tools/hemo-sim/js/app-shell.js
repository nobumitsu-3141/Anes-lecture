/* 循環シミュレーター 第 2 版：画面の殻
 *
 * ダイアログ・報せ・「その他」のメニュー、画像で保存、配色と好み、数値の帯、上の帯（進行と記録）、
 * 下の引き出し、ページ全体のキー操作。パネル（図の舞台）は js/app-panels.js、操作の欄は js/app-controls.js。
 */
(function () {
  'use strict';
  var ui = window.HemoApp._ui, store = ui.store, u = ui.util;
  var $ = u.$, el = u.el, clear = u.clear, f = u.f;
  var narrowMQ = window.matchMedia ? window.matchMedia('(max-width: 599px)') : { matches: false };
  function isNarrow() { return narrowMQ.matches; }

  /* ============================================================
     1. ダイアログ（ページの中に作る）と報せ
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
      dialogStack.splice(dialogStack.indexOf(shut), 1);
      if (prev && prev.focus && document.contains(prev)) prev.focus();
    }
    function focusables() {
      return Array.prototype.filter.call(
        box.querySelectorAll('button, [href], input, select, textarea, [tabindex]'),
        function (n) { return !n.disabled && n.offsetParent !== null; });
    }
    function onKey(ev) {
      if (dialogStack[dialogStack.length - 1] !== shut) return;
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); shut(); return; }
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
     2. 画像で保存
     ============================================================ */

  var downloads = null;
  if (window.claude && typeof window.claude.use === 'function') {
    try {
      Promise.resolve(window.claude.use('downloads')).then(
        function (d) { downloads = d || null; }, function () { downloads = null; });
    } catch (e) { downloads = null; }
  }

  // 書き出しの大きさ：1280 × 900（CSS 画素）を 2 倍の画素で。文字 19px、線 2.4px、白地のテーマ。
  var EXPORT = { w: 1280, h: 900, scale: 2, fs: 19, lw: 2.4 };

  function exportPanel(panel) {
    var def = ui.viewById[panel.viewId];
    if (!def || def.kind !== 'canvas') { toast('この図は画像で保存できません（表の図です）。'); return; }
    var cv = document.createElement('canvas');
    cv.width = EXPORT.w * EXPORT.scale; cv.height = EXPORT.h * EXPORT.scale;
    var ctx = cv.getContext('2d');
    ctx.setTransform(EXPORT.scale, 0, 0, EXPORT.scale, 0, 0);
    def.draw(ctx, ui.panels.makeEnv(panel, EXPORT.w, EXPORT.h, true));
    var name = (def.name + '_' + scenarioName() + '.png').replace(/[\\/:*?"<>|\s]+/g, '_');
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
     3. 配色と好み
     ============================================================ */

  var colors = null, ourTheme;      // ourTheme：自分で付けた data-theme の値（閲覧環境の変更と見分ける）

  function refreshColors() {
    colors = window.PlotKit.readTheme(document.documentElement);
    ui.draw(true);
  }
  function setThemeAttr(v) {
    ourTheme = v;
    if (v) document.documentElement.setAttribute('data-theme', v);
    else document.documentElement.removeAttribute('data-theme');
  }
  // 「自動」では、閲覧環境が付けた値があればそれを残す。無ければ付けない（prefers-color-scheme に任せる）。
  function applyTheme(mode) {
    store.prefs.theme = mode;
    setThemeAttr(mode === 'auto' ? ui.hostTheme : mode);
    savePrefs();
    refreshColors();
    syncTopbar();
  }
  function initTheme() { ourTheme = document.documentElement.getAttribute('data-theme'); }
  function syncTheme() {
    if (store.prefs.theme !== 'auto') setThemeAttr(store.prefs.theme);
    document.body.classList.toggle('lecture', !!store.prefs.lecture);
    refreshColors();
  }
  function setLecture(on) {
    store.prefs.lecture = !!on;
    document.body.classList.toggle('lecture', !!on);
    savePrefs();
    ui.draw(true);
  }
  function savePrefs() {
    try {
      localStorage.setItem('hemo-sim-prefs', JSON.stringify({
        theme: store.prefs.theme, layout: store.prefs.layout, panels: store.prefs.panels,
        speed: store.speed, lecture: store.prefs.lecture
      }));
    } catch (e) { /* 保存できなくても動く */ }
  }
  function loadPrefs() {
    var p = null;
    try { p = JSON.parse(localStorage.getItem('hemo-sim-prefs') || 'null'); } catch (e) { p = null; }
    if (p) {
      if (p.theme) store.prefs.theme = p.theme;
      if (p.layout) store.prefs.layout = p.layout;
      if (p.speed) store.speed = p.speed;
      if (p.panels && p.panels.length) store.prefs.panels = p.panels;
      store.prefs.lecture = !!p.lecture;
      store.prefsSaved = p;
    }
    // 枚数を選んだことがなく、高さが低い画面（講義のプロジェクターの 1280×720 など）では 2 枚から始める
    if (!(p && p.layout) && window.innerHeight <= 760 && window.innerWidth >= 600) store.prefs.layout = 2;
  }

  /* ============================================================
     4. 数値の帯
     ============================================================ */

  var tileEls = {};
  function snapMark(i) {
    var svg = u.svg('svg');
    svg.setAttribute('class', 'mark');
    svg.setAttribute('viewBox', '0 0 16 8');
    svg.setAttribute('aria-hidden', 'true');
    var line = u.svg('path');
    line.setAttribute('d', 'M1 4h14');
    line.setAttribute('stroke', 'var(' + store.snapColor(i) + ')');
    line.setAttribute('stroke-width', '2.2');
    line.setAttribute('stroke-dasharray', window.PlotKit.SNAP_DASH[i % 3].join(' '));
    svg.appendChild(line);
    return svg;
  }

  function buildReadout() {
    var host = $('readout');
    clear(host);
    host.style.setProperty('--tiles', String(ui.data.TILES.length));
    ui.data.TILES.forEach(function (t) {
      var box = el('div', 'tile');
      var lab = el('div', 'tile-lab');
      lab.appendChild(el('span', 'full', t.lab));
      lab.appendChild(el('span', 'short', t.short || t.lab));
      box.appendChild(lab);
      var val = el('div', 'tile-val' + (t.alt ? ' alt' : ''));
      var num = el('span', 'n', '–');
      val.appendChild(num); val.appendChild(el('span', 'unit', t.unit));
      box.appendChild(val);
      var foot = el('div', 'tile-foot');
      var sub = el('span', 'tile-sub', '');
      var diff = el('span', 'tile-diff');
      foot.appendChild(sub); foot.appendChild(diff);
      box.appendChild(foot);
      host.appendChild(box);
      tileEls[t.id] = { box: box, num: num, sub: sub, diff: diff };
    });
  }

  function updateReadout() {
    var b = store.beat;
    if (!b) return;
    var snap = store.snapshots[0], shown = ui.data.TILES.length;
    ui.data.TILES.forEach(function (t) {
      var e = tileEls[t.id];
      // when が偽の枠は出さない（脈圧変動は換気しているときだけ）
      e.box.hidden = !!(t.when && !t.when(b, store));
      if (e.box.hidden) { shown--; return; }
      e.num.textContent = t.get(b, store);
      e.sub.textContent = t.sub ? t.sub(b, store) : '';
      clear(e.diff);
      var dn = t.diff(b, store), ds = snap ? t.diff(snap.beat, snap) : NaN;
      if (snap && isFinite(dn) && isFinite(ds)) {
        var d = dn - ds, r = Math.abs(d) < Math.pow(10, -t.dd) / 2 ? 0 : d;
        e.diff.appendChild(snapMark(0));
        e.diff.appendChild(el('span', null, 'A ' + (r > 0 ? '＋' : r < 0 ? '−' : '±') + f(Math.abs(d), t.dd)));
        e.diff.title = '記録 A（' + snap.label + '）との差' + (t.diffLab ? '（' + t.diffLab + '）' : '');
      } else e.diff.removeAttribute('title');
    });
    // 列の数は、出ている枠の数に合わせる（狭い画面では CSS の指定が優先される）
    $('readout').style.setProperty('--tiles', String(Math.max(1, shown)));
  }

  /* ============================================================
     5. 上の帯：進行・記録・その他のメニュー
     ============================================================ */

  function scenarioName() {
    var mods = Object.keys(ui.engine.mods()), r = ui.engine.params().reflex;
    return store.scenario.base
      + (store.scenario.adjusted ? '（調整）' : '')
      + (mods.length ? '＋' + mods.join('＋') : '')
      + (r ? (r < 0.8 ? '＋反射（弱い）' : '＋反射') : '');
  }

  function syncTopbar() {
    $('stateName').textContent = scenarioName();
    $('stateName').title = scenarioName();
    var run = $('btnRun');
    run.setAttribute('aria-pressed', String(store.running));
    run.querySelector('.label').textContent = store.running ? '一時停止' : '再生';
    run.querySelector('path').setAttribute('d', store.running ? 'M7 5v10M13 5v10' : 'M7 4.5v11l9-5.5z');
    $('speedSel').value = String(store.speed);
    Array.prototype.forEach.call(document.querySelectorAll('[data-layout-btn]'), function (b) {
      b.setAttribute('aria-pressed', String(parseInt(b.dataset.layoutBtn, 10) === store.prefs.layout));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-theme-btn]'), function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.themeBtn === store.prefs.theme));
    });
    renderSlots();
    syncBusy();
  }

  // 重い計算の進み具合は「落ち着くまで進める」のボタンの中に出す（目線が動かない）
  function syncBusy() {
    var btn = $('btnSettle'), lab = btn.querySelector('.label'), live = $('busy');
    syncCurveBadge();
    if (store.busy && store.busy.kind === 'settle') {
      lab.textContent = '進めています ' + Math.round(store.busy.ratio * 100) + '%';
      btn.setAttribute('aria-busy', 'true');
      btn.classList.add('working');
      btn.style.setProperty('--progress', Math.round(store.busy.ratio * 100) + '%');
      live.textContent = store.busy.label;
    } else {
      lab.textContent = '落ち着くまで進める';
      btn.removeAttribute('aria-busy');
      btn.classList.remove('working');
      live.textContent = '';
    }
  }

  // 曲線を計算し直している間の小さな表示（数値の帯の右上）。終わったら消える。
  function syncCurveBadge() {
    var badge = $('curveBadge');
    if (!badge) return;
    var c = store.eq && store.eq.curve, err = store.curveInfo.error;
    if (c && c.pending) {
      var b = store.busy && store.busy.kind === 'curve' ? store.busy : null;
      badge.textContent = '曲線を計算中' + (b ? ' ' + Math.round(b.ratio * 100) + '%' : '');
      badge.hidden = false;
      badge.classList.remove('err');
      badge.title = '統合心拍出量曲線を計算し直しています。そのあいだ、図には前の曲線が薄く出ます。';
    } else if (err) {
      badge.textContent = '曲線を求められませんでした';
      badge.title = err;
      badge.classList.add('err');
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  // 記録の枠は最初から 3 つ置く（記録しても上の帯の幅が変わらない）
  function renderSlots() {
    var host = $('snapSlots');
    clear(host);
    for (var i = 0; i < 3; i++) {
      var s = store.snapshots[i], name = 'ABC'.charAt(i);
      var b = el('button', 'slot' + (s ? ' filled' : ''));
      b.type = 'button';
      b.appendChild(snapMark(i));
      b.appendChild(el('span', 'letter', name));
      if (s) {
        b.appendChild(el('span', 'txt', s.label));
        b.title = '記録 ' + name + '：' + s.label + '（押すと比較の表を開きます）';
        b.setAttribute('aria-label', '記録 ' + name + '：' + s.label + '。比較の表を開く');
        b.onclick = function () { openDrawer('compare'); };
      } else {
        b.disabled = true;
        b.title = '記録 ' + name + '：まだありません';
        b.setAttribute('aria-label', '記録 ' + name + '：まだありません');
      }
      host.appendChild(b);
    }
  }

  function takeSnapshot() {
    if (store.snapshots.length >= 3) { toast('記録は 3 つまでです。「比較」の表で、どれかを消してください。'); return; }
    var cap = ui.engine.capture(), info = store.curveInfo;
    store.snapshots.push({
      name: 'ABC'.charAt(store.snapshots.length),
      label: scenarioName(),
      beat: cap.beat,
      params: cap.params,
      curve: store.curve && !info.pending ? store.curve.slice() : null,
      eq: cap.eq, cycle: cap.cycle, o2: cap.o2, vent: cap.vent,
      curveJob: info.pending ? ui.engine.pinCurve() : null      // 計算し直しの最中なら、届いたときに入れる
    });
    snapshotsChanged();
    toast('いまの状態を記録 ' + store.snapshots[store.snapshots.length - 1].name + ' にしました。条件を変えると、図に重ねて比べられます。');
  }
  function removeSnapshot(i) {
    store.snapshots.splice(i, 1);
    store.snapshots.forEach(function (q, k) { q.name = 'ABC'.charAt(k); });
    snapshotsChanged();
  }
  function snapshotsChanged() {
    syncTopbar(); updateReadout(); refreshDrawer(); store.emit('snapshots'); ui.draw(true);
  }

  function settle(done) {
    if (ui.engine.settling()) return;
    ui.engine.settleChunks(function () {
      ui.engine.requestCurve(0);
      afterBeat(); ui.draw(true);
      if (done) done();
    });
  }

  function buildTopbar() {
    $('btnRun').onclick = function () { ui.api.play(!store.running); ui.draw(true); };
    $('btnBeat').onclick = function () { ui.api.stepBeat(); };
    $('btnSettle').onclick = function () { settle(function () { toast('落ち着くまで進めました。'); }); };
    $('btnSnap').onclick = takeSnapshot;
    $('btnCompare').onclick = function () { openDrawer('compare'); };
    $('btnReset').onclick = resetAll;
    $('speedSel').onchange = function () { setSpeed(parseFloat($('speedSel').value)); };
    Array.prototype.forEach.call(document.querySelectorAll('[data-layout-btn]'), function (b) {
      b.onclick = function () { ui.panels.setLayout(parseInt(b.dataset.layoutBtn, 10)); };
    });
    $('btnMore').onclick = function () { toggleMenu(); };
    $('mobilePrev').onclick = function () { ui.panels.stepMobile(-1); };
    $('mobileNext').onclick = function () { ui.panels.stepMobile(1); };
    Array.prototype.forEach.call(document.querySelectorAll('[data-drawer-tab]'), function (b) {
      b.onclick = function () {
        if (drawerTab === b.dataset.drawerTab && drawerOpen()) closeDrawer();
        else openDrawer(b.dataset.drawerTab);
      };
    });
    store.on(function (what) {
      if (what === 'busy') syncBusy();
      else if (what === 'curve') syncCurveBadge();
    });
  }

  function setSpeed(v) { store.speed = v; savePrefs(); syncTopbar(); }
  function resetAll() {
    ui.engine.resetAll();
    ui.controls.syncKnobs(); syncTopbar(); ui.controls.onParamChange(null);
    toast('すべて基準に戻しました。');
  }

  /* ---- 「その他」のメニュー（狭い画面では、上の帯から外した操作もここに入る） ---- */

  var menuOpen = false;
  function toggleMenu(force) {
    var open = force != null ? force : !menuOpen;
    var menu = $('moreMenu'), btn = $('btnMore');
    menuOpen = open;
    btn.setAttribute('aria-expanded', String(open));
    if (!open) { menu.hidden = true; return; }
    buildMenu(menu);
    menu.hidden = false;
    var first = menu.querySelector('button:not([disabled]), select');
    if (first) first.focus();
  }
  function menuSection(menu, title) {
    var sec = el('div', 'menu-sec');
    if (title) sec.appendChild(el('div', 'menu-title', title));
    menu.appendChild(sec);
    return sec;
  }
  function menuBtn(host, label, fn, keepOpen) {
    var b = el('button', 'btn menu-item', label);
    b.type = 'button';
    b.onclick = function () { if (!keepOpen) toggleMenu(false); fn(b); };
    host.appendChild(b);
    return b;
  }
  function buildMenu(menu) {
    clear(menu);
    if (isNarrow()) {
      var s0 = menuSection(menu, '進行');
      var seg = el('div', 'segmented');
      seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', '速度');
      [0.25, 0.5, 1, 2, 4].forEach(function (v) {
        var b = el('button', 'btn', '×' + v);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(store.speed === v));
        b.onclick = function () { setSpeed(v); buildMenu(menu); };
        seg.appendChild(b);
      });
      s0.appendChild(seg);
      menuBtn(s0, '1 拍進める', function () { ui.api.stepBeat(); });
      menuBtn(s0, '落ち着くまで進める', function () { settle(function () { toast('落ち着くまで進めました。'); }); });
      var s1 = menuSection(menu, '記録');
      menuBtn(s1, 'いまの状態を記録する', takeSnapshot);
      menuBtn(s1, '記録を比べる', function () { openDrawer('compare'); });
      menuBtn(s1, 'すべて基準に戻す', resetAll);
    }
    var s2 = menuSection(menu, '表示');
    var th = el('div', 'segmented');
    th.setAttribute('role', 'group'); th.setAttribute('aria-label', '配色');
    [['auto', '自動'], ['light', '明'], ['dark', '暗']].forEach(function (o) {
      var b = el('button', 'btn', o[1]);
      b.type = 'button';
      b.dataset.themeBtn = o[0];
      b.setAttribute('aria-pressed', String(store.prefs.theme === o[0]));
      b.onclick = function () { applyTheme(o[0]); };
      th.appendChild(b);
    });
    var row = el('div', 'menu-row');
    row.appendChild(el('span', 'menu-lab', '配色'));
    row.appendChild(th);
    s2.appendChild(row);
    var lec = menuBtn(s2, '講義用の表示（図の文字と線を大きく）', function (b) {
      setLecture(!store.prefs.lecture);
      b.setAttribute('aria-pressed', String(!!store.prefs.lecture));
    }, true);
    lec.id = 'btnLecture';
    lec.setAttribute('aria-pressed', String(!!store.prefs.lecture));
    var s3 = menuSection(menu, '説明');
    menuBtn(s3, '使い方', openHelp);
    menuBtn(s3, '用語', openGlossary);
  }

  /* ============================================================
     6. 使い方・用語
     ============================================================ */

  function defList(body, rows) {
    var dl = el('dl');
    rows.forEach(function (r) { dl.appendChild(el('dt', null, r[0])); dl.appendChild(el('dd', null, r[1])); });
    body.appendChild(dl);
  }
  function openHelp() {
    openDialog({ title: '使い方', build: function (body) {
      body.appendChild(el('p', null, 'つまみや病態のボタンで条件を変えると、図と数値がその場で変わります。文言はこれから増えます。'));
      defList(body, ui.data.HELP);
    } });
  }
  function openGlossary() {
    openDialog({ title: '用語', build: function (body) {
      defList(body, ui.data.glossary().map(function (t) { return [t.term, t.text]; }));
    } });
  }

  /* ============================================================
     7. 下の引き出し（すべての数値、記録の比較、内部の値）
     ============================================================ */

  var drawerTab = 'all', drawerTimer = 0;
  function drawerOpen() { return $('drawer').getAttribute('data-open') === 'true'; }
  function openDrawer(tab) {
    drawerTab = tab;
    $('drawer').setAttribute('data-open', 'true');
    document.body.classList.add('drawer-open');
    syncDrawerTabs(); refreshDrawer();
    ui.panels.fitHeads();
    ui.draw(true);
  }
  function closeDrawer() {
    $('drawer').setAttribute('data-open', 'false');
    document.body.classList.remove('drawer-open');
    syncDrawerTabs(); ui.panels.fitHeads(); ui.draw(true);
  }
  function syncDrawerTabs() {
    var open = drawerOpen();
    Array.prototype.forEach.call(document.querySelectorAll('[data-drawer-tab]'), function (b) {
      b.setAttribute('aria-pressed', String(open && b.dataset.drawerTab === drawerTab));
    });
  }
  function refreshDrawer() {
    if (!drawerOpen()) return;
    var host = $('drawerBody');
    if (drawerTab === 'all') renderAllNumbers(host);
    else if (drawerTab === 'compare') renderCompare(host);
    else renderInternals(host);
  }
  function refreshDrawerThrottled() {
    if (drawerTimer) return;
    drawerTimer = setTimeout(function () { drawerTimer = 0; refreshDrawer(); }, 300);
  }

  // 値・単位の列幅を固定した表（表をまたいで値の右端がそろう）
  function gridTable(caption, cls) {
    var t = el('table', 'grid ' + (cls || ''));
    if (caption) t.appendChild(el('caption', null, caption));
    return t;
  }
  function row3(tb, a, b, c) {
    var tr = el('tr');
    tr.appendChild(el('td', null, a));
    tr.appendChild(el('td', 'num', b));
    tr.appendChild(el('td', 'unit', c));
    tb.appendChild(tr);
  }

  function renderAllNumbers(host) {
    var b = store.beat;
    clear(host);
    if (!b) return;
    var wrap = el('div', 'col2');
    ui.data.ALL_ROWS.forEach(function (sec) {
      var t = gridTable(sec.g, 'fixed3'), tb = el('tbody');
      sec.rows.forEach(function (r) { row3(tb, r[0], r[1](b, store), r[2]); });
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
    var t = gridTable('いまの状態と記録の比較', 'compare'), thead = el('thead'), tr = el('tr');
    tr.appendChild(el('th', 'name', '項目'));
    tr.appendChild(el('th', 'num', 'いま'));
    store.snapshots.forEach(function (s, i) {
      var th = el('th', 'num snap-col');
      var head = el('div', 'snap-head');
      head.appendChild(snapMark(i));
      head.appendChild(el('span', null, '記録 ' + s.name));
      th.appendChild(head);
      var lab = el('div', 'snap-label', s.label);
      lab.title = s.label;
      th.appendChild(lab);
      var x = el('button', 'btn small quiet', '消す');
      x.type = 'button';
      x.setAttribute('aria-label', '記録 ' + s.name + ' を消す');
      x.onclick = function () { removeSnapshot(i); };
      th.appendChild(x);
      tr.appendChild(th);
    });
    tr.appendChild(el('th', 'unit', '単位'));
    thead.appendChild(tr);
    t.appendChild(thead);
    var tb = el('tbody'), rows = [];
    ui.data.ALL_ROWS.forEach(function (sec) { rows = rows.concat(sec.rows); });
    rows.forEach(function (r) {
      var row = el('tr');
      row.appendChild(el('td', null, r[0]));
      row.appendChild(el('td', 'num now', r[1](store.beat, store)));
      store.snapshots.forEach(function (s) { row.appendChild(el('td', 'num', r[1](s.beat, s))); });
      row.appendChild(el('td', 'unit', r[2]));
      tb.appendChild(row);
    });
    t.appendChild(tb);
    var wrap = el('div', 'table-scroll');
    wrap.appendChild(t);
    host.appendChild(wrap);
  }

  function renderInternals(host) {
    clear(host);
    var b = store.beat;
    if (!b) return;
    var it = ui.engine.internals(), total = 0;
    var t = gridTable('血液の分布と内部の値', 'fixed3'), tb = el('tbody');
    it.volumes.forEach(function (p) { total += p[1]; row3(tb, p[0], f(p[1]), 'mL'); });
    [
      ['負荷血液量の合計', f(total), 'mL'],
      ['無負荷血液量', f(it.vu), 'mL'],
      ['全血液量', f(it.tbv), 'mL'],
      ['右房の経壁圧', f(b.cvp - b.pit - b.pperi, 1), 'mmHg'],
      ['左室の拡張末期の経壁圧', f(b.edp - b.pit - b.pperi, 1), 'mmHg'],
      ['静脈還流に対する抵抗', f(b.rvr / 0.06, 2), 'mmHg·分/L'],
      ['反射の出力（−0.6〜1）', f(it.reflex, 2), ''],
      ['いま効いている心拍数', f(it.hr), '/分'],
      ['いま効いている左室の収縮性', f(it.eesLv, 2), 'mmHg/mL'],
      ['いま効いている体血管抵抗', f(it.svr), 'dyn·秒/cm⁵'],
      ['静脈還流平面の係数 W', f(it.W, 2), 'mmHg·秒/mL'],
      ['平面の式の残差', f(it.residual, 1), 'mL'],
      ['流れ以外で出入りした量（0 のはず）', f(it.volLeak, 3), 'mL'],
      ['曲線の計算', (store.eq.curve.pending ? '計算中' : '済み')
        + '（' + (store.curveInfo.via === 'worker' ? '別スレッド' : store.curveInfo.via === 'main' ? '画面側で 1 点ずつ' : '混在')
        + '・' + f(store.curveInfo.ms) + ' ミリ秒）', ''],
      ['計算が拍を捨てた回数の最後の理由', store.fault ? store.fault.reason : 'なし', '']
    ].forEach(function (r) { row3(tb, r[0], r[1], r[2]); });
    t.appendChild(tb);
    host.appendChild(t);
  }

  /* ============================================================
     8. 拍が進んだあと・ページ全体のキーと変化への追従
     ============================================================ */

  function afterBeat(fromTick) {
    updateReadout();
    if (fromTick) refreshDrawerThrottled(); else refreshDrawer();
    if (ui.controls && ui.controls.renderOxyNumbers) ui.controls.renderOxyNumbers();
  }

  // スペース・ピリオドの短縮キーを横取りしてよいか（操作できる要素にフォーカスがあるときは横取りしない）
  function isInteractive(t) {
    if (!t || t === document.body || t === document.documentElement) return false;
    if (t.isContentEditable) return true;
    var tag = t.tagName;
    if (/^(INPUT|SELECT|TEXTAREA|BUTTON|SUMMARY|A|OPTION|OUTPUT|LABEL)$/.test(tag)) return true;
    var role = t.getAttribute && t.getAttribute('role');
    if (role && /^(tab|button|link|menuitem|checkbox|radio|slider|switch|option)$/.test(role)) return true;
    if (t.hasAttribute && t.hasAttribute('tabindex') && t.tabIndex >= 0) return true;
    return false;
  }

  function wireGlobal() {
    document.addEventListener('keydown', function (ev) {
      if (dialogStack.length) return;
      if (ev.key === 'Escape') {
        if (menuOpen) { toggleMenu(false); $('btnMore').focus(); return; }
        if (document.body.classList.contains('solo')) { ui.panels.leaveSolo(); return; }
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (isInteractive(ev.target)) return;
      if (ev.key === ' ') { ev.preventDefault(); ui.api.play(!store.running); ui.draw(true); }
      else if (ev.key === '.') { ev.preventDefault(); ui.api.stepBeat(); }
    });
    document.addEventListener('pointerdown', function (ev) {
      if (menuOpen && !$('moreMenu').contains(ev.target) && ev.target !== $('btnMore') && !$('btnMore').contains(ev.target)) toggleMenu(false);
    });
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq.addEventListener) mq.addEventListener('change', refreshColors);
      if (narrowMQ.addEventListener) narrowMQ.addEventListener('change', function () { toggleMenu(false); ui.panels.syncVisibility(); ui.draw(true); });
    }
    // 閲覧環境が data-theme を付け替えたら、その値を覚えて描き直す（好みの設定は上書きしない）
    new MutationObserver(function () {
      var v = document.documentElement.getAttribute('data-theme');
      if (v !== ourTheme) { ui.hostTheme = v; ourTheme = v; }
      refreshColors();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    window.addEventListener('resize', function () { ui.panels.syncVisibility(); ui.draw(true); });
    document.addEventListener('visibilitychange', function () { ui.loop.lastTs = 0; });
  }

  ui.shell = {
    openDialog: openDialog, toast: toast, exportPanel: exportPanel, EXPORT: EXPORT,
    colors: function () { return colors; },
    initTheme: initTheme, syncTheme: syncTheme, applyTheme: applyTheme, setLecture: setLecture,
    loadPrefs: loadPrefs, savePrefs: savePrefs,
    buildReadout: buildReadout, updateReadout: updateReadout, snapMark: snapMark,
    scenarioName: scenarioName, syncTopbar: syncTopbar, buildTopbar: buildTopbar,
    takeSnapshot: takeSnapshot, removeSnapshot: removeSnapshot, settle: settle,
    openDrawer: openDrawer, closeDrawer: closeDrawer, refreshDrawer: refreshDrawer, syncDrawerTabs: syncDrawerTabs,
    afterBeat: afterBeat, wireGlobal: wireGlobal, isNarrow: isNarrow, isInteractive: isInteractive,
    dialogOpen: function () { return dialogStack.length > 0; }
  };
})();
