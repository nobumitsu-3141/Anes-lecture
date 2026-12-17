/* proj3d：3 次元の図を Canvas 2D で描くための部品
 *
 * WebGL を使わずに、平行投影（遠近なし）で 3 次元の箱を描くための計算だけを受け持つ。
 * 描く中身（循環平衡など）には依存しない。Node のテストからも読めるよう UMD にしてある。
 *
 * 座標の約束
 *   データ座標   [x, y, z]（軸ごとの単位のまま）。z が上。
 *   正規化座標   箱の中心を原点にし、各軸を size（箱の辺の長さの比）にそろえたもの。
 *   視点         方位 az（z 軸まわり、度）と仰角 el（度。0 で真横、90 で真上）。
 *   画面座標     { x, y } は CSS 画素（y は下向き）。d は奥行き（大きいほど手前）。
 *
 * 回転の中身
 *   方位：x' = x·cos(az) − y·sin(az)、y' = x·sin(az) + y·cos(az)（y' は画面の奥向き）
 *   仰角：上 u = y'·sin(el) + z·cos(el)、手前 d = −y'·cos(el) + z·sin(el)
 *   az = 0, el = 0 で「x が右、z が上、y が奥」。el = 90 で真上から（y が画面の上）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Proj3D = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var RAD = Math.PI / 180;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* ---------- 回転 ---------- */

  // 正規化座標 n = [x, y, z] を、視点の向きで回して [右, 上, 手前] にする
  function rotate(n, az, el) {
    var ca = Math.cos(az * RAD), sa = Math.sin(az * RAD);
    var ce = Math.cos(el * RAD), se = Math.sin(el * RAD);
    var xr = n[0] * ca - n[1] * sa;
    var yr = n[0] * sa + n[1] * ca;
    return [xr, yr * se + n[2] * ce, -yr * ce + n[2] * se];
  }

  // 見る人の方へ向かう単位ベクトル（正規化座標）。rotate の「手前」の成分を取り出す向き。
  function viewDir(az, el) {
    var ca = Math.cos(az * RAD), sa = Math.sin(az * RAD);
    var ce = Math.cos(el * RAD), se = Math.sin(el * RAD);
    // d = −y'·ce + z·se、y' = x·sa + y·ca
    return [-sa * ce, -ca * ce, se];
  }

  /* ---------- 投影 ---------- */

  /* view(spec) で、データ座標を画面へ写す道具を作る。
   * spec:
   *   box     { x: [min, max], y: [min, max], z: [min, max] }（データの範囲）
   *   size    [sx, sy, sz]（正規化した箱の辺の長さ。既定 [1, 1, 1]）
   *   az, el  視点（度）
   *   zoom    拡大率（既定 1）
   *   rect    { x, y, w, h }（収める枠。CSS 画素）
   *   pan     [px, py]（枠の中心からのずらし。既定 [0, 0]）
   *   fit     'current'（既定。いまの向きで箱が枠に収まる）| 'sphere'（どの向きでも同じ大きさ）
   */
  function view(spec) {
    var box = spec.box, size = spec.size || [1, 1, 1];
    var az = spec.az || 0, el = clamp(spec.el != null ? spec.el : 0, -90, 90);
    var zoom = spec.zoom || 1, rect = spec.rect, pan = spec.pan || [0, 0];
    var lo = [box.x[0], box.y[0], box.z[0]], hi = [box.x[1], box.y[1], box.z[1]];
    var span = [hi[0] - lo[0] || 1, hi[1] - lo[1] || 1, hi[2] - lo[2] || 1];

    function toN(p) {
      return [
        (p[0] - lo[0]) / span[0] * size[0] - size[0] / 2,
        (p[1] - lo[1]) / span[1] * size[1] - size[1] / 2,
        (p[2] - lo[2]) / span[2] * size[2] - size[2] / 2
      ];
    }
    function fromN(n) {
      return [
        lo[0] + (n[0] + size[0] / 2) / size[0] * span[0],
        lo[1] + (n[1] + size[1] / 2) / size[1] * span[1],
        lo[2] + (n[2] + size[2] / 2) / size[2] * span[2]
      ];
    }

    // 枠に収める縮尺
    var corners = boxCorners(lo, hi), i, r, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    if (spec.fit === 'sphere') {
      var rad = Math.sqrt(size[0] * size[0] + size[1] * size[1] + size[2] * size[2]) / 2;
      minX = minY = -rad; maxX = maxY = rad;
    } else {
      for (i = 0; i < 8; i++) {
        r = rotate(toN(corners[i]), az, el);
        if (r[0] < minX) minX = r[0]; if (r[0] > maxX) maxX = r[0];
        if (r[1] < minY) minY = r[1]; if (r[1] > maxY) maxY = r[1];
      }
    }
    var bw = Math.max(maxX - minX, 1e-6), bh = Math.max(maxY - minY, 1e-6);
    var scale = Math.min(rect.w / bw, rect.h / bh) * zoom;
    // 箱の見かけの中心を枠の中心に合わせる
    var midX = (minX + maxX) / 2, midY = (minY + maxY) / 2;
    var cx = rect.x + rect.w / 2 + pan[0], cy = rect.y + rect.h / 2 + pan[1];

    function project(p) {
      var q = rotate(toN(p), az, el);
      return { x: cx + (q[0] - midX) * scale, y: cy - (q[1] - midY) * scale, d: q[2] };
    }
    // 正規化座標のまま写す（箱の外の補助線などに）
    function projectN(n) {
      var q = rotate(n, az, el);
      return { x: cx + (q[0] - midX) * scale, y: cy - (q[1] - midY) * scale, d: q[2] };
    }
    // 奥行き（手前ほど大きい）だけを求める
    function depth(p) { return rotate(toN(p), az, el)[2]; }

    return {
      az: az, el: el, zoom: zoom, scale: scale, size: size, lo: lo, hi: hi, span: span,
      rect: rect, cx: cx, cy: cy,
      toN: toN, fromN: fromN, project: project, projectN: projectN, depth: depth,
      viewDir: viewDir(az, el),
      // データ座標での「見る人の方へ」の向き（各軸の単位あたり）。面の表裏の判定に使う。
      viewDirData: (function () {
        var v = viewDir(az, el);
        // 正規化座標の向きをデータの単位に直す（面の傾き＝データの単位どうしの比と内積を取るため）
        return [v[0] * span[0] / size[0], v[1] * span[1] / size[1], v[2] * span[2] / size[2]];
      })(),
      corners: corners
    };
  }

  function boxCorners(lo, hi) {
    var out = [], i;
    for (i = 0; i < 8; i++) out.push([(i & 1) ? hi[0] : lo[0], (i & 2) ? hi[1] : lo[1], (i & 4) ? hi[2] : lo[2]]);
    return out;
  }

  /* ---------- 箱での切り取り ---------- */

  // 線分 a-b を箱 [lo, hi] で切る（Liang–Barsky）。外なら null。戻り値は [a', b', t0, t1]。
  function clipSegment(a, b, lo, hi) {
    var t0 = 0, t1 = 1, k, d, p, q, r;
    for (k = 0; k < 3; k++) {
      d = b[k] - a[k];
      // 下の面
      p = -d; q = a[k] - lo[k];
      if (Math.abs(p) < 1e-15) { if (q < 0) return null; }
      else { r = q / p; if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; } }
      // 上の面
      p = d; q = hi[k] - a[k];
      if (Math.abs(p) < 1e-15) { if (q < 0) return null; }
      else { r = q / p; if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; } }
    }
    return [lerp3(a, b, t0), lerp3(a, b, t1), t0, t1];
  }

  // 多角形（[[x,y,z], ...]）を、軸 k の値が v 以上（keepAbove）または以下の側だけ残す（Sutherland–Hodgman）
  function clipPolygonPlane(poly, k, v, keepAbove) {
    var out = [], n = poly.length, i, a, b, ina, inb;
    if (!n) return out;
    for (i = 0; i < n; i++) {
      a = poly[i]; b = poly[(i + 1) % n];
      ina = keepAbove ? a[k] >= v : a[k] <= v;
      inb = keepAbove ? b[k] >= v : b[k] <= v;
      if (ina) out.push(a);
      if (ina !== inb) {
        var t = (v - a[k]) / (b[k] - a[k]);
        var c = lerp3(a, b, t);
        c[k] = v;                      // 丸め誤差で面からはみ出さないように
        out.push(c);
      }
    }
    return out;
  }

  // 多角形を箱 [lo, hi] で切る。全部外なら空の配列。
  function clipPolygon(poly, lo, hi) {
    var p = poly, k;
    for (k = 0; k < 3 && p.length; k++) {
      p = clipPolygonPlane(p, k, lo[k], true);
      if (p.length) p = clipPolygonPlane(p, k, hi[k], false);
    }
    return p.length >= 3 ? p : [];
  }

  // 折れ線を箱で切る。箱の中の部分ごとの折れ線の配列を返す。
  function clipPolyline(pts, lo, hi) {
    var out = [], cur = null, i, c;
    for (i = 1; i < pts.length; i++) {
      if (!pts[i - 1] || !pts[i]) { if (cur) { out.push(cur); cur = null; } continue; }
      c = clipSegment(pts[i - 1], pts[i], lo, hi);
      if (!c) { if (cur) { out.push(cur); cur = null; } continue; }
      if (cur && c[2] < 1e-9) cur.push(c[1]);
      else { if (cur) out.push(cur); cur = [c[0], c[1]]; }
      if (c[3] < 1 - 1e-9) { out.push(cur); cur = null; }
    }
    if (cur) out.push(cur);
    return out;
  }

  /* ---------- 面との前後関係 ---------- */

  /* 折れ線を、符号の関数 f（点 → 数。0 が境目）の符号が変わる所で切り分ける。
   * 戻り値：[{ pts, sign }]（sign は +1 か −1）。境目の点は両方の部分に入る。 */
  function splitBySign(pts, f) {
    var out = [], cur = null, i, fa, fb, a, b;
    if (!pts || pts.length < 2) return out;
    fa = f(pts[0]);
    for (i = 1; i < pts.length; i++) {
      a = pts[i - 1]; b = pts[i]; fb = f(b);
      var sa = fa >= 0 ? 1 : -1, sb = fb >= 0 ? 1 : -1;
      if (!cur) cur = { pts: [a], sign: sa };
      if (sa === sb || fa === fb) {
        cur.pts.push(b);
      } else {
        var t = fa / (fa - fb);
        var m = lerp3(a, b, t);
        cur.pts.push(m);
        out.push(cur);
        cur = { pts: [m, b], sign: sb };
      }
      fa = fb;
    }
    if (cur) out.push(cur);
    return out;
  }

  /* 高さの関数 z = h(x, y) で表される面に対して、点 p が見る人の側（手前）にあるか。
   * grad(x, y) は [∂h/∂x, ∂h/∂y]、vd はデータ座標での「見る人の方へ」の向き（view().viewDirData）。
   * 戻り値は符号つきの数：正なら手前、負なら奥、0 なら面の上。 */
  function heightFieldSide(p, h, grad, vd) {
    var g = grad(p[0], p[1]);
    var up = p[2] - h(p[0], p[1]);                     // 面より上なら正
    var facing = -g[0] * vd[0] - g[1] * vd[1] + vd[2]; // 上向きの法線と視線の内積
    var s = facing >= 0 ? 1 : -1;
    return up * s;
  }

  // 平面 n·(p − p0) = 0 に対する点 p の側（正なら手前）。n と vd は同じ座標で。
  function planeSide(p, p0, n, vd) {
    var s = n[0] * vd[0] + n[1] * vd[1] + n[2] * vd[2];
    var v = n[0] * (p[0] - p0[0]) + n[1] * (p[1] - p0[1]) + n[2] * (p[2] - p0[2]);
    return v * (s >= 0 ? 1 : -1);
  }

  /* ---------- 奥行きでの並べ替え ---------- */

  /* 項目の配列を奥から手前へ並べ替える（描く順）。項目は { d: 奥行き } を持つ。
   * 同じ奥行きでは layer（小さいほど先）、さらに元の順を保つ（安定）。 */
  function sortByDepth(items) {
    for (var i = 0; i < items.length; i++) items[i]._i = i;
    items.sort(function (a, b) {
      if (a.d !== b.d) return a.d - b.d;
      var la = a.layer || 0, lb = b.layer || 0;
      if (la !== lb) return la - lb;
      return a._i - b._i;
    });
    return items;
  }

  // 点の並びの平均の奥行き
  function meanDepth(V, pts) {
    var s = 0;
    for (var i = 0; i < pts.length; i++) s += V.depth(pts[i]);
    return pts.length ? s / pts.length : 0;
  }

  /* ---------- 格子 ---------- */

  /* 高さの関数 h(x, y) の面を nx × ny の四角形に分け、箱で切り取って返す。
   * 戻り値：[{ poly: [[x,y,z], ...], i, j }]（箱の外の四角形は入らない）。
   * 四角形の中で面が曲がる（ひざ）ときのために、四角形は 2 つの三角形に分けずにそのまま返す。 */
  function surfaceQuads(h, xr, yr, nx, ny, lo, hi) {
    var out = [], i, j, x0, x1, y0, y1, poly;
    for (j = 0; j < ny; j++) {
      y0 = yr[0] + (yr[1] - yr[0]) * j / ny; y1 = yr[0] + (yr[1] - yr[0]) * (j + 1) / ny;
      for (i = 0; i < nx; i++) {
        x0 = xr[0] + (xr[1] - xr[0]) * i / nx; x1 = xr[0] + (xr[1] - xr[0]) * (i + 1) / nx;
        poly = clipPolygon([
          [x0, y0, h(x0, y0)], [x1, y0, h(x1, y0)], [x1, y1, h(x1, y1)], [x0, y1, h(x0, y1)]
        ], lo, hi);
        if (poly.length) out.push({ poly: poly, i: i, j: j });
      }
    }
    return out;
  }

  /* ---------- 画面での当たり判定 ---------- */

  // 点 (px, py) が画面の多角形（[{x, y}, ...]）の中にあるか
  function pointInPolygon(px, py, poly) {
    var inside = false, i, j, n = poly.length;
    for (i = 0, j = n - 1; i < n; j = i++) {
      var xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi)) inside = !inside;
    }
    return inside;
  }

  // 画面の点から線分（画面）までの距離
  function distToSegment(px, py, a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    var t = l2 > 0 ? clamp(((px - a.x) * dx + (py - a.y) * dy) / l2, 0, 1) : 0;
    var qx = a.x + t * dx - px, qy = a.y + t * dy - py;
    return Math.sqrt(qx * qx + qy * qy);
  }

  /* ---------- 小物 ---------- */

  function lerp3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  // 角度を −180〜180 に
  function wrapDeg(a) { a = ((a + 180) % 360 + 360) % 360 - 180; return a; }

  // 方位の補間（近い向きで回る）
  function lerpAngle(a, b, t) { return a + wrapDeg(b - a) * t; }

  return {
    rotate: rotate,
    viewDir: viewDir,
    view: view,
    boxCorners: boxCorners,
    clipSegment: clipSegment,
    clipPolygonPlane: clipPolygonPlane,
    clipPolygon: clipPolygon,
    clipPolyline: clipPolyline,
    splitBySign: splitBySign,
    heightFieldSide: heightFieldSide,
    planeSide: planeSide,
    sortByDepth: sortByDepth,
    meanDepth: meanDepth,
    surfaceQuads: surfaceQuads,
    pointInPolygon: pointInPolygon,
    distToSegment: distToSegment,
    lerp3: lerp3,
    wrapDeg: wrapDeg,
    lerpAngle: lerpAngle,
    clamp: clamp
  };
});
