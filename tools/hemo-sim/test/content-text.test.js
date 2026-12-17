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

ok(Array.isArray(Content.limits) && Content.limits.length >= 8 && Content.limits.length <= 15,
  '限界が 8〜15 項目（' + (Content.limits ? Content.limits.length : 0) + ' 項目）');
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

/* ---------------------------------------------------- まとめ */

console.log('');
console.log('合格 ' + pass + ' 件、不合格 ' + fail + ' 件');
if (fail) {
  console.log('');
  failures.forEach(function (f) { console.log('  × ' + f); });
  process.exit(1);
}
console.log('出典 ' + refs.length + ' 件、用語 ' + gl.length + ' 語、図 ' + VIEW_IDS.length + ' つ。');
