/* 循環シミュレーター 第 2 版：操作の欄の中身
 *
 * タブ「つまみ」「病態と介入」「症例でたどる」「数値から始める」「酸素」の組み立て。
 * 定義のデータは js/app-data.js、状態を変えるのは engine（js/app-engine.js）を通す。
 */
(function () {
  'use strict';
  var ui = window.HemoApp._ui, store = ui.store, u = ui.util;
  var $ = u.$, el = u.el, clear = u.clear, clamp = u.clamp, f = u.f;
  function engine() { return ui.engine; }
  function toast(t) { ui.shell.toast(t); }

  /* ============================================================
     1. つまみ（定義から自動で作る。sim に無いキーは出さない）
     ============================================================ */

  var knobEls = {};

  function buildKnobs(host) {
    knobEls = {};
    ui.data.KNOBS.forEach(function (g) {
      var items = g.items.filter(function (c) { return engine().has(c.key); });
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

  function buildKnob(c) {
    var id = 'knob-' + c.key, k = c.k || 1;
    if (c.type === 'segment') {
      var row = el('div', 'knob seg');
      row.appendChild(el('span', 'lab', c.lab));
      var seg = segmented(c.lab, c.options, function (o) { engine().set(c.key, o.value); onParamChange(c.lab + '：' + o.label); syncKnobs(); });
      seg.id = id;
      row.appendChild(seg);
      knobEls[c.key] = { c: c, seg: seg };
      return row;
    }
    if (c.type === 'check') {
      var wrap = el('div', 'knob');
      var ck = el('label', 'check');
      var inp = el('input');
      inp.type = 'checkbox';
      inp.id = id;
      inp.onchange = function () { engine().set(c.key, inp.checked ? 1 : 0); onParamChange(c.lab); ui.shell.syncTopbar(); };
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
    rail.appendChild(range);
    // 基準値の目印（溝の下の小さな三角。文字は出さず、意味は title と読み上げで伝える）
    var base = engine().defaultOf(c.key) * k;
    if (base >= c.min && base <= c.max) {
      var mark = el('i', 'base-mark');
      mark.style.setProperty('--at', String((base - c.min) / (c.max - c.min)));
      mark.title = '基準値 ' + base.toFixed(c.d) + (c.unit ? ' ' + c.unit : '');
      rail.appendChild(mark);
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
    // 1 回換気量は mL/kg も添える（体重は仕様の成人 70 kg）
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
        // 表示はいまの値そのもの（溝の刻みに丸めた値ではなく）
        e.range.value = v * (c.k || 1);
        showKnobValue(c, e.out, v * (c.k || 1));
        e.row.classList.toggle('off', isBase(c, v * (c.k || 1)));
      }
    }
    var drugHost = $('drugs');
    if (drugHost) {
      Array.prototype.forEach.call(drugHost.children, function (b) {
        b.setAttribute('aria-pressed', String(!!engine().mods()[b.dataset.name]));
      });
    }
  }

  // つまみを動かすたびに曲線を計算し直す。連続で動かしたときは、手が止まってから 1 回だけ。
  function onParamChange(markText) {
    if (markText) store.marks.push({ beat: store.sim.beatCount, text: markText });
    ui.shell.syncTopbar();
    store.emit('params');
    // 曲線の計算し直しは engine が間を置いてまとめる（手が止まってから 1 回だけ）
    engine().requestCurve(450);
  }

  /* ============================================================
     2. 病態と介入
     ============================================================ */

  function buildPresets(host) {
    var d = ui.data;
    var s1 = el('section', 'ctl-section');
    s1.appendChild(el('h3', 'section-title', '病態（基準に戻してから、その病態にします）'));
    var g1 = el('div', 'pills');
    d.PATHO.forEach(function (p) {
      var b = el('button', 'btn', p.name);
      b.type = 'button';
      b.onclick = function () {
        engine().applyPreset(p.set, p.name);
        syncKnobs(); ui.shell.syncTopbar(); onParamChange(null);
        toast(p.name + ' にしました。数拍かけて変わります。');
      };
      g1.appendChild(b);
    });
    s1.appendChild(g1);
    host.appendChild(s1);

    var s2 = el('section', 'ctl-section');
    s2.appendChild(el('h3', 'section-title', '介入（いまの状態に重ねます。もう一度押すと外れます）'));
    var g2 = el('div', 'pills');
    g2.id = 'drugs';
    d.DRUGS.forEach(function (dr) {
      var b = el('button', 'btn', dr.name);
      b.type = 'button';
      b.dataset.name = dr.name;
      b.setAttribute('aria-pressed', 'false');
      b.onclick = function () {
        var on = !!engine().mods()[dr.name];
        engine().setMod(dr.name, on ? null : { mul: dr.mul, add: dr.add });
        syncKnobs(); onParamChange((on ? '中止：' : '開始：') + dr.name);
      };
      g2.appendChild(b);
    });
    s2.appendChild(g2);
    host.appendChild(s2);

    var s3 = el('section', 'ctl-section');
    s3.appendChild(el('h3', 'section-title', '血液量'));
    var g3 = el('div', 'pills');
    d.VOLUMES.forEach(function (v) {
      var b = el('button', 'btn', v.label);
      b.type = 'button';
      b.onclick = function () {
        engine().set('tbv', clamp(engine().params().tbv + v.d, 3500, 7000));
        syncKnobs(); onParamChange(v.label);
      };
      g3.appendChild(b);
    });
    s3.appendChild(g3);
    host.appendChild(s3);

    host.appendChild(el('p', 'note caution',
      '薬の効果は「どの要素をどちらへ動かすか」だけを表した目安です。用量との対応はありません。輸液は全量が血管内に残るものとして扱っています。'));
  }

  /* ============================================================
     3. 数値から始める（推定の計算は js/patient.js。無いあいだは直接計算できる分だけ）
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

  // 選択肢の項目を、外から（見本の数値で）選び直す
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
    // 'choice'（いまの土台）と 'select'（js/patient.js の定義）はどちらも切り替えのボタンにする
    if (it.type === 'choice' || it.type === 'select') {
      var row = el('div', 'field choice');
      row.appendChild(el('span', 'lab', it.lab));
      // 値が空の選択肢（「入力しない」）は、同じものをもう一度押すことで表せるので出さない
      var opts = (it.options || []).filter(function (o) { return o.value !== '' && o.value != null; });
      var seg = segmented(it.lab, opts, function (o, b) {
        var on = measureChoice[it.key] !== o.value;          // 同じものをもう一度押すと「入力しない」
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
        inputsUsed: ['収縮期血圧'], assumptions: ['係数 0.9 は文献の確認待ち（モデルの仮定）'], reliability: '中', sourceIds: [] });
    }
    return out;
  }

  /* 入力した測定値の点（右房圧・左房圧・流量が 3 つそろったときだけ）を循環平衡の図に渡す。
   * 左房圧は肺動脈楔入圧で代用する（CONTRACT_V2 4 章の store.eq.measured）。 */
  function setMeasuredPoint(v, derived) {
    var co = v.tdCo != null ? v.tdCo : v.coTd;
    if (co == null) {
      derived.forEach(function (d) { if ((d.key === 'co' || d.key === 'sv') && d.key === 'co' && co == null) co = d.value; });
    }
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
    var derived = deriveLocal(v), notes = [], notice = null;
    if (window.Patient && window.Patient.derive) {
      try {
        // js/patient.js は { items, warnings, notice } を返す（配列を返す形も受ける）
        var r = window.Patient.derive(v);
        if (r && r.items && r.items.length) { derived = r.items; notes = r.warnings || []; notice = r.notice || null; }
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
        if (typeof x === 'object') {
          // 使った入力は { label, value, unit } の形のことがある
          return (x.label || x.name || '') + (x.value != null ? ' ' + x.value + (x.unit ? ' ' + x.unit : '') : '');
        }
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
      pair('出典', (src && src.length) ? src : '未記入（内容の担当が入れます）');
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
    (res.warnings || []).forEach(function (w) { out.appendChild(el('p', 'note caution', w)); });
    var apply = el('button', 'btn primary', 'この状態で始める');
    apply.type = 'button';
    apply.onclick = function () {
      engine().applyParams(res.params, '入力した数値に合わせた状態');
      syncKnobs(); ui.shell.syncTopbar(); onParamChange(null);
      toast('入力した数値に合わせた状態にしました。');
    };
    out.appendChild(apply);
  }

  /* ============================================================
     4. 酸素
     ============================================================ */

  function oxygenKnobs() {
    return (window.HemoContent && window.HemoContent.oxygenKnobs) || [
      { key: 'hb', lab: 'ヘモグロビン', unit: 'g/dL', min: 4, max: 20, step: 0.5, d: 1,
        desc: '動脈血に運べる酸素の量を決めます。下げると、同じ流量でも運搬量が減ります。' },
      { key: 'sao2', lab: '動脈血酸素飽和度', unit: '%', min: 70, max: 100, step: 1, d: 0 },
      { key: 'vo2', lab: '酸素の需要', unit: 'mL/分', min: 100, max: 800, step: 10, d: 0,
        desc: '体が必要とする量です。運搬量に対して摂取率の上限まで取り出しても足りないと、供給依存になります。' }
    ];
  }

  function buildOxygen(host) {
    host.appendChild(el('p', 'note', window.HemoO2
      ? '酸素の運搬量と消費量の釣り合いを見ます。値はいまの「全身への流量（補助循環を含む）」から求めています。'
      : '酸素の運搬量と消費量の釣り合いを見ます。酸素の計算（js/oxygen.js）が入るまでは、Fick の式だけを使った仮の値です。'));
    var o = ui.engine.oxygenInput();
    oxygenKnobs().forEach(function (c) {
      var row = el('div', 'knob');
      var id = 'oxy-' + c.key;
      var lab = el('label', null, c.lab);
      lab.htmlFor = id;
      row.appendChild(lab);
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
      rail.appendChild(r);
      track.appendChild(rail);
      row.appendChild(track);
      if (c.desc) row.appendChild(el('div', 'desc', c.desc));
      host.appendChild(row);
    });
    var box = el('div');
    box.id = 'oxyNumbers';
    host.appendChild(box);
    renderOxyNumbers();
  }

  function renderOxyNumbers() {
    var box = $('oxyNumbers');
    if (!box || !store.o2 || box.offsetParent === null) return;
    var o = store.o2;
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
     5. 症例でたどる（内容は js/content/cases.js から）
     ============================================================ */

  function buildCases(host) {
    host.appendChild(el('h3', 'section-title', '症例でたどる'));
    host.appendChild(el('p', 'note', '症例の筋書きに沿って、1 歩ずつ状態を変えながら図の変化を見ます。文言と筋書きは内容の担当が入れます。'));
    ui.data.cases().forEach(function (c) {
      var det = el('details', 'knob-group');
      det.open = true;
      det.appendChild(el('summary', null, c.name));
      var inner = el('div', 'inner');
      (c.steps || []).forEach(function (s, i) {
        var row = el('div', 'step');
        row.appendChild(el('span', 'lab', (i + 1) + '. ' + (s.text || s)));
        var b = el('button', 'btn small', 'この手順にする');
        b.type = 'button';
        b.disabled = !s.apply;
        b.onclick = function () { if (s.apply) { s.apply(ui.api); syncKnobs(); onParamChange(s.text || ''); } };
        row.appendChild(b);
        inner.appendChild(row);
      });
      det.appendChild(inner);
      host.appendChild(det);
    });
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
      bodyHost.appendChild(panel);     // 先に入れてから中身を作る（id で引けるように）
      t.build(panel);
    });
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
    syncKnobs: syncKnobs, onParamChange: onParamChange, renderOxyNumbers: renderOxyNumbers
  };
})();
