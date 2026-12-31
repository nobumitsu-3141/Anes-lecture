/* 出典の一覧（アプリの説明文で使った文献）
 *
 * ここに載せるのは、文献確認の作業で「本文」「抄録」「二次」のいずれかまで
 * 確かめられたものだけ。確かめられていないものは載せない。
 * 書誌は確認結果のとおりに写してある（記憶で補っていない）。
 *
 *   id       英小文字と数字の短い名前。用語集・図の読み方から参照する。
 *   level    '本文'：本文で確認、'抄録'：抄録で確認、'二次'：二次資料で確認。
 *   supports このアプリで何の根拠として使っているか（1 文）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    root.HemoContent = root.HemoContent || {};
    factory(root);
    module.exports = root.HemoContent;
  } else {
    root.HemoContent = root.HemoContent || {};
    factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function (root) {
  'use strict';

  root.HemoContent.references = [
    /* ---------------- 循環平衡（3 次元の枠組み） ---------------- */
    {
      id: 'uemura2004',
      authors: 'Uemura K, Sugimachi M, Kawada T, Kamiya A, Jin Y, Kashihara K, Sunagawa K',
      year: 2004,
      title: 'A novel framework of circulatory equilibrium',
      journal: 'Am J Physiol Heart Circ Physiol 2004;286(6):H2376-85',
      url: 'https://doi.org/10.1152/ajpheart.00654.2003',
      level: '抄録',
      supports: '静脈還流を右房圧と左房圧の 2 変数の平面で表す枠組みと、その式（イヌ 7 頭）。'
    },
    {
      id: 'uemura2005',
      authors: 'Uemura K, Kawada T, Kamiya A, Aiba T, Hidaka I, Sunagawa K, Sugimachi M',
      year: 2005,
      title: 'Prediction of circulatory equilibrium in response to changes in stressed blood volume',
      journal: 'Am J Physiol Heart Circ Physiol 2005;289(1):H301-7',
      url: 'https://doi.org/10.1152/ajpheart.01237.2004',
      level: '抄録',
      supports: '左心・右心の心拍出量曲線を対数関数で表し、負荷血液量を変えたときの平衡点を予測した報告。'
    },
    {
      id: 'bada2012',
      authors: 'Bada AA, Svendsen JH, Secher NH, Saltin B, Mortensen SP',
      year: 2012,
      title: 'Peripheral vasodilatation determines cardiac output in exercising humans: insight from atrial pacing',
      journal: 'J Physiol 2012;590(8):2051-2060',
      url: 'https://doi.org/10.1113/jphysiol.2011.225334',
      level: '本文',
      supports: '健康な男性 10 名が参加（平均 23 歳、45 度の半臥位、心拍出量はフィック法）。心房ペーシングで心拍数を最大 54/分 上げても心拍出量は変わらない（1 回拍出量が同じ割合で減る）。' +
        '安静時の試験（8 名）は、心拍数 67 → 118/分 で心拍出量 8.2 L/分 は変わらず、平均動脈圧 96 → 100 mmHg、全身の血管コンダクタンス 90.7 → 89.1 mL/分/mmHg（変化なし）、中心静脈圧は低下、肺動脈楔入圧は最初の段階で低下し最も速い段階ではもとの水準、血漿ノルアドレナリン 0.9 → 0.7 nmol/L（低下は安静時のみ）。' +
        '著者は、静脈還流が増えないので心拍数が上がるぶん 1 回拍出量が下がり、これは胸郭の外での静脈のつぶれを意味するとしている。収縮性の指標は動脈圧の波形の立ち上がりの速さから求めたもので、その低下は交感神経の活動の低下によるというより、前負荷の低下や拍の間隔の変化によると解釈されている。' +
        '序論では、迷走神経の遮断による心拍数の上昇は仰臥位では心拍出量を増やすが立位では増やさないという報告を挙げ、胸の中の血液量が大事だろうと述べている。'
    },
    {
      id: 'munch2014',
      authors: 'Munch GD, Svendsen JH, Damsgaard R, Secher NH, González-Alonso J, Mortensen SP',
      year: 2014,
      title: 'Maximal heart rate does not limit cardiovascular capacity in healthy humans: insight from right atrial pacing during maximal exercise',
      journal: 'J Physiol 2014;592(2):377-390',
      url: 'https://doi.org/10.1113/jphysiol.2013.262246',
      level: '抄録',
      supports: '健康な男性 12 名で、最大運動中に右房ペーシングで心拍数を 184 → 206/分 に上げても心拍出量は増えない（1 回拍出量と左室経壁充満圧が下がるため）。'
    },
    {
      id: 'ursino1998',
      authors: 'Ursino M',
      year: 1998,
      title: 'Interaction between carotid baroregulation and the pulsating heart: a mathematical model',
      journal: 'Am J Physiol 1998;275(5):H1733-H1747',
      url: 'https://doi.org/10.1152/ajpheart.1998.275.5.H1733',
      level: '抄録',
      supports: 'ペーシングで心拍数を上げると、中等度までは心拍出量が増え、その先は 1 回拍出量の低下で頭打ちになる（圧受容器反射を含む循環のモデルと実験の比較）。'
    },
    {
      id: 'sunagawa2017',
      authors: 'Sunagawa K',
      year: 2017,
      title: "Guyton's venous return curves should be taught at medical schools",
      journal: 'J Physiol Sci 2017;67(4):447-458',
      url: 'https://doi.org/10.1007/s12576-017-0533-0',
      level: '本文',
      supports: '古典的な図の限界（左心の前負荷を描けない）、平面の導出、静脈還流抵抗が実在の抵抗ではないこと。'
    },
    {
      id: 'sakamoto2011',
      authors: 'Sakamoto T, Murayama Y, Tanaka A, ほか',
      year: 2011,
      title: 'Impact of baroreflex on venous return surface',
      journal: 'Conf Proc IEEE Eng Med Biol Soc 2011:4295-6',
      url: 'https://doi.org/10.1109/IEMBS.2011.6091066',
      level: '抄録',
      supports: '圧受容器反射では平面の傾きが変わらず、平面が平行移動すること（イヌ 8 頭）。'
    },
    {
      id: 'sakamoto2015',
      authors: 'Sakamoto K, Saku K, Kishi T, ほか',
      year: 2015,
      title: 'Prediction of the impact of venoarterial extracorporeal membrane oxygenation on hemodynamics',
      journal: 'Am J Physiol Heart Circ Physiol 2015;308(8):H921-30',
      url: 'https://doi.org/10.1152/ajpheart.00603.2014',
      level: '抄録',
      supports: '静脈脱血・動脈送血を循環平衡の枠組みに組み込んだ報告（イヌ）。右室機能が低いと肺水腫が起こりうる。'
    },
    {
      id: 'kakino2017',
      authors: 'Kakino T, Saku K, Sakamoto T, ほか',
      year: 2017,
      title: 'Prediction of hemodynamics under left ventricular assist device',
      journal: 'Am J Physiol Heart Circ Physiol 2017;312(1):H80-H88',
      url: 'https://doi.org/10.1152/ajpheart.00617.2016',
      level: '抄録',
      supports: '左室補助を循環平衡の枠組みに組み込んだ報告（イヌ）。右房圧は負荷血液量の変化に敏感。'
    },
    {
      id: 'beard2011',
      authors: 'Beard DA, Feigl EO',
      year: 2011,
      title: "Understanding Guyton's venous return curves",
      journal: 'Am J Physiol Heart Circ Physiol 2011;301(3):H629-33',
      url: 'https://doi.org/10.1152/ajpheart.00228.2011',
      level: '抄録',
      supports: '静脈還流の解釈への批判（実験では流量が独立変数で右房圧は従属変数だったという再解析）。'
    },

    /* ---------------- 血液量・静脈還流 ---------------- */
    {
      id: 'magder2016',
      authors: 'Magder S',
      year: 2016,
      title: 'Volume and its relationship to cardiac output and venous return',
      journal: 'Crit Care 2016;20(1):271',
      url: 'https://doi.org/10.1186/s13054-016-1438-7',
      level: '抄録',
      supports: '負荷血液量と無負荷血液量の区別、流れを決めるのは負荷血液量（全体の約 30%）であること。'
    },
    {
      id: 'maas2009',
      authors: 'Maas JJ, Geerts BF, van den Berg PC, Pinsky MR, Jansen JR',
      year: 2009,
      title: 'Assessment of venous return curve and mean systemic filling pressure in postoperative cardiac surgery patients',
      journal: 'Crit Care Med 2009;37(3):912-8',
      url: 'https://doi.org/10.1097/CCM.0b013e3181961481',
      level: '抄録',
      supports: 'ヒトでの平均体血管充満圧の実測（基準 18.8、頭高位 14.5、容量負荷 29.1 mmHg）。'
    },
    {
      id: 'maas2012c',
      authors: 'Maas JJ, Pinsky MR, Aarts LP, Jansen JR',
      year: 2012,
      title: 'Bedside assessment of total systemic vascular compliance, stressed volume, and cardiac function curves in ICU patients',
      journal: 'Anesth Analg 2012;115(4):880-7',
      url: 'https://doi.org/10.1213/ANE.0b013e31825fb01d',
      level: '抄録',
      supports: 'ヒトの全身血管コンプライアンス約 64 mL/mmHg、負荷血液量 約 1265 mL（予測血液量の 28.5%）。'
    },
    {
      id: 'maas2013',
      authors: 'Maas JJ, Pinsky MR, de Wilde RB, de Jonge E, Jansen JR',
      year: 2013,
      title: 'Cardiac output response to norepinephrine in postoperative cardiac surgery patients',
      journal: 'Crit Care Med 2013;41(1):143-50',
      url: 'https://doi.org/10.1097/CCM.0b013e318265ea64',
      level: '抄録',
      supports: 'ノルアドレナリンで充満圧・血管抵抗・静脈還流抵抗が上がり、心拍出量は人により増減が分かれること。'
    },
    {
      id: 'persichini2012',
      authors: 'Persichini R, Silva S, Teboul JL, ほか',
      year: 2012,
      title: 'Effects of norepinephrine on mean systemic pressure and venous return in human septic shock',
      journal: 'Crit Care Med 2012;40(12):3146-53',
      url: 'https://doi.org/10.1097/CCM.0b013e318260c6c3',
      level: '抄録',
      supports: 'ノルアドレナリンの減量で平均体血管充満圧が 33 から 26 mmHg へ下がったこと（敗血症性ショック 16 例）。'
    },
    {
      id: 'convertino2015',
      authors: 'Convertino VA, Howard JT, Hinojosa-Laborde C, Cardin S, ほか',
      year: 2015,
      title: 'Individual-specific, beat-to-beat trending of significant human blood loss: the compensatory reserve',
      journal: 'Shock 2015;44 Suppl 1:27-32',
      url: 'https://pubmed.ncbi.nlm.nih.gov/25565640/',
      level: '抄録',
      supports: '健常者で約 1.2 L の出血でもバイタルサインに臨床的な変化が乏しかったこと。'
    },
    {
      id: 'mutschler2013',
      authors: 'Mutschler M, Nienaber U, Brockamp T, ほか',
      year: 2013,
      title: 'A critical reappraisal of the ATLS classification of hypovolaemic shock: does it really reflect clinical reality?',
      journal: 'Resuscitation 2013;84(3):309-13',
      url: 'https://pubmed.ncbi.nlm.nih.gov/22835498/',
      level: '抄録',
      supports: '古典的な出血の 4 段階分類に当てはまる外傷患者は 9.3% にとどまったこと。'
    },

    /* ---------------- 心室の力学・圧容積関係 ---------------- */
    {
      id: 'sunagawa1983',
      authors: 'Sunagawa K, Maughan WL, Burkhoff D, Sagawa K',
      year: 1983,
      title: 'Left ventricular interaction with arterial load studied in isolated canine ventricle',
      journal: 'Am J Physiol 1983;245(5 Pt 1):H773-80',
      url: 'https://doi.org/10.1152/ajpheart.1983.245.5.H773',
      level: '抄録',
      supports: '心室と動脈の負荷を圧容積の線で表し、交点から 1 回拍出量を予測する考え方（摘出イヌ心 8 例）。'
    },
    {
      id: 'bastos2020',
      authors: 'Bastos MB, Burkhoff D, Maly J, ほか',
      year: 2020,
      title: 'Invasive left ventricle pressure-volume analysis: overview and practical clinical implications',
      journal: 'Eur Heart J 2020;41(12):1286-1297',
      url: 'https://doi.org/10.1093/eurheartj/ehz552',
      level: '本文',
      supports: '僧帽弁逆流では等容収縮が短くなり、大動脈弁が閉じたあとも左室圧が左房圧を下回るまで容量が減ること。大動脈弁逆流では逆流のために等容弛緩が無くなること。逆流では 1 回拍出量（ループの幅）が「前へ出る量 ＋ 逆流量」になるため、全体の駆出率が収縮性を表さないこと。静脈脱血・動脈送血は左室の後負荷を上げ、大動脈弁の開放を妨げて自己の 1 回拍出量を減らすこと。'
    },
    {
      id: 'kelly1992',
      authors: 'Kelly RP, Ting CT, Yang TM, ほか',
      year: 1992,
      title: 'Effective arterial elastance as index of arterial vascular load in humans',
      journal: 'Circulation 1992;86(2):513-21',
      url: 'https://doi.org/10.1161/01.cir.86.2.513',
      level: '抄録',
      supports: '実効動脈エラスタンスの定義（収縮末期圧 ÷ 1 回拍出量）と、拍動性の負荷を含むこと。'
    },
    {
      id: 'chantler2008',
      authors: 'Chantler PD, Lakatta EG, Najjar SS',
      year: 2008,
      title: 'Arterial-ventricular coupling: mechanistic insights into cardiovascular performance at rest and during exercise',
      journal: 'J Appl Physiol 2008;105(4):1342-51',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2576043/',
      level: '本文',
      supports: '健常成人の実効動脈エラスタンスと収縮末期エラスタンスの目安、両者の比が狭い範囲に保たれること。'
    },
    {
      id: 'chen2001',
      authors: 'Chen CH, Fetics B, Nevo E, ほか',
      year: 2001,
      title: 'Noninvasive single-beat determination of left ventricular end-systolic elastance in humans',
      journal: 'J Am Coll Cardiol 2001;38(7):2028-34',
      url: 'https://doi.org/10.1016/s0735-1097(01)01651-5',
      level: '抄録',
      supports: '収縮末期エラスタンスを 1 拍から推定する方法と、収縮末期圧を収縮期血圧の 0.9 倍で近似する扱い。'
    },
    {
      id: 'klotz2006',
      authors: 'Klotz S, Hay I, Dickstein ML, ほか',
      year: 2006,
      title: 'Single-beat estimation of end-diastolic pressure-volume relationship: a novel method with potential for noninvasive application',
      journal: 'Am J Physiol Heart Circ Physiol 2006;291(1):H403-12',
      url: 'https://doi.org/10.1152/ajpheart.01240.2005',
      level: '抄録',
      supports: '拡張末期の圧容積関係を 1 点から推定する考え方（集団では正確、個々の心では誤差が大きい）。'
    },
    {
      id: 'alderman1976',
      authors: 'Alderman EL, Glantz SA',
      year: 1976,
      title: 'Acute hemodynamic interventions shift the diastolic pressure-volume curve in man',
      journal: 'Circulation 1976;54(4):662-71',
      url: 'https://doi.org/10.1161/01.cir.54.4.662',
      level: '抄録',
      supports: '拡張期の圧容積曲線が、昇圧や血管拡張で上下にずれること（ヒト 16 例）。'
    },
    {
      id: 'andersen2020',
      authors: 'Andersen ØS, Krogh MR, Boe E, Storsten P, Aalen JM, Larsen CK, ほか',
      year: 2020,
      title: 'Left bundle branch block increases left ventricular diastolic pressure during tachycardia due to incomplete relaxation',
      journal: 'J Appl Physiol 2020;128(4):729-738',
      url: 'https://doi.org/10.1152/japplphysiol.01002.2018',
      level: '抄録',
      supports: '頻脈で弛緩が終わり切らず拡張期圧が上がること（イヌ 13 頭、左脚ブロック下）。'
    },
    {
      id: 'suga1979',
      authors: 'Suga H',
      year: 1979,
      title: 'Total mechanical energy of a ventricle model and cardiac oxygen consumption',
      journal: 'Am J Physiol 1979;236(3):H498-505',
      url: 'https://doi.org/10.1152/ajpheart.1979.236.3.H498',
      level: '抄録',
      supports: '圧容積面積と 1 拍あたりの心筋酸素消費量が直線関係にあること（イヌ）。'
    },
    {
      id: 'khalafbeigui1979',
      authors: 'Khalafbeigui F, Suga H, Sagawa K',
      year: 1979,
      title: 'Left ventricular systolic pressure-volume area correlates with oxygen consumption',
      journal: 'Am J Physiol 1979;237(5):H566-9',
      url: 'https://doi.org/10.1152/ajpheart.1979.237.5.H566',
      level: '抄録',
      supports: '圧容積面積と酸素消費量の回帰（イヌ 13 心、相関係数 0.92）。'
    },
    {
      id: 'takaoka1993',
      authors: 'Takaoka H, Takeuchi M, Odake M, ほか',
      year: 1993,
      title: 'Comparison of hemodynamic determinants for myocardial oxygen consumption under different contractile states in human ventricle',
      journal: 'Circulation 1993;87(1):59-69',
      url: 'https://doi.org/10.1161/01.cir.87.1.59',
      level: '抄録',
      supports: 'ヒトで圧容積面積が心筋酸素消費量の最良の指標であり、収縮性を上げると関係が上方へずれること。'
    },

    /* ---------------- 心室間の相互作用・心膜 ---------------- */
    {
      id: 'maughan1987',
      authors: 'Maughan WL, Sunagawa K, Sagawa K',
      year: 1987,
      title: 'Ventricular systolic interdependence: volume elastance model in isolated canine hearts',
      journal: 'Am J Physiol 1987;253(6 Pt 2):H1381-90',
      url: 'https://doi.org/10.1152/ajpheart.1987.253.6.H1381',
      level: '抄録',
      supports: '左室自由壁・中隔・右室自由壁の 3 つの弾性区画と、心室間の相互作用の利得（イヌ摘出心）。'
    },
    {
      id: 'santamore1991',
      authors: 'Santamore WP, Burkhoff D',
      year: 1991,
      title: 'Hemodynamic consequences of ventricular interaction as assessed by model analysis',
      journal: 'Am J Physiol 1991;260(1 Pt 2):H146-57',
      url: 'https://doi.org/10.1152/ajpheart.1991.260.1.H146',
      level: '抄録',
      supports: '心室間の相互作用が、肺血管抵抗を上げたときの 1 回拍出量の低下を大きくすること（計算モデル）。'
    },
    {
      id: 'slinker1986',
      authors: 'Slinker BK, Glantz SA',
      year: 1986,
      title: 'End-systolic and end-diastolic ventricular interaction',
      journal: 'Am J Physiol 1986;251(5 Pt 2):H1062-75',
      url: 'https://doi.org/10.1152/ajpheart.1986.251.5.H1062',
      level: '抄録',
      supports: '中隔を介した直接の相互作用が、肺を経由する直列の相互作用より小さいこと（イヌ、心膜の有無で比が変わる）。'
    },
    {
      id: 'burkhoff1993',
      authors: 'Burkhoff D, Tyberg JV',
      year: 1993,
      title: 'Why does pulmonary venous pressure rise after onset of LV dysfunction: a theoretical analysis',
      journal: 'Am J Physiol 1993;265(5 Pt 2):H1819-28',
      url: 'https://doi.org/10.1152/ajpheart.1993.265.5.H1819',
      level: '抄録',
      supports: '左室の収縮性を下げただけでは肺静脈圧があまり上がらず、静脈の無負荷容量が減ると大きく上がること。'
    },
    {
      id: 'kearns2018',
      authors: 'Kearns MJ, Walley KR',
      year: 2018,
      title: 'Tamponade: hemodynamic and echocardiographic diagnosis',
      journal: 'Chest 2018;153(5):1266-1275',
      url: 'https://doi.org/10.1016/j.chest.2017.11.003',
      level: '抄録',
      supports: '心タンポナーデでの拡張期圧の均等化、充満圧の上昇と心拍出量の低下。'
    },
    {
      id: 'hamzaoui2013',
      authors: 'Hamzaoui O, Monnet X, Teboul JL',
      year: 2013,
      title: 'Pulsus paradoxus',
      journal: 'Eur Respir J 2013;42(6):1696-705',
      url: 'https://doi.org/10.1183/09031936.00138912',
      level: '抄録',
      supports: '奇脈の定義（吸気時の収縮期血圧の 10 mmHg を超える低下）と、心室間の直列・並列の相互依存。'
    },
    {
      id: 'adler2015',
      authors: 'Adler Y, Charron P, Imazio M, ほか',
      year: 2015,
      title: '2015 ESC Guidelines for the diagnosis and management of pericardial diseases',
      journal: 'Eur Heart J 2015;36(42):2921-2964',
      url: 'https://doi.org/10.1093/eurheartj/ehv318',
      level: '本文',
      supports: '心タンポナーデでの心腔内拡張期圧の均等化（通常 15〜30 mmHg）と奇脈の定義。'
    },

    /* ---------------- 換気と循環 ---------------- */
    {
      id: 'jellinek2000',
      authors: 'Jellinek H, Krenn H, Oczenski W, ほか',
      year: 2000,
      title: 'Influence of positive airway pressure on the pressure gradient for venous return in humans',
      journal: 'J Appl Physiol 2000;88(3):926-32',
      url: 'https://doi.org/10.1152/jappl.2000.88.3.926',
      level: '抄録',
      supports: '気道内圧を 0 から 15 cmH2O に上げると右房圧と充満圧が同程度に上がり、還流の圧較差は変わらなかったこと。'
    },
    {
      id: 'vandenberg2002',
      authors: 'van den Berg PC, Jansen JR, Pinsky MR',
      year: 2002,
      title: 'Effect of positive pressure on venous return in volume-loaded cardiac surgical patients',
      journal: 'J Appl Physiol 2002;92(3):1223-31',
      url: 'https://doi.org/10.1152/japplphysiol.00487.2001',
      level: '抄録',
      supports: '輸液が足りている心臓手術後の患者 42 人では、気道内圧を 20 cmH2O まで上げても心拍出量も右室拡張末期容量も変わらなかったこと。右房圧の上昇の多くが腹腔内圧の上昇で打ち消される（比 0.73±0.36）。'
    },
    {
      id: 'hasenfuss1994',
      authors: 'Hasenfuss G, Holubarsch C, Hermann HP, Astheimer K, Pieske B, Just H',
      year: 1994,
      title: 'Influence of the force-frequency relationship on haemodynamics and left ventricular function in patients with non-failing hearts and in patients with dilated cardiomyopathy',
      journal: 'Eur Heart J 1994;15(2):164-170',
      url: 'https://doi.org/10.1093/oxfordjournals.eurheartj.a060471',
      level: '抄録',
      supports: '心不全のない患者 8 名と拡張型心筋症の患者 9 名。右室ペーシングで心拍数を洞調律の少し上から 100・120・140/分 へ上げると、心係数は心不全のない群で 2.9 → 3.5 L/分/m² に増え、拡張型心筋症では 2.6 → 2.2 に減った。左室圧の立ち上がりの最大速度は、心不全のない群で 1388 → 1671 mmHg/秒 に上がり、不全心では変わらなかった。'
    },
    {
      id: 'rokamp2014',
      authors: 'Rokamp KZ, Olesen ND, Larsson HBW, Hansen AE, Seifert T, Nielsen HB, Secher NH, Rostrup E',
      year: 2014,
      title: 'Glycopyrrolate does not influence the visual or motor-induced increase in regional cerebral perfusion',
      journal: 'Front Physiol 2014;5:45',
      url: 'https://doi.org/10.3389/fphys.2014.00045',
      level: '本文',
      supports: '健康な若い男性 11 名（仰臥位、磁気共鳴画像の装置の中）にグリコピロレート（1.9 ± 0.34 mg。心拍数がそれ以上上がらなくなるまで）を入れると、心拍数 56 → 114/分、心拍出量 5.6 → 8.0 L/分、1 回拍出量 101 → 71 mL、平均動脈圧 86 → 92 mmHg（有意差なし）、拡張期血圧 69 → 82 mmHg。心拍出量と 1 回拍出量は、橈骨動脈圧の波形から求めた値。'
    },
    {
      id: 'kelbaek1991',
      authors: 'Kelbaek H, Marving J, Hvid-Jacobsen K, Nielsen SL',
      year: 1991,
      title: 'Effects of atropine on left ventricular volumes and ejection and filling rates at rest and during exercise',
      journal: 'Br J Clin Pharmacol 1991;32(5):585-589',
      url: 'https://doi.org/10.1111/j.1365-2125.1991.tb03956.x',
      level: '抄録',
      supports: '健康な若い男性 8 名（放射性核種による心室造影）。アトロピンで、立位の安静時の心拍数は 67 → 114/分、心拍出量は 4.05 → 5.17 L/分。1 回拍出量・左室拡張末期容量・収縮末期容量は減った。仰臥位でも変化はほぼ同じだった。'
    },
    {
      id: 'rozenman1984',
      authors: 'Rozenman Y, Weiss AT, Atlan H, Gotsman MS',
      year: 1984,
      title: 'Left ventricular function during atrial pacing: a radionuclide angiographic study',
      journal: 'Clin Cardiol 1984;7(6):349-355',
      url: 'https://doi.org/10.1002/clc.4960070606',
      level: '抄録',
      supports: '正常者 10 名の心房ペーシング（放射性核種による心室造影）。心拍数が上がるにつれて拡張末期容量・収縮末期容量・1 回拍出量が減り、心拍出量と駆出率は変わらなかった。'
    },
    {
      id: 'ingels1977',
      authors: 'Ingels NB, Ricci DR, Daughters GT ほか',
      year: 1977,
      title: 'Effects of heart rate augmentation on left ventricular volumes and cardiac output of the transplanted human heart',
      journal: 'Circulation 1977;56(3 Suppl):II32-II37',
      url: 'https://pubmed.ncbi.nlm.nih.gov/328184/',
      level: '抄録',
      supports: '心移植の 12〜64 日後の 11 名（神経の切れた移植心）。心房ペーシングで心拍数を平均 40/分 上げると、拡張末期容量 −19%、1 回拍出量 −31% で、心拍出量は変わらなかった。'
    },
    {
      id: 'metting1989b',
      authors: 'Metting PJ, Kostrzewski KA, Stein PM, Stoos BA, Britton SL',
      year: 1989,
      title: 'Quantitative contribution of systemic vascular autoregulation in acute hypertension in conscious dogs',
      journal: 'J Clin Invest 1989;84(6):1900-1905',
      url: 'https://doi.org/10.1172/JCI114377',
      level: '抄録',
      supports: '反射を保った覚醒イヌ 9 頭。昇圧薬で平均動脈圧を 50% 上げたとき、圧の上昇が引き起こした抵抗の上昇（自己調節）は、バソプレシンでは昇圧の約 4 分の 3 を占めたが、アンジオテンシン II とノルアドレナリンでは有意な成分が見つからなかった。'
    },
    {
      id: 'leier1977',
      authors: 'Leier CV, Webel J, Bush CA',
      year: 1977,
      title: 'The cardiovascular effects of the continuous infusion of dobutamine in patients with severe cardiac failure',
      journal: 'Circulation 1977;56(3):468-472',
      url: 'https://doi.org/10.1161/01.cir.56.3.468',
      level: '抄録',
      supports: '左室不全と低心拍出量の患者 25 人にドブタミン（10〜15 µg/kg/分）を 72 時間続けて入れた。うち 9 人で、心係数は 1.97 → 3.33 L/分/m² に上がり、肺動脈楔入圧は 28 → 18 mmHg に下がった。心拍数と血圧に有意な変化はなかった。'
    },
    {
      id: 'hill2009',
      authors: 'Hill MA, Meininger GA, Davis MJ, Laher I',
      year: 2009,
      title: 'Therapeutic potential of pharmacologically targeting arteriolar myogenic tone',
      journal: 'Trends Pharmacol Sci 2009;30(7):363-374',
      url: 'https://doi.org/10.1016/j.tips.2009.04.008',
      level: '抄録',
      supports: '細動脈の筋原性の応答の定義（血管の中の圧が上がると縮み、下がると広がる）と、それが血管抵抗の設定・自己調節による局所の血流の制御・毛細血管圧の制御の鍵であること。'
    },
    {
      id: 'metting1988',
      authors: 'Metting PJ, Strader JR, Britton SL',
      year: 1988,
      title: 'Evaluation of whole body autoregulation in conscious dogs',
      journal: 'Am J Physiol 1988;255(1 Pt 2):H44-H52',
      url: 'https://doi.org/10.1152/ajpheart.1988.255.1.H44',
      level: '抄録',
      supports: '覚醒したイヌで動脈圧を対照の 75% へ下げて 2 時間保っても、全末梢抵抗は下がらず、全身としての心拍出量の自己調節は起きなかった（自律神経・アンジオテンシン II・バソプレシンを遮断しても同じ）。8 時間を超えると有意な自己調節が現れた。'
    },
    {
      id: 'metting1989',
      authors: 'Metting PJ, Stein PM, Stoos BA, Kostrzewski KA, Britton SL',
      year: 1989,
      title: 'Systemic vascular autoregulation amplifies pressor responses to vasoconstrictor agents',
      journal: 'Am J Physiol 1989;256(1 Pt 2):R98-R105',
      url: 'https://doi.org/10.1152/ajpregu.1989.256.1.R98',
      level: '抄録',
      supports: '自律神経節を遮断した覚醒イヌ 7 頭で、昇圧薬による平均動脈圧の上昇のうち、圧の上昇が引き起こした抵抗の上昇（自己調節）によるぶんは、バソプレシンで 74%、ノルアドレナリンで 62%、アンジオテンシン II で 34% だった。自己調節は昇圧を打ち消すのではなく大きくする。'
    },
    {
      id: 'meng2019',
      authors: 'Meng L, Wang Y, Zhang L, McDonagh DL',
      year: 2019,
      title: 'Heterogeneity and variability in pressure autoregulation of organ blood flow: lessons learned over 100+ years',
      journal: 'Crit Care Med 2019;47(3):436-448',
      url: 'https://doi.org/10.1097/CCM.0000000000003569',
      level: '抄録',
      supports: '圧に対する自己調節の強さは臓器で大きく違う。強いのは脳・脊髄・心臓・腎、骨格筋は中くらい、胃・小腸・大腸・肝・膵などの内臓はほとんどが弱い。'
    },
    {
      id: 'xing2013',
      authors: 'Xing CY, Cao TS, Yuan LJ, ほか',
      year: 2013,
      title: 'Mechanism study of pulsus paradoxus using mechanical models',
      journal: 'PLoS One 2013;8(2):e57512',
      url: 'https://doi.org/10.1371/journal.pone.0057512',
      level: '抄録',
      supports: '奇脈の大きさを決めるのは、呼吸による胸腔内圧の変化の大きさ・左右心室の圧の差・心嚢内圧の 3 つであること（機械モデルでの検討）。'
    },
    {
      id: 'sarkar2018',
      authors: 'Sarkar M, Bhardwaj R, Madabhavi I, ほか',
      year: 2018,
      title: 'Pulsus paradoxus',
      journal: 'Clin Respir J 2018;12(8):2321-31',
      url: 'https://doi.org/10.1111/crj.12912',
      level: '抄録',
      supports: '奇脈の定義（吸気での収縮期血圧の 10 mmHg を超える低下）と、その機序に胸腔内圧の大きな振れ・左右心室の相互作用・左室後負荷の増加が関わること。'
    },
    {
      id: 'berger2016',
      authors: 'Berger D, Moller PW, Weber A, ほか',
      year: 2016,
      title: 'Effect of PEEP, blood volume, and inspiratory hold maneuvers on venous return',
      journal: 'Am J Physiol Heart Circ Physiol 2016;311(3):H794-806',
      url: 'https://doi.org/10.1152/ajpheart.00931.2015',
      level: '抄録',
      supports: 'PEEP を 5 から 10 cmH2O に上げると充満圧が上がり、静脈還流抵抗は変わらなかったこと（ブタ）。'
    },
    {
      id: 'pinsky1984',
      authors: 'Pinsky MR',
      year: 1984,
      title: 'Determinants of pulmonary arterial flow variation during respiration',
      journal: 'J Appl Physiol 1984;56(5):1237-45',
      url: 'https://doi.org/10.1152/jappl.1984.56.5.1237',
      level: '抄録',
      supports: '陽圧換気の吸気が右房の経壁圧を下げ、右室の 1 回拍出量を減らすこと（イヌ）。'
    },
    {
      id: 'fougeres2010',
      authors: 'Fougères E, Teboul JL, Richard C, ほか',
      year: 2010,
      title: 'Hemodynamic impact of a positive end-expiratory pressure setting in acute respiratory distress syndrome: importance of the volume status',
      journal: 'Crit Care Med 2010;38(3):802-7',
      url: 'https://pubmed.ncbi.nlm.nih.gov/19926983/',
      level: '抄録',
      supports: 'PEEP を 5 から 13 cmH2O に上げたとき、心係数が 13% 下がり肺血管抵抗と右房圧が上がったこと（急性呼吸窮迫症候群 21 例）。'
    },
    {
      id: 'pelosi1995',
      authors: 'Pelosi P, Cereda M, Foti G, Giacomini M, Pesenti A',
      year: 1995,
      title: 'Alterations of lung and chest wall mechanics in patients with acute lung injury: effects of positive end-expiratory pressure',
      journal: 'Am J Respir Crit Care Med 1995;152(2):531-7',
      url: 'https://pubmed.ncbi.nlm.nih.gov/7633703/',
      level: '抄録',
      supports: '麻酔・筋弛緩下の正常成人の肺エラスタンス 9.3、胸壁エラスタンス 5.6 cmH2O/L。'
    },
    {
      id: 'pelosi1999',
      authors: 'Pelosi P, Ravagnan I, Giurati G, ほか',
      year: 1999,
      title: 'Positive end-expiratory pressure improves respiratory function in obese but not in normal subjects during anesthesia and paralysis',
      journal: 'Anesthesiology 1999;91(5):1221-31',
      url: 'https://doi.org/10.1097/00000542-199911000-00011',
      level: '抄録',
      supports: '麻酔・筋弛緩下の正常体格での呼吸器系・肺・胸壁のエラスタンス（16.4／10.3／6.1 cmH2O/L）。'
    },
    {
      id: 'akoumianaki2014',
      authors: 'Akoumianaki E, Maggiore SM, Valenza F, ほか',
      year: 2014,
      title: 'The application of esophageal pressure measurement in patients with respiratory failure',
      journal: 'Am J Respir Crit Care Med 2014;189(5):520-31',
      url: 'https://doi.org/10.1164/rccm.201312-2193CI',
      level: '抄録',
      supports: '食道内圧が胸膜腔内圧の変化を代表し、気道内圧が肺と胸壁のエラスタンスに配分されること。'
    },
    {
      id: 'gattinoni2019',
      authors: 'Gattinoni L, Giosa L, Bonifazi M, ほか',
      year: 2019,
      title: 'Targeting transpulmonary pressure to prevent ventilator-induced lung injury',
      journal: 'Expert Rev Respir Med 2019;13(8):737-746',
      url: 'https://doi.org/10.1080/17476348.2019.1638767',
      level: '抄録',
      supports: '経肺圧が、ある気道内圧のもとで肺と胸壁のエラスタンスの関係に依存すること。'
    },
    {
      id: 'amato2015',
      authors: 'Amato MBP, Meade MO, Slutsky AS, ほか',
      year: 2015,
      title: 'Driving pressure and survival in the acute respiratory distress syndrome',
      journal: 'N Engl J Med 2015;372(8):747-755',
      url: 'https://doi.org/10.1056/NEJMsa1410639',
      level: '抄録',
      supports: '駆動圧の定義（1 回換気量 ÷ 呼吸器系コンプライアンス ＝ プラトー圧 − PEEP）。'
    },
    {
      id: 'hakim1982',
      authors: 'Hakim TS, Michel RP, Chang HK',
      year: 1982,
      title: 'Effect of lung inflation on pulmonary vascular resistance by arterial and venous occlusion',
      journal: 'J Appl Physiol 1982;53(5):1110-5',
      url: 'https://doi.org/10.1152/jappl.1982.53.5.1110',
      level: '抄録',
      supports: '肺を陽圧で膨らませると肺血管抵抗が曲線的に上がること（摘出イヌ肺葉）。'
    },

    /* ---------------- 輸液反応性の指標 ---------------- */
    {
      id: 'michard2000',
      authors: 'Michard F, Boussat S, Chemla D, ほか',
      year: 2000,
      title: 'Relation between respiratory changes in arterial pulse pressure and fluid responsiveness in septic patients with acute circulatory failure',
      journal: 'Am J Respir Crit Care Med 2000;162(1):134-8',
      url: 'https://doi.org/10.1164/ajrccm.162.1.9903035',
      level: '抄録',
      supports: '脈圧変動 13% が輸液反応群と非反応群を分けたこと（人工呼吸下の敗血症 40 例）。'
    },
    {
      id: 'debacker2005',
      authors: 'De Backer D, Heenen S, Piagnerelli M, Koch M, Vincent JL',
      year: 2005,
      title: 'Pulse pressure variations to predict fluid responsiveness: influence of tidal volume',
      journal: 'Intensive Care Med 2005;31(4):517-23',
      url: 'https://doi.org/10.1007/s00134-005-2586-4',
      level: '抄録',
      supports: '脈圧変動が当てになるのは 1 回換気量が 8 mL/kg 以上のときに限られること。'
    },
    {
      id: 'chaves2024',
      authors: 'Chaves RCF, Barbas CSV, Queiroz VNF, ほか',
      year: 2024,
      title: 'Assessment of fluid responsiveness using pulse pressure variation, stroke volume variation, plethysmographic variability index, central venous pressure, and inferior vena cava variation',
      journal: 'Crit Care 2024;28:289',
      url: 'https://doi.org/10.1186/s13054-024-05078-9',
      level: '抄録',
      supports: '脈圧変動の平均閾値 11.5%（69 研究、2711 例）と曲線下面積 0.87。'
    },
    {
      id: 'monnet2016',
      authors: 'Monnet X, Marik PE, Teboul JL',
      year: 2016,
      title: 'Prediction of fluid responsiveness: an update',
      journal: 'Ann Intensive Care 2016;6:111',
      url: 'https://doi.org/10.1186/s13613-016-0216-7',
      level: '抄録',
      supports: '脈圧変動・1 回拍出量変動が信頼できるのは厳しい条件のもとに限られること。'
    },

    /* ---------------- 薬・麻酔 ---------------- */
    {
      id: 'dewit2016',
      authors: 'de Wit F, van Vliet AL, de Wilde RB, ほか',
      year: 2016,
      title: 'The effect of propofol on haemodynamics: cardiac output, venous return, mean systemic filling pressure, and vascular resistances',
      journal: 'Br J Anaesth 2016;116(6):784-9',
      url: 'https://doi.org/10.1093/bja/aew126',
      level: '抄録',
      supports: 'プロポフォールの濃度を上げると平均動脈圧・充満圧・静脈還流抵抗・体血管抵抗が下がること。'
    },
    {
      id: 'zucker2022',
      authors: 'Zucker M, Kagan G, Adi N, Ronel I, ほか',
      year: 2022,
      title: 'Changes in mean systemic filling pressure as an estimate of hemodynamic response to anesthesia induction using propofol',
      journal: 'BMC Anesthesiol 2022;22(1):234（PMC9306094）',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9306094/',
      level: '本文',
      supports: 'プロポフォール 2 mg/kg の導入で平均体血管充満圧が 25 から 17 mmHg、心拍出量が 6.1 から 4.8 L/分へ下がったこと（15 例）。'
    },
    {
      id: 'umehara2006',
      authors: 'Umehara S, Tanaka M, Nishikawa T',
      year: 2006,
      title: 'Effects of sevoflurane anesthesia on carotid-cardiac baroreflex responses in humans',
      journal: 'Anesth Analg 2006;102(1):38-44',
      url: 'https://pubmed.ncbi.nlm.nih.gov/16368802/',
      level: '抄録',
      supports: 'セボフルラン 2% で心拍の圧受容器反射の最大利得が 3.84 から 1.04 ms/mmHg へ下がったこと。'
    },
    {
      id: 'nagasaki2001',
      authors: 'Nagasaki G, Tanaka M, Nishikawa T',
      year: 2001,
      title: 'The recovery profile of baroreflex control of heart rate after isoflurane or sevoflurane anesthesia in humans',
      journal: 'Anesth Analg 2001;93(5):1127-31',
      url: 'https://pubmed.ncbi.nlm.nih.gov/11682380/',
      level: '抄録',
      supports: 'イソフルラン・セボフルラン麻酔中に心拍の圧受容器感度が覚醒時より 50〜60% 下がったこと。'
    },
    {
      id: 'ebert1992',
      authors: 'Ebert TJ, Muzi M, Berens R, Goff D, Kampine JP',
      year: 1992,
      title: 'Sympathetic responses to induction of anesthesia in humans with propofol or etomidate',
      journal: 'Anesthesiology 1992;76(5):725-33',
      url: 'https://pubmed.ncbi.nlm.nih.gov/1575340/',
      level: '抄録',
      supports: 'プロポフォールで降圧に対する心拍の反射が弱まり、筋交感神経活動が大きく下がること。'
    },
    {
      id: 'cannesson2012',
      authors: 'Cannesson M, Jian Z, Chen G, Vu TQ, Hatib F',
      year: 2012,
      title: 'Effects of phenylephrine on cardiac output and venous return depend on the position of the heart on the Frank-Starling relationship',
      journal: 'J Appl Physiol 2012;113(2):281-9',
      url: 'https://doi.org/10.1152/japplphysiol.00126.2012',
      level: '抄録',
      supports: 'フェニレフリンの心拍出量への効果が前負荷への依存の程度で逆になること（ブタ 8 頭）。'
    },
    {
      id: 'rebet2016',
      authors: 'Rebet O, Andremont O, Gérard JL, Fellahi JL, Hanouz JL, Fischer MO',
      year: 2016,
      title: 'Preload dependency determines the effects of phenylephrine on cardiac output in anaesthetised patients: A prospective observational study',
      journal: 'Eur J Anaesthesiol 2016;33(9):638-44',
      url: 'https://pubmed.ncbi.nlm.nih.gov/27164015/',
      level: '抄録',
      supports: '麻酔下のヒトで、前負荷に依存しない状態ではフェニレフリンにより心係数と 1 回拍出量が下がったこと。'
    },
    {
      id: 'feneck2001',
      authors: 'Feneck RO, Sherry KM, Withington PS, Oduro-Dominah A',
      year: 2001,
      title: 'Comparison of the hemodynamic effects of milrinone with dobutamine in patients after cardiac surgery',
      journal: 'J Cardiothorac Vasc Anesth 2001;15(3):306-15',
      url: 'https://doi.org/10.1053/jcan.2001.23274',
      level: '抄録',
      supports: 'ドブタミンは心拍数と動脈圧をより大きく上げ、ミルリノンは楔入圧をより大きく下げること（120 例）。'
    },
    {
      id: 'ogilvie1991',
      authors: 'Ogilvie RI, Zborowska-Sluis D',
      year: 1991,
      title: 'Effects of nitroglycerin and nitroprusside on vascular capacitance of anesthetized ganglion-blocked dogs',
      journal: 'J Cardiovasc Pharmacol 1991;18(4):574-80',
      url: 'https://doi.org/10.1097/00005344-199110000-00014',
      level: '抄録',
      supports: 'ニトログリセリンが血管の硬さを変えずに容量（無負荷血液量）を増やし、充満圧を下げること（イヌ）。'
    },
    {
      id: 'ryman1986',
      authors: 'Ryman KS, Kubo SH, Lystash J, Stone G, Cody RJ',
      year: 1986,
      title: 'Effect of nicardipine on rest and exercise hemodynamics in chronic congestive heart failure',
      journal: 'Am J Cardiol 1986;58(7):583-8',
      url: 'https://doi.org/10.1016/0002-9149(86)90280-8',
      level: '抄録',
      supports: 'ニカルジピンで平均動脈圧・体血管抵抗・楔入圧が下がり、心係数と 1 回拍出量が増えたこと（重症心不全 10 例）。'
    },
    {
      id: 'creaghbrown2009',
      authors: 'Creagh-Brown BC, Griffiths MJD, Evans TW',
      year: 2009,
      title: 'Bench-to-bedside review: inhaled nitric oxide therapy in adults',
      journal: 'Crit Care 2009;13(3):221',
      url: 'https://doi.org/10.1186/cc7734',
      level: '抄録',
      supports: '吸入一酸化窒素が肺血管を選択的に拡張して肺血管抵抗を下げること。'
    },
    {
      id: 'morelli2013',
      authors: 'Morelli A, Ertmer C, Westphal M, ほか',
      year: 2013,
      title: 'Effect of heart rate control with esmolol on hemodynamic and clinical outcomes in patients with septic shock',
      journal: 'JAMA 2013;310(16):1683-91',
      url: 'https://doi.org/10.1001/jama.2013.278477',
      level: '抄録',
      supports: '敗血症性ショックで心拍数を下げると 1 回拍出量係数が増えた例があること（154 例の試験）。'
    },
    {
      id: 'russell2008',
      authors: 'Russell JA, Walley KR, Singer J, ほか',
      year: 2008,
      title: 'Vasopressin versus norepinephrine infusion in patients with septic shock',
      journal: 'N Engl J Med 2008;358(9):877-87',
      url: 'https://doi.org/10.1056/NEJMoa067373',
      level: '抄録',
      supports: '低用量バソプレシンの位置づけ（28 日死亡率でノルアドレナリンと差がなかったこと）。'
    },
    {
      id: 'olsen2023',
      authors: 'Olsen F, Hård af Segerstad M, Dalla K, Ricksten SE, Nellgård B',
      year: 2023,
      title: 'Fractional spinal anesthesia and systemic hemodynamics in frail elderly hip fracture patients',
      journal: 'F1000Res 2023;12:210',
      url: 'https://doi.org/10.12688/f1000research.130387.3',
      level: '抄録',
      supports: '分割投与の脊髄くも膜下麻酔で平均動脈圧が最大 17% 下がり、著者が静脈拡張による還流低下を主因としたこと。'
    },
    {
      id: 'joris1993',
      authors: 'Joris JL, Noirot DP, Legrand MJ, Jacquet NJ, Lamy ML',
      year: 1993,
      title: 'Hemodynamic changes during laparoscopic cholecystectomy',
      journal: 'Anesth Analg 1993;76(5):1067-71',
      url: 'https://pubmed.ncbi.nlm.nih.gov/8484509/',
      level: '抄録',
      supports: '腹腔内圧 14 mmHg の気腹で平均動脈圧が約 35% 上がり、心係数が約 20% 下がったこと（15 例）。'
    },
    {
      id: 'sessler2019',
      authors: 'Sessler DI, Bloomstone JA, Aronson S, ほか',
      year: 2019,
      title: 'Perioperative Quality Initiative consensus statement on intraoperative blood pressure, risk and outcomes for elective surgery',
      journal: 'Br J Anaesth 2019;122(5):563-574',
      url: 'https://pubmed.ncbi.nlm.nih.gov/30916004/',
      level: '抄録',
      supports: '術中の平均動脈圧 60〜70 mmHg 未満が、心筋障害・急性腎障害・死亡と関連すること。'
    },
    {
      id: 'evans2021',
      authors: 'Evans L, Rhodes A, Alhazzani W, ほか',
      year: 2021,
      title: 'Surviving Sepsis Campaign: international guidelines for management of sepsis and septic shock 2021',
      journal: 'Intensive Care Med 2021;47(11):1181-1247',
      url: 'https://doi.org/10.1007/s00134-021-06506-y',
      level: '本文',
      supports: '敗血症性ショックで昇圧薬を使うときの平均動脈圧の初期目標 65 mmHg。'
    },

    /* ---------------- 補助循環 ---------------- */
    {
      id: 'burkhoff2015',
      authors: 'Burkhoff D, Sayer G, Doshi D, Uriel N',
      year: 2015,
      title: 'Hemodynamics of mechanical circulatory support',
      journal: 'J Am Coll Cardiol 2015;66(23):2663-2674',
      url: 'https://doi.org/10.1016/j.jacc.2015.10.017',
      level: '抄録',
      supports: '補助循環は血液を抜く場所と戻す場所によって血行動態への働きが違うこと。'
    },
    {
      id: 'ostadal2018',
      authors: 'Ostadal P, Mlcek M, Gorhan H, Simundic I, Strunina S, Hrachovina M, Krüger A, Vondrakova D, ほか',
      year: 2018,
      title: 'Electrocardiogram-synchronized pulsatile extracorporeal life support preserves left ventricular function and coronary flow in a porcine model of cardiogenic shock',
      journal: 'PLoS One 2018;13(4):e0196321',
      url: 'https://doi.org/10.1371/journal.pone.0196321',
      level: '抄録',
      supports: '静脈脱血・動脈送血では左室の後負荷が増えて左室機能が落ちることが繰り返し示されている、という記述（抄録の導入文。この論文自体はブタの心原性ショックのモデル）。'
    },
    {
      id: 'kawashima2011',
      authors: 'Kawashima D, Gojo S, Nishimura T, ほか',
      year: 2011,
      title: 'Left ventricular mechanical support with Impella provides more ventricular unloading in heart failure than extracorporeal membrane oxygenation',
      journal: 'ASAIO J 2011;57(3):169-76',
      url: 'https://doi.org/10.1097/MAT.0b013e31820e121c',
      level: '抄録',
      supports: '左室から脱血する装置のほうが圧容積面積をより大きく減らすこと（イヌ 6 頭）。'
    },
    {
      id: 'kawaguchi1999',
      authors: 'Kawaguchi O, Pae WE, Daily BB, Pierce WS',
      year: 1999,
      title: 'Ventriculoarterial coupling with intra-aortic balloon pump in acute ischemic heart failure',
      journal: 'J Thorac Cardiovasc Surg 1999;117(1):164-71',
      url: 'https://doi.org/10.1016/s0022-5223(99)70482-4',
      level: '抄録',
      supports: '大動脈内バルーンパンピングで実効動脈エラスタンスが下がり、1 回拍出量が増えたこと（子ウシ 12 頭）。'
    },
    {
      id: 'parissis2016',
      authors: 'Parissis H, Graham V, Lampridis S, Lau M, Hooks G, Mhandu PC',
      year: 2016,
      title: 'IABP: history-evolution-pathophysiology-indications: what we need to know',
      journal: 'J Cardiothorac Surg 2016;11:122',
      url: 'https://doi.org/10.1186/s13019-016-0513-0',
      level: '二次',
      supports: '大動脈内バルーンパンピングの膨張・収縮のタイミング、心拍出量 0.5〜1.0 L/分 の増加という総説の記述。'
    },

    /* ---------------- 冠循環・心内膜下の需給 ---------------- */
    {
      id: 'hoffman2014',
      authors: 'Hoffman JIE, Buckberg GD',
      year: 2014,
      title: 'The myocardial oxygen supply:demand index revisited',
      journal: 'J Am Heart Assoc 2014;3(1):e000285',
      url: 'https://doi.org/10.1161/JAHA.113.000285',
      level: '二次',
      supports: '拡張期圧時間係数と収縮期圧時間係数の定義、その比の目安（肥大のない心臓で 0.45 未満、補正値で 9 未満。総説の本文の結論で確認）。'
    },
    {
      id: 'salvi2021',
      authors: 'Salvi P, Baldi C, Scalise F, ほか',
      year: 2021,
      title: 'Comparison Between Invasive and Noninvasive Methods to Estimate Subendocardial Oxygen Supply and Demand Imbalance',
      journal: 'J Am Heart Assoc 2021;10(17):e021207',
      url: 'https://doi.org/10.1161/JAHA.121.021207',
      level: '二次',
      supports: '心内膜下の需給の比の測り方と、左室の拡張期圧を無視すると過大評価になること。'
    },
    {
      id: 'duncker2015',
      authors: 'Duncker DJ, Koller A, Merkus D, Canty JM',
      year: 2015,
      title: 'Regulation of coronary blood flow in health and ischemic heart disease',
      journal: 'Prog Cardiovasc Dis 2015;57(5):409-22',
      url: 'https://doi.org/10.1016/j.pcad.2014.12.002',
      level: '二次',
      supports: '冠血流の自己調節の下限（心内膜下で約 40 mmHg）と、心内膜下の血流が主に拡張期に流れること。'
    },
    {
      id: 'vanwolferen2008',
      authors: 'van Wolferen SA, Marcus JT, Westerhof N, ほか',
      year: 2008,
      title: 'Right coronary artery flow impairment in patients with pulmonary hypertension',
      journal: 'Eur Heart J 2008;29(1):120-7',
      url: 'https://doi.org/10.1093/eurheartj/ehm567',
      level: '抄録',
      supports: '健常では右冠動脈の血流が収縮期と拡張期でほぼ等しく、肺高血圧では収縮期の血流が減ること。'
    },

    /* ---------------- 調律・心房の寄与 ---------------- */
    {
      id: 'bonow1983',
      authors: 'Bonow RO, Frederick TM, Bacharach SL, Green MV, Goose PW, Maron BJ, Rosing DR',
      year: 1983,
      title: 'Atrial systole and left ventricular filling in hypertrophic cardiomyopathy: effect of verapamil',
      journal: 'Am J Cardiol 1983;51(8):1386-91',
      url: 'https://doi.org/10.1016/0002-9149(83)90317-x',
      level: '抄録',
      supports: '左室の 1 回拍出量のうち心房収縮の間に充満した割合（正常の志願者 16 ± 8%、肥大型心筋症 31 ± 18%、核医学による測定）。'
    },
    {
      id: 'clark1997',
      authors: 'Clark DM, Plumb VJ, Epstein AE, Kay GN',
      year: 1997,
      title: 'Hemodynamic effects of an irregular sequence of ventricular cycle lengths during atrial fibrillation',
      journal: 'J Am Coll Cardiol 1997;30(4):1039-45',
      url: 'https://doi.org/10.1016/s0735-1097(97)00254-4',
      level: '抄録',
      supports: '平均の心拍数が同じでも、間隔が不規則なだけで心拍出量が約 15% 低くなること。'
    },

    /* ---------------- 基準範囲・計測 ---------------- */
    {
      id: 'humbert2022',
      authors: 'Humbert M, Kovacs G, Hoeper MM, ほか',
      year: 2022,
      title: '2022 ESC/ERS Guidelines for the diagnosis and treatment of pulmonary hypertension',
      journal: 'Eur Heart J 2022;43(38):3618-3731',
      url: 'https://doi.org/10.1093/eurheartj/ehac237',
      level: '本文',
      supports: '肺高血圧の定義（平均肺動脈圧 20 mmHg 超）と右心カテーテルの基準範囲（右房圧・肺動脈圧・楔入圧・心拍出量・混合静脈血酸素飽和度）。'
    },
    {
      id: 'kovacs2009',
      authors: 'Kovacs G, Berghold A, Scheidl S, Olschewski H',
      year: 2009,
      title: 'Pulmonary arterial pressure during rest and exercise in healthy subjects: a systematic review',
      journal: 'Eur Respir J 2009;34(4):888-94',
      url: 'https://doi.org/10.1183/09031936.00145608',
      level: '抄録',
      supports: '健常者の安静時の平均肺動脈圧 14.0 ± 3.3 mmHg（47 研究、1187 人）。'
    },
    {
      id: 'konstantinides2019',
      authors: 'Konstantinides SV, Meyer G, Becattini C, ほか',
      year: 2019,
      title: '2019 ESC Guidelines for the diagnosis and management of acute pulmonary embolism',
      journal: 'Eur Respir J 2019;54(3):1901647',
      url: 'https://doi.org/10.1183/13993003.01647-2019',
      level: '本文',
      supports: '肥大していない右室は平均肺動脈圧 40 mmHg を超える圧を出せないこと、中隔の左方偏位による左室充満の障害。'
    },
    {
      id: 'lang2015',
      authors: 'Lang RM, Badano LP, Mor-Avi V, ほか',
      year: 2015,
      title: 'Recommendations for cardiac chamber quantification by echocardiography in adults',
      journal: 'J Am Soc Echocardiogr 2015;28(1):1-39 / Eur Heart J Cardiovasc Imaging 2015;16:233-271',
      url: 'https://doi.org/10.1016/j.echo.2014.10.003',
      level: '本文',
      supports: '心エコーでの左室容量・駆出率の基準値と、右室機能の閾値（三尖弁輪収縮期移動距離 17 mm 未満が異常など）。'
    },
    {
      id: 'kawelboehm2025',
      authors: 'Kawel-Boehm N, ほか',
      year: 2025,
      title: 'SCMR reference values ("normal values") in CMR: 2025 update',
      journal: 'J Cardiovasc Magn Reson 2025;27:101853',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12159681/',
      level: '本文',
      supports: '心臓 MRI による左室・右室の容量と駆出率の基準値（成人）。'
    },
    {
      id: 'mukherjee2025',
      authors: 'Mukherjee M, ほか',
      year: 2025,
      title: 'Guidelines for the echocardiographic assessment of the right heart in adults and special considerations in pulmonary hypertension',
      journal: 'J Am Soc Echocardiogr 2025;38(3):141-186（訂正あり：J Am Soc Echocardiogr 2025;38(7):641、doi:10.1016/j.echo.2025.05.001）',
      url: 'https://doi.org/10.1016/j.echo.2025.01.006',
      level: '本文',
      supports: '下大静脈の径と虚脱率からの右房圧の推定、三尖弁逆流の最高流速からの肺動脈収縮期圧、右室機能の指標の基準値。'
    },
    {
      id: 'nagueh2025',
      authors: 'Nagueh SF, ほか',
      year: 2025,
      title: 'Recommendations for the Evaluation of Left Ventricular Diastolic Function by Echocardiography and for Heart Failure With Preserved Ejection Fraction Diagnosis: An Update From the American Society of Echocardiography',
      journal: 'J Am Soc Echocardiogr 2025;38(7):537-569',
      url: 'https://doi.org/10.1016/j.echo.2025.03.011',
      level: '本文',
      supports: '拡張能と左房圧の判定の手順（E 波、e′、E/e′、三尖弁逆流速度の閾値）と、その適用外の条件。'
    },
    {
      id: 'nagueh1997',
      authors: 'Nagueh SF, Middleton KJ, Kopelen HA, Zoghbi WA, Quiñones MA',
      year: 1997,
      title: 'Doppler tissue imaging: a noninvasive technique for evaluation of left ventricular relaxation and estimation of filling pressures',
      journal: 'J Am Coll Cardiol 1997;30(6):1527-1533',
      url: 'https://doi.org/10.1016/s0735-1097(97)00344-6',
      level: '抄録',
      supports: 'E 波と e′ の比から左房圧（肺動脈楔入圧）を推定する回帰式。'
    },
    {
      id: 'sharifov2016',
      authors: 'Sharifov OF, Schiros CG, Aban I, Denney TS, Gupta H',
      year: 2016,
      title: "Diagnostic Accuracy of Tissue Doppler Index E/e' for Evaluating Left Ventricular Filling Pressure and Diastolic Dysfunction/Heart Failure With Preserved Ejection Fraction: A Systematic Review and Meta-Analysis",
      journal: 'J Am Heart Assoc 2016;5(1):e002530',
      url: 'https://doi.org/10.1161/JAHA.115.002530',
      level: '抄録',
      supports: '駆出率が保たれた患者では E/e′ の感度が低いこと（24〜37%、特異度 91〜98%）。'
    },
    {
      id: 'haji2014',
      authors: 'Haji DL, Ali MM, Royse A, Canty DJ, Clarke S, Royse CF',
      year: 2014,
      title: 'Interatrial septum motion but not Doppler assessment predicts elevated pulmonary capillary wedge pressure in patients undergoing cardiac surgery',
      journal: 'Anesthesiology 2014;121(4):719-729',
      url: 'https://doi.org/10.1097/ALN.0000000000000392',
      level: '抄録',
      supports: '全身麻酔・陽圧換気の導入後は E/e′ を含むドプラの指標と楔入圧の相関が悪くなること（冠動脈手術の 27 例）。'
    },
    {
      id: 'chemla2004',
      authors: 'Chemla D, Castelain V, Humbert M, ほか',
      year: 2004,
      title: 'New formula for predicting mean pulmonary artery pressure using systolic pulmonary artery pressure',
      journal: 'Chest 2004;126(4):1313-1317',
      url: 'https://pubmed.ncbi.nlm.nih.gov/15486398/',
      level: '抄録',
      supports: '平均肺動脈圧を収縮期圧から推定する式（0.61 × 収縮期圧 ＋ 2 mmHg）。'
    },
    {
      id: 'fisher2009',
      authors: 'Fisher MR, Forfia PR, Chamera E, ほか',
      year: 2009,
      title: 'Accuracy of Doppler echocardiography in the hemodynamic assessment of pulmonary hypertension',
      journal: 'Am J Respir Crit Care Med 2009;179(7):615-621',
      url: 'https://doi.org/10.1164/rccm.200811-1691OC',
      level: '抄録',
      supports: '心エコーで推定した肺動脈収縮期圧が、侵襲的測定と 10 mmHg 以上ずれる例が約半数あったこと。'
    },
    {
      id: 'zoghbi2017',
      authors: 'Zoghbi WA, Adams D, Bonow RO, ほか',
      year: 2017,
      title: 'Recommendations for noninvasive evaluation of native valvular regurgitation',
      journal: 'J Am Soc Echocardiogr 2017;30(4):303-371',
      url: 'https://doi.org/10.1016/j.echo.2017.01.007',
      level: '本文',
      supports: '弁逆流の重症度の基準（逆流量・逆流率・有効逆流弁口面積）と、1 回拍出量を流出路から求める式。'
    },
    {
      id: 'baumgartner2017',
      authors: 'Baumgartner H, Hung J, Bermejo J, ほか',
      year: 2017,
      title: 'Recommendations on the echocardiographic assessment of aortic valve stenosis: a focused update',
      journal: 'J Am Soc Echocardiogr 2017;30(4):372-392',
      url: 'https://doi.org/10.1016/j.echo.2017.02.009',
      level: '本文',
      supports: '大動脈弁狭窄の重症度（最高流速 4 m/s 以上、平均圧較差 40 mmHg 以上、弁口面積 1.0 cm² 以下）と連続の式。'
    },
    {
      id: 'otto2020',
      authors: 'Otto CM, Nishimura RA, Bonow RO, ほか',
      year: 2020,
      title: '2020 ACC/AHA Guideline for the management of patients with valvular heart disease',
      journal: 'Circulation 2021;143(5):e72-e227',
      url: 'https://doi.org/10.1161/CIR.0000000000000923',
      level: '本文',
      supports: '弁膜症の重症度の段階（大動脈弁狭窄・僧帽弁狭窄・大動脈弁逆流・僧帽弁逆流・三尖弁逆流）。'
    },
    {
      id: 'dorosz2012',
      authors: 'Dorosz JL, Lezotte DC, Weitzenkamp DA, Allen LA, Salcedo EE',
      year: 2012,
      title: 'Performance of 3-dimensional echocardiography in measuring left ventricular volumes and ejection fraction: a systematic review and meta-analysis',
      journal: 'J Am Coll Cardiol 2012;59(20):1799-1808',
      url: 'https://doi.org/10.1016/j.jacc.2012.01.037',
      level: '抄録',
      supports: '心エコーの左室容量が心臓 MRI より小さく出ること（3 次元心エコーの系統的レビュー。二次元心エコーも比較した 9 研究では、二次元の拡張末期容量が平均 48 mL 小さい）。'
    },
    {
      id: 'chemla1998',
      authors: 'Chemla D, Hébert JL, Coirault C, ほか',
      year: 1998,
      title: 'Total arterial compliance estimated by stroke volume-to-aortic pulse pressure ratio in humans',
      journal: 'Am J Physiol 1998;274(2):H500-505',
      url: 'https://doi.org/10.1152/ajpheart.1998.274.2.H500',
      level: '抄録',
      supports: '動脈コンプライアンスを 1 回拍出量 ÷ 脈圧で近似する方法（安静時のヒト 31 例）。'
    },
    {
      id: 'grillo2020',
      authors: 'Grillo A, Salvi P, Furlanis G, ほか',
      year: 2020,
      title: 'Mean arterial pressure estimated by brachial pulse wave analysis and comparison with currently used algorithms',
      journal: 'J Hypertens 2020;38(11):2161-2168',
      url: 'https://doi.org/10.1097/HJH.0000000000002564',
      level: '抄録',
      supports: '平均動脈圧を「拡張期圧 ＋ 脈圧 ÷ 3」で推定する式の偏り（約 5 mmHg 低く出る）と個人差。'
    },
    {
      id: 'joosten2017',
      authors: 'Joosten A, Desebbe O, Suehiro K, ほか',
      year: 2017,
      title: 'Accuracy and precision of non-invasive cardiac output monitoring devices in perioperative medicine: a systematic review and meta-analysis',
      journal: 'Br J Anaesth 2017;118(3):298-310',
      url: 'https://doi.org/10.1093/bja/aew461',
      level: '抄録',
      supports: '非侵襲の心拍出量計の誤差率が、許容とされる 30% を超えること。'
    },
    {
      id: 'cigarroa1989',
      authors: 'Cigarroa RG, Lange RA, Williams RH, Bedotto JB, Hillis LD',
      year: 1989,
      title: 'Underestimation of cardiac output by thermodilution in patients with tricuspid regurgitation',
      journal: 'Am J Med 1989;86(4):417-20',
      url: 'https://doi.org/10.1016/0002-9343(89)90339-2',
      level: '抄録',
      supports: '三尖弁逆流があると熱希釈法の心拍出量が低く出ること。'
    },
    {
      id: 'levarge2014',
      authors: 'LeVarge BL, Pomerantsev E, Channick RN',
      year: 2014,
      title: 'Reliance on end-expiratory wedge pressure leads to misclassification of pulmonary hypertension',
      journal: 'Eur Respir J 2014;44(2):425-434',
      url: 'https://doi.org/10.1183/09031936.00209313',
      level: '抄録',
      supports: '肺動脈楔入圧を呼気終末で読む慣習と、その読み方で分類が変わりうること。'
    },
    {
      id: 'tello2019',
      authors: 'Tello K, Wan J, Dalmer A, ほか',
      year: 2019,
      title: 'Validation of the TAPSE/PASP ratio for the assessment of RV-arterial coupling in severe pulmonary hypertension',
      journal: 'Circ Cardiovasc Imaging 2019;12(9):e009047',
      url: 'https://pubmed.ncbi.nlm.nih.gov/31500448/',
      level: '抄録',
      supports: '右室と肺動脈の釣り合いを三尖弁輪収縮期移動距離と肺動脈収縮期圧の比で見る考え方と、右室のエラスタンスは非侵襲では測れないこと。'
    },

    /* ---------------- 酸素の需給 ---------------- */
    {
      id: 'severinghaus1979',
      authors: 'Severinghaus JW',
      year: 1979,
      title: 'Simple, accurate equations for human blood O2 dissociation computations',
      journal: 'J Appl Physiol 1979;46(3):599-602',
      url: 'https://doi.org/10.1152/jappl.1979.46.3.599',
      level: '抄録',
      supports: '酸素飽和度と酸素分圧を相互に変換する式（このアプリの酸素解離曲線）。'
    },
    {
      id: 'collins2015',
      authors: 'Collins JA, Rudenski A, Gibson J, Howard L, O\u2019Driscoll R',
      year: 2015,
      title: 'Relating oxygen partial pressure, saturation and content: the haemoglobin-oxygen dissociation curve',
      journal: 'Breathe 2015;11(3):194-201',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4666443/',
      level: '本文',
      supports: '簡便式の大規模な検証（3524 検体で平均 0.16% の差）と、正常成人の P50 が約 26 mmHg であること。'
    },
    {
      id: 'ronco1993',
      authors: 'Ronco JJ, Fenwick JC, Tweeddale MG, ほか',
      year: 1993,
      title: 'Identification of the critical oxygen delivery for anaerobic metabolism in critically ill septic and nonseptic humans',
      journal: 'JAMA 1993;270(14):1724-30',
      url: 'https://pubmed.ncbi.nlm.nih.gov/8411504/',
      level: '抄録',
      supports: '臨界の酸素運搬量（3.8〜4.5 mL/分/kg）と臨界の酸素摂取率（約 0.6）、最大の摂取率（0.74〜0.80）。'
    },
    {
      id: 'shibutani1983',
      authors: 'Shibutani K, Komatsu T, Kubal K, ほか',
      year: 1983,
      title: 'Critical level of oxygen delivery in anesthetized man',
      journal: 'Crit Care Med 1983;11(8):640-3',
      url: 'https://doi.org/10.1097/00003246-198308000-00010',
      level: '抄録',
      supports: '麻酔下のヒトでの臨界の酸素運搬量 330 mL/分/m²。'
    },
    {
      id: 'lieberman2000',
      authors: 'Lieberman JA, Weiskopf RB, Kelley SD, ほか',
      year: 2000,
      title: 'Critical oxygen delivery in conscious humans is less than 7.3 ml O2 x kg(-1) x min(-1)',
      journal: 'Anesthesiology 2000;92(2):407-13',
      url: 'https://pubmed.ncbi.nlm.nih.gov/10691227/',
      level: '抄録',
      supports: '意識のある健常者では、酸素運搬量 7.3 mL/分/kg まで下げても酸素消費量と乳酸が変わらなかったこと。'
    },
    {
      id: 'weiskopf1998',
      authors: 'Weiskopf RB, Viele MK, Feiner J, ほか',
      year: 1998,
      title: 'Human cardiovascular and metabolic response to acute, severe isovolemic anemia',
      journal: 'JAMA 1998;279(3):217-21',
      url: 'https://pubmed.ncbi.nlm.nih.gov/9438742/',
      level: '抄録',
      supports: '健常者でヘモグロビン 5 g/dL まで下げても酸素消費量と乳酸が増えなかったこと。'
    },
    {
      id: 'svo2review2011',
      authors: 'van Beest P, Wietasch G, Scheeren T, Spronk P, Kuiper M',
      year: 2011,
      title: 'Clinical review: use of venous oxygen saturations as a goal - a yet unfinished puzzle',
      journal: 'Crit Care 2011;15(5):232',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3334733/',
      level: '本文',
      supports: '混合静脈血酸素飽和度の正常範囲 65〜75% と、飽和度が正常・高値でも組織の酸素不足は否定できないこと。'
    },
    {
      id: 'boulain2014',
      authors: 'Boulain T, Garot D, Vignon P, ほか',
      year: 2014,
      title: 'Prevalence of low central venous oxygen saturation in the first hours of intensive care unit admission and associated mortality in septic shock patients: a prospective multicentre study',
      journal: 'Crit Care 2014;18(6):609',
      url: 'https://pubmed.ncbi.nlm.nih.gov/25529124/',
      level: '抄録',
      supports: '乳酸が正常でも中心静脈血酸素飽和度が 70% 未満の例が少なくないこと（敗血症性ショック 363 例）。'
    },
    {
      id: 'yarimizu2024',
      authors: 'Yarimizu K, Onodera Y, Suzuki H, Nakane M, ほか',
      year: 2024,
      title: 'Changes in oxygen supply-demand balance during induction of general anesthesia: an exploratory study using remimazolam',
      journal: 'J Anesth 2024;38(5):622-630（PMC11415443）',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC11415443/',
      level: '本文',
      supports: '全身麻酔の導入後に酸素消費量が覚醒時より約 2 割下がったこと（探索的研究、11 例）。'
    },
    /* ---------------- 推定の式（「数値から始める」と共通。id は js/patient.js と同じ） ---------------- */
    {
      id: 'mosteller1987',
      authors: 'Mosteller RD',
      year: 1987,
      title: 'Simplified calculation of body-surface area',
      journal: 'N Engl J Med 1987;317:1098（原著は未確認。式は Int J Pediatr Adolesc Med 2021 の本文で確認）',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8356100',
      level: '二次',
      supports: '体表面積 ＝ √(身長 cm × 体重 kg ÷ 3600)'
    },
    {
      id: 'dubois1916',
      authors: 'Du Bois D, Du Bois EF',
      year: 1916,
      title: 'A formula to estimate the approximate surface area if height and weight be known',
      journal: 'Arch Intern Med 1916（原著は未確認。公開論文 3 本の表で係数が一致）',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12691230/',
      level: '二次',
      supports: '体表面積 ＝ 0.007184 × 体重^0.425 × 身長^0.725'
    },
    {
      id: 'nadler1962',
      authors: 'Nadler SB, Hidalgo JU, Bloch T',
      year: 1962,
      title: 'Prediction of blood volume in normal human adults',
      journal: 'Surgery 1962;51:224-232（原著は未確認。公開論文 3 本で係数が一致）',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13818159/',
      level: '二次',
      supports: '循環血液量の目安（男女別の式）。肥満の補正がなく、現代の集団で最大 15% 過小という指摘（J Clin Apher 2025）'
    },
    {
      id: 'oberholzer2024',
      authors: 'Oberholzer L ほか',
      year: 2024,
      title: 'Determinants and reference values for blood volume and total hemoglobin mass in women and men',
      journal: 'Am J Hematol 2024;99:88-98',
      url: 'https://doi.org/10.1002/ajh.27162',
      level: '本文',
      supports: 'Nadler の式は、一酸化炭素の再呼吸法で測った循環血液量を 15.6% 低く見積もった'
    },
    {
      id: 'narang2014',
      authors: 'Narang N, Thibodeau JT, Levine BD, ほか',
      year: 2014,
      title: 'Inaccuracy of estimated resting oxygen uptake in the clinical setting',
      journal: 'Circulation 2014;129(2):203-210',
      url: 'https://doi.org/10.1161/CIRCULATIONAHA.113.003334',
      level: '抄録',
      supports: '実測 241 ± 57 mL/分（成人 535 人）。推定式は 25% を超えるずれが 17〜25% の人で起きた'
    },
    {
      id: 'razminia2004',
      authors: 'Razminia M, Trivedi A, Molnar J, ほか',
      year: 2004,
      title: 'Validation of a new formula for mean arterial pressure calculation',
      journal: 'Catheter Cardiovasc Interv 2004;63(4):419-425',
      url: 'https://doi.org/10.1002/ccd.20217',
      level: '抄録',
      supports: '平均動脈圧 ＝ 拡張期 ＋ (0.33 ＋ 0.0012 × 心拍数) × 脈圧（12 人）'
    },
    {
      id: 'nibp2026',
      authors: 'Schwartz J, Al-Sadawi M, Mattimore D, Singh A, Kalogeropoulos A',
      year: 2026,
      title: 'Reliability of noninvasive blood pressure monitoring during atrial fibrillation ablation under general anesthesia',
      journal: 'J Cardiothorac Vasc Anesth 2026;40(7):2026-2033',
      url: 'https://doi.org/10.1053/j.jvca.2026.03.003',
      level: '抄録',
      supports: 'カフは収縮期を平均 3.5 mmHg 過小、拡張期・平均を 2.3・1.4 mmHg 過大。収縮期の個人内 SD 12.3 mmHg'
    },
    {
      id: 'long2026',
      authors: 'Long E ほか',
      year: 2026,
      title: 'Artificial intelligence-enabled non-invasive quantification of left ventricular end-systolic pressure: an in silico analysis',
      journal: 'BMC Cardiovasc Disord 2026;26（シミュレーションで作った成人 3837 人の値での検証）',
      url: 'https://doi.org/10.1186/s12872-026-06358-8',
      level: '二次',
      supports: '上腕の血圧だけの式（0.9 × 収縮期血圧など）は、シミュレーション上の侵襲的な収縮末期圧と r ＝ 0.91、誤差の二乗平均 5.39 mmHg、平均のずれ −4.01 mmHg、一致限界 −11.1〜3.06 mmHg。ずれの向きは年齢で変わる'
    },
    {
      id: 'chenpoly',
      authors: '公開論文 3〜4 本（J Cardiovasc Dev Dis 2024、Front Cardiovasc Med 2022 ほか）',
      year: 2024,
      title: 'Chen 2001 の正規化エラスタンスの推定式と 7 次多項式の係数',
      journal: 'J Cardiovasc Dev Dis 2024',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC11122267/',
      level: '二次',
      supports: 'ENd(est) と ENd(avg) の係数（原著本文は未確認）。駆出前時間 5 ミリ秒の違いで最大 9% 変わる'
    },
    {
      id: 'starling1993',
      authors: 'Starling MR',
      year: 1993,
      title: 'Left ventricular-arterial coupling relations in the normal human heart',
      journal: 'Am Heart J 1993;125(6):1659-1666',
      url: 'https://doi.org/10.1016/0002-8703(93)90756-y',
      level: '抄録',
      supports: '正常の心臓で Ees/Ea ≒ 1.62'
    },
    {
      id: 'ommen2000',
      authors: 'Ommen SR, Nishimura RA, Appleton CP, ほか',
      year: 2000,
      title: 'Clinical utility of Doppler echocardiography and tissue Doppler imaging in the estimation of left ventricular filling pressures',
      journal: 'Circulation 2000;102(15):1788-1794',
      url: 'https://doi.org/10.1161/01.cir.102.15.1788',
      level: '抄録',
      supports: 'E/e′ ＜ 8 は正常、＞ 15 は上昇、8〜15 は個人差が大きい（100 人）'
    },
    {
      id: 'magnino2017',
      authors: 'Magnino C, Omedè P, Avenatti E, ほか',
      year: 2017,
      title: 'Inaccuracy of right atrial pressure estimates through inferior vena cava indices',
      journal: 'Am J Cardiol 2017;120(9):1667-1673',
      url: 'https://doi.org/10.1016/j.amjcard.2017.07.069',
      level: '抄録',
      supports: '6 通りの方式のどれも精度が低く、一致率は平均 34%'
    },
    {
      id: 'dabestani1987',
      authors: 'Dabestani A, Mahan G, Gardin JM, ほか',
      year: 1987,
      title: 'Evaluation of pulmonary artery pressure and resistance by pulsed Doppler echocardiography',
      journal: 'Am J Cardiol 1987;59(6):662-668',
      url: 'https://doi.org/10.1016/0002-9149(87)91189-1',
      level: '抄録',
      supports: '加速時間 120 ミリ秒以下で 平均肺動脈圧 ＝ 90 − 0.62 × 加速時間（推定の標準誤差 8.3 mmHg）'
    },
    {
      id: 'abbas2003',
      authors: 'Abbas AE, Fortuin FD, Schiller NB, ほか',
      year: 2003,
      title: 'A simple method for noninvasive estimation of pulmonary vascular resistance',
      journal: 'J Am Coll Cardiol 2003;41(6):1021-1027',
      url: 'https://doi.org/10.1016/s0735-1097(02)02973-x',
      level: '抄録',
      supports: '肺血管抵抗（Wood 単位）＝ 三尖弁逆流速度 ÷ 右室流出路の速度時間積分 × 10 ＋ 0.16（44 人、一致限界 0 ± 0.41）。8 Wood 単位を超えると信頼できない（ASE 2025）'
    },
    {
      id: 'efick2025',
      authors: 'Palanques-Tost E, Pallarès-López R, Padrós-Valls R, ほか',
      year: 2025,
      title: 'Cardiac output estimation in the intensive care unit',
      journal: 'JACC Adv 2025;4(5):101663',
      url: 'https://doi.org/10.1016/j.jacadv.2025.101663',
      level: '抄録',
      supports: '酸素消費量を仮定する Fick 法（推定 Fick）は、平均絶対誤差率 30%'
    }
  ];
});
