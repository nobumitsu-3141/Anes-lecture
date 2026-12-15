# 第 2 回の査読ワークフローの結果（journal.jsonl）を集めて src/round2.json に書く。
# 使い方: python3 -I collect_r2.py <ワークフローの記録ディレクトリ> [...] [--replace <置き換えの表.json>]
import json, sys, os

HERE = os.path.dirname(os.path.abspath(__file__))
out = {}
_args = [a for k, a in enumerate(sys.argv[1:], 1) if a != '--replace' and sys.argv[k - 1] != '--replace']
for d in _args:
    j = os.path.join(d, 'journal.jsonl')
    if not os.path.exists(j):
        print('記録なし:', j)
        continue
    lab = {}
    for line in open(j, encoding='utf-8'):
        r = json.loads(line)
        if r['type'] == 'started':
            lab[r['agentId']] = r['label']
        elif r['type'] == 'result':
            x = r.get('result')
            if isinstance(x, str):
                try:
                    x = json.loads(x)
                except Exception:
                    x = None
            name = lab.get(r['agentId'], '?')
            if not x:
                print('結果なし:', name)
                continue
            kind, key = name.split(':', 1)
            # 査読担当が答えられず、代わりの担当が査読した場合は、ラベルの末尾に（…）が付く
            model = '査読担当'
            if '（' in key:
                key = key.split('（', 1)[0]
                model = '代わりの担当'
            u = out.setdefault(key, {})
            if kind == 'review':
                u['review'] = x
                u['model'] = model
            elif kind == 'verify':
                u['verify'] = x


# 公開リポジトリに置く前に、個人の状況に触れた言い回しを一般的な表現に置き換える。
# 置き換えの表（[正規表現, 置き換え] の並びの JSON）はリポジトリに入れず、--replace <ファイル> で渡す。
import re
REPL = []
if '--replace' in sys.argv:
    REPL = json.load(open(sys.argv[sys.argv.index('--replace') + 1], encoding='utf-8'))


def generalize(o):
    if isinstance(o, str):
        for pat, rep in REPL:
            o = re.sub(pat, rep, o)
        return o
    if isinstance(o, list):
        return [generalize(x) for x in o]
    if isinstance(o, dict):
        return {k: generalize(v) for k, v in o.items()}
    return o


out = generalize(out)


def flatten(review):
    """ワークフローのスクリプトと同じ規則で、出典に S 番号、誤りの指摘に E 番号を振る。"""
    srcs, seen = [], {}

    def add(s, ctx):
        if not s or not s.get('cite'):
            return
        if s.get('support') == '前回確認済み':
            return
        k = (s.get('pmid') or '') + '|' + (s.get('doi') or '') + '|' + s['cite']
        if k in seen:
            if s.get('claim'):
                seen[k]['claims'].append(s['claim'])
            return
        o = dict(id='S%d' % (len(srcs) + 1), cite=s['cite'], pmid=s.get('pmid') or '', doi=s.get('doi') or '',
                 claims=[s['claim']] if s.get('claim') else [], support=s.get('support') or '', ctx=ctx, key=k)
        seen[k] = o
        srcs.append(o)

    for m in review.get('must_cover') or []:
        for s in m.get('sources') or []:
            add(s, m.get('topic'))
    for e in review.get('errors') or []:
        for s in e.get('sources') or []:
            add(s, '誤りの指摘')
    for s in review.get('key_references') or []:
        add(dict(cite=s.get('cite'), pmid=s.get('pmid'), doi=s.get('doi'), claim=s.get('why'), support=s.get('support')), '主要な参照')
    return srcs


for key, u in out.items():
    if 'review' in u:
        u['flat'] = flatten(u['review'])
        rv = u['review']
        print(key, u.get('model'), '誤り', len(rv.get('errors') or []), '内容', len(rv.get('must_cover') or []),
              '順番', len(rv.get('outline') or []), '参照', len(rv.get('key_references') or []),
              '照合' + ('あり' if u.get('verify') else 'なし'), '出典', len(u['flat']))
dst = os.path.join(HERE, 'src', 'round2.json')
old = json.load(open(dst, encoding='utf-8')) if os.path.exists(dst) else {}
old.update(out)
json.dump(old, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('round2.json の担当:', sorted(old))
