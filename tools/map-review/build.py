# 構成マップ見直し提案：ページ（site/）と Markdown（drafts/）を作る。
# 使い方: python3 -I tools/map-review/build.py
# 入力: src/r1_findings.json（1 回目の査読）、src/pubmed_check.json（PubMed との機械照合）、
#       src/refs.json（書誌）、src/verify.json（再点検の結果。なくても動く）、synthesis.py（まとめ役の文章）
import json, os, re, html, sys, importlib.util

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(HERE, 'src')

def load(name, default=None):
    p = os.path.join(SRC, name)
    if not os.path.exists(p):
        return default
    return json.load(open(p, encoding='utf-8'))

spec = importlib.util.spec_from_file_location('synthesis', os.path.join(HERE, 'synthesis.py'))
S = importlib.util.module_from_spec(spec)
spec.loader.exec_module(S)

R1 = load('r1_findings.json')
CHECK = {r['id']: r for r in load('pubmed_check.json')}
REFS = load('refs.json')
VER = load('verify.json', {})

SEC = [  # 1 回目の査読の担当：キー、ID に使う短い名前、説明
    ('overall', '全体', '全体構成とレベル分け'),
    ('gas-exchange', 'ガス交換', 'B1〜B3 ガス交換'),
    ('ventilation', '換気', 'B4 人工呼吸器設定'),
    ('delivery-perfusion', '運搬灌流', 'C1・C2 酸素運搬と灌流'),
    ('determinants', '4要素', 'C3 循環の 4 要素'),
    ('pvloop-heartlung', 'PV心肺', 'C4・C5 PV loop と心肺相互作用'),
    ('frontier', '横断', '章の境目の漏れと最先端'),
]
SHORT = {k: s for k, s, _ in SEC}

def disp_id(orig):
    m = re.match(r'^(.*)-F(\d+)$', orig)
    return f'{SHORT[m.group(1)]}-{m.group(2)}'

def auto_chapter(w):
    w = re.sub(r'^新設[：:]\s*', '', w)
    best = None
    for c in ['C3-1', 'C3-2', 'C3-3', 'C3-4', 'B1', 'B2', 'B3', 'B4', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6']:
        m = re.search(re.escape(c) + r'(?![0-9-])', w)
        if m and (best is None or m.start() < best[0]):
            best = (m.start(), c)
    if best:
        return best[1]
    if re.search(r'0 目的|「0 目的」', w):
        return '0'
    if re.search(r'A 気道|気道確保', w):
        return 'A'
    return '全体'

# ---------- 提案の一覧 ----------
props = []
for key, short, _ in SEC:
    v = R1['review:' + key]
    ver = (VER.get(key) or {})
    vf = {f['id']: f for f in ver.get('findings', [])}
    ve = {e['id']: e for e in ver.get('evidence_checks', [])}
    for i, f in enumerate(v['findings'], 1):
        orig = f'{key}-F{i}'
        chap = S.CHAPTER_OVERRIDES.get(orig) or auto_chapter(f['where'])
        text = ' '.join([f['where'], f['proposal'], f['reason']])
        topics = [name for name, pat in S.TOPICS if re.search(pat, text)]
        if f['kind'] == 'レベル分け' and 'レベル分け' not in topics:
            topics.append('レベル分け')
        evs = []
        for j, e in enumerate(f.get('evidence') or [], 1):
            c = CHECK.get(f'{orig}-E{j}', {})
            pmid = c.get('pmid') or ''
            doi = (REFS.get(pmid, {}).get('doi') if pmid else '') or re.sub(r'^(https?://(dx\.)?doi\.org/|doi:\s*)', '', (e.get('doi') or '').strip(), flags=re.I)
            url = ('https://doi.org/' + doi) if doi else (f'https://pubmed.ncbi.nlm.nih.gov/{pmid}/' if pmid else '')
            a = ve.get(f'F{i}-E{j}')
            if not pmid:
                m = 'none'
            elif 'PubMedに抄録なし' in c.get('flags', []):
                m = 'noabs'
            elif c.get('missing'):
                m = 'num'
            else:
                m = 'ok'
            anote = ''
            if a:
                m = {'一致': 'read', '部分一致': 'part', '不一致': 'bad', '抄録では確認できず': 'full'}.get(a['verdict'], m)
                anote = (a.get('note') or '').strip()
            evs.append(dict(claim=e.get('claim', ''), source=e.get('source', ''), pmid=pmid, doi=doi, url=url,
                            caveat=e.get('caveat', '') or '', support=e.get('support', ''), m=m, anote=anote))
        vv = vf.get(f'F{i}')
        vlabel = vv['verdict'] if vv else '未実施'
        p = dict(id=disp_id(orig), orig=orig, sec=key, chapter=chap, kind=f['kind'], level=f['level'], priority=f['priority'],
                 where=f['where'], proposal=f['proposal'], reason=f['reason'], topics=topics, evidence=evs, vlabel=vlabel,
                 v=dict(check=(vv.get('physiology_check') or '').strip(), corrected=(vv.get('corrected') or '').strip(),
                        conflict=(vv.get('decision_conflict') or '').strip()) if vv else None,
                 note=S.NOTES.get(orig, ''))
        props.append(p)

PRI = {'高': 0, '中': 1, '低': 2}
CH_ORDER = {c[0]: n for n, c in enumerate(S.CHAPTERS)}
props.sort(key=lambda p: (CH_ORDER.get(p['chapter'], 99), PRI.get(p['priority'], 9), p['orig']))
BYID = {p['orig']: p for p in props}
unknown = sorted({p['chapter'] for p in props} - set(CH_ORDER))
if unknown:
    print('章の定義にないキー:', unknown)

# ---------- 文章の変換 ----------
def refs_html(ids):
    out = []
    for x in [t.strip() for t in ids.split(',') if t.strip()]:
        if x in BYID:
            out.append(f'<button type="button" class="ref" data-id="{html.escape(BYID[x]["id"])}">{html.escape(BYID[x]["id"])}</button>')
        else:
            print('未知の提案 ID:', x)
    return ' '.join(out)

def inl(t):
    t = html.escape(t, quote=False)
    t = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', t)
    t = re.sub(r'\[([^\]]+)\]\((https?://[^)\s]+)\)', r'<a href="\2" target="_blank" rel="noopener">\1</a>', t)
    t = re.sub(r'\{([a-z\-]+-F\d+(?:\s*,\s*[a-z\-]+-F\d+)*)\}', lambda m: refs_html(m.group(1)), t)
    return t

def inl_md(t):
    return re.sub(r'\{([a-z\-]+-F\d+(?:\s*,\s*[a-z\-]+-F\d+)*)\}',
                  lambda m: '〔' + '・'.join(BYID[x.strip()]['id'] for x in m.group(1).split(',') if x.strip() in BYID) + '〕', t)

def li_html(items):
    out = []
    for it in items:
        if isinstance(it, (tuple, list)):
            out.append('<li>' + inl(it[0]) + '<ul>' + li_html(it[1]) + '</ul></li>')
        else:
            out.append('<li>' + inl(it) + '</li>')
    return ''.join(out)

def li_md(items, depth=0, mark='- '):
    out = []
    for n, it in enumerate(items, 1):
        m = (f'{n}. ' if mark == '1' else '- ')
        if isinstance(it, (tuple, list)):
            out.append('  ' * depth + m + inl_md(it[0]))
            out.extend(li_md(it[1], depth + 1))
        else:
            out.append('  ' * depth + m + inl_md(it))
    return out

def blocks_html(blocks):
    out = []
    for b in blocks:
        k = b[0]
        if k in ('h2', 'h3', 'h4'):
            out.append(f'<{k}>{inl(b[1])}</{k}>')
        elif k == 'p':
            out.append(f'<p>{inl(b[1])}</p>')
        elif k == 'lead':
            out.append(f'<p class="lead">{inl(b[1])}</p>')
        elif k == 'note':
            out.append(f'<div class="note">{inl(b[1])}</div>')
        elif k == 'ul':
            out.append('<ul>' + li_html(b[1]) + '</ul>')
        elif k == 'ol':
            out.append('<ol>' + li_html(b[1]) + '</ol>')
        elif k == 'table':
            th = ''.join(f'<th>{inl(c)}</th>' for c in b[1])
            trs = ''.join('<tr>' + ''.join(f'<td>{inl(c)}</td>' for c in r) + '</tr>' for r in b[2])
            out.append(f'<div class="tablebox"><table><thead><tr>{th}</tr></thead><tbody>{trs}</tbody></table></div>')
    return '\n'.join(out)

def blocks_md(blocks):
    out = []
    for b in blocks:
        k = b[0]
        if k == 'h2': out += ['', '## ' + inl_md(b[1]), '']
        elif k == 'h3': out += ['', '### ' + inl_md(b[1]), '']
        elif k == 'h4': out += ['', '#### ' + inl_md(b[1]), '']
        elif k in ('p', 'lead'): out += [inl_md(b[1]), '']
        elif k == 'note': out += ['> ' + inl_md(b[1]), '']
        elif k == 'ul': out += li_md(b[1]) + ['']
        elif k == 'ol': out += li_md(b[1], mark='1') + ['']
        elif k == 'table':
            out.append('| ' + ' | '.join(inl_md(c) for c in b[1]) + ' |')
            out.append('|' + '---|' * len(b[1]))
            for r in b[2]:
                out.append('| ' + ' | '.join(inl_md(c).replace('\n', ' ') for c in r) + ' |')
            out.append('')
    return '\n'.join(out)

# ---------- 章立て案 ----------
MK = {'＋': ('mk-add', '新設'), '→': ('mk-move', '移動'), '△': ('mk-edit', '書き換え'), '×': ('mk-del', '統合・削除'), '＝': ('mk-keep', 'そのまま')}
LVC = {'研': ('lv-res', '研修医'), '専': ('lv-fel', '専攻医'), '上': ('lv-sen', '上級'), '全': ('lv-all', '全レベル')}

def parse_outline(text):
    root = dict(children=[], depth=-1)
    stack = [root]
    for raw in text.strip('\n').split('\n'):
        if not raw.strip():
            continue
        ind = (len(raw) - len(raw.lstrip(' '))) // 2
        t = raw.strip()
        node = dict(children=[], depth=ind, cls='', mk='', lv=[], text='')
        if t.startswith('## '):
            node['cls'] = 'h2'; t = t[3:]
        elif t.startswith('# '):
            node['cls'] = 'h1'; t = t[2:]
        if t[:1] in MK:
            node['mk'] = t[0]; t = t[1:].strip()
        node['text'] = t
        while stack[-1]['depth'] >= ind:
            stack.pop()
        stack[-1]['children'].append(node)
        stack.append(node)
    return root

def lv_html(t):
    return re.sub(r'【([研専上全])】', lambda m: f'<span class="chip lv {LVC[m.group(1)][0]}" title="{LVC[m.group(1)][1]}">{m.group(1)}</span>', t)

def outline_html(node):
    out = []
    for c in node['children']:
        mk = f'<span class="mk {MK[c["mk"]][0]}" title="{MK[c["mk"]][1]}">{c["mk"]}</span>' if c['mk'] else ''
        out.append(f'<li class="{c["cls"]}"><div class="row">{mk}<span class="tx">{lv_html(inl(c["text"]))}</span></div>')
        if c['children']:
            out.append('<ul>' + outline_html(c) + '</ul>')
        out.append('</li>')
    return ''.join(out)

def outline_md(node, depth=0):
    out = []
    for c in node['children']:
        if c['cls'] == 'h1':
            out += ['', '### ' + (c['mk'] + ' ' if c['mk'] else '') + inl_md(c['text']), '']
            out += outline_md(c, 0)
        else:
            out.append('  ' * depth + '- ' + (c['mk'] + ' ' if c['mk'] else '') + ('**' + inl_md(c['text']) + '**' if c['cls'] == 'h2' else inl_md(c['text'])))
            out += outline_md(c, depth + 1)
    return out

OUT_TREE = parse_outline(S.OUTLINE)
legend = ('<div class="legend">' + ''.join(f'<span><span class="mk {v[0]}" style="display:inline-block;width:1.5em;text-align:center;border-radius:4px">{k}</span> {v[1]}</span>' for k, v in MK.items())
          + ''.join(f'<span><span class="chip lv {v[0]}">{k}</span> {v[1]}</span>' for k, v in LVC.items())
          + '<span>灰色の札＝根拠になった提案（押すと一覧でその提案を表示）</span></div>')
OUTLINE_HTML = ('<div class="prose">' + blocks_html(S.OUTLINE_INTRO) + '</div>' + legend + '<ul class="tree">' + outline_html(OUT_TREE) + '</ul>')

# ---------- レベル分け表 ----------
def levels_html():
    out = ['<div class="prose">' + blocks_html(S.LEVELS_INTRO) + '</div>']
    for key, short, label in SEC:
        lm = R1['review:' + key].get('level_map') or []
        if not lm:
            continue
        out.append(f'<h3>{html.escape(label)}</h3><div class="tablebox"><table><thead><tr><th>項目</th><th>レベル</th><th>補足</th></tr></thead><tbody>')
        for m in lm:
            lv = {'研修医': 'lv-res', '専攻医': 'lv-fel', '上級': 'lv-sen'}.get(m.get('level'), 'lv-all')
            out.append(f'<tr><td>{html.escape(m.get("node", ""))}</td><td><span class="chip lv {lv}">{html.escape(m.get("level", ""))}</span></td><td>{html.escape(m.get("note", "") or "")}</td></tr>')
        out.append('</tbody></table></div>')
    return '\n'.join(out)

def levels_md():
    out = [blocks_md(S.LEVELS_INTRO)]
    for key, short, label in SEC:
        lm = R1['review:' + key].get('level_map') or []
        if not lm:
            continue
        out += ['', f'### {label}', '', '| 項目 | レベル | 補足 |', '|---|---|---|']
        for m in lm:
            out.append(f'| {m.get("node", "")} | {m.get("level", "")} | {(m.get("note", "") or "").replace(chr(10), " ")} |')
    return '\n'.join(out)

def glossary_html():
    rows = ''.join(f'<tr><td><b>{html.escape(a)}</b></td><td>{html.escape(f)}</td><td>{html.escape(j)}</td></tr>' for a, f, j in S.GLOSSARY)
    return ('<h2>略語</h2><p>このページと提案の中に出てくる略語です。</p>'
            f'<div class="tablebox"><table><thead><tr><th>略語</th><th>フルスペル</th><th>日本語</th></tr></thead><tbody>{rows}</tbody></table></div>')

# ---------- 件数 ----------
n_ev = sum(len(p['evidence']) for p in props)
cnt = {}
for p in props:
    for e in p['evidence']:
        cnt[e['m']] = cnt.get(e['m'], 0) + 1
vc = {}
for p in props:
    vc[p['vlabel']] = vc.get(p['vlabel'], 0) + 1
STATS = dict(n=len(props), n_ev=n_ev, ev=cnt, ver=vc)
print('提案', len(props), '根拠', n_ev, cnt, vc)

# ---------- ページ ----------
chapters = [dict(key=k, short=s, label=l, lead=lead) for k, s, l, lead in S.CHAPTERS if any(p['chapter'] == k for p in props)]
data = dict(
    chapters=chapters,
    kinds=sorted({p['kind'] for p in props}, key=lambda x: ['誤り', '表現', '順番', '構成', '重複', '漏れ', '最先端', 'レベル分け', '削除候補'].index(x)),
    topics=[t for t, _ in S.TOPICS if any(t in p['topics'] for p in props)],
    verdicts=[x for x in ['採用可', '修正して採用可', '不採用', '未実施'] if x in vc],
    proposals=[{k: p[k] for k in ('id', 'chapter', 'kind', 'level', 'priority', 'where', 'proposal', 'reason', 'topics', 'evidence', 'vlabel', 'v', 'note')} for p in props],
)
SITE = os.path.join(HERE, 'site')
os.makedirs(SITE, exist_ok=True)
json.dump(data, open(os.path.join(SITE, 'proposals.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
tpl = open(os.path.join(HERE, 'template.html'), encoding='utf-8').read()
page = (tpl.replace('{{SUBTITLE}}', html.escape(S.SUBTITLE.format(**STATS)))
        .replace('{{SUMMARY}}', blocks_html(S.summary(STATS)))
        .replace('{{OUTLINE}}', OUTLINE_HTML)
        .replace('{{LEVELS}}', levels_html())
        .replace('{{GLOSSARY}}', glossary_html())
        .replace('{{FOOTER}}', inl(S.FOOTER)))
assert '{{' not in page, re.findall(r'\{\{[A-Z_]+\}\}', page)
open(os.path.join(SITE, 'index.html'), 'w', encoding='utf-8').write(page)

# ---------- Markdown ----------
EVS = {'ok': '書誌は PubMed と一致。主張の数値は抄録に出てくる（機械照合）', 'read': '抄録と読み比べ：一致', 'part': '抄録と読み比べ：部分一致', 'bad': '抄録と読み比べ：不一致',
       'full': '書誌は一致。数値は抄録になく本文由来（本文は未照合）', 'noabs': '書誌は一致。PubMed に抄録なし（内容は未照合）', 'none': '文献の特定なし（未照合）',
       'num': '書誌は一致。数値の一部が抄録にない（未判定）'}
md = ['# 構成マップ見直し提案', '', S.SUBTITLE.format(**STATS), '', blocks_md(S.summary(STATS)), '', blocks_md(S.OUTLINE_INTRO),
      '記号：＋ 新設／→ 移動／△ 書き換え／× 統合・削除／＝ そのまま。【研】研修医【専】専攻医【上】上級【全】全レベル。〔 〕は根拠になった提案の番号。', '']
md += outline_md(OUT_TREE)
md += ['', '## 提案の一覧（全件）', '']
for ch in chapters:
    g = [p for p in props if p['chapter'] == ch['key']]
    md += ['', f'### {ch["label"]}（{len(g)} 件）', '']
    if ch['lead']:
        md += [ch['lead'], '']
    for p in g:
        md += [f'#### {p["id"]}　［{p["level"]}／{p["kind"]}／優先度 {p["priority"]}／検証：{p["vlabel"]}］', '',
               f'- **場所**：{p["where"]}', '- **提案**：' + p['proposal'].replace('\n', '\n  '), '- **理由**：' + p['reason'].replace('\n', '\n  ')]
        if p['v']:
            if p['v']['check'] and p['v']['check'] != '問題なし':
                md.append('- **再点検での指摘**：' + p['v']['check'].replace('\n', '\n  '))
            if p['v']['corrected']:
                md.append('- **直す点**：' + p['v']['corrected'].replace('\n', '\n  '))
            if p['v']['conflict']:
                md.append('- **以前の決定との関係**：' + p['v']['conflict'].replace('\n', '\n  '))
        if p['note']:
            md.append('- **まとめ役の注記**：' + p['note'])
        if p['evidence']:
            md.append('- **根拠の文献**')
            for e in p['evidence']:
                src = f'[{e["source"]}]({e["url"]})' if e['url'] else e['source']
                md.append(f'  - {e["claim"]}（{src}' + (f'、PMID {e["pmid"]}' if e['pmid'] else '') + f'）〔{EVS[e["m"]]}' + (f'：{e["anote"]}' if e['anote'] else '') + '〕'
                          + (f' 注意：{e["caveat"]}' if e['caveat'] else ''))
        md.append('')
md += ['', levels_md(), '', '## 略語', '', '| 略語 | フルスペル | 日本語 |', '|---|---|---|']
md += [f'| {a} | {f} | {j} |' for a, f, j in S.GLOSSARY]
md += ['', '---', '', inl_md(S.FOOTER), '']
mdp = os.path.join(ROOT, 'drafts', '構成マップ_見直し提案.md')
open(mdp, 'w', encoding='utf-8').write('\n'.join(md))
print('書き出し:', os.path.join(SITE, 'index.html'), os.path.getsize(os.path.join(SITE, 'index.html')), '/', os.path.getsize(os.path.join(SITE, 'proposals.json')), '/', mdp, os.path.getsize(mdp))
