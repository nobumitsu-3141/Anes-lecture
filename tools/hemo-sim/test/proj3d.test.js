/* 3 次元の描画部品（js/proj3d.js）の数値の確認：  node test/proj3d.test.js
 * 投影・回転・箱での切り取り・奥行きの並べ替え・面との前後関係を調べる。
 * 失敗があれば終了コード 1 を返す。 */
'use strict';
var path = require('path');
var P = require(path.join(__dirname, '..', 'js', 'proj3d.js'));

var pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  OK   ' + msg); }
  else { fail++; console.log('  NG   ' + msg); }
}
function near(a, b, tol, msg) {
  ok(Math.abs(a - b) <= tol, msg + '（' + a.toFixed(6) + ' と ' + b.toFixed(6) + '）');
}
function section(s) { console.log(' - ' + s); }

var BOX = { x: [-2, 20], y: [0, 40], z: [0, 10] };
var RECT = { x: 0, y: 0, w: 400, h: 300 };

section('回転');
(function () {
  var r = P.rotate([1, 0, 0], 0, 0);
  near(r[0], 1, 1e-12, '方位 0・仰角 0 で x は右');
  r = P.rotate([0, 0, 1], 0, 0);
  near(r[1], 1, 1e-12, '方位 0・仰角 0 で z は上');
  r = P.rotate([0, 1, 0], 0, 0);
  near(r[2], -1, 1e-12, '方位 0・仰角 0 で y は奥（手前の成分が −1）');
  r = P.rotate([0, 1, 0], 0, 90);
  near(r[1], 1, 1e-12, '仰角 90（真上）で y は画面の上');
  r = P.rotate([0, 0, 1], 0, 90);
  near(r[2], 1, 1e-12, '仰角 90 で z は手前');
  r = P.rotate([0, 1, 0], -90, 0);
  near(r[0], 1, 1e-12, '方位 −90 で y が右（左房圧と流量の向き）');
  // 回転で長さが変わらない
  var v = [0.3, -0.7, 0.45], q = P.rotate(v, 37, 23);
  near(Math.hypot(q[0], q[1], q[2]), Math.hypot(v[0], v[1], v[2]), 1e-12, '回転で長さが保たれる');
  // viewDir は「手前」の成分を取り出す向き
  var vd = P.viewDir(-35, 22), w = [0.2, 0.5, -0.3];
  near(vd[0] * w[0] + vd[1] * w[1] + vd[2] * w[2], P.rotate(w, -35, 22)[2], 1e-12, 'viewDir との内積が奥行きに一致');
})();

section('投影');
(function () {
  var V = P.view({ box: BOX, size: [1, 1, 1], az: 0, el: 0, rect: RECT });
  // 真横（方位 0・仰角 0）では y によらず同じ位置に写る（平行投影）
  var a = V.project([5, 0, 4]), b = V.project([5, 40, 4]);
  near(a.x, b.x, 1e-9, '平行投影：奥行きが違っても横の位置は同じ');
  near(a.y, b.y, 1e-9, '平行投影：奥行きが違っても縦の位置は同じ');
  ok(a.d > b.d, '左房圧の小さい側が手前');
  // x と画面の横が比例する（古典的な図と一致）
  var p0 = V.project([0, 10, 0]), p1 = V.project([10, 10, 0]), p2 = V.project([20, 10, 0]);
  near(p1.x - p0.x, p2.x - p1.x, 1e-9, '横の目盛りが等間隔');
  var z0 = V.project([0, 0, 0]), z1 = V.project([0, 0, 5]), z2 = V.project([0, 0, 10]);
  near(z0.y - z1.y, z1.y - z2.y, 1e-9, '縦の目盛りが等間隔');
  ok(z2.y < z0.y, '流量が大きいほど画面の上');
  // 箱がちょうど枠に収まる
  var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  V.corners.forEach(function (c) {
    var s = V.project(c);
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x); minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
  });
  ok(minX >= -1e-6 && maxX <= 400 + 1e-6 && minY >= -1e-6 && maxY <= 300 + 1e-6, '箱が枠の中に収まる');
  ok(Math.abs((maxX - minX) - 400) < 1e-6 || Math.abs((maxY - minY) - 300) < 1e-6, '枠の幅か高さいっぱいに広がる');
  near((minX + maxX) / 2, 200, 1e-6, '横の中心が枠の中心');
  // 斜めの向きでも収まる
  [[-35, 22], [120, 60], [-90, 0], [0, 90], [200, 10]].forEach(function (ae) {
    var V2 = P.view({ box: BOX, size: [1.2, 1, 0.8], az: ae[0], el: ae[1], rect: RECT });
    var inside = V2.corners.every(function (c) {
      var s = V2.project(c);
      return s.x >= -1e-6 && s.x <= 400 + 1e-6 && s.y >= -1e-6 && s.y <= 300 + 1e-6;
    });
    ok(inside, '方位 ' + ae[0] + '・仰角 ' + ae[1] + ' で箱が枠に収まる');
  });
  // 拡大
  var V3 = P.view({ box: BOX, az: -35, el: 22, rect: RECT, zoom: 2 });
  var V1 = P.view({ box: BOX, az: -35, el: 22, rect: RECT, zoom: 1 });
  var s3 = V3.project([20, 40, 10]), s1 = V1.project([20, 40, 10]);
  near(s3.x - V3.cx, 2 * (s1.x - V1.cx), 1e-6, '拡大率 2 で中心からの距離が 2 倍');
  // 往復
  var n = V1.toN([7, 13, 4.2]), back = V1.fromN(n);
  near(back[0], 7, 1e-12, '正規化座標の往復（x）');
  near(back[2], 4.2, 1e-12, '正規化座標の往復（z）');
})();

section('箱での切り取り');
(function () {
  var lo = [0, 0, 0], hi = [1, 1, 1];
  var c = P.clipSegment([-1, 0.5, 0.5], [2, 0.5, 0.5], lo, hi);
  ok(!!c, '箱を貫く線分は残る');
  near(c[0][0], 0, 1e-12, '入る点が x = 0');
  near(c[1][0], 1, 1e-12, '出る点が x = 1');
  ok(P.clipSegment([-1, 2, 0], [-0.5, 3, 0], lo, hi) === null, '箱の外の線分は消える');
  var inside = P.clipSegment([0.2, 0.2, 0.2], [0.8, 0.7, 0.6], lo, hi);
  near(inside[2], 0, 1e-12, '中の線分は始まりがそのまま');
  near(inside[3], 1, 1e-12, '中の線分は終わりがそのまま');

  // 多角形：箱の半分にかかる正方形
  var sq = [[-0.5, 0.2, 0.5], [0.5, 0.2, 0.5], [0.5, 0.8, 0.5], [-0.5, 0.8, 0.5]];
  var cp = P.clipPolygon(sq, lo, hi);
  ok(cp.length === 4, '半分かかる正方形は 4 角形になる（' + cp.length + '）');
  var area = polyAreaXY(cp);
  near(area, 0.5 * 0.6, 1e-12, '切り取ったあとの面積');
  ok(cp.every(function (p) { return p[0] >= -1e-12; }), '切り取った多角形は x ≥ 0');
  // 三角形の角が切られると 5 角形になる
  var tri = [[0.5, -0.5, 0.5], [1.5, 0.5, 0.5], [0.5, 1.5, 0.5]];
  var ct = P.clipPolygon(tri, lo, hi);
  ok(ct.length === 6, '三角形の 3 つの角が落ちて 6 角形（' + ct.length + '）');
  ok(P.clipPolygon([[2, 2, 2], [3, 2, 2], [3, 3, 2]], lo, hi).length === 0, '外の多角形は空');
  // 高さの面（傾いた平面）を流量 0 と上限で切る
  var h = function (x, y) { return 1.5 - 2 * x - 0.5 * y; };
  var quads = P.surfaceQuads(h, [0, 1], [0, 1], 8, 8, lo, hi);
  var allIn = quads.every(function (q) { return q.poly.every(function (p) { return p[2] >= -1e-9 && p[2] <= 1 + 1e-9; }); });
  ok(allIn, '面の四角形は流量の範囲の中だけ（' + quads.length + ' 枚）');
  ok(quads.length < 64 && quads.length > 10, '箱から出る四角形は落ちる');
  var onSurf = quads.every(function (q) { return q.poly.every(function (p) { return Math.abs(p[2] - h(p[0], p[1])) < 1e-9; }); });
  ok(onSurf, '切り取った頂点も面の上にある');
  // 折れ線
  var pl = P.clipPolyline([[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1.5, 0.5, 0.5], [1.5, 0.6, 0.5], [0.5, 0.6, 0.5]], lo, hi);
  ok(pl.length === 2, '箱を出て戻る折れ線は 2 本に分かれる（' + pl.length + '）');
})();

section('奥行きの並べ替えと前後関係');
(function () {
  var V = P.view({ box: BOX, az: -35, el: 22, rect: RECT });
  var items = [
    { d: V.depth([0, 40, 0]), name: '奥の角' },
    { d: V.depth([20, 0, 10]), name: '手前の角' },
    { d: V.depth([10, 20, 5]), name: '中心' }
  ];
  P.sortByDepth(items);
  ok(items[0].name === '奥の角' && items[2].name === '手前の角', '奥から手前の順に並ぶ（' + items.map(function (i) { return i.name; }).join('→') + '）');
  var same = [{ d: 0, layer: 2, n: 'a' }, { d: 0, layer: 1, n: 'b' }, { d: 0, layer: 1, n: 'c' }];
  P.sortByDepth(same);
  ok(same.map(function (s) { return s.n; }).join('') === 'bca', '同じ奥行きなら層の小さい順、さらに元の順');

  // 平面 z = 5（水平）を斜め上から見る：上にある点が手前、下にある点が奥
  var h = function () { return 5; }, g = function () { return [0, 0]; };
  ok(P.heightFieldSide([10, 20, 7], h, g, V.viewDirData) > 0, '上から見ると、面より上の点は手前');
  ok(P.heightFieldSide([10, 20, 3], h, g, V.viewDirData) < 0, '上から見ると、面より下の点は奥');
  // 傾いた面を真横から見る：面の法線が見る人を向いているか
  var V0 = P.view({ box: BOX, az: 0, el: 0, rect: RECT });
  var hs = function (x, y) { return 10 - 0.5 * x - 0.2 * y; }, gs = function () { return [-0.5, -0.2]; };
  // 真横（左房圧の小さい側から）見ると、面は手前ほど高い（裏側が見える）。面より上の点は面の陰（奥）になる。
  ok(P.heightFieldSide([5, 20, 9], hs, gs, V0.viewDirData) < 0, '真横から：手前ほど高い面では、面より上の点は奥');
  // 平面の判定（planeSide）と高さの面の判定が同じ符号
  var pts = [[3, 10, 2], [12, 30, 8], [0, 5, 9.5], [18, 38, 0.2]];
  var agree = pts.every(function (p) {
    var a = P.heightFieldSide(p, hs, gs, V.viewDirData);
    var b = P.planeSide(p, [0, 0, 10], [0.5, 0.2, 1], V.viewDirData);
    return (a > 0) === (b > 0);
  });
  ok(agree, '平面の判定と高さの面の判定が一致');
  // 投影した画面の上で、手前と判定した点は面より手前の奥行きを持つ（正規化座標で確かめる）
  var V2 = P.view({ box: BOX, size: [1.2, 1, 0.8], az: -35, el: 22, rect: RECT });
  var check = [[4, 12, 8], [4, 12, 2], [15, 30, 3], [15, 30, 0.5]].every(function (p) {
    var side = P.heightFieldSide(p, hs, gs, V2.viewDirData);
    // 視線に沿って面までたどる：p から見る人の方へ進んで面と交わるなら、p は奥
    var vdN = V2.viewDir, n = V2.toN(p), t, k, q, crossed = false, prev = null;
    for (k = 0; k <= 400; k++) {
      t = k * 0.01;
      q = V2.fromN([n[0] + vdN[0] * t, n[1] + vdN[1] * t, n[2] + vdN[2] * t]);
      var s = q[2] - hs(q[0], q[1]);
      if (prev != null && (s > 0) !== (prev > 0)) { crossed = true; break; }
      prev = s;
    }
    return crossed === (side < 0);
  });
  ok(check, '前後の判定が、視線に沿ってたどった結果と一致（傾いた箱の寸法でも）');

  // 折れ線を符号で分ける
  var parts = P.splitBySign([[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]], function (p) { return p[0] - 1.5; });
  ok(parts.length === 2 && parts[0].sign < 0 && parts[1].sign > 0, '符号が変わる所で 2 つに分かれる');
  near(parts[0].pts[parts[0].pts.length - 1][0], 1.5, 1e-12, '境目の点が 0 の所');
  near(parts[1].pts[0][0], 1.5, 1e-12, '次の部分は境目の点から始まる');
})();

section('画面での当たり判定と小物');
(function () {
  var sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  ok(P.pointInPolygon(5, 5, sq) && !P.pointInPolygon(15, 5, sq), '多角形の内外');
  near(P.distToSegment(5, 3, { x: 0, y: 0 }, { x: 10, y: 0 }), 3, 1e-12, '線分までの距離');
  near(P.wrapDeg(190), -170, 1e-12, '角度を −180〜180 に');
  near(P.lerpAngle(170, -170, 0.5), 180, 1e-12, '方位は近い向きで回る');
})();

function polyAreaXY(p) {
  var s = 0;
  for (var i = 0; i < p.length; i++) { var a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2;
}

console.log('\n' + (pass + fail) + ' 項目中 ' + pass + ' 件 合格' + (fail ? '、' + fail + ' 件 不合格' : ''));
process.exit(fail ? 1 : 0);
