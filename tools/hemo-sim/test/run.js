/* 計算部分の自動テストをすべて走らせる：  node test/run.js
 * 失敗があれば終了コード 1 を返す。 */
'use strict';
var path = require('path');
var util = require('./_util.js');

var FILES = [
  ['基準値と較正', 'baseline.js'],
  ['1 つだけ変えたときの向き', 'directions.js'],
  ['血液量の保存・非数への備え', 'conserve.js'],
  ['換気', 'vent.js'],
  ['弁膜症・調律', 'valves.js'],
  ['補助循環・反射・心膜', 'support.js'],
  ['心室中隔を介した相互作用', 'septum.js'],
  ['循環平衡（平面の式）', 'plane.js'],
  ['循環平衡（統合心拍出量曲線・平衡点）', 'equilibrium.js'],
  ['酸素の需給', 'oxygen.js'],
  ['乱数試験', 'random.js'],
  ['速さと再現性', 'perf.js']
];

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

console.log('\n========================================');
console.log('検査 ' + total + ' 件中 合格 ' + (total - failed) + ' 件 / 失敗 ' + failed + ' 件  （' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒）');
if (failed) {
  console.log('失敗した項目:');
  allFailures.forEach(function (s) { console.log('  - ' + s); });
}
console.log(failed ? '結果：失敗' : '結果：すべて合格');
process.exit(failed ? 1 : 0);
