# 構成マップ見直し提案 第 2 回：ページ（site2/index.html）と Markdown（drafts/）を作る。
# 使い方: python3 -I tools/map-review/build2.py
# 入力: src/round2.json（査読と照合の結果）、src/round2_pubmed.json（PubMed との機械照合）、synthesis2.py（まとめ役の文章）
import json, os, re, html, importlib.util
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(HERE, 'src')
spec = importlib.util.spec_from_file_location('synthesis2', os.path.join(HERE, 'synthesis2.py'))
S = importlib.util.module_from_spec(spec)
spec.loader.exec_module(S)
R2 = json.load(open(os.path.join(SRC, 'round2.json'), encoding='utf-8'))
PM_PATH = os.path.join(SRC, 'round2_pubmed.json')
PM = json.load(open(PM_PATH, encoding='utf-8')) if os.path.exists(PM_PATH) else {}


def clean_doi(d):
    return re.sub(r'^(https?://(dx\.)?doi\.org/|doi:\s*)', '', (d or '').strip(), flags=re.I).rstrip('.')


def det_key(s):
    return (re.sub(r'\D', '', s.get('pmid') or '')) + '|' + clean_doi(s.get('doi')).lower() + '|' + (s.get('cite') or '').strip()


def raw_key(s):
    return (s.get('pmid') or '') + '|' + (s.get('doi') or '') + '|' + (s.get('cite') or '')


def esc(t):
    return html.escape(t or '', quote=False)


def unstar(t):
    """資料で付けた「★新」「★変」の印を、地図の文言の引用から外す。"""
    return re.sub(r'★[新変]\s*', '', t or '').strip()


def inl(t):
    t = html.escape(t or '', quote=False)
    t = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', t)
    t = re.sub(r'\[([^\]]+)\]\((https?://[^)\s]+)\)', r'<a href="\2" target="_blank" rel="noopener">\1</a>', t)
    t = re.sub(r'\{unit:([A-Za-z0-9]+)\|([^}]+)\}', r'<button type="button" class="ref" data-goto="\1">\2</button>', t)
    return t


def inl_md(t):
    return re.sub(r'\{unit:([A-Za-z0-9]+)\|([^}]+)\}', r'「\2」', t or '')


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
        elif k in ('ul', 'ol'):
            out.append(f'<{k}>' + ''.join('<li>' + inl(x) + '</li>' for x in b[1]) + f'</{k}>')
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
        elif k == 'ul': out += ['- ' + inl_md(x) for x in b[1]] + ['']
        elif k == 'ol': out += [f'{n}. ' + inl_md(x) for n, x in enumerate(b[1], 1)] + ['']
        elif k == 'table':
            out.append('| ' + ' | '.join(inl_md(c) for c in b[1]) + ' |')
            out.append('|' + '---|' * len(b[1]))
            out += ['| ' + ' | '.join(inl_md(c).replace('\n', ' ') for c in r) + ' |' for r in b[2]]
            out.append('')
    return '\n'.join(out)


# ---------- 出典の表示 ----------
def fixed(s, unit):
    """まとめ役が書誌を直した出典（synthesis2.SOURCE_FIXES）。"""
    return getattr(S, 'SOURCE_FIXES', {}).get((unit, (s.get('cite') or '').strip()))


def src_status(s, unit):
    """(記号, 短い説明, クラス) を返す。まとめ役の訂正 → 照合担当の照合 → 機械照合 → 査読者の申告 の順で使う。"""
    fx = fixed(s, unit)
    if fx:
        return '△', 'まとめ役が書誌を訂正：' + fx['note'], 'v-fix'
    u = R2.get(unit, {})
    vmap = {}
    for f in u.get('flat') or []:
        vmap[f['key']] = f['id']
    ver = {v['id']: v for v in ((u.get('verify') or {}).get('sources') or [])}
    v = ver.get(vmap.get(raw_key(s), ''))
    d = PM.get(det_key(s))
    dtxt = ''
    if d:
        if d['status'] == 'flag':
            dtxt = '書誌に食い違い（' + '；'.join(d['flags']) + '）'
        elif d['status'] == 'notfound':
            dtxt = 'PubMed で見つからない'
    if v:
        cv = v.get('claim_verdict')
        note = (v.get('note') or '').strip()
        if not v.get('found', True):
            return '✕', '照合：文献が見つからない' + ('。' + note if note else ''), 'v-no'
        if cv == '一致' and not dtxt:
            return '✓', '照合：一致', 'v-ok'
        if cv == '部分一致':
            return '△', '照合：部分一致' + ('。' + note if note else ''), 'v-fix'
        if cv == '不一致':
            return '✕', '照合：不一致' + ('。' + note if note else ''), 'v-no'
        if cv in ('抄録なし', '確認できず'):
            return '―', '照合：' + cv + ('。' + note if note else ''), 'v-na'
        if dtxt:
            return '△', dtxt, 'v-fix'
    if dtxt:
        return ('✕' if d['status'] == 'notfound' else '△'), dtxt, ('v-no' if d['status'] == 'notfound' else 'v-fix')
    if d and d['status'] in ('ok', 'num', 'noabs'):
        base = {'ok': '書誌は PubMed と一致', 'num': '書誌は PubMed と一致（数値の一部は抄録になく、本文は未照合）', 'noabs': '書誌は PubMed と一致（抄録なし）'}[d['status']]
        if s.get('support') == '前回確認済み':
            base += '。前回確認済み'
        return ('✓' if d['status'] == 'ok' else '―'), base, ('v-ok' if d['status'] == 'ok' else 'v-na')
    sup = s.get('support') or ''
    if sup == 'ウェブで確認':
        return '―', 'PubMed になく、ウェブで存在を確認（査読者の申告）', 'v-na'
    if sup == '前回確認済み':
        return '✓', '前回確認済み', 'v-ok'
    return '―', '未照合', 'v-na'


def src_url(s, unit=None):
    fx = fixed(s, unit) if unit else None
    if fx:
        return 'https://doi.org/' + fx['doi']
    d = PM.get(det_key(s)) or {}
    doi = d.get('doi') or clean_doi(s.get('doi'))
    pmid = d.get('pmid') or re.sub(r'\D', '', s.get('pmid') or '')
    if doi:
        return 'https://doi.org/' + doi.replace('(', '%28').replace(')', '%29')
    if pmid:
        return f'https://pubmed.ncbi.nlm.nih.gov/{pmid}/'
    return ''


def srcs_html(sources, unit):
    if not sources:
        return ''
    out = ['<ul class="srcs">']
    for s in sources:
        mk, txt, cls = src_status(s, unit)
        url = src_url(s, unit)
        name = f'<a href="{esc(url)}" target="_blank" rel="noopener">{esc(s.get("cite"))}</a>' if url else esc(s.get('cite'))
        kind = f'［{esc(s.get("kind"))}］' if s.get('kind') else ''
        claim = esc(s.get('claim') or s.get('why') or '')
        out.append(f'<li><span class="mk2 {cls}">{mk}</span> {name}{kind}　{claim}<br><span class="{cls}">{esc(txt)}</span></li>')
    out.append('</ul>')
    return ''.join(out)


def srcs_md(sources, unit, indent='  '):
    out = []
    for s in sources or []:
        mk, txt, cls = src_status(s, unit)
        url = src_url(s, unit)
        name = f'[{s.get("cite")}]({url})' if url else (s.get('cite') or '')
        out.append(f'{indent}- {mk} {name}：{s.get("claim") or s.get("why") or ""}〔{txt}〕')
    return out


# ---------- 順番の木 ----------
MK = {'＝': ('mk-keep', 'そのまま'), '△': ('mk-edit', '書き換え'), '→': ('mk-move', '移動'), '＋': ('mk-add', '新設'), '×': ('mk-del', '統合・削除')}
LV = {'研': ('lv-res', '研修医'), '専': ('lv-fel', '専攻医'), '上': ('lv-sen', '上級'), '全': ('lv-all', '全レベル')}
LVN = {'研修医': 'lv-res', '専攻医': 'lv-fel', '上級': 'lv-sen'}


def tree_html(outline):
    if not outline:
        return ''
    out = ['<ul class="tree">']
    base = min(o.get('depth', 1) for o in outline)
    cur = base
    first = True
    for o in outline:
        d = max(base, int(o.get('depth', base)))
        if not first:
            if d > cur:
                out.append('<ul>' * (d - cur))
            elif d < cur:
                out.append('</li>' + '</ul></li>' * (cur - d))
            else:
                out.append('</li>')
        first = False
        cur = d
        mk = o.get('mark') or '＝'
        mkc, mkt = MK.get(mk, MK['＝'])
        lv = o.get('level') or ''
        lvh = f'<span class="chip lv {LV[lv][0]}" title="{LV[lv][1]}">{lv}</span>' if lv in LV else ''
        note = f'<span class="nt">{esc(o.get("note"))}</span>' if o.get('note') else ''
        cls = 'h2' if d == base else ''
        out.append(f'<li class="{cls}"><div class="row"><span class="mk {mkc}" title="{mkt}">{mk}</span>{lvh}<span class="tx">{esc(o.get("text"))}</span>{note}</div>')
    out.append('</li>' + '</ul></li>' * (cur - base) + '</ul>')
    return ''.join(out)


def tree_md(outline):
    out = []
    if not outline:
        return out
    base = min(o.get('depth', 1) for o in outline)
    for o in outline:
        d = max(base, int(o.get('depth', base))) - base
        lv = f'【{o["level"]}】' if o.get('level') else ''
        note = f'（{o["note"]}）' if o.get('note') else ''
        out.append('  ' * d + f'- {o.get("mark") or "＝"} {lv}{o.get("text")}{note}')
    return out


LEGEND = ('<div class="legend">' + ''.join(f'<span><span class="mk {v[0]}" style="display:inline-block;width:1.5em;text-align:center;border-radius:4px">{k}</span> {v[1]}</span>' for k, v in MK.items())
          + ''.join(f'<span><span class="chip lv {v[0]}">{k}</span> {v[1]}</span>' for k, v in LV.items()) + '</div>')


# ---------- 章ごとの組み立て ----------
STN = {'ない': ('st-none', 0), '一部ある': ('st-part', 1), '地図にある': ('st-have', 2)}
LVO = {'研修医': 0, '専攻医': 1, '上級': 2}
EV = {'妥当': 'v-ok', '言い過ぎ': 'v-fix', '指摘のほうが誤り': 'v-no', '判断できず': 'v-na'}


def unit_parts(keys):
    return [(k, R2[k]) for k in keys if k in R2 and R2[k].get('review')]


def err_verdict(unit, idx):
    v = ((R2.get(unit, {}).get('verify') or {}).get('errors') or [])
    for e in v:
        if e.get('id') == 'E%d' % (idx + 1):
            return e
    return None


def render_unit(group):
    gid, label, keys = group[0], group[1], group[2]
    parts = unit_parts(keys)
    h = [f'<div class="unit" data-unit="{gid}" id="u-{gid}">', f'<h2>{esc(label)}</h2>']
    m = ['', f'## {label}', '']
    if not parts:
        h.append('<p class="empty">この範囲の査読結果はまだありません。</p></div>')
        m.append('（査読結果なし）')
        return '\n'.join(h), '\n'.join(m), dict(gaps=0, none=0, part=0, errs=0, items=0, sev={})
    note = S.UNIT_NOTES.get(gid)
    if note:
        h.append(f'<div class="note"><b>まとめ役から　</b>{inl(note)}</div>')
        m += ['> **まとめ役から**　' + inl_md(note), '']
    ub = getattr(S, 'UNIT_BLOCKS', {}).get(gid)
    if ub:
        h.append('<div class="prose">' + blocks_html(ub) + '</div>')
        m += [blocks_md(ub), '']
    for k, u in parts:
        rv = u['review']
        if len(parts) > 1:
            h.append(f'<p class="sub">（{esc(S.PART_LABELS.get(k, k))}）</p>')
        h.append(f'<p class="lead">{esc(rv.get("overview"))}</p>')
        m += [rv.get('overview') or '', '']
    # 順番
    h.append('<h3>話す順番の提案</h3>' + LEGEND)
    m += ['### 話す順番の提案', '', '記号：＝ そのまま／△ 書き換え／→ 移動／＋ 新設／× 統合・削除。【研】研修医【専】専攻医【上】上級【全】全レベル。', '']
    for k, u in parts:
        rv = u['review']
        if len(parts) > 1:
            h.append(f'<p class="sub">（{esc(S.PART_LABELS.get(k, k))}）</p>')
            m += [f'（{S.PART_LABELS.get(k, k)}）', '']
        h.append(f'<p>{esc(rv.get("order_rationale"))}</p>' + tree_html(rv.get('outline')))
        m += [rv.get('order_rationale') or '', ''] + tree_md(rv.get('outline')) + ['']
    # 直す所
    errs = []
    for k, u in parts:
        for i, e in enumerate(u['review'].get('errors') or []):
            v = err_verdict(k, i)
            if (k, i) in S.DROP_ERRORS:
                continue
            errs.append((k, i, e, v))
    shown = [x for x in errs if not (x[3] and x[3].get('verdict') == '指摘のほうが誤り')]
    h.append(f'<h3>直す所（{len(shown)} 件）</h3>')
    m += [f'### 直す所（{len(shown)} 件）', '']
    if not shown:
        h.append('<p class="sub">この範囲では、誤りや不正確な記述の指摘はありません。</p>')
        m += ['指摘なし。', '']
    for k, i, e, v in shown:
        sev = e.get('severity') or ''
        vv = (v or {}).get('verdict')
        chip = f'<span class="chip vb {EV.get(vv, "v-na")}">照合：{esc(vv)}</span>' if vv else '<span class="chip vb v-na">照合なし</span>'
        vnote = f'<div class="sub">照合の所見：{esc(v.get("note"))}</div>' if v and v.get('note') else ''
        my = S.ERROR_NOTES.get((k, i))
        mynote = f'<div class="vbox ok"><b>まとめ役の注記　</b>{inl(my)}</div>' if my else ''
        h.append(f'<div class="err {"sev2" if sev in ("紛らわしい", "表記", "不正確") else ""}"><div class="hd"><span class="chip">{esc(sev)}</span> {chip}</div>'
                 f'<div class="q">{esc(unstar(e.get("quote")))}</div><div class="pb"><b>問題　</b>{esc(e.get("problem"))}</div>'
                 f'<div class="fx"><b>直し方　</b>{esc(e.get("fix"))}</div>{vnote}{mynote}{srcs_html(e.get("sources"), k)}</div>')
        m += [f'- **［{sev}］** `{unstar(e.get("quote"))}`', f'  - 問題：{e.get("problem")}', f'  - 直し方：{e.get("fix")}',
              f'  - 照合：{vv or "なし"}' + (f'（{v.get("note")}）' if v and v.get('note') else '')]
        if my:
            m.append('  - まとめ役の注記：' + inl_md(my))
        m += srcs_md(e.get('sources'), k, '  ') + ['']
    # 内容
    items = []
    for k, u in parts:
        for it in u['review'].get('must_cover') or []:
            items.append((k, it))
    items.sort(key=lambda x: (STN.get(x[1].get('status'), ('', 9))[1], LVO.get(x[1].get('level'), 9)))
    gaps = sum(1 for _, it in items if it.get('status') != '地図にある')
    n_none = sum(1 for _, it in items if it.get('status') == 'ない')
    h.append(f'<h3>扱うべき内容（漏れ {gaps} 件 ／ 全 {len(items)} 件）</h3><p class="sub cnt"></p>')
    m += [f'### 扱うべき内容（漏れ {gaps} 件 ／ 全 {len(items)} 件）', '']
    for k, it in items:
        stc = STN.get(it.get('status'), ('st-have', 2))[0]
        lvc = LVN.get(it.get('level'), 'lv-all')
        h.append(f'<div class="item {stc}" data-status="{esc(it.get("status"))}" data-level="{esc(it.get("level"))}"><div class="hd">'
                 f'<span class="chip st {stc}-c">{esc(it.get("status"))}</span><span class="chip lv {lvc}">{esc(it.get("level"))}</span>'
                 f'<span class="tp">{esc(it.get("topic"))}</span></div><div class="wh">{esc(it.get("what"))}</div>{srcs_html(it.get("sources"), k)}</div>')
        m += [f'- **［{it.get("status")}／{it.get("level")}］{it.get("topic")}**：{it.get("what")}'] + srcs_md(it.get('sources'), k)
    m.append('')
    # 参照
    refs = []
    for k, u in parts:
        for r in u['review'].get('key_references') or []:
            refs.append((k, r))
    if refs:
        h.append('<h3>主な参照（指針・総説）</h3><ul class="refs">')
        m += ['### 主な参照（指針・総説）', '']
        for k, r in refs:
            mk, txt, cls = src_status(r, k)
            url = src_url(r, k)
            name = f'<a href="{esc(url)}" target="_blank" rel="noopener">{esc(r.get("cite"))}</a>' if url else esc(r.get('cite'))
            h.append(f'<li>{name}{"［" + esc(r.get("kind")) + "］" if r.get("kind") else ""}　{esc(r.get("why"))}<br><span class="sub {cls}">{mk} {esc(txt)}</span></li>')
            m.append(f'- {mk} ' + (f'[{r.get("cite")}]({url})' if url else (r.get('cite') or '')) + f'：{r.get("why")}〔{txt}〕')
        h.append('</ul>')
        m.append('')
    oq = [q for k, u in parts for q in (u['review'].get('open_questions') or [])]
    if oq:
        h.append('<h3>決めていただきたいこと</h3><ul>' + ''.join(f'<li>{esc(q)}</li>' for q in oq) + '</ul>')
        m += ['### 決めていただきたいこと', ''] + ['- ' + q for q in oq] + ['']
    adv = [q for k, u in parts for q in (u['review'].get('advice') or [])]
    if adv:
        h.append('<h3>この範囲への助言</h3><ul>' + ''.join(f'<li>{esc(q)}</li>' for q in adv) + '</ul>')
        m += ['### この範囲への助言', ''] + ['- ' + q for q in adv] + ['']
    h.append('</div>')
    return '\n'.join(h), '\n'.join(m), dict(gaps=gaps, none=n_none, part=gaps - n_none, errs=len(shown), items=len(items), sev=dict(Counter((x[2].get('severity') or '') for x in shown)))


units_html, units_md, stats = [], [], {}
for g in S.GROUPS:
    hh, mm, st = render_unit(g)
    units_html.append(hh)
    units_md.append(mm)
    stats[g[0]] = st
buttons = ''.join(f'<button type="button" class="tog" data-unit="{g[0]}" aria-pressed="false" title="{esc(g[1])}">{esc(g[4] if len(g) > 4 else g[0])}</button>' for g in S.GROUPS)

# ---------- 全体の章立て ----------
ov = (R2.get('overall') or {}).get('review') or {}
ov_h = ['<div class="prose">', blocks_html(S.OVERALL_INTRO), '<h3>査読者（全体担当）の所見と章立て案</h3>', f'<p class="lead">{esc(ov.get("overview"))}</p>', f'<p>{esc(ov.get("order_rationale"))}</p>', '</div>', LEGEND, tree_html(ov.get('outline'))]
ov_m = [blocks_md(S.OVERALL_INTRO), '### 査読者（全体担当）の所見と章立て案', '', ov.get('overview') or '', '', ov.get('order_rationale') or '', ''] + tree_md(ov.get('outline')) + ['']
if ov.get('errors'):
    ov_h.append('<div class="prose"><h3>配置や整合の問題</h3></div>')
    ov_m += ['### 配置や整合の問題', '']
    for i, e in enumerate(ov['errors']):
        my = S.ERROR_NOTES.get(('overall', i))
        mynote = f'<div class="vbox ok"><b>まとめ役の注記　</b>{inl(my)}</div>' if my else ''
        ov_h.append(f'<div class="err sev2"><div class="q">{esc(unstar(e.get("quote")))}</div><div class="pb"><b>問題　</b>{esc(e.get("problem"))}</div><div class="fx"><b>直し方　</b>{esc(e.get("fix"))}</div>{mynote}{srcs_html(e.get("sources"), "overall")}</div>')
        ov_m += [f'- `{unstar(e.get("quote"))}`：{e.get("problem")} → {e.get("fix")}'] + (['  - まとめ役の注記：' + inl_md(my)] if my else []) + srcs_md(e.get('sources'), 'overall', '  ')
    ov_m.append('')
if ov.get('must_cover'):
    ov_h.append('<div class="prose"><h3>章をまたいで足すもの</h3></div>')
    ov_m += ['### 章をまたいで足すもの', '']
    for it in ov['must_cover']:
        stc = STN.get(it.get('status'), ('st-have', 2))[0]
        ov_h.append(f'<div class="item {stc}" data-status="x" data-level="x"><div class="hd"><span class="chip st {stc}-c">{esc(it.get("status"))}</span>'
                    f'<span class="chip lv {LVN.get(it.get("level"), "lv-all")}">{esc(it.get("level"))}</span><span class="tp">{esc(it.get("topic"))}</span></div>'
                    f'<div class="wh">{esc(it.get("what"))}</div>{srcs_html(it.get("sources"), "overall")}</div>')
        ov_m += [f'- **［{it.get("status")}／{it.get("level")}］{it.get("topic")}**：{it.get("what")}'] + srcs_md(it.get('sources'), 'overall')
    ov_m.append('')
if ov.get('advice'):
    ov_h.append('<div class="prose"><h3>査読者（全体担当）の助言</h3><ul>' + ''.join(f'<li>{esc(a)}</li>' for a in ov['advice']) + '</ul></div>')
    ov_m += ['### 査読者（全体担当）の助言', ''] + ['- ' + a for a in ov['advice']] + ['']

# ---------- 件数 ----------
n_src = len(PM)
from collections import Counter
pmc = Counter(v['status'] for v in PM.values())
vs = Counter()
ve = Counter()
for u in R2.values():
    for s in ((u.get('verify') or {}).get('sources') or []):
        vs[s.get('claim_verdict')] += 1
    for e in ((u.get('verify') or {}).get('errors') or []):
        ve[e.get('verdict')] += 1
sev_all = Counter()
for st_ in stats.values():
    sev_all.update(st_['sev'])
STATS = dict(units=len([g for g in S.GROUPS if unit_parts(g[2])]), gaps=sum(s['gaps'] for s in stats.values()), errs=sum(s['errs'] for s in stats.values()),
             none=sum(s['none'] for s in stats.values()), part=sum(s['part'] for s in stats.values()), sev=dict(sev_all),
             items=sum(s['items'] for s in stats.values()), n_src=n_src, pm=dict(pmc), vs=dict(vs), ve=dict(ve), per=stats,
             models=dict(Counter(u.get('model') for u in R2.values() if u.get('review'))))
print(json.dumps(STATS, ensure_ascii=False))

gl = ''.join(f'<tr><td><b>{esc(a)}</b></td><td>{esc(f)}</td><td>{esc(j)}</td></tr>' for a, f, j in S.GLOSSARY)
GLOSS = f'<h2>略語</h2><div class="tablebox"><table><thead><tr><th>略語</th><th>フルスペル</th><th>日本語</th></tr></thead><tbody>{gl}</tbody></table></div>'

tpl = open(os.path.join(HERE, 'template2.html'), encoding='utf-8').read()
page = (tpl.replace('{{SUBTITLE}}', esc(S.SUBTITLE.format(**STATS)))
        .replace('{{SUMMARY}}', blocks_html(S.summary(STATS)))
        .replace('{{UNITBUTTONS}}', buttons)
        .replace('{{UNITS}}', '\n'.join(units_html))
        .replace('{{OVERALL}}', '\n'.join(ov_h))
        .replace('{{GLOSSARY}}', GLOSS)
        .replace('{{FOOTER}}', inl(S.FOOTER)))
assert '{{' not in page, re.findall(r'\{\{[A-Z_]+\}\}', page)
SITE = os.path.join(HERE, 'site2')
os.makedirs(SITE, exist_ok=True)
open(os.path.join(SITE, 'index.html'), 'w', encoding='utf-8').write(page)
md = ['# 構成マップ見直し提案 第2回', '', S.SUBTITLE.format(**STATS), '', blocks_md(S.summary(STATS)), '', '# 全体の章立て', ''] + ov_m + ['', '# 章ごとの提案', ''] + units_md
md += ['', '## 略語', '', '| 略語 | フルスペル | 日本語 |', '|---|---|---|'] + [f'| {a} | {f} | {j} |' for a, f, j in S.GLOSSARY] + ['', '---', '', inl_md(S.FOOTER), '']
mdp = os.path.join(ROOT, 'drafts', '構成マップ_見直し提案_第2回.md')
open(mdp, 'w', encoding='utf-8').write('\n'.join(md))
print('書き出し:', os.path.getsize(os.path.join(SITE, 'index.html')), mdp, os.path.getsize(mdp))
