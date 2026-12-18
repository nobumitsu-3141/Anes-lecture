/* 図：1 拍の図（ウィガース図）
 *
 * 直近の 1 拍（または 2 拍）を、時間軸をそろえて縦に 3 段に並べる：
 *   (1) 圧（左室・大動脈・左房／右室・肺動脈・右房）
 *   (2) 心室の容量
 *   (3) 弁を通る流量（大動脈弁・僧帽弁／肺動脈弁・三尖弁）
 * 4 つの時相（充満・等容収縮・駆出・等容弛緩）を帯で示し、弁の開閉に縦線と印を付ける。心房収縮の位置も示す。
 * 充満（拡張期）は心室の収縮が始まるまで（房室弁が閉じたあとの短い区間を含む）、等容収縮は収縮の始まりから動脈弁が開くまで。
 * 弁の開閉の縦線と印は、実際に流量の符号が変わった時点に置く（帯の境目と少しずれることがある）。
 * 3 段の左の余白は、3 段ぶんの目盛りの幅の最大でそろえる（同じ時刻が 3 段で同じ横位置になる）。
 *
 * 時相は、弁を通る流量の符号から決める（計算部分の valveT と同じ定義：流量が正＝開いている）。
 * valveT は拍ごとに最初の開閉しか残さない（徐脈で拡張中期に流量が 0 になると「開く」が早く記録される）ので、
 * 帯と縦線は 1 拍ぶんの時系列から求め直し、valveT は時系列が無いときの予備にだけ使う。
 *
 * 図は読むだけ。読むのは env.beat.wave・env.beat.valveT・env.beat の集計の名前と、env.snapshots。
 */
(function () {
  'use strict';
  var App = window.HemoApp;
  var NOVAL = '—';

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  // 図の中の文字の下限（plot-kit と同じ 11px）。入りきらない注記は小さくせずに省く
  function fz(v) { var m = (window.PlotKit && window.PlotKit.MIN_FONT) || 11; return Math.max(m, v); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  // 幅に入らない文字列を省略記号で切る
  function fitText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    var t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  }
  // 丸めて 0 になる負の値に符号を付けない（「−0.0」と出さない）
  function fmt(v, d) {
    if (!fin(v)) return NOVAL;
    var s = v.toFixed(d);
    if (parseFloat(s) === 0) s = s.replace('-', '');
    return s.replace('-', '−');
  }

  var SIDES = {
    lv: {
      art: 'pAo', ven: 'pLv', atr: 'pLa', vol: 'vLv', qOut: 'qAv', qIn: 'qMv', vtOut: 'av', vtIn: 'mv',
      artName: '大動脈圧', venName: '左室圧', atrName: '左房圧', volName: '左室の容量',
      outName: '大動脈弁', inName: '僧帽弁', venShort: '左室',
      cArt: 'lv', cVen: 'lv2', cAtr: 'la', cOut: 'lv', cIn: 'la', cVol: 'lv2',
      pFloor: 100, pStep: 20, gradOut: 30, gradIn: 4
    },
    rv: {
      art: 'pPa', ven: 'pRv', atr: 'pRa', vol: 'vRv', qOut: 'qPv', qIn: 'qTv', vtOut: 'pv', vtIn: 'tv',
      artName: '肺動脈圧', venName: '右室圧', atrName: '右房圧', volName: '右室の容量',
      outName: '肺動脈弁', inName: '三尖弁', venShort: '右室',
      cArt: 'rv', cVen: 'rv2', cAtr: 'ra', cOut: 'rv', cIn: 'ra', cVol: 'rv2',
      pFloor: 30, pStep: 10, gradOut: 15, gradIn: 4
    }
  };
  // dclosed（房室弁が閉じてから心室の収縮が始まるまで）は充満（拡張期）に含める。帯と名前は「充満」、ホバーの読み取りだけ断りを添える
  var PHASE_NAME = { fill: '充満', ivc: '等容収縮', ej: '駆出', ivr: '等容弛緩', dclosed: '充満（房室弁は閉じたあと）', closed: '弁が閉じたまま',
    arfill: '逆流で満ちる', noej: '収縮（弁は開かない）' };
  // その拍の時相の名前（逆流・脱血で容量が動く区間は「等容」と呼ばない。plot-kit の beat.phaseName）
  function phaseNameOf(R, type) {
    if (R && R.names) {
      if (type === 'arfill' && R.names.dclosed) return R.names.dclosed;
      if (R.names[type]) return R.names[type];
    }
    return PHASE_NAME[type] || '';
  }

  /* ---------- 1 拍の解析（拍ごとに 1 回。結果は図の入れ物に持つ） ---------- */

  function arr(w, k) { var a = w && w[k]; return a && a.length ? a : null; }

  // 弁と時相の決め方は圧容積ループと共有する（plot-kit.js の beat）
  function BK() { return window.PlotKit && window.PlotKit.beat; }

  function analyze(w, sd, T, vtFallback, atrialHint, assist, wasHint) {
    var t = arr(w, 't');
    var pA = arr(w, sd.art), pV = arr(w, sd.ven), pR = arr(w, sd.atr), vol = arr(w, sd.vol), qo = arr(w, sd.qOut), qi = arr(w, sd.qIn);
    if (!t || t.length < 8) return null;
    var n = t.length, i, j;
    var dt = (t[n - 1] - t[0]) / (n - 1);
    if (!fin(T) || T < t[n - 1]) T = t[n - 1] + dt;
    var R = { n: n, t: t, T: T, dt: dt, pA: pA, pV: pV, pR: pR, vol: vol, qo: qo, qi: qi };

    // 範囲
    function mm(a) {
      if (!a) return null;
      var lo = Infinity, hi = -Infinity, ilo = 0, ihi = 0;
      for (var k = 0; k < a.length; k++) { var v = a[k]; if (!fin(v)) continue; if (v < lo) { lo = v; ilo = k; } if (v > hi) { hi = v; ihi = k; } }
      return lo <= hi ? { lo: lo, hi: hi, ilo: ilo, ihi: ihi } : null;
    }
    R.mA = mm(pA); R.mV = mm(pV); R.mR = mm(pR); R.mVol = mm(vol); R.mQo = mm(qo); R.mQi = mm(qi);

    // 時相：流量の符号から（流量が無いときは valveT から）
    var lab = new Array(n), VV = null;
    R.names = {};
    if (qo && qi && BK()) {
      // 共有の部品で弁の時刻を求め、時相を区切る（半月弁はいちばん長く開いている区間、房室弁はその前の最後の閉鎖・あとの最初の開放）
      VV = BK().valves({ qOut: qo, qIn: qi, pV: pV, n: n, dt: dt, circular: true });
      R.valves = VV;
    }
    if (VV && VV.ejected && VV.outOpen >= 0 && VV.outClose >= 0 && VV.inClose >= 0 && VV.inOpen >= 0) {
      var segOf = function (a, c, type) { for (var q = 0; q < n; q++) { var ii = (a + q) % n; if (ii === c && q > 0) break; if (a === c) break; lab[ii] = type; } };
      for (i = 0; i < n; i++) lab[i] = 'fill';
      var riseI = VV.rise >= 0 ? VV.rise : VV.inClose;
      segOf(VV.inClose, riseI, 'dclosed');
      segOf(riseI, VV.outOpen, 'ivc');
      segOf(VV.outOpen, VV.outClose, 'ej');
      segOf(VV.outClose, VV.inOpen, 'ivr');
      R._iso = { rise: riseI };     // 名前は逆流の量を求めたあとで決める
    } else if (VV && !VV.ejected && VV.inClose >= 0 && VV.inOpen >= 0) {
      // 半月弁が 1 度も開かない拍：「充満」と「収縮（弁は開かない）」の 2 つ
      for (i = 0; i < n; i++) lab[i] = 'fill';
      for (var q2 = 0; q2 < n; q2++) { var i2n = (VV.inClose + q2) % n; if (q2 > 0 && i2n === VV.inOpen) break; lab[i2n] = 'noej'; }
      R.noEject = true;
      R.names.noej = BK().phaseName('noej', 0, 0, { outName: sd.outName });
    } else if (qo && qi) {
      var mo = BK() ? BK().openMask(qo, n) : qo.map(function (v) { return v > 0; }), mi = BK() ? BK().openMask(qi, n) : qi.map(function (v) { return v > 0; });
      for (i = 0; i < n; i++) lab[i] = mo[i] ? 'ej' : mi[i] ? 'fill' : null;
    } else if (vtFallback) {
      var vo = vtFallback[sd.vtOut + 'Open'], vc = vtFallback[sd.vtOut + 'Close'];
      var io = vtFallback[sd.vtIn + 'Open'], ic = vtFallback[sd.vtIn + 'Close'];
      for (i = 0; i < n; i++) {
        var tt = t[i];
        lab[i] = inWin(tt, vo, vc) ? 'ej' : inWin(tt, io, ic) ? 'fill' : null;
      }
    } else return R;
    // 閉じている区間：前後の開いている時相で名前を決める（拍の端は反対の端へつなげる）
    var anyOpen = false, anyNull = false;
    for (i = 0; i < n; i++) { if (lab[i]) anyOpen = true; else anyNull = true; }
    if (!anyOpen) { for (i = 0; i < n; i++) lab[i] = 'closed'; }
    else if (anyNull) {
      var fixed = lab.slice();
      i = 0;
      while (i < n) {
        if (lab[i]) { i++; continue; }
        j = i; while (j < n && !lab[j]) j++;
        var prev = null, next = null, k2;
        for (k2 = 1; k2 <= n && !prev; k2++) prev = lab[(i - k2 + n * 2) % n];
        for (k2 = 0; k2 < n && !next; k2++) next = lab[(j + k2) % n];
        var nm;
        if (prev === 'fill' && next === 'ej') nm = 'ivc';
        else if (prev === 'ej' && next === 'fill') nm = 'ivr';
        else if (prev === 'fill' && next === 'fill') nm = 'fill';     // 拡張中期に流量が 0 になる間（充満のうち）
        else nm = 'closed';
        for (k2 = i; k2 < j; k2++) fixed[k2] = nm;
        i = j;
      }
      lab = fixed;
      // 等容収縮の始まり＝心室の圧が立ち上がり始めた時刻（房室弁が閉じるのがそれより遅ければ、閉じた時点）。
      // 房室弁は収縮の始まりより少し前に閉じることが多く（重い大動脈弁逆流では拡張期のうちに大きく早まる）、
      // 閉じてから収縮が始まるまでは拡張期（充満）に含める（等容収縮を長く見せない）。弁の開閉の縦線は実際の時点のまま。
      if (pV) {
        var dp = new Array(n), maxDp = 0;
        for (i = 0; i < n; i++) {
          dp[i] = (pV[(i + 1) % n] - pV[(i - 1 + n) % n]) / (2 * dt);
          if (fin(dp[i]) && dp[i] > maxDp) maxDp = dp[i];
        }
        for (i = 0; i < n; i++) {
          if (lab[i] !== 'ej' || lab[(i - 1 + n) % n] !== 'ivc') continue;
          var kk = (i - 1 + n) % n, steps = 0, rising = true;
          while (lab[kk] === 'ivc' && steps < n) {
            if (rising && !(dp[kk] > maxDp * 0.03)) rising = false;
            if (!rising) lab[kk] = 'dclosed';
            kk = (kk - 1 + n) % n; steps++;
          }
        }
      }
    }
    /* 窓の頭が前の拍の弛緩の途中にあるとき（心房細動の短い拍など）：頭から房室弁が最初に開くまで、容量が動かず圧が下がっているなら
     * 「充満」ではなく「等容弛緩」にする（房室弁が開く印はその境目に付く） */
    if (VV && VV.inMask && pV && vol && lab[0] === 'fill' && !VV.inMask[0] && VV.outOpen > 0) {
      var f0 = -1;
      for (i = 1; i < Math.min(n, VV.outOpen); i++) if (VV.inMask[i]) { f0 = i; break; }
      if (f0 > 2) {
        var pRange = R.mV ? R.mV.hi - R.mV.lo : 0, svH = R.mVol ? R.mVol.hi - R.mVol.lo : NaN;
        var allFill = true;
        for (i = 0; i < f0; i++) if (lab[i] !== 'fill') { allFill = false; break; }
        if (allFill && pV[0] - pV[f0] > Math.max(5, 0.15 * pRange) && Math.abs(vol[f0] - vol[0]) <= BK().isoLimit(svH)) {
          for (i = 0; i < f0; i++) lab[i] = 'ivr';
        }
      }
    }
    // 区間にまとめる（時刻は標本の境目の中点）
    var ph = [], s = 0;
    for (i = 1; i <= n; i++) {
      if (i === n || lab[i] !== lab[s]) {
        ph.push({ type: lab[s], a: s === 0 ? 0 : (t[s - 1] + t[s]) / 2, b: i === n ? T : (t[i - 1] + t[i]) / 2, i0: s, i1: i - 1 });
        s = i;
      }
    }
    R.lab = lab;          // 標本ごとの時相（dclosed を残す。ホバーの読み取りで使う）
    R.phasesRaw = ph;
    // 弁の開閉（時相の境目）
    var ev = [];
    for (i = 0; i < ph.length; i++) {
      var A = ph[i], B = ph[(i + 1) % ph.length];
      if (i === ph.length - 1 && ph.length > 1) {
        // 拍の終わりと次の拍の始まりの境目は、次の拍の頭で数える（同じ種類ならつながっている）
        if (A.type === ph[0].type) continue;
        // 違う種類のときは、拍の終わりの時刻に起きた開閉として数える
      }
      var tb = A.b;
      if (A.type === 'fill' && (B.type === 'ivc' || B.type === 'ej' || B.type === 'dclosed' || B.type === 'noej')) ev.push({ t: tb, kind: 'inClose' });
      if (B.type === 'ej' && A.type !== 'ej') ev.push({ t: tb, kind: 'outOpen' });
      if (A.type === 'ej' && B.type !== 'ej') ev.push({ t: tb, kind: 'outClose' });
      if (B.type === 'fill' && (A.type === 'ivr' || A.type === 'ej' || A.type === 'noej')) ev.push({ t: tb, kind: 'inOpen' });
      if (A.type === 'closed' && B.type === 'fill') ev.push({ t: tb, kind: 'inOpen' });
      if (A.type === 'fill' && B.type === 'closed') ev.push({ t: tb, kind: 'inClose' });
    }
    // 拍の端（t = T）の開閉は t = 0 にも同じものがあるので、T ちょうどのものは除く
    R.events = ev.filter(function (e) { return e.t > 1e-9 && e.t < T - dt * 0.5; });
    // 拍の頭で起きる開閉（最後の区間と最初の区間の種類が違うとき）
    if (ph.length > 1 && ph[ph.length - 1].type !== ph[0].type) {
      var L = ph[ph.length - 1], F = ph[0];
      if (L.type === 'fill' && (F.type === 'ivc' || F.type === 'ej' || F.type === 'dclosed' || F.type === 'noej')) R.events.push({ t: 0, kind: 'inClose' });
      if (F.type === 'ej' && L.type !== 'ej') R.events.push({ t: 0, kind: 'outOpen' });
      if (L.type === 'ej' && F.type !== 'ej') R.events.push({ t: 0, kind: 'outClose' });
      if (F.type === 'fill' && L.type !== 'fill') R.events.push({ t: 0, kind: 'inOpen' });
    }
    R.events.sort(function (a, b) { return a.t - b.t; });
    // 逆流（流量が負の部分の量、mL）
    function negVol(q) { var v = 0; if (!q) return 0; for (var k = 0; k < q.length; k++) if (q[k] < 0) v -= q[k] * dt; return v; }
    R.regOut = negVol(qo); R.regIn = negVol(qi);
    // 時相の名前：その区間で心室の容量が動いた量で決める（1 回拍出量の 5% か 3 mL を超えたら「等容」と呼ばない）
    if (R._iso && vol && VV) {
      var svB = R.mVol ? R.mVol.hi - R.mVol.lo : NaN, ri = R._iso.rise;
      var cause = R.regOut > 1 || R.regIn > 1 ? 'reg' : assist ? 'assist' : null;
      var was = wasHint || {}, bid = wasHint ? wasHint._id : null;
      var sdv = function (key, v) { return wasHint && BK().steady ? BK().steady(wasHint._mem || (wasHint._mem = {}), sd.vol + key, v, bid) : v; };
      var dvs = BK().dvSpan;
      R.names.ivc = BK().phaseName('ivc', sdv('ivc', dvs(vol, ri, VV.outOpen)), svB, { cause: cause, was: was.ivc });
      R.names.ivr = BK().phaseName('ivr', sdv('ivr', dvs(vol, VV.outClose, VV.inOpen)), svB, { cause: cause, was: was.ivr });
      R.names.dclosed = cause === 'reg' ? BK().phaseName('dclosed', sdv('fill', dvs(vol, VV.inClose, ri)), svB, { cause: cause, was: was.fill }) : null;
      if (wasHint) { wasHint.ivc = R.names.ivc !== '等容収縮'; wasHint.ivr = R.names.ivr !== '等容弛緩'; wasHint.fill = !!R.names.dclosed; }
    }
    // 帯と名前の時相：dclosed を充満に含め、となりの充満とつなぐ（名前の無い区間を残さない）
    var merged = [];
    ph.forEach(function (q) {
      var c = { type: q.type === 'dclosed' ? (R.names.dclosed ? 'arfill' : 'fill') : q.type, a: q.a, b: q.b, i0: q.i0, i1: q.i1 };
      var last = merged[merged.length - 1];
      if (last && last.type === c.type) { last.b = c.b; last.i1 = c.i1; } else merged.push(c);
    });
    R.phases = merged;


    // 狭窄：駆出中の心室圧 − 動脈圧の最大、流入中の心房圧 − 心室圧の平均
    R.gOut = 0; R.gOutI = -1; var gs = 0, gn = 0;
    if (pA && pV && pR && qo && qi) {
      for (i = 0; i < n; i++) {
        if (qo[i] > 0 && pV[i] - pA[i] > R.gOut) { R.gOut = pV[i] - pA[i]; R.gOutI = i; }
        if (qi[i] > 0) { gs += pR[i] - pV[i]; gn++; }
      }
    }
    R.gIn = gn ? gs / gn : 0;

    // 心房収縮：拍の頭（心房の興奮）から等容収縮の始まりまでの、心房圧の山（a 波）と流入の山（教科書の A 波）。
    // atrialHint が偽（心房細動・心房収縮なし）なら付けない。真なら小さな山でも付ける。分からなければ流入の山の大きさで決める。
    R.aWave = null;
    if (qi && pR && atrialHint !== false) {
      var ivcI = -1;
      for (i = 0; i < ph.length; i++) if ((ph[i].type === 'ivc' || ph[i].type === 'ej') && ph[i].i0 > 0) { ivcI = ph[i].i0; break; }
      if (ivcI > 2) {
        var ip = 0, pmax = -Infinity, iq = 0, qmax = -Infinity;
        for (i = 0; i < ivcI; i++) {
          if (pR[i] > pmax) { pmax = pR[i]; ip = i; }
          if (qi[i] > qmax) { qmax = qi[i]; iq = i; }
        }
        var pmin0 = Infinity, ia0 = 0, qmin0 = Infinity;
        for (i = 0; i <= ip; i++) if (pR[i] < pmin0) { pmin0 = pR[i]; ia0 = i; }
        for (i = 0; i <= iq; i++) if (qi[i] < qmin0) qmin0 = qi[i];
        var riseP = pmax - pmin0, riseQ = qmax - qmin0;
        var eMax = R.mQi ? Math.max(R.mQi.hi, 1) : 1;
        var ok = atrialHint === true ? (riseP > 0.2 || riseQ > 5) && ip > 0 : riseQ > Math.max(25, eMax * 0.12) && iq > 0;
        if (ok) R.aWave = { iq: iq, ip: ip, a: t[ia0], b: t[Math.min(ivcI, n - 1)], flow: riseQ > 5 };
      }
    }
    // v 波（駆出中の心房圧の山。房室弁の逆流で高くなる）
    R.vWave = null;
    if (pR) {
      var vmax = -Infinity, vi = -1;
      for (i = 0; i < n; i++) if ((lab[i] === 'ej' || lab[i] === 'ivr') && pR[i] > vmax) { vmax = pR[i]; vi = i; }
      if (vi >= 0) R.vWave = { i: vi, p: vmax };
    }
    // 拡張末期・収縮末期の容量
    if (R.mVol) { R.edv = R.mVol.hi; R.esv = R.mVol.lo; }
    // 時相ごとの容量の変化（等容のはずの時相で変わるか）
    R.isoChange = 0;
    if (vol) {
      ph.forEach(function (q) {
        if (q.type === 'ivc' || q.type === 'ivr') R.isoChange = Math.max(R.isoChange, Math.abs(vol[q.i1] - vol[q.i0]));
      });
    }
    return R;
  }
  function inWin(tt, a, b) {
    if (!(a >= 0) || !(b >= 0)) return false;
    return a <= b ? tt >= a && tt < b : tt >= a || tt < b;
  }

  // 心房収縮があるか（いま効いている値から。分からなければ null）
  function atrialOf(env) {
    var b = env && env.beat;
    if (b && (b.rhythm === 'af' || b.atrial === 0)) return false;
    var e = env && env.effective;
    if (!e) return null;
    if (e.rhythm === 'af' || e.atrial === 0) return false;
    if (e.atrial === 1 || e.atrial === true) return true;
    return null;
  }

  // 時相の名前のちらつき止めの入れ物（図ごと）。_id はいま解析する拍の番号
  function isoHint(S, id) { var h = S.isoWas || (S.isoWas = {}); h._id = id; return h; }

  /* ---------- 拍の記憶（2 拍を並べるため） ---------- */

  function rememberBeats(S, b) {
    var w = b && b.wave;
    if (!w) return;
    var key = w;
    var list = S.beats || (S.beats = []);
    if (list.length && list[list.length - 1].w === key) return;
    // 2 拍は隣り合う拍だけを並べる。間の拍を描かずに進んだとき（落ち着かせた・まとめて進めた・図を隠していた）は
    // 継ぎ目で圧と容量が段になるので、前の拍を捨てて次の拍を待つ
    var last = list.length ? list[list.length - 1] : null;
    if (last && !(fin(last.idx) && fin(b.beatIndex) && b.beatIndex === last.idx + 1)) list.length = 0;
    list.push({ w: w, T: fin(b.T) ? b.T : null, vt: b.valveT || null, hr: b.hr, idx: b.beatIndex });
    if (list.length > 2) list.shift();
    S.cache = {};
  }



  /* ---------- 注記の置き場所（線とも重ならない位置を選ぶ） ----------
   * plot-kit の note は注記どうしの重なりだけを避ける。教科書の図では線の上に文字が乗ると読みにくいので、
   * 描いた線（画面の座標の線分）も避ける。 */
  function makePlacer(p, ctx, th, fs) {
    var segs = [], rects = [];
    function segHit(s, r) {
      if (Math.max(s[0], s[2]) < r.x || Math.min(s[0], s[2]) > r.x + r.w || Math.max(s[1], s[3]) < r.y || Math.min(s[1], s[3]) > r.y + r.h) return false;
      var t0 = 0, t1 = 1, dx = s[2] - s[0], dy = s[3] - s[1];
      var P = [-dx, dx, -dy, dy], Q = [s[0] - r.x, r.x + r.w - s[0], s[1] - r.y, r.y + r.h - s[1]];
      for (var i = 0; i < 4; i++) {
        if (P[i] === 0) { if (Q[i] < 0) return false; continue; }
        var u = Q[i] / P[i];
        if (P[i] < 0) { if (u > t1) return false; if (u > t0) t0 = u; }
        else { if (u < t0) return false; if (u < t1) t1 = u; }
      }
      return true;
    }
    function overlap(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
    var ANCHOR_DIRS = { right: ['r', 'ur', 'dr', 'u', 'd', 'l'], above: ['u', 'ur', 'ul', 'r', 'l', 'd'], left: ['l', 'ul', 'dl', 'u', 'd', 'r'], below: ['d', 'dr', 'dl', 'r', 'l', 'u'] };
    var DIRS = { r: [1, 0], l: [-1, 0], u: [0, -1], d: [0, 1], ur: [0.75, -0.75], ul: [-0.75, -0.75], dr: [0.75, 0.75], dl: [-0.75, 0.75] };
    return {
      rects: rects,
      line: function (pts) {
        var prev = null, i, q;
        for (i = 0; i < (pts ? pts.length : 0); i++) {
          q = pts[i];
          if (!q || !isFinite(q[0]) || !isFinite(q[1])) { prev = null; continue; }
          var c = [p.X(q[0]), p.Y(q[1])];
          if (!prev) { prev = c; continue; }
          if (Math.abs(c[0] - prev[0]) + Math.abs(c[1] - prev[1]) > 2 || i === pts.length - 1) { segs.push([prev[0], prev[1], c[0], c[1]]); prev = c; }
        }
      },
      reserve: function (xv, yv, r) { var x = p.X(xv), y = p.Y(yv); rects.push({ x: x - r, y: y - r, w: r * 2, h: r * 2 }); },
      // 注記を置く。o: { dirs: ['ur', ...] か anchor, offset, size, color, weight, box, optional, far, leader }
      place: function (xv, yv, text, o) {
        o = o || {};
        var px = p.X(xv), py = p.Y(yv);
        if (!isFinite(px) || !isFinite(py)) return null;
        var size = fz(o.size || fs * 0.86);
        ctx.save();
        ctx.font = (o.weight ? o.weight + ' ' : '') + size + 'px ' + p.FONT_UI;
        var lines = String(text).split('\n'), tw = 0, li;
        for (li = 0; li < lines.length; li++) tw = Math.max(tw, ctx.measureText(lines[li]).width);
        var pad = size * 0.3, w = tw + pad * 2, lh = size * 1.25, h = lh * lines.length + pad;
        var dirs = o.dirs || ANCHOR_DIRS[o.anchor] || ['ur', 'r', 'u', 'ul', 'dr', 'l', 'd', 'dl'];
        var d1 = o.offset != null ? o.offset : size * 0.6, dists = o.far === false ? [d1] : o.near ? [d1, d1 + size * 1.1, d1 + size * 2.2] : [d1, d1 + size * 2.2, d1 + size * 4.5];
        var best = null, bestPen = Infinity, k, j, m;
        for (k = 0; k < dists.length; k++) {
          for (j = 0; j < dirs.length; j++) {
            var dv = DIRS[dirs[j]], dd = dists[k];
            if (!dv) continue;
            var cx = px + dv[0] * dd, cy = py + dv[1] * dd;
            var x = dv[0] > 0 ? cx : dv[0] < 0 ? cx - w : cx - w / 2;
            var y = dv[1] > 0 ? cy : dv[1] < 0 ? cy - h : cy - h / 2;
            var r = { x: x, y: y, w: w, h: h }, pen = k * 3 + j * 0.5;
            // 枠からのはみ出しは、あとで内側へ押し込む（押し込む量が大きいほど不利）
            var ov = Math.max(0, p.x0 - r.x) + Math.max(0, r.x + r.w - p.x1) + Math.max(0, p.y1 - r.y) + Math.max(0, r.y + r.h - p.y0);
            if (ov > 0) {
              pen += 20 + ov * 4;
              r.x = clamp(r.x, p.x0, Math.max(p.x0, p.x1 - r.w)); r.y = clamp(r.y, p.y1, Math.max(p.y1, p.y0 - r.h));
            }
            for (m = 0; m < rects.length; m++) if (overlap(r, rects[m])) pen += 400;
            var hits = 0, ri = { x: r.x - 2, y: r.y - 2, w: r.w + 4, h: r.h + 4 };
            for (m = 0; m < segs.length && hits < 8; m++) if (segHit(segs[m], ri)) hits++;
            pen += hits * 60;
            if (pen < bestPen) { bestPen = pen; best = { r: r, k: k }; }
          }
          if (bestPen < 30) break;
        }
        // optional：true なら線をまたぐだけでも省く。数なら、その罰点以上で省く（400＝ほかの注記と重なるときだけ省く）
        var lim = o.optional === true ? 60 : typeof o.optional === 'number' ? o.optional : Infinity;
        if (!best || bestPen >= lim) { ctx.restore(); return null; }
        var R = best.r;
        // 枠の中へ押し込む
        if (R.x < p.x0) R.x = p.x0; if (R.x + R.w > p.x1) R.x = p.x1 - R.w;
        if (R.y < p.y1) R.y = p.y1; if (R.y + R.h > p.y0) R.y = p.y0 - R.h;
        rects.push(R);
        if (best.k > 0 && o.leader !== false) {
          var ex = clamp(px, R.x, R.x + R.w), ey = clamp(py, R.y, R.y + R.h);
          ctx.strokeStyle = o.color || th.ink2; ctx.globalAlpha = 0.7; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(ex, ey); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        if (o.box !== false) { ctx.fillStyle = th.paper; ctx.globalAlpha = 0.86; ctx.fillRect(R.x, R.y, R.w, R.h); ctx.globalAlpha = 1; }
        ctx.fillStyle = o.color || th.ink2; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        for (li = 0; li < lines.length; li++) ctx.fillText(lines[li], R.x + pad, R.y + pad / 2 + lh * (li + 0.5) + size * 0.04);
        ctx.restore();
        return R;
      }
    };
  }

  /* ---------- 描画 ---------- */

  function draw(ctx, env) {
    var th = env.theme, plot = env.plot, S = env.pointer, fs = env.fs, lw = env.lw;
    var b = env.beat;
    var sideKey = env.opts && env.opts.side === 'rv' ? 'rv' : 'lv';
    var sd = SIDES[sideKey];
    var two = !!(env.opts && env.opts.beats === '2');
    rememberBeats(S, b);
    var W = env.w, H = env.h;

    // 何も無いとき
    var list = (S.beats || []).filter(function (x) { return x && x.w; });
    if (!b || !b.wave || !list.length) {
      ctx.save();
      ctx.fillStyle = th.paper; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = th.ink3; ctx.font = fs + 'px ' + plot.FONT_UI;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b && !b.wave ? '1 拍の時系列がありません' : '最初の拍を待っています', W / 2, H / 2);
      ctx.restore();
      return;
    }
    var shown = two && list.length > 1 ? list.slice(-2) : list.slice(-1);
    S.cache = S.cache || {};
    var atrialHint = atrialOf(env);
    if (S.atrialHint !== atrialHint) { S.atrialHint = atrialHint; S.cache = {}; }
    // 左室からの脱血（補助）：等容の区間で容量が動く理由の名前に使う
    var assistOn = sideKey === 'lv' && !!b && fin(b.lvad) && b.lvad > 0.05;
    if (S.assistHint !== assistOn) { S.assistHint = assistOn; S.cache = {}; }
    var beats = [], off = 0;
    shown.forEach(function (x, bi) {
      var ck = sideKey + (bi === shown.length - 1 ? 'cur' : 'prev');
      var c = S.cache[ck];
      if (!c || c.w !== x.w) { c = S.cache[ck] = { w: x.w, R: analyze(x.w, sd, x.T, x.vt, atrialHint, assistOn, bi === shown.length - 1 ? isoHint(S, x.idx) : null) }; }
      if (c.R) { beats.push({ R: c.R, off: off, hr: x.hr }); off += c.R.T; }
    });
    if (!beats.length) return;
    var Ttot = off, cur = beats[beats.length - 1];
    // 拍の長さ
    var info = [];
    beats.forEach(function (x) { info.push(fmt(x.R.T, 2) + ' 秒'); });
    var hrTxt = '1 拍 ' + info.join('・') + '（' + fmt(60 / cur.R.T, 0) + '/分）';
    var af = (env.effective && env.effective.rhythm === 'af') || (b && b.rhythm === 'af');
    if (af) hrTxt += '　心房細動：心房収縮なし';
    else if (!cur.R.aWave && atrialHint === false) hrTxt += '　心房収縮なし';

    /* --- 縦軸の範囲（広げるのはすぐ、縮めるのはゆっくり） --- */
    var pMax = 0, pMin = 0, vMax = 0, vMin = Infinity, qMax = 0, qMin = 0;
    beats.forEach(function (x) {
      var R = x.R;
      [R.mA, R.mV, R.mR].forEach(function (m) { if (m) { pMax = Math.max(pMax, m.hi); pMin = Math.min(pMin, m.lo); } });
      if (R.mVol) { vMax = Math.max(vMax, R.mVol.hi); vMin = Math.min(vMin, R.mVol.lo); }
      [R.mQo, R.mQi].forEach(function (m) { if (m) { qMax = Math.max(qMax, m.hi); qMin = Math.min(qMin, m.lo); } });
    });
    var snaps = env.snapshots || [];
    var snapW = [];
    snaps.forEach(function (s, k) {
      var sw = s && s.beat && s.beat.wave;
      if (!sw || !arr(sw, 't') || !arr(sw, sd.ven) || !arr(sw, sd.vol)) return;
      var a = sw[sd.ven], v = sw[sd.vol], i;
      for (i = 0; i < a.length; i++) { if (fin(a[i])) { pMax = Math.max(pMax, a[i]); pMin = Math.min(pMin, a[i]); } }
      for (i = 0; i < v.length; i++) { if (fin(v[i])) { vMax = Math.max(vMax, v[i]); vMin = Math.min(vMin, v[i]); } }
      snapW.push({ k: k, s: s, w: sw });
    });
    if (!isFinite(vMin)) { vMin = 0; vMax = 100; }
    var pre = sideKey + '_';
    var pHi = plot.autoMax(S, pre + 'pHi', pMax * 1.08, sd.pStep, sd.pFloor);
    var pLo = pMin < -0.5 ? -plot.autoMax(S, pre + 'pLo', -pMin + 1, 5, 5) : 0;
    var vHi = plot.autoMax(S, pre + 'vHi', vMax + Math.max(6, (vMax - vMin) * 0.12), 10, 60);
    var vSpan = plot.autoMax(S, pre + 'vSp', vHi - Math.max(0, vMin - Math.max(6, (vMax - vMin) * 0.15)), 10, 40);
    var vLo = Math.max(0, vHi - vSpan);
    var qHi = plot.autoMax(S, pre + 'qHi', qMax * 1.1, 100, 200);
    var qLo = qMin < -5 ? -plot.autoMax(S, pre + 'qLo', -qMin * 1.2, 50, 50) : -Math.round(qHi * 0.05);

    /* --- 段の配置 --- */
    var nf = fz(fs * ((W < 560 || H < 420) ? 0.76 : 0.84));   // 注記の文字（11px 以上）
    var fu = Math.max(fs, nf);           // 時相の名前の行の高さの単位
    // 時相の名前の帯（2 行）。文字が帯の上端で切れないよう、文字の大きさから高さを決める（layoutStrip の行の位置と対応）
    var stripH = fs * 1.07 + nf * 2.3 + 2;
    /* 狭い幅（スマートフォンなど）：拍の長さの文と、狭窄の圧の差は、波形の山を隠さないよう図の外（いちばん上の行）に出す */
    var narrow = W < 560, headLines = [], headH = 0;
    if (narrow) {
      var R0h = cur.R, gTxt = R0h.gOut >= sd.gradOut && R0h.gOutI >= 0 ? sd.outName + 'をはさむ圧の差 最大 ' + fmt(R0h.gOut, 0) + ' mmHg' : null;
      ctx.save(); ctx.font = nf + 'px ' + plot.FONT_UI;
      var hw = W - fs * 1.0;
      headLines.push(ctx.measureText(hrTxt).width <= hw ? hrTxt : fitText(ctx, hrTxt, hw));
      if (gTxt) {
        if (ctx.measureText(headLines[0] + '　' + gTxt).width <= hw) headLines[0] += '　' + gTxt;
        else headLines.push(ctx.measureText(gTxt).width <= hw ? gTxt : fitText(ctx, gTxt, hw));
      }
      ctx.restore();
      headH = headLines.length * nf * 1.3 + fs * 0.2;
      stripH += headH;
    }
    var gap = fs * 1.0;                  // 段と段の間
    var botM = fs * 3.0;                 // いちばん下の段の目盛りと軸の名前
    var avail = H - stripH - gap * 2 - botM;
    if (avail < 150) {                   // 低すぎるときは時相の名前を 1 行にする
      stripH = fs * 1.07 + nf * 1.1 + 2 + headH; avail = H - stripH - gap * 2 - botM;
    }
    var shares = [0.45, 0.24, 0.31];
    var areas = [], y = stripH;
    shares.forEach(function (f, i) { var h = Math.max(24, avail * f); areas.push([y, y + h]); y += h + gap; });
    // 横軸の名前：心房細動では心房の興奮が無いので「心房の興奮から」とは書かない
    var tLabel = beats.length > 1 ? '時間（秒）' : af ? '拍の始まりからの時間（秒）' : '拍の始まり（心房の興奮）からの時間（秒）';

    // 縦軸：3 段ぶんの目盛りの幅の最大から左の余白を決め、同じ値を 3 段に渡す（同じ時刻が 3 段で同じ横位置になる）。
    // 軸の名前は、段の高さに入らないときは単位だけにする（名前を消さない）。
    var yAx = [
      { min: pLo, max: pHi, label: '圧（mmHg）', short: 'mmHg' },
      { min: vLo, max: vHi, label: '容量（mL）', short: 'mL' },
      { min: qLo, max: qHi, label: '流量（mL/秒）', short: 'mL/秒' }
    ];
    ctx.save();
    ctx.font = plot.fz ? plot.fz(fs * 0.95) + 'px ' + plot.FONT_UI : fs * 0.95 + 'px ' + plot.FONT_UI;
    yAx.forEach(function (a, i) {
      a.h = areas[i][1] - areas[i][0];
      if (ctx.measureText(a.label).width > a.h - 2) a.label = a.short;
    });
    ctx.restore();
    var padL = plot.leftMargin ? plot.leftMargin(ctx, fs, yAx) : null;

    function panel(i, yr, opts) {
      var A = yr[0], B = yr[1], top = fs * 0.9, mb = i === 2 ? botM : fs * 1.8;
      var y0 = A - top;
      ctx.save();
      // ほかの段の上にはみ出さないよう、段の境目で切る
      var cTop = i === 0 ? 0 : A - gap / 2, cBot = i === 2 ? H : B + gap / 2;
      ctx.beginPath(); ctx.rect(0, cTop, W, cBot - cTop); ctx.clip();
      ctx.translate(0, y0);
      var p = plot.plot(ctx, {
        w: W, h: B - A + top + mb, theme: th, fs: fs, lw: lw,
        x: { min: 0, max: Ttot, label: i === 2 ? tLabel : null, short: i === 2 ? tLabel : null, fmt: i === 2 ? null : function () { return ''; }, step: tStep },
        y: yAx[i], legend: [], legendPos: 'top', padLeft: padL
      });
      if (!p) { ctx.restore(); return null; }
      p._ty = y0;
      return p;
    }
    var tStep = Ttot > 2.2 ? 0.5 : Ttot > 1.1 ? 0.2 : 0.1;
    if ((W - fs * 6) / (Ttot / tStep) < fs * 3.2) tStep *= 2;

    // 時相の帯と弁の開閉の線（各段に描く）
    function phaseBands(p) {
      beats.forEach(function (x) {
        (x.R.phases || []).forEach(function (q) {
          var a = x.off + q.a, c = x.off + q.b;
          if (q.type === 'ej') p.band('x', a, c, { color: th.aux, alpha: 0.13 });
          else if (q.type === 'ivc' || q.type === 'ivr' || q.type === 'closed' || q.type === 'noej') {
            p.band('x', a, c, { color: th.aux, alpha: 0.06 });
            hatch(p, a, c);
          }
        });
      });
      beats.forEach(function (x) {
        (x.R.events || []).forEach(function (e) {
          p.rule('x', x.off + e.t, { color: th.ink3, lw: 1, dash: [] });
        });
      });
      if (beats.length > 1) p.rule('x', beats[1].off, { color: th.axis, lw: 1.4, dash: [6, 3] });
    }
    function hatch(p, a, c) {
      var x0 = p.X(a), x1 = p.X(c), c2 = p.ctx, step = Math.max(5, fs * 0.5);
      if (x1 - x0 < 1) return;
      c2.save();
      c2.beginPath(); c2.rect(x0, p.y1, x1 - x0, p.y0 - p.y1); c2.clip();
      c2.strokeStyle = th.aux; c2.globalAlpha = 0.35; c2.lineWidth = 1;
      c2.beginPath();
      for (var xx = x0 - (p.y0 - p.y1); xx < x1; xx += step) { c2.moveTo(xx, p.y0); c2.lineTo(xx + (p.y0 - p.y1), p.y1); }
      c2.stroke();
      c2.restore();
    }
    function series(R, off, key, i0, i1) {
      var a = R[key], pts = [], i;
      if (!a) return pts;
      if (i0 == null) { i0 = 0; i1 = R.n - 1; }
      for (i = i0; i <= i1; i++) pts.push(fin(a[i]) ? [off + R.t[i], a[i]] : null);
      // 拍の終わりまで延ばす（次の拍の頭と同じ値とみなさず、最後の値で止める）
      return pts;
    }
    function hoverT() {
      if (!env.hover || env.exporting || !P0) return null;
      var tt = P0.invX(env.hover.x);
      if (!(tt >= 0 && tt <= Ttot) || env.hover.y < 0 || env.hover.y > H) return null;
      return tt;
    }
    function sampleAt(tt) {
      for (var j = beats.length - 1; j >= 0; j--) {
        if (tt >= beats[j].off) {
          var R = beats[j].R, u = tt - beats[j].off, i = clamp(Math.round(u / R.dt), 0, R.n - 1);
          return { R: R, i: i, off: beats[j].off };
        }
      }
      return null;
    }

    var P0 = null;
    var small = W < 560;
    var dashSn = plot.SNAP_DASH;

    /* ===== 1 段目：圧 ===== */
    var p = panel(0, areas[0]);
    if (!p) return;
    P0 = p;
    var pl1 = makePlacer(p, ctx, th, fs);
    p.clip();
    phaseBands(p);
    // 狭窄：弁をはさむ圧の差を塗る
    beats.forEach(function (x) {
      var R = x.R;
      if (R.pA && R.pV && R.qo && R.gOut >= sd.gradOut) {
        var seg = [], i, back = [];
        for (i = 0; i < R.n; i++) {
          if (R.qo[i] > 0 && R.pV[i] > R.pA[i]) { seg.push([x.off + R.t[i], R.pV[i]]); back.unshift([x.off + R.t[i], R.pA[i]]); }
          else if (seg.length) { p.area(seg.concat(back), { color: th[sd.cVen], alpha: 0.22 }); seg = []; back = []; }
        }
        if (seg.length) p.area(seg.concat(back), { color: th[sd.cVen], alpha: 0.22 });
      }
      if (R.pR && R.pV && R.qi && R.gIn >= sd.gradIn) {
        var seg2 = [], back2 = [], j;
        for (j = 0; j < R.n; j++) {
          if (R.qi[j] > 0 && R.pR[j] > R.pV[j]) { seg2.push([x.off + R.t[j], R.pR[j]]); back2.unshift([x.off + R.t[j], R.pV[j]]); }
          else if (seg2.length) { p.area(seg2.concat(back2), { color: th[sd.cAtr], alpha: 0.3 }); seg2 = []; back2 = []; }
        }
        if (seg2.length) p.area(seg2.concat(back2), { color: th[sd.cAtr], alpha: 0.3 });
      }
    });
    // 記録（心室圧だけ。いまの拍の頭にそろえる）
    snapW.forEach(function (o) {
      var sw = o.w, pts = [], i;
      for (i = 0; i < sw.t.length; i++) pts.push([cur.off + sw.t[i], sw[sd.ven][i]]);
      p.line(pts, { color: th.snaps[o.k], dash: dashSn[o.k], lw: lw * 1.05 }); pl1.line(pts);
    });
    beats.forEach(function (x) {
      var spR = series(x.R, x.off, 'pR'); p.line(spR, { color: th[sd.cAtr], lw: lw * 1.3 }); pl1.line(spR);
      var spA = series(x.R, x.off, 'pA'); p.line(spA, { color: th[sd.cArt], lw: lw * 1.15 }); pl1.line(spA);
      var spV = series(x.R, x.off, 'pV'); p.line(spV, { color: th[sd.cVen], lw: lw * 2.0 }); pl1.line(spV);
    });
    // 弁の開閉の印（圧の線の上。開くは白抜き、閉じるは塗りつぶし）
    var evMarks = [];
    beats.forEach(function (x) {
      var R = x.R;
      (R.events || []).forEach(function (e) {
        var i = clamp(Math.round(e.t / R.dt), 0, R.n - 1), yv;
        if (e.kind === 'outOpen' || e.kind === 'outClose') yv = R.pA ? R.pA[i] : null;
        else yv = R.pV ? R.pV[i] : null;
        if (!fin(yv)) return;
        var open = e.kind === 'outOpen' || e.kind === 'inOpen';
        p.dot(x.off + e.t, yv, { color: open ? th.paper : th.ink, ring: th.ink, ringW: Math.max(1.2, lw * 0.7), r: lw * 1.6 });
        pl1.reserve(x.off + e.t, yv, lw * 2);
        evMarks.push({ t: x.off + e.t, y: yv, kind: e.kind, last: x === cur });
      });
    });
    var hT = hoverT(), hs = hT != null ? sampleAt(hT) : null;
    if (hs) {
      var hl = [];
      ['pA', 'pV', 'pR'].forEach(function (k, j) { var v = hs.R[k] && hs.R[k][hs.i]; if (fin(v)) hl.push({ value: v, color: th[[sd.cArt, sd.cVen, sd.cAtr][j]] }); });
      p.probe(hT, hl);
    }
    p.unclip();
    // 注記：線の名前（いまの拍の上に）
    var R0 = cur.R, o0 = cur.off;
    function phaseMid(R, type, last) {
      var best = null;
      (R.phases || []).forEach(function (q) { if (q.type === type && (!best || (last ? q.b - q.a >= (best.b - best.a) * 0.6 && q.a > best.a : q.b - q.a > best.b - best.a))) best = q; });
      return best;
    }
    function idxAt(R, tt) { return clamp(Math.round(tt / R.dt), 0, R.n - 1); }
    var ejq = phaseMid(R0, 'ej'), flq = phaseMid(R0, 'fill');
    var stripTwo = stripH - headH > fs * 1.07 + nf * 1.7;
    // 時相の名前の帯の置き場所を先に決める（時相の名前が最優先。拍の長さは空いていれば帯の上の行、無ければ図の中）
    var strip = layoutStrip(ctx, env, p, beats, stripH, nf, fu, stripTwo && !narrow ? hrTxt : null, headH);
    // 優先順位：数値（狭窄の圧の差・拍の長さ）＞ 線の名前 ＞ 補足の注記。先に置いたものを後のものが避ける
    if (!strip.infoPlaced && !narrow) pl1.place(Ttot, pHi, hrTxt, { color: th.ink2, size: nf, dirs: ['dl'], offset: 2, far: false });
    if (!narrow && R0.gOut >= sd.gradOut && R0.gOutI >= 0) {
      var gi = R0.gOutI;
      pl1.place(o0 + R0.t[gi], (R0.pV[gi] + R0.pA[gi]) / 2, sd.outName + 'をはさむ圧の差 最大 ' + fmt(R0.gOut, 0) + ' mmHg',
        { color: th.ink, box: true, size: nf, anchor: 'right', offset: fs * 1.2 });
    }
    if (R0.gIn >= sd.gradIn && flq) {
      var ig = idxAt(R0, flq.a + (flq.b - flq.a) * 0.3);
      pl1.place(o0 + R0.t[ig], R0.pR ? R0.pR[ig] : 0, sd.inName + 'をはさむ圧の差 平均 ' + fmt(R0.gIn, 1) + ' mmHg',
        { color: th.ink, box: true, size: nf, anchor: 'above', offset: fs * 1.4 });
    }
    // 線の名前：ほかの注記と重なるなら省く（色と凡例の代わりの名前。線をまたぐのは箱の地で読めるので許す）
    if (R0.mV) pl1.place(o0 + R0.t[R0.mV.ihi], R0.mV.hi, sd.venName, { color: th[sd.cVen], weight: 600, box: true, size: nf, anchor: 'right', near: true, optional: 400 });
    if (R0.pA && flq) {
      var ia = idxAt(R0, (flq.a + flq.b) / 2);
      pl1.place(o0 + R0.t[ia], R0.pA[ia], sd.artName, { color: th[sd.cArt], weight: 600, box: true, size: nf, anchor: 'above', near: true, optional: 400 });
    }
    if (R0.pR && flq) {
      var ir = idxAt(R0, flq.a + (flq.b - flq.a) * 0.45);
      pl1.place(o0 + R0.t[ir], R0.pR[ir], sd.atrName, { color: th[sd.cAtr], weight: 600, box: true, size: nf, anchor: 'above', near: true, optional: 400 });
    }
    // 弁の開閉の名前（いまの拍だけ）
    var EVN = {
      outOpen: sd.outName + 'が開く', outClose: sd.outName + 'が閉じる',
      inOpen: sd.inName + 'が開く', inClose: sd.inName + 'が閉じる'
    };
    if (!small || W >= 420) {
      evMarks.forEach(function (m) {
        if (!m.last) return;
        var txt = small ? EVN[m.kind].replace('が', '') : EVN[m.kind];
        var anc = m.kind === 'outOpen' ? 'left' : m.kind === 'outClose' ? 'right' : m.kind === 'inClose' ? 'above' : 'above';
        pl1.place(m.t, m.y, txt, { color: th.ink2, box: true, size: nf, anchor: anc, offset: fs * 0.5, optional: true });
      });
    }
    // 心房収縮（a 波）と v 波
    if (R0.aWave && R0.pR) {
      var ip = R0.aWave.ip;
      pl1.place(o0 + R0.t[ip], R0.pR[ip], 'a 波（心房収縮）', { color: th[sd.cAtr], box: true, size: nf, dirs: ['ul', 'u', 'l', 'ur'], optional: true, far: false, offset: fs * 0.9 });
    }
    var regIn = R0.regIn, regOut = R0.regOut;
    if (R0.vWave && regIn > 3) {
      pl1.place(o0 + R0.t[R0.vWave.i], R0.vWave.p, '大きな v 波（' + sd.inName + 'の逆流）', { color: th[sd.cAtr], box: true, size: nf, anchor: 'above', optional: 400 });
    }
    snapW.forEach(function (o) {
      var sw = o.w, a = sw[sd.ven], im = 0, i;
      for (i = 0; i < a.length; i++) if (a[i] > a[im]) im = i;
      pl1.place(cur.off + sw.t[im], a[im], o.s.name, { color: th.snaps[o.k], weight: 600, box: true, size: nf, optional: 400 });
    });
    // 形（時系列）を持たない記録は重ねられない。薄い色で断る（左上）
    var noShape = snaps.filter(function (s, k) { return s && s.name && !snapW.some(function (o) { return o.k === k; }); });
    if (noShape.length) {
      pl1.place(o0, pHi, noShape.map(function (s) { return '記録 ' + s.name; }).join('・') + '（形は持ち越していません）',
        { color: th.ink3, box: true, size: nf, dirs: ['dr', 'd'], offset: 2, far: false, optional: 400 });
    }
    p.done();
    ctx.restore();

    /* ===== 2 段目：容量 ===== */
    var p2 = panel(1, areas[1]);
    if (p2) {
      var pl2 = makePlacer(p2, ctx, th, fs);
      p2.clip();
      phaseBands(p2);
      snapW.forEach(function (o) {
        var sw = o.w, pts = [], i;
        for (i = 0; i < sw.t.length; i++) pts.push([cur.off + sw.t[i], sw[sd.vol][i]]);
        p2.line(pts, { color: th.snaps[o.k], dash: dashSn[o.k], lw: lw * 1.05 }); pl2.line(pts);
      });
      if (R0.edv != null) {
        p2.line([[o0, R0.edv], [Ttot, R0.edv]], { color: th.ink3, lw: 1, dash: [3, 3] });
        p2.line([[o0, R0.esv], [Ttot, R0.esv]], { color: th.ink3, lw: 1, dash: [3, 3] });
      }
      beats.forEach(function (x) { var sv = series(x.R, x.off, 'vol'); p2.line(sv, { color: th[sd.cVol], lw: lw * 1.8 }); pl2.line(sv); });
      if (hs && hs.R.vol && fin(hs.R.vol[hs.i])) p2.probe(hT, [{ value: hs.R.vol[hs.i], color: th[sd.cVol] }]);
      p2.unclip();
      if (R0.edv != null) {
        // 拡張末期の名前は駆出の後半（曲線が下がった所）、収縮末期の名前は等容収縮から駆出の初め（曲線が高い所）に置く
        var ejP = phaseMid(R0, 'ej');
        var tEd = ejP ? o0 + ejP.a + (ejP.b - ejP.a) * 0.72 : o0 + R0.t[R0.mVol.ihi];
        var tEs = ejP ? o0 + Math.max(0, ejP.a - (ejP.b - ejP.a) * 0.15) : o0 + R0.t[R0.mVol.ilo];
        // 段が低いときは、拡張末期の名前は拡張末期の線の下、収縮末期の名前は収縮末期の線の上に限る（上下が入れ替わって読めないように）
        var lowV = p2.y0 - p2.y1 < nf * 4.5;
        if (lowV) {
          // 低い段：拡張末期は拍の頭（容量が高い所）の線の下、収縮末期は駆出の終わり（容量が低い所）の線の上に、横に離して置く
          tEd = o0;
          tEs = ejP ? o0 + ejP.b : tEs;
        }
        pl2.place(tEd, R0.edv, (small ? '拡張末期 ' : '拡張末期容量 ') + fmt(R0.edv, 0) + ' mL', { color: th.ink2, box: true, size: nf, dirs: lowV ? ['dr', 'd'] : ['d', 'dr', 'dl', 'r', 'u'], offset: lowV ? 1 : 3, near: true, far: lowV ? false : undefined });
        var esTxt = (small ? '収縮末期 ' : '収縮末期容量 ') + fmt(R0.esv, 0) + ' mL';
        if (!lowV) pl2.place(tEs, R0.esv, esTxt, { color: th.ink2, box: true, size: nf, dirs: ['u', 'ul', 'ur', 'l', 'r'], offset: 3, near: true });
        else if (!pl2.place(tEs, R0.esv, esTxt, { color: th.ink2, box: true, size: nf, dirs: ['ur', 'u', 'ul'], offset: 1, far: false, optional: 400 })) {
          // 拡張末期の名前と重なるとき（2 拍で横が詰まるとき）は、右端の線の上に置く。それでも重なるなら省く
          pl2.place(Ttot, R0.esv, esTxt, { color: th.ink2, box: true, size: nf, dirs: ['ul'], offset: 1, far: false, optional: 400 });
        }
        // 換気があるときは、数値の帯（呼吸 1 周期の平均）と違って見えるので「この拍：」を頭に付ける
        var beatHead = env.beat && env.beat.vent && env.beat.vent !== 'none' ? 'この拍：' : '';
        pl2.place(Ttot, (R0.edv + R0.esv) / 2, beatHead + (R0.noEject ? '容量の差 ' + fmt(R0.edv - R0.esv, 0) + ' mL（補助が運んだぶん）' : regIn > 1 || regOut > 1 ? '容量の差 ' + fmt(R0.edv - R0.esv, 0) + ' mL（逆流を含む）' : '1 回拍出量 ' + fmt(R0.edv - R0.esv, 0) + ' mL'), { optional: true, far: false, color: th.ink2, box: true, size: nf, anchor: 'left' });
      }
      var lvadOn = sideKey === 'lv' && b && fin(b.lvad) && b.lvad > 0.05;
      // 時相の名前がすでに「（逆流あり）」などに変わっているときは、この断りは出さない（名前が同じことを言う）
      var renamed = R0.names && ((R0.names.ivc && R0.names.ivc !== '等容収縮') || (R0.names.ivr && R0.names.ivr !== '等容弛緩'));
      if (!renamed && R0.isoChange > 3 && (regIn > 3 || regOut > 3 || lvadOn)) {
        pl2.place(Ttot * 0.02, vLo, (regIn > 3 || regOut > 3 ? '逆流' : '左室からの脱血（補助）') + 'のため、等容の時相でも容量が変わる', { color: th.ink2, box: true, size: nf, anchor: 'above', offset: 2, optional: 400 });
      }
      snapW.forEach(function (o) {
        var v = o.w[sd.vol], im = 0, i;
        for (i = 0; i < v.length; i++) if (v[i] > v[im]) im = i;
        pl2.place(cur.off + o.w.t[im], v[im], o.s.name, { color: th.snaps[o.k], weight: 600, box: true, size: nf, optional: 400 });
      });
      p2.done();
      ctx.restore();
    }

    /* ===== 3 段目：流量 ===== */
    var p3 = panel(2, areas[2]);
    if (p3) {
      var pl3 = makePlacer(p3, ctx, th, fs);
      p3.clip();
      phaseBands(p3);
      p3.rule('y', 0, { color: th.axis, lw: 1, dash: [] });
      beats.forEach(function (x) {
        var R = x.R;
        // 逆流（負の部分）を塗る
        [['qo', sd.cOut], ['qi', sd.cIn]].forEach(function (z) {
          var q = R[z[0]];
          if (!q) return;
          var seg = [], i;
          for (i = 0; i < R.n; i++) {
            if (q[i] < 0) { if (!seg.length) seg.push([x.off + R.t[i], 0]); seg.push([x.off + R.t[i], q[i]]); }
            else if (seg.length) { seg.push([x.off + R.t[i], 0]); p3.area(seg, { color: th[z[1]], alpha: 0.35 }); seg = []; }
          }
          if (seg.length) { seg.push([seg[seg.length - 1][0], 0]); p3.area(seg, { color: th[z[1]], alpha: 0.35 }); }
        });
        var sqi = series(R, x.off, 'qi'); p3.line(sqi, { color: th[sd.cIn], lw: lw * 1.5 }); pl3.line(sqi);
        var sqo = series(R, x.off, 'qo'); p3.line(sqo, { color: th[sd.cOut], lw: lw * 1.5 }); pl3.line(sqo);
      });
      if (hs) {
        var hq = [];
        if (hs.R.qo && fin(hs.R.qo[hs.i])) hq.push({ value: hs.R.qo[hs.i], color: th[sd.cOut] });
        if (hs.R.qi && fin(hs.R.qi[hs.i])) hq.push({ value: hs.R.qi[hs.i], color: th[sd.cIn] });
        p3.probe(hT, hq);
      }
      p3.unclip();
      // 逆流の量（数値）を先に置き、線の名前と補足はそれを避ける
      if (regOut > 1 && R0.mQo) pl3.place(o0 + R0.t[R0.mQo.ilo], R0.mQo.lo, sd.outName + 'の逆流 ' + fmt(regOut, 0) + ' mL/拍', { color: th.ink, box: true, size: nf, anchor: 'below' });
      if (regIn > 1 && R0.mQi) pl3.place(o0 + R0.t[R0.mQi.ilo], R0.mQi.lo, sd.inName + 'の逆流 ' + fmt(regIn, 0) + ' mL/拍', { color: th.ink, box: true, size: nf, anchor: 'below' });
      if (R0.mQo && R0.mQo.hi > 0) pl3.place(o0 + R0.t[R0.mQo.ihi], R0.mQo.hi, sd.outName, { color: th[sd.cOut], weight: 600, box: true, size: nf, anchor: 'right', near: true, optional: 400 });
      if (R0.qi && flq) {
        // 早期流入の山（充満の最初の区間の最大）
        var fq = null;
        (R0.phases || []).forEach(function (q) { if (q.type === 'fill' && !fq && q.a > (ejq ? ejq.a : 0)) fq = q; });
        if (!fq) fq = flq;
        var ie = fq.i0, i2;
        for (i2 = fq.i0; i2 <= fq.i1; i2++) if (R0.qi[i2] > R0.qi[ie]) ie = i2;
        pl3.place(o0 + R0.t[ie], R0.qi[ie], sd.inName + '（早期流入）', { color: th[sd.cIn], weight: 600, box: true, size: nf, anchor: 'right', near: true, optional: 400 });
      }
      if (R0.aWave && R0.aWave.flow && R0.qi) {
        var iq = R0.aWave.iq;
        pl3.place(o0 + R0.t[iq], R0.qi[iq], '心房収縮による流入', { color: th[sd.cIn], box: true, size: nf, anchor: 'above', optional: 400 });
      }
      p3.done();
      ctx.restore();
    }

    /* ===== いちばん上：時相の名前 ===== */
    drawStrip(ctx, env, p, beats, stripH, nf, strip);
    if (headLines.length) {
      ctx.save();
      ctx.font = nf + 'px ' + plot.FONT_UI; ctx.fillStyle = th.ink2;
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      headLines.forEach(function (tx, k) { ctx.fillText(tx, W - fs * 0.5, fs * 0.1 + nf * 0.65 + k * nf * 1.3); });
      ctx.restore();
    }

    /* ===== ホバーの読み取りの値 ===== */
    if (hs) drawReadout(ctx, env, hs, hT, sd, p, areas);
  }

  /* 時相の名前の帯の置き場所を決める（描くのは drawStrip）。
   * 優先順位：等容収縮・等容弛緩 ＞ 駆出 ＞ 充満 ＞ 拍の長さ（info）＞「心房収縮」のかっこの名前。入らないものは省く。 */
  function layoutStrip(ctx, env, p, beats, stripH, nf, fu, info, headH) {
    var fs = env.fs, X = p.X;
    var barH = Math.max(4, fs * 0.42), barY = stripH - fs * 0.15 - barH;
    var twoRows = stripH - (headH || 0) > fs * 1.07 + nf * 1.7;
    // 下の行は心房収縮のかっこ（帯の上 fs*0.48 まで）のすぐ上、上の行はその 1.2 行上
    var row1 = barY - fs * 0.5 - nf * 0.55;
    var rowY = twoRows ? [row1 - nf * 1.2, row1] : [row1];
    var placed = [[], []], out = { barH: barH, barY: barY, rowY: rowY, twoRows: twoRows, texts: [], brackets: [], infoPlaced: false };
    ctx.save();
    ctx.font = nf + 'px ' + p.FONT_UI;
    function free(row, a, c) {
      if (a < p.x0 - fs * 0.2 || c > p.x1 + fs * 0.2) return false;
      for (var i = 0; i < placed[row].length; i++) { var q = placed[row][i]; if (a < q[1] + fs * 0.4 && c > q[0] - fs * 0.4) return false; }
      return true;
    }
    var labels = [];
    beats.forEach(function (x) {
      (x.R.phases || []).forEach(function (q) {
        labels.push({ q: q, R: x.R, a: X(x.off + q.a), c: X(x.off + q.b), pri: q.type === 'ivc' || q.type === 'ivr' || q.type === 'noej' || q.type === 'arfill' ? 0 : q.type === 'ej' ? 1 : 2 });
      });
      if (x.R.aWave) x.aSpan = [X(x.off + x.R.aWave.a), X(x.off + x.R.aWave.b)];
    });
    labels.sort(function (u, v) { return u.pri - v.pri || (v.c - v.a) - (u.c - u.a); });
    labels.forEach(function (L) {
      var name = phaseNameOf(L.R, L.q.type), tw = ctx.measureText(name).width, mid = (L.a + L.c) / 2;
      if (L.q.type === 'fill' && L.c - L.a < tw * 0.9) return;     // 短い充満の切れ端には名前を付けない
      var cover = false;                                             // 心房収縮のかっこの下の短い充満にも付けない
      beats.forEach(function (x) { if (x.aSpan && L.q.type === 'fill' && L.a >= x.aSpan[0] - 2 && L.c <= x.aSpan[1] + 2) cover = true; });
      if (cover) return;
      // 中央に置けなければ、帯に掛かったまま左右に少しずらして試す（狭い幅で等容の 2 つが並ぶとき）
      var order = twoRows ? [1, 0] : [0], shifts = [0, -0.3, 0.3, -0.6, 0.6], lo = 0, hi = 0, row = -1;
      for (var r = 0; r < order.length && row < 0; r++) {
        for (var si = 0; si < shifts.length; si++) {
          lo = clamp(mid - tw / 2 + shifts[si] * tw, p.x0, p.x1 - tw); hi = lo + tw;
          if (hi < L.a || lo > L.c) continue;
          if (free(order[r], lo, hi)) { row = order[r]; break; }
        }
      }
      if (row < 0) return;
      placed[row].push([lo, hi]);
      out.texts.push({ text: name, x: lo + tw / 2, y: rowY[twoRows ? row : 0], color: L.q.type === 'fill' ? 'ink3' : 'ink2',
        leader: twoRows && row === 0 && L.q.type !== 'fill' && L.q.type !== 'ej' ? mid : null });
    });
    // 拍の長さ（上の行の右端）。入らなければ図の中に置く（呼び出し側）
    if (info && twoRows) {
      var iw = ctx.measureText(info).width;
      if (iw <= p.x1 - p.x0 && free(0, p.x1 - iw, p.x1)) {
        placed[0].push([p.x1 - iw, p.x1]);
        out.texts.push({ text: info, x: p.x1 - iw / 2, y: rowY[0], color: 'ink2' });
        out.infoPlaced = true;
      }
    }
    // 心房収縮のかっこ（かっこは必ず描く。名前は空いている行にだけ）
    beats.forEach(function (x) {
      if (!x.aSpan) return;
      var a = x.aSpan[0], c = x.aSpan[1], name = '心房収縮', tw = ctx.measureText(name).width;
      out.brackets.push({ a: a, c: c, cur: x === beats[beats.length - 1] });
      var lo = clamp((a + c) / 2 - tw / 2, p.x0, p.x1 - tw);
      var rows = twoRows ? [0, 1] : [0];
      for (var r = 0; r < rows.length; r++) {
        if (free(rows[r], lo, lo + tw)) {
          placed[rows[r]].push([lo, lo + tw]);
          out.texts.push({ text: name, x: lo + tw / 2, y: rowY[twoRows ? rows[r] : 0], color: 'ink2' });
          break;
        }
      }
    });
    ctx.restore();
    return out;
  }

  function drawStrip(ctx, env, p, beats, stripH, nf, L) {
    var th = env.theme, fs = env.fs, X = p.X;
    var barH = L.barH, barY = L.barY;
    ctx.save();
    ctx.fillStyle = th.paper;
    ctx.fillRect(p.x0 - 1, 0, env.w - p.x0 + 1, stripH - fs * 0.15);
    ctx.fillRect(0, 0, p.x0, stripH - fs * 1.0);
    beats.forEach(function (x) {
      (x.R.phases || []).forEach(function (q) {
        var a = X(x.off + q.a), c = X(x.off + q.b);
        // 帯（本体の帯と同じ塗り分け）
        ctx.globalAlpha = 1;
        if (q.type === 'ej') { ctx.globalAlpha = 0.45; ctx.fillStyle = th.aux; ctx.fillRect(a, barY, c - a, barH); }
        else if (q.type === 'fill' || q.type === 'arfill') { ctx.globalAlpha = 0.18; ctx.fillStyle = th.aux; ctx.fillRect(a, barY, c - a, barH); }
        else {
          ctx.globalAlpha = 0.9; ctx.strokeStyle = th.aux; ctx.lineWidth = 1;
          ctx.strokeRect(a + 0.5, barY + 0.5, Math.max(1, c - a - 1), barH - 1);
          ctx.save(); ctx.beginPath(); ctx.rect(a, barY, c - a, barH); ctx.clip();
          ctx.beginPath();
          for (var xx = a - barH; xx < c; xx += 4) { ctx.moveTo(xx, barY + barH); ctx.lineTo(xx + barH, barY); }
          ctx.stroke(); ctx.restore();
        }
        ctx.globalAlpha = 1;
      });
    });
    // 心房収縮の位置（帯の上に小さなかっこ）
    L.brackets.forEach(function (bk) {
      var yb = barY - fs * 0.18;
      ctx.strokeStyle = th[bk.cur ? 'ink2' : 'ink3'];
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(bk.a, yb - fs * 0.3); ctx.lineTo(bk.a, yb); ctx.lineTo(bk.c, yb); ctx.lineTo(bk.c, yb - fs * 0.3); ctx.stroke();
    });
    ctx.font = nf + 'px ' + p.FONT_UI;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    L.texts.forEach(function (t) {
      ctx.fillStyle = th[t.color] || th.ink2;
      ctx.fillText(t.text, t.x, t.y);
      if (t.leader != null) {
        // 上の行に置いたときは、帯へ短い指し線
        ctx.strokeStyle = th.ink3; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(t.leader, t.y + nf * 0.6); ctx.lineTo(t.leader, barY - 1); ctx.stroke();
      }
    });
    ctx.restore();
  }

  function drawReadout(ctx, env, hs, hT, sd, p, areas) {
    var th = env.theme, fs = env.fs, R = hs.R, i = hs.i;
    var lb = R.lab ? R.lab[i] : '';
    if (lb === 'dclosed' && R.names && R.names.dclosed) lb = 'arfill';
    var lines = [fmt(hT, 3) + ' 秒　' + phaseNameOf(R, lb)];
    function add(name, a, d, unit) { if (a && fin(a[i])) lines.push(name + ' ' + fmt(a[i], d) + ' ' + unit); }
    add(sd.artName, R.pA, 0, 'mmHg'); add(sd.venName, R.pV, 0, 'mmHg'); add(sd.atrName, R.pR, 1, 'mmHg');
    add(sd.volName, R.vol, 0, 'mL'); add(sd.outName + 'の流量', R.qo, 0, 'mL/秒'); add(sd.inName + 'の流量', R.qi, 0, 'mL/秒');
    ctx.save();
    var pf = fz(fs * 0.8);
    ctx.font = pf + 'px ' + p.FONT_UI;
    var bw = 0;
    lines.forEach(function (s) { bw = Math.max(bw, ctx.measureText(s).width); });
    bw += pf * 1.2;
    var bh = lines.length * pf * 1.4 + pf * 0.5;
    var hx = env.hover.x, bx = hx + fs; if (bx + bw > p.x1) bx = hx - fs - bw;
    var by = clamp(env.hover.y - bh / 2, 2, env.h - bh - 2);
    ctx.fillStyle = th.paper; ctx.globalAlpha = 0.94; ctx.fillRect(bx, by, bw, bh);
    ctx.globalAlpha = 1; ctx.strokeStyle = th.line; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    lines.forEach(function (s, j) { ctx.fillStyle = j === 0 ? th.ink : th.ink2; ctx.fillText(s, bx + pf * 0.6, by + pf * 0.35 + j * pf * 1.4); });
    ctx.restore();
  }

  function describe(env) {
    var b = env.beat;
    if (!b || !b.wave) return '最初の拍を待っています。';
    var sd = SIDES[env.opts && env.opts.side === 'rv' ? 'rv' : 'lv'];
    var R = analyze(b.wave, sd, b.T, b.valveT, atrialOf(env), sd === SIDES.lv && fin(b.lvad) && b.lvad > 0.05);
    if (!R || !R.phases) return '1 拍の時系列を読めません。';
    var dur = { fill: 0, arfill: 0, ivc: 0, ej: 0, ivr: 0, noej: 0 }, order = ['arfill', 'ivc', 'ej', 'ivr', 'noej', 'fill'];
    R.phases.forEach(function (q) { if (dur[q.type] != null) dur[q.type] += q.b - q.a; });
    var parts = order.filter(function (k) { return dur[k] > 0; }).map(function (k) { return phaseNameOf(R, k) + ' ' + fmt(dur[k], 2) + ' 秒'; });
    return (sd === SIDES.rv ? '右心系' : '左心系') + '。1 拍 ' + fmt(R.T, 2) + ' 秒のうち、' + parts.join('、') + '。'
      + (R.edv != null ? '拡張末期容量 ' + fmt(R.edv, 0) + ' mL、収縮末期容量 ' + fmt(R.esv, 0) + ' mL。' : '');
  }

  App.registerView({
    id: 'wiggers',
    name: '1 拍の図',
    group: '心室',
    kind: 'canvas',
    controls: [
      { id: 'side', type: 'segment', label: '心臓の側', value: 'lv', options: [{ value: 'lv', label: '左心系' }, { value: 'rv', label: '右心系' }] },
      { id: 'beats', type: 'segment', label: '並べる拍の数', value: '1', options: [{ value: '1', label: '1 拍' }, { value: '2', label: '2 拍' }] }
    ],
    pointer: { hover: true },
    describe: describe,
    reading: {
      simple: '1 回の拍動のあいだに、圧・心室の容量・弁を通る流量がどう動くかを、時間をそろえて縦に並べた図です（ウィガース図）。'
        + '縞の帯は等容収縮・等容弛緩（弁がすべて閉じ、容量が変わらない時間）、濃い帯は血液を送り出している時間（駆出）です。'
        + '充満の帯の終わりには、房室弁が閉じてから心室が縮み始めるまでの短い区間も含みます。',
      precise: '時相は弁を通る流量の符号と心室の圧の立ち上がりで決めています（流量が正＝開いている）。心室の収縮が始まってから動脈弁が開くまでが等容収縮、動脈弁が開いている間が駆出、'
        + '動脈弁が閉じてから房室弁が開くまでが等容弛緩、房室弁が開いてから次に心室の収縮が始まるまでが充満（拡張期。房室弁が閉じたあとの短い区間を含みます）です。'
        + '弁の開閉の縦線と印は、実際に流量の向きが変わった時点に置いています。拍の始まりは心房の興奮で、心房収縮（a 波）はその直後に来ます（心房細動では心房の興奮が無いので、心室の興奮の少し前を拍の始まりとしています）。'
        + '逆流や補助の脱血で、弁が閉じているはずの区間にも容量が動くとき（1 回拍出量の 5% か 3 mL を超えるとき）は、その区間を「等容」と呼ばず、「収縮の始まり（逆流あり）」「弛緩（逆流あり）」「逆流で満ちる」（大動脈弁逆流で、房室弁が閉じたあとも逆流で満ちていく区間）などと呼びます。'
        + '動脈弁が 1 度も開かない拍（左室からの脱血が多いときなど）は、「充満」と「収縮（弁は開かない）」の 2 つに分けます。'
        + '狭窄があると弁をはさむ圧の差を塗り、逆流があると流量の負の部分を塗ります。',
      axes: [
        { name: '横軸', text: '拍の始まり（心房の興奮）からの時間（秒）。心房細動では「拍の始まりからの時間」（心室の興奮の少し前から）。' },
        { name: '縦軸', text: '上から圧（mmHg）、心室の容量（mL）、弁を通る流量（mL/秒。正が順方向）。' }
      ]
    },
    draw: draw,
    // 試験のために解析を読めるようにしておく（読むだけ。画面からは使わない）
    debug: { analyze: analyze, sides: SIDES }
  });
})();
