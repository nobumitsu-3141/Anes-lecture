/* テストの共通部品（公開はしない） */
'use strict';
var path = require('path');
var ROOT = path.join(__dirname, '..');

var Sim = require(path.join(ROOT, 'js/sim.js'));
var Eq = require(path.join(ROOT, 'js/equilibrium.js'));
var O2 = require(path.join(ROOT, 'js/oxygen.js'));

function makeCtx(name) {
  var ctx = {
    name: name, pass: 0, fail: 0, failures: [],
    ok: function (cond, msg) {
      if (cond) { ctx.pass++; console.log('  OK   ' + msg); }
      else { ctx.fail++; ctx.failures.push(name + ': ' + msg); console.log('  NG   ' + msg); }
      return !!cond;
    },
    near: function (a, b, tol, msg) {
      return ctx.ok(Math.abs(a - b) <= tol, msg + '（' + fmt(a) + ' と ' + fmt(b) + '、差 ' + fmt(Math.abs(a - b)) + ' ≦ ' + tol + '）');
    },
    log: function () { console.log('       ' + Array.prototype.join.call(arguments, ' ')); },
    section: function (s) { console.log(' - ' + s); }
  };
  return ctx;
}

function fmt(x) {
  if (!isFinite(x)) return String(x);
  var a = Math.abs(x);
  if (a >= 100) return x.toFixed(1);
  if (a >= 1) return x.toFixed(2);
  return x.toFixed(4);
}

// 定常状態まで進めた Sim を作る
function settled(params, mods, beats, tol) {
  var s = new Sim(params || {});
  if (mods) for (var k in mods) s.setMod(k, mods[k]);
  s.settle(beats || 120, 0.001, tol || 0.0008);
  return s;
}

// 定常状態の 1 拍ぶんの指標
function run(params, mods, beats) {
  var s = settled(params, mods, beats);
  var m = s.lastBeat;
  m._s = s;
  return m;
}

function line(label, m) {
  console.log('       ' + pad(label, 20) +
    '血圧 ' + m.sbp.toFixed(0) + '/' + m.dbp.toFixed(0) + '(' + m.map.toFixed(0) + ')' +
    ' 心拍 ' + m.hr.toFixed(0) +
    ' 流量 ' + m.flow.toFixed(2) +
    ' SV ' + m.svTotal.toFixed(0) +
    ' EDV ' + m.edv.toFixed(0) +
    ' ESV ' + m.esv.toFixed(0) +
    ' EF ' + (m.ef * 100).toFixed(0) +
    ' LVEDP ' + m.edp.toFixed(1) +
    ' CVP ' + m.cvp.toFixed(1) +
    ' PA ' + m.pasys.toFixed(0) + '/' + m.padia.toFixed(0) + '(' + m.pam.toFixed(0) + ')' +
    ' LAP ' + m.pla.toFixed(1) +
    ' RVEDV ' + m.rvEdv.toFixed(0) +
    ' Pmsf ' + m.pmsfSys.toFixed(1) +
    ' Ea/Ees ' + m.coupling.toFixed(2) +
    ' 心膜 ' + m.pperi.toFixed(1));
}

function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }

module.exports = { Sim: Sim, Eq: Eq, O2: O2, makeCtx: makeCtx, settled: settled, run: run, line: line, fmt: fmt, pad: pad };
