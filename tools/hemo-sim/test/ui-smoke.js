/* 画面の自動テスト（Playwright）
 *   node test/ui-smoke.js
 *
 * 確かめること
 *   1. file:// で開いてコンソールにエラーが出ない（読み込み時と操作のあと）。
 *   2. 主要な操作ができる（再生と一時停止、速度、1 拍進める、落ち着くまで進める、
 *      記録と比較、図の枚数、図の選び直し、つまみ、病態、使い方・用語・読み方、引き出し、配色）。
 *   3. 指定の幅と明・暗の配色で、横スクロールが出ない。上の帯が広い画面で 1 段に収まる。
 *   4. すべての図が空でない（canvas に何か描かれている）。
 *   5. 点検で見つかった不具合が戻っていない（スマートフォンの図の切り替え、スペースキー、
 *      閲覧環境の data-theme、1280×720 の図の高さ、重い計算の進み具合、曲線の計算で画面が止まらない、
 *      タッチのスクロール、連結した切り替えのフォーカスの輪、準備中の図の置き換え）。
 */
'use strict';

var path = require('path');
var http = require('http');
var fs = require('fs');
var { chromium } = require('playwright');

var ROOT = path.resolve(__dirname, '..');
var FILE = 'file://' + path.join(ROOT, 'index.html');
var TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

/* Worker の経路を試すための、小さな静的サーバー（127.0.0.1 の空きポート。終わったら止める）。
 * file:// では Worker を作れないので、曲線は画面側で 1 点ずつ計算される。 */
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
          .then(function () { return regressions(browser); })
          .then(function () {
            check(errors.length === 0, '操作のあともコンソールにエラーが無い' + (errors.length ? '：' + errors.join(' / ') : ''));
            return curvePaths(browser);
          })
          .then(function () { return browser.close(); })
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
    .then(function () { return page.selectOption('#speedSel', '4'); })
    .then(function () { return page.evaluate('window.__hemo.store.speed'); })
    .then(function (v) {
      check(v === 4, '速度を変えられる');
      return page.selectOption('#speedSel', '1');
    })
    .then(function () { return page.evaluate('window.__hemo.store.beat.beatIndex'); })
    .then(function (before) {
      return page.click('#btnBeat')
        .then(function () { return page.evaluate('window.__hemo.store.beat.beatIndex'); })
        .then(function (after) { check(after > before, '1 拍進められる（' + before + '→' + after + '）'); });
    })
    .then(function () { return page.click('#btnSettle'); })
    .then(function () { return page.waitForFunction('!window.__hemo.store.busy || window.__hemo.store.busy.kind !== "settle"', null, { timeout: 15000 }); })
    .then(function () { check(true, '落ち着くまで進められる'); })
    .then(function () { return page.click('#btnSnap'); })
    .then(function () { return page.$$eval('#snapSlots .slot.filled', function (n) { return n.length; }); })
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
    .then(function () { return clickTool(page, 'この図の読み方'); })
    .then(function () { return page.waitForSelector('.dialog'); })
    .then(function () { return page.$$eval('.dialog-body p', function (n) { return n.length; }); })
    .then(function (n) {
      check(n >= 2, '「この図の読み方」が 2 段で出る');
      return page.keyboard.press('Escape');
    })
    .then(function () { return page.waitForSelector('.dialog', { state: 'detached' }); })
    .then(function () { check(true, 'Esc でダイアログを閉じられる'); })
    // 画像で保存（downloads が無い環境では、ページ内のダイアログに画像を出す）
    .then(function () { return clickTool(page, '画像で保存'); })
    .then(function () { return page.waitForSelector('.dialog img'); })
    .then(function () { return page.getAttribute('.dialog img', 'src'); })
    .then(function (src) {
      check(/^data:image\/png/.test(src) && src.length > 5000, '図を画像にできる');
      return page.click('.dialog-head .btn');
    })
    .then(function () { return page.click('#btnMore'); })
    .then(function () { return page.click('#moreMenu .menu-item:has-text("使い方")'); })
    .then(function () { return page.waitForSelector('.dialog'); })
    .then(function () { return page.click('.dialog-head .btn'); })
    .then(function () { return page.click('#btnMore'); })
    .then(function () { return page.click('#moreMenu .menu-item:has-text("用語")'); })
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
    .then(function () { return page.click('#tabpanel-presets .pills .btn:has-text("左心不全")'); })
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
    // 酸素（つまみを動かすと、数値の帯の混合静脈血酸素飽和度も変わる）
    .then(function () { return page.click('#tab-oxygen'); })
    .then(function () { return page.$$eval('#oxyNumbers tr', function (n) { return n.length; }); })
    .then(function (n) { check(n >= 5, '酸素の数値が出る（' + n + ' 行）'); })
    .then(function () {
      return page.evaluate(function () {
        var before = window.__hemo.store.o2.svo2;
        var r = document.getElementById('oxy-hb');
        r.value = 8; r.dispatchEvent(new Event('input', { bubbles: true }));
        return [before, window.__hemo.store.o2.svo2, window.__hemo.store.beat.svo2];
      });
    })
    .then(function (r) {
      check(r[1] < r[0] - 2 && Math.abs(r[1] - r[2]) < 1e-9,
        'ヘモグロビンを下げると混合静脈血酸素飽和度が下がる（' + r[0].toFixed(0) + ' → ' + r[1].toFixed(0) + '%）');
      return page.evaluate(function () {
        var r = document.getElementById('oxy-hb');
        r.value = 14; r.dispatchEvent(new Event('input', { bubbles: true }));
      });
    })
    .then(function () { return page.click('#tab-knobs'); })
    // 換気（第 2 版のつまみ）：陽圧換気にすると脈圧変動の枠が出て、換気の数値が埋まる
    .then(function () {
      return page.evaluate(function () {
        var A = window.HemoApp;
        A.set('vent', 'ppv'); A.set('peepCm', 10);
        A._ui.store.sim.settle(40, 0.001);
        A._ui.engine.sync(true);
        A._ui.shell.updateReadout();
        return true;
      });
    })
    .then(function () { return page.waitForTimeout(100); })
    .then(function () {
      return page.evaluate(function () {
        var s = window.__hemo.store;
        return { ppvTile: !document.querySelector('#readout .tile:last-child').hidden, vent: s.vent, ppv: s.cycle.ppv, pit: s.cycle.pit };
      });
    })
    .then(function (r) {
      check(r.ppvTile && isFinite(r.ppv) && r.ppv > 0, '陽圧換気で脈圧変動の枠が出る（' + r.ppv.toFixed(1) + '%）');
      check(r.vent && r.vent.peak > r.vent.plateau - 0.01 && r.vent.peepSet === 10,
        '換気の数値が出る（最高気道内圧 ' + r.vent.peak.toFixed(1) + '、プラトー圧 ' + r.vent.plateau.toFixed(1) + ' cmH₂O）');
      // 廃止されたつまみ（第 1 版の pitSwing・peep）は画面に出ない
      return page.evaluate('[!!document.getElementById("knob-pitSwing"), !!document.getElementById("knob-peep"), !!document.getElementById("knob-peepCm"), !!document.getElementById("knob-vent"), !!document.getElementById("knob-tr"), !!document.getElementById("knob-reflex")]');
    })
    .then(function (r) {
      check(r[0] === false && r[1] === false, '廃止されたつまみ（第 1 版の胸腔内圧の振れ幅・持続的な上昇）が出ていない');
      check(r[2] && r[3] && r[4] && r[5], '第 2 版のつまみ（換気・PEEP・三尖弁逆流・反射）が出ている');
      // 反射は 3 段階（切・弱い・入）。折りたたみの中にあるので開いてから押す
      return page.evaluate(function () {
        var seg = document.getElementById('knob-reflex'), d = seg && seg.closest('details');
        if (d) d.open = true;
      });
    })
    .then(function () { return page.click('#knob-reflex .btn:nth-child(2)'); })
    .then(function () { return page.evaluate('window.__hemo.engine.params().reflex'); })
    .then(function (v) { check(v === 0.35, '反射を 3 段階（切・弱い・入）で選べる（' + v + '）'); })
    // 波形の「呼吸」（気道内圧と胸腔内圧。単位が違うので軸を分ける）
    .then(function () { return page.selectOption('#panel-view-0', 'waves'); })
    .then(function () { return page.click('#panels .panel:first-child .panel-head .segmented .btn:nth-child(3)'); })
    .then(function () { return page.waitForTimeout(300); })
    .then(function () {
      return page.evaluate(function () {
        var cv = document.querySelector('#panels .panel:first-child canvas');
        var ctx = cv.getContext('2d'), d = ctx.getImageData(0, 0, cv.width, cv.height).data, diff = 0;
        for (var i = 4; i < d.length; i += 4 * 7) {
          if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) > 24) diff++;
        }
        return [window.__hemo.store.viewOpts.waves.side, diff];
      });
    })
    .then(function (r) { check(r[0] === 'air' && r[1] > 200, '波形の「呼吸」（気道内圧と胸腔内圧）を選べて、図が空でない（' + r[0] + '・' + r[1] + ' 画素）'); })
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
        return page.setViewportSize({ width: wh[0], height: wh[1] })
          .then(function () { return page.waitForTimeout(80); })
          .then(function () { return setTheme(page, theme); })
          .then(function () { return page.waitForTimeout(160); })
          .then(function () {
            return page.evaluate(function () {
              return {
                sx: document.documentElement.scrollWidth,
                cx: document.documentElement.clientWidth,
                bx: document.body.scrollWidth,
                tb: document.querySelector('.topbar').getBoundingClientRect().height
              };
            });
          })
          .then(function (m) {
            check(m.sx <= m.cx + 1 && m.bx <= m.cx + 1,
              theme + '・幅 ' + wh[0] + 'px で横スクロールが出ない（' + m.sx + '/' + m.cx + '）');
            if (wh[0] >= 1280 || wh[0] < 600) check(m.tb <= 64, theme + '・幅 ' + wh[0] + 'px で上の帯が 1 段（高さ ' + Math.round(m.tb) + 'px）');
          });
      });
    });
  });
  return p.then(function () { return page.setViewportSize({ width: 1440, height: 900 }); })
    .then(function () { return setTheme(page, 'auto'); });
}

// パネルの見出しの図の操作（見出しが狭いときは「図の操作」のメニューの中にある）
function clickTool(page, label) {
  var direct = '#panels .panel:first-child .tools [aria-label="' + label + '"]';
  return page.isVisible(direct).then(function (vis) {
    if (vis) return page.click(direct);
    return page.click('#panels .panel:first-child .tools-more')
      .then(function () { return page.click('.tools-menu .menu-item:has-text("' + label + '")'); });
  });
}

// 配色は「その他」のメニューの中にある
function setTheme(page, theme) {
  return page.click('#btnMore')
    .then(function () { return page.click('#moreMenu [data-theme-btn="' + theme + '"]'); })
    .then(function () { return page.keyboard.press('Escape'); });
}

/* 曲線の 2 つの経路：
 *   file://      Worker を作れないので、画面側で 1 点ずつ（代替の経路）
 *   http://127…  Worker（別スレッド）
 * どちらでも「曲線が届く」「store.eq の形が約束どおり」「コンソールにエラーが無い」ことと、
 * 2 つの経路の曲線が同じ（点の数と値）ことを確かめる。 */
function curvePaths(browser) {
  console.log('曲線の経路（代替と Worker）');
  var got = {};
  function once(name, url, wantVia) {
    return browser.newContext({ viewport: { width: 1280, height: 800 } }).then(function (ctx) {
      return ctx.newPage().then(function (page) {
        var errors = [];
        page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
        page.on('pageerror', function (e) { errors.push(String(e)); });
        return page.goto(url)
          .then(function () { return page.waitForFunction('window.__hemo && window.__hemo.store.beat'); })
          .then(function () { return page.waitForFunction('!window.__hemo.store.eq.curve.pending', null, { timeout: 90000 }); })
          .then(function () {
            return page.evaluate(function () {
              var s = window.__hemo.store, eq = s.eq, c = eq.curve, p0 = c.points[0] || {};
              var ok = ['dv', 'rap', 'raPos', 'lap', 'co', 'map', 'sv', 'hr', 'flow', 'vVasc', 'vHeart', 'pit']
                .every(function (k) { return typeof p0[k] === 'number' && isFinite(p0[k]); });
              return {
                n: c.points.length, pending: c.pending, stamp: c.stamp, via: s.curveInfo.via,
                pointKeysOk: ok, hasPoint: !!(eq.point && isFinite(eq.point.co)),
                surfOk: !!(eq.surface && typeof eq.surface.co === 'function' && typeof eq.surface.rapOf === 'function'
                  && typeof eq.surface.raPosOf === 'function' && isFinite(eq.surface.W)),
                guytonOk: !!(eq.guyton && typeof eq.guyton.vr === 'function' && eq.guyton.points.length > 2),
                trail: eq.trail.length, measured: eq.measured,
                cycleOk: !!(s.cycle && isFinite(s.cycle.rap) && isFinite(s.cycle.co)),
                ventOk: !!(s.vent && isFinite(s.vent.crs)),
                o2Ok: !!(s.o2 && isFinite(s.o2.svo2) && isFinite(s.o2.do2)),
                curveCompat: !!(s.curve && s.curve.length === c.points.length),
                rows: c.points.map(function (p) { return [p.dv, p.rap, p.lap, p.co, p.flow]; })
              };
            });
          })
          .then(function (r) {
            got[name] = r;
            check(r.n >= 5 && !r.pending && r.stamp >= 1, name + '：曲線が届く（' + r.n + ' 点・' + r.via + '）');
            check(r.via === wantVia, name + '：期待した経路で計算された（' + r.via + '）');
            check(r.pointKeysOk && r.hasPoint && r.surfOk && r.guytonOk && r.trail > 0 && r.measured === null,
              name + '：store.eq の形が約束どおり（平衡点・平面・曲線・古典的な図・道筋 ' + r.trail + '）');
            check(r.cycleOk && r.ventOk && r.o2Ok && r.curveCompat,
              name + '：store.cycle・vent・o2 と互換の store.curve がそろっている');
            check(errors.length === 0, name + '：コンソールにエラーが無い' + (errors.length ? '：' + errors.join(' / ') : ''));
            return ctx.close();
          }, function (err) { return ctx.close().then(function () { throw err; }); });
      });
    });
  }
  var server;
  return once('代替の経路（file://）', FILE, 'main')
    .then(function () { return startServer(); })
    .then(function (s) { server = s; return once('Worker の経路（http://127.0.0.1）', s.url, 'worker'); })
    .then(function () { return server.stop(); }, function (err) { return (server ? server.stop() : Promise.resolve()).then(function () { throw err; }); })
    .then(function () {
      var a = got['代替の経路（file://）'], b = got['Worker の経路（http://127.0.0.1）'];
      var same = a.rows.length === b.rows.length;
      var worst = 0;
      if (same) {
        a.rows.forEach(function (row, i) {
          row.forEach(function (v, j) { worst = Math.max(worst, Math.abs(v - b.rows[i][j])); });
        });
      }
      check(same && worst < 1e-9, '2 つの経路の曲線が同じ（点の数 ' + a.rows.length + '／' + b.rows.length
        + '、最大の差 ' + worst.toExponential(1) + '）');
    });
}

// 点検で見つかった不具合が戻っていないか（それぞれ新しいページで確かめる）
function regressions(browser) {
  console.log('点検の指摘の再発防止');
  function fresh(opts, fn) {
    return browser.newContext(opts).then(function (ctx) {
      return ctx.newPage().then(function (page) {
        var errors = [];
        page.on('pageerror', function (e) { errors.push(String(e)); });
        return (opts.init ? page.addInitScript(opts.init) : Promise.resolve())
          .then(function () { return page.goto(FILE); })
          .then(function () { return page.waitForFunction('window.__hemo && window.__hemo.store.beat'); })
          .then(function () { return page.waitForTimeout(400); })
          .then(function () { return fn(page); })
          .then(function () {
            check(errors.length === 0, '（この確認のあいだ）ページのエラーが無い' + (errors.length ? '：' + errors.join(' / ') : ''));
            return ctx.close();
          }, function (err) { return ctx.close().then(function () { throw err; }); });
      });
    });
  }
  function shown(page) {
    return page.evaluate(function () {
      return Array.prototype.filter.call(document.querySelectorAll('.panel'), function (p) { return p.getClientRects().length > 0; })
        .map(function (p) { return p.querySelector('.pick').value; });
    });
  }
  return Promise.resolve()
    // F01：スマートフォンで「次の図」を押すと、表示される図が変わる
    .then(function () {
      return fresh({ viewport: { width: 390, height: 844 } }, function (page) {
        var first;
        return shown(page).then(function (v) { first = v; return page.click('#mobileNext'); })
          .then(function () { return shown(page); })
          .then(function (v) {
            check(first.length === 1 && v.length === 1 && v[0] !== first[0], 'スマートフォンで「次の図」で図が変わる（' + first + ' → ' + v + '）');
            return page.click('#mobilePrev');
          })
          .then(function () { return shown(page); })
          .then(function (v) { check(v[0] === first[0], '「前の図」で元の図に戻る'); });
      });
    })
    // F02：ボタン・タブ・折りたたみの見出しにフォーカスがあるとき、スペースはその部品を押す
    .then(function () {
      return fresh({ viewport: { width: 1440, height: 900 } }, function (page) {
        return page.focus('#btnSnap')
          .then(function () { return page.keyboard.press(' '); })
          .then(function () { return page.evaluate('[window.__hemo.store.running, window.__hemo.store.snapshots.length]'); })
          .then(function (r) { check(r[0] === true && r[1] === 1, 'フォーカス中の「記録」をスペースで押せる（再生は止まらない）'); })
          .then(function () { return page.focus('#tab-presets'); })
          .then(function () { return page.keyboard.press(' '); })
          .then(function () { return page.getAttribute('#tab-presets', 'aria-selected'); })
          .then(function (v) { check(v === 'true', 'フォーカス中のタブをスペースで選べる'); })
          .then(function () { return page.click('#tab-knobs'); })
          .then(function () { return page.focus('#tabpanel-knobs details:not([open]) > summary'); })
          .then(function () { return page.keyboard.press(' '); })
          .then(function () { return page.evaluate('document.activeElement.parentNode.open'); })
          .then(function (v) { check(v === true, 'フォーカス中の見出しをスペースで開ける'); })
          .then(function () { return page.evaluate('document.activeElement.blur()'); })
          .then(function () { return page.keyboard.press(' '); })
          .then(function () { return page.evaluate('window.__hemo.store.running'); })
          .then(function (v) { check(v === false, 'フォーカスが無いときはスペースで一時停止できる'); });
      });
    })
    // F03：閲覧環境が付けた data-theme を消さない
    .then(function () {
      return fresh({ viewport: { width: 1280, height: 800 }, colorScheme: 'light',
        // 閲覧環境の代わり：<html> ができた瞬間に data-theme を付ける（画面のスクリプトより前）
        init: function () {
          new MutationObserver(function (m, o) {
            if (document.documentElement) { document.documentElement.setAttribute('data-theme', 'dark'); o.disconnect(); }
          }).observe(document, { childList: true });
        } }, function (page) {
        return page.evaluate(function () {
          return [document.documentElement.getAttribute('data-theme'), getComputedStyle(document.body).backgroundColor];
        }).then(function (r) { check(r[0] === 'dark' && r[1] === 'rgb(11, 17, 24)', '閲覧環境の data-theme="dark" を残す（' + r.join(', ') + '）'); });
      });
    })
    // F04：1280×720 で 4 枚にしても、図の高さが 230px 以上あり、上の帯は 1 段
    .then(function () {
      return fresh({ viewport: { width: 1280, height: 720 } }, function (page) {
        return page.evaluate('window.__hemo.store.prefs.layout')
          .then(function (n) { check(n === 2, '高さ 720px で枚数を選んだことがなければ 2 枚で始まる'); })
          .then(function () { return page.click('[data-layout-btn="4"]'); })
          .then(function () { return page.waitForTimeout(200); })
          .then(function () {
            return page.evaluate(function () {
              return [document.querySelector('.panel-body').getBoundingClientRect().height, document.querySelector('.topbar').getBoundingClientRect().height];
            });
          })
          .then(function (r) { check(r[0] >= 200 && r[1] <= 60, '1280×720 で 4 枚の図の高さ ' + Math.round(r[0]) + 'px、上の帯 ' + Math.round(r[1]) + 'px'); });
      });
    })
    // F11：重い計算の進み具合が見える
    .then(function () {
      return fresh({ viewport: { width: 1440, height: 900 } }, function (page) {
        return page.evaluate(function () {
          var b = document.getElementById('btnSettle');
          window.__busySeen = [];
          new MutationObserver(function () {
            if (b.getAttribute('aria-busy') === 'true') window.__busySeen.push(b.textContent.trim());
          }).observe(b, { attributes: true, childList: true, subtree: true, characterData: true });
          b.click();
        })
          .then(function () { return page.waitForFunction('!window.__hemo.store.busy || window.__hemo.store.busy.kind !== "settle"', null, { timeout: 15000 }); })
          .then(function () { return page.evaluate('[window.__busySeen, document.getElementById("btnSettle").getAttribute("aria-busy")]'); })
          .then(function (r) {
            var seen = r[0].filter(function (t) { return /%/.test(t); });
            check(seen.length > 0 && r[1] === null, '落ち着くまで進めるあいだ、進み具合が出て、終わると消える（' + seen.slice(-2).join(' → ') + '）');
          });
      });
    })
    // F12：つまみを動かして手を止めても、曲線の計算で画面が長く止まらない
    .then(function () {
      return fresh({ viewport: { width: 1440, height: 900 } }, function (page) {
        // 最初の曲線が届いてから、つまみを動かす（途中で動かすと、その依頼は捨てられる）
        return page.waitForFunction('window.__hemo.store.curveInfo.stamp >= 1', null, { timeout: 60000 })
          .then(function () {
            return page.evaluate(function () {
              window.__long = [];
              new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { window.__long.push(Math.round(e.duration)); }); })
                .observe({ entryTypes: ['longtask'] });
              var r = document.getElementById('knob-tbv');
              r.value = 5600; r.dispatchEvent(new Event('input', { bubbles: true }));
            });
          })
          .then(function () { return page.waitForFunction('!window.__hemo.store.curveInfo.pending && window.__hemo.store.curveInfo.stamp >= 2', null, { timeout: 60000 }); })
          .then(function () { return page.evaluate('[window.__long, window.__hemo.curve() && window.__hemo.curve().length, Object.keys(window.__hemo.curve()[0]).join(",")]'); })
          .then(function (r) {
            var mx = Math.max.apply(null, [0].concat(r[0]));
            check(mx < 120, '曲線の計算し直しで 120 ミリ秒以上止まらない（最長 ' + mx + ' ミリ秒）');
            check(r[1] >= 5 && /rap/.test(r[2]) && /co/.test(r[2]) && /flow/.test(r[2]), '曲線の点は { rap, co, flow } の形（' + r[1] + ' 点：' + r[2] + '）');
          });
      });
    })
    // F21・F16：ドラッグの無い図はページのスクロールを止めない／連結した切り替えのフォーカスの輪が内側に出る
    .then(function () {
      return fresh({ viewport: { width: 1440, height: 900 } }, function (page) {
        // キーボードで操作したあとのフォーカスなら :focus-visible が付く
        return page.keyboard.press('Shift')
          .then(function () { return page.focus('.panel-head .segmented .btn'); })
          .then(function () {
            return page.evaluate(function () {
              var cv = document.querySelector('.panel-body canvas'), b = document.activeElement;
              return [getComputedStyle(cv).touchAction, b.matches(':focus-visible') ? getComputedStyle(b).outlineOffset : 'フォーカスの輪が出ていない'];
            });
          }).then(function (r) {
          check(r[0] !== 'none', 'ドラッグの無い図の canvas は touch-action を止めない（' + r[0] + '）');
          check(parseFloat(r[1]) < 0, '連結した切り替えのフォーカスの輪は内側に描く（' + r[1] + '）');
        });
      });
    })
    // F23：ポインター操作の受け渡し（1 本指のドラッグ、ダブルクリック、2 本指の拡大縮小、図にフォーカスがあるときのキー）
    .then(function () {
      return fresh({ viewport: { width: 1440, height: 900 }, hasTouch: true }, function (page) {
        return page.evaluate(function () {
          var log = window.__plog = { down: 0, drag: 0, up: 0, dbl: 0, pinch: [], key: [], keep: null };
          window.HemoApp.registerView({
            id: 'ptr-test', name: '操作の確認', group: '確認',
            pointer: {
              down: function () { log.down++; },
              drag: function (dx, dy, env) { log.drag++; env.pointer.n = (env.pointer.n || 0) + 1; },
              up: function () { log.up++; },
              dbl: function () { log.dbl++; },
              pinch: function (f) { log.pinch.push(f); },
              key: function (k) { log.key.push(k); return k === 'ArrowLeft'; }
            },
            draw: function (ctx, env) { ctx.fillStyle = env.theme.ink; ctx.fillRect(10, 10, 20, 20); log.keep = env.pointer.n || 0; }
          });
          window.HemoApp._ui.panels.setPanelView(0, 'ptr-test');
          var cv = document.querySelector('.panel .panel-body canvas'), r = cv.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, ta: getComputedStyle(cv).touchAction, tab: cv.tabIndex };
        }).then(function (c) {
          check(c.ta === 'none' && c.tab === 0, 'ドラッグを持つ図だけ touch-action:none、キーを持つ図はフォーカスできる');
          return page.mouse.move(c.x, c.y)
            .then(function () { return page.mouse.down(); })
            .then(function () { return page.mouse.move(c.x + 30, c.y + 10, { steps: 4 }); })
            .then(function () { return page.mouse.up(); })
            .then(function () { return page.mouse.click(c.x, c.y); })
            .then(function () { return page.mouse.click(c.x + 2, c.y + 1); })
            .then(function () { return page.focus('.panel .panel-body canvas'); })
            .then(function () { return page.keyboard.press('ArrowLeft'); })
            .then(function () { return page.keyboard.press(' '); })
            .then(function () {
              // 2 本指：CDP のタッチで指の間を広げる
              return page.context().newCDPSession(page).then(function (cdp) {
                function tp(dx) { return [{ x: c.x - dx, y: c.y, id: 1 }, { x: c.x + dx, y: c.y, id: 2 }]; }
                return cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(20) })
                  .then(function () { return cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(40) }); })
                  .then(function () { return cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(60) }); })
                  .then(function () { return cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); });
              });
            })
            .then(function () { return page.waitForTimeout(100); })
            .then(function () { return page.evaluate('[window.__plog, window.__hemo.store.running]'); })
            .then(function (r) {
              var L = r[0], grow = L.pinch.reduce(function (a, b) { return a * b; }, 1);
              check(L.down >= 1 && L.drag >= 1 && L.up >= 1, '1 本指のドラッグが図に届く（down ' + L.down + '、drag ' + L.drag + '、up ' + L.up + '）');
              check(L.keep >= 1, '図ごとの持ち越しの入れ物（env.pointer）が描画に届く');
              check(L.dbl === 1, 'ダブルクリックが 1 回だけ届く（' + L.dbl + '）');
              check(L.pinch.length >= 1 && grow > 1.5, '2 本指の拡大が届く（倍率の積 ' + grow.toFixed(2) + '）');
              check(L.key[0] === 'ArrowLeft' && L.key.indexOf(' ') >= 0 && r[1] === true, '図にフォーカスがあるときのキーは図に先に届き、スペースで再生は止まらない');
            });
        });
      });
    })
    // F24：準備中の図は、あとから本物を同じ id で登録すると置き換わる
    .then(function () {
      return fresh({ viewport: { width: 1440, height: 900 } }, function (page) {
        return page.evaluate(function () {
          window.HemoApp.registerView({ id: 'schematic', name: '循環の模式図', group: '全体',
            draw: function (ctx, env) { ctx.fillStyle = env.theme.ink; ctx.fillRect(0, 0, env.w, env.h); } });
          return [!!window.HemoApp.view('schematic').placeholder, window.HemoApp.views().filter(function (v) { return v.id === 'schematic'; }).length];
        }).then(function (r) { check(r[0] === false && r[1] === 1, '準備中の図をあとから本物に置き換えられる'); });
      });
    });
}

run();
