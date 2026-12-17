# モジュール間の約束（第 2 版）

この文書は、画面の担当と計算の担当のあいだの取り決めを書いたものです。
いまの版では「計算部分」の章だけが埋まっています。画面側の章は骨組みの担当が足します。

---

# 計算部分（js/sim.js・js/equilibrium.js・js/oxygen.js・js/worker.js）

## 0. 読み込み方と単位

```html
<script src="js/sim.js"></script>          <!-- window.HemoSim（コンストラクタ） -->
<script src="js/equilibrium.js"></script>  <!-- window.HemoEq（関数の集まり） -->
<script src="js/oxygen.js"></script>       <!-- window.HemoO2（関数の集まり） -->
```

3 つとも UMD なので、Node からは `require('./js/sim.js')` でも読めます（テストはこちらを使う）。
`equilibrium.js` は `sim.js` に依存します（先に読むこと）。`oxygen.js` は何にも依存しません。

単位は全体をとおして次のとおりです。

| 量 | 単位 |
|---|---|
| 圧 | mmHg（気道・胸腔の**入力**だけ cmH₂O。1 mmHg ＝ 1.36 cmH₂O） |
| 容量 | mL |
| 時間 | 秒 |
| 流量 | mL/秒（**まとめた指標は L/分**。下の表に明記） |
| 抵抗 | mmHg·秒/mL（気道抵抗だけ cmH₂O·秒/L） |
| コンプライアンス | mL/mmHg（肺と胸壁だけ mL/cmH₂O） |

---

## 1. Sim（js/sim.js）

### 1.1 作る・進める

```js
const sim = new HemoSim({ hr: 70, tbv: 5000 });   // 省略した項目は HemoSim.DEFAULTS の値
sim.setMod('昇圧薬', { mul: { ras: 1.4 }, add: { vu: -300 } });  // 薬などの上乗せ
sim.step(0.001);                 // 1 ステップ（中点法）
sim.advance(0.5, 0.001, cb);     // 秒数ぶん進める（cb(sim, i) は省略可）
sim.settle(120, 0.001, 0.0008);  // 落ち着くまで進める（最大拍数, 刻み, 許容）
sim.reset();                     // 初期状態に戻す
```

| 関数 | 返り値 | 説明 |
|---|---|---|
| `new HemoSim(params)` | Sim | `params` は下の「つまみ」の一部。残りは既定値。 |
| `sim.set(key, value)` | sim | `sim.p[key] = value` と同じ。拍の途中でもすぐ効く（心拍数だけは次の拍から）。 |
| `sim.setMod(name, mod)` | sim | 上乗せを足す／外す（`mod` が偽なら外す）。`{mul:{キー:倍率}, add:{キー:加算}}`。 |
| `sim.step(dt)` | なし | 1 ステップ。`dt` は 0.001 を想定（0.0005〜0.002 で検証済み）。 |
| `sim.advance(sec, dt, onStep)` | 直近の拍の指標 | 秒数ぶん進める。 |
| `sim.settle(maxBeats, dt, tol)` | 直近の拍の指標 | 周期平均の流量が `tol`（既定 0.002）の範囲で 3 回続けて変わらなくなったら止める。既定は最大 80 拍。 |
| `sim.copy()` | Sim | いまの状態をそのまま持つ別の実体（記録や掃引に使う）。 |
| `sim.snapshot()` | 素のオブジェクト | Worker へ送れる形（構造化複製できる）。 |
| `HemoSim.fromSnapshot(snap)` | Sim | 上の逆。形が違えば例外を投げる。 |
| `sim.totalVolume()` | mL | 8 つの部屋の血液量の合計（＝負荷血液量）。 |
| `sim.meanFillingPressure()` | mmHg | 心臓を止めて圧がそろったと仮定した圧（平均循環充満圧）。 |

### 1.2 つまみ（`sim.p` のキー）

既定値は `HemoSim.DEFAULTS` にあります。画面はこれを読んで範囲を作ってください。

| キー | 既定 | 意味 |
|---|---|---|
| `hr` | 70 | 心拍数（/分）。20〜220 に丸められる。 |
| `tbv` / `vu` | 5000 / 3335 | 全血液量 / 無負荷血液量（mL）。差が負荷血液量。 |
| `ras` `rcs` `rvs` `cas` `cvs` | 0.93 / 0.03 / 0.06 / 1.35 / 110 | 体循環の抵抗（細動脈・大動脈起始部・静脈）とコンプライアンス（動脈・静脈）。 |
| `rap` `rcp` `rvp` `cap` `cvp` | 0.055 / 0.02 / 0.015 / 4.2 / 12 | 肺循環の同じもの。 |
| `eesLv` `v0Lv` `aLv` `bLv` | 2.63 / 10 / 1.72 / 0.0168 | 左室：収縮末期エラスタンス、無負荷容量、拡張期の圧容量関係 P ＝ a(e^{b(V−v0)}−1)。 |
| `eesRv` … `eesLa` … `eesRa` … | | 右室・左房・右房も同じ形。 |
| `stiffLv` `stiffRv` | 1 | 拡張期の硬さ（b の倍率）。 |
| `relax` | 1 | 弛緩にかかる時間の倍率。 |
| `atrial` | 1 | 心房収縮（1 あり / 0 なし）。 |
| `as` `ar` `ms` `mr` `tr` | 0 | 大動脈弁狭窄・同逆流・僧帽弁狭窄・同逆流・三尖弁逆流（0〜1）。 |
| `rMv` `rTv` | 0.0025 | 僧帽弁・三尖弁の順方向の抵抗。 |
| `rhythm` `afVar` `seed` | 'sinus' / 0.35 / 20261217 | 調律、心房細動での間隔のばらつき、擬似乱数の種。 |
| `vent` | 'none' | 'none' 無呼吸 / 'spont' 自発呼吸 / 'ppv' 陽圧換気。 |
| `peepCm` `vt` `rr` `tiFrac` | 0 / 500 / 12 / 0.33 | PEEP または CPAP（cmH₂O）、1 回換気量（mL）、呼吸数、吸気時間の割合。 |
| `cl` `ccw` `raw` | 100 / 95 / 10 | 肺・胸壁のコンプライアンス（mL/cmH₂O）、気道抵抗（cmH₂O·秒/L）。 |
| `pitBase` | −2 | 弛緩時の胸腔内圧（mmHg）。 |
| `pvrLungK` | 0.0513 | 経肺圧 1 cmH₂O あたりの肺血管抵抗の増加率（モデルの仮定）。 |
| `disconnect` | 0 | 1 で回路を外す（送気を止め、PEEP を 0 にする）。 |
| `effusion` `periV0` `periPhi` | 0 / 271 / 70 | 心嚢液（mL）と心膜の圧容量関係。 |
| `ecmo` `lvad` | 0 | 静脈脱血・動脈送血 / 左室脱血の流量（**L/分**）。 |
| `reflex` `mapSet` | 0 / 90 | 圧受容器反射の入切と目標の平均動脈圧。 |

`sim.trace`（真偽、既定 true）を false にすると 1 拍ぶんの時系列を作らなくなります。掃引では自動的に false になります。

### 1.3 いまこの瞬間の値（毎ステップ更新）

| 名前 | 単位 | 意味 |
|---|---|---|
| `sim.V[0..7]` | mL | 容量。並びは `HemoSim.IDX` ＝ `{LV:0, LA:1, RV:2, RA:3, AS:4, VS:5, AP:6, VP:7}`（左室・左房・右室・右房・体動脈・体静脈・肺動脈・肺静脈）。 |
| `sim.P[0..7]` | mmHg | 同じ並びの圧。 |
| `sim.Q` | mL/秒 | `{av, mv, tv, pv, sys, vr, pul, pvla, ecmo, lvad, gas}`。弁（大動脈・僧帽・三尖・肺動脈）、体循環、静脈還流、肺循環、肺静脈→左房、補助循環、送気（`gas` だけ mL/秒の気体）。正が順方向。 |
| `sim.VL` | mL | 肺の気量（弛緩時の機能的残気量からの増分）。 |
| `sim.pit` / `sim.pperi` | mmHg | 胸腔内圧 / 心嚢内圧。 |
| `sim.paw` / `sim.palv` | cmH₂O | 気道内圧 / 肺胞の圧。 |
| `sim.rapEff` | mmHg·秒/mL | いまの肺気量での実効の肺血管抵抗。 |
| `sim.ev` / `sim.ea` | 0〜1 | 心室 / 心房の活性化。 |
| `sim.t` `sim.tc` `sim.tResp` `sim.T` | 秒 | 経過時間、拍の中の時間、呼吸周期の中の時間、いまの拍の長さ。 |
| `sim.e` | — | 「いま効いている値」（`sim.p` に薬と反射を上乗せしたもの）。曲線の計算はこれを固定して行う。 |
| `sim.s` | −0.6〜1 | 反射の出力。 |
| `sim.fault` | 文字列 or null | 非数が出て立て直したときの理由。画面はこれを見て通知し、確認後は null に戻してよい。 |
| `sim.beatCount` / `sim.cycleCount` | 整数 | 終わった拍 / 周期の数。画面はこれが増えたときだけ描き直せばよい。 |
| `sim.volLeak` | mL | 流れ以外で出入りしてしまった量のうち、指示していない分（検査用。0 のはず）。 |

### 1.4 1 拍ぶんの集計（`sim.lastBeat`、拍が終わるたびに差し替わる）

流量は断りがなければ **L/分**、圧は mmHg、容量は mL です。

| 名前 | 意味 |
|---|---|
| `t` `T` `hr` | 拍が終わった時刻、拍の長さ（秒）、心拍数 |
| `edv` `esv` `svTotal` `ef` | 左室の拡張末期容量・収縮末期容量・1 回拍出量（容量の差）・駆出率 |
| `svFwd` `regAo` `regMv` `regTv` | 大動脈弁を正味で通った量、大動脈弁・僧帽弁・三尖弁の逆流量（mL） |
| `rvEdv` `rvEsv` `rvSv` `rvEf` | 右室の同じもの |
| `sbp` `dbp` `map` `pp` | 収縮期血圧・拡張期血圧・平均動脈圧・脈圧 |
| `pasys` `padia` `pam` | 肺動脈の収縮期・拡張期・平均 |
| `cvp` `raPos` `pla` `pvs` `pap` `pvp` | 平均右房圧（中心静脈圧）、max(右房圧,0) の拍平均、平均左房圧、体静脈圧、肺動脈圧、肺静脈圧 |
| `edp` `esp` `rvEdp` `rvEsp` | 左室の拡張末期圧・収縮末期圧、右室の同じもの |
| `pit` `pperi` `rapEff` `vl` | 胸腔内圧・心嚢内圧・実効の肺血管抵抗・肺の気量の拍平均 |
| `co` `flow` `coNative` | 肺を通る流量、全身へ流れた量（補助循環を含む）、自己心拍出量 |
| `ecmo` `lvad` | 補助循環の実際の流量 |
| `svr` `pvr` | 体血管抵抗・肺血管抵抗（dyn·秒/cm⁵） |
| `cpp` | 冠灌流圧の目安（大動脈拡張期圧 − 左室拡張末期圧） |
| `ea` `ees` `coupling` | 実効動脈エラスタンス、収縮末期エラスタンス、その比 |
| `swLv` `swRv` `pe` `pva` | 左室・右室の 1 回仕事量、収縮末期の位置エネルギー、圧容量面積 |
| `pmsfSys` `rvr` | 体循環だけの平均充満圧、静脈還流に対する抵抗 |
| `vMean[0..7]` | 各部屋の**拍平均の容量**（並びは `HemoSim.IDX`） |
| `qMean.{av,mv,tv,pv,sys,vr,pul,pvla,ecmo,lvad}` | 各経路の**拍平均の流量（mL/秒）** |
| `valveT.{avOpen,avClose,mvOpen,mvClose,pvOpen,pvClose,tvOpen,tvClose}` | 弁が開いた／閉じた時刻（拍の頭からの秒。まだなら −1） |
| `raDev[]` | 拍の中の右房圧の並び（`HemoEq.raPosFn` が使う） |
| `wave` | 1 拍ぶんの時系列（下記）。`sim.trace` が false のときは null |
| `ppv` `svv` | 脈圧変動・1 回拍出量変動（%） |

`wave` の中身（すべて同じ長さの配列。4 ミリ秒ごと）：
`t`（拍の頭からの秒）、`pLv` `pAo` `pLa` `vLv` `qAv` `qMv`（左心系）、
`pRv` `pPa` `pRa` `vRv` `qPv` `qTv`（右心系）、`paw`（cmH₂O）、`pit`。
第 1 版との互換のため `lvV` `lvP` `rvV` `rvP` も `wave` の配列を指しています。

### 1.5 周期平均（`sim.cycle`）

平衡点の表示にはこれを使ってください。

- **換気があるとき**：呼吸 1 周期（1 周期に入る拍が 4 拍に満たないときはその整数倍）にいちばん近い拍数で平均します。窓は必ず拍の切れ目から拍の切れ目までです（拍の途中で切ると平均が偏るため）。
- **無呼吸・回路を外しているとき**：1 拍を 1 周期とみなします。ただし**心房細動のときは 8 拍**まとめます（拍ごとに間隔が違うので 1 拍では定常状態を代表できないため）。
- 更新されたかどうかは `sim.cycleCount` が増えたかで分かります。
- **最初の 1 拍が終わるまでは `sim.cycle` は null** です。読む前に `if (!sim.cycle) return;` を入れてください（`sim.lastBeat` も同じ）。

| 名前 | 単位 | 意味 |
|---|---|---|
| `dur` `beats` | 秒 / 拍 | 窓の長さと、入っている拍の数 |
| `rap` `raPos` `lap` | mmHg | 平均右房圧、max(右房圧,0) の平均、平均左房圧 |
| `pas`（＝`map`）`pap` `pvp` `pvs` | mmHg | 体動脈・肺動脈・肺静脈・体静脈の平均 |
| `pit` `pperi` `vl` | mmHg / mL | 胸腔内圧・心嚢内圧・肺の気量の平均 |
| `rapEff` `rapMean` | mmHg·秒/mL | 瞬時値の平均 / 平均の圧差 ÷ 平均の流量（平面の式で使うのはこちら） |
| `co` `flow` `ecmo` `lvad` | L/分 | 肺を通る流量、全身へ流れた量、補助循環 |
| `vMean[0..7]` `qMean.*` | mL / mL/秒 | 各部屋の平均容量、各経路の平均流量 |
| `vHeart` `vVasc` | mL | 4 心腔の中の血液量 / 血管の中の負荷血液量 |
| `hr` `sv` `sbp` `dbp` `edv` `esv` `ef` `edp` | | 窓に入った拍の平均 |
| `ppv` `svv` | % | 脈圧変動・1 回拍出量変動（直近 4 周期の平均）。`ppvRaw` `svvRaw` は最新の 1 周期だけの値 |
| `raDev[]` | mmHg | 直近の拍の右房圧の並び |

### 1.6 換気の表示用（`sim.vent`、呼吸周期ごとに差し替え。無呼吸でも更新される）

`{ peak, plateau, peepSet, peepTotal, peepI, driving, vt, rr, crs, pl }`
単位は圧が cmH₂O、`crs` が mL/cmH₂O、`pl`（経肺圧）が cmH₂O。
`peepI` は内因性 PEEP（＝呼気終末の肺胞の圧 − 設定した PEEP）、`driving` は駆動圧。

### 1.7 守っていること

- **血液量の保存**：流れは「出る側」と「入る側」に同じ数値で現れるので、総量は変わりません。容量が 5 mL を下回ると流出側の流量を比例して絞るので、容量が負になりません。`tbv` や `vu` を変えたときの出し入れは体静脈（足りなければ各部屋から比例して）で行い、総量はつねに `sim.sbvApplied` に一致します（相対誤差 1e-9 以内）。
- **非数への備え**：拍の終わりに状態を点検し、非数・無限大・負の容量が出ていたら直前の健全な状態に戻して `sim.fault` に理由を入れます。
- **再現性**：同じ入力・同じ種なら、何度走らせても同じ数値が出ます（心房細動の間隔も含む）。

---

## 2. HemoEq（js/equilibrium.js）循環平衡

### 2.1 考え方

このモデルの血管は線形なので、定常状態の周期平均について次の式が**厳密に**成り立ちます
（27 条件で残差 0.6 mL 未満を確認済み）。

```
Vvasc ＝ Cs·raPos ＋ Cp·(LAP − pit) ＋ CO·W ＋ Qecmo·cas·ras
  Cs ＝ cas + cvs                       体循環のコンプライアンスの和
  Cp ＝ cap + cvp                       肺循環のコンプライアンスの和
  Ws ＝ cvs·rvs + cas·(ras + rvs)
  Wp ＝ cvp·rvp + cap·(rapEff + rvp)
  W  ＝ Ws + Wp
  raPos  ＝ max(右房圧, 0) の周期平均    （右房圧が負だと大静脈がつぶれるため）
  rapEff ＝ 周期平均の圧差 ÷ 周期平均の流量（肺気量の影響を含む実効の肺血管抵抗）
  CO ＝ 心臓と肺を通る流量（mL/秒）、Qecmo ＝ 静脈脱血・動脈送血の流量（mL/秒）
  Vvasc ＝ 負荷血液量 − 4 心腔の中の血液量の平均
```

CO について解いたものが**静脈還流平面**です。原法（Uemura 2004、
doi:10.1152/ajpheart.00654.2003）の `CO = V/W − Gs·P_RA − Gp·P_LA` に対応し、`Gs = Cs/W`、`Gp = Cp/W`。

### 2.2 関数

| 関数 | 返り値 | 説明 |
|---|---|---|
| `HemoEq.surface(sim[, mean])` | 下の表 | 静脈還流平面。`mean` を省くと `sim.cycle` を使う。 |
| `HemoEq.point(sim[, mean])` | `{rap, raPos, lap, co, map, flow}` | いまの平衡点（周期平均。`co` は L/分）。 |
| `HemoEq.sweep(state[, opts])` | `{points, ms, base, vu}` | 統合心拍出量曲線の掃引。`state` は Sim でも snapshot でもよい。 |
| `HemoEq.intersect(surf, points)` | `{rap, lap, co, dv}` or null | 平面と掃引の折れ線の交点。 |
| `HemoEq.distanceToCurve(pt, points[, scaleCo])` | 数 | 点から折れ線までの距離（流量 1 L/分 を既定で 4 mmHg 相当として換算）。 |
| `HemoEq.guyton2d(sim[, mean])` | 下の表 | 古典的な図（右房圧と流量）。 |
| `HemoEq.meanState(sim[, opts])` | 周期平均 | 複製を進めて正確な平均を取る（検査と精密な表示用。重い）。 |
| `HemoEq.residual(sim[, opts])` | `{residual, mean, coef, predicted}` | 平面の式の残差（mL）。検査用。 |
| `HemoEq.coefficients(e, mean)` | `{Cs, Cp, Ws, Wp, W, Gs, Gp, rapEff, casRas}` | 係数だけを作る。 |
| `HemoEq.raPosFn(mean)` | 関数 | 平均右房圧 → raPos。 |
| `HemoEq.DEFAULT_DELTAS` | 配列 | 掃引で使う負荷血液量の差（mL）。−1400〜＋1800 の 12 点。 |

`surface(sim)` の返り値：

```js
{
  Cs, Cp, Ws, Wp, W, Gs, Gp, rapEff,   // 係数
  Vvasc, Vheart, pit, ecmoTerm,        // 定数項の中身（ecmoTerm = Qecmo·cas·ras）
  residual,                            // この周期平均での式の残差（mL）
  co(rap, lap),                        // 平面が示す流量（L/分）。rap は「平均右房圧」
  rapOf(coLpm, lap),                   // 流量と左房圧から平均右房圧を逆算（見つからなければ null）
  raPosOf(rap)                         // 平均右房圧 → raPos（0 付近のひざが滑らか）
}
```

`residual` の読み方：残差（mL）を `W` で割ると流量の誤差（mL/秒）になります。
`sim.cycle` から作った平面の残差は、換気中や心房細動で数 mL になりますが、
流量に直すと 0.1 L/分 未満です（テストで確認）。式そのものの正しさを見るときは
`HemoEq.residual(sim, {beats:24, cycles:8})` を使ってください（27 条件で 0.6 mL 未満）。

`raPosOf` は、直近の拍の右房圧の並び（`raDev`）を平均からのずれとして平行移動し、
`max(…, 0)` を取って平均し直したものです。だから 0 付近で角が立たず、滑らかに曲がります。

`guyton2d(sim)` の返り値：
`{ pmsfSys, rvr, plateau, vr(rap), points:[{rap, vr}], raPosOf }`。
`vr(rap)` は `(pmsfSys − raPos(rap)) / rvr` を L/分 に直したもの、
`rvr ＝ rvs + ras·cas/(cas+cvs)`、`plateau` は右房圧が十分低いときの頭打ちの高さです。

### 2.3 掃引（`sweep`）の約束

- 「**いま効いている値**」（`sim.e`。薬と反射の上乗せを含む）をそのまま基礎の値にして固定し、**反射だけを切り**ます。だから掃引の各点で心拍数や血管抵抗は動きません（第 1 版で曲線がずれていた原因を直したところ）。
- 負荷血液量だけを `DEFAULT_DELTAS` ぶん変えて、各点の定常状態を求めます。負荷血液量が 300 mL を下回る点は飛ばします。
- いまの状態から始めて、まず差 0 の点、次に増やす向き、そのあと差 0 の状態に戻して減らす向き、と**前の点から続けて**計算します。各点は `settle` が落ち着きを見つけた時点で打ち切ります。
- 換気があるときは、`settle` が呼吸周期の平均で判定するので、自動的に呼吸周期ぶんの平均になります。
- 純粋な関数です。渡した `sim` は変化しません（内部で複製します）。
- `opts`：`{ deltas, dt（既定 0.002）, maxBeats（既定 30）, tol（既定 0.004）, trace（既定 false） }`
- `points[i]`：`{ dv, rap, raPos, lap, co, map, sv, hr, flow, vVasc, vHeart, pit }`（`co` `flow` は L/分）
- `ms`：掃引にかかった時間（ミリ秒）。画面に出してよい。

### 2.4 速さの目安（この環境での実測）

| 条件 | 掃引 1 回 |
|---|---|
| 基準 | 約 0.31 秒 |
| 左心不全 | 約 0.42 秒 |
| 出血 | 約 0.26 秒 |
| 陽圧換気 | 約 0.83 秒 |
| 頻脈 150 | 約 0.13 秒 |

10 秒ぶんを 1 ミリ秒刻みで進めるのは約 60 ミリ秒です。実時間の 1 コマ（1/60 秒）ぶんは約 0.1 ミリ秒なので、進めること自体は画面側で毎コマ行って構いません。**重いのは掃引だけ**です。

---

## 3. HemoO2（js/oxygen.js）酸素の需給

```js
const o = HemoO2.compute(sim.cycle.flow, { hb: 14, sao2: 98, vo2: 250, erMax: 0.7 });
```

第 1 引数は**全身へ流れる量（補助循環を含む、L/分）**＝ `sim.cycle.flow` です。

返り値：

| 名前 | 単位 | 意味 |
|---|---|---|
| `pao2` `cao2` | mmHg / mL/dL | 動脈血酸素分圧・含量 |
| `do2` | mL/分 | 酸素運搬量 ＝ 流量 × 含量 × 10 |
| `vo2Demand` `vo2` `deficit` | mL/分 | 需要・実際の消費量・不足分 |
| `er` `erMax` | 0〜1 | 酸素摂取率とその上限 |
| `cvo2` `svo2` `pvo2` | mL/dL / % / mmHg | 混合静脈血の含量・飽和度・分圧 |
| `limited` | 真偽 | 摂取率が上限に達し、消費量が運搬量に依存している（供給依存） |
| `do2Critical` | mL/分 | 需要 ÷ 上限。運搬量がこれを下回ると供給依存になる |

ほかに `HemoO2.satFromPo2(po2)`、`HemoO2.po2FromSat(sat)`（0〜1）、`HemoO2.content(hb, sat, po2)`、`HemoO2.CONST`。

出典：酸素解離曲線の式は Severinghaus 1979（doi:10.1152/jappl.1979.46.3.599）。
1.34 mL/g・0.003 mL/dL/mmHg・摂取率の上限 0.7 は**モデルの仮定**（出典を確かめていない）として `HemoO2.CONST` にまとめてあります。

---

## 4. Worker（js/worker.js）

掃引だけを別スレッドで行います。

```js
const w = new Worker('js/worker.js');
w.onmessage = ev => {
  const d = ev.data;                     // { type:'sweep', id, ok, points, ms, base, vu }
  if (d.type === 'sweep' && d.ok) draw(d.points);
  else if (!d.ok) console.warn(d.error);
};
w.postMessage({ type: 'sweep', id: 1, snapshot: sim.snapshot(), opts: {} });
```

- 依頼：`{ type:'sweep', id, snapshot, opts }` または `{ type:'ping', id }`。
- 応答：`{ type, id, ok, ... }`。失敗したときは `ok:false` と `error`（文字列）。
- **Worker が使えないときは、同じ計算を画面側で直接呼べます**：`HemoEq.sweep(sim, opts)`。
  計算の本体は `equilibrium.js` にあり、`worker.js` は受け渡しだけなので、どちらから呼んでも**完全に同じ結果**になります（テストで一致を確認しています）。
- 掃引のあいだ画面を止めたくない場合は、`id` を付けて古い応答を捨ててください（最後に送った `id` 以外は無視する）。

---

## 5. テスト

```
node test/run.js
```

計算部分だけを走らせます（画面側のテストは含みません）。失敗があれば終了コード 1。内訳は
基準値と較正／1 つだけ変えたときの向き／血液量の保存と非数への備え／換気／弁膜症と調律／
補助循環・反射・心膜／循環平衡（平面の式。27 条件）／循環平衡（統合心拍出量曲線・平衡点）／
酸素の需給／乱数試験（300 組）／速さと再現性。
