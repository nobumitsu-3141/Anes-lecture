# 画面の約束（第 2 版の土台）

この文書だけ読めば、図の担当と内容の担当が作業できるようにしてある。
版：2026-12-17（画面の骨組みの担当が書く。計算の約束は `docs/ARCHITECTURE.md`）。

## 0. 全体の形

```
index.html         骨組み（上の帯・数値の帯・図の舞台・操作の欄・下の引き出し）
css/app.css        トークンと配置。色は必ず :root のトークン経由
js/sim.js          計算の本体（HemoSim）。js/equilibrium.js（HemoEq）・js/oxygen.js（HemoO2）・js/worker.js
js/plot-kit.js     2 次元の図の共通部品
js/app.js          画面の中心：状態（store）、図の登録、HemoApp（外への約束）、描画の繰り返し、起動
js/app-engine.js   計算に触る薄い層（engine）。sim の形を知っているのはここだけ。外の計算（HemoSim・HemoEq・HemoO2）を探すのもここだけ
js/app-data.js     定義のデータ（つまみ・病態・介入・血液量・数値の帯・すべての数値の表・入力の枠・使い方）
js/app-shell.js    画面の殻（ダイアログ、報せ、その他のメニュー、画像で保存、配色と好み、数値の帯、上の帯、引き出し、ページ全体のキー）
js/app-panels.js   図の舞台（パネル、env、ポインター・キー操作の受け渡し、毎コマの描画）
js/app-controls.js 操作の欄の中身（つまみ、病態と介入、症例、数値から始める、酸素）
js/views/*.js      図のモジュール（1 ファイル 1 図。HemoApp.registerView で登録）
js/content/*.js    文言と内容（病態・介入・症例・用語・読み方・出典）
```

読み込みの順は `index.html` の末尾のとおり。図と内容の担当は、`index.html` を触らずに自分のファイルを書くだけでよい（行はもう入っている）。

```
js/sim.js → js/equilibrium.js → js/oxygen.js → js/patient.js
→ js/content/references.js → glossary.js → help.js → knobs.js → presets.js → interventions.js → scenarios.js
→ js/plot-kit.js → js/proj3d.js
→ js/app.js → app-engine.js → app-data.js → app-shell.js → app-panels.js → app-controls.js
→ js/views/lv-loop.js → waves.js → eq3d.js → guyton2d.js → wiggers.js → schematic.js → oxygen.js → trends.js
→ js/views/placeholder.js（最後。先に本物が登録されていれば、同じ id の「準備中」は無視される）
```
`app-*.js` どうしは `HemoApp._ui`（内部用）でつながる。図と内容のモジュールは `_ui` を使わず、4 章の `HemoApp` の操作だけを使う。
計算を第 2 版に差し替える担当が直すのは、原則として `app-engine.js` だけ（`store.beat` の名前は変えない）。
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
`js/views/placeholder.js` には、まだ無い図（`eq3d`、`guyton2d`、`wiggers`、`schematic`、`trends`、`oxygen`）が `placeholder: true` 付きの「準備中」として登録してある。
本物を同じ `id` で登録すると、**読み込みの順に関係なく本物に置き換わる**（`placeholder.js` より前でも後でもよい。`placeholder.js` を書き換える必要はない）。
画面の組み立てのあとに登録しても、パネルの選択肢と表示が自動で更新される。

ほかに書けるもの：

| 名前 | 中身 |
|---|---|
| `describe(env)` | いま表示している内容の短い説明（文字列）。canvas の `aria-label` に「図の名前。説明」として入る。**拍ごとに 1 回**だけ呼ばれる（読み上げがあふれないように） |
| `hidden` | 真ならパネルの選択肢に出さない（試験用の図など） |
| `placeholder` | 真なら「準備中」。同じ `id` の本物が来たら置き換わる |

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
| `fs` | 基準の文字の大きさ（px）。パネルの幅（`w / 32` を 10.5〜14.5 に収める）、講義用の表示（×1.3）、書き出し（19）で変わる |
| `lw` | 基準の線の太さ（px）。講義用の表示で ×1.25、書き出しで 2.4 |
| `lecture` | 講義用の表示（「その他」のメニュー。好みとして残る）なら `true` |
| `theme` | テーマの色（3 章）。`colors` も同じものを指す |
| `exporting` | 画像に書き出すための描き直しなら `true`（白地・大きい文字・動く点は止める） |
| `beat` | 直近の拍の集計（6 章） |
| `waves` | 波形のリングバッファ（7 章） |
| `history` | 拍ごとの履歴の配列（7 章） |
| `snapshots` | 記録（最大 3 つ。8 章） |
| `now` | 瞬間の値（下の 2.1） |
| `params` | つまみの値（`sim.p`。読むだけ） |
| `effective` | 薬と反射を上乗せした「いま効いている値」（`sim.e`。読むだけ） |
| `opts` | この図の小さな操作の状態（2 章） |
| `pointer` | **図ごと・パネルごと**の持ち越しの入れ物（自由に書いてよい）。視点の向き、軸の上限など。図を選び直しても別の図とは混ざらない。書き出しのときも同じ入れ物 |
| `hover` | ポインター（マウス・ペン）の位置 `{x, y}`（CSS 画素。無ければ `null`）。`pointer.hover` が真の図だけ |
| `focused` | この図の canvas にキーボードのフォーカスがあれば `true` |
| `curve` | `store.curve`（4 章の曲線の点。まだ無ければ `null`） |
| `wanted` | このパネルに出すよう頼まれた図の `id`（まだ登録されていない図なら、いま出している図と違う） |
| `plot` | `PlotKit` そのもの |
| `store` | 状態の全部（6 章）。周期平均 `store.cycle`、換気 `store.vent`、酸素 `store.o2`、循環平衡 `store.eq` はここから読む |
| `app` | `HemoApp`（4 章） |

### 2.1 瞬間の値（env.now。毎ステップ更新される値の写し）

`{ t, V, P, I, pit, pperi, Q, VL, paw, palv, ev, ea, tc, T, tResp, rapEff, vsept }`。

| 名前 | 単位 | 中身 |
|---|---|---|
| `t` | 秒 | 経過時間 |
| `V[0..7]` / `P[0..7]` | mL / mmHg | 各部屋の容量と圧。並びは `I` ＝ `{LV, LA, RV, RA, AS, VS, AP, VP}` |
| `pit` / `pperi` | mmHg | 胸腔内圧 / 心嚢内圧 |
| `Q` | mL/秒 | `{ av, mv, tv, pv, sys, vr, pul, pvla, ecmo, lvad, gas }`。弁（大動脈・僧帽・三尖・肺動脈）、体循環、静脈還流、肺循環、肺静脈 → 左房、補助循環、送気。正が順方向 |
| `VL` | mL | 肺の気量（弛緩時の機能的残気量からの増分） |
| `paw` / `palv` | cmH₂O | 気道内圧 / 肺胞の圧 |
| `ev` / `ea` | 0〜1 | 心室 / 心房の活性化（収縮の強さの時間経過） |
| `tc` / `T` / `tResp` | 秒 | 拍の中の時間 / いまの拍の長さ / 呼吸周期の中の時間 |
| `rapEff` | mmHg·秒/mL | いまの肺気量での実効の肺血管抵抗 |
| `vsept` | mL | 心室中隔の変位（正なら右室側へ）。計算が対応するまでは `undefined` |

値が `undefined` のことがあるので、図は「無ければ描かない」で作る。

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
| `lv2` | 同じ部位の 2 本目（大動脈と左室を並べるときの左室）。朱の濃い版（暗い配色では明るい版） | `--s-lv-2` |
| `la` | 左房（橙） | `--s-la` |
| `rv` | 右室・肺動脈（青） | `--s-rv` |
| `rv2` | 同じ部位の 2 本目（肺動脈と右室を並べるときの右室）。青の濃い版 | `--s-rv-2` |
| `ra` | 右房（空色） | `--s-ra` |
| `vr` | 静脈還流の平面・曲線（青緑） | `--s-vr` |
| `co` | 統合心拍出量曲線（朱） | `--s-co` |
| `eq` | 平衡点（濃い黒／暗い配色では白） | `--s-eq` |
| `aux` | 補助線（圧容量関係など） | `--s-aux` |
| `air` | 気道内圧・胸腔内圧 | `--s-air` |
| `snaps[0..2]` | 記録 A・B・C（赤紫・緑・濃い灰） | `--s-a` / `--s-b` / `--s-c` |
| `accent` / `good` / `caution` / `danger` | 操作中・良い・注意・危険 | 同名のトークン |

決まり：

- **役割の色は、その役割にだけ使う。** 補助の線（圧容量関係、実効動脈エラスタンス、目安の線）に部位の色を借りない。`aux`・`ink2`・`ink3` を使う。
- **同じ部位の 2 本目**（大動脈と左室、肺動脈と右室）は、`lv2`・`rv2` と細い線で区別する。別の部位の色を借りない。
- **色だけに頼らない。** 記録は線種でも区別する：A は破線、B は一点鎖線、C は点線（`PlotKit.SNAP_DASH[k]` をそのまま使う）。補助の線は細い実線にして、記録と見分けられるようにする。記録の線の端には A・B・C の文字を添えるとよい。
- 書き出し（`env.exporting`）では白地用の濃い色（`PlotKit.paperTheme()`）が入る。

## 4. 操作の依頼（HemoApp）

図や内容のモジュールから状態を変えたいときは、必ずこれを通す。

```js
HemoApp.set('hr', 90);                       // つまみ 1 つを変える（計算の内部の単位）
HemoApp.setMod('ノルアドレナリン', { mul: { ras: 1.5 }, add: { vu: -400 } });  // 介入を重ねる（外すときは null）
HemoApp.applyPreset({ eesLv: 0.8, ras: 930 }, '左心不全');   // 基準に戻してから病態を当てる（画面の単位。ras は dyn·秒/cm⁵）
HemoApp.applyParams(params, '入力した数値に合わせた状態');  // 「数値から始める」の結果を当てる（計算の内部の単位）
HemoApp.play(true);                          // 再生・一時停止
HemoApp.stepBeat();                          // 1 拍進める
HemoApp.settle(function () { ... });         // 落ち着くまで進める（小分けに実行。終わったら呼び戻す）
HemoApp.snapshot();                          // いまの状態を記録する
HemoApp.redraw();                            // いますぐ描き直す
HemoApp.toast('伝えたいこと');                 // 画面の下に短く出す
HemoApp.dialog({ title: '題', build: function (body) { ... } });   // ページ内のダイアログ
HemoApp.curve();                             // 心機能（統合心拍出量）曲線の点の配列（下）。まだ無ければ null
HemoApp.requestCurve();                      // 曲線の計算し直しを頼む（ふつうは自動）
HemoApp.scenarioName();                      // いまの状態の名前
HemoApp.eachWave(function (i, j) { ... });   // 波形を古い順にたどる（7 章）
```

`HemoApp.set` などを呼ぶと、つまみの表示も状態の名前も自動で合う。

`applyPreset` の値は**画面の単位**（つまみに出る単位。`app-data.js` の `k` で engine が内部の単位に直す）。
計算に無いキーは捨てられる（例：心房細動は `{ rhythm: 'af', atrial: 0 }` と両方書いておけば、第 1 版・第 2 版のどちらでも効く）。

### 曲線（HemoApp.curve()・store.curve）

点の形は `{ rap, co, flow }`（右房圧 mmHg、心拍出量 L/分、全身への流量 L/分）。右房圧の小さい順。
第 2 版の計算では、`docs/ARCHITECTURE.md` の掃引の点のほかの項目（`raPos`、`lap`、`map` など）も同じ名前で付いてくる。
曲線は画面を止めないよう、Worker（使えれば）か、1 点ずつ手の空いたときに計算され、**あとから届く**。

- つまみを動かすと、手が止まってから 0.45 秒後に計算し直す。そのあいだ `store.curveInfo.pending` が `true`、`store.curve` は前の曲線のまま。図は前の曲線を薄く描けばよい。
- 届くたびに `store.curveInfo.stamp` が 1 増え、`store.emit('curve')` が出て描き直される。
- 失敗したら `store.curveInfo.error` に理由が入る（`store.curve` は前のまま。黙って消えない）。

### ポインター・キーの操作（registerView の pointer）

```js
pointer: {
  down:  function (pos, env) {},             // pos = { x, y }（図の中の CSS 画素）
  drag:  function (dx, dy, env) {},          // 1 本指（マウス）で動かした量。2 本指のあいだは呼ばれない
  up:    function (env) {},
  hover: true,                               // 真なら env.hover に位置が入る（タッチでは入らない）
  wheel: function (deltaY, env) {},          // ホイール
  pinch: function (factor, center, env) {},  // 2 本指の拡大縮小。factor は直前からの倍率
  dbl:   function (pos, env) {},             // ダブルクリック・ダブルタップ（300 ミリ秒・10px 以内の 2 回。ドラッグの直後は除く）
  key:   function (key, env) { return true; } // 図にフォーカスがあるときのキー。真を返すと既定の動作を止める
}
```

- `drag` か `pinch` を持つ図の canvas にだけ `touch-action: none` が付く（ほかの図の上では、指でページをスクロールできる）。
- `key` を持つ図の canvas は `tabindex="0"` でフォーカスでき、フォーカスの輪が内側に見える。図にフォーカスがあるとき、キーはまず図に渡る（スペースの「再生と一時停止」より先）。
- `wheel`：ページが縦にスクロールしない広い画面（幅 1024px 以上）ではいつも図へ。狭い画面では、図にフォーカスがあるか Ctrl・Alt を押しているときだけ図へ（ふだんはページのスクロール）。
- 持ち越したい状態（視点の向きなど）は `env.pointer` に置く（2 章）。

### ページ全体のキー

スペース（再生と一時停止）とピリオド（1 拍進める）は、**操作できる要素にフォーカスが無いときだけ**効く。
ボタン・タブ・折りたたみの見出し・入力欄・フォーカスできる図にフォーカスがあるときは、その部品の動作が優先される。Esc はダイアログ・メニュー・大きく表示を閉じる。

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

`value` が初期値。`segment` には `label`（読み上げ用のまとまりの名前）も付けるとよい。状態は `env.opts[id]` で読む（`store.viewOpts[図のid]` と同じもの）。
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
| `store.busy` | 重い計算の進み具合 `{ label, ratio }`（無ければ `null`）。「落ち着くまで進める」のボタンの中に出る |
| `store.curve`, `store.curveInfo` | 曲線の点（4 章）と `{ pending, stamp, ms, error }` |
| `store.prefs` | `{ theme, layout, panels, lecture }`（見た目の好み。localStorage に残す）。枚数を選んだことがなく、画面の高さが 760px 以下なら 2 枚で始まる |
| `store.viewOpts` | 図ごとの小さな操作の状態 |
| `store.fault` | 計算が非数などで拍を捨てたときの理由 |

`store.on(function (what, store) {})` で変化の知らせを受け取れる。`what` は `'busy'`、`'curve'`、`'params'`、`'snapshots'`。

`store.beat` の主な名前（単位は mmHg・mL・L/分）：

```
hr sbp dbp map pp cvp lap papSys papDia papMean edp esp cpp
co flow sv svFwd ef edv esv rvEdv rvEsv rvSv rvEf rvEsp
svr pvr ea ees coupling pit pperi ppv svv pmsfSys rvr swLv pva
regAo regMv ecmo lvad cao2 do2 vo2 er svo2
lvV lvP rvV rvP     （1 拍ぶんの時系列。圧容量ループ用）
lvRel rvRel         （圧容量関係 { ees, v0, a, b }。収縮末期 P = ees (V − v0)、拡張期 P = a (exp(b (V − v0)) − 1)。
                      どちらも胸腔内圧＋心膜の圧（pit + pperi）を足して描く）
vent                （換気の種類 'none' | 'spont' | 'ppv'）
beatIndex           （何拍目か）
```

計算を第 2 版に差し替えるときに直すのは `js/app-engine.js`（engine）だけ。
`store.beat` の名前は変えない。図はこの名前にだけ依存してよい（`env.effective`・`env.params` は互換のために残しているが、新しい図は読まない）。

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
`snap.params` はつまみの値、`snap.curve` はそのときの曲線（計算し直しの最中に記録したときは、届いた時点で入る。それまで `null`）。
色は `env.theme.snaps[k]`、線種は `env.plot.SNAP_DASH[k]`（A 破線・B 一点鎖線・C 点線）。

```js
env.snapshots.forEach(function (s, k) {
  p.line(toPoints(s.beat.lvV, s.beat.lvP), { color: env.theme.snaps[k], dash: env.plot.SNAP_DASH[k], lw: env.lw * 1.1 });
});
```

記録の札は上の帯に 3 つの枠として最初から並ぶ（記録しても帯の幅は変わらない）。数値の帯には記録 A との差が「A ＋14」の形で出る。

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
- 凡例は図の外に置く。ふつうは上の帯に折り返して並ぶ。背が低く横に広い図（凡例が高さの 3 割を超えるとき）では、**右の列に縦に並ぶ**（`legendPos: 'top' | 'side'` で固定もできる）。
  それでも狭いときは凡例 → 軸の名前の順に落ちる。落ちたときは `p.legendDropped` が真になるので、線のそばに `p.note` で名前を直接書くこと（色の意味を消さない）。
- 軸の上限は `env.plot.autoMax(env.pointer, 'キー', 必要な値, 刻み, 最小値)` で決めるとよい。広げるのはすぐ、縮めるのは 1.5 秒続いてから（毎コマ跳ねず、病態を戻したあとは縮む）。モジュール全体で 1 つの上限を持たない（同じ図を 2 枚出すと互いに影響する）。
- 目盛りの数字は B612 Mono（小数点を含む軸は本文の書体に自動で切り替わる）。`p.note` の `mono: true` は数字だけの注記に使い、日本語を含む注記には使わない。
- `p.note` は、すでに置いた注記・図の枠からのはみ出しを避ける位置を選ぶ。`anchor` で向きを固定できる。
- ホバーの読み取りは `p.probe(x, [{ value, color }, ...])`。`env.hover` と `p.invX` を組み合わせて使う。

書き出し（画像で保存）のときは、同じ `draw` が `env.exporting === true`、白地のテーマ、大きさ 1280 × 900（CSS 画素、2 倍の画素で書き出す）、`fs` 19、`lw` 2.4 で呼ばれる。
動く点など「いまこの瞬間」のものは `if (!env.exporting)` で止める。

## 10. つまみ・病態・介入の定義の形式

いまは `js/app-data.js` にある（`HemoApp._ui.data` の `KNOBS`・`PATHO`・`DRUGS`・`VOLUMES`）。`js/content/` に移すときも、この形のまま渡す。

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
// 病態：基準に戻してから当てる値（画面の単位。ras・rap は dyn·秒/cm⁵、弁は 0〜100）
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
- 入力の枠は `app-data.js` の `MEASURE`。選択肢の項目（性別 `sex`：`'M'`・`'F'`、呼吸 `vent`：`'spont'`・`'ppv'`）は切り替えのボタンで、値は `js/patient.js` の入力の欄と同じ文字列。
- 入力した数値は保存しない。氏名などの欄は作らない。

## 12. 守ること

- 絵文字は使わない。アイコンは単純な線画の SVG。
- 図の中の文字は日本語。略語は使わないか、初出でフルスペルと日本語を添える
  （例：呼気終末陽圧（positive end-expiratory pressure：PEEP））。
- 個人が特定できる情報や、AI のモデル名を、コード・文言・コメントに書かない。
- 1 コマの描画は 4 枚合計で 8 ミリ秒以内を目標にする。重い計算は `HemoApp.settle` のように小分けにする。
- 新しい図を足したら、`test/ui-smoke.js` が通ることを確かめる（`node test/ui-smoke.js`）。
- 指で触る画面（`pointer: coarse`）では、部品の当たりの大きさが 40〜44px に広がる。図の小さな操作も見出しに並ぶので、2〜3 個までにする（入りきらないときは「大きく表示・画像で保存・読み方」が 1 つのボタンにまとまる）。
