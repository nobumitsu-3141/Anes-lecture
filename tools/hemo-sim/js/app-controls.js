/* 循環シミュレーター 第 2 版：操作の欄の中身
 *
 * タブ「つまみ」「病態と介入」「症例でたどる」「数値から始める」「酸素」の組み立て。
 * つまみ・病態・介入・症例の中身は js/content/*.js（HemoContent）から作る（読み出しは js/app-data.js）。
 * 状態を変えるのは engine（js/app-engine.js）を通す。
 */
(function () {
  'use strict';
  var ui = window.HemoApp._ui, store = ui.store, u = ui.util;
  var $ = u.$, el = u.el, clear = u.clear, clamp = u.clamp, f = u.f;
  function engine() { return ui.engine; }
  function toast(t) { ui.shell.toast(t); }
  function fin(v) { return typeof v === 'number' && isFinite(v); }

  /* 画面の持ち越し。
   * 選んでいる病態と段階・入っている介入と段階・1 回ぶんの介入を押した回数は、
   * 「いまの状態」（engine.state()。js/content/apply.js の形）が持っている。ここには持たない。
   * modLevel は「まだ入れていない介入のカードで選んである強さ」だけ（入れると状態の側に移る）。 */
  var state = { modLevel: {}, scenario: null, caseDetached: false };
  function appState() { return engine().state(); }
  function HA() { return window.HemoApply; }
  function appContent() { return engine().content(); }

  /* ============================================================
     0. 小さな部品
     ============================================================ */

  function segmented(label, options, onPick) {
    var seg = el('div', 'segmented');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', label);
    options.forEach(function (o) {
      var b = el('button', 'btn small', o.label);
      b.type = 'button';
      b.dataset.v = String(o.value);
      b.setAttribute('aria-pressed', 'false');
      b.onclick = function () { onPick(o, b); };
      seg.appendChild(b);
    });
    return seg;
  }

  // 用語の説明を出す小さな「?」（用語集に見出しがあるときだけ付ける）
  function termBtn(name) {
    if (!name || !ui.data.term(name)) return null;
    var b = el('button', 'term-btn', '?');
    b.type = 'button';
    b.title = name + 'の説明';
    b.setAttribute('aria-label', name + 'の説明');
    b.onclick = function (ev) { ev.stopPropagation(); ui.shell.openTerm(name); };
    return b;
  }

  // 向きの札（血圧 ↓ など）
  function dirChip(text, dir) {
    var c = el('span', 'chip dir-' + (dir || 'same'));
    c.appendChild(el('span', 'chip-txt', text));
    c.appendChild(el('span', 'chip-dir', dir === 'up' ? '↑' : dir === 'down' ? '↓' : '→'));
    c.setAttribute('aria-label', text + (dir === 'up' ? ' 上がる' : dir === 'down' ? ' 下がる' : ' 変わらない'));
    return c;
  }

  /* 量のキーの名前・単位・桁・値は、ui.data.KEYS（js/app-data.js）の 1 か所から読む。
   * 表に無いキーは、英字のまま出さずに「（名前の無い量）」と出す（自動テストで表に無いキーが無いことを確かめる）。 */
  function keyLabel(k) { var x = ui.data.keyInfo(k); return x ? x.lab : '（名前の無い量）'; }
  function keyUnit(k) { var x = ui.data.keyInfo(k); return x ? x.unit : ''; }
  function keyValue(k) {
    var x = ui.data.keyInfo(k), b = ui.shell.dispBeat();
    if (!x || !b) return NaN;
    var v = x.get(b, store);
    return fin(v) ? v : NaN;
  }
  function keyDigits(k) { var x = ui.data.keyInfo(k); return x ? x.d : 0; }

  // 「その図を見る」：いちばん左のパネルにその図を出す（すでに出ていれば、そのパネルを知らせる）
  /* 図の別名：内容が指す図の名前のうち、画面の図の一覧に無いもの → { 図, その図の切り替え }。
   * rv-loop は「圧容積ループを右心系で開く」（docs/UI.md「図の別名」）。 */
  var VIEW_ALIAS = {
    'rv-loop': { view: 'lv-loop', opts: { side: 'rv' }, name: '右室の圧容積ループ' }
  };
  function resolveView(id) {
    var a = VIEW_ALIAS[id];
    if (a && ui.viewById[a.view]) return { view: a.view, opts: a.opts, name: a.name };
    var def = ui.viewById[id];
    return def ? { view: id, opts: null, name: def.name } : null;
  }
  function viewName(id) { var r = resolveView(id); return r ? r.name : null; }

  // 「その図を見る」：いちばん左のパネルにその図を出す（すでに出ていれば、そのパネルを知らせる）
  function showView(viewId) {
    var r = resolveView(viewId), list = ui.panels.list(), i;
    if (!r) { toast('その図はまだありません。'); return; }
    // 別名の切り替え（右心系など）は、すでに出ているパネルにも当てる
    if (r.opts) ui.panels.setViewOpts(r.view, r.opts);
    for (i = 0; i < list.length; i++) {
      if (list[i].viewId === r.view && list[i].box.getClientRects().length) {
        if (ui.shell.isNarrow()) { store.mobilePanel = i; ui.panels.syncVisibility(); }
        ui.draw(true);
        return;
      }
    }
    ui.panels.setPanelView(0, r.view);
    if (ui.shell.isNarrow()) { store.mobilePanel = 0; ui.panels.syncVisibility(); }
  }
  function lookButtons(looks) {
    var wrap = el('div', 'looks');
    (looks || []).forEach(function (lk) {
      var nm = viewName(lk.view);
      var row = el('div', 'look');
      var b = el('button', 'btn small', (nm || 'その図') + 'を見る');
      b.dataset.look = lk.view;
      b.type = 'button';
      b.onclick = function () { showView(lk.view); };
      row.appendChild(b);
      if (lk.text) row.appendChild(el('span', 'look-text', lk.text));
      wrap.appendChild(row);
    });
    return wrap;
  }
  function sourceLinks(ids) {
    if (!ids || !ids.length) return null;
    var p = el('p', 'sources');
    p.appendChild(el('span', 'sources-lab', '出典'));
    ids.forEach(function (id, i) {
      var r = ui.data.reference(id);
      if (i) p.appendChild(document.createTextNode('、'));
      if (r && r.url) {
        var a = el('a', null, (r.authors || '').split(/[,、]/)[0] + ' ' + (r.year || ''));
        a.href = r.url; a.target = '_blank'; a.rel = 'noopener';
        a.title = r.title || '';
        p.appendChild(a);
      } else p.appendChild(el('span', null, id));
    });
    return p;
  }

  /* ============================================================
     1. つまみ（HemoContent.knobs から作る。sim に無いキーは出さない）
     ============================================================ */

  var knobEls = {};

  function buildKnobs(host) {
    knobEls = {};
    if (!ui.data.knobsFromContent()) {
      host.appendChild(el('p', 'note',
        'つまみの文言（js/content/knobs.js）はまだ入っていません。いまは土台の控えの定義で動いています。'));
    }
    ui.data.knobs().forEach(function (g) {
      var items = (g.items || []).filter(function (c) { return engine().has(c.key); });
      if (!items.length) return;
      var plain = items.filter(function (c) { return !c.adv; });
      var adv = items.filter(function (c) { return !!c.adv; });
      var det = el('details', 'knob-group');
      det.open = !!g.open;
      det.appendChild(el('summary', null, g.name));
      var inner = el('div', 'inner');
      (plain.length ? plain : items).forEach(function (c) { inner.appendChild(buildKnob(c)); });
      if (plain.length && adv.length) {
        var sub = el('details', 'knob-group sub');
        sub.appendChild(el('summary', null, 'くわしい設定（' + adv.length + '）'));
        var si = el('div', 'inner');
        adv.forEach(function (c) { si.appendChild(buildKnob(c)); });
        sub.appendChild(si);
        inner.appendChild(sub);
      }
      det.appendChild(inner);
      host.appendChild(det);
    });
    syncKnobs();
  }

  function knobLabel(c, id) {
    var lab = el('label', null, c.lab);
    lab.htmlFor = id;
    var t = termBtn(c.help);
    if (!t) return lab;
    var wrap = el('span', 'lab-wrap');
    wrap.appendChild(lab);
    wrap.appendChild(t);
    return wrap;
  }

  function buildKnob(c) {
    var id = 'knob-' + c.key, k = c.k || 1;
    if (c.type === 'segment') {
      var row = el('div', 'knob seg');
      var lw = el('span', 'lab-wrap');
      lw.appendChild(el('span', 'lab', c.lab));
      var tb = termBtn(c.help);
      if (tb) lw.appendChild(tb);
      row.appendChild(lw);
      var seg = segmented(c.lab, c.options, function (o) {
        engine().set(c.key, o.value);
        onParamChange(c.lab + ' → ' + o.label);
        syncKnobs();
      });
      seg.id = id;
      row.appendChild(seg);
      if (c.desc) row.appendChild(el('div', 'desc', c.desc));
      knobEls[c.key] = { c: c, seg: seg };
      return row;
    }
    if (c.type === 'check') {
      var wrap = el('div', 'knob');
      var ck = el('label', 'check');
      var inp = el('input');
      inp.type = 'checkbox';
      inp.id = id;
      inp.onchange = function () {
        engine().set(c.key, inp.checked ? 1 : 0);
        onParamChange(c.lab + ' → ' + (inp.checked ? '入' : '切'));
        ui.shell.syncTopbar();
      };
      ck.appendChild(inp);
      ck.appendChild(el('span', null, c.lab));
      wrap.appendChild(ck);
      var tb2 = termBtn(c.help);
      if (tb2) wrap.appendChild(tb2);
      if (c.desc) wrap.appendChild(el('div', 'desc', c.desc));
      knobEls[c.key] = { c: c, cb: inp };
      return wrap;
    }
    var row2 = el('div', 'knob');
    row2.appendChild(knobLabel(c, id));
    var out = el('output', 'val');
    out.htmlFor = id;
    row2.appendChild(out);
    var track = el('div', 'track');
    var rail = el('div', 'rail');
    var range = el('input');
    range.type = 'range';
    range.id = id;
    range.min = c.min; range.max = c.max; range.step = c.step;
    range.setAttribute('aria-label', c.lab + (c.unit ? '（' + c.unit + '）' : ''));
    range.oninput = function () {
      engine().set(c.key, parseFloat(range.value) / k);
      showKnobValue(c, out, parseFloat(range.value));
      row2.classList.toggle('off', isBase(c, parseFloat(range.value)));
      onParamChange(null);
    };
    // 手を離したときに、経過の図へ印を 1 つ残す（「心拍数 → 120」）
    range.onchange = function () { mark(c.lab + ' → ' + parseFloat(range.value).toFixed(c.d) + (c.unit ? ' ' + c.unit : '')); };
    rail.appendChild(range);
    // 基準値の目印（溝の下の小さな三角。文字は出さず、意味は title と読み上げで伝える）
    // 基準が「未設定」（null。反射の目標の上書きなど）のつまみは、目印を出さない
    // 「未設定」にできるつまみ（内容の nullable。文言は nullLabel）。既定が null のつまみも同じ扱い。
    var unset = !!c.nullable || engine().defaultOf(c.key) == null;
    var nullLabel = c.nullLabel || '既定の目標を使う';
    var base = unset ? NaN : engine().defaultOf(c.key) * k;
    if (!unset && base >= c.min && base <= c.max) {
      var markEl = el('i', 'base-mark');
      markEl.style.setProperty('--at', String((base - c.min) / (c.max - c.min)));
      markEl.title = '基準値 ' + base.toFixed(c.d) + (c.unit ? ' ' + c.unit : '');
      rail.appendChild(markEl);
      range.setAttribute('aria-description', '基準値は ' + base.toFixed(c.d) + (c.unit ? ' ' + c.unit : ''));
    }
    track.appendChild(rail);
    var reset = el('button', 'reset', unset ? (c.nullLabel || '未設定へ') : '基準へ');
    reset.type = 'button';
    reset.title = unset ? c.lab + 'を未設定（' + nullLabel + '）に戻す'
      : c.lab + 'を基準値（' + base.toFixed(c.d) + (c.unit ? ' ' + c.unit : '') + '）に戻す';
    reset.setAttribute('aria-label', reset.title);
    reset.onclick = function () {
      engine().set(c.key, unset ? null : engine().defaultOf(c.key));
      syncKnobs();
      onParamChange(c.lab + (unset ? 'を未設定へ' : 'を基準へ'));
      range.focus();
    };
    track.appendChild(reset);
    row2.appendChild(track);
    if (c.desc) row2.appendChild(el('div', 'desc', c.desc));
    knobEls[c.key] = { c: c, range: range, out: out, row: row2 };
    return row2;
  }

  function isBase(c, ui1) {
    var d = engine().defaultOf(c.key);
    if (d == null) return ui1 == null;
    return Math.abs(ui1 - d * (c.k || 1)) < (c.step || 1e-6) / 2;
  }

  function showKnobValue(c, out, v) {
    clear(out);
    if (v == null || !fin(v)) {
      out.appendChild(document.createTextNode('未設定'));
      out.title = '未設定（' + (c.nullLabel || '既定の目標を使う') + '）';
      return;
    }
    out.removeAttribute('title');
    out.appendChild(document.createTextNode(v.toFixed(c.d)));
    if (c.unit) out.appendChild(el('span', 'unit', c.unit));
    // 1 回換気量は mL/kg も添える
    if (c.perKg) out.appendChild(el('span', 'unit', '（' + (v / c.perKg).toFixed(1) + ' mL/kg）'));
  }

  function syncKnobs() {
    var p = engine().params(), key;
    for (key in knobEls) {
      var e = knobEls[key], c = e.c, v = p[key];
      if (e.seg) {
        Array.prototype.forEach.call(e.seg.children, function (b) { b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); });
      } else if (e.cb) {
        e.cb.checked = !!v;
      } else if (v == null) {
        // 未設定（反射の目標の上書きなど）：溝は下端に置き、値は「未設定」と出す
        e.range.value = c.min;
        showKnobValue(c, e.out, null);
        e.row.classList.add('off');
      } else {
        var uv = v * (c.k || 1), eps = (c.step || 1e-6) / 2;
        e.range.value = uv;
        showKnobValue(c, e.out, uv);
        e.row.classList.toggle('off', isBase(c, uv));
        /* 「数値から始める」で合わせた状態や持ち越した状態は、つまみの範囲の外の値を持つことがある。
         * 値は実際の値を出し、溝は端に止まるので、その行に小さな札を出す（動かすと範囲の中の値になる） */
        if (fin(uv) && (uv < c.min - eps || uv > c.max + eps)) {
          var oor = el('span', 'knob-oor', '範囲の外');
          oor.title = 'いまの値 ' + uv.toFixed(c.d) + (c.unit ? ' ' + c.unit : '') + ' は、つまみの範囲（' + c.min + '〜' + c.max
            + (c.unit ? ' ' + c.unit : '') + '）の外です。溝は端に止まっています。つまみを動かすと、範囲の中の値に変わります。';
          e.out.appendChild(oor);
        }
      }
    }
    syncPresetUi();
    syncActive();
  }

  // 印を 1 つ残す（経過の図に出る）
  function mark(text) {
    if (!text) return;
    store.marks.push({ beat: store.sim.beatCount, text: text });
    if (store.marks.length > 200) store.marks.splice(0, store.marks.length - 200);
  }

  // つまみを動かすたびに曲線を計算し直す。連続で動かしたときは、手が止まってから 1 回だけ。
  function onParamChange(markText) {
    if (markText) mark(markText);
    if (state.scenario && state.scenario.running) scenarioTouched();
    ui.shell.syncTopbar();
    store.emit('params');
    engine().requestCurve(450);
  }

  /* ============================================================
     2. 病態と介入（HemoContent.presets・interventions から作る）
     ============================================================ */

  var presetHost = null, interHost = null;

  function buildPresets(host) {
    var list = ui.data.presets();
    var sec = el('section', 'ctl-section');
    var head = el('div', 'section-head');
    head.appendChild(el('h3', 'section-title', '病態（基準に戻してから、その病態にします）'));
    sec.appendChild(head);
    if (!list) {
      sec.appendChild(el('p', 'note', '病態の内容（js/content/presets.js）はまだ入っていません。入ると、ここにまとまりごとの一覧が出ます。'));
      host.appendChild(sec);
    } else {
      sec.appendChild(filterBox('病態をさがす', function (q) { filterList(presetHost, q); }));
      presetHost = el('div', 'picker');
      sec.appendChild(presetHost);
      buildPresetList(presetHost, list);
      host.appendChild(sec);
    }

    var list2 = ui.data.interventions();
    var sec2 = el('section', 'ctl-section');
    sec2.appendChild(el('h3', 'section-title', '介入（いまの状態に重ねます）'));
    if (!list2) {
      sec2.appendChild(el('p', 'note', '介入の内容（js/content/interventions.js）はまだ入っていません。'));
    } else {
      sec2.appendChild(filterBox('介入をさがす', function (q) { filterList(interHost, q); }));
      interHost = el('div', 'picker');
      sec2.appendChild(interHost);
      buildInterList(interHost, list2);
    }
    host.appendChild(sec2);
    host.appendChild(el('p', 'note caution',
      '薬の効果は「どの要素をどちらへ動かすか」だけを表した目安です。用量との対応はありません。'));
    syncPresetUi();
  }

  function filterBox(label, onInput) {
    var wrap = el('div', 'filter');
    var inp = el('input');
    inp.type = 'search';
    inp.placeholder = label;
    inp.setAttribute('aria-label', label);
    inp.oninput = function () { onInput(inp.value.trim()); };
    wrap.appendChild(inp);
    return wrap;
  }
  function filterList(hostEl, q) {
    if (!hostEl) return;
    Array.prototype.forEach.call(hostEl.querySelectorAll('[data-search]'), function (n) {
      n.hidden = !!q && n.dataset.search.indexOf(q) < 0;
    });
    Array.prototype.forEach.call(hostEl.querySelectorAll('details.group'), function (d) {
      var any = Array.prototype.some.call(d.querySelectorAll('[data-search]'), function (n) { return !n.hidden; });
      d.hidden = !any;
      if (q) d.open = true;
    });
  }

  function groupBy(list) {
    var groups = [], index = {};
    list.forEach(function (it) {
      var g = it.group || 'その他';
      if (!index[g]) { index[g] = { name: g, items: [] }; groups.push(index[g]); }
      index[g].items.push(it);
    });
    return groups;
  }

  var presetCards = {};

  function buildPresetList(hostEl, list) {
    clear(hostEl);
    presetCards = {};
    groupBy(list).forEach(function (g, gi) {
      var det = el('details', 'knob-group group');
      det.open = gi < 2;
      det.appendChild(el('summary', null, g.name));
      var inner = el('div', 'inner');
      g.items.forEach(function (p) { inner.appendChild(presetCard(p)); });
      det.appendChild(inner);
      hostEl.appendChild(det);
    });
  }

  function presetCard(p) {
    var card = el('div', 'card');
    card.dataset.search = (p.name || '') + ' ' + (p.summary || '') + ' ' + (p.group || '');
    card.dataset.preset = p.id;
    var head = el('div', 'card-head');
    var btn = el('button', 'btn card-pick', p.name);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', 'false');
    btn.onclick = function () { pickPreset(p); };
    head.appendChild(btn);
    card.appendChild(head);
    if (p.summary) card.appendChild(el('p', 'card-sum', p.summary));
    var body = el('div', 'card-body');
    card.appendChild(body);
    presetCards[p.id] = { card: card, btn: btn, body: body, preset: p };
    return card;
  }

  // いま下敷きにしている病態（「いまの状態」が持っている）
  function currentPresetRef() { return appState().preset; }
  function currentPresetId() { var r = currentPresetRef(); return r ? r.id : null; }

  function levelOf(p) {
    var n = (p.levels || []).length, r = currentPresetRef();
    if (!n) return 0;
    return clamp(r && r.id === p.id ? r.level : (fin(p.defaultLevel) ? p.defaultLevel : 0), 0, n - 1);
  }

  function pickPreset(p, keepLevel) {
    var lv = keepLevel != null ? keepLevel : levelOf(p);   // 段階は、選ぶ前の状態で決める
    state.modLevel = {};
    applyPresetLevel(p, lv);
  }

  /* 状態の名前は「病態の名前：段階の名前」（全角のコロン）。上の帯・知らせ・記録・経過の図の印の
   * 病態の名前は、すべてここで作る（括弧を重ねない）。症例の最中の名前は caseName（「症例の題：N. 段の題」）。 */
  function presetName(p, lv) {
    var one = (p.levels || [])[lv] || {};
    var many = (p.levels || []).length > 1;
    return p.name + (many && one.label ? '：' + one.label : '');
  }

  // その段階の換気と反射を短く（カードと上の帯のために）
  function ventReflexText(one) {
    var v = (one && one.vent && one.vent.vent) || (one && one.set && one.set.vent) || 'none';
    var r = one && one.set && fin(one.set.reflex) ? one.set.reflex : 0;
    var vt = v === 'ppv' ? '陽圧換気' : v === 'spont' ? '自発呼吸' : '換気なし';
    return vt + '・' + (r ? '反射 ' + r : '反射なし');
  }

  // 病態の段階を当てる（当て方は HemoApply。画面には写しを持たない）
  function applyPresetLevel(p, lv) {
    var n = Math.max(0, (p.levels || []).length - 1);
    var level = clamp(lv, 0, n);
    var name = presetName(p, level);
    state.caseDetached = false;
    engine().applyPresetRef({ id: p.id, level: level }, name);
    syncPresetUi();
    syncKnobs();
    syncActive();
    ui.shell.syncTopbar();
    onParamChange(null);
    // 落ち着くまで進める（進み具合は上の帯のボタンに出る）
    ui.shell.settle(function (info) {
      toast(ui.shell.settleText(name + 'にしました。', info));
      syncKnobs();
    });
  }

  function syncPresetUi() {
    var id, cur = currentPresetRef();
    for (id in presetCards) {
      // 症例の始まり・段で病態の値から変わっているときは「選ばれている」にしない（state.caseDetached）
      var c = presetCards[id], on = !!cur && cur.id === id && !state.caseDetached;
      c.btn.setAttribute('aria-pressed', String(on));
      c.card.classList.toggle('on', on);
      clear(c.body);
      if (!on) continue;
      var p = c.preset, lv = clamp(cur.level, 0, Math.max(0, (p.levels || []).length - 1));
      var one = (p.levels || [])[lv] || {};
      if ((p.levels || []).length > 1) {
        var opts = p.levels.map(function (L, i) { return { value: i, label: L.label || String(i + 1) }; });
        var seg = segmented(p.name + 'の段階', opts, function (o) {
          applyPresetLevel(p, o.value);
        });
        Array.prototype.forEach.call(seg.children, function (b, i) { b.setAttribute('aria-pressed', String(i === lv)); });
        var row = el('div', 'level-row');
        row.appendChild(el('span', 'level-lab', '段階'));
        row.appendChild(seg);
        c.body.appendChild(row);
      }
      c.body.appendChild(el('p', 'card-vent', ventReflexText(one)));
      if (one.note) c.body.appendChild(el('p', 'card-note', one.note));
      if (p.expect && p.expect.length) {
        var chips = el('div', 'chips');
        chips.setAttribute('aria-label', '基準と比べた向き');
        p.expect.forEach(function (e) { chips.appendChild(dirChip(keyLabel(e.key), e.dir)); });
        c.body.appendChild(chips);
      }
      if (p.look && p.look.length) c.body.appendChild(lookButtons(p.look));
      var src = sourceLinks(p.sources);
      if (src) c.body.appendChild(src);
      if (p.assumptions && p.assumptions.length) {
        c.body.appendChild(el('p', 'card-assume', 'モデルの仮定：' + p.assumptions.join(' ')));
      }
    }
  }

  /* ---- 介入 ---- */

  var interCards = {};

  function buildInterList(hostEl, list) {
    clear(hostEl);
    interCards = {};
    groupBy(list).forEach(function (g, gi) {
      var det = el('details', 'knob-group group');
      det.open = gi < 2;
      det.appendChild(el('summary', null, g.name));
      var inner = el('div', 'inner');
      g.items.forEach(function (it) { inner.appendChild(interCard(it)); });
      det.appendChild(inner);
      hostEl.appendChild(det);
    });
  }

  // 入っている介入と段階は「いまの状態」の on が持つ（病態を当て直すと消える）
  function modOn(it) { return appState().on[it.id] != null; }

  function interLevel(it) {
    var n = (it.levels || []).length, on = appState().on[it.id];
    if (!n) return 0;
    var lv = fin(on) ? on : (state.modLevel[it.id] != null ? state.modLevel[it.id] : (fin(it.defaultLevel) ? it.defaultLevel : 0));
    return clamp(lv, 0, n - 1);
  }

  function interCard(it) {
    var card = el('div', 'card');
    card.dataset.inter = it.id;
    card.dataset.search = (it.name || '') + ' ' + (it.summary || '') + ' ' + (it.group || '');
    var head = el('div', 'card-head');
    var btn = el('button', 'btn card-pick', it.name);
    btn.type = 'button';
    if (it.kind === 'bolus') {
      btn.onclick = function () { doBolus(it); };
      btn.title = it.name + 'を 1 回';
    } else {
      btn.setAttribute('aria-pressed', 'false');
      btn.onclick = function () { toggleMod(it, !modOn(it)); };
    }
    head.appendChild(btn);
    var count = el('span', 'count');
    head.appendChild(count);
    card.appendChild(head);
    if (it.kind === 'toggle' && (it.levels || []).length > 1) {
      var opts = it.levels.map(function (L, i) { return { value: i, label: L.label || String(i + 1) }; });
      var seg = segmented(it.name + 'の強さ', opts, function (o) {
        state.modLevel[it.id] = o.value;
        // 入れたまま強さを変えるときは、選んだ強さを明示して入れ直す
        // （interLevel は「いま入っている強さ」を先に返すので、任せると変わらない）
        if (modOn(it)) toggleMod(it, true, o.value); else syncInterUi();
      });
      card.appendChild(seg);
      interCards[it.id] = { card: card, btn: btn, seg: seg, count: count, it: it };
    } else {
      interCards[it.id] = { card: card, btn: btn, count: count, it: it };
    }
    if (it.summary) card.appendChild(el('p', 'card-sum', it.summary));
    if (it.acts && it.acts.length) {
      var chips = el('div', 'chips');
      chips.setAttribute('aria-label', it.name + 'の作用');
      it.acts.forEach(function (a) { chips.appendChild(dirChip(a.on, a.dir)); });
      card.appendChild(chips);
    }
    if (it.caution) card.appendChild(el('p', 'card-caution', it.caution));
    var src = sourceLinks(it.sources);
    if (src) card.appendChild(src);
    return card;
  }

  // level：強さを明示して入れる（入れたまま強さを変えるとき）。省くと、いま入っている強さ、無ければ選んである強さ
  function toggleMod(it, on, level) {
    var lv = on ? (fin(level) ? clamp(level, 0, Math.max(0, (it.levels || []).length - 1)) : interLevel(it)) : null;
    engine().setInterventionById(it.id, lv, on);
    if (it.o2 && on) engine().applyOxygen(it.o2);
    var one = (it.levels || [])[on ? lv : interLevel(it)];
    // 病態（「名前：段階」）・症例（「題：N. 段」）と読み方をそろえ、始めた／やめたは括弧で添える
    onParamChange(it.name + (on && one && one.label && (it.levels || []).length > 1 ? '：' + one.label : '') + (on ? '（開始）' : '（中止）'));
    syncKnobs();
    syncInterUi();
    syncActive();
    ui.shell.syncTopbar();
  }

  // 名前（sim.mods のキー）から介入を外す（「いま効いている介入」の「外す」）
  function dropModByName(name) {
    var list = ui.data.interventions() || [], it = null;
    list.forEach(function (x) { if (x.name === name) it = x; });
    if (it) engine().setInterventionById(it.id, null, false);
    else { engine().setMod(name, null); engine().applyState(appState(), null); }
    onParamChange(name + '（中止）');
    syncKnobs(); syncInterUi(); syncActive(); ui.shell.syncTopbar();
  }

  function doBolus(it) {
    engine().applyBolusById(it.id);
    onParamChange(it.name + '（' + (appState().counts[it.id] || 1) + ' 回目）');
    syncKnobs();
    syncInterUi();
    syncActive();
  }

  function syncInterUi() {
    var id;
    for (id in interCards) {
      var c = interCards[id], it = c.it;
      if (it.kind === 'bolus') {
        var n = appState().counts[it.id] || 0;
        c.count.textContent = n ? '× ' + n : '';
        c.card.classList.toggle('on', n > 0);
      } else {
        var on = modOn(it);
        c.btn.setAttribute('aria-pressed', String(on));
        c.btn.textContent = it.name;
        c.card.classList.toggle('on', on);
        if (c.seg) {
          var lv = interLevel(it);
          Array.prototype.forEach.call(c.seg.children, function (b, i) { b.setAttribute('aria-pressed', String(i === lv)); });
        }
      }
    }
  }

  /* ---- いま効いている介入の一覧（タブを切り替えても見える） ---- */

  function activeList() {
    var mods = engine().mods(), st = appState(), list = ui.data.interventions() || [], out = [], byName = {};
    list.forEach(function (it) { byName[it.name] = it; });
    Object.keys(mods).forEach(function (name) {
      var it = byName[name], lv = it ? (it.levels || [])[interLevel(it)] : null;
      out.push({
        name: name,
        label: name + (lv && lv.label && it && (it.levels || []).length > 1 ? '：' + lv.label : ''),
        kind: 'toggle'
      });
    });
    list.forEach(function (it) {
      var n = st.counts[it.id] || 0;
      if (it.kind === 'bolus' && n) out.push({ name: it.id, label: it.name + ' × ' + n, kind: 'bolus' });
    });
    return out;
  }

  function syncActive() {
    var host = $('activeMods');
    if (!host) return;
    var list = activeList();
    clear(host);
    host.hidden = !list.length;
    if (!list.length) return;
    host.appendChild(el('span', 'active-lab', 'いま効いている介入'));
    var wrap = el('div', 'active-items');
    list.forEach(function (a) {
      var tag = el('span', 'active-tag' + (a.kind === 'bolus' ? ' bolus' : ''));
      tag.appendChild(el('span', 'active-name', a.label));
      if (a.kind === 'toggle') {
        var x = el('button', 'btn small quiet', '外す');
        x.type = 'button';
        x.setAttribute('aria-label', a.name + ' を外す');
        x.onclick = function () { dropModByName(a.name); };
        tag.appendChild(x);
      } else {
        tag.title = '1 回ぶんの介入は、押した回数だけ効いています（外すには病態を当て直してください）。';
      }
      wrap.appendChild(tag);
    });
    host.appendChild(wrap);
  }

  /* 「基準に戻す」などで、画面だけが持っているものを消す
   * （病態・介入・回数は「いまの状態」が持っているので、engine 側で消えている）。 */
  function resetUiState() {
    state.modLevel = {};
    state.scenario = null;
    state.caseDetached = false;
    syncPresetUi();
    syncInterUi();
    syncActive();
    renderCases();
  }

  // ページの持ち越し（新しい版に置き換わったとき）に渡す画面の状態。素の JSON。
  function getState() {
    var S = state.scenario;
    return {
      modLevel: JSON.parse(JSON.stringify(state.modLevel || {})),
      scenario: (S && S.running && S.sc) ? {
        id: S.sc.id, step: S.step, touched: !!S.touched,
        // 段を当てたか（applied：当て終わった段の番号）・結果を見せたか・その表（前・後の値）・当てる前の控え
        applied: fin(S.applied) ? S.applied : null, shown: !!S.shown, cancelled: !!S.cancelled,
        before: S.before ? plainNums(S.before) : null,
        rows: S.shown && S.watchRows ? S.watchRows.map(function (r) { return { key: r.key, before: r.before, after: r.after }; }) : null,
        only: !!S.watchOnly
      } : null,
      caseDetached: !!state.caseDetached
    };
  }
  // 持ち越した状態を戻す（計算の状態と「いまの状態」は app.js が先に戻している）。内容に無い id は捨てる。
  function setState(o) {
    if (!o || typeof o !== 'object') return;
    var scs = ui.data.scenarios() || [];
    state.modLevel = (o.modLevel && typeof o.modLevel === 'object') ? o.modLevel : {};
    state.scenario = null;
    if (o.scenario && o.scenario.id) {
      var sc = scs.filter(function (x) { return x.id === o.scenario.id; })[0];
      if (sc) {
        var q = o.scenario, step = clamp(fin(q.step) ? q.step : -1, -1, (sc.steps || []).length - 1);
        // 当てた段の番号が分からない古い形は null（「変化を見る」で段の前に当て直してから 1 回だけ当てる）
        var applied = fin(q.applied) && q.applied >= -1 && q.applied <= step ? q.applied : null;
        var S = state.scenario = { sc: sc, step: step, running: true, touched: !!q.touched, applied: applied,
          before: (q.before && typeof q.before === 'object') ? plainNums(q.before) : null, after: null, shown: false, cancelled: false };
        var cur = step >= 0 ? sc.steps[step] : null;
        if (cur && applied === step && Array.isArray(q.rows) && q.rows.length) {
          var only = !!q.only;
          S.watchRows = q.rows.filter(function (r) { return r && typeof r.key === 'string' && ui.data.keyInfo(r.key); }).map(function (r) {
            return { key: r.key, label: keyLabel(r.key), unit: keyUnit(r.key), before: fin(r.before) ? r.before : null,
              after: fin(r.after) ? r.after : null, d: keyDigits(r.key), only: only };
          });
          S.watchOnly = only;
          S.shown = true;
        } else if (cur && applied === step) {
          // 当てたあと、結果を見せる前に持ち越した（落ち着かせている最中だった）：当て直さずに「落ち着かせて結果を見る」
          S.cancelled = true;
        }
      }
    }
    state.caseDetached = !!o.caseDetached;
    syncPresetUi();
    syncInterUi();
    syncActive();
    renderCases();
  }

  /* ============================================================
     3. 症例でたどる（HemoContent.scenarios から作る）
     ============================================================ */

  var caseHost = null;

  function buildCases(host) {
    caseHost = host;
    renderCases();
  }

  function renderCases() {
    var host = caseHost;
    if (!host) return;
    clear(host);
    var list = ui.data.scenarios();
    if (!list) {
      host.appendChild(el('h3', 'section-title', '症例でたどる'));
      host.appendChild(el('p', 'note', '症例の内容（js/content/scenarios.js）はまだ入っていません。入ると、ここに症例の一覧が出ます。'));
      return;
    }
    if (!state.scenario || !state.scenario.running) { renderCaseList(host, list); return; }
    renderCaseRun(host);
  }

  function renderCaseList(host, list) {
    host.appendChild(el('h3', 'section-title', '症例でたどる'));
    host.appendChild(el('p', 'note', '筋書きに沿って 1 歩ずつ状態を変え、図の変化を見ます。途中でつまみや図を触っても構いません。'));
    list.forEach(function (sc) {
      var card = el('div', 'card case-card');
      var head = el('div', 'card-head');
      head.appendChild(el('span', 'case-title', sc.title));
      if (fin(sc.minutes)) head.appendChild(el('span', 'case-min', '目安 ' + sc.minutes + ' 分'));
      card.appendChild(head);
      if (sc.intro) card.appendChild(el('p', 'card-sum', sc.intro));
      var b = el('button', 'btn primary', 'この症例を始める');
      b.type = 'button';
      b.dataset.caseStart = sc.id;
      b.onclick = function () { startCase(sc); };
      card.appendChild(b);
      host.appendChild(card);
    });
  }

  function startCase(sc) {
    state.scenario = { sc: sc, step: -1, running: true, touched: false, applied: -1, before: null, after: null, shown: false, cancelled: false, settling: true };
    state.modLevel = {};
    applyCaseStart(sc);
    renderCases();
  }

  // 数だけの表の写し（持ち越し用。有限でない値は null）
  function plainNums(o) {
    var out = {}, k;
    for (k in o) out[k] = fin(o[k]) ? o[k] : null;
    return out;
  }

  /* 症例の最中の状態の名前：「症例の題：N. 段の題」（当て終わった段で決める。病態の「病態：段階」と同じ形）。
   * 始まりは「症例の題：はじめ」。やめたあとは caseQuitName（基準ではないことが分かる名前を残す）。 */
  /* 症例の題に「：」が入っているとき（例「出血と輸液：平面が上下する」）は、コロンが 2 つ並ばないよう、
     状態の名前には題の「：」の前までを使う（経過の図の印・記録の名札・知らせも同じ名前になる）。 */
  function caseHead(sc) { return String(sc.title).split('：')[0]; }
  function caseName(S) {
    var a = fin(S.applied) ? S.applied : -1, step = a >= 0 ? S.sc.steps[a] : null;
    return caseHead(S.sc) + '：' + (step ? (a + 1) + '. ' + step.title : 'はじめ');
  }
  function caseQuitName(S) {
    var a = fin(S.applied) ? S.applied : -1;
    return caseHead(S.sc) + '：' + (a >= 0 ? (a + 1) + ' 段目までの状態' : '始まりの状態');
  }
  // 症例をやめる：状態はそのまま残し、名前だけを「…段目までの状態」にする（知らせにも同じ名前を出す）
  function quitCase() {
    var S = state.scenario;
    if (S && S.running) {
      var name = caseQuitName(S);
      store.scenario.base = name;
      mark(name);
      toast('症例をやめました。いまの状態は「' + name + '」のままです。');
    }
    state.scenario = null;
    syncPresetUi();
    ui.shell.syncTopbar();
    renderCases();
  }
  // いまの状態が、下敷きの病態の段階そのものか（症例の始まり・段で値が変わったら false）
  function presetIsPure(st) {
    if (!st.preset) return true;
    var pure;
    try { pure = HA().applyPreset(appContent(), HA().newState(), st.preset); } catch (e) { return false; }
    function canon(x) {
      if (x == null || typeof x !== 'object') return typeof x === 'number' ? Math.round(x * 1e9) / 1e9 : x;
      if (Array.isArray(x)) return x.map(canon);
      var o = {};
      Object.keys(x).sort().forEach(function (k) { if (x[k] !== undefined) o[k] = canon(x[k]); });
      return o;
    }
    var keys = ['params', 'o2', 'mods', 'on', 'counts'];
    return keys.every(function (k) { return JSON.stringify(canon(st[k] || {})) === JSON.stringify(canon(pure[k] || {})); });
  }
  function syncCaseDetached() { state.caseDetached = !presetIsPure(appState()); }

  // 病態の名前（下敷きの病態があればその名前、無ければ症例の題）。症例の始まりの説明の文に使う
  function stateLabel(st, fallback) {
    var list = ui.data.presets() || [], p = null;
    if (st.preset) list.forEach(function (x) { if (x.id === st.preset.id) p = x; });
    return p ? presetName(p, st.preset.level) : fallback;
  }

  /* 症例の始まり：HemoApply.startState で作った状態をそのまま当てる。
   * 落ち着くまで待ってから 1 段目を出せるように、settling の旗を立てる（K7）。 */
  function applyCaseStart(sc) {
    var S = state.scenario;
    var st = HA().startState(appContent(), sc);
    if (S) { S.applied = -1; S.before = null; S.cancelled = false; S.startLabel = stateLabel(st, sc.title); }
    engine().applyState(st, S ? caseName(S) : stateLabel(st, sc.title), { fresh: true });
    syncCaseDetached();
    syncPresetUi(); syncInterUi(); syncActive(); syncKnobs(); ui.shell.syncTopbar();
    if (S) S.settling = true;
    function done() { if (S) S.settling = false; syncKnobs(); renderCases(); }
    ui.shell.settle(done, done);
  }

  /* 段を当て直す（前へ戻る・この段をやり直す・段の前に戻してから当てる）：
   * HemoApply.stateAt で、始まりから n 段目までを当てた状態を作り直す（n ＝ −1 は始まり）。
   * 当てた段の番号（S.applied）は n になる。落ち着かせる途中でやめたときは cancelled（無ければ done）を呼ぶ。 */
  function replayTo(n, done, cancelled) {
    var S = state.scenario, sc = S.sc;
    n = Math.max(-1, n);
    var st = HA().stateAt(appContent(), sc, n, engine().defaults);
    S.applied = n; S.before = null; S.shown = false; S.watchRows = null; S.cancelled = false;
    engine().applyState(st, caseName(S), { fresh: true });
    S.touched = false;
    syncCaseDetached();
    syncPresetUi(); syncInterUi(); syncActive(); syncKnobs(); ui.shell.syncTopbar();
    S.settling = true;
    function fin2() { S.settling = false; syncKnobs(); if (done) done(); }
    function stop2() { S.settling = false; syncKnobs(); if (cancelled) cancelled(); else if (done) done(); }
    ui.shell.settle(fin2, stop2);
  }

  /* いまの段を 1 回だけ、いまの状態に重ねる（当て方は HemoApply）。当てた段の番号を S.applied に持つ
   * （同じ段は何があっても 1 回しか当てない。runStep が見る）。名前は「症例の題：N. 段の題」で、経過の図の印も同じ名前。 */
  function applyStep(S) {
    var st = appState(), step = S.sc.steps[S.step];
    HA().applyStep(appContent(), st, step, engine().defaults);
    S.applied = S.step;
    engine().applyState(st, caseName(S));
    syncCaseDetached();
    syncPresetUi(); syncInterUi(); syncActive();
  }

  // 何も変えない段か（前・後・差の表を出さず、「この段の数値」を 1 列で出す。K7）
  function stepChangesNothing(step) {
    var ap = (step && step.apply) || {}, k;
    for (k in ap) {
      var v = ap[k];
      if (v == null) continue;
      if (Array.isArray(v)) { if (v.length) return false; continue; }
      if (typeof v === 'object') { if (Object.keys(v).length) return false; continue; }
      return false;
    }
    return true;
  }

  function snapshotWatch(keys) {
    var out = {};
    (keys || []).forEach(function (k) { out[k] = keyValue(k); });
    return out;
  }

  function scenarioTouched() {
    var S = state.scenario;
    if (!S || !S.running || S.applying) return;
    if (!S.touched) { S.touched = true; renderCases(); }
  }

  function renderCaseRun(host) {
    var S = state.scenario, sc = S.sc, n = sc.steps.length;
    var bar = el('div', 'case-bar');
    var title = el('div', 'case-head');
    title.appendChild(el('span', 'case-title', sc.title));
    title.appendChild(el('span', 'case-min', S.step < 0 ? 'はじめ' : (S.step + 1) + ' / ' + n));
    bar.appendChild(title);
    var quit = el('button', 'btn small quiet', 'やめる');
    quit.dataset.act = 'quit';
    quit.type = 'button';
    quit.onclick = quitCase;
    var again = el('button', 'btn small quiet', '最初から');
    again.type = 'button';
    again.onclick = function () { S.step = -1; S.shown = false; S.watchRows = null; S.before = S.after = null; applyCaseStart(sc); renderCases(); };
    var tools = el('div', 'case-tools');
    tools.appendChild(again);
    tools.appendChild(quit);
    bar.appendChild(tools);
    host.appendChild(bar);

    // 進み具合（段の点）
    var dots = el('div', 'case-dots');
    dots.setAttribute('aria-label', '段の進み具合');
    for (var i = 0; i < n; i++) {
      var d = el('span', 'dot' + (i < S.step ? ' done' : i === S.step ? ' now' : ''));
      dots.appendChild(d);
    }
    host.appendChild(dots);

    if (sc.layout && sc.layout.length) {
      var lay = el('button', 'btn small', 'この並びにする');
      lay.type = 'button';
      lay.title = '勧める図の並び：' + sc.layout.map(function (id) { return viewName(id) || 'まだ無い図'; }).join('、');
      lay.onclick = function () { applyLayout(sc.layout); };
      host.appendChild(lay);
    }

    if (S.touched) {
      host.appendChild(el('p', 'note caution', '症例の設定から変わっています。「この段をやり直す」で戻せます。'));
      var redo = el('button', 'btn small', 'この段をやり直す');
      redo.type = 'button';
      // 段の前の状態（始まりから 1 つ前の段まで当てた状態）に戻す。この段は「変化を見る」で 1 回だけ当てる
      redo.onclick = function () {
        S.applying = true;
        replayTo(S.step - 1, function () { S.applying = false; renderCases(); });
        renderCases();
      };
      host.appendChild(redo);
    }

    if (S.step < 0) {
      if (sc.intro) host.appendChild(el('p', 'case-say', sc.intro));
      if (sc.start) host.appendChild(el('p', 'note', '始まりの状態（' + (S.startLabel || sc.title) + '）は、もう当ててあります。'
        + (S.settling ? '落ち着くまで進めています。' : '落ち着いたところで止めています。')));
      var go = el('button', 'btn primary progress' + (S.settling ? ' working' : ''), S.settling ? settleLabel() : '最初の段へ');
      go.dataset.act = 'first';
      if (S.settling) go.dataset.settleProgress = '';
      go.type = 'button';
      go.disabled = !!S.settling;
      go.onclick = function () { gotoStep(0); };
      host.appendChild(go);
      return;
    }

    var step = sc.steps[S.step];
    var card = el('div', 'card case-step');
    card.appendChild(el('h3', 'case-step-title', (S.step + 1) + '. ' + step.title));
    if (step.say) card.appendChild(el('p', 'case-say', step.say));
    if (step.ask) {
      var ask = el('p', 'case-ask');
      ask.appendChild(el('span', 'ask-lab', '予想してみましょう'));
      ask.appendChild(el('span', null, step.ask));
      card.appendChild(ask);
    }
    if (!S.shown) {
      // この段はもう当たっている（落ち着く前にやめた・持ち越した）：押しても当て直さず、落ち着かせて結果を出すだけ
      var pending = S.applied === S.step;
      if (pending && S.cancelled && !S.settling) {
        card.appendChild(el('p', 'note caution', '落ち着く前にやめました（この段はもう当たっています）。'
          + '「落ち着かせて結果を見る」で、当て直さずに落ち着かせてから、前と後を比べます。'));
      }
      var b = el('button', 'btn primary progress' + (S.settling ? ' working' : ''),
        S.settling ? settleLabel() : (pending ? '落ち着かせて結果を見る' : '変化を見る'));
      b.dataset.act = 'show';
      b.type = 'button';
      if (S.settling) { b.disabled = true; b.dataset.settleProgress = ''; }
      b.onclick = function () { runStep(); };
      card.appendChild(b);
    } else {
      if (step.look && step.look.length) card.appendChild(lookButtons(step.look));
      if (S.watchRows) card.appendChild(watchTable(S.watchRows));
      if (step.wrap) card.appendChild(el('p', 'case-wrap', step.wrap));
    }
    host.appendChild(card);

    var nav = el('div', 'case-nav');
    var prev = el('button', 'btn small', '前へ');
    prev.dataset.act = 'prev';
    prev.type = 'button';
    prev.disabled = S.step <= 0;
    prev.onclick = function () { gotoStep(S.step - 1); };
    nav.appendChild(prev);
    var next = el('button', 'btn progress' + (S.shown ? ' primary' : '') + (S.settling ? ' working' : ''),
      S.settling ? settleLabel() : (S.step >= n - 1 ? 'まとめへ' : '次へ'));
    next.dataset.act = 'next';
    next.type = 'button';
    // 落ち着くまで進めている最中は押せない（進み具合をボタンの中に出す）
    if (S.settling) { next.disabled = true; next.dataset.settleProgress = ''; prev.disabled = true; }
    next.onclick = function () { if (S.step >= n - 1) finishCase(); else gotoStep(S.step + 1); };
    nav.appendChild(next);
    host.appendChild(nav);
  }

  /* 症例の勧める図の並び。別名（rv-loop）は本体の図と切り替えに直す。
   * 画面が狭いときは、その画面の既定の枚数までにする（残りは図の切り替えで見られる。docs/UI.md「図の枚数」）。 */
  function applyLayout(layout) {
    var ids = [], seen = {};
    layout.forEach(function (id) {
      var r = resolveView(id);
      if (!r) return;
      if (r.opts) ui.panels.setViewOpts(r.view, r.opts);
      if (!seen[r.view]) { seen[r.view] = 1; ids.push(r.view); }
    });
    if (!ids.length) { toast('その並びの図がまだありません。'); return; }
    var n = ids.length >= 4 ? 4 : (ids.length >= 2 ? 2 : 1);
    n = Math.min(n, ui.shell.defaultLayout());
    // 枚数に入らなかった図は、そのあとに並べる（パネルの図の切り替えで選べる）
    store.prefs.panels = ids.concat(store.prefs.panels.filter(function (v) { return ids.indexOf(v) < 0; })).slice(0, 4);
    ui.panels.setLayout(n);
    toast(n < ids.length ? '勧める並びの最初の ' + n + ' 枚を出しました（画面の幅に合わせています）。' : '勧める並びにしました。');
  }

  // 落ち着くまで進めている最中のボタンの文言（進み具合つき）
  function settleLabel() {
    var b = store.busy;
    return '落ち着くまで進めています ' + (b && b.kind === 'settle' ? Math.round(b.ratio * 100) : 0) + '%';
  }
  function syncSettleButtons() {
    var b = store.busy;
    Array.prototype.forEach.call(document.querySelectorAll('[data-settle-progress]'), function (x) {
      x.textContent = settleLabel();
      x.style.setProperty('--progress', (b && b.kind === 'settle' ? Math.round(b.ratio * 100) : 0) + '%');
    });
  }
  store.on(function (what) { if (what === 'busy') syncSettleButtons(); });

  function gotoStep(i) {
    var S = state.scenario;
    // 当て直しの最中は次の移動を受け付けない（「前へ」の連打で 2 段戻らないように）
    if (S.applying) return;
    S.shown = false;
    S.watchRows = null;
    S.cancelled = false;
    if (i < S.step) {
      // 前へ戻るときは、始まりの状態から当て直す
      S.applying = true;
      S.step = i;
      replayTo(i - 1, function () { S.applying = false; renderCases(); });
      // 当て直しを始めたらすぐ欄を描き直す（戻り先の段を出し、落ち着くまでボタンを押せなくする）
      renderCases();
      return;
    }
    S.step = i;
    renderCases();
  }

  /* 「変化を見る」：同じ段は何があっても 1 回しか当てない。
   *   ・この段がもう当たっていて、当てる前の控え（S.before）がある（落ち着く前にやめた・持ち越した）
   *       → 当て直さずに、落ち着かせて前・後・差の表を出す
   *   ・いまの状態が「段の前」ではない（控えの無い持ち越し・段を飛ばして進んだ）
   *       → 段の前の状態（stateAt(step − 1)。Node と同じ当て方）に当て直して落ち着かせ、そこから 1 回だけ当てる
   *   ・いつもの道：控えを取って 1 回だけ当て、落ち着かせて表を出す */
  function runStep() {
    var S = state.scenario;
    if (S.applied === S.step && S.before) { settleAndShow(S, false); return; }
    if (S.applied !== S.step - 1) {
      S.applying = true;
      replayTo(S.step - 1, function () { S.applying = false; applyAndShow(S); },
        function () { S.applying = false; renderCases(); });
      renderCases();
      return;
    }
    applyAndShow(S);
  }
  function applyAndShow(S) {
    var step = S.sc.steps[S.step];
    S.applying = true;
    S.before = snapshotWatch(step.watch);
    applyStep(S);
    syncKnobs(); ui.shell.syncTopbar();
    settleAndShow(S, true);
  }
  // 落ち着かせて、前（S.before）・後・差の表を出す。fresh：いま当てたところ（「設定から変わっています」の注意を消す）
  function settleAndShow(S, fresh) {
    var step = S.sc.steps[S.step], only = stepChangesNothing(step);
    S.applying = true;
    S.settling = true;
    S.cancelled = false;
    renderCases();
    ui.shell.settle(function () {
      S.settling = false;
      S.after = snapshotWatch(step.watch);
      S.watchOnly = only;
      S.watchRows = (step.watch || []).map(function (k) {
        return { key: k, label: keyLabel(k), unit: keyUnit(k), before: S.before[k], after: S.after[k], d: keyDigits(k), only: only };
      });
      S.shown = true;
      if (fresh) S.touched = false;
      S.applying = false;
      S.cancelled = false;
      syncKnobs();
      renderCases();
    }, function () {
      // 別の操作で途中でやめたとき：段はもう当たっている。表は出さず、「落ち着く前にやめました」と出して
      // 「落ち着かせて結果を見る」（当て直さない）を押せるようにする
      S.settling = false; S.applying = false; S.cancelled = true;
      renderCases();
    });
  }

  function watchTable(rows) {
    // 何も変えない段（出発点など）は、0 が並ぶ「前・後・差」の表にせず、1 列で出す（K7）
    if (rows.length && rows[0].only) {
      var t1 = el('table', 'grid watch');
      var h1 = el('thead'), r1 = el('tr');
      ['項目', 'この段の数値'].forEach(function (h, i) { r1.appendChild(el('th', i ? 'num' : null, h)); });
      h1.appendChild(r1);
      t1.appendChild(h1);
      var b1 = el('tbody');
      rows.forEach(function (r) {
        var row = el('tr');
        row.appendChild(el('td', null, r.label + (r.unit ? '（' + r.unit + '）' : '')));
        row.appendChild(el('td', 'num', fin(r.after) ? f(r.after, r.d) : '—'));
        b1.appendChild(row);
      });
      t1.appendChild(b1);
      return t1;
    }
    var t = el('table', 'grid watch');
    var thead = el('thead'), tr = el('tr');
    ['項目', '前', '後', '差'].forEach(function (h, i) { tr.appendChild(el('th', i ? 'num' : null, h)); });
    thead.appendChild(tr);
    t.appendChild(thead);
    var tb = el('tbody');
    rows.forEach(function (r) {
      var row = el('tr');
      row.appendChild(el('td', null, r.label + (r.unit ? '（' + r.unit + '）' : '')));
      row.appendChild(el('td', 'num', fin(r.before) ? f(r.before, r.d) : '—'));
      row.appendChild(el('td', 'num', fin(r.after) ? f(r.after, r.d) : '—'));
      var dd = (fin(r.before) && fin(r.after)) ? r.after - r.before : NaN;
      var cell = el('td', 'num diff' + (fin(dd) ? (dd > 0 ? ' up' : dd < 0 ? ' down' : '') : ''));
      cell.textContent = fin(dd) ? (dd > 0 ? '＋' : dd < 0 ? '−' : '±') + f(Math.abs(dd), r.d) : '—';
      row.appendChild(cell);
      tb.appendChild(row);
    });
    t.appendChild(tb);
    return t;
  }

  function finishCase() {
    var S = state.scenario, sc = S.sc, host = caseHost;
    S.running = false;
    clear(host);
    var card = el('div', 'card');
    card.appendChild(el('h3', 'section-title', sc.title + '：持ち帰ってほしいこと'));
    var ul = el('ul', 'takeaways');
    (sc.takeaways || []).forEach(function (t) { ul.appendChild(el('li', null, t)); });
    card.appendChild(ul);
    var src = sourceLinks(sc.sources);
    if (src) card.appendChild(src);
    var again = el('button', 'btn', 'もう一度たどる');
    again.type = 'button';
    again.onclick = function () { startCase(sc); };
    card.appendChild(again);
    var back = el('button', 'btn small quiet', '症例の一覧へ');
    back.type = 'button';
    back.onclick = function () { state.scenario = null; renderCases(); };
    card.appendChild(back);
    host.appendChild(card);
  }

  /* ============================================================
     5. 酸素
     ============================================================ */

  function buildOxygen(host) {
    host.appendChild(el('p', 'note',
      '酸素の運搬量と消費量の釣り合いを見ます。値はいまの「全身への流量（補助循環を含む）」から求めています。'));
    // 酸素の入力は「いまの状態」が持つ（病態を当て直すと基準に戻る）ので、そのつど読み直す
    function o2() { return engine().oxygenInput(); }
    var o = o2();
    ui.data.oxygenKnobs().forEach(function (c) {
      var row = el('div', 'knob');
      var id = 'oxy-' + c.key;
      row.appendChild(knobLabel(c, id));
      var out = el('output', 'val');
      row.appendChild(out);
      var track = el('div', 'track');
      var rail = el('div', 'rail');
      var r = el('input');
      r.type = 'range'; r.id = id; r.min = c.min; r.max = c.max; r.step = c.step;
      r.value = o[c.key];
      r.setAttribute('aria-label', c.lab + '（' + c.unit + '）');
      showKnobValue(c, out, o[c.key]);
      r.oninput = function () {
        engine().setOxygen(c.key, parseFloat(r.value));
        showKnobValue(c, out, o2()[c.key]);
        ui.shell.updateReadout();
        ui.draw(true);
        renderOxyNumbers();
      };
      // 手を離したときに印を 1 つ（経過の図に出る）
      r.onchange = function () { mark(c.lab + ' → ' + parseFloat(r.value).toFixed(c.d) + (c.unit ? ' ' + c.unit : '')); };
      rail.appendChild(r);
      track.appendChild(rail);
      row.appendChild(track);
      if (c.desc) row.appendChild(el('div', 'desc', c.desc));
      host.appendChild(row);
      oxyEls[c.key] = { c: c, range: r, out: out };
    });
    var box = el('div');
    box.id = 'oxyNumbers';
    host.appendChild(box);
    renderOxyNumbers();
  }
  var oxyEls = {};

  function renderOxyNumbers() {
    var box = $('oxyNumbers');
    if (!box || !store.o2 || box.offsetParent === null) return;
    var o = store.o2, k;
    // 病態や介入で酸素の入力が変わったときも、つまみの位置を合わせる
    for (k in oxyEls) {
      var e = oxyEls[k], v = engine().oxygenInput()[k];
      if (fin(v) && parseFloat(e.range.value) !== v) { e.range.value = v; showKnobValue(e.c, e.out, v); }
    }
    clear(box);
    var t = el('table', 'grid fixed3'), tb = el('tbody');
    [
      ['全身への流量', f(o.flow != null ? o.flow : (store.cycle ? store.cycle.flow : 0), 2), 'L/分'],
      ['動脈血酸素含量', f(o.cao2, 1), 'mL/dL'],
      ['酸素運搬量', f(o.do2), 'mL/分'],
      ['酸素消費量', f(o.vo2), 'mL/分'],
      ['酸素摂取率', f(o.er * 100), '%'],
      ['混合静脈血酸素飽和度', f(o.svo2), '%'],
      ['供給依存になる運搬量', f(o.do2Critical), 'mL/分']
    ].forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('td', null, r[0]));
      tr.appendChild(el('td', 'num', r[1]));
      tr.appendChild(el('td', 'unit', r[2]));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    box.appendChild(t);
    if (o.limited) {
      box.appendChild(el('p', 'note caution',
        '摂取率が上限に達しています。消費量が運搬量に依存している状態（供給依存）で、'
        + '需要に対して ' + f(o.deficit) + ' mL/分 足りていません。'));
    }
  }

  /* ============================================================
     6. タブの組み立て（左右の矢印キーでも移れる）
     ============================================================ */

  var controlTabs = [
    { id: 'knobs', label: 'つまみ', build: buildKnobs },
    { id: 'presets', label: '病態と介入', build: buildPresets },
    { id: 'cases', label: '症例', title: '症例でたどる', build: buildCases },
    { id: 'measure', label: '数値から始める', build: function (h) { ui.patient.build(h); } },
    { id: 'oxygen', label: '酸素', build: buildOxygen }
  ];

  function buildControls() {
    var tabsHost = $('controlTabs'), bodyHost = $('controlBody');
    clear(tabsHost); clear(bodyHost);
    controlTabs.forEach(function (t, i) {
      var b = el('button', 'tab', t.label);
      b.type = 'button';
      if (t.title) { b.title = t.title; b.setAttribute('aria-label', t.title); }
      b.id = 'tab-' + t.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(i === 0));
      b.setAttribute('aria-controls', 'tabpanel-' + t.id);
      b.tabIndex = i === 0 ? 0 : -1;
      b.onclick = function () { selectControlTab(t.id); };
      b.onkeydown = function (ev) {
        var d = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        ev.preventDefault();
        var n = controlTabs[(i + d + controlTabs.length) % controlTabs.length];
        selectControlTab(n.id);
        $('tab-' + n.id).focus();
      };
      tabsHost.appendChild(b);
      var panel = el('div', 'tabpanel');
      panel.id = 'tabpanel-' + t.id;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', 'tab-' + t.id);
      panel.hidden = i !== 0;
      bodyHost.appendChild(panel);
      t.build(panel);
    });
    syncInterUi();
    syncActive();
  }

  var currentTabId = 'knobs', tabScroll = {};
  function currentTab() { return currentTabId; }
  /* タブを切り替えるとき、縦のスクロール位置をタブごとに覚えて戻す（初めて開くタブは先頭。FC-g）。
   * 操作の欄が自分でスクロールする広い画面だけ（狭い画面はページ全体がスクロールする）。 */
  function selectControlTab(id) {
    if (!controlTabs.some(function (t) { return t.id === id; })) return;
    var body = $('controlBody');
    if (body && id !== currentTabId) tabScroll[currentTabId] = body.scrollTop;
    currentTabId = id;
    controlTabs.forEach(function (t) {
      var b = $('tab-' + t.id);
      b.setAttribute('aria-selected', String(t.id === id));
      b.tabIndex = t.id === id ? 0 : -1;
      $('tabpanel-' + t.id).hidden = t.id !== id;
    });
    if (body) body.scrollTop = tabScroll[id] || 0;
    if (id === 'oxygen') renderOxyNumbers();
  }

  ui.controls = {
    buildControls: buildControls, selectControlTab: selectControlTab,
    syncKnobs: syncKnobs, onParamChange: onParamChange, renderOxyNumbers: renderOxyNumbers,
    syncActive: syncActive, resetUiState: resetUiState, mark: mark,
    keyLabel: keyLabel, keyUnit: keyUnit, keyValue: keyValue, showView: showView, resolveView: resolveView,
    presetName: presetName, sourceLinks: sourceLinks, applyLayout: applyLayout,
    getState: getState, setState: setState, currentTab: currentTab
  };
})();
