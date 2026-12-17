/* 図：心室の圧容量ループ（左室・右室）
 *
 * 約束の手本その 1。図は「いまの状態」を読むだけで、状態は書き換えない。
 * 読むのは store.beat のそろえた名前（lvV・lvP・edv・esv・esp・edp・lvRel など）だけ。
 * 詳しい約束は docs/UI.md。
 */
(function () {
  'use strict';
  var App = window.HemoApp;

  function loopPoints(V, P) {
    var pts = [];
    for (var j = 0; j < V.length; j++) pts.push([V[j], P[j]]);
    return pts;
  }

  function draw(ctx, env) {
    var b = env.beat;
    if (!b) return;
    var left = env.opts.side !== 'rv';
    var th = env.theme, plot = env.plot, st = env.pointer;
    // 1 拍ぶんの時系列（第 2 版では beat.wave の vLv・pLv／vRv・pRv。第 1 版の別名も見る）
    var wv = b.wave || {};
    var Vs = left ? (b.lvV || wv.vLv) : (b.rvV || wv.vRv);
    var Ps = left ? (b.lvP || wv.pLv) : (b.rvP || wv.pRv);
    if (!Vs || !Ps || !Vs.length) return;
    var edv = left ? b.edv : b.rvEdv, esv = left ? b.esv : b.rvEsv;
    var esp = left ? b.esp : b.rvEsp;
    var edp = left ? b.edp : (b.rvEdp != null ? b.rvEdp : null);
    var rel = left ? b.lvRel : b.rvRel;
    var off = b.pit + b.pperi;                  // 胸腔内圧と心膜の圧のぶんだけ持ち上がる
    var col = left ? th.lv : th.rv;
    var showRel = env.opts.relations !== false && rel;

    // 軸の上限：広げるのはすぐ、縮めるのはゆっくり（図ごと・パネルごとに持つ）
    var peak = 0, vmax = edv, i;
    for (i = 0; i < Ps.length; i++) if (Ps[i] > peak) peak = Ps[i];
    env.snapshots.forEach(function (s) { vmax = Math.max(vmax, (left ? s.beat.edv : s.beat.rvEdv) || 0); });
    var key = left ? 'lv' : 'rv';
    var Sv = plot.autoMax(st, key + 'V', vmax * 1.15, 50, left ? 150 : 150);
    var Sp = plot.autoMax(st, key + 'P', peak * 1.15, left ? 50 : 20, left ? 100 : 40);

    var legend = [{ text: 'いまの拍', color: col, lw: env.lw * 1.6 }];
    env.snapshots.forEach(function (s, k) {
      legend.push({ text: '記録 ' + s.name, color: th.snaps[k], dash: plot.SNAP_DASH[k], lw: env.lw * 1.1 });
    });
    if (showRel) {
      legend.push({ text: '圧容量関係（収縮末期・拡張期）', color: th.aux, lw: env.lw * 0.8 });
      legend.push({ text: '実効動脈エラスタンス', color: th.ink2, lw: env.lw * 0.8 });
    }
    if (env.opts.work) legend.push({ text: '1 拍の仕事量', color: col, fill: true });

    var p = plot.plot(ctx, {
      w: env.w, h: env.h, theme: th, fs: env.fs, lw: env.lw,
      x: { min: 0, max: Sv, label: (left ? '左室' : '右室') + 'の容量（mL）' },
      y: { min: 0, max: Sp, label: '圧（mmHg）' },
      legend: legend
    });
    if (!p) return;
    p.clip();

    // 仕事量（ループの内側）
    if (env.opts.work && Vs.length > 2) p.area(loopPoints(Vs, Ps), { color: col, alpha: 0.12 });

    var endESP = null, endEDP = null;
    if (showRel) {
      // 拡張期の圧容量関係（細い実線の曲線）
      var dia = [], n = 70, vv;
      for (i = 0; i <= n; i++) {
        vv = rel.v0 + (Sv - rel.v0) * i / n;
        dia.push([vv, rel.a * (Math.exp(rel.b * (vv - rel.v0)) - 1) + off]);
      }
      p.line(dia, { color: th.aux, lw: env.lw * 0.8 });
      // 収縮末期の圧容量関係（細い実線の直線）
      var vTop = rel.v0 + (Sp - off) / rel.ees;
      p.line([[rel.v0, off], [vTop, Sp]], { color: th.aux, lw: env.lw * 0.8 });
      endESP = [Math.min(vTop, Sv * 0.98), Math.min(Sp, off + rel.ees * (Sv * 0.98 - rel.v0))];
      for (i = dia.length - 1; i >= 0; i--) if (dia[i][1] < Sp * 0.95) { endEDP = dia[i]; break; }
      // 実効動脈エラスタンスの線（拡張末期容量から収縮末期の点へ）
      p.line([[edv, 0], [esv, esp]], { color: th.ink2, lw: env.lw * 0.8 });
    }

    // 記録のループ（線種と色で区別し、端に A・B・C の文字を添える）
    var snapLabels = [];
    env.snapshots.forEach(function (s, k) {
      var sw = s.beat.wave || {};
      var sv = left ? (s.beat.lvV || sw.vLv) : (s.beat.rvV || sw.vRv);
      var sp = left ? (s.beat.lvP || sw.pLv) : (s.beat.rvP || sw.pRv);
      if (!sv || !sv.length) return;
      p.line(loopPoints(sv, sp), { color: th.snaps[k], dash: plot.SNAP_DASH[k], lw: env.lw * 1.1, close: true });
      snapLabels.push({
        v: left ? s.beat.edv : s.beat.rvEdv,
        pr: (left ? s.beat.edp : s.beat.rvEdp) || 0,
        name: s.name, color: th.snaps[k]
      });
    });

    // いまのループ
    p.line(loopPoints(Vs, Ps), { color: col, lw: env.lw * 1.6, close: true });

    // 収縮末期（丸）と拡張末期（四角）の印
    p.dot(esv, esp, { color: th.eq, r: env.lw * 1.7 });
    if (edp != null) p.dot(edv, edp, { color: th.eq, r: env.lw * 1.7, shape: 'square' });

    // 回る点（書き出しでは止める）
    if (!env.exporting) {
      var idx = left ? env.now.I.LV : env.now.I.RV;
      p.dot(env.now.V[idx], env.now.P[idx], { color: col, r: env.lw * 2.4 });
    }
    p.unclip();

    // 注記（重ならない位置に置く。日本語を含むので本文の書体で）
    p.note(esv, esp, '収縮末期', { color: th.ink2, box: true });
    if (edp != null) p.note(edv, edp, '拡張末期', { color: th.ink2, box: true });
    snapLabels.forEach(function (s) {
      p.note(s.v, s.pr || 0, s.name, { color: s.color, weight: 600, box: true });
    });
    // 凡例を右の列に回せないほど狭いときは、線のそばに名前を直接書く
    if (showRel && p.legendDropped) {
      if (endESP) p.note(endESP[0], endESP[1], '収縮末期の関係', { color: th.ink3, size: env.fs * 0.8, anchor: 'left' });
      if (endEDP) p.note(endEDP[0], endEDP[1], '拡張期の関係', { color: th.ink3, size: env.fs * 0.8, anchor: 'left' });
    }
    if (left) {
      p.note(Sv * 0.97, Sp * 0.97, '駆出率 ' + (b.ef * 100).toFixed(0) + '%　1 回拍出量 ' + b.sv.toFixed(0) + ' mL',
        { anchor: 'left', color: th.ink2, box: true });
    }
    p.done();
  }

  function describe(env) {
    var b = env.beat;
    if (!b) return '';
    return env.opts.side === 'rv'
      ? '右室。拡張末期容量 ' + b.rvEdv.toFixed(0) + ' mL、収縮末期容量 ' + b.rvEsv.toFixed(0) + ' mL'
      : '左室。拡張末期容量 ' + b.edv.toFixed(0) + ' mL、収縮末期容量 ' + b.esv.toFixed(0) + ' mL、駆出率 ' + (b.ef * 100).toFixed(0) + '%';
  }

  App.registerView({
    id: 'lv-loop',
    name: '圧容量ループ',
    group: '心室',
    kind: 'canvas',
    controls: [
      { id: 'side', type: 'segment', label: '心室', value: 'lv', options: [{ value: 'lv', label: '左心系' }, { value: 'rv', label: '右心系' }] },
      { id: 'relations', type: 'toggle', label: '圧容量関係', value: true },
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
        { name: '線と印', text: '太い実線がいまの拍、記録 A は破線、B は一点鎖線、C は点線です。細い灰色の線が圧容量関係、細い濃い線が実効動脈エラスタンス。丸が収縮末期、四角が拡張末期です。' }
      ]
    },
    describe: describe,
    draw: draw
  });
})();
