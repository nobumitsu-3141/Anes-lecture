/* 循環シミュレーターの自動テスト:  node test.js
 * 1) 基準設定で正常値の範囲に入る  2) 血液量が保存される  3) 1 つの要素を変えたときの向きが生理学どおり */
const Sim = require('./sim.js');
let fail = 0;
function ok(cond, msg) { console.log((cond ? '  OK   ' : '  NG   ') + msg); if (!cond) fail++; }
function run(p, mods, beats) { const s = new Sim(p); if (mods) for (const k in mods) s.setMod(k, mods[k]); const m = s.settle(beats || 80); m._s = s; return m; }
function line(label, m) {
  console.log(label.padEnd(22) + `血圧 ${m.sbp.toFixed(0)}/${m.dbp.toFixed(0)}(${m.map.toFixed(0)}) 心拍 ${m.hr.toFixed(0)} 流量 ${m.flow.toFixed(2)} SV ${m.svTotal.toFixed(0)} EDV ${m.edv.toFixed(0)} ESV ${m.esv.toFixed(0)} EF ${(m.ef * 100).toFixed(0)} LVEDP ${m.edp.toFixed(1)} CVP ${m.cvp.toFixed(1)} PA ${m.pasys.toFixed(0)}/${m.padia.toFixed(0)}(${m.pam.toFixed(0)}) LAP ${m.pla.toFixed(1)} RVEDV ${m.rvEdv.toFixed(0)} Pmsf ${m.pmsfSys.toFixed(1)} Ea/Ees ${m.coupling.toFixed(2)} 心膜 ${m.pperi.toFixed(1)}`);
}
const B = run({}); line('基準', B);
console.log('1) 基準設定');
ok(B.map > 85 && B.map < 95, '平均動脈圧 85〜95');
ok(B.flow > 4.8 && B.flow < 5.6, '心拍出量 4.8〜5.6 L/分');
ok(B.ef > 0.52 && B.ef < 0.65, 'EF 52〜65%');
ok(B.cvp > 2 && B.cvp < 6, '中心静脈圧 2〜6');
ok(B.pam > 11 && B.pam < 19, '平均肺動脈圧 11〜19');
ok(B.pla > 6 && B.pla < 12, '左房圧 6〜12');
ok(B.edp > 6 && B.edp < 13, '左室拡張末期圧 6〜13');
ok(Math.abs(B._s.totalVolume() - (5000 - 3335)) < 0.5, '血液量の保存（負荷血液量 ' + B._s.totalVolume().toFixed(1) + ' mL）');
ok(Math.abs(B.flow - B.coNative) < 0.05, '体循環の流量 ＝ 自己心拍出量');
const vrPred = (B.pmsfSys - B.cvp) / B.rvr * 60 / 1000;
ok(Math.abs(vrPred - B.flow) / B.flow < 0.12, `静脈還流の式の予測 ${vrPred.toFixed(2)} と実際 ${B.flow.toFixed(2)} が 12% 以内`);

console.log('2) 1 つだけ変える');
let m;
m = run({ tbv: 5500 }); line('輸液 +500', m); ok(m.svTotal > B.svTotal && m.cvp > B.cvp && m.edv > B.edv, '血液量↑ → EDV・SV・CVP↑');
m = run({ tbv: 4000 }); line('出血 -1000', m); ok(m.flow < B.flow * 0.8 && m.map < B.map && m.cvp < B.cvp && m.pmsfSys < B.pmsfSys, '出血 → Pmsf・CVP・流量・血圧↓');
m = run({ vu: 3335 + 500 }); line('静脈拡張', m); ok(m.flow < B.flow && m.pmsfSys < B.pmsfSys, '無負荷血液量↑ → Pmsf・流量↓');
m = run({ ras: 0.93 * 1.5 }); line('体血管抵抗 x1.5', m); ok(m.map > B.map && m.svTotal < B.svTotal && m.esv > B.esv && m.ea > B.ea, '後負荷↑ → 血圧↑・SV↓・ESV↑・Ea↑');
m = run({ ras: 0.93 * 0.6 }); line('体血管抵抗 x0.6', m); ok(m.map < B.map && m.svTotal > B.svTotal, '後負荷↓ → 血圧↓・SV↑');
m = run({ eesLv: 2.63 * 0.35 }); line('左室収縮性 x0.35', m); ok(m.ef < 0.4 && m.esv > B.esv && m.edv > B.edv && m.pla > B.pla && m.flow < B.flow, '収縮性↓ → EF↓・ESV↑・EDV↑・左房圧↑・流量↓');
m = run({ eesLv: 2.63 * 1.6 }); line('左室収縮性 x1.6', m); ok(m.esv < B.esv && m.ef > B.ef, '収縮性↑ → ESV↓・EF↑');
m = run({ stiffLv: 1.6 }); line('左室の硬さ x1.6', m); ok(m.edv < B.edv && m.pla > B.pla && m.svTotal < B.svTotal, '拡張期の硬さ↑ → EDV↓・左房圧↑・SV↓（圧は高いのに前負荷は低い）');
m = run({ rap: 0.055 * 5 }); line('肺血管抵抗 x5', m); ok(m.pam > B.pam + 8 && m.rvEdv > B.rvEdv && m.cvp > B.cvp && m.flow < B.flow && m.edv < B.edv, '肺血管抵抗↑ → 肺動脈圧↑・右室拡大・CVP↑・流量↓・左室の充満↓');
m = run({ atrial: 0 }); line('心房収縮なし', m); ok(m.svTotal < B.svTotal, '心房収縮なし → SV↓');
m = run({ rvs: 0.12 }); line('静脈抵抗 x2', m); ok(m.flow < B.flow && m.cvp < B.cvp, '静脈抵抗↑ → 流量↓・CVP↓');

console.log('3) 心拍数');
const hrs = [40, 55, 70, 90, 110, 130, 150, 170, 190]; const cos = hrs.map(h => run({ hr: h }).flow);
console.log('   心拍数 ' + hrs.join(' ') + '\n   流量   ' + cos.map(x => x.toFixed(1)).join(' '));
const peak = hrs[cos.indexOf(Math.max(...cos))];
ok(peak >= 90 && peak <= 170, '流量が最大になる心拍数が 90〜170 の間（' + peak + '）');
ok(cos[0] < B.flow && cos[cos.length - 1] < Math.max(...cos), '徐脈と極端な頻脈で流量↓');
const st = hrs.map(h => run({ hr: h, relax: 1.5 }).flow); const peakSt = hrs[st.indexOf(Math.max(...st))];
console.log('   弛緩が遅い ' + st.map(x => x.toFixed(1)).join(' ')); ok(peakSt < peak, '弛緩が遅い心臓では最適な心拍数が低い（' + peakSt + '）');

console.log('4) 胸腔内圧・心膜');
m = run({ peep: 8 }); line('胸腔内圧 +8', m); ok(m.flow < B.flow && m.cvp > B.cvp && m.edv < B.edv, '胸腔内圧↑ → 流量↓・CVP は上がる・EDV↓');
m = run({ peep: 8, tbv: 4200 }); const m0 = run({ tbv: 4200 }); ok((m0.flow - m.flow) / m0.flow > (B.flow - run({ peep: 8 }).flow) / B.flow, '循環血液量が少ないほど陽圧の影響が大きい');
m = run({ vent: 'ppv', rr: 12 }, null, 60); line('陽圧換気', m); const ppvN = m._s.ppv;
m = run({ vent: 'ppv', rr: 12, tbv: 4200 }, null, 60); const ppvH = m._s.ppv;
console.log(`   脈圧変動: 正常 ${ppvN.toFixed(1)}%  出血 800 mL ${ppvH.toFixed(1)}%`); ok(ppvN < 13 && ppvH > 13, '脈圧変動は正常で 13% 未満、出血で 13% 超');
m = run({ vent: 'spont', rr: 12 }, null, 60); line('自発呼吸', m); ok(m.flow >= run({ vent: 'ppv', rr: 12 }, null, 60).flow, '自発呼吸のほうが陽圧換気より流量が多い');
m = run({ effusion: 250 }); line('心嚢液 250', m); ok(m.flow < B.flow * 0.8 && m.cvp > B.cvp + 4 && m.edv < B.edv && Math.abs(m.cvp - m.pla) < 4, 'タンポナーデ → 流量↓・CVP↑・EDV↓・左右の充満圧が近づく');

console.log('5) 弁膜症');
m = run({ as: 1 }); line('大動脈弁狭窄', m); const s = m._s; let grad = 0; s.advance(1.0, 0.001, x => { const g = x.P[0] - x.P[4]; if (g > grad) grad = g; });
console.log('   最大圧較差 ' + grad.toFixed(0) + ' mmHg'); ok(grad > 40 && m.esp > B.esp + 20, '狭窄 → 左室と大動脈の圧較差・左室収縮期圧↑');
m = run({ mr: 1 }); line('僧帽弁逆流', m); ok(m.regMv > 20 && m.svTotal > m.svFwd + 20 && m.pla > B.pla, '僧帽弁逆流 → 逆流量・全拍出>前方拍出・左房圧↑');
m = run({ ar: 1 }); line('大動脈弁逆流', m); ok(m.regAo > 20 && m.edv > B.edv && m.pp > B.pp, '大動脈弁逆流 → 逆流量・EDV↑・脈圧↑');
m = run({ ms: 1 }); line('僧帽弁狭窄', m); ok(m.pla > B.pla + 5 && m.edv < B.edv, '僧帽弁狭窄 → 左房圧↑・EDV↓');

console.log('6) 補助循環・反射');
const hf = run({ eesLv: 2.63 * 0.3 }); line('左心不全', hf);
m = run({ eesLv: 2.63 * 0.3, ecmo: 3 }); line(' ＋静脈脱血・動脈送血 3L', m); ok(m.map > hf.map && m.cvp < hf.cvp && m.flow > hf.flow && m.coNative < hf.coNative, '送血で血圧・全流量↑、CVP↓、自己拍出↓');
ok(m.esv > hf.esv, '後負荷が上がり左室の収縮末期容量が増える');
m = run({ eesLv: 2.63 * 0.3, lvad: 3 }); line(' ＋左室脱血 3L', m); ok(m.edv < hf.edv && m.pla < hf.pla && m.map > hf.map, '左室から脱血すると左室が小さくなり左房圧↓・血圧↑');
const b0 = run({ tbv: 4200 }); m = run({ tbv: 4200, reflex: 1, mapSet: B.map }, null, 90); line('出血＋反射', m); ok(m.map > b0.map && m.hr > 75, '反射ありで血圧が保たれ心拍数↑');
m = run({ reflex: 1, mapSet: B.map }, null, 60); ok(Math.abs(m.map - B.map) < 2 && Math.abs(m.hr - 70) < 3, '基準では反射を入れても変わらない');

console.log('7) 心機能曲線・充満圧');
const fc = B._s.functionCurve(); console.log('   ' + fc.map(p => `(${p.rap.toFixed(1)}, ${p.flow.toFixed(1)})`).join(' '));
let mono = true; for (let i = 1; i < fc.length; i++) if (fc[i].flow < fc[i - 1].flow - 0.05) mono = false; ok(mono && fc.length >= 8, '右房圧が上がるほど流量が増える（単調）');
console.log('   平均循環充満圧 ' + B._s.meanFillingPressure().toFixed(1) + ' mmHg'); ok(B._s.meanFillingPressure() > 6 && B._s.meanFillingPressure() < 12, '平均循環充満圧 6〜12');
const t0 = Date.now(); const s2 = new Sim({}); s2.advance(10, 0.001); const dt = Date.now() - t0; console.log('   10 秒ぶんの計算に ' + dt + ' ミリ秒'); ok(dt < 1500, '実時間より十分速い');
console.log(fail ? '\n失敗 ' + fail + ' 件' : '\nすべて合格');
process.exit(fail ? 1 : 0);
