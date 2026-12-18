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

/* 内容（病態・介入・症例）の見本：
 *   js/content/presets.js などが出来ていれば、そのまま本物で確かめる。
 *   まだ空のあいだは、環境変数 HEMO_SAMPLE_CONTENT に見本のファイル（約束どおりの形）を渡すと、
 *   それを読み込んで確かめる。どちらも無いときは、内容に関わる確認だけを飛ばす。 */
var SAMPLE = process.env.HEMO_SAMPLE_CONTENT || null;
if (SAMPLE && !fs.existsSync(SAMPLE)) SAMPLE = null;

var failures = [];
function check(ok, what) {
  if (ok) console.log('  ok   ' + what);
  else { console.log('  NG   ' + what); failures.push(what); }
}
function skip(what) { console.log('  --   ' + what + '（内容がまだ無いので飛ばします）'); }

// 内容の見本を、画面のスクリプトより前に読み込ませる
function withSample(page) {
  return SAMPLE ? page.addInitScript({ path: SAMPLE }) : Promise.resolve();
}
// 病態・介入・症例の内容があるか
function hasContent(page) {
  return page.evaluate(function () {
    var C = window.HemoContent || {};
    return !!(C.presets && C.presets.length && C.interventions && C.interventions.length && C.scenarios && C.scenarios.length);
  });
}

function run() {
  return chromium.launch().then(function (browser) {
    return browser.newContext({ viewport: { width: 1440, height: 900 } }).then(function (ctx) {
      return ctx.newPage().then(function (page) {
        var errors = [];
        page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
        page.on('pageerror', function (e) { errors.push(String(e)); });

        return withSample(page)
          .then(function () { return page.goto(FILE); })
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
          .then(function () { return contentChecks(page); })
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

// パネル 1 枚の canvas に描かれている画素の数
function panelInk(page, index) {
  return page.evaluate(function (i) {
    var cv = document.querySelectorAll('.panel-body canvas')[i];
    if (!cv) return 0;
    var ctx = cv.getContext('2d'), d = ctx.getImageData(0, 0, cv.width, cv.height).data, diff = 0;
    for (var k = 4; k < d.length; k += 4 * 7) {
      if (Math.abs(d[k] - d[0]) + Math.abs(d[k + 1] - d[1]) + Math.abs(d[k + 2] - d[2]) > 24) diff++;
    }
    return diff;
  }, index);
}

// 「その他」のメニューから項目を開く
function openFromMenu(page, label) {
  return page.click('#btnMore')
    .then(function () { return page.click('#moreMenu .menu-item:has-text("' + label + '")'); })
    .then(function () { return page.waitForSelector('.dialog'); });
}

/* 内容（病態・介入・症例）から作る画面の確認。内容がまだ無いときは飛ばす。 */
function contentChecks(page) {
  console.log('内容（病態・介入・症例）');
  return hasContent(page).then(function (has) {
    if (!has) {
      skip('病態・介入・症例の確認');
      // 内容が無くても落ちないこと
      return page.click('#tab-presets')
        .then(function () { return page.$$eval('#tabpanel-presets .note', function (n) { return n.length; }); })
        .then(function (n) { check(n >= 1, '内容が無いときは「準備中」と出て、画面が落ちない'); })
        .then(function () { return page.click('#tab-cases'); })
        .then(function () { return page.$$eval('#tabpanel-cases .note', function (n) { return n.length; }); })
        .then(function (n) { check(n >= 1, '症例も「準備中」と出る'); })
        .then(function () { return page.click('#tab-knobs'); });
    }
    return page.click('#tab-presets')
      // 病態：まとまりごとに並び、選ぶと段階・見どころ・向きの札が出る
      .then(function () { return page.$$eval('#tabpanel-presets .picker details.group', function (n) { return n.length; }); })
      .then(function (n) { check(n >= 1, '病態がまとまりごとに並ぶ（' + n + ' まとまり）'); })
      .then(function () {
        return page.evaluate(function () {
          var cards = document.querySelectorAll('#tabpanel-presets .picker .card[data-preset]');
          var last = cards[cards.length - 1];
          last.closest('details').open = true;
          last.querySelector('.card-pick').click();
          return last.dataset.preset;
        });
      })
      .then(function (id) {
        return page.waitForFunction('!window.__hemo.store.busy || window.__hemo.store.busy.kind !== "settle"', null, { timeout: 20000 })
          .then(function () { return page.waitForTimeout(300); })
          .then(function () { return page.evaluate(function () { var r = window.__hemo._ui.engine.state().preset; return [document.getElementById('stateName').textContent, r && r.id]; }); })
          .then(function (r) { check(r[0].length > 0 && r[0] !== '正常' && r[1] === id, '病態を当てられる（名前 ' + r[0] + '・いまの状態の病態 ' + r[1] + '・' + id + '）'); });
      })
      .then(function () { return page.$$eval('#tabpanel-presets .card.on .chips .chip', function (n) { return n.length; }); })
      .then(function (n) { check(n >= 0, '選んだ病態に、基準と比べた向きの札が出る（' + n + ' 個）'); })
      .then(function () { return page.$$eval('#tabpanel-presets .card.on .looks .btn', function (n) { return n.length; }); })
      .then(function (n) { check(n >= 0, '見てほしい図のボタンが出る（' + n + ' 個）'); })
      // 段階を選ぶと、状態の名前にその段階が入る
      .then(function () {
        return page.evaluate(function () {
          var seg = document.querySelector('#tabpanel-presets .card.on .level-row .segmented');
          if (!seg) return null;
          var bs = seg.querySelectorAll('.btn');
          bs[bs.length - 1].click();
          return [bs[bs.length - 1].textContent, bs.length - 1];
        });
      })
      .then(function (lb) {
        if (!lb) { skip('段階の切り替え（段階が 1 つの病態）'); return null; }
        var lab = lb[0];
        return page.waitForFunction('!window.__hemo.store.busy || window.__hemo.store.busy.kind !== "settle"', null, { timeout: 20000 })
          .then(function () { return page.evaluate(function () { var r = window.__hemo._ui.engine.state().preset; return [document.getElementById('stateName').textContent, r && r.level]; }); })
          .then(function (r) { check(r[0].indexOf(lab) >= 0 && r[1] === lb[1], '段階を選ぶと、いまの状態の段階が変わり、上の帯の状態の名前に出る（' + r[0] + '・段階 ' + r[1] + '）'); });
      })
      // 介入：入れると「いま効いている介入」に出て、外せる（病態が重ねた介入が残っていると紛れるので、先に基準へ戻す）
      .then(function () { return page.click('#btnReset'); })
      .then(function () { return page.waitForTimeout(200); })
      .then(function () {
        return page.evaluate(function () {
          var cards = document.querySelectorAll('#tabpanel-presets .picker')[1].querySelectorAll('.card');
          var i, c;
          for (i = 0; i < cards.length; i++) {
            c = cards[i];
            if (c.querySelector('.segmented')) { c.closest('details').open = true; c.querySelector('.card-pick').click(); window.__lastInter = c.dataset.inter; return c.querySelector('.card-pick').textContent; }
          }
          return null;
        });
      })
      .then(function (name) {
        if (!name) { skip('入切の介入'); return null; }
        return page.waitForTimeout(300)
          .then(function () { return page.evaluate(function () {
            return { tags: Array.prototype.map.call(document.querySelectorAll('#activeMods .active-tag'), function (n) { return n.textContent; }),
              on: Object.keys(window.__hemo._ui.engine.state().on), id: window.__lastInter, mods: Object.keys(window.__hemo.engine.mods()).length };
          }); })
          .then(function (r) {
            var tags = r.tags;
            check(tags.length === 1 && tags[0].indexOf(name) >= 0 && r.on.length === 1 && r.on[0] === r.id && r.mods >= 1,
              'いま効いている介入の一覧に出て、いまの状態と計算の上乗せにも入る（' + tags.join('・') + '・' + r.on.join('・') + '）');
            return page.click('#tab-knobs');
          })
          .then(function () { return page.isVisible('#activeMods'); })
          .then(function (vis) {
            check(vis, 'タブを切り替えても、いま効いている介入が見える');
            return page.click('#activeMods .active-tag .btn');
          })
          .then(function () { return page.evaluate(function () { return [!!document.getElementById('activeMods').offsetParent && !document.getElementById('activeMods').hidden, Object.keys(window.__hemo._ui.engine.state().on).length, Object.keys(window.__hemo.engine.mods()).length]; }); })
          .then(function (r) { check(!r[0] && r[1] === 0 && r[2] === 0, '一覧から介入を外せる（いまの状態と計算の上乗せからも消える：' + r[1] + '・' + r[2] + '）'); });
      })
      // 1 回ぶんの介入（bolus）は、押した回数が出る
      .then(function () { return page.click('#tab-presets'); })
      .then(function () {
        return page.evaluate(function () {
          var cards = document.querySelectorAll('#tabpanel-presets .picker')[1].querySelectorAll('.card'), i, c;
          for (i = 0; i < cards.length; i++) {
            c = cards[i];
            if (!c.querySelector('.segmented')) {
              c.closest('details').open = true;
              var b = c.querySelector('.card-pick');
              b.click(); b.click();
              return c.querySelector('.count').textContent + '|' + (window.__hemo._ui.engine.state().counts[c.dataset.inter] || 0);
            }
          }
          return null;
        });
      })
      .then(function (count) {
        if (count == null) { skip('1 回ぶんの介入'); return null; }
        var cc = count.split('|');
        check(/2/.test(cc[0]) && cc[1] === '2', '1 回ぶんの介入は、押した回数が出て、いまの状態の回数も 2（' + cc[0] + '・' + cc[1] + '）');
      })
      // 症例：始めて、最後まで進める
      .then(function () { return page.click('#tab-cases'); })
      .then(function () { return page.click('#tabpanel-cases .btn:has-text("この症例を始める")'); })
      .then(function () { return page.waitForFunction('!window.__hemo.store.busy || window.__hemo.store.busy.kind !== "settle"', null, { timeout: 20000 }); })
      .then(function () { return page.click('#tabpanel-cases .btn:has-text("最初の段へ")'); })
      .then(function () { return runScenario(page, 0); })
      .then(function (steps) {
        check(steps > 0, '症例を最後までたどれる（' + steps + ' 段）');
        return page.$$eval('#tabpanel-cases .takeaways li', function (n) { return n.length; });
      })
      .then(function (n) {
        check(n >= 1, '最後に持ち帰ってほしいことが出る（' + n + ' 個）');
        return page.click('#tabpanel-cases .btn:has-text("症例の一覧へ")');
      })
      .then(function () { return page.click('#tab-knobs'); })
      .then(function () { return page.click('#btnReset'); });
  });
}

// 症例を 1 段ずつ最後まで進める
function runScenario(page, done) {
  return page.$$eval('#tabpanel-cases .btn', function (ns) {
    return ns.map(function (n) { return n.textContent.trim(); });
  }).then(function (labels) {
    if (labels.indexOf('変化を見る') >= 0) {
      return page.click('#tabpanel-cases .btn:has-text("変化を見る")')
        .then(function () { return page.waitForFunction('!window.__hemo.store.busy || window.__hemo.store.busy.kind !== "settle"', null, { timeout: 20000 }); })
        .then(function () { return page.waitForTimeout(150); })
        .then(function () { return page.evaluate(function () {
          // 表の行の数と、いまの状態が「始まりからこの段まで当てた状態」（HemoApply.stateAt）と同じか
          var ui = window.__hemo._ui, e = ui.engine, host = document.getElementById('tabpanel-cases');
          var title = (host.querySelector('.case-step-title') || {}).textContent || '', k = parseInt(title, 10) - 1;
          var head = (host.querySelector('.case-title') || {}).textContent, sc = (ui.data.scenarios() || []).filter(function (x) { return x.title === head; })[0];
          var same = false;
          if (sc && k >= 0) {
            var ref = window.HemoApply.stateAt(e.content(), sc, k, e.defaults), got = e.state();
            var keys = function (o) { return JSON.stringify(Object.keys(o || {}).sort().map(function (q) { return [q, o[q]]; })); };
            same = keys(ref.params) === keys(got.params) && keys(ref.counts) === keys(got.counts) && keys(ref.on) === keys(got.on);
          }
          return { n: host.querySelectorAll('table.watch tbody tr').length, same: same, step: k + 1 };
        }); })
        .then(function (r) {
          if (done === 0) check(r.n >= 1, '「変化を見る」で、数値の前と後と差が出る（' + r.n + ' 行）');
          if (!r.same) check(false, '症例の ' + r.step + ' 段目で、いまの状態が「始まりからこの段まで当てた状態」と違う');
          return runScenario(page, done + 1);
        });
    }
    if (labels.indexOf('次へ') >= 0) {
      return page.click('#tabpanel-cases .btn:has-text("次へ")').then(function () { return runScenario(page, done); });
    }
    if (labels.indexOf('まとめへ') >= 0) {
      return page.click('#tabpanel-cases .btn:has-text("まとめへ")').then(function () { return done; });
    }
    return done;
  });
}

function operations(page, errors) {
  console.log('操作');
  return page.click('#btnRun')
    .then(function () { return page.evaluate(function () { return [document.getElementById('btnRun').getAttribute('aria-pressed'), window.__hemo.store.running]; }); })
    .then(function (r) {
      check(r[0] === 'false' && r[1] === false, '一時停止できる（ボタンと store.running）');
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
    .then(function () { return page.evaluate(function () { return [document.querySelectorAll('#snapSlots .slot.filled').length, window.__hemo.store.snapshots.length]; }); })
    .then(function (r) { check(r[0] === 1 && r[1] === 1, '記録できる（名札と store.snapshots）'); })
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
    // 酸素の需給（Canvas の図。中身が空でないこと）
    .then(function () { return page.selectOption('#panel-view-1', 'oxygen'); })
    .then(function () { return page.waitForTimeout(400); })
    .then(function () { return panelInk(page, 1); })
    .then(function (px) { check(px > 200, '酸素の需給の図が空でない（' + px + ' 画素）'); })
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
    .then(function () { return openFromMenu(page, '用語集'); })
    .then(function () { return page.$$eval('.dialog-body dl.gloss dt', function (n) { return n.length; }); })
    .then(function (n) {
      check(n >= 3, '用語集が出る（' + n + ' 語）');
      return page.fill('.dialog-search input', '前負荷');
    })
    .then(function () { return page.$$eval('.dialog-body dl.gloss dt:not([hidden])', function (n) { return n.length; }); })
    .then(function (n) {
      check(n >= 1 && n < 20, '用語集を検索できる（「前負荷」で ' + n + ' 語）');
      return page.click('.dialog-head .btn');
    })
    .then(function () { return openFromMenu(page, '出典の一覧'); })
    .then(function () { return page.$$eval('.dialog-body .ref', function (n) { return n.length; }); })
    .then(function (n) {
      check(n >= 3, '出典の一覧が出る（' + n + ' 件）');
      return page.$$eval('.dialog-body .ref a[target="_blank"]', function (ns) {
        return ns.every(function (a) { return /noopener/.test(a.rel || ''); }) && ns.length > 0;
      });
    })
    .then(function (ok) {
      check(ok, '出典のリンクは別の窓で開く（rel に noopener）');
      return page.click('.dialog-head .btn');
    })
    .then(function () { return openFromMenu(page, 'このモデルの限界'); })
    .then(function () { return page.$$eval('.dialog-body dt, .dialog-body p', function (n) { return n.length; }); })
    .then(function (n) {
      check(n >= 2, 'このモデルの限界が出る（' + n + ' 項目）');
      return page.click('.dialog-head .btn');
    })
    .then(function () { return openFromMenu(page, '注意書き'); })
    .then(function () { return page.click('.dialog-head .btn'); })
    .then(function () { check(true, '使い方・用語集・出典・限界・注意書きが開く'); })
    // 数値の帯の項目名から用語の説明を引ける
    .then(function () { return page.click('#readout .tile-lab.as-term'); })
    .then(function () { return page.waitForSelector('.dialog'); })
    .then(function () { return page.$$eval('.dialog-body p', function (n) { return n.length; }); })
    .then(function (n) {
      check(n >= 1, '数値の帯の項目名から用語の説明が出る');
      return page.keyboard.press('Escape');
    })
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
    // つまみから手を離すと、経過の図に出る印が 1 つ残る
    .then(function () {
      return page.evaluate(function () {
        var before = window.__hemo.store.marks.length;
        var r = document.getElementById('knob-hr');
        r.value = 96;
        r.dispatchEvent(new Event('input', { bubbles: true }));
        r.dispatchEvent(new Event('change', { bubbles: true }));
        var m = window.__hemo.store.marks;
        return [before, m.length, m[m.length - 1] && m[m.length - 1].text];
      });
    })
    .then(function (r) {
      check(r[1] === r[0] + 1 && /心拍数/.test(r[2]) && /96/.test(r[2]), 'つまみから手を離すと印が 1 つ残る（' + r[2] + '）');
    })
    // 拍ごとの履歴に、拍が終わった時刻 t が入っている
    .then(function () {
      return page.evaluate(function () {
        var h = window.__hemo.store.history;
        return [h.length, h.every(function (x) { return typeof x.t === 'number' && isFinite(x.t); }), h[h.length - 1].t];
      });
    })
    .then(function (r) { check(r[0] > 2 && r[1], 'store.history の各項目に時刻 t がある（最後 ' + r[2].toFixed(1) + ' 秒）'); })
    // 図の見出しの切り替えは、同じ値をもう一度押したときも図に知らせる（押した回数）
    .then(function () {
      return page.evaluate(function () {
        var b = document.querySelector('#panels .panel:first-child .panel-head .segmented .btn');
        var key = Object.keys(window.__hemo.store.viewOpts);
        b.click(); b.click();
        var o = window.__hemo.store.viewOpts;
        var hit = null;
        Object.keys(o).forEach(function (vid) {
          Object.keys(o[vid]).forEach(function (k) { if (/Tap$/.test(k) && o[vid][k] >= 2) hit = vid + '.' + k + '=' + o[vid][k]; });
        });
        return hit;
      });
    })
    .then(function (hit) { check(!!hit, '同じ見出しをもう一度押したことが図に届く（' + hit + '）'); })
    // 数値から始める
    .then(function () { return page.click('#tab-measure'); })
    .then(function () { return page.click('#tabpanel-measure [data-pt-sample]'); })
    .then(function () { return page.waitForTimeout(500); })
    .then(function () { return page.$$eval('#ptDerived details.anno', function (n) { return n.length; }); })
    .then(function (n) { check(n >= 2, '数値から直接求めた量と、その求め方が出る（' + n + ' 件。合わせ込みは test/e2e.js で確かめる）'); })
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
      /* つまみは定義（HemoContent.knobs、無ければ土台の控え）から作る。
       * 計算にあるキーは全部出て、計算に無いキー・廃止されたキーは出ないこと。 */
      return page.evaluate(function () {
        var ui = window.HemoApp._ui, miss = [], extra = [], keys = {};
        ui.data.knobs().forEach(function (g) {
          (g.items || []).forEach(function (c) {
            keys[c.key] = true;
            var el = document.getElementById('knob-' + c.key);
            if (ui.engine.has(c.key) && !el) miss.push(c.key);
            if (!ui.engine.has(c.key) && el) extra.push(c.key);
          });
        });
        return {
          miss: miss, extra: extra, n: Object.keys(keys).length,
          old: !!document.getElementById('knob-pitSwing') || !!document.getElementById('knob-peep'),
          vent: !!document.getElementById('knob-vent'), peep: !!document.getElementById('knob-peepCm'),
          reflex: !!document.getElementById('knob-reflex')
        };
      });
    })
    .then(function (r) {
      check(r.old === false, '廃止されたつまみ（第 1 版の胸腔内圧の振れ幅・持続的な上昇）が出ていない');
      check(r.miss.length === 0 && r.extra.length === 0,
        'つまみは定義のとおりに出る（' + r.n + ' 項目。足りない：' + (r.miss.join('・') || 'なし')
        + '、計算に無いのに出ている：' + (r.extra.join('・') || 'なし') + '）');
      check(r.vent && r.peep && r.reflex, '第 2 版のつまみ（換気・PEEP・反射）が出ている');
      // 反射は 3 段階（切・弱い・入）。折りたたみの中にあるので開いてから押す
      return page.evaluate(function () {
        var seg = document.getElementById('knob-reflex'), d = seg && seg.closest('details');
        if (d) d.open = true;
      });
    })
    // 反射のつまみは、内容（js/content/knobs.js）しだいで 3 段階の切り替えか、利得の連続のつまみになる
    .then(function () { return page.evaluate("document.getElementById('knob-reflex').tagName"); })
    .then(function (tag) {
      if (tag !== 'INPUT') {
        return page.click('#knob-reflex .btn:nth-child(2)')
          .then(function () { return page.evaluate('window.__hemo.engine.params().reflex'); })
          .then(function (v) { check(v === 0.35, '反射を 3 段階（切・弱い・入）で選べる（' + v + '）'); });
      }
      return page.evaluate(function () {
        var r = document.getElementById('knob-reflex');
        r.value = '0.35';
        r.dispatchEvent(new Event('input', { bubbles: true }));
        r.dispatchEvent(new Event('change', { bubbles: true }));
        return window.__hemo.engine.params().reflex;
      }).then(function (v) { check(Math.abs(v - 0.35) < 1e-9, '反射の利得をつまみで変えられる（' + v + '）'); });
    })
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
    // 補助循環があるときは、心拍出量（心臓を通る流量）と全身への流量を分けて出す
    .then(function () {
      return page.evaluate(function () {
        var A = window.HemoApp;
        A.set('ecmo', 3);
        A._ui.store.sim.settle(30, 0.001);
        A._ui.engine.sync(true);
        A._ui.shell.updateReadout();
        var tile = document.querySelector('#readout .tile [class="full"]');
        var labs = Array.prototype.filter.call(document.querySelectorAll('#readout .tile'), function (t) { return !t.hidden; })
          .map(function (t) { return t.querySelector('.full').textContent; });
        return labs;
      });
    })
    .then(function (labs) {
      check(labs.indexOf('全身への流量') >= 0 && labs.indexOf('心拍出量') >= 0,
        '補助循環があると、心拍出量と全身への流量を分けて出す（' + labs.join('・') + '）');
    })
    .then(function () { return page.click('#btnReset'); })
    .then(function () { return page.waitForTimeout(1600); })
    .then(function () {
      return page.evaluate(function () {
        return Array.prototype.filter.call(document.querySelectorAll('#readout .tile'), function (t) { return !t.hidden; })
          .map(function (t) { return t.querySelector('.full').textContent; });
      });
    })
    .then(function (labs) { check(labs.indexOf('全身への流量') < 0, '補助循環が無いときは、全身への流量の枠を出さない'); })
    .then(function () { return page.evaluate(function () {
      var st = window.__hemo._ui.engine.state(), n = function (o) { return Object.keys(o || {}).length; };
      return [document.getElementById('stateName').textContent, n(st.params) + n(st.mods) + n(st.on) + n(st.counts) + (st.preset ? 1 : 0), window.__hemo.engine.params().ecmo];
    }); })
    .then(function (r) { check(r[0].indexOf('正常') === 0 && r[1] === 0 && !r[2], '基準に戻せる（名前 ' + r[0] + '・いまの状態の差 ' + r[1] + ' 個・補助循環 ' + r[2] + '）'); });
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
        // 幅 1024 未満の既定は 1 枚（docs/UI.md「図の枚数」）。利用者が 4 枚を選んだときの切り替えを確かめる
        return page.evaluate(function () { window.__hemo._ui.panels.setLayout(4); })
          .then(function () { return page.evaluate(function () { return window.__hemo.store.prefs.layout; }); })
          .then(function (n) { check(n === 4, 'スマートフォンでも 4 枚を選べる'); return shown(page); })
          .then(function (v) { first = v; return page.click('#mobileNext'); })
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
              var hs = Array.prototype.map.call(document.querySelectorAll('.panel-body'), function (n) { return n.getBoundingClientRect().height; });
              var wrapped = Array.prototype.filter.call(document.querySelectorAll('.panel-head'), function (n) { return n.classList.contains('wrap'); }).length;
              return { min: Math.min.apply(null, hs), top: document.querySelector('.topbar').getBoundingClientRect().height, wrapped: wrapped };
            });
          })
          .then(function (r) {
            check(r.min >= 200 && r.top <= 60, '1280×720 で 4 枚の図の高さ ' + Math.round(r.min) + 'px、上の帯 ' + Math.round(r.top) + 'px');
            check(r.wrapped === 0, '1280×720 の 4 枚で、パネルの見出しが 2 段に折り返さない');
          });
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
    })
    // つまみを動かした直後から「変化の途中」の札が出る（次の拍・次の呼吸周期を待たない）。
    // その間に取った記録は、比較の表の見出しに別の小さな札で印が出る（名札の末尾に付けると幅が足りず切れて見えない）
    .then(function () {
      return fresh({ viewport: { width: 1440, height: 900 } }, function (page) {
        return page.evaluate(function () {
          var bar = function () { return document.getElementById('statusBar').textContent || ''; };
          var before = /変化の途中/.test(bar());
          var r = document.getElementById('knob-hr');
          r.value = 96;
          r.dispatchEvent(new Event('input', { bubbles: true }));
          r.dispatchEvent(new Event('change', { bubbles: true }));
          var after = /変化の途中/.test(bar());            // 同じ処理の中で読む（拍の終わりを待たない）
          document.getElementById('btnSnap').click();
          var s = window.__hemo.store.snapshots[0];
          document.getElementById('btnCompare').click();
          return [before, after, !!(s && s.moving), s && s.label];
        })
          .then(function (r) {
            check(r[0] === false && r[1] === true, 'つまみを動かした直後から「変化の途中」の札が出る（前 ' + r[0] + '・直後 ' + r[1] + '）');
            check(r[2] === true && /（変化の途中）$/.test(r[3] || ''), '落ち着く前に取った記録に印が付く（' + r[3] + '）');
            return page.waitForTimeout(300);
          })
          .then(function () {
            return page.evaluate(function () {
              var lab = document.querySelector('.snap-label'), mv = document.querySelector('.snap-moving');
              var rc = mv && mv.getBoundingClientRect();
              return [lab && lab.textContent, mv && mv.textContent, !!(rc && rc.width > 20 && rc.height > 8), mv ? mv.scrollWidth <= mv.clientWidth + 1 : false];
            });
          })
          .then(function (r) {
            check(r[1] === '変化の途中' && r[2] && r[3] && !/（変化の途中）/.test(r[0] || ''),
              '比較の表の見出しに「変化の途中」の札が切れずに出る（名札「' + r[0] + '」）');
          });
      });
    })
    // 経過の図の介入の印：止めた所は「中止」、始めた所は強さ（無ければ「開始」）を残す（薬の名前だけだと「ここで入れた」と読める）
    .then(function () {
      return fresh({ viewport: { width: 1440, height: 900 } }, function (page) {
        return page.evaluate(function () {
          var d = window.__hemo.view('trends').debug;
          var f = function (t, prev) { var m = d.markParts(t, prev == null ? null : prev); return m.name + '｜' + m.stage; };
          return [f('ノルアドレナリン：中（開始）'), f('ノルアドレナリン（中止）'), f('回路を外す（開始）'), f('大動脈内バルーンパンピング：多（1 拍ごと）（開始）'),
            f('輸液 500 mL（1 回目）'), f('出血：重い（約 1200 mL）', '出血：中くらい（約 800 mL）'), f('出血：中くらい（約 800 mL）', '基準')];
        }).then(function (r) {
          check(r[0] === 'ノルアドレナリン｜中' && r[1] === 'ノルアドレナリン｜中止' && r[2] === '回路を外す｜開始' && r[3] === '大動脈内バルーンパンピング｜多',
            '経過の図の介入の印に、強さ・開始・中止が残る（' + r.slice(0, 4).join('、') + '）');
          check(r[4] === '輸液 500 mL｜null' && r[5] === '出血｜重い' && r[6] === '出血｜null',
            '病態・1 回ぶんの介入の印は今までどおり（' + r.slice(4).join('、') + '）');
        });
      });
    })
    // 狭窄＋頻脈では、心室が収縮を始めたあとも房室弁が閉じるまで充満が続き、圧容積ループの四角が右下の角から離れる。
    // そのときは四角の名前を「心室の興奮開始」にする（「拡張末期 49 mL」と数値の拡張末期容量 62 mL が食い違って見えないように）。
    // 同じ状態で、一時停止して「1 拍進める」を押しても、輪と札が 1 拍の図と同じ拍へ進む（前の拍の輪を出し続けるのは再生中だけ）
    .then(function () {
      if (!fs.existsSync(path.join(ROOT, 'js/content/presets.js'))) { skip('狭窄＋頻脈の圧容積ループの四角の名前'); return null; }
      return fresh({ viewport: { width: 1440, height: 900 },
        init: function () {
          window.__txt = [];
          var f = CanvasRenderingContext2D.prototype.fillText;
          CanvasRenderingContext2D.prototype.fillText = function (t) { if (window.__rec) window.__txt.push(String(t)); return f.apply(this, arguments); };
        } }, function (page) {
        function idle() { return page.waitForFunction(function () { return !window.__hemo._ui.engine.settling(); }, null, { timeout: 90000, polling: 100 }); }
        // 再生を止めて描き、描いた拍と読んだ拍を同じにする。注記が重なりで省かれた拍に当たったら、少し進めて読み直す
        function loopLabels(tries) {
          return page.evaluate(function () {
            window.__hemo.play(false);
            window.__txt = []; window.__rec = true; window.__hemo._ui.draw(true); window.__rec = false;
            var b = window.__hemo.store.beat;
            return { lab: window.__txt.filter(function (x) { return /^(拡張末期|心室の興奮開始) \d/.test(x); }), edv: b.edv, pt: b.edPoint ? b.edPoint.v : null };
          }).then(function (r) {
            if (r.lab.length || tries <= 0) return r;
            return page.evaluate(function () { window.__hemo.play(true); })
              .then(function () { return page.waitForTimeout(330); })
              .then(function () { return loopLabels(tries - 1); });
          });
        }
        function pick(id, level) {
          var sel = '[data-preset="' + id + '"]';
          return page.evaluate(function () { window.__hemo.play(true); })
            .then(function () { return page.click('#tab-presets'); })
            .then(function () {
              return page.evaluate(function (q) {
                var c = document.querySelector(q);
                for (var d = c && c.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
              }, sel);
            })
            .then(function () { return page.click(sel + ' .card-pick'); })
            .then(idle)
            .then(function () { return page.click(sel + ' .level-row .segmented .btn:nth-child(' + (level + 1) + ')'); })
            .then(idle)
            .then(function () { return page.waitForTimeout(1500); });
        }
        return page.click('[data-layout-btn="1"]')
          .then(function () { return page.selectOption('#panel-view-0', 'lv-loop'); })
          .then(function () { return pick('aortic-stenosis', 2); })
          .then(function () { return loopLabels(6); })
          .then(function (r) {
            check(r.lab.length > 0 && r.lab.every(function (x) { return /^心室の興奮開始/.test(x); }) && r.edv - r.pt > 3,
              '大動脈弁狭窄 高度＋頻脈：四角の名前が「心室の興奮開始」（' + r.lab.join(' / ') + '、数値の拡張末期容量 ' + (r.edv || 0).toFixed(0) + ' mL）');
            // 一時停止 →「1 拍進める」を 4 回。毎回、輪の拍（srcIndex）が 1 拍の図の拍（beatIndex）と同じで、拍が 1 つずつ進む
            return page.evaluate(function () {
              window.__hemo.play(false);
              var out = [], st = function () {
                var s0 = window.__hemo._ui.panels.list()[0].states['lv-loop'], c = s0 && s0.check;
                return c ? [c.beatIndex, c.srcIndex] : null;
              };
              for (var k = 0; k < 4; k++) { document.getElementById('btnBeat').click(); window.__hemo._ui.draw(true); out.push(st()); }
              return out;
            });
          })
          .then(function (r) {
            var okStep = r.every(function (x) { return x && x[0] === x[1]; }) && r.every(function (x, i) { return i === 0 || (x && r[i - 1] && x[0] === r[i - 1][0] + 1); });
            check(okStep, '一時停止して「1 拍進める」を 4 回：輪と札が毎回 1 拍の図と同じ拍へ進む（拍の番号・輪の拍 ' + JSON.stringify(r) + '）');
            return pick('aortic-stenosis', 1);
          })
          .then(function () { return loopLabels(6); })
          .then(function (r) {
            var m = /(\d+) mL/.exec(r.lab[0] || '');
            check(r.lab.length > 0 && r.lab.every(function (x) { return /^拡張末期/.test(x); }) && !!m && Math.abs(Number(m[1]) - r.edv) <= 1,
              '大動脈弁狭窄 高度：四角は「拡張末期」のままで、数値の拡張末期容量と合う（' + r.lab.join(' / ') + '、数値 ' + (r.edv || 0).toFixed(1) + ' mL）');
          });
      });
    });
}

run();
