# 画面の約束（第 2 版の土台）

この文書だけ読めば、図の担当と内容の担当が作業できるようにしてある。
版：2026-12-17（画面の骨組みの担当が書く。計算の約束は `docs/ARCHITECTURE.md`）。

## 0. 全体の形

```
index.html         骨組み（上の帯・数値の帯・図の舞台・操作の欄・下の引き出し）
css/app.css        トークンと配置。色は必ず :root のトークン経由
js/plot-kit.js     2 次元の図の共通部品
js/app.js          画面全体の制御（状態、進行、パネル、つまみ、記録、保存、ダイアログ）
js/views/*.js      図のモジュール（1 ファイル 1 図。HemoApp.registerView で登録）
js/content/*.js    文言と内容（これから。病態・介入・症例・用語・読み方・出典）
```

読み込みの順は `index.html` の末尾のとおり。`sim.js`（計算）→ `plot-kit.js` → `app.js` → `js/views/*.js`。
`app.js` は読み込まれた時点で `window.HemoApp` を作るので、図のモジュールはそのまま `HemoApp.registerView` を呼んでよい。
画面の組み立ては `DOMContentLoaded` のあと。だから、図のモジュールの中では、登録のときに DOM を触らない。

原則が 3 つある。

1. **図は読むだけ。** 状態を書き換えない。変えたいときは `HemoApp` の操作（4 章）を通す。
2. **見えているパネルだけ描く。** `draw` は毎コマ呼ばれる。重い計算をその中でやらない（結果はモジュールの中に持つ）。
3. **色はテーマから取る。** 直接の色指定（`#0072B2` など）を図の中に書かない。`env.theme` を使う。

## 1. 図を登録する

```js
HemoApp.registerView({
  id: 'lv-loop',            // 一意。パネルの記憶と、仕様 6 章の id に合わせる
  name: '圧容量ループ',      // パネルの見出しに出る名前
  group: '心室',            // 見出しの選択肢のまとまり
  kind: 'canvas',           // 'canvas'（既定）か 'dom'
  controls: [ ... ],        // 図ごとの小さな操作（2 章）
  pointer: { ... },         // ポインター操作（3 章。要るときだけ）
  reading: { ... },         // 「この図の読み方」（5 章）
  draw: function (ctx, env) { ... }     // kind:'canvas' のとき
  // kind:'dom' のときは mount(host, env) と update(host, env)
});
```

戻り値はない。同じ `id` を二重に登録しても、あとの登録は無視される。
`js/views/placeholder.js` には、まだ無い図（`eq3d`、`guyton2d`、`wiggers`、`schematic`、`trends`）が「準備中」として登録してある。
本物を同じ `id` で登録するときは、`placeholder.js` のその行を消すこと。

### Canvas の図

`draw(ctx, env)` が呼ばれる時点で、`ctx` は次のようになっている。

- 画素の密度（`devicePixelRatio`、最大 2 倍）に合わせた変換が済んでいる。だから座標は CSS 画素で考えてよい。
- 前の絵は消えている。
- 大きさは `env.w` × `env.h`（CSS 画素）。

### DOM の図（表など）

```js
HemoApp.registerView({
  id: 'oxygen', name: '酸素の需給', group: '全体', kind: 'dom',
  mount: function (host, env) { /* host は .dom-view の div。最初に 1 回 */ },
  update: function (host, env) { /* 拍が変わるたび（と設定が変わったとき） */ }
});
```

DOM の図は毎コマではなく、拍ごとに `update` が呼ばれる。表の見た目は `table.grid` を使うとそろう。
DOM の図は「画像で保存」ができない（押すとその旨を伝える）。

## 2. 描画で渡されるもの（env）

| 名前 | 中身 |
|---|---|
| `w`, `h` | 描ける大きさ（CSS 画素） |
| `fs` | 基準の文字の大きさ（px）。パネルの幅と、書き出しかどうかで変わる |
| `lw` | 基準の線の太さ（px） |
| `theme` | テーマの色（3 章）。`colors` も同じものを指す |
| `exporting` | 画像に書き出すための描き直しなら `true`（白地・大きい文字・動く点は止める） |
| `beat` | 直近の拍の集計（6 章） |
| `waves` | 波形のリングバッファ（7 章） |
| `history` | 拍ごとの履歴の配列（7 章） |
| `snapshots` | 記録（最大 3 つ。8 章） |
| `now` | 瞬間の値 `{ t, V, P, I, pit, pperi }`（`I` は `{LV, LA, RV, RA, AS, VS, AP, VP}` の番号） |
| `params` | つまみの値（`sim.p`。読むだけ） |
| `effective` | 薬と反射を上乗せした「いま効いている値」（`sim.e`。読むだけ） |
| `opts` | この図の小さな操作の状態（2 章） |
| `hover` | ポインターの位置 `{x, y}`（CSS 画素。無ければ `null`） |
| `plot` | `PlotKit` そのもの |
| `store` | 状態の全部（6 章） |
| `app` | `HemoApp`（4 章） |

## 3. テーマの色（env.theme）

CSS のトークンから読み取った値が入る。テーマを切り替えると、自動で読み直して描き直す。

| 名前 | 役割 | トークン |
|---|---|---|
| `paper` | 図の地 | `--paper` |
| `ink` / `ink2` / `ink3` | 文字（強・中・弱） | `--ink` / `--ink-2` / `--ink-3` |
| `grid` | 方眼紙のような目盛り線 | `--line-soft` |
| `axis` | 軸・0 の線 | `--line-strong` |
| `line` | 枠線 | `--line` |
| `lv` | 左室・大動脈（朱） | `--s-lv` |
| `la` | 左房（橙） | `--s-la` |
| `rv` | 右室・肺動脈（青） | `--s-rv` |
| `ra` | 右房（空色） | `--s-ra` |
| `vr` | 静脈還流の平面・曲線（青緑） | `--s-vr` |
| `co` | 統合心拍出量曲線（朱） | `--s-co` |
| `eq` | 平衡点（濃い黒／暗い配色では白） | `--s-eq` |
| `aux` | 補助線（圧容量関係など） | `--s-aux` |
| `air` | 気道内圧・胸腔内圧 | `--s-air` |
| `snaps[0..2]` | 記録 A・B・C | `--s-a` / `--s-b` / `--s-c` |
| `accent` / `good` / `caution` / `danger` | 操作中・良い・注意・危険 | 同名のトークン |

色だけに頼らない。記録は破線、収縮末期の関係は長い破線、拡張期の関係は点線、というように線種と記号でも区別する。

## 4. 操作の依頼（HemoApp）

図や内容のモジュールから状態を変えたいときは、必ずこれを通す。

```js
HemoApp.set('hr', 90);                       // つまみ 1 つを変える
HemoApp.setMod('ノルアドレナリン', { mul: { ras: 1.5 }, add: { vu: -400 } });  // 介入を重ねる（外すときは null）
HemoApp.applyPreset({ eesLv: 0.8 }, '左心不全');   // 基準に戻してから病態を当てる
HemoApp.applyParams(params, '入力した数値に合わせた状態');  // 「数値から始める」の結果を当てる
HemoApp.play(true);                          // 再生・一時停止
HemoApp.stepBeat();                          // 1 拍進める
HemoApp.settle(function () { ... });         // 落ち着くまで進める（小分けに実行。終わったら呼び戻す）
HemoApp.snapshot();                          // いまの状態を記録する
HemoApp.redraw();                            // いますぐ描き直す
HemoApp.toast('伝えたいこと');                 // 画面の下に短く出す
HemoApp.dialog({ title: '題', build: function (body) { ... } });   // ページ内のダイアログ
HemoApp.curve();                             // 心機能（統合心拍出量）曲線の点の配列
HemoApp.scenarioName();                      // いまの状態の名前
HemoApp.eachWave(function (i, j) { ... });   // 波形を古い順にたどる（7 章）
```

`HemoApp.set` などを呼ぶと、つまみの表示も状態の名前も自動で合う。曲線の計算は、連続で変えたときにまとめて 1 回だけ走る。

## 5. 「この図の読み方」と、図ごとの小さな操作

### 読み方の文言

```js
reading: {
  simple: 'やさしい説明。高校の理科・数学で分かる言葉とたとえで。',
  precise: '正確な説明。式と定義で。',
  axes: [{ name: '横軸', text: '…' }, { name: '縦軸', text: '…' }]   // 省略可
}
```

パネルの見出しの「?」で、ページ内のダイアログに出る（やさしい説明 → 正確な説明の 2 段）。
文言を `js/content/` に移すときは、`reading` にその文言を渡す形にする（構造は変えない）。

### 図ごとの小さな操作

```js
controls: [
  { id: 'side', type: 'segment', value: 'lv',
    options: [{ value: 'lv', label: '左心系' }, { value: 'rv', label: '右心系' }] },
  { id: 'work', type: 'toggle', label: '仕事量', value: false }
]
```

`value` が初期値。状態は `env.opts[id]` で読む（`store.viewOpts[図のid]` と同じもの）。
押すと自動で描き直す。見出しに並ぶので、2〜3 個までにする。

## 6. 状態の読み方（HemoApp.store）

| 名前 | 中身 |
|---|---|
| `store.beat` | 直近の拍の集計（下） |
| `store.waves` | 波形のリングバッファ |
| `store.history` | 拍ごとの履歴 `{ i, map, sbp, dbp, co, cvp, lap, pmsf, hr, sv, do2, svo2 }`（最大 900 拍） |
| `store.marks` | 操作の印 `{ beat, text }` |
| `store.snapshots` | 記録 `{ name, label, beat, params, curve }`（最大 3 つ） |
| `store.scenario` | `{ base, adjusted }` |
| `store.running`, `store.speed` | 進行の状態 |
| `store.busy` | 重い計算の進み具合 `{ label, ratio }`（無ければ `null`） |
| `store.prefs` | `{ theme, layout, panels }`（見た目の好み。localStorage に残す） |
| `store.viewOpts` | 図ごとの小さな操作の状態 |
| `store.fault` | 計算が非数などで拍を捨てたときの理由 |

`store.beat` の主な名前（単位は mmHg・mL・L/分）：

```
hr sbp dbp map pp cvp lap papSys papDia papMean edp esp cpp
co flow sv svFwd ef edv esv rvEdv rvEsv rvSv rvEf rvEsp
svr pvr ea ees coupling pit pperi ppv svv pmsfSys rvr swLv pva
regAo regMv ecmo lvad cao2 do2 vo2 er svo2
lvV lvP rvV rvP     （1 拍ぶんの時系列。圧容量ループ用）
beatIndex           （何拍目か）
```

計算を第 2 版に差し替えるときに直すのは `js/app.js` の 2 章（engine）だけ。
`store.beat` の名前は変えない。図はこの名前にだけ依存してよい。

## 7. 波形と履歴

波形は 5 ミリ秒ごとに 12 秒ぶん（2400 点）。キーは
`t`（時刻、秒）、`pas`（大動脈圧）、`plv`、`pla`、`pap`（肺動脈圧）、`prv`、`pra`、`pit`（胸腔内圧）、`paw`（気道内圧。第 2 版の計算から入る。無いあいだは非数）。

```js
var pts = [];
HemoApp.eachWave(function (i) {            // 古い順に、いまある分だけ
  var t = env.waves.t[i] - env.now.t;      // いまを 0 とした時刻（秒、負の値）
  if (t < -6) return;
  pts.push([t, env.waves.pas[i]]);
});
p.line(pts, { color: env.theme.lv, lw: env.lw * 1.5 });
```

## 8. 記録（スナップショット）

`env.snapshots` は最大 3 つ。`snap.beat` は記録したときの `store.beat` の写し（`lvV` などの配列も含む）、
`snap.params` はつまみの値、`snap.curve` はそのときの曲線。色は `env.theme.snaps[k]`、線は破線にする。

```js
env.snapshots.forEach(function (s, k) {
  p.line(toPoints(s.beat.lvV, s.beat.lvP), { color: env.theme.snaps[k], dash: [6, 4] });
});
```

## 9. plot-kit の使い方

```js
var p = env.plot.plot(ctx, {
  w: env.w, h: env.h, theme: env.theme, fs: env.fs, lw: env.lw,
  x: { min: 0, max: 200, label: '左室の容量（mL）' },
  y: { min: 0, max: 150, label: '圧（mmHg）' },
  legend: [
    { text: 'いまの拍', color: env.theme.lv, lw: env.lw * 1.6 },
    { text: '記録 A', color: env.theme.snaps[0], dash: [6, 4] },
    { text: '平衡点', color: env.theme.eq, marker: 'dot' }
  ]
});
if (!p) return;              // 狭すぎて描けないときは null
p.clip();                    // 図の内側だけに描く
p.line(points, { color: env.theme.lv, lw: env.lw * 1.6, close: true });
p.area(points, { color: env.theme.lv, alpha: 0.12 });
p.dot(x, y, { color: env.theme.eq, r: env.lw * 2 });        // shape: 'square' | 'diamond'
p.rule('y', 0, { color: env.theme.axis, dash: [4, 4] });    // 横線（'x' なら縦線）
p.band('x', 0.1, 0.3, { color: env.theme.aux, alpha: 0.1 }); // 帯（時相など）
p.unclip();
p.note(x, y, '収縮末期', { box: true });                     // 重ならない位置に置く注記
p.done();                                                   // 必ず最後に呼ぶ
```

- 軸の目盛りの刻みは自動（`x.step` で固定もできる）。`x.fmt` / `y.fmt` で表示の仕方を変えられる。
- 座標の変換は `p.X(v)` / `p.Y(v)`、逆は `p.invX(px)` / `p.invY(py)`。枠は `p.x0, p.x1, p.y0, p.y1`。
- 凡例は図の上の帯に折り返して並ぶ（線と重ならない）。狭いときは凡例 → 軸の名前の順に自動で落ちる。
- `p.note` は、すでに置いた注記・図の枠からのはみ出しを避ける位置を選ぶ。`anchor` で向きを固定できる。
- ホバーの読み取りは `p.probe(x, [{ value, color }, ...])`。`env.hover` と `p.invX` を組み合わせて使う。

書き出し（画像で保存）のときは、同じ `draw` が `env.exporting === true`、白地のテーマ、大きい `fs`、太い `lw` で呼ばれる。
動く点など「いまこの瞬間」のものは `if (!env.exporting)` で止める。

## 10. つまみ・病態・介入の定義の形式

いまは `js/app.js` の中（9 章・10 章）にある。`js/content/` に移すときも、この形のまま渡す。

```js
// つまみ：グループ → 項目
{ name: '心臓', open: true, items: [
  { key: 'hr', lab: '心拍数', unit: '/分', min: 30, max: 200, step: 1, d: 0 },
  // k: 表示の換算（画面の値 = 内部の値 × k）。例：ras は mmHg·秒/mL → dyn·秒/cm⁵ なので k: 1333
  { key: 'ras', lab: '体血管抵抗（細動脈）', unit: 'dyn·秒/cm⁵', min: 400, max: 3200, step: 20, d: 0, k: 1333 },
  { key: 'vent', type: 'segment', lab: '換気',
    options: [{ value: 'none', label: '無呼吸' }, { value: 'ppv', label: '陽圧換気' }] },
  { key: 'reflex', type: 'check', lab: '反射を入れる', desc: '短い説明' }
] }
```

`key` は計算（`sim.p`）のキー。**計算に無いキーは画面に出さない**（第 2 版で増えるキーもあらかじめ書いておける）。
`d` は小数の桁数、`desc` はつまみの下に出る短い説明。基準値（`Sim.DEFAULTS`）の目印と「基準へ」は自動で付く。

```js
// 病態：基準に戻してから当てる値
{ name: '出血 1 L', set: { tbv: 4000 } }
// 介入：いまの状態に重ねる（mul は掛け算、add は足し算）
{ name: 'ノルアドレナリン', mul: { ras: 1.5, eesLv: 1.2 }, add: { vu: -400 } }
```

## 11. 「数値から始める」との約束

操作の欄のタブ「数値から始める」は、入力の枠（体格・バイタル・心エコー・侵襲的な測定・換気）と、
結果の出し方だけを持っている。推定の計算は `js/patient.js`（別の担当）に任せる。

- `window.Patient.derive(inputs)` があれば、それを呼んで「入力から直接求めた量」を出す。
  各項目は `{ key, name, value, unit, method, formula, inputsUsed, assumptions, reliability, sourceIds }`。
  画面は、1 行を開くと **求め方の注釈**（式・使った入力・仮定・確かさ・出典）が出る形で表示する。
- `window.Patient.fit(inputs, opts)` があれば、`{ params, targets, reproduced, residuals, notes, warnings }` を受け取り、
  「入力｜モデル｜差」の対照表と警告を出し、「この状態で始める」で `HemoApp.applyParams(params, 名前)` を呼ぶ。
  `targets` の各要素は `{ name, unit, target, reproduced }`。
- `Patient` がまだ無いあいだは、式で直接求められる分（平均動脈圧、1 回拍出量、心拍出量、右房圧、収縮末期圧）だけを、
  同じ注釈の形で出す。**出典の欄は「未記入」と出る。内容の担当が出典を入れるまで、確かめた事実として扱わない。**
- 入力した数値は保存しない。氏名などの欄は作らない。

## 12. 守ること

- 絵文字は使わない。アイコンは単純な線画の SVG。
- 図の中の文字は日本語。略語は使わないか、初出でフルスペルと日本語を添える
  （例：呼気終末陽圧（positive end-expiratory pressure：PEEP））。
- 個人が特定できる情報や、AI のモデル名を、コード・文言・コメントに書かない。
- 1 コマの描画は 4 枚合計で 8 ミリ秒以内を目標にする。重い計算は `HemoApp.settle` のように小分けにする。
- 新しい図を足したら、`test/ui-smoke.js` が通ることを確かめる（`node test/ui-smoke.js`）。
