/* 循環シミュレーター 第 2 版：画面の定義のデータ
 *
 * つまみ・病態・介入・血液量・数値の帯・すべての数値の表・「数値から始める」の入力の枠・使い方の文言。
 * 形は docs/UI.md 10 章。内容の担当が js/content/ に移すときも、この形のまま渡す
 * （用語と症例は window.HemoContent にあればそちらを使う）。
 *
 * 値の単位はすべて「画面の単位」（つまみに出る単位）。内部の単位への換算は engine が k で行う。
 */
(function () {
  'use strict';
  var ui = window.HemoApp._ui, f = ui.util.f;

  /* ---------- つまみ（sim に無いキーは自動で出さない） ---------- */

  var KNOBS = [
    { name: '血液と静脈', open: true, items: [
      { key: 'tbv', lab: '全血液量', unit: 'mL', min: 3500, max: 7000, step: 50, d: 0, desc: '出血・輸液で動く量。無負荷血液量との差が「血管を押し広げている血液量」になります。' },
      { key: 'vu', lab: '無負荷血液量', unit: 'mL', min: 2300, max: 4400, step: 25, d: 0, desc: '増やすと静脈が広がり、同じ血液量でも充満圧が下がります。' },
      { key: 'rvs', lab: '静脈還流の抵抗', unit: 'mmHg·分/L', min: 0.5, max: 4, step: 0.05, d: 2, k: 1 / 0.06 }
    ] },
    { name: '動脈', open: true, items: [
      { key: 'ras', lab: '体血管抵抗（細動脈）', unit: 'dyn·秒/cm⁵', min: 400, max: 3200, step: 20, d: 0, k: 1333 },
      { key: 'cas', lab: '動脈コンプライアンス', unit: 'mL/mmHg', min: 0.4, max: 3, step: 0.05, d: 2, desc: '小さいほど硬い動脈。脈圧が広がります。' }
    ] },
    { name: '心臓', open: true, items: [
      { key: 'hr', lab: '心拍数', unit: '/分', min: 30, max: 200, step: 1, d: 0 },
      { key: 'rhythm', type: 'segment', lab: '調律', options: [{ value: 'sinus', label: '洞調律' }, { value: 'af', label: '心房細動' }] },
      { key: 'eesLv', lab: '左室の収縮性', unit: 'mmHg/mL', min: 0.4, max: 6, step: 0.05, d: 2 },
      { key: 'stiffLv', lab: '左室の拡張期の硬さ', unit: '倍', min: 0.6, max: 3, step: 0.05, d: 2 },
      { key: 'relax', lab: '弛緩にかかる時間', unit: '倍', min: 0.7, max: 2.5, step: 0.05, d: 2 },
      { key: 'eesRv', lab: '右室の収縮性', unit: 'mmHg/mL', min: 0.1, max: 1.6, step: 0.02, d: 2 },
      { key: 'stiffRv', lab: '右室の拡張期の硬さ', unit: '倍', min: 0.6, max: 3, step: 0.05, d: 2 },
      { key: 'atrial', type: 'check', lab: '心房収縮' },
      // これから計算に増える予定のキー（計算に無いあいだは画面に出ない）
      { key: 'septOn', type: 'check', lab: '心室中隔を介した相互作用', desc: '右室の容量が増えると中隔が左室側へ押され、左室が満たされにくくなります。' }
    ] },
    { name: '肺循環', items: [
      { key: 'rap', lab: '肺血管抵抗', unit: 'dyn·秒/cm⁵', min: 30, max: 900, step: 5, d: 0, k: 1333 },
      { key: 'pvrLungK', lab: '肺気量による肺血管抵抗の増え方', unit: '/cmH₂O', min: 0, max: 0.06, step: 0.002, d: 3, desc: 'モデルの仮定です。経肺圧 1 cmH₂O あたりの増加率。' }
    ] },
    { name: '呼吸と胸腔内圧', items: [
      { key: 'vent', type: 'segment', lab: '換気', options: [{ value: 'none', label: '無呼吸' }, { value: 'spont', label: '自発呼吸' }, { value: 'ppv', label: '陽圧換気' }] },
      { key: 'peepCm', lab: '呼気終末陽圧（positive end-expiratory pressure：PEEP）', unit: 'cmH₂O', min: 0, max: 20, step: 0.5, d: 1,
        desc: '自発呼吸では持続的な陽圧（continuous positive airway pressure：CPAP）として働きます。胸腔に伝わる割合は、肺と胸壁の硬さの比で決まります。' },
      { key: 'vt', lab: '1 回換気量', unit: 'mL', min: 200, max: 900, step: 10, d: 0, perKg: 70 },
      { key: 'rr', lab: '呼吸数', unit: '/分', min: 6, max: 35, step: 1, d: 0 },
      { key: 'tiFrac', lab: '吸気時間の割合', unit: '', min: 0.2, max: 0.6, step: 0.01, d: 2, desc: '呼吸 1 周期のうち、吸気に使う割合。大きくすると呼気の時間が足りなくなります。' },
      { key: 'cl', lab: '肺のコンプライアンス', unit: 'mL/cmH₂O', min: 20, max: 160, step: 5, d: 0 },
      { key: 'ccw', lab: '胸壁のコンプライアンス', unit: 'mL/cmH₂O', min: 60, max: 300, step: 5, d: 0 },
      { key: 'raw', lab: '気道抵抗', unit: 'cmH₂O·秒/L', min: 3, max: 40, step: 1, d: 0, desc: '大きくすると呼気に時間がかかり、内因性 PEEP が生じます。' },
      { key: 'pvrLungK', lab: '肺気量による肺血管抵抗の増え方', unit: '/cmH₂O', min: 0, max: 0.08, step: 0.002, d: 3, desc: 'モデルの仮定です。経肺圧 1 cmH₂O あたりの増加率。' },
      { key: 'pitBase', lab: '弛緩時の胸腔内圧', unit: 'mmHg', min: -8, max: 2, step: 0.5, d: 1 },
      { key: 'disconnect', type: 'check', lab: '回路を外す', desc: '送気を止め、PEEP を 0 にします。内因性 PEEP が消えるのを見られます。' }
    ] },
    { name: '心膜', items: [
      { key: 'effusion', lab: '心嚢液', unit: 'mL', min: 0, max: 450, step: 10, d: 0 }
    ] },
    { name: '弁（0 正常 〜 100 重症）', items: [
      { key: 'as', lab: '大動脈弁狭窄', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 },
      { key: 'ar', lab: '大動脈弁逆流', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 },
      { key: 'ms', lab: '僧帽弁狭窄', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 },
      { key: 'mr', lab: '僧帽弁逆流', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 },
      { key: 'tr', lab: '三尖弁逆流', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 },
      // これから計算に増える予定のキー（計算に無いあいだは画面に出ない）
      { key: 'ts', lab: '三尖弁狭窄', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 },
      { key: 'ps', lab: '肺動脈弁狭窄', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 },
      { key: 'pr', lab: '肺動脈弁逆流', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 }
    ] },
    { name: '補助循環', items: [
      { key: 'ecmo', lab: '静脈から脱血して動脈へ送血', unit: 'L/分', min: 0, max: 5, step: 0.1, d: 1,
        desc: '心臓と肺を通らずに全身へ流れる分です。心拍出量と全身への流量が別の値になります。' },
      { key: 'lvad', lab: '左室から脱血して大動脈へ送血', unit: 'L/分', min: 0, max: 5, step: 0.1, d: 1 },
      { key: 'iabp', lab: '大動脈内バルーンパンピング', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100 }
    ] },
    { name: '圧受容器反射', items: [
      // いまの計算は 0 以外を「入」として扱う。近く 0〜1 の利得になるので、3 段階で選べる形にしてある。
      { key: 'reflex', type: 'segment', lab: '圧受容器反射',
        options: [{ value: 0, label: '切' }, { value: 0.35, label: '弱い' }, { value: 1, label: '入' }],
        desc: '血圧の低下に、心拍数・収縮性・血管の収縮で代償します。「弱い」は全身麻酔中の目安です。' },
      { key: 'mapSet', lab: '反射が目標にする平均血圧', unit: 'mmHg', min: 60, max: 110, step: 1, d: 0 },
      { key: 'reflexSet', lab: '反射の効き方の上限', unit: '', min: 0, max: 1, step: 0.05, d: 2 }
    ] }
  ];

  // 画面の値 ＝ 内部の値 × k（k が無ければ 1）
  var K = {};
  KNOBS.forEach(function (g) { g.items.forEach(function (c) { if (c.k) K[c.key] = c.k; }); });
  function knobK(key) { return K[key] || 1; }

  /* ---------- 病態・介入・血液量（値は画面の単位） ---------- */

  var PATHO = [
    { name: '正常', set: {} },
    { name: '出血 1 L', set: { tbv: 4000 } },
    { name: '麻酔導入（陽圧換気）', set: { vu: 3785, ras: 930, eesLv: 2.2355, eesRv: 0.408, vent: 'ppv', peepCm: 5 } },
    { name: '陽圧換気＋PEEP 10', set: { vent: 'ppv', peepCm: 10 } },
    { name: '脊髄くも膜下麻酔', set: { vu: 3935, ras: 992, vent: 'spont' } },
    { name: '敗血症', set: { ras: 620, vu: 3935, eesLv: 1.9725, hr: 105 } },
    { name: '左心不全（収縮の低下）', set: { eesLv: 0.789, tbv: 5700, hr: 85 } },
    { name: '拡張障害（硬い左室）', set: { stiffLv: 1.7, relax: 1.5 } },
    { name: '肺塞栓（右室の後負荷上昇）', set: { rap: 513, hr: 100 } },
    { name: 'タンポナーデ', set: { effusion: 250 } },
    { name: '大動脈弁狭窄', set: { as: 100, stiffLv: 1.4 } },
    { name: '大動脈弁逆流', set: { ar: 100 } },
    { name: '僧帽弁狭窄', set: { ms: 100 } },
    { name: '僧帽弁逆流', set: { mr: 100 } },
    { name: '三尖弁逆流', set: { tr: 100, rap: 400 } },
    { name: '心房細動（頻脈）', set: { rhythm: 'af', atrial: 0, hr: 130 } },
    { name: '補助循環（静脈脱血・動脈送血 3 L/分）', set: { eesLv: 0.789, eesRv: 0.3, ecmo: 3, vent: 'ppv', peepCm: 5 } }
  ];
  var DRUGS = [
    { name: 'ノルアドレナリン', mul: { ras: 1.5, eesLv: 1.2, eesRv: 1.2 }, add: { vu: -400 } },
    { name: 'フェニレフリン', mul: { ras: 1.5, rvs: 1.3 }, add: { vu: -200 } },
    { name: 'エフェドリン', mul: { ras: 1.2, eesLv: 1.2, eesRv: 1.2, hr: 1.15 }, add: { vu: -200 } },
    { name: 'ドブタミン', mul: { eesLv: 1.6, eesRv: 1.6, ras: 0.85, hr: 1.15, rvs: 0.9 }, add: {} },
    { name: 'ニトログリセリン', mul: { ras: 0.92 }, add: { vu: 400 } },
    { name: 'β遮断薬', mul: { hr: 0.75, eesLv: 0.85, eesRv: 0.85 }, add: {} },
    { name: 'アトロピン', mul: { hr: 1.3 }, add: {} },
    { name: '下肢挙上', mul: {}, add: { vu: -300 } }
  ];
  var VOLUMES = [
    { label: '輸液 ＋250 mL', d: 250 }, { label: '輸液 ＋500 mL', d: 500 },
    { label: '出血 −250 mL', d: -250 }, { label: '出血 −500 mL', d: -500 }
  ];

  /* ---------- 数値の帯 ----------
   * get：大きく出す値、sub：その下に小さく添える値、diff：記録 A と比べる量（dd は小数の桁）
   * short：狭い画面で使う短い名前 */
  var TILES = [
    { id: 'bp', lab: '血圧', unit: 'mmHg', alt: true, get: function (b) { return f(b.sbp) + '/' + f(b.dbp); }, sub: function (b) { return '平均 ' + f(b.map); }, diff: function (b) { return b.map; }, dd: 0, diffLab: '平均' },
    { id: 'hr', lab: '心拍数', unit: '/分', get: function (b) { return f(b.hr); }, diff: function (b) { return b.hr; }, dd: 0 },
    { id: 'co', lab: '心拍出量', unit: 'L/分', get: function (b) { return f(b.co, 1); }, diff: function (b) { return b.co; }, dd: 1 },
    { id: 'sv', lab: '1 回拍出量', unit: 'mL', get: function (b) { return f(b.sv); }, diff: function (b) { return b.sv; }, dd: 0 },
    { id: 'cvp', lab: '右房圧（中心静脈圧）', short: '中心静脈圧', unit: 'mmHg', get: function (b) { return f(b.cvp, 1); }, diff: function (b) { return b.cvp; }, dd: 1 },
    { id: 'lap', lab: '左房圧', unit: 'mmHg', get: function (b) { return f(b.lap, 1); }, diff: function (b) { return b.lap; }, dd: 1 },
    { id: 'pap', lab: '肺動脈圧', unit: 'mmHg', alt: true, get: function (b) { return f(b.papSys) + '/' + f(b.papDia); }, sub: function (b) { return '平均 ' + f(b.papMean); }, diff: function (b) { return b.papMean; }, dd: 0, diffLab: '平均' },
    // 混合静脈血酸素飽和度は store.o2 から（記録との差は、記録したときの store.o2 の写しと比べる）
    { id: 'svo2', lab: '混合静脈血酸素飽和度', unit: '%',
      get: function (b, s) { return s.o2 ? f(s.o2.svo2) : '—'; },
      sub: function (b, s) { return s.o2 && s.o2.limited ? '供給依存' : ''; },
      diff: function (b, s) { return s.o2 ? s.o2.svo2 : NaN; }, dd: 0 },
    // 脈圧変動は換気しているときだけ（無呼吸では意味がないので出さない）
    { id: 'ppv', lab: '脈圧変動', unit: '%',
      when: function (b, s) { return !!(s.cycle || b) && (b.vent === 'ppv' || b.vent === 'spont'); },
      get: function (b, s) { var v = s.cycle ? s.cycle.ppv : b.ppv; return isFinite(v) ? f(v) : '—'; },
      diff: function (b, s) { return s.cycle ? s.cycle.ppv : b.ppv; }, dd: 0 }
  ];

  /* ---------- すべての数値（引き出し） ----------
   * 行の関数は (beat, src) で呼ばれる。src は「いま」なら store、記録なら記録そのもの
   * （どちらも cycle・vent・o2・eq を同じ名前で持つ）。 */

  var ALL_ROWS = [
    { g: '圧', rows: [
      ['収縮期血圧', function (b) { return f(b.sbp); }, 'mmHg'],
      ['拡張期血圧', function (b) { return f(b.dbp); }, 'mmHg'],
      ['平均血圧', function (b) { return f(b.map); }, 'mmHg'],
      ['脈圧', function (b) { return f(b.pp); }, 'mmHg'],
      ['右房圧（中心静脈圧）', function (b) { return f(b.cvp, 1); }, 'mmHg'],
      ['左房圧', function (b) { return f(b.lap, 1); }, 'mmHg'],
      ['肺動脈圧（収縮期／拡張期／平均）', function (b) { return f(b.papSys) + ' / ' + f(b.papDia) + ' / ' + f(b.papMean); }, 'mmHg'],
      ['左室の拡張末期圧', function (b) { return f(b.edp, 1); }, 'mmHg'],
      ['冠灌流圧の目安', function (b) { return f(b.cpp); }, 'mmHg'],
      ['平均充満圧（体循環）', function (b) { return f(b.pmsfSys, 1); }, 'mmHg'],
      ['胸腔内圧（平均）', function (b) { return f(b.pit, 1); }, 'mmHg'],
      ['心膜の圧（平均）', function (b) { return f(b.pperi, 1); }, 'mmHg']
    ] },
    { g: '流量と容量', rows: [
      ['心拍数', function (b) { return f(b.hr); }, '/分'],
      ['心拍出量', function (b) { return f(b.co, 2); }, 'L/分'],
      ['全身への流量（補助循環を含む）', function (b) { return f(b.flow, 2); }, 'L/分'],
      ['1 回拍出量', function (b) { return f(b.sv); }, 'mL'],
      ['前方への拍出量', function (b) { return f(b.svFwd); }, 'mL'],
      ['左室駆出率', function (b) { return f(b.ef * 100); }, '%'],
      ['左室の拡張末期容量', function (b) { return f(b.edv); }, 'mL'],
      ['左室の収縮末期容量', function (b) { return f(b.esv); }, 'mL'],
      ['右室の拡張末期容量', function (b) { return f(b.rvEdv); }, 'mL'],
      ['右室駆出率', function (b) { return f(b.rvEf * 100); }, '%'],
      ['大動脈弁の逆流量', function (b) { return f(b.regAo); }, 'mL'],
      ['僧帽弁の逆流量', function (b) { return f(b.regMv); }, 'mL'],
      ['三尖弁の逆流量', function (b) { return f(b.regTv); }, 'mL'],
      ['補助循環（静脈脱血・動脈送血）', function (b) { return f(b.ecmo, 2); }, 'L/分'],
      ['補助循環（左室脱血）', function (b) { return f(b.lvad, 2); }, 'L/分']
    ] },
    { g: '負荷と仕事', rows: [
      ['体血管抵抗', function (b) { return f(b.svr); }, 'dyn·秒/cm⁵'],
      ['肺血管抵抗', function (b) { return f(b.pvr); }, 'dyn·秒/cm⁵'],
      ['実効動脈エラスタンス', function (b) { return f(b.ea, 2); }, 'mmHg/mL'],
      ['収縮末期エラスタンス', function (b) { return f(b.ees, 2); }, 'mmHg/mL'],
      ['後負荷 ÷ 収縮性', function (b) { return f(b.coupling, 2); }, ''],
      ['左室の仕事量（ループの面積）', function (b) { return f(b.swLv); }, 'mmHg·mL'],
      ['圧容量面積', function (b) { return f(b.pva); }, 'mmHg·mL'],
      ['脈圧変動', function (b) { return f(b.ppv); }, '%'],
      ['1 回拍出量変動', function (b) { return f(b.svv); }, '%']
    ] },
    { g: '酸素', rows: [
      ['動脈血酸素含量', function (b, s) { return o2v(s, 'cao2', 1); }, 'mL/dL'],
      ['酸素運搬量', function (b, s) { return o2v(s, 'do2', 0); }, 'mL/分'],
      ['酸素の需要', function (b, s) { return o2v(s, 'vo2Demand', 0); }, 'mL/分'],
      ['酸素消費量', function (b, s) { return o2v(s, 'vo2', 0); }, 'mL/分'],
      ['酸素の不足分', function (b, s) { return o2v(s, 'deficit', 0); }, 'mL/分'],
      ['酸素摂取率', function (b, s) { return s.o2 ? f(s.o2.er * 100) : '—'; }, '%'],
      ['混合静脈血酸素飽和度', function (b, s) { return o2v(s, 'svo2', 0); }, '%'],
      ['混合静脈血酸素分圧', function (b, s) { return o2v(s, 'pvo2', 0); }, 'mmHg'],
      ['供給依存になる運搬量', function (b, s) { return o2v(s, 'do2Critical', 0); }, 'mL/分'],
      ['供給依存か', function (b, s) { return s.o2 ? (s.o2.limited ? 'はい' : 'いいえ') : '—'; }, '']
    ] },
    { g: '換気（周期ごと）', rows: [
      ['換気の様式', function (b) { return b.vent === 'ppv' ? '陽圧換気' : b.vent === 'spont' ? '自発呼吸' : '無呼吸'; }, ''],
      ['最高気道内圧', function (b, s) { return ventV(s, 'peak', 1); }, 'cmH₂O'],
      ['プラトー圧', function (b, s) { return ventV(s, 'plateau', 1); }, 'cmH₂O'],
      ['設定した PEEP', function (b, s) { return ventV(s, 'peepSet', 1); }, 'cmH₂O'],
      ['呼気終末の肺胞の圧（総 PEEP）', function (b, s) { return ventV(s, 'peepTotal', 1); }, 'cmH₂O'],
      ['内因性 PEEP', function (b, s) { return ventV(s, 'peepI', 1); }, 'cmH₂O'],
      ['駆動圧', function (b, s) { return ventV(s, 'driving', 1); }, 'cmH₂O'],
      ['呼吸器系のコンプライアンス', function (b, s) { return ventV(s, 'crs', 0); }, 'mL/cmH₂O'],
      ['経肺圧', function (b, s) { return ventV(s, 'pl', 1); }, 'cmH₂O'],
      ['肺の気量（機能的残気量からの増分）', function (b, s) { return s.cycle ? f(s.cycle.vl) : '—'; }, 'mL']
    ] },
    { g: '循環平衡（周期平均）', rows: [
      ['周期の長さ', function (b, s) { return s.cycle ? f(s.cycle.dur, 2) : '—'; }, '秒'],
      ['周期に入った拍の数', function (b, s) { return s.cycle ? f(s.cycle.beats) : '—'; }, '拍'],
      ['平均右房圧', function (b, s) { return eqv(s, 'rap', 2); }, 'mmHg'],
      ['max(右房圧, 0) の平均', function (b, s) { return eqv(s, 'raPos', 2); }, 'mmHg'],
      ['平均左房圧', function (b, s) { return eqv(s, 'lap', 2); }, 'mmHg'],
      ['心臓と肺を通る流量', function (b, s) { return eqv(s, 'co', 2); }, 'L/分'],
      ['全身へ流れる量', function (b, s) { return eqv(s, 'flow', 2); }, 'L/分'],
      ['静脈還流平面の係数 W', function (b, s) { return s.eq && s.eq.surface ? f(s.eq.surface.W, 2) : '—'; }, 'mmHg·秒/mL'],
      ['平面の式の残差', function (b, s) { return s.eq && s.eq.surface ? f(s.eq.surface.residual, 1) : '—'; }, 'mL'],
      ['体循環だけの平均充満圧', function (b, s) { return s.eq && s.eq.guyton ? f(s.eq.guyton.pmsfSys, 2) : '—'; }, 'mmHg'],
      ['統合心拍出量曲線の点の数', function (b, s) { return s.eq && s.eq.curve && s.eq.curve.points ? f(s.eq.curve.points.length) : '—'; }, '点']
    ] }
  ];
  function o2v(s, key, d) { return s.o2 && isFinite(s.o2[key]) ? f(s.o2[key], d) : '—'; }
  function ventV(s, key, d) { return s.vent && isFinite(s.vent[key]) ? f(s.vent[key], d) : '—'; }
  function eqv(s, key, d) {
    var p = s.eq && s.eq.point;
    if (p && isFinite(p[key])) return f(p[key], d);
    return s.cycle && isFinite(s.cycle[key]) ? f(s.cycle[key], d) : '—';
  }

  /* ---------- 数値から始める：入力の枠 ----------
   * type が無ければ数値。'choice' は切り替えのボタン（value は js/patient.js の入力の欄と同じ値）。 */
  var MEASURE = [
    { group: '体格', items: [
      { key: 'height', lab: '身長', unit: 'cm', how: '記録の値で構いません。' },
      { key: 'weight', lab: '体重', unit: 'kg', how: '記録の値で構いません。' },
      { key: 'sex', lab: '性別', type: 'choice', options: [{ value: 'M', label: '男性' }, { value: 'F', label: '女性' }] },
      { key: 'age', lab: '年齢', unit: '歳' }
    ] },
    { group: 'バイタル（非侵襲）', open: true, items: [
      { key: 'hr', lab: '心拍数', unit: '/分', how: 'モニターの値。' },
      { key: 'sbpCuff', lab: '収縮期血圧（カフ）', unit: 'mmHg' },
      { key: 'dbpCuff', lab: '拡張期血圧（カフ）', unit: 'mmHg' },
      { key: 'spo2', lab: '経皮的酸素飽和度', unit: '%' },
      { key: 'hb', lab: 'ヘモグロビン', unit: 'g/dL' }
    ] },
    { group: '心エコー（経胸壁・経食道）', open: true, items: [
      { key: 'lvedv', lab: '左室の拡張末期容量', unit: 'mL', how: '心尖部二方向・ディスク法など。' },
      { key: 'lvesv', lab: '左室の収縮末期容量', unit: 'mL' },
      { key: 'ef', lab: '左室駆出率', unit: '%', how: '容量が分かるときは容量を優先します。' },
      { key: 'lvotD', lab: '左室流出路の径', unit: 'mm' },
      { key: 'lvotVti', lab: '左室流出路の速度時間積分', unit: 'cm' },
      { key: 'eWave', lab: '僧帽弁流入の E 波', unit: 'cm/秒' },
      { key: 'ePrime', lab: 'e′（中隔と側壁の平均）', unit: 'cm/秒' },
      { key: 'trVmax', lab: '三尖弁逆流の最高流速', unit: 'm/秒' },
      { key: 'ivcD', lab: '下大静脈の径', unit: 'mm' },
      { key: 'ivcCollapse', lab: '下大静脈の呼吸性変動', unit: '%' }
    ] },
    { group: '侵襲的な測定', items: [
      { key: 'artSbp', lab: '動脈ラインの収縮期圧', unit: 'mmHg' },
      { key: 'artDbp', lab: '動脈ラインの拡張期圧', unit: 'mmHg' },
      { key: 'artMap', lab: '動脈ラインの平均圧', unit: 'mmHg' },
      { key: 'cvp', lab: '中心静脈圧', unit: 'mmHg' },
      { key: 'papMean', lab: '肺動脈圧（平均）', unit: 'mmHg' },
      { key: 'pawp', lab: '肺動脈楔入圧', unit: 'mmHg' },
      { key: 'coTd', lab: '熱希釈法の心拍出量', unit: 'L/分' },
      { key: 'svo2', lab: '混合静脈血酸素飽和度', unit: '%' }
    ] },
    { group: '換気', items: [
      { key: 'vent', lab: '呼吸', type: 'choice', options: [{ value: 'spont', label: '自発呼吸' }, { value: 'ppv', label: '陽圧換気' }] },
      { key: 'peepCm', lab: '呼気終末陽圧（PEEP）', unit: 'cmH₂O' },
      { key: 'vt', lab: '1 回換気量', unit: 'mL' },
      { key: 'rr', lab: '呼吸数', unit: '/分' },
      { key: 'pplat', lab: 'プラトー圧', unit: 'cmH₂O' }
    ] }
  ];

  var SAMPLES = {
    '正常': { hr: 70, sbpCuff: 118, dbpCuff: 72, spo2: 98, hb: 14, lvedv: 130, lvesv: 52, lvotD: 21, lvotVti: 20, trVmax: 2.2, ivcD: 17, ivcCollapse: 60 },
    '左心不全': { hr: 92, sbpCuff: 102, dbpCuff: 68, spo2: 94, hb: 12.5, lvedv: 220, lvesv: 160, lvotD: 21, lvotVti: 13, eWave: 95, ePrime: 5, trVmax: 3.1, ivcD: 23, ivcCollapse: 20 },
    '出血': { hr: 118, sbpCuff: 92, dbpCuff: 62, spo2: 99, hb: 8.5, lvedv: 78, lvesv: 24, lvotD: 21, lvotVti: 13, ivcD: 9, ivcCollapse: 85 },
    '敗血症': { hr: 112, sbpCuff: 86, dbpCuff: 44, spo2: 95, hb: 10, lvedv: 150, lvesv: 60, lvotD: 21, lvotVti: 22, ivcD: 14, ivcCollapse: 45, svo2: 75 }
  };

  /* ---------- 使い方と、用語の仮の文言 ---------- */

  var HELP = [
    ['図を選ぶ', 'パネルの見出しで、表示する図を選べます。枚数は上の帯の 1・2・4 で変えられます。'],
    ['進行', '再生と一時停止、速度、1 拍進める、落ち着くまで進める（定常状態まで早送り）。'],
    ['記録と比較', '「記録」でいまの状態を残すと、図に重ねて描かれ、数値の帯に記録 A との差が出ます（最大 3 つ）。'],
    ['画像で保存', '各パネルの保存ボタンで、白地・大きい文字の図を画像にします。'],
    ['講義用の表示', '「その他」から、図の文字と線を大きく・太くできます。プロジェクターに映すときに使います。'],
    ['キーボード', 'ボタンや入力欄にフォーカスが無いとき、スペースで再生と一時停止、ピリオドで 1 拍進めます。'
      + 'ボタンにフォーカスがあるときのスペースは、そのボタンを押します。Esc でダイアログと大きく表示を閉じます。'],
    ['この道具の限界', '教育用のモデルです。治療を決める道具ではありません。']
  ];
  var GLOSSARY = [
    { term: '前負荷', text: '心室が広がる元になる、拡張末期の容量や圧のこと。（文言はこれから整えます）' },
    { term: '後負荷', text: '心室が血液を出すときに逆らう負荷。ここでは実効動脈エラスタンスで表します。' },
    { term: '収縮末期エラスタンス', text: '収縮の強さを表す傾き。圧容量ループの左上の角を通る線の傾きです。' },
    { term: '呼気終末陽圧（positive end-expiratory pressure：PEEP）', text: '呼気の終わりにも気道に残す陽圧。' }
  ];

  /* 「数値から始める」の入力の枠と見本：js/patient.js があれば、そちらの定義を正とする
   * （入力の欄の名前が食い違わないように）。無いあいだは下の MEASURE・SAMPLES を使う。 */
  function measure() {
    var P = window.Patient;
    return (P && P.fields && P.fields.length) ? P.fields : MEASURE;
  }
  function samples() {
    var P = window.Patient, out = {};
    if (P && P.samples && P.samples.length) {
      P.samples.forEach(function (s) { out[s.name || s.id] = s.inputs || {}; });
      return out;
    }
    return SAMPLES;
  }

  ui.data = {
    KNOBS: KNOBS, knobK: knobK, PATHO: PATHO, DRUGS: DRUGS, VOLUMES: VOLUMES,
    TILES: TILES, ALL_ROWS: ALL_ROWS, MEASURE: MEASURE, SAMPLES: SAMPLES, HELP: HELP,
    measure: measure, samples: samples,
    glossary: function () { return (window.HemoContent && window.HemoContent.glossary) || GLOSSARY; },
    cases: function () {
      return (window.HemoContent && window.HemoContent.cases) || [
        { name: '（例）出血から輸液まで', steps: ['正常から始める', '出血 500 mL を 2 回', '反射を入れる', '輸液 500 mL'] }
      ];
    }
  };
})();
