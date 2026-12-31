// 介入（js/content/interventions.js）
// 形は CONTRACT_CONTENT.md 4 章のとおり。値はすべて計算の内部の単位（sim.p のキー）。
// 文献で確認できた「どの要素がどちらへ動くか」だけを入れ、確認できていないものは assumptions に「モデルの仮定」と書く。
// 用量との対応はない（強さの 3 段階は、この模型の中での大小にすぎない）。
(function (root, factory) {
  root.HemoContent = root.HemoContent || {};
  factory(root.HemoContent);
  if (typeof module === 'object' && module.exports) module.exports = root.HemoContent;
}(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const NO_DOSE = '強さの 3 段階は、このモデルの中での大小です。用量との対応はありません。';
  const NO_AMOUNT = 'ここでの量はこのモデルの中での量です。実際の投与量や手技の量との対応はありません。';

  C.interventions = [

    // ── 昇圧薬 ─────────────────────────────────────
    { id: 'phenylephrine', group: '昇圧薬', name: 'フェニレフリン', kind: 'toggle',
      summary: '動脈を締めて血圧を上げる。心拍出量は、前負荷に依存しているかどうかで増減が分かれる。',
      acts: [{ on: '後負荷', dir: 'up' }, { on: '静脈の容量', dir: 'down' }],
      levels: [
        { label: '少', mul: { ras: 1.12 }, add: { vu: -150 } },
        { label: '中', mul: { ras: 1.25 }, add: { vu: -250 } },
        { label: '多', mul: { ras: 1.42 }, add: { vu: -380 } }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['rebet2016', 'cannesson2012'],
      assumptions: ['強さの 3 段階は、基準（無呼吸・反射なし、平均動脈圧 88.6 mmHg）の上で平均動脈圧が 少 ＋13・中 ＋24・多 ＋38 mmHg 上がる大きさに合わせてある。報告されている昇圧の大きさ（ノルアドレナリンで平均動脈圧を 20 mmHg 上げた：Maas 2013）を「中」の目安にした。血管が広がった病態の上では、「中」〜「多」で平均動脈圧が 70〜85 mmHg に戻る（麻酔導入の深い段 59 → 78〜85、アナフィラキシーの重い段 54 → 73〜78 mmHg）。',
        '静脈を締める作用の大きさは、この模型の中で決めたモデルの仮定（ヒトでの平均体血管充満圧の実測は確認できていない）。',
        '静脈を締める大きさは、文献のふるまい（前負荷に依存しない状態では心拍出量が下がり、依存する状態では下がらない）が出るところに合わせた。',
        '機序の内訳は文献と違う。文献（Rebet 2016）では 1 回拍出量も下がるが、このモデルでは静脈を締める作用が後負荷の増加に勝つので、1 回拍出量はむしろ増え（陽圧換気・反射 0.35 の基準に「中」を入れて 72.3 → 75.4 mL）、拡張末期容量も増える（121 → 130 mL）。心拍出量が下がるのは圧受容器反射による徐脈のためで（心拍数 71 → 66/分）、反射の利得を 0 にすると心拍出量は下がらない。'] },

    { id: 'ephedrine', group: '昇圧薬', name: 'エフェドリン', kind: 'toggle',
      summary: '動脈を締めるとともに、心拍数と収縮性も上げる。',
      acts: [{ on: '後負荷', dir: 'up' }, { on: '収縮性', dir: 'up' }, { on: '心拍数', dir: 'up' }],
      levels: [
        { label: '少', mul: { ras: 1.08, eesLv: 1.06, eesRv: 1.06, hr: 1.06 }, add: {} },
        { label: '中', mul: { ras: 1.16, eesLv: 1.12, eesRv: 1.12, hr: 1.1 }, add: { vu: -80 } },
        { label: '多', mul: { ras: 1.25, eesLv: 1.18, eesRv: 1.18, hr: 1.15 }, add: { vu: -150 } }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['bada2012', 'munch2014'],
      assumptions: ['エフェドリンが静脈・前負荷・心拍出量をどちらへ動かすかを測ったヒトのデータは、文献確認で見つからなかった。ここでの設定は、α と β の両方に働くという一般的な薬理からのモデルの仮定。',
        '強さの 3 段階は、基準の上で平均動脈圧が 少 ＋9・中 ＋21・多 ＋35 mmHg 上がる大きさに合わせてある。',
        '心拍数も上げる薬。心拍数だけを上げたときの心拍出量の増え方は、このモデルでは、心房ペーシングの実測（変化なし）より大きく、迷走神経を遮断する薬の実測とはおおよそ合う（限界の一覧「心拍数を上げると、心拍出量が大きく増えます（何が違うか）」と、続く 2 項目を参照）。'] },

    { id: 'norepinephrine', group: '昇圧薬', name: 'ノルアドレナリン', kind: 'toggle',
      summary: '動脈を締め、静脈も締めて充満圧を上げる。心拍出量が増えるか減るかは前負荷への依存で分かれる。',
      acts: [{ on: '後負荷', dir: 'up' }, { on: '静脈の容量', dir: 'down' }, { on: '収縮性', dir: 'up' }],
      levels: [
        { label: '少', mul: { ras: 1.1, eesLv: 1.05, eesRv: 1.05, rap: 1.05, rvs: 1.1 }, add: { vu: -200 } },
        { label: '中', mul: { ras: 1.2, eesLv: 1.1, eesRv: 1.1, rap: 1.1, rvs: 1.2 }, add: { vu: -350 } },
        { label: '多', mul: { ras: 1.35, eesLv: 1.2, eesRv: 1.2, rap: 1.1, rvs: 1.3 }, add: { vu: -500 } }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['persichini2012', 'maas2013', 'evans2021'],
      assumptions: ['強さの 3 段階は、基準（無呼吸・反射なし、平均動脈圧 88.6 mmHg）の上で平均動脈圧が 少 ＋13・中 ＋25・多 ＋42 mmHg 上がる大きさに合わせてある（麻酔導入の深い段では 59 → 78〜85、敗血症の輸液の前では 68 → 78〜83 mmHg に戻る。「中」の目安は、ノルアドレナリンで平均動脈圧を 20 mmHg 上げた報告：Maas 2013）。',
        '静脈側への作用は 2 つ入れてある。無負荷血液量を減らす（静脈を締めて平均体血管充満圧を上げる）ことと、静脈側の抵抗を 1.1〜1.3 倍にすること。静脈還流抵抗も上がるので、充満圧の上昇ほどには還流は増えない（Maas 2013・Persichini 2012 の指摘に合わせた設定。大きさそのものはモデルの仮定）。',
        '収縮性への作用の大きさはモデルの仮定。'] },

    { id: 'epinephrine', group: '昇圧薬', name: 'アドレナリン', kind: 'toggle',
      summary: '収縮性と心拍数を強く上げる。量が増えると動脈も締まる。',
      acts: [{ on: '収縮性', dir: 'up' }, { on: '心拍数', dir: 'up' }, { on: '後負荷', dir: 'up' }, { on: '静脈の容量', dir: 'down' }],
      levels: [
        { label: '少', mul: { eesLv: 1.15, eesRv: 1.15, hr: 1.08, ras: 0.95, relax: 0.92 }, add: { vu: -120 } },
        { label: '中', mul: { eesLv: 1.25, eesRv: 1.25, hr: 1.15, ras: 1.0, relax: 0.9 }, add: { vu: -180 } },
        { label: '多', mul: { eesLv: 1.4, eesRv: 1.4, hr: 1.22, ras: 1.08, relax: 0.9 }, add: { vu: -300 } }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['bada2012', 'munch2014'],
      assumptions: ['要素ごとの大きさを測った文献は確認していない。量が少ないときは β の作用が、多いときは α の作用が目立つという一般的な薬理からのモデルの仮定。',
        '強さの 3 段階は、基準の上で平均動脈圧が 少 ＋8・中 ＋20・多 ＋38 mmHg 上がる大きさに合わせてある。心拍出量は 5.3 → 6.1／6.5／7.1 L/分 と増える。',
        '心拍数も上げる薬。心拍数だけを上げたときの心拍出量の増え方は、このモデルでは、心房ペーシングの実測（変化なし）より大きく、迷走神経を遮断する薬の実測とはおおよそ合う（限界の一覧「心拍数を上げると、心拍出量が大きく増えます（何が違うか）」と、続く 2 項目を参照）。'] },

    { id: 'vasopressin', group: '昇圧薬', name: 'バソプレシン', kind: 'toggle',
      summary: '動脈を締めて血圧を上げる。収縮性や心拍数は上げない。',
      acts: [{ on: '後負荷', dir: 'up' }],
      levels: [
        { label: '少', mul: { ras: 1.12 }, add: {} },
        { label: '中', mul: { ras: 1.3 }, add: {} },
        { label: '多', mul: { ras: 1.5 }, add: {} }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['russell2008'],
      assumptions: ['「動脈抵抗を上げる」という記述そのものも、ここに挙げた出典が示したものではない（出典は低用量バソプレシンの位置づけについての報告）。一般的な薬理からのモデルの仮定。',
        '静脈系・肺血管・収縮性への作用を要素別に調べた文献は確認できなかった。ここでは動脈抵抗だけを上げるモデルの仮定にしている。',
        '強さの 3 段階は、基準の上で平均動脈圧が 少 ＋7・中 ＋18・多 ＋29 mmHg 上がる大きさに合わせてある（ほかの昇圧薬よりやや控えめにしてある。心拍数と収縮性を上げないので、平均動脈圧が上がるぶん心拍出量はわずかに下がる：5.3 → 4.9 L/分）。'] },

    // ── 強心薬 ─────────────────────────────────────
    { id: 'dobutamine', group: '強心薬', name: 'ドブタミン', kind: 'toggle',
      summary: '収縮性と心拍数を上げる。動脈圧の上がり方はミルリノンより大きい。',
      acts: [{ on: '収縮性', dir: 'up' }, { on: '心拍数', dir: 'up' }],
      levels: [
        { label: '少', mul: { eesLv: 1.15, eesRv: 1.15, hr: 1.06, relax: 0.95 }, add: {} },
        { label: '中', mul: { eesLv: 1.3, eesRv: 1.3, hr: 1.12, relax: 0.9, rap: 0.92 }, add: {} },
        { label: '多', mul: { eesLv: 1.5, eesRv: 1.5, hr: 1.2, relax: 0.88, rap: 0.88 }, add: {} }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['feneck2001', 'bada2012', 'munch2014'],
      assumptions: ['弛緩を速める作用と肺血管抵抗への作用の大きさはモデルの仮定。',
        '心拍数も上げる薬。心拍数だけを上げたときの心拍出量の増え方は、このモデルでは、心房ペーシングの実測（変化なし）より大きく、迷走神経を遮断する薬の実測とはおおよそ合う（限界の一覧「心拍数を上げると、心拍出量が大きく増えます（何が違うか）」と、続く 2 項目を参照）。'] },

    { id: 'milrinone', group: '強心薬', name: 'ミルリノン', kind: 'toggle',
      summary: '収縮性を上げながら、動脈と肺血管を広げる。充満圧（楔入圧）の下がり方が大きい。',
      acts: [{ on: '収縮性', dir: 'up' }, { on: '後負荷', dir: 'down' }, { on: '肺血管抵抗', dir: 'down' }, { on: '静脈の容量', dir: 'up' }],
      levels: [
        { label: '少', mul: { eesLv: 1.15, eesRv: 1.15, ras: 0.9, rap: 0.85, relax: 0.92 }, add: { vu: 150 } },
        { label: '中', mul: { eesLv: 1.3, eesRv: 1.3, ras: 0.8, rap: 0.75, relax: 0.88 }, add: { vu: 300 } },
        { label: '多', mul: { eesLv: 1.45, eesRv: 1.45, ras: 0.7, rap: 0.65, relax: 0.85 }, add: { vu: 450 } }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['feneck2001'],
      assumptions: ['楔入圧が下がる機序を、静脈の拡張と肺血管抵抗の低下に割り振ったのはモデルの仮定。',
        '強さの 3 段階は、基準（無呼吸・反射なし、平均動脈圧 88.6 mmHg・心拍出量 5.32 L/分・中心静脈圧 3.1 mmHg・左房圧 8.0 mmHg）の上で平均動脈圧が 少 −8.7・中 −20.1・多 −33.0 mmHg 下がる大きさ。心拍出量は 5.32／5.10／4.67 L/分、中心静脈圧は 1.8／0.8／0.0 mmHg、左房圧は 5.7／3.7／2.0 mmHg へ下がる。「収縮性を上げながら充満圧を下げる」という形が、この並びに出ている。',
        '基準は圧受容器反射を切ってあるので（反射の利得 0）、血圧の低下を打ち消すものが無く、下がり方が大きく出る。反射の利得を 1 にすると、「多」での平均動脈圧の低下は −33 → −6 mmHg に収まる（反射で心拍数が 70 → 90/分 に上がる）。'] },

    // ── 血管拡張薬 ─────────────────────────────────
    { id: 'nitroglycerin', group: '血管拡張薬', name: 'ニトログリセリン', kind: 'toggle',
      summary: '主に静脈を広げて充満圧を下げる。血管の硬さは変えずに、ためられる量を増やす。',
      acts: [{ on: '静脈の容量', dir: 'up' }, { on: '前負荷', dir: 'down' }, { on: '後負荷', dir: 'down' }],
      levels: [
        { label: '少', mul: { ras: 0.97, rap: 0.94 }, add: { vu: 230 } },
        { label: '中', mul: { ras: 0.94, rap: 0.90 }, add: { vu: 420 } },
        { label: '多', mul: { ras: 0.90, rap: 0.87 }, add: { vu: 620 } }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['ogilvie1991'],
      assumptions: ['動脈抵抗と肺血管抵抗の下げ幅はモデルの仮定（文献は静脈側の容量の増加を示したもの）。',
        '強さの 3 段階は、基準（無呼吸・反射なし、平均動脈圧 88.6 mmHg・心拍出量 5.32 L/分・中心静脈圧 3.1 mmHg・左房圧 8.0 mmHg）の上で、平均動脈圧が 少 −10.9・中 −22.3・多 −37.0 mmHg 下がる大きさに合わせてある。そのとき心拍出量は 4.85／4.31／3.51 L/分、中心静脈圧は 1.5／0.4／−0.5 mmHg、左房圧は 5.1／2.9／0.9 mmHg。',
        '「主に静脈を広げる」という性格は、同じだけ血圧を下げたときの充満圧の下がり方で見る。平均動脈圧をほぼ同じだけ（−25 mmHg 前後）下げたとき、この薬（「中」）は中心静脈圧が 2.7 mmHg・左房圧が 5.1 mmHg 下がるのに対し、ニカルジピン（「多」）は中心静脈圧が 0.2 mmHg 上がり左房圧は 1.0 mmHg しか下がらない。',
        '基準は圧受容器反射を切ってあるので（反射の利得 0）、血圧の低下を打ち消すものが無く、下がり方が大きく出る。反射の利得を 1 にすると、「多」での平均動脈圧の低下は −37 → −6 mmHg に収まる（反射で心拍数が 70 → 91/分 に上がる）。'] },

    { id: 'nicardipine', group: '血管拡張薬', name: 'ニカルジピン', kind: 'toggle',
      summary: '動脈を広げて血圧と体血管抵抗を下げる。心拍出量はむしろ増えることがある。',
      acts: [{ on: '後負荷', dir: 'down' }],
      levels: [
        { label: '少', mul: { ras: 0.88 }, add: {} },
        { label: '中', mul: { ras: 0.75, cas: 1.05 }, add: {} },
        { label: '多', mul: { ras: 0.62, cas: 1.1 }, add: {} }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['ryman1986'],
      assumptions: ['静脈容量・収縮性への作用を要素別に調べた文献は確認できなかった。動脈側だけを広げるモデルの仮定にしている。',
        '強さの 3 段階は、基準（無呼吸・反射なし、平均動脈圧 88.6 mmHg・心拍出量 5.32 L/分）の上で平均動脈圧が 少 −7.5・中 −16.1・多 −25.1 mmHg 下がる大きさ。心拍出量はむしろ 5.41／5.52／5.64 L/分 とわずかに増え、中心静脈圧（3.2／3.2／3.3 mmHg）はほとんど動かず、左房圧は 7.8／7.4／7.0 mmHg と少し下がるだけ。動脈側だけを広げる薬の形が、この数値の並びに出ている。',
        '基準は圧受容器反射を切ってあるので（反射の利得 0）、血圧の低下を打ち消すものが無く、下がり方が大きく出る。反射の利得を 1 にすると、「多」での平均動脈圧の低下は −25 → −5 mmHg に収まる（反射で心拍数が 70 → 86/分 に上がる）。'] },

    // ── 心拍数 ─────────────────────────────────────
    { id: 'betablocker', group: '心拍数', name: 'β遮断薬', kind: 'toggle',
      summary: '心拍数を下げる。収縮性も下がる。',
      acts: [{ on: '心拍数', dir: 'down' }, { on: '収縮性', dir: 'down' }],
      levels: [
        { label: '少', mul: { hr: 0.9, eesLv: 0.92, eesRv: 0.92 }, add: {} },
        { label: '中', mul: { hr: 0.8, eesLv: 0.85, eesRv: 0.85 }, add: {} },
        { label: '多', mul: { hr: 0.7, eesLv: 0.75, eesRv: 0.75 }, add: {} }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['morelli2013'],
      assumptions: ['出典は「敗血症性ショックで心拍数を下げると 1 回拍出量係数が増えた例がある」という報告で、収縮性が下がることを直接示したものではない。収縮性の低下はモデルの仮定。'] },

    { id: 'atropine', group: '心拍数', name: 'アトロピン', kind: 'toggle',
      summary: '迷走神経の働きを抑えて心拍数を上げる。',
      acts: [{ on: '心拍数', dir: 'up' }],
      levels: [
        { label: '少', mul: { hr: 1.12 }, add: {}, cap: { hr: 110 } },
        { label: '中', mul: { hr: 1.25 }, add: {}, cap: { hr: 110 } },
        { label: '多', mul: { hr: 1.4 }, add: {}, cap: { hr: 110 } }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['bada2012', 'munch2014', 'rokamp2014', 'kelbaek1991'],
      assumptions: ['心拍数だけを上げるモデルの仮定（要素別の文献は確認していない）。',
        'どの段でも、心拍数のつまみを 110/分 より上へは上げない（上限）。すでにつまみが 110/分 より上の段（頻脈の段など）では、アトロピンを足しても心拍数は変わらない。いっぽう、圧受容器反射で 110/分 を超えているだけの段では、つまみは 110/分 より下にあるので、アトロピンでさらに上がる（敗血症の輸液の前で 123 → 「中」154/分。反射の倍率が、上がったつまみの値にそのまま掛かるためで、このモデルの限界）。迷走神経を外しても固有の歩調取りの速さより上には行かない、という性質を表すモデルの仮定で、110 という数値そのものは文献で裏づけていない（未確認）。なお上限がかかるのはつまみの値で、圧受容器反射の上乗せはこの上限の外側にあるので、反射のある病態では表示の心拍数が 110/分 を超えることがある。',
        'ヒトでは、迷走神経を遮断する薬で心拍数を上げると心拍出量は増える（グリコピロレートで 56 → 114/分 にすると 5.6 → 8.0 L/分：Rokamp 2014。アトロピンで 67 → 114/分 にすると 4.05 → 5.17 L/分：Kelbaek 1991）。このモデルに同じ心拍数の組を当てたときの増え方（＋31〜42% と ＋19〜26%。小さいほうが反射 1）は、これとおおよそ合う。いっぽう、心房ペーシングでは心拍出量は変わらない（Bada 2012）ので、「心拍数だけ」の効果としては大きめに出ている（限界の一覧「心拍数を上げると、心拍出量が大きく増えます（何が違うか）」と、続く 2 項目を参照）。'] },

    // ── 肺血管 ─────────────────────────────────────
    { id: 'inhaled-no', group: '肺血管', name: '吸入一酸化窒素', kind: 'toggle',
      summary: '換気されている肺の血管を選んで広げ、肺血管抵抗を下げる。',
      acts: [{ on: '肺血管抵抗', dir: 'down' }],
      levels: [
        { label: '少', mul: { rap: 0.88 }, add: {} },
        { label: '中', mul: { rap: 0.75 }, add: {} },
        { label: '多', mul: { rap: 0.65 }, add: {} }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['creaghbrown2009'],
      assumptions: ['酸素化が良くなる効果（換気と血流の対応が良くなること）は、このモデルでは表せない。下げ幅はモデルの仮定。'] },

    // ── 輸液・血液 ─────────────────────────────────
    { id: 'fluid250', group: '輸液・血液', name: '輸液 250 mL', kind: 'bolus',
      summary: '全血液量を 250 mL 増やす。負荷血液量が増え、静脈還流平面が上がる。',
      acts: [{ on: '前負荷', dir: 'up' }],
      apply: { add: { tbv: 250 }, plasma: true },
      caution: '入れた液は全部血管内に残るものとして計算します。',
      sources: ['magder2016'],
      assumptions: ['血管内にとどまる割合は 100% としている（膠質・晶質の違いや血管外への移動は表せない）。',
        '赤血球を含まない液なので、全血液量が増えたぶんヘモグロビン濃度が逆比例で薄まる（基準で 14 → 13.3 g/dL）。赤血球の量そのものは変えていない。'] },

    { id: 'fluid500', group: '輸液・血液', name: '輸液 500 mL', kind: 'bolus',
      summary: '全血液量を 500 mL 増やす。',
      acts: [{ on: '前負荷', dir: 'up' }],
      apply: { add: { tbv: 500 }, plasma: true },
      caution: '入れた液は全部血管内に残るものとして計算します。',
      sources: ['magder2016'],
      assumptions: ['血管内にとどまる割合は 100% としている。',
        '赤血球を含まない液なので、全血液量が増えたぶんヘモグロビン濃度が逆比例で薄まる（基準で 14 → 12.7 g/dL）。前負荷が増えて流量は上がるのに、酸素運搬量の増え方はそれより小さくなる。'] },

    { id: 'transfuse', group: '輸液・血液', name: '輸血 1 単位ぶん', kind: 'bolus',
      summary: '全血液量を 280 mL 増やし、ヘモグロビンも上げる。酸素運搬量が増える。',
      acts: [{ on: '前負荷', dir: 'up' }],
      apply: { add: { tbv: 280 }, o2: { add: { hb: 1 } } },
      caution: '輸血を始める目安（閾値）はこのアプリでは示しません。酸素運搬量と需給の関係を見るためのものです。',
      sources: ['weiskopf1998', 'lieberman2000', 'ronco1993'],
      assumptions: ['1 単位でヘモグロビンが 1 g/dL 上がるという対応はモデルの仮定（文献で確認していない）。',
        '輸液・利尿と違って、ここでは濃度を薄める計算（全血液量の比でヘモグロビンを割り戻す扱い）はしていない。赤血球を含む液なので、量と濃度の両方が同時に増えるという扱いにしてある。基準（全血液量 5000 mL・14 g/dL）に 1 単位を入れると 5280 mL・15 g/dL になり、赤血球の量としては 1.06 倍の血液量に 1.07 倍の濃度を掛けた形になる。つまりこの模型の 1 単位は、量のわりに濃い（約 1.13 倍の赤血球を加えた）勘定で、実際の濃厚赤血球より濃度を上げる向きに寄っている。'] },

    { id: 'bleed250', group: '輸液・血液', name: '出血 250 mL', kind: 'bolus',
      summary: '全血液量を 250 mL 減らす。',
      acts: [{ on: '前負荷', dir: 'down' }],
      apply: { add: { tbv: -250 } },
      caution: NO_AMOUNT,
      sources: ['convertino2015'],
      assumptions: ['失われる量だけを減らしている（凝固・体液の移動は入っていない）。'] },

    { id: 'bleed500', group: '輸液・血液', name: '出血 500 mL', kind: 'bolus',
      summary: '全血液量を 500 mL 減らす。',
      acts: [{ on: '前負荷', dir: 'down' }],
      apply: { add: { tbv: -500 } },
      caution: NO_AMOUNT,
      sources: ['convertino2015'],
      assumptions: ['失われる量だけを減らしている。'] },

    { id: 'diuresis', group: '輸液・血液', name: '利尿（300 mL ぶん）', kind: 'bolus',
      summary: '全血液量を 300 mL 減らす。充満圧が下がる。',
      acts: [{ on: '前負荷', dir: 'down' }],
      apply: { add: { tbv: -300 }, plasma: true },
      caution: NO_AMOUNT,
      sources: ['magder2016'],
      assumptions: ['尿として出る量を血液量の減少に置き換えたモデルの仮定（電解質や時間経過は表せない）。',
        '赤血球を含まない液が出ていくので、全血液量が減ったぶんヘモグロビン濃度が濃くなる（基準で 14 → 14.9 g/dL）。'] },

    // ── 体位・手技 ─────────────────────────────────
    { id: 'legraise', group: '体位・手技', name: '下肢挙上', kind: 'toggle',
      summary: '下肢の静脈にたまった血液を胸へ戻す。無負荷血液量が減り、負荷血液量が増える。',
      acts: [{ on: '前負荷', dir: 'up' }, { on: '静脈の容量', dir: 'down' }],
      levels: [
        { label: '少', mul: {}, add: { vu: -150 } },
        { label: '中', mul: {}, add: { vu: -300 } },
        { label: '多', mul: {}, add: { vu: -450 } }
      ],
      defaultLevel: 1,
      caution: '戻る量は人によって大きく違います。ここでの 3 段階は模型の中の大小です。',
      sources: ['persichini2012', 'fougeres2010'],
      assumptions: ['戻る血液の量はモデルの仮定（体位による静水圧そのものは計算に入っていない）。'] },

    { id: 'trendelenburg', group: '体位・手技', name: '頭低位', kind: 'toggle',
      summary: '下半身の血液が胸へ移る。下肢挙上と同じ向きに働く。',
      acts: [{ on: '前負荷', dir: 'up' }, { on: '静脈の容量', dir: 'down' }],
      levels: [
        { label: '少', mul: {}, add: { vu: -120 } },
        { label: '中', mul: {}, add: { vu: -250 } },
        { label: '多', mul: {}, add: { vu: -380 } }
      ],
      defaultLevel: 1,
      caution: NO_DOSE,
      sources: ['maas2009'],
      assumptions: ['体位による静水圧の分布は計算に入れていない。無負荷血液量の減少として近似したモデルの仮定。'] },

    { id: 'peep-up', group: '体位・手技', name: 'PEEP を 3 cmH₂O 上げる', kind: 'bolus',
      summary: '呼気終末の圧を上げる。胸腔内圧が上がり、静脈還流が減る。',
      acts: [{ on: '前負荷', dir: 'down' }, { on: '肺血管抵抗', dir: 'up' }],
      apply: { add: { peepCm: 3 } },
      caution: '1 回押すごとに 3 cmH₂O 上がります。上限は 24 cmH₂O です。',
      sources: ['jellinek2000', 'berger2016', 'fougeres2010'],
      assumptions: ['肺が開くこと（酸素化の改善）はこのモデルでは表せない。'] },

    { id: 'peep-down', group: '体位・手技', name: 'PEEP を 3 cmH₂O 下げる', kind: 'bolus',
      summary: '呼気終末の圧を下げる。胸腔内圧が下がり、静脈還流が増える。',
      acts: [{ on: '前負荷', dir: 'up' }, { on: '肺血管抵抗', dir: 'down' }],
      apply: { add: { peepCm: -3 } },
      caution: '1 回押すごとに 3 cmH₂O 下がります。0 より下げることはできません。',
      sources: ['jellinek2000', 'berger2016'],
      assumptions: ['肺が閉じること（酸素化の悪化）はこのモデルでは表せない。'] },

    { id: 'disconnect', group: '体位・手技', name: '回路を外す', kind: 'toggle',
      summary: '送気を止め、PEEP を 0 にする。胸腔内圧が下がって静脈還流が増える。',
      acts: [{ on: '前負荷', dir: 'up' }],
      levels: [{ label: '外す', mul: {}, add: { disconnect: 1 } }],
      defaultLevel: 0,
      caution: '換気が止まるので、実際には酸素化と換気が悪くなります。このモデルでは循環への効果だけを示します。',
      sources: ['jellinek2000'],
      assumptions: ['酸素化・二酸化炭素の変化は表せない。'] },

    { id: 'pericardiocentesis', group: '体位・手技', name: '心嚢液を 100 mL 抜く', kind: 'bolus',
      summary: '心嚢液を減らす。心膜からの圧迫が軽くなり、充満が戻る。',
      acts: [{ on: '前負荷', dir: 'up' }],
      apply: { add: { effusion: -100 }, min: { effusion: 0 } },
      caution: '抜ける量は心嚢液の残りまでです（0 mL で止まります）。心嚢液が無い状態で押しても何も起きません。この量はモデルの中の量で、実際の手技の量との対応はありません。',
      sources: ['adler2015', 'kearns2018'],
      assumptions: ['抜いた量と圧の関係は心膜の圧容積関係に従う（実際の手技の手順は表していない）。'] },

    { id: 'cardioversion', group: '体位・手技', name: '洞調律に戻す', kind: 'bolus',
      summary: '心房細動を洞調律に戻す。心房収縮が戻り、拍の間隔がそろう。',
      acts: [{ on: '前負荷', dir: 'up' }],
      apply: { set: { rhythm: 'sinus' } },
      caution: '調律を切り替えるだけです。実際の手技（成功率・再発・抗凝固）との対応はありません。',
      sources: ['bonow1983', 'clark1997'],
      assumptions: ['電気ショックそのもの（成功率や再発）は表せない。調律を切り替えるだけ。'] },

    // ── 補助循環 ───────────────────────────────────
    { id: 'iabp', group: '補助循環', name: '大動脈内バルーンパンピング', kind: 'toggle',
      summary: '拡張期に膨らんで冠灌流を助け、収縮の直前にしぼんで後負荷を下げる。',
      acts: [{ on: '後負荷', dir: 'down' }],
      levels: [
        { label: '少', mul: {}, add: { iabp: 0.4 } },
        { label: '中', mul: {}, add: { iabp: 0.7 } },
        { label: '多（1 拍ごと）', mul: {}, add: { iabp: 1 } }
      ],
      defaultLevel: 2,
      caution: '心電図との同期のずれ（タイミングの不適合）は表せません。',
      sources: ['parissis2016', 'kawaguchi1999', 'hoffman2014'],
      assumptions: ['心拍出量の増え方（総説では 0.5〜1.0 L/分）は二次資料の記述。このモデルでの増え方はそれより小さい。'] },

    { id: 'va-ecmo', group: '補助循環', name: '静脈脱血・動脈送血', kind: 'toggle',
      summary: '静脈から抜いて動脈へ戻す。全身の流量は増えるが、左室の後負荷は上がる。',
      acts: [{ on: '後負荷', dir: 'up' }],
      levels: [
        { label: '少（2 L/分）', mul: {}, add: { ecmo: 2 } },
        { label: '中（3 L/分）', mul: {}, add: { ecmo: 3 } },
        { label: '多（4 L/分）', mul: {}, add: { ecmo: 4 } }
      ],
      defaultLevel: 1,
      caution: '送血する場所（大腿か中枢か）による違いは表せません。',
      sources: ['burkhoff2015', 'sakamoto2015', 'ostadal2018', 'bastos2020'],
      assumptions: ['回路の酸素化の効果は入っていない（循環への働きだけを示す）。',
        '基準（健康な心臓）の上で流量を足すと、平均動脈圧が上がりすぎる（4 L/分 で 135 mmHg）。体血管抵抗が流量で変わらないためで、送血の量そのものは実際の設定の範囲。病態（心拍出量の低い状態）の上で使うことを想定している。',
        '送血が左室の後負荷を上げ、大動脈弁の開放を妨げて自己の 1 回拍出量を減らすこと自体は、圧容積の総説でも述べられている（Bastos 2020）。ただしこのモデルでは、送血で左室の後負荷が上がっても左房圧の上がり方が小さい。左心不全（収縮不全）の中くらいの段に 4 L/分 を足すと、平均動脈圧は 87 → 94 mmHg へ上がり、左室の 1 回拍出量は 57 → 43 mL へ減り、拡張末期容量は 162 → 168 mL へ増えるが、左房圧は 21.0 → 21.5 mmHg とほとんど動かない（重い段では 32.5 → 34.3 mmHg と 2 mmHg ほど上がるだけ）。臨床で問題になる「左室が張って楔入圧が上がり、脱血（ベント）が要る」という大きさは、このモデルでは出ない。同じ病態に左室脱血を 4 L/分 当てると左房圧は 21.0 → 14.0 mmHg と下がるので、2 つを並べて「どちらが左室の負担を減らすか」を見る使い方はできる。'] },

    { id: 'lvad', group: '補助循環', name: '左室脱血', kind: 'toggle',
      summary: '左室から抜いて動脈へ戻す。左室の仕事量を直接減らす。',
      acts: [{ on: '前負荷', dir: 'down' }],
      levels: [
        { label: '少（2 L/分）', mul: {}, add: { lvad: 2 } },
        { label: '中（3 L/分）', mul: {}, add: { lvad: 3 } },
        { label: '多（4 L/分）', mul: {}, add: { lvad: 4 } }
      ],
      defaultLevel: 1,
      caution: '抜きすぎると左室がつぶれます（警告が出ます）。',
      sources: ['kakino2017', 'kawashima2011', 'burkhoff2015'],
      assumptions: ['装置の種類（軸流・遠心）による違いは表せない。'] }
  ];

  return C;
}));
