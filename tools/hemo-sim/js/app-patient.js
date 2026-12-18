/* 循環シミュレーター 第 2 版：操作の欄「数値から始める」
 *
 * 入力の欄は Patient.fields（js/patient.js）から作る。見本は Patient.samples。
 *   入力のたびに Patient.derive（入力から直接求めた量と、その求め方の注釈）を下に出す。
 *   「この数値に合わせる」は別スレッド（js/patient-worker.js）で計算する。別スレッドが使えないとき
 *   （file:// で開いたとき、Worker が作れない・応答しないとき）は、Patient.fitJob を画面側で少しずつ進める。
 *   どちらの経路でも、1 回の停止は数十ミリ秒以内で、計算中も画面は止まらない。
 *   「この状態で始める」で HemoApp.applyParams と酸素の入力に当て、3 次元の循環平衡に入力の点を出す。
 *
 * 入力した数値は保存しない（localStorage にも、ページの持ち越し（hot snapshot）にも入れない）。
 * 氏名などの欄は作らない。
 */
(function () {
  'use strict';
  var ui = window.HemoApp._ui, store = ui.store, u = ui.util;
  var $ = u.$, el = u.el, clear = u.clear;
  function P() { return window.Patient || window.HemoPatient || null; }
  function engine() { return ui.engine; }
  function toast(t) { ui.shell.toast(t); }
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  var NOTICE_FALLBACK = '教育用の推定です。多くの仮定があり、個々の患者では大きく外れることがあります。治療の判断には使わないでください。';
  var WORKER_SILENT_MS = 12000;   // 別スレッドからこれ以上なにも届かなければ、画面側の計算に切り替える
  var SLICE_MS = 14;              // 画面側で進めるとき、1 回にまとめて進める時間の目安（1 歩は 50 ミリ秒以下）
  // 「この状態で始める」のあとに勧める図の並び（入力の点が出る 3 次元の循環平衡を先頭に）
  var LAYOUT = ['eq3d', 'lv-loop', 'waves', 'oxygen'];

  var S = {
    host: null,
    fields: {},          // key → { it, input, row, msg }
    groups: [],          // { g, det, count }
    deriveTimer: null,
    run: null,           // いまの計算 { id, mode, inputs, t0, job, signal }
    seq: 0,
    worker: undefined,   // undefined：まだ試していない、null：使えない
    forceJob: false,     // 自動テスト用：別スレッドを使わない
    result: null,
    resultInputsKey: '',
    appliedState: null,            // 「この状態で始める」で当てたときの「いまの状態」（U5 の判定に使う）
    sample: null,
    lastMode: null
  };

  /* ============================================================
     1. 入力
     ============================================================ */

  // 全角の数字・記号を半角に（「１２０」「－３」「．」なども読む）
  function normalizeNum(s) {
    return String(s).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[．。]/g, '.').replace(/[－ー−–—]/g, '-').replace(/[，,]/g, '').replace(/\s+/g, '');
  }

  // 1 つの欄の読み取り：{ value, state: 'empty'|'ok'|'nan'|'range' }
  function readField(f) {
    var it = f.it;
    if (it.type === 'select') {
      var v = f.input.value;
      return v === '' ? { state: 'empty' } : { state: 'ok', value: v };
    }
    var s = normalizeNum(f.input.value);
    if (s === '') return { state: 'empty' };
    if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(s)) return { state: 'nan' };
    var x = parseFloat(s);
    if (!isFinite(x)) return { state: 'nan' };
    if ((fin(it.min) && x < it.min) || (fin(it.max) && x > it.max)) return { state: 'range', value: x };
    return { state: 'ok', value: x };
  }

  function rangeText(it) {
    if (!fin(it.min) || !fin(it.max)) return '';
    return it.min + '〜' + it.max;
  }

  // 使える入力だけを集める（範囲外・数でない値は渡さない。欄の横に理由を出す）
  function inputs() {
    var v = {}, k;
    for (k in S.fields) {
      var r = readField(S.fields[k]);
      if (r.state === 'ok') v[k] = r.value;
    }
    return v;
  }
  function inputsKey(v) { return JSON.stringify(v || inputs()); }

  function syncField(f) {
    var r = readField(f), it = f.it;
    f.row.classList.toggle('filled', r.state !== 'empty');
    f.row.classList.toggle('bad', r.state === 'nan' || r.state === 'range');
    f.input.setAttribute('aria-invalid', String(r.state === 'nan' || r.state === 'range'));
    if (f.msg) {
      f.msg.textContent = r.state === 'nan' ? '数として読めません。この値は使いません。'
        : r.state === 'range' ? '範囲（' + rangeText(it) + ' ' + (it.unit || '') + '）の外です。この値は使いません。' : '';
      f.msg.hidden = !f.msg.textContent;
    }
  }

  function syncCounts() {
    var total = 0;
    S.groups.forEach(function (g) {
      var n = 0;
      g.g.items.forEach(function (it) { if (readField(S.fields[it.key]).state === 'ok') n++; });
      total += n;
      g.count.textContent = n ? n + ' / ' + g.g.items.length : '';
      g.count.hidden = !n;
    });
    var c = $('ptCount');
    if (c) c.textContent = total ? '入力 ' + total + ' 項目' : 'まだ何も入っていません';
    var fit = $('btnFit');
    if (fit && !S.run) fit.disabled = !total;
  }

  function onInput(f) {
    syncField(f);
    syncCounts();
    if (S.sample && S.sampleKey !== inputsKey()) { S.sample = null; syncSampleUi(); }
    scheduleDerive();
    markStale();
  }

  function buildField(it) {
    var id = 'pt-' + it.key, f = { it: it };
    var row = el('div', 'pt-field');
    var lab = el('label', 'pt-lab', it.lab);
    lab.htmlFor = id;
    row.appendChild(lab);
    var input;
    if (it.type === 'select') {
      input = el('select', 'select pt-input');
      (it.options || []).forEach(function (o) {
        var op = el('option', null, o.label);
        op.value = o.value;
        input.appendChild(op);
      });
      input.onchange = function () { onInput(f); };
      row.classList.add('is-select');
    } else {
      input = el('input', 'pt-input num');
      input.type = 'text';
      input.inputMode = 'decimal';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = rangeText(it);
      input.oninput = function () { onInput(f); };
      var unit = el('span', 'pt-unit', it.unit || '');
      unit.id = id + '-unit';
      input.setAttribute('aria-describedby', id + '-unit ' + id + '-hint');
    }
    input.id = id;
    input.name = it.key;
    var box = el('div', 'pt-box');
    box.appendChild(input);
    if (unit) box.appendChild(unit);
    row.appendChild(box);
    var hint = el('div', 'pt-hint', it.hint || '');
    hint.id = id + '-hint';
    if (it.type === 'select') input.setAttribute('aria-describedby', hint.id);
    row.appendChild(hint);
    var msg = el('div', 'pt-msg');
    msg.hidden = true;
    msg.setAttribute('role', 'status');
    row.appendChild(msg);
    f.input = input; f.row = row; f.msg = msg;
    S.fields[it.key] = f;
    return row;
  }

  function clearInputs(quiet) {
    var k;
    for (k in S.fields) { S.fields[k].input.value = ''; syncField(S.fields[k]); }
    S.sample = null;
    syncSampleUi();
    syncCounts();
    renderDerived();
    clearResult();
    if (!quiet) toast('入力を消しました。');
  }

  function loadSample(s) {
    var k;
    for (k in S.fields) S.fields[k].input.value = '';
    for (k in (s.inputs || {})) {
      var f = S.fields[k];
      if (f) f.input.value = String(s.inputs[k]);
    }
    for (k in S.fields) syncField(S.fields[k]);
    S.sample = s;
    S.sampleKey = inputsKey();
    // 入った値のあるまとまりを開く
    S.groups.forEach(function (g) {
      g.det.open = g.g.items.some(function (it) { return s.inputs && s.inputs[it.key] != null && s.inputs[it.key] !== ''; });
    });
    syncSampleUi();
    syncCounts();
    renderDerived();
    clearResult();
    toast('見本「' + s.name + '」を入れました。');
  }

  function syncSampleUi() {
    var box = $('ptSampleNote');
    Array.prototype.forEach.call(document.querySelectorAll('[data-pt-sample]'), function (b) {
      b.setAttribute('aria-pressed', String(!!S.sample && b.dataset.ptSample === S.sample.id));
    });
    if (!box) return;
    clear(box);
    box.hidden = !S.sample;
    if (S.sample) {
      box.appendChild(el('strong', null, S.sample.name));
      box.appendChild(document.createTextNode('：' + (S.sample.note || '') + '（架空の数値）'));
    }
  }

  /* ============================================================
     2. 注釈（derive の items と fit の notes で共通の形）
     ============================================================ */

  function fmt(x, unit) {
    if (x == null || x === '') return '';
    if (typeof x !== 'number') return String(x);
    if (!isFinite(x)) return '—';
    var a = Math.abs(x), s;
    if (a >= 100 || Number.isInteger(x)) s = String(Math.round(x * 10) / 10);
    else if (a >= 10) s = x.toFixed(1);
    else if (a >= 1) s = String(Math.round(x * 100) / 100);
    else s = String(Math.round(x * 1000) / 1000);
    return s.replace('-', '−');
  }
  function withUnit(v, unit) {
    var s = fmt(v);
    if (s === '') return '';
    return unit ? s + ' ' + unit : s;
  }

  function relBadge(r) {
    var b = el('span', 'rel rel-' + ({ '高': 'hi', '中': 'mid', '低': 'lo' }[r] || 'na'), r ? '確かさ ' + r : '確かさ 不明');
    return b;
  }
  var KIND_TITLE = {
    '侵襲': '侵襲的な測定の値（同じ量では優先）', '非侵襲': '非侵襲の測定の値', '人工呼吸器': '人工呼吸器の設定と測定値',
    '仮定': '入力が無いので、正常に近い値を仮定した目標（モデルの仮定）'
  };
  function kindBadge(from) {
    if (!from) return null;
    var cls = from === '侵襲' ? 'inv' : from === '非侵襲' || from === '人工呼吸器' ? 'noninv' : from === '仮定' ? 'assume' : 'est';
    var b = el('span', 'kind kind-' + cls, from);
    b.title = KIND_TITLE[from] || 'ほかの値からの推定';
    return b;
  }
  // つまみの欄の定義（HemoContent.knobs）から、表示の単位と換算（k）を読む
  function knobDef(key) {
    var C = window.HemoContent, hit = null;
    ((C && C.knobs) || []).forEach(function (g) { (g.items || []).forEach(function (it) { if (it.key === key) hit = it; }); });
    return hit;
  }

  function refItem(id) {
    var r = ui.data.reference(id), li = el('li', 'pt-ref');
    if (!r) { li.textContent = id; return li; }
    var who = (r.authors || '').split(/[,、]/)[0] + (r.year ? '（' + r.year + '）' : '');
    if (r.url) {
      var a = el('a', null, who + ' ' + (r.title || ''));
      a.href = r.url; a.target = '_blank'; a.rel = 'noopener';
      li.appendChild(a);
    } else li.appendChild(el('span', null, who + ' ' + (r.title || '')));
    if (r.level) li.appendChild(el('span', 'ref-level lv-' + r.level, r.level));
    if (r.supports) li.appendChild(el('div', 'pt-ref-sup', r.supports));
    return li;
  }

  function annoBody(n) {
    var body = el('div', 'anno-body');
    if (n.warn) body.appendChild(el('p', 'note caution', typeof n.warn === 'string' ? n.warn : (n.warn.text || '')));
    if (n.method) body.appendChild(el('p', 'anno-method', n.method));
    if (n.formula) {
      var fo = el('div', 'anno-formula');
      fo.appendChild(el('span', 'anno-k', '式'));
      fo.appendChild(el('span', null, n.formula));
      body.appendChild(fo);
    }
    var dl = el('dl', 'anno-dl');
    function pair(k, node) {
      if (!node) return;
      dl.appendChild(el('dt', null, k));
      var dd = el('dd');
      if (typeof node === 'string') dd.textContent = node; else dd.appendChild(node);
      dl.appendChild(dd);
    }
    if (n.inputsUsed && n.inputsUsed.length) {
      var ul = el('ul', 'anno-list');
      n.inputsUsed.forEach(function (x) {
        if (typeof x === 'string') { ul.appendChild(el('li', null, x)); return; }
        var li = el('li');
        li.appendChild(el('span', null, x.label || ''));
        if (x.value != null) li.appendChild(el('span', 'num anno-v', withUnit(x.value, x.unit)));
        ul.appendChild(li);
      });
      pair('使った入力', ul);
    }
    if (n.assumptions && n.assumptions.length) {
      var ua = el('ul', 'anno-list');
      n.assumptions.forEach(function (a) { ua.appendChild(el('li', null, a)); });
      pair('仮定', ua);
    }
    var rel = el('div', 'anno-rel');
    rel.appendChild(relBadge(n.reliability));
    if (n.reliabilityWhy) rel.appendChild(el('span', null, n.reliabilityWhy));
    pair('確かさ', rel);
    if (n.range && fin(n.range[0]) && fin(n.range[1])) {
      pair('ありうる幅', withUnit(n.range[0]).replace(/ .*/, '') + ' 〜 ' + withUnit(n.range[1], n.unit));
    }
    var kd = n.knobKey ? knobDef(n.knobKey) : null;
    if (kd && fin(n.value)) {
      var kk = kd.k || 1;
      pair('つまみの欄の表示', fmt(n.value * kk) + (kd.unit ? ' ' + kd.unit : '') + '（「' + kd.lab + '」の欄。内部の値 ' + fmt(n.value) + ' × ' + kk + '。欄の範囲は ' + fmt(kd.min) + '〜' + fmt(kd.max) + (kd.unit ? ' ' + kd.unit : '') + '）');
    }
    if (n.alternatives && n.alternatives.length) {
      var ul2 = el('ul', 'anno-list alt');
      n.alternatives.forEach(function (a) {
        var li = el('li');
        var head = el('div', 'alt-head');
        head.appendChild(el('span', null, a.label || ''));
        if (a.value != null) head.appendChild(el('span', 'num anno-v', withUnit(a.value, a.unit)));
        li.appendChild(head);
        if (a.method) li.appendChild(el('div', 'alt-method', a.method));
        if (a.sources && a.sources.length) {
          var s = el('div', 'alt-src');
          s.appendChild(el('span', null, '出典：'));
          a.sources.forEach(function (id, i) {
            var r = ui.data.reference(id);
            if (i) s.appendChild(document.createTextNode('、'));
            if (r && r.url) {
              var link = el('a', null, (r.authors || id).split(/[,、]/)[0] + (r.year ? ' ' + r.year : ''));
              link.href = r.url; link.target = '_blank'; link.rel = 'noopener';
              s.appendChild(link);
            } else s.appendChild(document.createTextNode(id));
          });
          li.appendChild(s);
        }
        ul2.appendChild(li);
      });
      pair('ほかの求め方（選ばなかったもの）', ul2);
    }
    var src = n.sources || n.sourceIds;
    if (src && src.length) {
      var ur = el('ul', 'anno-list refs');
      src.forEach(function (id) { ur.appendChild(refItem(id)); });
      pair('出典', ur);
    } else pair('出典', 'モデルの仮定（文献の式ではありません）');
    body.appendChild(dl);
    return body;
  }

  // 注釈の 1 行。開く前から、確かさが低いもの・警告があるものに印が付く。
  function annoRow(n) {
    var det = el('details', 'anno');
    var low = n.reliability === '低', warn = !!n.warn;
    if (low) det.classList.add('is-low');
    if (warn) det.classList.add('is-warn');
    det.dataset.key = n.key || '';
    var sum = el('summary');
    var top = el('span', 'anno-top');
    top.appendChild(el('span', 'anno-lab', n.label || n.name || n.key));
    if (n.value != null && n.value !== '') {
      // 弁のつまみは、つまみの欄と同じ表示の単位（%）で見出しに出す（内部の値と範囲は開いた中の「つまみの欄の表示」に）
      var kd0 = n.knobKey ? knobDef(n.knobKey) : null;
      top.appendChild(el('span', 'anno-val num', kd0 && fin(n.value) ? fmt(n.value * (kd0.k || 1)) + (kd0.unit ? ' ' + kd0.unit : '') : withUnit(n.value, n.unit)));
    }
    sum.appendChild(top);
    var tags = el('span', 'anno-tags');
    tags.appendChild(relBadge(n.reliability));
    var kb = kindBadge(n.from);
    if (kb) tags.appendChild(kb);
    if (n.alternatives && n.alternatives.length) tags.appendChild(el('span', 'kind kind-alt', 'ほかの求め方 ' + n.alternatives.length));
    if (warn) tags.appendChild(el('span', 'kind kind-warn', '警告'));
    sum.appendChild(tags);
    det.appendChild(sum);
    var built = false;
    det.addEventListener('toggle', function () {
      if (det.open && !built) { built = true; det.appendChild(annoBody(n)); }
    });
    return det;
  }

  function warnList(list, skipNotice) {
    var box = el('div', 'pt-warns');
    (list || []).forEach(function (w) {
      var text = typeof w === 'string' ? w : (w.text || '');
      if (!text) return;
      if (skipNotice && /治療の判断には使わない/.test(text) && text.length < 90) return;
      var lv = (w && w.level) || '注意';
      var p = el('p', 'note ' + (lv === '警告' ? 'danger' : 'caution'));
      p.appendChild(el('strong', 'warn-lv', lv));
      p.appendChild(document.createTextNode(text));
      box.appendChild(p);
    });
    return box.firstChild ? box : null;
  }

  /* ============================================================
     3. 入力から直接求めた量（入力のたびに）
     ============================================================ */

  function scheduleDerive() {
    if (S.deriveTimer) clearTimeout(S.deriveTimer);
    S.deriveTimer = setTimeout(function () { S.deriveTimer = null; renderDerived(); }, 220);
  }

  function renderDerived() {
    var box = $('ptDerived');
    if (!box) return;
    var v = inputs(), keys = Object.keys(v);
    clear(box);
    if (!keys.length) {
      box.appendChild(el('p', 'pt-empty', '数値を入れると、ここに「入力から直接求めた量」（体表面積、平均動脈圧、1 回拍出量、左房圧の推定など）と、その求め方が出ます。'));
      return;
    }
    var r;
    try { r = P().derive(v); } catch (e) {
      box.appendChild(el('p', 'note danger', '入力から求める計算で問題が起きました：' + (e && e.message || e)));
      return;
    }
    var head = el('div', 'pt-sec-head');
    head.appendChild(el('h3', 'section-title', '入力から直接求めた量'));
    head.appendChild(el('span', 'pt-sec-hint', '行を開くと、求め方・式・仮定・確かさ・出典'));
    box.appendChild(head);
    var w = warnList(r && r.warnings);
    if (w) box.appendChild(w);
    var list = el('div', 'anno-listbox');
    ((r && r.items) || []).forEach(function (n) { list.appendChild(annoRow(n)); });
    box.appendChild(list);
    if (!r || !r.items || !r.items.length) box.appendChild(el('p', 'pt-empty', 'この入力からは、まだ直接求められる量がありません。'));
  }

  /* ============================================================
     4. 合わせ込み（別スレッド → 画面側で小分け）
     ============================================================ */

  function canUseWorker() {
    if (S.forceJob || S.worker === null) return false;
    if (!window.Worker) return false;
    if (location.protocol === 'file:') return false;   // file:// では Worker を作れない
    return true;
  }
  function getWorker() {
    if (S.worker) return S.worker;
    try { S.worker = new Worker('js/patient-worker.js'); } catch (e) { S.worker = null; return null; }
    S.worker.onmessage = onWorkerMessage;
    S.worker.onerror = function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      dropWorker('別スレッドで問題が起きました');
    };
    return S.worker;
  }
  function dropWorker(why) {
    var w = S.worker;
    S.worker = null;                         // この画面では以後使わない
    if (w) { try { w.terminate(); } catch (e) { /* 無視 */ } }
    var run = S.run;
    if (run && run.mode === 'worker') {
      // 同じ入力を、画面側で計算し直す
      run.mode = 'job';
      setProgress(0, (why || '別スレッドが使えません') + '。画面側で計算します');
      startJob(run);
    }
  }

  function onWorkerMessage(ev) {
    var m = ev.data || {}, run = S.run;
    if (!run || run.mode !== 'worker' || m.id !== run.id) return;     // 置き換えた依頼・やめた依頼の返事
    run.lastMsg = now();
    if (m.type === 'progress') { setProgress(m.ratio, m.text); return; }
    if (m.type === 'fit') {
      if (m.replaced) return;
      if (m.ok) finish(run, m.result);
      else if (run.cancelled) finishCancelled(run);
      else finishError(run, m.error || '合わせ込みに失敗しました');
    }
  }

  function startFit() {
    var v = inputs();
    if (!Object.keys(v).length) { toast('数値がまだ入っていません。'); return; }
    if (S.run) cancelFit(true);
    var run = { id: ++S.seq, inputs: v, key: inputsKey(v), t0: now(), mode: canUseWorker() ? 'worker' : 'job', cancelled: false };
    S.run = run;
    showRunning(true);
    setProgress(0, '準備しています');
    if (run.mode === 'worker') {
      var w = getWorker();
      if (!w) { run.mode = 'job'; startJob(run); return; }
      run.lastMsg = now();
      try { w.postMessage({ type: 'fit', id: run.id, inputs: v }); } catch (e) { dropWorker('別スレッドに渡せませんでした'); return; }
      // 応答が途切れたら画面側に切り替える
      run.watch = setInterval(function () {
        if (S.run !== run || run.mode !== 'worker') { clearInterval(run.watch); return; }
        if (now() - run.lastMsg > WORKER_SILENT_MS) { clearInterval(run.watch); dropWorker('別スレッドが応答しません'); }
      }, 1000);
    } else startJob(run);
  }

  function startJob(run) {
    var p = P();
    run.signal = { aborted: false };
    try {
      run.job = p.fitJob(run.inputs, { signal: run.signal, onProgress: function (r, t) { if (S.run === run) setProgress(r, t); } });
    } catch (e) { finishError(run, e && e.message || String(e)); return; }
    var guard = 0;
    function tick() {
      if (S.run !== run || run.cancelled) return;
      var t0 = now();
      try {
        do { run.job.step(); } while (!run.job.done && now() - t0 < SLICE_MS && guard++ < 1e6);
      } catch (e) { finishError(run, e && e.message || String(e)); return; }
      if (!run.job.done) { run.timer = setTimeout(tick, 0); return; }
      var r = run.job.result;
      if (!r || r.error) { if (run.cancelled) finishCancelled(run); else finishError(run, (r && r.error) || '結果がありません'); return; }
      finish(run, r);
    }
    run.timer = setTimeout(tick, 0);
  }

  function cancelFit(quiet) {
    var run = S.run;
    if (!run) return;
    run.cancelled = true;
    if (run.timer) clearTimeout(run.timer);
    if (run.watch) clearInterval(run.watch);
    if (run.signal) run.signal.aborted = true;
    if (run.mode === 'worker' && S.worker) { try { S.worker.postMessage({ type: 'cancel', id: run.id }); } catch (e) { /* 無視 */ } }
    S.run = null;
    showRunning(false);
    if (!quiet) { setProgress(0, ''); toast('合わせ込みをやめました。'); }
  }

  function finishCancelled(run) { if (S.run === run) { S.run = null; showRunning(false); } }

  function finishError(run, msg) {
    if (S.run !== run) return;
    if (run.watch) clearInterval(run.watch);
    S.run = null;
    showRunning(false);
    var out = $('ptResult');
    clear(out);
    out.appendChild(el('p', 'note danger', '合わせ込みに失敗しました：' + msg));
  }

  function finish(run, res) {
    if (S.run !== run) return;
    if (run.watch) clearInterval(run.watch);
    S.run = null;
    S.lastMode = run.mode;
    showRunning(false);
    S.result = res;
    S.appliedState = null;          // まだ当てていない（U5 の 1 行を出す）
    S.resultKey = run.key;
    S.resultWall = now() - run.t0;
    renderResult();
    syncNotCurrent();
    reveal($('ptResult'));
    var vd = verdictOf(res);
    toast(vd.kind === 'ok' ? '合わせ込みが終わりました。' : '合わせ込みが終わりました（' + vd.text + '）。');
  }

  /* 結果が見える所まで、操作の欄だけを送る（scrollIntoView は画面全体の入れ物まで動かしてしまうので使わない）。
   * スマートフォンの幅では操作の欄はページと一緒に流れるので、上に固定された図の下に来るようにページを送る。 */
  function reveal(node) {
    if (!node) return;
    var behavior = reduceMotion() ? 'auto' : 'smooth';
    var sc = node.closest ? node.closest('.control-body') : null;
    if (sc && sc.scrollHeight > sc.clientHeight + 1 && getComputedStyle(sc).overflowY !== 'visible') {
      var top = node.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 8;
      try { sc.scrollTo({ top: Math.max(0, top), behavior: behavior }); } catch (e) { sc.scrollTop = Math.max(0, top); }
      return;
    }
    var stage = document.querySelector('.stage'), off = 8;
    if (stage && getComputedStyle(stage).position === 'sticky') off += stage.getBoundingClientRect().height;
    var y = node.getBoundingClientRect().top + (window.pageYOffset || 0) - off;
    try { window.scrollTo({ top: Math.max(0, y), behavior: behavior }); } catch (e) { window.scrollTo(0, Math.max(0, y)); }
  }

  function reduceMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }

  function showRunning(on) {
    var b = $('btnFit'), c = $('btnFitCancel'), pg = $('ptProgress');
    if (b) { b.disabled = on || !Object.keys(inputs()).length; b.setAttribute('aria-busy', String(on)); }
    if (c) c.hidden = !on;
    if (pg) pg.hidden = !on;
    var live = $('busy');                    // 上の帯の読み上げ用の欄（store.busy は engine が持つので触らない）
    if (live) live.textContent = on ? '入力した数値に合わせています' : '';
  }

  function setProgress(ratio, text) {
    var bar = $('ptBar'), t = $('ptProgText'), pg = $('ptProgress');
    var r = fin(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
    if (bar) bar.style.width = (r * 100).toFixed(1) + '%';
    if (pg) pg.setAttribute('aria-valuenow', String(Math.round(r * 100)));
    if (t) t.textContent = (text || '計算しています') + '（' + Math.round(r * 100) + '%）';
  }

  /* ============================================================
     5. 結果
     ============================================================ */

  function markStale() {
    var box = $('ptResult');
    if (!box || !S.result) return;
    var stale = S.resultKey !== inputsKey();
    box.classList.toggle('stale', stale);
    var n = $('ptStale');
    if (n) n.hidden = !stale;
    syncNotCurrent();
  }

  /* いまの画面が「この結果を当てた状態」かどうか（U5）。
   * 「この状態で始める」で当てたときの「いまの状態」を控えておき、いまの状態と比べる。
   * 病態を当てた・基準に戻した・つまみを動かしたあとは合わなくなるので、結果の見出しの下に 1 行出す。 */
  function plainState() {
    try { return JSON.stringify(engine().state()); } catch (e) { return null; }
  }
  function isCurrent() {
    return !!(S.appliedState && plainState() === S.appliedState);
  }
  function syncNotCurrent() {
    var n = $('ptNotCurrent');
    if (!n) return;
    n.hidden = !S.result || isCurrent();
  }

  function clearResult() {
    S.result = null;
    var box = $('ptResult');
    if (box) { clear(box); box.classList.remove('stale'); }
  }

  /* 行の判定：'ok'・'ng'・'split'（動脈ラインの収縮期・拡張期への振り分けの違い）・'ref'（比較のみ。合否を付けない）。
   * 計算の側が status を付ける。古い結果（status が無い）は ok と fitted から決める */
  function rowStatus(t) {
    if (t.status) return t.status;
    return t.fitted === false ? 'ref' : t.ok ? 'ok' : 'ng';
  }
  // 判定の行。計算の側の verdict を使う（無ければ converged から）
  function verdictOf(res) {
    if (res.verdict) return res.verdict;
    var fitted = (res.targets || []).filter(function (t) { return t.fitted !== false && !t.assumed; });
    var asm = (res.targets || []).filter(function (t) { return t.fitted !== false && t.assumed; });
    return { kind: res.converged ? 'ok' : 'ng', text: res.converged ? '許容幅に入りました' : '許容幅に入らない項目があります',
      nOk: fitted.filter(function (t) { return t.ok; }).length, n: fitted.length, nSplit: 0,
      nAsmOk: asm.filter(function (t) { return t.ok; }).length, nAsm: asm.length };
  }
  var MARK_TEXT = { ref: '参考', split: '振り分けの違い' };
  var MARK_TITLE = {
    ok: '許容幅の中', ng: '許容幅の外',
    ref: '比較のみ（合わせ込みには使っていないので、合否を付けない）',
    split: '振り分けの違い：平均と脈圧は合っていて、収縮期・拡張期への振り分けがモデルの波形の形で決まるため合わない（モデルの限界）'
  };
  function okMark(t) {
    var stt = rowStatus(t);
    if (MARK_TEXT[stt]) {
      var tx = el('span', 'okmark-text ' + stt, MARK_TEXT[stt]);
      tx.title = MARK_TITLE[stt];
      return tx;
    }
    var s = el('span', 'okmark ' + (stt === 'ok' ? 'ok' : 'ng'));
    var svg = u.svg('svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    var p = u.svg('path');
    p.setAttribute('d', stt === 'ok' ? 'M3.5 8.5l3 3 6-7' : 'M4.5 4.5l7 7M11.5 4.5l-7 7');
    svg.appendChild(p);
    s.appendChild(svg);
    s.appendChild(el('span', 'sr-only', MARK_TITLE[stt]));
    s.title = MARK_TITLE[stt];
    return s;
  }

  // 範囲つきの目標の「入力」の列：値（下限〜上限）
  function targetText(t) {
    if (!fin(t.target)) return '—';
    if (t.range && fin(t.rangeLo) && fin(t.rangeHi)) return fmt(t.target) + '（' + fmt(t.rangeLo) + '〜' + fmt(t.rangeHi) + '）';
    return fmt(t.target);
  }
  function tolText(t) {
    // 比較のみの行は合否を付けないので許容も出さない。範囲つきの行は範囲そのものが許容（第 5 回の修正 M6）
    if (rowStatus(t) === 'ref' || !fin(t.tolerance)) return '—';
    if (t.range && fin(t.rangeLo) && fin(t.rangeHi)) return fmt(t.rangeLo) + '〜' + fmt(t.rangeHi);
    return '±' + fmt(t.tolerance);
  }
  function diffText(t) {
    // 範囲つきの目標は、範囲の外に出た分だけを差として出す（わずかでも外なら「範囲の外」）
    if (t.range && fin(t.outside)) return t.outside === 0 ? '範囲の中' : '範囲の外（' + (t.outside > 0 ? '+' : '') + fmt(t.outside) + '）';
    if (!fin(t.target)) return '—';
    var d = fin(t.diff) ? t.diff : (fin(t.reproduced) && fin(t.target) ? t.reproduced - t.target : NaN);
    if (!fin(d)) return '—';
    var s = fmt(d);
    return d > 0 ? '+' + s : s;
  }

  // 対照表。big：大きく表示（許容・入力の種類の列も出す）
  function targetTable(res, big) {
    var tbl = el('table', 'grid fit-table' + (big ? ' big' : ''));
    tbl.appendChild(el('caption', null, '入力した値と、合わせたモデルの値'));
    var thead = el('thead'), trh = el('tr');
    var cols = big ? ['項目', '入力の種類', '入力', 'モデル', '差', '許容', ''] : ['項目', '入力', 'モデル', '差', ''];
    cols.forEach(function (h, i) {
      var th = el('th', i === 0 || (big && i === 1) ? null : 'num', h);
      th.scope = 'col';
      if (h === '') th.appendChild(el('span', 'sr-only', '判定'));
      trh.appendChild(th);
    });
    thead.appendChild(trh); tbl.appendChild(thead);
    var fitted = (res.targets || []).filter(function (t) { return t.fitted !== false && !t.assumed; });
    var asm = (res.targets || []).filter(function (t) { return t.fitted !== false && t.assumed; });
    var cmp = (res.targets || []).filter(function (t) { return t.fitted === false; });
    function body(list, title) {
      var tb = el('tbody');
      if (title) {
        var gr = el('tr', 'group-row');
        var th = el('th', null, title);
        th.colSpan = cols.length;
        th.scope = 'rowgroup';
        gr.appendChild(th);
        tb.appendChild(gr);
      }
      list.forEach(function (t) {
        var stt = rowStatus(t);
        var tr = el('tr', (stt === 'ref' ? 'cmp' : stt) + (t.assumed ? ' assumed' : '') + (t.range ? ' ranged' : '') + (t.derivedRow ? ' derived' : ''));
        var name = el('th', 'name');
        name.scope = 'row';
        name.appendChild(el('span', null, t.label || t.key));
        if (t.unit) name.appendChild(el('span', 'u', t.unit));
        if (!big) { var kb = kindBadge(t.from); if (kb) name.appendChild(kb); }
        tr.appendChild(name);
        if (big) { var td0 = el('td'); var kb2 = kindBadge(t.from); if (kb2) td0.appendChild(kb2); tr.appendChild(td0); }
        tr.appendChild(el('td', 'num', targetText(t)));
        tr.appendChild(el('td', 'num strong', fin(t.reproduced) ? fmt(t.reproduced) : '—'));
        tr.appendChild(el('td', 'num diff', diffText(t)));
        if (big) tr.appendChild(el('td', 'num tol', tolText(t)));
        var tdm = el('td', 'mark' + (MARK_TEXT[stt] ? ' mark-text' : ''));
        tdm.appendChild(okMark(t));
        tr.appendChild(tdm);
        tb.appendChild(tr);
      });
      tbl.appendChild(tb);
    }
    body(fitted, null);
    if (asm.length) body(asm, '仮定として置いた目標（入力が無いので正常と仮定。重みは実測より低い）');
    if (cmp.length) body(cmp, '比較のみ（合わせ込みには使っていない）');
    return tbl;
  }
  // 表の下の注（範囲つきの行の読み方、動脈ラインの 3 つ、逆流率の目安）
  function tableNotes(res) {
    if (!res.tableNotes || !res.tableNotes.length) return null;
    var ul = el('ul', 'pt-table-notes');
    res.tableNotes.forEach(function (t) { ul.appendChild(el('li', null, t)); });
    return ul;
  }

  function statusLine(res) {
    var vd = verdictOf(res);
    // 色：合った・振り分けの違いだけ＝ok、仮定の範囲の外・範囲の端＝note、合わない項目＝ng
    var line = el('div', 'fit-status ' + (vd.kind === 'ok' || vd.kind === 'split' ? 'ok' : vd.kind === 'ng' ? 'ng' : 'note'));
    line.appendChild(el('strong', 'fit-verdict', vd.text));
    var meta = el('span', 'fit-meta');
    meta.appendChild(el('span', null, '合った項目 ' + vd.nOk + ' / ' + vd.n + (vd.nSplit ? '、振り分けの違い ' + vd.nSplit : '') + (vd.nAsm ? '（仮定の目標 ' + vd.nAsmOk + ' / ' + vd.nAsm + ' は別）' : '')));
    meta.appendChild(el('span', null, '所要時間 ' + ((S.resultWall || res.ms || 0) / 1000).toFixed(1) + ' 秒'));
    if (fin(res.iterations)) meta.appendChild(el('span', null, '反復 ' + res.iterations + ' 回'));
    meta.appendChild(el('span', null, S.lastMode === 'worker' ? '別スレッドで計算' : '画面側で計算'));
    line.appendChild(meta);
    return line;
  }

  function noticeText(res) { return (res && res.notice) || (P() && P().NOTICE) || NOTICE_FALLBACK; }

  function renderResult() {
    var out = $('ptResult'), res = S.result;
    if (!out) return;
    clear(out);
    out.classList.remove('stale');
    if (!res) return;
    var head = el('div', 'pt-sec-head');
    head.appendChild(el('h3', 'section-title', '合わせた結果'));
    out.appendChild(head);
    var stale = el('p', 'note caution');
    stale.id = 'ptStale';
    stale.textContent = '入力が変わりました。この結果は前の入力のものです。もう一度「この数値に合わせる」を押してください。';
    stale.hidden = true;
    out.appendChild(stale);
    var notCur = el('p', 'note caution');
    notCur.id = 'ptNotCurrent';
    notCur.textContent = 'いまの画面は、この結果の状態ではありません（「この状態で始める」で当てられます）。';
    notCur.hidden = true;
    out.appendChild(notCur);
    out.appendChild(statusLine(res));
    // 注意書きは、結果のそばに必ず出す
    var nt = el('p', 'note caution fit-notice');
    nt.appendChild(el('strong', 'warn-lv', '注意'));
    nt.appendChild(document.createTextNode(noticeText(res) + '入力した数値は保存しません。'));
    out.appendChild(nt);

    var tw = el('div', 'table-wrap');
    tw.appendChild(targetTable(res, false));
    out.appendChild(tw);
    var tnS = tableNotes(res);
    if (tnS) out.appendChild(tnS);

    var acts = el('div', 'pt-actions');
    var apply = el('button', 'btn primary', 'この状態で始める');
    apply.type = 'button';
    apply.id = 'btnFitApply';
    apply.onclick = applyResult;
    acts.appendChild(apply);
    var big = el('button', 'btn', '結果を大きく表示');
    big.type = 'button';
    big.id = 'btnFitBig';
    big.onclick = openBig;
    acts.appendChild(big);
    out.appendChild(acts);

    var w = warnList(res.warnings, true);
    if (w) out.appendChild(w);

    if (res.notes && res.notes.length) {
      var h2 = el('div', 'pt-sec-head');
      h2.appendChild(el('h3', 'section-title', '合わせたパラメータ'));
      h2.appendChild(el('span', 'pt-sec-hint', '行を開くと、求め方と確かさ'));
      out.appendChild(h2);
      var list = el('div', 'anno-listbox');
      res.notes.forEach(function (n) { list.appendChild(annoRow(n)); });
      out.appendChild(list);
    }
    if (res.assumed && res.assumed.length) {
      var h3 = el('div', 'pt-sec-head');
      h3.appendChild(el('h3', 'section-title', '入力が無く、基準値のままにした項目（仮定）'));
      out.appendChild(h3);
      var ul = el('ul', 'pt-assumed');
      res.assumed.forEach(function (a) {
        var li = el('li');
        li.appendChild(el('span', 'kind kind-assume', '仮定'));
        li.appendChild(el('span', null, (a.label ? a.label + '：' : '') + (a.text || '')));
        ul.appendChild(li);
      });
      out.appendChild(ul);
    }
    var ap = el('div', 'pt-applied');
    ap.id = 'ptApplied';
    ap.hidden = true;
    out.appendChild(ap);
  }

  function openBig() {
    var res = S.result;
    if (!res) return;
    ui.shell.openDialog({ title: '合わせた結果（入力した値とモデルの値）', cls: 'wide', build: function (body) {
      body.appendChild(statusLine(res));
      var nt = el('p', 'note caution fit-notice');
      nt.appendChild(el('strong', 'warn-lv', '注意'));
      nt.appendChild(document.createTextNode(noticeText(res)));
      body.appendChild(nt);
      var tw = el('div', 'table-wrap');
      tw.appendChild(targetTable(res, true));
      body.appendChild(tw);
      var tnB = tableNotes(res);
      if (tnB) body.appendChild(tnB);
      body.appendChild(el('p', 'pt-legend',
        '入力の種類：侵襲＝動脈ラインや肺動脈カテーテルなどの直接の測定（同じ量では優先）、非侵襲＝カフ・心エコーなど、人工呼吸器＝人工呼吸器の設定と測定値、推定＝ほかの値から式で求めた値、仮定＝入力が無いので正常に近い値を仮定した目標。'
        + '「比較のみ」の行は、確かさが低いなどの理由で合わせ込みの目標にしていないので、合否を付けず「参考」としています。'
        + '「振り分けの違い」は、動脈ラインの平均と脈圧が合っていて、収縮期・拡張期への振り分けだけがモデルの波形の形のために合わない行です。'));
      if (res.notes && res.notes.length) {
        var t = el('table', 'grid fit-table big');
        t.appendChild(el('caption', null, '合わせたパラメータ'));
        var tb = el('tbody');
        res.notes.forEach(function (n) {
          var tr = el('tr');
          var th = el('th', 'name', n.label || n.key);
          th.scope = 'row';
          tr.appendChild(th);
          tr.appendChild(el('td', 'num strong', withUnit(n.value, n.unit)));
          var td = el('td');
          td.appendChild(relBadge(n.reliability));
          tr.appendChild(td);
          tb.appendChild(tr);
        });
        t.appendChild(tb);
        var tw2 = el('div', 'table-wrap');
        tw2.appendChild(t);
        body.appendChild(tw2);
      }
    } });
  }

  /* ============================================================
     6. この状態で始める
     ============================================================ */

  function applyResult() {
    var res = S.result;
    if (!res || !res.params) return;
    var name = res.stateName || '入力した数値に合わせた状態';
    ui.api.play(true);
    engine().applyParams(res.params, name);
    if (res.o2) engine().applyOxygen(res.o2);
    var estK = (res.measured && res.measured.estimated) || [];
    // 図の点の札：入力の無い座標をモデルの値で補ったときは、そのことを札に書く（図の側がこの label を使う）
    var estLab = estK.map(function (k) { return { rap: '右房圧', lap: '左房圧', co: '心拍出量' }[k] || k; });
    store.eq.measured = res.measured && fin(res.measured.rap) && fin(res.measured.lap) && fin(res.measured.co)
      ? { rap: res.measured.rap, lap: res.measured.lap, co: res.measured.co, estimated: estK.slice(),
          label: estLab.length ? '入力の点（' + estLab.join('・') + 'はモデルの値）' : '入力の点' }
      : null;
    S.appliedState = plainState();
    syncNotCurrent();
    ui.controls.resetUiState();
    ui.controls.syncKnobs();
    ui.shell.syncTopbar();
    ui.controls.onParamChange(null);
    ui.controls.renderOxyNumbers();
    ui.shell.settle(function (info) {
      ui.draw(true);
      toast(ui.shell.settleText('入力した数値に合わせた状態にしました。', info));
    });
    renderApplied(res);
    reveal($('ptApplied'));
  }

  function renderApplied(res) {
    var box = $('ptApplied');
    if (!box) return;
    clear(box);
    box.hidden = false;
    box.appendChild(el('p', 'pt-applied-lead', '「' + (res.stateName || '入力した数値に合わせた状態') + '」で動いています。'));
    var m = store.eq.measured;
    if (m) {
      var est = (m.estimated || []).map(function (k) { return { rap: '右房圧', lap: '左房圧', co: '心拍出量' }[k] || k; });
      box.appendChild(el('p', null, '3 次元の循環平衡の図に、入力の点（右房圧 ' + fmt(m.rap) + '・左房圧 ' + fmt(m.lap)
        + ' mmHg、心拍出量 ' + fmt(m.co) + ' L/分）を出しています。'
        + (est.length ? est.join('・') + 'は入力が無いため、モデルの値で補いました。' : '')));
    } else {
      box.appendChild(el('p', null, '右房圧・左房圧・心拍出量がそろわないため、3 次元の循環平衡の図に入力の点は出せません。'));
    }
    var mapSet = res.params && (res.params.reflexSet || res.params.mapSet);
    box.appendChild(el('p', 'pt-applied-sub', '反射は切のままです。入れると、合わせた平均動脈圧'
      + (fin(mapSet) ? '（' + fmt(mapSet) + ' mmHg）' : '') + 'を目標に働きます。'));
    var b = el('button', 'btn', '入力の点が見える図の並びにする');
    b.type = 'button';
    b.id = 'btnFitLayout';
    b.onclick = function () { ui.controls.applyLayout(LAYOUT); };
    box.appendChild(b);
  }

  /* ============================================================
     7. タブの組み立て
     ============================================================ */

  function build(host) {
    S.host = host;
    S.fields = {};
    S.groups = [];
    var p = P();
    if (!p || !p.fields) {
      host.appendChild(el('p', 'note caution', '「数値から始める」の計算（js/patient.js）が読み込めませんでした。'));
      return;
    }
    // はじめに：全部を埋めなくてよいこと、侵襲的な値が優先されること
    var lead = el('div', 'pt-lead');
    lead.appendChild(el('p', 'pt-lead-main', 'ふだんのバイタルや心エコーの数値から、その状態に近いモデルを作ります。'));
    var ul = el('ul', 'pt-lead-list');
    [
      '全部を埋めなくて構いません。入れた項目だけを使います。血圧と心拍数だけでも動きます。',
      '非侵襲の値（カフの血圧・心エコー）だけで動きます。同じ量に侵襲的な測定（動脈ライン・肺動脈カテーテル）があれば、そちらを優先します。',
      'どう推定したかは、下の各行を開くと読めます。入力した数値は保存しません。',
      '教育用の推定です。治療の判断には使いません。'
    ].forEach(function (t) { ul.appendChild(el('li', null, t)); });
    lead.appendChild(ul);
    host.appendChild(lead);

    // 見本
    var s0 = el('section', 'ctl-section');
    var sh = el('div', 'pt-sec-head');
    sh.appendChild(el('h3', 'section-title', '見本の数値（架空）'));
    s0.appendChild(sh);
    var pills = el('div', 'pills');
    (p.samples || []).forEach(function (s) {
      var b = el('button', 'btn small', s.name);
      b.type = 'button';
      b.dataset.ptSample = s.id;
      b.setAttribute('aria-pressed', 'false');
      b.title = s.note || '';
      b.onclick = function () { loadSample(s); };
      pills.appendChild(b);
    });
    s0.appendChild(pills);
    var sn = el('p', 'pt-sample-note');
    sn.id = 'ptSampleNote';
    sn.hidden = true;
    sn.setAttribute('aria-live', 'polite');
    s0.appendChild(sn);
    host.appendChild(s0);

    // 入力の欄
    var bar = el('div', 'pt-inbar');
    var cnt = el('span', 'pt-count');
    cnt.id = 'ptCount';
    cnt.setAttribute('aria-live', 'polite');
    bar.appendChild(cnt);
    var clr = el('button', 'btn small quiet', '入力を消す');
    clr.type = 'button';
    clr.id = 'btnPtClear';
    clr.onclick = function () { clearInputs(false); };
    bar.appendChild(clr);
    host.appendChild(bar);

    p.fields.forEach(function (g, gi) {
      var det = el('details', 'knob-group pt-group');
      det.open = gi < 2;
      var sum = el('summary');
      sum.appendChild(el('span', 'pt-gname', g.group));
      if (g.group === '侵襲的な測定') sum.appendChild(el('span', 'kind kind-inv', '優先'));
      var count = el('span', 'pt-gcount');
      count.hidden = true;
      sum.appendChild(count);
      det.appendChild(sum);
      var inner = el('div', 'inner pt-fields');
      g.items.forEach(function (it) { inner.appendChild(buildField(it)); });
      det.appendChild(inner);
      host.appendChild(det);
      S.groups.push({ g: g, det: det, count: count });
    });

    // 直接求めた量
    var der = el('section', 'ctl-section pt-derived');
    der.id = 'ptDerived';
    host.appendChild(der);

    // 合わせる
    var run = el('section', 'ctl-section pt-run');
    var rb = el('div', 'pt-actions');
    var fit = el('button', 'btn primary', 'この数値に合わせる');
    fit.type = 'button';
    fit.id = 'btnFit';
    fit.onclick = startFit;
    rb.appendChild(fit);
    var cancel = el('button', 'btn', 'やめる');
    cancel.type = 'button';
    cancel.id = 'btnFitCancel';
    cancel.hidden = true;
    cancel.onclick = function () { cancelFit(false); };
    rb.appendChild(cancel);
    run.appendChild(rb);
    var pg = el('div', 'pt-progress');
    pg.id = 'ptProgress';
    pg.hidden = true;
    pg.setAttribute('role', 'progressbar');
    pg.setAttribute('aria-label', '合わせ込みの進み具合');
    pg.setAttribute('aria-valuemin', '0');
    pg.setAttribute('aria-valuemax', '100');
    var track = el('div', 'pt-track');
    var fill = el('div', 'pt-fill');
    fill.id = 'ptBar';
    track.appendChild(fill);
    pg.appendChild(track);
    var pt = el('div', 'pt-progtext');
    pt.id = 'ptProgText';
    pt.setAttribute('aria-live', 'polite');
    pg.appendChild(pt);
    run.appendChild(pg);
    run.appendChild(el('p', 'pt-run-hint', '計算には 1〜3 秒ほどかかります（心房細動では 6 秒前後のこともあります）。計算中も図は動きます。'));
    host.appendChild(run);

    var out = el('section', 'ctl-section pt-result');
    out.id = 'ptResult';
    out.setAttribute('aria-live', 'polite');
    host.appendChild(out);

    host.appendChild(el('p', 'note caution pt-foot',
      noticeText(null) + '入力した数値は保存しません（この画面を閉じると消えます）。'));

    syncCounts();
    renderDerived();
  }

  // 「数値から始める」以外で状態を変えたとき（病態を当てた、基準に戻した）は、入力の点と「適用中」の表示を消す
  store.on(function (what) {
    if (what === 'params') { syncNotCurrent(); return; }
    if (what !== 'preset') return;
    if (store.eq) store.eq.measured = null;
    var ap = $('ptApplied');
    if (ap) { ap.hidden = true; clear(ap); }
    syncNotCurrent();
  });

  ui.patient = {
    build: build,
    inputs: inputs,
    clear: clearInputs,
    loadSample: function (id) {
      var s = (P().samples || []).filter(function (x) { return x.id === id || x.name === id; })[0];
      if (s) loadSample(s);
      return !!s;
    },
    fit: startFit,
    cancel: function () { cancelFit(true); },
    apply: applyResult,
    result: function () { return S.result; },
    running: function () { return !!S.run; },
    mode: function () { return S.run ? S.run.mode : S.lastMode; },
    // 自動テスト用：true で別スレッドを使わない（画面側で小分けに計算）
    setForceJob: function (on) { S.forceJob = !!on; }
  };
})();
