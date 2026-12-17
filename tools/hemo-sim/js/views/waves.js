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
    },
    // 呼吸：気道内圧と胸腔内圧。圧の単位が cmH₂O なので、軸を分けて描く（1 mmHg ＝ 1.36 cmH₂O）
    air: {
      label: '呼吸',
      unit: 'cmH₂O',
      traces: [
        { key: 'paw', name: '気道内圧', color: 'air', lw: 1.6 },
        { key: 'pit', name: '胸腔内圧', color: 'ink2', lw: 1.15, toCm: true, dash: [5, 3] }
      ],
      min: -8, step: 5
    }
  };
  var CM_PER_MMHG = 1.36;
  function draw(ctx, env) {
    var side = SETS[env.opts.side] ? env.opts.side : 'left';
    var set = SETS[side], th = env.theme, w = env.waves;
    var tEnd = env.now.t, seconds = env.beat && env.beat.vent === 'none' ? 6 : 12;
    var tStart = tEnd - seconds;
    var scale = function (tr, v) { return tr.toCm ? v * CM_PER_MMHG : v; };

    // 目盛りの上限は、見えている範囲の最大値から決める
    var mx = 0, mn = set.min;
    App.eachWave(function (i) {
      if (w.t[i] < tStart) return;
      for (var k = 0; k < set.traces.length; k++) {
        var v = scale(set.traces[k], w[set.traces[k].key][i]);
        if (!isFinite(v)) continue;
        if (v > mx) mx = v;
        if (v < mn) mn = v;
      }
    });
    // 軸の上限：広げるのはすぐ、縮めるのはゆっくり（図ごと・パネルごとに持つ）
    var top = env.plot.autoMax(env.pointer, side, mx * 1.12, set.step, side === 'left' ? 150 : side === 'right' ? 40 : 20);

    var showPit = side !== 'air' && env.opts.pit !== false && !(env.beat && env.beat.vent === 'none');
    var legend = set.traces.map(function (t) { return { text: t.name, color: th[t.color], lw: env.lw * t.lw, dash: t.dash }; });
    if (showPit) legend.push({ text: '胸腔内圧', color: th.air, dash: [5, 3] });

    var p = env.plot.plot(ctx, {
      w: env.w, h: env.h, theme: th, fs: env.fs, lw: env.lw,
      x: { min: -seconds, max: 0, label: '時間（秒。右端がいま）' },
      y: { min: Math.min(set.min, Math.floor(mn / 5) * 5), max: top, label: '圧（' + (set.unit || 'mmHg') + '）' },
      legend: legend
    });
    if (!p) return;
    p.clip();

    function trace(key, color, lw, dash, toCm) {
      var pts = [];
      App.eachWave(function (i) {
        var tt = w.t[i] - tEnd;
        if (tt < -seconds) return;
        var v = w[key][i];
        pts.push(isFinite(v) ? [tt, toCm ? v * CM_PER_MMHG : v] : null);
      });
      p.line(pts, { color: color, lw: lw, dash: dash });
    }

    if (showPit) trace('pit', th.air, env.lw * 0.9, [5, 3]);
    for (var k = set.traces.length - 1; k >= 0; k--) {
      var t = set.traces[k];
      trace(t.key, th[t.color], env.lw * t.lw, t.dash, t.toCm);
    }
    p.unclip();
    // 単位の違いは注記で断る（胸腔内圧は計算では mmHg）
    if (side === 'air') {
      p.note(-seconds * 0.5, top, '胸腔内圧は換算して描いています（1 mmHg ＝ 1.36 cmH₂O）',
        { anchor: 'below', box: true, color: th.ink2, size: env.fs * 0.85 });
    }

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
          var labels = set.traces.map(function (tr) { return { value: scale(tr, w[tr.key][bestI]), color: th[tr.color] }; });
          p.probe(tv, labels);
          var txt = set.traces.map(function (tr) {
            var v = scale(tr, w[tr.key][bestI]);
            return tr.name + ' ' + (isFinite(v) ? v.toFixed(1) : '—');
          }).join('　');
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
      { id: 'side', type: 'segment', label: '描く圧', value: 'left',
        options: [{ value: 'left', label: '左心系' }, { value: 'right', label: '右心系' }, { value: 'air', label: '呼吸' }] },
      { id: 'pit', type: 'toggle', label: '胸腔内圧', value: true }
    ],
    pointer: { hover: true },
    describe: function (env) {
      var b = env.beat, v = env.store && env.store.vent;
      if (!b) return '';
      if (env.opts.side === 'air') {
        if (!v || b.vent === 'none') return '呼吸。いまは無呼吸で、気道内圧は動いていません';
        return '呼吸。最高気道内圧 ' + v.peak.toFixed(1) + '、プラトー圧 ' + v.plateau.toFixed(1)
          + '、内因性の呼気終末陽圧 ' + v.peepI.toFixed(1) + ' cmH₂O';
      }
      return env.opts.side === 'right'
        ? '右心系。肺動脈圧 ' + b.papSys.toFixed(0) + '/' + b.papDia.toFixed(0) + ' mmHg、右房圧 ' + b.cvp.toFixed(1) + ' mmHg'
        : '左心系。血圧 ' + b.sbp.toFixed(0) + '/' + b.dbp.toFixed(0) + ' mmHg、左房圧 ' + b.lap.toFixed(1) + ' mmHg';
    },
    reading: {
      simple: 'モニターの波形と同じ見方です。右端がいま、左ほど前の時刻です。'
        + '山の高さが収縮期の圧、谷が拡張期の圧で、心室の線が動脈の線を上回っているあいだだけ弁が開いています。',
      precise: '各腔の圧を時間の関数として重ねています。左心系では大動脈圧・左室圧・左房圧、右心系では肺動脈圧・右室圧・右房圧です。'
        + '換気があるときは胸腔内圧も重ね、呼吸に伴う圧と脈圧の揺れを見られます。'
        + '「呼吸」では気道内圧と胸腔内圧を cmH₂O の軸で描きます（胸腔内圧は計算では mmHg なので、1 mmHg ＝ 1.36 cmH₂O で換算しています）。'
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
