/* 画面の自動テスト（Playwright）
 *   node test/ui-smoke.js
 *
 * 確かめること
 *   1. file:// で開いてコンソールにエラーが出ない（読み込み時と操作のあと）。
 *   2. 主要な操作ができる（再生と一時停止、速度、1 拍進める、落ち着くまで進める、
 *      記録と比較、図の枚数、図の選び直し、つまみ、病態、使い方・用語・読み方、引き出し、配色）。
 *   3. 指定の幅と明・暗の配色で、横スクロールが出ない。
 *   4. すべての図が空でない（canvas に何か描かれている）。
 */
'use strict';

var path = require('path');
var { chromium } = require('playwright');

var FILE = 'file://' + path.resolve(__dirname, '..', 'index.html');
var WIDTHS = [[1920, 1080], [1440, 900], [1280, 800], [1024, 768], [768, 1024], [390, 844], [360, 740]];

var failures = [];
function check(ok, what) {
  if (ok) console.log('  ok   ' + what);
  else { console.log('  NG   ' + what); failures.push(what); }
}

function run() {
  return chromium.launch().then(function (browser) {
    return browser.newContext({ viewport: { width: 1440, height: 900 } }).then(function (ctx) {
      return ctx.newPage().then(function (page) {
        var errors = [];
        page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
        page.on('pageerror', function (e) { errors.push(String(e)); });

        return page.goto(FILE)
          .then(function () { return page.waitForFunction('window.__hemo && window.__hemo.store.beat'); })
          .then(function () { return page.waitForTimeout(700); })
          .then(function () {
            console.log('読み込み');
            check(errors.length === 0, 'コンソールにエラーが無い' + (errors.length ? '：' + errors.join(' / ') : ''));
            return page.$$eval('.panel', function (ns) { return ns.length; });
          })
          .then(function (n) {
            check(n === 4, 'パネルが 4 枚ある（' + n + '）');
            return canvasInk(page);
          })
          .then(function (inked) {
            check(inked.every(Boolean), 'すべての図が空でない（' + inked.join(',') + '）');
            return operations(page, errors);
          })
          .then(function () { return layouts(page); })
          .then(function () {
            check(errors.length === 0, '操作のあともコンソールにエラーが無い' + (errors.length ? '：' + errors.join(' / ') : ''));
            return browser.close();
          })
          .then(function () {
            if (failures.length) {
              console.log('\n失敗 ' + failures.length + ' 件');
              process.exitCode = 1;
            } else {
              console.log('\nすべて通りました。');
            }
          });
      });
    }).catch(function (err) {
      console.error(err);
      process.exitCode = 1;
      return browser.close();
    });
  });
}

// canvas に何か描かれているか（地の色以外の画素があるか）
function canvasInk(page) {
  return page.$$eval('.panel-body canvas', function (list) {
    return list.map(function (cv) {
      var ctx = cv.getContext('2d');
      var d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      var first = [d[0], d[1], d[2]], diff = 0;
      for (var i = 4; i < d.length; i += 4 * 7) {
        if (Math.abs(d[i] - first[0]) + Math.abs(d[i + 1] - first[1]) + Math.abs(d[i + 2] - first[2]) > 24) diff++;
        if (diff > 200) return true;
      }
      return false;
    });
  });
}

function operations(page, errors) {
  console.log('操作');
  return page.click('#btnRun')
    .then(function () { return page.getAttribute('#btnRun', 'aria-pressed'); })
    .then(function (v) {
      check(v === 'false', '一時停止できる');
      return page.click('#btnRun');
    })
    .then(function () { return page.click('[data-speed="4"]'); })
    .then(function () { return page.getAttribute('[data-speed="4"]', 'aria-pressed'); })
    .then(function (v) {
      check(v === 'true', '速度を変えられる');
      return page.click('[data-speed="1"]');
    })
    .then(function () { return page.evaluate('window.__hemo.store.beat.beatIndex'); })
    .then(function (before) {
      return page.click('#btnBeat')
        .then(function () { return page.evaluate('window.__hemo.store.beat.beatIndex'); })
        .then(function (after) { check(after > before, '1 拍進められる（' + before + '→' + after + '）'); });
    })
    .then(function () { return page.click('#btnSettle'); })
    .then(function () { return page.waitForFunction('!window.__hemo.store.busy', null, { timeout: 15000 }); })
    .then(function () { check(true, '落ち着くまで進められる'); })
    .then(function () { return page.click('#btnSnap'); })
    .then(function () { return page.$$eval('.snap-chip', function (n) { return n.length; }); })
    .then(function (n) { check(n === 1, '記録できる'); })
    .then(function () { return page.click('#btnCompare'); })
    .then(function () { return page.$$eval('#drawerBody table', function (n) { return n.length; }); })
    .then(function (n) { check(n >= 1, '記録の比較表が出る'); })
    .then(function () { return page.click('[data-drawer-tab="all"]'); })
    .then(function () { return page.$$eval('#drawerBody table', function (n) { return n.length; }); })
    .then(function (n) { check(n >= 3, 'すべての数値が出る（表 ' + n + '）'); })
    .then(function () { return page.click('[data-drawer-tab="internal"]'); })
    .then(function () { return page.$$eval('#drawerBody table tr', function (n) { return n.length; }); })
    .then(function (n) { check(n >= 10, '内部の値が出る（' + n + ' 行）'); })
    .then(function () { return page.click('[data-layout-btn="1"]'); })
    .then(function () { return page.$$eval('.panel', function (n) { return n.length; }); })
    .then(function (n) {
      check(n === 1, '図を 1 枚にできる');
      return page.click('[data-layout-btn="4"]');
    })
    .then(function () { return page.selectOption('#panel-view-1', 'guyton2d'); })
    .then(function () { return page.inputValue('#panel-view-1'); })
    .then(function (v) { check(v === 'guyton2d', 'パネルの図を選び直せる'); })
    .then(function () { return page.selectOption('#panel-view-1', 'oxygen'); })
    .then(function () { return page.waitForTimeout(400); })
    .then(function () { return page.$$eval('.panel-body .dom-view table tr', function (n) { return n.length; }); })
    .then(function (n) { check(n >= 5, 'DOM で作る図（酸素の需給）が出る'); })
    .then(function () { return page.selectOption('#panel-view-1', 'eq3d'); })
    // 図ごとの小さな操作（左心系・右心系）
    .then(function () { return page.click('#panels .panel:first-child .panel-head .segmented .btn:nth-child(2)'); })
    .then(function () { check(true, '図ごとの小さな操作ができる'); })
    // この図の読み方
    .then(function () { return page.click('#panels .panel:first-child [aria-label="この図の読み方"]'); })
    .then(function () { return page.waitForSelector('.dialog'); })
    .then(function () { return page.$$eval('.dialog-body p', function (n) { return n.length; }); })
    .then(function (n) {
      check(n >= 2, '「この図の読み方」が 2 段で出る');
      return page.keyboard.press('Escape');
    })
    .then(function () { return page.waitForSelector('.dialog', { state: 'detached' }); })
    .then(function () { check(true, 'Esc でダイアログを閉じられる'); })
    // 画像で保存（downloads が無い環境では、ページ内のダイアログに画像を出す）
    .then(function () { return page.click('#panels .panel:first-child [aria-label="画像で保存"]'); })
    .then(function () { return page.waitForSelector('.dialog img'); })
    .then(function () { return page.getAttribute('.dialog img', 'src'); })
    .then(function (src) {
      check(/^data:image\/png/.test(src) && src.length > 5000, '図を画像にできる');
      return page.click('.dialog-head .btn');
    })
    .then(function () { return page.click('#btnHelp'); })
    .then(function () { return page.waitForSelector('.dialog'); })
    .then(function () { return page.click('.dialog-head .btn'); })
    .then(function () { return page.click('#btnGlossary'); })
    .then(function () { return page.waitForSelector('.dialog'); })
    .then(function () { return page.click('.dialog-head .btn'); })
    .then(function () { check(true, '使い方と用語が開く'); })
    // つまみ
    .then(function () {
      return page.evaluate(function () {
        var r = document.getElementById('knob-hr');
        r.value = 120;
        r.dispatchEvent(new Event('input', { bubbles: true }));
      });
    })
    .then(function () { return page.evaluate('window.__hemo.engine.params().hr'); })
    .then(function (hr) { check(hr === 120, 'つまみで値を変えられる（心拍数 ' + hr + '）'); })
    // 病態と介入
    .then(function () { return page.click('#tab-presets'); })
    .then(function () { return page.click('#tabpanel-presets .pills .btn:nth-child(6)'); })
    .then(function () { return page.textContent('#stateName'); })
    .then(function (name) { check(/左心不全/.test(name), '病態を当てられる（' + name + '）'); })
    .then(function () { return page.click('#drugs .btn:first-child'); })
    .then(function () { return page.textContent('#stateName'); })
    .then(function (name) { check(/ノルアドレナリン/.test(name), '介入を重ねられる（' + name + '）'); })
    // 数値から始める
    .then(function () { return page.click('#tab-measure'); })
    .then(function () { return page.click('#tabpanel-measure .pills .btn:first-child'); })
    .then(function () { return page.click('#tabpanel-measure .btn:not(.small)'); })
    .then(function () { return page.waitForTimeout(200); })
    .then(function () { return page.$$eval('#measureOut details', function (n) { return n.length; }); })
    .then(function (n) { check(n >= 2, '数値から推定した量と、その求め方が出る（' + n + ' 件）'); })
    // 酸素
    .then(function () { return page.click('#tab-oxygen'); })
    .then(function () { return page.$$eval('#oxyNumbers tr', function (n) { return n.length; }); })
    .then(function (n) { check(n >= 5, '酸素の数値が出る'); })
    .then(function () { return page.click('#tab-knobs'); })
    .then(function () { return page.click('#btnReset'); })
    .then(function () { return page.textContent('#stateName'); })
    .then(function (name) { check(name.indexOf('正常') === 0, '基準に戻せる（' + name + '）'); });
}

function layouts(page) {
  console.log('幅と配色');
  var p = Promise.resolve();
  ['light', 'dark'].forEach(function (theme) {
    WIDTHS.forEach(function (wh) {
      p = p.then(function () {
        return page.click('[data-theme-btn="' + theme + '"]')
          .then(function () { return page.setViewportSize({ width: wh[0], height: wh[1] }); })
          .then(function () { return page.waitForTimeout(160); })
          .then(function () {
            return page.evaluate(function () {
              return {
                sx: document.documentElement.scrollWidth,
                cx: document.documentElement.clientWidth,
                bx: document.body.scrollWidth
              };
            });
          })
          .then(function (m) {
            check(m.sx <= m.cx + 1 && m.bx <= m.cx + 1,
              theme + '・幅 ' + wh[0] + 'px で横スクロールが出ない（' + m.sx + '/' + m.cx + '）');
          });
      });
    });
  });
  return p.then(function () { return page.click('[data-theme-btn="auto"]'); });
}

run();
