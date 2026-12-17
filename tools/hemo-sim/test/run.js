/* 計算部分の自動テストをすべて走らせる：  node test/run.js
 * 失敗があれば終了コード 1 を返す。 */
'use strict';
var path = require('path');
var fs = require('fs');
var cp = require('child_process');
var util = require('./_util.js');

var FILES = [
  ['基準値と較正', 'baseline.js'],
  ['1 つだけ変えたときの向き', 'directions.js'],
  ['血液量の保存・非数への備え', 'conserve.js'],
  ['換気', 'vent.js'],
  ['弁膜症・調律', 'valves.js'],
  ['補助循環・反射・心膜', 'support.js'],
  ['心室中隔を介した相互作用', 'septum.js'],
  ['第 2 パスで直した約束', 'contract2.js'],
  ['反射とバルーンパンピング', 'assist2.js'],
  ['循環平衡（平面の式）', 'plane.js'],
  ['循環平衡（統合心拍出量曲線・平衡点）', 'equilibrium.js'],
  ['酸素の需給', 'oxygen.js'],
  ['第 4 回の修正（拍の区切り・落ち着きの判定・需給の比・弁・反射の頻脈）', 'fix4.js'],
  ['第 5 回の修正（上乗せの上限・反射の頻脈の上限・落ち着かせる拍数・時刻の付け替え）', 'fix5.js'],
  ['乱数試験', 'random.js']
];

/* 速さの測定（perf.js）だけは、まっさらなプロセスで走らせる。
 * 1 つのプロセスで最後に走らせると、積み上がったヒープの掃除のぶん 1.5〜1.8 倍遅く出て、
 * 上限（まっさらなプロセスでの実測に合わせた値）と条件が合わないため。 */
var PERF = ['速さと再現性', 'perf.js'];

var total = 0, failed = 0, allFailures = [];
var t0 = Date.now();

FILES.forEach(function (f, i) {
  console.log('\n=== ' + (i + 1) + ') ' + f[0] + ' ===');
  var mod = require(path.join(__dirname, f[1]));
  var ctx = util.makeCtx(f[0]);
  try {
    mod(ctx, util);
  } catch (err) {
    ctx.fail++;
    ctx.failures.push(f[0] + ': 例外 ' + (err && err.stack || err));
    console.log('  NG   例外が出ました: ' + (err && err.message || err));
    if (err && err.stack) console.log(err.stack);
  }
  total += ctx.pass + ctx.fail;
  failed += ctx.fail;
  allFailures = allFailures.concat(ctx.failures);
});

console.log('\n=== ' + (FILES.length + 1) + ') ' + PERF[0] + '（別プロセス） ===');
(function () {
  var r = cp.spawnSync(process.execPath, [path.join(__dirname, PERF[1])], {
    encoding: 'utf8', timeout: 20 * 60 * 1000
  });
  var out = ((r.stdout || '') + (r.stderr || '')).trim();
  console.log(out.split('\n').filter(function (x) { return x.indexOf('PERF-RESULT') !== 0; }).join('\n'));
  var mres = /PERF-RESULT pass=(\d+) fail=(\d+)/.exec(out);
  if (mres) {
    total += Number(mres[1]) + Number(mres[2]);
    failed += Number(mres[2]);
    out.split('\n').forEach(function (x) {
      if (x.indexOf('PERF-FAIL ') === 0) allFailures.push(x.slice(10));
    });
  } else {
    total++; failed++;
    allFailures.push(PERF[0] + ': 別プロセスで走らせられませんでした（終了コード ' + r.status + '）');
  }
})();

/* ほかの担当が置いた `*.test.js` も、それぞれ別のプロセスで走らせる（C）。
 * 終了コードが 0 でなければ 1 件の失敗として数える。
 * ブラウザを使うもの（ui-smoke.js など）は名前が合わないので対象にならない。 */
var extra = fs.readdirSync(__dirname).filter(function (f) {
  return /\.test\.js$/.test(f);
}).sort();
if (extra.length) {
  console.log('\n=== ' + (FILES.length + 2) + ') ほかの担当のテスト（*.test.js） ===');
  extra.forEach(function (f) {
    var r = cp.spawnSync(process.execPath, [path.join(__dirname, f)], {
      encoding: 'utf8', timeout: 10 * 60 * 1000
    });
    var out = ((r.stdout || '') + (r.stderr || '')).trim();
    total++;
    if (r.status === 0) {
      console.log('  OK   ' + f);
    } else {
      failed++;
      allFailures.push(f + ' が失敗しました（終了コード ' + r.status + '）');
      console.log('  NG   ' + f + '（終了コード ' + r.status + '）');
      if (out) console.log(out.split('\n').slice(-20).map(function (x) { return '       ' + x; }).join('\n'));
    }
  });
}

console.log('\n========================================');
console.log('検査 ' + total + ' 件中 合格 ' + (total - failed) + ' 件 / 失敗 ' + failed + ' 件  （' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒）');
if (failed) {
  console.log('失敗した項目:');
  allFailures.forEach(function (s) { console.log('  - ' + s); });
}
console.log(failed ? '結果：失敗' : '結果：すべて合格');
process.exit(failed ? 1 : 0);
