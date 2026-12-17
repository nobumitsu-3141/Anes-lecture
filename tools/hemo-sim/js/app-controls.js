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

  // 画面の持ち越し（選んでいる病態と段階、介入の強さ、1 回ぶんの介入を押した回数）
  var state = { presetId: null, level: 0, modLevel: {}, bolus: {}, scenario: null };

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

  var KEY_LABEL = {
    map: '血圧（平均）', sbp: '収縮期血圧', dbp: '拡張期血圧', pp: '脈圧', hr: '心拍数',
    co: '心拍出量', flow: '全身への流量', sv: '1 回拍出量', svFwd: '前方への拍出量',
    cvp: '中心静脈圧', lap: '左房圧', papMean: '肺動脈圧（平均）', papSys: '肺動脈収縮期圧',
    edv: '左室拡張末期容量', esv: '左室収縮末期容量', ef: '駆出率', edp: '左室拡張末期圧',
    ppv: '脈圧変動', svv: '1 回拍出量変動', svr: '体血管抵抗', pvr: '肺血管抵抗',
    ees: '収縮末期エラスタンス', ea: '実効動脈エラスタンス', coupling: '後負荷 ÷ 収縮性',
    pmsfSys: '平均体血管充満圧', do2: '酸素運搬量', svo2: '混合静脈血酸素飽和度', er: '酸素摂取率',
    cpp: '冠灌流圧の目安', pit: '胸腔内圧', rvEdv: '右室拡張末期容量', rvEf: '右室駆出率'
  };
  var KEY_UNIT = {
    map: 'mmHg', sbp: 'mmHg', dbp: 'mmHg', pp: 'mmHg', hr: '/分', co: 'L/分', flow: 'L/分',
    sv: 'mL', svFwd: 'mL', cvp: 'mmHg', lap: 'mmHg', papMean: 'mmHg', papSys: 'mmHg',
    edv: 'mL', esv: 'mL', ef: '%', edp: 'mmHg', ppv: '%', svv: '%',
    svr: 'dyn·秒/cm⁵', pvr: 'dyn·秒/cm⁵', ees: 'mmHg/mL', ea: 'mmHg/mL', coupling: '',
    pmsfSys: 'mmHg', do2: 'mL/分', svo2: '%', er: '%', cpp: 'mmHg', pit: 'mmHg',
    rvEdv: 'mL', rvEf: '%'
  };
  function keyLabel(k) { return KEY_LABEL[k] || k; }
  function keyUnit(k) { return KEY_UNIT[k] || ''; }
  function keyValue(k) {
    var b = store.beat, s = store;
    if (!b) return NaN;
    if (k === 'ef' || k === 'rvEf') return b[k] * 100;
    if (k === 'er') return s.o2 ? s.o2.er * 100 : NaN;
    if (k === 'svo2' || k === 'do2') return s.o2 ? s.o2[k] : NaN;
    if (k === 'ppv') return ui.data.ppvValue(b, s).value;
    return b[k];
  }
  function keyDigits(k) { return (k === 'co' || k === 'flow' || k === 'cvp' || k === 'lap' || k === 'coupling' || k === 'ees' || k === 'ea') ? 2 : 0; }

  // 「その図を見る」：いちばん左のパネルにその図を出す（すでに出ていれば、そのパネルを知らせる）
  function showView(viewId) {
    var list = ui.panels.list(), i;
    if (!ui.viewById[viewId]) { toast('その図はまだありません。'); return; }
    for (i = 0; i < list.length; i++) {
      if (list[i].viewId === viewId && list[i].box.getClientRects().length) { ui.draw(true); return; }
    }
    ui.panels.setPanelView(0, viewId);
    if (ui.shell.isNarrow()) { store.mobilePanel = 0; ui.panels.syncVisibility(); }
  }
  function lookButtons(looks) {
    var wrap = el('div', 'looks');
    (looks || []).forEach(function (lk) {
      var def = ui.viewById[lk.view];
      var row = el('div', 'look');
      var b = el('button', 'btn small', (def ? def.name : lk.view) + 'を見る');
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
    var base = engine().defaultOf(c.key) * k;
    if (base >= c.min && base <= c.max) {
      var markEl = el('i', 'base-mark');
      markEl.style.setProperty('--at', String((base - c.min) / (c.max - c.min)));
      markEl.title = '基準値 ' + base.toFixed(c.d) + (c.unit ? ' ' + c.unit : '');
      rail.appendChild(markEl);
      range.setAttribute('aria-description', '基準値は ' + base.toFixed(c.d) + (c.unit ? ' ' + c.unit : ''));
    }
    track.appendChild(rail);
    var reset = el('button', 'reset', '基準へ');
    reset.type = 'button';
    reset.title = c.lab + 'を基準値（' + base.toFixed(c.d) + (c.unit ? ' ' + c.unit : '') + '）に戻す';
    reset.setAttribute('aria-label', reset.title);
    reset.onclick = function () {
      engine().set(c.key, engine().defaultOf(c.key));
      syncKnobs();
      onParamChange(c.lab + 'を基準へ');
      range.focus();
    };
    track.appendChild(reset);
    row2.appendChild(track);
    if (c.desc) row2.appendChild(el('div', 'desc', c.desc));
    knobEls[c.key] = { c: c, range: range, out: out, row: row2 };
    return row2;
  }

  function isBase(c, ui1) { return Math.abs(ui1 - engine().defaultOf(c.key) * (c.k || 1)) < (c.step || 1e-6) / 2; }

  function showKnobValue(c, out, v) {
    clear(out);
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
      } else {
        e.range.value = v * (c.k || 1);
        showKnobValue(c, e.out, v * (c.k || 1));
        e.row.classList.toggle('off', isBase(c, v * (c.k || 1)));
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

  function levelOf(p) {
    var n = (p.levels || []).length;
    if (!n) return 0;
    return clamp(state.presetId === p.id ? state.level : (fin(p.defaultLevel) ? p.defaultLevel : 0), 0, n - 1);
  }

  function pickPreset(p, keepLevel) {
    var lv = keepLevel != null ? keepLevel : levelOf(p);   // 段階は、選ぶ前の状態で決める
    state.presetId = p.id;
    state.level = lv;
    state.bolus = {};
    state.modLevel = {};
    applyCurrentPreset(p);
    syncPresetUi();
    syncKnobs();
    syncActive();
  }

  function presetName(p, lv) {
    var one = (p.levels || [])[lv] || {};
    var many = (p.levels || []).length > 1;
    return p.name + (many && one.label ? '（' + one.label + '）' : '');
  }

  function applyCurrentPreset(p) {
    var lv = clamp(state.level, 0, Math.max(0, (p.levels || []).length - 1));
    var one = (p.levels || [])[lv] || { set: {} };
    var name = presetName(p, lv);
    engine().applyPresetFull(one, name);
    ui.shell.syncTopbar();
    onParamChange(null);
    // 落ち着くまで進める（進み具合は上の帯のボタンに出る）
    ui.shell.settle(function () {
      toast(name + ' にしました。落ち着いたところで止めています。');
      syncKnobs();
    });
  }

  function syncPresetUi() {
    var id;
    for (id in presetCards) {
      var c = presetCards[id], on = state.presetId === id;
      c.btn.setAttribute('aria-pressed', String(on));
      c.card.classList.toggle('on', on);
      clear(c.body);
      if (!on) continue;
      var p = c.preset, lv = clamp(state.level, 0, Math.max(0, (p.levels || []).length - 1));
      var one = (p.levels || [])[lv] || {};
      if ((p.levels || []).length > 1) {
        var opts = p.levels.map(function (L, i) { return { value: i, label: L.label || String(i + 1) }; });
        var seg = segmented(p.name + 'の段階', opts, function (o) {
          state.level = o.value;
          applyCurrentPreset(p);
          syncPresetUi();
          syncKnobs();
        });
        Array.prototype.forEach.call(seg.children, function (b, i) { b.setAttribute('aria-pressed', String(i === lv)); });
        var row = el('div', 'level-row');
        row.appendChild(el('span', 'level-lab', '段階'));
        row.appendChild(seg);
        c.body.appendChild(row);
      }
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

  function modOn(it) { return !!engine().mods()[it.name]; }

  function interLevel(it) {
    var n = (it.levels || []).length;
    if (!n) return 0;
    return clamp(state.modLevel[it.id] != null ? state.modLevel[it.id] : (fin(it.defaultLevel) ? it.defaultLevel : 0), 0, n - 1);
  }

  function interCard(it) {
    var card = el('div', 'card');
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
        if (modOn(it)) toggleMod(it, true); else syncInterUi();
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

  function levelMod(it) {
    var one = (it.levels || [])[interLevel(it)] || {};
    return { mul: one.mul || {}, add: one.add || {} };
  }

  function toggleMod(it, on) {
    engine().setMod(it.name, on ? levelMod(it) : null);
    var lv = (it.levels || [])[interLevel(it)];
    onParamChange((on ? '開始：' : '中止：') + it.name + (on && lv && lv.label && (it.levels || []).length > 1 ? '（' + lv.label + '）' : ''));
    if (it.o2 && on) engine().applyOxygen(it.o2);
    syncKnobs();
    syncInterUi();
    syncActive();
    ui.shell.syncTopbar();
  }

  function doBolus(it) {
    engine().applyBolus(it.apply, it.o2);
    state.bolus[it.id] = (state.bolus[it.id] || 0) + 1;
    onParamChange(it.name + '（' + state.bolus[it.id] + ' 回目）');
    syncKnobs();
    syncInterUi();
    syncActive();
  }

  function syncInterUi() {
    var id;
    for (id in interCards) {
      var c = interCards[id], it = c.it;
      if (it.kind === 'bolus') {
        var n = state.bolus[it.id] || 0;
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
    var mods = engine().mods(), list = ui.data.interventions() || [], out = [], byName = {};
    list.forEach(function (it) { byName[it.name] = it; });
    Object.keys(mods).forEach(function (name) {
      var it = byName[name], lv = it ? (it.levels || [])[interLevel(it)] : null;
      out.push({
        name: name,
        label: name + (lv && lv.label && it && (it.levels || []).length > 1 ? '（' + lv.label + '）' : ''),
        kind: 'toggle'
      });
    });
    list.forEach(function (it) {
      var n = state.bolus[it.id] || 0;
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
        x.onclick = function () {
          engine().setMod(a.name, null);
          onParamChange('中止：' + a.name);
          syncKnobs(); syncInterUi(); syncActive(); ui.shell.syncTopbar();
        };
        tag.appendChild(x);
      } else {
        tag.title = '1 回ぶんの介入は、押した回数だけ効いています（外すには病態を当て直してください）。';
      }
      wrap.appendChild(tag);
    });
    host.appendChild(wrap);
  }

  // 「基準に戻す」などで、画面の持ち越しも消す
  function resetUiState() {
    state.presetId = null;
    state.level = 0;
    state.bolus = {};
    state.modLevel = {};
    syncPresetUi();
    syncInterUi();
    syncActive();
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
      b.onclick = function () { startCase(sc); };
      card.appendChild(b);
      host.appendChild(card);
    });
  }

  function startCase(sc) {
    state.scenario = { sc: sc, step: -1, running: true, touched: false, before: null, after: null, shown: false };
    applyCaseStart(sc);
    renderCases();
  }

  function applyCaseStart(sc) {
    var st = sc.start || {}, list = ui.data.presets() || [], base = null;
    if (st.preset && st.preset.id) {
      list.forEach(function (p) { if (p.id === st.preset.id) base = p; });
    }
    if (base) {
      state.presetId = base.id;
      state.level = clamp(fin(st.preset.level) ? st.preset.level : (fin(base.defaultLevel) ? base.defaultLevel : 0), 0, (base.levels || []).length - 1);
      engine().applyPresetFull((base.levels || [])[state.level] || {}, presetName(base, state.level));
    } else {
      state.presetId = null;
      engine().applyPresetFull({}, sc.title);
    }
    state.bolus = {};
    state.modLevel = {};
    if (st.set) engine().applyPresetFull({ set: st.set }, base ? presetName(base, state.level) : sc.title);
    if (st.o2) engine().applyOxygen(st.o2);
    store.scenario.base = base ? presetName(base, state.level) : sc.title;
    syncKnobs(); ui.shell.syncTopbar();
    ui.shell.settle(function () { syncKnobs(); renderCases(); });
  }

  // 段を当て直す（前へ戻るとき）：始まりから、その段までの apply を順に当てる
  function replayTo(n, done) {
    var S = state.scenario, sc = S.sc, i;
    applyCaseStartQuiet(sc);
    for (i = 0; i <= n; i++) applyStep(sc.steps[i], true);
    S.touched = false;
    ui.shell.settle(function () { syncKnobs(); if (done) done(); });
  }
  function applyCaseStartQuiet(sc) {
    var st = sc.start || {}, list = ui.data.presets() || [], base = null;
    if (st.preset && st.preset.id) list.forEach(function (p) { if (p.id === st.preset.id) base = p; });
    var one = base ? ((base.levels || [])[clamp(fin(st.preset.level) ? st.preset.level : 0, 0, (base.levels || []).length - 1)] || {}) : {};
    engine().applyPresetFull(one, base ? presetName(base, clamp(fin(st.preset.level) ? st.preset.level : 0, 0, (base.levels || []).length - 1)) : sc.title);
    state.bolus = {};
    state.modLevel = {};
    if (st.set) { var s2 = engine().toInternalAuto(st.set), k; for (k in s2) store.sim.set(k, s2[k]); }
    if (st.o2) engine().applyOxygen(st.o2);
  }

  function applyStep(step, quiet) {
    var ap = (step && step.apply) || {}, k;
    var list = ui.data.interventions() || [], byId = {};
    list.forEach(function (it) { byId[it.id] = it; });
    if (ap.preset) {
      var ps = ui.data.presets() || [], base = null;
      ps.forEach(function (p) { if (p.id === (ap.preset.id || ap.preset)) base = p; });
      if (base) {
        var lv = clamp(fin(ap.preset.level) ? ap.preset.level : (fin(base.defaultLevel) ? base.defaultLevel : 0), 0, (base.levels || []).length - 1);
        state.presetId = base.id; state.level = lv;
        engine().applyPresetFull((base.levels || [])[lv] || {}, presetName(base, lv));
      }
    }
    if (ap.set) { var s = engine().toInternalAuto(ap.set); for (k in s) store.sim.set(k, s[k]); }
    (ap.interventions || []).forEach(function (iv) {
      var it = byId[iv.id];
      if (!it) return;
      if (fin(iv.level)) state.modLevel[it.id] = iv.level;
      if (iv.on === false) engine().setMod(it.name, null);
      else { engine().setMod(it.name, levelMod(it)); if (it.o2) engine().applyOxygen(it.o2); }
    });
    (ap.bolus || []).forEach(function (id) {
      var it = byId[id];
      if (!it) return;
      engine().applyBolus(it.apply, it.o2);
      state.bolus[it.id] = (state.bolus[it.id] || 0) + 1;
    });
    if (ap.o2) engine().applyOxygen(ap.o2);
    store.scenario.adjusted = false;
    if (!quiet && step && step.title) mark('症例：' + step.title);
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
    quit.type = 'button';
    quit.onclick = function () { state.scenario = null; renderCases(); };
    var again = el('button', 'btn small quiet', '最初から');
    again.type = 'button';
    again.onclick = function () { S.step = -1; S.shown = false; S.before = S.after = null; applyCaseStart(sc); renderCases(); };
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
      lay.title = '勧める図の並び：' + sc.layout.map(function (id) { return ui.viewById[id] ? ui.viewById[id].name : id; }).join('、');
      lay.onclick = function () { applyLayout(sc.layout); };
      host.appendChild(lay);
    }

    if (S.touched) {
      host.appendChild(el('p', 'note caution', '症例の設定から変わっています。「この段をやり直す」で戻せます。'));
      var redo = el('button', 'btn small', 'この段をやり直す');
      redo.type = 'button';
      redo.onclick = function () {
        S.applying = true;
        replayTo(S.step, function () { S.applying = false; renderCases(); });
      };
      host.appendChild(redo);
    }

    if (S.step < 0) {
      if (sc.intro) host.appendChild(el('p', 'case-say', sc.intro));
      var go = el('button', 'btn primary', '最初の段へ');
      go.type = 'button';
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
      var b = el('button', 'btn primary', '変化を見る');
      b.type = 'button';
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
    prev.type = 'button';
    prev.disabled = S.step <= 0;
    prev.onclick = function () { gotoStep(S.step - 1); };
    nav.appendChild(prev);
    var next = el('button', 'btn' + (S.shown ? ' primary' : ''), S.step >= n - 1 ? 'まとめへ' : '次へ');
    next.type = 'button';
    next.onclick = function () { if (S.step >= n - 1) finishCase(); else gotoStep(S.step + 1); };
    nav.appendChild(next);
    host.appendChild(nav);
  }

  function applyLayout(layout) {
    var ids = layout.filter(function (id) { return ui.viewById[id]; });
    if (!ids.length) { toast('その並びの図がまだありません。'); return; }
    var n = ids.length >= 4 ? 4 : (ids.length >= 2 ? 2 : 1);
    store.prefs.panels = ids.slice();
    ui.panels.setLayout(n);
    toast('勧める並びにしました。');
  }

  function gotoStep(i) {
    var S = state.scenario;
    S.shown = false;
    S.watchRows = null;
    if (i < S.step) {
      // 前へ戻るときは、始まりの状態から当て直す
      S.applying = true;
      S.step = i;
      replayTo(i - 1, function () { S.applying = false; renderCases(); });
      return;
    }
    S.step = i;
    renderCases();
  }

  function runStep() {
    var S = state.scenario, step = S.sc.steps[S.step];
    S.applying = true;
    S.before = snapshotWatch(step.watch);
    applyStep(step, false);
    syncKnobs(); ui.shell.syncTopbar();
    ui.shell.settle(function () {
      S.after = snapshotWatch(step.watch);
      S.watchRows = (step.watch || []).map(function (k) {
        return { key: k, label: keyLabel(k), unit: keyUnit(k), before: S.before[k], after: S.after[k], d: keyDigits(k) };
      });
      S.shown = true;
      S.touched = false;
      S.applying = false;
      syncKnobs();
      renderCases();
    });
  }

  function watchTable(rows) {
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
     4. 数値から始める（推定の計算は js/patient.js。無いあいだは直接計算できる分だけ）
     ============================================================ */

  var measureInputs = {}, measureChoice = {};

  function buildMeasure(host) {
    var d = ui.data;
    host.appendChild(el('p', 'note',
      'ふだんのバイタルや心エコーの数値を入れると、その状態に近いモデルを作ります。入れた項目だけを使います。'
      + '非侵襲の項目だけでも動きます。同じ量に侵襲的な測定があるときは、そちらを優先します。'));
    var s0 = el('section', 'ctl-section');
    s0.appendChild(el('h3', 'section-title', '見本の数値'));
    var samp = el('div', 'pills');
    var SAMP = d.samples();
    Object.keys(SAMP).forEach(function (name) {
      var b = el('button', 'btn small', name);
      b.type = 'button';
      b.onclick = function () {
        var s = SAMP[name], k;
        clearMeasure();
        for (k in s) {
          if (measureInputs[k]) measureInputs[k].value = String(s[k]);
          else if (measureChoice['_' + k]) setChoice(k, s[k]);
        }
        toast(name + ' の見本を入れました。');
      };
      samp.appendChild(b);
    });
    s0.appendChild(samp);
    host.appendChild(s0);

    d.measure().forEach(function (g) {
      var det = el('details', 'knob-group');
      det.open = !!g.open;
      det.appendChild(el('summary', null, g.group));
      var inner = el('div', 'inner');
      g.items.forEach(function (it) { inner.appendChild(buildField(it)); });
      det.appendChild(inner);
      host.appendChild(det);
    });

    var run = el('button', 'btn primary', 'この数値に合わせる');
    run.type = 'button';
    run.id = 'btnFit';
    run.onclick = runFit;
    host.appendChild(run);
    var out = el('div', 'ctl-out');
    out.id = 'measureOut';
    out.setAttribute('aria-live', 'polite');
    host.appendChild(out);
    host.appendChild(el('p', 'note caution',
      '教育用の推定です。多くの仮定があり、個々の患者では大きく外れることがあります。治療の判断には使わないでください。'
      + '入力した数値は保存しません。'));
  }

  function setChoice(key, value) {
    var seg = measureChoice['_' + key];
    if (!seg) return;
    measureChoice[key] = (value === '' || value == null) ? undefined : value;
    Array.prototype.forEach.call(seg.children, function (x) {
      x.setAttribute('aria-pressed', String(measureChoice[key] != null && x.dataset.v === String(value)));
    });
  }

  function buildField(it) {
    var id = 'measure-' + it.key;
    if (it.type === 'choice' || it.type === 'select') {
      var row = el('div', 'field choice');
      row.appendChild(el('span', 'lab', it.lab));
      var opts = (it.options || []).filter(function (o) { return o.value !== '' && o.value != null; });
      var seg = segmented(it.lab, opts, function (o, b) {
        var on = measureChoice[it.key] !== o.value;
        measureChoice[it.key] = on ? o.value : undefined;
        Array.prototype.forEach.call(seg.children, function (x) { x.setAttribute('aria-pressed', String(on && x === b)); });
      });
      seg.id = id;
      measureChoice['_' + it.key] = seg;
      row.appendChild(seg);
      if (it.hint || it.how) row.appendChild(el('div', 'desc', it.hint || it.how));
      return row;
    }
    var row2 = el('div', 'field');
    var lab = el('label', null, it.lab);
    lab.htmlFor = id;
    row2.appendChild(lab);
    var inp = el('input');
    inp.type = 'number';
    inp.id = id;
    inp.step = 'any';
    inp.inputMode = 'decimal';
    inp.setAttribute('aria-label', it.lab + (it.unit ? '（' + it.unit + '）' : ''));
    row2.appendChild(inp);
    row2.appendChild(el('span', 'unit', it.unit || ''));
    if (it.hint || it.how) row2.appendChild(el('div', 'desc', it.hint || it.how));
    measureInputs[it.key] = inp;
    return row2;
  }

  function clearMeasure() {
    var k;
    store.eq.measured = null;
    for (k in measureInputs) measureInputs[k].value = '';
    for (k in measureChoice) {
      if (k.charAt(0) === '_') Array.prototype.forEach.call(measureChoice[k].children, function (x) { x.setAttribute('aria-pressed', 'false'); });
      else measureChoice[k] = undefined;
    }
  }

  function measureValues() {
    var v = {}, k;
    for (k in measureInputs) {
      var s = measureInputs[k].value;
      if (s !== '' && isFinite(parseFloat(s))) v[k] = parseFloat(s);
    }
    for (k in measureChoice) if (k.charAt(0) !== '_' && measureChoice[k] != null) v[k] = measureChoice[k];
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
      add({ key: 'map', name: '平均動脈圧', value: map, unit: 'mmHg',
        method: v.artMap != null ? '動脈ラインの実測値' : '拡張期血圧 ＋ 脈圧 ÷ 3',
        inputsUsed: v.artMap != null ? ['動脈ラインの平均圧'] : ['収縮期血圧', '拡張期血圧'],
        assumptions: v.artMap != null ? [] : ['心拍数がおおむね正常であること'],
        reliability: v.artMap != null ? '高' : '中', sourceIds: [] });
    }
    if (v.lvotD != null && v.lvotVti != null) {
      var sv = Math.PI * Math.pow(v.lvotD / 10 / 2, 2) * v.lvotVti;
      add({ key: 'sv', name: '1 回拍出量', value: sv, unit: 'mL', method: '左室流出路の断面積 × 速度時間積分',
        inputsUsed: ['左室流出路の径', '左室流出路の速度時間積分'],
        assumptions: ['流出路の断面が円であること', '計測の角度のずれが小さいこと'], reliability: '中', sourceIds: [] });
      if (v.hr != null) {
        add({ key: 'co', name: '心拍出量', value: sv * v.hr / 1000, unit: 'L/分', method: '1 回拍出量 × 心拍数',
          inputsUsed: ['1 回拍出量（推定）', '心拍数'], assumptions: [], reliability: '中', sourceIds: [] });
      }
    } else if (v.lvedv != null && v.lvesv != null) {
      add({ key: 'sv', name: '1 回拍出量', value: v.lvedv - v.lvesv, unit: 'mL', method: '左室の拡張末期容量 − 収縮末期容量',
        inputsUsed: ['左室の拡張末期容量', '左室の収縮末期容量'], assumptions: ['弁の逆流がないこと'], reliability: '中', sourceIds: [] });
    }
    if (v.coTd != null) {
      add({ key: 'co', name: '心拍出量', value: v.coTd, unit: 'L/分', method: '熱希釈法の実測値',
        inputsUsed: ['熱希釈法の心拍出量'], assumptions: [], reliability: '高', sourceIds: [] });
    }
    if (v.cvp != null) {
      add({ key: 'rap', name: '右房圧', value: v.cvp, unit: 'mmHg', method: '中心静脈圧の実測値',
        inputsUsed: ['中心静脈圧'], assumptions: ['基準点が正しく取られていること'], reliability: '高', sourceIds: [] });
    }
    if (v.sbpCuff != null) {
      add({ key: 'esp', name: '収縮末期圧', value: 0.9 * v.sbpCuff, unit: 'mmHg', method: '0.9 × 収縮期血圧',
        inputsUsed: ['収縮期血圧'], assumptions: ['係数 0.9 はモデルの仮定'], reliability: '中', sourceIds: [] });
    }
    return out;
  }

  function setMeasuredPoint(v, derived) {
    var co = v.tdCo != null ? v.tdCo : v.coTd;
    if (co == null) derived.forEach(function (d) { if (d.key === 'co' && co == null) co = d.value; });
    var lap = v.pcwp != null ? v.pcwp : (v.pawp != null ? v.pawp : v.lap);
    var rap = v.cvp;
    store.eq.measured = (rap != null && lap != null && co != null && isFinite(co))
      ? { rap: rap, lap: lap, co: co } : null;
    ui.draw(true);
  }

  function runFit() {
    var v = measureValues(), out = $('measureOut');
    clear(out);
    if (!Object.keys(v).length) { out.appendChild(el('p', 'note caution', '数値がまだ入っていません。')); return; }
    var derived = deriveLocal(v), notes = [];
    if (window.Patient && window.Patient.derive) {
      try {
        var r = window.Patient.derive(v);
        if (r && r.items && r.items.length) { derived = r.items; notes = r.warnings || []; }
        else if (Array.isArray(r) && r.length) derived = r;
      } catch (e) { /* 失敗したら直接計算の分だけ */ }
    }
    setMeasuredPoint(v, derived);
    notes.forEach(function (w) { out.appendChild(el('p', 'note caution', typeof w === 'string' ? w : (w.text || w.message || ''))); });
    out.appendChild(el('h3', 'section-title', '入力から直接求めた量（開くと求め方が出ます）'));
    derived.forEach(function (d) {
      var det = el('details', 'knob-group');
      det.appendChild(el('summary', null,
        (d.name || d.label) + '：' + (typeof d.value === 'number' ? d.value.toFixed(Math.abs(d.value) < 10 ? 2 : 1) : d.value)
        + (d.unit ? ' ' + d.unit : '') + '（確かさ ' + (d.reliability || '不明') + '）'));
      var inner = el('div', 'inner');
      var dl = el('dl');
      function one(x) {
        if (x == null) return '';
        if (typeof x === 'object') return (x.label || x.name || '') + (x.value != null ? ' ' + x.value + (x.unit ? ' ' + x.unit : '') : '');
        return String(x);
      }
      function pair(k, val) {
        if (!val || (val.length === 0)) return;
        dl.appendChild(el('dt', null, k));
        dl.appendChild(el('dd', null, Array.isArray(val) ? val.map(one).join('、') : one(val)));
      }
      pair('式・求め方', d.formula || d.method);
      pair('使った入力', d.inputsUsed);
      pair('仮定', d.assumptions);
      pair('確かさ', d.reliability);
      pair('確かさの根拠', d.reliabilityWhy);
      var src = (d.sources && d.sources.length) ? d.sources : d.sourceIds;
      pair('出典', (src && src.length) ? src : '未記入');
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
    tbl.appendChild(el('caption', null, '入力した値とモデルの再現値'));
    var thead = el('thead'), trh = el('tr');
    ['項目', '入力', 'モデル', '差'].forEach(function (h, i) { trh.appendChild(el('th', i ? 'num' : null, h)); });
    thead.appendChild(trh); tbl.appendChild(thead);
    var tb = el('tbody');
    (res.targets || []).forEach(function (t) {
      var tr = el('tr');
      tr.appendChild(el('td', null, (t.name || t.label) + (t.unit ? '（' + t.unit + '）' : '')));
      tr.appendChild(el('td', 'num', f(t.target, 1)));
      tr.appendChild(el('td', 'num', f(t.reproduced, 1)));
      tr.appendChild(el('td', 'num', f(t.reproduced - t.target, 1)));
      tb.appendChild(tr);
    });
    tbl.appendChild(tb);
    out.appendChild(tbl);
    (res.warnings || []).forEach(function (w) { out.appendChild(el('p', 'note caution', typeof w === 'string' ? w : (w.text || ''))); });
    var apply = el('button', 'btn primary', 'この状態で始める');
    apply.type = 'button';
    apply.onclick = function () {
      engine().applyParams(res.params, '入力した数値に合わせた状態');
      if (res.o2) engine().applyOxygen(res.o2);
      resetUiState();
      syncKnobs(); ui.shell.syncTopbar(); onParamChange(null);
      toast('入力した数値に合わせた状態にしました。');
    };
    out.appendChild(apply);
  }

  /* ============================================================
     5. 酸素
     ============================================================ */

  function buildOxygen(host) {
    host.appendChild(el('p', 'note',
      '酸素の運搬量と消費量の釣り合いを見ます。値はいまの「全身への流量（補助循環を含む）」から求めています。'));
    var o = engine().oxygenInput();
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
        showKnobValue(c, out, o[c.key]);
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
    { id: 'measure', label: '数値から始める', build: buildMeasure },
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

  function selectControlTab(id) {
    controlTabs.forEach(function (t) {
      var b = $('tab-' + t.id);
      b.setAttribute('aria-selected', String(t.id === id));
      b.tabIndex = t.id === id ? 0 : -1;
      $('tabpanel-' + t.id).hidden = t.id !== id;
    });
    if (id === 'oxygen') renderOxyNumbers();
  }

  ui.controls = {
    buildControls: buildControls, selectControlTab: selectControlTab,
    syncKnobs: syncKnobs, onParamChange: onParamChange, renderOxyNumbers: renderOxyNumbers,
    syncActive: syncActive, resetUiState: resetUiState, mark: mark,
    keyLabel: keyLabel, keyUnit: keyUnit, showView: showView, sourceLinks: sourceLinks
  };
})();
