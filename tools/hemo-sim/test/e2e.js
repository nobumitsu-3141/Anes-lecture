/* 画面の通しの自動テスト（Playwright）
 *   node test/e2e.js
 *
 * 内容を決め打ちしない。そのとき HemoContent にある全部の病態（全段階）・介入（全段階）・症例と、
 * Patient.samples の全部の見本を順に試す（内容が増えても、そのまま全部を試す）。
 * 数値は決め打ちせず、有限・範囲・向きで確かめる。
 *
 * 確かめること
 *   1. 全部の病態（全段階）・介入（全段階）を順に当てて、コンソールのエラーが無い、数値の帯が有限、図が空でない。
 *  1c. 循環が成り立たない極端な状態で知らせが 1 つだけ出る（基準と全病態の全段階では出ない。1 の中で確かめる）。
 *   2. 全部の症例を最初から最後まで進める。
 *  2b. 症例の段は 1 回しか当たらない（途中でやめて押し直す・持ち越してから押す・やり直してから押す）。
 *   3. 「数値から始める」：全部の見本を入れて合わせ、結果の表が出て、「この状態で始める」で数値の帯が見本の値に近づく。
 *      別スレッドの経路（http）と、代替の経路（file:// と、http で別スレッドを使わない設定）。計算中も画面が止まらない。
 *   4. 全部の図を 1 枚表示にして、空でない・エラーが無い。書き出し（画像のダイアログ）。
 *   5. 用語・出典・使い方・限界・注意書き・図の読み方のダイアログ（フォーカスの閉じ込め、Esc で閉じて元の場所に戻る）。
 *   6. 幅 7 種 × 明・暗で横スクロールが無い。キーボードだけで、病態を当てる・記録する・図を選ぶ。
 *   7. 状態の持ち越し（window.claude.hot を模したもの）。
 *   8. 長時間（速度 ×4 で 3 分）動かして、メモリが増え続けない。1 コマの時間。
 *   9. 画面から当てた数値と、Node で同じ当て方（HemoApply）をした数値が一致する（E2E_ONLY=equal）。
 *  10. 内容が指す図の名前（look・layout）が全部開け、内容が使うキーが全部キーの表にある（E2E_ONLY=refs）。
 *  11. 画面に出ている文に、出典の内部の id・英字の内部の名前・強調や TeX の記号が出ていない（E2E_ONLY=texts）。
 *
 * 環境変数
 *   HEMO_SAMPLE_CONTENT=見本のファイル  内容（病態・介入・症例）がまだ空・少ないあいだ、約束どおりの形の見本を先に読み込む
 *                                      （本物のファイルに中身があれば、そちらが上書きする）
 *   E2E_QUICK=1                        幅は 3 種、長時間は 30 秒、見本の合わせ込みは代替の経路を 3 例に（開発中の確認用）
 *   E2E_ONLY=presets,cases,...         一部だけ走らせる（presets・collapse・plane・inter・cases・caseonce・patient・views・dialogs・widths・keys・hot・long・equal・refs・texts。
 *                                      caseonce は 2b だけ。cases は 2 と 2b）
 * 終了コード：失敗があれば 1。
 */
'use strict';

var path = require('path');
var http = require('http');
var fs = require('fs');
var { chromium } = require('playwright');

var ROOT = path.resolve(__dirname, '..');
var FILE = 'file://' + path.join(ROOT, 'index.html');
var TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
var QUICK = process.env.E2E_QUICK === '1';
var ONLY = process.env.E2E_ONLY ? process.env.E2E_ONLY.split(',') : null;
var SAMPLE = process.env.HEMO_SAMPLE_CONTENT || null;
if (SAMPLE && !fs.existsSync(SAMPLE)) { console.log('HEMO_SAMPLE_CONTENT のファイルが見つかりません：' + SAMPLE); SAMPLE = null; }
var WIDTHS = QUICK ? [[1440, 900], [1280, 720], [390, 844]]
  : [[1920, 1080], [1440, 900], [1280, 720], [1024, 768], [768, 1024], [390, 844], [360, 740]];
var LONG_MS = QUICK ? 30000 : 180000;

var failures = [], passes = 0, T0 = Date.now();
function check(ok, what) {
  if (ok) { passes++; console.log('  ok   ' + what); }
  else { console.log('  NG   ' + what); failures.push(what); }
  return !!ok;
}
function note(what) { console.log('       ' + what); }
function section(t) { console.log('\n- ' + t + '（経過 ' + ((Date.now() - T0) / 1000).toFixed(0) + ' 秒）'); }
function want(k) { return !ONLY || ONLY.indexOf(k) >= 0; }

function startServer() {
  return new Promise(function (res) {
    var srv = http.createServer(function (req, rep) {
      var rel = decodeURIComponent(req.url.split('?')[0]);
      if (rel === '/') rel = '/index.html';
      var file = path.join(ROOT, path.normalize(rel));
      if (file.indexOf(ROOT) !== 0 || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { rep.writeHead(404); rep.end('no'); return; }
      rep.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(rep);
    });
    srv.listen(0, '127.0.0.1', function () {
      res({ url: 'http://127.0.0.1:' + srv.address().port + '/index.html', stop: function () { return new Promise(function (r) { srv.close(r); }); } });
    });
  });
}

/* ---------- ページの道具 ---------- */

async function open(browser, opts) {
  opts = opts || {};
  var ctx = await browser.newContext({
    viewport: opts.viewport || { width: 1440, height: 900 },
    colorScheme: opts.dark ? 'dark' : 'light',
    reducedMotion: opts.reducedMotion || 'no-preference'
  });
  var page = await ctx.newPage();
  var errors = [];
  page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', function (e) { errors.push(String(e && e.message || e)); });
  await page.addInitScript(function () { try { localStorage.clear(); } catch (e) { /* 無視 */ } });
  if (SAMPLE) await page.addInitScript({ path: SAMPLE });
  if (opts.init) await page.addInitScript(opts.init);
  await page.goto(opts.url || FILE);
  await page.waitForFunction('window.__hemo && window.__hemo.store && window.__hemo.store.beat', null, { timeout: 30000 });
  await page.waitForTimeout(300);
  return { ctx: ctx, page: page, errors: errors, close: function () { return ctx.close(); } };
}

// 重い計算（落ち着くまで・症例の当て直し・合わせ込み）が終わるのを待つ
async function idle(page, timeout) {
  await page.waitForFunction(function () {
    var ui = window.__hemo._ui;
    return !ui.engine.settling() && !(ui.patient && ui.patient.running());
  }, null, { timeout: timeout || 60000, polling: 100 });
}

// 数値の帯と store.beat が有限か
async function readoutFinite(page) {
  return page.evaluate(function () {
    var s = window.__hemo.store, b = s.beat || {}, bad = [];
    ['map', 'sbp', 'dbp', 'hr', 'co', 'sv', 'cvp', 'lap', 'papMean', 'edv', 'esv'].forEach(function (k) {
      if (b[k] != null && !(typeof b[k] === 'number' && isFinite(b[k]))) bad.push(k + '=' + b[k]);
    });
    if (!(isFinite(b.map) && isFinite(b.co) && isFinite(b.hr))) bad.push('主な値が無い');
    var txt = document.getElementById('readout').textContent;
    if (/NaN|Infinity|undefined/.test(txt)) bad.push('帯の文字：' + txt.match(/NaN|Infinity|undefined/)[0]);
    return bad;
  });
}

// 見えているパネルの canvas が空でないか（地の色と違う画素が十分ある）
async function panelsInk(page) {
  return page.evaluate(function () {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll('#panels .panel'), function (p) {
      if (!p.getClientRects().length || getComputedStyle(p).display === 'none') return;
      var sel = p.querySelector('select');
      var id = sel ? sel.value : '?';
      var cv = p.querySelector('.panel-body > canvas');
      if (!cv) { var dom = p.querySelector('.dom-view'); out.push({ id: id, ink: dom ? dom.textContent.trim().length : 0, dom: true }); return; }
      if (!cv.width || !cv.height) { out.push({ id: id, ink: 0 }); return; }
      var ctx = cv.getContext('2d'), d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      var r0 = d[0], g0 = d[1], b0 = d[2], n = 0, step = 4 * 7;
      for (var i = 0; i < d.length; i += step) {
        if (Math.abs(d[i] - r0) + Math.abs(d[i + 1] - g0) + Math.abs(d[i + 2] - b0) > 40) n++;
      }
      out.push({ id: id, ink: n });
    });
    return out;
  });
}
function inkOk(list, min) { return list.length > 0 && list.every(function (x) { return x.ink >= (min || 50); }); }

async function hScroll(page) {
  return page.evaluate(function () {
    var de = document.documentElement;
    return { sw: de.scrollWidth, cw: de.clientWidth, bw: document.body.scrollWidth };
  });
}

async function content(page) {
  return page.evaluate(function () {
    var d = window.__hemo._ui.data;
    var pick = function (list) { return (list || []).map(function (x) { return { id: x.id, name: x.name || x.title, kind: x.kind, levels: (x.levels || []).length, steps: (x.steps || []).length }; }); };
    return { presets: pick(d.presets()), inter: pick(d.interventions()), cases: pick(d.scenarios()),
      samples: (window.Patient && window.Patient.samples || []).map(function (s) { return { id: s.id, name: s.name }; }),
      views: window.__hemo.views().filter(function (v) { return !v.hidden; }).map(function (v) { return { id: v.id, name: v.name, kind: v.kind }; }) };
  });
}

async function tab(page, id) {
  await page.click('#tab-' + id);
  await page.waitForTimeout(80);
}

/* ---------- 1. 病態 ---------- */

async function testPresets(browser) {
  section('1. 全部の病態（全段階）を順に当てる');
  var P = await open(browser);
  var page = P.page, C = await content(page);
  if (!C.presets.length) { check(false, '病態が 1 つもない（js/content/presets.js）'); await P.close(); return; }
  note('病態 ' + C.presets.length + ' 個、段階の合計 ' + C.presets.reduce(function (a, p) { return a + Math.max(1, p.levels); }, 0));
  await tab(page, 'presets');
  var bad = [], n = 0, t0 = Date.now(), collapseBad = [];
  await idle(page);
  var cl0 = await page.evaluate(collapseProbe);
  if (cl0.hit.length || cl0.chip) collapseBad.push('基準：' + cl0.hit.join('、') + (cl0.chip ? '（知らせが出ている）' : ''));
  for (var i = 0; i < C.presets.length; i++) {
    var p = C.presets[i];
    // 折りたたみの中にあるので、まとまりを開いてから押す
    await page.evaluate(function (id) {
      var c = document.querySelector('[data-preset="' + id + '"]');
      for (var d = c && c.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    }, p.id);
    await page.click('[data-preset="' + p.id + '"] .card-pick');
    await idle(page);
    var levels = Math.max(1, p.levels);
    for (var lv = 0; lv < levels; lv++) {
      if (levels > 1) {
        await page.click('[data-preset="' + p.id + '"] .level-row .segmented .btn:nth-child(' + (lv + 1) + ')');
        await idle(page);
      }
      await page.waitForTimeout(120);
      n++;
      var fin = await readoutFinite(page), ink = await panelsInk(page);
      var st = await page.evaluate(function () {
        return { name: document.getElementById('stateName').textContent, fault: window.__hemo.store.fault };
      });
      if (fin.length || !inkOk(ink) || P.errors.length) {
        bad.push(p.name + ' 段階 ' + (lv + 1) + '：' + (fin.join('・') || '') + (inkOk(ink) ? '' : ' 空の図 ' + JSON.stringify(ink.filter(function (x) { return x.ink < 50; })))
          + (P.errors.length ? ' エラー ' + P.errors.slice(0, 2).join(' | ') : ''));
        P.errors.length = 0;
      }
      if (lv === 0 && st.name.indexOf(p.name) < 0) bad.push(p.name + '：上の帯の状態の名前が「' + st.name + '」');
      // 循環が成り立たない状態の目安（store.avg で判定）に当たらず、知らせも出ない
      var cl = await page.evaluate(collapseProbe);
      if (cl.hit.length || cl.chip) collapseBad.push(p.name + ' 段階 ' + (lv + 1) + '：' + cl.hit.join('、') + (cl.chip ? '（知らせが出ている）' : ''));
    }
  }
  check(!collapseBad.length, '基準と病態 ' + C.presets.length + ' 個・' + n + ' 段階で、循環が成り立たない状態の目安（store.avg：平均動脈圧 30 未満・'
    + '全身への流量 1.0 L/分 未満・左房圧 0 未満）に当たらず、知らせも出ない' + (collapseBad.length ? '：' + collapseBad.slice(0, 6).join('／') : ''));
  check(!bad.length, '病態 ' + C.presets.length + ' 個・' + n + ' 段階で、エラーなし・数値の帯が有限・図が空でない'
    + '（' + ((Date.now() - t0) / 1000).toFixed(0) + ' 秒）' + (bad.length ? '：' + bad.slice(0, 6).join('／') : ''));
  // 基準に戻す
  await page.click('#btnReset');
  await page.waitForTimeout(200);
  check(await page.evaluate(function () { return document.getElementById('stateName').textContent === '正常' || /正常|基準/.test(document.getElementById('stateName').textContent); }),
    '「基準に戻す」で状態の名前が戻る');
  await P.close();
}

/* 循環が成り立たない状態の目安を、状態（store.avg）から読む。知らせ（.status-chip.collapse）が出ているかも返す */
function collapseProbe() {
  var a = window.__hemo.store.avg || {}, hit = [];
  if (a.map < 30) hit.push('平均動脈圧 ' + a.map.toFixed(0));
  if (a.flow < 1) hit.push('全身への流量 ' + a.flow.toFixed(2));
  if (a.lap < 0) hit.push('左房圧 ' + a.lap.toFixed(1));
  return { hit: hit, chip: !!document.querySelector('#statusBar .status-chip.collapse'),
    n: document.querySelectorAll('#statusBar .status-chip.collapse').length, settling: window.__hemo._ui.engine.settling() };
}

/* 1c. 循環が成り立たない極端な 4 状態で、落ち着いたら知らせが 1 つだけ出る（落ち着かせている最中は出ない）。
 * 基準に戻すと消える。状態は点検で使った組み合わせ（値は計算の単位）。 */
async function testCollapse(browser) {
  section('1c. 循環が成り立たない状態の知らせ');
  var P = await open(browser), page = P.page, bad = [];
  var combos = [
    ['心嚢液 300＋全血液量 2600＋陽圧 PEEP 24', { effusion: 300, tbv: 2600, vent: 'ppv', peepCm: 24, reflex: 0.35 }],
    /* 第 8 回の静脈側の較正で、気道内圧が上がったときの流量の減り方が小さくなったため、
     * 吸気の割合 0.6 では循環が成り立たない目安（平均動脈圧 30 mmHg 未満・全身への流量 1 L/分 未満）に
     * 届かなくなった（実測：平均動脈圧 45・流量 1.83）。空気のとらえこみを一段強くして 0.7 にしてある
     * （実測：内因性 PEEP 73 cmH2O・平均動脈圧 24・流量 0.19）。 */
    ['陽圧 1 回換気量 900・呼吸数 40・気道抵抗 40・吸気 0.7', { vent: 'ppv', vt: 900, rr: 40, raw: 40, tiFrac: 0.7 }],
    ['逆流 100%×3 弁＋肺動脈弁逆流＋全狭窄', { ar: 2.5, mr: 2.5, tr: 2.5, pr: 1, as: 1, ms: 1, ts: 1, ps: 1 }],
    ['補助循環最大＋全血液量最小', { ecmo: 6, lvad: 6, iabp: 1, tbv: 2600 }]
  ];
  await idle(page);
  for (var i = 0; i < combos.length; i++) {
    var c = combos[i];
    await page.click('#btnReset'); await idle(page);
    await page.evaluate(function (o) { for (var k in o) window.__hemo.set(k, o[k]); }, c[1]);
    var mid = await page.evaluate(function () {
      return new Promise(function (res) {
        window.__hemo._ui.shell.settle(function () { res(null); });
        res({ settling: window.__hemo._ui.engine.settling(), chip: !!document.querySelector('#statusBar .status-chip.collapse') });
      });
    });
    if (mid && mid.settling && mid.chip) bad.push(c[0] + '：落ち着かせている最中に知らせが出ている');
    await idle(page);
    await page.waitForTimeout(1500);
    var r = await page.evaluate(collapseProbe);
    if (!r.hit.length) bad.push(c[0] + '：目安に当たらない（状態が点検のときと違う）');
    if (r.n !== 1) bad.push(c[0] + '：知らせの数 ' + r.n + '（' + r.hit.join('、') + '）');
    else note(c[0] + '：' + r.hit.join('、'));
  }
  await page.click('#btnReset'); await idle(page); await page.waitForTimeout(300);
  var z = await page.evaluate(collapseProbe);
  if (z.chip) bad.push('基準に戻したあとも知らせが残る');
  check(!bad.length, '極端な ' + combos.length + ' 状態で、落ち着いたら知らせが 1 つだけ出て、落ち着かせている最中と基準に戻したあとは出ない'
    + (bad.length ? '：' + bad.join('／') : ''));
  check(!P.errors.length, 'この確認のあいだ、コンソールのエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.close();
}

/* ---------- 1b. 介入 ---------- */

/* ---------- 2b. 出血の重い段で、図の「平面の式が成り立ちません」が点滅しない（E2E_ONLY=plane） ----------
 * 第 8 回のあとの不具合の再発防止。16 呼吸周期ぶん進めて、図に渡る「式が成り立つか」が変わらないことを見る。 */
async function testPlaneNotice(browser) {
  var P = await open(browser), page = P.page;
  await tab(page, 'presets');
  await page.evaluate(function () {
    var c = document.querySelector('[data-preset="hemorrhage"]'); var d = c && c.closest('details'); if (d) d.open = true;
  });
  await page.click('[data-preset="hemorrhage"] .card-pick');
  await idle(page);
  await page.click('[data-preset="hemorrhage"] .level-row .segmented .btn:nth-child(3)');
  await idle(page);
  var r = await page.evaluate(function () {
    var h = window.__hemo, e = h._ui.engine, s = h.store, T = 60 / (s.sim.p.rr || 12), seq = '', vmin = Infinity, i, sf;
    for (i = 0; i < 16; i++) {
      e.advance(T); sf = s.eq && s.eq.surface;
      seq += (sf && sf.valid === false) ? 'x' : 'o';
      if (sf && sf.vMin != null && sf.vMin < vmin) vmin = sf.vMin;
    }
    return { name: document.getElementById('stateName').textContent, seq: seq, vmin: vmin };
  });
  note('出血の重い段（' + r.name + '）：16 呼吸周期の「式が成り立つか」 ' + r.seq + '、いちばん小さい容量 ' + (isFinite(r.vmin) ? r.vmin.toFixed(2) : '—') + ' mL');
  check(/重い/.test(r.name) && r.seq === 'oooooooooooooooo',
    '出血の重い段で、図の「平面の式が成り立ちません」が点いたり消えたりしない（' + r.seq + '）');
  check(!P.errors.length, '出血の重い段を進めても、エラーが出ない（' + P.errors.join(' / ') + '）');
  await P.close();
}

async function testInterventions(browser) {
  section('1b. 全部の介入（全段階）を順に当てる');
  var P = await open(browser);
  var page = P.page, C = await content(page);
  if (!C.inter.length) {
    note('介入がまだありません（js/content/interventions.js）。HEMO_SAMPLE_CONTENT で見本を読み込むと確かめられます。');
    check(true, '介入が無くても画面は落ちない');
    await P.close(); return;
  }
  await tab(page, 'presets');
  var bad = [], n = 0;
  for (var i = 0; i < C.inter.length; i++) {
    var it = C.inter[i], sel = '[data-inter="' + it.id + '"]';
    await page.evaluate(function (s) {
      var c = document.querySelector(s);
      for (var d = c && c.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    }, sel);
    if (!(await page.$(sel))) { bad.push(it.name + '：カードが無い'); continue; }
    if (it.kind === 'bolus') {
      await page.click(sel + ' .card-pick');
      await page.click(sel + ' .card-pick');
      await page.evaluate(function () { window.__hemo._ui.engine.advance(3); });
      n++;
      var cnt = await page.textContent(sel + ' .count');
      if (!/2/.test(cnt || '')) bad.push(it.name + '：押した回数が出ない（' + cnt + '）');
    } else {
      await page.click(sel + ' .card-pick');
      var levels = Math.max(1, it.levels);
      for (var lv = 0; lv < levels; lv++) {
        if (levels > 1) await page.click(sel + ' .segmented .btn:nth-child(' + (lv + 1) + ')');
        await page.evaluate(function () { window.__hemo._ui.engine.advance(3); });
        n++;
        var on = await page.evaluate(function (name) { return !!window.__hemo.engine.mods()[name]; }, it.name);
        var active = await page.evaluate(function () { return !document.getElementById('activeMods').hidden; });
        if (!on || !active) bad.push(it.name + ' 段階 ' + (lv + 1) + '：入っていない、または「いま効いている介入」に出ない');
        // 入れたまま強さを変えたとき、いまの状態・上乗せの中身・押されている札が、選んだ強さになっている
        if (levels > 1) {
          var applied = await page.evaluate(function (a) {
            var e = window.__hemo._ui.engine, st = e.state(), c = e.content(), def = null;
            (c.interventions || []).forEach(function (x) { if (x.id === a.id) def = x; });
            var one = def && (def.levels || [])[a.lv], m = (def && st.mods[def.name]) || {};
            var same = !!one && JSON.stringify(m.mul || {}) === JSON.stringify(one.mul || {})
              && JSON.stringify(m.add || {}) === JSON.stringify(one.add || {})
              && JSON.stringify(m.cap || null) === JSON.stringify(one.cap || null);
            var b = document.querySelectorAll('[data-inter="' + a.id + '"] .segmented .btn'), pressed = -1;
            for (var q = 0; q < b.length; q++) if (b[q].getAttribute('aria-pressed') === 'true') pressed = q;
            return { on: st.on[a.id], same: same, pressed: pressed };
          }, { id: it.id, lv: lv });
          if (applied.on !== lv || !applied.same || applied.pressed !== lv) {
            bad.push(it.name + ' 段階 ' + (lv + 1) + '：入れたまま強さを変えても反映されない（いまの状態 ' + applied.on
              + '・押されている札 ' + applied.pressed + '・中身の一致 ' + applied.same + '）');
          }
        }
        var fin = await readoutFinite(page);
        if (fin.length) bad.push(it.name + ' 段階 ' + (lv + 1) + '：' + fin.join('・'));
      }
      await page.click(sel + ' .card-pick');      // 切る
    }
    var ink = await panelsInk(page);
    if (!inkOk(ink)) bad.push(it.name + '：空の図');
    if (P.errors.length) { bad.push(it.name + '：エラー ' + P.errors.slice(0, 2).join(' | ')); P.errors.length = 0; }
  }
  // 全部を一度に重ねても壊れない
  await page.click('#btnReset');
  for (var j = 0; j < C.inter.length; j++) {
    if (C.inter[j].kind !== 'bolus') await page.click('[data-inter="' + C.inter[j].id + '"] .card-pick');
  }
  await page.evaluate(function () { window.__hemo._ui.engine.advance(8); window.__hemo._ui.shell.afterBeat(); });
  var finAll = await readoutFinite(page);
  check(!bad.length, '介入 ' + C.inter.length + ' 個・' + n + ' 段階で、入切・強さ・回数が出て、数値が有限・図が空でない'
    + (bad.length ? '：' + bad.slice(0, 6).join('／') : ''));
  check(!finAll.length && !P.errors.length, '全部の介入を重ねても数値が有限でエラーが無い' + (finAll.length ? '：' + finAll.join('・') : ''));
  // 「外す」ボタン
  var before = await page.evaluate(function () { return Object.keys(window.__hemo.engine.mods()).length; });
  if (before) {
    await page.click('#activeMods .active-tag .btn');
    var after = await page.evaluate(function () { return Object.keys(window.__hemo.engine.mods()).length; });
    check(after === before - 1, '「いま効いている介入」の「外す」で 1 つ外れる（' + before + ' → ' + after + '）');
  }
  /* 操作した直後の「変化の途中」（U6）：操作してすぐ札が出る、「落ち着くまで進める」のあとは消える、
   * 何も操作しないあいだは出たままにならない。落ち着く前の記録は、名札に「（変化の途中）」が付く。 */
  await page.click('#btnReset'); await idle(page);
  async function movingOn() {
    return page.evaluate(function () {
      var b = document.getElementById('statusBar');
      return !!b && !b.hidden && /変化の途中/.test(b.textContent);
    });
  }
  var calmFirst = await movingOn();
  var pick = null;
  for (var q = 0; q < C.inter.length; q++) if (C.inter[q].kind !== 'bolus') { pick = C.inter[q]; break; }
  if (pick) {
    await page.click('[data-inter="' + pick.id + '"] .card-pick');
    await page.evaluate(function () { window.__hemo._ui.engine.advance(0.4); window.__hemo._ui.shell.afterBeat(); });
    await page.waitForTimeout(80);
    var movingNow = await movingOn();
    // 落ち着く前に記録する → 名札に「（変化の途中）」
    await page.click('#btnSnap');
    await page.waitForTimeout(120);
    var lab = await page.evaluate(function () { var s = window.__hemo.store.snapshots[0]; return s ? s.label : ''; });
    await page.click('#btnSettle');
    await page.waitForFunction(function () { return !window.__hemo._ui.engine.settling(); }, null, { timeout: 120000 });
    await page.evaluate(function () { window.__hemo._ui.shell.afterBeat(); });
    await page.waitForTimeout(80);
    var afterSettle = await movingOn();
    // 何も操作せずに進めても、札は戻ってこない
    await page.evaluate(function () { window.__hemo._ui.engine.advance(12); window.__hemo._ui.shell.afterBeat(); });
    await page.waitForTimeout(80);
    var stillCalm = await movingOn();
    check(!calmFirst && movingNow, '介入を入れた直後に「変化の途中」が出る（基準では出ていない）');
    check(/（変化の途中）/.test(lab), '落ち着く前の記録は、名札に「（変化の途中）」が付く（' + lab + '）');
    check(!afterSettle && !stillCalm, '「落ち着くまで進める」のあとは札が消え、操作しないあいだは出てこない');
  }
  await P.close();
}

/* ---------- 2. 症例 ---------- */

async function testCases(browser) {
  section('2. 全部の症例を最初から最後まで進める');
  var P = await open(browser);
  var page = P.page, C = await content(page);
  if (!C.cases.length) {
    note('症例がまだありません（js/content/scenarios.js）。HEMO_SAMPLE_CONTENT で見本を読み込むと確かめられます。');
    check(true, '症例が無くても画面は落ちない');
    await P.close(); return;
  }
  await tab(page, 'cases');
  var bad = [];
  for (var i = 0; i < C.cases.length; i++) {
    var sc = C.cases[i];
    await page.click('[data-case-start="' + sc.id + '"]');
    await idle(page);
    await page.click('#tabpanel-cases [data-act="first"]');
    await idle(page);
    for (var s = 0; s < sc.steps; s++) {
      await page.click('#tabpanel-cases [data-act="show"]');
      await idle(page);
      await page.waitForTimeout(80);
      var shown = await page.evaluate(function () {
        var host = document.getElementById('tabpanel-cases');
        return { title: (host.querySelector('.case-step-title') || {}).textContent || '', watch: host.querySelectorAll('table.watch tbody tr').length,
          text: host.textContent };
      });
      if (!shown.title) bad.push(sc.name + ' 段 ' + (s + 1) + '：題が出ない');
      if (/NaN|undefined/.test(shown.text)) bad.push(sc.name + ' 段 ' + (s + 1) + '：表示に NaN か undefined');
      var fin = await readoutFinite(page);
      if (fin.length) bad.push(sc.name + ' 段 ' + (s + 1) + '：' + fin.join('・'));
      if (P.errors.length) { bad.push(sc.name + ' 段 ' + (s + 1) + '：エラー ' + P.errors.slice(0, 2).join(' | ')); P.errors.length = 0; }
      await page.click('#tabpanel-cases [data-act="next"]');
      await idle(page);
    }
    var end = await page.evaluate(function () {
      var host = document.getElementById('tabpanel-cases');
      return { take: host.querySelectorAll('.takeaways li').length, text: host.textContent };
    });
    if (!end.take) bad.push(sc.name + '：最後に持ち帰ってほしいことが出ない');
    // 「前へ」で戻ると、始まりから当て直す（壊れない）
    var back = await page.$('#tabpanel-cases button:has-text("症例の一覧へ")');
    if (back) await back.click();
    await idle(page);
  }
  check(!bad.length, '症例 ' + C.cases.length + ' 本（段の合計 ' + C.cases.reduce(function (a, c) { return a + c.steps; }, 0) + '）を最後まで進められる'
    + (bad.length ? '：' + bad.slice(0, 6).join('／') : ''));
  // 前へ戻る（1 本目で 2 段目まで進めて戻る）
  var c0 = C.cases[0];
  if (c0.steps >= 2) {
    await page.click('[data-case-start="' + c0.id + '"]'); await idle(page);
    await page.click('#tabpanel-cases [data-act="first"]'); await idle(page);
    await page.click('#tabpanel-cases [data-act="show"]'); await idle(page);
    await page.click('#tabpanel-cases [data-act="next"]'); await idle(page);
    await page.click('#tabpanel-cases [data-act="prev"]'); await idle(page);
    var t = await page.textContent('#tabpanel-cases .case-step-title');
    check(/^1\./.test(t) && !P.errors.length, '症例の「前へ」で 1 段目に戻り、当て直せる（' + t + '）');
    await page.click('#tabpanel-cases [data-act="quit"]'); await idle(page);
  }
  /* 「前へ」を押した直後（U1）：欄がすぐ戻り先の段になり、当て直しのあいだはボタンが押せない。
   * 連打しても 1 段しか戻らず、当て直しのあとの状態が Node（HemoApply.stateAt）と一致する。 */
  var scN = (CONTENT_N.scenarios || [])[0];
  if (scN && scN.steps.length >= 3) {
    await tab(page, 'cases');
    await page.click('[data-case-start="' + scN.id + '"]'); await idle(page);
    await page.click('#tabpanel-cases [data-act="first"]'); await idle(page);
    await page.click('#tabpanel-cases [data-act="next"]'); await idle(page);
    await page.click('#tabpanel-cases [data-act="next"]'); await idle(page);
    var before = await page.textContent('#tabpanel-cases .case-step-title');
    // 「前へ」を 2 回続けて押す（2 回目は、当て直しの最中なので効かないこと）
    await page.evaluate(function () {
      var h = document.getElementById('tabpanel-cases'), b = h.querySelector('[data-act="prev"]');
      b.click(); b.click();
    });
    var just = await page.evaluate(function () {
      var h = document.getElementById('tabpanel-cases'), dis = {};
      Array.prototype.forEach.call(h.querySelectorAll('[data-act]'), function (b) { dis[b.dataset.act] = !!b.disabled; });
      return { title: (h.querySelector('.case-step-title') || {}).textContent || '', dis: dis,
        settling: window.__hemo._ui.engine.settling() };
    });
    check(/^3\./.test(before) && /^2\./.test(just.title),
      '症例の「前へ」の直後に、欄がすぐ戻り先の段になる（' + before + ' → ' + just.title + '）');
    check(just.dis.show !== false && just.dis.next === true && just.dis.prev === true,
      '当て直しのあいだは「変化を見る」「次へ」「前へ」が押せない（押せる：'
        + Object.keys(just.dis).filter(function (k) { return !just.dis[k]; }).join('・') + 'のみ）');
    await idle(page);
    var after = await page.evaluate(function () {
      var e = window.__hemo._ui.engine;
      return { title: (document.querySelector('#tabpanel-cases .case-step-title') || {}).textContent || '',
        st: JSON.parse(JSON.stringify(e.state())), tbv: e.params().tbv };
    });
    var ref2 = HemoApply.stateAt(CONTENT_N, scN, 0, HemoSimN.DEFAULTS);
    var refTbv2 = ref2.params.tbv != null ? ref2.params.tbv : HemoSimN.DEFAULTS.tbv;
    var diff2 = sameState(after.st, ref2);
    if (Math.abs(after.tbv - refTbv2) > 1e-6) diff2.push('計算の全血液量 画面 ' + after.tbv + ' / Node ' + refTbv2);
    check(/^2\./.test(after.title) && !diff2.length,
      '「前へ」を連打しても 1 段だけ戻り、状態が Node と一致する（' + after.title
        + (diff2.length ? '：' + diff2.slice(0, 3).join('、') : '') + '）');
    await page.click('#tabpanel-cases [data-act="quit"]'); await idle(page);
  }
  check(!P.errors.length, 'この確認のあいだ、コンソールのエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.close();
}

/* 2b. 症例の段は、何があっても 1 回しか当たらない。
 * 1 回ぶんの介入（apply.bolus）を含む段を内容から全部拾い、その全部で次の 3 つを確かめる。
 * 見るのは画面の「いまの状態」（engine.state()）と計算に入っている全血液量（engine.params().tbv）で、
 * Node で同じ当て方をした HemoApply.stateAt と同じであること（全血液量・押した回数が 1 回ぶんだけ変わる）。
 *   (a) 「変化を見る」で落ち着かせている最中に「1 拍進める」→ もう一度ボタンを押す
 *   (b) 段の結果を見たあとで持ち越し（読み込み直し）→ 押すボタンが出ていれば押す
 *   (c) 段を見る前につまみを動かす →「この段をやり直す」→「変化を見る」 */
async function hotReload(P) {
  var page = P.page;
  var snap = await page.evaluate(function () { return JSON.stringify(window.__hotSnap()); });
  await page.evaluate(function (s) { sessionStorage.setItem('__hot', s); }, snap);
  await P.ctx.addInitScript(function (s) { window.__hotRaw = s; }, snap);
  await page.reload();
  await page.waitForFunction('window.__hemo && window.__hemo.store && window.__hemo.store.beat', null, { timeout: 30000 });
  await page.waitForTimeout(400);
  return snap;
}
async function testCaseOnce(browser) {
  section('2b. 症例の段は 1 回しか当たらない（途中でやめる・持ち越し・やり直し）');
  var targets = {}, nT = 0;
  (CONTENT_N.scenarios || []).forEach(function (sc) {
    (sc.steps || []).forEach(function (st, i) {
      if (((st.apply || {}).bolus || []).length) { (targets[sc.id] = targets[sc.id] || {})[i] = 1; nT++; }
    });
  });
  if (!nT) { check(true, '1 回ぶんの介入を含む症例の段が無い（確かめるものが無い）'); return; }
  var P = await open(browser, { init: HOT_INIT }), page = P.page, bad = [], done = 0;
  var SHOW = '#tabpanel-cases [data-act="show"]';
  async function stateCheck(sc, s, label) {
    await idle(page);
    var got = await page.evaluate(function () {
      var e = window.__hemo._ui.engine;
      return { st: JSON.parse(JSON.stringify(e.state())), tbv: e.params().tbv };
    });
    var ref = HemoApply.stateAt(CONTENT_N, sc, s, HemoSimN.DEFAULTS);
    var refTbv = ref.params.tbv != null ? ref.params.tbv : HemoSimN.DEFAULTS.tbv;
    var d = sameState(got.st, ref);
    if (Math.abs(got.tbv - refTbv) > 1e-6) d.push('計算の全血液量 画面 ' + got.tbv + ' / Node ' + refTbv);
    if (d.length) bad.push(label + '：' + d.slice(0, 3).join('、'));
  }
  for (var ci = 0; ci < (CONTENT_N.scenarios || []).length; ci++) {
    var sc = CONTENT_N.scenarios[ci], T = targets[sc.id];
    if (!T) continue;
    await tab(page, 'cases');
    await page.click('[data-case-start="' + sc.id + '"]'); await idle(page);
    await page.click('#tabpanel-cases [data-act="first"]'); await idle(page);
    for (var s = 0; s < sc.steps.length; s++) {
      var lab = sc.title + ' 段 ' + (s + 1);
      if (!T[s]) {
        await page.click(SHOW); await idle(page);
      } else {
        // (a) 落ち着かせている最中に「1 拍進める」→ もう一度押す
        await page.click(SHOW);
        await page.waitForFunction(function () { return window.__hemo._ui.engine.settling(); }, null, { timeout: 5000 }).catch(function () { /* 間に合わず終わった */ });
        await page.click('#btnBeat');
        await page.waitForTimeout(150);
        var mid = await page.evaluate(function () {
          var h = document.getElementById('tabpanel-cases'), b = h.querySelector('[data-act="show"]');
          return { btn: b ? b.textContent : null, text: h.textContent };
        });
        if (mid.btn != null && !/落ち着く前にやめました/.test(mid.text)) bad.push(lab + ' (a)：やめたことが札に出ない（ボタン「' + mid.btn + '」）');
        if (await page.$(SHOW)) { await page.click(SHOW); await idle(page); }
        await stateCheck(sc, s, lab + ' (a) 途中でやめて押し直す');
        // (b) 段を見たあとで持ち越す → 押すボタンが出ていれば押す
        await hotReload(P);
        await tab(page, 'cases');
        await idle(page);
        if (await page.$(SHOW)) { await page.click(SHOW); await idle(page); }
        await stateCheck(sc, s, lab + ' (b) 持ち越しのあと');
        // (c) 前の段から来直して（まだ当てていない段にして）、つまみを動かす →「この段をやり直す」→「変化を見る」
        await page.click('#tabpanel-cases [data-act="prev"]'); await idle(page);
        await page.click(SHOW); await idle(page);
        await page.click('#tabpanel-cases [data-act="next"]'); await idle(page);
        await page.evaluate(function () { var e = window.__hemo.engine; window.__hemo.set('hr', (e.params().hr || 70) + 7); });
        await page.waitForTimeout(100);
        var redo = await page.$('#tabpanel-cases button:has-text("この段をやり直す")');
        if (!redo) bad.push(lab + ' (c)：「この段をやり直す」が出ない');
        else { await redo.click(); await idle(page); }
        if (await page.$(SHOW)) { await page.click(SHOW); await idle(page); }
        await stateCheck(sc, s, lab + ' (c) やり直してから押す');
        done++;
      }
      await page.click('#tabpanel-cases [data-act="next"]'); await idle(page);
    }
    var back = await page.$('#tabpanel-cases button:has-text("症例の一覧へ")');
    if (back) { await back.click(); await idle(page); }
  }
  check(done === nT && !bad.length, '1 回ぶんの介入を含む症例の段 ' + nT + ' 段の全部で、途中でやめて押し直す・持ち越してから押す・やり直してから押す、'
    + 'のどれでも全血液量と押した回数が 1 回ぶんだけ変わる（HemoApply.stateAt と一致）'
    + (bad.length ? '：' + bad.slice(0, 8).join('／') + (bad.length > 8 ? ' ほか ' + (bad.length - 8) + ' 件' : '') : ''));
  check(!P.errors.length, 'この確認のあいだ、コンソールのエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.close();
}

/* ---------- 3. 数値から始める ---------- */

// 見本ごとに：入れる → 合わせる（進み具合・画面が止まらない）→ 表 → この状態で始める → 数値の帯が見本の値に近づく
async function fitSample(page, s, label) {
  var out = { bad: [] };
  await page.evaluate(function (id) { window.__hemo._ui.patient.loadSample(id); }, s.id);
  await page.waitForTimeout(350);
  var nDerived = await page.$$eval('#ptDerived details.anno', function (n) { return n.length; });
  if (nDerived < 2) out.bad.push(s.name + '：入力から求めた量が出ない');
  // 計算中の 1 コマの間隔を測る
  await page.evaluate(function () {
    window.__gaps = []; window.__gapOn = true;
    var last = performance.now();
    (function f(t) { if (!window.__gapOn) return; window.__gaps.push(t - last); last = t; requestAnimationFrame(f); })(performance.now());
  });
  var t0 = Date.now();
  await page.click('#btnFit');
  var sawProgress = false;
  for (var k = 0; k < 400; k++) {
    var st = await page.evaluate(function () {
      var pg = document.getElementById('ptProgress');
      return { run: window.__hemo._ui.patient.running(), prog: pg && !pg.hidden };
    });
    if (st.prog) sawProgress = true;
    if (!st.run) break;
    await page.waitForTimeout(50);
  }
  var wall = Date.now() - t0;
  var gaps = await page.evaluate(function () { window.__gapOn = false; var g = window.__gaps.slice(1); return { max: g.length ? Math.max.apply(null, g) : 0, n: g.length }; });
  var r = await page.evaluate(function () {
    var res = window.__hemo._ui.patient.result();
    if (!res) return null;
    return {
      rows: document.querySelectorAll('#ptResult table.fit-table tbody tr:not(.group-row)').length,
      notice: /治療の判断には使わない/.test((document.querySelector('#ptResult .fit-notice') || {}).textContent || ''),
      notes: document.querySelectorAll('#ptResult details.anno').length,
      targets: res.targets.map(function (t) { return { key: t.key, target: t.target, reproduced: t.reproduced, tol: t.tolerance, ok: t.ok, fitted: t.fitted, range: t.range }; }),
      converged: res.converged, mode: window.__hemo._ui.patient.mode(), ms: res.ms
    };
  });
  if (!r) { out.bad.push(s.name + '：結果が出ない（' + wall + ' ミリ秒）'); return out; }
  out.mode = r.mode; out.wall = wall; out.gap = gaps.max;
  if (!sawProgress && wall > 400) out.bad.push(s.name + '：進み具合が出ない');
  if (r.rows < 3 || !r.notice || r.notes < 1) out.bad.push(s.name + '：結果の表・注意書き・注釈がそろわない（行 ' + r.rows + '、注釈 ' + r.notes + '）');
  if (gaps.max > 400) out.bad.push(s.name + '：計算中に画面が ' + Math.round(gaps.max) + ' ミリ秒止まった');
  // 当てる前の値
  var MAPK = { map: 'map', sbp: 'sbp', dbp: 'dbp', hr: 'hr', rap: 'cvp', lap: 'lap', co: 'co', paMean: 'papMean' };
  function read() {
    return page.evaluate(function (mapk) {
      var s = window.__hemo.store, o = {}, k;
      for (k in mapk) {
        var key = mapk[k], c = s.cycle && typeof s.cycle[key] === 'number' ? s.cycle[key] : null;
        o[k] = c != null ? c : (s.beat ? s.beat[key] : null);
      }
      return o;
    }, MAPK);
  }
  var before = await read();
  await page.click('#btnFitApply');
  await idle(page);
  /* 当てたあとは、閉じた周期の平均で読む（4 秒。心房細動は拍の間隔のばらつきが 8 拍の周期にそのまま出るので 300 秒）。
   * 1 つの周期だけで読むと、心房細動では心拍数が ±5% 前後ばらつき、再現値との比較が乱数の当たり方で決まってしまう。 */
  var after = await page.evaluate(function (mapk) {
    var ui = window.__hemo._ui, s = window.__hemo.store, sim = s.sim, win = sim.p.rhythm === 'af' ? 300 : 4;
    var t0 = sim.t, last = s.cycle ? s.cycle.t : null, acc = {}, n = 0, k;
    for (k in mapk) acc[k] = 0;
    while (s.sim.t - t0 < win) {
      ui.engine.advance(0.05);
      if (s.cycle && s.cycle.t !== last) {
        last = s.cycle.t; n++;
        for (k in mapk) { var v = s.cycle[mapk[k]]; acc[k] += typeof v === 'number' ? v : (s.disp ? s.disp[mapk[k]] : NaN); }
      }
    }
    ui.shell.afterBeat();
    for (k in mapk) acc[k] /= Math.max(1, n);
    return acc;
  }, MAPK);
  var st2 = await page.evaluate(function () { return { name: document.getElementById('stateName').textContent, m: window.__hemo.store.eq.measured }; });
  if (st2.name.indexOf('入力した数値') < 0) out.bad.push(s.name + '：状態の名前が「' + st2.name + '」');
  var cmp = [];
  r.targets.forEach(function (t) {
    if (!(t.key in MAPK) || t.fitted === false || !isFinite(after[t.key]) || !isFinite(t.target)) return;
    // 画面がモデルを正しく当てたか：数値の帯がモデルの再現値（reproduced）と合う
    var tolR = Math.max(t.tol || 0, 0.05 * Math.abs(t.reproduced), 1);
    if (isFinite(t.reproduced) && Math.abs(after[t.key] - t.reproduced) > tolR) {
      out.bad.push(s.name + '：' + t.key + ' の数値の帯 ' + (+after[t.key]).toFixed(1) + ' がモデルの再現値 ' + t.reproduced + ' と合わない');
    }
    // 許容幅に入った項目は、見本の値に近づく（近い）
    var tol = Math.max(2 * (t.tol || 0), 0.08 * Math.abs(t.target), 1.5);
    var dA = Math.abs(after[t.key] - t.target), dB = Math.abs(before[t.key] - t.target);
    cmp.push(t.key + ' ' + (+before[t.key]).toFixed(1) + '→' + (+after[t.key]).toFixed(1) + '（目標 ' + t.target + (t.ok ? '' : '、許容外') + '）');
    // 目標が幅（下大静脈からの右房圧 0〜5 など）のときは、その幅に入っていればよい
    var inRange = t.range && isFinite(t.range[0]) && isFinite(t.range[1]) && after[t.key] >= t.range[0] - (t.tol || 0) && after[t.key] <= t.range[1] + (t.tol || 0);
    if (t.ok && !(dA <= tol || dA <= dB || inRange)) out.bad.push(s.name + '：' + t.key + ' が近づかない（前 ' + (+before[t.key]).toFixed(1) + '、後 ' + (+after[t.key]).toFixed(1) + '、目標 ' + t.target + '）');
  });
  out.cmp = cmp.join('、');
  out.measured = st2.m;
  return out;
}

async function testPatient(browser, server) {
  section('3. 数値から始める：全部の見本');
  var runs = [];
  // 代替の経路（file:// では Worker を作れない）
  runs.push({ label: 'file://（画面側で小分け）', url: FILE, force: false, expect: 'job', quick: QUICK ? 3 : 99 });
  if (server) {
    runs.push({ label: 'http（別スレッド）', url: server.url, force: false, expect: 'worker', quick: 99 });
    runs.push({ label: 'http（別スレッドを使わない設定）', url: server.url, force: true, expect: 'job', quick: 2 });
  }
  for (var r = 0; r < runs.length; r++) {
    var R = runs[r];
    var P = await open(browser, { url: R.url });
    var page = P.page, C = await content(page);
    if (!C.samples.length) { check(false, '見本（Patient.samples）が無い'); await P.close(); return; }
    await tab(page, 'measure');
    if (R.force) await page.evaluate(function () { window.__hemo._ui.patient.setForceJob(true); });
    var list = C.samples.slice(0, R.quick), bad = [], modes = {}, walls = [], gapMax = 0;
    for (var i = 0; i < list.length; i++) {
      var o = await fitSample(page, list[i], R.label);
      bad = bad.concat(o.bad);
      if (o.mode) modes[o.mode] = (modes[o.mode] || 0) + 1;
      if (o.wall) walls.push(o.wall);
      gapMax = Math.max(gapMax, o.gap || 0);
      note(list[i].name + '：' + (o.wall / 1000).toFixed(1) + ' 秒、' + (o.mode || '?') + '、最長の停止 ' + Math.round(o.gap || 0) + ' ミリ秒。' + (o.cmp || ''));
      if (P.errors.length) { bad.push(list[i].name + '：エラー ' + P.errors.slice(0, 2).join(' | ')); P.errors.length = 0; }
    }
    check(!bad.length, R.label + '：見本 ' + list.length + ' 例で、結果の表と注意書きが出て、「この状態で始める」で数値の帯が見本の値に近づく'
      + (bad.length ? '：' + bad.slice(0, 6).join('／') : ''));
    check(modes[R.expect] === list.length, R.label + '：期待した経路で計算された（' + JSON.stringify(modes) + '）');
    check(gapMax <= 400, R.label + '：計算中も画面が止まらない（最長の停止 ' + Math.round(gapMax) + ' ミリ秒、所要時間 最長 ' + (Math.max.apply(null, walls) / 1000).toFixed(1) + ' 秒）');
    if (r === 0) {
      // 入力の点が 3 次元の図に出る・勧める並び
      await page.click('#btnFitLayout');
      await page.waitForTimeout(500);
      var lay = await page.evaluate(function () { return { panels: window.__hemo.store.prefs.panels.slice(0, 1), m: window.__hemo.store.eq.measured }; });
      check(lay.panels[0] === 'eq3d' && lay.m && isFinite(lay.m.rap), '「入力の点が見える図の並びにする」で 3 次元の循環平衡が先頭に、入力の点がある');
      // 結果を大きく表示（ダイアログ）
      await page.click('#btnFitBig');
      var big = await page.evaluate(function () { var d = document.querySelector('.dialog.wide'); return d ? d.querySelectorAll('tbody tr').length : 0; });
      check(big >= 3, '「結果を大きく表示」で大きな表が出る（' + big + ' 行）');
      await page.keyboard.press('Escape');
      // 入力を変えると古い結果に印が付く。入力を消す
      await page.fill('#pt-hr', '130');
      await page.waitForTimeout(100);
      check(await page.evaluate(function () { return !document.getElementById('ptStale').hidden; }), '入力を変えると「この結果は前の入力のもの」と出る');
      await page.fill('#pt-hr', '999');
      await page.waitForTimeout(100);
      check(await page.evaluate(function () { var m = document.querySelector('#pt-hr').closest('.pt-field').querySelector('.pt-msg'); return !m.hidden && /範囲/.test(m.textContent); }),
        '範囲外の値は欄の横に理由が出る（使わない）');
      // やめる
      await page.evaluate(function () { window.__hemo._ui.patient.loadSample(window.Patient.samples[window.Patient.samples.length - 1].id); });
      await page.click('#btnFit');
      await page.waitForTimeout(150);
      var canc = await page.$('#btnFitCancel:not([hidden])');
      /* 合わせ込みが速いと、ボタンを見つけたあとクリックするまでに終わって隠れることがある。
       * そのときは押せなくてよい（次の検査「計算が止まる」はどちらでも成り立つ）。
       * 第 8 回の較正で合わせ込みが速くなり、ここで 30 秒待って止まることがあったので短い待ちにした。 */
      if (canc) { try { await canc.click({ timeout: 2000 }); } catch (e) { /* 先に終わってボタンが消えた */ } }
      await page.waitForTimeout(300);
      check(await page.evaluate(function () { return !window.__hemo._ui.patient.running(); }), '「やめる」で計算が止まる');
      await page.click('#btnPtClear');
      check(await page.evaluate(function () { return Object.keys(window.__hemo._ui.patient.inputs()).length === 0 && document.getElementById('btnFit').disabled; }), '「入力を消す」で全部消え、合わせるボタンが押せなくなる');
      // 入力を保存しない
      var stored = await page.evaluate(function () {
        var s = ''; try { for (var i = 0; i < localStorage.length; i++) s += localStorage.getItem(localStorage.key(i)); } catch (e) { /* 無視 */ }
        return s;
      });
      check(!/lvedv|pcwp|tdCo|"hr":9/.test(stored), '入力した数値は localStorage に残らない');
      // 病態を当てると入力の点は消える
      await tab(page, 'presets');
      var first = C.presets && C.presets[0];
      if (first) {
        await page.evaluate(function () { var d = document.querySelector('#tabpanel-presets details'); if (d) d.open = true; });
        await page.click('#tabpanel-presets .card-pick');
        await idle(page);
        check(await page.evaluate(function () { return window.__hemo.store.eq.measured === null; }), '病態を当てると、入力の点（store.eq.measured）が消える');
      }
    }
    await P.close();
  }
}

/* ---------- 4. 図 ---------- */

async function testViews(browser) {
  section('4. 全部の図を 1 枚表示にする・書き出し');
  var P = await open(browser);
  var page = P.page, C = await content(page);
  await page.click('[data-layout-btn="1"]');
  var bad = [];
  for (var i = 0; i < C.views.length; i++) {
    var v = C.views[i];
    await page.selectOption('#panel-view-0', v.id);
    await page.waitForTimeout(400);
    var ink = await panelsInk(page);
    var mine = ink.filter(function (x) { return x.id === v.id; });
    if (!mine.length || !inkOk(mine, 200)) bad.push(v.name + '（' + JSON.stringify(mine) + '）');
    if (P.errors.length) { bad.push(v.name + '：エラー ' + P.errors.slice(0, 2).join(' | ')); P.errors.length = 0; }
  }
  check(!bad.length, '図 ' + C.views.length + ' 枚とも、1 枚表示で空でない・エラーが無い' + (bad.length ? '：' + bad.join('／') : ''));
  // 書き出し（この環境では downloads が無いので、画像のダイアログになる）
  await page.selectOption('#panel-view-0', C.views[0].id);
  await page.waitForTimeout(200);
  var btn = await page.$('#panels .panel button[aria-label="画像で保存"]');
  if (!btn) {
    await page.click('#panels .panel button[aria-label="図の操作"]');
    btn = await page.$('button.menu-item:has-text("画像で保存")');
  }
  await btn.click();
  await page.waitForTimeout(300);
  var img = await page.evaluate(function () {
    var im = document.querySelector('.dialog img');
    return im ? { w: im.naturalWidth, src: im.src.slice(0, 22) } : null;
  });
  check(img && img.w >= 1000 && /^data:image\/png/.test(img.src), '「画像で保存」で画像のダイアログが出る（幅 ' + (img && img.w) + ' 画素）');
  await page.keyboard.press('Escape');
  // 大きく表示
  await page.click('[data-layout-btn="4"]');
  await page.waitForTimeout(200);
  var ex = await page.$('#panels .panel button[aria-label="大きく表示"]');
  if (ex) {
    await ex.click();
    await page.waitForTimeout(250);
    var solo = await page.evaluate(function () { return document.body.classList.contains('solo'); });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    var back = await page.evaluate(function () { return document.body.classList.contains('solo'); });
    check(solo && !back, '「大きく表示」に入り、Esc で戻る');
  }
  check(!P.errors.length, '図の操作でエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 2).join(' | ') : ''));
  await P.close();
}

/* ---------- 5. ダイアログ ---------- */

async function testDialogs(browser) {
  section('5. 用語・出典・使い方・限界・注意書き・図の読み方のダイアログ');
  var P = await open(browser);
  var page = P.page;
  var items = ['使い方', '用語集', '出典の一覧', 'このモデルの限界', '注意書き'];
  var bad = [];
  for (var i = 0; i < items.length; i++) {
    await page.focus('#btnMore');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(80);
    await page.click('#moreMenu button.menu-item:has-text("' + items[i] + '")');
    await page.waitForTimeout(150);
    var d = await page.evaluate(function () {
      var box = document.querySelector('.dialog');
      if (!box) return null;
      return { title: box.querySelector('h2').textContent, len: box.querySelector('.dialog-body').textContent.trim().length,
        focusIn: box.contains(document.activeElement), links: box.querySelectorAll('a[href]').length,
        badLinks: Array.prototype.filter.call(box.querySelectorAll('a[href^="http"]'), function (a) { return a.target !== '_blank' || !/noopener/.test(a.rel); }).length };
    });
    if (!d || d.len < 20 || !d.focusIn) { bad.push(items[i] + '：' + JSON.stringify(d)); continue; }
    if (d.badLinks) bad.push(items[i] + '：外へのリンクに target="_blank" rel="noopener" が無いものが ' + d.badLinks);
    // Tab でダイアログの外に出ない
    for (var k = 0; k < 40; k++) await page.keyboard.press('Tab');
    var inside = await page.evaluate(function () { var b = document.querySelector('.dialog'); return b && b.contains(document.activeElement); });
    if (!inside) bad.push(items[i] + '：Tab でダイアログの外に出た');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(80);
    var closed = await page.evaluate(function () { return !document.querySelector('.dialog'); });
    if (!closed) bad.push(items[i] + '：Esc で閉じない');
    var back = await page.evaluate(function () { var a = document.activeElement; return a ? a.id : ''; });
    if (back !== 'btnMore') bad.push(items[i] + '：閉じたあと、フォーカスが「その他」に戻らない（' + back + '）');
  }
  check(!bad.length, 'メニューのダイアログ 5 つ：中身がある・フォーカスが中・Tab で外に出ない・Esc で閉じて「その他」に戻る' + (bad.length ? '：' + bad.join('／') : ''));
  // 使い方に近道の表
  await page.evaluate(function () { window.__hemo._ui.shell.openHelp(); });
  var keys = await page.evaluate(function () { return document.querySelectorAll('.dialog table.keys tr').length; });
  check(keys >= 5, '使い方にキーボードの近道の表がある（' + keys + ' 行）');
  await page.keyboard.press('Escape');
  // 図の読み方（全部の図）
  var views = (await content(page)).views, rb = [];
  for (var v = 0; v < views.length; v++) {
    await page.selectOption('#panel-view-0', views[v].id);
    await page.waitForTimeout(150);
    var hb = await page.$('#panels .panel:first-child button[aria-label="この図の読み方"]');
    if (!hb) { await page.click('#panels .panel:first-child button[aria-label="図の操作"]'); hb = await page.$('button.menu-item:has-text("この図の読み方")'); }
    await hb.click();
    await page.waitForTimeout(120);
    var rd = await page.evaluate(function () { var b = document.querySelector('.dialog'); return b ? b.querySelector('.dialog-body').textContent.trim().length : 0; });
    if (rd < 80) rb.push(views[v].name + '（' + rd + ' 字）');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(60);
  }
  check(!rb.length, '図の読み方が全部の図で出る' + (rb.length ? '：短い・無い ' + rb.join('、') : ''));
  // 数値の帯の項目名から用語の説明
  var term = await page.$('#readout .as-term');
  if (term) {
    await term.click();
    await page.waitForTimeout(120);
    var gl = await page.evaluate(function () { var b = document.querySelector('.dialog'); return b ? { t: b.querySelector('h2').textContent, n: b.querySelector('.dialog-body').textContent.length } : null; });
    check(gl && gl.n > 20, '数値の帯の項目名から用語の説明が出る（' + (gl && gl.t) + '）');
    await page.keyboard.press('Escape');
  }
  check(!P.errors.length, 'ダイアログの操作でエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 2).join(' | ') : ''));
  await P.close();
}

/* ---------- 6. 幅と配色・キーボード ---------- */

async function testWidths(browser) {
  section('6. 幅 ' + WIDTHS.length + ' 種 × 明・暗で横スクロールが無い');
  var bad = [];
  for (var i = 0; i < WIDTHS.length; i++) {
    for (var d = 0; d < 2; d++) {
      var w = WIDTHS[i], dark = d === 1;
      var P = await open(browser, { viewport: { width: w[0], height: w[1] }, dark: dark });
      var page = P.page, tag = w[0] + '×' + w[1] + (dark ? ' 暗' : ' 明');
      var tabs = ['knobs', 'presets', 'cases', 'measure', 'oxygen'];
      for (var t = 0; t < tabs.length; t++) {
        await tab(page, tabs[t]);
        if (tabs[t] === 'measure') {
          await page.evaluate(function () { window.__hemo._ui.patient.loadSample(window.Patient.samples[1].id); });
          await page.waitForTimeout(300);
          await page.evaluate(function () { document.querySelectorAll('#ptDerived details.anno').forEach(function (x, j) { if (j < 3) x.open = true; }); });
        }
        var hs = await hScroll(page);
        if (hs.sw > hs.cw + 1) bad.push(tag + ' タブ ' + tabs[t] + '：' + hs.sw + ' > ' + hs.cw);
      }
      var bg = await page.evaluate(function () { return getComputedStyle(document.body).backgroundColor; });
      if (dark && !/rgb\((\d{1,2}), (\d{1,2}), (\d{1,2})\)/.test(bg)) bad.push(tag + '：暗い配色の地になっていない（' + bg + '）');
      if (P.errors.length) bad.push(tag + '：エラー ' + P.errors.slice(0, 2).join(' | '));
      await P.close();
    }
  }
  check(!bad.length, '幅 ' + WIDTHS.length + ' 種 × 明・暗・タブ 5 つで横スクロールが無く、エラーも無い' + (bad.length ? '：' + bad.slice(0, 6).join('／') : ''));
}

// キーボードだけで：病態を当てる・記録する・図を選ぶ
async function tabTo(page, test, max) {
  for (var i = 0; i < (max || 400); i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(test)) return true;
  }
  return false;
}
async function testKeyboard(browser) {
  section('6b. キーボードだけで操作する');
  var P = await open(browser);
  var page = P.page;
  // 病態のタブへ
  var ok1 = await tabTo(page, function () { return document.activeElement && document.activeElement.id === 'tab-knobs'; });
  await page.keyboard.press('ArrowRight');
  var onTab = await page.evaluate(function () { return document.activeElement.id; });
  check(ok1 && onTab === 'tab-presets', '操作のタブに Tab で入り、矢印キーで「病態と介入」へ移れる（' + onTab + '）');
  await page.keyboard.press('Enter');
  // 最初の病態の選ぶボタンまで（折りたたみの見出しは Enter で開く）
  var reached = false;
  for (var i = 0; i < 80 && !reached; i++) {
    await page.keyboard.press('Tab');
    var a = await page.evaluate(function () { var e = document.activeElement; return { tag: e.tagName, pick: e.classList.contains('card-pick') && !!e.closest('[data-preset]'), open: e.tagName === 'SUMMARY' ? e.parentElement.open : null }; });
    if (a.tag === 'SUMMARY' && a.open === false) await page.keyboard.press('Enter');
    if (a.pick) reached = true;
  }
  var name0 = await page.textContent('#stateName');
  if (reached) { await page.keyboard.press('Enter'); await idle(page); }
  var name1 = await page.textContent('#stateName');
  check(reached && name1 !== name0, 'キーボードだけで病態を当てられる（' + name0 + ' → ' + name1 + '）');
  // 記録：「記録」ボタンまで Shift+Tab で戻る代わりに、近道 R（フォーカスを外してから）
  await page.evaluate(function () { document.activeElement.blur(); });
  await page.keyboard.press('r');
  await page.waitForTimeout(150);
  var snaps = await page.evaluate(function () { return window.__hemo.store.snapshots.length; });
  check(snaps === 1, '近道 R で記録できる（記録 ' + snaps + ' つ）');
  var okSnap = await tabTo(page, function () { return document.activeElement && document.activeElement.id === 'btnSnap'; });
  if (okSnap) await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  snaps = await page.evaluate(function () { return window.__hemo.store.snapshots.length; });
  check(okSnap && snaps === 2, 'Tab で「記録」に移り Enter で記録できる（記録 ' + snaps + ' つ）');
  // 図を選ぶ：最初のパネルの見出しの選択欄
  var okSel = await tabTo(page, function () { return document.activeElement && document.activeElement.id === 'panel-view-0'; });
  var v0 = await page.inputValue('#panel-view-0');
  if (okSel) { await page.keyboard.press('ArrowDown'); await page.waitForTimeout(250); }
  var v1 = await page.inputValue('#panel-view-0');
  check(okSel && v1 !== v0, 'キーボードだけで図を選び直せる（' + v0 + ' → ' + v1 + '）');
  // 近道：1・2・4、S、スペース。入力欄にフォーカスがあるときは横取りしない
  await page.evaluate(function () { document.activeElement.blur(); });
  await page.keyboard.press('2');
  var lay = await page.evaluate(function () { return window.__hemo.store.prefs.layout; });
  await page.keyboard.press('4');
  check(lay === 2, '近道 2 で図が 2 枚になる');
  await tab(page, 'measure');
  await page.focus('#pt-hr');
  await page.keyboard.type('72');
  var v = await page.inputValue('#pt-hr');
  var lay2 = await page.evaluate(function () { return window.__hemo.store.prefs.layout; });
  check(v === '72' && lay2 === 4, '入力欄にフォーカスがあるときは近道を横取りしない（入力 ' + v + '、図 ' + lay2 + ' 枚のまま）');
  check(!P.errors.length, 'キーボードの操作でエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 2).join(' | ') : ''));
  await P.close();
}

/* ---------- 7. 状態の持ち越し ---------- */

/* 持ち越し（window.claude.hot）を模す初期化。7 と 9g で使う */
var HOT_INIT = function () {
  function load() {
    var raw = window.__hotRaw || null;
    if (!raw) { try { raw = sessionStorage.getItem('__hot'); } catch (e) { /* 無視 */ } }
    return raw ? JSON.parse(raw) : {};
  }
  window.claude = { hot: { data: load(), snapshot: function (fn) { window.__hotSnap = fn; }, ready: function (cb) { setTimeout(function () { cb(load()); }, 30); } } };
};

async function testHot(browser) {
  section('7. 状態の持ち越し（window.claude.hot を模したもの）');
  /* 読み込み直しをまたいで持ち越しの中身を渡す。sessionStorage だけに頼ると、file:// で書いた直後に読み込み直したとき
   * 書き込みが間に合わず空になることがあった（4 回に 1 回ほど。画面の側ではなく試験の道具のふるまい）ので、
   * 読み込み直す前に addInitScript で window.__hotRaw にも置き、ready のときにそちらを先に読む。 */
  var init = HOT_INIT;
  var P = await open(browser, { init: init });
  var page = P.page, C = await content(page);
  var p = C.presets.filter(function (x) { return x.levels >= 2; })[0];
  await tab(page, 'presets');
  await page.evaluate(function (id) {
    var c = document.querySelector('[data-preset="' + id + '"]');
    for (var d = c && c.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
  }, p.id);
  await page.click('[data-preset="' + p.id + '"] .card-pick');
  await idle(page);
  await page.click('[data-preset="' + p.id + '"] .level-row .segmented .btn:nth-child(2)');
  await idle(page);
  await page.click('[data-layout-btn="2"]');
  await page.evaluate(function () { window.__hemo._ui.engine.setOxygen && window.__hemo._ui.engine.setOxygen('hb', 9); });
  // 数値から始めるに入力（持ち越さないことを確かめる）
  await tab(page, 'measure');
  await page.fill('#pt-hr', '88');
  await tab(page, 'oxygen');
  var before = await page.evaluate(function () {
    return { name: document.getElementById('stateName').textContent, p: JSON.stringify(window.__hemo.engine.params()), layout: window.__hemo.store.prefs.layout,
      hb: window.__hemo._ui.engine.oxygenInput().hb };
  });
  var snap = await page.evaluate(function () { return JSON.stringify(window.__hotSnap()); });
  check(snap.length > 50 && snap.indexOf('"hr":88') < 0 && !/pt-|lvedv/.test(snap), '持ち越しの中身は素の JSON で、「数値から始める」の入力を含まない（' + snap.length + ' 字）');
  await page.evaluate(function (s) { sessionStorage.setItem('__hot', s); }, snap);
  await P.ctx.addInitScript(function (s) { window.__hotRaw = s; }, snap);
  await page.reload();
  await page.waitForFunction('window.__hemo && window.__hemo.store && window.__hemo.store.beat');
  await page.waitForTimeout(400);
  var after = await page.evaluate(function () {
    return { name: document.getElementById('stateName').textContent, p: JSON.stringify(window.__hemo.engine.params()), layout: window.__hemo.store.prefs.layout,
      hb: window.__hemo._ui.engine.oxygenInput().hb, tab: window.__hemo._ui.controls.currentTab(),
      hr: document.getElementById('pt-hr') ? document.getElementById('pt-hr').value : '',
      card: !!document.querySelector('[data-preset].on') };
  });
  check(after.name === before.name && after.p === before.p && after.layout === before.layout && after.hb === before.hb && after.tab === 'oxygen' && after.card,
    '読み込み直したあと、状態の名前・つまみ・図の並び・酸素の入力・タブ・選んだ病態が戻る（' + after.name + '）');
  check(after.hr === '', '「数値から始める」の入力は戻らない（保存しない）');
  check(!P.errors.length, '持ち越しでエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 2).join(' | ') : ''));
  await P.close();
  // window.claude が無い環境
  var Q = await open(browser);
  check(!Q.errors.length, 'window.claude が無い環境（file://）でも動く');
  await Q.close();
}

/* 7b. 記録 A・B を取って持ち越す → 名札・比較の表・記録の中身（数値の帯・平均・状態・1 拍の時系列）が戻り、重ね描きが落ちない。
 * 古い形（記録なし）と、時系列や曲線の点が無い記録でも落ちない。 */
async function testHotSnaps(browser) {
  var P = await open(browser, { init: HOT_INIT }), page = P.page, bad = [];
  await idle(page);
  async function readSnaps() {
    return page.evaluate(function () {
      var s = window.__hemo.store;
      document.getElementById('btnCompare').click();
      // 比較の表のうち、記録の列（名札と値）だけ（「いま」の列は動いているので比べない）
      var cells = document.querySelectorAll('#drawerBody table.compare .snap-label, #drawerBody table.compare td.num:not(.now)');
      var txt = Array.prototype.map.call(cells, function (c) { return c.textContent; }).join('|');
      return { n: s.snapshots.length, txt: txt,
        slots: Array.prototype.map.call(document.querySelectorAll('#snapSlots .slot'), function (b) { return b.textContent; }).join('|'),
        list: s.snapshots.map(function (q) {
          return { label: q.label, map: q.disp && q.disp.map, avgMap: q.avg && q.avg.map, co: q.disp && q.disp.co,
            tbv: q.state && q.state.params ? q.state.params.tbv : null, pTbv: q.params && q.params.tbv,
            wave: q.beat && q.beat.wave && q.beat.wave.vLv ? q.beat.wave.vLv.length : 0, eqPoint: !!(q.eq && q.eq.point) };
        }) };
    });
  }
  await page.click('#btnSnap');
  await page.evaluate(function () { window.__hemo.set('tbv', 4000); });
  await page.evaluate(function () { return new Promise(function (r) { window.__hemo._ui.shell.settle(r); }); });
  await idle(page);
  await page.click('#btnSnap');
  await page.waitForTimeout(300);
  var a = await readSnaps();
  var snap = await hotReload(P);
  note('持ち越しの大きさ（記録 2 つ）：' + (snap.length / 1024).toFixed(1) + ' KB');
  if (snap.length > 200 * 1024) bad.push('持ち越しが 200 KB を超える（' + snap.length + ' 字）');
  await idle(page);
  var b = await readSnaps();
  if (a.n !== 2 || b.n !== 2) bad.push('記録の数 ' + a.n + ' → ' + b.n);
  if (a.slots !== b.slots) bad.push('名札「' + a.slots + '」→「' + b.slots + '」');
  if (a.txt !== b.txt) {
    var ta = a.txt.split('|'), tb2 = b.txt.split('|'), dd = [];
    for (var q = 0; q < Math.max(ta.length, tb2.length); q++) if (ta[q] !== tb2[q]) dd.push((q + 1) + ' 番目「' + ta[q] + '」→「' + tb2[q] + '」');
    bad.push('比較の表の記録の列が変わった：' + dd.slice(0, 5).join('、'));
  }
  a.list.forEach(function (x, i) {
    var y = b.list[i] || {};
    ['map', 'avgMap', 'co', 'tbv', 'pTbv'].forEach(function (k) {
      if (typeof x[k] === 'number' && !(Math.abs(x[k] - y[k]) <= Math.abs(x[k]) * 1e-4)) bad.push('記録 ' + 'AB'[i] + ' の ' + k + ' ' + x[k] + ' → ' + y[k]);
    });
    if (x.label !== y.label) bad.push('記録 ' + 'AB'[i] + ' の名札');
    if (x.wave !== y.wave || !y.eqPoint) bad.push('記録 ' + 'AB'[i] + ' の重ね描きの点（時系列 ' + x.wave + ' → ' + y.wave + '・平衡点 ' + y.eqPoint + '）');
  });
  // 重ね描き：記録を重ねる図を出して描く（落ちない・空でない）
  await page.evaluate(function () { var d = window.__hemo._ui; if (d.shell.closeDrawer) d.shell.closeDrawer(); });
  for (var v = 0; v < 2; v++) {
    var ids = v ? ['wiggers', 'guyton2d', 'oxygen', 'lv-loop'] : ['lv-loop', 'eq3d', 'wiggers', 'guyton2d'];
    for (var j = 0; j < 4; j++) { if (await page.$('#panel-view-' + j + ' option[value="' + ids[j] + '"]')) await page.selectOption('#panel-view-' + j, ids[j]); }
    await page.waitForTimeout(600);
    var ink = await panelsInk(page);
    if (!inkOk(ink)) bad.push('重ね描きの図が空：' + JSON.stringify(ink));
  }
  if (P.errors.length) { bad.push('エラー ' + P.errors.slice(0, 2).join(' | ')); P.errors.length = 0; }
  check(!bad.length, '記録 A・B を持ち越すと、名札・比較の表・記録の数値と状態・重ね描きの点が戻り、図が落ちない' + (bad.length ? '：' + bad.slice(0, 6).join('／') : ''));
  // 時系列と曲線の点が無い記録（大きすぎて落とした形）
  var lite = JSON.parse(snap);
  (lite.snaps || []).forEach(function (q) { if (q.beat) delete q.beat.wave; q.curve = null; if (q.eq) { q.eq.guyton = null; q.eq.curve = null; } q.lite = true; });
  await P.ctx.addInitScript(function (s2) { window.__hotRaw = s2; }, JSON.stringify(lite));
  await page.reload();
  await page.waitForFunction('window.__hemo && window.__hemo.store && window.__hemo.store.beat', null, { timeout: 30000 });
  await idle(page); await page.waitForTimeout(800);
  var ink2 = await panelsInk(page), nl = await page.evaluate(function () { return window.__hemo.store.snapshots.length; });
  check(nl === 2 && inkOk(ink2) && !P.errors.length, '時系列・曲線の点の無い記録を持ち越しても、記録は残り、図は落ちない'
    + (P.errors.length ? '：' + P.errors.slice(0, 2).join(' | ') : '（記録 ' + nl + '）'));
  P.errors.length = 0;
  // 古い形（記録なし）
  var old = JSON.parse(snap); delete old.snaps;
  await P.ctx.addInitScript(function (s3) { window.__hotRaw = s3; }, JSON.stringify(old));
  await page.reload();
  await page.waitForFunction('window.__hemo && window.__hemo.store && window.__hemo.store.beat', null, { timeout: 30000 });
  await idle(page); await page.waitForTimeout(500);
  var n0 = await page.evaluate(function () { return window.__hemo.store.snapshots.length; });
  check(n0 === 0 && !P.errors.length, '古い形の持ち越し（記録なし）でも落ちない' + (P.errors.length ? '：' + P.errors.slice(0, 2).join(' | ') : ''));
  await P.close();
}

/* ---------- 8. 長時間 ---------- */

async function testLong(browser) {
  section('8. 長時間（速度 ×4 で ' + (LONG_MS / 1000) + ' 秒）');
  var P = await open(browser);
  var page = P.page;
  var cdp = await P.ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  async function heap() {
    await cdp.send('HeapProfiler.collectGarbage');
    var m = await cdp.send('Performance.getMetrics');
    var h = m.metrics.filter(function (x) { return x.name === 'JSHeapUsedSize'; })[0];
    return h ? h.value / 1048576 : NaN;
  }
  await page.selectOption('#speedSel', '4');
  // 陽圧換気と反射を入れて、いちばん重い条件に近づける
  await page.evaluate(function () { window.__hemo.set('vent', 'ppv'); window.__hemo.set('reflex', 0.35); });
  await page.waitForTimeout(5000);
  var samples = [], n = 6, i;
  for (i = 0; i <= n; i++) {
    samples.push(await heap());
    if (i < n) await page.waitForTimeout(LONG_MS / n);
  }
  note('メモリ（MB）：' + samples.map(function (x) { return x.toFixed(1); }).join(' → '));
  var first = samples[1], last = samples[n], mid = samples[Math.floor(n / 2) + 1];
  var growing = last > first * 1.3 + 4 && last > mid * 1.1 + 2;
  check(!growing, 'メモリが増え続けない（' + first.toFixed(1) + ' → ' + last.toFixed(1) + ' MB）');
  // 1 コマの時間
  var fr = await page.evaluate(function () {
    return new Promise(function (res) {
      var g = [], last = performance.now(), end = last + 5000, steps = [];
      (function f(t) {
        g.push(t - last); last = t;
        steps.push(window.__hemo._ui.engine.lastStep.ms);
        if (t < end) requestAnimationFrame(f);
        else {
          g.sort(function (a, b) { return a - b; }); steps.sort(function (a, b) { return a - b; });
          res({ n: g.length, med: g[g.length >> 1], p95: g[Math.floor(g.length * 0.95)], stepMed: steps[steps.length >> 1], stepP95: steps[Math.floor(steps.length * 0.95)] });
        }
      })(last);
    });
  });
  note('1 コマの間隔：中央 ' + fr.med.toFixed(1) + '・95% ' + fr.p95.toFixed(1) + ' ミリ秒（' + fr.n + ' コマ）。計算：中央 ' + fr.stepMed.toFixed(1) + '・95% ' + fr.stepP95.toFixed(1) + ' ミリ秒');
  check(fr.p95 < 100, '速度 ×4・陽圧換気・反射ありで 1 コマの間隔の 95% が 100 ミリ秒未満（' + fr.p95.toFixed(1) + '）');
  var fin = await readoutFinite(page);
  check(!fin.length && !P.errors.length, '長時間のあとも数値が有限でエラーが無い' + (fin.length ? '：' + fin.join('・') : '') + (P.errors.length ? P.errors.slice(0, 2).join(' | ') : ''));
  await P.close();
}

/* ---------- 9. 画面と内容（Node で同じ当て方をしたもの）が同じ数値になる ----------
 * 画面（js/app-*.js）と Node の両方が js/content/apply.js（HemoApply）を通して状態を作る。
 * 内容を決め打ちせず、「そのときの内容で、画面と Node が同じになること」だけを確かめる。
 *   ・状態そのもの（params・o2・mods・preset・on・counts）が一致すること
 *   ・落ち着いたときの数値（圧・流量・心拍数・飽和度・換気・反射）が、許容の内側で一致すること
 * 落ち着かせ方は同じ判定（計算の settleJob。Node は sim.settle() の既定の上限、画面は「落ち着くまで進める」）で、
 * どちらもそのあと 8 秒進めて周期平均を比べる。出発点だけが違う（Node は new Sim(params)、画面は開いた直後の
 * 落ち着いた基準から作り直してから当てる。症例の段は前の段から続ける）。 */

var HemoApply = require(path.join(ROOT, 'js/content/apply.js'));
var HemoSimN = require(path.join(ROOT, 'js/sim.js'));
var HemoO2N = require(path.join(ROOT, 'js/oxygen.js'));
var CONTENT_N = {};
['knobs', 'presets', 'interventions', 'scenarios'].forEach(function (f) {
  var m = require(path.join(ROOT, 'js/content', f + '.js'));
  Object.keys(m).forEach(function (k) { CONTENT_N[k] = m[k]; });
});

// 比べる項目と許容（指示書 B）。rel は相対、abs は絶対。どちらかに収まればよい。
var EQ_KEYS = [
  { key: 'map', lab: '平均動脈圧', abs: 2, rel: 0.03 },
  { key: 'sbp', lab: '収縮期', abs: 2, rel: 0.03 },
  { key: 'dbp', lab: '拡張期', abs: 2, rel: 0.03 },
  { key: 'hr', lab: '心拍数', abs: 1.5, rel: 0.02 },
  { key: 'co', lab: '心拍出量', abs: 0.15, rel: 0.03 },
  { key: 'cvp', lab: '中心静脈圧', abs: 2, rel: 0.03 },
  { key: 'lap', lab: '左房圧', abs: 2, rel: 0.03 },
  { key: 'edv', lab: '左室拡張末期容量', abs: 3, rel: 0.03 },
  { key: 'svo2', lab: '混合静脈血酸素飽和度', abs: 1.5, rel: 0.02 },
  { key: 'er', lab: '酸素摂取率', abs: 1.5, rel: 0.02 }
];

// 心房細動だけ許容を 2.5 倍にする。理由：拍の間隔が擬似乱数で決まり、画面と Node で乱数の進み方
// （出発点からの拍数）が違うので、8 秒後の 1 周期の平均がばらつきのぶん食い違う（落ち着いたあとの 60 秒ごとの
// 平均そのものが ±1.4% 揺れる。docs/ARCHITECTURE.md 9.2）。反射つきの割り増しはやめた（画面も Node も同じ
// 判定で落ち着かせるので、反射の遅い成分の途中で比べることがなくなった）。
function relaxOf(st) {
  var p = st.params || {};
  return p.rhythm === 'af' ? 2.5 : 1;
}

/* 落ち着かせたあと、WIN 秒のあいだに閉じた周期の平均で比べる（画面も同じ測り方）。
 * 1 つの周期だけで比べると、心房細動では拍の間隔のばらつき（8 拍の窓で ±5% 前後）がそのまま差に出る。
 * 60 秒の平均でも、同じ状態で乱数の当たり方だけで心拍数が 4% 動いた（設定 125/分 で 130.2、300 秒なら 125.5）ので、
 * 心房細動は 300 秒、それ以外は 8 秒の窓にする（許容を広げる代わりに、測り方のばらつきを小さくする）。 */
var CYC_KEYS = ['map', 'sbp', 'dbp', 'hr', 'co', 'flow', 'rap', 'lap', 'edv'];
function winOf(p) { return (p && p.rhythm === 'af') ? 300 : 8; }

function nodeMetrics(st) {
  var sim = new HemoSimN(st.params);
  Object.keys(st.mods || {}).forEach(function (n) { sim.setMod(n, st.mods[n]); });
  sim.settle();                 // 既定の上限（反射か心房細動で 200 拍、それ以外 80 拍）・既定の許容
  var settled = sim.settleInfo;
  var t0 = sim.t, nc = sim.cycleCount, acc = {}, n = 0, win = winOf(st.params);
  CYC_KEYS.forEach(function (k) { acc[k] = 0; });
  while (sim.t - t0 < win) {
    sim.step(0.001);
    if (sim.cycleCount !== nc) { nc = sim.cycleCount; n++; CYC_KEYS.forEach(function (k) { acc[k] += sim.cycle[k]; }); }
  }
  var c = {};
  CYC_KEYS.forEach(function (k) { c[k] = acc[k] / Math.max(1, n); });
  var o2 = HemoO2N.compute(c.flow, { hb: st.o2.hb, sao2: st.o2.sao2, vo2: st.o2.vo2, dptiSpti: sim.cycle.dptiSpti });
  // 中心静脈圧・左房圧は周期平均（cycle.rap・cycle.lap）で比べる。拍ごとの値（lastBeat）は
  // 呼吸周期のどこで拍が終わったかで 3 mmHg ほど上下するので、落ち着いていても一致しない。
  return {
    map: c.map, sbp: c.sbp, dbp: c.dbp, hr: c.hr, co: c.co, cvp: c.rap, lap: c.lap, edv: c.edv,
    svo2: o2.svo2, er: o2.er * 100, vent: sim.e.vent, reflex: sim.p.reflex === true ? 1 : (+sim.p.reflex || 0),
    converged: !!(settled && settled.converged)
  };
}
function convergedNote(label, nm, pm) {
  return label + '（落ち着いた判定：Node ' + (nm.converged ? '済' : '未') + '・画面 ' + (pm.converged ? '済' : '未') + '）';
}

// 画面側：落ち着かせてから、Node と同じだけ（8 秒）進めて読む
async function pageMetrics(page) {
  await idle(page);
  // 病態・症例の操作が始めた「落ち着くまで進める」が終わっていれば、すでに落ち着いている（もう一度押しても数拍で終わる）
  var info = await page.evaluate(function () {
    return new Promise(function (res) { window.__hemo._ui.shell.settle(res); });
  });
  await idle(page);
  // Node と同じ測り方：WIN 秒のあいだに閉じた周期の平均（周期は 1 拍以上なので、0.05 秒ずつ進めれば取りこぼさない）
  return page.evaluate(function (a) {
    var inf = a[0], keys = a[1], ui = window.__hemo._ui, s = window.__hemo.store, sim = s.sim;
    var win = sim.p.rhythm === 'af' ? 300 : 8, t0 = sim.t, last = s.cycle ? s.cycle.t : null, acc = {}, n = 0;
    keys.forEach(function (k) { acc[k] = 0; });
    while (s.sim.t - t0 < win) {
      ui.engine.advance(0.05);
      if (s.cycle && s.cycle.t !== last) { last = s.cycle.t; n++; keys.forEach(function (k) { acc[k] += s.cycle[k]; }); }
    }
    ui.shell.afterBeat();
    var c = {};
    keys.forEach(function (k) { c[k] = acc[k] / Math.max(1, n); });
    var inp = ui.engine.oxygenInput();
    var o = window.HemoO2.compute(c.flow, { hb: inp.hb, sao2: inp.sao2, vo2: inp.vo2, dptiSpti: s.cycle.dptiSpti }), b = s.beat || {};
    return {
      m: { map: c.map, sbp: c.sbp, dbp: c.dbp, hr: c.hr, co: c.co, cvp: c.rap, lap: c.lap, edv: c.edv,
        svo2: o.svo2, er: o.er * 100, vent: b.vent, converged: !!(inf && inf.converged),
        reflex: window.__hemo.engine.params().reflex === true ? 1 : (+window.__hemo.engine.params().reflex || 0) },
      state: JSON.parse(JSON.stringify(window.__hemo._ui.engine.state()))
    };
  }, [info, CYC_KEYS]);
}

// 状態（当て方の結果）そのものの比較
function sameState(a, b) {
  var diff = [], k;
  function num(x) { return typeof x === 'number' ? Math.round(x * 1e6) / 1e6 : x; }
  function cmpMap(na, oa, ob, keys) {
    (keys || []).forEach(function (k2) {
      if (num(oa[k2]) !== num(ob[k2])) diff.push(na + '.' + k2 + ' 画面 ' + oa[k2] + ' / Node ' + ob[k2]);
    });
  }
  var pk = {};
  for (k in (a.params || {})) pk[k] = 1;
  for (k in (b.params || {})) pk[k] = 1;
  cmpMap('params', a.params || {}, b.params || {}, Object.keys(pk));
  cmpMap('o2', a.o2 || {}, b.o2 || {}, ['hb', 'sao2', 'vo2']);
  var mk = {};
  for (k in (a.mods || {})) mk[k] = 1;
  for (k in (b.mods || {})) mk[k] = 1;
  Object.keys(mk).forEach(function (n) {
    var ma = (a.mods || {})[n], mb = (b.mods || {})[n];
    if (!ma || !mb) { diff.push('mods.' + n + ' 画面 ' + (ma ? 'あり' : 'なし') + ' / Node ' + (mb ? 'あり' : 'なし')); return; }
    ['mul', 'add', 'cap'].forEach(function (kind) {
      var ka = {}, kk;
      for (kk in (ma[kind] || {})) ka[kk] = 1;
      for (kk in (mb[kind] || {})) ka[kk] = 1;
      Object.keys(ka).forEach(function (kk2) {
        if (num((ma[kind] || {})[kk2]) !== num((mb[kind] || {})[kk2])) diff.push('mods.' + n + '.' + kind + '.' + kk2);
      });
    });
  });
  var pa = a.preset ? a.preset.id + '/' + a.preset.level : 'なし', pb = b.preset ? b.preset.id + '/' + b.preset.level : 'なし';
  if (pa !== pb) diff.push('preset 画面 ' + pa + ' / Node ' + pb);
  ['on', 'counts'].forEach(function (f2) {
    var kk = {}, k3;
    for (k3 in (a[f2] || {})) kk[k3] = 1;
    for (k3 in (b[f2] || {})) kk[k3] = 1;
    Object.keys(kk).forEach(function (k4) {
      if (num((a[f2] || {})[k4]) !== num((b[f2] || {})[k4])) diff.push(f2 + '.' + k4 + ' 画面 ' + (a[f2] || {})[k4] + ' / Node ' + (b[f2] || {})[k4]);
    });
  });
  return diff;
}

function sameNumbers(label, pm, nm, relax) {
  var bad = [];
  if (pm.vent !== nm.vent) bad.push(label + '：換気の種類 画面 ' + pm.vent + ' / Node ' + nm.vent);
  if (Math.abs((pm.reflex || 0) - (nm.reflex || 0)) > 1e-9) bad.push(label + '：反射の利得 画面 ' + pm.reflex + ' / Node ' + nm.reflex);
  EQ_KEYS.forEach(function (q) {
    var x = pm[q.key], y = nm[q.key];
    if (!isFinite(x) || !isFinite(y)) { bad.push(label + '：' + q.lab + ' が数値でない（画面 ' + x + ' / Node ' + y + '）'); return; }
    var tol = Math.max(q.abs, q.rel * Math.abs(y)) * relax;
    if (Math.abs(x - y) > tol) {
      bad.push(convergedNote(label, nm, pm) + '：' + q.lab + ' 画面 ' + x.toFixed(2) + ' / Node ' + y.toFixed(2) + '（差 ' + Math.abs(x - y).toFixed(2) + ' ＞ 許容 ' + tol.toFixed(2) + '）');
    }
  });
  return bad;
}

async function openPreset(page, id) {
  await page.evaluate(function (pid) {
    var c = document.querySelector('[data-preset="' + pid + '"]');
    for (var d = c && c.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
  }, id);
}

async function testEqual(browser) {
  section('9. 画面から当てた数値と、Node で同じ当て方をした数値が一致する');
  var P = await open(browser);
  var page = P.page, C = await content(page);
  await page.evaluate(function () { window.__hemo.play(false); });     // 実時間で進まないように止める
  await tab(page, 'presets');

  // ── 9a. 全部の病態の全部の段階 ──
  var badState = [], badNum = [], nLevels = 0, t0 = Date.now();
  for (var i = 0; i < C.presets.length; i++) {
    var p = C.presets[i], levels = Math.max(1, p.levels);
    await openPreset(page, p.id);
    await page.click('[data-preset="' + p.id + '"] .card-pick');
    for (var lv = 0; lv < levels; lv++) {
      if (levels > 1) await page.click('[data-preset="' + p.id + '"] .level-row .segmented .btn:nth-child(' + (lv + 1) + ')');
      var got = await pageMetrics(page);
      var ref = HemoApply.applyPreset(CONTENT_N, HemoApply.newState(), { id: p.id, level: lv });
      var label = p.name + ' 段階 ' + (lv + 1);
      var ds = sameState(got.state, ref);
      if (ds.length) badState.push(label + '：' + ds.slice(0, 4).join('、'));
      badNum = badNum.concat(sameNumbers(label, got.m, nodeMetrics(ref), relaxOf(ref)));
      nLevels++;
      if (P.errors.length) { badNum.push(label + '：エラー ' + P.errors.slice(0, 2).join(' | ')); P.errors.length = 0; }
    }
  }
  check(!badState.length, '病態 ' + C.presets.length + ' 個・' + nLevels + ' 段階で、画面の「いまの状態」が HemoApply.applyPreset と一致する'
    + (badState.length ? '：' + badState.slice(0, 6).join('／') : ''));
  check(!badNum.length, '同じ ' + nLevels + ' 段階で、落ち着いたときの数値が許容の内側で一致する（'
    + ((Date.now() - t0) / 1000).toFixed(0) + ' 秒）' + (badNum.length ? '：' + badNum.slice(0, 8).join('／') : ''));

  // ── 9b. 病態 A → 病態 B で、A の酸素の入力・介入・反射が残らない ──
  var pO2 = C.presets.filter(function (x) { return x.id === 'hemorrhage'; })[0] || C.presets[0];
  var pB = C.presets.filter(function (x) { return x.id !== pO2.id; })[0];
  if (pB) {
    await openPreset(page, pO2.id);
    await page.click('[data-preset="' + pO2.id + '"] .card-pick');
    if (pO2.levels > 1) await page.click('[data-preset="' + pO2.id + '"] .level-row .segmented .btn:nth-child(' + pO2.levels + ')');
    await idle(page);
    await openPreset(page, pB.id);
    await page.click('[data-preset="' + pB.id + '"] .card-pick');
    var afterB = await pageMetrics(page);
    var refB = HemoApply.applyPreset(CONTENT_N, HemoApply.newState(), { id: pB.id });
    var dB = sameState(afterB.state, refB);
    check(!dB.length, '病態 ' + pO2.name + ' → ' + pB.name + 'で、前の病態の酸素の入力・介入・反射が残らない'
      + (dB.length ? '：' + dB.slice(0, 5).join('、') : ''));
    // 数値も、開いた直後からその病態を当てたときと同じ（前の病態の血液の分布・反射の成分が残らない）。
    // 画面は基準の控えから計算を作り直すので、同じ出発点・同じ判定なら同じ数値になる（許容はごく小さく）。
    var P2 = await open(browser);
    await P2.page.evaluate(function () { window.__hemo.play(false); });
    await tab(P2.page, 'presets');
    await openPreset(P2.page, pB.id);
    await P2.page.click('[data-preset="' + pB.id + '"] .card-pick');
    var freshB = await pageMetrics(P2.page);
    await P2.close();
    var badAB = [];
    EQ_KEYS.forEach(function (q) {
      var x = afterB.m[q.key], y = freshB.m[q.key];
      if (!(isFinite(x) && isFinite(y)) || Math.abs(x - y) > Math.max(0.02, 0.002 * Math.abs(y))) {
        badAB.push(q.lab + ' A→B ' + (+x).toFixed(3) + ' / 開いた直後から ' + (+y).toFixed(3));
      }
    });
    check(!badAB.length, '病態 ' + pO2.name + ' → ' + pB.name + 'の数値が、開いた直後から ' + pB.name + 'を当てたときと同じ'
      + (badAB.length ? '：' + badAB.slice(0, 5).join('／') : ''));
  }

  // ── 9c. 「基準に戻す」で、酸素の入力・反射・換気・介入・押した回数がすべて基準に戻る ──
  // 押した直後（進める前）に、数値がもう基準の落ち着いた値になっている（I-2）
  await page.click('#btnReset');
  var just = await page.evaluate(function () {
    var c = window.__hemo.store.cycle || {}, a = window.__hemo.store.avg || {};
    return { map: c.map, co: c.co, hr: c.hr, amap: a.map, aco: a.co, busy: window.__hemo._ui.engine.settling() };
  });
  var baseN = nodeMetrics(HemoApply.newState());
  check(!just.busy && Math.abs(just.map - baseN.map) <= 1 && Math.abs(just.co - baseN.co) <= 0.08 && Math.abs(just.hr - baseN.hr) <= 1
    && Math.abs(just.amap - just.map) < 1e-6,
    '「基準に戻す」を押した直後に、数値が基準の落ち着いた値になっている（平均動脈圧 ' + (+just.map).toFixed(1) + '・心拍出量 ' + (+just.co).toFixed(2)
    + '・心拍数 ' + (+just.hr).toFixed(1) + '／Node ' + baseN.map.toFixed(1) + '・' + baseN.co.toFixed(2) + '・' + baseN.hr.toFixed(1) + '）');
  await idle(page);
  var reset = await pageMetrics(page);
  var base = HemoApply.newState();
  var dR = sameState(reset.state, base);
  check(!dR.length, '「基準に戻す」で、つまみ・酸素の入力・反射・換気・介入・押した回数がすべて基準に戻る'
    + (dR.length ? '：' + dR.slice(0, 6).join('、') : ''));
  var badReset = sameNumbers('基準に戻したあと', reset.m, nodeMetrics(base), 1);
  check(!badReset.length, '「基準に戻す」のあとの数値が、基準の状態を Node で計算した値と一致する'
    + (badReset.length ? '：' + badReset.slice(0, 5).join('／') : ''));

  // ── 9d. 1 回ぶんの介入は、つまみの範囲を超えない ──
  var lim = HemoApply.knobLimits(CONTENT_N);
  var bolusBad = [];
  var bolusList = C.inter.filter(function (x) { return x.kind === 'bolus'; });
  for (var bi = 0; bi < bolusList.length; bi++) {
    var it = bolusList[bi];
    await page.click('#btnReset');
    await idle(page);
    await page.evaluate(function (s) {
      var c = document.querySelector(s);
      for (var d = c && c.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    }, '[data-inter="' + it.id + '"]');
    await page.click('[data-inter="' + it.id + '"] .card-pick');
    await page.click('[data-inter="' + it.id + '"] .card-pick');
    var st2 = await page.evaluate(function () { return JSON.parse(JSON.stringify(window.__hemo._ui.engine.state())); });
    Object.keys(st2.params).forEach(function (k) {
      if (!lim[k] || typeof st2.params[k] !== 'number') return;
      if (st2.params[k] < lim[k][0] - 1e-9 || st2.params[k] > lim[k][1] + 1e-9) {
        bolusBad.push(it.name + '：' + k + ' が ' + st2.params[k] + '（つまみの範囲 ' + lim[k][0] + '〜' + lim[k][1] + '）');
      }
    });
    var refBol = HemoApply.newState();
    HemoApply.applyBolus(CONTENT_N, refBol, it.id, HemoSimN.DEFAULTS);
    HemoApply.applyBolus(CONTENT_N, refBol, it.id, HemoSimN.DEFAULTS);
    var dBol = sameState(st2, refBol);
    if (dBol.length) bolusBad.push(it.name + '：' + dBol.slice(0, 3).join('、'));
  }
  check(!bolusBad.length, '1 回ぶんの介入 ' + bolusList.length + ' 個を 2 回ずつ押しても、つまみの範囲を超えず、Node と同じ状態になる'
    + (bolusBad.length ? '：' + bolusBad.slice(0, 6).join('／') : ''));
  // 心嚢液 0 で「心嚢液を抜く」を 2 回 → 0 のまま・数値は基準のまま
  if (bolusList.some(function (x) { return x.id === 'pericardiocentesis'; })) {
    await page.click('#btnReset');
    await idle(page);
    await page.evaluate(function () {
      var c = document.querySelector('[data-inter="pericardiocentesis"]');
      for (var d = c && c.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    });
    await page.click('[data-inter="pericardiocentesis"] .card-pick');
    await page.click('[data-inter="pericardiocentesis"] .card-pick');
    var pc = await pageMetrics(page);
    var eff = await page.evaluate(function () { return window.__hemo.engine.params().effusion; });
    var badPc = sameNumbers('心嚢液 0 で 2 回抜いたあと', pc.m, nodeMetrics(HemoApply.newState()), 1);
    check(eff === 0 && !badPc.length, '心嚢液 0 で「心嚢液を抜く」を 2 回押しても 0 のままで、数値は基準のまま（心嚢液 ' + eff + ' mL）'
      + (badPc.length ? '：' + badPc.slice(0, 4).join('／') : ''));
  }

  // ── 9e. 全部の症例の全部の段 ──
  var caseBadState = [], caseBadNum = [], nSteps = 0, t1 = Date.now();
  await tab(page, 'cases');
  for (var ci = 0; ci < C.cases.length; ci++) {
    var sc = C.cases[ci], scN = (CONTENT_N.scenarios || []).filter(function (x) { return x.id === sc.id; })[0];
    if (!scN) { caseBadState.push(sc.name + '：Node 側に症例が無い'); continue; }
    await page.click('[data-case-start="' + sc.id + '"]');
    await idle(page);
    // 始まりの状態（「最初の段へ」を押す前に当たっていること）
    var start = await pageMetrics(page);
    var refStart = HemoApply.startState(CONTENT_N, scN);
    var dS = sameState(start.state, refStart);
    if (dS.length) caseBadState.push(sc.name + ' 始まり：' + dS.slice(0, 4).join('、'));
    caseBadNum = caseBadNum.concat(sameNumbers(sc.name + ' 始まり', start.m, nodeMetrics(refStart), relaxOf(refStart)));
    await page.click('#tabpanel-cases [data-act="first"]');
    await idle(page);
    for (var s = 0; s < sc.steps; s++) {
      await page.click('#tabpanel-cases [data-act="show"]');
      var got2 = await pageMetrics(page);
      var ref2 = HemoApply.stateAt(CONTENT_N, scN, s, HemoSimN.DEFAULTS);
      var label2 = sc.name + ' 段 ' + (s + 1);
      var d2 = sameState(got2.state, ref2);
      if (d2.length) caseBadState.push(label2 + '：' + d2.slice(0, 4).join('、'));
      caseBadNum = caseBadNum.concat(sameNumbers(label2, got2.m, nodeMetrics(ref2), relaxOf(ref2)));
      nSteps++;
      if (P.errors.length) { caseBadNum.push(label2 + '：エラー ' + P.errors.slice(0, 2).join(' | ')); P.errors.length = 0; }
      if (s < sc.steps - 1) { await page.click('#tabpanel-cases [data-act="next"]'); await idle(page); }
    }
    // 「前へ」で戻ると、その段の数値に戻る
    if (sc.steps >= 2) {
      await page.click('#tabpanel-cases [data-act="prev"]');
      await idle(page);
      await page.click('#tabpanel-cases [data-act="show"]');
      var back = await pageMetrics(page);
      var refBack = HemoApply.stateAt(CONTENT_N, scN, sc.steps - 2, HemoSimN.DEFAULTS);
      var dBk = sameState(back.state, refBack);
      if (dBk.length) caseBadState.push(sc.name + '「前へ」：' + dBk.slice(0, 4).join('、'));
      caseBadNum = caseBadNum.concat(sameNumbers(sc.name + '「前へ」で戻った段', back.m, nodeMetrics(refBack), relaxOf(refBack)));
    }
    // やめる → 次の症例へ（前の症例の状態が残らないことは、次の始まりの比較で分かる）
    var quit = await page.$('#tabpanel-cases [data-act="quit"]');
    if (quit) { await quit.click(); await idle(page); }
  }
  check(!caseBadState.length, '症例 ' + C.cases.length + ' 本・' + nSteps + ' 段で、画面の「いまの状態」が HemoApply.stateAt と一致する'
    + (caseBadState.length ? '：' + caseBadState.slice(0, 6).join('／') : ''));
  check(!caseBadNum.length, '同じ ' + nSteps + ' 段で、落ち着いたときの数値が許容の内側で一致する（'
    + ((Date.now() - t1) / 1000).toFixed(0) + ' 秒）' + (caseBadNum.length ? '：' + caseBadNum.slice(0, 8).join('／') : ''));

  // ── 9f. 症例をやめたあと、別の症例を始めても前の症例が残らない ──
  if (C.cases.length >= 2) {
    var scA = C.cases[0], scB = C.cases[1];
    await page.click('[data-case-start="' + scA.id + '"]');
    await idle(page);
    await page.click('#tabpanel-cases [data-act="first"]');
    await idle(page);
    await page.click('#tabpanel-cases [data-act="show"]');
    await idle(page);
    await page.click('#tabpanel-cases [data-act="quit"]');
    await idle(page);
    await page.click('[data-case-start="' + scB.id + '"]');
    var st3 = await pageMetrics(page);
    var scBN = (CONTENT_N.scenarios || []).filter(function (x) { return x.id === scB.id; })[0];
    var d3 = sameState(st3.state, HemoApply.startState(CONTENT_N, scBN));
    check(!d3.length, '症例をやめて別の症例を始めると、前の症例の状態が残らない' + (d3.length ? '：' + d3.slice(0, 5).join('、') : ''));
    var quit2 = await page.$('#tabpanel-cases [data-act="quit"]');
    if (quit2) await quit2.click();
  }
  check(!P.errors.length, 'この確認のあいだ、コンソールのエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.close();
  await testEqualCap(browser);
  await testSvTile(browser);
  await testOpenEqualsReset(browser);
}

/* 9g. 上限（cap）つきの介入：アナフィラキシーの重い段にアトロピン「多」を重ねる。
 * 画面の「いまの状態」（cap を含む）と数値が Node と一致し、持ち越し（読み込み直し）のあとも同じ。 */
async function testEqualCap(browser) {
  var C0 = CONTENT_N;
  var pa = (C0.presets || []).filter(function (x) { return x.id === 'anaphylaxis'; })[0];
  var at = (C0.interventions || []).filter(function (x) { return x.id === 'atropine'; })[0];
  if (!pa || !at) { check(false, '9g：アナフィラキシーかアトロピンが内容に無い'); return; }
  var lvP = pa.levels.length - 1, lvA = at.levels.length - 1;
  var P = await open(browser, { init: HOT_INIT });
  var page = P.page;
  await page.evaluate(function () { window.__hemo.play(false); });
  await tab(page, 'presets');
  await openPreset(page, pa.id);
  await page.click('[data-preset="' + pa.id + '"] .card-pick');
  if (pa.levels.length > 1) await page.click('[data-preset="' + pa.id + '"] .level-row .segmented .btn:nth-child(' + (lvP + 1) + ')');
  await idle(page);
  await page.evaluate(function (s) {
    var c = document.querySelector(s);
    for (var d = c && c.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
  }, '[data-inter="' + at.id + '"]');
  await page.click('[data-inter="' + at.id + '"] .segmented .btn:nth-child(' + (lvA + 1) + ')');
  var on = await page.evaluate(function (id) { return document.querySelector('[data-inter="' + id + '"] .card-pick').getAttribute('aria-pressed'); }, at.id);
  if (on !== 'true') await page.click('[data-inter="' + at.id + '"] .card-pick');
  var got = await pageMetrics(page);
  var ref = HemoApply.applyPreset(CONTENT_N, HemoApply.newState(), { id: pa.id, level: lvP });
  HemoApply.setIntervention(CONTENT_N, ref, at.id, lvA, true);
  var label = pa.name + '・' + pa.levels[lvP].label + '＋' + at.name + '・' + at.levels[lvA].label;
  var capOk = got.state.mods && got.state.mods[at.name] && got.state.mods[at.name].cap;
  var simCap = await page.evaluate(function (n) { var m = window.__hemo.engine.mods()[n]; return m && m.cap ? JSON.stringify(m.cap) : null; }, at.name);
  var ds = sameState(got.state, ref);
  check(!ds.length && !!capOk && !!simCap, label + 'で、画面の「いまの状態」と計算の上乗せに上限（cap）が入り、Node と同じ（計算の cap ' + simCap + '）'
    + (ds.length ? '：' + ds.slice(0, 4).join('、') : ''));
  var nm = nodeMetrics(ref);
  var bad = sameNumbers(label, got.m, nm, relaxOf(ref));
  check(!bad.length, label + 'の数値が Node と一致する（心拍数 画面 ' + got.m.hr.toFixed(1) + ' / Node ' + nm.hr.toFixed(1)
    + '・平均動脈圧 ' + got.m.map.toFixed(1) + ' / ' + nm.map.toFixed(1) + '）' + (bad.length ? '：' + bad.slice(0, 4).join('／') : ''));
  // 持ち越し：読み込み直したあとも cap が残り、数値が同じ
  var snap = await page.evaluate(function () { return JSON.stringify(window.__hotSnap()); });
  await page.evaluate(function (s) { sessionStorage.setItem('__hot', s); }, snap);
  await P.ctx.addInitScript(function (s) { window.__hotRaw = s; }, snap);
  await page.reload();
  await page.waitForFunction('window.__hemo && window.__hemo.store && window.__hemo.store.beat');
  await page.evaluate(function () { window.__hemo.play(false); });
  var got2 = await pageMetrics(page);
  var ds2 = sameState(got2.state, ref);
  var bad2 = sameNumbers(label + '（持ち越しのあと）', got2.m, nm, relaxOf(ref));
  check(!ds2.length && !bad2.length, label + 'を持ち越して読み込み直したあとも、状態（cap を含む）と数値が Node と同じ（心拍数 ' + got2.m.hr.toFixed(1) + '）'
    + (ds2.length || bad2.length ? '：' + ds2.concat(bad2).slice(0, 4).join('／') : ''));
  check(!P.errors.length, '9g のあいだ、コンソールのエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.close();
}

/* 9h. 数値の帯の「1 回拍出量」（前へ出る量）× 心拍数 ÷ 1000 が、隣の心拍出量と 3% 以内で合う。
 * 逆流があるときだけ「全部で …」を添える。補助循環は合うかどうかと添え書きを記録する（無理に合わせない）。 */
async function testSvTile(browser) {
  var P = await open(browser), page = P.page;
  await page.evaluate(function () { window.__hemo.play(false); });
  async function read() {
    await idle(page);
    return page.evaluate(function () {
      var ui = window.__hemo._ui, d = window.__hemo.store.disp, T = ui.data.TILES, out = {};
      T.forEach(function (t) { out[t.id] = { get: t.get(d, window.__hemo.store), sub: t.sub ? t.sub(d, window.__hemo.store) : '' }; });
      return { tiles: out, hr: d.hr, co: d.co, svFwd: d.svFwd, svTotal: d.svTotal };
    });
  }
  function fits(r) { return Math.abs(r.hr * r.svFwd / 1000 - r.co) <= 0.03 * r.co; }
  var rows = [], bad = [];
  var base = await read();
  rows.push('基準 ' + base.tiles.sv.get + '「' + base.tiles.sv.sub + '」');
  if (!fits(base) || base.tiles.sv.sub) bad.push('基準：' + JSON.stringify(base));
  var ids = ['mitral-regurg', 'aortic-regurg', 'tricuspid-regurg'];
  await tab(page, 'presets');
  for (var i = 0; i < ids.length; i++) {
    var has = await page.$('[data-preset="' + ids[i] + '"]');
    if (!has) { bad.push(ids[i] + ' が無い'); continue; }
    await openPreset(page, ids[i]);
    await page.click('[data-preset="' + ids[i] + '"] .card-pick');
    var r = await read();
    var hrSv = r.hr * r.svFwd / 1000;
    rows.push(ids[i] + ' 帯 ' + r.tiles.sv.get + '「' + r.tiles.sv.sub + '」 心拍数×前へ ' + hrSv.toFixed(2) + ' / 心拍出量 ' + r.co.toFixed(2));
    if (!fits(r)) bad.push(ids[i] + '：心拍数×1 回拍出量 ' + hrSv.toFixed(2) + ' / 心拍出量 ' + r.co.toFixed(2));
    var diff = Math.abs(r.svTotal - r.svFwd) > 2;
    if (diff !== !!r.tiles.sv.sub) bad.push(ids[i] + '：添え書き「' + r.tiles.sv.sub + '」（差 ' + (r.svTotal - r.svFwd).toFixed(1) + '）');
  }
  console.log('    ' + rows.join('\n    '));
  check(!bad.length, '数値の帯の 1 回拍出量（前へ出る量）× 心拍数が心拍出量と 3% 以内で合い、差があるときだけ「全部で」を添える'
    + (bad.length ? '：' + bad.slice(0, 4).join('／') : ''));
  // 補助循環：合うかどうかを記録する（判定には入れない）
  var assist = await page.evaluate(function () {
    var e = window.__hemo._ui.engine, out = [];
    ['lvad', 'ecmo'].forEach(function (k) {
      if (!e.has(k)) return;
      e.resetAll(); e.set(k, k === 'lvad' ? 3 : 3); e.settleNow();
      window.__hemo._ui.shell.afterBeat();
      var d = window.__hemo.store.disp, t = window.__hemo._ui.data.TILES.filter(function (x) { return x.id === 'sv'; })[0];
      out.push(k + '：帯 ' + t.get(d, window.__hemo.store) + '「' + t.sub(d, window.__hemo.store) + '」 心拍数×前へ ' + (d.hr * d.svFwd / 1000).toFixed(2)
        + ' / 心拍出量 ' + d.co.toFixed(2) + ' / 全身への流量 ' + d.flow.toFixed(2));
    });
    return out;
  });
  console.log('    補助循環（記録のみ）：' + assist.join('／'));
  check(!P.errors.length, '9h のあいだ、コンソールのエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.close();
}

/* 9i. 開いた直後と「基準に戻す」の直後で、数値の帯の文字が全部同じ */
async function testOpenEqualsReset(browser) {
  var P = await open(browser), page = P.page;
  /* 枠ごとに、隠れている枠も含めて比べる（innerText は隠れた枠を含まないので使わない）。
   * 各枠：隠れているか・項目名・値・添え書き・差 */
  async function band() {
    return page.evaluate(function () {
      var r = document.getElementById('readout');
      if (!r) return '';
      return Array.prototype.map.call(r.querySelectorAll('.tile'), function (t) {
        var q = function (sel) { var x = t.querySelector(sel); return x ? x.textContent.replace(/\s+/g, ' ').trim() : ''; };
        return (t.hidden ? '[隠]' : '') + q('.full') + '=' + q('.tile-val .n') + q('.tile-val .unit') + '/' + q('.tile-sub') + '/' + q('.tile-diff');
      }).join(' | ');
    });
  }
  await page.evaluate(function () { window.__hemo.play(false); });
  var a = await band();
  await page.click('#btnReset');
  await idle(page);
  var b = await band();
  check(a.length > 10 && a === b, '開いた直後と「基準に戻す」の直後で、数値の帯の枠ごとの文字が同じ（隠れている枠も含む）' + (a === b ? '（' + a.slice(0, 60) + '…）' : '：開いた直後「' + a + '」／基準に戻した直後「' + b + '」'));
  // 陽圧換気の病態を通ってから基準に戻しても同じ（隠れた脈圧変動の枠に前の値が残らない）
  await page.evaluate(function () { window.__hemo.set('vent', 'ppv'); });
  await page.evaluate(function () { return new Promise(function (r) { window.__hemo._ui.shell.settle(r); }); });
  await idle(page);
  await page.click('#btnReset');
  await idle(page);
  var c = await band();
  check(a === c, '陽圧換気から「基準に戻す」の直後も、枠ごとの文字が開いた直後と同じ' + (a === c ? '' : '：開いた直後「' + a + '」／戻した直後「' + c + '」'));
  await P.close();
}

/* ---------- 10. 内容が指す図の名前とキーの名前（E2E_ONLY=refs） ----------
 * 内容を決め打ちせず走査する。
 *   ・病態・介入・症例の look と、症例の layout に出てくる図の名前が、全部開ける（別名 rv-loop を含む）
 *   ・expect・monotone・watch・moves に出てくるキーが、全部キーの表（ui.data.KEYS）にある
 *   ・病態のカードの札と症例の表に、英字のキーがそのまま出ていない */
async function testRefs(browser) {
  section('10. 内容が指す図の名前とキーの名前');
  var P = await open(browser);
  var page = P.page;
  var r = await page.evaluate(function () {
    var ui = window.__hemo._ui, c = window.HemoContent || {}, views = {}, missKeys = [], badViews = [];
    function scan(o) {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(scan); return; }
      Object.keys(o).forEach(function (k) {
        if (k === 'look') (o[k] || []).forEach(function (x) { views[x && x.view || x] = 1; });
        if (k === 'layout' && Array.isArray(o[k])) o[k].forEach(function (x) { views[x] = 1; });
        scan(o[k]);
      });
    }
    scan(c.presets); scan(c.interventions); scan(c.scenarios);
    Object.keys(views).forEach(function (v) { if (!ui.controls.resolveView(v)) badViews.push(v); });
    ui.data.contentKeys().forEach(function (k) { if (!ui.data.keyInfo(k)) missKeys.push(k); });
    return { views: Object.keys(views), badViews: badViews, keys: ui.data.contentKeys(), missKeys: missKeys };
  });
  note('図の名前 ' + r.views.length + ' 個：' + r.views.join('・') + '／キー ' + r.keys.length + ' 個');
  check(!r.badViews.length, '内容が指す図の名前が全部開ける' + (r.badViews.length ? '：開けない ' + r.badViews.join('・') : ''));
  check(!r.missKeys.length, '内容が使うキーが全部キーの表にある' + (r.missKeys.length ? '：無い ' + r.missKeys.join('・') : ''));
  // 「…を見る」のボタンを全部押して、その図が出る（rv-loop は圧容積ループの右心系）
  await tab(page, 'presets');
  var C = await content(page), lookBad = [], chipBad = [];
  for (var i = 0; i < C.presets.length; i++) {
    var p = C.presets[i];
    await page.evaluate(function (pid) {
      var c = document.querySelector('[data-preset="' + pid + '"]');
      for (var d = c && c.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    }, p.id);
    await page.click('[data-preset="' + p.id + '"] .card-pick');
    await idle(page);
    var res = await page.evaluate(function (pid) {
      var card = document.querySelector('[data-preset="' + pid + '"]'), out = { chips: [], looks: [] };
      Array.prototype.forEach.call(card.querySelectorAll('.chip-txt'), function (x) { out.chips.push(x.textContent); });
      Array.prototype.forEach.call(card.querySelectorAll('[data-look]'), function (b) { out.looks.push(b.dataset.look); });
      return out;
    }, p.id);
    res.chips.forEach(function (t) { if (/^[a-zA-Z]+$/.test(t) || /名前の無い量/.test(t)) chipBad.push(p.name + '：' + t); });
    for (var j = 0; j < res.looks.length; j++) {
      var v = res.looks[j];
      await page.click('[data-preset="' + p.id + '"] [data-look="' + v + '"]');
      await page.waitForTimeout(120);
      var ok = await page.evaluate(function (vid) {
        var ui = window.__hemo._ui, r = ui.controls.resolveView(vid);
        if (!r) return false;
        var shown = ui.panels.list().some(function (q) { return q.viewId === r.view; });
        var o = window.__hemo.store.viewOpts[r.view] || {}, k;
        for (k in (r.opts || {})) if (o[k] !== r.opts[k]) return false;
        return shown;
      }, v);
      if (!ok) lookBad.push(p.name + '：' + v);
    }
  }
  check(!lookBad.length, '病態のカードの「…を見る」で、その図が出る（別名を含む）' + (lookBad.length ? '：' + lookBad.slice(0, 6).join('／') : ''));
  check(!chipBad.length, '病態のカードの札に英字のキーが出ていない' + (chipBad.length ? '：' + chipBad.slice(0, 6).join('／') : ''));
  check(!P.errors.length, 'この確認のあいだ、コンソールのエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.close();
}

/* ---------- 11. 画面に出ている文の点検（E2E_ONLY=texts）
 * 自動テストが通っているのに画面に取り残しが残ったことが続いたので、実際に表示されている文と
 * title・aria-label を機械で調べる。拾うのは、5 つのタブ・病態の全段階・介入のカード・下の引き出し・
 * 説明のダイアログ 5 つ・図ごとの読み方・症例 1 本の全段・「数値から始める」の見本 1 つ。
 * 探すのは (a) 出典の内部の id (b) 英字の内部の名前（語の頭からの camelCase。単位と医学の略語は除く）
 * (c) 強調の記号 (d) TeX の記号 (e) undefined・NaN・[object。 */

var TEXT_UNIT_OK = ['mmHg', 'mL', 'dL', 'cmH', 'kPa', 'mEq', 'mOsm'];
var TEXT_ABBR_OK = ['mPAP', 'mPa', 'pH'];

async function grabTexts(page, src, bag) {
  var got = await page.evaluate(function () {
    Array.prototype.forEach.call(document.querySelectorAll('details'), function (d) { d.open = true; });
    var lines = document.body.innerText.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    var attrs = [];
    Array.prototype.forEach.call(document.querySelectorAll('[title],[aria-label],[placeholder]'), function (e) {
      ['title', 'aria-label', 'placeholder'].forEach(function (a) {
        var v = e.getAttribute(a);
        if (v) attrs.push(v);
      });
    });
    return lines.concat(attrs);
  });
  got.forEach(function (l) { if (!(l in bag)) bag[l] = src; });
}

async function testTexts(browser) {
  section('11. 画面に出ている文に、内部の名前や記号が出ていない');
  var P = await open(browser), page = P.page, C = await content(page);
  var bag = {};
  await grabTexts(page, 'はじめ', bag);
  var tabs = ['knobs', 'presets', 'cases', 'measure', 'oxygen'];
  for (var i = 0; i < tabs.length; i++) {
    if (await page.$('#tab-' + tabs[i])) { await tab(page, tabs[i]); await grabTexts(page, 'タブ ' + tabs[i], bag); }
  }
  // 病態：全段階のカードの文
  await tab(page, 'presets');
  for (var pi = 0; pi < C.presets.length; pi++) {
    var p0 = C.presets[pi], sel = '[data-preset="' + p0.id + '"]';
    await page.evaluate(function (pid) {
      var c = document.querySelector('[data-preset="' + pid + '"]');
      for (var d = c && c.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    }, p0.id);
    for (var lv = 0; lv < Math.max(1, p0.levels); lv++) {
      if (p0.levels > 1) {
        var b = await page.$(sel + ' .segmented .btn:nth-child(' + (lv + 1) + ')');
        if (b) { await b.click(); await page.waitForTimeout(60); }
      }
      await grabTexts(page, '病態 ' + p0.id + ' ' + lv, bag);
    }
  }
  // 介入：カードの文（入れずに読むだけ）
  for (var ii = 0; ii < C.inter.length; ii++) {
    await page.evaluate(function (iid) {
      var c = document.querySelector('[data-inter="' + iid + '"]');
      for (var d = c && c.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    }, C.inter[ii].id);
    await grabTexts(page, '介入 ' + C.inter[ii].id, bag);
  }
  // 下の引き出し（すべての数値・比較・内部の値）
  await page.click('#btnSnap'); await page.waitForTimeout(150);
  var drawers = ['all', 'compare', 'internal'];
  for (var di = 0; di < drawers.length; di++) {
    var t0 = await page.$('[data-drawer-tab="' + drawers[di] + '"]');
    if (!t0) { await page.click('#btnCompare'); await page.waitForTimeout(200); t0 = await page.$('[data-drawer-tab="' + drawers[di] + '"]'); }
    if (t0) { await t0.click(); await page.waitForTimeout(300); await grabTexts(page, '引き出し ' + drawers[di], bag); }
  }
  // 説明のダイアログ 5 つ
  var dlgs = ['使い方', '用語集', '出典の一覧', 'このモデルの限界', '注意書き'];
  for (var ki = 0; ki < dlgs.length; ki++) {
    await page.focus('#btnMore'); await page.keyboard.press('Enter'); await page.waitForTimeout(80);
    await page.click('#moreMenu button.menu-item:has-text("' + dlgs[ki] + '")');
    await page.waitForTimeout(250);
    await grabTexts(page, 'ダイアログ ' + dlgs[ki], bag);
    await page.keyboard.press('Escape'); await page.waitForTimeout(120);
  }
  // 図ごとの読み方
  for (var vi = 0; vi < C.views.length; vi++) {
    await page.selectOption('#panel-view-0', C.views[vi].id).catch(function () {});
    await page.waitForTimeout(250);
    await grabTexts(page, '図 ' + C.views[vi].id, bag);
    var hb = await page.$('#panels .panel:first-child button[title*="読み方"], #panels .panel:first-child button[aria-label*="読み方"]');
    if (hb) {
      await hb.click(); await page.waitForTimeout(300);
      await grabTexts(page, '図の読み方 ' + C.views[vi].id, bag);
      await page.keyboard.press('Escape'); await page.waitForTimeout(120);
    }
  }
  // 症例 1 本の全段
  if (C.cases.length) {
    await tab(page, 'cases');
    await page.click('[data-case-start="' + C.cases[0].id + '"]'); await idle(page);
    await page.click('#tabpanel-cases [data-act="first"]'); await idle(page);
    for (var si = 0; si < C.cases[0].steps; si++) {
      if (await page.$('#tabpanel-cases [data-act="show"]')) { await page.click('#tabpanel-cases [data-act="show"]'); await idle(page); }
      await grabTexts(page, '症例 ' + C.cases[0].id + ' 段 ' + (si + 1), bag);
      await page.click('#tabpanel-cases [data-act="next"]'); await idle(page);
    }
    await grabTexts(page, '症例 ' + C.cases[0].id + ' まとめ', bag);
    var back = await page.$('#tabpanel-cases button:has-text("症例の一覧へ")');
    if (back) { await back.click(); await idle(page); }
  }
  // 「数値から始める」：見本 1 つを合わせた結果まで
  if (C.samples.length) {
    await tab(page, 'measure');
    await page.evaluate(function (id) { window.__hemo._ui.patient.loadSample(id); }, C.samples[0].id);
    await page.waitForTimeout(400);
    await grabTexts(page, '見本の入力 ' + C.samples[0].id, bag);
    await page.click('#btnFit');
    await page.waitForFunction(function () { return !window.__hemo._ui.patient.running(); }, null, { timeout: 180000 }).catch(function () {});
    await page.waitForTimeout(400);
    await grabTexts(page, '見本の結果 ' + C.samples[0].id, bag);
  }

  var lines = Object.keys(bag);
  var idsN = (CONTENT_N.references || []).map(function (r) { return r.id; });
  var hits = { id: [], camel: [], mark: [], tex: [], junk: [] };
  lines.forEach(function (l) {
    idsN.forEach(function (id) {
      if (new RegExp('(^|[^a-z0-9])' + id + '([^a-z0-9]|$)').test(l)) hits.id.push(bag[l] + '：' + l.slice(0, 60));
    });
    var re = /(^|[^A-Za-z])([a-z][a-z0-9]*[A-Z][A-Za-z0-9]*)/g, m;
    while ((m = re.exec(l))) {
      var w = m[2];
      if (TEXT_UNIT_OK.concat(TEXT_ABBR_OK).some(function (a) { return w === a || w.indexOf(a) === 0; })) continue;
      hits.camel.push(bag[l] + '：' + w + '（' + l.slice(0, 50) + '）');
    }
    if (/\*\*|__|`/.test(l)) hits.mark.push(bag[l] + '：' + l.slice(0, 50));
    if (/\^\{|_\{|\\/.test(l)) hits.tex.push(bag[l] + '：' + l.slice(0, 50));
    if (/undefined|NaN|\[object/.test(l)) hits.junk.push(bag[l] + '：' + l.slice(0, 50));
  });
  check(lines.length > 1000, '画面に出ている文を集めた（' + lines.length + ' 行）');
  check(!hits.id.length, '画面の文に出典の内部の id が出ていない' + (hits.id.length ? '：' + hits.id.slice(0, 4).join('／') : ''));
  check(!hits.camel.length, '画面の文に英字の内部の名前が出ていない' + (hits.camel.length ? '：' + hits.camel.slice(0, 4).join('／') : ''));
  check(!hits.mark.length, '画面の文に強調の記号が出ていない' + (hits.mark.length ? '：' + hits.mark.slice(0, 4).join('／') : ''));
  check(!hits.tex.length, '画面の文に TeX の記号が出ていない' + (hits.tex.length ? '：' + hits.tex.slice(0, 4).join('／') : ''));
  check(!hits.junk.length, '画面の文に undefined・NaN・[object が出ていない' + (hits.junk.length ? '：' + hits.junk.slice(0, 4).join('／') : ''));
  check(!P.errors.length, 'この確認のあいだ、コンソールのエラーが無い' + (P.errors.length ? '：' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.close();
}

/* ---------- 走らせる ---------- */

(async function main() {
  var server = await startServer();
  var browser = await chromium.launch();
  try {
    var P = await open(browser);
    var C = await content(P.page);
    console.log('内容：病態 ' + C.presets.length + '・介入 ' + C.inter.length + '・症例 ' + C.cases.length + '・見本 ' + C.samples.length + '・図 ' + C.views.length
      + (SAMPLE ? '（見本の内容を先に読み込み：' + SAMPLE + '）' : '') + (QUICK ? '（短縮）' : ''));
    check(!P.errors.length, '読み込み時にコンソールのエラーが無い' + (P.errors.length ? '：' + P.errors.join(' | ') : ''));
    await P.close();
    if (want('presets')) await testPresets(browser);
    if (want('presets') || want('collapse')) await testCollapse(browser);
    if (want('presets') || want('plane')) await testPlaneNotice(browser);
    if (want('inter')) await testInterventions(browser);
    if (want('cases')) await testCases(browser);
    if (want('cases') || want('caseonce')) await testCaseOnce(browser);
    if (want('patient')) await testPatient(browser, server);
    if (want('views')) await testViews(browser);
    if (want('dialogs')) await testDialogs(browser);
    if (want('widths')) await testWidths(browser);
    if (want('keys')) await testKeyboard(browser);
    if (want('hot')) await testHot(browser);
    if (want('hot')) await testHotSnaps(browser);
    if (want('long')) await testLong(browser);
    if (want('equal')) await testEqual(browser);
    if (want('refs')) await testRefs(browser);
    if (want('texts')) await testTexts(browser);
  } catch (e) {
    console.log('  NG   途中で止まりました：' + (e && e.stack || e));
    failures.push('途中で止まった：' + (e && e.message || e));
  } finally {
    await browser.close();
    await server.stop();
  }
  console.log('\n' + passes + ' 件合格、' + failures.length + ' 件不合格（' + ((Date.now() - T0) / 1000).toFixed(0) + ' 秒）');
  if (failures.length) {
    console.log('不合格：\n  - ' + failures.join('\n  - '));
    process.exit(1);
  }
  console.log('すべて通りました。');
})();
