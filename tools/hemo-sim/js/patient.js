/* 数値から始める：バイタル・心エコー・侵襲的な測定値から循環のパラメータを推定し、モデルを合わせる
 *
 * 教育用の推定である。多くの仮定があり、個々の患者では大きく外れることがある。治療の判断には使わない。
 *
 * 使い方（ブラウザでは <script src> で sim.js・equilibrium.js・oxygen.js の後に読む）
 *   Patient.derive(inputs)        入力から式で直接求める量と、その注釈
 *   Patient.scale(inputs)         体格（身長・体重）でモデル全体を拡大縮小した基準のパラメータ
 *   Patient.fit(inputs, opts)     モデルが入力を再現するようにパラメータを決める（最後まで回す）
 *   Patient.fitJob(inputs, opts)  同じ計算を小分けに進める入口 { step(), progress, done, result }
 *   Patient.fields / samples / references   入力の欄、見本（架空）、出典
 * 形の約束：CONTRACT_CONTENT.md の 6 章。計算部分の約束：docs/ARCHITECTURE.md。
 *
 * 基準モデルの体格：成人 170 cm・70 kg、体表面積（Mosteller の式）約 1.82 m²。
 * 体格による拡大縮小の比は体表面積の比（モデルの仮定）。
 *
 * 入力値は保存しない（このファイルは何も書き残さない）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./sim.js'), require('./equilibrium.js'), require('./oxygen.js'));
  } else {
    root.HemoPatient = root.Patient = factory(root.HemoSim, root.HemoEq, root.HemoO2);
  }
})(typeof self !== 'undefined' ? self : this, function (Sim, Eq, O2) {
  'use strict';

  var NOTICE = '教育用の推定です。多くの仮定があり、個々の患者では大きく外れることがあります。治療の判断には使わないでください。';
  var REF_H = 170, REF_W = 70;                         // 基準モデルの体格
  var REF_BSA = Math.sqrt(REF_H * REF_W / 3600);       // 約 1.82 m²
  var DT = 0.001;                                      // 計算の刻み（画面と同じ）
  var LPM = 60 / 1000;                                 // mL/秒 → L/分

  // ------------------------------------------------------------------ 出典
  // level：'本文'・'抄録'・'二次'（文献確認の結果 lit_digest.md の段階）
  var REFS = [
    { id: 'mosteller1987', authors: 'Mosteller RD', year: 1987, title: 'Simplified calculation of body-surface area', journal: 'N Engl J Med 1987;317:1098（原著は未確認。式は Int J Pediatr Adolesc Med 2021 の本文で確認）', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8356100', level: '二次', supports: '体表面積 ＝ √(身長 cm × 体重 kg ÷ 3600)' },
    { id: 'dubois1916', authors: 'Du Bois D, Du Bois EF', year: 1916, title: 'A formula to estimate the approximate surface area if height and weight be known', journal: 'Arch Intern Med 1916（原著は未確認。公開論文 3 本の表で係数が一致）', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12691230/', level: '二次', supports: '体表面積 ＝ 0.007184 × 体重^0.425 × 身長^0.725' },
    { id: 'nadler1962', authors: 'Nadler SB, Hidalgo JU, Bloch T', year: 1962, title: 'Prediction of blood volume in normal human adults', journal: 'Surgery 1962;51:224-232（原著は未確認。公開論文 3 本で係数が一致）', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13818159/', level: '二次', supports: '循環血液量の目安（男女別の式）。肥満の補正がなく、現代の集団で最大 15% 過小という指摘（J Clin Apher 2025）' },
    { id: 'oberholzer2024', authors: 'Oberholzer L ほか', year: 2024, title: 'Determinants and reference values for blood volume and total hemoglobin mass in women and men', journal: 'Am J Hematol 2024;99:88-98', url: 'https://doi.org/10.1002/ajh.27162', level: '本文', supports: 'Nadler の式は、一酸化炭素の再呼吸法で測った循環血液量を 15.6% 低く見積もった' },
    { id: 'vo2bsa125', authors: '原著の著者は未確認', year: 2026, title: '安静時酸素消費量 ＝ 125 mL/分/m² × 体表面積（Dehmer らの仮定として引用される式）', journal: 'Pulm Circ 2026（PMC12974325）の方法の節と Herz 2023（PMC10830659）の式の表。原著は未確認で、式は PMC 全文論文 2 本の本文・表で確認した', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12974325/', level: '二次', supports: '酸素消費量 ＝ 125 × 体表面積' },
    { id: 'narang2014', authors: 'Narang N ほか', year: 2014, title: 'Inaccuracy of estimated resting oxygen uptake in the clinical setting', journal: 'Circulation 2014;129(2):203-210（抄録）', url: 'https://pubmed.ncbi.nlm.nih.gov/24077170/', level: '抄録', supports: '実測 241 ± 57 mL/分（成人 535 人）。推定式は 25% を超えるずれが 17〜25% の人で起きた' },
    { id: 'yarimizu2024', authors: 'Yarimizu J ほか', year: 2024, title: 'Changes in oxygen supply-demand balance during induction of general anesthesia', journal: 'J Anesth 2024', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC11415443/', level: '本文', supports: '全身麻酔の導入後、酸素消費量は覚醒時より約 18〜25% 低下（11 人の探索研究）' },
    { id: 'grillo2020', authors: 'Grillo A ほか', year: 2020, title: 'Mean arterial pressure estimated by brachial pulse wave analysis and comparison with currently used algorithms', journal: 'J Hypertens 2020;38:2161-2168', url: 'https://doi.org/10.1097/HJH.0000000000002564', level: '抄録', supports: '拡張期 ＋ 脈圧 ÷ 3 は −5.0 ± 6.7 mmHg（平均 ± 1.96 SD）。固定の係数では個人差を拾えない' },
    { id: 'razminia2004', authors: 'Razminia M ほか', year: 2004, title: 'Validation of a new formula for mean arterial pressure calculation', journal: 'Catheter Cardiovasc Interv 2004;63:419-425', url: 'https://pubmed.ncbi.nlm.nih.gov/15558774/', level: '抄録', supports: '平均動脈圧 ＝ 拡張期 ＋ (0.33 ＋ 0.0012 × 心拍数) × 脈圧（12 人）' },
    { id: 'nibp2026', authors: 'Schwartz J ほか', year: 2026, title: 'Reliability of noninvasive blood pressure monitoring during atrial fibrillation ablation under general anesthesia', journal: 'J Cardiothorac Vasc Anesth 2026;40(7):2026-2033', url: 'https://doi.org/10.1053/j.jvca.2026.03.003', level: '抄録', supports: 'カフは収縮期を平均 3.5 mmHg 過小、拡張期・平均を 2.3・1.4 mmHg 過大。収縮期の個人内 SD 12.3 mmHg' },
    { id: 'kelly1992', authors: 'Kelly RP ほか', year: 1992, title: 'Effective arterial elastance as index of arterial vascular load in humans', journal: 'Circulation 1992;86:513-521', url: 'https://doi.org/10.1161/01.cir.86.2.513', level: '抄録', supports: '実効動脈エラスタンス ＝ 収縮末期圧 ÷ 1 回拍出量（10 人）。0.9 × 収縮期血圧の近似は公開論文 3 本の引用で確認（原著本文は未確認）' },
    { id: 'chen2001', authors: 'Chen CH ほか', year: 2001, title: 'Noninvasive single-beat determination of left ventricular end-systolic elastance in humans', journal: 'J Am Coll Cardiol 2001;38:2028-2034', url: 'https://doi.org/10.1016/s0735-1097(01)01651-5', level: '抄録', supports: '単拍法の基本式。侵襲的な値との関係 Ees ＝ 0.86 × Ees(sb) ＋ 0.40（r ＝ 0.91、SEE 0.64、n ＝ 72）' },
    { id: 'long2026', authors: 'Long E ほか', year: 2026, title: 'Artificial intelligence-enabled non-invasive quantification of left ventricular end-systolic pressure: an in silico analysis', journal: 'BMC Cardiovasc Disord 2026;26（シミュレーションで作った成人 3837 人の値での検証）', url: 'https://doi.org/10.1186/s12872-026-06358-8', level: '二次', supports: '上腕の血圧だけの式（0.9 × 収縮期血圧など）は、シミュレーション上の侵襲的な収縮末期圧と r ＝ 0.91、誤差の二乗平均 5.39 mmHg、平均のずれ −4.01 mmHg、一致限界 −11.1〜3.06 mmHg。ずれの向きは年齢で変わる' },
    { id: 'chenpoly', authors: '公開論文 3〜4 本（J Cardiovasc Dev Dis 2024、Front Cardiovasc Med 2022 ほか）', year: 2024, title: 'Chen 2001 の正規化エラスタンスの推定式と 7 次多項式の係数', journal: 'J Cardiovasc Dev Dis 2024', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC11122267/', level: '二次', supports: 'ENd(est) と ENd(avg) の係数（原著本文は未確認）。駆出前時間 5 ミリ秒の違いで最大 9% 変わる' },
    { id: 'starling1993', authors: 'Starling MR', year: 1993, title: 'Left ventricular-arterial coupling relations in the normal human heart', journal: 'Am Heart J 1993;125:1659-1666', url: 'https://pubmed.ncbi.nlm.nih.gov/8498308/', level: '抄録', supports: '正常の心臓で Ees/Ea ≒ 1.62' },
    { id: 'chantler2008', authors: 'Chantler PD, Lakatta EG, Najjar SS', year: 2008, title: 'Arterial-ventricular coupling: mechanistic insights into cardiovascular performance at rest and during exercise', journal: 'J Appl Physiol 2008;105:1342-1351（本文の数値は要約経由で確認。本文を直接は読んでいない）', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2576043/', level: '二次', supports: '健康な成人の安静時 Ea 2.2 ± 0.8、Ees 2.3 ± 1.0 mmHg/mL（引用研究の平均 ± SD。基準範囲ではない）' },
    { id: 'chemla1998', authors: 'Chemla D ほか', year: 1998, title: 'Total arterial compliance estimated by stroke volume-to-aortic pulse pressure ratio in humans', journal: 'Am J Physiol 1998;274:H500-505', url: 'https://doi.org/10.1152/ajpheart.1998.274.2.H500', level: '抄録', supports: '1 回拍出量 ÷ 脈圧（大動脈）は面積法のコンプライアンスとほぼ一致（r ＝ 0.98、31 人）' },
    { id: 'zoghbi2017', authors: 'Zoghbi WA ほか（米国心エコー図学会）', year: 2017, title: 'Recommendations for noninvasive evaluation of native valvular regurgitation', journal: 'J Am Soc Echocardiogr 2017;30(4):303-371', url: 'https://doi.org/10.1016/j.echo.2017.01.007', level: '本文', supports: '1 回拍出量 ＝ 0.785 × 径² × 速度時間積分。逆流量 ＝ 逆流のある弁の 1 回拍出量 − 逆流のない弁の 1 回拍出量。逆流率 ＝ 逆流量 ÷ 逆流のある弁の 1 回拍出量。逆流量 30 mL 未満は軽症側、60 mL 以上は重症。逆流率は 50% 以上が重症' },
    { id: 'baumgartner2017', authors: 'Baumgartner H ほか（EACVI/ASE）', year: 2017, title: 'Recommendations on the echocardiographic assessment of aortic valve stenosis: a focused update', journal: 'J Am Soc Echocardiogr 2017;30(4):372-392', url: 'https://doi.org/10.1016/j.echo.2017.02.009', level: '本文', supports: '平均圧較差 ＝ Σ(4v²)/N、連続の式の弁口面積。重症の目安は平均圧較差 40 mmHg・弁口面積 1.0 cm²。低流量の目安は 1 回拍出量係数 35 mL/m² 未満。流出路径の測定のばらつき 5〜8%' },
    { id: 'dorosz2012', authors: 'Dorosz JL ほか', year: 2012, title: 'Performance of 3-dimensional echocardiography in measuring left ventricular volumes and ejection fraction: a systematic review and meta-analysis', journal: 'J Am Coll Cardiol 2012;59:1799-1808', url: 'https://doi.org/10.1016/j.jacc.2012.01.037', level: '抄録', supports: '二次元心エコーは心臓 MRI より拡張末期容量 −48 mL、収縮末期容量 −28 mL、駆出率の一致限界 ±14%' },
    { id: 'nagueh1997', authors: 'Nagueh SF ほか', year: 1997, title: 'Doppler tissue imaging: a noninvasive technique for evaluation of left ventricular relaxation and estimation of filling pressures', journal: 'J Am Coll Cardiol 1997;30:1527-1533', url: 'https://doi.org/10.1016/s0735-1097(97)00344-6', level: '抄録', supports: '肺動脈楔入圧 ＝ 1.24 × (E/e′) ＋ 1.9（側壁の e′、r ＝ 0.87、差 0.1 ± 3.8 mmHg、60 人）' },
    { id: 'ommen2000', authors: 'Ommen SR ほか', year: 2000, title: 'Clinical utility of Doppler echocardiography and tissue Doppler imaging in the estimation of left ventricular filling pressures', journal: 'Circulation 2000;102:1788-1794', url: 'https://doi.org/10.1161/01.cir.102.15.1788', level: '抄録', supports: 'E/e′ ＜ 8 は正常、＞ 15 は上昇、8〜15 は個人差が大きい（100 人）' },
    { id: 'nagueh2025', authors: 'Nagueh SF ほか（米国心エコー図学会）', year: 2025, title: 'Recommendations for the evaluation of left ventricular diastolic function by echocardiography and for heart failure with preserved ejection fraction diagnosis: an update from the American Society of Echocardiography', journal: 'J Am Soc Echocardiogr 2025;38(7):537-569', url: 'https://doi.org/10.1016/j.echo.2025.03.011', level: '本文', supports: 'e′ 低下（中隔 ≤6、側壁 ≤7、平均 ≤6.5 cm/s）、E/e′ 上昇（中隔 ≥15、側壁 ≥13、平均 ≥14）、三尖弁逆流速度 ≥2.8 m/s。心房細動・重い僧帽弁逆流・僧帽弁狭窄では適用外' },
    { id: 'sharifov2016', authors: 'Sharifov OF ほか', year: 2016, title: 'Diagnostic accuracy of tissue Doppler index E/e′ for evaluating left ventricular filling pressure and diastolic dysfunction/heart failure with preserved ejection fraction: a systematic review and meta-analysis', journal: 'J Am Heart Assoc 2016', url: 'https://doi.org/10.1161/JAHA.115.002530', level: '抄録', supports: '駆出率が保たれた患者で、充満圧の上昇の検出の感度 24〜37%、特異度 91〜98%（24 研究）' },
    { id: 'haji2014', authors: 'Haji DL ほか', year: 2014, title: 'Interatrial septum motion but not Doppler assessment predicts elevated pulmonary capillary wedge pressure in patients undergoing cardiac surgery', journal: 'Anesthesiology 2014;121:719-729', url: 'https://doi.org/10.1097/ALN.0000000000000392', level: '抄録', supports: '麻酔・陽圧換気中は、ドプラによる楔入圧の推定は感度・特異度とも臨床的に役立たない（27 人）' },
    { id: 'mukherjee2025', authors: 'Mukherjee M ほか（米国心エコー図学会）', year: 2025, title: 'Guidelines for the echocardiographic assessment of the right heart in adults and special considerations in pulmonary hypertension', journal: 'J Am Soc Echocardiogr 2025;38(3):141-186（訂正あり：J Am Soc Echocardiogr 2025;38(7):641、doi:10.1016/j.echo.2025.05.001。PubMed で確認）', url: 'https://doi.org/10.1016/j.echo.2025.01.006', level: '本文', supports: '下大静脈の径と虚脱率から右房圧 3・8・15 mmHg。陽圧換気中は使わない。右室収縮期圧 ＝ 4 × 三尖弁逆流速度² ＋ 右房圧。平均肺動脈圧 ＝ 1/3 × 収縮期 ＋ 2/3 × 拡張末期。右室機能の基準値' },
    { id: 'magnino2017', authors: 'Magnino C ほか', year: 2017, title: 'Inaccuracy of right atrial pressure estimates through inferior vena cava indices', journal: 'Am J Cardiol 2017;120:1667-1673', url: 'https://doi.org/10.1016/j.amjcard.2017.07.069', level: '抄録', supports: '6 通りの方式のどれも精度が低く、一致率は平均 34%' },
    { id: 'fisher2009', authors: 'Fisher MR ほか', year: 2009, title: 'Accuracy of Doppler echocardiography in the hemodynamic assessment of pulmonary hypertension', journal: 'Am J Respir Crit Care Med 2009;179:615-621', url: 'https://doi.org/10.1164/rccm.200811-1691OC', level: '抄録', supports: '肺動脈収縮期圧のドプラ推定は、右心カテーテルとの差が ±10 mmHg を超える例が 48%（65 人）' },
    { id: 'chemla2004', authors: 'Chemla D ほか', year: 2004, title: 'New formula for predicting mean pulmonary artery pressure using systolic pulmonary artery pressure', journal: 'Chest 2004;126:1313-1317', url: 'https://pubmed.ncbi.nlm.nih.gov/15486398/', level: '抄録', supports: '平均肺動脈圧 ＝ 0.61 × 収縮期 ＋ 2（r² ＝ 0.98、検証 15 人で 0 ± 2 mmHg。高精度の圧での値）' },
    { id: 'dabestani1987', authors: 'Dabestani A ほか', year: 1987, title: 'Evaluation of pulmonary artery pressure and resistance by pulsed Doppler echocardiography', journal: 'Am J Cardiol 1987;59:662-668', url: 'https://pubmed.ncbi.nlm.nih.gov/3825910/', level: '抄録', supports: '加速時間 120 ミリ秒以下で 平均肺動脈圧 ＝ 90 − 0.62 × 加速時間（推定の標準誤差 8.3 mmHg）' },
    { id: 'abbas2003', authors: 'Abbas AE ほか', year: 2003, title: 'A simple method for noninvasive estimation of pulmonary vascular resistance', journal: 'J Am Coll Cardiol 2003;41:1021-1027', url: 'https://pubmed.ncbi.nlm.nih.gov/12651052/', level: '抄録', supports: '肺血管抵抗（Wood 単位）＝ 三尖弁逆流速度 ÷ 右室流出路の速度時間積分 × 10 ＋ 0.16（44 人、一致限界 0 ± 0.41）。8 Wood 単位を超えると信頼できない（ASE 2025）' },
    { id: 'tello2019', authors: 'Tello K ほか', year: 2019, title: 'Validation of the TAPSE/PASP ratio for the assessment of right ventricular-arterial coupling in severe pulmonary hypertension', journal: 'Circ Cardiovasc Imaging 2019;12:e009047', url: 'https://pubmed.ncbi.nlm.nih.gov/31500448/', level: '抄録', supports: 'TAPSE/PASP 0.31 mm/mmHg 未満で右室と肺動脈の不釣り合い（感度 87.5%、特異度 75.9%、重症の肺高血圧 52 人）。右室の Ees は非侵襲では測れない' },
    { id: 'uemura2004', authors: 'Uemura K ほか', year: 2004, title: 'A novel framework of circulatory equilibrium', journal: 'Am J Physiol Heart Circ Physiol 2004;286:H2376-2385', url: 'https://doi.org/10.1152/ajpheart.00654.2003', level: '抄録', supports: '静脈還流平面 CO ＝ V/W − Gs·右房圧 − Gp·左房圧（イヌ。ヒトの係数は未検証）' },
    { id: 'amato2015', authors: 'Amato MBP ほか', year: 2015, title: 'Driving pressure and survival in the acute respiratory distress syndrome', journal: 'N Engl J Med 2015;372:747-755', url: 'https://pubmed.ncbi.nlm.nih.gov/25693014/', level: '抄録', supports: '駆動圧 ＝ 1 回換気量 ÷ 呼吸器系のコンプライアンス（＝ プラトー圧 − PEEP）' },
    { id: 'pelosi1995', authors: 'Pelosi P ほか', year: 1995, title: 'Alterations of lung and chest wall mechanics in patients with acute lung injury: effects of positive end-expiratory pressure', journal: 'Am J Respir Crit Care Med 1995;152:531-537', url: 'https://doi.org/10.1164/ajrccm.152.2.7633703', level: '抄録', supports: '麻酔・筋弛緩下の正常成人：肺のエラスタンス 9.3、胸壁 5.6 cmH₂O/L（8 人）' },
    { id: 'joosten2017', authors: 'Joosten A ほか', year: 2017, title: 'Accuracy and precision of non-invasive cardiac output monitoring devices in perioperative medicine: a systematic review and meta-analysis', journal: 'Br J Anaesth 2017;118:298-310', url: 'https://doi.org/10.1093/bja/aew461', level: '抄録', supports: '完全非侵襲の心拍出量計の誤差率 47%（37 研究、1543 人）。許容の目安は 30% 未満' },
    { id: 'cigarroa1989', authors: 'Cigarroa RG ほか', year: 1989, title: 'Underestimation of cardiac output by thermodilution in patients with tricuspid regurgitation', journal: 'Am J Med 1989', url: 'https://pubmed.ncbi.nlm.nih.gov/2648822/', level: '抄録', supports: '三尖弁逆流があると熱希釈法の心拍出量は低く出る（4.22 対 4.99 L/分、17 人）。結果は研究で分かれる' },
    { id: 'efick2025', authors: 'Palanques-Tost E ほか', year: 2025, title: 'Cardiac output estimation in the intensive care unit', journal: 'JACC Adv 2025', url: 'https://pubmed.ncbi.nlm.nih.gov/40286350/', level: '抄録', supports: '酸素消費量を仮定する Fick 法（推定 Fick）は、平均絶対誤差率 30%' },
    { id: 'chaves2024', authors: 'Chaves RCF, Barbas CSV, Queiroz VNF, ほか', year: 2024, title: 'Assessment of fluid responsiveness using pulse pressure variation, stroke volume variation, plethysmographic variability index, central venous pressure, and inferior vena cava variation', journal: 'Crit Care 2024;28:289', url: 'https://pubmed.ncbi.nlm.nih.gov/39217370/', level: '抄録', supports: '脈波変動指標の閾値の平均 13.8%、曲線下面積 0.88（人工呼吸中）' },
    { id: 'klotz2006', authors: 'Klotz S ほか', year: 2006, title: 'Single-beat estimation of end-diastolic pressure-volume relationship', journal: 'Am J Physiol Heart Circ Physiol 2006;291:H403-412', url: 'https://pubmed.ncbi.nlm.nih.gov/16428349/', level: '抄録', supports: '1 点の拡張末期の圧と容量から拡張末期圧容積関係を推定する考え方（このファイルでは式は使わない）' },
    { id: 'severinghaus1979', authors: 'Severinghaus JW', year: 1979, title: 'Simple, accurate equations for human blood O2 dissociation computations', journal: 'J Appl Physiol 1979;46:599-602', url: 'https://doi.org/10.1152/jappl.1979.46.3.599', level: '抄録', supports: '酸素飽和度と酸素分圧の換算（oxygen.js）' }
  ];
  var REF_IDS = {};
  REFS.forEach(function (r) { REF_IDS[r.id] = true; });

  // ------------------------------------------------------------------ 入力の欄
  var GRADE = [{ value: '', label: '入力しない' }, { value: 'none', label: 'なし' }, { value: 'mild', label: '軽度' },
    { value: 'moderate', label: '中等度' }, { value: 'severe', label: '高度' }];
  var FIELDS = [
    { group: '体格', items: [
      { key: 'height', lab: '身長', unit: 'cm', min: 120, max: 210, step: 1, hint: '体格による拡大縮小と体表面積に使う' },
      { key: 'weight', lab: '体重', unit: 'kg', min: 30, max: 200, step: 1, hint: '体格による拡大縮小と体表面積に使う' },
      { key: 'sex', lab: '性別', type: 'select', options: [{ value: '', label: '入力しない' }, { value: 'M', label: '男性' }, { value: 'F', label: '女性' }], hint: '循環血液量の目安（Nadler の式）に使う' },
      { key: 'age', lab: '年齢', unit: '歳', min: 18, max: 100, step: 1, hint: '参考（計算には使わない）' }
    ] },
    { group: 'バイタル', items: [
      { key: 'hr', lab: '心拍数', unit: '/分', min: 30, max: 180, step: 1, hint: 'モニターの値。心房細動では平均' },
      { key: 'rhythm', lab: '調律', type: 'select', options: [{ value: '', label: '入力しない' }, { value: 'sinus', label: '洞調律' }, { value: 'af', label: '心房細動' }], hint: '心房細動では心房の収縮がなく、拍の間隔がばらつく' },
      { key: 'sbp', lab: '収縮期血圧（カフ）', unit: 'mmHg', min: 50, max: 250, step: 1, hint: '上腕のカフ（自動血圧計）' },
      { key: 'dbp', lab: '拡張期血圧（カフ）', unit: 'mmHg', min: 20, max: 150, step: 1, hint: '上腕のカフ（自動血圧計）' },
      { key: 'spo2', lab: '経皮的酸素飽和度', unit: '%', min: 50, max: 100, step: 1, hint: 'パルスオキシメーター' },
      { key: 'hb', lab: 'ヘモグロビン', unit: 'g/dL', min: 3, max: 20, step: 0.1, hint: '採血の値' },
      { key: 'pvi', lab: '脈波変動指標', unit: '%', min: 0, max: 50, step: 1, hint: '参考の表示だけ（合わせ込みには使わない）' },
      { key: 'nicoCo', lab: '非侵襲の心拍出量計', unit: 'L/分', min: 1, max: 15, step: 0.1, hint: '生体インピーダンス、指のカフなど。誤差が大きい' }
    ] },
    { group: '心エコー', items: [
      { key: 'echoRoute', lab: '方法', type: 'select', options: [{ value: '', label: '入力しない' }, { value: 'tte', label: '経胸壁' }, { value: 'tee', label: '経食道' }], hint: '注釈に書くだけ' },
      { key: 'lvedv', lab: '左室拡張末期容量', unit: 'mL', min: 30, max: 400, step: 1, hint: 'ディスク法（修正 Simpson 法）など' },
      { key: 'lvesv', lab: '左室収縮末期容量', unit: 'mL', min: 10, max: 350, step: 1, hint: 'ディスク法など' },
      { key: 'ef', lab: '駆出率', unit: '%', min: 5, max: 85, step: 1, hint: '容量が無いときに使う' },
      { key: 'lvotD', lab: '左室流出路の径', unit: 'cm', min: 1.4, max: 3.2, step: 0.05, hint: '傍胸骨長軸像、収縮中期' },
      { key: 'lvotVti', lab: '左室流出路の速度時間積分', unit: 'cm', min: 5, max: 40, step: 0.5, hint: 'パルスドプラ、心尖部像' },
      { key: 'mitralE', lab: '僧帽弁流入の E 波', unit: 'cm/秒', min: 20, max: 200, step: 1, hint: 'パルスドプラ' },
      { key: 'ePrimeLat', lab: '僧帽弁輪 e′（側壁）', unit: 'cm/秒', min: 2, max: 25, step: 0.5, hint: '組織ドプラ' },
      { key: 'ePrimeSep', lab: '僧帽弁輪 e′（中隔）', unit: 'cm/秒', min: 2, max: 20, step: 0.5, hint: '組織ドプラ' },
      { key: 'trV', lab: '三尖弁逆流の最高流速', unit: 'm/秒', min: 1.0, max: 6.0, step: 0.05, hint: '連続波ドプラ' },
      { key: 'ivcD', lab: '下大静脈の径', unit: 'mm', min: 5, max: 35, step: 1, hint: '呼気終末、肋骨弓下像' },
      { key: 'ivcCollapse', lab: '下大静脈の呼吸性虚脱率', unit: '%', min: 0, max: 100, step: 1, hint: '鼻すすり（sniff）での縮み率' },
      { key: 'tapse', lab: '三尖弁輪収縮期移動距離', unit: 'mm', min: 3, max: 40, step: 1, hint: '参考の表示だけ' },
      { key: 'fac', lab: '右室面積変化率', unit: '%', min: 5, max: 70, step: 1, hint: '参考の表示だけ' },
      { key: 'rvotVti', lab: '右室流出路の速度時間積分', unit: 'cm', min: 3, max: 35, step: 0.5, hint: '肺血管抵抗の比較表示に使う' },
      { key: 'rvotAt', lab: '右室流出路の加速時間', unit: 'ミリ秒', min: 30, max: 200, step: 1, hint: '平均肺動脈圧の比較表示に使う' },
      { key: 'pep', lab: '駆出前時間', unit: 'ミリ秒', min: 30, max: 200, step: 1, hint: '心電図の QRS の始まりから大動脈血流の始まりまで' },
      { key: 'lvet', lab: '左室駆出時間', unit: 'ミリ秒', min: 100, max: 450, step: 1, hint: '大動脈血流のドプラの駆出時間' },
      { key: 'avMeanGrad', lab: '大動脈弁の平均圧較差', unit: 'mmHg', min: 0, max: 120, step: 1, hint: '連続波ドプラ' },
      { key: 'ava', lab: '大動脈弁口面積', unit: 'cm²', min: 0.3, max: 4, step: 0.05, hint: '連続の式' },
      { key: 'mvMeanGrad', lab: '僧帽弁の平均圧較差', unit: 'mmHg', min: 0, max: 30, step: 0.5, hint: '連続波ドプラ' },
      { key: 'mva', lab: '僧帽弁口面積', unit: 'cm²', min: 0.5, max: 6, step: 0.1, hint: '参考の表示だけ' },
      { key: 'mrRvol', lab: '僧帽弁逆流の逆流量', unit: 'mL', min: 0, max: 200, step: 1, hint: '容量法、近位等流速表面積法など' },
      { key: 'mrGrade', lab: '僧帽弁逆流の程度', type: 'select', options: GRADE, hint: '逆流量が無いときに使う' },
      { key: 'arRvol', lab: '大動脈弁逆流の逆流量', unit: 'mL', min: 0, max: 200, step: 1, hint: '容量法など' },
      { key: 'arGrade', lab: '大動脈弁逆流の程度', type: 'select', options: GRADE, hint: '逆流量が無いときに使う' },
      { key: 'trGrade', lab: '三尖弁逆流の程度', type: 'select', options: GRADE, hint: '熱希釈法の心拍出量の注意に使う' }
    ] },
    { group: '侵襲的な測定', items: [
      { key: 'artSbp', lab: '収縮期血圧（動脈ライン）', unit: 'mmHg', min: 50, max: 250, step: 1, hint: '橈骨動脈などの直接測定' },
      { key: 'artDbp', lab: '拡張期血圧（動脈ライン）', unit: 'mmHg', min: 20, max: 150, step: 1, hint: '直接測定' },
      { key: 'artMap', lab: '平均血圧（動脈ライン）', unit: 'mmHg', min: 30, max: 180, step: 1, hint: '圧波形の平均（モニターの表示）。モデルの波形では平均が脈圧のほぼ中央に来るので、収縮期・拡張期・平均の 3 つは同時には合いません。3 つがそろうと平均を優先して合わせます' },
      { key: 'cvp', lab: '中心静脈圧', unit: 'mmHg', min: -5, max: 30, step: 1, hint: '平均値' },
      { key: 'paSys', lab: '肺動脈収縮期圧', unit: 'mmHg', min: 5, max: 120, step: 1, hint: '肺動脈カテーテル' },
      { key: 'paDia', lab: '肺動脈拡張期圧', unit: 'mmHg', min: 0, max: 60, step: 1, hint: '肺動脈カテーテル' },
      { key: 'paMean', lab: '平均肺動脈圧', unit: 'mmHg', min: 3, max: 80, step: 1, hint: '肺動脈カテーテル' },
      { key: 'pcwp', lab: '肺動脈楔入圧', unit: 'mmHg', min: 0, max: 45, step: 1, hint: '呼気終末で読む' },
      { key: 'tdCo', lab: '心拍出量（熱希釈法）', unit: 'L/分', min: 1, max: 15, step: 0.1, hint: '数回の平均' },
      { key: 'svo2', lab: '混合静脈血酸素飽和度', unit: '%', min: 20, max: 95, step: 1, hint: '肺動脈からの採血' },
      { key: 'sao2', lab: '動脈血酸素飽和度（血液ガス）', unit: '%', min: 50, max: 100, step: 0.1, hint: 'あれば経皮的酸素飽和度より優先' },
      { key: 'lvedp', lab: '左室拡張末期圧', unit: 'mmHg', min: 0, max: 45, step: 1, hint: '左室カテーテル' }
    ] },
    { group: '換気', items: [
      { key: 'vent', lab: '呼吸', type: 'select', options: [{ value: '', label: '入力しない（呼吸の影響を入れない）' }, { value: 'spont', label: '自発呼吸' }, { value: 'ppv', label: '陽圧換気' }], hint: '陽圧換気では設定をモデルにも入れる' },
      { key: 'anesth', lab: '麻酔', type: 'select', options: [{ value: '', label: '入力しない' }, { value: 'awake', label: '覚醒' }, { value: 'ga', label: '全身麻酔中' }], hint: '推定の確かさの判断に使う' },
      { key: 'peep', lab: 'PEEP（呼気終末陽圧）', unit: 'cmH₂O', min: 0, max: 25, step: 1, hint: '自発呼吸では持続気道陽圧（continuous positive airway pressure：CPAP）' },
      { key: 'vt', lab: '1 回換気量', unit: 'mL', min: 100, max: 1200, step: 10, hint: '陽圧換気の設定' },
      { key: 'rr', lab: '呼吸数', unit: '/分', min: 4, max: 40, step: 1, hint: '陽圧換気の設定' },
      { key: 'pplat', lab: 'プラトー圧', unit: 'cmH₂O', min: 5, max: 50, step: 1, hint: '吸気ポーズで読む' }
    ] }
  ];
  var FIELD_BY_KEY = {};
  FIELDS.forEach(function (g) { g.items.forEach(function (it) { it.group = g.group; FIELD_BY_KEY[it.key] = it; }); });

  // ------------------------------------------------------------------ 共通の部品
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function r1(x) { return Math.round(x * 10) / 10; }
  function r2(x) { return Math.round(x * 100) / 100; }
  function r0(x) { return Math.round(x); }
  function fx(x, d) {                       // 文言に埋め込む数値
    if (!isNum(x)) return '—';
    return (d == null ? (Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2)) : x.toFixed(d));
  }
  function copy(o) { var r = {}, k; for (k in o) r[k] = o[k]; return r; }

  /* 入力を読む。数でない・範囲外・選択肢にない値は使わず、注意を出す。
   * 文字列の数（"120"）は数として読む。入力のオブジェクトは書き換えない。 */
  function readInputs(inputs) {
    var v = {}, warnings = [];
    if (inputs == null) inputs = {};
    if (typeof inputs !== 'object' || Array.isArray(inputs)) {
      warnings.push({ level: '注意', text: '入力の形が読めなかったので、何も入力されていないものとして扱いました。' });
      inputs = {};
    }
    FIELDS.forEach(function (g) {
      g.items.forEach(function (f) {
        var raw;
        try { raw = inputs[f.key]; } catch (err) { raw = null; }
        if (raw == null || raw === '') return;
        if (f.type === 'select') {
          var sv = String(raw), ok = false;
          f.options.forEach(function (o) { if (o.value === sv && sv !== '') ok = true; });
          if (ok) v[f.key] = sv;
          else warnings.push({ level: '注意', text: f.lab + 'の値「' + sv.slice(0, 20) + '」は選択肢に無いので使いませんでした。' });
          return;
        }
        var x = raw;
        if (typeof x === 'string') {
          var s = x.trim().replace(/[０-９．－\u2212]/g, function (c) { return c === '．' ? '.' : (c === '－' || c === '\u2212') ? '-' : String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
          x = /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
        }
        if (typeof x !== 'number' || !isFinite(x)) {
          warnings.push({ level: '注意', text: f.lab + 'の値を数として読めなかったので使いませんでした。' });
          return;
        }
        if (x < f.min || x > f.max) {
          warnings.push({ level: '注意', text: f.lab + 'の値 ' + x + ' ' + (f.unit || '') + ' は入力できる範囲（' + f.min + '〜' + f.max + '）の外なので使いませんでした。' });
          return;
        }
        v[f.key] = x;
      });
    });
    return { v: v, warnings: warnings };
  }

  // 注釈を作る（形をそろえる）
  function note(o) {
    var srcs = (o.sources || []).filter(function (id) { return REF_IDS[id]; });
    return {
      key: o.key, label: o.label, value: o.value, unit: o.unit || '',
      method: o.method || '', formula: o.formula || '',
      inputsUsed: o.inputsUsed || [], assumptions: o.assumptions || [],
      reliability: o.reliability || '低', reliabilityWhy: o.reliabilityWhy || '',
      sources: srcs, range: o.range || null, alternatives: o.alternatives || [],
      from: o.from || null, warn: o.warn || null
    };
  }
  function used(key, value) {
    var f = FIELD_BY_KEY[key];
    return { label: f ? f.lab : key, value: value, unit: f && f.unit ? f.unit : '' };
  }
  function lower(rel) { return rel === '高' ? '中' : '低'; }

  // 体表面積（Mosteller、Du Bois）
  function bsaMosteller(h, w) { return Math.sqrt(h * w / 3600); }
  function bsaDuBois(h, w) { return 0.007184 * Math.pow(w, 0.425) * Math.pow(h, 0.725); }
  // 循環血液量の目安（Nadler、L）
  function bvNadler(sex, hCm, w) {
    var h = hCm / 100;
    return sex === 'F' ? 0.3561 * h * h * h + 0.03308 * w + 0.1833 : 0.3669 * h * h * h + 0.03219 * w + 0.6041;
  }
  // Chen 2001 の単拍法（係数は公開論文 3〜4 本で一致したもの）
  function chenEes(sbp, dbp, sv, ef, pep, lvet) {
    var t = pep / (pep + lvet);
    var c = [0.35695, -7.2266, 74.249, -307.39, 684.54, -856.92, 571.95, -159.1];
    var endAvg = 0, tp = 1;
    for (var i = 0; i < c.length; i++) { endAvg += c[i] * tp; tp *= t; }
    var endEst = 0.0275 - 0.165 * ef + 0.3656 * (dbp / (0.9 * sbp)) + 0.515 * endAvg;
    var eesSb = (dbp - endEst * sbp * 0.9) / (endEst * sv);
    return { tNd: t, endAvg: endAvg, endEst: endEst, eesSb: eesSb, eesCorr: 0.86 * eesSb + 0.40 };
  }
  // 下大静脈の径と虚脱率から右房圧（ASE 2025 の 3 段階）
  function rapFromIvc(d, col) {
    if (isNum(d) && isNum(col)) {
      if (d <= 21 && col >= 50) return { value: 3, range: [0, 5], text: '径 21 mm 以下かつ虚脱 50% 以上' };
      if (d > 21 && col < 50) return { value: 15, range: [10, 20], text: '径 21 mm 超かつ虚脱 50% 未満' };
      return { value: 8, range: [5, 10], text: d <= 21 ? '径 21 mm 以下だが虚脱 50% 未満' : '径 21 mm 超だが虚脱 50% 以上' };
    }
    if (isNum(d)) return { value: 8, range: d <= 21 ? [0, 10] : [5, 20], text: '径だけで虚脱率が無いので中間の 8 mmHg（指針の「なお判定できないときは 8」）。幅は、径から考えられる 2 つの段階（' + (d <= 21 ? '3 と 8 mmHg' : '8 と 15 mmHg') + '）の範囲を合わせたもの（モデルの仮定。指針の各段階の範囲は 0〜5、5〜10、10〜20 mmHg）' };
    return null;
  }
  // 逆流の程度 → 逆流量の範囲（Zoghbi 2017 の表：30 mL 未満、30〜59、60 以上）
  var GRADE_RANGE = { none: [0, 0], mild: [0, 30], moderate: [30, 60], severe: [60, 200] };
  var GRADE_AIM = { none: 0, mild: 15, moderate: 45, severe: 63 };
  var GRADE_LAB = { none: 'なし', mild: '軽度', moderate: '中等度', severe: '高度' };

  /* E/e′ の区分（米国心エコー図学会の 2025 年の指針：nagueh2025）。
   * 両側の e′ があれば平均 E/e′（上昇 ≥14、8 未満は通常は正常、8〜14 は灰色の領域）、
   * 側壁だけなら ≥13、中隔だけなら ≥15 で上昇。片側だけのときの下側の目安は指針で確かめられていないので、
   * 「8 未満は通常は正常」は平均 E/e′ についての記述であることを添える。 */
  function eeClass(v) {
    if (!isNum(v.mitralE)) return null;
    var lat = isNum(v.ePrimeLat), sep = isNum(v.ePrimeSep), x, side, hi;
    if (lat && sep) { x = v.mitralE / ((v.ePrimeLat + v.ePrimeSep) / 2); side = '平均'; hi = 14; }
    else if (lat) { x = v.mitralE / v.ePrimeLat; side = '側壁'; hi = 13; }
    else if (sep) { x = v.mitralE / v.ePrimeSep; side = '中隔'; hi = 15; }
    else return null;
    var grade, text;
    if (x >= hi) { grade = 'high'; text = side + 'の E/e′ ' + fx(x, 1) + ' は、2025 年の指針の' + side + 'の閾値（' + hi + ' 以上）で「上昇」にあたります。'; }
    else if (x < 8) { grade = 'normal'; text = side + 'の E/e′ ' + fx(x, 1) + ' は 8 未満で、通常は充満圧が正常とされる範囲です' + (side === '平均' ? '（2025 年の指針の表）。' : '（2025 年の指針の表のこの目安は平均 E/e′ についての記述。' + side + 'だけの値での下側の目安は確かめられていない）。'); }
    else { grade = 'gray'; text = side + 'の E/e′ ' + fx(x, 1) + ' は、' + side + 'の上昇の閾値（' + hi + ' 以上）に届きません。' + (side === '平均' ? '平均 E/e′ の 8〜14 は 2025 年の指針の表で「灰色の領域」（充満圧を判定できない）です。' : '2025 年の指針の表では、平均 E/e′ の 8〜14 が「灰色の領域」（充満圧を判定できない）とされています（' + side + 'だけの値での灰色の領域の幅は確かめられていない）。'); }
    return { value: x, side: side, hi: hi, grade: grade, text: text };
  }

  /* 入力から式で直接求められる量と、その注釈。
   * 戻り値 { items, warnings, notice, values }。values は合わせ込みが使う「選んだ値」。 */
  function derive(inputs) {
    var rd = readInputs(inputs), v = rd.v, W = rd.warnings;
    var items = [], val = {};
    function add(o) { var n = note(o); items.push(n); return n; }
    function warn(level, text) { W.push({ level: level, text: text }); }
    var ppv = v.vent === 'ppv', ga = v.anesth === 'ga', af = v.rhythm === 'af';

    // ---------------- 体格
    var bsa = null, bsaFrom = '仮定';
    if (isNum(v.height) && isNum(v.weight)) {
      bsa = bsaMosteller(v.height, v.weight); bsaFrom = '入力';
      var dub = bsaDuBois(v.height, v.weight);
      add({ key: 'bsa', label: '体表面積（body surface area：BSA）', value: r2(bsa), unit: 'm²',
        method: '身長と体重から体表面積を求めました。体格による拡大縮小と、酸素消費量の推定に使います。',
        formula: '体表面積 ＝ √(身長 cm × 体重 kg ÷ 3600)（Mosteller の式）',
        inputsUsed: [used('height', v.height), used('weight', v.weight)],
        assumptions: ['原著（Mosteller 1987）の本文は未確認。式は公開論文で確認した。'],
        reliability: '高', reliabilityWhy: '身長と体重からの換算で、Du Bois の式との差はこの入力で ' + fx(Math.abs(bsa - dub) / dub * 100, 1) + '%。成人での実測との誤差は確認できていない。',
        sources: ['mosteller1987', 'dubois1916'],
        alternatives: [{ label: 'Du Bois の式（0.007184 × 体重^0.425 × 身長^0.725）', value: r2(dub), unit: 'm²', method: '9 人のデータから作られた古い式', sources: ['dubois1916'] }] });
      if (v.sex === 'M' || v.sex === 'F') {
        var bv = bvNadler(v.sex, v.height, v.weight);
        val.bvNadler = bv * 1000;
        add({ key: 'bvNadler', label: '循環血液量の目安（Nadler の式）', value: r0(bv * 1000), unit: 'mL',
          method: '性別・身長・体重から、全身の血液量の目安を求めました。モデルの総血液量と比べるための参考で、合わせ込みには使いません。',
          formula: v.sex === 'F' ? '血液量（L）＝ 0.3561 × 身長(m)³ ＋ 0.03308 × 体重 ＋ 0.1833（女性）' : '血液量（L）＝ 0.3669 × 身長(m)³ ＋ 0.03219 × 体重 ＋ 0.6041（男性）',
          inputsUsed: [used('sex', v.sex === 'F' ? '女性' : '男性'), used('height', v.height), used('weight', v.weight)],
          assumptions: ['肥満の補正が無い。', '原著（Nadler 1962）の本文は未確認。係数は公開論文 3 本で一致したもの。'],
          reliability: '低', reliabilityWhy: '実測（一酸化炭素の再呼吸法）より 15.6% 低く見積もったという報告と、現代の集団で最大 15% 過小という指摘がある。',
          sources: ['nadler1962', 'oberholzer2024'] });
      }
    }
    val.bsa = bsa; val.bsaFrom = bsaFrom;

    // ---------------- 血圧
    var sbp = null, dbp = null, bpFrom = null, bpRel = null;
    var hasArt = isNum(v.artSbp) && isNum(v.artDbp), hasCuff = isNum(v.sbp) && isNum(v.dbp);
    if (hasArt && v.artSbp <= v.artDbp) { warn('警告', '動脈ラインの収縮期血圧（' + v.artSbp + '）が拡張期血圧（' + v.artDbp + '）以下です。入力の取り違えの可能性があるので、動脈ラインの収縮期・拡張期は使いませんでした。'); hasArt = false; }
    if (hasCuff && v.sbp <= v.dbp) { warn('警告', 'カフの収縮期血圧（' + v.sbp + '）が拡張期血圧（' + v.dbp + '）以下です。入力の取り違えの可能性があるので、カフの値は使いませんでした。'); hasCuff = false; }
    if (hasArt) { sbp = v.artSbp; dbp = v.artDbp; bpFrom = '侵襲'; bpRel = '高'; }
    else if (hasCuff) { sbp = v.sbp; dbp = v.dbp; bpFrom = '非侵襲'; bpRel = '中'; }
    if (sbp != null) {
      var bpAlt = [];
      if (hasArt && hasCuff) {
        bpAlt.push({ label: 'カフの値', value: v.sbp + '/' + v.dbp, unit: 'mmHg', method: '動脈ラインを優先した。差は収縮期 ' + fx(v.sbp - v.artSbp, 0) + '、拡張期 ' + fx(v.dbp - v.artDbp, 0) + ' mmHg', sources: ['nibp2026'] });
        if (Math.abs(v.sbp - v.artSbp) > 20 || Math.abs(v.dbp - v.artDbp) > 15) warn('注意', 'カフと動脈ラインの血圧が大きく違います（収縮期 ' + v.sbp + ' 対 ' + v.artSbp + '）。動脈ラインを優先しました。ゼロ点・トランスデューサーの高さ・波形のなまりを確かめてください。');
      }
      add({ key: 'bp', label: '血圧（収縮期／拡張期）', value: sbp + '/' + dbp, unit: 'mmHg',
        method: bpFrom === '侵襲' ? '動脈ラインの値をそのまま使いました。合わせ込みの目標は、収縮期と拡張期の値そのものです。' : 'カフの値をそのまま使いました。合わせ込みの目標は、収縮期と拡張期の値そのものです。',
        formula: '入力の値（換算なし）',
        inputsUsed: bpFrom === '侵襲' ? [used('artSbp', v.artSbp), used('artDbp', v.artDbp)] : [used('sbp', v.sbp), used('dbp', v.dbp)],
        assumptions: ['モデルの「血圧」は体動脈の 1 つの部屋の圧で、中心と末梢の違い（脈圧の増幅）を表さない。'],
        reliability: bpRel,
        reliabilityWhy: bpFrom === '侵襲' ? '直接の測定。ただし人工心肺の後などで、橈骨動脈と中心の圧に差が出ることがある。' : 'カフは動脈ラインに比べ収縮期を平均 3.5 mmHg 低く、拡張期を 2.3 mmHg 高く示し、収縮期の個人内のばらつき（標準偏差）は 12.3 mmHg（全身麻酔中の 90 人）。',
        sources: ['nibp2026'], alternatives: bpAlt, from: bpFrom });
    }
    val.sbp = sbp; val.dbp = dbp; val.bpFrom = bpFrom; val.bpRel = bpRel;

    // 平均動脈圧
    var map = null, mapMeas = null;
    if (isNum(v.artMap)) {
      mapMeas = v.artMap; map = v.artMap;
      var mapAlt = [];
      if (sbp != null) mapAlt.push({ label: '拡張期 ＋ 脈圧 ÷ 3', value: r1(dbp + (sbp - dbp) / 3), unit: 'mmHg', method: '動脈ラインの平均は波形の積分なので、式より優先した', sources: ['grillo2020'] });
      add({ key: 'map', label: '平均動脈圧（mean arterial pressure：MAP）', value: map, unit: 'mmHg',
        method: '動脈ラインのモニターが示す平均（圧波形の平均）をそのまま使い、合わせ込みの目標にしました。',
        formula: '入力の値（圧波形の時間平均）', inputsUsed: [used('artMap', v.artMap)],
        reliability: '高', reliabilityWhy: '直接の測定（圧波形の積分）。', sources: ['grillo2020'], alternatives: mapAlt, from: '侵襲' });
      if (sbp != null && (map > sbp || map < dbp)) warn('警告', '平均血圧（' + map + '）が収縮期と拡張期の間にありません。入力を確かめてください。平均血圧を優先して合わせます。');
    } else if (sbp != null) {
      map = dbp + (sbp - dbp) / 3;
      var mAlt = [];
      if (isNum(v.hr)) mAlt.push({ label: '心拍数で補正した式（Razminia 2004）', value: r1(dbp + (0.33 + 0.0012 * v.hr) * (sbp - dbp)), unit: 'mmHg', method: '拡張期 ＋ (0.33 ＋ 0.0012 × 心拍数) × 脈圧。12 人での検証', sources: ['razminia2004'] });
      add({ key: 'map', label: '平均動脈圧（mean arterial pressure：MAP）の推定', value: r1(map), unit: 'mmHg',
        method: '収縮期と拡張期から平均を推定しました。この値は体血管抵抗の初期値にだけ使い、合わせ込みの目標にはしません（目標は収縮期と拡張期そのもの）。',
        formula: '平均動脈圧 ＝ 拡張期 ＋ (収縮期 − 拡張期) ÷ 3',
        inputsUsed: [{ label: '収縮期血圧', value: sbp, unit: 'mmHg' }, { label: '拡張期血圧', value: dbp, unit: 'mmHg' }],
        assumptions: ['脈圧のうち平均に足す割合を 1/3 と固定する。実測では 23〜58% と個人差が大きい。'],
        reliability: '中', reliabilityWhy: '上腕の圧波形の積分と比べて −5.0 ± 6.7 mmHg（平均 ± 1.96 SD、1526 人）。',
        sources: ['grillo2020', 'razminia2004'], alternatives: mAlt, from: '推定' });
    }
    val.map = map; val.mapMeas = mapMeas;

    // 収縮末期圧
    var esp = null;
    if (sbp != null) {
      esp = 0.9 * sbp;
      add({ key: 'esp', label: '左室の収縮末期圧の推定', value: r1(esp), unit: 'mmHg',
        method: '収縮期血圧の 9 割を、左室が駆出を終えるときの圧とみなしました。実効動脈エラスタンスと収縮末期エラスタンスの計算に使います。',
        formula: '収縮末期圧 ≒ 0.9 × 収縮期血圧',
        inputsUsed: [{ label: '収縮期血圧（' + (bpFrom === '侵襲' ? '動脈ライン' : 'カフ') + '）', value: sbp, unit: 'mmHg' }],
        assumptions: ['橈骨動脈の収縮期圧は、中心（大動脈）より高めに出ることがある（脈圧の増幅）。動脈ラインでも同じ式を使う。'],
        reliability: '中', reliabilityWhy: 'Kelly 1992 の近似として広く引かれるが、原著本文は未確認（検証は 10 人）。実測ではなく、シミュレーションで作った成人の値での検証（Long 2026）では、上腕の血圧だけの式と収縮末期圧の相関 r ＝ 0.91、誤差の二乗平均 5.39 mmHg、平均のずれ −4.01 mmHg、一致限界 −11.1〜3.06 mmHg（ずれの向きは年齢で変わる）。',
        sources: ['kelly1992', 'long2026'], from: '推定' });
    }
    val.esp = esp;

    // ---------------- 心拍数・調律
    if (isNum(v.hr)) {
      add({ key: 'hr', label: '心拍数', value: v.hr, unit: '/分', method: 'モニターの値をそのままモデルの心拍数にしました。' + (af ? '心房細動では、拍の間隔を平均の ±35% の範囲でばらつかせ、心房の収縮を止めます（モデルの仮定）。' : ''),
        formula: '入力の値', inputsUsed: [used('hr', v.hr)], reliability: '高', reliabilityWhy: '直接の測定。', from: '非侵襲' });
    }
    val.hr = isNum(v.hr) ? v.hr : null;
    val.rhythm = v.rhythm || null;

    // ---------------- 左室の容量
    var edv = isNum(v.lvedv) ? v.lvedv : null, esv = isNum(v.lvesv) ? v.lvesv : null, ef = isNum(v.ef) ? v.ef / 100 : null;
    var volNote = '';
    if (edv != null && esv != null && esv >= edv) {
      warn('警告', '左室の収縮末期容量（' + esv + '）が拡張末期容量（' + edv + '）以上です。容量は使いませんでした。');
      edv = null; esv = null;
    }
    if (edv != null && esv != null && ef != null) {
      var efc = (edv - esv) / edv;
      if (Math.abs(efc - ef) > 0.1) warn('注意', '容量から計算した駆出率（' + fx(efc * 100, 0) + '%）と入力の駆出率（' + v.ef + '%）が 10 ポイント以上違います。容量を優先しました。');
      ef = null;
    } else if (edv != null && esv == null && ef != null) { esv = edv * (1 - ef); volNote = '収縮末期容量は 拡張末期容量 ×（1 − 駆出率）で求めた。'; ef = null; }
    else if (esv != null && edv == null && ef != null && ef < 0.95) { edv = esv / (1 - ef); volNote = '拡張末期容量は 収縮末期容量 ÷（1 − 駆出率）で求めた。'; ef = null; }
    var volRel = '低';
    var volWhy = '二次元心エコーは心臓 MRI（磁気共鳴画像）より拡張末期容量を平均 48 mL、収縮末期容量を 28 mL 小さく示し、駆出率の一致限界は ±14%（メタ解析）。容量の絶対値は 2〜3 割小さく出ることがある。';
    if (edv != null || esv != null) {
      add({ key: 'lvVol', label: '左室の容量（拡張末期／収縮末期）', value: (edv != null ? r0(edv) : '—') + '/' + (esv != null ? r0(esv) : '—'), unit: 'mL',
        method: '心エコーの値を合わせ込みの目標にしました。' + volNote + (v.echoRoute === 'tee' ? '経食道心エコーの値として扱いました（断面の取り方で長軸が短く出ることがある）。' : ''),
        formula: edv != null && esv != null ? '駆出率 ＝ (拡張末期容量 − 収縮末期容量) ÷ 拡張末期容量 ＝ ' + fx((edv - esv) / edv * 100, 0) + '%' : '入力の値',
        inputsUsed: [isNum(v.lvedv) ? used('lvedv', v.lvedv) : null, isNum(v.lvesv) ? used('lvesv', v.lvesv) : null, isNum(v.ef) ? used('ef', v.ef) : null].filter(Boolean),
        assumptions: ['モデルの左室容量は心エコーの容量と同じものとみなす（心エコーの過小評価は補正しない）。'],
        reliability: volRel, reliabilityWhy: volWhy, sources: ['dorosz2012'], from: '非侵襲' });
    } else if (ef != null) {
      add({ key: 'ef', label: '駆出率（ejection fraction：EF）', value: v.ef, unit: '%', method: '容量が無いので、駆出率だけを合わせ込みの目標にしました。',
        formula: '入力の値', inputsUsed: [used('ef', v.ef)], reliability: '低', reliabilityWhy: volWhy, sources: ['dorosz2012'], from: '非侵襲' });
    }
    val.edv = edv; val.esv = esv; val.ef = ef;

    // ---------------- 1 回拍出量・心拍出量
    var hr = val.hr;
    var cands = [];          // 候補（優先順）
    var mrIn = (isNum(v.mrRvol) && v.mrRvol > 0) || (!!v.mrGrade && v.mrGrade !== 'none');
    var arIn = (isNum(v.arRvol) && v.arRvol > 0) || (!!v.arGrade && v.arGrade !== 'none');
    var regInput = mrIn || arIn;
    if (isNum(v.tdCo)) cands.push({ id: 'td', co: v.tdCo, sv: hr ? v.tdCo * 1000 / hr : null, label: '熱希釈法', from: '侵襲',
      rel: (v.trGrade === 'moderate' || v.trGrade === 'severe') ? '中' : '高',
      why: '熱希釈法は肺動脈カテーテルでの標準的な測定。三尖弁逆流があると低く出ることがある（逆流のある 17 人で 4.22 対 4.99 L/分）が、研究で結果が分かれる。',
      formula: '1 回拍出量 ＝ 心拍出量 × 1000 ÷ 心拍数', src: ['cigarroa1989'], used: [used('tdCo', v.tdCo)] });
    var svL = null;
    if (isNum(v.lvotD) && isNum(v.lvotVti)) {
      svL = 0.785 * v.lvotD * v.lvotD * v.lvotVti;
      // 大動脈弁逆流があると、流出路を収縮期に通る量は逆流して戻る分を含む全体（Zoghbi 2017：逆流量 ＝ 流出路 − 僧帽弁輪）
      cands.push({ id: 'lvot', sv: svL, co: hr ? svL * hr / 1000 : null, label: '左室流出路の断面積 × 速度時間積分', from: '非侵襲', rel: '中', gross: arIn,
        why: '流出路の径の測定のばらつきは 5〜8% で、2 乗で効くため 1 回拍出量では 10〜16% になる。流出路が楕円だと過小評価になる。',
        formula: '1 回拍出量 ＝ 流出路の断面積（π × 径² ÷ 4）× 速度時間積分 ＝ 0.785 × ' + v.lvotD + '² × ' + v.lvotVti, src: ['zoghbi2017', 'baumgartner2017'],
        used: [used('lvotD', v.lvotD), used('lvotVti', v.lvotVti)] });
      if (arIn && isNum(v.arRvol)) cands.push({ id: 'lvotNet', sv: svL - v.arRvol, co: hr ? (svL - v.arRvol) * hr / 1000 : null, label: '左室流出路の 1 回拍出量 − 大動脈弁逆流の逆流量', from: '非侵襲', rel: '低', display: true,
        why: '流出路の 1 回拍出量と逆流量の両方の誤差が差に入る。',
        formula: '前に出る 1 回拍出量 ＝ 流出路の 1 回拍出量（逆流分を含む全体）− 大動脈弁逆流の逆流量 ＝ ' + r0(svL) + ' − ' + v.arRvol, src: ['zoghbi2017'],
        used: [used('lvotD', v.lvotD), used('lvotVti', v.lvotVti), used('arRvol', v.arRvol)] });
    }
    var svVol = (edv != null && esv != null) ? edv - esv : null;
    if (svVol != null) cands.push({ id: 'vol', sv: svVol, co: hr ? svVol * hr / 1000 : null, label: '左室容量の差', from: '非侵襲', rel: '低',
      why: '容量の測定誤差が差に重なる（' + volWhy + '）。弁逆流があると、前に出る量より大きくなる。',
      formula: '1 回拍出量 ＝ 拡張末期容量 − 収縮末期容量', src: ['dorosz2012', 'zoghbi2017'], used: [{ label: '左室容量の差', value: r0(svVol), unit: 'mL' }], total: true });
    if (isNum(v.nicoCo)) cands.push({ id: 'nico', co: v.nicoCo, sv: hr ? v.nicoCo * 1000 / hr : null, label: '非侵襲の心拍出量計', from: '非侵襲', rel: '低',
      why: '完全非侵襲の心拍出量計は、熱希釈法に対する誤差率が 47%（37 研究のメタ解析）で、許容の目安 30% を超える。',
      formula: '1 回拍出量 ＝ 心拍出量 × 1000 ÷ 心拍数', src: ['joosten2017'], used: [used('nicoCo', v.nicoCo)] });
    // 前に出る量の候補：弁逆流があるときの容量差と、大動脈弁逆流があるときの流出路は「全体」なので除く
    var fwd = cands.filter(function (c) { return !(c.total && regInput) && !c.gross; });
    var best = fwd.length ? fwd[0] : null;
    var lvot = cands.filter(function (c) { return c.id === 'lvot'; })[0];
    var tdc = cands.filter(function (c) { return c.id === 'td'; })[0];
    if (svVol != null && regInput) {
      // 逆流量の目安 ＝ 全体（容量差）− 前に出る量の実測。前に出る量は、熱希釈法か、大動脈弁逆流が無いときの流出路
      var ref = tdc || (!arIn ? lvot : null);
      if (ref && ref.sv != null) {
        val.rvolFromVol = svVol - ref.sv;
        add({ key: 'rvolEst', label: '容量差とドプラの差から見た逆流量', value: r0(svVol - ref.sv), unit: 'mL',
          method: '左室容量の差（全部の拍出量）から、' + ref.label + 'の 1 回拍出量（前に出る量）を引くと、逆流量の目安になります。比較の表示だけです。',
          formula: '逆流量 ＝ 左室容量の差 − 前に出る 1 回拍出量 ＝ ' + r0(svVol) + ' − ' + r0(ref.sv),
          inputsUsed: [{ label: '左室容量の差', value: r0(svVol), unit: 'mL' }, { label: ref.label + 'の 1 回拍出量', value: r0(ref.sv), unit: 'mL' }],
          assumptions: ['シャントが無い。', mrIn && arIn ? '僧帽弁逆流と大動脈弁逆流の両方があるので、2 つの弁の逆流量の合計にあたる。' : '逆流は 1 つの弁だけ。'],
          reliability: '低', reliabilityWhy: '指針の容量法と同じ考え方だが、各測定の小さな誤差が差で拡大する。' + volWhy, sources: ['zoghbi2017', 'dorosz2012'], from: '推定' });
        if (svVol - ref.sv < -10) warn('注意', '弁逆流の入力があるのに、左室容量の差（' + r0(svVol) + ' mL）が' + ref.label + 'の 1 回拍出量（' + r0(ref.sv) + ' mL）より小さく、逆流で説明できません。' + ref.label + 'の値を優先しました。');
      }
    } else if (svVol != null && best && best.id !== 'vol' && best.sv != null) {
      var diff = (svVol - best.sv) / best.sv;
      if (Math.abs(diff) > 0.2) {
        warn('警告', '左室容量の差（' + r0(svVol) + ' mL）と' + best.label + 'の 1 回拍出量（' + r0(best.sv) + ' mL）が ' + fx(Math.abs(diff) * 100, 0) + '% 違い、弁逆流の入力がありません。1 回拍出量は' + best.label + 'の値を優先して目標にし、収縮末期容量は比較の表示だけにしました（拡張末期容量は目標のままです。両方は同時には合いません）。弁逆流があれば、その入力を足してください。');
        val.volConflict = true;
      }
    }
    if (tdc && lvot && !arIn && tdc.sv != null && lvot.sv != null && Math.abs(tdc.sv - lvot.sv) / tdc.sv > 0.3)
      warn('注意', '熱希釈法と左室流出路の 1 回拍出量が 30% 以上違います（' + r0(tdc.sv) + ' 対 ' + r0(lvot.sv) + ' mL）。熱希釈法を優先しました。');
    if (tdc && (v.trGrade === 'moderate' || v.trGrade === 'severe'))
      warn('注意', '三尖弁逆流が' + GRADE_LAB[v.trGrade] + 'のため、熱希釈法の心拍出量は低く出ている可能性があります（研究で結果が分かれます）。');
    if (arIn && lvot) {
      val.svLvot = svL;
      add({ key: 'svLvot', label: '左室流出路を通る 1 回拍出量（大動脈弁逆流の分を含む全体）', value: r1(svL), unit: 'mL',
        method: '大動脈弁逆流があるので、流出路を収縮期に通る量は、拡張期に逆流して戻る分を含む「全体」の拍出量です。前に出る量としては使わず、モデルの「大動脈弁を収縮期に通る量」の目標にしました。',
        formula: lvot.formula, inputsUsed: lvot.used,
        assumptions: ['僧帽弁逆流が無ければ、左室容量の差と同じ量を表す。'],
        reliability: '中', reliabilityWhy: lvot.why, sources: ['zoghbi2017', 'baumgartner2017'], from: '非侵襲' });
    }
    if (best) {
      var coBest = best.co, svBest = best.sv;
      var alts = cands.filter(function (c) { return c !== best; }).map(function (c) {
        return { label: c.label + (c.gross || (c.total && regInput) ? '（逆流分を含む全体）' : ''), value: c.sv != null ? r0(c.sv) : r1(c.co), unit: c.sv != null ? 'mL' : 'L/分', method: c.formula, sources: c.src };
      });
      add({ key: 'sv', label: '1 回拍出量（stroke volume：SV）・心拍出量（cardiac output：CO）', value: svBest != null ? r1(svBest) : null, unit: 'mL',
        method: best.label + 'の値を、心臓から前に出る量' + (best.display ? 'として表示しました（流出路の値と逆流量はそれぞれ別に目標にしているので、この差は二重に数えないよう目標にはしません）' : 'の目標にしました') + '。優先順は 熱希釈法 ＞ 左室流出路のドプラ ＞ 左室容量の差 ＞ 非侵襲の心拍出量計 です（弁逆流があると、容量差は全体の拍出量。大動脈弁逆流があると、流出路も全体の拍出量）。' + (coBest != null ? '心拍出量は ' + fx(coBest, 2) + ' L/分。' : '') + (svBest == null ? '心拍数が無いので 1 回拍出量は出せません。' : ''),
        formula: best.formula, inputsUsed: best.used.concat(hr ? [used('hr', hr)] : []),
        assumptions: best.id === 'vol' ? ['弁逆流が無いので、容量差を前に出る量とみなす。'] : [],
        reliability: best.rel, reliabilityWhy: best.why, sources: best.src, alternatives: alts, from: best.from });
      val.sv = svBest; val.co = coBest; val.svFrom = best.id; val.svSrc = best.from; val.svRel = best.rel; val.svDisplayOnly = !!best.display;
      if (svBest != null && edv != null && svBest > edv) warn('警告', '前に出る 1 回拍出量（' + r0(svBest) + ' mL）が左室拡張末期容量（' + r0(edv) + ' mL）より大きく、ありえない組み合わせです。心拍出量・心拍数・容量の入力を確かめてください。');
      else if (svBest != null && svBest > FIELD_BY_KEY.lvedv.max) warn('警告', '前に出る 1 回拍出量（' + r0(svBest) + ' mL ＝ ' + best.label + 'から）が、左室拡張末期容量として入力できる上限（' + FIELD_BY_KEY.lvedv.max + ' mL）より大きく、ありえない値です。心拍出量と心拍数の入力（単位、取り違え）を確かめてください。');
    }
    // ---------------- 右房圧
    var rap = null, rapRel = null, rapFrom = null;
    var ivc = rapFromIvc(isNum(v.ivcD) ? v.ivcD : null, isNum(v.ivcCollapse) ? v.ivcCollapse : null);
    if (isNum(v.cvp)) {
      rap = v.cvp; rapRel = '高'; rapFrom = '侵襲';
      add({ key: 'rap', label: '右房圧（right atrial pressure：RAP）', value: rap, unit: 'mmHg',
        method: '中心静脈圧（central venous pressure：CVP）を右房圧とみなして目標にしました。' + (ppv ? '陽圧換気中の値は胸腔内圧の上昇を含みます。モデルも同じ換気の設定で比べます。' : ''),
        formula: '右房圧 ≒ 中心静脈圧（平均）', inputsUsed: [used('cvp', v.cvp)],
        assumptions: ['カテーテルの先端が上大静脈か右房にあり、ゼロ点が右房の高さ。'],
        reliability: '高', reliabilityWhy: '直接の測定。',
        alternatives: ivc ? [{ label: '下大静脈からの推定（3・8・15 mmHg のどれか）', value: ivc.value, unit: 'mmHg', method: ivc.text, sources: ['mukherjee2025'] }] : [], from: '侵襲' });
    } else if (ivc) {
      rap = ivc.value; rapRel = '低'; rapFrom = '非侵襲';
      var iw = null;
      if (ppv) {
        iw = '陽圧換気中は、下大静脈の虚脱率で右房圧を確実には推定できないと指針が明記しています（必要なら侵襲的に測る）。確かさを下げ、合わせ込みの目標にはせず比較の表示だけにしました。' + (isNum(v.ivcD) && v.ivcD <= 21 ? '径が 21 mm 以下なので、「10 mmHg 未満」の判別には使えるとされます。' : '');
        warn('警告', '陽圧換気中の下大静脈による右房圧の推定は当てにならないとされています（米国心エコー図学会の 2025 年の指針）。中心静脈圧があれば入力してください。');
      }
      add({ key: 'rap', label: '右房圧（right atrial pressure：RAP）の推定', value: rap, unit: 'mmHg',
        method: '下大静脈（inferior vena cava：IVC）の径と呼吸性の虚脱から、指針の代表的な 3 つの値（3・8・15 mmHg）のどれかに右房圧を当てはめました（' + ivc.text + '）。値はとびとびで、範囲は ' + ivc.range[0] + '〜' + ivc.range[1] + ' mmHg。',
        formula: '径 21 mm 以下かつ虚脱 50% 以上 → 3、どちらか一方 → 8、径 21 mm 超かつ虚脱 50% 未満 → 15 mmHg',
        inputsUsed: [isNum(v.ivcD) ? used('ivcD', v.ivcD) : null, isNum(v.ivcCollapse) ? used('ivcCollapse', v.ivcCollapse) : null].filter(Boolean),
        assumptions: ['鼻すすり（sniff）での虚脱率。若い健康な人や運動選手では、正常でも径が太いことがある。', '合わせ込みでは、モデルの右房圧が段階の範囲の中にあれば合っているとみなす（値がとびとびのため）。'],
        reliability: '低', reliabilityWhy: '右心カテーテルとの一致率は平均 34%（200 人、6 通りの方式のどれも精度が低い）。' + (ppv ? '陽圧換気中は指針が使わないよう求めている。' : ''),
        sources: ['mukherjee2025', 'magnino2017'], range: ivc.range, from: '非侵襲', warn: iw });
    }
    val.rap = rap; val.rapRel = rapRel; val.rapFrom = rapFrom; val.rapRange = ivc && rapFrom === '非侵襲' ? ivc.range : null;
    val.rapPpvWarn = ppv && rapFrom === '非侵襲';

    // ---------------- 肺動脈圧
    var paSys = null, paSysFrom = null, paSysRel = null;
    if (isNum(v.paSys)) { paSys = v.paSys; paSysFrom = '侵襲'; paSysRel = '高'; }
    var paEcho = (isNum(v.trV) && rap != null) ? 4 * v.trV * v.trV + rap : null;
    var rapPpvIvc = ppv && rapFrom === '非侵襲';     // 陽圧換気中の下大静脈からの右房圧（当てにならない）
    if (paSys == null && paEcho != null) { paSys = paEcho; paSysFrom = '非侵襲'; paSysRel = rapPpvIvc ? '低' : '中'; }
    if (paSys != null) {
      add({ key: 'paSys', label: '肺動脈収縮期圧（pulmonary artery systolic pressure：PASP）', value: r1(paSys), unit: 'mmHg',
        method: paSysFrom === '侵襲' ? '肺動脈カテーテルの値を目標にしました。' : '三尖弁逆流（tricuspid regurgitation：TR）の最高流速から右室と右房の圧の差を求め、右房圧を足しました（右室流出路や肺動脈弁の狭窄が無ければ、右室収縮期圧 ＝ 肺動脈収縮期圧）。',
        formula: paSysFrom === '侵襲' ? '入力の値' : '肺動脈収縮期圧 ＝ 4 × 三尖弁逆流の最高流速² ＋ 右房圧 ＝ 4 × ' + v.trV + '² ＋ ' + rap,
        inputsUsed: paSysFrom === '侵襲' ? [used('paSys', v.paSys)] : [used('trV', v.trV), { label: '右房圧（上で選んだ値）', value: rap, unit: 'mmHg' }],
        assumptions: paSysFrom === '侵襲' ? [] : ['右室流出路・肺動脈弁・肺動脈の近位に狭窄が無い。', '右房圧の推定の誤差がそのまま加わる。'].concat(rapPpvIvc ? ['右房圧は陽圧換気中の下大静脈からの推定で、当てにならない（指針は陽圧換気中には使わないよう求めている）。'] : []),
        reliability: paSysRel, reliabilityWhy: paSysFrom === '侵襲' ? '直接の測定。' : '右心カテーテルとの差が ±10 mmHg を超える例が 48%（肺高血圧の 65 人）。過小評価は右室不全や逆流の信号が弱いときに起きやすい。' + (rapPpvIvc ? '足した右房圧が陽圧換気中の下大静脈からの推定なので、確かさを「低」に下げた（合わせ込みの目標は右房圧を足す前の圧較差なので、結果には影響しない）。' : ''),
        sources: paSysFrom === '侵襲' ? [] : ['mukherjee2025', 'fisher2009'],
        alternatives: (paSysFrom === '侵襲' && paEcho != null) ? [{ label: '三尖弁逆流からの推定', value: r1(paEcho), unit: 'mmHg', method: '4 × 流速² ＋ 右房圧', sources: ['mukherjee2025'] }] : [], from: paSysFrom });
    }
    val.paSys = paSys; val.paSysFrom = paSysFrom; val.paSysRel = paSysRel;
    val.trGrad = paSysFrom === '非侵襲' ? 4 * v.trV * v.trV : null;   // 合わせ込みの目標は右房圧を足す前の圧較差そのもの
    val.paDia = isNum(v.paDia) ? v.paDia : null;
    if (val.paDia != null && paSys != null && paSysFrom === '侵襲' && val.paDia >= paSys) { warn('警告', '肺動脈の拡張期圧が収縮期圧以上です。拡張期圧は使いませんでした。'); val.paDia = null; }
    // 平均肺動脈圧
    var pam = null, pamFrom = null, pamAlt = [], pamCalc = null;
    if (paSys != null) pamAlt.push({ label: '収縮期からの式（Chemla 2004）', value: r1(0.61 * paSys + 2), unit: 'mmHg', method: '0.61 × 肺動脈収縮期圧 ＋ 2', sources: ['chemla2004'] });
    if (isNum(v.rvotAt) && v.rvotAt <= 120) pamAlt.push({ label: '右室流出路の加速時間から（Dabestani 1987）', value: r1(90 - 0.62 * v.rvotAt), unit: 'mmHg', method: '90 − 0.62 × 加速時間。推定の標準誤差 8.3 mmHg。心拍数が 60 未満や 100 超では当てにしにくい', sources: ['dabestani1987', 'mukherjee2025'] });
    if (isNum(v.paMean)) {
      pam = v.paMean; pamFrom = '侵襲';
      if (paSys != null && val.paDia != null && paSysFrom === '侵襲' && (pam > paSys || pam < val.paDia)) warn('警告', '平均肺動脈圧（' + pam + '）が収縮期と拡張期の間にありません。入力を確かめてください。');
      add({ key: 'paMean', label: '平均肺動脈圧（mean pulmonary artery pressure：mPAP）', value: pam, unit: 'mmHg', method: '肺動脈カテーテルの値を目標にしました。',
        formula: '入力の値', inputsUsed: [used('paMean', v.paMean)], reliability: '高', reliabilityWhy: '直接の測定。', alternatives: pamAlt, from: '侵襲' });
    } else if (paSys != null && paSysFrom === '侵襲' && val.paDia != null) {
      pam = paSys / 3 + 2 * val.paDia / 3; pamFrom = '侵襲';
      add({ key: 'paMean', label: '平均肺動脈圧（mean pulmonary artery pressure：mPAP）', value: r1(pam), unit: 'mmHg', method: '肺動脈の収縮期と拡張期の圧から平均を求めました。目標は収縮期と拡張期そのものにします。',
        formula: '平均肺動脈圧 ＝ 1/3 × 収縮期 ＋ 2/3 × 拡張期', inputsUsed: [used('paSys', paSys), used('paDia', val.paDia)],
        reliability: '中', reliabilityWhy: '指針の式（心エコーの拡張末期圧で使うもの）を当てはめた。精度の数値は指針に無い。', sources: ['mukherjee2025'], alternatives: pamAlt, from: '推定' });
      pamCalc = pam; pam = null;      // 目標にはしない（肺血管抵抗の計算と矛盾の確認には使う）
    } else if (paSys != null) {
      add({ key: 'paMeanEst', label: '平均肺動脈圧（mean pulmonary artery pressure：mPAP）の推定', value: r1(0.61 * paSys + 2), unit: 'mmHg',
        method: '収縮期圧からの式で平均を推定しました。参考の表示だけで、合わせ込みの目標は収縮期圧にします（同じ情報を二重に数えないため）。',
        formula: '平均肺動脈圧 ＝ 0.61 × 肺動脈収縮期圧 ＋ 2', inputsUsed: [{ label: '肺動脈収縮期圧', value: r1(paSys), unit: 'mmHg' }],
        assumptions: ['式は高精度の圧で作られた。ドプラの推定値を入れると、その誤差を引き継ぐ。'],
        reliability: paSysFrom === '侵襲' ? '中' : '低', reliabilityWhy: '検証 15 人で 0 ± 2 mmHg（高精度の圧）。ドプラの収縮期圧は ±10 mmHg を超える誤差が 48%。',
        sources: ['chemla2004', 'fisher2009'], alternatives: pamAlt.slice(1), from: '推定' });
    }
    val.paMean = pam;

    // ---------------- 左房圧
    var lap = null, lapRel = null, lapFrom = null, lapWeightCut = false, mrEfNote = null;
    var eRatio = null, eUsed = null;
    if (isNum(v.mitralE)) {
      if (isNum(v.ePrimeLat)) { eRatio = v.mitralE / v.ePrimeLat; eUsed = '側壁'; }
      else if (isNum(v.ePrimeSep)) { eRatio = v.mitralE / v.ePrimeSep; eUsed = '中隔'; }
    }
    var eAvg = (isNum(v.mitralE) && isNum(v.ePrimeLat) && isNum(v.ePrimeSep)) ? v.mitralE / ((v.ePrimeLat + v.ePrimeSep) / 2) : null;
    if (isNum(v.pcwp)) {
      lap = v.pcwp; lapRel = '高'; lapFrom = '侵襲';
      var la = [];
      if (eRatio != null) la.push({ label: 'E/e′ からの式（Nagueh 1997）', value: r1(1.24 * eRatio + 1.9), unit: 'mmHg', method: '1.24 × E/e′ ＋ 1.9', sources: ['nagueh1997'] });
      add({ key: 'lap', label: '左房圧（肺動脈楔入圧（pulmonary capillary wedge pressure：PCWP））', value: lap, unit: 'mmHg',
        method: '肺動脈楔入圧を平均左房圧とみなして目標にしました。',
        formula: '左房圧 ≒ 肺動脈楔入圧', inputsUsed: [used('pcwp', v.pcwp)],
        assumptions: ['呼気終末で読んだ値。肺静脈の閉塞や重い僧帽弁逆流の大きな v 波があると、平均左房圧とずれる。'],
        reliability: '高', reliabilityWhy: '直接の測定。ただし読み方（呼気終末か呼吸周期の平均か）で数 mmHg 変わる。', alternatives: la, from: '侵襲' });
    } else if (eRatio != null) {
      lap = 1.24 * eRatio + 1.9; lapRel = '低'; lapFrom = '非侵襲';
      var lw = [];
      if (ppv || ga) { lw.push('麻酔・陽圧換気中は E/e′ による楔入圧の推定が臨床的に役立たないと報告されています（Haji 2014、27 人）。'); lapWeightCut = true; }
      if (af) { lw.push('心房細動では、指針の判定の流れは適用外です。'); lapWeightCut = true; }
      if (v.mrGrade === 'severe' || (isNum(v.mrRvol) && v.mrRvol >= 60)) { lw.push('重い僧帽弁逆流（逆流量 60 mL 以上、または程度が高度）では、指針の判定の流れは適用外です。'); lapWeightCut = true; }
      else if (v.mrGrade === 'moderate' || (isNum(v.mrRvol) && v.mrRvol >= 30)) {
        // 中等度以上の僧帽弁逆流：指針は、駆出率が保たれた原発性の僧帽弁逆流では E/e′ は有用でないようだとし、
        // E/e′ は駆出率が低下した患者に限って考慮してよいとしている（nagueh2025）
        var efMr = (edv != null && esv != null) ? (edv - esv) / edv : (isNum(v.ef) ? v.ef / 100 : null);
        if (efMr != null && efMr >= 0.5) { lw.push('中等度以上の僧帽弁逆流（' + (isNum(v.mrRvol) ? '逆流量 ' + v.mrRvol + ' mL' : '程度が' + GRADE_LAB[v.mrGrade]) + '）があり、駆出率が保たれています（' + fx(efMr * 100, 0) + '%）。指針は、駆出率が保たれた原発性の僧帽弁逆流では E/e′ は有用でないようだとし、E/e′ は駆出率が低下した患者に限って考慮してよいとしています。'); lapWeightCut = true; }
        else if (efMr == null) mrEfNote = '中等度以上の僧帽弁逆流があり、駆出率が分からないので、E/e′ が当てになるかを判断できません（指針は、駆出率が保たれた原発性の僧帽弁逆流では有用でないようだとしています）。目標には使いますが、確かさは低いままです。';
        else mrEfNote = '中等度以上の僧帽弁逆流がありますが、駆出率が低下している（' + fx(efMr * 100, 0) + '%）ので、指針に従い E/e′ を目標に使いました（駆出率が低下した患者では E/e′ の上昇が左房圧と関係する）。';
      }
      if ((isNum(v.mvMeanGrad) && v.mvMeanGrad > 0) || isNum(v.mva)) { lw.push('僧帽弁狭窄の入力（平均圧較差・弁口面積）があります。指針は程度を問わず僧帽弁狭窄を適用外としています。'); lapWeightCut = true; }
      if (lw.length) warn('警告', 'E/e′ による左房圧の推定は、この条件では当てになりません。' + lw.join('') + '確かさを下げ、合わせ込みの目標にはせず比較の表示だけにしました。');
      // 2025 年の指針の区分：使った側ごとの閾値（側壁 ≥13、中隔 ≥15、平均 ≥14）で「上昇」。
      // 灰色の領域（判定できない）は平均 E/e′ の 8〜14（指針の表）。8 未満が通常は正常というのも平均 E/e′ についての記述
      var ee = eeClass(v);
      var cls = ee.text;
      var asePts = [], ePrAvg = (isNum(v.ePrimeSep) && isNum(v.ePrimeLat)) ? (v.ePrimeSep + v.ePrimeLat) / 2 : null;
      if (isNum(v.ePrimeSep)) asePts.push('中隔 e′ ' + v.ePrimeSep + ' cm/秒' + (v.ePrimeSep <= 6 ? '（低下：≤6）' : ''));
      if (isNum(v.ePrimeLat)) asePts.push('側壁 e′ ' + v.ePrimeLat + ' cm/秒' + (v.ePrimeLat <= 7 ? '（低下：≤7）' : ''));
      if (ePrAvg != null) asePts.push('平均 e′ ' + fx(ePrAvg, 1) + ' cm/秒' + (ePrAvg <= 6.5 ? '（低下：≤6.5）' : ''));
      asePts.push(ee.side + 'の E/e′ ' + fx(ee.value, 1) + (ee.value >= ee.hi ? '（上昇：≥' + ee.hi + '）' : '（上昇の閾値 ' + ee.hi + ' 未満）'));
      if (isNum(v.trV)) asePts.push('三尖弁逆流 ' + v.trV + ' m/秒' + (v.trV >= 2.8 ? '（上昇：≥2.8）' : ''));
      add({ key: 'lap', label: '左房圧（left atrial pressure：LAP）の推定', value: r1(lap), unit: 'mmHg',
        method: '僧帽弁流入の E 波と僧帽弁輪の e′（' + eUsed + '）の比（E/e′ ＝ ' + fx(eRatio, 1) + '）から、肺動脈楔入圧を推定しました。' +
          (ee.side !== eUsed ? '推定の式には' + eUsed + 'の E/e′（' + fx(eRatio, 1) + '）を、区分の判定には指針に従い' + ee.side + 'の E/e′（' + fx(ee.value, 1) + '）を使いました（式は' + eUsed + 'の e′ で作られた式のため）。' : '') + cls + (eUsed === '中隔' ? '原法は側壁の e′ で作られた式なので、中隔の e′ ではさらに不確かです。' : '') +
          '米国心エコー図学会（American Society of Echocardiography：ASE）の 2025 年の指針の左房圧の判定の 3 項目：' + asePts.join('、') + '。' +
          '（2000 年の報告（Ommen ら）での目安は、8 未満が正常、15 超が上昇、その間は個人差が大きい。いまは上の 2025 年の指針の区分を使っています。）' + (mrEfNote || ''),
        formula: '肺動脈楔入圧 ＝ 1.24 × (E ÷ e′) ＋ 1.9 ＝ 1.24 × ' + fx(eRatio, 1) + ' ＋ 1.9',
        inputsUsed: [used('mitralE', v.mitralE), eUsed === '側壁' ? used('ePrimeLat', v.ePrimeLat) : used('ePrimeSep', v.ePrimeSep)],
        assumptions: ['e′ の低下は指針の図の表記（≤）で判定した。本文の要点の文では「<」と書かれている。', '1 点の回帰式を個人に当てはめる。', '左房圧と左室の拡張期圧を区別しない。', '式の切片が 1.9 なので、1.9 mmHg 未満の左房圧（重い循環血液量減少など）は表せない。', '幅は、原法の差の標準偏差 3.8 mmHg の 2 倍とした（モデルの仮定）。E/e′ が 8 未満（正常の範囲とされる）のときは、合わせ込みでモデルの左房圧がこの幅の中にあれば合っているとみなす（拡張期の硬さは、幅を出るときだけ動かす）。'],
        reliability: '低', reliabilityWhy: '原法は r ＝ 0.87、差 0.1 ± 3.8 mmHg（60 人）。ただし駆出率が保たれた患者では、充満圧の上昇の検出の感度が 24〜37%（メタ解析）。' + (lw.length ? lw.join('') : '') + (mrEfNote && mrEfNote.indexOf('分からない') >= 0 ? mrEfNote : ''),
        sources: ['nagueh1997', 'ommen2000', 'nagueh2025', 'sharifov2016'].concat(ppv || ga ? ['haji2014'] : []),
        range: [r1(lap - 7.6), r1(lap + 7.6)], from: '非侵襲', warn: lw.length ? lw.join('') : null });
    }
    val.lap = lap; val.lapRel = lapRel; val.lapFrom = lapFrom; val.lapWeightCut = lapWeightCut;
    // E/e′ が 8 未満（Ommen 2000：正常の範囲）のときは、値そのものより「上がっていない」ことが情報なので、
    // 合わせ込みでは幅（下の段落の range）の中にあれば合っているとみなす。8 以上は値を目標にする
    val.lapRange = (lapFrom === '非侵襲' && eRatio < 8) ? [lap - 7.6, lap + 7.6] : null;
    val.lvedp = isNum(v.lvedp) ? v.lvedp : null;
    if (val.lvedp != null) add({ key: 'lvedp', label: '左室拡張末期圧（left ventricular end-diastolic pressure：LVEDP）', value: v.lvedp, unit: 'mmHg',
      method: '左室カテーテルの値を、モデルの拡張末期の圧の目標にしました。', formula: '入力の値', inputsUsed: [used('lvedp', v.lvedp)],
      reliability: '高', reliabilityWhy: '直接の測定。', from: '侵襲' });
    if (lap != null && rap != null && lap - rap < -5) warn('注意', '左房圧（' + fx(lap, 0) + '）が右房圧（' + fx(rap, 0) + '）より 5 mmHg 以上低くなっています。重い右心不全ではありえますが、入力を確かめてください。');
    // 肺循環の圧の並び（肺動脈 ＞ 左房、右房 ＜ 肺動脈）の矛盾。どれも合わせ込みの目標のままにし、差は確かさ（重み）に応じて振り分ける
    var pamUse = pam != null ? pam : pamCalc, pamWord = pam != null ? '平均肺動脈圧' : '収縮期と拡張期から計算した平均肺動脈圧';
    var keepBoth = 'どちらも合わせ込みの目標のままにし（どちらも優先しません）、合わない分は確かさ（重み）に応じて振り分けます。';
    if (lap != null && lapFrom === '侵襲' && val.paDia != null && lap > val.paDia) warn('注意', '肺動脈楔入圧（' + lap + '）が肺動脈拡張期圧（' + val.paDia + '）より高くなっています。ふつうは拡張期圧が楔入圧以上です（血液は肺動脈から左房へ流れる）。呼気終末で読んだか、楔入の波形を取り違えていないかを確かめてください。' + keepBoth);
    if (lap != null && lapFrom === '侵襲' && pamUse != null && lap >= pamUse) warn('警告', '肺動脈楔入圧（' + lap + '）が' + pamWord + '（' + r1(pamUse) + '）以上です。血液は楔入圧の側から肺動脈へは流れないので、どちらかの値が違う可能性があります。肺血管抵抗は計算しませんでした。' + keepBoth);
    if (rap != null && rapFrom === '侵襲' && pamUse != null && rap >= pamUse) warn('警告', '右房圧（中心静脈圧 ' + rap + '）が' + pamWord + '（' + r1(pamUse) + '）以上です。右室が肺動脈へ送り出す圧より右房の圧が高いことになり、どちらかの値が違う可能性があります（ゼロ点の高さ、カテーテルの位置を確かめてください）。' + keepBoth);
    if (pamUse != null && lap != null && pamUse > lap && !(val.co != null && val.co > 0.3)) warn('注意', '心拍出量（または 1 回拍出量と心拍数）が無いので、肺血管抵抗は計算しませんでした。');

    // ---------------- エラスタンス・コンプライアンス・抵抗
    var svF = val.sv;
    if (esp != null && svF != null && svF > 5) {
      var ea = esp / svF;
      add({ key: 'ea', label: '実効動脈エラスタンス（effective arterial elastance：Ea）', value: r2(ea), unit: 'mmHg/mL',
        method: '左室から見た動脈の「硬さ」の目安です。収縮末期圧を 1 回拍出量で割りました。',
        formula: '実効動脈エラスタンス ＝ 収縮末期圧 ÷ 1 回拍出量 ＝ ' + fx(esp, 0) + ' ÷ ' + fx(svF, 0),
        inputsUsed: [{ label: '収縮末期圧（推定）', value: r1(esp), unit: 'mmHg' }, { label: '1 回拍出量', value: r1(svF), unit: 'mL' }],
        assumptions: ['抵抗だけでなく、動脈のコンプライアンスや反射波も含む量。', '分母は「前に出る 1 回拍出量」（' + (best ? best.label : '') + '）。圧容積ループの図の実効動脈エラスタンスは左室の全部の拍出量（収縮末期圧 ÷（拡張末期容量 − 収縮末期容量））を使うので、弁逆流があると値が違う。'],
        reliability: '中', reliabilityWhy: '大動脈の入力インピーダンスから求めた値とほぼ一致（r² ＝ 0.98、10 人）。収縮末期圧と 1 回拍出量の推定の誤差がそのまま入る。健康な成人の安静時の報告は 2.2 ± 0.8 mmHg/mL（引用研究の平均 ± SD）。',
        sources: ['kelly1992', 'chantler2008'], from: '推定' });
      val.ea = ea;
    }
    var v0 = (Sim.DEFAULTS.v0Lv || 10) * ((bsa || REF_BSA) / REF_BSA);
    if (esp != null && esv != null && esv > v0 + 5) {
      var eesS = esp / (esv - v0), eAlt = [];
      if (isNum(v.pep) && isNum(v.lvet) && svF != null && sbp != null) {
        var efUse = (edv != null && esv != null) ? (edv - esv) / edv : null;
        if (efUse != null) {
          var ch = chenEes(sbp, dbp, svF, efUse, v.pep, v.lvet);
          if (isNum(ch.eesSb) && ch.eesSb > 0) {
            eAlt.push({ label: '単拍法（Chen 2001）', value: r2(ch.eesSb), unit: 'mmHg/mL', method: 'Ees(sb)（単拍法で求めた収縮末期エラスタンス）＝ [拡張期 − ENd(est) × 収縮期 × 0.9] ÷ [ENd(est) × 1 回拍出量]。ENd は正規化した心室エラスタンス（normalized elastance：時々刻々のエラスタンスを最大値で割った無次元の値）で、ENd(est) はこの人の駆出開始時の推定値、ENd(avg) は時間の比 t から求める平均の値。ENd(est) ＝ 0.0275 − 0.165 × 駆出率 ＋ 0.3656 × (拡張期 ÷ (0.9 × 収縮期)) ＋ 0.515 × ENd(avg)、ENd(avg) は t ＝ 駆出前時間 ÷（駆出前時間 ＋ 駆出時間）＝ ' + fx(ch.tNd, 3) + ' の 7 次多項式。比較の表示だけ', sources: ['chen2001', 'chenpoly'] });
            eAlt.push({ label: '単拍法を侵襲的な値に換算（0.86 × Ees(sb) ＋ 0.40）', value: r2(ch.eesCorr), unit: 'mmHg/mL', method: '侵襲的な値との回帰（r ＝ 0.91、標準誤差 0.64 mmHg/mL）', sources: ['chen2001'] });
          }
        }
      }
      add({ key: 'eesLv', label: '左室の収縮末期エラスタンス（end-systolic elastance：Ees）の初期値', value: r2(eesS), unit: 'mmHg/mL',
        method: '左室の収縮の強さの目安です。収縮末期の圧と容量の点と、圧 0 での容量（V0）を結ぶ直線の傾きとしました。合わせ込みでは、モデルの収縮末期容量が目標に合うように、この値から直します。',
        formula: '収縮末期エラスタンス ＝ 収縮末期圧 ÷ (収縮末期容量 − V0) ＝ ' + fx(esp, 0) + ' ÷ (' + fx(esv, 0) + ' − ' + fx(v0, 1) + ')',
        inputsUsed: [{ label: '収縮末期圧（推定）', value: r1(esp), unit: 'mmHg' }, { label: '収縮末期容量', value: r0(esv), unit: 'mL' }],
        assumptions: ['V0 はモデルの値（' + fx(v0, 1) + ' mL、体格で拡大縮小）。拡張した左室では V0 の影響が大きい。'],
        reliability: '低', reliabilityWhy: 'V0 を仮定する簡便法で、一次文献での検証は確認できていない。心エコーの容量の過小評価もそのまま入る。単拍法でも侵襲的な値との標準誤差は 0.64 mmHg/mL、同じ人の繰り返しで変動係数 20%。',
        sources: ['chen2001', 'dorosz2012'], alternatives: eAlt, from: '推定' });
      val.eesLvInit = eesS;
      if (val.ea) add({ key: 'coupling', label: '心室と動脈の釣り合い（収縮末期エラスタンス ÷ 実効動脈エラスタンス：Ees/Ea）', value: r2(eesS / val.ea), unit: '',
        method: '収縮末期エラスタンスを実効動脈エラスタンスで割った比です。正常値を数値で断定はしませんが、正常の心臓で約 1.6 という報告と、健康な成人で Ea 2.2 ± 0.8、Ees 2.3 ± 1.0 mmHg/mL という報告があります（測定法で比が食い違う）。',
        formula: '比 ＝ Ees ÷ Ea', inputsUsed: [{ label: 'Ees', value: r2(eesS), unit: 'mmHg/mL' }, { label: 'Ea', value: r2(val.ea), unit: 'mmHg/mL' }],
        reliability: '低', reliabilityWhy: '2 つの推定値の比なので、両方の誤差が重なる。', sources: ['starling1993', 'chantler2008'], from: '推定' });
    }
    if (svF != null && sbp != null) {
      var cart = svF / (sbp - dbp);
      add({ key: 'cart', label: '動脈コンプライアンスの初期値', value: r2(cart), unit: 'mL/mmHg',
        method: '1 回拍出量を脈圧で割った値を、動脈コンプライアンスの初期値にしました。合わせ込みでは、収縮期と拡張期の血圧を再現するように直します。',
        formula: '動脈コンプライアンス ≒ 1 回拍出量 ÷ 脈圧 ＝ ' + fx(svF, 0) + ' ÷ ' + fx(sbp - dbp, 0),
        inputsUsed: [{ label: '1 回拍出量', value: r1(svF), unit: 'mL' }, { label: '脈圧', value: sbp - dbp, unit: 'mmHg' }],
        assumptions: ['本来は大動脈の脈圧を使う。上腕や橈骨動脈の脈圧は、増幅のため大動脈と違う。'],
        reliability: '中', reliabilityWhy: '大動脈の脈圧を使ったとき、面積法のコンプライアンスとほぼ一致（r ＝ 0.98、31 人）。', sources: ['chemla1998'], from: '推定' });
    }
    if (map != null && val.co != null && val.co > 0.3) {
      var rapS = rap != null ? rap : null;
      if (rapS != null) {
        var svrW = (map - rapS) / val.co;
        add({ key: 'svr', label: '体血管抵抗（systemic vascular resistance：SVR）', value: r0(svrW * 80), unit: 'dyn·秒/cm⁵',
          method: '体循環の入口と出口の圧の差を流量で割りました。モデルの体血管抵抗の初期値にします（合わせ込みでは血圧が合うように直す）。',
          formula: '体血管抵抗 ＝ (平均動脈圧 − 右房圧) ÷ 心拍出量 × 80 ＝ (' + fx(map, 0) + ' − ' + fx(rapS, 0) + ') ÷ ' + fx(val.co, 2) + ' × 80',
          inputsUsed: [{ label: '平均動脈圧', value: r1(map), unit: 'mmHg' }, { label: '右房圧', value: rapS, unit: 'mmHg' }, { label: '心拍出量', value: r2(val.co), unit: 'L/分' }],
          assumptions: (rapPpvIvc ? ['右房圧は陽圧換気中の下大静脈からの推定で、当てにならない。'] : []).concat(['平均の流れに対する抵抗だけを表す（拍動の成分は含まない）。',
            '出典なし（慣用の式・係数。確認できていない）。換算の 80 は単位の定義から導ける（1 mmHg·分/L ＝ 80 dyn·秒/cm⁵）。']),
          reliability: mapMeas != null && rapFrom === '侵襲' && val.svFrom === 'td' ? '中' : '低',
          reliabilityWhy: '平均動脈圧・右房圧・心拍出量の 3 つの誤差が重なる。式そのものの出典は確認できていない（慣用の式）。',
          sources: [], alternatives: [{ label: 'Wood 単位', value: r1(svrW), unit: 'mmHg·分/L', method: '× 80 をしない値', sources: [] }], from: '推定' });
      }
    }
    if (pamUse != null && lap != null && val.co != null && val.co > 0.3 && pamUse > lap) {
      var pvrW = (pamUse - lap) / val.co, pa = [];
      if (isNum(v.trV) && isNum(v.rvotVti)) pa.push({ label: '心エコーの式（Abbas 2003）', value: r2(v.trV / v.rvotVti * 10 + 0.16), unit: 'Wood 単位', method: '三尖弁逆流速度 ÷ 右室流出路の速度時間積分 × 10 ＋ 0.16。8 Wood 単位を超えると信頼できない', sources: ['abbas2003', 'mukherjee2025'] });
      add({ key: 'pvr', label: '肺血管抵抗（pulmonary vascular resistance：PVR）', value: r2(pvrW), unit: 'Wood 単位',
        method: '肺循環の入口と出口の圧の差を流量で割りました。モデルの肺血管抵抗の初期値にします。',
        formula: '肺血管抵抗 ＝ (平均肺動脈圧 − 左房圧) ÷ 心拍出量 ＝ (' + fx(pamUse, 0) + ' − ' + fx(lap, 0) + ') ÷ ' + fx(val.co, 2),
        inputsUsed: [{ label: pam != null ? '平均肺動脈圧' : '平均肺動脈圧（収縮期と拡張期から計算）', value: r1(pamUse), unit: 'mmHg' }, { label: '左房圧', value: r1(lap), unit: 'mmHg' }, { label: '心拍出量', value: r2(val.co), unit: 'L/分' }],
        reliability: lapFrom === '侵襲' && val.svFrom === 'td' ? '中' : '低',
        reliabilityWhy: '差の小さい 2 つの圧と流量の誤差が重なる。式そのものの出典は確認できていない（慣用の式）。',
        assumptions: ['出典なし（慣用の式。確認できていない）。'],
        sources: [], alternatives: pa, from: '推定' });
    } else if (isNum(v.trV) && isNum(v.rvotVti)) {
      add({ key: 'pvrEcho', label: '肺血管抵抗（pulmonary vascular resistance：PVR）の心エコーでの推定', value: r2(v.trV / v.rvotVti * 10 + 0.16), unit: 'Wood 単位',
        method: '三尖弁逆流の速度と右室流出路の速度時間積分の比から推定しました。参考の表示だけです（合わせ込みには使わない）。',
        formula: '肺血管抵抗 ＝ 三尖弁逆流速度 ÷ 右室流出路の速度時間積分 × 10 ＋ 0.16', inputsUsed: [used('trV', v.trV), used('rvotVti', v.rvotVti)],
        reliability: '低', reliabilityWhy: '侵襲的な値との一致限界 0 ± 0.41 Wood 単位（44 人）。8 Wood 単位を超えると信頼できず、指針は日常の報告に勧めていない。', sources: ['abbas2003', 'mukherjee2025'], from: '非侵襲' });
    }

    // ---------------- 酸素
    var hb = isNum(v.hb) ? v.hb : null;
    var sao2 = isNum(v.sao2) ? v.sao2 : (isNum(v.spo2) ? v.spo2 : null);
    var svo2 = isNum(v.svo2) ? v.svo2 : null;
    if (svo2 != null && sao2 != null && svo2 >= sao2) { warn('警告', '混合静脈血酸素飽和度（' + svo2 + '%）が動脈血の飽和度（' + sao2 + '%）以上です。混合静脈血酸素飽和度は使いませんでした。'); svo2 = null; }
    var vo2 = null, vo2From = null;
    var bsaUse = bsa || REF_BSA;
    if (svo2 != null && val.co != null && hb != null && sao2 != null) {
      var paO = O2.po2FromSat(sao2 / 100), pvO = O2.po2FromSat(svo2 / 100);
      var cao = O2.content(hb, sao2 / 100, paO), cvo = O2.content(hb, svo2 / 100, pvO);
      vo2 = val.co * (cao - cvo) * 10; vo2From = 'fick';
      add({ key: 'vo2', label: '酸素消費量（oxygen consumption：VO₂）', value: r0(vo2), unit: 'mL/分',
        method: '心拍出量と、動脈血と混合静脈血の酸素含量の差から、Fick の式で逆算しました。',
        formula: '酸素消費量 ＝ 心拍出量 ×（動脈血酸素含量 − 混合静脈血酸素含量）× 10、酸素含量 ＝ 1.34 × ヘモグロビン × 飽和度 ＋ 0.003 × 酸素分圧',
        inputsUsed: [{ label: '心拍出量', value: r2(val.co), unit: 'L/分' }, used('hb', hb), { label: '動脈血酸素飽和度', value: sao2, unit: '%' }, used('svo2', svo2)],
        assumptions: ['1.34 mL/g と 0.003 mL/dL/mmHg はモデルの仮定（oxygen.js）。酸素分圧は飽和度から Severinghaus の式で推定。'],
        reliability: val.svFrom === 'td' ? '中' : '低', reliabilityWhy: '心拍出量の誤差がそのまま入る。',
        sources: ['severinghaus1979', 'efick2025'],
        alternatives: [{ label: '体表面積からの仮定（125 mL/分/m²）', value: r0(125 * bsaUse), unit: 'mL/分', method: '125 × 体表面積', sources: ['vo2bsa125'] }], from: '推定' });
    } else {
      vo2 = 125 * bsaUse; vo2From = 'bsa';
      add({ key: 'vo2', label: '酸素消費量（oxygen consumption：VO₂）の推定', value: r0(vo2), unit: 'mL/分',
        method: '体表面積あたり 125 mL/分 と仮定しました。' + (bsa ? '' : '身長・体重が無いので、基準の体表面積 ' + fx(REF_BSA, 2) + ' m² を使いました。') + '混合静脈血酸素飽和度と心拍出量があれば、Fick の式の逆算を優先します。',
        formula: '酸素消費量 ＝ 125 mL/分/m² × 体表面積',
        inputsUsed: bsa ? [{ label: '体表面積', value: r2(bsa), unit: 'm²' }] : [],
        assumptions: ['覚醒・安静時の値。全身麻酔中は覚醒時より 2 割前後低いという報告がある（11 人）。自動では下げない。',
          '係数 125 mL/分/m² は慣用の仮定で、原著（Dehmer ら として引用される）は確認できていない。式を本文に書いている公開論文 2 本で確かめた値。'],
        reliability: '低', reliabilityWhy: '実測 241 ± 57 mL/分（成人 535 人）に対し、推定式は 25% を超えるずれが 17〜25% の人で起きる。',
        sources: ['vo2bsa125', 'narang2014', 'yarimizu2024'], from: '推定' });
      if (ppv || ga) warn('注意', '陽圧換気・麻酔中なら、酸素消費量は覚醒時の推定（' + r0(vo2) + ' mL/分）より 2 割ほど低い可能性があります（11 人の報告）。自動では下げていません。');
    }
    val.hb = hb; val.sao2 = sao2; val.svo2 = svo2; val.vo2 = vo2; val.vo2From = vo2From;

    // ---------------- 換気
    if (isNum(v.pplat) && !(ppv && isNum(v.vt))) warn('注意', 'プラトー圧は' + (ppv ? '1 回換気量の入力が無い' : '陽圧換気の入力が無い（自発呼吸では吸気の努力のため当てにならない）') + 'ので使いませんでした。');
    val.vent = v.vent || null; val.peep = isNum(v.peep) ? v.peep : null; val.vt = isNum(v.vt) ? v.vt : null; val.rr = isNum(v.rr) ? v.rr : null;
    if (ppv && isNum(v.pplat) && isNum(v.vt)) {
      var peepU = isNum(v.peep) ? v.peep : 0;
      if (v.pplat <= peepU) warn('警告', 'プラトー圧（' + v.pplat + '）が呼気終末陽圧（PEEP、' + peepU + '）以下です。呼吸器系のコンプライアンスは計算しませんでした。');
      else {
        var crs = v.vt / (v.pplat - peepU);
        val.crs = crs;
        add({ key: 'crs', label: '呼吸器系のコンプライアンス', value: r1(crs), unit: 'mL/cmH₂O',
          method: '1 回換気量を駆動圧（プラトー圧 − 呼気終末陽圧（positive end-expiratory pressure：PEEP））で割りました。胸壁のコンプライアンスは基準値のままとし、残りを肺のコンプライアンスとしてモデルに入れます。',
          formula: '呼吸器系のコンプライアンス ＝ 1 回換気量 ÷ (プラトー圧 − PEEP) ＝ ' + v.vt + ' ÷ (' + v.pplat + ' − ' + peepU + ')',
          inputsUsed: [used('vt', v.vt), used('pplat', v.pplat), used('peep', peepU)],
          assumptions: ['自発呼吸の努力が無い（筋弛緩・鎮静下）。', '内因性 PEEP が無い。', '肺と胸壁を分けるには食道内圧が要る。ここでは胸壁を基準値と仮定する。'],
          reliability: '高', reliabilityWhy: '定義どおりの計算（駆動圧 ＝ 1 回換気量 ÷ 呼吸器系のコンプライアンス）。ただし自発呼吸があるとプラトー圧は当てにならない。', sources: ['amato2015', 'pelosi1995'], from: '人工呼吸器' });
      }
    }

    // ---------------- 弁
    var asDisc = null;
    if (isNum(v.avMeanGrad) && isNum(v.ava) && v.avMeanGrad < 40 && v.ava <= 1.0) {
      var svi = (val.sv != null && bsa) ? val.sv / bsa : null;
      asDisc = '平均圧較差（' + v.avMeanGrad + ' mmHg）は重症の目安の 40 mmHg に届かないのに、弁口面積（' + v.ava + ' cm²）は重症の目安の 1.0 cm² 以下で、2 つが食い違っています。低流量・低圧較差の型の可能性があります（指針の低流量の目安は 1 回拍出量係数 35 mL/m² 未満）。' +
        (svi != null ? 'この入力の 1 回拍出量係数は ' + fx(val.sv, 0) + ' mL ÷ ' + fx(bsa, 2) + ' m² ＝ ' + fx(svi, 1) + ' mL/m² で、' + (svi < 35 ? '低流量の目安に当たります。' : '低流量の目安には当たりません（測定の誤差、流出路径の過小評価などの可能性）。') : '1 回拍出量係数は、1 回拍出量と身長・体重があれば計算できます。') +
        'このモデルは型の区別（弁の真の狭さか、流量が少ないためか）を判定しません。';
      warn('注意', '大動脈弁狭窄：' + asDisc);
    }
    if (isNum(v.avMeanGrad) || isNum(v.ava)) {
      var asSev = (isNum(v.avMeanGrad) && v.avMeanGrad >= 40) || (isNum(v.ava) && v.ava <= 1.0);
      add({ key: 'as', label: '大動脈弁狭窄', value: isNum(v.avMeanGrad) ? v.avMeanGrad : v.ava, unit: isNum(v.avMeanGrad) ? 'mmHg' : 'cm²',
        method: (isNum(v.avMeanGrad) ? 'モデルの平均圧較差（左室と大動脈の圧の差の、駆出中の平均）が入力に合うように、大動脈弁狭窄のつまみを決めます。' : 'モデルの弁口面積（連続の式：1 回拍出量 ÷ 弁を通る流速の速度時間積分。流速は 4v² の関係から）が入力に合うように、狭窄のつまみを決めます。') + (asSev ? '指針の重症の目安（平均圧較差 40 mmHg 以上、または弁口面積 1.0 cm² 以下）に当たります。' : '') + (asDisc ? '平均圧較差と弁口面積が食い違っています（仮定の欄）。' : ''),
        formula: isNum(v.avMeanGrad) ? '平均圧較差 ＝ Σ(4v²) ÷ N（v は弁を通る流速 m/秒）' : '弁口面積 ＝ (流出路の断面積 × 流出路の速度時間積分) ÷ 弁の速度時間積分',
        inputsUsed: [isNum(v.avMeanGrad) ? used('avMeanGrad', v.avMeanGrad) : null, isNum(v.ava) ? used('ava', v.ava) : null].filter(Boolean),
        assumptions: ['圧較差は流量に依存する。低流量では弁口面積と圧較差が食い違う。', '両方あるときは平均圧較差を目標にし、弁口面積は比較に出す（モデルの弁口面積は、合わせた状態の 1 回拍出量と、弁を通る流速（圧較差から 4v² の関係で求めた値）の速度時間積分から、連続の式で計算する）。'].concat(asDisc ? [asDisc] : []),
        reliability: '中', reliabilityWhy: '速度の測定のばらつきは 3〜4%。流出路径（5〜8%）が弁口面積の最大の誤差の原因。', sources: ['baumgartner2017'], from: '非侵襲' });
    }
    val.avGrad = isNum(v.avMeanGrad) ? v.avMeanGrad : null; val.ava = isNum(v.ava) ? v.ava : null;
    val.mvGrad = isNum(v.mvMeanGrad) ? v.mvMeanGrad : null;
    if (val.mvGrad != null) add({ key: 'ms', label: '僧帽弁狭窄', value: v.mvMeanGrad, unit: 'mmHg',
      method: 'モデルの僧帽弁の平均圧較差（左房と左室の圧の差の、流入中の平均）が入力に合うように、僧帽弁狭窄のつまみを決めます。' + (isNum(v.mva) ? '弁口面積は参考の表示だけです（モデルの弁口面積に直す式を確かめていないため）。' : ''),
      formula: '平均圧較差（流入中の左房圧 − 左室圧の平均）', inputsUsed: [used('mvMeanGrad', v.mvMeanGrad)].concat(isNum(v.mva) ? [used('mva', v.mva)] : []),
      assumptions: ['圧較差は心拍数と流量に強く依存する。'], reliability: '中', reliabilityWhy: '圧較差は流量と心拍数で変わる。', sources: ['baumgartner2017'], from: '非侵襲' });
    function regItem(prefix, name, rvol, grade) {
      if (rvol == null && (!grade)) return null;
      var aim, range, how;
      if (rvol != null) { aim = rvol; range = null; how = '逆流量 ' + rvol + ' mL を目標にしました。'; }
      else { aim = GRADE_AIM[grade]; range = GRADE_RANGE[grade]; how = '程度（' + GRADE_LAB[grade] + '）しか無いので、指針の逆流量の区分（' + (grade === 'severe' ? '60 mL 以上' : grade === 'none' ? '逆流なし' : range[0] + '〜' + range[1] + ' mL') + '）の中に入るように、' + (grade === 'severe' ? '重症の境目 60 mL をわずかに上回る 63 mL' : grade === 'none' ? '0 mL' : '区分の中央の ' + aim + ' mL') + 'を目標にしました（目標の置き方はモデルの仮定）。'; }
      add({ key: prefix + 'Reg', label: name, value: aim, unit: 'mL',
        method: 'モデルの 1 拍あたりの逆流量が目標に合うように、逆流のつまみを決めます。' + how,
        formula: '逆流量 ＝ 逆流のある弁の 1 回拍出量 − 逆流のない弁の 1 回拍出量',
        inputsUsed: [rvol != null ? used(prefix + 'Rvol', rvol) : used(prefix + 'Grade', GRADE_LAB[grade])],
        assumptions: ['モデルの逆流は「圧の差に比例する流量」で、逆流の口の形や時相は表さない。'],
        reliability: rvol != null ? '中' : '低', reliabilityWhy: '容量法は各測定の小さな誤差が差で拡大する。程度だけからの目標は区分の幅が広い。', sources: ['zoghbi2017'], range: range, from: '非侵襲' });
      return { aim: aim, range: range };
    }
    val.mr = regItem('mr', '僧帽弁逆流', isNum(v.mrRvol) ? v.mrRvol : null, v.mrGrade || null);
    val.ar = regItem('ar', '大動脈弁逆流', isNum(v.arRvol) ? v.arRvol : null, v.arGrade || null);
    // 入力の側の逆流率（比較の表示だけ）：僧帽弁逆流は 逆流量 ÷ 左室容量の差、大動脈弁逆流は 逆流量 ÷ 流出路の 1 回拍出量
    val.mrRfIn = (isNum(v.mrRvol) && svVol != null && svVol > 5 && !arIn) ? v.mrRvol / svVol * 100 : null;
    val.arRfIn = (isNum(v.arRvol) && svL != null && svL > 5) ? v.arRvol / svL * 100 : null;
    if (v.trGrade && v.trGrade !== 'none') add({ key: 'trReg', label: '三尖弁逆流', value: GRADE_LAB[v.trGrade], unit: '',
      method: '程度からモデルのつまみへの対応は、文献で確かめた式が無いので合わせていません（三尖弁逆流のつまみは 0 のまま）。熱希釈法の心拍出量の注意にだけ使います。',
      formula: '—', inputsUsed: [used('trGrade', GRADE_LAB[v.trGrade])], reliability: '低', reliabilityWhy: '対応の式なし。', sources: ['cigarroa1989'], from: '非侵襲' });

    // ---------------- 右心の機能・その他（参考）
    if (isNum(v.tapse) || isNum(v.fac)) {
      var tx = [];
      if (isNum(v.tapse)) tx.push('三尖弁輪収縮期移動距離（tricuspid annular plane systolic excursion：TAPSE）' + v.tapse + ' mm は' + (v.tapse > 17 ? '正常（17 mm 超）' : v.tapse > 13 ? '軽度の異常（13〜17）' : v.tapse > 10 ? '中等度の異常（10〜13）' : '高度の異常（10 以下）'));
      if (isNum(v.fac)) tx.push('右室面積変化率（fractional area change：FAC）' + v.fac + '% は' + (v.fac > 35 ? '正常（35% 超）' : v.fac > 29 ? '軽度の異常（29〜35）' : v.fac > 22 ? '中等度の異常（22〜29）' : '高度の異常（22 以下）'));
      if (isNum(v.tapse) && paSys != null) tx.push('TAPSE ÷ 肺動脈収縮期圧（pulmonary artery systolic pressure：PASP）＝ ' + fx(v.tapse / paSys, 2) + ' mm/mmHg（0.31 未満で右室と肺動脈の不釣り合いとされる。重症の肺高血圧での検証）');
      add({ key: 'rvFunc', label: '右室の収縮機能（参考）', value: isNum(v.tapse) ? v.tapse : v.fac, unit: isNum(v.tapse) ? 'mm' : '%',
        method: tx.join('。') + '。右室の収縮末期エラスタンスは非侵襲では測れないので、モデルの右室の収縮性は、これらからではなく、右房圧・肺動脈圧・流量を再現するように決めます。',
        formula: '指針の基準値との比較', inputsUsed: [isNum(v.tapse) ? used('tapse', v.tapse) : null, isNum(v.fac) ? used('fac', v.fac) : null].filter(Boolean),
        reliability: '低', reliabilityWhy: '基部の長軸方向の動きだけを表し、心臓手術の後は実際の収縮性より低く出る。侵襲的な収縮性との一致度の数値は指針に無い。', sources: ['mukherjee2025', 'tello2019'], from: '非侵襲' });
    }
    if (isNum(v.pvi)) add({ key: 'pvi', label: '脈波変動指標（pleth variability index：PVI）（参考）', value: v.pvi, unit: '%',
      method: '参考の表示だけです。合わせ込みには使いません。人工呼吸中の輸液反応性の閾値は平均 13.8% と報告されています。モデルでは脈圧変動として再現値を見られます。',
      formula: '—', inputsUsed: [used('pvi', v.pvi)], reliability: '低', reliabilityWhy: '曲線下面積 0.88（人工呼吸中）。末梢の灌流や血管作動薬の影響を受け、自発呼吸・不整脈では使えない。', sources: ['chaves2024'], from: '非侵襲' });

    return { items: items, warnings: W, notice: NOTICE, values: val, inputs: v };
  }

  // ------------------------------------------------------------------ 体格による拡大縮小
  // 比 k ＝ 体表面積 ÷ 基準の体表面積。容量・コンプライアンスは ×k、抵抗・エラスタンスは ÷k、
  // 拡張期の指数 b は ÷k（容量が k 倍になっても圧が同じになるように）、圧と心拍数は不変。
  var SCALE_KEYS = {
    mul: ['tbv', 'vu', 'v0Lv', 'v0Rv', 'v0La', 'v0Ra', 'periV0', 'periPhi', 'effusion', 'vt',
      'cas', 'cvs', 'cap', 'cvp', 'cl', 'ccw', 'ecmo', 'lvad'],
    div: ['ras', 'rcs', 'rvs', 'rap', 'rcp', 'rvp', 'rMv', 'rTv', 'raw',
      'eesLv', 'eesRv', 'eesLa', 'eesRa', 'bLv', 'bRv', 'bLa', 'bRa', 'esSys', 'esDia'],
    // 体格で変えないもの（圧・心拍数・倍率・つまみ・入切・換気の設定など）。計算部分に新しい値が足されたら、
    // テストがどれにも入っていない値を見つけて知らせる（どちらに入れるかを決め忘れないように）
    keep: ['hr', 'aLv', 'aRv', 'aLa', 'aRa', 'stiffLv', 'stiffRv', 'septOn', 'relax', 'atrial', 'as', 'ar', 'ms', 'mr', 'tr',
      'rhythm', 'afVar', 'seed', 'vent', 'peepCm', 'rr', 'tiFrac', 'pitBase', 'pvrLungK', 'disconnect', 'reflex', 'mapSet', 'reflexSet']
  };
  /* つまみ 1 つの扱い（'mul' 比例、'div' 反比例、'keep' 不変、null 未分類）。
   * 計算部分がつまみの次元の表（HemoSim.UNITS：キー → '容量'・'コンプライアンス'・'抵抗'・'エラスタンス'・'指数'・'圧' など）を
   * 公開していれば、それを優先する（新しく足されたつまみにも自動で効くように）。無い版では上の SCALE_KEYS を使う。 */
  function scaleClass(key) {
    var U = Sim.UNITS;
    if (U && typeof U === 'object' && typeof U[key] === 'string') {
      var u = U[key];
      if (u.indexOf('容量') === 0 || u.indexOf('コンプライアンス') === 0) return 'mul';
      if (u.indexOf('抵抗') === 0 || u.indexOf('エラスタンス') === 0 || u.indexOf('指数') === 0) return 'div';
      return 'keep';
    }
    if (SCALE_KEYS.mul.indexOf(key) >= 0) return 'mul';
    if (SCALE_KEYS.div.indexOf(key) >= 0) return 'div';
    if (SCALE_KEYS.keep.indexOf(key) >= 0) return 'keep';
    return null;
  }
  function scaleParams(base, k) {
    var p = copy(base);
    Object.keys(p).forEach(function (key) {
      if (!isNum(p[key])) return;
      var c = scaleClass(key);
      if (c === 'mul') p[key] = p[key] * k;
      else if (c === 'div') p[key] = p[key] / k;
    });
    return p;
  }
  function scale(inputs) {
    var v = readInputs(inputs).v;
    var has = isNum(v.height) && isNum(v.weight);
    var bsa = has ? bsaMosteller(v.height, v.weight) : REF_BSA;
    var k = bsa / REF_BSA;
    var params = scaleParams(Sim.DEFAULTS, k);
    var n = note({ key: 'scale', label: '体格による拡大縮小', value: r2(k), unit: '倍',
      method: has ? '基準モデル（170 cm・70 kg、体表面積 ' + fx(REF_BSA, 2) + ' m²）を、体表面積の比で拡大縮小しました。容量とコンプライアンスは比例、抵抗とエラスタンスは反比例、圧と心拍数は変えません。' : '身長・体重が無いので、基準モデル（170 cm・70 kg）の大きさのままにしました。',
      formula: '比 ＝ 体表面積 ÷ ' + fx(REF_BSA, 2) + '。容量 × 比、コンプライアンス × 比、抵抗 ÷ 比、エラスタンス ÷ 比、拡張期の指数 ÷ 比' + (Sim.UNITS ? '（どのつまみがどれに当たるかは、計算部分のつまみの次元の表に従う）' : ''),
      inputsUsed: has ? [used('height', v.height), used('weight', v.weight), { label: '体表面積', value: r2(bsa), unit: 'm²' }] : [],
      assumptions: ['心臓と血管の大きさが体表面積に比例するというモデルの仮定（文献で確かめた拡大縮小則ではない）。', '肥満では体表面積が血液量や心臓の大きさを過大に見積もる可能性がある。'],
      reliability: '低', reliabilityWhy: '拡大縮小の比そのものに文献の根拠は無い（モデルの仮定）。', sources: ['mosteller1987'] });
    return { params: params, k: k, bsa: bsa, bsaRef: REF_BSA, fromInputs: has, note: n };
  }

  // ------------------------------------------------------------------ モデルの測定
  // 決まった本数の拍を進める器。設定（settle）と測定（measure）を小分けに進められる。
  function Runner(sim) { this.sim = sim; this.mode = 'idle'; }
  // need：流量の変化が tol 未満の周期が何回続いたら落ち着いたとみなすか（既定 3）
  Runner.prototype.startSettle = function (maxBeats, tol, need) {
    this.mode = 'settle'; this.maxBeats = maxBeats; this.tol = tol; this.need = need || 3;
    this.beats = 0; this.prev = -1; this.stable = 0;
    this.nb = this.sim.beatCount; this.nc = this.sim.cycleCount; this.aligned = false;
  };
  // nCycles：平均する周期の数（心房細動は拍ごとの間隔がばらつくので多めにする）
  // fresh：測定を複製の上で行い、擬似乱数を種から始め直す（心房細動の拍の間隔の並びを毎回そろえ、
  //        測定のばらつきで合わせ込みが揺れないようにする）
  Runner.prototype.startMeasure = function (needWave, nCycles, fresh) {
    this.mode = 'measure'; this.needWave = needWave;
    this.msim = null;
    if (fresh && this.aligned) {
      this.msim = this.sim.copy();
      // 擬似乱数を種から始め直す入口があれば使う（無い版では copy() が種から始め直す）
      if (typeof this.msim.reseed === 'function') this.msim.reseed(this.msim.p.seed);
    }
    var s = this.msim || this.sim;
    if (needWave) s.trace = true;
    this.acc = null; this.cacc = null; this.cdone = 0;
    // nCycles が { beats: n } のときは、周期の長さ（拍数）を見て、n 拍にいちばん近い周期の数にする
    // （心房細動の 1 周期の拍数は計算部分の版で違う：8 拍や 24 拍）
    if (nCycles && typeof nCycles === 'object') {
      var c0 = this.sim.cycle, cb = c0 && c0.beats > 0 ? c0.beats : 1;      // 落ち着かせた本体の、直近の周期の拍数
      this.nCycles = Math.max(1, Math.round(nCycles.beats / cb));
    } else this.nCycles = nCycles || 1;
    this.nb = s.beatCount; this.nc = s.cycleCount;
    // 周期の切れ目にいなければ、まず次の切れ目まで進めて捨てる。
    // 複製は周期平均をまだ持たないので、最初の周期は 1 拍で閉じる（計算部分の決まり）。その短い周期も捨てる
    this.collecting = !!this.aligned && !(this.msim && !this.msim.cycle);
  };
  var CYC_KEYS = ['map', 'co', 'flow', 'rap', 'raPos', 'lap', 'pap', 'pvp', 'pvs', 'pit', 'vHeart', 'vVasc', 'rapMean'];
  Runner.prototype._collectCycle = function (c) {
    var a = this.cacc;
    if (!a) { a = this.cacc = { dur: 0, beats: 0 }; CYC_KEYS.forEach(function (k) { a[k] = 0; }); }
    CYC_KEYS.forEach(function (k) { a[k] += (c[k] || 0) * c.dur; });
    a.dur += c.dur; a.beats += c.beats;
  };
  /* 計算の上の時間で budget 秒ぶんだけ進める（拍数ではなく時間で区切るのは、徐脈でも 1 回の step が長くならないように）。
   * いまの仕事が終わったら true。区切り方を変えても結果は変わらない（状態は続きから進むだけ）。
   * `deadline`（時計の上の時刻、ミリ秒）を渡すと、計算の上の budget に届いていなくても
   * その時刻で区切って false を返す（画面のスレッドを 1 コマ以上止めないため。第 3 回の修正 C4）。
   * 区切りの判定は 100 内部ステップに 1 回だけ（時刻を読む回数を抑える）。 */
  Runner.prototype.tick = function (budget, deadline) {
    var s = (this.mode === 'measure' && this.msim) ? this.msim : this.sim, nMax = Math.max(1, Math.round(budget / DT)), n = 0;
    while (n++ < nMax) {
      if (deadline && n > 1 && n % 50 === 1 && now() > deadline) return false;
      s.step(DT);
      if (s.beatCount !== this.nb) {
        this.nb = s.beatCount;
        if (this.mode === 'settle') this.beats++;
        else if (this.mode === 'measure' && this.collecting) this._collect(s.lastBeat);
      }
      if (s.cycleCount !== this.nc) {
        this.nc = s.cycleCount;
        if (this.mode === 'settle') {
          var co = s.cycle.co;
          if (this.prev >= 0 && Math.abs(co - this.prev) < this.tol * Math.max(co, 0.5)) this.stable++; else this.stable = 0;
          this.prev = co;
          if (this.stable >= this.need || this.beats >= this.maxBeats) { this.aligned = true; this.mode = 'idle'; return true; }
        } else if (this.mode === 'measure') {
          if (!this.collecting) { this.collecting = true; continue; }
          this._collectCycle(s.cycle);
          if (++this.cdone >= this.nCycles) { this.mode = 'idle'; this.aligned = true; return true; }
        }
      }
      if (this.mode === 'settle' && this.beats >= this.maxBeats + 30) { this.aligned = false; this.mode = 'idle'; return true; }
    }
    return false;
  };
  var BEAT_KEYS = ['sbp', 'dbp', 'pasys', 'padia', 'esp', 'edp', 'regMv', 'regAo', 'regTv', 'svFwd', 'svTotal', 'edv', 'esv'];
  Runner.prototype._collect = function (b) {
    var a = this.acc;
    if (!a) { a = this.acc = { n: 0, avGrad: 0, avVti: 0, avN: 0, mvGrad: 0, mvN: 0, aggAv: 0, aggAvN: 0, aggMv: 0, aggMvN: 0, ees: 0, eesN: 0, eesRv: 0, eesRvN: 0 }; BEAT_KEYS.forEach(function (k) { a[k] = 0; }); }
    BEAT_KEYS.forEach(function (k) { a[k] += b[k]; });
    a.n++;
    // 収縮末期エラスタンスは、つまみの値ではなく、その拍で測った傾き（計算部分が出していれば eesMeasured、
    // 無ければ心室全体として見える実効の値 ees）。右室も同じ
    var eL = isNum(b.eesMeasured) && b.eesMeasured > 0 ? b.eesMeasured : (isNum(b.ees) && b.ees > 0 ? b.ees : null);
    if (eL != null) { a.ees += eL; a.eesN++; a.eesSrc = eL === b.eesMeasured ? 'measured' : 'effective'; }
    var eR = isNum(b.eesRvMeasured) && b.eesRvMeasured > 0 ? b.eesRvMeasured : (isNum(b.eesRvEff) && b.eesRvEff > 0 ? b.eesRvEff : null);
    if (eR != null) { a.eesRv += eR; a.eesRvN++; a.eesRvSrc = eR === b.eesRvMeasured ? 'measured' : 'effective'; }
    // 弁の平均圧較差：計算部分が拍ごとの集計（lastBeat.valves）を出していればそれを使い、無ければ時系列から求める
    var va = b.valves;
    if (va && va.av && isNum(va.av.meanGrad) && va.av.tFwd > 0) { a.aggAv += va.av.meanGrad; a.aggAvN++; }
    if (va && va.mv && isNum(va.mv.meanGrad) && va.mv.tFwd > 0) { a.aggMv += va.mv.meanGrad; a.aggMvN++; }
    var w = b.wave;
    if (w && w.t.length > 2) {
      var i, sA = 0, nA = 0, sM = 0, nM = 0, vti = 0, dts = w.t[1] - w.t[0];
      for (i = 0; i < w.t.length; i++) {
        if (w.qAv[i] > 0) { var dp = w.pLv[i] - w.pAo[i]; sA += dp; nA++; vti += Math.sqrt(Math.max(dp, 0) / 4) * 100 * dts; }
        if (w.qMv[i] > 0) { sM += w.pLa[i] - w.pLv[i]; nM++; }
      }
      if (nA) { a.avGrad += sA / nA; a.avVti += vti; a.avN++; }
      if (nM) { a.mvGrad += sM / nM; a.mvN++; }
    }
  };
  // 測定の結果を、目標と同じ名前の値にまとめる
  Runner.prototype.result = function () {
    var s = this.msim || this.sim, a = this.acc || { n: 0 }, n = a.n || 1, M = {};
    // 周期平均（複数周期なら時間で重みづけ）。平面の係数の計算に使う形（sim.cycle と同じ名前）にそろえる。
    var c = copy(s.cycle), ca = this.cacc;
    if (ca && ca.dur > 0) { CYC_KEYS.forEach(function (k) { c[k] = ca[k] / ca.dur; }); c.dur = ca.dur; c.beats = ca.beats; c.pas = c.map; }
    c.qMean = copy(c.qMean || {}); c.qMean.pul = c.co / LPM;
    BEAT_KEYS.forEach(function (k) { M[k] = (a[k] || 0) / n; });
    var hr = c.beats * 60 / c.dur;
    M.hr = hr; M.map = c.map; M.co = c.co; M.flow = c.flow; M.sv = c.co * 1000 / hr;
    M.rap = c.rap; M.lap = c.lap; M.paMean = c.pap; M.paSys = M.pasys; M.paDia = M.padia;
    M.trGrad = M.paSys - M.rap;            // 4v² の式と同じく、肺動脈収縮期圧 − 平均右房圧
    M.lvedp = M.edp; M.ef = M.edv > 0 ? (M.edv - M.esv) / M.edv * 100 : 0;
    M.pvs = c.pvs; M.pit = c.pit; M.vHeart = c.vHeart; M.vVasc = c.vVasc;
    M.mrRvol = M.regMv; M.arRvol = M.regAo;
    M.svLvot = M.svFwd + M.regAo;          // 収縮期に大動脈弁（流出路）を通る量（大動脈弁逆流の分を含む全体）
    // 逆流率 ＝ 逆流量 ÷ その弁を通る 1 回拍出量（%）。僧帽弁は左室の全部の拍出量（僧帽弁を流入期に通る量）、大動脈弁は流出路を通る量
    M.mrRf = M.svTotal > 1 ? M.regMv / M.svTotal * 100 : null;
    M.arRf = M.svLvot > 1 ? M.regAo / M.svLvot * 100 : null;
    M.avGrad = a.aggAvN ? a.aggAv / a.aggAvN : a.avN ? a.avGrad / a.avN : 0;
    M.ava = (a.avN && a.avVti > 0) ? M.svFwd / (a.avVti / a.avN) : null;
    M.mvGrad = a.aggMvN ? a.aggMv / a.aggMvN : a.mvN ? a.mvGrad / a.mvN : 0;
    M.eesMeas = a.eesN ? a.ees / a.eesN : null; M.eesSrc = a.eesSrc || null;
    M.eesRvMeas = a.eesRvN ? a.eesRv / a.eesRvN : null; M.eesRvSrc = a.eesRvSrc || null;
    M.valveAgg = !!(a.aggAvN || a.aggMvN);
    M.cycle = c;
    return M;
  };

  // ------------------------------------------------------------------ 目標
  var WEIGHT = { '高': 1, '中': 0.5, '低': 0.25 };
  // 仮定の目標（入力の無い左房圧）。値・範囲・重みはモデルの仮定（重みは実測の目標の「低」0.25 より低くする）
  // aim：合わせ込みで狙う範囲（判定の範囲より 1 mmHg 内側。端を狙うと、計算の揺らぎで範囲をわずかに出るため）。
  // 重み 0.2 は実測の目標のいちばん低い重み（「低」0.25）より低くした（許容 1 mmHg あたりで見ると 0.2。
  // E/e′ からの左房圧（0.25 ÷ 1.5² ＝ 0.11）より強く、肺動脈楔入圧（1 ÷ 1.5² ＝ 0.44）より弱い）。
  // 値は実測で決めた（lab の記録：0.1 では大動脈弁逆流「高度」で左房圧が 14.6 に残った）
  var ASSUMED_LAP = { value: 10, range: [6, 14], aim: [7, 13], tol: 1, weight: 0.2 };
  // 右房圧の仮定の範囲は 0〜8 mmHg。米国心エコー図学会の 2025 年の右心の指針（mukherjee2025）の下大静脈からの区分
  // 3（0〜5）・8（5〜10）・15（10〜20）mmHg では 8〜10 が「中間」にあたり、「正常に近い」という仮定の名前と合わないため（第 5 回の修正 M3）
  var ASSUMED_RAP = { value: 5, range: [0, 8], aim: [1, 7], tol: 1, weight: 0.2 };
  var RAP_GRADES = '参考：米国心エコー図学会の 2025 年の右心の指針は、下大静脈の径と呼吸による変化から、右房圧を 3（0〜5）・8（5〜10）・15（10〜20）mmHg といった段階の値で見積もります。仮定の範囲 0〜' + ASSUMED_RAP.range[1] + ' mmHg のうち 5 を超える分は、指針の 8（5〜10）の段階にかかります。';
  // もっともらしさの確認の目安（モデルの仮定。診断の基準ではない）。入力に無い量が外れたら知らせる
  var PLAUSIBLE = {
    lap: { lab: '左房圧', unit: 'mmHg', lo: 0, hi: 25 }, lvedp: { lab: '左室拡張末期圧', unit: 'mmHg', lo: 0, hi: 30 },
    rap: { lab: '右房圧', unit: 'mmHg', lo: 0, hi: 20 }, paMean: { lab: '平均肺動脈圧', unit: 'mmHg', lo: 8, hi: 40 },
    co: { lab: '心拍出量', unit: 'L/分', lo: 2, hi: 12 }, svo2: { lab: '混合静脈血酸素飽和度', unit: '%', lo: 50, hi: 85 }
  };
  function buildTargets(d, opts0) {
    var V = d.values, T = [];
    opts0 = opts0 || {};
    function t(key, label, unit, target, tol, rel, from, extra) {
      var o = { key: key, label: label, unit: unit, target: target, tolerance: tol, weight: WEIGHT[rel] || 0.25, rel: rel, from: from, fit: true };
      if (extra) for (var k in extra) o[k] = extra[k];
      T.push(o);
      return o;
    }
    // 動脈ラインの平均があるときは、平均を主の目標（重み 2）にし、収縮期・拡張期は弱い重み（0.25）にする。
    // このモデルの体動脈の波形では平均が脈圧のほぼ中央（50% 前後）に来るので、実測（橈骨動脈では 1/3 前後のことが多い）の
    // 3 つは同時には合わない。大動脈起始部の抵抗を動かして形を合わせる案は、弁を通る見かけの圧較差が 10 mmHg を超えるので採らなかった
    var art3 = V.sbp != null && V.mapMeas != null;
    if (V.sbp != null) { t('sbp', '収縮期血圧', 'mmHg', V.sbp, 4, V.bpRel, V.bpFrom, art3 ? { weight: 0.25 } : null); t('dbp', '拡張期血圧', 'mmHg', V.dbp, 4, V.bpRel, V.bpFrom, art3 ? { weight: 0.25 } : null); }
    if (V.mapMeas != null) t('map', '平均動脈圧', 'mmHg', V.mapMeas, 2, '高', '侵襲', V.sbp != null ? { weight: 2 } : null);
    if (V.hr != null) t('hr', '心拍数', '/分', V.hr, 1, '高', '非侵襲');
    if (V.sv != null) t('sv', '1 回拍出量（前に出る量）', 'mL', V.sv, 3, V.svRel, V.svSrc, V.svDisplayOnly ? { fit: false } : null);
    if (V.co != null) t('co', '心拍出量', 'L/分', V.co, 0.2, V.svRel, V.svSrc, { fit: V.sv == null && !V.svDisplayOnly });
    if (V.svLvot != null) t('svLvot', '左室流出路を通る 1 回拍出量（大動脈弁逆流の分を含む全体）', 'mL', V.svLvot, 3, '中', '非侵襲');
    if (V.edv != null) t('edv', '左室拡張末期容量', 'mL', V.edv, 5, '低', '非侵襲');
    if (V.esv != null) t('esv', '左室収縮末期容量', 'mL', V.esv, 5, '低', '非侵襲', { fit: !V.volConflict });
    if (V.ef != null) t('ef', '駆出率', '%', V.ef * 100, 3, '低', '非侵襲');
    // 非侵襲の推定（下大静脈の段階、E/e′）は、ありうる幅の中にあれば合っているとみなす（範囲つきの目標）
    // 下大静脈のいちばん低い段階（3 mmHg）と、E/e′ が 8 未満のときは、それより低い値を推定法で区別できないので、下には開いた範囲にする
    if (V.rap != null) t('rap', '右房圧', 'mmHg', V.rap, 1, V.rapRel, V.rapFrom, { fit: !V.rapPpvWarn, range: V.rapRange || null, openLow: !!V.rapRange && V.rap === 3 });
    if (V.lap != null) t('lap', '左房圧', 'mmHg', V.lap, 1.5, V.lapRel, V.lapFrom, { fit: !V.lapWeightCut, range: V.lapRange || null, openLow: !!V.lapRange });
    if (V.lvedp != null) t('lvedp', '左室拡張末期圧', 'mmHg', V.lvedp, 1.5, '高', '侵襲');
    // 仮定の目標：充満圧（左房圧・左室拡張末期圧）を合わせる入力が無いのに、拡張末期容量か弁逆流を合わせるときは、
    // 左房圧を「正常に近い値」（10 mmHg、範囲 6〜14）と仮定して弱い重みで置く。置かないと、容量や逆流量を満たすために
    // 充満圧だけが上がり、慢性の容量負荷（大きくて柔らかい左室）を急性の肺水腫並みの充満圧で表してしまう
    var lapFit = V.lap != null && !V.lapWeightCut;
    var regFit = !!((V.mr && V.mr.aim > 0) || (V.ar && V.ar.aim > 0));
    if (!lapFit && V.lvedp == null && (V.edv != null || regFit))
      t('lap', '左房圧（仮定）', 'mmHg', ASSUMED_LAP.value, ASSUMED_LAP.tol, '低', '仮定',
        { range: ASSUMED_LAP.range.slice(), aim: ASSUMED_LAP.aim, assumed: true, weight: ASSUMED_LAP.weight, why: V.edv != null ? (regFit ? 'edvReg' : 'edv') : 'reg' });
    // 左房圧を仮定で置くときは、右房圧の入力（中心静脈圧・下大静脈）も無ければ、右房圧も正常に近い値（5 mmHg、範囲 0〜8）と仮定する。
    // 置かないと、大きな 1 回拍出量を基準の大きさの右室で送り出すために右房圧だけが上がる（若い長身の運動選手様の例で 14 mmHg）
    // 容量の入力が無く逆流だけを合わせるときは、左室拡張末期圧も同じ範囲と仮定する（慢性の代償された逆流の像。
    // これが無いと、左室の拡張期の硬さを決める目標が無い）
    if (!lapFit && V.lvedp == null && V.edv == null && regFit && !opts0.noEdp)
      t('lvedp', '左室拡張末期圧（仮定）', 'mmHg', ASSUMED_LAP.value, ASSUMED_LAP.tol, '低', '仮定',
        { range: ASSUMED_LAP.range.slice(), aim: ASSUMED_LAP.aim, assumed: true, weight: ASSUMED_LAP.weight });
    var rapFit = V.rap != null && !V.rapPpvWarn;
    if (!lapFit && V.lvedp == null && (V.edv != null || regFit) && !rapFit && !opts0.noRap)
      t('rap', '右房圧（仮定）', 'mmHg', ASSUMED_RAP.value, ASSUMED_RAP.tol, '低', '仮定',
        { range: ASSUMED_RAP.range.slice(), aim: ASSUMED_RAP.aim, assumed: true, weight: ASSUMED_RAP.weight });
    if (V.paSys != null && V.trGrad == null) t('paSys', '肺動脈収縮期圧', 'mmHg', V.paSys, 3, V.paSysRel, V.paSysFrom);
    // 三尖弁逆流からの推定では、測っているのは右室と右房の収縮期の圧較差（4 × 流速²）。推定した右房圧の誤差を混ぜないよう、圧較差そのものを目標にする
    if (V.trGrad != null) t('trGrad', '右室と右房の収縮期の圧較差（4 × 三尖弁逆流速度²）', 'mmHg', V.trGrad, 4, V.paSysRel, V.paSysFrom);
    if (V.paDia != null) t('paDia', '肺動脈拡張期圧', 'mmHg', V.paDia, 3, '高', '侵襲');
    if (V.paMean != null) t('paMean', '平均肺動脈圧', 'mmHg', V.paMean, 2, '高', '侵襲');
    if (V.avGrad != null) t('avGrad', '大動脈弁の平均圧較差', 'mmHg', V.avGrad, 3, '中', '非侵襲');
    if (V.ava != null) t('ava', '大動脈弁口面積', 'cm²', V.ava, 0.1, '中', '非侵襲', { fit: V.avGrad == null });
    if (V.mvGrad != null) t('mvGrad', '僧帽弁の平均圧較差', 'mmHg', V.mvGrad, 1, '中', '非侵襲');
    if (V.mr) t('mrRvol', '僧帽弁逆流の逆流量', 'mL', V.mr.aim, 5, V.mr.range ? '低' : '中', '非侵襲', { range: V.mr.range });
    if (V.ar) t('arRvol', '大動脈弁逆流の逆流量', 'mL', V.ar.aim, 5, V.ar.range ? '低' : '中', '非侵襲', { range: V.ar.range });
    if (V.svo2 != null) t('svo2', '混合静脈血酸素飽和度', '%', V.svo2, 2, '高', '侵襲', { fit: false });
    // 逆流率（比較のみ）。入力の側は、容量とドプラから計算できるときだけ値を出す（無ければ「—」）
    if (V.mr && V.mr.aim > 0) t('mrRf', '僧帽弁逆流の逆流率（逆流量 ÷ 左室の全部の 1 回拍出量）', '%', V.mrRfIn != null ? V.mrRfIn : null, 5, '低', V.mrRfIn != null ? '推定' : null, { fit: false });
    if (V.ar && V.ar.aim > 0) t('arRf', '大動脈弁逆流の逆流率（逆流量 ÷ 流出路を通る 1 回拍出量）', '%', V.arRfIn != null ? V.arRfIn : null, 5, '低', V.arRfIn != null ? '推定' : null, { fit: false });
    // 範囲つきの目標は、範囲の中に入ったときだけ「合った」とする（第 5 回の修正 M6）。合わせ込みは範囲の端ではなく内側を狙う
    // （仮定の目標と同じ仕組み。端を狙うと計算の揺らぎで範囲をわずかに出る）。内側の余裕は 許容幅 と 範囲の幅の 1 割 の小さいほう。
    // 下に開いた範囲（「これより低い値は区別できない」）の下側は狭めない
    T.forEach(function (tg) {
      if (!tg.range || tg.aim) return;
      var lo = rangeLo(tg), hi = rangeHi(tg), w = 0.2 * (hi - lo), t2 = 2 * tg.tolerance;
      // 内側の余裕は、許容幅の 2 倍・範囲の幅の 2 割・範囲の端から目標の点までの距離、のいちばん小さいもの。
      // 端のすぐ内側を狙うと範囲のきわで止まりやすく（心房細動＋僧帽弁逆流の例で右房圧 9.9）、
      // 広い範囲（高度の逆流量 60〜200 mL など）で深く狙うと代表値から離れるため
      tg.aim = [tg.openLow ? lo : lo + Math.min(t2, w, Math.max(tg.target - lo, 0)), hi - Math.min(t2, w, Math.max(hi - tg.target, 0))];
    });
    // 入力（推定）の範囲つきの目標は、重みを 4 倍にする。範囲の中では差が 0 なので、ほかの目標の合わせ方は変わらず、
    // 範囲の外に出たときだけ強く効く。1 倍では、高度の僧帽弁逆流＋下大静脈 8（5〜10）の例で右房圧が 4.8 に残り、
    // 8 倍では心房細動の例で容量が外れた（lab の記録 patient-fix5）。仮定の目標の重み（0.2）は変えない
    // 下に開いた範囲（「これより低い値は推定法で区別できない」）は、下限 0 mmHg を下回る例（重い循環血液量減少）で
    // 右室の性質まで引きずられるので、倍率をかけない
    T.forEach(function (tg) { if (tg.range && tg.fit && !tg.assumed && !tg.openLow) tg.weight *= 4; });
    return T;
  }
  function tfind(T, key) { for (var i = 0; i < T.length; i++) if (T[i].key === key && T[i].fit) return T[i]; return null; }
  function tget(T, key) { var tg = tfind(T, key); return tg ? tg.target : null; }
  // 目標との差を許容幅で割った値。範囲つきの目標は、範囲の外に出た分だけを差とする（連続な形にして最小二乗で扱えるように）
  // 範囲の下端と上端。openLow は「これより低い値は推定法で区別できない」（下大静脈のいちばん低い段階など）
  // 下に開いた範囲でも、圧の下限は 0 mmHg にする（負の右房圧・左房圧を「範囲の中」としないため）
  function rangeLo(tg) { return tg.openLow ? 0 : Math.min(tg.range[0], tg.target); }
  function rangeHi(tg) { return Math.max(tg.range[1], tg.target); }
  // aimed：合わせ込みの評価に使うとき。仮定の目標は、判定の範囲（6〜14 など）より 1 mmHg 内側（aim）を評価の範囲にして、
  // 仕上げで端にはりつかないようにする（「合った」の判定は表示の範囲のまま）
  function tdev(tg, m, aimed) {
    if (!isNum(m)) return 10;
    if (tg.range) {
      var lo = rangeLo(tg), hi = rangeHi(tg);
      if (aimed && tg.aim) { lo = tg.aim[0]; hi = tg.aim[1]; }
      return m < lo ? (m - lo) / tg.tolerance : m > hi ? (m - hi) / tg.tolerance : 0;
    }
    return (m - tg.target) / tg.tolerance;
  }
  function tok(tg, m) {
    if (!isNum(m)) return false;
    // 範囲つきの目標は、範囲の中に入ったときだけ合格（第 5 回の修正 M6。前は範囲の外へ許容幅まではみ出しても合格にしていた）。
    // 表に出す値（0.1 刻み）で範囲の端に乗るものは中とみなす
    if (tg.range) return m >= rangeLo(tg) - 0.05 && m <= rangeHi(tg) + 0.05;
    return Math.abs(m - tg.target) <= tg.tolerance;
  }

  // ------------------------------------------------------------------ 合わせ込み
  var PINFO = {
    hr: ['心拍数', '/分'], eesLv: ['左室の収縮末期エラスタンス（end-systolic elastance：Ees）', 'mmHg/mL'],
    stiffLv: ['左室の拡張期の硬さ（基準に対する倍率）', '倍'], aRv: ['右室の拡張期の係数 a', 'mmHg'], eesRv: ['右室の収縮末期エラスタンス（右室の収縮性）', 'mmHg/mL'],
    ras: ['体血管抵抗（細動脈の抵抗）', 'mmHg·秒/mL'], cas: ['動脈コンプライアンス', 'mL/mmHg'],
    rap: ['肺血管抵抗（肺細動脈の抵抗）', 'mmHg·秒/mL'], cap: ['肺動脈のコンプライアンス', 'mL/mmHg'],
    vu: ['無負荷血液量', 'mL'], as: ['大動脈弁狭窄のつまみ', '0〜1'], ms: ['僧帽弁狭窄のつまみ', '0〜1'],
    mr: ['僧帽弁逆流のつまみ', '0〜2.5'], ar: ['大動脈弁逆流のつまみ', '0〜2.5'], cl: ['肺のコンプライアンス', 'mL/cmH₂O']
  };
  function now() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }

  /* 小分けに進める合わせ込み。step() を 1 回呼ぶと、計算の上の 6 秒ぶんか、時計の上の 40 ミリ秒ぶんの
   * どちらか早いほうまで進む（40 ミリ秒で区切っても、最後まで回せば一括と同じ結果になる）。
   * opts：{ onProgress(割合, 文言), signal（aborted で中止）, maxIter（既定 12。残った差は最小二乗の仕上げで詰める）,
   *         secondsPerStep（step() 1 回で進める計算の上の時間。既定 6 秒）,
   *         msPerStep（step() 1 回に使う時計の上の時間の上限。既定 40 ミリ秒） } */
  function fitJob(inputs, opts) {
    opts = opts || {};
    var job = { progress: 0, done: false, result: null, error: null, step: null };
    var st = { phase: 'init', it: 0, ms: 0 };
    var BPS = opts.secondsPerStep || 6;      // step() 1 回で進める計算の上の時間（秒）
    var MSPS = opts.msPerStep || 40;         // step() 1 回に使う時計の上の時間の上限（ミリ秒）
    var MAXIT = opts.maxIter || 12;

    function report(r, text) {
      job.progress = r;
      if (opts.onProgress) { try { opts.onProgress(r, text); } catch (err) { /* 画面側の誤りで計算を止めない */ } }
    }

    function init() {
      var d = derive(inputs), V = d.values, sc = scale(inputs), p = sc.params, base = copy(p);
      var T = buildTargets(d, { noRap: !!opts._noRap, noEdp: !!opts._noEdp });
      var has = function (k) { return tget(T, k) != null; };
      var preL = has('lap') || has('lvedp') || has('edv');
      var lapTg = tfind(T, 'lap'), assumedLap = !!(lapTg && lapTg.assumed);
      st.assumedLap = assumedLap;
      var edpTg = tfind(T, 'lvedp'), assumedEdp = !!(edpTg && edpTg.assumed);
      st.assumedEdp = assumedEdp;
      var diaFree = (has('edv') && (has('lap') || has('lvedp'))) || assumedEdp;
      var rapTg = tfind(T, 'rap'), assumedRap = !!(rapTg && rapTg.assumed);
      st.assumedRap = assumedRap;
      var free = {
        ras: has('sbp') || has('map'), cas: has('sbp'),
        eesLv: has('esv') || has('ef') || ((has('sv') || has('co') || has('svLvot')) && preL),
        // 左室の拡張期の硬さ（指数の倍率）。仮定の目標のときも同じつまみを使う（候補の比較は docs/ARCHITECTURE.md の「数値から始める」の節）
        stiffLv: diaFree,
        vol: has('rap') || preL || has('sv') || has('co') || has('svLvot'),
        // 右室の収縮性。右房圧が下大静脈の 3 段階からの推定なら範囲つきの目標なので、範囲を出るときだけ動く
        eesRv: has('rap') && preL && !assumedRap,
        // 右房圧を仮定で置いたときは、右室の拡張期の圧容積関係を右へ動かす（左室と同じ考え方。係数 a を下げる）
        aRv: assumedRap,
        rap: has('paMean') || has('paSys') || has('trGrad'), cap: has('paSys') && has('paDia'),
        as: has('avGrad') || has('ava'), ms: has('mvGrad'),
        mr: has('mrRvol') && V.mr.aim > 0, ar: has('arRvol') && V.ar.aim > 0
      };
      // 直接決めるもの
      if (V.hr != null) p.hr = V.hr;
      if (V.rhythm) p.rhythm = V.rhythm;
      if (V.vent === 'ppv' || V.vent === 'spont') {
        p.vent = V.vent;
        if (V.peep != null) p.peepCm = V.peep;
        if (V.vent === 'ppv') { if (V.vt != null) p.vt = V.vt; if (V.rr != null) p.rr = V.rr; }
        else { if (V.vt != null) p.vt = V.vt; if (V.rr != null) p.rr = V.rr; }
      }
      var clNote = null;
      if (V.crs != null && V.vent === 'ppv') {
        if (V.crs < p.ccw * 0.95) { p.cl = 1 / (1 / V.crs - 1 / p.ccw); clNote = 'ok'; }
        else clNote = 'tooHigh';
      }
      p.as = free.as ? 0.5 : 0; p.ms = free.ms ? 0.5 : 0;
      p.mr = free.mr ? 0.3 : 0; p.ar = free.ar ? 0.3 : 0; p.tr = 0;
      // 式からの初期値
      var bnd = {
        eesLv: [0.15 * base.eesLv, 4 * base.eesLv], stiffLv: [0.3, 5], aRv: [0.1 * base.aRv, 3 * base.aRv], eesRv: [0.15 * base.eesRv, 5 * base.eesRv],
        ras: [0.15 * base.ras, 6 * base.ras], cas: [0.2 * base.cas, 5 * base.cas], rap: [0.3 * base.rap, 20 * base.rap],
        cap: [0.15 * base.cap, 5 * base.cap], vu: [0.35 * base.tbv, base.tbv - 400 * sc.k],
        // 逆流は 60〜80 mL の入力に合わせられるよう 2.5 まで（第 5 回の修正 F5。1 では頭打ちになった）
        as: [0.02, 1], ms: [0.02, 1], mr: [0.01, 2.5], ar: [0.01, 2.5]
      };
      if (free.eesLv && V.eesLvInit) p.eesLv = clamp(V.eesLvInit, bnd.eesLv[0], bnd.eesLv[1]);
      if (free.ras && V.map != null && V.rap != null && V.co != null && V.co > 0.5) p.ras = clamp((V.map - V.rap) / (V.co / LPM) - p.rvs, bnd.ras[0], bnd.ras[1]);
      if (free.cas && V.sv != null && V.sbp != null) p.cas = clamp(V.sv / (V.sbp - V.dbp), bnd.cas[0], bnd.cas[1]);
      if (free.rap && V.paMean != null && V.lap != null && V.co != null && V.paMean > V.lap + 1) p.rap = clamp((V.paMean - V.lap) / (V.co / LPM) - p.rvp, bnd.rap[0], bnd.rap[1]);
      var sim = new Sim(p);
      // 弁の圧較差を測るときは 1 拍ぶんの時系列が要る（測る拍の頭から記録が要るので、最初から入れておく）
      sim.trace = has('avGrad') || has('ava') || has('mvGrad');
      st.d = d; st.V = V; st.sc = sc; st.base = base; st.T = T; st.free = free; st.bnd = bnd; st.sim = sim; st.clNote = clNote;
      st.needWave = has('avGrad') || has('ava') || has('mvGrad');
      st.needAva = has('ava');
      st.runner = new Runner(sim);
      // 最初は基準の状態から定常まで進める。心房細動は拍の間隔がばらつき、流量の変化で落ち着きを判定しにくいので 24 拍以上の最初の周期の切れ目で区切る（残りの動きは反復が吸収する）
      st.runner.startSettle(st.V.rhythm === 'af' ? 24 : 150, stol(st.V.rhythm === 'af' ? 0.01 : 0.002));
      st.phase = 'settle'; st.best = null; st.noGain = 0; st.hits = {};
      st.history = [];
      st.aaKeys = aaKeys(); st.aa = { X: [], G: [], F: [], lastS: null, used: 0, restarts: 0 };
    }

    // 重みつきの差（√重み × 差 ÷ 許容幅）の並び。二乗和が合わせ込みの評価になる
    function resid(M) {
      var r = [];
      st.T.forEach(function (tg) { if (tg.fit) r.push(Math.sqrt(tg.weight) * tdev(tg, M[tg.key], true)); });
      return r;
    }
    function score(M) {
      var s = 0, worst = 0, okAll = true;
      st.T.forEach(function (tg) {
        if (!tg.fit) return;
        var m = M[tg.key], dd = tdev(tg, m), da = tdev(tg, m, true);
        s += tg.weight * da * da;
        if (Math.abs(tg.aim ? da : dd) > worst) worst = Math.abs(tg.aim ? da : dd);
        if (!tok(tg, m)) okAll = false;
      });
      return { s: s, worst: worst, ok: okAll };
    }

    function bound(key, x) {
      var b = st.bnd[key];
      if (!b) return x;
      if (x <= b[0]) { st.hits[key] = 'lo'; return b[0]; }
      if (x >= b[1]) { st.hits[key] = 'hi'; return b[1]; }
      delete st.hits[key];
      return x;
    }
    function lim(f, lo, hi) { return isNum(f) ? clamp(f, lo, hi) : 1; }

    // 生理学的な関係を使って、全部のパラメータを同時に直す（1 回の測定から）
    function update(M) {
      var T = st.T, P = st.sim.p, F = st.free, e = st.sim.e, u = {};
      // 範囲つきの目標は、モデルの値が範囲の中なら、その値をそのまま目標とみなす（動かさない）
      var g = function (k) {
        var tg = tfind(T, k);
        if (!tg && k === 'paSys' && tfind(T, 'trGrad')) return tfind(T, 'trGrad').target + M.rap;
        if (!tg) return null;
        // 範囲の外に出たときは、端ではなく範囲の代表値（目標の点）を行き先にする。
        // 端や端のすぐ内側を狙うと、1 回の直しが行き過ぎたり足りなかったりして、範囲のきわで止まりやすい
        if (tg.range && isNum(M[k])) return M[k] >= rangeLo(tg) && M[k] <= rangeHi(tg) ? M[k] : clamp(M[k], tg.aim[0], tg.aim[1]);
        return tg.target;
      };
      var hrM = M.hr;
      // 心拍数（心房細動では平均の拍数を合わせる）
      if (g('hr') != null && Math.abs(hrM - g('hr')) > 0.3) u.hr = clamp(P.hr * g('hr') / hrM, 20, 220);
      var hrG = g('hr') != null ? g('hr') : hrM;
      var coG = g('sv') != null ? g('sv') * hrG / 1000 : g('co') != null ? g('co') :
        g('svLvot') != null ? Math.max(g('svLvot') - (M.svLvot - M.sv), 1) * hrG / 1000 : M.co;
      var hasFlowT = g('sv') != null || g('co') != null || g('svLvot') != null;
      var rapG = g('rap') != null ? g('rap') : M.rap;
      var v0 = P.v0Lv, bL = P.bLv * P.stiffLv, xL = Math.max(M.edv - v0, 1);
      var slopeL = P.aLv * bL * Math.exp(bL * xL);
      var lapG = M.lap, lapT = tfind(T, 'lap'), lapInside = false;
      if (g('lap') != null) {
        lapG = g('lap');
        // 範囲つき（E/e′ からの推定）で範囲の中にあるときは、拡張末期容量の目標から左房圧の行き先を決める
        // （拡張期の硬さは基準のまま、容量が合う充満圧を探す。範囲を出る分だけ硬さが受け持つ）
        if (lapT.range && g('edv') != null && g('lvedp') == null) {
          var lapE = M.lap + slopeL * (g('edv') - M.edv) * 0.8;
          lapG = clamp(lapE, rangeLo(lapT), rangeHi(lapT));
          lapInside = lapG === lapE;
          // 仮定の目標は、範囲の端ではなく少し内側（aim）を狙う（端を狙うと、計算の揺らぎで範囲をわずかに出る）
          if (!lapInside && lapT.aim) lapG = clamp(lapE, lapT.aim[0], lapT.aim[1]);      // 幅の中に収まる：硬さは動かさない（容量は血液量が合わせる）
        }
      }
      else if (g('lvedp') != null) lapG = M.lap + (g('lvedp') - M.lvedp);
      // 仮定の目標（範囲つき）で範囲の外にいるときは、端ではなく少し内側を狙う
      if (lapT && lapT.assumed && !(lapT.range && g('edv') != null) && (M.lap < rangeLo(lapT) || M.lap > rangeHi(lapT))) lapG = clamp(M.lap, lapT.aim[0], lapT.aim[1]);
      else if (g('edv') != null && !F.stiffLv) lapG = M.lap + slopeL * (g('edv') - M.edv) * 0.8;
      // 体血管抵抗と動脈コンプライアンス
      if (F.ras) {
        var mapG = g('map');
        if (mapG == null) { var ff = (M.map - M.dbp) / Math.max(M.sbp - M.dbp, 1); mapG = g('dbp') + ff * (g('sbp') - g('dbp')); }
        var fl = hasFlowT ? M.flow / Math.max(coG, 0.3) : 1;
        u.ras = bound('ras', P.ras * lim((mapG - M.pvs) / Math.max(M.map - M.pvs, 5) * fl, 0.5, 2));
      }
      if (F.cas) u.cas = bound('cas', P.cas * lim(Math.pow((M.sbp - M.dbp) / Math.max(g('sbp') - g('dbp'), 3), 0.9), 0.5, 2));
      // 左室の収縮
      if (F.eesLv) {
        var esvG = null;
        if (g('esv') != null) esvG = g('esv');
        else if (g('ef') != null) esvG = (g('edv') != null ? g('edv') : M.edv) * (1 - g('ef') / 100);
        else if (g('svLvot') != null) esvG = M.edv - (g('svLvot') + (M.svTotal - M.svLvot));
        else if (g('sv') != null || g('co') != null) esvG = M.edv - (coG * 1000 / hrM + (M.svTotal - M.sv));
        if (esvG != null) u.eesLv = bound('eesLv', P.eesLv * lim((M.esv - v0) / Math.max(esvG - v0, 3), 0.5, 2));
      }
      // 左室の拡張期の硬さ：目標の拡張末期容量で、目標の充満圧になるように
      var edpT = tfind(T, 'lvedp');
      var edpOut = edpT && edpT.assumed && (M.lvedp < rangeLo(edpT) || M.lvedp > rangeHi(edpT));
      if (F.stiffLv && !lapInside && (g('edv') != null || edpOut)) {
        var pass = P.aLv * (Math.exp(bL * xL) - 1), ext = M.lvedp - pass;
        var edpG = edpT && edpT.assumed ? clamp(M.lvedp, edpT.aim[0], edpT.aim[1]) : g('lvedp') != null ? g('lvedp') : M.lvedp + (lapG - M.lap);
        var xg = (g('edv') != null ? g('edv') : M.edv) - v0, arg = (edpG - ext) / P.aLv + 1;
        if (arg > 1.0001 && xg > 5) u.stiffLv = bound('stiffLv', clamp(Math.log(arg) / (P.bLv * xg), P.stiffLv * 0.5, P.stiffLv * 2));
      }
      // 右室の収縮性：右房圧が目標になるように（左側の充満は血液量が受け持つ）
      // 下に開いた範囲（下大静脈のいちばん低い段階）の下限 0 mmHg を下回っただけのときは、右室の収縮性では受け持たない
      // （循環血液量の不足を右室の性質で吸収しないように。血液量が受け持つ）
      var rapTe = tfind(T, 'rap'), rapFloorOnly = rapTe && rapTe.openLow && M.rap < 0;
      if (F.eesRv && !rapFloorOnly) u.eesRv = bound('eesRv', P.eesRv * lim(Math.pow((M.rap + 4) / (rapG + 4), 1.5), 0.6, 1.6));
      if (F.aRv) {
        var rapT = tfind(T, 'rap');
        if (rapT && (M.rap < rangeLo(rapT) || M.rap > rangeHi(rapT))) {
          var rapAim = clamp(M.rap, rapT.aim[0], rapT.aim[1]);
          u.aRv = bound('aRv', P.aRv * lim((rapAim + 2) / Math.max(M.rap + 2, 0.5), 0.6, 1.6));
          rapG = rapAim;
        }
      }
      // 肺血管
      if (F.rap) {
        var pamG = g('paMean');
        if (pamG == null && g('paDia') != null) { var fp = (M.paMean - M.paDia) / Math.max(M.paSys - M.paDia, 1); pamG = g('paDia') + fp * (g('paSys') - g('paDia')); }
        var dpM = M.paMean - M.lap, f2;
        if (pamG != null) f2 = (pamG - lapG) / Math.max(dpM, 0.5) * (M.co / Math.max(coG, 0.3));
        else f2 = (g('paSys') - lapG) / Math.max(M.paSys - M.lap, 1) * (M.co / Math.max(coG, 0.3));
        u.rap = bound('rap', P.rap * lim(f2, 0.5, 2));
      }
      if (F.cap) u.cap = bound('cap', P.cap * lim(Math.pow((M.paSys - M.paDia) / Math.max(g('paSys') - g('paDia'), 2), 0.9), 0.5, 2));
      // 弁
      if (F.as) {
        if (g('avGrad') != null) u.as = bound('as', P.as * lim(Math.sqrt(Math.max(g('avGrad'), 0.5) / Math.max(M.avGrad, 0.5)), 0.6, 1.6));
        else if (M.ava) u.as = bound('as', P.as * lim(M.ava / g('ava'), 0.6, 1.6));
      }
      if (F.ms) u.ms = bound('ms', P.ms * lim(Math.sqrt(Math.max(g('mvGrad'), 0.3) / Math.max(M.mvGrad, 0.3)), 0.6, 1.6));
      if (F.mr) u.mr = bound('mr', P.mr * lim(g('mrRvol') / Math.max(M.mrRvol, 1), 0.5, 2));
      if (F.ar) u.ar = bound('ar', P.ar * lim(g('arRvol') / Math.max(M.arRvol, 1), 0.5, 2));
      // 血液量：静脈還流平面の式から、目標の右房圧・左房圧・流量に必要な負荷血液量を逆算
      if (F.vol) {
        var c = Eq.coefficients(e, M.cycle), raf = Eq.raPosFn(M.cycle);
        var need = c.Cs * raf(rapG) + c.Cp * (lapG - M.pit) + (coG / LPM) * c.W + M.vHeart;
        var dv = clamp(need - st.sim.totalVolume(), -800 * st.sc.k, 800 * st.sc.k);
        u.vu = bound('vu', P.vu - dv);
      }
      for (var k in u) st.sim.p[k] = u[k];
      return u;
    }

    function finishIter(M) {
      var sc = score(M);
      var rT = tfind(st.T, 'rap');
      if (rT && rT.assumed && isNum(M.rap)) st.rapOut = st.rapOut || M.rap < rangeLo(rT) || M.rap > rangeHi(rT);
      st.history.push({ it: st.it, worst: sc.worst });
      if (opts._trace) opts._trace({ it: st.it, M: M, p: copy(st.sim.p), sc: sc, T: st.T });   // 検査用
      // 「良くなった」は差の二乗和が 1 割以上下がったときだけ数える（わずかな改善が 3 回続くだけなら、
      // 反復は頭打ちとみなして、最小二乗の仕上げに進む）
      var gain = !st.best || sc.s < st.best.s * 0.9 - 1e-6;
      if (!st.best || sc.s < st.best.s - 1e-9) st.best = { s: sc.s, worst: sc.worst, ok: sc.ok, p: copy(st.sim.p), it: st.it };
      if (gain) st.noGain = 0; else st.noGain++;
      st.it++;
      // 合わせた項目がすべて許容幅の半分以内に入れば終わる（最後の確かめで少し動いても許容幅に収まるように半分にしている）
      var conv = sc.ok && sc.worst <= 0.5;
      // 心房細動では 1 回の反復に 50 拍前後の計算が要る（心拍数 120 で 0.4 秒前後）。いちばん良い状態が全項目許容幅に入っていて、
      // 1 割以上の改善が 1 回でも止まったら、そこで反復を終える（最後の確かめは、測る拍の並びが同じなので動きが小さい）
      // 心房細動では、改善が止まっても 5 回までは反復を続ける（反復は仕上げの最小二乗より 1 回あたりがずっと安い）
      var stall = st.V.rhythm === 'af' && st.best.ok && st.noGain >= 1;
      if (conv || stall || st.it >= MAXIT || st.noGain >= (st.V.rhythm === 'af' ? 5 : 3)) {
        // いちばん良かったパラメータに戻す。許容幅を外れた項目が残っていれば、最小二乗の仕上げに進む
        var bp = st.best.p;
        for (var key in bp) st.sim.p[key] = bp[key];
        var pk = polishKeys();
        // 許容幅を外れた項目があるか、反復が止まった時点で許容幅の 3/4 を超えるずれが残っていれば仕上げる。
        // ただし心房細動では、1 回の定常計算に 32 拍の測定が要って時間がかかる（徐脈では 1 回 0.5 秒前後）ので、
        // 全項目が許容幅に入っていれば仕上げない（測る拍の並びが毎回同じなので、最後の確かめでの動きは小さい）
        var polNeed = st.V.rhythm === 'af' ? !st.best.ok : (!st.best.ok || st.best.worst > 0.75);
        if (polNeed && pk.length) {
          st.pol = { keys: pk, round: 0, lambda: 1e-2, evals: 0 };
          st.runner.startSettle(st.V.rhythm === 'af' ? 24 : 60, stol(st.V.rhythm === 'af' ? 0.01 : 0.001));
          st.phase = 'polBase';
          return;
        }
        startVerify();
        return;
      }
      // 心房細動：測定に使った複製（いまのパラメータで 1 周期ぶん進んだ状態）を本体として引き継ぎ、
      // パラメータを直したら、落ち着かせる段を挟まずにそのまま次の測定に入る（1 回の反復の拍数が半分になる）。
      // 測る窓には直した直後の動きが少し入るが、反復が収まるほどパラメータの変化は小さくなり、
      // 最後の確かめでは改めて定常まで進めてから測るので、結果の判定には影響しない
      var afCarry = st.V.rhythm === 'af' && st.runner.msim && st.runner.aligned;
      if (afCarry) { st.sim = st.runner.msim; st.runner = new Runner(st.sim); st.runner.aligned = true; }
      var zx = aaVec(st.sim.p);
      update(M);
      if (!opts._noAA) accelerate(zx, aaVec(st.sim.p), sc.s);
      if (afCarry) { st.runner.startMeasure(st.needWave, nCyc(), true); st.phase = 'measure'; return; }
      // 反復の途中は前の状態から続けるので、周期平均の流量の変化が 1 回でも小さくなれば次の測定に進む
      // （最後の確かめは 3 回続けて小さくなるまで進める）
      st.runner.startSettle(st.V.rhythm === 'af' ? 8 : 40, stol(st.V.rhythm === 'af' ? 0.01 : 0.002), 1);
      st.phase = 'settle';
    }
    function startVerify() {
      // いまの状態から続けて定常まで進めて測り直す
      // （定常状態は 1 つなので、画面が最初から計算しても同じ所に落ち着く。テストで確認）
      st.phase = 'verify';
      st.vsim = st.sim;
      // 弁口面積の入力があれば、最後の確かめだけは時系列を記録して、モデルの弁口面積（連続の式）を比較に出す
      // （平均圧較差を目標にしたときは、反復の途中では記録しない。速さのため）
      if (st.V.ava != null && !st.needWave) { st.needWave = true; st.sim.trace = true; }
      st.runner.startSettle(st.V.rhythm === 'af' ? 24 : 60, stol(st.V.rhythm === 'af' ? 0.01 : 0.001));
    }
    /* 平均する周期の数。心房細動では 32 拍にいちばん近い周期の数（1 周期が 8 拍の版なら 4 周期、24 拍の版なら 1 周期）を平均する。
     * 測る拍の並びは毎回、種から始め直すので同じ（反復のあいだで拍の並びの違いによる揺れが出ない）。
     * 反復・仕上げ・最後の確かめで同じ長さにしているのは、拍の並びの違いで心拍数などの平均が 3% 前後ずれるため
     * （長さを変えると、途中で合わせた値と確かめの値が食い違う）。 */
    function nCyc() { return st.V.rhythm === 'af' ? { beats: 32 } : 1; }
    /* 心房細動の測る窓（24〜32 拍）は短いので、拍の間隔の並びの平均が、長く走らせたときの平均から 3% 前後ずれることがある
     * （間隔 ＝ 60 ÷ 心拍数 ×（1 ＋ ばらつき ×（2u − 1））、u は 0〜1 の一様乱数）。そのまま合わせると、画面で長く走らせたときの
     * 心拍数や心拍出量が目標から同じだけずれる。そこで、測る窓に入る u の平均が 0.5、分散が 1/12（一様分布の値）に近い種を、
     * 元の種から順に探して使う（拍の並びの「代表的な見本」を選ぶ。決まった手順なので、何度計算しても同じ種になる）。
     * 窓は、測定の複製を種から始め直した直後の L 拍（L ＝ 周期の数 × 1 周期の拍数）で、u の 1 番目から L 番目にあたる。 */
    function pickAfSeed() {
      var sim = st.sim, P0 = sim.p;
      if (typeof sim.reseed !== 'function' || typeof sim.rng !== 'function') return;     // 種から始め直す入口が無い版では何もしない
      var c0 = sim.cycle, cb = c0 && c0.beats > 0 ? c0.beats : 0;
      if (!cb) return;
      var nc = nCyc(), L = Math.max(1, Math.round(nc.beats / cb)) * cb;
      var keepA = sim.rngA, keepS = sim.rngSeed, base = (P0.seed >>> 0), best = null, k, i;
      for (k = 0; k < 20000; k++) {
        var sd = (base + k) >>> 0, sum = 0, sq = 0;
        sim.reseed(sd);
        for (i = 0; i < L; i++) { var u = sim.rng(); sum += u; sq += u * u; }
        var m = sum / L, v = sq / L - m * m;
        var sc = Math.abs(m - 0.5) / 0.002 + Math.abs(v * 12 - 1) / 0.1;
        if (!best || sc < best.sc) best = { sd: sd, sc: sc, m: m, v: v };
        if (Math.abs(m - 0.5) < 0.002 && Math.abs(v * 12 - 1) < 0.1) break;
      }
      sim.rngA = keepA; sim.rngSeed = keepS;
      P0.seed = best.sd;
      st.afSeed = { seed: best.sd, from: base, beats: L, mean: best.m, var12: best.v * 12 };
    }
    // 呼吸を入れると、心拍と呼吸の周期がそろわないため、呼吸 1 周期ごとの流量が 0.3〜0.5% ほど揺れる。
    // 落ち着いたかの判定をそれより厳しくすると、いつまでも落ち着かないので、0.5% までゆるめる
    function stol(x) { return (st.V.vent === 'ppv' || st.V.vent === 'spont') ? Math.max(x, 0.005) : x; }

    // ---------------- 最小二乗の仕上げ（Levenberg-Marquardt 法、傾きは数値微分）
    // 生理学的な更新の固定点は、入力どうしが完全には整合しないとき、重みつきの差の二乗和の最小に届かないことがある。
    // そこで、合わせるパラメータ（対数。無負荷血液量だけはそのまま）について、差の二乗和を直接小さくする。
    // 回数は評価の回数で決める（時間で打ち切らないので、どこで計算しても同じ結果になる）。
    function polishKeys() {
      var F = st.free, ks = [];
      ['ras', 'cas', 'eesLv', 'stiffLv', 'eesRv', 'aRv', 'rap', 'cap', 'as', 'ms', 'mr', 'ar'].forEach(function (k) { if (F[k]) ks.push(k); });
      // 右室の係数 a は、仮定の右房圧の範囲を出たときだけ動かす（範囲の中では差が 0 なので、仕上げでほかの目標のつじつま合わせに流されないように）
      if (F.aRv && !st.rapOut) ks.splice(ks.indexOf('aRv'), 1);
      if (F.vol) ks.push('vu');
      return ks;
    }
    // ---------------- 固定点の反復の加速（Anderson の加速法）
    // 生理学的な更新を G とすると、反復は z ← G(z)。パラメータどうしが絡むと（例：右室の収縮性と血液量）、
    // ゆっくりしか縮まない方向が残る。直近の数回の z と G(z) から、残差 G(z) − z が最も小さくなる組み合わせを
    // 最小二乗で求め、次の点を外挿する（追加の定常計算は要らない）。悪くなったら履歴を捨てて普通の反復に戻る。
    var AA_M = 3;
    function aaKeys() {
      var ks = polishKeys();
      if (tfind(st.T, 'hr')) ks.push('hr');
      return ks;
    }
    function aaVec(p) { return st.aaKeys.map(function (k) { return toZ(p, k); }); }
    function dot(a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
    function accelerate(x, g, s) {
      var A = st.aa, n = x.length, i, j;
      var f = g.map(function (gi, idx) { return gi - x[idx]; });
      if (A.lastS != null && s > A.lastS * 1.3 + 0.05) { A.X = []; A.G = []; A.F = []; A.restarts++; }
      A.lastS = s;
      A.X.push(x); A.G.push(g); A.F.push(f);
      if (A.F.length > AA_M + 1) { A.X.shift(); A.G.shift(); A.F.shift(); }
      var m = A.F.length - 1;
      if (m < 1 || !n) return;
      var dF = [], dG = [];
      for (j = 0; j < m; j++) {
        dF.push(f.map(function (v, idx) { return A.F[j + 1][idx] - A.F[j][idx]; }));
        dG.push(g.map(function (v, idx) { return A.G[j + 1][idx] - A.G[j][idx]; }));
      }
      var N = [], b = [], tr = 0;
      for (i = 0; i < m; i++) { N.push([]); for (j = 0; j < m; j++) N[i].push(dot(dF[i], dF[j])); b.push(dot(dF[i], f)); tr += N[i][i]; }
      for (i = 0; i < m; i++) N[i][i] += 1e-6 * tr + 1e-12;
      var gam = solve(N, b);
      if (!gam) return;
      var z = g.slice();
      for (j = 0; j < m; j++) for (i = 0; i < n; i++) z[i] -= gam[j] * dG[j][i];
      // 外挿の大きさを、普通の反復の 1 歩の 3 倍まで（対数で 0.5 まで）に抑える
      var dev = 0, fmax = 0;
      for (i = 0; i < n; i++) { dev = Math.max(dev, Math.abs(z[i] - g[i])); fmax = Math.max(fmax, Math.abs(f[i])); }
      var cap = Math.min(Math.max(3 * fmax, 0.02), 0.5);
      if (!(dev <= cap)) { if (!isFinite(dev)) return; for (i = 0; i < n; i++) z[i] = g[i] + (z[i] - g[i]) * cap / dev; }
      st.aaKeys.forEach(function (k, idx) {
        var val = fromZ(z[idx], k);
        if (k === 'hr') val = clamp(val, 20, 220);
        if (isNum(val)) st.sim.p[k] = val;
      });
      A.used++;
    }

    var VU_UNIT = 100;   // 無負荷血液量の変数の刻みの単位（mL。体格の比を掛ける）
    function toZ(p, k) { return k === 'vu' ? p.vu / (VU_UNIT * st.sc.k) : Math.log(p[k]); }
    function fromZ(z, k) {
      var x = k === 'vu' ? z * VU_UNIT * st.sc.k : Math.exp(z), b = st.bnd[k];
      return b ? clamp(x, b[0], b[1]) : x;
    }
    var POL_H = 0.04;                       // 数値微分の刻み（対数で約 4%、無負荷血液量は 4 mL × 体格の比）
    function polRounds() { return st.V.rhythm === 'af' ? 4 : 8; }    // 受け入れる歩の数の上限
    // short：心房細動の傾きを測るときだけ、1 周期の窓で測る（基準も同じ手順で測り直して差を取る）。
    // 傾きは歩の向きを決めるだけで、歩を受け入れるかは長い窓（いつもの測り方）で測った値で決めるので、結果の正しさは変わらない
    function startEval(pset, short) {
      var s = st.pol.base.copy();
      for (var k in pset) s.p[k] = pset[k];
      s.trace = st.needWave;
      st.pol.ev = { sim: s, runner: new Runner(s), measuring: false, pset: pset, short: !!short };
      st.pol.ev.runner.startSettle(st.V.rhythm === 'af' ? (short ? 8 : 24) : 60, stol(st.V.rhythm === 'af' ? 0.01 : 0.001), 1);
      st.pol.evals++;
    }
    // 評価を少し進める。終わったら測定の結果を返す
    function tickEval() {
      var ev = st.pol.ev;
      if (!ev.runner.tick(BPS, st.deadline)) return null;
      if (!ev.measuring) { ev.measuring = true; ev.runner.startMeasure(st.needWave, ev.short ? 1 : nCyc(), st.V.rhythm === 'af'); return null; }
      return ev.runner.result();
    }
    function startJacobian() {
      var pol = st.pol;
      pol.J = []; pol.j = 0; pol.jacs = (pol.jacs || 0) + 1; pol.broyden = false;
      // 心房細動では、傾きの基準も、各列と同じ手順（基準の複製から同じ拍数だけ進めて同じ窓で測る）で測り直す。
      // 拍の間隔がばらつくので、進め方が違うと基準と列の差に手順の違いが混ざり、傾きが狂う（1 周期が 24 拍の版では窓の長さは同じ）
      pol.short = st.V.rhythm === 'af'; pol.rJ = null;
      if (pol.short) { pol.j = -1; startEval({}, true); return; }     // 短い窓での基準を先に測る
      startJacCol();
    }
    function startJacCol() {
      var pol = st.pol, k = pol.keys[pol.j], ps = {};
      var z = toZ(pol.p, k), x1 = fromZ(z + POL_H, k);
      if (x1 === pol.p[k]) x1 = fromZ(z - POL_H, k);          // 上の端にいるときは下へ
      pol.hj = (k === 'vu' ? x1 / (VU_UNIT * st.sc.k) : Math.log(x1)) - z;
      ps[k] = x1;
      startEval(ps, pol.short);
    }
    function solve(A, b) {                  // 小さな連立一次方程式（部分ピボットのガウスの消去法）
      var n = b.length, M = A.map(function (row, i) { return row.concat([b[i]]); }), i, j, r;
      for (i = 0; i < n; i++) {
        var piv = i;
        for (r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
        if (Math.abs(M[piv][i]) < 1e-14) return null;
        var tmp = M[i]; M[i] = M[piv]; M[piv] = tmp;
        for (r = i + 1; r < n; r++) { var f = M[r][i] / M[i][i]; for (j = i; j <= n; j++) M[r][j] -= f * M[i][j]; }
      }
      var x = new Array(n);
      for (i = n - 1; i >= 0; i--) { var sum = M[i][n]; for (j = i + 1; j < n; j++) sum -= M[i][j] * x[j]; x[i] = sum / M[i][i]; }
      return x;
    }
    function startTrial() {
      var pol = st.pol, n = pol.keys.length, m = pol.r.length, A = [], g = [], i, j, q;
      for (i = 0; i < n; i++) {
        A.push([]); g.push(0);
        for (j = 0; j < n; j++) { var sum = 0; for (q = 0; q < m; q++) sum += pol.J[i][q] * pol.J[j][q]; A[i].push(sum); }
        for (q = 0; q < m; q++) g[i] -= pol.J[i][q] * pol.r[q];
      }
      // 減衰：Levenberg-Marquardt の λ に加え、感度の小さい（目標から決まらない）パラメータが
      // 計算の揺らぎで流されないよう、対角の最大値の 1% を足す
      var dmax = 0;
      for (i = 0; i < n; i++) dmax = Math.max(dmax, A[i][i]);
      for (i = 0; i < n; i++) A[i][i] += pol.lambda * A[i][i] + 0.01 * dmax + 1e-9;
      var d = solve(A, g);
      if (!d) return false;
      var ps = {}, moved = false;
      pol.keys.forEach(function (k, idx) {
        var step = clamp(d[idx], -0.5, 0.5);
        var x = fromZ(toZ(pol.p, k) + step, k);
        if (Math.abs(x - pol.p[k]) > 1e-12 * Math.max(1, Math.abs(x))) moved = true;
        ps[k] = x;
      });
      // 心房細動の心拍数：測る拍の並びが毎回同じなので、測った心拍数 ÷ つまみの心拍数は一定（pol.hrK）。
      // 傾きの計算には入れず、試す歩ごとに、目標の心拍数になるつまみの値へ置く
      if (pol.hrSet != null && Math.abs(pol.hrSet - pol.p.hr) > 1e-9) { ps.hr = pol.hrSet; moved = true; }
      if (!moved) return false;
      pol.trials = (pol.trials || 0) + 1;
      startEval(ps);
      return true;
    }
    function polishDone() {
      var pol = st.pol;
      // いちばん良い状態（基準の複製）から確かめの段階へ
      st.sim = pol.base;
      for (var key in st.best.p) st.sim.p[key] = st.best.p[key];
      st.runner = new Runner(st.sim);
      st.polished = { rounds: pol.round, evals: pol.evals, s0: pol.s0, s1: st.best.s };
      st.pol = null;
      startVerify();
    }
    // 仕上げの段階を 1 歩進める
    function polishStep() {
      var pol = st.pol;
      if (st.phase === 'polBase') {
        if (!st.runner.tick(BPS, st.deadline)) return;
        if (!pol.measuring) { pol.measuring = true; st.runner.startMeasure(st.needWave, nCyc(), st.V.rhythm === 'af'); return; }
        var M0 = st.runner.result();
        pol.base = st.sim;
        pol.p = copy(st.sim.p); pol.r = resid(M0);
        var sc0 = score(M0);
        pol.s = sc0.s; pol.s0 = st.best.s;
        var hrT = tget(st.T, 'hr');
        pol.hrSet = (st.V.rhythm === 'af' && hrT != null && M0.hr > 0) ? clamp(pol.p.hr * hrT / M0.hr, 20, 220) : null;
        // 測り直した値で「いちばん良い」を置き換える（以後の比較の基準をそろえる）
        st.best = { s: sc0.s, worst: sc0.worst, ok: sc0.ok, p: copy(st.sim.p), it: st.best.it };
        if (sc0.ok && sc0.worst <= 0.75) { polishDone(); return; }
        st.phase = 'polJac'; startJacobian();
        return;
      }
      var M = tickEval();
      if (!M) return;
      if (st.phase === 'polJac') {
        var rj = resid(M), col = [], r0 = pol.rJ || pol.r;
        if (pol.j === -1) { pol.rJ = rj; pol.j = 0; startJacCol(); return; }
        for (var q = 0; q < rj.length; q++) col.push((rj[q] - r0[q]) / pol.hj);
        pol.J.push(col);
        pol.j++;
        if (pol.j < pol.keys.length) { startJacCol(); return; }
        pol.tries = 0;
        st.phase = 'polTrial';
        if (!startTrial()) polishDone();
        return;
      }
      if (st.phase === 'polTrial') {
        var sc = score(M);
        if (opts._trace) opts._trace({ polish: true, evals: pol.evals, s: sc.s, base: pol.s, lambda: pol.lambda, sc: sc });
        if (sc.s < pol.s - 1e-6) {
          // よくなった：この状態を新しい基準にする。傾きは計算し直さず、Broyden の方法で 1 階の修正をする（計算の回数を減らすため）
          var rNew = resid(M), dz = pol.keys.map(function (k) { return toZ(pol.ev.sim.p, k) - toZ(pol.p, k); });
          var dd = 0, ii, qq;
          for (ii = 0; ii < dz.length; ii++) dd += dz[ii] * dz[ii];
          if (dd > 1e-12) {
            for (qq = 0; qq < rNew.length; qq++) {
              var pred = 0;
              for (ii = 0; ii < dz.length; ii++) pred += pol.J[ii][qq] * dz[ii];
              var corr = (rNew[qq] - pol.r[qq] - pred) / dd;
              for (ii = 0; ii < dz.length; ii++) pol.J[ii][qq] += corr * dz[ii];
            }
          }
          // 1 歩で 2% 未満しか下がらなければ、最小の近くに来たとみなして終える
          var small = sc.s > pol.s * 0.98;
          pol.lastGain = 1 - sc.s / pol.s;
          pol.base = pol.ev.sim; pol.p = copy(pol.ev.sim.p); pol.r = rNew; pol.s = sc.s; pol.broyden = true;
          st.best = { s: sc.s, worst: sc.worst, ok: sc.ok, p: copy(pol.ev.sim.p), it: st.best.it };
          pol.lambda = Math.max(pol.lambda / 3, 1e-4);
          pol.round++;
          if ((sc.ok && sc.worst <= 0.5) || small || pol.round >= polRounds() || (st.V.rhythm === 'af' && pol.trials >= 6)) { polishDone(); return; }
          pol.tries = 0;
          if (!startTrial()) polishDone();
          return;
        }
        pol.lambda *= 4; pol.tries++;
        // 心房細動は 1 回の定常計算が重い（0.3〜0.6 秒）ので、試す歩は 6 回まで、傾きの測り直しはしない
        var afPol = st.V.rhythm === 'af';
        if (pol.tries >= 3 || pol.trials >= (afPol ? 6 : 14) || !startTrial()) {
          // 修正した傾きで進めなくなったとき、まだ許容幅を外れた項目が残っていれば、1 回だけ傾きを測り直す
          if (!afPol && pol.broyden && pol.jacs < 2 && pol.round < polRounds() && !st.best.ok && pol.lastGain > 0.05) { pol.lambda = 1e-2; st.phase = 'polJac'; startJacobian(); }
          else polishDone();
        }
      }
    }
    function step() {
      if (job.done) return job;
      var t0 = now();
      /* 1 回の step() が長くなりすぎないように、時計の上の区切りを決める（第 3 回の修正 C4）。
       * 定常まで進める部分は、この時刻で切って続きを次の step() に回す（結果は一括と同じ）。
       * 既定は 40 ミリ秒（file:// では画面のスレッドで走るため。opts.msPerStep で変えられる）。 */
      // 区切りの判定から実際に戻るまでに少し進むので、4 ミリ秒手前で切る
      st.deadline = t0 + Math.max(5, MSPS - 4);
      try {
        if (opts.signal && opts.signal.aborted) {
          job.done = true; job.error = '中止しました'; job.result = { error: job.error, aborted: true, notice: NOTICE };
          return job;
        }
        if (st.phase === 'init') { init(); report(0.05, '入力から直接求める量を計算しました'); }
        else if (st.phase === 'settle') {
          if (st.runner.tick(BPS, st.deadline)) {
            if (st.it === 0 && st.needWave && !st.needAva) {
              // 計算部分が弁の平均圧較差を拍ごとに集計していれば、時系列の記録は要らない（速くなる）
              var lb = st.sim.lastBeat, va = lb && lb.valves;
              if (va && va.av && va.mv && isNum(va.av.meanGrad) && isNum(va.mv.meanGrad)) { st.needWave = false; st.sim.trace = false; }
            }
            if (st.it === 0 && st.V.rhythm === 'af') pickAfSeed();
            st.runner.startMeasure(st.needWave, nCyc(), st.V.rhythm === 'af'); st.phase = 'measure';
          }
        } else if (st.phase === 'measure') {
          if (st.runner.tick(BPS, st.deadline)) {
            var M = st.runner.result();
            finishIter(M);
            report(Math.min(0.7, 0.05 + 0.65 * st.it / MAXIT), '合わせ込み ' + st.it + ' 回目（最大のずれ：許容幅の ' + fx(st.history[st.history.length - 1].worst, 1) + ' 倍）');
          }
        } else if (st.phase === 'polBase' || st.phase === 'polJac' || st.phase === 'polTrial') {
          var ph0 = st.phase, ev0 = st.pol ? st.pol.evals : 0;
          polishStep();
          if (st.pol && (st.pol.evals !== ev0 || st.phase !== ph0)) {
            var tot = 2 * st.pol.keys.length + 14;
            report(Math.max(job.progress, Math.min(0.88, 0.7 + 0.18 * st.pol.evals / tot)), '残った差を最小二乗で詰めています（' + st.pol.evals + ' 回目の計算）');
          }
        } else if (st.phase === 'verify') {
          if (st.runner.tick(BPS, st.deadline)) { st.runner.startMeasure(st.needWave, nCyc(), st.V.rhythm === 'af'); st.phase = 'verifyMeasure'; report(0.9, '合わせた状態をもう一度定常まで進めて確かめています'); }
        } else if (st.phase === 'verifyMeasure') {
          if (st.runner.tick(BPS, st.deadline)) {
            var Mv = st.runner.result();
            st.ms += now() - t0; t0 = now();
            job.result = assemble(Mv);
            job.done = true;
            report(1, '終わりました');
          }
        }
      } catch (err) {
        job.done = true; job.error = String(err && err.message || err);
        job.result = { error: job.error, notice: NOTICE, warnings: [{ level: '警告', text: '計算の途中で問題が起きました：' + job.error }] };
      }
      st.ms += now() - t0;
      if (job.done && job.result) job.result.ms = Math.round(st.ms);
      return job;
    }

    // ------------------------------------------------ 結果をまとめる
    function assemble(M) {
      var V = st.V, T = st.T, F = st.free, P = copy(st.best.p), d = st.d, sc = st.sc, base = st.base;
      var o2in = { hb: V.hb != null ? V.hb : O2.DEFAULTS.hb, sao2: V.sao2 != null ? V.sao2 : O2.DEFAULTS.sao2, vo2: V.vo2 };
      var o2 = O2.compute(M.flow, o2in);
      M.svo2 = o2.svo2;
      P.mapSet = r1(M.map);
      if ('reflexSet' in Sim.DEFAULTS) P.reflexSet = r1(M.map);
      // 行の判定 status：'ok'（合った）・'ng'（合わない）・'split'（動脈ラインの収縮期・拡張期への振り分けの違い）・'ref'（比較のみ。合否を付けない）。
      // 比較のみの行（合わせ込みの目標にしていない行）は ok を null にする（第 5 回の修正 M6）
      var targets = T.map(function (tg) {
        var m = M[tg.key], ok = !tg.fit ? null : isNum(tg.target) ? tok(tg, m) : false;
        return { key: tg.key, label: tg.label, unit: tg.unit, target: rnd(tg.key, tg.target), reproduced: rnd(tg.key, m),
          diff: isNum(m) && isNum(tg.target) ? rnd(tg.key, m - tg.target) : null, tolerance: tg.tolerance, ok: ok,
          status: !tg.fit ? 'ref' : ok ? 'ok' : 'ng',
          weight: tg.fit ? tg.weight : 0, from: tg.from, fitted: tg.fit, range: tg.range || null, openLow: !!tg.openLow,
          assumed: !!tg.assumed, rangeLo: tg.range ? rnd(tg.key, rangeLo(tg)) : null, rangeHi: tg.range ? rnd(tg.key, rangeHi(tg)) : null,
          outside: tg.range && isNum(m) ? rnd(tg.key, m < rangeLo(tg) ? m - rangeLo(tg) : m > rangeHi(tg) ? m - rangeHi(tg) : 0) : null };
      });
      // 動脈ラインの収縮期・拡張期・平均がそろっているとき：脈圧の行を平均動脈圧の行のすぐ後ろに足す（第 5 回の修正 M1）。
      // 脈圧は合わせ込みの評価には入れていない（動脈コンプライアンスが収縮期と拡張期の差から合わせる）。判定の許容幅は 4 mmHg（収縮期・拡張期と同じ）
      var art = function (k) { return targets.filter(function (r) { return r.key === k && r.fitted; })[0] || null; };
      var aS = art('sbp'), aD = art('dbp'), aM = art('map'), aP = null, artSplit = false;
      if (aS && aD && aM) {
        var ppT = tget(T, 'sbp') - tget(T, 'dbp'), ppMv = M.sbp - M.dbp, ppOk = Math.abs(ppMv - ppT) <= 4;
        aP = { key: 'pp', label: '脈圧（収縮期 − 拡張期）', unit: 'mmHg', target: r1(ppT), reproduced: r1(ppMv), diff: r1(ppMv - ppT), tolerance: 4, ok: ppOk,
          status: ppOk ? 'ok' : 'ng', weight: 0, from: aS.from, fitted: true, derivedRow: true, range: null, openLow: false, assumed: false, rangeLo: null, rangeHi: null, outside: null };
        targets.splice(targets.indexOf(aM) + 1, 0, aP);
        // 平均と脈圧が許容幅に入り、入力の平均が収縮期と拡張期の間にある（入力が矛盾していない）ときは、
        // 収縮期・拡張期の外れを「振り分けの違い」（モデルの波形の形で決まる）として、合わない項目と分ける
        var mIn = tget(T, 'map'), inBetween = mIn > tget(T, 'dbp') && mIn < tget(T, 'sbp');
        if (aM.ok && aP.ok && inBetween && (!aS.ok || !aD.ok)) {
          artSplit = true;
          [aS, aD].forEach(function (r) { if (!r.ok) r.status = 'split'; });
        }
      }
      var warnings = [{ level: '注意', text: NOTICE }].concat(d.warnings);
      var notes = [sc.note], assumed = [];
      function A(key, label, text) { assumed.push({ key: key, label: label, text: text }); }
      var src = function (keys) { var s = []; keys.forEach(function (k) { d.items.forEach(function (it) { if (it.key === k) s = s.concat(it.sources); }); }); return s.filter(function (x, i, a) { return a.indexOf(x) === i; }); };
      var tIn = function (keys) { return T.filter(function (tg) { return tg.fit && keys.indexOf(tg.key) >= 0; }).map(function (tg) { return { label: tg.label + '（目標）', value: rnd(tg.key, tg.target), unit: tg.unit }; }); };
      var minRel = function (keys) { var r = '高'; T.forEach(function (tg) { if (tg.fit && keys.indexOf(tg.key) >= 0) { if (tg.rel === '低' || r === '低') r = '低'; else if (tg.rel === '中') r = '中'; } }); return r; };
      // measured：注釈に出す値を、つまみの値ではなく合わせた状態で測った値にするとき { value, text }
      function pnote(key, keys, method, formula, assumptions, rel, why, extraSrc, alts, measured) {
        var info = PINFO[key];
        var b0 = base[key] != null ? base[key] : Sim.DEFAULTS[key];
        // 基準値が 0 のつまみ（弁膜症）は「何倍」が意味を持たないので、基準値が 0 であることだけ書く
        var knob = (measured ? 'モデルのつまみ（' + key + '）は ' + fx(P[key], 3) + ' で、' : '') + (b0 ? '基準値（体格で拡大縮小）' + fx(b0, 3) + ' の ' + fx(P[key] / b0, 2) + ' 倍です。' : '基準値は 0（弁膜症なし）です。');
        var val = measured ? r2(measured.value) : key === 'stiffLv' ? r2(P[key]) : (Math.abs(P[key]) < 1 ? Math.round(P[key] * 1000) / 1000 : r2(P[key]));
        notes.push(note({ key: key, label: info[0], value: val, unit: info[1],
          method: method + '。' + (measured ? measured.text : '') + knob,
          formula: formula, inputsUsed: tIn(keys), assumptions: assumptions || [], reliability: rel || (minRel(keys) === '高' ? '中' : minRel(keys)),
          reliabilityWhy: why + (rel ? '' : '逆算なので、目標の確かさが高くても「中」までにしている。'),
          sources: (extraSrc || []).concat(src(keys.map(function (k) { return { sbp: 'bp', dbp: 'bp', edv: 'lvVol', esv: 'lvVol', mrRvol: 'mrReg', arRvol: 'arReg', trGrad: 'paSys', avGrad: 'as', ava: 'as', mvGrad: 'ms' }[k] || k; }))),
          alternatives: alts || [], from: 'モデルで逆算' }));
      }
      var MI = 'モデルで逆算（仮定が多い）。';
      // 収縮末期エラスタンスの注釈の値は、合わせた状態で測った収縮末期の圧と容量の傾き（心室全体として外から見える値）。
      // つまみの値は、計算部分の版によって心室の自由壁の値のことがあり、心室全体の値とは 1 割ほど違うため
      function esMeas(x, src, side) {
        if (!isNum(x) || x <= 0) return null;
        return { value: x, text: src === 'measured' ?
          '値は、合わせた状態で測った' + side + 'の収縮末期の点の傾き（経壁圧 ÷（収縮末期容量 − V0）。心室全体として外から見える値）です。' :
          '値は、合わせた状態で' + side + '全体として外から見える収縮末期エラスタンス（自由壁と心室中隔を合成した値。計算部分が拍ごとに出す値）です。' };
      }
      if (F.ras) pnote('ras', ['sbp', 'dbp', 'map', 'sv', 'co', 'svLvot'], MI + '平均動脈圧（収縮期と拡張期の目標と、モデルの波形の形から）と流量が目標になるように、細動脈の抵抗を直しました',
        '新しい抵抗 ＝ いまの抵抗 ×（目標の圧の落差 ÷ モデルの圧の落差）×（モデルの流量 ÷ 目標の流量）を繰り返す', ['モデルの体血管抵抗は細動脈・大動脈起始部・静脈の 3 つの直列で、ここで直すのは細動脈の分。'], null,
        '血圧と流量の目標の確かさで決まる。', [], [{ label: 'モデルの体血管抵抗（全体）', value: r0((M.map - M.rap) / Math.max(M.flow, 0.1) * 80), unit: 'dyn·秒/cm⁵', method: '(平均動脈圧 − 右房圧) ÷ 流量 × 80（この式の出典は確認できていない：慣用の式）', sources: [] }]);
      else A('ras', '体血管抵抗', '血圧の入力が無いので、基準値（体格で拡大縮小）のままです（仮定：基準値）。');
      if (F.cas) pnote('cas', ['sbp', 'dbp'], MI + '脈圧（収縮期 − 拡張期）が目標になるように、動脈コンプライアンスを直しました', '新しいコンプライアンス ＝ いまの値 ×（モデルの脈圧 ÷ 目標の脈圧）を繰り返す。初期値は 1 回拍出量 ÷ 脈圧',
        ['上腕・橈骨動脈の脈圧を大動脈の脈圧とみなす（増幅を無視）。'], null, '上腕・橈骨動脈の脈圧は、増幅のため中心（大動脈）の脈圧と違う。', ['chemla1998']);
      else A('cas', '動脈コンプライアンス', '収縮期・拡張期の血圧が無いので、基準値のままです（仮定：基準値）。');
      if (F.eesLv) pnote('eesLv', ['esv', 'ef', 'sv', 'co', 'svLvot', 'edv'], MI + 'モデルの収縮末期容量が目標（' + (tget(T, 'esv') != null ? '入力の収縮末期容量' : tget(T, 'ef') != null ? '駆出率から' : tget(T, 'svLvot') != null ? '拡張末期容量 − 流出路を通る 1 回拍出量' : '拡張末期容量 − 1 回拍出量') + '）になるように、収縮末期エラスタンスを直しました',
        '新しい Ees ＝ いまの Ees ×（モデルの収縮末期容量 − V0）÷（目標の収縮末期容量 − V0）を繰り返す。初期値は 収縮末期圧 ÷（収縮末期容量 − V0）',
        ['圧 0 での容量 V0（' + fx(P.v0Lv, 1) + ' mL）はモデルの値。', '心エコーの容量の過小評価は補正しない。'], '低',
        'V0 の仮定と容量の測定誤差に強く依存する。比べられる報告として、健康な成人の安静時 2.3 ± 1.0 mmHg/mL（引用研究の平均 ± SD）。',
        ['chen2001', 'chantler2008'], null, esMeas(M.eesMeas, M.eesSrc, '左室'));
      else A('eesLv', '左室の収縮末期エラスタンス', '左室の容量（または駆出率）と、流量・充満圧の組み合わせが無いので、基準値のままです（仮定：基準値）。');
      var asmLap = tfind(T, 'lap'), asmEdp = tfind(T, 'lvedp');
      asmLap = asmLap && asmLap.assumed ? asmLap : null; asmEdp = asmEdp && asmEdp.assumed ? asmEdp : null;
      if (F.stiffLv && (asmLap || asmEdp)) pnote('stiffLv', ['edv', 'lap', 'lvedp'], MI + '充満圧（左房圧・左室拡張末期圧）の入力が無いので、' +
          (asmLap ? '左房圧' : '') + (asmLap && asmEdp ? 'と' : '') + (asmEdp ? '左室拡張末期圧' : '') + 'を正常に近い ' + ASSUMED_LAP.value + ' mmHg（範囲 ' + ASSUMED_LAP.range[0] + '〜' + ASSUMED_LAP.range[1] + '）と仮定し、' +
          (tget(T, 'edv') != null ? '入力の拡張末期容量でその範囲の充満圧になるように' : '逆流を受けた左室の拡張末期圧がその範囲に入るように') + '、拡張期の硬さの倍率を直しました（範囲の中なら動かしません）。' +
          '慢性の容量負荷（弁逆流、運動選手の心臓など）では、拡張期の圧容積関係が右へ動き、同じ圧でより大きな容量になります。その像を表すための仮定です。急に起きた逆流では左室は大きくなっておらず、充満圧はこれよりずっと高くなります（その像は「病態と介入」の弁膜症の段で見られます）',
        '圧 ＝ a ×（e^(b × 倍率 ×（容量 − V0））− 1）＋ 心臓の外の圧 が、' + (tget(T, 'edv') != null ? '目標の容量' : 'いまの容量') + 'で仮定の圧（狙いは ' + ASSUMED_LAP.aim[0] + '〜' + ASSUMED_LAP.aim[1] + ' mmHg）になる倍率を解く',
        ['左房圧の ' + ASSUMED_LAP.value + '（' + ASSUMED_LAP.range[0] + '〜' + ASSUMED_LAP.range[1] + '）mmHg はモデルの仮定（入力が無いので正常と仮定）。実際の充満圧はわからない。', '曲線の形（指数関数）と a はモデルの値。どのつまみで「右へ動く」を表すかは、候補（倍率の下限の拡大・係数 a・無負荷容量）を実測で比べて決めた（モデルの仮定）。'], '低',
        '充満圧そのものを測っていないので、硬さは仮定から逆算した値で、個人の拡張機能を表さない。', ['klotz2006']);
      else if (F.stiffLv) pnote('stiffLv', ['edv', 'lap', 'lvedp'], MI + 'モデルの拡張期の圧容積関係が、目標の拡張末期容量で目標の充満圧を通るように、硬さの倍率を直しました。1 点から曲線を決める考え方は Klotz 2006 と同じですが、その式は使っていません（定数が 2 通り出回っていて確定できないため）',
        '圧 ＝ a ×（e^(b × 倍率 ×（容量 − V0））− 1）＋ 心臓の外の圧 が、目標の容量で目標の圧になる倍率を解く',
        ['曲線の形（指数関数）と a はモデルの値。', '平均左房圧と拡張末期圧の関係はモデルに従う。'], '低', '1 点だけで曲線を決めるので、曲線の形は仮定。充満圧が E/e′ からの推定なら、その誤差（個人では大きい）がそのまま入る。', ['klotz2006']);
      else A('stiffLv', '左室の拡張期の硬さ', '拡張末期容量と充満圧（左房圧または左室拡張末期圧）の両方がそろっていないので、基準値のままです（仮定：基準値）。');
      if (F.eesRv) pnote('eesRv', ['rap', 'lap', 'edv', 'paMean', 'paSys', 'trGrad'], MI + '右房圧が目標になるように右室の収縮性を直しました（左側の充満は血液量が受け持つ）。右室の収縮性は非侵襲では測れないので、右房圧・肺動脈圧・流量からの逆算です',
        '新しい右室の Ees ＝ いまの値 ×（(モデルの右房圧 ＋ 4) ÷ (目標の右房圧 ＋ 4)）^1.5 を繰り返す（収束を速める経験的な形）', ['右室の拡張期の硬さは基準値。'], '低',
        '右房圧の確かさ（中心静脈圧なら高、下大静脈からなら低）に強く依存する。', ['tello2019'], null, esMeas(M.eesRvMeas, M.eesRvSrc, '右室'));
      else A('eesRv', '右室の収縮性', '右房圧と左側の充満（左房圧・左室拡張末期圧・拡張末期容量）の両方がそろっていないので、基準値のままです（仮定：基準値）。');
      if (F.aRv && Math.abs(P.aRv - base.aRv) > 1e-6 * base.aRv) pnote('aRv', ['rap'], MI + '右房圧の入力が無いので、右房圧を正常に近い ' + ASSUMED_RAP.value + ' mmHg（範囲 ' + ASSUMED_RAP.range[0] + '〜' + ASSUMED_RAP.range[1] + '）と仮定しました。基準の大きさの右室のままでは右房圧がこの範囲を出たので、右室の拡張期の圧容積関係を右へ動かしました（係数 a を下げる。左室と同じ考え方）',
        '新しい a ＝ いまの a ×（狙いの右房圧 ＋ 2）÷（モデルの右房圧 ＋ 2）を繰り返す（狙いは ' + ASSUMED_RAP.aim[0] + '〜' + ASSUMED_RAP.aim[1] + ' mmHg）',
        ['右房圧の ' + ASSUMED_RAP.value + '（' + ASSUMED_RAP.range[0] + '〜' + ASSUMED_RAP.range[1] + '）mmHg はモデルの仮定（入力が無いので正常と仮定）。', RAP_GRADES], '低', '右房圧を測っていないので、仮定からの逆算。', ['mukherjee2025']);
      else if (F.aRv) A('aRv', '右室の拡張期の性質', '右房圧の入力が無いので ' + ASSUMED_RAP.value + '（' + ASSUMED_RAP.range[0] + '〜' + ASSUMED_RAP.range[1] + '）mmHg と仮定しました。モデルの右房圧がこの範囲の中にあったので、基準値のままです。' + RAP_GRADES);
      if (F.rap) pnote('rap', ['paMean', 'paSys', 'trGrad', 'paDia', 'lap'], MI + '肺動脈圧が目標になるように、肺細動脈の抵抗を直しました', '新しい抵抗 ＝ いまの抵抗 ×（目標の肺動脈圧 − 左房圧）÷（モデルの差）×（モデルの流量 ÷ 目標の流量）を繰り返す',
        ['肺気量による抵抗の増加はモデルの仮定。', '肺血管抵抗の式（(平均肺動脈圧 − 左房圧) ÷ 心拍出量）の出典は確認できていない（慣用の式）。'], null, '肺動脈圧の確かさ（侵襲なら高、三尖弁逆流からなら中）に依存する。', []);
      else A('rap', '肺血管抵抗', '肺動脈圧（または三尖弁逆流の流速）が無いので、基準値のままです（仮定：基準値）。');
      if (F.cap) pnote('cap', ['paSys', 'paDia'], MI + '肺動脈の脈圧が目標になるように、肺動脈のコンプライアンスを直しました', '新しい値 ＝ いまの値 ×（モデルの肺動脈の脈圧 ÷ 目標の脈圧）を繰り返す', [], null, '肺動脈カテーテルの収縮期・拡張期の値から。');
      else A('cap', '肺動脈のコンプライアンス', '肺動脈の収縮期と拡張期の両方の実測が無いので、基準値のままです（仮定：基準値）。');
      var sbv = P.tbv - P.vu, sbv0 = base.tbv - base.vu;
      if (F.vol) {
        notes.push(note({ key: 'vu', label: '負荷血液量（血管を押し広げている血液の量）', value: r0(sbv), unit: 'mL',
          method: MI + '静脈還流平面の式に、目標の右房圧・左房圧・流量（無い項目はモデルの値）を入れて、必要な負荷血液量を逆算し、無負荷血液量（' + r0(P.vu) + ' mL）で調整しました。全血液量（' + r0(P.tbv) + ' mL）は変えていません。基準（体格で拡大縮小）の負荷血液量 ' + r0(sbv0) + ' mL の ' + fx(sbv / sbv0 * 100, 0) + '% です。',
          formula: '負荷血液量 ＝ Cs × 右房圧（0 未満は 0）＋ Cp ×（左房圧 − 胸腔内圧）＋ W × 流量 ＋ 心臓の中の血液量。Cs・Cp・W はモデルの血管のコンプライアンスと抵抗から作る',
          inputsUsed: tIn(['rap', 'lap', 'lvedp', 'edv', 'sv', 'co']),
          assumptions: ['負荷血液量は直接は測れない。', '出血（全血液量の減少）と静脈の収縮（無負荷血液量の減少）は区別できない。ここでは全血液量を変えずに無負荷血液量で表す。', '平面の係数はモデルの値（原法はイヌのデータで、ヒトでは未検証）。'],
          reliability: '低', reliabilityWhy: '直接は測れない量で、右房圧・左房圧・流量の推定の誤差がすべて入る。', sources: ['uemura2004'], from: 'モデルで逆算' }));
      } else A('vu', '負荷血液量', '充満圧・容量・流量の入力が無いので、基準値（体格で拡大縮小）のままです（仮定：基準値）。');
      ['as', 'ms', 'mr', 'ar'].forEach(function (k) {
        if (F[k]) {
          var tk = { as: ['avGrad', 'ava'], ms: ['mvGrad'], mr: ['mrRvol'], ar: ['arRvol'] }[k];
          pnote(k, tk, MI + 'モデルの' + (k === 'as' ? (tget(T, 'avGrad') != null ? '大動脈弁の平均圧較差' : '弁口面積（連続の式）') : k === 'ms' ? '僧帽弁の平均圧較差' : '1 拍の逆流量') + 'が目標になるように、つまみを 1 変数で探しました',
            k === 'as' || k === 'ms' ? '圧較差は つまみ² × 流量² に比例するので、新しいつまみ ＝ いまの値 × √(目標 ÷ モデル) を繰り返す' : '逆流量は つまみ × 圧の差 に比例するので、新しいつまみ ＝ いまの値 ×（目標 ÷ モデル）を繰り返す',
            ['つまみと重症度の対応はモデルの中の定数による。'], null, '入力の測定の確かさに依存する。');
          notes[notes.length - 1].knobKey = k;      // 画面で、つまみの欄と同じ表示の単位（%）でも出す
        }
      });
      if (V.mr && V.mr.aim === 0) A('mr', '僧帽弁逆流', '「なし」の入力なので 0 にしました。');
      if (V.ar && V.ar.aim === 0) A('ar', '大動脈弁逆流', '「なし」の入力なので 0 にしました。');
      if (!F.as && !F.ms && !F.mr && !F.ar) A('valves', '弁', '弁膜症の入力が無いので、弁は正常（狭窄・逆流なし）としました（仮定）。');
      if (V.hr == null) A('hr', '心拍数', '入力が無いので基準の ' + Sim.DEFAULTS.hr + '/分 のままです（仮定：基準値）。');
      if (!V.rhythm) A('rhythm', '調律', '入力が無いので洞調律としました（仮定）。');
      if (V.vent === 'ppv') {
        notes.push(note({ key: 'vent', label: '換気の設定', value: '陽圧換気', unit: '', method: '陽圧換気の設定（呼気終末陽圧（positive end-expiratory pressure：PEEP）' + fx(P.peepCm, 0) + ' cmH₂O、1 回換気量 ' + fx(P.vt, 0) + ' mL、呼吸数 ' + fx(P.rr, 0) + '/分）をモデルに入れ、目標との比較は呼吸 1 周期の平均で行いました。' + (st.clNote === 'ok' ? '肺のコンプライアンスは、呼吸器系のコンプライアンスから胸壁（基準値 ' + fx(P.ccw, 0) + ' mL/cmH₂O）を差し引いて ' + fx(P.cl, 0) + ' mL/cmH₂O にしました。' : st.clNote === 'tooHigh' ? '呼吸器系のコンプライアンスが胸壁の基準値より大きく、肺と胸壁に分けられないので、肺のコンプライアンスは基準値のままです。' : ''),
          formula: '肺のコンプライアンス ＝ 1 ÷ (1 ÷ 呼吸器系のコンプライアンス − 1 ÷ 胸壁のコンプライアンス)',
          inputsUsed: [V.peep != null ? used('peep', V.peep) : null, V.vt != null ? used('vt', V.vt) : null, V.rr != null ? used('rr', V.rr) : null, V.crs != null ? { label: '呼吸器系のコンプライアンス', value: r1(V.crs), unit: 'mL/cmH₂O' } : null].filter(Boolean), assumptions: ['胸壁のコンプライアンスは基準値（麻酔・筋弛緩下の正常成人の実測に合わせた値）。', '入力が無い設定項目はモデルの基準値。'],
          reliability: '中', reliabilityWhy: '設定値はそのまま。肺と胸壁の分け方は仮定。', sources: ['amato2015', 'pelosi1995'], from: '入力' }));
        if (st.clNote === 'tooHigh') warnings.push({ level: '注意', text: '呼吸器系のコンプライアンスが胸壁の基準値より大きいので、肺のコンプライアンスは基準値のままにしました。' });
      } else if (V.vent === 'spont') A('vent', '換気', '自発呼吸として、1 回換気量・呼吸数は' + (V.vt != null || V.rr != null ? '入力の値、残りは' : '') + '基準値にしました。');
      else A('vent', '換気', '呼吸の入力が無いので、呼吸による変動を入れていません（無呼吸の扱い。周期平均は 1 拍ごと）。');
      if (V.hb == null) A('hb', 'ヘモグロビン', '入力が無いので ' + O2.DEFAULTS.hb + ' g/dL としました（仮定）。');
      if (V.sao2 == null) A('sao2', '動脈血酸素飽和度', '入力が無いので ' + O2.DEFAULTS.sao2 + '% としました（仮定）。');
      if (!sc.fromInputs) A('body', '体格', '身長・体重が無いので、基準の体格（170 cm・70 kg）のままです（仮定）。');
      // 範囲の端
      if (st.afSeed) notes.push(note({ key: 'afSeed', label: '心房細動の拍の並び（擬似乱数の種）', value: st.afSeed.seed, unit: '',
        method: '心房細動では拍ごとの間隔が擬似乱数でばらつきます。合わせ込みで測る ' + st.afSeed.beats + ' 拍の並びが、長く走らせたときの平均を代表するように、間隔を決める乱数の平均と分散が一様分布の値に近い種（' + st.afSeed.from + ' から順に探して ' + st.afSeed.seed + '）を選びました。そのため、つまみの心拍数が、長く走らせたときの平均の心拍数になります。',
        formula: '拍の間隔 ＝ 60 ÷ 心拍数 ×（1 ＋ ばらつき ×（2u − 1））。選んだ種で、測る窓の u の平均 ' + fx(st.afSeed.mean, 3) + '（一様分布では 0.5）、分散 × 12 ＝ ' + fx(st.afSeed.var12, 2) + '（同 1）',
        reliability: '高', reliabilityWhy: 'モデルの中での計算の決め方。', sources: [] }));
      if (st.polished) notes.push(note({ key: 'polish', label: '合わせ込みの仕上げ（最小二乗）', value: r2(st.polished.s1), unit: '',
        method: '生理学的な関係を使った繰り返しのあとも許容幅を外れた項目が残ったので、合わせるパラメータをまとめて動かし、重みつきの差の二乗和（' + fx(st.polished.s0, 2) + ' → ' + fx(st.polished.s1, 2) + '）を小さくしました（' + st.polished.evals + ' 回の定常計算）。入力どうしが完全には整合しないとき、合わない分は確かさ（重み）の低い項目に多く振り分けられます。',
        formula: '重みつきの差の二乗和 ＝ Σ 重み ×（(再現値 − 目標) ÷ 許容幅）²。範囲つきの目標は範囲の外に出た分だけを差とする。Levenberg-Marquardt 法（傾きは数値微分）',
        assumptions: ['重みは確かさから決めた値（高 1、中 0.5、低 0.25）で、文献の値ではない（モデルの仮定）。'],
        reliability: '中', reliabilityWhy: '計算の手順の説明。結果の確かさは目標の確かさで決まる。', from: 'モデルで逆算' }));
      // 結果のパラメータそのものが範囲の端にあるかで決める（途中の反復の記録ではなく）
      var atBounds = [];
      polishKeys().forEach(function (k) {
        var b = st.bnd[k], x = P[k];
        if (!b || !isNum(x)) return;
        var eps = 1e-6 * Math.max(Math.abs(b[0]), Math.abs(b[1]), 1);
        var side = x <= b[0] + eps ? 'lo' : x >= b[1] - eps ? 'hi' : null;
        if (!side) return;
        var valve = k === 'as' || k === 'ms' || k === 'mr' || k === 'ar';
        atBounds.push({ key: k, side: side, valve: valve });
        if (valve) {
          // 上限はつまみごとに違う（狭窄 1、逆流 2.5。第 5 回の修正 F5）ので、実際の値を書く
          warnings.push({ level: '注意', text: (PINFO[k] ? PINFO[k][0] : k) + 'が' + (side === 'hi' ? '上限の ' + fx(b[1], 1) + '（モデルで表せる最も重い程度）' : '下限（ほぼ弁膜症なし）') + 'に達しました。' + (side === 'hi' ? 'これより重い弁膜症はモデルでは表せません。' : '') + '弁の目標が合っていれば問題ありませんが、合っていなければ入力を確かめてください。' });
        } else {
          warnings.push({ level: '警告', text: (PINFO[k] ? PINFO[k][0] : k) + 'が、合わせ込みで動かせる範囲の' + (side === 'lo' ? '下' : '上') + 'の端に当たりました。このパラメータは入力から決めきれていません（同定できない）。入力どうしの矛盾や推定値の誤差を、このパラメータが吸収している可能性があるので、値をそのまま病態として読まないでください。「収束した」とはしません。' +
            (!sc.fromInputs && (k === 'vu' || k === 'eesLv' || k === 'stiffLv') ? '身長・体重が無いと基準の体格（70 kg）のまま合わせるので、大きな心臓や多い血液量を表しきれないことがあります。身長・体重を入れてください。' : '') });
        }
      });
      // 合わなかった項目（振り分けの違いの行は除く。仮定の目標は別に知らせる）
      var bad = targets.filter(function (r) { return r.status === 'ng'; });
      var badIn = bad.filter(function (r) { return !r.assumed; }), badAsm = bad.filter(function (r) { return r.assumed; });
      var tgtText = function (r) { return r.range ? r.target + '（範囲 ' + r.rangeLo + '〜' + r.rangeHi + '）' : r.target; };
      if (badIn.length) warnings.push({ level: '警告', text: '許容幅に入らなかった項目：' + badIn.map(function (r) { return r.label + '（目標 ' + tgtText(r) + '、再現 ' + r.reproduced + ' ' + r.unit + '）'; }).join('、') + '。入力どうしの矛盾か、モデルの限界の可能性があります。' });
      // もっともらしさの確認：入力に無い主要な量が目安の範囲を外れたら、原因の候補とともに知らせる。
      // 負の右房圧・左房圧は、入力（範囲つきの推定）があっても知らせる
      var tableNotes = [];
      if (tfind(T, 'map') && tfind(T, 'sbp') && tfind(T, 'dbp')) tableNotes.push('モデルの動脈圧の波形では、平均が脈圧のほぼ中央に来るので、収縮期・拡張期・平均の 3 つは同時には合いません（モデルの限界）。平均を主の目標にし（重み 2）、収縮期・拡張期は弱い重み（0.25）で合わせています。' +
        '平均と脈圧が許容幅に入り、収縮期・拡張期だけが外れたときは、その 2 行を「振り分けの違い」とし、合わない項目には数えません（差はそのまま出します）。');
      if (T.some(function (tg) { return tg.key === 'mrRf' || tg.key === 'arRf'; })) tableNotes.push('逆流率 ＝ 逆流量 ÷ その弁を通る 1 回拍出量。重症度の目安は、高度が 50% 以上（米国心エコー図学会の 2017 年の指針。Zoghbi 2017）。入力の側の値は、容量とドプラから計算できるときだけ出します。');
      if (T.some(function (tg) { return tg.range && tg.fit; })) tableNotes.push('範囲つきの目標（「入力」の列が「値（下限〜上限）」の行）は、モデルの値が範囲の中に入ったときだけ合っているとみなします。範囲の外は、わずかでも「範囲の外」とし、外に出た分を「差」に出します。');
      if (tfind(T, 'rap') && tfind(T, 'rap').assumed) tableNotes.push('右房圧の仮定の範囲は 0〜' + ASSUMED_RAP.range[1] + ' mmHg です。米国心エコー図学会の 2025 年の右心の指針は、下大静脈の径と呼吸による変化から、右房圧を 3（0〜5）・8（5〜10）・15（10〜20）mmHg といった段階の値で見積もります。');
      if (T.some(function (tg) { return !tg.fit; })) tableNotes.push('「比較のみ」の行は合わせ込みの目標にしていないので、合否を付けず「参考」とし、差だけを出します。');
      var plaus = plausibility(M, o2, T, F);
      plaus.forEach(function (w) { warnings.push(w); });
      // 仮定の目標が仮定の範囲の外に出たとき。もっともらしさの確認で同じ量を知らせたときは、重ねて書かない
      var badAsmOwn = badAsm.filter(function (r) { return !plaus.some(function (w) { return w.key === 'plaus-' + r.key; }); });
      if (badAsmOwn.length) warnings.push({ level: '注意', key: 'assumedOut', text: '仮定の範囲の外に出た項目：' + badAsmOwn.map(function (r) { return r.label + '（仮定 ' + r.target + '、範囲 ' + r.rangeLo + '〜' + r.rangeHi + ' ' + r.unit + '、モデル ' + r.reproduced + '）'; }).join('、') +
        '。入力が無いので正常に近いと仮定して弱い重みで置いた目標で、ほかの入力（容量・流量・逆流量など）と両立しませんでした。実際の値は分かりません。' });
      // 収縮期・拡張期・平均の 3 つがそろって目標で、どれかが合わなかったとき：平均が脈圧のどの位置にあるかを
      // 入力とモデルで比べる。モデルの波形の形はほぼ決まっているので、位置が違うと 3 つは同時には合わない（モデルの限界）
      [['sbp', 'dbp', 'map', '体血圧'], ['paSys', 'paDia', 'paMean', '肺動脈圧']].forEach(function (tr) {
        var ts = tr.slice(0, 3).map(function (k) { return targets.filter(function (r) { return r.key === k && r.fitted; })[0]; });
        if (!ts[0] || !ts[1] || !ts[2] || ts.every(function (r) { return r.ok; })) return;
        var ppIn = ts[0].target - ts[1].target, ppM = ts[0].reproduced - ts[1].reproduced;
        if (!(ppIn > 2 && ppM > 2)) return;
        var fIn = (ts[2].target - ts[1].target) / ppIn, fM = (ts[2].reproduced - ts[1].reproduced) / ppM;
        // 体血圧で、平均と脈圧が合い、収縮期・拡張期だけが外れたとき（振り分けの違い）
        if (tr[0] === 'sbp' && artSplit) {
          warnings.push({ level: '注意', key: 'artSplit', text: '動脈ラインの平均（目標 ' + aM.target + '、再現 ' + aM.reproduced + ' mmHg）と脈圧（目標 ' + aP.target + '、再現 ' + aP.reproduced + ' mmHg）は許容幅に入りました。' +
            '収縮期（' + aS.target + ' → ' + aS.reproduced + '）・拡張期（' + aD.target + ' → ' + aD.reproduced + '）が外れたのは、収縮期・拡張期への振り分けの違いです。入力では平均が拡張期から脈圧の ' + fx(fIn * 100, 0) +
            '% の位置にあり、モデルの動脈圧の波形では ' + fx(fM * 100, 0) + '% の位置に来ます。波形の形はモデルでほぼ決まっているので、この振り分けは合わせられません（モデルの限界）。測る場所（橈骨動脈では収縮期圧が中心より高めに出る）や波形のなまりでも位置は変わります。' });
          return;
        }
        if (Math.abs(fIn - fM) < 0.08) return;
        if (fIn < 0 || fIn > 1) {
          warnings.push({ level: '注意', text: tr[3] + 'の入力では、平均が収縮期と拡張期の間にありません。どの波形でも 3 つは同時には合わないので（入力の矛盾）、合わない分を確かさ（重み）に応じて 3 つに振り分けました。入力を確かめてください。' });
          return;
        }
        warnings.push({ level: '注意', text: tr[3] + 'の入力では、平均が拡張期から脈圧の ' + fx(fIn * 100, 0) + '% の位置にあります（拡張期 ＋ 脈圧 × ' + fx(fIn, 2) +
          '）。合わせたモデルの波形では ' + fx(fM * 100, 0) + '% の位置です。波形の形はモデルでほぼ決まっているので、収縮期・拡張期・平均の 3 つは同時には合わず、' +
          '合わない分を確かさ（重み）に応じて 3 つに振り分けました（モデルの限界）。測る場所（橈骨動脈では収縮期圧が中心より高めに出る）や波形のなまりでも位置は変わります。' });
      });
      // 検算
      var surf = Eq.surface(st.vsim);
      notes.push(note({ key: 'checkPlane', label: '検算：静脈還流平面の式の残差', value: r1(surf.residual), unit: 'mL',
        method: '合わせ終わった状態の周期平均で、血管内の負荷血液量と平面の式の右辺の差を計算しました。0 に近いほど、平衡点が平面の上にあります（流量に直すと ' + fx(surf.residual / surf.W * LPM, 3) + ' L/分）。',
        formula: '残差 ＝ 血管内の負荷血液量 −（Cs × 右房圧（0 未満は 0 として平均）＋ Cp ×（左房圧 − 胸腔内圧）＋ W × 流量）。Cs・Cp は体循環・肺循環のコンプライアンスの和、W は流量 1 あたりに血管に溜まる量', reliability: '高', reliabilityWhy: 'モデルの中での計算の確かめ。', sources: ['uemura2004'], from: '検算' }));
      if (d.values.bvNadler) notes.push(note({ key: 'checkBv', label: '検算：総血液量と体格から見た循環血液量の目安', value: r0(P.tbv / d.values.bvNadler * 100), unit: '%',
        method: 'モデルの全血液量 ' + r0(P.tbv) + ' mL は、Nadler の式の目安 ' + r0(d.values.bvNadler) + ' mL の ' + fx(P.tbv / d.values.bvNadler * 100, 0) + '% です。負荷血液量は ' + r0(sbv) + ' mL（基準の ' + fx(sbv / sbv0 * 100, 0) + '%）。負荷血液量は直接は測れないので、もっともらしさの確認として出しています。',
        formula: '割合 ＝ モデルの全血液量 ÷ Nadler の式の値 × 100', reliability: '低', reliabilityWhy: 'Nadler の式は実測より 15% 前後低く見積もるという報告がある。', sources: ['nadler1962', 'oberholzer2024'], from: '検算' }));
      // 図の入力の点：仮定の目標は入力ではないので、モデルの値で補う側に入れる
      var tIn0 = function (k) { var tg = tfind(T, k); return tg && !tg.assumed ? tg.target : null; };
      var meas = null, mr = tIn0('rap'), ml = tIn0('lap'), mc = tget(T, 'sv') != null ? tget(T, 'sv') * (tget(T, 'hr') || M.hr) / 1000 : tget(T, 'co');
      if (mc != null && (mr != null || ml != null)) meas = { rap: mr != null ? mr : r1(M.rap), lap: ml != null ? ml : r1(M.lap), co: r2(mc), estimated: [mr == null ? 'rap' : null, ml == null ? 'lap' : null].filter(Boolean) };
      var nFree = Object.keys(F).filter(function (k) { return F[k]; }).length;
      var nT = T.filter(function (tg) { return tg.fit; }).length;
      return {
        params: P, o2: { hb: o2in.hb, sao2: o2in.sao2, vo2: r0(o2in.vo2) }, targets: targets, notes: notes, assumed: assumed, tableNotes: tableNotes,
        warnings: warnings, measured: meas, iterations: st.it, verdict: verdict(targets, bad, badIn, badAsm, artSplit, atBounds),
        // 収束：確かめ直した状態で、合わせた項目がすべて許容幅に入り（振り分けの違いの行は除く）、弁以外のパラメータが範囲の端に無いこと
        converged: !bad.length && !atBounds.some(function (b) { return !b.valve; }), ms: 0,
        atBounds: atBounds, polish: st.polished || null,
        notice: NOTICE, derived: d.items, reproducedAll: summary(M, o2), free: F, counts: { params: nFree, targets: nT },
        stateName: '入力した数値に合わせた状態'
      };
    }

    // 判定の行（結果の欄のいちばん上）。kind：ok・split（平均と脈圧は合い、収縮期・拡張期への振り分けだけが違う）・
    // assumed（入力の項目は合い、仮定の目標が仮定の範囲の外）・bound（項目は合ったが、パラメータが動かせる範囲の端に当たった）・ng
    function verdict(targets, bad, badIn, badAsm, artSplit, atBounds) {
      var inRows = targets.filter(function (r) { return r.fitted && !r.assumed && r.status !== 'split'; });
      var asmRows = targets.filter(function (r) { return r.fitted && r.assumed; });
      var nSplit = targets.filter(function (r) { return r.status === 'split'; }).length;
      var bnd = atBounds.some(function (b) { return !b.valve; });
      var SPLIT = '平均と脈圧は合いました。収縮期・拡張期への振り分けは、モデルの動脈圧の波形の形で決まるため合いません（モデルの限界）';
      var kind, text;
      if (badIn.length) { kind = 'ng'; text = '許容幅に入らない項目があります'; }
      else if (badAsm.length) { kind = 'assumed'; text = '入力した項目は合いました。仮定の目標が仮定の範囲の外に出ました' + (artSplit ? '。' + SPLIT : ''); }
      else if (bnd) { kind = 'bound'; text = '項目は合いましたが、動かせる範囲の端に当たったパラメータがあります（警告を参照）'; }
      else if (artSplit) { kind = 'split'; text = SPLIT; }
      else { kind = 'ok'; text = '許容幅に入りました'; }
      return { kind: kind, text: text, nOk: inRows.filter(function (r) { return r.status === 'ok'; }).length, n: inRows.length, nSplit: nSplit,
        nAsmOk: asmRows.filter(function (r) { return r.status === 'ok'; }).length, nAsm: asmRows.length };
    }

    // 入力の有無（仮定の目標・比較のみの行は入力とみなさない）
    function hasIn(T, keys) { return T.some(function (tg) { return tg.fit && !tg.assumed && keys.indexOf(tg.key) >= 0; }); }
    function plausibility(M, o2, T, F) {
      var out = [], vals = { lap: M.lap, lvedp: M.lvedp, rap: M.rap, paMean: M.paMean, co: M.co, svo2: o2.svo2 };
      var inKeys = { lap: ['lap'], lvedp: ['lvedp'], rap: ['rap'], paMean: ['paMean', 'paSys', 'paDia', 'trGrad'], co: ['sv', 'co', 'svLvot'], svo2: [] };
      var asm = function (k) { var tg = tfind(T, k); return tg && tg.assumed ? tg : null; };
      Object.keys(PLAUSIBLE).forEach(function (k) {
        var x = vals[k], pl = PLAUSIBLE[k];
        if (!isNum(x)) return;
        var isIn = k === 'svo2' ? st.V.svo2 != null : hasIn(T, inKeys[k]);
        var neg = (k === 'rap' || k === 'lap') && x < -0.05;
        if (isIn && !neg) return;
        if (x >= pl.lo && x <= pl.hi && !neg) return;
        var why = [];
        if (neg) why.push(isIn ? '入力は「この値より低い値を区別できない」範囲つきの推定で、下限を 0 mmHg にして合わせましたが、ほかの目標（流量・容量）とのつじつまで 0 を下回りました。モデルでは循環血液量が極端に少ない状態にあたります' : '流量・容量の目標を満たすために血液量が少なく合わさりました');
        if (k === 'lap' || k === 'lvedp') {
          if (asm('lap') || asm('lvedp')) why.push('充満圧を正常（' + ASSUMED_LAP.range[0] + '〜' + ASSUMED_LAP.range[1] + ' mmHg）と仮定して合わせましたが、容量・逆流量・肺動脈圧などの目標と両立しませんでした');
          else if (!F.stiffLv) why.push('左室の拡張期の硬さは基準値のまま（仮定）で、' + (tget(T, 'edv') != null ? '拡張末期容量の目標' : '流量や血圧の目標') + 'を満たすために充満圧が動きました');
          if (tget(T, 'trGrad') != null || tget(T, 'paSys') != null) why.push('肺動脈圧の目標が高いと、左房圧も引き上げられます');
        } else if (k === 'rap') {
          if (asm('rap')) why.push('右房圧を正常（' + ASSUMED_RAP.range[0] + '〜' + ASSUMED_RAP.range[1] + ' mmHg）と仮定して合わせましたが、ほかの目標と両立しませんでした');
          else if (!isIn) why.push('右室の性質は基準値のまま（仮定）で、流量や肺動脈圧の目標を満たすために右房圧が動きました');
        } else if (k === 'paMean') {
          why.push(F.rap ? '肺血管抵抗は肺動脈の収縮期圧（または三尖弁逆流の流速）から合わせたもので、平均は波形の形から決まります（モデルの仮定）' : '肺血管抵抗は基準値のまま（仮定）で、左房圧と流量から肺動脈圧が決まりました');
        } else if (k === 'co') {
          why.push('流量（1 回拍出量・心拍出量）の入力が無いので、血圧と容量などから決まった値です');
        } else if (k === 'svo2') {
          why.push('酸素消費量は ' + (st.V.vo2From === 'fick' ? 'Fick の式からの逆算' : '体表面積からの仮定（125 mL/分/m²）') + 'で、モデルの心拍出量とヘモグロビン' + (st.V.hb == null ? '（入力が無いので仮定の値）' : '') + 'から計算しました');
        }
        out.push({ level: '警告', key: 'plaus-' + k, text: '入力に無い' + pl.lab + 'が ' + fx(x, 1) + ' ' + pl.unit + ' になりました' + (neg ? '（負の値）' : '（目安の範囲 ' + pl.lo + '〜' + pl.hi + ' ' + pl.unit + ' の外）') + '。原因の候補：' + why.join('。') + '。目安の範囲はモデルの仮定で、診断の基準ではありません。' });
        if (isIn && neg) out[out.length - 1].text = out[out.length - 1].text.replace('入力に無い', '合わせた');
      });
      return out;
    }

    job.step = step;
    return job;
  }

  function rnd(key, x) {
    if (!isNum(x)) return x == null ? null : x;
    if (key === 'co' || key === 'ava') return r2(x);
    return r1(x);
  }
  function summary(M, o2) {
    return { sbp: r1(M.sbp), dbp: r1(M.dbp), map: r1(M.map), hr: r1(M.hr), co: r2(M.co), sv: r1(M.sv), edv: r1(M.edv), esv: r1(M.esv), ef: r1(M.ef),
      rap: r1(M.rap), lap: r1(M.lap), lvedp: r1(M.lvedp), paSys: r1(M.paSys), paDia: r1(M.paDia), paMean: r1(M.paMean), svo2: r1(o2.svo2),
      mrRvol: r1(M.mrRvol), arRvol: r1(M.arRvol), mrRf: M.mrRf != null ? r1(M.mrRf) : null, arRf: M.arRf != null ? r1(M.arRf) : null, svLvot: r1(M.svLvot), avGrad: r1(M.avGrad), mvGrad: r1(M.mvGrad), ava: M.ava != null ? r2(M.ava) : null };
  }

  function fit(inputs, opts) {
    var job = fitJob(inputs, opts), guard = 0;
    while (!job.done && guard++ < 100000) job.step();
    return job.result;
  }

  // ------------------------------------------------------------------ 見本（架空の数値）
  // 実在の患者の数値ではない。このモデルで作った架空の患者の値を丸めたもの（教科書的に矛盾が無いように）。
  var SAMPLES = [
    { id: 'normal', name: '正常', note: '健康な成人の安静時を想定。カフの血圧と経胸壁心エコーだけ。',
      inputs: {height: 170, weight: 70, sex: 'M', age: 45, hr: 70, rhythm: 'sinus', sbp: 111, dbp: 69, lvedv: 127, lvesv: 53, lvotD: 2, lvotVti: 24, mitralE: 58, ePrimeLat: 10, trV: 2.1, ivcD: 14, ivcCollapse: 60, spo2: 98, hb: 13} },
    { id: 'lvsys', name: '左心不全（収縮不全）', note: '左室の収縮が弱く、拡張して充満圧が高い。動脈ラインと肺動脈カテーテルあり。',
      inputs: {height: 168, weight: 72, sex: 'M', age: 68, hr: 92, rhythm: 'sinus', artSbp: 110, artDbp: 81, artMap: 95, cvp: 6, paSys: 30, paDia: 22, paMean: 25, pcwp: 20, tdCo: 4.8, svo2: 71, sao2: 98, hb: 13, lvedv: 174, lvesv: 122} },
    { id: 'diast', name: '拡張障害', note: '駆出率は保たれ、左室は小さく硬い。E/e′ が高く、充満圧の上昇が疑われる（推定の確かさは低い）。',
      inputs: {height: 158, weight: 62, sex: 'F', age: 74, hr: 72, rhythm: 'sinus', sbp: 96, dbp: 56, lvedv: 81, lvesv: 37, lvotD: 1.9, lvotVti: 15.5, mitralE: 127, ePrimeLat: 6, trV: 2.8, ivcD: 14, ivcCollapse: 60, spo2: 98, hb: 13} },
    { id: 'phrv', name: '肺高血圧・右心不全', note: '肺血管抵抗が高く、右房圧が上がり、左房圧は低い。肺動脈カテーテルあり。',
      inputs: {height: 165, weight: 60, sex: 'F', age: 55, hr: 88, rhythm: 'sinus', artSbp: 95, artDbp: 67, artMap: 81, cvp: 8, paSys: 35, paDia: 18, paMean: 26, pcwp: 5, tdCo: 4.1, svo2: 70, sao2: 98, hb: 13, lvedv: 88, lvesv: 42} },
    { id: 'hem', name: '出血', note: '循環血液量が減り、頻脈で血管が締まり、脈圧が狭い。動脈ラインと中心静脈圧あり。動脈ラインの平均は、実際の橈骨動脈でよく見る「拡張期 ＋ 脈圧の 1/3 強」の位置にしてある。モデルの波形では平均が脈圧のほぼ中央に来るので、平均を優先して合わせ、収縮期・拡張期は 3 mmHg 前後低く出る（モデルの限界）。',
      inputs: {height: 172, weight: 68, sex: 'M', age: 40, hr: 112, rhythm: 'sinus', artSbp: 102, artDbp: 80, artMap: 88, cvp: 0, spo2: 98, hb: 9, lvedv: 88, lvesv: 50, lvotD: 2, lvotVti: 12} },
    { id: 'sepsis', name: '敗血症様', note: '体血管抵抗が低く、心拍出量は保たれているが血圧が低い。動脈ラインと中心静脈圧あり。',
      inputs: {height: 175, weight: 75, sex: 'M', age: 62, hr: 108, rhythm: 'sinus', artSbp: 64, artDbp: 41, artMap: 53, cvp: 1, spo2: 98, hb: 13, lvedv: 97, lvesv: 34, lvotD: 2, lvotVti: 20} },
    { id: 'as', name: '大動脈弁狭窄', note: '弁口面積は重症の目安（1.0 cm² 以下）だが、流量が少なく平均圧較差は 40 mmHg に届かない（低流量）。',
      inputs: {height: 160, weight: 58, sex: 'F', age: 78, hr: 68, rhythm: 'sinus', sbp: 92, dbp: 60, lvedv: 90, lvesv: 38, lvotD: 1.9, lvotVti: 18, mitralE: 135, ePrimeLat: 10, trV: 2.5, ivcD: 14, ivcCollapse: 60, avMeanGrad: 36, ava: 0.75, spo2: 98, hb: 13} },
    { id: 'mr', name: '僧帽弁逆流', note: '中等度の僧帽弁逆流で、左室は大きい。容量の差（全部の拍出量）と流出路の 1 回拍出量（前に出る量）の差が逆流量にあたる。駆出率が保たれているので、E/e′ からの左房圧は比較だけにし（指針）、左房圧は正常と仮定して合わせる（仮定の目標の例）。',
      inputs: {height: 170, weight: 65, sex: 'M', age: 66, hr: 84, rhythm: 'sinus', sbp: 119, dbp: 79, lvedv: 158, lvesv: 46, lvotD: 2, lvotVti: 21, mitralE: 84, ePrimeLat: 10, trV: 2.2, ivcD: 14, ivcCollapse: 60, mrRvol: 47, spo2: 98, hb: 13} },
    { id: 'ppv', name: '陽圧換気中', note: '全身麻酔・陽圧換気中。経食道心エコーの E/e′ は、この条件では当てにならない（警告が出る例）。',
      inputs: {height: 170, weight: 70, sex: 'M', age: 50, hr: 75, rhythm: 'sinus', artSbp: 89, artDbp: 56, artMap: 73, cvp: 4, vent: 'ppv', anesth: 'ga', peep: 8, vt: 480, rr: 14, pplat: 20, spo2: 99, hb: 12.5, echoRoute: 'tee', lvedv: 104, lvesv: 43, lvotD: 2, lvotVti: 19.5, mitralE: 39, ePrimeLat: 10} },
    { id: 'af', name: '心房細動', note: '心房細動で心房の収縮がなく、拍の間隔がばらつく。E/e′ は心房細動では当てにならない（警告が出る例）。',
      inputs: {height: 170, weight: 70, sex: 'M', age: 72, hr: 108, rhythm: 'af', sbp: 94, dbp: 71, lvedv: 90, lvesv: 46, lvotD: 2, lvotVti: 14, mitralE: 53, ePrimeLat: 10, trV: 1.8, ivcD: 14, ivcCollapse: 60, spo2: 98, hb: 13} }
  ];

  return {
    VERSION: 1,
    NOTICE: NOTICE,
    REF_BODY: { height: REF_H, weight: REF_W, bsa: REF_BSA },
    fields: FIELDS,
    samples: SAMPLES,
    references: REFS,
    derive: derive,
    scale: scale,
    fit: fit,
    fitJob: fitJob,
    // 検査用（画面からは使わなくてよい）
    _internal: { SCALE_KEYS: SCALE_KEYS, scaleClass: scaleClass, readInputs: readInputs, buildTargets: buildTargets, Runner: Runner, scaleParams: scaleParams, chenEes: chenEes, rapFromIvc: rapFromIvc, bsaMosteller: bsaMosteller, bvNadler: bvNadler, tok: tok, rangeLo: rangeLo, rangeHi: rangeHi }
  };
});
