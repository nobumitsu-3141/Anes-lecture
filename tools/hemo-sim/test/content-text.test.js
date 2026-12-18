/* 文言（図の読み方・用語集・出典）の検査
 *
 *   node test/content-text.test.js
 *
 * 確かめること
 *  1. 図の読み方と用語集が参照する出典の id が、すべて出典の一覧にある
 *  2. 出典のすべてに url があり、DOI・PubMed・PMC のいずれかで始まる
 *  3. 出典の id が重複しない。id は英小文字と数字だけ
 *  4. 略語のある用語に、英語のフルスペルがある
 *  5. 9 つの図すべてに、やさしい説明と正確な説明がある
 *  6. 絵文字と AI のモデル名が含まれない
 */
'use strict';

var path = require('path');
var ROOT = path.join(__dirname, '..');
var fs = require('fs');

var Content = require(path.join(ROOT, 'js/content/references.js'));
require(path.join(ROOT, 'js/content/glossary.js'));
require(path.join(ROOT, 'js/content/help.js'));

var VIEW_IDS = ['lv-loop', 'rv-loop', 'guyton2d', 'eq3d', 'waves', 'wiggers', 'schematic', 'oxygen', 'trends'];
var URL_OK = [
  'https://doi.org/',
  'https://pubmed.ncbi.nlm.nih.gov/',
  'https://pmc.ncbi.nlm.nih.gov/'
];
var LEVELS = ['本文', '抄録', '二次'];
var FILES = ['js/content/references.js', 'js/content/glossary.js', 'js/content/help.js'];

// AI のモデル名として書いてはいけない語
var BANNED = ['claude', 'gpt', 'chatgpt', 'gemini', 'llama', 'copilot', 'anthropic', 'openai', 'opus', 'sonnet', 'haiku'];

var pass = 0, fail = 0, failures = [];

function ok(cond, msg) {
  if (cond) { pass++; }
  else { fail++; failures.push(msg); console.log('  NG   ' + msg); }
  return !!cond;
}
function section(s) { console.log(' - ' + s); }

/* 絵文字（記号・絵文字の領域と異体字セレクタ、肌の色の修飾子）を探す */
function findEmoji(text) {
  var re = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{1F3FB}-\u{1F3FF}\u{2B00}-\u{2BFF}]/u;
  var m = re.exec(text);
  return m ? m[0] : null;
}

/* 文字列の値をすべて集める（入れ子の配列・オブジェクトをたどる） */
function collectStrings(node, where, out) {
  if (node == null) return out;
  if (typeof node === 'string') { out.push({ text: node, where: where }); return out; }
  if (typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    node.forEach(function (v, i) { collectStrings(v, where + '[' + i + ']', out); });
    return out;
  }
  Object.keys(node).forEach(function (k) { collectStrings(node[k], where + '.' + k, out); });
  return out;
}

/* ---------------------------------------------------- 1. 出典の一覧 */

section('出典の一覧');

var refs = Content.references;
ok(Array.isArray(refs) && refs.length > 0, '出典の一覧が配列である（' + (refs ? refs.length : 0) + ' 件）');

var ids = {};
refs.forEach(function (r, i) {
  var tag = '出典 ' + i + '（' + (r.id || 'id なし') + '）';
  ok(typeof r.id === 'string' && /^[a-z0-9]+$/.test(r.id), tag + ' の id が英小文字と数字だけ');
  ok(!ids[r.id], tag + ' の id が重複していない');
  ids[r.id] = true;
  ok(typeof r.authors === 'string' && r.authors.length > 0, tag + ' に著者がある');
  ok(typeof r.year === 'number' && r.year > 1900 && r.year < 2100, tag + ' に年がある');
  ok(typeof r.title === 'string' && r.title.length > 0, tag + ' に題名がある');
  ok(typeof r.journal === 'string' && r.journal.length > 0, tag + ' に誌名がある');
  ok(LEVELS.indexOf(r.level) >= 0, tag + ' の確認の段階が 本文・抄録・二次 のどれか');
  ok(typeof r.supports === 'string' && r.supports.length > 0, tag + ' に「何の根拠か」がある');
  var urlOk = typeof r.url === 'string' && URL_OK.some(function (p) { return r.url.indexOf(p) === 0; });
  ok(urlOk, tag + ' の url が DOI・PubMed・PMC のいずれかで始まる（' + r.url + '）');
});

/* ---------------------------------------------------- 2. 用語集 */

section('用語集');

var gl = Content.glossary;
ok(Array.isArray(gl) && gl.length >= 60, '用語が 60 語以上ある（' + (gl ? gl.length : 0) + ' 語）');

var terms = {};
gl.forEach(function (t, i) {
  var tag = '用語 ' + i + '（' + (t.term || '見出しなし') + '）';
  ok(typeof t.term === 'string' && t.term.length > 0, tag + ' に日本語の見出しがある');
  ok(!terms[t.term], tag + ' の見出しが重複していない');
  terms[t.term] = true;
  ok(typeof t.en === 'string', tag + ' に英語の欄がある');
  ok(typeof t.abbr === 'string', tag + ' に略語の欄がある');
  // 略語があるなら、英語のフルスペルが必ずある
  if (t.abbr) ok(t.en.length > 0, tag + ' は略語があるので英語のフルスペルがある');
  ok(typeof t.text === 'string' && t.text.length >= 10, tag + ' に説明がある');
  ok(Array.isArray(t.see), tag + ' の see が配列である');
  (t.see || []).forEach(function (id) {
    ok(!!ids[id], tag + ' の出典 ' + id + ' が一覧にある');
  });
});

/* ---------------------------------------------------- 3. 図の読み方 */

section('図の読み方');

var rd = Content.readings;
ok(rd && typeof rd === 'object', '図の読み方がある');

VIEW_IDS.forEach(function (vid) {
  var r = rd[vid];
  if (!ok(!!r, '図 ' + vid + ' の読み方がある')) return;
  ok(typeof r.simple === 'string' && r.simple.length >= 40, '図 ' + vid + ' にやさしい説明がある');
  ok(typeof r.precise === 'string' && r.precise.length >= 40, '図 ' + vid + ' に正確な説明がある');
  ok(Array.isArray(r.axes) && r.axes.length > 0, '図 ' + vid + ' に軸の説明がある');
  (r.axes || []).forEach(function (a, i) {
    ok(typeof a.name === 'string' && a.name.length > 0 &&
       typeof a.text === 'string' && a.text.length > 0, '図 ' + vid + ' の軸 ' + i + ' に名前と説明がある');
  });
  ok(Array.isArray(r.points) && r.points.length >= 3 && r.points.length <= 6,
    '図 ' + vid + ' の見どころが 3〜6 個（' + (r.points ? r.points.length : 0) + ' 個）');
  ok(Array.isArray(r.limits) && r.limits.length > 0, '図 ' + vid + ' に限界がある');
  ok(Array.isArray(r.sources) && r.sources.length > 0, '図 ' + vid + ' に出典がある');
  (r.sources || []).forEach(function (id) {
    ok(!!ids[id], '図 ' + vid + ' の出典 ' + id + ' が一覧にある');
  });
});

var extra = Object.keys(rd).filter(function (k) { return VIEW_IDS.indexOf(k) < 0; });
ok(extra.length === 0, '図の読み方に、知らない id が無い（' + extra.join('、') + '）');

/* ---------------------------------------------------- 4. 使い方・限界・注意書き */

section('使い方・限界・注意書き');

ok(Array.isArray(Content.howto) && Content.howto.length > 0 && Content.howto.length <= 5,
  '使い方が 5 項目以内（' + (Content.howto ? Content.howto.length : 0) + ' 項目）');
(Content.howto || []).forEach(function (h, i) {
  ok(typeof h.title === 'string' && h.title.length > 0 &&
     typeof h.text === 'string' && h.text.length > 0, '使い方 ' + i + ' に題と本文がある');
});

ok(Array.isArray(Content.limits) && Content.limits.length >= 8 && Content.limits.length <= 20,
  '限界が 8〜20 項目（' + (Content.limits ? Content.limits.length : 0) + ' 項目）');
(Content.limits || []).forEach(function (l, i) {
  ok(typeof l.title === 'string' && l.title.length > 0 &&
     typeof l.text === 'string' && l.text.length > 0, '限界 ' + i + ' に題と本文がある');
});

ok(typeof Content.notice === 'string' && Content.notice.length > 10, '注意書きがある');
ok(/治療/.test(Content.notice) && /教育/.test(Content.notice), '注意書きに「教育用」と「治療の判断に使わない」がある');

/* ---------------------------------------------------- 5. 絵文字・モデル名 */

section('絵文字と AI のモデル名');

var strings = [];
collectStrings(Content.references, 'references', strings);
collectStrings(Content.glossary, 'glossary', strings);
collectStrings(Content.readings, 'readings', strings);
collectStrings(Content.howto, 'howto', strings);
collectStrings(Content.limits, 'limits', strings);
collectStrings(Content.notice, 'notice', strings);

var emojiHit = null;
strings.forEach(function (s) {
  if (emojiHit) return;
  var e = findEmoji(s.text);
  if (e) emojiHit = s.where + ' に ' + JSON.stringify(e);
});
ok(!emojiHit, '文言に絵文字が含まれない（' + (emojiHit || 'なし') + '）');

// ファイル全体（コメントを含む）も見る
FILES.forEach(function (rel) {
  var src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  var e = findEmoji(src);
  ok(!e, rel + ' に絵文字が含まれない（' + (e ? JSON.stringify(e) : 'なし') + '）');
  var low = src.toLowerCase();
  BANNED.forEach(function (w) {
    // 英単語として現れるときだけを見る（著者名・誌名の一部との偶然の一致を避ける）
    var re = new RegExp('(^|[^a-z])' + w + '([^a-z]|$)');
    ok(!re.test(low), rel + ' に AI のモデル名らしい語「' + w + '」が含まれない');
  });
});

/* ---------------------------------------------------- 6. 画面に出る文の点検（第 7 回） */

section('画面に出る文に、内部の名前や記号が出ない');

/* 画面に出る文をすべて集める：内容（病態・介入・症例・つまみ・用語集・図の読み方・使い方・限界）と、
 * 画面の定義（数値の帯の札・「すべての数値」の行の名前・用語の吹き出し）。 */
require(path.join(ROOT, 'js/content/knobs.js'));
require(path.join(ROOT, 'js/content/presets.js'));
require(path.join(ROOT, 'js/content/interventions.js'));
require(path.join(ROOT, 'js/content/scenarios.js'));

var screenText = [];
['presets', 'interventions', 'scenarios', 'knobs', 'oxygenKnobs', 'glossary', 'readings', 'howto', 'limits', 'notice']
  .forEach(function (k) { collectStrings(Content[k], k, screenText); });

// 画面の定義（js/app-data.js）。ブラウザ用なので、必要な窓口だけ作って読み込む
global.window = { HemoApp: { _ui: { util: { f: function () { return ''; } } } }, HemoContent: Content };
require(path.join(ROOT, 'js/app-data.js'));
var D = global.window.HemoApp._ui.data;
D.TILES.forEach(function (t) {
  screenText.push({ text: t.lab, where: 'TILES.' + t.id + '.lab' });
  (t.parts || []).forEach(function (q, i) { screenText.push({ text: q, where: 'TILES.' + t.id + '.parts[' + i + ']' }); });
  if (t.short) screenText.push({ text: t.short, where: 'TILES.' + t.id + '.short' });
});
D.ALL_ROWS.forEach(function (g) {
  screenText.push({ text: g.g, where: 'ALL_ROWS.' + g.g });
  (g.rows || []).forEach(function (r, i) { screenText.push({ text: r.lab, where: 'ALL_ROWS.' + g.g + '[' + i + '].lab' }); });
});
collectStrings(D.glossary && D.glossary(), 'app-data.glossary', screenText);

// 出典の id を持つ欄（see・sources）は画面には出ない（著者・年に直して出る）ので、点検の対象から外す
screenText = screenText.filter(function (sx) { return !/\.(see|sources)\[\d+\]$/.test(sx.where); });

ok(screenText.length > 500, '画面に出る文を集めた（' + screenText.length + ' 件）');

// (a) 出典の内部の id（本文に「出典 xxx」の形や、id がそのまま出ること）
var idList = Object.keys(ids);
var hitId = null;
screenText.forEach(function (sx) {
  if (hitId) return;
  idList.forEach(function (id) {
    if (hitId) return;
    // id は英小文字＋数字なので、英字の前後が英字でないときだけ「出た」とみなす
    var re = new RegExp('(^|[^a-z0-9])' + id + '([^a-z0-9]|$)');
    if (re.test(sx.text)) hitId = sx.where + ' に 出典の id「' + id + '」';
  });
});
ok(!hitId, '画面の文に出典の内部の id が出ない（' + (hitId || 'なし') + '）');

// (b) つまみの内部の名前（key）が、つまみの名前・説明に出ないこと
var keyHit = null;
(Content.knobs || []).forEach(function (g) {
  (g.items || []).forEach(function (it) {
    var txt = [it.lab, it.desc, it.nullLabel].filter(Boolean).join(' ');
    var re = new RegExp('(^|[^A-Za-z])' + it.key + '([^A-Za-z]|$)');
    if (!keyHit && re.test(txt)) keyHit = 'つまみ「' + it.lab + '」の文に key「' + it.key + '」';
  });
});
ok(!keyHit, 'つまみの名前・説明に、計算の内部の名前（key）が出ない（' + (keyHit || 'なし') + '）');

// (c) 強調の記号（**・__・`）
var markHit = null;
screenText.forEach(function (sx) {
  if (markHit) return;
  var m = /\*\*|__|`/.exec(sx.text);
  if (m) markHit = sx.where + ' に ' + JSON.stringify(m[0]);
});
ok(!markHit, '画面の文に強調の記号（**・__・`）が出ない（' + (markHit || 'なし') + '）');

// (d) TeX の記号（^{ ・ _{ ・ バックスラッシュ）
var texHit = null;
screenText.forEach(function (sx) {
  if (texHit) return;
  var m = /\^\{|_\{|\\/.exec(sx.text);
  if (m) texHit = sx.where + ' に ' + JSON.stringify(m[0]);
});
ok(!texHit, '画面の文に TeX の記号（^{・_{・\\）が出ない（' + (texHit || 'なし') + '）');

// (e) 「?」の行き先（数値の帯・すべての数値・つまみ）が、用語集にある見出しを指すこと
function checkTerm(t, where) {
  if (!t) return;
  ok(!!terms[t], where + ' の「?」が用語集の見出し「' + t + '」を開く');
}
D.TILES.forEach(function (t) { checkTerm(t.term, '数値の帯「' + t.lab + '」'); });
D.ALL_ROWS.forEach(function (g) {
  (g.rows || []).forEach(function (r) { checkTerm(r.term, 'すべての数値「' + r.lab + '」'); });
});
(Content.knobs || []).forEach(function (g) {
  (g.items || []).forEach(function (it) { checkTerm(it.help, 'つまみ「' + it.lab + '」'); });
});
(Content.oxygenKnobs || []).forEach(function (it) { checkTerm(it.help, 'つまみ「' + it.lab + '」'); });

/* ---------------------------------------------------- 7. 画面の側のファイルの文（第 8 回）

   content-text の 6 は js/content/ の文だけを見ていたので、画面の側（js/patient.js・js/app-*.js・
   js/views/*.js・js/plot-kit.js）に残った取り残しを拾えなかった。ここでは、それらのファイルの文字列の
   うち「日本語を含むもの（＝利用者に見える文の材料）」を取り出して、同じ 4 つの規則で調べる。
   英字の内部の名前は、語の頭から見たときだけ数える（PubMed の「ubMed」のような途中の一致は拾わない）。
   単位と、医学で使う英字の略語は、下の UNIT_OK・ABBR_OK に挙げて除く。 */

section('画面の側のファイルの文に、内部の名前や記号が出ない');

var SCREEN_FILES = ['js/patient.js', 'js/app.js', 'js/app-data.js', 'js/app-engine.js', 'js/app-shell.js',
  'js/app-controls.js', 'js/app-panels.js', 'js/app-patient.js', 'js/plot-kit.js']
  .concat(fs.readdirSync(path.join(ROOT, 'js/views')).filter(function (f) { return /\.js$/.test(f); })
    .map(function (f) { return 'js/views/' + f; }));
var UNIT_OK = ['mmHg', 'mL', 'dL', 'cmH', 'kPa', 'mEq', 'mOsm'];
var ABBR_OK = ['mPAP', 'mPa', 'pH'];
var JP_CHAR = /[\u3040-\u30ff\u3400-\u9fff\u3001\u3002\u300c\u300d\uff08\uff09]/;

function screenLiterals(rel) {
  var src = fs.readFileSync(path.join(ROOT, rel), 'utf8'), out = [];
  var re = /'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"/g, m;
  while ((m = re.exec(src))) {
    var txt = m[1] !== undefined ? m[1] : m[2];
    if (!JP_CHAR.test(txt)) continue;
    out.push({ text: txt, where: rel + ':' + src.slice(0, m.index).split('\n').length });
  }
  return out;
}
var srcText = [];
SCREEN_FILES.forEach(function (rel) { srcText = srcText.concat(screenLiterals(rel)); });
ok(srcText.length > 300, '画面の側のファイルから、日本語を含む文字列を集めた（' + srcText.length + ' 件）');

function camelIn(txt) {
  var re = /(^|[^A-Za-z])([a-z][a-z0-9]*[A-Z][A-Za-z0-9]*)/g, m, out = [];
  while ((m = re.exec(txt))) {
    var w = m[2];
    var allowed = UNIT_OK.concat(ABBR_OK).some(function (a) { return w === a || w.indexOf(a) === 0; });
    if (!allowed) out.push(w);
  }
  return out;
}
var srcHits = { id: [], camel: [], mark: [], tex: [] };
srcText.forEach(function (sx) {
  idList.forEach(function (id) {
    var re = new RegExp('(^|[^a-z0-9])' + id + '([^a-z0-9]|$)');
    if (re.test(sx.text)) srcHits.id.push(sx.where + ' 「' + id + '」');
  });
  camelIn(sx.text).forEach(function (w) { srcHits.camel.push(sx.where + ' 「' + w + '」'); });
  if (/\*\*|__|`/.test(sx.text)) srcHits.mark.push(sx.where);
  if (/\^\{|_\{|\\\\/.test(sx.text)) srcHits.tex.push(sx.where);
});
ok(!srcHits.id.length, '画面の側のファイルの文に出典の内部の id が出ない（' + (srcHits.id.slice(0, 4).join('／') || 'なし') + '）');
ok(!srcHits.camel.length, '画面の側のファイルの文に英字の内部の名前が出ない（' + (srcHits.camel.slice(0, 4).join('／') || 'なし') + '）');
ok(!srcHits.mark.length, '画面の側のファイルの文に強調の記号が出ない（' + (srcHits.mark.slice(0, 4).join('／') || 'なし') + '）');
ok(!srcHits.tex.length, '画面の側のファイルの文に TeX の記号が出ない（' + (srcHits.tex.slice(0, 4).join('／') || 'なし') + '）');

/* ---------------------------------------------------- まとめ */

console.log('');
console.log('合格 ' + pass + ' 件、不合格 ' + fail + ' 件');
if (fail) {
  console.log('');
  failures.forEach(function (f) { console.log('  × ' + f); });
  process.exit(1);
}
console.log('出典 ' + refs.length + ' 件、用語 ' + gl.length + ' 語、図 ' + VIEW_IDS.length + ' つ、画面に出る文 ' + screenText.length + ' 件。');
