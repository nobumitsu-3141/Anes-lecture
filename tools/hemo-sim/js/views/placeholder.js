/* まだ無い図の代わりに出す、控えめな「準備中」の図
 *
 * placeholder: true を付けて登録してあるので、本物を同じ id で登録すれば、読み込みの順に関係なく本物に置き換わる。
 * 「酸素の需給」は、Canvas を持たない DOM の図の手本も兼ねている。
 */
(function () {
  'use strict';
  var App = window.HemoApp;

  var PLANNED = [
    { id: 'eq3d', name: '3 次元の循環平衡', group: '循環平衡',
      x: { min: -4, max: 22, label: '右房圧（mmHg）' }, y: { min: 0, max: 10, label: '流量（L/分）' },
      what: '静脈還流平面、統合心拍出量曲線、平衡点、壁への投影、回転と拡大' },
    { id: 'guyton2d', name: '古典的な循環平衡', group: '循環平衡',
      x: { min: -4, max: 22, label: '右房圧（mmHg）' }, y: { min: 0, max: 10, label: '流量（L/分）' },
      what: '静脈還流曲線と心機能曲線、その交点' },
    { id: 'wiggers', name: '1 拍の図', group: '時間の経過',
      x: { min: 0, max: 1, label: '1 拍の中の時間（秒）' }, y: { min: 0, max: 140, label: '圧（mmHg）' },
      what: '圧・容量・流量を縦にそろえ、弁の開閉と時相を帯で示す' },
    { id: 'schematic', name: '循環の模式図', group: '全体',
      x: { min: 0, max: 10, label: '', grid: false }, y: { min: 0, max: 10, label: '', grid: false },
      what: '4 心腔・弁・血管・肺。大きさは容量、流れは粒子、血液の場所は水位で' },
    { id: 'trends', name: '経過', group: '時間の経過',
      x: { min: -120, max: 0, label: '拍（右端がいま）' }, y: { min: 0, max: 140, label: '圧・流量' },
      what: '拍ごとの血圧・流量・充満圧の推移と、操作した時点の印' }
  ];

  PLANNED.forEach(function (spec) {
    App.registerView({
      id: spec.id,
      name: spec.name,
      group: spec.group,
      kind: 'canvas',
      placeholder: true,
      reading: {
        simple: 'この図はこれから入ります。' + spec.what + 'を描く予定です。',
        precise: '図の担当が実装します。軸の取り方と線の意味は、実装のときにここへ書き込みます。'
      },
      draw: function (ctx, env) {
        var th = env.theme;
        var p = env.plot.plot(ctx, {
          w: env.w, h: env.h, theme: th, fs: env.fs, lw: env.lw,
          x: spec.x, y: spec.y
        });
        if (!p) return;
        // 準備中であることが分かる、控えめな枠
        var x0 = spec.x.min + (spec.x.max - spec.x.min) * 0.08;
        var x1 = spec.x.max - (spec.x.max - spec.x.min) * 0.08;
        var y0 = spec.y.min + (spec.y.max - spec.y.min) * 0.12;
        var y1 = spec.y.max - (spec.y.max - spec.y.min) * 0.12;
        p.clip();
        p.line([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]],
          { color: th.line, dash: [6, 5], lw: 1 });
        p.unclip();
        // 「準備中」と、描く予定のもの（枠の幅で折り返す。軸の名前に重ならない）
        var cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2, maxW = (p.x1 - p.x0) * 0.8, size = env.fs * 0.9;
        ctx.save();
        ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = th.ink3;
        ctx.font = '600 ' + (env.fs * 1.2) + 'px ' + p.FONT_UI;
        ctx.fillText('準備中', cx, cy - size * 0.4);
        ctx.font = size + 'px ' + p.FONT_UI;
        var lines = [], line = '';
        Array.prototype.forEach.call(spec.what, function (ch) {
          // 句読点と閉じ括弧は行の頭に置かない
          if (ctx.measureText(line + ch).width > maxW && line && '、。）」'.indexOf(ch) < 0) { lines.push(line); line = ch.trim(); }
          else line += ch;
        });
        if (line) lines.push(line);
        lines.forEach(function (t, i) { ctx.fillText(t, cx, cy + size * (1.3 + i * 1.4)); });
        ctx.restore();
        p.done();
      }
    });
  });

  /* ---- DOM で作る図の手本：酸素の需給の表 ---- */
  App.registerView({
    id: 'oxygen',
    name: '酸素の需給',
    group: '全体',
    kind: 'dom',
    placeholder: true,
    reading: {
      simple: '体に届く酸素の量（運搬量）と、体が使う量（消費量）を並べた表です。'
        + '届く量が減ると、体は取り出す割合（摂取率）を上げて間に合わせます。',
      precise: '酸素運搬量は、全身への流量と動脈血酸素含量の積です。'
        + '混合静脈血酸素飽和度は Fick の式から求めています。'
        + '酸素の計算（js/oxygen.js）が入ると、供給依存の判定と不足分もここに出ます。'
    },
    mount: function (host, env) {
      host.appendChild(document.createElement('div'));
      this.update(host, env);
    },
    update: function (host, env) {
      var b = env.beat;
      if (!b) return;
      var box = host.firstChild;
      while (box.firstChild) box.removeChild(box.firstChild);
      var rows = [
        ['全身への流量', b.flow.toFixed(2), 'L/分'],
        ['動脈血酸素含量', b.cao2.toFixed(1), 'mL/dL'],
        ['酸素運搬量', b.do2.toFixed(0), 'mL/分'],
        ['酸素消費量', b.vo2.toFixed(0), 'mL/分'],
        ['酸素摂取率', (b.er * 100).toFixed(0), '%'],
        ['混合静脈血酸素飽和度', b.svo2.toFixed(0), '%']
      ];
      var t = document.createElement('table');
      t.className = 'grid';
      var tb = document.createElement('tbody');
      rows.forEach(function (r) {
        var tr = document.createElement('tr');
        ['', 'num', ''].forEach(function (cls, i) {
          var td = document.createElement('td');
          td.className = cls;
          td.textContent = r[i];
          tr.appendChild(td);
        });
        tb.appendChild(tr);
      });
      t.appendChild(tb);
      box.appendChild(t);
      var note = document.createElement('p');
      note.className = 'note';
      note.textContent = '酸素の計算（js/oxygen.js）が入るまでは、Fick の式だけを使った仮の値です。';
      box.appendChild(note);
    }
  });
})();
