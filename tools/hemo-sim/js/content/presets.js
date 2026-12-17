// 病態（js/content/presets.js）
// 形は CONTRACT_CONTENT.md 3 章のとおり。set の値はすべて計算の内部の単位（sim.p のキー）。
//
// 当て方（js/content/apply.js と同じ）：すべて基準に戻してから set → vent → o2 → mods。
// 反射の利得も例外にしないので、**すべての段階で set.reflex を明示する**（反射なしなら 0 と書く）。
// 各段階は、この当て方で Node で実際に走らせ、落ち着いたあとの数値を確かめて合わせた。
// 合わせ込みの表は scratchpad の lab/content/presets-table.md にある。
//
// 任意の項目 monotone: [{ key, dir }] は「段階が進むほど、この指標はこの向きへ動く」という宣言。
// テスト（test/content.test.js）が確かめる。画面は無視してよい。
(function (root, factory) {
  root.HemoContent = root.HemoContent || {};
  factory(root.HemoContent);
  if (typeof module === 'object' && module.exports) module.exports = root.HemoContent;
}(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const VENT_PPV = { vent: 'ppv', peepCm: 5, vt: 500, rr: 12 };
  const VENT_SPONT = { vent: 'spont', peepCm: 0, vt: 500, rr: 14 };
  const VENT_NONE = { vent: 'none', peepCm: 0 };

  C.presets = [

    // ── 基準 ───────────────────────────────────────
    { id: 'normal', group: '基準', name: '基準（正常）',
      summary: '70 kg の成人の、落ち着いた状態。ほかの病態は、いったんこの状態に戻してから当てる。',
      levels: [
        { label: '無呼吸', note: '胸腔内圧が動かないので、循環平衡の関係がいちばん見やすい。', set: { reflex: 0 }, vent: VENT_NONE },
        { label: '自発呼吸', note: '吸気で胸腔内圧が下がり、静脈還流がわずかに増える。', set: { reflex: 0 }, vent: VENT_SPONT },
        { label: '陽圧換気', note: '吸気で胸腔内圧が上がり、1 回拍出量が呼吸に合わせて揺れる。', set: { reflex: 0 }, vent: VENT_PPV }
      ],
      defaultLevel: 0,
      expect: [],
      look: [{ view: 'eq3d', text: '平衡点が、静脈還流平面と統合心拍出量曲線の交わるところにあることを確かめる。' },
        { view: 'lv-loop', text: '圧容積ループの四隅（僧帽弁が閉じる・大動脈弁が開く・閉じる・僧帽弁が開く）を確かめる。' }],
      sources: ['lang2015', 'humbert2022', 'chantler2008'],
      assumptions: ['体格は身長 170 cm・体重 70 kg・体表面積 1.82 m² を基準にしている。',
        '反射の利得は 0（反射なし）にしてある。基準では平均動脈圧が反射の目標とほぼ同じなので、反射を 1 にしても数値はほとんど変わらない（自発呼吸で平均動脈圧 90.4 → 90.7 mmHg）。'] },

    // ── 循環血液量 ─────────────────────────────────
    { id: 'hemorrhage', group: '循環血液量', name: '出血',
      summary: '血液が失われて全血液量が減る。負荷血液量が減るぶん、静脈還流平面が下がる。',
      levels: [
        { label: '軽い（約 400 mL）', note: '反射が残っていれば血圧の低下は小さい。脈圧変動が先に動く。',
          set: { tbv: 4600, reflex: 0.35 }, vent: VENT_PPV },
        { label: '中くらい（約 800 mL）', note: '中心静脈圧が下がり、脈圧変動が 13% を超える。',
          set: { tbv: 4200, reflex: 0.35 }, vent: VENT_PPV, o2: { hb: 11 } },
        { label: '重い（約 1100 mL）', note: '反射が残っていても血圧を保てない。酸素摂取率が上がる。',
          set: { tbv: 3900, vu: 3500, reflex: 0.35 }, vent: VENT_PPV, o2: { hb: 9 } }
      ],
      defaultLevel: 1,
      expect: [{ key: 'map', dir: 'down' }, { key: 'co', dir: 'down' }, { key: 'cvp', dir: 'down' },
        { key: 'edv', dir: 'down' }, { key: 'ppv', dir: 'up' }],
      monotone: [{ key: 'co', dir: 'down' }, { key: 'map', dir: 'down' }, { key: 'cvp', dir: 'down' },
        { key: 'ppv', dir: 'up' }, { key: 'hr', dir: 'up' }],
      look: [{ view: 'eq3d', text: '静脈還流平面が下へ平行に動く（傾きは変わらない）。' },
        { view: 'guyton2d', text: '静脈還流曲線が左へずれ、平均充満圧に当たる点が下がる。' },
        { view: 'waves', text: '陽圧換気の吸気に合わせて動脈圧が大きく揺れる（脈圧変動）。' }],
      sources: ['convertino2015', 'mutschler2013', 'magder2016', 'michard2000', 'debacker2005'],
      assumptions: ['全身麻酔中・陽圧換気の場面として、反射の利得を 0.35 にしている（麻酔で心拍の反射の感度が 3〜5 割に下がるという報告の範囲）。頻脈と血管収縮は、手で心拍数を上げるのではなく反射に任せている。',
        '中くらい・重い段階では、失った量に見合う輸液が入ったあとを想定して、ヘモグロビンを下げた値を与えている（モデルの仮定）。凝固と体液の移動は入っていない。',
        '出血量と血圧・心拍数の対応表は作っていない（文献では個人差が大きい）。',
        '重い段階だけ無負荷血液量を 3500 mL と書いているのは、この計算が無負荷血液量を「全血液量 − 400 mL」までしか許さないためで、代償のつもりの値ではない（全血液量 3900 mL では上限が 3500 mL になる）。反射による静脈の動員は反射の出力が受け持つ。'] },

    { id: 'dehydration', group: '循環血液量', name: '脱水',
      summary: '血漿が失われて全血液量が減り、ヘモグロビンは濃くなる。出血と違って酸素含量は下がらない。',
      levels: [
        { label: '軽い', note: '反射が働いて血圧は保たれ、中心静脈圧が下がる。', set: { tbv: 4600, reflex: 1 }, vent: VENT_SPONT, o2: { hb: 15 } },
        { label: '中くらい', note: '心拍数が上がって血圧は保たれるが、充満圧と心拍出量は下がる。ヘモグロビンは見かけ上さらに高くなる。',
          set: { tbv: 4300, reflex: 1 }, vent: VENT_SPONT, o2: { hb: 16 } }
      ],
      defaultLevel: 1,
      expect: [{ key: 'cvp', dir: 'down' }, { key: 'co', dir: 'down' }, { key: 'edv', dir: 'down' }, { key: 'hr', dir: 'up' }],
      monotone: [{ key: 'cvp', dir: 'down' }, { key: 'co', dir: 'down' }, { key: 'hr', dir: 'up' }],
      look: [{ view: 'eq3d', text: '出血と同じく平面が下がる。酸素の図では運搬量の下がり方が出血より小さい。' },
        { view: 'oxygen', text: 'ヘモグロビンが高いぶん、同じ流量でも酸素運搬量は保たれる。' }],
      sources: ['magder2016'],
      assumptions: ['覚醒・自発呼吸の場面として反射の利得を 1（正常）にしている。心拍数は反射が決めるので、心拍数のつまみの値（70/分）と表示の心拍数は一致しない。',
        'ヘモグロビンの上がり方は濃縮のぶんをモデルの仮定として決めた値。'] },

    // ── 麻酔 ───────────────────────────────────────
    { id: 'induction', group: '麻酔', name: '麻酔導入（静脈麻酔薬）',
      summary: '主に静脈が広がって無負荷血液量が増え、還流が減る。動脈の拡張と陽圧換気が重なる。',
      levels: [
        { label: '軽い', note: '静脈の拡張が主。反射が残っていれば血圧の低下は小さい。',
          set: { vu: 4000, ras: 0.86, eesLv: 2.5, reflex: 0.45 }, vent: VENT_PPV, o2: { vo2: 210 } },
        { label: '中くらい', note: '静脈の拡張に動脈の拡張が加わる。反射の利得も下がる。',
          set: { vu: 4300, ras: 0.78, eesLv: 2.4, reflex: 0.35 }, vent: VENT_PPV, o2: { vo2: 200 } },
        { label: '深い', note: '反射がほとんど働かず、平均動脈圧が大きく下がる。',
          set: { vu: 4400, ras: 0.72, eesLv: 2.2, reflex: 0.2 }, vent: VENT_PPV, o2: { vo2: 200 } }
      ],
      defaultLevel: 1,
      expect: [{ key: 'map', dir: 'down' }, { key: 'co', dir: 'down' }, { key: 'edv', dir: 'down' }],
      monotone: [{ key: 'map', dir: 'down' }, { key: 'co', dir: 'down' }, { key: 'edv', dir: 'down' }],
      look: [{ view: 'eq3d', text: '平面が下へ動く（無負荷血液量が増えたぶん、負荷血液量が減るため）。' },
        { view: 'guyton2d', text: '平均充満圧に当たる点が下がる。心機能曲線はあまり動かない。' },
        { view: 'lv-loop', text: 'ループが左へ小さくなる（前負荷の低下が主）。' }],
      sources: ['zucker2022', 'dewit2016', 'umehara2006', 'nagasaki2001', 'ebert1992', 'yarimizu2024', 'sessler2019'],
      assumptions: ['薬の名前ではなく「静脈の拡張を主、動脈の拡張を従」という定性的な対応として作っている。用量との対応はない。',
        '反射の利得（軽い 0.45・中くらい 0.35・深い 0.2）は、心拍の反射の感度が 3〜5 割に下がるという報告から決めた（血管や静脈の成分も同じ割合で下がるというのはモデルの仮定）。深い段はさらに低くしている。'] },

    { id: 'spinal', group: '麻酔', name: '脊髄くも膜下麻酔',
      summary: '交感神経が遮断されて静脈と動脈が広がる。高い位置まで効くと心拍数も下がる。',
      levels: [
        { label: '低い高さ', note: '静脈の拡張が主で、血圧の低下は小さい。',
          set: { vu: 4200, ras: 0.88, reflex: 0.8 }, vent: VENT_SPONT },
        { label: '中くらいの高さ', note: '動脈の拡張も加わり、平均動脈圧が下がる。',
          set: { vu: 4600, ras: 0.82, reflex: 0.7 }, vent: VENT_SPONT },
        { label: '高い高さ', note: '心臓へ行く交感神経まで遮断されて徐脈になる。心拍数は 63/分ほどに落ち、平均動脈圧が 74 mmHg まで下がる。',
          set: { vu: 4550, ras: 0.76, hr: 52, reflex: 0.5 }, vent: VENT_SPONT }
      ],
      defaultLevel: 1,
      expect: [{ key: 'map', dir: 'down' }, { key: 'cvp', dir: 'down' }],
      monotone: [{ key: 'map', dir: 'down' }, { key: 'co', dir: 'down' }],
      look: [{ view: 'eq3d', text: '平面が下がり、同時に動脈側の抵抗が下がるので平衡点が左下へ動く。' },
        { view: 'guyton2d', text: '平均充満圧に当たる点が下がる。' }],
      sources: ['olsen2023', 'sessler2019'],
      assumptions: ['遮断の高さは、静脈の拡張・動脈の拡張・心拍数の 3 つの程度として表している（分節の高さそのものは表せない）。',
        '覚醒しているので反射の利得は高め（0.8 → 0.7 → 0.5）だが、交感神経の遮断そのものが反射の出口を断つので、高さが上がるほど下げている（モデルの仮定）。',
        '高い高さの段の無負荷血液量は 4550 mL までにしてある。この計算は無負荷血液量を「全血液量 − 400 mL」までしか許さないため（全血液量 5000 mL では 4600 mL）。'] },

    // ── 敗血症・血管拡張 ───────────────────────────
    { id: 'sepsis', group: '敗血症・血管拡張', name: '敗血症',
      summary: '体血管抵抗が下がり、静脈も広がる。輸液の前後で、心拍出量の高さがまったく違って見える。',
      levels: [
        { label: '輸液の前', note: '血管が広がったうえに血管内の量が足りず、心拍出量は増えない（5.1 L/分）。平均動脈圧は 64 mmHg まで下がる。',
          set: { ras: 0.55, vu: 4150, tbv: 4600, hr: 85, eesLv: 2.2, reflex: 0.5 }, vent: VENT_PPV, o2: { vo2: 330 } },
        { label: '輸液の後', note: '前負荷が戻って心拍出量が 7.5 L/分へ増える。血圧は抵抗の低下のぶん低いまま。',
          set: { ras: 0.50, vu: 4100, tbv: 5900, hr: 85, eesLv: 2.2, reflex: 0.5 }, vent: VENT_PPV, o2: { vo2: 330 } },
        { label: '心筋抑制つき', note: '抵抗が下がったまま収縮性も落ちる。心拍出量は増えず、左房圧が上がる。',
          set: { ras: 0.50, vu: 4100, tbv: 5900, hr: 95, eesLv: 1.3, reflex: 0.5 }, vent: VENT_PPV, o2: { vo2: 330 } }
      ],
      defaultLevel: 1,
      expect: [{ key: 'svr', dir: 'down' }, { key: 'map', dir: 'down' }],
      monotone: [{ key: 'pla', dir: 'up' }],
      look: [{ view: 'eq3d', text: '抵抗が下がって平面の傾きが変わり、同じ充満圧でも流量が増える。' },
        { view: 'oxygen', text: '運搬量が増えていても、需要が大きいので摂取率は下がりきらない。' }],
      sources: ['evans2021', 'persichini2012', 'svo2review2011', 'boulain2014', 'ronco1993'],
      assumptions: ['毛細血管からの漏出、微小循環の不均一、酸素の利用そのものの障害は表せない（酸素の需要を上げることで一部を代用している）。',
        '反射の利得は 0.5（鎮静・陽圧換気の場面）。心拍数のつまみは 85〜95/分だが、反射が上乗せするので表示は 94〜107/分になる。発熱や炎症そのものによる頻脈はこのモデルでは表せないので、心拍数のつまみで一部を代用している（モデルの仮定）。'] },

    { id: 'anaphylaxis', group: '敗血症・血管拡張', name: 'アナフィラキシー',
      summary: '血管が急に広がり、静脈にも血液がたまる。気道抵抗も上がる。',
      levels: [
        { label: '中くらい', note: '血圧が下がり（74 mmHg）、心拍数が 114/分まで上がる。',
          set: { ras: 0.50, vu: 4150, hr: 95, raw: 20, reflex: 0.5 }, vent: VENT_PPV },
        { label: '重い', note: '平均動脈圧が 52 mmHg まで下がる。体血管抵抗が大きく下がるので、このモデルでは心拍出量はむしろ基準より高い（5.5 L/分）。',
          set: { ras: 0.40, vu: 4500, hr: 95, raw: 28, reflex: 0.5 }, vent: VENT_PPV }
      ],
      defaultLevel: 1,
      expect: [{ key: 'svr', dir: 'down' }, { key: 'map', dir: 'down' }, { key: 'cvp', dir: 'down' }],
      monotone: [{ key: 'map', dir: 'down' }, { key: 'svr', dir: 'down' }, { key: 'edv', dir: 'down' }],
      look: [{ view: 'eq3d', text: '平面の傾きが変わり、同時に下へも動く（抵抗の低下と静脈の貯留が重なる）。' },
        { view: 'waves', text: '気道抵抗が上がると、同じ 1 回換気量でも気道内圧の山が高くなる。' }],
      sources: ['magder2016'],
      assumptions: ['血管透過性の亢進による血漿の漏出は、無負荷血液量の増加として近似している（モデルの仮定）。',
        '気道の狭窄は気道抵抗だけで表している。',
        '反射の利得は 0.5（全身麻酔中・陽圧換気の場面）。頻脈の大部分は反射による（心拍数のつまみは 95/分、表示は 114〜119/分）。',
        '臨床のアナフィラキシーショックでは心拍出量が下がることもあるが、このモデルでは体血管抵抗の低下が強く効くので、血圧が 52 mmHg まで下がっても心拍出量は基準より高いままになる。向きの違いとして断っておく。',
        '血管拡張・気道抵抗の上昇・血漿の漏出という組み合わせそのものを支える出典は、文献確認では得られていない。出典は負荷血液量と無負荷血液量の区別についてのもので、設定の大きさはモデルの仮定。'] },

    // ── 左心 ───────────────────────────────────────
    { id: 'hf-systolic', group: '左心', name: '左心不全（収縮不全）',
      summary: '左室の収縮性が落ち、同じ拍出のために大きな拡張末期容量が要る。左房圧だけが大きく上がる。',
      levels: [
        { label: '軽い', note: '駆出率が 0.48 に下がり、左房圧が 13 mmHg へ少し上がる。', set: { eesLv: 1.6, tbv: 5150, reflex: 1 }, vent: VENT_SPONT },
        { label: '中くらい', note: '左房圧が 21 mmHg へはっきり上がる。右房圧の上がり方（4 → 7 mmHg）はずっと小さい。',
          set: { eesLv: 1.0, tbv: 5450, reflex: 1 }, vent: VENT_SPONT },
        { label: '重い（心原性ショック）', note: '前へ出る量が減り（3.2 L/分）、酸素運搬量も下がる。反射が体血管抵抗を上げるので、平均動脈圧は 83 mmHg と保たれて見える。',
          set: { eesLv: 0.6, tbv: 5800, ras: 1.1, reflex: 1 }, vent: VENT_PPV, o2: { vo2: 260 } }
      ],
      defaultLevel: 1,
      expect: [{ key: 'ef', dir: 'down' }, { key: 'pla', dir: 'up' }, { key: 'edv', dir: 'up' }, { key: 'co', dir: 'down' }],
      monotone: [{ key: 'ef', dir: 'down' }, { key: 'pla', dir: 'up' }, { key: 'co', dir: 'down' }, { key: 'cvp', dir: 'up' }],
      look: [{ view: 'eq3d', text: '統合心拍出量曲線の左心側だけが寝る。平衡点は左房圧の軸の方向へ大きく動き、右房圧の軸へはあまり動かない。' },
        { view: 'lv-loop', text: '収縮末期圧容積関係の傾きが寝て、ループが右へ大きくなる。' }],
      sources: ['burkhoff1993', 'sunagawa2017', 'uemura2005', 'chantler2008'],
      assumptions: ['収縮性の低下は収縮末期エラスタンスの低下だけで表している（局所の壁運動の異常は表せない）。',
        '覚醒の場面として反射の利得を 1（正常）にしている。頻脈（73 → 82/分）と血管収縮は反射の出力によるもので、心拍数のつまみは 70/分のまま。',
        '血液量を増やしてあるのは、慢性心不全の体液貯留に当たるもの（モデルの仮定）。'] },

    { id: 'hfpef', group: '左心', name: '拡張障害',
      summary: '左室が硬くなり、同じ容量でも拡張期の圧が高くなる。駆出率は保たれる。',
      levels: [
        { label: '軽い', note: '拡張末期圧が 16 mmHg へ上がるが、心拍出量は保たれる。',
          set: { stiffLv: 1.5, eesLv: 3.2, tbv: 5000, relax: 1.15, reflex: 1 }, vent: VENT_SPONT },
        { label: '中くらい', note: '左房圧が 20 mmHg へ上がる。拡張末期容量はむしろ小さい（硬いので入らない）。',
          set: { stiffLv: 2.0, eesLv: 3.6, tbv: 5150, relax: 1.15, reflex: 1 }, vent: VENT_SPONT },
        { label: '重い', note: '充満が強く妨げられ、左房圧が 25 mmHg まで上がる。1 回拍出量も落ちる。',
          set: { stiffLv: 2.6, eesLv: 4.0, tbv: 5300, relax: 1.15, reflex: 1 }, vent: VENT_SPONT }
      ],
      defaultLevel: 1,
      expect: [{ key: 'edp', dir: 'up' }, { key: 'pla', dir: 'up' }, { key: 'edv', dir: 'down' }],
      monotone: [{ key: 'pla', dir: 'up' }, { key: 'edp', dir: 'up' }, { key: 'edv', dir: 'down' }, { key: 'dptiSpti', dir: 'down' }],
      look: [{ view: 'lv-loop', text: '拡張末期圧容積関係が上へ立ち上がり、ループの左下の角が高くなる。' },
        { view: 'eq3d', text: '左心側の曲線が立つ方向ではなく、同じ流量により高い左房圧が要るように動く。' }],
      sources: ['nagueh2025', 'andersen2020', 'klotz2006', 'alderman1976'],
      assumptions: ['硬さは拡張期の圧容積関係の係数の倍率で表している。心筋の線維化や局所の異常は表せない。',
        '収縮末期エラスタンスを上げているのは、求心性肥大を伴う場合に合わせたモデルの仮定。',
        '覚醒の場面として反射の利得を 1（正常）にしている。心拍数は反射が決める（74〜78/分）。「頻脈になると充満の時間が足りず左房圧がさらに上がる」ことを見たいときは、この病態を当ててから心拍数のつまみを上げる。'] },

    // ── 右心・肺循環 ───────────────────────────────
    { id: 'rv-failure', group: '右心・肺循環', name: '右心不全（肺高血圧）',
      summary: '肺血管抵抗が上がり、右室が広がって弱る。中隔が左へ寄り、左室が充満しにくくなる。',
      levels: [
        { label: '軽い', note: '平均肺動脈圧が 23 mmHg へ上がるが、心拍出量は保たれる。', set: { rap: 0.18, eesRv: 0.46, reflex: 1 }, vent: VENT_SPONT },
        { label: '中くらい', note: '右房圧が上がり（6 mmHg）、左房圧はむしろ低い（3 mmHg）。', set: { rap: 0.33, eesRv: 0.33, reflex: 1 }, vent: VENT_SPONT },
        { label: '重い', note: '右室が大きく広がり、前へ出る量が 3.7 L/分まで減る。', set: { rap: 0.52, eesRv: 0.30, reflex: 1 }, vent: VENT_SPONT }
      ],
      defaultLevel: 1,
      expect: [{ key: 'pam', dir: 'up' }, { key: 'cvp', dir: 'up' }, { key: 'pla', dir: 'down' }, { key: 'co', dir: 'down' }],
      monotone: [{ key: 'pam', dir: 'up' }, { key: 'cvp', dir: 'up' }, { key: 'pla', dir: 'down' }, { key: 'co', dir: 'down' }],
      look: [{ view: 'eq3d', text: '統合心拍出量曲線の右心側が寝る。平衡点は右房圧の軸の方向へ動く。' },
        { view: 'rv-loop', text: '右室のループが右へ大きくなり、収縮末期圧容積関係が寝る。' },
        { view: 'schematic', text: '中隔の張り出しが、基準よりも右室側から左室側へ戻っていくことを確かめる（基準の自発呼吸では右室側へ約 3.8 mL 張り出しており、中くらいの段で約 0.5 mL、重い段（約 −0.8 mL）ではじめて左室側へ越える）。' }],
      sources: ['humbert2022', 'konstantinides2019', 'kovacs2009', 'maughan1987', 'santamore1991', 'vanwolferen2008'],
      assumptions: ['肺血管抵抗は一定の値として扱っている（低酸素性肺血管収縮や左房圧への依存は入っていない）。',
        '覚醒・自発呼吸の場面として反射の利得を 1（正常）にしている。心拍数（73 → 86/分）は反射の出力で、心拍数のつまみは 70/分のまま。'] },

    { id: 'pe', group: '右心・肺循環', name: '急性肺塞栓',
      summary: '肺動脈が急にふさがれて右室の後負荷が上がる。肥大していない右室は高い圧を出せない。',
      levels: [
        { label: '軽い', note: '平均肺動脈圧が 21 mmHg へ上がるが、心拍出量は保たれる。',
          set: { rap: 0.15, eesRv: 0.46, reflex: 1 }, vent: VENT_SPONT },
        { label: '中くらい', note: '右室が広がり、平均肺動脈圧が 27 mmHg へ上がる。左房圧は低い。',
          set: { rap: 0.26, eesRv: 0.40, reflex: 1 }, vent: VENT_SPONT },
        { label: '重い', note: '右室が出せる圧には限りがあるため、平均肺動脈圧は 33 mmHg にとどまる（40 mmHg を大きくは超えない）。心拍数は反射で 81/分まで上がる。',
          set: { rap: 0.40, eesRv: 0.33, reflex: 1 }, vent: VENT_SPONT }
      ],
      defaultLevel: 2,
      expect: [{ key: 'pam', dir: 'up' }, { key: 'cvp', dir: 'up' }, { key: 'co', dir: 'down' }, { key: 'pla', dir: 'down' }],
      monotone: [{ key: 'pam', dir: 'up' }, { key: 'cvp', dir: 'up' }, { key: 'co', dir: 'down' }, { key: 'pla', dir: 'down' }],
      look: [{ view: 'eq3d', text: '右心側の曲線が寝る。左房圧は下がるのに、右房圧は上がる。' },
        { view: 'rv-loop', text: '右室の収縮末期の圧がどこまで上がるかを見る。' }],
      sources: ['konstantinides2019', 'santamore1991', 'maughan1987'],
      assumptions: ['塞栓そのもの（血栓の位置・換気血流の不均一）は表せない。後負荷の上昇と右室の収縮性の低下として表している。',
        '急に起きる病態なので、反射の利得は 1（正常・覚醒）にしている。頻脈は反射の出力で、心拍数のつまみは 70/分のまま。'] },

    // ── 心膜・胸腔 ─────────────────────────────────
    { id: 'tamponade', group: '心膜・胸腔', name: '心タンポナーデ',
      summary: '心嚢液が 4 つの心腔を外から押す。拡張期の圧が互いに近づき、充満が妨げられる。',
      levels: [
        { label: '軽い', note: 'このモデルでは、軽い段階でも右房圧（9 mmHg）と左房圧（11 mmHg）はすでに近づく。反射で心拍数が 79/分に上がり、心拍出量は 4.2 L/分、脈圧は 29 mmHg に下がる。',
          set: { effusion: 200, tbv: 5200, reflex: 1 }, vent: VENT_SPONT },
        { label: '中くらい', note: '心嚢内圧が 12 mmHg へ上がり、脈圧と心拍出量がもう一段下がる。段階の進み方は、2 つの充満圧の「差」ではなく、心嚢内圧・脈圧・心拍出量で追う。',
          set: { effusion: 260, tbv: 5300, reflex: 1 }, vent: VENT_SPONT },
        { label: '重い', note: '充満が強く妨げられ、心拍出量が基準の 4 割減（3.1 L/分）になる。心拍数は 89/分、酸素摂取率は 0.42 まで上がる。反射が血管を締めるので、平均動脈圧は 79 mmHg と「見かけ上は保たれて」見える。',
          set: { effusion: 300, tbv: 5400, reflex: 1 }, vent: VENT_SPONT }
      ],
      defaultLevel: 1,
      expect: [{ key: 'cvp', dir: 'up' }, { key: 'pla', dir: 'up' }, { key: 'co', dir: 'down' }, { key: 'pp', dir: 'down' }, { key: 'edv', dir: 'down' }],
      monotone: [{ key: 'pperi', dir: 'up' }, { key: 'cvp', dir: 'up' }, { key: 'pp', dir: 'down' },
        { key: 'co', dir: 'down' }, { key: 'hr', dir: 'up' }, { key: 'er', dir: 'up' }],
      look: [{ view: 'eq3d', text: '両方の心側の曲線が同時に寝て、平衡点が高い圧・低い流量へ動く。' },
        { view: 'waves', text: '自発呼吸の吸気で収縮期圧が下がること（奇脈にあたる呼吸性の変動）を見る。自発呼吸なので、この揺れは脈圧変動の数値としては読めない。' },
        { view: 'schematic', text: '心嚢内圧が上がり、心腔が外から押されていることを見る。' }],
      sources: ['adler2015', 'kearns2018', 'hamzaoui2013'],
      assumptions: ['心嚢液の量と圧の関係は、心膜の指数関数の圧容積関係で表している（液の性状や貯まる速さは入っていない）。',
        '拡張期圧の均等化はいちばん軽い段階ですでに起きるので、右房圧と左房圧の差を段階の目盛りとしては使えない。',
        '覚醒・自発呼吸の場面として反射の利得を 1（正常）にしている。頻脈は反射の出力によるもので、心拍数のつまみは 70/分のまま（表示は 79〜89/分）。臨床の重い心タンポナーデではもっと速い心拍数になることが多いが、このモデルの反射は心拍数を最大でも 1.5 倍までしか上げない。',
        '血液量を 200〜400 mL 増やしてあるのは、充満圧が上がった状態を作るためのモデルの仮定。'] },

    { id: 'pneumothorax', group: '心膜・胸腔', name: '胸腔内圧の上昇（緊張性気胸に相当）',
      summary: '胸腔の圧そのものが上がり、心臓が外から押される。静脈還流が減る。',
      levels: [
        { label: '中くらい', note: '胸腔内圧が上がり、中心静脈圧が 7 mmHg へ上がる一方で心拍出量は 4.2 L/分へ下がる。',
          set: { pitBase: 2.5, ccw: 130, reflex: 0.35 }, vent: VENT_PPV },
        { label: '重い', note: '還流がさらに減り、心拍出量が 3.5 L/分（基準の約 3 割減）、平均動脈圧が 74 mmHg に下がる。',
          set: { pitBase: 5, ccw: 110, reflex: 0.35 }, vent: VENT_PPV }
      ],
      defaultLevel: 1,
      expect: [{ key: 'cvp', dir: 'up' }, { key: 'co', dir: 'down' }, { key: 'map', dir: 'down' }],
      monotone: [{ key: 'cvp', dir: 'up' }, { key: 'co', dir: 'down' }, { key: 'map', dir: 'down' }, { key: 'ppv', dir: 'up' }],
      look: [{ view: 'eq3d', text: '胸腔内圧が上がると平面が動く（心臓の外の圧が上がるため、同じ流量により高い右房圧が要る）。' },
        { view: 'schematic', text: '胸腔内圧の表示が上がることを確かめる。' }],
      sources: ['jellinek2000', 'pinsky1984'],
      assumptions: ['片側の肺の虚脱・縦隔の偏位は表せない。胸腔内圧の上昇と胸壁の硬化だけで表している。',
        'これ以上に胸腔内圧を上げると心腔が空に近づき、循環平衡の平面の式が成り立たなくなる（画面に旗が出る）。つまみの上限も 6 mmHg にしてある。',
        '全身麻酔中・陽圧換気の場面として反射の利得を 0.35 にしている。頻脈は反射の出力によるもので、心拍数のつまみは 70/分のまま（表示は 76〜80/分）。'] },

    // ── 弁膜症 ─────────────────────────────────────
    { id: 'aortic-stenosis', group: '弁膜症', name: '大動脈弁狭窄',
      summary: '大動脈弁が狭く、収縮期に左室と大動脈のあいだに圧較差が生じる。左室は厚く硬くなる。',
      levels: [
        { label: '中くらい', note: '平均圧較差は 27 mmHg。指針が重症の目安とする 40 mmHg（出典 baumgartner2017）には届かない。', set: { as: 0.50, eesLv: 3.6, stiffLv: 1.6, reflex: 0 }, vent: VENT_SPONT },
        { label: '重い', note: '平均圧較差が 45 mmHg になり、指針が重症の目安とする 40 mmHg を超える。拡張末期圧が高く、心内膜下の需給の比が下がる。',
          set: { as: 0.80, eesLv: 3.6, stiffLv: 1.6, reflex: 0 }, vent: VENT_SPONT },
        { label: '重い＋頻脈', note: '拡張期が短くなり、心内膜下の需給の比がさらに下がる。この段で見てほしいのはその比だけです。このモデルは末梢の抵抗を心拍数に合わせて変えないので、心拍数を上げると平均動脈圧と心拍出量はむしろ上がります。実際の重い大動脈弁狭窄で頻脈になったときの経過とは逆向きです。',
          set: { as: 0.80, eesLv: 3.6, stiffLv: 1.6, hr: 130, reflex: 0 }, vent: VENT_SPONT }
      ],
      defaultLevel: 1,
      expect: [{ key: 'edp', dir: 'up' }, { key: 'dptiSpti', dir: 'down' }, { key: 'co', dir: 'down' }],
      monotone: [{ key: 'dptiSpti', dir: 'down' }],
      look: [{ view: 'lv-loop', text: '収縮期に左室圧が大動脈圧より高くなり、ループの上辺が持ち上がる。' },
        { view: 'waves', text: '左室圧と大動脈圧の差（圧較差）を見る。' },
        { view: 'oxygen', text: '心内膜下の需給の比が下がることを見る。' }],
      sources: ['baumgartner2017', 'otto2020', 'hoffman2014', 'duncker2015'],
      assumptions: ['弁の狭さは流量の 2 乗に比例する圧損として表している。弁口面積そのものは入力していない。',
        'この病態は弁や調律の機械的な効果そのものを見せるための設定で、圧受容器反射は切ってある（反射の利得 0）。反射を入れたいときは、当てたあとに反射のつまみを上げる。',
        '肥大は収縮末期エラスタンスと拡張期の硬さの組み合わせで近似している。',
        '体血管抵抗が心拍数や代謝に応じて変わらない（自己調節がない）ので、心拍数を上げると血圧と流量が上がる。頻脈の段を読むときは、この向きの違いに注意する。'] },

    { id: 'aortic-regurg', group: '弁膜症', name: '大動脈弁逆流',
      summary: '拡張期に大動脈から左室へ血液が戻る。左室は大きくなり、拡張期血圧が下がる。',
      levels: [
        { label: '逆流が中くらい', note: '基準に比べて拡張期血圧が下がり、脈圧が大きくなる。前へ出る量は保たれる。このモデルでの逆流の量は 1 拍あたり約 32 mL（駆出 105 mL のうち）。',
          set: { ar: 0.45, tbv: 5200, ras: 0.90, aLv: 1.3, reflex: 0 }, vent: VENT_SPONT },
        { label: '逆流が多い＋頻脈', note: '逆流の量は 1 拍あたり約 40 mL（駆出 109 mL のうち）に増えるが、心拍数も 85 に上げてある。拡張期が短くなるぶん 1 拍あたりの逆流の時間が減るので、拡張期血圧と冠灌流圧の目安は前の段より「かえって保たれる」。慢性の大動脈弁逆流で頻脈が代償になるのは、この向きの話。',
          set: { ar: 0.70, tbv: 5300, ras: 0.85, aLv: 1.3, hr: 85, reflex: 0 }, vent: VENT_SPONT }
      ],
      defaultLevel: 1,
      expect: [{ key: 'dbp', dir: 'down' }, { key: 'pp', dir: 'up' }, { key: 'edv', dir: 'up' }, { key: 'cpp', dir: 'down' }],
      monotone: [{ key: 'pp', dir: 'up' }, { key: 'edv', dir: 'up' }],
      look: [{ view: 'lv-loop', text: '等容拡張期が無くなり、ループの左辺が斜めになる。' },
        { view: 'waves', text: '拡張期に大動脈圧が大きく下がることを見る。' }],
      sources: ['zoghbi2017', 'otto2020'],
      assumptions: ['逆流は弁を通る圧依存の流れとして表している。急性と慢性の違いは、左室の大きさと硬さの設定で近似している。',
        'この病態は弁や調律の機械的な効果そのものを見せるための設定で、圧受容器反射は切ってある（反射の利得 0）。反射を入れたいときは、当てたあとに反射のつまみを上げる。',
        'このモデルで作れる逆流の割合は 3 割前後までなので、指針の「高度」の段階に当てはめて読まないこと。段階の名前はこのモデルの中での大小を表している。'] },

    { id: 'mitral-stenosis', group: '弁膜症', name: '僧帽弁狭窄',
      summary: '左房から左室への充満が妨げられる。左房圧が上がり、肺動脈圧も上がる。',
      levels: [
        { label: '中くらい', note: '左房圧が上がり、拡張期に左房と左室のあいだに圧較差が生じる。', set: { ms: 0.50, hr: 85, reflex: 0 }, vent: VENT_SPONT },
        { label: '重い', note: '左房圧がさらに上がり、肺動脈圧も上がる。', set: { ms: 0.75, rap: 0.16, hr: 95, reflex: 0 }, vent: VENT_SPONT },
        { label: '重い＋頻脈', note: '拡張期が短くなり、同じ量を通すのに大きな圧較差が要る。', set: { ms: 0.75, rap: 0.20, hr: 125, reflex: 0 }, vent: VENT_SPONT }
      ],
      defaultLevel: 1,
      expect: [{ key: 'pla', dir: 'up' }, { key: 'pam', dir: 'up' }, { key: 'edv', dir: 'down' }, { key: 'co', dir: 'down' }],
      monotone: [{ key: 'pla', dir: 'up' }, { key: 'co', dir: 'down' }, { key: 'dptiSpti', dir: 'down' }],
      look: [{ view: 'waves', text: '拡張期に左房圧が左室圧より高いままであることを見る。' },
        { view: 'eq3d', text: '左房圧だけが高く、左室は小さいという組み合わせを確かめる。' }],
      sources: ['otto2020', 'baumgartner2017'],
      assumptions: ['弁口面積は入力していない。狭さの程度として表している。',
        'この病態は弁や調律の機械的な効果そのものを見せるための設定で、圧受容器反射は切ってある（反射の利得 0）。反射を入れたいときは、当てたあとに反射のつまみを上げる。'] },

    { id: 'mitral-regurg', group: '弁膜症', name: '僧帽弁逆流',
      summary: '収縮期に左室から左房へ血液が戻る。前へ出る量が減り、左房圧が上がる。',
      levels: [
        { label: '逆流が中くらい', note: '左房圧が上がる。駆出率は高く見えるが、前へ出る量は減っている。このモデルでの逆流の量は 1 拍あたり約 26 mL。', set: { mr: 0.50, tbv: 5150, hr: 85, reflex: 0 }, vent: VENT_SPONT },
        { label: '逆流が多い', note: '逆流の量が 1 拍あたり約 39 mL に増え、前へ出る量がはっきり減る。', set: { mr: 0.85, tbv: 5300, hr: 85, reflex: 0 }, vent: VENT_SPONT }
      ],
      defaultLevel: 1,
      expect: [{ key: 'pla', dir: 'up' }, { key: 'regMv', dir: 'up' }, { key: 'edv', dir: 'up' }],
      monotone: [{ key: 'regMv', dir: 'up' }, { key: 'pla', dir: 'up' }],
      look: [{ view: 'lv-loop', text: '等容収縮期が無くなり、ループの右辺が斜めになる。' },
        { view: 'waves', text: '収縮期に左房圧が盛り上がることを見る。' },
        { view: 'trends', text: '駆出率と「前へ出た量」が食い違うことを見る。' }],
      sources: ['zoghbi2017', 'otto2020'],
      assumptions: ['逆流弁口面積は入力していない。逆流は圧に比例する流れとして表している。',
        'この病態は弁や調律の機械的な効果そのものを見せるための設定で、圧受容器反射は切ってある（反射の利得 0）。反射を入れたいときは、当てたあとに反射のつまみを上げる。',
        'このモデルで作れる逆流の割合は 3 割前後までなので、指針の「高度」の段階に当てはめて読まないこと。'] },

    { id: 'tricuspid-regurg', group: '弁膜症', name: '三尖弁逆流',
      summary: '収縮期に右室から右房へ血液が戻る。右房圧が上がり、前へ出る量が減る。',
      levels: [
        { label: '逆流が中くらい', note: '右房圧が上がる。このモデルでの逆流の量は 1 拍あたり約 20 mL。', set: { tr: 0.45, rap: 0.12, hr: 85, reflex: 0 }, vent: VENT_SPONT },
        { label: '逆流が多い（肺高血圧つき）', note: '肺動脈圧が高いと逆流が増え（1 拍あたり約 30 mL）、右房圧がさらに上がる。前へ出る量が減る。', set: { tr: 0.70, rap: 0.28, eesRv: 0.36, hr: 95, reflex: 0 }, vent: VENT_SPONT }
      ],
      defaultLevel: 1,
      expect: [{ key: 'cvp', dir: 'up' }, { key: 'regTv', dir: 'up' }, { key: 'co', dir: 'down' }],
      monotone: [{ key: 'regTv', dir: 'up' }, { key: 'cvp', dir: 'up' }, { key: 'co', dir: 'down' }],
      look: [{ view: 'rv-loop', text: '右室のループの右辺が斜めになる。' },
        { view: 'waves', text: '収縮期に右房圧が盛り上がることを見る。' }],
      sources: ['otto2020', 'zoghbi2017', 'cigarroa1989'],
      assumptions: ['逆流は圧に比例する流れとして表している。弁輪の拡大そのものは表せない。',
        'この病態は弁や調律の機械的な効果そのものを見せるための設定で、圧受容器反射は切ってある（反射の利得 0）。反射を入れたいときは、当てたあとに反射のつまみを上げる。',
        'このモデルで作れる逆流の割合は 3 割前後までなので、指針の「高度」の段階に当てはめて読まないこと。段階の名前はこのモデルの中での大小を表している。'] },

    // ── 調律 ───────────────────────────────────────
    { id: 'afib', group: '調律', name: '心房細動',
      summary: '心房収縮が無くなり、拍の間隔が不規則になる。1 回拍出量が減り、平均の心拍数が同じなら心拍出量も下がる。',
      levels: [
        { label: '心拍数が落ち着いている', note: '心房収縮の寄与が無くなるぶん、1 回拍出量が減る。', set: { rhythm: 'af', hr: 85, reflex: 0 }, vent: VENT_SPONT },
        { label: '心拍数が速い', note: '充満の時間が短く、不規則さも加わって心拍出量が下がる。', set: { rhythm: 'af', hr: 125, reflex: 0 }, vent: VENT_SPONT }
      ],
      defaultLevel: 0,
      expect: [{ key: 'svTotal', dir: 'down' }],
      look: [{ view: 'waves', text: '拍ごとに 1 回拍出量と血圧が違うことを見る。' },
        { view: 'lv-loop', text: '拍ごとにループの大きさが変わることを見る。' }],
      sources: ['bonow1983', 'clark1997'],
      assumptions: ['心房収縮が無くなる効果と、間隔が不規則になる効果の 2 つで表している。心房内の血栓や塞栓は表せない。',
        'この病態は弁や調律の機械的な効果そのものを見せるための設定で、圧受容器反射は切ってある（反射の利得 0）。反射を入れたいときは、当てたあとに反射のつまみを上げる。'] },

    { id: 'bradycardia', group: '調律', name: '徐脈',
      summary: '心拍数が下がる。1 回拍出量はある程度増えるが、増え方には限りがある。',
      levels: [
        { label: '軽い', note: '1 回拍出量は増えますが、増え方が心拍数の低下に追いつかず、心拍出量は基準より 2 割ほど下がる。',
          set: { hr: 50, reflex: 0 }, vent: VENT_SPONT },
        { label: '強い', note: '1 回拍出量の増加がさらに追いつかず、心拍出量は基準より 4 割ほど下がる。',
          set: { hr: 38, reflex: 0 }, vent: VENT_SPONT }
      ],
      defaultLevel: 1,
      expect: [{ key: 'svTotal', dir: 'up' }, { key: 'co', dir: 'down' }],
      monotone: [{ key: 'svTotal', dir: 'up' }, { key: 'co', dir: 'down' }],
      look: [{ view: 'lv-loop', text: 'ループが右へ大きくなる（拡張期が長く、よく充満するため）。' },
        { view: 'trends', text: '心拍数と 1 回拍出量の積が心拍出量になることを見る。1 回拍出量の増え方が心拍数の低下を埋められないことを確かめる。' }],
      sources: ['magder2016'],
      assumptions: ['刺激伝導系のどこが原因かは表せない。心拍数だけを変えている。',
        'この病態は弁や調律の機械的な効果そのものを見せるための設定で、圧受容器反射は切ってある（反射の利得 0）。反射を入れたいときは、当てたあとに反射のつまみを上げる。',
        '出典は負荷血液量と無負荷血液量の区別についてのもので、徐脈での 1 回拍出量の増え方を支えるものではない。増え方はこのモデルの心室の性質から出てくる値。'] },

    { id: 'tachycardia', group: '調律', name: '頻脈',
      summary: '心拍数が上がる。拡張期が短くなって充満が減り、心内膜下の需給も悪くなる。',
      levels: [
        { label: '中くらい', note: '1 回拍出量は減りますが、このモデルでは末梢の抵抗が一定なので、心拍数のぶん心拍出量と血圧はむしろ上がる。見てほしいのは心内膜下の需給の比のほう。',
          set: { hr: 120, reflex: 0 }, vent: VENT_SPONT },
        { label: '速い', note: '充満の時間が足りず、心拍出量はもう増えなくなる（前の段より下がる）。需給の比はさらに下がる。',
          set: { hr: 150, relax: 1.15, reflex: 0 }, vent: VENT_SPONT }
      ],
      defaultLevel: 0,
      expect: [{ key: 'svTotal', dir: 'down' }, { key: 'dptiSpti', dir: 'down' }],
      monotone: [{ key: 'svTotal', dir: 'down' }, { key: 'dptiSpti', dir: 'down' }],
      look: [{ view: 'oxygen', text: '心内膜下の需給の比（拡張期圧時間係数 ÷ 収縮期圧時間係数）が下がることを見る。' },
        { view: 'lv-loop', text: 'ループが左へ小さくなる。' }],
      sources: ['andersen2020', 'hoffman2014', 'duncker2015'],
      assumptions: ['頻脈の原因（発熱・痛み・薬）は表せない。心拍数と弛緩の速さだけを変えている。',
        'この病態は弁や調律の機械的な効果そのものを見せるための設定で、圧受容器反射は切ってある（反射の利得 0）。反射を入れたいときは、当てたあとに反射のつまみを上げる。',
        '体血管抵抗が心拍数や代謝に応じて変わらない（自己調節がない）ので、心拍数を上げると血圧と流量が上がる。臨床の印象とは向きが違う。'] },

    // ── 換気 ───────────────────────────────────────
    { id: 'pneumoperitoneum', group: '換気', name: '気腹（腹腔鏡）',
      summary: '腹腔に気体を入れると横隔膜が押し上げられ、胸壁が硬くなる。体血管抵抗も上がる。',
      levels: [
        { label: '軽い', note: '胸腔内圧が上がり、中心静脈圧が上がる。', set: { pitBase: 1.5, ccw: 120, ras: 1.25, reflex: 0.35 }, vent: VENT_PPV },
        { label: '中くらい', note: '体血管抵抗が上がり、心拍出量が下がる。', set: { pitBase: 3, ccw: 100, ras: 1.45, reflex: 0.35 }, vent: VENT_PPV },
        { label: '中くらい＋頭低位', note: '頭低位で静脈還流が増え、充満圧がさらに上がる。',
          set: { pitBase: 3, ccw: 95, ras: 1.45, vu: 3450, reflex: 0.35 }, vent: VENT_PPV }
      ],
      defaultLevel: 1,
      expect: [{ key: 'svr', dir: 'up' }, { key: 'cvp', dir: 'up' }, { key: 'co', dir: 'down' }],
      look: [{ view: 'waves', text: '同じ 1 回換気量でも気道内圧の山が高くなることを見る。' },
        { view: 'eq3d', text: '胸腔内圧が上がったぶん、平面が動く。' }],
      sources: ['joris1993', 'akoumianaki2014', 'gattinoni2019'],
      assumptions: ['腹腔内圧が静脈の負荷血液量を増やす効果（腹部からの自己輸血）は入っていない。頭低位は無負荷血液量の減少として近似している。',
        '全身麻酔中・陽圧換気の場面として反射の利得を 0.35 にしている（心拍数のつまみは 70/分のまま）。',
        'このモデルでは平均動脈圧の上がり方が文献（約 ＋35%）より小さく、心拍出量の低下（約 −20%）のほうが目立つ。'] },

    { id: 'auto-peep', group: '換気', name: '内因性 PEEP（閉塞性肺疾患）',
      summary: '気道抵抗が高いまま速く換気すると、息を吐ききれずに肺に気体が残る。胸腔内圧が上がる。',
      levels: [
        { label: '中くらい', note: '呼気終末の肺胞の圧が設定した PEEP より高くなる。', set: { raw: 24, rr: 20, vt: 550, reflex: 0 }, vent: { vent: 'ppv', peepCm: 5, vt: 550, rr: 20 } },
        { label: '強い', note: '肺に残る気体がさらに増え、静脈還流が減る。', set: { raw: 34, rr: 26, vt: 550, reflex: 0 }, vent: { vent: 'ppv', peepCm: 5, vt: 550, rr: 26 } }
      ],
      defaultLevel: 1,
      expect: [{ key: 'cvp', dir: 'up' }, { key: 'co', dir: 'down' }],
      monotone: [{ key: 'cvp', dir: 'up' }, { key: 'co', dir: 'down' }],
      look: [{ view: 'waves', text: '呼気が終わる前に次の吸気が始まることを見る。' },
        { view: 'schematic', text: '胸腔内圧が上がり、心腔が小さくなることを見る。' }],
      sources: ['amato2015', 'jellinek2000'],
      assumptions: ['気道の閉塞は気道抵抗の上昇だけで表している。呼気時の気道の動的な虚脱は入っていない。',
        'この病態は換気が循環に及ぼす効果そのものを見せるための設定で、圧受容器反射は切ってある（反射の利得 0）。反射を入れたいときは、当てたあとに反射のつまみを上げる。'] },

    { id: 'ards-peep', group: '換気', name: '硬い肺での高い PEEP',
      summary: '肺が硬いとき、高い PEEP をかけても胸腔へ伝わる圧は少ない。それでも右室の後負荷は上がる。',
      levels: [
        { label: 'PEEP 低め', note: '肺が硬いので、同じ 1 回換気量でも気道内圧が高い。',
          set: { cl: 35, vt: 420, rr: 24, rap: 0.075, reflex: 0 }, vent: { vent: 'ppv', peepCm: 6, vt: 420, rr: 24 } },
        { label: 'PEEP 高め', note: 'PEEP だけを 6 から 14 cmH₂O へ上げた段（肺の硬さも換気も前の段と同じ）。肺が膨らんだぶん肺血管抵抗が上がり、心拍出量が下がる。',
          set: { cl: 35, vt: 420, rr: 24, rap: 0.075, reflex: 0 }, vent: { vent: 'ppv', peepCm: 14, vt: 420, rr: 24 } },
        { label: 'PEEP 高め＋血管内が足りない', note: '前負荷が足りないと、同じ PEEP でも心拍出量の低下が大きくなる。',
          set: { cl: 35, vt: 420, rr: 24, rap: 0.075, tbv: 4300, reflex: 0 }, vent: { vent: 'ppv', peepCm: 14, vt: 420, rr: 24 } }
      ],
      defaultLevel: 1,
      expect: [{ key: 'pvr', dir: 'up' }],
      monotone: [{ key: 'co', dir: 'down' }],
      look: [{ view: 'eq3d', text: 'PEEP を上げると平面が動き、右心側の曲線も寝る。' },
        { view: 'waves', text: '気道内圧は高いのに胸腔内圧はあまり上がらないことを見る。' }],
      sources: ['fougeres2010', 'pelosi1995', 'pelosi1999', 'gattinoni2019', 'hakim1982', 'amato2015'],
      assumptions: ['肺の不均一（開く部分と開かない部分）は表せない。肺のコンプライアンスを下げることで近似している。',
        'この病態は換気が循環に及ぼす効果そのものを見せるための設定で、圧受容器反射は切ってある（反射の利得 0）。反射を入れたいときは、当てたあとに反射のつまみを上げる。',
        '低酸素性肺血管収縮は入っていない。',
        '3 つの段は肺の硬さ（コンプライアンス 35 mL/cmH₂O）と換気の設定をそろえてあり、違うのは PEEP と血液量だけ。肺の硬さそのものを比べる段は入れていない。',
        '同じ PEEP 14 cmH₂O でも、肺が正常（コンプライアンス 110 mL/cmH₂O）なら心拍出量は 4.37 L/分、硬い肺（35）なら 4.70 L/分で、硬い肺のほうが高い。硬い肺では気道内圧が胸腔へ伝わりにくいためで、この向きがこの病態の見どころ。段どうしの比較（PEEP 6 → 14）では心拍出量は下がる。'] }
  ];

  return C;
}));
