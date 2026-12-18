/* 循環シミュレーター 第 2 版：画面の定義のデータ
 *
 * つまみ・病態・介入・症例は js/content/*.js（HemoContent）を正とし、ここにはその読み出しと、
 * 内容が読み込めなかったときの控えだけを置く。
 * 数値の帯・「すべての数値」の表・使い方の文言もここにある。
 *
 * 形は docs/UI.md 10 章と /tmp/…/CONTRACT_CONTENT.md の 2〜5 章。
 * つまみの値の単位は「画面の単位」（つまみに出る単位）。内部の単位への換算は engine が k で行う。
 */
(function () {
  'use strict';
  var ui = window.HemoApp._ui, f = ui.util.f;
  function content() { return window.HemoContent || null; }
  function fin(v) { return typeof v === 'number' && isFinite(v); }

  /* ============================================================
     1. つまみ
     ============================================================
     HemoContent.knobs があればそれを使う。無い・空のときだけ下の控えを使う
     （控えは「内容が入るまで画面が空にならない」ためのもので、内容が入れば使われない）。 */

  var FALLBACK_KNOBS = [
    { name: '血液と静脈', open: true, items: [
      { key: 'tbv', lab: '全血液量', unit: 'mL', min: 3500, max: 7000, step: 50, d: 0, desc: '出血・輸液で動く量。無負荷血液量との差が「血管を押し広げている血液量」になります。' },
      { key: 'vu', lab: '無負荷血液量', unit: 'mL', min: 2300, max: 4400, step: 25, d: 0, desc: '増やすと静脈が広がり、同じ血液量でも充満圧が下がります。' },
      { key: 'rvs', lab: '静脈還流の抵抗', unit: 'mmHg·分/L', min: 0.5, max: 4, step: 0.05, d: 2, k: 1 / 0.06, adv: true }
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
      { key: 'relax', lab: '弛緩にかかる時間', unit: '倍', min: 0.7, max: 2.5, step: 0.05, d: 2, adv: true },
      { key: 'eesRv', lab: '右室の収縮性', unit: 'mmHg/mL', min: 0.1, max: 1.6, step: 0.02, d: 2 },
      { key: 'stiffRv', lab: '右室の拡張期の硬さ', unit: '倍', min: 0.6, max: 3, step: 0.05, d: 2, adv: true },
      { key: 'atrial', type: 'check', lab: '心房収縮', adv: true },
      { key: 'septOn', type: 'check', lab: '心室間の相互依存', adv: true,
        desc: '右室の容量が増えると中隔が左室側へ押され、左室が満たされにくくなります。' }
    ] },
    { name: '肺循環', items: [
      { key: 'rap', lab: '肺血管抵抗', unit: 'dyn·秒/cm⁵', min: 30, max: 900, step: 5, d: 0, k: 1333 },
      { key: 'pvrLungK', lab: '肺気量による肺血管抵抗の増え方', unit: '/cmH₂O', min: 0, max: 0.08, step: 0.002, d: 3, adv: true,
        desc: 'モデルの仮定です。経肺圧 1 cmH₂O あたりの増加率。' }
    ] },
    { name: '呼吸と胸腔内圧', items: [
      { key: 'vent', type: 'segment', lab: '換気', options: [{ value: 'none', label: '無呼吸' }, { value: 'spont', label: '自発呼吸' }, { value: 'ppv', label: '陽圧換気' }] },
      { key: 'peepCm', lab: '呼気終末陽圧（positive end-expiratory pressure：PEEP）', unit: 'cmH₂O', min: 0, max: 20, step: 0.5, d: 1,
        desc: '自発呼吸では持続的な陽圧（continuous positive airway pressure：CPAP）として働きます。' },
      { key: 'vt', lab: '1 回換気量', unit: 'mL', min: 200, max: 900, step: 10, d: 0, perKg: 70 },
      { key: 'rr', lab: '呼吸数', unit: '/分', min: 6, max: 35, step: 1, d: 0 },
      { key: 'tiFrac', lab: '吸気時間の割合', unit: '', min: 0.2, max: 0.6, step: 0.01, d: 2, adv: true },
      { key: 'cl', lab: '肺のコンプライアンス', unit: 'mL/cmH₂O', min: 20, max: 160, step: 5, d: 0, adv: true },
      { key: 'ccw', lab: '胸壁のコンプライアンス', unit: 'mL/cmH₂O', min: 60, max: 300, step: 5, d: 0, adv: true },
      { key: 'raw', lab: '気道抵抗', unit: 'cmH₂O·秒/L', min: 3, max: 40, step: 1, d: 0, adv: true,
        desc: '大きくすると呼気に時間がかかり、内因性 PEEP が生じます。' },
      { key: 'pitBase', lab: '弛緩時の胸腔内圧', unit: 'mmHg', min: -8, max: 2, step: 0.5, d: 1, adv: true },
      { key: 'disconnect', type: 'check', lab: '回路を外す', desc: '送気を止め、PEEP を 0 にします。' }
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
      { key: 'ts', lab: '三尖弁狭窄', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100, adv: true },
      { key: 'ps', lab: '肺動脈弁狭窄', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100, adv: true },
      { key: 'pr', lab: '肺動脈弁逆流', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100, adv: true }
    ] },
    { name: '補助循環', items: [
      { key: 'ecmo', lab: '静脈から脱血して動脈へ送血', unit: 'L/分', min: 0, max: 5, step: 0.1, d: 1,
        desc: '心臓と肺を通らずに全身へ流れる分です。心拍出量と全身への流量が別の値になります。' },
      { key: 'lvad', lab: '左室から脱血して大動脈へ送血', unit: 'L/分', min: 0, max: 5, step: 0.1, d: 1 },
      { key: 'iabp', lab: '大動脈内バルーンパンピング', unit: '', min: 0, max: 100, step: 5, d: 0, k: 100, adv: true }
    ] },
    { name: '圧受容器反射', items: [
      { key: 'reflex', type: 'segment', lab: '圧受容器反射',
        options: [{ value: 0, label: '切' }, { value: 0.35, label: '弱い' }, { value: 1, label: '入' }],
        desc: '血圧の低下に、心拍数・収縮性・血管の収縮で代償します。「弱い」は全身麻酔中の目安です。' },
      { key: 'mapSet', lab: '反射が目標にする平均血圧', unit: 'mmHg', min: 60, max: 110, step: 1, d: 0, adv: true },
      { key: 'reflexSet', lab: '反射の効き方の上限', unit: '', min: 0, max: 1, step: 0.05, d: 2, adv: true }
    ] }
  ];

  var FALLBACK_OXY = [
    { key: 'hb', lab: 'ヘモグロビン', unit: 'g/dL', min: 4, max: 20, step: 0.5, d: 1,
      desc: '動脈血に運べる酸素の量を決めます。下げると、同じ流量でも運搬量が減ります。' },
    { key: 'sao2', lab: '動脈血酸素飽和度', unit: '%', min: 70, max: 100, step: 1, d: 0 },
    { key: 'vo2', lab: '酸素の需要', unit: 'mL/分', min: 100, max: 800, step: 10, d: 0,
      desc: '体が必要とする量です。摂取率の上限まで取り出しても足りないと、供給依存になります。' }
  ];

  function knobs() {
    var c = content();
    return (c && c.knobs && c.knobs.length) ? c.knobs : FALLBACK_KNOBS;
  }
  function oxygenKnobs() {
    var c = content();
    return (c && c.oxygenKnobs && c.oxygenKnobs.length) ? c.oxygenKnobs : FALLBACK_OXY;
  }
  function knobsFromContent() { var c = content(); return !!(c && c.knobs && c.knobs.length); }

  // 画面の値 ＝ 内部の値 × k（k が無ければ 1）。いま使っている定義から毎回作る。
  function knobK(key) {
    var k = 1;
    [knobs(), FALLBACK_KNOBS].some(function (list) {
      var found = false;
      list.forEach(function (g) {
        (g.items || []).forEach(function (c) { if (c.key === key && c.k) { k = c.k; found = true; } });
      });
      return found;
    });
    return k;
  }

  /* ============================================================
     2. 病態・介入・症例（内容が無いときは null → 画面は「準備中」を出す）
     ============================================================ */

  function presets() { var c = content(); return (c && c.presets && c.presets.length) ? c.presets : null; }
  function interventions() { var c = content(); return (c && c.interventions && c.interventions.length) ? c.interventions : null; }
  function scenarios() { var c = content(); return (c && c.scenarios && c.scenarios.length) ? c.scenarios : null; }

  /* ============================================================
     3. 用語集・出典・図の読み方・使い方・限界
     ============================================================ */

  var FALLBACK_GLOSSARY = [
    { term: '前負荷', text: '心室が広がる元になる、拡張末期の容量や圧のこと。' },
    { term: '後負荷', text: '心室が血液を出すときに逆らう負荷。ここでは実効動脈エラスタンスで表します。' },
    { term: '収縮末期エラスタンス', text: '収縮の強さを表す傾き。圧容積ループの左上の角を通る線の傾きです。' }
  ];
  var HELP = [
    { title: '図を選ぶ', text: 'パネルの見出しで、表示する図を選べます。枚数は上の帯の 1・2・4 で変えられます。' },
    { title: '進行', text: '再生と一時停止、速度、1 拍進める、落ち着くまで進める（定常状態まで早送り）。' },
    { title: '記録と比較', text: '「記録」でいまの状態を残すと、図に重ねて描かれ、数値の帯に記録 A との差が出ます（最大 3 つ）。' },
    { title: '画像で保存', text: '各パネルの保存ボタンで、白地・大きい文字の図を画像にします。' },
    { title: '講義用の表示', text: '「その他」から、図の文字と線を大きく・太くできます。プロジェクターに映すときに使います。' },
    { title: 'キーボード', text: 'ボタンや入力欄にフォーカスが無いとき、スペースで再生と一時停止、ピリオドで 1 拍進めます。Esc でダイアログと大きく表示を閉じます。' }
  ];

  function glossary() {
    var c = content();
    return (c && c.glossary && c.glossary.length) ? c.glossary : FALLBACK_GLOSSARY;
  }
  // 用語の索引（term と略語・英語でも引ける）
  var glossIndex = null, glossStamp = null;
  function glossaryIndex() {
    var list = glossary();
    if (glossIndex && glossStamp === list) return glossIndex;
    glossStamp = list;
    glossIndex = {};
    list.forEach(function (g) {
      if (!g || !g.term) return;
      glossIndex[g.term] = g;
      if (g.abbr) glossIndex[g.abbr] = glossIndex[g.abbr] || g;
    });
    return glossIndex;
  }
  function term(name) { return name ? (glossaryIndex()[name] || null) : null; }

  function readings() { var c = content(); return (c && c.readings) || {}; }
  function howto() { var c = content(); return (c && c.howto && c.howto.length) ? c.howto : HELP; }
  function limitsText() { var c = content(); return (c && c.limits && c.limits.length) ? c.limits : null; }
  function notice() {
    var c = content();
    return (c && c.notice) || '教育用のシミュレーターです。治療の判断には使わないでください。';
  }

  /* 出典の一覧：HemoContent.references と Patient.references を 1 つにまとめる（同じ id は 1 回） */
  function references() {
    var c = content(), out = [], seen = {};
    function add(list) {
      (list || []).forEach(function (r) {
        if (!r || !r.id || seen[r.id]) return;
        seen[r.id] = r;
        out.push(r);
      });
    }
    add(c && c.references);
    add(window.Patient && window.Patient.references);
    return out;
  }
  function reference(id) {
    var all = references(), i;
    for (i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }

  /* ============================================================
     6. 量のキーの表（1 か所。数値の帯・すべての数値が名前を借りるので、それらより先に置く）
     ============================================================
     内容（presets・interventions・scenarios の expect・monotone・watch・moves）が使うキー → 名前・単位・桁・値の読み方。
     病態のカードの札・症例の表（前・後・差）は、この表だけを使う。名前は用語集（js/content/glossary.js）の書き方に
     合わせ、同じ量を指すキー（lap と pla など）は同じ名前にする。
     値は「表示の拍」（store.disp：呼吸 1 周期ぶんの平均）と store（o2・cycle）から読む。読めなければ NaN（画面は「—」）。 */
  function num(v) { return fin(v) ? v : NaN; }
  function bv(k) { return function (b) { return b ? num(b[k]) : NaN; }; }
  function o2k(k, sc) { return function (b, s) { return s && s.o2 ? num(s.o2[k]) * (sc || 1) : NaN; }; }
  var KEYS = {
    map: { lab: '平均動脈圧', unit: 'mmHg', d: 0, get: bv('map') },
    sbp: { lab: '収縮期血圧', unit: 'mmHg', d: 0, get: bv('sbp') },
    dbp: { lab: '拡張期血圧', unit: 'mmHg', d: 0, get: bv('dbp') },
    pp: { lab: '脈圧', unit: 'mmHg', d: 0, get: bv('pp') },
    hr: { lab: '心拍数', unit: '/分', d: 0, get: bv('hr') },
    co: { lab: '心拍出量', unit: 'L/分', d: 2, get: bv('co') },
    flow: { lab: '全身への流量', unit: 'L/分', d: 2, get: bv('flow') },
    /* 1 回拍出量は 2 つを名前で区別する（キーの意味は変えない）。
     *   svFwd：前へ出る量（大動脈弁を正味で通った量。心拍出量 ÷ 心拍数と合う。数値の帯の大きい数字）
     *   sv・svTotal：左室の全部の拍出量（拡張末期容量 − 収縮末期容量。逆流があれば逆流のぶんも入る） */
    sv: { lab: '左室の全部の拍出量', unit: 'mL', d: 0, get: bv('sv') },
    svTotal: { lab: '左室の全部の拍出量', unit: 'mL', d: 0, get: bv('svTotal') },
    svFwd: { lab: '1 回拍出量（前へ出る量）', unit: 'mL', d: 0, get: bv('svFwd') },
    cvp: { lab: '中心静脈圧', unit: 'mmHg', d: 1, get: bv('cvp') },
    rap: { lab: '中心静脈圧', unit: 'mmHg', d: 1, get: bv('cvp') },
    lap: { lab: '左房圧', unit: 'mmHg', d: 1, get: bv('lap') },
    pla: { lab: '左房圧', unit: 'mmHg', d: 1, get: bv('lap') },
    papMean: { lab: '平均肺動脈圧', unit: 'mmHg', d: 0, get: bv('papMean') },
    pam: { lab: '平均肺動脈圧', unit: 'mmHg', d: 0, get: bv('papMean') },
    papSys: { lab: '肺動脈収縮期圧', unit: 'mmHg', d: 0, get: bv('papSys') },
    edv: { lab: '左室拡張末期容量', unit: 'mL', d: 0, get: bv('edv') },
    esv: { lab: '左室収縮末期容量', unit: 'mL', d: 0, get: bv('esv') },
    ef: { lab: '駆出率', unit: '%', d: 0, get: function (b) { return b ? num(b.ef) * 100 : NaN; } },
    edp: { lab: '左室拡張末期圧', unit: 'mmHg', d: 1, get: bv('edp') },
    ppv: { lab: '脈圧変動', unit: '%', d: 0, get: function (b, s) { return ppvValue(b, s).value; } },
    svv: { lab: '1 回拍出量変動', unit: '%', d: 0, get: bv('svv') },
    svr: { lab: '体血管抵抗', unit: 'dyn·秒/cm⁵', d: 0, get: bv('svr') },
    pvr: { lab: '肺血管抵抗', unit: 'dyn·秒/cm⁵', d: 0, get: bv('pvr') },
    ees: { lab: '収縮末期エラスタンス', unit: 'mmHg/mL', d: 2, get: bv('ees') },
    ea: { lab: '実効動脈エラスタンス', unit: 'mmHg/mL', d: 2, get: bv('ea') },
    coupling: { lab: '後負荷 ÷ 収縮性', unit: '', d: 2, get: bv('coupling') },
    pmsfSys: { lab: '平均体血管充満圧', unit: 'mmHg', d: 1, get: bv('pmsfSys') },
    do2: { lab: '酸素運搬量', unit: 'mL/分', d: 0, get: o2k('do2') },
    svo2: { lab: '混合静脈血酸素飽和度', unit: '%', d: 0, get: o2k('svo2') },
    er: { lab: '酸素摂取率', unit: '%', d: 0, get: o2k('er', 100) },
    cpp: { lab: '冠灌流圧', unit: 'mmHg', d: 0, get: bv('cpp') },
    pit: { lab: '胸腔内圧', unit: 'mmHg', d: 1, get: bv('pit') },
    pperi: { lab: '心嚢内圧', unit: 'mmHg', d: 1, get: bv('pperi') },
    dptiSpti: { lab: '心内膜下の需給の比', unit: '', d: 2, get: bv('dptiSpti') },
    regMv: { lab: '僧帽弁の逆流量', unit: 'mL', d: 0, get: bv('regMv') },
    regTv: { lab: '三尖弁の逆流量', unit: 'mL', d: 0, get: bv('regTv') },
    regAo: { lab: '大動脈弁の逆流量', unit: 'mL', d: 0, get: bv('regAo') },
    rvEdv: { lab: '右室拡張末期容量', unit: 'mL', d: 0, get: bv('rvEdv') },
    rvEf: { lab: '右室駆出率', unit: '%', d: 0, get: function (b) { return b ? num(b.rvEf) * 100 : NaN; } }
  };

  /* ============================================================
     4. 数値の帯
     ============================================================
     get：大きく出す値、sub：その下に小さく添える値、diff：記録 A と比べる量（dd は小数の桁）
     short：狭い画面で使う短い名前、term：用語集の見出し（押すと説明が出る） */

  // 補助循環があるか（記録のときは記録したときのつまみの値を見る）
  function assisted(b, s) {
    var p = (s && s.params) || (ui.engine && ui.engine.params && ui.engine.params()) || {};
    return (p.ecmo > 0) || (p.lvad > 0);
  }

  var TILES = [
    { id: 'bp', lab: '血圧', unit: 'mmHg', alt: true, term: '平均動脈圧',
      get: function (b) { return f(b.sbp) + '/' + f(b.dbp); },
      sub: function (b) { return '平均 ' + f(b.map); },
      diff: function (b) { return b.map; }, dd: 0, diffLab: '平均' },
    { id: 'hr', lab: '心拍数', unit: '/分', term: '心拍数', get: function (b) { return f(b.hr); }, diff: function (b) { return b.hr; }, dd: 0 },
    { id: 'co', lab: '心拍出量', short: '心拍出量', unit: 'L/分', term: '心拍出量',
      get: function (b) { return f(b.co, 1); },
      // 補助循環があるときは「心臓を通る流量」であることを添える
      sub: function (b, s) { return assisted(b, s) ? '心臓を通る分' : ''; },
      diff: function (b) { return b.co; }, dd: 1 },
    { id: 'flow', lab: '全身への流量', unit: 'L/分', term: '全身への流量',
      when: function (b, s) { return assisted(b, s); },
      get: function (b) { return f(b.flow, 1); },
      sub: function () { return '補助循環を含む'; },
      diff: function (b) { return b.flow; }, dd: 1 },
    /* 1 回拍出量：大きい数字は前へ出る量（svFwd。心拍出量 ÷ 心拍数と合う）。左室の全部の拍出量（svTotal）との差が
     * 2 mL を超えるとき（逆流・補助循環の脱血があるとき）だけ、「全部で …」を小さく添える。 */
    { id: 'sv', lab: '1 回拍出量', unit: 'mL', term: '1 回拍出量', get: function (b) { return f(b.svFwd); },
      sub: function (b) { return fin(b.svFwd) && fin(b.svTotal) && Math.abs(b.svTotal - b.svFwd) > 2 ? '全部で ' + f(b.svTotal) : ''; },
      diff: function (b) { return b.svFwd; }, dd: 0 },
    { id: 'cvp', lab: '中心静脈圧', unit: 'mmHg', term: '中心静脈圧',
      get: function (b) { return f(b.cvp, 1); }, diff: function (b) { return b.cvp; }, dd: 1 },
    { id: 'lap', lab: '左房圧', unit: 'mmHg', term: '左房圧', get: function (b) { return f(b.lap, 1); }, diff: function (b) { return b.lap; }, dd: 1 },
    { id: 'pap', lab: '肺動脈圧', unit: 'mmHg', alt: true, term: '肺動脈圧',
      get: function (b) { return f(b.papSys) + '/' + f(b.papDia); },
      sub: function (b) { return '平均 ' + f(b.papMean); },
      diff: function (b) { return b.papMean; }, dd: 0, diffLab: '平均' },
    // 名前は幅で変えない。狭い枠では「混合静脈血／酸素飽和度」の区切りで 2 行に折る（parts）
    { id: 'svo2', lab: '混合静脈血酸素飽和度', parts: ['混合静脈血', '酸素飽和度'], unit: '%', term: '混合静脈血酸素飽和度',
      get: function (b, s) { return s.o2 ? f(s.o2.svo2) : '—'; },
      sub: function (b, s) { return s.o2 && s.o2.limited ? '供給依存' : ''; },
      diff: function (b, s) { return s.o2 ? s.o2.svo2 : NaN; }, dd: 0 },
    // 脈圧変動は換気しているときだけ（無呼吸では意味がない）。読めないときは、値の代わりに理由を短く出す。
    { id: 'ppv', lab: '脈圧変動', unit: '%', term: '脈圧変動',
      when: function (b, s) { return !!b && (b.vent === 'ppv' || b.vent === 'spont'); },
      get: function (b, s) { var v = ppvValue(b, s); return fin(v.value) ? f(v.value) : '—'; },
      // 帯には短い理由だけを出し、長い理由は title と「?」（用語集の脈圧変動）で読めるようにする
      sub: function (b, s) { var v = ppvValue(b, s); return fin(v.value) ? '' : shortWhy(v.why); },
      subTitle: function (b, s) { var v = ppvValue(b, s); return fin(v.value) ? '' : v.why; },
      diff: function (b, s) { return ppvValue(b, s).value; }, dd: 0 }
  ];

  /* 読めない理由を、帯に入る短さにする（括弧の前まで。長い理由は title と用語集で読む） */
  function shortWhy(why) {
    if (!why) return '';
    var head = String(why).split('（')[0].trim();
    if (!head) return '読めません';
    if (/^無呼吸/.test(head)) return '無呼吸';
    if (/^呼吸 1 周期に入る拍/.test(head)) return '拍が足りません';
    if (/読めません|測れていません/.test(head)) return head;
    return head + 'では読めません';
  }

  /* 脈圧変動：計算が読めない理由を返したときは、値の代わりにその理由を短く出す。
   * 計算が理由を返さないときは、こちらで分かる範囲の理由（自発呼吸・不整脈・まだ測れていない）を出す。 */
  function ppvValue(b, s) {
    var c = s && s.cycle, v = c && fin(c.ppv) ? c.ppv : (b && fin(b.ppv) ? b.ppv : NaN);
    var why = (c && (c.ppvReason || c.ppvWhy || c.ppvNote)) || (b && (b.ppvWhy || b.ppvNote)) || null;
    if (c && c.ppvValid === false) return { value: NaN, why: why ? String(why) : '読めません' };
    if (c && c.ppvValid === true && fin(v)) return { value: v, why: '' };
    if (why && !fin(v)) return { value: NaN, why: String(why) };
    if (fin(v) && !why) return { value: v, why: '' };
    if (fin(v) && why) return { value: v, why: String(why) };
    if (b && b.vent === 'spont') return { value: NaN, why: '自発呼吸では読めません' };
    if (b && b.rhythm === 'af') return { value: NaN, why: '不整脈では読めません' };
    return { value: NaN, why: 'まだ測れていません' };
  }

  /* ============================================================
     5. すべての数値（引き出し）
     ============================================================
     行は { lab, get(beat, src), unit, term, when(beat, src) }。
     src は「いま」なら store、記録なら記録そのもの（どちらも cycle・vent・o2・eq を同じ名前で持つ）。
     計算の第 2 パスで増える項目は「値があれば出す」（when で消える）。 */

  function row(lab, get, unit, term, when) { return { lab: lab, get: get, unit: unit, term: term, when: when }; }
  // 値があるときだけ出す行（beat の候補のキーのうち、最初に見つかった数値を使う）
  function optRow(lab, keys, unit, d, term, scale) {
    var list = typeof keys === 'string' ? [keys] : keys;
    function pick(b, s) {
      var i, src = [b, s && s.cycle, s && s.vent, s && s.o2];
      for (i = 0; i < list.length; i++) {
        var k = list[i], j;
        for (j = 0; j < src.length; j++) if (src[j] && fin(src[j][k])) return src[j][k] * (scale || 1);
      }
      return NaN;
    }
    return row(lab, function (b, s) { var v = pick(b, s); return fin(v) ? f(v, d) : '—'; }, unit, term,
      function (b, s) { return fin(pick(b, s)); });
  }
  function o2v(s, key, d) { return s.o2 && fin(s.o2[key]) ? f(s.o2[key], d) : '—'; }
  function ventV(s, key, d) { return s.vent && fin(s.vent[key]) ? f(s.vent[key], d) : '—'; }
  function eqv(s, key, d) {
    var p = s.eq && s.eq.point;
    if (p && fin(p[key])) return f(p[key], d);
    return s.cycle && fin(s.cycle[key]) ? f(s.cycle[key], d) : '—';
  }

  /* 弁の行：計算が `lastBeat.valves.{av,mv,tv,pv}`（順流・逆流・逆流率・平均圧較差）を出していればそれを使い、
   * 無ければ第 1 パスからある逆流量（regAo など）だけを出す。 */
  var VALVES = [
    { k: 'av', name: '大動脈弁', old: 'regAo' },
    { k: 'mv', name: '僧帽弁', old: 'regMv' },
    { k: 'tv', name: '三尖弁', old: 'regTv' },
    { k: 'pv', name: '肺動脈弁', old: 'regPv' }
  ];
  function valveOf(b, k) { return (b && b.valves && b.valves[k]) || null; }
  function valveRows() {
    var rows = [];
    VALVES.forEach(function (v) {
      rows.push(row(v.name + 'の逆流量', function (b) {
        var x = valveOf(b, v.k);
        if (x && fin(x.reg)) return f(x.reg);
        return fin(b[v.old]) ? f(b[v.old]) : '—';
      }, 'mL', '逆流量', function (b) { return !!valveOf(b, v.k) || fin(b[v.old]); }));
      rows.push(row(v.name + 'の逆流率', function (b) {
        var x = valveOf(b, v.k);
        return x && fin(x.regFrac) ? f(x.regFrac * 100) : '—';
      }, '%', '逆流率', function (b) { var x = valveOf(b, v.k); return !!x && fin(x.regFrac); }));
      rows.push(row(v.name + 'の平均圧較差', function (b) {
        var x = valveOf(b, v.k);
        return x && fin(x.meanGrad) ? f(x.meanGrad, 1) : '—';
      }, 'mmHg', '平均圧較差', function (b) { var x = valveOf(b, v.k); return !!x && fin(x.meanGrad); }));
      rows.push(row(v.name + 'の順流量', function (b) {
        var x = valveOf(b, v.k);
        return x && fin(x.fwd) ? f(x.fwd) : '—';
      }, 'mL', null, function (b) { var x = valveOf(b, v.k); return !!x && fin(x.fwd); }));
    });
    return rows;
  }

  var ALL_ROWS = [
    { g: '体循環', rows: [
      row('収縮期血圧', function (b) { return f(b.sbp); }, 'mmHg', '収縮期血圧'),
      row('拡張期血圧', function (b) { return f(b.dbp); }, 'mmHg', '拡張期血圧'),
      row('平均動脈圧', function (b) { return f(b.map); }, 'mmHg', '平均動脈圧'),
      row('脈圧', function (b) { return f(b.pp); }, 'mmHg', '脈圧'),
      row('中心静脈圧', function (b) { return f(b.cvp, 1); }, 'mmHg', '中心静脈圧'),
      row('心拍数', function (b) { return f(b.hr); }, '/分', '心拍数'),
      row('心拍出量（心臓を通る流量）', function (b) { return f(b.co, 2); }, 'L/分', '心拍出量'),
      row('全身への流量（補助循環を含む）', function (b) { return f(b.flow, 2); }, 'L/分', '全身への流量'),
      row('体血管抵抗', function (b) { return f(b.svr); }, 'dyn·秒/cm⁵', '体血管抵抗'),
      row('平均体血管充満圧', function (b) { return f(b.pmsfSys, 1); }, 'mmHg', '平均体血管充満圧'),
      optRow('平均循環充満圧', ['pmcf', 'pmsf', 'pmsfTotal'], 'mmHg', 1, '平均循環充満圧'),
      row('静脈還流抵抗', function (b) { return fin(b.rvr) ? f(b.rvr / 0.06, 2) : '—'; }, 'mmHg·分/L', '静脈還流抵抗'),
      row('脈圧変動', function (b, s) { var v = ppvValue(b, s); return fin(v.value) ? f(v.value) : '—'; }, '%', '脈圧変動'),
      row('1 回拍出量変動', function (b) { return f(b.svv); }, '%', '1 回拍出量変動')
    ] },
    { g: '肺循環', rows: [
      row('肺動脈圧（収縮期／拡張期／平均）', function (b) { return f(b.papSys) + ' / ' + f(b.papDia) + ' / ' + f(b.papMean); }, 'mmHg', '肺動脈圧'),
      row('左房圧', function (b) { return f(b.lap, 1); }, 'mmHg', '左房圧'),
      row('肺静脈圧', function (b) { return f(b.pvp, 1); }, 'mmHg', null),
      row('肺血管抵抗', function (b) { return f(b.pvr); }, 'dyn·秒/cm⁵', '肺血管抵抗'),
      row('肺の細動脈の抵抗（肺気量の影響込み）', function (b, s) { return s.cycle && fin(s.cycle.rapEff) ? f(s.cycle.rapEff * 1333, 0) : '—'; }, 'dyn·秒/cm⁵', null)
    ] },
    { g: '左室', rows: [
      row(KEYS.svFwd.lab, function (b) { return f(b.svFwd); }, 'mL', '1 回拍出量'),
      row(KEYS.svTotal.lab, function (b) { return f(b.svTotal); }, 'mL', null),
      row('左室駆出率', function (b) { return f(b.ef * 100); }, '%', '駆出率'),
      row('左室の拡張末期容量', function (b) { return f(b.edv); }, 'mL', '拡張末期容量'),
      row('左室の収縮末期容量', function (b) { return f(b.esv); }, 'mL', '収縮末期容量'),
      row('左室の拡張末期圧', function (b) { return f(b.edp, 1); }, 'mmHg', '拡張末期圧'),
      row('左室の収縮末期圧', function (b) { return f(b.esp, 1); }, 'mmHg', null),
      row('収縮末期エラスタンス（心室全体）', function (b) { return f(b.ees, 2); }, 'mmHg/mL', '収縮末期エラスタンス'),
      optRow('収縮末期エラスタンス（自由壁）', ['eesFw'], 'mmHg/mL', 2, null),
      optRow('実測の収縮末期エラスタンス', ['eesMeasured', 'eesMeas', 'eesObs'], 'mmHg/mL', 2, '収縮末期エラスタンス'),
      row('実効動脈エラスタンス', function (b) { return f(b.ea, 2); }, 'mmHg/mL', '実効動脈エラスタンス'),
      optRow('実効動脈エラスタンス（前方の 1 回拍出量で割る）', ['eaFwd', 'eaForward'], 'mmHg/mL', 2, '実効動脈エラスタンス'),
      optRow('実効動脈エラスタンス（逆流を含む 1 回拍出量で割る）', ['eaTotal'], 'mmHg/mL', 2, '実効動脈エラスタンス'),
      optRow('後負荷 ÷ 収縮性（前方の 1 回拍出量で）', ['couplingFwd'], '', 2, '心室動脈連関'),
      row('後負荷 ÷ 収縮性', function (b) { return f(b.coupling, 2); }, '', '心室動脈連関'),
      row('左室の仕事量（ループの面積）', function (b) { return f(b.swLv); }, 'mmHg·mL', '1 回仕事量'),
      row('圧容積面積', function (b) { return f(b.pva); }, 'mmHg·mL', '圧容積面積'),
      row('心室中隔の変位（拍平均）', function (b, s) {
        var v = (s.cycle && fin(s.cycle.vsept)) ? s.cycle.vsept : (b.vsept && fin(b.vsept.mean) ? b.vsept.mean : NaN);
        return fin(v) ? f(v, 2) : '—';
      }, 'mL', '心室間の相互依存', function (b, s) {
        return (s.cycle && fin(s.cycle.vsept)) || !!(b.vsept && fin(b.vsept.mean));
      }),
      row('心室中隔の変位（拡張末期）', function (b) {
        var v = b.vsept;
        return v && fin(v.ed) ? f(v.ed, 2) : (fin(v) ? f(v, 2) : '—');
      }, 'mL', '心室間の相互依存', function (b) {
        return !!b && (fin(b.vsept) || (b.vsept && fin(b.vsept.ed)));
      })
    ] },
    { g: '右室', rows: [
      row('右室の拡張末期容量', function (b) { return f(b.rvEdv); }, 'mL', null),
      row('右室の収縮末期容量', function (b) { return f(b.rvEsv); }, 'mL', null),
      row('右室の 1 回拍出量', function (b) { return f(b.rvSv); }, 'mL', null),
      row('右室駆出率', function (b) { return f(b.rvEf * 100); }, '%', null),
      row('右室の拡張末期圧', function (b) { return f(b.rvEdp, 1); }, 'mmHg', null),
      row('右室の収縮末期圧', function (b) { return f(b.rvEsp, 1); }, 'mmHg', null),
      optRow('右室の実効の収縮末期エラスタンス', ['eesRvEff'], 'mmHg/mL', 2, null),
      row('右室の仕事量', function (b) { return f(b.swRv); }, 'mmHg·mL', '1 回仕事量')
    ] },
    { g: '弁', rows: valveRows() },
    { g: '循環平衡（周期平均）', rows: [
      row('周期の長さ', function (b, s) { return s.cycle ? f(s.cycle.dur, 2) : '—'; }, '秒', null),
      row('周期に入った拍の数', function (b, s) { return s.cycle ? f(s.cycle.beats) : '—'; }, '拍', null),
      row('平均右房圧', function (b, s) { return eqv(s, 'rap', 2); }, 'mmHg', '右房圧'),
      row('右房圧の正の部分の平均（大静脈がつぶれる分を除く）', function (b, s) { return eqv(s, 'raPos', 2); }, 'mmHg', '静脈還流'),
      row('平均左房圧', function (b, s) { return eqv(s, 'lap', 2); }, 'mmHg', '左房圧'),
      row('心臓と肺を通る流量', function (b, s) { return eqv(s, 'co', 2); }, 'L/分', '心拍出量'),
      row('全身への流量', function (b, s) { return eqv(s, 'flow', 2); }, 'L/分', '全身への流量'),
      row('静脈還流平面の係数 W', function (b, s) { return s.eq && s.eq.surface ? f(s.eq.surface.W, 2) : '—'; }, 'mmHg·秒/mL', '静脈還流平面'),
      row('平面の式の残差', function (b, s) { return s.eq && s.eq.surface ? f(s.eq.surface.residual, 1) : '—'; }, 'mL', null),
      row('統合心拍出量曲線の点の数', function (b, s) { return s.eq && s.eq.curve && s.eq.curve.points ? f(s.eq.curve.points.length) : '—'; }, '点', '統合心拍出量曲線'),
      row('胸腔内圧（平均）', function (b) { return f(b.pit, 1); }, 'mmHg', '胸腔内圧'),
      row('心嚢内圧（平均）', function (b) { return f(b.pperi, 1); }, 'mmHg', '心嚢内圧')
    ] },
    { g: '換気（周期ごと）', rows: [
      row('換気の様式', function (b) { return b.vent === 'ppv' ? '陽圧換気' : b.vent === 'spont' ? '自発呼吸' : '無呼吸'; }, '', null),
      row('最高気道内圧', function (b, s) { return ventV(s, 'peak', 1); }, 'cmH₂O', '気道内圧'),
      row('プラトー圧', function (b, s) { return ventV(s, 'plateau', 1); }, 'cmH₂O', 'プラトー圧'),
      row('設定した PEEP', function (b, s) { return ventV(s, 'peepSet', 1); }, 'cmH₂O', '呼気終末陽圧'),
      row('呼気終末の肺胞の圧（総 PEEP）', function (b, s) { return ventV(s, 'peepTotal', 1); }, 'cmH₂O', '呼気終末陽圧'),
      row('内因性 PEEP', function (b, s) { return ventV(s, 'peepI', 1); }, 'cmH₂O', '内因性 PEEP'),
      row('駆動圧', function (b, s) { return ventV(s, 'driving', 1); }, 'cmH₂O', '駆動圧'),
      row('呼吸器系のコンプライアンス', function (b, s) { return ventV(s, 'crs', 0); }, 'mL/cmH₂O', '呼吸器系コンプライアンス'),
      row('経肺圧', function (b, s) { return ventV(s, 'pl', 1); }, 'cmH₂O', '経肺圧'),
      row('肺の気量（機能的残気量からの増分）', function (b, s) { return s.cycle ? f(s.cycle.vl) : '—'; }, 'mL', null),
      optRow('呼気で出きらずに残った気量', ['trapped'], 'mL', 0, '内因性 PEEP')
    ] },
    { g: '酸素', rows: [
      row('動脈血酸素含量', function (b, s) { return o2v(s, 'cao2', 1); }, 'mL/dL', '動脈血酸素含量'),
      row('酸素運搬量', function (b, s) { return o2v(s, 'do2', 0); }, 'mL/分', '酸素運搬量'),
      row('酸素の需要', function (b, s) { return o2v(s, 'vo2Demand', 0); }, 'mL/分', '酸素消費量'),
      row('酸素消費量', function (b, s) { return o2v(s, 'vo2', 0); }, 'mL/分', '酸素消費量'),
      row('酸素の不足分', function (b, s) { return o2v(s, 'deficit', 0); }, 'mL/分', null),
      row('酸素摂取率', function (b, s) { return s.o2 && fin(s.o2.er) ? f(s.o2.er * 100) : '—'; }, '%', '酸素摂取率'),
      row('混合静脈血酸素飽和度', function (b, s) { return o2v(s, 'svo2', 0); }, '%', '混合静脈血酸素飽和度'),
      row('混合静脈血酸素分圧', function (b, s) { return o2v(s, 'pvo2', 0); }, 'mmHg', null),
      row('供給依存になる運搬量', function (b, s) { return o2v(s, 'do2Critical', 0); }, 'mL/分', '臨界の酸素運搬量'),
      row('供給依存か', function (b, s) { return s.o2 ? (s.o2.limited ? 'はい' : 'いいえ') : '—'; }, '', '供給依存')
    ] },
    { g: '心筋の需給', rows: [
      row('冠灌流圧の目安', function (b) { return f(b.cpp); }, 'mmHg', '冠灌流圧'),
      optRow('心内膜下の需給の比（拡張期 ÷ 収縮期の圧時間積）', ['dptiSpti'], '', 2, '心内膜下の需給の比'),
      row('酸素含量で補正した心内膜下の指標', function (b, s) {
        var x = s.o2 && s.o2.subendo;
        return x && fin(x.corrected) ? f(x.corrected, 1) : '—';
      }, 'mL/dL', '心内膜下の需給の比', function (b, s) { return !!(s.o2 && s.o2.subendo && fin(s.o2.subendo.corrected)); }),
      optRow('拡張期の圧時間積（供給の目安）', ['dpti'], 'mmHg·秒', 1, '拡張期圧時間係数'),
      optRow('収縮期の圧時間積（需要の目安）', ['spti', 'tti'], 'mmHg·秒', 1, '収縮期圧時間係数'),
      optRow('右室の供給 ÷ 需要', ['rvSupplyDemand'], '', 2, null),
      optRow('右室の冠灌流圧の目安', ['cppRv'], 'mmHg', 0, '冠灌流圧'),
      optRow('心拍数 × 収縮期血圧', ['rpp'], '', 0, null),
      row('左室の仕事量（ループの面積）', function (b) { return f(b.swLv); }, 'mmHg·mL', '1 回仕事量'),
      row('圧容積面積', function (b) { return f(b.pva); }, 'mmHg·mL', '圧容積面積'),
      row('収縮末期の位置エネルギー', function (b) { return f(b.pe); }, 'mmHg·mL', null)
    ] }
  ];

  function keyInfo(k) { return KEYS[k] || null; }
  // 内容が使うキーをすべて拾う（自動テストと点検用）
  function contentKeys() {
    var c = content(), out = {};
    function add(x) { if (typeof x === 'string') out[x] = 1; else if (x && typeof x.key === 'string') out[x.key] = 1; }
    function scan(o) {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(scan); return; }
      Object.keys(o).forEach(function (k) {
        if (k === 'expect' || k === 'monotone' || k === 'watch' || k === 'moves') {
          var v = o[k];
          (Array.isArray(v) ? v : [v]).forEach(add);
        }
        scan(o[k]);
      });
    }
    if (c) { scan(c.presets); scan(c.interventions); scan(c.scenarios); }
    return Object.keys(out);
  }

  ui.data = {
    KEYS: KEYS, keyInfo: keyInfo, contentKeys: contentKeys,
    knobs: knobs, oxygenKnobs: oxygenKnobs, knobsFromContent: knobsFromContent, knobK: knobK,
    presets: presets, interventions: interventions, scenarios: scenarios,
    TILES: TILES, ALL_ROWS: ALL_ROWS, ppvValue: ppvValue, shortWhy: shortWhy,
    glossary: glossary, term: term, readings: readings, howto: howto,
    limitsText: limitsText, notice: notice, references: references, reference: reference
  };
})();
