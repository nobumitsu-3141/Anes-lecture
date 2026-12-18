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
js/app-data.js     内容（js/content/*.js）の読み出しと控え、数値の帯・すべての数値の表・入力の枠
js/app-shell.js    画面の殻（ダイアログ、報せ、その他のメニュー、画像で保存、配色と好み、数値の帯、上の帯、引き出し、ページ全体のキー）
js/app-panels.js   図の舞台（パネル、env、ポインター・キー操作の受け渡し、毎コマの描画）
js/app-controls.js 操作の欄の中身（つまみ、病態と介入、症例、酸素）
js/app-patient.js  操作の欄の「数値から始める」（11 章）
js/views/*.js      図のモジュール（1 ファイル 1 図。HemoApp.registerView で登録）
js/content/*.js    文言と内容（病態・介入・症例・用語・読み方・出典）
```

読み込みの順は `index.html` の末尾のとおり。図と内容の担当は、`index.html` を触らずに自分のファイルを書くだけでよい（行はもう入っている）。

```
js/sim.js → js/equilibrium.js → js/oxygen.js → js/patient.js
→ js/content/references.js → glossary.js → help.js → knobs.js → presets.js → interventions.js → scenarios.js
→ js/plot-kit.js → js/proj3d.js
→ js/app.js → app-engine.js → app-data.js → app-shell.js → app-panels.js → app-controls.js → app-patient.js
→ js/views/lv-loop.js → waves.js → eq3d.js → guyton2d.js → wiggers.js → schematic.js → oxygen.js → trends.js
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
  name: '圧容積ループ',      // パネルの見出しに出る名前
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
`placeholder: true` 付きで登録した図（「準備中」）は、本物を同じ `id` で登録すると**読み込みの順に関係なく本物に置き換わる**
（8 つの図がすべて本物になったので、`js/views/placeholder.js` は第 2 部の仕上げで削除した。仕組みは残してある）。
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
| `fs` | 基準の文字の大きさ（px）。パネルの幅（`w / 32` を 11〜14.5 に収める。図の中の文字は 11px 以上）、講義用の表示（×1.3）、書き出し（19）で変わる |
| `lw` | 基準の線の太さ（px）。講義用の表示で ×1.25、書き出しで 2.4 |
| `lecture` | 講義用の表示（「その他」のメニュー。好みとして残る）なら `true` |
| `theme` | テーマの色（3 章）。`colors` も同じものを指す |
| `exporting` | 画像に書き出すための描き直しなら `true`（白地・大きい文字・動く点は止める） |
| `beat` | 直近の拍の集計（6 章） |
| `avg` | 呼吸 1 周期ぶんの平均を拍ごとに更新したもの（`store.avg`。6.5）。図は `(env.avg || store.cycle)` と読む |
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
| `aux` | 補助線（圧容積関係など） | `--s-aux` |
| `air` | 気道内圧・胸腔内圧 | `--s-air` |
| `snaps[0..2]` | 記録 A・B・C（赤紫・緑・濃い灰） | `--s-a` / `--s-b` / `--s-c` |
| `accent` / `good` / `caution` / `danger` | 操作中・良い・注意・危険 | 同名のトークン |

決まり：

- **役割の色は、その役割にだけ使う。** 補助の線（圧容積関係、実効動脈エラスタンス、目安の線）に部位の色を借りない。`aux`・`ink2`・`ink3` を使う。
- **同じ部位の 2 本目**（大動脈と左室、肺動脈と右室）は、`lv2`・`rv2` と細い線で区別する。別の部位の色を借りない。
- **色だけに頼らない。** 記録は線種でも区別する：A は破線、B は一点鎖線、C は点線（`PlotKit.SNAP_DASH[k]` をそのまま使う）。補助の線は細い実線にして、記録と見分けられるようにする。記録の線の端には A・B・C の文字を添えるとよい。
- 書き出し（`env.exporting`）では白地用の濃い色（`PlotKit.paperTheme()`）が入る。

## 4. 操作の依頼（HemoApp）

図や内容のモジュールから状態を変えたいときは、必ずこれを通す。

```js
HemoApp.set('hr', 90);                       // つまみ 1 つを変える（計算の内部の単位）
HemoApp.setMod('ノルアドレナリン', { mul: { ras: 1.5 }, add: { vu: -400 } });  // 介入を重ねる（外すときは null）
HemoApp.applyPreset({ eesLv: 0.8, ras: 930 }, '左心不全');   // 基準に戻してから値を当てる（画面の単位。ras は dyn·秒/cm⁵）
                                             // 内容の病態を当てるのは engine.applyPresetRef（10 章）
HemoApp.applyParams(params, '入力した数値に合わせた状態');  // 「数値から始める」の結果を当てる（計算の内部の単位）
HemoApp.play(true);                          // 再生・一時停止
HemoApp.stepBeat();                          // 1 拍進める
HemoApp.settle(function (info) { ... });     // 落ち着くまで進める（小分けに実行。終わったら info を渡して呼び戻す。下の「落ち着かせ方」）
HemoApp.snapshot();                          // いまの状態を記録する
HemoApp.redraw();                            // いますぐ描き直す（落ち着くまで進めている最中は、次に描くコマで）
HemoApp.toast('伝えたいこと');                 // 短く知らせる（2 列の画面では操作の列の下端、1 列の画面では画面の下端。図の上には出さない）
HemoApp.dialog({ title: '題', build: function (body) { ... } });   // ページ内のダイアログ
HemoApp.curve();                             // 心機能（統合心拍出量）曲線の点の配列（下）。まだ無ければ null
HemoApp.requestCurve();                      // 曲線の計算し直しを頼む（ふつうは自動）
HemoApp.scenarioName();                      // いまの状態の名前
HemoApp.eachWave(function (i, j) { ... });   // 波形を古い順にたどる（7 章）
```

`HemoApp.set` などを呼ぶと、つまみの表示も状態の名前も自動で合う。

### 落ち着かせ方（入口は 1 つ）

「落ち着くまで進める」は `ui.shell.settle(done, cancelled)`（＝`HemoApp.settle`）だけが入口。病態・段階・症例の始まり・
症例の段・前へ／この段をやり直す・「数値から始める」の適用・上の帯のボタン・メニュー・S キーは、どれもここを通る。

- 判定も拍数の上限も計算の既定に任せる（`sim.settleJob({ dt })`。Node の `sim.settle()` と同じ式。`docs/ARCHITECTURE.md` 9.2）。
  既定の上限は、反射か心房細動があれば「200 拍と、いまの心拍数で 120 秒ぶんの拍数の大きいほう」、それ以外は 80 拍。
  心拍数が上がると進行中に増えることがあるので、進み具合は `job.ratio`（後戻りしない）で出す
  （例：アナフィラキシーの重い段は上限が 276 拍まで伸び、218 拍で落ち着いた。待ち時間 4.0 秒）。
- 1 コマに 8 ミリ秒ずつ進め（拍の集計を足して 12 ミリ秒前後）、進み具合（`job.ratio`）を「落ち着くまで進める」のボタンと、
  症例の「最初の段へ」「変化を見る」「次へ」のボタンの中に出す。待っているあいだ図は 3 コマに 1 回描き直す。
- 途中で別の操作（つまみ・病態・介入・基準に戻す・一時停止の解除・1 拍進める）をしたら、その仕事はやめる（`engine.cancelSettle`）。
  やめたときは `done` を呼ばず `cancelled` を呼ぶ。進めている最中は、描画の繰り返しは計算を進めない。
- 終わったら `done(info)`。`info` は `sim.settleInfo`（`converged`・`beats`・`drift`・`tol`・`reason`）に
  `ms`（押してから終わるまでの実時間）を足したもの。知らせは `ui.shell.settleText(前置き, info)` で出し分ける：
  落ち着いた →「…にしました。落ち着いたところで止めています。」、上限の拍数まで進めても判定を満たさない →
  「…にしました。○ 拍進めましたが、まだ少し動いています。」。
- 病態・症例の始まり・前へ／やり直す・「数値から始める」・基準に戻すは、**開いた直後の落ち着いた基準の状態**
  （起動時に控えた `sim.snapshot()`）から計算を作り直してから当てる（`applyState(st, name, { fresh: true })`）。
  前の病態の血液の分布や反射の成分が残らないので、落ち着かせたあとの数値は、開いた直後から当てたときと同じになる。
  時刻と拍・周期の番号は前の計算から引き継ぐ（計算の公式の入口 `sim.rebaseClock({ t, beatCount, cycleCount })`。
  経過の図と波形の時間軸は続く）。
  介入と症例の段（出血 → 輸液 など）は、いまの状態から続ける。
- 「基準に戻す」は作り直したあとその場で落ち着かせる（数拍。数値はすぐ 109/67・70・5.3 になる）。
- 開いた直後も同じ道筋を通る（控えを取ったあと、基準の状態を `{ fresh: true }` で当て直して落ち着かせる）。
  開いた直後と「基準に戻す」の直後で、数値の帯の文字は全部同じになる（四捨五入の境目をまたがない）。
- 介入の上乗せ（`st.mods`）は項目を決め打ちにせず中身をそのまま深く写す（`copyMod`）。`mul`・`add` のほか
  `cap`（その介入で上げてよい上限。例：アトロピンの心拍数 110/分）も、持ち越しと記録の読み戻しで落とさない。

`applyPreset` の値は**画面の単位**（つまみに出る単位。`app-data.js` の `k` で engine が内部の単位に直す）。
計算に無いキーは捨てられる（例：心房細動は `{ rhythm: 'af', atrial: 0 }` と両方書いておけば、第 1 版・第 2 版のどちらでも効く）。

### 統合心拍出量曲線（store.eq.curve・HemoApp.curve()）

**新しい図は `store.eq.curve` を読む**（下の 6.3）。点は `dv`（負荷血液量の差）の小さい順で、
形は `docs/ARCHITECTURE.md` 2.3 のとおり `{ dv, rap, raPos, lap, co, map, sv, hr, flow, vVasc, vHeart, pit }`。

`HemoApp.curve()`（＝`store.curve`・`env.curve`）は、第 1 版からの互換のために残してある同じ点の配列で、
**右房圧の小さい順**に並べ替えたもの。項目は同じ。

曲線は画面を止めないよう、**1 点ずつ**計算される。Worker（`js/worker.js`）が使えればそちらで、
使えない環境（`file://` で開いたとき、Worker の生成が失敗・無応答のとき）では画面側で
`HemoEq.sweep(snapshot, { deltas: [1 つ] })` を手の空いたときに順に呼ぶ。
どちらの経路も同じ `snapshot` に同じ呼び方をするので、**結果は点の数も値も同じ**（確認済み）。

- つまみを動かすと、手が止まってから 0.45 秒後に計算し直す（続けて動かしたときは最後の 1 回だけ。古い応答は `id` で捨てる）。
- そのあいだ `store.eq.curve.pending` が `true`、`points` は前の曲線のまま。図は前の曲線を薄く描けばよい。
- 届くたびに `store.eq.curve.stamp`（＝`store.curveInfo.stamp`）が 1 増え、`store.emit('curve')` が出て描き直される。
- 失敗したら `store.curveInfo.error` に理由が入る（前の曲線は残る。黙って消えない）。
- 計算中は `store.busy` が `{ label, ratio, kind: 'curve' }` になり、上の帯に小さな表示が出る。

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

近道は、**文字を打てる欄にフォーカスが無いときだけ**効く（`app-shell.js` の `canShortcut`・`SHORTCUTS`。「使い方」のダイアログに同じ表が出る）。

| キー | 動作 |
|---|---|
| Space | 再生と一時停止 |
| `.` | 1 拍進める |
| S | 落ち着くまで進める |
| R | 記録 |
| 1・2・4 | 図の枚数 |
| ? | 使い方 |

横取りしないのは次のときだけ（`app-shell.js` の `canShortcut`）。
- 文字を打てる欄（`input` の text・number・search など、`textarea`、`select`、`contenteditable`）にフォーカスがある。
- 図の `canvas` にフォーカスがある（図が自分のキー操作を持つため）。
- Ctrl・Alt・Meta と一緒に押された。
- ダイアログが開いている（そのあいだはダイアログのキーだけ）。

**ボタンにフォーカスがあっても近道は働く**（マウスで押した直後にフォーカスが残っても効く）。
ただし Space と Enter だけは、押せる部品（ボタン・リンク・折りたたみの見出し・連続した切り替え）のものを優先する。
Esc はダイアログ・メニュー・大きく表示を閉じる。
ダイアログ（`openDialog`）はフォーカスを中に閉じ込め、Esc で閉じ、開く前にフォーカスがあった所に戻す。知らせ（toast）は `role="status" aria-live="polite"`。
`prefers-reduced-motion` では CSS の動きを止め、図は粒子・回転のアニメーションを止める（各図が判定する）。

## 5. 「この図の読み方」と、図ごとの小さな操作

### 読み方の文言

```js
reading: {
  simple: 'やさしい説明。高校の理科・数学で分かる言葉とたとえで。',
  precise: '正確な説明。式と定義で。',
  axes: [{ name: '横軸', text: '…' }, { name: '縦軸', text: '…' }]   // 省略可
}
```

パネルの見出しの「?」で、ページ内のダイアログに出る。

**文言の出どころ**：画面はまず `HemoContent.readings[図のid]`（`js/content/help.js`）を見て、そこに無い図だけ、
図のモジュールの `reading` を使う。内容の側の形は、上の 3 つに加えて
`points`（見どころの配列）、`limits`（この図の限界の配列）、`sources`（出典の id の配列）も出せる。
出典は「出典」の行にリンクで出て、「この図の出典を一覧で見る」から出典の一覧が開く。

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

**同じ値をもう一度押したとき**：`env.opts[id]` は変わらないが、`env.opts[id + 'Tap']` が 1 増える（押した回数。初めは `undefined`）。
すでに選ばれている見出しをもう一度押したことを知りたい図は、この数を前の描画のときの値と比べる
（3 次元の循環平衡の「その向きへ戻す」に使っている）。`toggle` でも同じように増える。

```js
draw: function (ctx, env) {
  var tap = env.opts.viewTap || 0;
  if (env.pointer.lastTap !== tap) { env.pointer.lastTap = tap; resetView(); }
}
```

## 6. 状態の読み方（HemoApp.store）

| 名前 | 中身 |
|---|---|
| `store.beat` | 直近の拍の集計（下の 6.1） |
| `store.cycle` | 周期平均（下の 6.2）。換気中は呼吸 1 周期の平均。**平衡点の表示にはこれを使う** |
| `store.vent` | 換気の表示用 `{ peak, plateau, peepSet, peepTotal, peepI, driving, vt, rr, crs, pl }`（圧は cmH₂O） |
| `store.o2` | 酸素の需給（下の 6.4） |
| `store.eq` | 循環平衡（下の 6.3） |
| `store.waves` | 波形のリングバッファ |
| `store.history` | 拍ごとの履歴 `{ i, t, map, sbp, dbp, co, cvp, lap, pmsf, hr, sv, do2, svo2, ppv, pit }`（最大 900 拍）。`t` は**その拍が終わった時刻**（秒。`sim.lastBeat.t`） |
| `store.marks` | 操作の印 `{ beat, text }`（最大 200）。つまみ・酸素の入力から手を離したとき（「心拍数 → 120 /分」）、病態・介入・症例の段を当てたときに 1 つ増える |
| `store.steady` | `{ settling, flow, reflex, ok, fresh }`。計算の `cycle.steady`（settle と同じ判定）が 2 周期続けて満たされないあいだ `settling` が真。数値の帯の下に「変化の途中」と出る（説明は、反射の成分が動いているときは「反射による調節がまだ動いています（静脈の調節は 1 分ほどかかります）」、流量が動いているときは「流量がまだ動いています」）。落ち着くまで進めている最中は出さない。**操作した直後の呼吸 2 周期ぶんも `settling`（と `fresh`）を真にする**（判定には 2 周期ぶんの履歴が要るので、それまで札が出ない間があった） |
| `store.changedAt` | 最後に操作した時刻（計算の中の秒。`engine.touch()` が書く）。つまみ・病態・介入・症例の段・「数値から始める」の当て直しで更新し、「落ち着くまで進める」が終わったとき（`settleNow` も）に `null` に戻す。`engine.justChanged()` が「操作から呼吸 2 周期ぶん以内か」を返す |
| `store.avg` | 呼吸 1 周期ぶんの平均（6.5）。`store.cycle` と同じキー・同じ単位で、拍ごとに更新する |
| `store.disp` | 数値の帯・すべての数値・症例の表・記録の比較が読む「表示の拍」（6.5） |
| `store.warnings` | 計算が返した知らせ（`sim.warnings` があればその写し。無ければ `null`） |
| `store.snapshots` | 記録（8 章。最大 3 つ） |
| `store.scenario` | `{ base, adjusted }` |
| `store.running`, `store.speed` | 進行の状態 |
| `store.busy` | 重い計算の進み具合 `{ label, ratio, kind }`（無ければ `null`）。`kind` は `'settle'`（落ち着くまで進める。ボタンの中に出る）か `'curve'`（曲線。上の帯に小さく出る） |
| `store.curve`, `store.curveInfo` | 互換のための曲線の点（4 章）と `{ pending, stamp, ms, wall, via, maxBlock, error }`。`via` は `'worker'` か `'main'` |
| `store.prefs` | `{ theme, layout, panels, lecture }`（見た目の好み。localStorage に残す）。枚数を選んだことがなければ、幅 1360 以上かつ高さ 800 以上で 4 枚、幅 1024 以上で 2 枚、それ未満で 1 枚で始まる（`ui.shell.defaultLayout()`）。症例の勧める並びも、この枚数までにする（残りは図の切り替えで見られる） |
| `store.viewOpts` | 図ごとの小さな操作の状態 |
| `store.fault` | 計算が非数などで拍を捨てたとき `{ reason, beat, at }`（無ければ `null`）。画面の下に短く知らせたあとも残る |

`store.on(function (what, store) {})` で変化の知らせを受け取れる。`what` は `'busy'`、`'curve'`、`'params'`、`'snapshots'`、`'fault'`。

### 6.1 `store.beat`（拍ごと）

`docs/ARCHITECTURE.md` 1.4 の `sim.lastBeat` の項目が**同じ名前で全部**入っている
（`raPos` `pla` `pvs` `pap` `pvp` `rvEdp` `regTv` `coNative` `swRv` `pe` `vMean` `qMean` `valveT` `wave` など）。
加えて、画面がそろえた次の名前がある（名前が重なるものはこちらの意味）。

```
hr sbp dbp map pp cvp lap papSys papDia papMean edp esp cpp
co flow sv svFwd ef edv esv rvEdv rvEsv rvSv rvEf rvEsp rvEdp
svr pvr ea ees coupling pit pperi ppv svv pmsfSys rvr swLv swRv pva
regAo regMv regTv ecmo lvad cao2 do2 vo2 er svo2
lvV lvP rvV rvP     （1 拍ぶんの時系列。beat.wave の vLv・pLv・vRv・pRv と同じ配列）
lvRel rvRel         （圧容積関係 { ees, v0, a, b }。収縮末期 P = ees (V − v0)、拡張期 P = a (exp(b (V − v0)) − 1)。
                      どちらも胸腔内圧＋心膜の圧（pit + pperi）を足して描く）
vent                （換気の種類 'none' | 'spont' | 'ppv'）
beatIndex           （何拍目か）
```

- `beat.wave`：1 拍ぶんの時系列（`t` `pLv` `pAo` `pLa` `vLv` `qAv` `qMv` `pRv` `pPa` `pRa` `vRv` `qPv` `qTv` `paw` `pit`。4 ミリ秒ごと）。
- `beat.valveT`：弁が開いた／閉じた時刻（拍の頭からの秒。まだなら −1）。`{ avOpen, avClose, mvOpen, mvClose, pvOpen, pvClose, tvOpen, tvClose }`。
- `co` は自己心拍出量、`flow` は全身へ流れた量（補助循環を含む）。

### 6.2 `store.cycle`（周期平均）

`sim.cycle` の写し（`docs/ARCHITECTURE.md` 1.5）。換気中は呼吸 1 周期、無呼吸では 1 拍（心房細動では 8 拍）の平均。
`{ dur, beats, rap, raPos, lap, pas（＝map）, pap, pvp, pvs, pit, pperi, vl, rapEff, rapMean, co, flow, ecmo, lvad, vMean, qMean, vHeart, vVasc, hr, sv, sbp, dbp, edv, esv, ef, edp, ppv, svv, raDev }`。
最初の 1 拍が終わるまでは `null`。

### 6.3 `store.eq`（循環平衡）

```js
store.eq = {
  point:   { rap, raPos, lap, co, map, flow },   // いまの平衡点（周期平均）
  surface: { Cs, Cp, Ws, Wp, W, Gs, Gp, rapEff, Vvasc, Vheart, pit, ecmoTerm, residual,
             co(rap, lap), rapOf(co, lap), raPosOf(rap) },   // 静脈還流平面
  curve:   { points: [ { dv, rap, raPos, lap, co, map, sv, hr, flow, vVasc, vHeart, pit }, ... ],
             pending: false, ms: 310, stamp: 12 },
  guyton:  { pmsfSys, rvr, plateau, vr(rap), points: [ { rap, vr } ], raPosOf },
  trail:   [ { rap, lap, co, beat } ],   // 平衡点がたどった道筋（直近 120 周期。古い順）
  measured: null   // 「数値から始める」で入力した測定値の点 { rap, lap, co }（3 つそろったときだけ）
};
```

- `co`・`flow` は L/分、圧は mmHg。`surface.co(rap, lap)` の `rap` は「平均右房圧」。
- `point` と `surface` は周期（拍または呼吸周期）ごとに更新される。図は 0.3〜0.5 秒かけて滑らかに追従させる。
- `curve` の `points` は、最初の計算が届くまで空の配列（`pending` が `true`）。

### 6.4 `store.o2`（酸素の需給）

`HemoO2.compute(store.avg.flow, { hb, sao2, vo2, dptiSpti: store.avg.dptiSpti })` の結果（`docs/ARCHITECTURE.md` 3 章の
`pao2 cao2 do2 vo2Demand vo2 deficit er erMax cvo2 svo2 pvo2 limited do2Critical`）に、
入力 `hb`・`sao2` と `input: { hb, sao2, vo2 }` を足したもの。`store.beat` の `cao2 do2 vo2 er svo2` もここから入る。
酸素の計算が読み込まれていないときだけ、Fick の式だけの仮の値になり `provisional: true` が付く。

数値の帯と同じ時点の量にそろえるため、流量は `store.avg`（呼吸 1 周期ぶんの平均）から取る。
以前は `store.cycle.flow`（周期が閉じたときだけ変わる）から取っていたので、介入の直後には数値の帯（拍ごと）と最大 1 呼吸ぶん
食い違った。いまはどちらも同じ窓の平均なので、変化の途中でも同じ時点の量になる。

### 6.5 `store.avg`（呼吸 1 周期ぶんの平均）と `store.disp`（表示の拍）

数値の帯・「すべての数値」・症例の表（前・後・差）・記録の比較・酸素の値は、**呼吸 1 周期ぶんの平均**で出す
（拍ごとの値は陽圧換気で呼吸のたびに揺れ、内容の文（周期平均で合わせてある）と合わないため）。

- `store.avg`：直近 N 拍（N ＝ `store.cycle.beats`。無呼吸では 1 拍、換気中は呼吸 1 周期ぶんの拍、心房細動の無呼吸は 8 拍）の平均を、
  **拍ごと**に作り直したもの。キーと単位は `store.cycle` と同じ（`map` `sbp` `dbp` `hr` `co` `flow` `rap` `lap` `pap` `edv` `sv`
  `dptiSpti` など、`store.cycle` にあるものは全部）。周期が閉じた拍では `store.cycle` と同じ値になる（無呼吸では 1 拍ぶん＝`store.cycle`）。
  - 時間の平均（圧・流量・容量・`qMean`・`vMean`）：拍の長さで重みをつけた平均。拍の値（`sbp` `dbp` `sv` `edv` `esv` `ef` `edp`）：拍の単純平均。
    心拍数：60 × 拍数 ÷ 窓の長さ。心筋の需給：窓の中の和（`dpti` `spti` `rvSupply` `rvDemand`）と、和どうしの比。
  - 拍の記録から作れないので `store.cycle` の値をそのまま写すもの：`ppv` `svv` `ppvRaw` `svvRaw` `ppvValid` `ppvReason`
    （脈圧変動は周期の中の最大・最小から）、`steady`、`reflexOut`、`raDev`、`hrSet`、`hrSmooth` `coSmooth` `mapSmooth`、
    `gated` `vMin` `assistLimited` `planeValid`。
  - `store.cycle` に無いが表示のために足したもの：`papSys` `papDia` `svFwd` `regAo` `regMv` `regTv`。
- `store.disp`：`store.beat` を下敷きにして、平均できる量を `store.avg` の値に置き換えたもの（名前は `store.beat` と同じ。
  `co` は周期平均と同じ「心臓と肺を通る流量」）。圧の波形・圧容積ループ・1 拍の図は、これまでどおり `store.beat`（拍ごと）を読む。
- 記録には `snap.disp`（その時点の表示の拍）と `snap.avg` も入る。比較の表と数値の帯の「A との差」はこれを使う。

計算を差し替えるときに直すのは `js/app-engine.js`（engine）だけ。
上の名前は変えない。図はこの名前にだけ依存してよい（`env.effective`・`env.params` は互換のために残しているが、新しい図は読まない）。

## 7. 波形と履歴

波形は 5 ミリ秒ごとに 12 秒ぶん（2400 点）。キーは
`t`（時刻、秒）、`pas`（大動脈圧）、`plv`、`pla`、`pap`（肺動脈圧）、`prv`、`pra`、`pit`（胸腔内圧）、`paw`（気道内圧）。
圧はすべて mmHg だが、**`paw` だけ cmH₂O**（計算の単位のまま。1 mmHg ＝ 1.36 cmH₂O）。同じ軸に並べるときは換算し、軸か注記で単位を断ること。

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

`env.snapshots` は最大 3 つ。1 つの記録は
`{ name, label, beat, disp, avg, params, state, curve, eq, cycle, o2, vent }`。

- `snap.beat`：記録したときの `store.beat` の写し（`wave`・`lvV` などの配列も含む）。
- `snap.params`：つまみの値。`snap.state`：記録したときの「いまの状態」（つまみ・上乗せ・酸素の入力・病態と段階・入切・回数）の写し。
- 持ち越し（12 章）で戻した記録は `restored: true`。時系列や曲線の点を落とした記録（`lite: true`）は `beat.wave`・`curve`・`eq.curve`・
  `eq.guyton` が無い。図は、重ね描きに要るものが無い記録を飛ばす（落ちない・その記録の線と凡例を出さない）。
- `snap.eq`：記録したときの `{ point, surface, curve: { points }, guyton }`（6.3 と同じ形。関数も含む）。
- `snap.cycle`・`snap.o2`・`snap.vent`：記録したときの写し。
- `snap.curve`：そのときの曲線（右房圧の順。互換のため）。計算し直しの最中に記録したときは、
  届いた時点で `snap.curve` と `snap.eq.curve` の両方に入る。それまで `null`。
色は `env.theme.snaps[k]`、線種は `env.plot.SNAP_DASH[k]`（A 破線・B 一点鎖線・C 点線）。

```js
env.snapshots.forEach(function (s, k) {
  p.line(toPoints(s.beat.lvV, s.beat.lvP), { color: env.theme.snaps[k], dash: env.plot.SNAP_DASH[k], lw: env.lw * 1.1 });
});
```

記録の札は上の帯に 3 つの枠として最初から並ぶ（記録しても帯の幅は変わらない）。数値の帯には記録 A との差が「A ＋14」の形で出る。

落ち着く前に記録したときは、名札の末尾に **「（変化の途中）」** を付ける（上の帯の枠・比較の表の見出し・知らせの文に出る）。
判定は「落ち着かせている最中」「`store.steady.settling` が真」「操作から呼吸 2 周期ぶん以内（`engine.justChanged()`）」のいずれか。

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

## 10. 内容（js/content/*.js）の読み方

つまみ・病態・介入・症例は **`window.HemoContent` を正**とし、画面はそれを読んで作る
（形は `CONTRACT_CONTENT.md` の 2〜5 章。読み出しは `js/app-data.js` の `knobs()`・`oxygenKnobs()`・
`presets()`・`interventions()`・`scenarios()`）。
内容がまだ無い・空のときは、`js/app-data.js` の控えのつまみで動き（画面にその旨が出る）、
病態・介入・症例は「準備中」と出る。落ちないこと。

### つまみ（`HemoContent.knobs`・`oxygenKnobs`）

```js
{ name: '心臓', open: true, items: [
  { key: 'hr', lab: '心拍数', unit: '/分', min: 30, max: 200, step: 1, d: 0 },
  // k: 表示の換算（画面の値 = 内部の値 × k）。例：ras は mmHg·秒/mL → dyn·秒/cm⁵ なので k: 1333
  { key: 'ras', lab: '体血管抵抗（細動脈）', unit: 'dyn·秒/cm⁵', min: 400, max: 3200, step: 20, d: 0, k: 1333,
    help: '体血管抵抗', desc: '短い説明', adv: false },
  { key: 'vent', type: 'segment', lab: '換気',
    options: [{ value: 'none', label: '無呼吸' }, { value: 'ppv', label: '陽圧換気' }] },
  { key: 'disconnect', type: 'check', lab: '回路を外す', desc: '短い説明' },
  { key: 'vt', lab: '1 回換気量', unit: 'mL', min: 200, max: 900, step: 10, d: 0, perKg: 70 }
] }
```

`key` は計算（`sim.p`）のキー。**計算に無いキーは画面に出さない**（これから増えるキーも書いておける）。
`d` は小数の桁数、`desc` はつまみの下の短い説明、`perKg` は mL/kg も添える、
`help` は用語集（`HemoContent.glossary`）の `term`（あると名前の横に「?」が出る）、
`adv: true` は「くわしい設定」として畳む。基準値（`Sim.DEFAULTS`）の目印と「基準へ」は自動で付く。
つまみから**手を離したとき**に `store.marks` へ「心拍数 → 120 /分」の印が 1 つ入る。

### 病態（`HemoContent.presets`）・介入（`HemoContent.interventions`）・症例（`HemoContent.scenarios`）

形は `CONTRACT_CONTENT.md` の 3〜5 章のとおり。画面の振る舞いは次のとおり。

- **病態**：`group` ごとの折りたたみ＋さがす欄。選ぶと、段階（`levels`）の切り替え、その段階の `note`、
  `expect` の札（`key` は `store.beat` の名前、`dir` は up・down・same）、`look` の「その図を見る」ボタン、
  `sources` のリンク、`assumptions` が出る。当てるときは**基準に戻してから** `set` → `vent` → `o2` → `mods` の順に当て、
  そのあと「落ち着くまで進める」で定常状態まで進める（進み具合は上の帯に出る）。
  状態の名前は **「病態の名前：段階の名前」**（全角のコロン。例：`出血：中くらい（約 800 mL）`、`基準（正常）：自発呼吸`）。
  上の帯・知らせ・記録の名前・経過の図の印は、すべて `ui.controls.presetName` で作る（括弧を重ねない。症例の最中の名前は下の「症例」）。
  手で動かしたあとは「＋調整」、介入と反射は「＋」でつなぐ。
  カードには、その段階の換気と反射（`陽圧換気・反射 0.35`）も短く出る。
- **介入**：`kind: 'toggle'` は入切と `levels`（少・中・多）。経過の図の印は、病態（「名前：段階」）・症例（「題：N. 段」）と
  読み方をそろえて **「名前：段階（開始）」「名前（中止）」**（段階が 1 つだけの介入は「名前（開始）」）。1 回ぶんは「名前（N 回目）」。`kind: 'bolus'` は押すたびに 1 回ぶん効き、押した回数が出る。
  `acts` は作用の札、`caution` は注意。いま効いている介入は、操作の欄の上の帯に出る（タブを切り替えても見える。外すボタンつき）。
- **症例**：一覧（`title`・`minutes`・`intro`）→ 段（`title`・`say`・`ask`）。始まりの状態（`start`）は**症例を始めた時点で当たっていて**、
  落ち着くまで「最初の段へ」は押せない（語りと画面の時点をそろえるため）。「変化を見る」で `apply` を当てて落ち着くまで進め、
  `look` と `watch`（前 → 後、差。何も変えない段は「この段の数値」の 1 列）と `wrap` を出す。
  落ち着くまで進めているあいだ、「最初の段へ」「変化を見る」「次へ」「前へ」は押せず、ボタンの中に進み具合が出る。
  前へ戻るときは**始まりの状態から当て直す**（`HemoApply.stateAt`）。当て直しを始めた時点で欄を描き直すので、
  欄はすぐ戻り先の段になり、落ち着くまでボタンは押せない。当て直しの最中は「前へ」「次へ」を受け付けない（連打で 2 段動かない）。
  `layout` は「この並びにする」で当てられる（画面の既定の枚数まで）。最後に `takeaways` と `sources`。
  **同じ段は、何があっても 1 回しか当たらない**。当て終わった段の番号を症例の状態に持つ（`S.applied`。始まりは −1）。
  - 落ち着かせている最中に別の操作（1 拍進める・再生・つまみ・タブなど）でやめると、段は当たったまま、札「落ち着く前にやめました」と
    ボタン「落ち着かせて結果を見る」が出る。押しても当て直さず、落ち着かせて表を出すだけ（表の「前」は、当てる前に取った控え）。
  - いまの状態が「段の前」ではないとき（控えの無い持ち越し・段を見ずに「次へ」で進んだ）は、「変化を見る」で段の前の状態
    （`HemoApply.stateAt(step − 1)`。Node と同じ当て方）に当て直して落ち着かせ、そこから 1 回だけ当てる。
  - 「この段をやり直す」は段の**前**の状態（`stateAt(step − 1)`）に戻す。この段は「変化を見る」で 1 回だけ当たる。
  - 自動テスト：`E2E_ONLY=caseonce`（1 回ぶんの介入を含む段の全部で、途中でやめて押し直す・持ち越してから押す・やり直してから押す）。
  **状態の名前**：症例の最中は「**症例の題：N. 段の題**」（当て終わった段で決める。始まりは「症例の題：はじめ」）。
  症例の題に「：」が入っているとき（例「出血と輸液：平面が上下する」）は、コロンが 2 つ並ばないよう、
  題の「：」の前まで（「出血と輸液」）を使う（`caseHead`）。
  経過の図の印も同じ名前。「やめる」と状態はそのまま残り、名前は「**症例の題：N 段目までの状態**」（始まりなら「…：始まりの状態」）に
  なり、知らせにも同じ名前が出る（基準の名前のままにしない）。記録の名札はこの名前（＋調整・＋介入・＋反射）になる。
  症例の始まり・段で、いまの状態が下敷きの病態の段階そのものでなくなったら、病態のカードの「選ばれている」表示を外す
  （`state.caseDetached`。別の病態を選ぶか基準に戻すまで続く）。
- **図の別名**：内容が指す図の名前のうち、`rv-loop` は「圧容積ループ（`lv-loop`）を右心系（`side: 'rv'`）で開く」別名
  （`ui.controls.resolveView`）。「右室の圧容積ループを見る」のボタン・症例の並びで使え、すでに左心系で出ているパネルは
  右心系に切り替わる。右心系のときの「この図の読み方」は `readings['rv-loop']` を出す。
- **量のキーの表**：`expect`・`monotone`・`watch`・`moves` のキー → 名前・単位・桁・値の読み方は `ui.data.KEYS`（`js/app-data.js`）の
  1 か所。病態のカードの札・症例の表は、この表だけを使う（名前は用語集の書き方。`lap` と `pla`、`papMean` と `pam` は同じ名前）。
  表に無いキーがあると、自動テスト（`E2E_ONLY=refs`）が落ちる。
  途中でつまみを触ると「症例の設定から変わっています」と出て、「この段をやり直す」で戻せる。

**値の単位**：`set`・`add` の値は**計算の内部の単位**（`sim.p` のキー）。`HemoApply` は換算しない。
値の大きさを見て単位を当て推量する処理は、内容には使わない（つまみの表示の換算 `k` は別の話）。

### 当て方は 1 か所（`js/content/apply.js`）

病態・介入・症例・「基準に戻す」の当て方は `HemoApply`（`js/content/apply.js`。UMD）だけが持つ。
画面にも内容のテストにも写しを置かない（当て方が 2 か所にあると、合わせた数値と画面の数値が食い違うため）。

- 画面は「いまの状態」を `HemoApply` の形（`{ params, o2, mods, preset, on, counts }`）で 1 つだけ持つ
  （`engine.state()`。`store.applied`）。病態を選ぶ・段階を変える・介入を入切する・強さを変える・1 回ぶんを押す・
  症例を始める・段を進める・前へ戻る・基準に戻す、のどれも `HemoApply` でこの状態を作り直し、
  `engine.applyState(st, name)` 1 つを通して計算へ流す。
- `applyState` は、つまみを**すべて基準（`engine.defaults`）に戻してから** `st.params` を当て（`reflex` も例外にしない。
  無ければ基準の 0）、介入（`sim.mods`）を `st.mods` と同じにし、酸素の入力を `st.o2` と同じにする（足し込みではなく置き換え）。
  新しいキーは `sim.set(key, value)` で入れる（`docs/ARCHITECTURE.md` 1.2）。
- 利用者がつまみ・酸素の入力を手で動かしたときは、計算へ直に入れると同時に「いまの状態」の `params`・`o2` にも書く
  （次に介入を重ねたときに消えないように）。`store.scenario.adjusted`（「手で動かしました」）はこのときだけ立つ。
- 病態のカード・段階の切り替え・介入のカード（入切・強さ・回数）・「いま効いている介入」・症例の進み具合は、
  すべて「いまの状態」の `preset`・`on`・`counts` から描く。病態を当て直すと、前の病態で入れた介入の表示も消える。
- 画面と Node が同じ数値になることは `node test/e2e.js`（`E2E_ONLY=equal`）が、
  全部の病態の全部の段階・全部の症例の全部の段について確かめる。

engine の入口（`js/app-engine.js`）：

| 関数 | 使うとき |
|---|---|
| `engine.state()` | 「いまの状態」（書き換えてよいのは `HemoApply` 経由のときだけ） |
| `engine.applyState(st, name[, { quiet, fresh }])` | 作り直した状態を計算へ流す。`name` が `null` なら状態の名前は変えない。`fresh` なら開いた直後の基準の状態から計算を作り直してから |
| `engine.applyPresetRef({ id, level }, name)` | 病態の段階を当てる |
| `engine.setInterventionById(id, level, on)` | 切り替えの介入を入れる・切る |
| `engine.applyBolusById(id)` | 1 回ぶんの介入（つまみの範囲で止まる） |
| `engine.applyOxygen(o)` / `engine.setOxygen(key, v)` | 酸素の入力 |
| `engine.resetAll()` | すべて基準に戻す（反射・酸素の入力・押した回数も。計算の状態も作り直して、その場で落ち着かせる） |

### 数値の帯と「すべての数値」の行

どちらの関数も `(beat, src)` で呼ばれる。`src` は「いま」なら `store`、記録なら記録そのもの
（どちらも `cycle`・`vent`・`o2`・`eq` を同じ名前で持つ）。だから、拍ごとでない値もこの 2 つから読める。

```js
// 数値の帯（app-data.js の TILES）
{ id: 'svo2', lab: '混合静脈血酸素飽和度', unit: '%',
  get: function (b, s) { return s.o2 ? s.o2.svo2.toFixed(0) : '—'; },
  sub: function (b, s) { return s.o2 && s.o2.limited ? '供給依存' : ''; },  // 下に小さく添える
  diff: function (b, s) { return s.o2 ? s.o2.svo2 : NaN; }, dd: 0,          // 記録 A との差（dd は桁）
  when: function (b, s) { return true; } }                                  // 偽なら枠ごと出さない
```

値が無いときは「—」を返すこと（0 を出さない）。`term` を書くと、項目名が押せるようになり、用語集の説明が出る。
項目名は幅で変えない（用語集の書き方。例：「中心静脈圧」「混合静脈血酸素飽和度」）。長い名前は `parts`（例：`['混合静脈血', '酸素飽和度']`）を
書くと、狭い枠ではその区切りでだけ 2 行に折れる（語の途中では折れない・切れない）。枠が狭いときは単位が数値の下の行に回る。
幅 768〜1023 では 5 列 × 2 段、767 以下では 4 列。値は `store.disp`（呼吸 1 周期ぶんの平均。6.5）から読む。
帯の最初の枠の右上に、時間の基準の添え書き「呼吸 1 周期の平均」（幅 1100px 以下は「周期平均」）を小さく出す（項目名のボタンに重なるので
`pointer-events: none`。押すと下の項目名の用語の説明が出る。帯の読み上げの名前は「いまの数値（呼吸 1 周期の平均）」）。
経過の図の右の列は拍ごとの値なので、同じ時点でも数字が違う（設計どおり）。「すべての数値」の頭にも 1 行で書く。
枠を隠すとき（`when` が偽）は中身も「–」に消す（前の状態の値を隠れたまま残さない。開いた直後と同じ）。

1 回拍出量の 2 つは、名前（`ui.data.KEYS` の 1 か所）で区別する。キーの意味は変えていない。

| キー | 名前 | 中身 |
|---|---|---|
| `svFwd` | 1 回拍出量（前へ出る量） | 大動脈弁を正味で通った量。`心拍出量 ÷ 心拍数` と合う |
| `sv`・`svTotal` | 左室の全部の拍出量 | 拡張末期容量 − 収縮末期容量（逆流があればそのぶんも入る） |

数値の帯の「1 回拍出量」の大きい数字は**前へ出る量**で、全部の拍出量との差が 2 mL を超えるときだけ
「全部で 109」を小さく添える（基準では添えない）。確かめ：僧帽弁逆流 66「全部で 109」・大動脈弁逆流 58「全部で 125」・
三尖弁逆流 47（添え書きなし。左室には差が出ない）。どれも `心拍数 × 1 回拍出量 ÷ 1000` が心拍出量と 3% 以内で合う。
補助循環（左室脱血・静脈脱血）では前へ出る量と全身への流量が別の量なので、帯の心拍出量（心臓を通る分）・
「全身への流量」の枠と添え書きで分けて出す（無理に合わせない）。

数値の帯の「脈圧変動」は、読めないときに短い理由（「自発呼吸では読めません」「心房細動では読めません」「無呼吸」
「拍が足りません」。`app-data.js` の `shortWhy` が、計算の返す理由の括弧の前までから作る）を添え書きに出し、
長い理由は添え書きの `title`（`TILES` の `subTitle`）と、「?」の用語集「脈圧変動」で読む。
狭い画面では添え書きを 2 行に折る（切らない）。

**「?」の行き先**：数値の帯（`TILES.term`）・「すべての数値」（`row` の `term`）・つまみ（`knobs` の `help`）は、
すべて用語集にある見出しを指す。これは `test/content-text.test.js` が全部まとめて確かめる
（同じテストで、画面に出る文に出典の内部の id・つまみの key・`**`・TeX の記号が出ないことも見る）。

上の帯には「使い方」のボタン（`#btnHowto`。「その他」の隣）があり、押すと使い方のダイアログが開く。
狭い画面でも残す（はじめての人の入口なので `wide-only` にしない）。

数値は `ui.util.f` で丸める。丸めた結果が 0 になるときは負の符号を外す（「-0.0」と出さない）。

「すべての数値」の行（`ALL_ROWS`）は `{ lab, get(beat, src), unit, term, when(beat, src) }`。
まとまりは 体循環／肺循環／左室／右室／弁／循環平衡／換気／酸素／心筋の需給。
**計算の第 2 パスで増える項目は「値があれば出す」**（`when` が偽なら行ごと出さない。`optRow` が候補のキーを順に探す）。

数値の帯の下の細い帯（`#statusBar`）には、**いつも反射の状態の札**が出る
（病態が反射を動かしたことが分かるように。つまみの「反射の利得」と同じ値）。
利得が 0 でなければ「反射 0.35」、0 のときは薄い色（`.status-chip.reflex.off`）で「反射 切」。
状態の名前には「＋反射 切」を足さない（名前の枠が 30ch で切れやすくなるため。切のときは札だけで見せる）。
そのうしろに、反射が働いているときの成分（`sim.reflexOutputs()` の `hrMul`・`eesMul`・`rasMul`・`vuAdd` から
「心拍数 ＋10%」の形で）、落ち着いていないときの「変化の途中」、
`store.warnings`（＝`sim.warnings`）・`store.fault` の知らせが出る。

**循環が成り立たない状態の知らせ**：`store.avg` が次のどれかに当たると、帯のいちばん前に 1 つだけ
「循環が成り立たない状態です。モデルが扱える範囲の外の読みなので、数値をそのまま臨床像として読まないでください」を出す
（`title` に当たった目安と値）。目安は**モデルの読みの範囲としての目安で、診断の基準ではない**：
平均動脈圧 30 mmHg 未満／全身への流量（補助循環のぶんを含む。`avg.flow`）1.0 L/分 未満／平均の左房圧 0 mmHg 未満。
落ち着かせている最中と「変化の途中」の札が出ているあいだは出さない（「変化の途中」とは同時に出ない）。出し始めは落ち着いた周期
（`cycle.steady.ok`）で判定し、出たあとは目安から外れるか「変化の途中」になるまで出し続ける（周期ごとのうなりで点滅させない）。
計算は変えない。自動テスト：`E2E_ONLY=collapse`（点検で使った極端な 4 状態で出る）と、1 の病態の節（基準と全病態の全段階で出ない）。
曲線を計算し直しているあいだの知らせは、上の帯では**文字のない小さな印**だけにする（同じ知らせは 3 次元の図の中にある）。
上の帯で幅が足りないときに縮める順は、曲線の印 → 題名 → 状態の名前（状態の名前はいちばん後まで残し、
入りきらないときだけ末尾を「…」にして、全文を `title` で読めるようにする）。
状態の名前の枠は広くても 30ch で止める。長い段の名前（例「急性肺塞栓：重い（収縮期血圧が 90 mmHg を下回る）＋反射 1」）でも
1440・1280 で上の帯が 1 段のままになる（1024 以下はもともと 2 段）。

反射の出力は成分ごとに応答の速さが違う（心拍数は速く、静脈は遅い）ので、曲線を求め直すかどうかは
`sim.s` ではなく `sim.reflexOutputs()` の 4 つの値で見る（`engine.reflexSnapshot`・`watchReflex`。
倍率が 0.03、無負荷血液量への加算が 20 mL 動いたら求め直す。前の計算から 3 秒は待つ）。
落ち着くまで進めている最中は求め直さず、終わったときに 1 回求める。再生のまま落ち着くまで（心不全・反射 1 で全血液量を
4300 mL に下げ、×4 で約 550 秒ぶん）に求め直したのは 3 回。落ち着いたあとの曲線は平衡点を通る（差 0.01〜0.05 L/分）。

第 2 パスで増えた名前のうち、画面が読んでいるもの：`lastBeat.valves.{av,mv,tv,pv}`（逆流量・逆流率・平均圧較差・順流量）、
`eesMeasured`・`eaFwd`・`eaTotal`・`couplingFwd`、`dptiSpti`・`dpti`・`spti`・`rvSupplyDemand`・`cppRv`・`rpp`、
`cycle.ppvValid`・`ppvReason`、`cycle.vsept`、`vent.trapped`、`sim.meanFillingPressure()`（拍の集計に `pmcf` として載せる）、
`HemoO2.compute(..., { dptiSpti })` の `subendo`。

## 11. 「数値から始める」との約束（js/app-patient.js）

操作の欄のタブ「数値から始める」は `js/app-patient.js`（`ui.patient`）が作る。推定と合わせ込みの計算は `js/patient.js`。
形の約束は CONTRACT_CONTENT.md の 6 章。

- **入力の欄**は `Patient.fields` から作る（まとまりごとに折りたたみ。最初の 2 つが開いている）。数値の欄は `type="text" inputmode="decimal"`
  で、全角の数字も読む。範囲（`min`〜`max`）は欄の中の薄い字で案内し、範囲外・数でない値は欄の横に理由を出して**渡さない**。
  選ぶ欄は `<select>`（値は `options[].value` の文字列）。まとまりの見出しに、入れた項目の数が出る。
- **見本**は `Patient.samples` のボタン。押すと入力を入れ替え、値のあるまとまりを開き、見本の説明（`note`）を出す。「入力を消す」で全部消す。
- **入力から直接求めた量**：入力のたび（220 ミリ秒待って）`Patient.derive(inputs)` を呼び、`items` を 1 行ずつ `<details class="anno">` で出す。
  見出しに 名前・値・確かさの札（高・中・低）・入力の種類（侵襲・非侵襲・推定）・「ほかの求め方 n」・警告の札。
  確かさが低い行は左に濃い灰の線、`warn` のある行は朱の線と淡い朱の地（**開かなくても分かる**）。
  開くと、警告・やり方（method）・式（formula）・使った入力・仮定・確かさと理由・ありうる幅（range）・
  ほかの求め方（alternatives：名前・値・やり方・出典）・出典（`ui.data.reference(id)` のリンクと確認の段階の札）。
  `warnings` は一覧の上に、`警告` は朱、`注意` は黄土の帯で出す。
- **合わせ込み**（「この数値に合わせる」）：
  - `http(s)` では `new Worker('js/patient-worker.js')` に `{ type:'fit', id, inputs }` を送る。`progress` で進み具合、`fit` で結果。
    置き換えた依頼の返事（`replaced: true`）と、古い id の返事は捨てる。12 秒なにも届かない・`onerror` のときは Worker を捨て、
    同じ入力を画面側で計算し直す。
  - `file://`・Worker が無い・失敗したときは `Patient.fitJob(inputs, { signal, onProgress })` を `setTimeout(…, 0)` で回す。
    1 回に `step()` を 14 ミリ秒ぶんまとめて呼ぶ（1 歩は 50 ミリ秒以下）。どちらの経路でも画面は止まらない。
  - 「やめる」で中止（Worker には `cancel`、画面側は `signal.aborted`）。計算中は `store.busy` に進み具合を入れる（上の帯の進み具合の表示）。
  - 自動テスト用に `HemoApp._ui.patient.setForceJob(true)` で画面側の経路に固定できる。`mode()` が `'worker'` か `'job'` を返す。
- **結果**：判定（`verdict`。`kind` は ok／split（動脈ラインの振り分けの違いだけ）／assumed（仮定の目標が仮定の範囲の外）／bound（パラメータが範囲の端）／ng。
  文は `verdict.text`、色は ok・split が緑、assumed・bound はふつうの色、ng は注意の色）・合った項目の数（`nOk / n`、振り分けの違いの数、仮定の目標は別）・所要時間・反復の回数・計算した経路、**注意書き（治療の判断には使わない。必ず結果のそばに出す）**、
  対照表（項目｜入力｜モデル｜差｜印。行は 3 つのまとまり：実測の目標／「仮定として置いた目標」（`assumed: true`。入力が無いので正常に近い値を仮定した左房圧・右房圧など。
  札は「仮定」）／「比較のみ」（`fitted: false`）。印は行の `status`：`ok`（チェック）・`ng`（バツ）・`split`（文字の印「振り分けの違い」）・`ref`（文字の印「参考」。合否を付けない）。
  合った項目の数は実測の目標だけで数え、仮定の目標は「（仮定の目標 n / m は別）」と別に書く。
  動脈ラインの収縮期・拡張期・平均がそろうと、計算の側が脈圧の行（`key: 'pp'`、`derivedRow: true`）を平均動脈圧の次に入れる。
  範囲つきの行（`range` のある行）は、入力の列を「値（下限〜上限）」（`rangeLo`・`rangeHi`）、差の列を「範囲の中」か「範囲の外（＋0.4）」（`outside`）、
  大きく表示の許容の列を「下限〜上限 ±許容」にする。列見出しは折り返さない。表の下に `tableNotes`（範囲つきの行の読み方、動脈ラインの 3 つが同時には
  合わないことと振り分けの違いの扱い、仮定の右房圧の範囲と指針の 3 段階、比較のみの行の読み方、逆流率の重症度の目安）を出す）、「この状態で始める」「結果を大きく表示」、
  警告（入力に無い量が目安の範囲を外れたときの「もっともらしさ」の警告を含む）、合わせたパラメータ（`notes`。上と同じ注釈の行。弁のつまみの行（`knobKey`）は、
  `HemoContent.knobs` の `k`・単位で、見出しの値をつまみの欄と同じ表示（例「39.2 %」）にし、開いた中の「つまみの欄の表示」に内部の値・換算・欄の範囲を出す）、基準値のままにした項目（`assumed`。「仮定」の札）。
  入力の種類の札は 侵襲・非侵襲・人工呼吸器・推定・仮定。タブの冒頭の説明に「教育用の推定です。治療の判断には使いません。」を出す。
  「結果を大きく表示」は幅の広いダイアログ（`openDialog({ cls: 'wide' })`）に、入力の種類・許容の列も足した 18px の表を出す（講義で映す用）。
  入力を変えると、結果は薄くなり「この結果は前の入力のもの」と出る。
  「この状態で始める」で当てた状態でなくなったとき（病態を当てた・基準に戻した・つまみを動かした）は、見出しの下に
  「いまの画面は、この結果の状態ではありません（「この状態で始める」で当てられます）」の 1 行を出す（`#ptNotCurrent`）。
  判定は、当てたときの「いまの状態」（`engine.state()` の写し）といまの状態を比べるだけ。
- **この状態で始める**：`engine.applyParams(res.params, res.stateName)`（基準に戻し、介入を外してから当てる）、`engine.applyOxygen(res.o2)`、
  `store.eq.measured = res.measured`（`{ rap, lap, co, estimated, label }`。`estimated` に挙がった項目はモデルの値で補ったもの。仮定の目標は入力とみなさず
  `estimated` に入る。`label` は図の点の札の文字：「入力の点」または「入力の点（左房圧はモデルの値）」。
  3 次元の循環平衡の図（`js/views/eq3d.js`）はこの `label` をそのまま札と吹き出しに使う）。
  反射は `params` のまま（切）。目標（`mapSet`・`reflexSet`）は合わせた平均動脈圧。そのあと「落ち着くまで進める」。
  「入力の点が見える図の並びにする」で `eq3d・lv-loop・waves・oxygen` の 4 枚にする。
  病態を当てる・基準に戻すと（engine が `store.emit('preset')`）、入力の点と「適用中」の表示は消える。
- 入力した数値は保存しない（localStorage にも、12 章の持ち越しにも入れない）。氏名などの欄は作らない。

## 12. 状態の持ち越し（ページが新しい版に置き換わったとき）

公開先でページが新しい版に置き換わると、開いている人の画面は読み込み直される。`js/app.js` の `begin()` が次の形で受け渡す。

```js
window.claude?.hot?.snapshot(() => state);       // 読み込み直す前に呼ばれる。素の JSON を返す
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
```

- `state` は `{ v: 1, engine: { v: 2, state, base, adjusted }, prefs: { layout, panels, lecture }, controls: { modLevel, scenario, caseDetached }, snaps, tab, running, mobilePanel }`。
  `controls.scenario` は `{ id, step, touched, applied, shown, cancelled, before, rows, only }`：いまの段・当て終わった段・結果を見せたか・
  落ち着く前にやめたか・当てる前の控え（`watch` の値）・表（`{ key, before, after }`）。戻したとき、当て終わった段なら当て直さない
  （見せていれば表ごと戻し、見せる前なら「落ち着かせて結果を見る」）。`applied` の無い古い形は、押したときに段の前から当て直す。
  `engine.capturePlain()`・`engine.restorePlain()`、`controls.getState()`・`controls.setState()` が作り・戻す。
  `engine.state` は「いまの状態」（`{ params, o2, mods, preset, on, counts }`）そのもの。`base` は上の帯の状態の名前。
  選んでいる病態と段階・入っている介入・押した回数はこの中にあるので、`controls` 側には持たない。
  古い形（`engine.{ p, mods, o2 }`）が来ても、基準と違うつまみだけを拾って戻す（落ちない）。
- 戻すとき、計算に無いキー・型の違う値・内容に無い病態や症例の id は捨てる。戻したあと、開いた直後の基準の状態から作り直して当て、
  その場で落ち着かせて（判定は settle と同じ）から画面を組み立てる。
- `ready` の返事が 3 秒来なければ、基準の状態で始める（あとから届いた返事は無視）。`window.claude` が無い環境（`file://`）では何もしない。
- 「数値から始める」の入力と入力の点（`store.eq.measured`）は入れない。見た目の好み（配色・速度・図の並び）は、これまでどおり localStorage（try/catch）。
- **記録 A・B・C（`snaps`）は軽い形で入れる**（`ui.shell.packSnapshots`・`restoreSnapshots`）。
  - 入れるもの：名札、数値の帯の値（`disp` の自前の値）、周期の平均（`avg`・`cycle`）、酸素（`o2`）、換気（`vent`）、つまみ（`params`）、
    いまの状態（`state`：上乗せ・酸素の入力・病態と段階・入切・回数）、拍（`beat`。1 拍の時系列 `wave` を含む。圧容積ループと波形の重ね描き用）、
    循環平衡（`eq` の平衡点・面・曲線・`guyton`）、統合心拍出量曲線の点（`curve`）。
  - 配列の中の数（時系列・曲線の点）だけ有効数字 5 桁に丸める。表に出る値は丸めない（比較の表は読み込み直す前と同じ文字）。
    非数・無限大は文字で残して戻す。記録 2 つで約 84 KB。
  - 入れないもの：`beat` の別名（`lvV`・`lvP`・`rvV`・`rvP`。戻すときに `wave` から作り直す）、関数、計算し直し中の曲線の予約（`curveJob`）。
    計算し直しの最中に記録した曲線は、届く前に持ち越すと `null` のまま（その記録の曲線は描かない）。
  - 記録の全体が 180 KB を超えるときは、**大きい記録から 1 つずつ**時系列と曲線の点（`wave`・`curve`・`eq.curve`・`eq.guyton`）を落として
    数値だけにする（`lite: true`。その記録は比較の表・数値の帯の差・平衡点には出るが、圧容積ループ・波形・曲線の重ね描きには出ない）。
    心拍が遅いほど 1 つの記録が大きくなる（心拍数 70 で 3 つ約 126 KB、40 で約 184 KB）ので、まとめて落とさず 1 つずつにする。
  - 形の合わない記録（`beat` が無い・血圧と心拍数が数でない）は捨てる。`snaps` の無い古い形では記録なしで始める。

## 13. 守ること

- 絵文字は使わない。アイコンは単純な線画の SVG。
- 図の中の文字は日本語。略語は使わないか、初出でフルスペルと日本語を添える
  （例：呼気終末陽圧（positive end-expiratory pressure：PEEP））。
- 個人が特定できる情報や、AI のモデル名を、コード・文言・コメントに書かない。
- 1 コマの描画は 4 枚合計で 8 ミリ秒以内を目標にする。重い計算は `HemoApp.settle` のように小分けにする。
- 新しい図を足したら、`test/ui-smoke.js` が通ることを確かめる（`node test/ui-smoke.js`）。
- 指で触る画面（`pointer: coarse`）では、部品の当たりの大きさが 40〜44px に広がる。見た目の大きさは変えず、当たりだけを広げる：
  つまみ（range）・「基準へ」・チェックの行は高さ 40px、用語の「?」（18px）は擬似要素で上下左右 12px（その行の高さを 40px にして、
  上下の溝や見出しの当たりに重ならない）、数値の帯の項目名は擬似要素で枠の上 40px。390×844・768×1024 の 5 つのタブで、
  `elementFromPoint` で測った当たりの高さが 40px 未満の部品は 0、部品の中心がほかの部品に当たるものも 0。
- 文字の大きさは px で決めている（配置を 7 種の幅に合わせ込んであるため）。大きくするには、ブラウザの拡大か「講義用の表示」を使う。
- 「数値から始める」や持ち越しで、つまみの範囲の外の値になったときは、つまみの欄に実際の値を出し（溝は端に止まる）、
  その行に小さな札「範囲の外」を出す（`title`：動かすと範囲の中の値に変わる）。図の小さな操作も見出しに並ぶので、2〜3 個までにする（入りきらないときは「大きく表示・画像で保存・読み方」が 1 つのボタンにまとまる）。
