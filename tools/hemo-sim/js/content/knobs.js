// つまみの定義（js/content/knobs.js）
// 形は docs/UI.md 10 章・CONTRACT_CONTENT.md 2 章のとおり。
// key は計算（sim.p）のキー。値はすべて計算の内部の単位で書く（表示の換算は k）。
// HemoSim.DEFAULTS の 71 キーをすべて覆う。範囲は乱数試験で破綻しないことを確かめた幅。
(function (root, factory) {
  root.HemoContent = root.HemoContent || {};
  factory(root.HemoContent);
  if (typeof module === 'object' && module.exports) module.exports = root.HemoContent;
}(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  C.knobs = [
    // ── 1. 心拍数と調律 ─────────────────────────────
    { name: '心拍数と調律', open: true, items: [
      { key: 'hr', lab: '心拍数', unit: '/分', min: 30, max: 180, step: 1, d: 0,
        desc: '1 分あたりの拍数。設定を変えると次の拍から効く。', help: '心拍数' },
      { key: 'rhythm', type: 'segment', lab: '調律',
        options: [{ value: 'sinus', label: '洞調律' }, { value: 'af', label: '心房細動' }],
        desc: '心房細動では心房収縮が無くなり、拍の間隔が不規則になる。', help: '心房細動' },
      { key: 'atrial', type: 'check', lab: '心房収縮', desc: '切ると心房の収縮が無くなる（心房細動では自動で無くなる）。', help: '心房収縮' },
      { key: 'afVar', lab: '拍間隔のばらつき', unit: '', min: 0, max: 0.6, step: 0.05, d: 2, adv: true,
        desc: '心房細動のときの、拍の間隔のばらつきの大きさ。' },
      { key: 'seed', lab: '乱数の種', unit: '', min: 1, max: 99999999, step: 1, d: 0, adv: true,
        desc: '不規則な拍の並びを決める種。同じ種なら同じ並びが再現する。' }
    ] },

    // ── 2. 血液量と静脈（前負荷） ───────────────────
    { name: '血液量と静脈（前負荷）', open: true, items: [
      { key: 'tbv', lab: '全血液量', unit: 'mL', min: 2600, max: 7500, step: 50, d: 0,
        desc: '循環している血液の総量。出血で減り、輸液・輸血で増える。', help: '負荷血液量' },
      { key: 'vu', lab: '無負荷血液量', unit: 'mL', min: 2200, max: 5200, step: 50, d: 0,
        desc: '血管を張らせずに入っている量。静脈が広がると増え、締まると減る。全血液量との差が負荷血液量。', help: '無負荷血液量' },
      { key: 'cvs', lab: '体静脈コンプライアンス', unit: 'mL/mmHg', min: 20, max: 150, step: 5, d: 0,
        desc: '体の静脈の伸びやすさ。血液量の大部分をためる場所。基準は 55 mL/mmHg（全身で約 1 mL/kg/mmHg）。', help: 'コンプライアンス' },
      { key: 'rvs', lab: '静脈側の抵抗', unit: 'dyn·秒/cm⁵', min: 20, max: 500, step: 5, d: 0, k: 1333, adv: true,
        desc: '静脈が心臓へ戻るときの抵抗。静脈還流抵抗の主な部分。基準は 147 dyn·秒/cm⁵（約 2.2 mmHg·分/L）。', help: '静脈還流抵抗' },
      { key: 'rcs', lab: '大動脈起始部の抵抗', unit: 'dyn·秒/cm⁵', min: 7, max: 160, step: 1, d: 0, k: 1333, adv: true,
        desc: '大動脈の入口にある小さな抵抗（波形の形に効く）。基準は 13 dyn·秒/cm⁵。' }
    ] },

    // ── 3. 体循環（後負荷） ─────────────────────────
    { name: '体循環（後負荷）', open: true, items: [
      { key: 'ras', lab: '体血管抵抗（細動脈）', unit: 'dyn·秒/cm⁵', min: 350, max: 3200, step: 20, d: 0, k: 1333,
        desc: '末梢の細い動脈の抵抗。血管収縮薬で上がり、血管拡張で下がる。', help: '体血管抵抗' },
      { key: 'cas', lab: '動脈コンプライアンス', unit: 'mL/mmHg', min: 0.5, max: 3, step: 0.05, d: 2,
        desc: '大動脈の伸びやすさ。小さいほど同じ 1 回拍出量でも脈圧が大きくなる。', help: '動脈コンプライアンス' }
    ] },

    // ── 4. 肺循環 ───────────────────────────────────
    { name: '肺循環', open: false, items: [
      { key: 'rap', lab: '肺血管抵抗（細動脈）', unit: 'dyn·秒/cm⁵', min: 20, max: 800, step: 10, d: 0, k: 1333,
        desc: '肺の細い動脈の抵抗。肺高血圧・肺塞栓で上がる。数値の帯に出る「肺血管抵抗」は、これに肺動脈起始部・肺静脈側の抵抗と肺気量の影響を足した値なので、このつまみより大きい（基準で 73 に対し 93〜106）。', help: '肺血管抵抗' },
      { key: 'cap', lab: '肺動脈コンプライアンス', unit: 'mL/mmHg', min: 1, max: 10, step: 0.1, d: 1,
        desc: '肺動脈の伸びやすさ。' },
      // 注意（開発者向け）：このつまみの key は cvp（肺静脈コンプライアンス）だが、
      // 病態の expect や症例の watch に出てくる cvp は中心静脈圧のことで、まったく別の量。
      { key: 'cvp', lab: '肺静脈コンプライアンス', unit: 'mL/mmHg', min: 5, max: 30, step: 1, d: 0,
        desc: '肺静脈の伸びやすさ（左房へ戻る側）。' },
      { key: 'rvp', lab: '肺静脈側の抵抗', unit: 'dyn·秒/cm⁵', min: 7, max: 107, step: 1, d: 0, k: 1333, adv: true,
        desc: '肺静脈から左房へ戻るときの抵抗。基準は 20 dyn·秒/cm⁵。' },
      { key: 'vpSqueeze', lab: '肺が膨らんだときに押し出される血液', unit: '% の肺気量', min: 0, max: 6, step: 0.5, d: 1, k: 0.01, adv: true,
        desc: '肺が膨らむと、肺胞をとりまく毛細血管が押されて肺静脈側から左房へ血液が出る。' +
          '1 回換気量 560 mL で約 11 mL ぶん。吸気で脈圧が上がる成分（脈圧変動の片側）を作る。0 にすると消える。' },
      { key: 'rcp', lab: '肺動脈起始部の抵抗', unit: 'dyn·秒/cm⁵', min: 7, max: 107, step: 1, d: 0, k: 1333, adv: true,
        desc: '肺動脈の入口にある小さな抵抗。基準は 13 dyn·秒/cm⁵。' },
      { key: 'pvrLungK', lab: '肺気量による抵抗の増え方', unit: '/cmH₂O', min: 0, max: 0.09, step: 0.005, d: 3, adv: true,
        desc: '経肺圧が 1 cmH₂O 上がるごとに肺血管抵抗が増える割合（モデルの仮定）。', help: '経肺圧' }
    ] },

    // ── 5. 心室の収縮性 ─────────────────────────────
    { name: '心室の収縮性', open: true, items: [
      { key: 'eesLv', lab: '左室の収縮末期エラスタンス', unit: 'mmHg/mL', min: 0.4, max: 8, step: 0.05, d: 2,
        desc: '左室の収縮の強さ。収縮末期圧容積関係の傾き。', help: '収縮末期エラスタンス' },
      { key: 'eesRv', lab: '右室の収縮末期エラスタンス', unit: 'mmHg/mL', min: 0.1, max: 1.6, step: 0.02, d: 2,
        desc: '右室の収縮の強さ。左室よりずっと小さい。', help: '収縮末期エラスタンス' },
      { key: 'relax', lab: '弛緩にかかる時間', unit: '倍', min: 0.6, max: 2, step: 0.05, d: 2,
        desc: '1 より大きいと弛緩が遅い（基準の何倍の時間がかかるか）。頻脈のとき拡張期の充満に効く。', help: '弛緩' }
    ] },

    // ── 6. 心室の拡張期の性質 ───────────────────────
    { name: '心室の拡張期の性質', open: false, items: [
      { key: 'stiffLv', lab: '左室の拡張期の硬さ', unit: '倍', min: 0.5, max: 3, step: 0.05, d: 2,
        desc: '大きいほど同じ容量でも拡張期の圧が高くなる。', help: '拡張末期圧容積関係' },
      { key: 'stiffRv', lab: '右室の拡張期の硬さ', unit: '倍', min: 0.5, max: 3, step: 0.05, d: 2,
        desc: '右室について同じもの。', help: '拡張末期圧容積関係' },
      { key: 'v0Lv', lab: '左室の無負荷容量', unit: 'mL', min: 0, max: 60, step: 1, d: 0, adv: true,
        desc: '圧が 0 のときに左室に残る容量。収縮末期圧容積関係の切片。' },
      { key: 'aLv', lab: '左室の拡張期の係数 a', unit: 'mmHg', min: 0.3, max: 6, step: 0.05, d: 2, adv: true,
        desc: '拡張期の圧容積関係 圧 ＝ a ×（exp(b ×（容量 − 無負荷容量））− 1）の a。' },
      { key: 'bLv', lab: '左室の拡張期の係数 b', unit: '/mL', min: 0.006, max: 0.04, step: 0.001, d: 3, adv: true,
        desc: '同じ式の b。大きいほど急に立ち上がる。' },
      { key: 'v0Rv', lab: '右室の無負荷容量', unit: 'mL', min: 0, max: 60, step: 1, d: 0, adv: true, desc: '右室について同じもの。' },
      { key: 'aRv', lab: '右室の拡張期の係数 a', unit: 'mmHg', min: 0.3, max: 6, step: 0.05, d: 2, adv: true, desc: '右室について同じもの。' },
      { key: 'bRv', lab: '右室の拡張期の係数 b', unit: '/mL', min: 0.005, max: 0.035, step: 0.001, d: 3, adv: true, desc: '右室について同じもの。' }
    ] },

    // ── 7. 心房 ─────────────────────────────────────
    { name: '心房', open: false, items: [
      { key: 'eesLa', lab: '左房の収縮末期エラスタンス', unit: 'mmHg/mL', min: 0.05, max: 0.6, step: 0.01, d: 2, adv: true, desc: '左房の収縮の強さ。' },
      { key: 'eesRa', lab: '右房の収縮末期エラスタンス', unit: 'mmHg/mL', min: 0.05, max: 1, step: 0.02, d: 2, adv: true, desc: '右房の収縮の強さ。' },
      { key: 'v0La', lab: '左房の無負荷容量', unit: 'mL', min: 0, max: 30, step: 1, d: 0, adv: true, desc: '圧が 0 のときに左房に残る容量。' },
      { key: 'aLa', lab: '左房の拡張期の係数 a', unit: 'mmHg', min: 0.1, max: 2, step: 0.05, d: 2, adv: true, desc: '左房の受動的な硬さの係数。' },
      { key: 'bLa', lab: '左房の拡張期の係数 b', unit: '/mL', min: 0.01, max: 0.1, step: 0.005, d: 3, adv: true, desc: '同じ式の b。' },
      { key: 'v0Ra', lab: '右房の無負荷容量', unit: 'mL', min: 0, max: 30, step: 1, d: 0, adv: true, desc: '右房について同じもの。' },
      { key: 'aRa', lab: '右房の拡張期の係数 a', unit: 'mmHg', min: 0.1, max: 2, step: 0.05, d: 2, adv: true, desc: '右房について同じもの。' },
      { key: 'bRa', lab: '右房の拡張期の係数 b', unit: '/mL', min: 0.01, max: 0.1, step: 0.005, d: 3, adv: true, desc: '右房について同じもの。' }
    ] },

    // ── 8. 心室中隔 ─────────────────────────────────
    { name: '心室中隔', open: false, items: [
      { key: 'septOn', type: 'check', lab: '中隔を介した相互作用',
        desc: '切ると、左右の心室が中隔を通して押し合う効果が無くなる。', help: '心室中隔' },
      { key: 'esSys', lab: '収縮期の中隔のエラスタンス', unit: 'mmHg/mL', min: 5, max: 60, step: 1, d: 0, adv: true,
        desc: '収縮期の中隔のばねの硬さ（モデルの仮定）。', help: '心室間の相互依存' },
      { key: 'esDia', lab: '拡張期の中隔のエラスタンス', unit: 'mmHg/mL', min: 0.3, max: 6, step: 0.1, d: 1, adv: true,
        desc: '拡張期の中隔のばねの硬さ（モデルの仮定）。', help: '心室間の相互依存' }
    ] },

    // ── 9. 弁 ───────────────────────────────────────
    { name: '弁', open: false, items: [
      { key: 'as', lab: '大動脈弁狭窄', unit: '%', min: 0, max: 100, step: 5, d: 0, k: 100,
        desc: '0 で正常、100 で最も狭い。順流に圧較差が生じる。', help: '平均圧較差' },
      { key: 'ar', lab: '大動脈弁逆流', unit: '%', min: 0, max: 100, step: 5, d: 0, k: 40,
        desc: '拡張期に大動脈から左室へ逆流する。目盛りは逆流の通りやすさで、重症度そのものではない。重症度は、数値の一覧に出る逆流量（mL/拍）と逆流率（%）で読む。', help: '逆流量' },
      { key: 'ms', lab: '僧帽弁狭窄', unit: '%', min: 0, max: 100, step: 5, d: 0, k: 100, desc: '左房から左室への充満が妨げられる。', help: '平均圧較差' },
      { key: 'mr', lab: '僧帽弁逆流', unit: '%', min: 0, max: 100, step: 5, d: 0, k: 40,
        desc: '収縮期に左室から左房へ逆流する。目盛りは逆流の通りやすさで、重症度そのものではない。重症度は、数値の一覧に出る逆流量（mL/拍）と逆流率（%）で読む。', help: '逆流量' },
      { key: 'ts', lab: '三尖弁狭窄', unit: '%', min: 0, max: 100, step: 5, d: 0, k: 100, desc: '右房から右室への充満が妨げられる。' },
      { key: 'tr', lab: '三尖弁逆流', unit: '%', min: 0, max: 100, step: 5, d: 0, k: 40,
        desc: '収縮期に右室から右房へ逆流する。目盛りは逆流の通りやすさで、重症度そのものではない。重症度は、数値の一覧に出る逆流量（mL/拍）と逆流率（%）で読む。', help: '逆流量' },
      { key: 'ps', lab: '肺動脈弁狭窄', unit: '%', min: 0, max: 100, step: 5, d: 0, k: 100, desc: '右室から肺動脈への駆出が妨げられる。' },
      { key: 'pr', lab: '肺動脈弁逆流', unit: '%', min: 0, max: 100, step: 5, d: 0, k: 100, desc: '拡張期に肺動脈から右室へ逆流する。' },
      { key: 'rMv', lab: '僧帽弁の順方向の抵抗', unit: 'dyn·秒/cm⁵', min: 1, max: 27, step: 1, d: 0, k: 1333, adv: true, desc: '正常でもわずかにある、充満のときの抵抗。基準は 3 dyn·秒/cm⁵。' },
      { key: 'rTv', lab: '三尖弁の順方向の抵抗', unit: 'dyn·秒/cm⁵', min: 1, max: 27, step: 1, d: 0, k: 1333, adv: true, desc: '右側について同じもの。基準は 3 dyn·秒/cm⁵。' }
    ] },

    // ── 10. 心膜・心嚢液 ────────────────────────────
    { name: '心膜・心嚢液', open: false, items: [
      { key: 'effusion', lab: '心嚢液', unit: 'mL', min: 0, max: 300, step: 10, d: 0,
        desc: '心膜の中にたまった液。増えると 4 つの心腔が外から押される。ほかを基準のままにして（無呼吸・反射なし）' +
          '300 mL まで入れると平均動脈圧は 50 mmHg、350 mL で 39 mmHg、400 mL で 28 mmHg、450 mL でほぼ循環が止まる。' +
          '上限は 300 mL にしてある（病態「心タンポナーデ」の重い段がこの値。そちらは心膜が張り始める容量を 210 mL に縮めてある）。', help: '心タンポナーデ' },
      { key: 'periV0', lab: '心膜が張り始める容量', unit: 'mL', min: 150, max: 500, step: 10, d: 0, adv: true,
        desc: '心臓と心嚢液の合計がこれを超えると心膜の圧が急に立ち上がる。', help: '心膜' },
      { key: 'periPhi', lab: '心膜の立ち上がりの鋭さ', unit: 'mL', min: 20, max: 160, step: 5, d: 0, adv: true,
        desc: '小さいほど急に硬くなる（指数関数の幅）。', help: '心膜' }
    ] },

    // ── 11. 換気 ────────────────────────────────────
    { name: '換気', open: true, items: [
      { key: 'vent', type: 'segment', lab: '換気',
        options: [{ value: 'none', label: '無呼吸' }, { value: 'spont', label: '自発呼吸' }, { value: 'ppv', label: '陽圧換気' }],
        desc: '無呼吸・自発呼吸・陽圧換気を選ぶ。胸腔内圧の振れ方が変わる。', help: '胸腔内圧' },
      { key: 'peepCm', lab: 'PEEP（自発呼吸では CPAP）', unit: 'cmH₂O', min: 0, max: 24, step: 1, d: 0,
        desc: '呼気の終わりに残す圧。上げると胸腔内圧が上がる。自発呼吸のときは持続気道陽圧（continuous positive airway pressure：CPAP）として働く。', help: '持続気道陽圧' },
      { key: 'vt', lab: '1 回換気量', unit: 'mL', min: 150, max: 1300, step: 10, d: 0, perKg: 70,
        desc: '1 回に送る量。脈圧変動の読み方に効く。自発呼吸では胸腔内圧の振れの大きさを決めるので、' +
          '奇脈の大きさにも効く（上限の 1300 mL は、息苦しいときの深い呼吸を表せるようにしてある）。' },
      { key: 'rr', lab: '呼吸回数', unit: '/分', min: 5, max: 40, step: 1, d: 0,
        desc: '1 分あたりの呼吸の回数。速いと呼気の時間が短くなる。' },
      { key: 'cl', lab: '肺のコンプライアンス', unit: 'mL/cmH₂O', min: 20, max: 200, step: 5, d: 0,
        desc: '肺の膨らみやすさ。硬い肺では小さくなる。', help: '呼吸器系コンプライアンス' },
      { key: 'ccw', lab: '胸壁のコンプライアンス', unit: 'mL/cmH₂O', min: 50, max: 300, step: 5, d: 0,
        desc: '胸郭・腹部側の膨らみやすさ。気腹や肥満で小さくなる。', help: '呼吸器系コンプライアンス' },
      { key: 'disconnect', type: 'check', lab: '回路を外す',
        desc: '送気を止め、PEEP を 0 にする（胸腔内圧が下がる）。' },
      { key: 'tiFrac', lab: '吸気時間の割合', unit: '', min: 0.2, max: 0.6, step: 0.01, d: 2, adv: true,
        desc: '1 呼吸のうち吸気が占める割合。' },
      { key: 'raw', lab: '気道抵抗', unit: 'cmH₂O·秒/L', min: 2, max: 40, step: 1, d: 0, adv: true,
        desc: '気道の通りにくさ。高いと呼気が終わらず内因性 PEEP が出る。', help: '内因性 PEEP' },
      { key: 'pitBase', lab: '弛緩時の胸腔内圧', unit: 'mmHg', min: -8, max: 16, step: 0.5, d: 1, adv: true,
        desc: '息を止めた状態での胸腔内圧。胸腔内圧が上がる病態で上げる。ほかを基準のままにして（無呼吸・反射なし）' +
          '10 mmHg で心拍出量 3.4 L/分・中心静脈圧 11.4 mmHg、14 mmHg で 2.4 L/分・14.8 mmHg、16 mmHg で 1.9 L/分・16.6 mmHg。' +
          '18 mmHg では平均動脈圧 39 mmHg・心拍出量 1.3 L/分 まで落ち、循環が成り立たない状態に近づくので、上限を 16 mmHg にしてある' +
          '（緊張性気胸では胸腔内圧が 15〜25 cmH2O ＝ 11〜18 mmHg まで上がりうる。病態「胸腔内圧の上昇」の重い段が 10 mmHg）。', help: '胸腔内圧' }
    ] },

    // ── 12. 圧受容器反射 ────────────────────────────
    { name: '圧受容器反射', open: true, items: [
      { key: 'reflex', lab: '反射の利得', unit: '', min: 0, max: 1, step: 0.05, d: 2,
        desc: '0 で切、1 で健常な覚醒時。全身麻酔中の目安は 0.3〜0.5。', help: '圧受容器反射' },
      { key: 'mapSet', lab: '反射の目標の平均動脈圧', unit: 'mmHg', min: 50, max: 130, step: 1, d: 0,
        desc: '反射が保とうとする平均動脈圧。', help: '平均動脈圧' },
      { key: 'reflexSet', lab: '目標の上書き', unit: 'mmHg', min: 50, max: 130, step: 1, d: 0, adv: true,
        nullable: true, nullLabel: '既定の目標を使う',
        desc: '目標を別の値にしたいときだけ使う。既定は「未設定」（空）で、そのときは上の「反射の目標の平均動脈圧」が目標になる。未設定に戻すと、また上の値を使う。' }
    ] },

    // ── 13. 補助循環 ────────────────────────────────
    { name: '補助循環', open: false, items: [
      { key: 'ecmo', lab: '静脈脱血・動脈送血の流量', unit: 'L/分', min: 0, max: 6, step: 0.1, d: 1,
        desc: '静脈から抜いて動脈へ戻す流量。左室の後負荷が上がる。', help: '体外式膜型人工肺' },
      { key: 'lvad', lab: '左室脱血の流量', unit: 'L/分', min: 0, max: 6, step: 0.1, d: 1,
        desc: '左室から抜いて動脈へ戻す流量。左室の負担を直接減らす。', help: '左室補助人工心臓' },
      { key: 'iabp', lab: 'バルーンパンピングの強さ', unit: '%', min: 0, max: 100, step: 10, d: 0, k: 100,
        desc: '0 でなし、100 で 1 拍ごと。拡張期に膨らみ、収縮の直前にしぼむ。', help: '大動脈内バルーンパンピング' },
      { key: 'iabpVol', lab: 'バルーンの容量', unit: 'mL', min: 20, max: 50, step: 1, d: 0, adv: true, desc: 'バルーンがふくらんだときの体積。' },
      { key: 'iabpRise', lab: 'バルーンの開閉にかかる時間', unit: '秒', min: 0.02, max: 0.15, step: 0.01, d: 2, adv: true, desc: '膨らむ・しぼむのにかかる時間。' }
    ] }
  ];

  // 酸素の入力（計算のつまみ sim.p ではなく、HemoO2 に渡す入力）
  C.oxygenKnobs = [
    { key: 'hb', lab: 'ヘモグロビン', unit: 'g/dL', min: 3, max: 18, step: 0.1, d: 1,
      desc: '血液 1 dL に含まれるヘモグロビンの量。酸素含量をほぼ決める。', help: '動脈血酸素含量' },
    { key: 'sao2', lab: '動脈血酸素飽和度', unit: '%', min: 60, max: 100, step: 1, d: 0,
      desc: '動脈血のヘモグロビンのうち酸素と結びついている割合。', help: '酸素解離曲線' },
    { key: 'vo2', lab: '酸素の需要', unit: 'mL/分', min: 80, max: 800, step: 10, d: 0,
      desc: '組織が必要とする 1 分あたりの酸素の量。発熱・ふるえで増え、麻酔で減る。', help: '酸素消費量' }
  ];

  return C;
}));
