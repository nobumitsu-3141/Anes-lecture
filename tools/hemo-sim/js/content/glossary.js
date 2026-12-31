/* 用語集
 *
 *   term 日本語の見出し、en 英語のフルスペル、abbr 略語（無ければ空文字）、
 *   text 1〜2 文の説明、see 出典の id の配列（定義や数値に出典が要るものだけ）。
 *
 * 数値を書くのは、文献確認で確かめられたものだけ。
 * モデルの都合で決めた値は「モデルの仮定」と明記する。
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

  root.HemoContent.glossary = [
    /* ---- 圧・容量・流れの基本 ---- */
    {
      term: '圧', en: 'pressure', abbr: '',
      text: '単位面積あたりに血液が壁を押す力。このアプリでは水銀柱ミリメートル（mmHg）で表し、気道と胸腔の入力だけ水柱センチメートル（cmH₂O）を使う。1 mmHg は 1.36 cmH₂O にあたる。',
      see: []
    },
    {
      term: '容量', en: 'volume', abbr: '',
      text: 'その部屋や血管に入っている血液の体積（mL）。このモデルは心臓 4 室と体循環・肺循環の動脈と静脈の計 8 か所の容量を追いかける。',
      see: []
    },
    {
      term: '流量', en: 'flow', abbr: '',
      text: '単位時間に通る血液の量。計算の内部では 1 秒あたりのミリリットル（mL/秒）、画面の指標では 1 分あたりのリットル（L/分）で表す。',
      see: []
    },
    {
      term: '抵抗', en: 'resistance', abbr: '',
      text: '流れにくさ。圧の差を流量で割った値で、同じ圧の差でも抵抗が大きいほど流量は少ない。臨床では dyn·秒/cm⁵ や Wood 単位も使う。',
      see: []
    },
    {
      term: 'エラスタンス', en: 'elastance', abbr: '',
      text: '容量を 1 増やしたときに圧がどれだけ上がるかを表す硬さ（mmHg/mL）。大きいほど硬い。',
      see: []
    },
    {
      term: 'コンプライアンス', en: 'compliance', abbr: '',
      text: 'エラスタンスの逆数で、圧を 1 上げたときにどれだけ容量が増えるかを表す（mL/mmHg）。大きいほどよく伸びる。' +
        '全身の血管を合わせたコンプライアンスは、心臓手術後の患者での実測が 0.97±0.49 mL/mmHg/kg（Maas 2012、15 人）。' +
        'このアプリの基準は 69.6 mL/mmHg ＝ 0.99 mL/mmHg/kg（70 kg として。第 8 回の較正でこの実測に合わせた。それ以前は 1.82 だった）。',
      see: ['maas2012c']
    },
    {
      term: '負荷血液量', en: 'stressed blood volume', abbr: '',
      text: '血管の壁を内側から押し広げていて、圧を生んでいる分の血液量。流れを決めるのはこの分で、全血液量の 3 割ほどとされる。',
      see: ['magder2016', 'maas2012c']
    },
    {
      term: '無負荷血液量', en: 'unstressed blood volume', abbr: '',
      text: '血管を満たしてはいるが壁を押し広げていない分の血液量。静脈が収縮するとこの分が負荷血液量に移り、輸血をしなくても充満圧が上がる。',
      see: ['magder2016']
    },
    {
      term: '平均体血管充満圧', en: 'mean systemic filling pressure', abbr: 'MSFP',
      text: '心臓を止めて体循環の圧が落ち着いたと仮定したときの圧で、負荷血液量を体循環のコンプライアンスで割った値にあたる。ヒトでの報告は測り方で違い、心臓手術後の患者の吸気ホールド法で 18.8 mmHg（基準時。頭高位 14.5、容量負荷 29.1 mmHg）、全身麻酔下で気道内圧 0 のときに 10.2 mmHg（そのときの右房圧 7.3、差は 2.9 mmHg）という値がある。このアプリの基準（無呼吸）は 14.7 mmHg で、2 つの報告のあいだに入る（第 8 回の較正でヒトの実測に合わせ直した。それ以前は 7.0 mmHg だった）。右房圧 3.1 mmHg との差は 11.6 mmHg で、心臓手術後の報告の 12.1 mmHg とほぼ同じ。図の横軸切片に出るこの値は 1 人ずつの値ではなく、血液量と静脈の張り具合で大きく動くものとして読むこと。',
      see: ['maas2009', 'maas2012c', 'jellinek2000', 'sunagawa2017']
    },
    {
      term: '平均循環充満圧', en: 'mean circulatory filling pressure', abbr: '',
      text: '体循環と肺循環を合わせて心臓を止めたときに、すべての圧がそろう値。このアプリは心腔の硬さと心膜も含めて数値的に求めている。',
      see: ['sunagawa2017']
    },
    {
      term: '静脈還流', en: 'venous return', abbr: '',
      text: '末梢から右房へ戻ってくる血液の流量。定常状態では心拍出量と等しくなる。',
      see: ['sunagawa2017']
    },
    {
      term: '静脈還流抵抗', en: 'resistance to venous return', abbr: '',
      text: '還流量を決める見かけの抵抗で、実在する 1 本の抵抗ではなく、血管の抵抗とコンプライアンスから組み立てた数式上の量。' +
        '（平均体血管充満圧 − 右房圧）÷ 心拍出量 で求まる。心臓手術後の患者での実測は 2.18±0.86 mmHg·分/L（Maas 2009）。' +
        'このアプリの基準は 2.18 mmHg·分/L（第 8 回の較正でこの実測に合わせた。それ以前は 0.52 だった）。',
      see: ['sunagawa2017', 'beard2011', 'maas2009']
    },
    {
      term: '静脈還流平面', en: 'venous return surface', abbr: '',
      text: '右房圧と左房圧を横の 2 軸、流量を縦軸にとったとき、血管の性質と負荷血液量で決まる 1 枚の平面。右房圧も左房圧も上がるほど還流は減る。',
      see: ['uemura2004', 'sunagawa2017']
    },
    {
      term: '統合心拍出量曲線', en: 'integrated cardiac output curve', abbr: '',
      text: '左心と右心が同じ流量を出すという条件のもとで、前負荷に応じて心臓が出せる流量を結んだ曲線。原法では左右の心拍出量曲線を対数関数で表している。',
      see: ['uemura2005', 'sunagawa2017']
    },
    {
      term: '循環平衡', en: 'circulatory equilibrium', abbr: '',
      text: '静脈還流平面と統合心拍出量曲線が交わる点。そこで右房圧・左房圧・心拍出量が同時に決まる。',
      see: ['uemura2004', 'uemura2005']
    },

    /* ---- 心臓の性質 ---- */
    {
      term: '前負荷', en: 'preload', abbr: '',
      text: '心室が収縮を始める直前の広がり具合。このアプリでは拡張末期の容量と圧で表す。還流の結果として決まる量であって、直接設定するつまみではない。',
      see: ['sunagawa2017']
    },
    {
      term: '後負荷', en: 'afterload', abbr: '',
      text: '心室が血液を押し出すときに逆らう負荷。圧容積ループの上では実効動脈エラスタンスの線で表す。',
      see: ['kelly1992', 'sunagawa1983']
    },
    {
      term: '収縮性', en: 'contractility', abbr: '',
      text: '前負荷や後負荷が同じでも変わりうる、心筋そのものの収縮の強さ。圧容積の枠組みでは収縮末期エラスタンスで表す。',
      see: ['sunagawa1983']
    },
    {
      term: '収縮末期圧容積関係', en: 'end-systolic pressure-volume relationship', abbr: 'ESPVR',
      text: '負荷を変えて得た収縮末期の点がほぼ乗る直線。その傾きが収縮末期エラスタンスで、収縮の強さの指標になる。',
      see: ['sunagawa1983', 'chen2001']
    },
    {
      term: '収縮末期エラスタンス', en: 'end-systolic elastance', abbr: 'Ees',
      text: '収縮末期圧容積関係の傾き（mmHg/mL）。健常成人の報告値には幅があり、総説では約 2.3 ± 1.0 mmHg/mL と示されている。',
      see: ['chantler2008', 'chen2001']
    },
    {
      term: '拡張末期圧容積関係', en: 'end-diastolic pressure-volume relationship', abbr: 'EDPVR',
      text: '拡張期に心室が広がるときの圧と容量の関係で、容量が増えるほど圧が急に上がる曲線。心膜や右室からの外からの拘束でも上下にずれる。',
      see: ['alderman1976', 'klotz2006']
    },
    {
      term: '実効動脈エラスタンス', en: 'effective arterial elastance', abbr: 'Ea',
      text: '収縮末期圧を 1 回拍出量で割った値（mmHg/mL）。動脈側の負荷を 1 つの数にまとめたもので、抵抗だけでなく拍動性の負荷も含む。',
      see: ['kelly1992', 'chantler2008']
    },
    {
      term: '心室動脈連関', en: 'ventricular-arterial coupling', abbr: '',
      text: '心室の収縮の強さと動脈側の負荷の釣り合い。実効動脈エラスタンスと収縮末期エラスタンスの比で表し、健常者では狭い範囲に保たれる。',
      see: ['sunagawa1983', 'chantler2008']
    },
    {
      term: '圧容積ループ', en: 'pressure-volume loop', abbr: 'PV ループ',
      text: '1 拍のあいだの心室の圧と容量を、縦軸と横軸に取って描いた閉じた輪。四隅が、僧帽弁の閉鎖・大動脈弁の開放・大動脈弁の閉鎖・僧帽弁の開放にあたる。「圧容量ループ」とも呼ばれるが、このアプリでは「圧容積」で統一している。',
      see: ['sunagawa1983', 'chantler2008']
    },
    {
      term: '圧容積面積', en: 'pressure-volume area', abbr: 'PVA',
      text: '圧容積ループと収縮末期・拡張末期の関係で囲まれる面積で、1 拍で使う力学的エネルギーにあたる。1 拍あたりの心筋酸素消費量と直線関係にある。',
      see: ['suga1979', 'khalafbeigui1979', 'takaoka1993']
    },
    {
      term: '1 回仕事量', en: 'stroke work', abbr: '',
      text: '圧容積ループが囲む面積で、1 拍で心室が外へ行った仕事。圧容積面積のうち、実際に血液を動かした分にあたる。',
      see: ['suga1979']
    },
    {
      term: '1 回拍出量', en: 'stroke volume', abbr: 'SV',
      text: '1 拍で心室から出る血液の量。拡張末期容量と収縮末期容量の差で表す量と、弁を正味で通った前向きの量は、弁逆流があると一致しない。',
      see: ['zoghbi2017']
    },
    {
      term: '駆出率', en: 'ejection fraction', abbr: 'EF',
      text: '1 回拍出量を拡張末期容量で割った割合。心エコーでの健常男性の平均は 62%（おおよそ 52〜72%）と報告されている。僧帽弁逆流・大動脈弁逆流では、ループの幅（左室が駆出する量）が「前へ出る量 ＋ 逆流量」になるので、全体の駆出率は収縮性を表さないことがある（Bastos 2020）。',
      see: ['lang2015', 'kawelboehm2025', 'bastos2020']
    },
    {
      term: '拡張末期容量', en: 'end-diastolic volume', abbr: 'EDV',
      text: '収縮が始まる直前の心室の容量。心エコーと心臓 MRI では値がずれ、二次元心エコーは MRI より小さく出る。',
      see: ['lang2015', 'dorosz2012', 'kawelboehm2025']
    },
    {
      term: '収縮末期容量', en: 'end-systolic volume', abbr: 'ESV',
      text: '収縮が終わった時点の心室の容量。収縮末期の圧とともに、収縮末期圧容積関係の上の 1 点を与える。',
      see: ['lang2015']
    },
    {
      term: '心房収縮', en: 'atrial contraction', abbr: '',
      text: '拡張期の終わりに心房が収縮して心室の充満を助ける働き。正常では 1 回拍出量の 16 ± 8%、肥大型心筋症では 31 ± 18% を占めたと報告されている。',
      see: ['bonow1983']
    },
    {
      term: '心房細動', en: 'atrial fibrillation', abbr: 'AF',
      text: '心房の有効な収縮が失われ、心室の間隔が不規則になる調律。平均の心拍数が同じでも、間隔が不規則なだけで心拍出量が約 15% 低かったという報告がある。',
      see: ['clark1997', 'bonow1983']
    },
    {
      term: '心室間の相互依存', en: 'ventricular interdependence', abbr: '',
      text: '左右の心室が中隔と心膜を介して互いの広がりを制限し合う関係。肺を経由して前の拍の影響が伝わる直列の経路と、その場で伝わる直接の経路がある。',
      see: ['maughan1987', 'slinker1986', 'hamzaoui2013']
    },
    {
      term: '心室中隔', en: 'interventricular septum', abbr: '',
      text: '左右の心室を隔てる壁。摘出イヌ心の実測では自由壁よりはるかに硬く、右室の圧が上がると左室側へ寄って左室の充満を妨げる。',
      see: ['maughan1987', 'konstantinides2019']
    },
    {
      term: '心膜', en: 'pericardium', abbr: '',
      text: '心臓を包む袋。4 室の合計容量が増えると急に圧が立ち上がり、心室の拡張を外から制限する。心嚢液がたまると同じ容量でも圧が高くなる。',
      see: ['adler2015', 'slinker1986']
    },
    {
      term: '奇脈', en: 'pulsus paradoxus', abbr: '',
      text: 'ふだんの呼吸で、吸気のときに収縮期血圧が 10 mmHg を超えて下がること。心タンポナーデでは心室間の相互依存と胸腔内圧の伝達が関わる。このモデルでは、心タンポナーデの重い段で呼吸 1 周期の中の収縮期血圧の振れが 11.0 mmHg となり定義を満たすが、軽い段（5.6 mmHg）・中くらいの段（8.0 mmHg）では満たさない（既定の「基準（正常）」の自発呼吸でも 1.3 mmHg の振れがある。反射の利得を 1 に上げると 3.9 mmHg）。',
      see: ['hamzaoui2013', 'adler2015', 'kearns2018']
    },
    {
      term: '心タンポナーデ', en: 'cardiac tamponade', abbr: '',
      text: '心膜腔の圧が上がり、心室が広がれなくなった状態。心腔内の拡張期圧がそろい（指針では通常 15〜30 mmHg）、1 回拍出量と心拍出量が下がる。このモデルの重い段は、右房圧 17.1 ≒ 左房圧 17.9 mmHg と、この帯の下のほうに入る（心膜の性質を既定より硬めに設定してある。病態の「仮定」を参照）。',
      see: ['adler2015', 'kearns2018']
    },
    {
      term: '弛緩', en: 'relaxation', abbr: '',
      text: '収縮したあと心筋がゆるむ過程。頻脈で拡張期が短くなると弛緩が終わり切らないうちに充満が始まり、拡張期圧が上がる。この頻脈での変化を実験で示した研究は、イヌの左脚ブロックのモデルによるもので、ヒトでの一般則としては確認できていない。',
      see: ['andersen2020']
    },

    /* ---- 血行動態の指標 ---- */
    {
      term: '中心静脈圧', en: 'central venous pressure', abbr: 'CVP',
      text: '大静脈・右房の圧。右心カテーテルの基準範囲は右房圧 2〜6 mmHg とされる。値が低いこと自体は輸液が必要という意味ではない。',
      see: ['humbert2022', 'chaves2024']
    },
    {
      term: '肺動脈楔入圧', en: 'pulmonary artery wedge pressure', abbr: 'PAWP',
      text: 'カテーテルの先端で肺動脈をふさいで測る、左房圧の代用となる圧。基準は 15 mmHg 以下で、ふつう呼気終末で読む。',
      see: ['humbert2022', 'levarge2014']
    },
    {
      term: '体血管抵抗', en: 'systemic vascular resistance', abbr: 'SVR',
      text: '平均動脈圧と右房圧の差を心拍出量で割った値。このアプリでは dyn·秒/cm⁵ で表示する（1 Wood 単位 ＝ 80 dyn·秒/cm⁵）。',
      see: []
    },
    {
      term: '肺血管抵抗', en: 'pulmonary vascular resistance', abbr: 'PVR',
      text: '平均肺動脈圧と楔入圧の差を心拍出量で割った値。指針の基準範囲は 0.3〜2.0 Wood 単位で、肺の膨らませ方でも変わる。',
      see: ['humbert2022', 'hakim1982']
    },
    {
      term: '肺高血圧', en: 'pulmonary hypertension', abbr: 'PH',
      text: '安静時の平均肺動脈圧が 20 mmHg を超える状態。健常者の安静時の平均肺動脈圧は 14.0 ± 3.3 mmHg と報告されている。',
      see: ['humbert2022', 'kovacs2009']
    },
    {
      term: '脈圧変動', en: 'pulse pressure variation', abbr: 'PPV',
      text: '陽圧換気の 1 呼吸のあいだに脈圧が何パーセント揺れるかを表す指標。輸液反応性の閾値はメタ解析で平均 11.5%、単一研究では 13% と報告されている。',
      see: ['michard2000', 'chaves2024', 'debacker2005']
    },
    {
      term: '1 回拍出量変動', en: 'stroke volume variation', abbr: 'SVV',
      text: '同じく 1 呼吸のあいだの 1 回拍出量の揺れ。自発呼吸、不整脈、小さい 1 回換気量などの条件では当てにならない。',
      see: ['chaves2024', 'monnet2016', 'debacker2005']
    },
    {
      term: '冠灌流圧', en: 'coronary perfusion pressure', abbr: 'CPP',
      text: '冠血流を押す圧の差。このアプリは「大動脈拡張期圧 − 左室拡張末期圧」を目安として表示する。この式そのものを明記した指針は確認できておらず、拡張期の圧の差という考え方に基づく目安として扱う。',
      see: ['hoffman2014', 'duncker2015']
    },
    {
      term: '心内膜下の需給の比', en: 'subendocardial viability ratio', abbr: 'SEVR',
      text: '拡張期圧時間係数を収縮期圧時間係数で割った値で、心内膜下の酸素の供給と需要の釣り合いの目安。肥大のない心臓では 0.45 未満で虚血の可能性が高いとされる。動脈血酸素含量を掛けた補正値にも閾値があるとされるが、その数値は文献確認では裏づけが取れていない（未確認）。このモデルの基準での比は 1.69 で、侵襲的に測ったヒトの値（0.92 前後）より高く出るので、絶対値として閾値と比べることはできない。同じ状態の中での増減として読む。拍ごとの値ではなく、周期の中の和の比で計算している（収縮期がごく短い拍で比が跳ねるため）。',
      see: ['hoffman2014', 'salvi2021']
    },
    {
      term: '拡張期圧時間係数', en: 'diastolic pressure-time index', abbr: 'DPTI',
      text: '拡張期に、大動脈圧が左室圧を上回っている分の時間積分（mmHg·秒）。心内膜下へ血液を送る側の大きさを表す。',
      see: ['hoffman2014', 'salvi2021']
    },
    {
      term: '収縮期圧時間係数', en: 'systolic pressure-time index', abbr: 'SPTI',
      text: '収縮期の左室圧の時間積分（mmHg·秒）。心筋が酸素を使う側の大きさを表し、張力時間係数に由来する。',
      see: ['hoffman2014']
    },
    {
      term: '圧受容器反射', en: 'baroreflex', abbr: '',
      text: '動脈圧の低下を感じて交感神経が働き、心拍数・収縮性・血管抵抗を上げ、静脈の無負荷容量を減らす仕組み。全身麻酔中は心拍の反射の感度が覚醒時の 3〜5 割程度まで下がる。',
      see: ['umehara2006', 'nagasaki2001', 'ebert1992', 'sakamoto2011']
    },
    {
      term: '末梢の血流の自己調節', en: 'autoregulation of blood flow', abbr: '',
      text: '灌流圧が変わっても、その臓器の血流をほぼ一定に保つ働き。鍵になるのは細動脈の筋原性の応答（血管の中の圧が上がると縮み、下がると広がる）で、組織の酸素の需給も効き方に関わる。' +
        '強く働くのは脳・脊髄・心臓・腎で、骨格筋は中くらい、内臓の多くは弱い。' +
        '「圧が上がると抵抗を上げる」向きなので、血圧の上昇を打ち消すのではなく、大きくする向きに働く（自律神経節を遮断した覚醒イヌでは、昇圧薬による平均動脈圧の上昇のうち、バソプレシンで 74%、ノルアドレナリンで 62%、アンジオテンシン II で 34% が、圧の上昇が引き起こした抵抗の上昇によるものだった。反射を保った覚醒イヌでは、この上乗せが有意だったのはバソプレシンだけだった）。' +
        '圧受容器反射（圧が上がると、神経を介して抵抗を下げる）とは向きが逆になる。' +
        '全身をまとめた自己調節は、覚醒したイヌで動脈圧を下げたときには 2 時間以内には現れず、8 時間を超えて現れたと報告されている（圧を上げたときは、上の実験のように 15 分の区間のうちに現れている）。' +
        'このアプリは細動脈の抵抗を圧にも流量にもよらない一定値に置いていて、自己調節は入れていない（入れても、心拍数を上げたときの心拍出量の増え方はほとんど変わらない。限界の一覧「心拍数を上げると心拍出量が増えすぎる理由」を参照）。',
      see: ['hill2009', 'meng2019', 'metting1989', 'metting1989b', 'metting1988']
    },

    /* ---- 換気 ---- */
    {
      term: '呼気終末陽圧', en: 'positive end-expiratory pressure', abbr: 'PEEP',
      text: '呼気の終わりにも気道に残しておく陽圧。肺の気量を増やし、胸腔内圧と肺血管抵抗を上げる方向に働く。',
      see: ['jellinek2000', 'berger2016', 'fougeres2010']
    },
    {
      term: '持続気道陽圧', en: 'continuous positive airway pressure', abbr: 'CPAP',
      text: '自発呼吸をしている人の気道に、吸気にも呼気にも同じ陽圧をかけ続けること。このシミュレーターでは、自発呼吸を選んだときの PEEP のつまみがこれに当たり、呼気終末陽圧と同じように胸腔内圧を上げる向きに働く。',
      see: ['jellinek2000', 'berger2016']
    },
    {
      term: '内因性 PEEP', en: 'intrinsic positive end-expiratory pressure', abbr: '',
      text: '呼気の時間が足りず肺の気量が戻りきらないために、設定した値を超えて残る呼気終末の圧。気道抵抗が高いときや呼吸数が多いときに生じる。',
      see: []
    },
    {
      term: '経肺圧', en: 'transpulmonary pressure', abbr: '',
      text: '気道内圧と胸腔内圧の差で、肺そのものを広げている圧。気道内圧のうちどれだけが肺にかかるかは、肺と胸壁のエラスタンスの関係で決まる。',
      see: ['gattinoni2019', 'akoumianaki2014']
    },
    {
      term: '駆動圧', en: 'driving pressure', abbr: '',
      text: 'プラトー圧から呼気終末陽圧を引いた圧で、1 回換気量を呼吸器系コンプライアンスで割った値に等しい。',
      see: ['amato2015']
    },
    {
      term: 'プラトー圧', en: 'plateau pressure', abbr: '',
      text: '吸気を止めて流れがなくなったときの気道内圧で、肺胞の圧に近い値。気道抵抗による分を含まない。',
      see: ['amato2015']
    },
    {
      term: '胸腔内圧', en: 'intrathoracic pressure', abbr: '',
      text: '胸膜腔の圧。心臓と肺血管はこの圧の中にあるため、陽圧換気で上がると右房の経壁圧が下がり、静脈還流が減る。食道内圧がその代用になる。',
      see: ['pinsky1984', 'akoumianaki2014', 'jellinek2000']
    },
    {
      term: '呼吸器系コンプライアンス', en: 'respiratory system compliance', abbr: '',
      text: '肺と胸壁を直列につないだときの伸びやすさ。麻酔・筋弛緩下の正常成人では呼吸器系のエラスタンスが約 15 cmH₂O/L（肺 9.3、胸壁 5.6）と報告されている。',
      see: ['pelosi1995', 'pelosi1999']
    },
    {
      term: '気腹', en: 'pneumoperitoneum', abbr: '',
      text: '腹腔鏡手術で腹腔に気体を入れて圧を上げること。腹腔内圧 14 mmHg では平均動脈圧が約 35% 上がり、心係数が約 20% 下がったという報告がある。',
      see: ['joris1993']
    },

    /* ---- 酸素 ---- */
    {
      term: '動脈血酸素含量', en: 'arterial oxygen content', abbr: 'CaO₂',
      text: '動脈血 1 デシリットルに含まれる酸素の量（mL/dL）。ヘモグロビンと結びついた分と、血漿に溶けたわずかな分の和。',
      see: ['collins2015', 'severinghaus1979']
    },
    {
      term: '酸素運搬量', en: 'oxygen delivery', abbr: 'DO₂',
      text: '1 分間に全身へ届く酸素の量（mL/分）で、全身への流量と動脈血酸素含量の積。流量・ヘモグロビン・飽和度のどれが欠けても下がる。',
      see: ['ronco1993', 'shibutani1983']
    },
    {
      term: '酸素消費量', en: 'oxygen consumption', abbr: 'VO₂',
      text: '1 分間に体が使う酸素の量（mL/分）。全身麻酔の導入後は覚醒時より約 2 割下がったという小規模な報告がある。',
      see: ['yarimizu2024', 'ronco1993']
    },
    {
      term: '酸素摂取率', en: 'oxygen extraction ratio', abbr: 'ER',
      text: '届いた酸素のうち組織が取り出した割合。運搬量が減ると摂取率を上げて消費量を保つが、重症患者で個別に求めた臨界の摂取率は約 0.6、最大は 0.74〜0.80 と報告されている。',
      see: ['ronco1993']
    },
    {
      term: '混合静脈血酸素飽和度', en: 'mixed venous oxygen saturation', abbr: 'SvO₂',
      text: '肺動脈で測る静脈血の酸素飽和度で、正常範囲は総説では 65〜75%、ESC/ERS の肺高血圧の指針の表では 65〜80% とされる。値が正常や高値でも、組織の酸素不足は否定できない。なおこのアプリでは、酸素摂取率に 0.60 という上限を置いてあるため、動脈血酸素飽和度が 98% のときの表示はどれだけ流量が落ちても 39.5% より下がらない（飽和度のぶんの含量に、溶けている酸素のぶんを足して計算しているため、ちょうど 98 × 0.40 にはならない）。これはモデルの下限で、臨床の下限ではない。その状態になると「供給依存」の表示が出る。',
      see: ['svo2review2011', 'humbert2022', 'boulain2014']
    },
    {
      term: '臨界の酸素運搬量', en: 'critical oxygen delivery', abbr: '',
      text: 'これを下回ると酸素消費量が運搬量に依存し始める運搬量。重症患者で 3.8〜4.5 mL/分/kg、麻酔下のヒトで 330 mL/分/m²、意識のある健常者では 7.3 mL/分/kg まで下げても到達しなかったと報告されており、条件によって幅がある。',
      see: ['ronco1993', 'shibutani1983', 'lieberman2000', 'weiskopf1998']
    },
    {
      term: '供給依存', en: 'supply dependency', abbr: '',
      text: '酸素の摂取率がそれ以上は上がらず、消費量が運搬量の増減にそのまま従う状態。このアプリでは摂取率が上限に達した時点から供給依存として扱う。',
      see: ['ronco1993']
    },
    {
      term: '酸素解離曲線', en: 'oxygen dissociation curve', abbr: '',
      text: '酸素分圧と飽和度の関係を表すＳ字の曲線。このアプリは簡便式で計算しており、正常成人で飽和度 50% になる分圧は約 26 mmHg とされる。',
      see: ['severinghaus1979', 'collins2015']
    },

    /* ---- 補助循環 ---- */
    {
      term: '体外式膜型人工肺', en: 'extracorporeal membrane oxygenation', abbr: 'ECMO',
      text: '体外で血液に酸素を加えて戻す装置。静脈から脱血して動脈へ返す方式では左室の後負荷が増え、左室の働きが落ちることが、動物の実験で繰り返し示されている（ブタ：Ostadal 2018）。',
      see: ['sakamoto2015', 'ostadal2018']
    },
    {
      term: '左室補助人工心臓', en: 'left ventricular assist device', abbr: 'LVAD',
      text: '左室から血液を抜いて大動脈へ送る装置。左室の負担を直接減らすので、圧容積面積が大きく下がる。',
      see: ['kakino2017', 'kawashima2011', 'burkhoff2015']
    },
    {
      term: '大動脈内バルーンパンピング', en: 'intra-aortic balloon pumping', abbr: 'IABP',
      text: '下行大動脈のバルーンを拡張期に膨らませ、等容収縮のあいだにしぼませる補助。総説では心拍出量が 0.5〜1.0 L/分 増え、収縮期圧が最大で約 10% 下がるとされる。',
      see: ['parissis2016', 'kawaguchi1999']
    },

    /* ---- 心エコーと測定 ---- */
    {
      term: '速度時間積分', en: 'velocity-time integral', abbr: 'VTI',
      text: 'ドプラで測った血流速度を 1 拍ぶん時間で積分した長さ（cm）。流出路の断面積を掛けると 1 回拍出量になる。',
      see: ['zoghbi2017']
    },
    {
      term: 'E 波', en: 'early diastolic mitral inflow velocity', abbr: 'E',
      text: '拡張早期に僧帽弁を通る血流の最高速度。左房と左室の圧の差と弛緩の速さを反映する。',
      see: ['nagueh2025', 'nagueh1997']
    },
    {
      term: 'e′（イー・プライム）', en: 'early diastolic mitral annular velocity', abbr: "e'",
      text: '組織ドプラで測る僧帽弁輪の拡張早期の速度。2025 年版の指針では中隔側 6 cm/秒 以下、側壁側 7 cm/秒 以下を低下とする。',
      see: ['nagueh2025']
    },
    {
      term: '三尖弁逆流の最高流速', en: 'peak tricuspid regurgitation velocity', abbr: '',
      text: '三尖弁逆流のジェットの最高速度。4 を掛けて 2 乗した値に右房圧を足すと肺動脈収縮期圧の推定になるが、侵襲的測定と 10 mmHg 以上ずれる例が約半数ある。',
      see: ['mukherjee2025', 'fisher2009']
    },
    {
      term: '下大静脈径', en: 'inferior vena cava diameter', abbr: '',
      text: '下大静脈の太さと呼吸性の虚脱から右房圧を段階的に推定する指標。陽圧換気中は確実には推定できないと指針が述べている。',
      see: ['mukherjee2025']
    },
    {
      term: '三尖弁輪収縮期移動距離', en: 'tricuspid annular plane systolic excursion', abbr: 'TAPSE',
      text: '三尖弁輪が収縮期にどれだけ心尖へ動くかの距離。平均 24 mm で、17 mm 未満が異常とされる。右室の長軸方向の動きだけを見ている点に限界がある。',
      see: ['lang2015', 'mukherjee2025', 'tello2019']
    },
    {
      term: '右室面積変化率', en: 'right ventricular fractional area change', abbr: 'FAC',
      text: '右室の拡張末期と収縮末期の面積の差を拡張末期の面積で割った割合。平均 49%、35% 未満が異常とされる。',
      see: ['lang2015', 'mukherjee2025']
    },
    {
      term: '平均圧較差', en: 'mean pressure gradient', abbr: '',
      text: '弁の前後の圧の差を、通過しているあいだで平均した値。高度の大動脈弁狭窄は最高流速 4 m/秒 以上または平均圧較差 40 mmHg 以上とされ、圧較差は流量にも左右される。',
      see: ['baumgartner2017', 'otto2020']
    },
    {
      term: '逆流量', en: 'regurgitant volume', abbr: '',
      text: '1 拍のあいだに弁を逆向きに通った血液の量。高度の僧帽弁逆流・大動脈弁逆流は 60 mL 以上、高度の三尖弁逆流は 45 mL 以上が目安とされる。',
      see: ['zoghbi2017', 'otto2020']
    },
    {
      term: '熱希釈法', en: 'thermodilution', abbr: '',
      text: '冷たい液体を注入して温度の変化から心拍出量を測る方法。三尖弁逆流があると低く出ることがある。',
      see: ['cigarroa1989']
    },
    {
      term: '平均動脈圧', en: 'mean arterial pressure', abbr: 'MAP',
      text: '1 拍のあいだで平均した動脈圧。カフの値から「拡張期圧 ＋ 脈圧 ÷ 3」で推定すると、波形の積分値より 5 mmHg ほど低く出る傾向がある。',
      see: ['grillo2020', 'sessler2019']
    },
    {
      term: '動脈コンプライアンス', en: 'total arterial compliance', abbr: '',
      text: '大動脈を含む動脈系の伸びやすさ（mL/mmHg）。1 回拍出量を脈圧で割った値が近似になる。',
      see: ['chemla1998']
    },
    {
      term: '脈圧', en: 'pulse pressure', abbr: 'PP',
      text: '収縮期血圧と拡張期血圧の差。1 回拍出量が多いほど、動脈コンプライアンスが小さいほど大きくなる。',
      see: ['chemla1998']
    },
    {
      term: '心拍出量', en: 'cardiac output', abbr: 'CO',
      text: '1 分間に心臓が送り出す血液量（L/分）。右心カテーテルの基準範囲は 4〜8 L/分 とされる。非侵襲の測定器は誤差率が大きい。',
      see: ['humbert2022', 'joosten2017']
    },
    {
      term: '心係数', en: 'cardiac index', abbr: 'CI',
      text: '心拍出量を体表面積で割った値（L/分/m²）。基準範囲は 2.5〜4.0 とされる。',
      see: ['humbert2022']
    },
    {
      term: '敗血症性ショック', en: 'septic shock', abbr: '',
      text: '感染により血管が広がり、輸液だけでは血圧が保てなくなった状態。昇圧薬を使うときの平均動脈圧の初期目標は 65 mmHg とされている。',
      see: ['evans2021', 'persichini2012']
    },
    {
      term: '術中低血圧', en: 'intraoperative hypotension', abbr: '',
      text: '手術中に血圧が下がること。平均動脈圧 60〜70 mmHg 未満が、心筋障害・急性腎障害・死亡と関連すると合意声明が述べている。',
      see: ['sessler2019']
    },
    {
      term: '心拍数', en: 'heart rate', abbr: 'HR',
      text: '1 分あたりの拍数。このシミュレーターでは、つまみで与える「もとの心拍数」に圧受容器反射の倍率がかかった値が表示される。反射を入れると、つまみの値と表示の値は一致しない。',
      see: []
    },
    {
      term: '収縮期血圧', en: 'systolic blood pressure', abbr: 'SBP',
      text: '1 拍のあいだで動脈圧がいちばん高くなる値。1 回拍出量と動脈の伸びやすさ、そのときの拡張期血圧で決まる。',
      see: ['chemla1998']
    },
    {
      term: '拡張期血圧', en: 'diastolic blood pressure', abbr: 'DBP',
      text: '次の駆出が始まる直前の、動脈圧がいちばん低い値。末梢の抵抗が高いほど、また心拍数が速くて拡張期が短いほど高く保たれる。冠動脈の灌流は主にこの圧で起こる。',
      see: ['chemla1998', 'hoffman2014']
    },
    {
      term: '右房圧', en: 'right atrial pressure', abbr: 'RAP',
      text: '右房の圧。臨床では中心静脈圧として測る。静脈還流の下流側の圧にあたり、循環平衡の図では横軸になる。心エコーからの推定（下大静脈の径と虚脱）は、侵襲的な測定との一致が悪いと報告されている（200 例で一致率は平均 34%）。',
      see: ['mukherjee2025', 'magder2016']
    },
    {
      term: '左房圧', en: 'left atrial pressure', abbr: 'LAP',
      text: '左房の圧。左室の充満圧にあたり、肺うっ血の目安になる。3 次元の循環平衡の図では、右房圧とは別の軸として描かれる。左心だけが悪いときは、右房圧があまり動かないままこの圧だけが上がる。',
      see: ['sunagawa2017', 'nagueh2025']
    },
    {
      term: '肺動脈圧', en: 'pulmonary artery pressure', abbr: 'PAP',
      text: '肺動脈の圧。右室の後負荷にあたる。収縮期・拡張期・平均の 3 つがあり、このアプリの数値の帯では収縮期と拡張期を並べて出す。',
      see: ['humbert2022']
    },
    {
      term: '平均肺動脈圧', en: 'mean pulmonary artery pressure', abbr: 'mPAP',
      text: '1 拍のあいだで平均した肺動脈圧。安静時に 20 mmHg を超える状態が肺高血圧と定義されている（2022 年の指針。右心カテーテルでの定義）。',
      see: ['humbert2022']
    },
    {
      term: '気道内圧', en: 'airway pressure', abbr: '',
      text: '気道（回路）の中の圧。陽圧換気では吸気で上がる。この圧のうち胸腔へ伝わるのは一部だけで、肺が硬いほど伝わる割合は小さくなる。単位は cmH₂O（1 mmHg ＝ 1.36 cmH₂O）。',
      see: ['gattinoni2019', 'amato2015']
    },
    {
      term: '心嚢内圧', en: 'intrapericardial pressure', abbr: '',
      text: '心膜の袋の中の圧。4 つの心腔を外から同じように押すので、上がると拡張期の圧が互いに近づく。心腔の容量と心嚢液の量の合計で決まり、心膜が張り始めるところから急に立ち上がる。',
      see: ['adler2015', 'kearns2018']
    },
    {
      term: '拡張末期圧', en: 'end-diastolic pressure', abbr: 'EDP',
      text: '拡張期の終わり（僧帽弁が閉じる直前）の心室内圧。心室の硬さと、そのときの容量で決まる。心室が硬いほど、同じ容量でも高くなる。',
      see: ['klotz2006', 'nagueh2025']
    },
    {
      term: '逆流率', en: 'regurgitant fraction', abbr: 'RF',
      text: '逆流量を、その弁を通る 1 回拍出量で割った割合（Zoghbi 2017）。分母は「前へ出た量 ＋ 逆に戻った量」で、逆流量を二重に数えない。心エコーの指針では、慢性の大動脈弁逆流・僧帽弁逆流とも 50% 以上が高度、30〜49% が中等度、30% 未満が軽度の目安とされる。このシミュレーターの病態では、大動脈弁逆流の高度の段で 54%、僧帽弁逆流の高度の段で 54% と、どちらも高度の目安に届く（逆流量もそれぞれ 72・67 mL で 60 mL 以上）。三尖弁逆流は、指針が定量の閾値を逆流量（高度は 45 mL 以上）で示しており、逆流率の閾値は確認できていない。「すべての数値」に出る逆流量と平均圧較差は呼吸 1 周期ぶんの平均、逆流率はその間の逆流の和を順流の和で割った値で、病態の説明文に書いてある値と同じ読み方になる。圧容積ループや模式図の札のように拍ごとに出る値は、呼吸に合わせて少し揺れる。',
      see: ['zoghbi2017']
    },
    {
      term: '全身への流量', en: 'systemic flow', abbr: '',
      text: '体循環へ実際に流れた量（L/分）。補助循環が入っているときは、心臓が出した量と一致しない（脱血・送血のぶんが加わる）ので、心拍出量と分けて表示している。',
      see: []
    }
  ];
});
