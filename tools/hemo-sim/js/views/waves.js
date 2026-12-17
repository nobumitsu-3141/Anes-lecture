/* 図：圧の波形（モニターのように流れる）
 *
 * 約束の手本その 2。波形はリングバッファ（env.waves）を古い順にたどって描く。
 */
(function () {
  'use strict';
  var App = window.HemoApp;

  var SETS = {
    left: {
      label: '左心系',
      traces: [
        { key: 'pas', name: '大動脈圧', color: 'lv', lw: 1.5 },
        { key: 'plv', name: '左室圧', color: 'rv', lw: 1.15 },
        { key: 'pla', name: '左房圧', color: 'la', lw: 1.15 }
      ],
      min: 0, step: 50
    },
    right: {
      label: '右心系',
      traces: [
        { key: 'pap', name: '肺動脈圧', color: 'rv', lw: 1.5 },
        { key: 'prv', name: '右室圧', color: 'ra', lw: 1.15 },
        { key: 'pra', name: '右房圧', color: 'vr', lw: 1.15 }
      ],
      min: -5, step: 20
    }
  };
  var span = { left: 150, right: 40 };

  function draw(ctx, env) {
    var side = env.opts.side === 'right' ? 'right' : 'left';
    var set = SETS[side], th = env.theme, w = env.waves;
    var tEnd = env.now.t, seconds = env.effective.vent === 'none' ? 6 : 12;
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
    if (mx * 1.12 > span[side]) span[side] = Math.ceil(mx * 1.12 / set.step) * set.step;

    var showPit = env.opts.pit !== false && env.effective.vent !== 'none';
    var legend = set.traces.map(function (t) { return { text: t.name, color: th[t.color], lw: env.lw * t.lw }; });
    if (showPit) legend.push({ text: '胸腔内圧', color: th.air, dash: [5, 3] });

    var p = env.plot.plot(ctx, {
      w: env.w, h: env.h, theme: th, fs: env.fs, lw: env.lw,
      x: { min: -seconds, max: 0, label: '時間（秒。右端がいま）' },
      y: { min: Math.min(set.min, Math.floor(mn / 5) * 5), max: span[side], label: '圧（mmHg）' },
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
          p.note(tv, p.ymax, txt, { anchor: 'below', box: true, mono: true, color: th.ink });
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
      { id: 'side', type: 'segment', value: 'left', options: [{ value: 'left', label: '左心系' }, { value: 'right', label: '右心系' }] },
      { id: 'pit', type: 'toggle', label: '胸腔内圧', value: true }
    ],
    pointer: { hover: true },
    reading: {
      simple: 'モニターの波形と同じ見方です。右端がいま、左ほど前の時刻です。'
        + '山の高さが収縮期の圧、谷が拡張期の圧で、心室の線が動脈の線を上回っているあいだだけ弁が開いています。',
      precise: '各腔の圧を時間の関数として重ねています。左心系では大動脈圧・左室圧・左房圧、右心系では肺動脈圧・右室圧・右房圧です。'
        + '換気があるときは胸腔内圧も重ね、呼吸に伴う圧と脈圧の揺れを見られます。'
        + '値は 5 ミリ秒ごとに 12 秒ぶん記録しています。',
      axes: [
        { name: '横軸', text: '時間（秒）。0 がいまの時刻です。' },
        { name: '縦軸', text: '圧（mmHg）。' }
      ]
    },
    draw: draw
  });
})();
