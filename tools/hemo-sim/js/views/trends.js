/* 図：経過（拍ごとの値の時系列）
 *
 * 段を分けて縦に並べ、時間軸を共有する。
 *   血圧（収縮期・平均・拡張期）／心拍出量／心拍数／右房圧・左房圧／混合静脈血酸素飽和度
 * 操作した時点（store.marks）に縦線と短い名前の印。印どうしは段を変えて重ならないように置く。
 * 時間はシミュレーターの中の時間（秒）。store.history に時刻が無いあいだは、
 * 直近の拍の終わりの時刻（store.beat.t）から「拍の番号の差 × 60 ÷ 心拍数」を逆に積み上げて作る。
 * 表示する時間幅は 1 分・3 分・10 分の切り替え。
 * 読み取り：ポインターを置く（マウス・ペン）か、タップ・矢印キーで時刻を固定すると、右の列の値がその時刻の値になる。
 * 一時停止中も、残っている履歴（最大 900 拍）を読める。
 * 値が無いとき（null・undefined・非数）は、その点を飛ばして線を切る。
 */
(function () {
  'use strict';
  var App = window.HemoApp;
  if (!App || !App.registerView) return;

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---------- 段の定義 ---------- */
  // color：テーマの名前。同じ段に同じ系統の色を並べるときは、太さ・線種・ラベルで区別する。
  var STRIPS = [
    { id: 'bp', name: '血圧', unit: 'mmHg', weight: 1.45, min0: true, step: 20, floor: 120,
      series: [
        { key: 'sbp', lab: '収縮期', color: 'lv', w: 1.0, d: 0 },
        { key: 'map', lab: '平均', color: 'lv', w: 1.9, d: 0 },
        { key: 'dbp', lab: '拡張期', color: 'lv2', w: 1.0, d: 0, dash: [5, 3] }
      ] },
    { id: 'co', name: '心拍出量', unit: 'L/分', weight: 1, min0: true, step: 1, floor: 6,
      series: [{ key: 'co', lab: '心拍出量', color: 'co', w: 1.6, d: 1 }] },
    { id: 'hr', name: '心拍数', unit: '/分', weight: 1, min0: true, step: 20, floor: 100,
      series: [{ key: 'hr', lab: '心拍数', color: 'ink', w: 1.5, d: 0 }] },
    { id: 'fill', name: '右房圧・左房圧', unit: 'mmHg', weight: 1.15, min0: false, step: 5, floor: 15,
      series: [
        { key: 'cvp', lab: '右房圧', color: 'ra', w: 1.6, d: 1 },
        { key: 'lap', lab: '左房圧', color: 'la', w: 1.6, d: 1, dash: [7, 3] }
      ] },
    { id: 'svo2', name: '混合静脈血酸素飽和度', short: '混合静脈血 O₂ 飽和度', unit: '%', weight: 1, fixed: [0, 100], step: 25,
      series: [{ key: 'svo2', lab: '混合静脈血酸素飽和度', color: 'ink', w: 1.6, d: 0 }] }
  ];

  var SPANS = [{ value: 60, label: '1 分' }, { value: 180, label: '3 分' }, { value: 600, label: '10 分' }];

  // 混合静脈血酸素飽和度の正常範囲（文献確認済み：Crit Care 2011 の総説。計算側の定数があればそれを使う）
  function svo2Normal() {
    var c = window.HemoO2 && window.HemoO2.CONST;
    return (c && c.svo2Normal && c.svo2Normal.length === 2) ? c.svo2Normal : [65, 75];
  }

  /* ---------- 時刻をそろえる ---------- */

  /* 履歴の各拍に時刻（秒、拍の終わり）を付ける。
   * history に t があればそれを使う。無ければ、いちばん新しい拍の時刻から逆に積み上げる。
   * 戻り値：{ h: 履歴, t: 時刻の配列, byBeat(i) → 時刻 } */
  function timeline(store) {
    var h = (store && store.history) || [], n = h.length, t = new Array(n), k;
    if (!n) return { h: h, t: t, n: 0 };
    var useOwn = true;
    for (k = 0; k < n; k++) if (!h[k] || !fin(h[k].t)) { useOwn = false; break; }
    if (useOwn) { for (k = 0; k < n; k++) t[k] = h[k].t; }
    else {
      var b = store.beat, last = h[n - 1];
      var tEnd = b && fin(b.t) && b.beatIndex === last.i ? b.t
        : (b && fin(b.t) && fin(b.beatIndex) && fin(last.i) ? b.t - (b.beatIndex - last.i) * beatLen(last) : 0);
      t[n - 1] = tEnd;
      for (k = n - 1; k > 0; k--) {
        var gap = fin(h[k].i) && fin(h[k - 1].i) ? Math.max(1, h[k].i - h[k - 1].i) : 1;
        t[k - 1] = t[k] - gap * beatLen(h[k]);
      }
    }
    return { h: h, t: t, n: n };
  }
  function beatLen(e) { return e && fin(e.hr) && e.hr > 5 ? 60 / e.hr : 60 / 70; }

  // 印の時刻：その拍の終わり（操作は拍の切れ目で効き始める）
  function markTime(tl, beat) {
    var h = tl.h, n = tl.n;
    if (!n || !fin(beat)) return null;
    if (beat > h[n - 1].i) return tl.t[n - 1] + (beat - h[n - 1].i) * beatLen(h[n - 1]);
    if (beat < h[0].i) return null;
    // 二分探索
    var lo = 0, hi = n - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (h[mid].i <= beat) lo = mid; else hi = mid - 1; }
    return tl.t[lo] + (beat - h[lo].i) * beatLen(h[Math.min(n - 1, lo + 1)]);
  }

  // 時刻にいちばん近い拍（添字）
  function nearest(tl, tq) {
    var t = tl.t, n = tl.n;
    if (!n) return -1;
    var lo = 0, hi = n - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (t[mid] <= tq) lo = mid; else hi = mid; }
    return Math.abs(t[lo] - tq) <= Math.abs(t[hi] - tq) ? lo : hi;
  }

  /* ---------- 文字 ---------- */

  // 図の中の文字の大きさの下限（px）。これより小さく描かない（入らない注記・札・名前は省く）。
  var MIN_FONT = 11;
  function fz(v) { return Math.max(MIN_FONT, v); }
  function font(ctx, size, weight, mono, PK) {
    ctx.font = (weight ? weight + ' ' : '') + fz(size) + 'px ' + (mono ? PK.FONT_NUM : PK.FONT_UI);
  }
  function tw(ctx, s) { return ctx.measureText(s).width; }
  function fitText(ctx, text, maxW) {
    if (maxW <= 0) return '';
    if (tw(ctx, text) <= maxW) return text;
    var t = text;
    while (t.length > 1 && tw(ctx, t + '…') > maxW) t = t.slice(0, -1);
    return t.length > 1 ? t + '…' : '';
  }
  // 数の書体：小数点を含む数は本文の書体（B612 Mono は小数点の後ろが空いて見える。plot-kit の軸と同じ決まり）
  function numFont(ctx, size, weight, s, PK) { font(ctx, size, weight, String(s).indexOf('.') < 0, PK); }
  function fmt(v, d) { return fin(v) ? v.toFixed(d) : '—'; }
  function clock(sec) {
    if (!fin(sec)) return '—';
    var neg = sec < 0, s = Math.round(Math.abs(sec)), m = Math.floor(s / 60);
    s -= m * 60;
    return (neg ? '−' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function ago(sec) {
    if (!fin(sec)) return '';
    if (sec < 0.5) return 'いま';
    if (sec < 90) return Math.round(sec) + ' 秒前';
    return (sec / 60).toFixed(1).replace(/\.0$/, '') + ' 分前';
  }
  // 印の短い名前：括弧の中を、入れ子ごと落とす（「出血（中くらい（約 800 mL））」「出血（中くらい：約 800 mL）」→「出血」）。
  // 閉じていない括弧は、その先を落とす。対応の無い閉じ括弧は捨てる。何も残らなければ元の文字列。
  // 状態の名前は「病態の名前：段階の名前」（全角のコロン）の形にもなる（「出血：中くらい（約 800 mL）」
  // 「麻酔導入（静脈麻酔薬）：中くらい」→「出血」「麻酔導入」）。括弧の外のコロンから先は落とす。
  // ただし「症例：…」の印は、コロンの後ろが中身なので落とさない。
  function shortMark(text) {
    var src = String(text || ''), out = '', depth = 0, ch, i;
    var keepColon = /^\s*症例[：:]/.test(src);
    for (i = 0; i < src.length; i++) {
      ch = src.charAt(i);
      if (depth === 0 && !keepColon && (ch === '：' || ch === ':') && out.trim()) break;
      if (ch === '（' || ch === '(') depth++;
      else if (ch === '）' || ch === ')') { if (depth > 0) depth--; }
      else if (depth === 0) out += ch;
    }
    out = out.replace(/\s+/g, ' ').trim();
    return out || src;
  }

  /* 介入の印の末尾の「（開始）」「（中止）」。括弧ごと落とすと、止めた所の札が薬の名前だけになり
   * 「ここで入れた」と読めてしまうので、札に残す：
   *   「ノルアドレナリン：中（開始）」→「ノルアドレナリン：中」  「回路を外す（開始）」→「回路を外す：開始」
   *   「ノルアドレナリン（中止）」    →「ノルアドレナリン：中止」 */
  var ONOFF = /（(開始|中止)）\s*$/;
  function onOff(text) { var m = ONOFF.exec(String(text || '')); return m ? m[1] : null; }
  function bodyOf(text) { return String(text || '').replace(ONOFF, ''); }
  // 括弧の外のコロンの後ろ（介入の強さ）。「大動脈内バルーンパンピング：多（1 拍ごと）」→「多」。無ければ null
  function levelOf(text) {
    var src = String(text || ''), depth = 0, i, ch;
    for (i = 0; i < src.length; i++) {
      ch = src.charAt(i);
      if (depth === 0 && (ch === '：' || ch === ':')) return shortMark(src.slice(i + 1)) || null;
      if (ch === '（' || ch === '(') depth++;
      else if (ch === '）' || ch === ')') { if (depth > 0) depth--; }
    }
    return null;
  }
  // 札の「名前」と「添える言葉」。keepName：入り切らないときに名前のほうを残すか（始めた所は名前、止めた所は「中止」を残す）
  function markParts(text, prevText) {
    var oo = onOff(text), body = bodyOf(text), name = shortMark(body);
    if (oo === '中止') return { name: name, stage: '中止', keepName: false, stop: true };
    if (oo === '開始') return { name: name, stage: levelOf(body) || '開始', keepName: true, stop: false };
    // 病態・症例など：直前の印と名前が同じとき（段階だけを変えたとき）は、段階の名前を残す
    return { name: name, stage: prevText != null && shortMark(bodyOf(prevText)) === name ? stageOf(text) : null, keepName: false, stop: false };
  }

  // 段階の名前（括弧の中は落とした短い形）：「出血：中くらい（約 800 mL）」「出血（中くらい（約 800 mL））」→「中くらい」。無ければ null
  function stageOf(text) {
    var src = String(text || ''), i, depth = 0, ch, start = -1, inner = null;
    if (/^\s*症例[：:]/.test(src)) return null;
    // 括弧の外のコロンがあれば、その後ろ。無ければ最初の括弧の中身
    for (i = 0; i < src.length; i++) {
      ch = src.charAt(i);
      if (depth === 0 && (ch === '：' || ch === ':')) { start = i + 1; break; }
      if (ch === '（' || ch === '(') { if (depth === 0 && inner == null) inner = i + 1; depth++; }
      else if (ch === '）' || ch === ')') { if (depth > 0) depth--; }
    }
    var part;
    if (start >= 0) part = src.slice(start);
    else if (inner != null) {
      // 最初の括弧の中身（入れ子の括弧ごと）から、入れ子の括弧を落とす
      depth = 1; var j = inner, body = '';
      for (; j < src.length && depth > 0; j++) {
        ch = src.charAt(j);
        if (ch === '（' || ch === '(') depth++;
        else if (ch === '）' || ch === ')') depth--;
        if (depth > 0) body += ch;
      }
      part = body;
    } else return null;
    var st = shortMark(part);
    return st || null;
  }

  /* ---------- 軸の範囲 ---------- */

  function rangeOf(strip, tl, i0, i1, st) {
    if (strip.fixed) return { min: strip.fixed[0], max: strip.fixed[1] };
    var lo = Infinity, hi = -Infinity, k, j, v;
    for (k = i0; k <= i1; k++) {
      var e = tl.h[k];
      for (j = 0; j < strip.series.length; j++) {
        v = e && e[strip.series[j].key];
        if (fin(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
      }
    }
    if (!fin(hi)) { hi = strip.floor; lo = 0; }
    var max = App.store && window.PlotKit ? window.PlotKit.autoMax(st, 'max_' + strip.id, hi * 1.08 + strip.step * 0.1, strip.step, strip.floor) : strip.floor;
    var min = 0;
    if (!strip.min0) {
      // 負になりうる段（右房圧など）：下限は刻みに丸め、縮めるのは autoMax と同じ遅れで
      var needLo = Math.min(0, lo);
      var negMax = window.PlotKit.autoMax(st, 'neg_' + strip.id, -needLo + (needLo < 0 ? strip.step * 0.2 : 0), strip.step, 0);
      min = -negMax;
      if (min === 0 && lo >= 0) min = 0;
    }
    return { min: min, max: max };
  }

  /* ---------- 描画 ---------- */

  function draw(ctx, env) {
    var th = env.theme, PK = env.plot, fs = env.fs, lw = env.lw, st = env.pointer || {};
    var W = env.w, H = env.h;
    ctx.save();
    ctx.fillStyle = th.paper; ctx.fillRect(0, 0, W, H);
    var tl = timeline(env.store);
    if (tl.n < 2) {
      font(ctx, fs, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(fitText(ctx, '経過は、拍が 2 つ終わると出ます', W - fs * 2), W / 2, H / 2);
      ctx.restore();
      return;
    }

    var span = fin(env.opts && +env.opts.span) ? +env.opts.span : 180;
    var tFirst = tl.t[0], tLast = tl.t[tl.n - 1];
    // 右端がいま。履歴が時間幅より短いあいだは、左から埋まっていく
    var t1 = Math.max(tLast, tFirst + span), t0 = t1 - span;

    // 配置
    var side = W >= fs * 34;                                  // 右の列に値を出すか
    var colW = side ? clamp(fs * 9.6, W * 0.2, fs * 12) : 0;
    var mL = fs * 3.3, mR = side ? colW + fs * 0.8 : fs * 0.8;
    var x0 = mL, x1 = W - mR;
    if (x1 - x0 < fs * 6) { ctx.restore(); return; }
    var X = function (t) { return x0 + (t - t0) / (t1 - t0) * (x1 - x0); };
    var invX = function (px) { return t0 + (px - x0) / (x1 - x0) * (t1 - t0); };

    // 読み取りの時刻：ポインター（マウス・ペン）が優先、次に固定の読み取り
    var probeT = null, pinned = false;
    if (!env.exporting && env.hover && env.hover.x >= x0 - 2 && env.hover.x <= x1 + 2) probeT = clamp(invX(env.hover.x), tFirst, tLast);
    else if (!env.exporting && fin(st.pinT) && st.pinT >= Math.max(t0, tFirst) && st.pinT <= tLast) { probeT = st.pinT; pinned = true; }
    var probeK = probeT != null ? nearest(tl, probeT) : -1;
    if (probeK >= 0) probeT = tl.t[probeK];

    // 見出しの行（読み取りの時刻・時間幅）
    var headH = fs * 1.5;
    var headY = fs * 1.05;
    font(ctx, fs * 0.82, null, false, PK); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    var headL;
    if (env.exporting) {
      headL = (App.scenarioName ? App.scenarioName() + '　' : '') + '経過時間 ' + clock(tLast) + ' まで';
      ctx.fillStyle = th.ink2;
    } else if (probeK >= 0) {
      headL = (pinned ? '固定した時刻 ' : 'ポインターの時刻 ') + clock(probeT) + '（' + ago(tLast - probeT) + '）';
      ctx.fillStyle = th.ink;
    } else {
      headL = 'いま ' + clock(tLast) + (env.store && env.store.running ? '' : '（一時停止中。ポインターを置くと過去の値を読めます）');
      ctx.fillStyle = th.ink2;
    }
    // 右の列があるときは、列の見出し「拍ごとの値」を右に小さく添える（数値の帯は呼吸 1 周期の平均なので、食い違って見えないように）
    var colHead = side && !env.exporting ? '拍ごとの値' : null;
    ctx.fillText(fitText(ctx, headL, (colHead ? x1 + fs * 0.4 : W) - fs * 1.2), fs * 0.6, headY);
    if (colHead) {
      font(ctx, fz(fs * 0.72), null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'left';
      ctx.fillText(colHead, x1 + fs * 0.8, headY);
    }

    // 印（操作の時点）を時間幅の中だけ集める
    var marks = [], allMarks = (env.store && env.store.marks) || [];
    allMarks.forEach(function (m, mi) {
      var t = markTime(tl, m.beat);
      if (t == null || t < t0 - 1e-6 || t > t1 + 1e-6) return;
      // 直前の印と病態の名前が同じとき（段階だけを変えたとき）は、段階の名前を残す。介入は「強さ」か「開始」「中止」を残す
      var prev = mi > 0 ? allMarks[mi - 1] : null, mp = markParts(m.text, prev ? prev.text : null);
      marks.push({ t: t, text: String(m.text || ''), x: X(t), name: mp.name, stage: mp.stage, keepName: mp.keepName, stop: mp.stop });
    });
    // 同じ時点に重なった印はまとめる（例：基準へ戻す → 病態）
    marks.sort(function (a, b) { return a.t - b.t; });
    var merged = [];
    marks.forEach(function (m) {
      var p = merged[merged.length - 1];
      // 頭の三角が重なるほど近い印は 1 つにまとめる（名前は新しいほう。「ほか n」を添える）
      if (p && Math.abs(m.x - p.x) < Math.max(1.5, fs * 0.4)) { p.text = m.text; p.name = m.name; p.stage = m.stage; p.keepName = m.keepName; p.stop = m.stop; p.n++; p.all.push(m.text); }
      else merged.push({ t: m.t, x: m.x, text: m.text, name: m.name, stage: m.stage, keepName: m.keepName, stop: m.stop, n: 1, all: [m.text] });
    });

    // 印の札を段に分けて置く（左から順に、空いている最も上の段へ）。maxLanes 段まで。戻り値は使った段の数。
    var laneF = fz(fs * 0.76), laneH = laneF * 1.45, k;
    function placeLanes(maxLanes) {
      var lanesEnd = [], used = 0;
      font(ctx, laneF, 600, false, PK);
      merged.forEach(function (m, qi) {
        m.lane = -1; m.label = '';
        if (!maxLanes) return;
        var more = m.n > 1 ? '（ほか ' + (m.n - 1) + '）' : '';
        var label = m.name + (m.stage ? '：' + m.stage : '') + more;
        var r = -1;
        for (var q = 0; q < maxLanes; q++) if (lanesEnd[q] == null || m.x - laneF * 0.2 > lanesEnd[q]) { r = q; break; }
        if (r < 0) return;
        // 札の幅：右の端まで
        var room = (x1 + (side ? colW * 0.6 : 0)) - m.x - laneF * 0.9;
        room = Math.min(room, fs * 11);
        // 段階つきの名前が入らなければ、段階だけ（介入を始めた所は、強さより名前のほうを残す。
        // 止めた所は、何を止めたかが分かるように、名前を省略記号で縮めて「…：中止」を残す。名前が 2 文字も入らなければ「中止」だけ）
        if (m.stage && tw(ctx, label) > room) {
          if (m.keepName) label = m.name + more;
          else if (m.stop) {
            // 段が 1 つしか無いとき（4 枚表示など）は、次の印の札の場所を取らない幅までにする（縮めた札が次の札を押し出さないように）
            var nx = merged[qi + 1], room2 = maxLanes <= 1 && nx ? Math.min(room, nx.x - m.x - laneF * 1.6) : room;
            var tail = '：' + m.stage + more, nm = fitText(ctx, m.name, room2 - tw(ctx, tail));
            label = nm ? nm + tail : m.stage + more;
          } else label = m.stage + more;
        }
        m.label = fitText(ctx, label, room);
        if (!m.label) return;
        m.lane = r;
        used = Math.max(used, r + 1);
        lanesEnd[r] = m.x + laneF * 0.5 + tw(ctx, m.label) + laneF * 0.6;
      });
      return used;
    }

    /* 高さの割り振り。枠が低いときは、段階的に省いて、図の本体（線と軸の数字）は必ず描く：
     *   印の札の段を減らす → 印の札を省く（縦線と頭の三角は残す）→ 時間軸の名前を省く → 優先の低い段を省く
     * 段の名前は、線を隠さないように、段の上の行（見出しの行）に出す。 */
    var nameF = fz(fs * 0.78), hdrH = Math.max(nameF * 1.4, fs * 1.1), sGap = fs * 0.2;
    var tickF = fz(fs * 0.8), axF = fz(fs * 0.84);
    var axisFull = Math.max(fs * 2.7, fs * 0.3 + tickF * 1.2 + axF * 1.3), axisShort = fs * 0.3 + tickF * 1.35;
    var stripMin = Math.max(fs * 1.7, 24);      // 段の本体の最小の高さ（y の数字が 2 つ入る）
    var KEEP = ['bp', 'svo2', 'co', 'fill', 'hr'];     // 残す優先順（酸素の需給の講義なので、血圧の次に混合静脈血酸素飽和度）
    var laneTop = headH + fs * 0.1;
    var maxLanes0 = H > fs * 30 ? 3 : H > fs * 18 ? 2 : 1;
    function layoutFor(lanes, axName, nStrips) {
      var nl = placeLanes(lanes);
      var pTop = laneTop + (nl ? nl * laneH + fs * 0.25 : fs * 0.55);
      var axisH = axName ? axisFull : axisShort;
      var usable = H - pTop - axisH - nStrips * hdrH - (nStrips - 1) * sGap;
      return { lanes: lanes, nLanes: nl, plotTop: pTop, axisH: axisH, axName: axName, n: nStrips, usable: usable, ok: usable >= nStrips * stripMin };
    }
    var cand = [], lz;
    for (lz = maxLanes0; lz >= 1; lz--) cand.push([lz, true, 5]);
    cand.push([0, true, 5], [0, false, 5], [0, false, 4], [0, false, 3], [0, false, 2], [0, false, 1]);
    var lay = null, ci;
    for (ci = 0; ci < cand.length && !(lay && lay.ok); ci++) lay = layoutFor(cand[ci][0], cand[ci][1], cand[ci][2]);
    if (!lay.ok) lay.usable = Math.max(lay.usable, lay.n * 12);   // ここまで低い枠でも、線と軸は描く
    var plotTop = lay.plotTop, axisH = lay.axisH, usable = lay.usable;
    var keepIds = KEEP.slice(0, lay.n);
    var strips = STRIPS.filter(function (s) { return keepIds.indexOf(s.id) >= 0; });
    var dropped = STRIPS.filter(function (s) { return keepIds.indexOf(s.id) < 0; });
    st._geo2 = { lanes: lay.nLanes, axName: lay.axName, strips: strips.map(function (s) { return s.id; }), hdrH: hdrH };
    if (dropped.length && probeK < 0) {
      // 省いた段を見出しの行に書く（入るときだけ）
      font(ctx, fs * 0.74, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
      var dt = '省いた段：' + dropped.map(function (s) { return s.short || s.name; }).join('、');
      font(ctx, fs * 0.82, null, false, PK);
      var usedL = fs * 0.6 + tw(ctx, fitText(ctx, headL, W - fs * 1.2)) + fs * 1.2;
      font(ctx, fs * 0.74, null, false, PK);
      if (usedL + tw(ctx, dt) <= W - fs * 0.6) ctx.fillText(dt, W - fs * 0.6, headY);
    }

    // 時間幅に入る拍の範囲
    var i0 = Math.max(0, nearest(tl, t0) - 1), i1 = tl.n - 1;
    while (i0 < i1 && tl.t[i0 + 1] < t0) i0++;

    // 時間の目盛り
    var tStep = span <= 60 ? 10 : span <= 180 ? 30 : 60;
    var wsum = 0; strips.forEach(function (s) { wsum += s.weight; });
    var yy = plotTop;
    var stripBoxes = [];
    strips.forEach(function (s) {
      var h = usable * s.weight / wsum;
      stripBoxes.push({ s: s, hy: yy, y0: yy + hdrH, y1: yy + hdrH + h });
      yy += hdrH + h + sGap;
    });
    var yBottom = stripBoxes[stripBoxes.length - 1].y1;

    // 段ごとに描く
    stripBoxes.forEach(function (bx) {
      var s = bx.s, top = bx.y0, bot = bx.y1, hh = bot - top;
      var rg = rangeOf(s, tl, i0, i1, st);
      var Y = function (v) { return bot - (v - rg.min) / (rg.max - rg.min) * hh; };

      // 方眼の目盛り（横）と y の数字
      var labF = fz(fs * 0.78), labGap = Math.max(fs * 0.95, labF * 1.05);
      var yStep = s.fixed ? (hh > labGap * 5.5 ? s.step : hh > labGap * 2.8 ? 50 : 100)
        : PK.niceStep(rg.max - rg.min, Math.max(2, Math.floor(hh / Math.max(fs * 2.1, labF * 2.2))));   // 数字は少なくとも 2 つ（0 だけにしない）
      ctx.lineWidth = 1;
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      var lastLabY = Infinity;
      for (var v = Math.ceil(rg.min / yStep - 1e-9) * yStep; v <= rg.max + 1e-9; v += yStep) {
        var py = Math.round(Y(v)) + 0.5;
        ctx.strokeStyle = Math.abs(v) < 1e-9 ? th.axis : th.grid;
        ctx.beginPath(); ctx.moveTo(x0, py); ctx.lineTo(x1, py); ctx.stroke();
        // 数字：負の数と小数は本文の書体（B612 Mono は記号の後ろが空いて見える）。下から順に、詰まる数字は飛ばす
        var ly = clamp(py, top + labF * 0.45, bot - labF * 0.1);
        if (lastLabY - ly < labGap) continue;
        var lt = PK.fmtNum(v, yStep).replace('-', '−');
        font(ctx, labF, null, /^[0-9]+$/.test(lt), PK);
        ctx.fillStyle = th.ink3;
        ctx.fillText(lt, x0 - fs * 0.35, ly);
        lastLabY = ly;
      }
      // 縦の目盛り
      for (var tv = Math.ceil(t0 / tStep) * tStep; tv <= t1 + 1e-6; tv += tStep) {
        var px = Math.round(X(tv)) + 0.5;
        ctx.strokeStyle = th.grid;
        ctx.beginPath(); ctx.moveTo(px, top); ctx.lineTo(px, bot); ctx.stroke();
      }
      // 混合静脈血酸素飽和度の正常範囲（文献確認済み）
      if (s.id === 'svo2') {
        var nr = svo2Normal();
        ctx.save(); ctx.globalAlpha = 0.12; ctx.fillStyle = th.good;
        ctx.fillRect(x0, Y(nr[1]), x1 - x0, Y(nr[0]) - Y(nr[1])); ctx.restore();
      }
      // 枠（左と下）
      ctx.strokeStyle = th.axis; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x0, top); ctx.lineTo(x0, bot); ctx.lineTo(x1, bot); ctx.stroke();

      // 印の縦線（段の中）
      ctx.save();
      ctx.strokeStyle = th.ink3; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
      merged.forEach(function (m) { var mx = Math.round(m.x) + 0.5; ctx.beginPath(); ctx.moveTo(mx, top); ctx.lineTo(mx, bot); ctx.stroke(); });
      ctx.restore();

      // 線
      ctx.save();
      ctx.beginPath(); ctx.rect(x0, top - 1, x1 - x0, hh + 2); ctx.clip();
      // 血圧：収縮期と拡張期のあいだを薄く塗る
      if (s.id === 'bp') {
        ctx.beginPath();
        var started = false, back = [];
        for (k = i0; k <= i1; k++) {
          var e = tl.h[k];
          if (!e || !fin(e.sbp) || !fin(e.dbp)) continue;
          var ex = X(tl.t[k]);
          if (!started) { ctx.moveTo(ex, Y(e.sbp)); started = true; } else ctx.lineTo(ex, Y(e.sbp));
          back.push([ex, Y(e.dbp)]);
        }
        for (k = back.length - 1; k >= 0; k--) ctx.lineTo(back[k][0], back[k][1]);
        if (started) { ctx.globalAlpha = 0.08; ctx.fillStyle = th.lv; ctx.fill(); ctx.globalAlpha = 1; }
      }
      s.series.forEach(function (se) {
        ctx.strokeStyle = th[se.color] || th.ink;
        ctx.lineWidth = Math.max(1, lw * se.w * 0.8);
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.setLineDash(se.dash || []);
        ctx.beginPath();
        var on = false;
        for (k = i0; k <= i1; k++) {
          var val = tl.h[k] && tl.h[k][se.key];
          if (!fin(val)) { on = false; continue; }
          var qx = X(tl.t[k]), qy = Y(val);
          if (on) ctx.lineTo(qx, qy); else { ctx.moveTo(qx, qy); on = true; }
        }
        ctx.stroke();
      });
      ctx.setLineDash([]);
      ctx.restore();

      // 読み取りの点
      if (probeK >= 0) {
        var pe = tl.h[probeK], ppx = X(tl.t[probeK]);
        s.series.forEach(function (se) {
          var pv = pe && pe[se.key];
          if (!fin(pv)) return;
          var ppy = Y(pv);
          if (ppy < top - 1 || ppy > bot + 1) return;
          ctx.beginPath(); ctx.arc(ppx, ppy, lw * 1.5, 0, 6.2832);
          ctx.fillStyle = th[se.color] || th.ink; ctx.strokeStyle = th.paper; ctx.lineWidth = lw * 0.8;
          ctx.stroke(); ctx.fill();
        });
      }

      // 値（右の列、または見出しの行の右）と段の名前（見出しの行の左。線の上には置かない）
      var src = probeK >= 0 ? tl.h[probeK] : tl.h[tl.n - 1];
      var valW = drawValues(ctx, env, s, src, side, x1, top, bot, colW, bx.hy, hdrH);
      var unitT = '（' + s.unit + '）';
      font(ctx, nameF, 600, false, PK);
      var nx = fs * 0.6, maxNameW = x1 - nx - (valW ? valW + fs * 0.8 : 0);
      var nt = s.name + unitT;
      if (tw(ctx, nt) > maxNameW && s.short) nt = s.short + unitT;
      if (tw(ctx, nt) > maxNameW) nt = valW ? unitT : fitText(ctx, nt, maxNameW);
      if (tw(ctx, nt) <= maxNameW) {
        var ny = bx.hy + hdrH * 0.55;
        ctx.save(); ctx.fillStyle = th.paper; ctx.fillRect(nx - 2, ny - nameF * 0.62, tw(ctx, nt) + 4, nameF * 1.24); ctx.restore();
        ctx.fillStyle = th.ink2; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(nt, nx, ny);
        ctx.textBaseline = 'alphabetic';
      }
    });
    // 時間の目盛りの数字と軸の名前
    // 時刻の数字は本文の書体（B612 Mono はコロンの後ろが空いて「1: 00」に見える）
    font(ctx, fs * 0.8, null, false, PK);
    ctx.fillStyle = th.ink3; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (var tv2 = Math.ceil(t0 / tStep) * tStep; tv2 <= t1 + 1e-6; tv2 += tStep) {
      if (tv2 < 0) continue;
      var lx = X(tv2);
      var lab = clock(tv2);
      var half = tw(ctx, lab) / 2;
      if (lx - half < x0 - fs * 1.5 || lx + half > W - 2) continue;
      ctx.fillText(lab, lx, yBottom + fs * 0.3);
    }
    if (lay.axName) {
      font(ctx, fs * 0.84, null, false, PK); ctx.fillStyle = th.ink2; ctx.textBaseline = 'bottom';
      var axT = '経過時間（分:秒。シミュレーターの中の時間）';
      ctx.fillText(fitText(ctx, axT, x1 - x0), (x0 + x1) / 2, H - fs * 0.1);
    }

    // 印の縦線（段のあいだも通す）と札
    ctx.save();
    ctx.strokeStyle = th.ink3; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
    merged.forEach(function (m) {
      var mx = Math.round(m.x) + 0.5;
      var ytop = m.lane >= 0 ? laneTop + m.lane * laneH + laneH * 0.5 : plotTop - fs * 0.2;
      ctx.beginPath(); ctx.moveTo(mx, ytop); ctx.lineTo(mx, yBottom); ctx.stroke();
    });
    ctx.restore();
    merged.forEach(function (m) {
      var mx = Math.round(m.x) + 0.5;
      // 印の頭（小さな三角）
      ctx.fillStyle = th.ink2;
      ctx.beginPath(); ctx.moveTo(mx - fs * 0.3, plotTop - fs * 0.45); ctx.lineTo(mx + fs * 0.3, plotTop - fs * 0.45); ctx.lineTo(mx, plotTop - fs * 0.05); ctx.closePath(); ctx.fill();
      if (m.lane < 0 || !m.label) return;
      var ly = laneTop + m.lane * laneH;
      font(ctx, laneF, 600, false, PK);
      var lw2 = tw(ctx, m.label);
      ctx.save(); ctx.globalAlpha = 0.9; ctx.fillStyle = th.paper;
      ctx.fillRect(mx + laneF * 0.25, ly + laneH * 0.08, lw2 + laneF * 0.5, laneH * 0.84); ctx.restore();
      ctx.fillStyle = th.ink2; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(m.label, mx + laneF * 0.5, ly + laneH * 0.52);
    });

    // 読み取りの縦線
    if (probeK >= 0) {
      var qx = Math.round(X(probeT)) + 0.5;
      ctx.save();
      ctx.strokeStyle = pinned ? th.accent : th.axis; ctx.lineWidth = pinned ? 1.6 : 1.2; ctx.setLineDash(pinned ? [] : [3, 3]);
      ctx.beginPath(); ctx.moveTo(qx, plotTop - fs * 0.1); ctx.lineTo(qx, yBottom); ctx.stroke();
      ctx.restore();
      // 直前の操作
      var prev = null;
      ((env.store && env.store.marks) || []).forEach(function (m) {
        var t = markTime(tl, m.beat);
        if (t != null && t <= probeT + 1e-6 && (!prev || t >= prev.t)) prev = { t: t, text: m.text };
      });
      if (prev && side) {
        font(ctx, fs * 0.74, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
        var pt = '直前の操作：' + prev.text + '（その ' + Math.round(probeT - prev.t) + ' 秒後）';
        font(ctx, fs * 0.82, null, false, PK);
        var used = tw(ctx, headL) + fs * 1.6;
        font(ctx, fs * 0.74, null, false, PK);
        ctx.fillText(fitText(ctx, pt, W - fs * 0.6 - used), W - fs * 0.6, headY);
      }
    }

    // 記録が時間幅に入りきらないとき（古い履歴は消える）
    if (tFirst > t0 + 1 && tl.n >= 900) {
      font(ctx, fs * 0.72, null, false, PK); ctx.fillStyle = th.ink3; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText('残すのは直近 900 拍まで', X(tFirst) + fs * 0.3, stripBoxes[0].y0 + fs * 0.3);
    }

    // 書き出しでは、図の外の文脈（いまの状態の名前）を添える
    st._geo = { x0: x0, x1: x1, t0: t0, t1: t1, tFirst: tFirst, tLast: tLast, lay: st._geo2 };
    ctx.restore();
  }

  // 値の表示。side なら右の列に大きく、そうでなければ段の見出しの行の右に（線の上には置かない）。
  // 戻り値：見出しの行で使った幅（右の列のときは 0）
  function drawValues(ctx, env, s, e, side, x1, top, bot, colW, hy, hdrH) {
    var th = env.theme, PK = env.plot, fs = env.fs;
    var items = s.series.map(function (se) {
      return { se: se, txt: fmt(e && e[se.key], se.d), color: th[se.color] || th.ink };
    });
    if (side) {
      var cx = x1 + fs * 0.8, hh = bot - top;
      // 段の名前（短く）
      var big = clamp(Math.min(hh * 0.42, fs * 1.7), fs * 0.95, fs * 1.7);
      if (s.id === 'bp') {
        // 収縮期/拡張期 を大きく、平均を下に
        var sb = items[0].txt + '/' + items[2].txt;
        numFont(ctx, big, 600, sb, PK);
        ctx.fillStyle = items[0].color; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        var by = top + Math.min(hh * 0.5, fs * 0.4 + big);
        ctx.fillText(sb, cx, by);
        var sw = tw(ctx, sb);
        font(ctx, fs * 0.68, null, false, PK); ctx.fillStyle = th.ink3;
        if (sw + fs * 0.3 + tw(ctx, 'mmHg') < colW) ctx.fillText('mmHg', cx + sw + fs * 0.25, by);
        if (by + fs * 1.1 <= bot + fs * 0.2) {
          font(ctx, fs * 0.78, null, false, PK); ctx.fillStyle = th.ink2;
          var mt = '平均 ', mw = tw(ctx, mt);
          ctx.fillText(mt, cx, by + fs * 1.1);
          numFont(ctx, fs * 0.95, 600, items[1].txt, PK); ctx.fillStyle = items[1].color;
          ctx.fillText(items[1].txt, cx + mw, by + fs * 1.1);
        }
        return 0;
      }
      var n = items.length;
      if (n === 1) {
        var it = items[0];
        numFont(ctx, big, 600, it.txt, PK); ctx.fillStyle = it.color; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        var y1 = top + Math.min(hh * 0.5 + big * 0.35, fs * 0.4 + big);
        ctx.fillText(it.txt, cx, y1);
        var w1 = tw(ctx, it.txt);
        font(ctx, fs * 0.68, null, false, PK); ctx.fillStyle = th.ink3;
        if (w1 + fs * 0.3 + tw(ctx, s.unit) < colW) ctx.fillText(s.unit, cx + w1 + fs * 0.25, y1);
        return 0;
      }
      // 2 つ（右房圧・左房圧）：名前を添えて 2 行
      var rowH = Math.min(hh / 2, fs * 1.6), f2 = clamp(rowH * 0.78, fs * 0.85, fs * 1.25);
      items.forEach(function (it2, i) {
        var yb = top + rowH * (i + 1) - rowH * 0.18;
        font(ctx, fs * 0.74, null, false, PK); ctx.fillStyle = th.ink2; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        var lab = it2.se.lab + ' ';
        ctx.fillText(lab, cx, yb);
        var lx = cx + tw(ctx, lab);
        // 線種の見本（色だけに頼らない）
        numFont(ctx, f2, 600, it2.txt, PK); ctx.fillStyle = it2.color;
        ctx.fillText(it2.txt, lx, yb);
        var w2 = tw(ctx, it2.txt);
        ctx.save(); ctx.strokeStyle = it2.color; ctx.lineWidth = Math.max(1.4, env.lw * 0.9); ctx.setLineDash(it2.se.dash || []);
        var kx = lx + w2 + fs * 0.35;
        if (kx + fs * 1.4 < cx + colW) { ctx.beginPath(); ctx.moveTo(kx, yb - f2 * 0.32); ctx.lineTo(kx + fs * 1.4, yb - f2 * 0.32); ctx.stroke(); }
        ctx.restore();
      });
      return 0;
    }
    // 狭いとき：見出しの行の右に並べる
    var f = fs * 0.86, x = x1, y = hy + hdrH * 0.55;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    var parts = s.id === 'bp'
      ? [{ t: items[0].txt + '/' + items[2].txt, c: items[0].color }, { t: '（' + items[1].txt + '）', c: items[1].color }]
      : items.map(function (it3, i) { return { t: (i ? ' / ' : '') + (items.length > 1 ? it3.se.lab + ' ' : '') + it3.txt, c: it3.color }; });
    var total = 0;
    parts.forEach(function (p) { numFont(ctx, f, 600, p.t, PK); total += tw(ctx, p.t); });
    for (var i = parts.length - 1; i >= 0; i--) {
      numFont(ctx, f, 600, parts[i].t, PK); ctx.fillStyle = parts[i].c;
      ctx.fillText(parts[i].t, x, y);
      x -= tw(ctx, parts[i].t);
    }
    ctx.textBaseline = 'alphabetic';
    return total;
  }

  /* ---------- 操作 ---------- */

  function pinAt(pos, env) {
    var g = env.pointer && env.pointer._geo;
    if (!g || !pos) return;
    if (pos.x < g.x0 - 4 || pos.x > g.x1 + 4) { env.pointer.pinT = null; return; }
    var t = g.t0 + (pos.x - g.x0) / (g.x1 - g.x0) * (g.t1 - g.t0);
    env.pointer.pinT = clamp(t, g.tFirst, g.tLast);
  }

  function key(k, env) {
    var st = env.pointer || {}, tl = timeline(env.store);
    if (tl.n < 2) return false;
    if (k === 'Escape') { if (fin(st.pinT)) { st.pinT = null; return true; } return false; }
    if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return false;
    var g = st._geo;
    var idx = fin(st.pinT) ? nearest(tl, st.pinT) : tl.n - 1;
    if (k === 'ArrowLeft') idx--;
    else if (k === 'ArrowRight') idx++;
    else if (k === 'Home') idx = g ? nearest(tl, Math.max(g.t0, g.tFirst)) : 0;
    else idx = tl.n - 1;
    idx = clamp(idx, 0, tl.n - 1);
    if (g && tl.t[idx] < g.t0) idx = Math.min(tl.n - 1, nearest(tl, g.t0) + 1);
    st.pinT = tl.t[idx];
    return true;
  }

  function describe(env) {
    var tl = timeline(env.store);
    if (tl.n < 1) return '経過はまだありません';
    var e = tl.h[tl.n - 1];
    var span = fin(env.opts && +env.opts.span) ? +env.opts.span : 180;
    var s = '直近 ' + Math.round(span / 60) + ' 分。いまの値：血圧 ' + fmt(e.sbp, 0) + '/' + fmt(e.dbp, 0) + '（平均 ' + fmt(e.map, 0) + '）mmHg、'
      + '心拍出量 ' + fmt(e.co, 1) + ' L/分、心拍数 ' + fmt(e.hr, 0) + '/分、右房圧 ' + fmt(e.cvp, 1) + '、左房圧 ' + fmt(e.lap, 1) + ' mmHg、'
      + '混合静脈血酸素飽和度 ' + fmt(e.svo2, 0) + '%。';
    var m = (env.store && env.store.marks) || [];
    if (m.length) s += '最後の操作：' + m[m.length - 1].text + '。';
    return s;
  }

  var C = window.HemoContent && window.HemoContent.readings && window.HemoContent.readings.trends;
  App.registerView({
    id: 'trends',
    name: '経過',
    group: '全体',
    kind: 'canvas',
    controls: [
      { id: 'span', type: 'segment', label: '表示する時間幅', value: 180, options: SPANS }
    ],
    pointer: {
      hover: true,
      down: function (pos, env) { pinAt(pos, env); },
      dbl: function (pos, env) { if (env.pointer) env.pointer.pinT = null; },
      key: key
    },
    reading: C || {
      simple: '主な数値が、時間とともにどう動いたかを並べた図です。縦線は操作をした時点の印です。',
      precise: '拍ごとに集計した値の時系列です。時間はシミュレーターの中の時間で数えます。',
      axes: [
        { name: '横軸', text: '経過時間（シミュレーターの中の時間）。右端がいまです。' },
        { name: '縦軸', text: '段ごとに単位が違います。' }
      ]
    },
    describe: describe,
    draw: draw,
    // 試験と点検のための内部の道具（画面は使わない）
    debug: { timeline: timeline, markTime: markTime, nearest: nearest, shortMark: shortMark, stageOf: stageOf, markParts: markParts }
  });
})();
