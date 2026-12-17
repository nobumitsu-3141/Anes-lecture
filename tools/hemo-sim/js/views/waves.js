/* 図：圧の波形（モニターのように流れる）
 *
 * 約束の手本その 2。波形はリングバッファ（env.waves）を古い順にたどって描く。
 * 色は役割で固定する（docs/UI.md 3 章）。同じ部位の 2 本目（大動脈と左室、肺動脈と右室）は、
 * 同じ色相の濃い版（lv2・rv2）と細い線で区別する。
 */
(function () {
  'use strict';
  var App = window.HemoApp;

  var SETS = {
    left: {
      label: '左心系',
      traces: [
        { key: 'pas', name: '大動脈圧', color: 'lv', lw: 1.6 },
        { key: 'plv', name: '左室圧', color: 'lv2', lw: 1.0 },
        { key: 'pla', name: '左房圧', color: 'la', lw: 1.15 }
      ],
      min: 0, step: 50
    },
    right: {
      label: '右心系',
      traces: [
        { key: 'pap', name: '肺動脈圧', color: 'rv', lw: 1.6 },
        { key: 'prv', name: '右室圧', color: 'rv2', lw: 1.0 },
        { key: 'pra', name: '右房圧', color: 'ra', lw: 1.15 }
      ],
      min: -5, step: 20
    }
  };
  function draw(ctx, env) {
    var side = env.opts.side === 'right' ? 'right' : 'left';
    var set = SETS[side], th = env.theme, w = env.waves;
    var tEnd = env.now.t, seconds = env.beat && env.beat.vent === 'none' ? 6 : 12;
    var tStart = tEnd - seconds;

    // 目盛りの上限は、見えている範囲の最大値から決める
    var mx = 0, mn = set.min;
    App.eachWave(function (i) {
      if (w.t[i] < tStart) return;
      for (var k = 0; k < set.traces.length; k++) {
        var v = w[set.traces[k].key][i];
        if (v > mx) mx = v;
        if (v < mn) mn = v;
      }
    });
    // 軸の上限：広げるのはすぐ、縮めるのはゆっくり（図ごと・パネルごとに持つ）
    var top = env.plot.autoMax(env.pointer, side, mx * 1.12, set.step, side === 'left' ? 150 : 40);

    var showPit = env.opts.pit !== false && !(env.beat && env.beat.vent === 'none');
    var legend = set.traces.map(function (t) { return { text: t.name, color: th[t.color], lw: env.lw * t.lw }; });
    if (showPit) legend.push({ text: '胸腔内圧', color: th.air, dash: [5, 3] });

    var p = env.plot.plot(ctx, {
      w: env.w, h: env.h, theme: th, fs: env.fs, lw: env.lw,
      x: { min: -seconds, max: 0, label: '時間（秒。右端がいま）' },
      y: { min: Math.min(set.min, Math.floor(mn / 5) * 5), max: top, label: '圧（mmHg）' },
      legend: legend
    });
    if (!p) return;
    p.clip();

    function trace(key, color, lw, dash) {
      var pts = [];
      App.eachWave(function (i) {
        var tt = w.t[i] - tEnd;
        if (tt < -seconds) return;
        var v = w[key][i];
        pts.push(isFinite(v) ? [tt, v] : null);
      });
      p.line(pts, { color: color, lw: lw, dash: dash });
    }

    if (showPit) trace('pit', th.air, env.lw * 0.9, [5, 3]);
    for (var k = set.traces.length - 1; k >= 0; k--) {
      var t = set.traces[k];
      trace(t.key, th[t.color], env.lw * t.lw);
    }
    p.unclip();

    // ホバーした時刻の値を読み取る
    if (env.hover && !env.exporting) {
      var tv = p.invX(env.hover.x);
      if (tv > -seconds && tv < 0) {
        var want = tEnd + tv, bestI = -1, bestD = 1e9;
        App.eachWave(function (i) {
          var d = Math.abs(w.t[i] - want);
          if (d < bestD) { bestD = d; bestI = i; }
        });
        if (bestI >= 0) {
          var labels = set.traces.map(function (tr) { return { value: w[tr.key][bestI], color: th[tr.color] }; });
          p.probe(tv, labels);
          var txt = set.traces.map(function (tr) { return tr.name + ' ' + w[tr.key][bestI].toFixed(1); }).join('　');
          p.note(tv, p.ymax, txt, { anchor: 'below', box: true, color: th.ink });
        }
      }
    }

    p.done();
  }

  App.registerView({
    id: 'waves',
    name: '圧の波形',
    group: '時間の経過',
    kind: 'canvas',
    controls: [
      { id: 'side', type: 'segment', label: '心系', value: 'left', options: [{ value: 'left', label: '左心系' }, { value: 'right', label: '右心系' }] },
      { id: 'pit', type: 'toggle', label: '胸腔内圧', value: true }
    ],
    pointer: { hover: true },
    describe: function (env) {
      var b = env.beat;
      if (!b) return '';
      return env.opts.side === 'right'
        ? '右心系。肺動脈圧 ' + b.papSys.toFixed(0) + '/' + b.papDia.toFixed(0) + ' mmHg、右房圧 ' + b.cvp.toFixed(1) + ' mmHg'
        : '左心系。血圧 ' + b.sbp.toFixed(0) + '/' + b.dbp.toFixed(0) + ' mmHg、左房圧 ' + b.lap.toFixed(1) + ' mmHg';
    },
    reading: {
      simple: 'モニターの波形と同じ見方です。右端がいま、左ほど前の時刻です。'
        + '山の高さが収縮期の圧、谷が拡張期の圧で、心室の線が動脈の線を上回っているあいだだけ弁が開いています。',
      precise: '各腔の圧を時間の関数として重ねています。左心系では大動脈圧・左室圧・左房圧、右心系では肺動脈圧・右室圧・右房圧です。'
        + '換気があるときは胸腔内圧も重ね、呼吸に伴う圧と脈圧の揺れを見られます。'
        + '値は 5 ミリ秒ごとに 12 秒ぶん記録しています。',
      axes: [
        { name: '横軸', text: '時間（秒）。0 がいまの時刻です。' },
        { name: '縦軸', text: '圧（mmHg）。' },
        { name: '線', text: '色は部位で決まっています。大動脈・左室は朱（太い線が大動脈、細い濃い線が左室）、左房は橙、肺動脈・右室は青（太い線が肺動脈、細い濃い線が右室）、右房は空色、胸腔内圧は紫の破線です。' }
      ]
    },
    draw: draw
  });
})();
