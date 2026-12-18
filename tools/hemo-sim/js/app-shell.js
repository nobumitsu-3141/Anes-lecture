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
    var box = el('div', 'dialog' + (opts.cls ? ' ' + opts.cls : ''));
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

  /* 知らせ（toast）。図の上には出さない（FC-i）：
   *   2 列の画面（図＋操作）：操作の列の下端に、操作の列の幅の中で出す
   *   1 列の画面：画面の下端に、左右の余白を残して幅いっぱいに出す（CSS）
   * 読み上げは role="status"・aria-live で保つ。 */
  var toastTimer = null;
  function placeToast(t) {
    var side = document.querySelector('.controls');
    var twoCol = window.innerWidth >= 1024 && side && side.getClientRects().length && !document.body.classList.contains('solo');
    if (!twoCol) { t.style.left = ''; t.style.width = ''; t.style.bottom = ''; t.classList.remove('in-side'); return; }
    var r = side.getBoundingClientRect(), pad = 12;
    var bottom = Math.max(pad, window.innerHeight - Math.min(r.bottom, window.innerHeight) + pad);
    t.classList.add('in-side');
    t.style.left = Math.round(r.left + pad) + 'px';
    t.style.width = Math.round(Math.max(160, r.width - 2 * pad)) + 'px';
    t.style.bottom = Math.round(bottom) + 'px';
  }
  function toast(text) {
    var t = $('toast');
    t.hidden = false;
    t.textContent = text;
    placeToast(t);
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
    // 枚数を選んだことがなければ、画面の大きさで決める（docs/UI.md「図の枚数」）
    if (!(p && p.layout)) store.prefs.layout = defaultLayout();
  }
  /* 既定の図の枚数：幅 1360 以上かつ高さ 800 以上 → 4 枚、幅 1024 以上 → 2 枚、それ未満 → 1 枚。
   * 利用者が選んだ枚数（prefs.layout の保存）があれば、そちらが優先される。 */
  function defaultLayout() {
    var w = window.innerWidth, h = window.innerHeight;
    return (w >= 1360 && h >= 800) ? 4 : (w >= 1024 ? 2 : 1);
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
      // 項目名は、用語集に見出しがあれば押せる（押すと用語の説明が出る）
      var lab;
      if (ui.data.term(t.term)) {
        lab = el('button', 'tile-lab as-term');
        lab.type = 'button';
        lab.title = t.lab + 'の説明';
        lab.setAttribute('aria-label', t.lab + 'の説明');
        lab.onclick = function () { openTerm(t.term); };
      } else {
        lab = el('div', 'tile-lab');
      }
      // 名前は幅で変えない。区切り（parts）があれば、狭い枠ではそこで折り返す（語の途中では折らない）
      var full = el('span', 'full');
      (t.parts || [t.lab]).forEach(function (part) { full.appendChild(el('span', 'seg', part)); });
      lab.appendChild(full);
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
    /* 時間の基準の添え書き：帯の数値は呼吸 1 周期の平均（経過の図の右の列は拍ごとの値なので、同じ時点でも数字が違う）。
     * 場所を取らないよう、最初の枠（項目名が短い）の右上に小さく置く。項目名のボタンの上に重なるので、押しても下の項目名に届く
     * （pointer-events: none。説明は「すべての数値」の頭と、帯の読み上げの名前にもある） */
    var first = host.firstChild;
    if (first) {
      var basis = el('span', 'tile-basis');
      basis.appendChild(el('span', 'long', '呼吸 1 周期の平均'));
      basis.appendChild(el('span', 'short', '周期平均'));
      basis.title = '数値の帯の値は、呼吸 1 周期の平均です（拍ごとに直近の 1 周期ぶんで平均し直します）。'
        + '経過の図の右の列は拍ごとの値なので、同じ時点でも数字が少し違います。';
      first.appendChild(basis);
    }
    host.setAttribute('aria-label', 'いまの数値（呼吸 1 周期の平均）');
  }

  // 数値の帯・表が読む「表示の拍」（呼吸 1 周期ぶんの平均。docs/UI.md「数値の帯の平均」）
  function dispBeat() { return store.disp || store.beat; }
  function snapDisp(s) { return (s && (s.disp || s.beat)) || null; }

  function updateReadout() {
    var b = dispBeat();
    if (!b) return;
    var snap = store.snapshots[0], shown = ui.data.TILES.length;
    ui.data.TILES.forEach(function (t) {
      var e = tileEls[t.id];
      // when が偽の枠は出さない（脈圧変動は換気しているときだけ）
      e.box.hidden = !!(t.when && !t.when(b, store));
      if (e.box.hidden) {
        // 隠すときは中身も消す（前の状態の値を隠れたまま残さない。開いた直後と同じ「–」にする）
        shown--;
        e.num.textContent = '–'; e.sub.textContent = ''; clear(e.diff); e.diff.removeAttribute('title');
        return;
      }
      e.num.textContent = t.get(b, store);
      e.sub.textContent = t.sub ? t.sub(b, store) : '';
      // 短くした添え書き（脈圧変動の「読めない理由」）は、全文を title で読めるようにする
      var sTitle = t.subTitle ? t.subTitle(b, store) : '';
      if (sTitle) e.sub.title = sTitle; else e.sub.removeAttribute('title');
      clear(e.diff);
      var dn = t.diff(b, store), ds = snap ? t.diff(snapDisp(snap), snap) : NaN;
      if (snap && isFinite(dn) && isFinite(ds)) {
        var d = dn - ds, r = Math.abs(d) < Math.pow(10, -t.dd) / 2 ? 0 : d;
        e.diff.appendChild(snapMark(0));
        e.diff.appendChild(el('span', null, 'A ' + (r > 0 ? '＋' : r < 0 ? '−' : '±') + f(Math.abs(d), t.dd)));
        e.diff.title = '記録 A（' + snap.label + '）との差' + (t.diffLab ? '（' + t.diffLab + '）' : '');
      } else e.diff.removeAttribute('title');
    });
    // 列の数は、出ている枠の数に合わせる（狭い画面では CSS の指定が優先される）
    $('readout').style.setProperty('--tiles', String(Math.max(1, shown)));
    updateStatusBar();
  }

  /* 数値の帯の下の、細い知らせの帯
   *   ・反射が働いているとき：どの成分がどれだけ働いているか
   *   ・まだ落ち着いていないとき：「変化の途中」
   *   ・計算が丸めたり立て直したりしたとき：その知らせ */
  /* 循環が成り立たない状態か（docs/UI.md「循環が成り立たない状態の知らせ」）。store.avg（呼吸 1 周期の平均）で判定する。
   * 目安はモデルの読みの範囲としての目安で、診断の基準ではない。計算は変えない。 */
  var COLLAPSE = { map: 30, flow: 1.0, lap: 0 };
  var collapseOn = false;
  function collapseWhy() {
    var a = store.avg, why = [];
    if (!a) return why;
    if (isFinite(a.map) && a.map < COLLAPSE.map) why.push('平均動脈圧 ' + f(a.map, 0) + ' mmHg（目安 ' + COLLAPSE.map + ' 未満）');
    if (isFinite(a.flow) && a.flow < COLLAPSE.flow) why.push('全身への流量 ' + f(a.flow, 1) + ' L/分（補助循環を含む。目安 ' + COLLAPSE.flow.toFixed(1) + ' 未満）');
    if (isFinite(a.lap) && a.lap < COLLAPSE.lap) why.push('平均の左房圧 ' + f(a.lap, 1) + ' mmHg（0 未満）');
    return why;
  }
  function updateStatusBar() {
    var host = $('statusBar');
    if (!host) return;
    var items = [];
    var st = store.steady;
    /* 循環が成り立たない状態の知らせ（1 つだけ。いちばん前に置く）。落ち着かせている最中・「変化の途中」の札が
     * 出ているあいだは出さない。出すのは、落ち着いた周期（cycle.steady.ok）で目安に当たったとき。出たあとは、
     * 「変化の途中」になるか目安から外れるまで出し続ける（周期ごとのうなりで点滅させない）。 */
    /* 「変化の途中」は、操作した直後から出す。store.steady は計算の周期の終わりにしか更新されないので
     * （換気中は最大で呼吸 1 周期ぶん遅れる）、直前の操作（engine.justChanged）も直に見る。 */
    var fresh = !!(ui.engine.justChanged && ui.engine.justChanged());
    var movingNow = !ui.engine.settling() && ((!!st && st.settling) || fresh);
    var why = collapseWhy(), calm = !ui.engine.settling() && !!st && !st.settling && !fresh;
    collapseOn = !!(why.length && calm && (st.ok || collapseOn));
    if (collapseOn) {
      items.push({ cls: 'warn collapse', text: '循環が成り立たない状態です。モデルが扱える範囲の外の読みなので、数値をそのまま臨床像として読まないでください',
        title: '当たった目安：' + why.join('、') + '。目安はモデルの読みの範囲としての目安で、診断の基準ではありません。' });
    }
    if (movingNow) {
      // 計算の判定（cycle.steady）の内訳で、何が動いているかを出し分ける
      var why = [];
      if (st && st.reflex) why.push('反射による調節がまだ動いています（静脈の調節は 1 分ほどかかります）。');
      if (st && st.flow) why.push('流量がまだ動いています。');
      if (!why.length) why.push('まだ落ち着いていません。');
      items.push({ cls: 'moving', text: '変化の途中（まだ落ち着いていません）',
        title: why.join('') + '「落ち着くまで進める」で落ち着いた状態まで進められます。' });
    }
    // 反射の利得は、入っているあいだ、いつもこの場所に出す（病態が反射を動かしたことが分かるように）
    /* 反射の状態は、利得が 0（切）のときも必ず見えるようにする（基準・頻脈・徐脈・心房細動・換気の病態は
       反射 0 が設計の肝なので、「札が無い＝切」では伝わらない）。切のときは薄い色の札にする。 */
    var rtext = reflexText(), rtitle = '圧受容器反射の利得（0 で切、1 で健常な覚醒時。全身麻酔中の目安は 0.3〜0.5）。つまみの「反射の利得」と同じ値です。';
    if (rtext) items.push({ cls: 'reflex gain', text: rtext, title: rtitle });
    else items.push({ cls: 'reflex gain off', text: '反射 切', title: rtitle });
    var parts = ui.engine.reflexParts ? ui.engine.reflexParts() : [];
    if (parts.length) {
      parts.forEach(function (p) {
        items.push({
          cls: 'reflex-part',
          text: p.label + ' ' + (p.pct > 0 ? '＋' : '−') + Math.abs(p.pct).toFixed(0) + '%',
          title: isFinite(p.from)
            ? p.label + '：つまみの値 ' + f(p.from, 2) + ' → いま効いている値 ' + f(p.to, 2)
            : p.label + 'への上乗せ（反射の出力から）'
        });
      });
    }
    (store.warnings || []).forEach(function (w) {
      items.push({ cls: 'warn', text: typeof w === 'string' ? w : (w.text || w.message || '計算からの知らせ'), title: '計算からの知らせ' });
    });
    if (store.fault) {
      items.push({ cls: 'warn', text: '計算が拍を立て直しました（' + store.fault.reason + '）', title: '非数などが出たため、直前の健全な状態に戻しました。' });
    }
    var same = items.map(function (i) { return i.cls + i.text; }).join('|');
    if (host._sig === same) return;
    host._sig = same;
    clear(host);
    host.hidden = !items.length;
    items.forEach(function (i) {
      var s = el('span', 'status-chip ' + i.cls, i.text);
      if (i.title) s.title = i.title;
      host.appendChild(s);
    });
  }

  /* ============================================================
     5. 上の帯：進行・記録・その他のメニュー
     ============================================================ */

  // 反射の利得（0〜1）を短く。0 や未設定なら空文字。
  function reflexText() {
    var r = ui.engine.params().reflex;
    if (r === true) r = 1;
    if (r === false || r == null) r = 0;
    if (!(typeof r === 'number' && isFinite(r)) || r === 0) return '';
    return '反射 ' + (Math.round(r * 100) / 100);
  }

  /* 状態の名前（上の帯・知らせ・記録の名前・症例の始まりで同じ作り方。病態と段階の名前は
   * ui.controls.presetName が「病態の名前：段階の名前」で作る）。括弧を重ねないよう、足すものは「＋」でつなぐ。 */
  function scenarioName() {
    var mods = Object.keys(ui.engine.mods()), r = reflexText();
    return store.scenario.base
      + (store.scenario.adjusted ? '＋調整' : '')
      + (mods.length ? '＋' + mods.join('＋') : '')
      + (r ? '＋' + r : '');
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
      // 文字は出さず、小さな印だけにする（同じ知らせは 3 次元の図の中にある。K4）
      var b = store.busy && store.busy.kind === 'curve' ? store.busy : null;
      badge.textContent = '';
      badge.hidden = false;
      badge.classList.remove('err');
      badge.classList.add('dot');
      badge.title = '統合心拍出量曲線を計算し直しています'
        + (b ? '（' + Math.round(b.ratio * 100) + '%）' : '') + '。そのあいだ、図には前の曲線が薄く出ます。';
      badge.setAttribute('aria-label', badge.title);
    } else if (err) {
      badge.textContent = '曲線なし';
      badge.title = '統合心拍出量曲線を求められませんでした：' + err;
      badge.setAttribute('aria-label', badge.title);
      badge.classList.add('err');
      badge.classList.remove('dot');
      badge.hidden = false;
    } else {
      badge.hidden = true;
      badge.classList.remove('dot');
      badge.removeAttribute('aria-label');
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
    /* 落ち着いていないうちに記録したら、名札にそう書く（上の帯の枠・比較の表の見出しに出る）。
     * 判定：落ち着かせている最中、落ち着きの判定が「変化の途中」、または直前の操作から呼吸 2 周期ぶん経っていない。 */
    var moving = !!(ui.engine.settling() || (store.steady && store.steady.settling) || ui.engine.justChanged());
    store.snapshots.push({
      name: 'ABC'.charAt(store.snapshots.length),
      label: scenarioName() + (moving ? '（変化の途中）' : ''),
      moving: moving,
      beat: cap.beat,
      disp: cap.disp ? mergeDisp(cap.beat, cap.disp) : cap.beat,
      avg: cap.avg,
      params: cap.params,
      curve: store.curve && !info.pending ? store.curve.slice() : null,
      eq: cap.eq, cycle: cap.cycle, o2: cap.o2, vent: cap.vent,
      state: plainCopy(ui.engine.state()),                    // いまの状態（つまみ・上乗せ・酸素の入力・病態と段階）
      curveJob: info.pending ? ui.engine.pinCurve() : null      // 計算し直しの最中なら、届いたときに入れる
    });
    snapshotsChanged();
    toast('いまの状態を記録 ' + store.snapshots[store.snapshots.length - 1].name + ' にしました。条件を変えると、図に重ねて比べられます。'
      + (moving ? 'まだ落ち着いていないので、名札に「変化の途中」と付けました（「落ち着くまで進める」のあとで記録し直せます）。' : ''));
  }
  function mergeDisp(beat, own) {
    var d = Object.create(beat), k;
    for (k in own) d[k] = own[k];
    return d;
  }
  function removeSnapshot(i) {
    store.snapshots.splice(i, 1);
    store.snapshots.forEach(function (q, k) { q.name = 'ABC'.charAt(k); });
    snapshotsChanged();
  }
  function snapshotsChanged() {
    syncTopbar(); updateReadout(); refreshDrawer(); store.emit('snapshots'); ui.draw(true);
  }
  function plainCopy(x) { try { return JSON.parse(JSON.stringify(x)); } catch (e) { return null; } }

  /* 記録の持ち越し（docs/UI.md 12 章）。記録を軽い形の素の JSON にする。
   * 入れるもの：名前・名札・数値の帯の値（disp の自前の値）・周期の平均（avg・cycle）・酸素・換気・つまみ（params）・
   * いまの状態（state）・拍（beat。1 拍の時系列 wave を含む。圧容積ループと波形の重ね描き用）・循環平衡（eq の点・面・
   * 曲線）・統合心拍出量曲線の点（curve）。配列の中の数（時系列・曲線の点）だけ有効数字 5 桁に丸める（表に出る値は丸めない。
   * 非数は文字で残して戻す）。
   * 入れないもの：beat の別名（lvV など。戻すときに作り直す）・計算し直し中の曲線の予約（curveJob）。
   * 全体が SNAP_LIMIT を超えるときは、時系列と曲線の点（wave・eq.guyton・eq.curve・curve）を落として数値だけにする
   * （その記録は、圧容積ループ・波形・曲線の重ね描きに出ない。図は足りない記録を飛ばす）。 */
  var SNAP_LIMIT = 180 * 1024;
  var BEAT_ALIAS = { lvV: 1, lvP: 1, rvV: 1, rvP: 1 };
  function packNum(x, inArr) {
    if (typeof x === 'number') return isFinite(x) ? (inArr ? Number(x.toPrecision(5)) : x) : String(x);
    if (x == null || typeof x !== 'object') return x;
    if (ArrayBuffer.isView(x) || Array.isArray(x)) return Array.prototype.map.call(x, function (v) { return packNum(v, true); });
    var o = {}, k;
    for (k in x) if (Object.prototype.hasOwnProperty.call(x, k) && typeof x[k] !== 'function' && x[k] !== undefined) o[k] = packNum(x[k], inArr);
    return o;
  }
  function unpackNum(x) {
    if (x === 'NaN') return NaN;
    if (x === 'Infinity') return Infinity;
    if (x === '-Infinity') return -Infinity;
    if (x == null || typeof x !== 'object') return x;
    if (Array.isArray(x)) return x.map(unpackNum);
    var o = {}, k;
    for (k in x) o[k] = unpackNum(x[k]);
    return o;
  }
  function packOne(q, lite) {
    var beat = {}, k;
    for (k in (q.beat || {})) if (!BEAT_ALIAS[k] && !(lite && k === 'wave')) beat[k] = q.beat[k];
    var own = {};
    if (q.disp && q.disp !== q.beat) for (k in q.disp) if (Object.prototype.hasOwnProperty.call(q.disp, k)) own[k] = q.disp[k];
    var eq = q.eq ? { point: q.eq.point, surface: q.eq.surface, guyton: lite ? null : q.eq.guyton, curve: lite ? null : q.eq.curve } : null;
    return packNum({ label: q.label, beat: beat, disp: own, avg: q.avg, params: q.params, state: q.state || null,
      curve: lite ? null : q.curve, eq: eq, cycle: q.cycle, o2: q.o2, vent: q.vent, lite: !!lite });
  }
  /* 上限を超えるときは、大きい記録から 1 つずつ「数値だけ」にする（全部をまとめて落とさない）。
   * 遅い心拍では 1 つの記録の時系列が大きくなるので、ふつうは 1 つ落とせば残りの線は残せる。 */
  function packSnapshots() {
    try {
      var packed = store.snapshots.map(function (q) { return packOne(q, false); });
      var lite = packed.map(function () { return false; });
      var guard = packed.length;
      while (JSON.stringify(packed).length > SNAP_LIMIT && guard-- > 0) {
        var worst = -1, worstLen = -1;
        packed.forEach(function (p, i) {
          if (lite[i]) return;
          var n = JSON.stringify(p).length;
          if (n > worstLen) { worstLen = n; worst = i; }
        });
        if (worst < 0) break;
        lite[worst] = true;
        packed[worst] = packOne(store.snapshots[worst], true);
      }
      return packed;
    } catch (e) { return []; }
  }
  // 持ち越した記録を戻す。形の合わないものは捨てる。古い形（記録なし）なら何もしない
  function restoreSnapshots(list) {
    if (!Array.isArray(list)) return;
    var out = [];
    list.slice(0, 3).forEach(function (raw) {
      if (!raw || typeof raw !== 'object' || !raw.beat || typeof raw.beat !== 'object') return;
      var q = unpackNum(raw), b = q.beat;
      if (!(isFinite(b.map) && isFinite(b.hr))) return;
      if (b.wave && typeof b.wave === 'object') { b.lvV = b.wave.vLv; b.lvP = b.wave.pLv; b.rvV = b.wave.vRv; b.rvP = b.wave.pRv; }
      out.push({
        name: 'ABC'.charAt(out.length), label: typeof q.label === 'string' ? q.label : '記録',
        beat: b, disp: q.disp && typeof q.disp === 'object' ? mergeDisp(b, q.disp) : b,
        avg: q.avg || null, params: q.params || {}, state: q.state || null,
        curve: Array.isArray(q.curve) ? q.curve : null,
        eq: q.eq && typeof q.eq === 'object' ? q.eq : { point: null, surface: null, guyton: null, curve: null },
        cycle: q.cycle || null, o2: q.o2 || null, vent: q.vent || null, curveJob: null, restored: true, lite: !!q.lite
      });
    });
    store.snapshots = out;
  }

  /* 落ち着くまで進める（入口はここ 1 つ。判定は計算の settleJob。docs/UI.md「落ち着かせ方」）。
   * 別の操作で途中でやめたときは done を呼ばず、cancelled を呼ぶ。 */
  function settle(done, cancelled) {
    ui.engine.settle({
      onTick: function () { afterBeat(true); },
      onDone: function (info) {
        ui.engine.requestCurve(0);
        afterBeat(); ui.draw(true);
        if (done) done(info);
      },
      onCancel: cancelled || null
    });
  }
  /* 終わったときの知らせ。落ち着いたと判定したか、上限の拍数まで進めても判定を満たさなかったかで出し分ける
   * （うそを言わない）。prefix は「○○にしました。」など。 */
  function settleText(prefix, info) {
    if (info && info.converged) return (prefix || '') + '落ち着いたところで止めています。';
    var n = info && isFinite(info.beats) ? info.beats : null;
    return (prefix || '') + (n != null ? n + ' 拍進めましたが、' : '') + 'まだ少し動いています。';
  }
  function settleButton() {
    if (ui.engine.settling()) return;
    settle(function (info) { toast(info && info.converged ? '落ち着くまで進めました。' : settleText('', info)); });
  }

  function buildTopbar() {
    $('btnRun').onclick = function () { ui.api.play(!store.running); ui.draw(true); };
    $('btnBeat').onclick = function () { ui.api.stepBeat(); };
    $('btnSettle').onclick = settleButton;
    $('btnSnap').onclick = takeSnapshot;
    $('btnCompare').onclick = function () { openDrawer('compare'); };
    $('btnReset').onclick = resetAll;
    $('speedSel').onchange = function () { setSpeed(parseFloat($('speedSel').value)); };
    Array.prototype.forEach.call(document.querySelectorAll('[data-layout-btn]'), function (b) {
      b.onclick = function () { ui.panels.setLayout(parseInt(b.dataset.layoutBtn, 10)); };
    });
    $('btnMore').onclick = function () { toggleMenu(); };
    // はじめての人の入口（上の帯の「その他」の隣。狭い画面でも押せるように wide-only にしない）
    if ($('btnHowto')) $('btnHowto').onclick = function () { openHelp(); };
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
      else if (what === 'params') updateStatusBar();   // つまみ・介入の直後に「変化の途中」を出す（次の拍を待たない）
    });
  }

  function setSpeed(v) { store.speed = v; savePrefs(); syncTopbar(); }
  /* すべて基準に戻す：開いた直後と同じ、落ち着いた基準の状態にする（計算の状態も作り直す。engine.resetAll）。 */
  function resetAll() {
    ui.engine.resetAll();
    ui.controls.resetUiState();
    ui.controls.syncKnobs(); syncTopbar(); ui.controls.onParamChange(null);
    ui.engine.requestCurve(0);
    afterBeat(); ui.draw(true);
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
    // メニューは閉じると中のボタンが消えるので、先に「その他」へフォーカスを戻す（ダイアログを閉じたらそこへ戻る）
    b.onclick = function () { if (!keepOpen) { toggleMenu(false); $('btnMore').focus(); } fn(b); };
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
      menuBtn(s0, '落ち着くまで進める', settleButton);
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
    menuBtn(s3, '用語集', function () { openGlossary(); });
    menuBtn(s3, '出典の一覧', openReferences);
    menuBtn(s3, 'このモデルの限界', openLimits);
    menuBtn(s3, '注意書き', openNotice);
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
      defList(body, ui.data.howto().map(function (t) {
        return Array.isArray(t) ? t : [t.title, t.text];
      }));
      body.appendChild(el('h3', null, 'キーボードの近道'));
      body.appendChild(el('p', null, '文字を打てる欄（入力欄・選択肢）にいるときは働きません。ボタンにフォーカスがあっても働きます（Space と Enter だけはボタンの操作が優先されます）。'));
      var t = el('table', 'grid keys'), tb = el('tbody');
      SHORTCUTS.forEach(function (k) {
        var tr = el('tr');
        var th = el('th', null);
        th.scope = 'row';
        k.keys.forEach(function (x, i) { if (i) th.appendChild(document.createTextNode(' ')); th.appendChild(el('kbd', null, x)); });
        tr.appendChild(th);
        tr.appendChild(el('td', null, k.text));
        tb.appendChild(tr);
      });
      t.appendChild(tb);
      body.appendChild(t);
      body.appendChild(el('p', 'note', ui.data.notice()));
    } });
  }

  function openLimits() {
    var list = ui.data.limitsText();
    openDialog({ title: 'このモデルの限界', build: function (body) {
      body.appendChild(el('p', null, 'このシミュレーターが表していないこと、単純化していることです。'));
      if (!list) { body.appendChild(el('p', 'note', '限界の文言（js/content/help.js）はまだ入っていません。')); return; }
      defList(body, list.map(function (t) { return Array.isArray(t) ? t : [t.title, t.text]; }));
    } });
  }

  function openNotice() {
    openDialog({ title: '注意書き', build: function (body) {
      body.appendChild(el('p', null, ui.data.notice()));
      body.appendChild(el('p', 'note caution', '教育用のモデルです。治療を決める道具ではありません。'));
    } });
  }

  /* 用語集（検索の欄つき。見出し・英語・略語・説明から探せる） */
  function openGlossary(focusTerm) {
    openDialog({ title: '用語集', build: function (body) {
      var list = ui.data.glossary();
      var search = el('div', 'dialog-search');
      var inp = el('input');
      inp.type = 'search';
      inp.placeholder = '用語をさがす';
      inp.setAttribute('aria-label', '用語をさがす');
      search.appendChild(inp);
      var hit = el('span', 'hint', list.length + ' 語');
      search.appendChild(hit);
      body.appendChild(search);
      var dl = el('dl', 'gloss');
      var rows = list.map(function (g) {
        var dt = el('dt');
        dt.id = 'gloss-' + encodeURIComponent(g.term);
        dt.appendChild(el('span', 'gloss-term', g.term));
        if (g.en) dt.appendChild(el('span', 'gloss-en', g.en + (g.abbr ? '：' + g.abbr : '')));
        var dd = el('dd');
        dd.appendChild(el('span', null, g.text));
        var see = seeRow(g, function (q) { inp.value = q; apply(q); });
        if (see) dd.appendChild(see);
        dl.appendChild(dt); dl.appendChild(dd);
        return { g: g, dt: dt, dd: dd };
      });
      body.appendChild(dl);
      function apply(q) {
        var n = 0;
        rows.forEach(function (r) {
          var hay = r.g.term + ' ' + (r.g.en || '') + ' ' + (r.g.abbr || '') + ' ' + r.g.text;
          var on = !q || hay.toLowerCase().indexOf(q.toLowerCase()) >= 0;
          r.dt.hidden = !on; r.dd.hidden = !on;
          if (on) n++;
        });
        hit.textContent = n + ' 語';
      }
      inp.oninput = function () { apply(inp.value.trim()); };
      if (focusTerm) {
        inp.value = focusTerm;
        apply(focusTerm);
        setTimeout(function () {
          var t = document.getElementById('gloss-' + encodeURIComponent(focusTerm));
          if (t && t.scrollIntoView) t.scrollIntoView({ block: 'start' });
        }, 0);
      }
    } });
  }

  /* 用語の `see`：出典の id なら出典のリンク、ほかの用語なら用語へ飛ぶボタンにする */
  function seeRow(g, onTerm) {
    if (!g.see || !g.see.length) return null;
    var refs = [], terms = [];
    g.see.forEach(function (x) {
      if (ui.data.reference(x)) refs.push(x);
      else if (ui.data.term(x)) terms.push(x);
    });
    if (!refs.length && !terms.length) return null;
    var row = el('div', 'gloss-see');
    if (terms.length) {
      row.appendChild(el('span', 'gloss-see-lab', '関連'));
      terms.forEach(function (t) {
        var b = el('button', 'btn small quiet', t);
        b.type = 'button';
        b.onclick = function () { if (onTerm) onTerm(t); else openTerm(t); };
        row.appendChild(b);
      });
    }
    if (refs.length) {
      var p = ui.controls.sourceLinks(refs);
      if (p) row.appendChild(p);
    }
    return row;
  }

  /* 1 つの用語の説明（数値の帯やつまみの「?」から） */
  function openTerm(name) {
    var g = ui.data.term(name);
    if (!g) { openGlossary(name); return; }
    openDialog({ title: g.term + (g.abbr ? '（' + g.abbr + '）' : ''), build: function (body) {
      if (g.en) body.appendChild(el('p', 'gloss-en', g.en));
      body.appendChild(el('p', null, g.text));
      var see = seeRow(g, null);
      if (see) body.appendChild(see);
      var all = el('button', 'btn small quiet', '用語集をすべて見る');
      all.type = 'button';
      all.onclick = function () { openGlossary(g.term); };
      body.appendChild(all);
    } });
  }

  /* 出典の一覧（HemoContent.references と Patient.references を 1 つにまとめたもの） */
  function openReferences(ids) {
    var focusIds = Array.isArray(ids) ? ids : null;      // メニューから呼ばれたときはボタンが渡るので無視する
    openDialog({ title: '出典', build: function (body) {
      var list = ui.data.references();
      if (!list.length) { body.appendChild(el('p', 'note', '出典の一覧（js/content/references.js）はまだ入っていません。')); return; }
      body.appendChild(el('p', 'note',
        '確認の段階：「本文」は論文の本文で、「抄録」は抄録で、「二次」は教科書や総説で確かめたものです。'));
      var search = el('div', 'dialog-search');
      var inp = el('input');
      inp.type = 'search';
      inp.placeholder = '出典をさがす';
      inp.setAttribute('aria-label', '出典をさがす');
      search.appendChild(inp);
      var hit = el('span', 'hint', list.length + ' 件');
      search.appendChild(hit);
      body.appendChild(search);
      var wrap = el('ul', 'ref-list');
      var rows = list.map(function (r) {
        var li = el('li', 'ref' + (focusIds && focusIds.indexOf(r.id) >= 0 ? ' focus' : ''));
        var head = el('div', 'ref-head');
        head.appendChild(el('span', 'ref-authors', (r.authors || '') + (r.year ? '（' + r.year + '）' : '')));
        if (r.level) head.appendChild(el('span', 'ref-level lv-' + r.level, r.level));
        li.appendChild(head);
        if (r.url) {
          var a = el('a', 'ref-title', r.title || r.url);
          a.href = r.url; a.target = '_blank'; a.rel = 'noopener';
          li.appendChild(a);
        } else li.appendChild(el('div', 'ref-title', r.title || ''));
        if (r.journal) li.appendChild(el('div', 'ref-journal', r.journal));
        if (r.supports) li.appendChild(el('div', 'ref-supports', r.supports));
        wrap.appendChild(li);
        return { r: r, li: li };
      });
      body.appendChild(wrap);
      inp.oninput = function () {
        var q = inp.value.trim().toLowerCase(), n = 0;
        rows.forEach(function (x) {
          var hay = [x.r.authors, x.r.title, x.r.journal, x.r.supports, x.r.id].join(' ').toLowerCase();
          var on = !q || hay.indexOf(q) >= 0;
          x.li.hidden = !on;
          if (on) n++;
        });
        hit.textContent = n + ' 件';
      };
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

  // 項目名のセル（用語集に見出しがあれば、押すと 1 行の定義と説明が出る）
  function nameCell(r) {
    var td = el('td');
    var g = r.term ? ui.data.term(r.term) : null;
    if (!g) { td.textContent = r.lab; return td; }
    var b = el('button', 'row-term', r.lab);
    b.type = 'button';
    b.title = g.text.length > 90 ? g.text.slice(0, 88) + '…' : g.text;
    b.setAttribute('aria-label', r.lab + 'の説明');
    b.onclick = function () { openTerm(r.term); };
    td.appendChild(b);
    return td;
  }

  // 「値があれば出す」行（計算の第 2 パスで増える項目）は、値が無ければ出さない
  function visibleRows(sec, beat, src) {
    return sec.rows.filter(function (r) { return !r.when || r.when(beat, src); });
  }

  function renderAllNumbers(host) {
    var b = dispBeat();
    clear(host);
    if (!b) return;
    host.appendChild(el('p', 'drawer-lead', '数値の帯と同じく、呼吸 1 周期の平均です（経過の図の右の列は拍ごとの値）。'));
    var wrap = el('div', 'col2');
    ui.data.ALL_ROWS.forEach(function (sec) {
      var rows = visibleRows(sec, b, store);
      if (!rows.length) return;
      var t = gridTable(sec.g, 'fixed3'), tb = el('tbody');
      rows.forEach(function (r) {
        var tr = el('tr');
        tr.appendChild(nameCell(r));
        tr.appendChild(el('td', 'num', r.get(b, store)));
        tr.appendChild(el('td', 'unit', r.unit));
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
    var t = gridTable('いまの状態と記録の比較', 'compare'), thead = el('thead'), tr = el('tr');
    tr.appendChild(el('th', 'name', '項目'));
    tr.appendChild(el('th', 'num', 'いま'));
    store.snapshots.forEach(function (s, i) {
      var th = el('th', 'num snap-col');
      var head = el('div', 'snap-head');
      head.appendChild(snapMark(i));
      head.appendChild(el('span', null, '記録 ' + s.name));
      th.appendChild(head);
      // 落ち着く前に取った記録は、名札（幅が狭く末尾が切れる）とは別の小さな札でも知らせる
      var isMoving = !!s.moving || /（変化の途中）$/.test(s.label || '');
      var lab = el('div', 'snap-label', isMoving ? String(s.label || '').replace(/（変化の途中）$/, '') : s.label);
      lab.title = s.label;
      th.appendChild(lab);
      if (isMoving) {
        var mv = el('div', 'snap-moving', '変化の途中');
        mv.title = '落ち着く前に取った記録です。「落ち着くまで進める」のあとで記録し直せます。';
        th.appendChild(mv);
      }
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
    ui.data.ALL_ROWS.forEach(function (sec) {
      var list = visibleRows(sec, dispBeat(), store);
      if (!list.length) return;
      var head = el('tr', 'group-row');
      var th = el('th', null, sec.g);
      th.colSpan = 2 + store.snapshots.length;
      head.appendChild(th);
      head.appendChild(el('th', 'unit', ''));
      tb.appendChild(head);
      rows = rows.concat(list);
      list.forEach(function (r) {
        var row = el('tr');
        row.appendChild(nameCell(r));
        row.appendChild(el('td', 'num now', r.get(dispBeat(), store)));
        store.snapshots.forEach(function (s) { row.appendChild(el('td', 'num', r.get(snapDisp(s), s))); });
        row.appendChild(el('td', 'unit', r.unit));
        tb.appendChild(row);
      });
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
      ['静脈還流抵抗', f(b.rvr / 0.06, 2), 'mmHg·分/L'],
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

  /* 近道（ショートカット）を横取りしてよいか（K13）。
   *   ・文字を打てる欄（input の text・number・search など、textarea、select、contenteditable）では横取りしない
   *   ・図の canvas は、図が自分のキー操作を持つので横取りしない
   *   ・ボタンにフォーカスがあっても近道は働く。ただし Space と Enter はボタンのものを優先する
   *   ・修飾キー（Ctrl・Alt・Meta）つきは横取りしない（呼ぶ側で見る）
   *   ・ダイアログが開いているあいだは、ダイアログのキーだけ（呼ぶ側で見る） */
  var TYPE_INPUT = /^(text|search|number|email|tel|url|password|date|time|datetime-local|month|week)$/;
  function isTypingTarget(t) {
    if (!t || t === document.body || t === document.documentElement) return false;
    if (t.isContentEditable) return true;
    var tag = t.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') return true;
    if (tag === 'INPUT') return TYPE_INPUT.test((t.getAttribute('type') || 'text').toLowerCase());
    return false;
  }
  // そのキーを、いまのフォーカスで横取りしてよいか
  function canShortcut(t, key) {
    if (isTypingTarget(t)) return false;
    if (t && t.tagName === 'CANVAS') return false;                 // 図のキー操作を邪魔しない
    if (key === ' ' || key === 'Enter' || key === 'Spacebar') {
      // Space と Enter は、押せる要素のもの（ボタン・リンク・折りたたみの見出し）を優先する
      if (!t || t === document.body || t === document.documentElement) return true;
      if (/^(BUTTON|SUMMARY|A|LABEL)$/.test(t.tagName)) return false;
      var role = t.getAttribute && t.getAttribute('role');
      if (role && /^(button|link|menuitem|tab|checkbox|radio|switch|option)$/.test(role)) return false;
      if (t.tagName === 'INPUT') return false;                     // 連続した切り替え・チェックなど
    }
    return true;
  }
  // 旧の名前（ほかから読まれていたときのために残す）
  function isInteractive(t) { return isTypingTarget(t); }

  /* ページ全体の近道。入力欄・ボタン・図（キー操作を持つ canvas）にフォーカスがあるときは横取りしない。
   * 「使い方」のダイアログに同じ表を出す。 */
  var SHORTCUTS = [
    { keys: ['Space'], text: '再生・一時停止' },
    { keys: ['.'], text: '1 拍進める' },
    { keys: ['S'], text: '落ち着くまで進める' },
    { keys: ['R'], text: 'いまの状態を記録する（A・B・C の順に。3 つを超えると古いものから置き換え）' },
    { keys: ['1', '2', '4'], text: '図の枚数（1 枚・2 枚・4 枚）' },
    { keys: ['?'], text: '使い方（この表）' },
    { keys: ['Esc'], text: 'ダイアログ・メニュー・大きく表示を閉じる' }
  ];
  function wireGlobal() {
    document.addEventListener('keydown', function (ev) {
      if (dialogStack.length) return;
      if (ev.key === 'Escape') {
        if (menuOpen) { toggleMenu(false); $('btnMore').focus(); return; }
        if (document.body.classList.contains('solo')) { ui.panels.leaveSolo(); return; }
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      var k = ev.key;
      if (!canShortcut(ev.target, k)) return;
      if (k === ' ') { ev.preventDefault(); ui.api.play(!store.running); ui.draw(true); }
      else if (k === '.') { ev.preventDefault(); ui.api.stepBeat(); }
      else if (k === 's' || k === 'S') { ev.preventDefault(); settleButton(); }
      else if (k === 'r' || k === 'R') { ev.preventDefault(); takeSnapshot(); }
      else if (k === '1' || k === '2' || k === '4') { ev.preventDefault(); ui.panels.setLayout(parseInt(k, 10)); }
      else if (k === '?') { ev.preventDefault(); openHelp(); }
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
    openHelp: openHelp, openGlossary: openGlossary, openTerm: openTerm,
    openReferences: openReferences, openLimits: openLimits, openNotice: openNotice,
    updateStatusBar: updateStatusBar,
    colors: function () { return colors; },
    initTheme: initTheme, syncTheme: syncTheme, applyTheme: applyTheme, setLecture: setLecture,
    loadPrefs: loadPrefs, savePrefs: savePrefs, defaultLayout: defaultLayout,
    buildReadout: buildReadout, updateReadout: updateReadout, snapMark: snapMark,
    scenarioName: scenarioName, syncTopbar: syncTopbar, buildTopbar: buildTopbar,
    takeSnapshot: takeSnapshot, removeSnapshot: removeSnapshot, packSnapshots: packSnapshots, restoreSnapshots: restoreSnapshots, settle: settle, settleText: settleText,
    dispBeat: dispBeat, resetAll: resetAll,
    openDrawer: openDrawer, closeDrawer: closeDrawer, refreshDrawer: refreshDrawer, syncDrawerTabs: syncDrawerTabs,
    afterBeat: afterBeat, wireGlobal: wireGlobal, isNarrow: isNarrow, isInteractive: isInteractive,
    isTypingTarget: isTypingTarget, canShortcut: canShortcut,
    dialogOpen: function () { return dialogStack.length > 0; }
  };
})();
