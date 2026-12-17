/* 「数値から始める」の合わせ込みを別スレッドで行う入口。
 *
 * 画面側からは次のように使う。
 *   const w = new Worker('js/patient-worker.js');
 *   w.postMessage({ type: 'fit', id: 1, inputs: {...} });
 *   w.onmessage = ev => {
 *     // 途中経過 { type:'progress', id, ratio, text }
 *     // 結果     { type:'fit', id, ok:true, result }   失敗 { type:'fit', id, ok:false, error }
 *   };
 *   中止したいときは { type: 'cancel', id } を送る（次の区切りで止まり、ok:false, error:'中止しました' が返る）。
 *   計算中に新しい fit を送ると、前の依頼は打ち切り、前の id に { type:'fit', id, ok:false, error:'新しい依頼に置き換えました', replaced:true } を返す。
 *   どの依頼にも、結果か失敗のどちらか 1 つが必ず返る（返事を待ち続けることはない）。
 *
 * 結果が「同じ」かどうかは、丸めた値（targets・notes・reproducedAll の数値）で比べること。
 * params の生の値は、ブラウザの JavaScript エンジンと Node とで最後の桁（1e-15 程度）が違うことがある。
 *
 * Worker が使えない環境では、同じ計算を画面側で小分けに進められる。
 *   const job = Patient.fitJob(inputs, { onProgress });
 *   function tick() { job.step(); if (!job.done) setTimeout(tick, 0); else use(job.result); }
 * 計算の本体は patient.js にあり、このファイルは受け渡しだけを行う。どちらから呼んでも結果は同じ。
 * 入力値は保存しない。
 */
/* global importScripts, self, HemoPatient */
importScripts('sim.js', 'equilibrium.js', 'oxygen.js', 'patient.js');

var current = null;   // いま進めている仕事 { id, job, cancelled }

function run(task) {
  var guard = 0;
  // 1 回の呼び出しで少しずつ進め、合間に中止の依頼を受け取れるようにする
  function slice() {
    if (task !== current) return;                 // 新しい依頼に置き換わった
    var t0 = Date.now();
    while (!task.job.done && Date.now() - t0 < 40 && guard++ < 100000) task.job.step();
    if (!task.job.done) { setTimeout(slice, 0); return; }
    current = null;
    var r = task.job.result;
    if (!r || r.error) self.postMessage({ type: 'fit', id: task.id, ok: false, error: (r && r.error) || '結果がありません' });
    else self.postMessage({ type: 'fit', id: task.id, ok: true, result: r });
  }
  slice();
}

self.onmessage = function (ev) {
  var msg = ev.data || {};
  var id = msg.id;
  try {
    if (msg.type === 'fit') {
      var task = { id: id, cancelled: false, job: null };
      task.signal = { aborted: false };
      if (current) {
        // 前の依頼を打ち切り、前の id に返事をしてから新しい依頼に移る
        var old = current;
        old.signal.aborted = true;
        current = null;
        self.postMessage({ type: 'fit', id: old.id, ok: false, error: '新しい依頼に置き換えました', replaced: true });
      }
      task.job = HemoPatient.fitJob(msg.inputs || {}, {
        signal: task.signal,
        onProgress: function (ratio, text) { self.postMessage({ type: 'progress', id: id, ratio: ratio, text: text }); }
      });
      current = task;
      run(task);
    } else if (msg.type === 'cancel') {
      if (current && (id == null || current.id === id)) current.signal.aborted = true;
    } else if (msg.type === 'derive') {
      self.postMessage({ type: 'derive', id: id, ok: true, result: HemoPatient.derive(msg.inputs || {}) });
    } else if (msg.type === 'ping') {
      self.postMessage({ type: 'ping', id: id, ok: true });
    } else {
      self.postMessage({ type: msg.type, id: id, ok: false, error: '知らない依頼です' });
    }
  } catch (err) {
    self.postMessage({ type: msg.type, id: id, ok: false, error: String(err && err.message || err) });
  }
};
