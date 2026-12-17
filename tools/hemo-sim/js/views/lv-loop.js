/* 図：心室の圧容量ループ（左室・右室）
 *
 * 約束の手本その 1。図は「いまの状態」を読むだけで、状態は書き換えない。
 * 詳しい約束は docs/UI.md。
 */
(function () {
  'use strict';
  var App = window.HemoApp;

  // 軸の目盛りは、はみ出したときだけ広げる（毎コマ跳ねないように）
  var scale = { lv: { v: 200, p: 150 }, rv: { v: 250, p: 50 } };
  function grow(s, key, need, step) { if (need > s[key]) s[key] = Math.ceil(need / step) * step; }

  function draw(ctx, env) {
    var b = env.beat;
    if (!b) return;
    var left = env.opts.side !== 'rv';
    var e = env.effective, th = env.theme, S = left ? scale.lv : scale.rv;

    var Vs = left ? b.lvV : b.rvV, Ps = left ? b.lvP : b.rvP;
    var edv = left ? b.edv : b.rvEdv, esv = left ? b.esv : b.rvEsv;
    var esp = left ? b.esp : b.rvEsp, edp = left ? b.edp : null;
    var ees = left ? e.eesLv : e.eesRv, v0 = left ? e.v0Lv : e.v0Rv;
    var ea = left ? e.aLv : e.aRv, eb = (left ? e.bLv * e.stiffLv : e.bRv * e.stiffRv);
    var off = b.pit + b.pperi;                  // 胸腔内圧と心膜の圧のぶんだけ持ち上がる
    var col = left ? th.lv : th.rv;

    var peak = 0, i;
    for (i = 0; i < Ps.length; i++) if (Ps[i] > peak) peak = Ps[i];
    grow(S, 'v', edv * 1.15, 50);
    grow(S, 'p', peak * 1.15, left ? 50 : 20);
    env.snapshots.forEach(function (s) {
      grow(S, 'v', (left ? s.beat.edv : s.beat.rvEdv) * 1.15, 50);
    });

    var legend = [{ text: 'いまの拍', color: col, lw: env.lw * 1.6 }];
    env.snapshots.forEach(function (s, k) {
      legend.push({ text: '記録 ' + s.name, color: th.snaps[k], dash: [6, 4] });
    });
    if (env.opts.relations !== false) {
      legend.push({ text: '収縮末期の圧容量関係', color: th.aux, dash: [8, 5] });
      legend.push({ text: '拡張期の圧容量関係', color: th.aux, dash: [2, 4] });
      legend.push({ text: '実効動脈エラスタンス', color: th.la, lw: env.lw });
    }
    if (env.opts.work) legend.push({ text: '1 拍の仕事量', color: col, fill: true });

    var p = env.plot.plot(ctx, {
      w: env.w, h: env.h, theme: th, fs: env.fs, lw: env.lw,
      x: { min: 0, max: S.v, label: (left ? '左室' : '右室') + 'の容量（mL）' },
      y: { min: 0, max: S.p, label: '圧（mmHg）' },
      legend: legend
    });
    if (!p) return;
    p.clip();

    // 仕事量（ループの内側）
    if (env.opts.work && Vs.length > 2) {
      var poly = [];
      for (i = 0; i < Vs.length; i++) poly.push([Vs[i], Ps[i]]);
      p.area(poly, { color: col, alpha: 0.12 });
    }

    if (env.opts.relations !== false) {
      // 拡張期の圧容量関係
      var dia = [], n = 70, vv, pp;
      for (i = 0; i <= n; i++) {
        vv = v0 + (S.v - v0) * i / n;
        pp = ea * (Math.exp(eb * (vv - v0)) - 1) + off;
        dia.push([vv, pp]);
      }
      p.line(dia, { color: th.aux, dash: [2, 4], lw: env.lw * 0.8 });
      // 収縮末期の圧容量関係
      p.line([[v0, off], [v0 + (S.p - off) / ees, S.p]], { color: th.aux, dash: [8, 5], lw: env.lw * 0.9 });
      // 実効動脈エラスタンスの線（拡張末期容量から収縮末期の点へ）
      p.line([[edv, 0], [esv, esp]], { color: th.la, lw: env.lw });
    }

    // 記録のループ
    env.snapshots.forEach(function (s, k) {
      var sv = left ? s.beat.lvV : s.beat.rvV, sp = left ? s.beat.lvP : s.beat.rvP;
      if (!sv || !sv.length) return;
      var pts = [];
      for (var j = 0; j < sv.length; j++) pts.push([sv[j], sp[j]]);
      p.line(pts, { color: th.snaps[k], dash: [6, 4], lw: env.lw * 0.95, close: true });
    });

    // いまのループ
    var cur = [];
    for (i = 0; i < Vs.length; i++) cur.push([Vs[i], Ps[i]]);
    p.line(cur, { color: col, lw: env.lw * 1.6, close: true });

    // 弁が開く・閉じるあたりの印（収縮末期と拡張末期）
    p.dot(esv, esp, { color: th.eq, r: env.lw * 1.7 });
    if (edp != null) p.dot(edv, edp, { color: th.eq, r: env.lw * 1.7, shape: 'square' });

    // 回る点（書き出しでは止める）
    if (!env.exporting) {
      var idx = left ? env.now.I.LV : env.now.I.RV;
      p.dot(env.now.V[idx], env.now.P[idx], { color: col, r: env.lw * 2.4 });
    }

    p.unclip();

    // 注記（重ならない位置に置く）
    p.note(esv, esp, '収縮末期', { color: th.ink2, box: true });
    if (edp != null) p.note(edv, edp, '拡張末期', { color: th.ink2, box: true });
    if (left) {
      p.note(S.v * 0.97, S.p * 0.97, '駆出率 ' + (b.ef * 100).toFixed(0) + '％　1 回拍出量 ' + b.sv.toFixed(0) + ' mL',
        { anchor: 'left', color: th.ink2, mono: true, box: true });
    }
    p.done();
  }

  App.registerView({
    id: 'lv-loop',
    name: '圧容量ループ',
    group: '心室',
    kind: 'canvas',
    controls: [
      { id: 'side', type: 'segment', value: 'lv', options: [{ value: 'lv', label: '左心系' }, { value: 'rv', label: '右心系' }] },
      { id: 'relations', type: 'toggle', label: '関係の線', value: true },
      { id: 'work', type: 'toggle', label: '仕事量', value: false }
    ],
    reading: {
      simple: '横が心室の中の血液の量、縦がその中の圧です。1 拍のあいだに点は反時計回りに 1 周します。'
        + '右に広いほどよく広がり、上に高いほど強く押し出しています。囲まれた面積が、その 1 拍の仕事の大きさです。',
      precise: '圧容量ループです。左上の角（収縮末期）を通る直線の傾きが収縮末期エラスタンスで、収縮の強さを表します。'
        + '右下の角（拡張末期）を通る曲線が拡張期の圧容量関係で、心室の硬さを表します。'
        + '拡張末期容量と収縮末期の点を結ぶ直線の傾き（符号を除く）が実効動脈エラスタンスで、動脈側の負荷を表します。'
        + '圧には胸腔内圧と心膜の圧が含まれます。',
      axes: [
        { name: '横軸', text: '心室の容量（mL）。0 は心室が空の状態です。' },
        { name: '縦軸', text: '心室の圧（mmHg）。大気圧を 0 とした値です。' },
        { name: '印', text: '丸が収縮末期、四角が拡張末期です。' }
      ]
    },
    draw: draw
  });
})();
