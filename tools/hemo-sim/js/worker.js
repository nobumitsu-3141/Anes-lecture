/* 重い計算（統合心拍出量曲線の掃引）を別スレッドで行う入口。
 *
 * 画面側からは次のように使う。
 *   const w = new Worker('js/worker.js');
 *   w.postMessage({ type: 'sweep', id: 1, snapshot: sim.snapshot(), opts: {...} });
 *   w.onmessage = ev => { ev.data = { type:'sweep', id, ok, points, ms } };
 *
 * Worker が使えない環境では、同じ計算を画面側で直接呼べる。
 *   HemoEq.sweep(sim, opts)            // sim は Sim か snapshot
 * 計算の本体は equilibrium.js にあり、このファイルは受け渡しだけを行う。
 */
/* global importScripts, self, HemoEq */
importScripts('sim.js', 'equilibrium.js');

self.onmessage = function (ev) {
  var msg = ev.data || {};
  var id = msg.id;
  try {
    if (msg.type === 'sweep') {
      var r = HemoEq.sweep(msg.snapshot, msg.opts || {});
      self.postMessage({ type: 'sweep', id: id, ok: true, points: r.points, ms: r.ms, base: r.base, vu: r.vu });
    } else if (msg.type === 'ping') {
      self.postMessage({ type: 'ping', id: id, ok: true });
    } else {
      self.postMessage({ type: msg.type, id: id, ok: false, error: '知らない依頼です' });
    }
  } catch (err) {
    self.postMessage({ type: msg.type, id: id, ok: false, error: String(err && err.message || err) });
  }
};
