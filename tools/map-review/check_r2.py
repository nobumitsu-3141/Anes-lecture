# 第 2 回の査読が挙げた出典を、PubMed の記録と機械的に照合する。
# 使い方: python3 -I check_r2.py <抄録などを置く作業ディレクトリ（リポジトリの外）>
# 結果は src/round2_pubmed.json（書誌と照合結果だけ。抄録本文はリポジトリに入れない）。
import json, sys, os, re, subprocess, time, unicodedata, urllib.parse
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = sys.argv[1]
os.makedirs(os.path.join(WORK, 'raw'), exist_ok=True)
BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/'
R2 = json.load(open(os.path.join(HERE, 'src', 'round2.json'), encoding='utf-8'))


def curl(url, data=None):
    cmd = ['curl', '-sS', '-m', '90', '--retry', '3', '--retry-delay', '2']
    if data is not None:
        cmd += ['--data', data]
    r = subprocess.run(cmd + [url], capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode('utf-8', 'replace')[:300])
    return r.stdout


def clean_doi(d):
    return re.sub(r'^(https?://(dx\.)?doi\.org/|doi:\s*)', '', (d or '').strip(), flags=re.I).rstrip('.')


def src_key(s):
    return (re.sub(r'\D', '', s.get('pmid') or '')) + '|' + clean_doi(s.get('doi')).lower() + '|' + (s.get('cite') or '').strip()


# 1) 出典を集める
items = {}
for unit, u in R2.items():
    rv = u.get('review') or {}
    def add(s, ctx):
        if not s or not s.get('cite'):
            return
        k = src_key(s)
        it = items.setdefault(k, dict(cite=s['cite'].strip(), pmid=re.sub(r'\D', '', s.get('pmid') or ''), doi=clean_doi(s.get('doi')),
                                      claims=[], units=[], support=s.get('support') or ''))
        c = s.get('claim') or s.get('why')
        if c and c not in it['claims']:
            it['claims'].append(c)
        if unit not in it['units']:
            it['units'].append(unit)
    for m in rv.get('must_cover') or []:
        for s in m.get('sources') or []:
            add(s, 'must')
    for e in rv.get('errors') or []:
        for s in e.get('sources') or []:
            add(s, 'err')
    for s in rv.get('key_references') or []:
        add(s, 'key')
print('出典（重複を除く）', len(items))

# 2) DOI だけのものは PMID を引く
d2p_path = os.path.join(WORK, 'doi2pmid.json')
d2p = json.load(open(d2p_path)) if os.path.exists(d2p_path) else {}
need = sorted({it['doi'].lower() for it in items.values() if it['doi'] and not it['pmid']} - {k for k, v in d2p.items() if v})
for n, d in enumerate(need, 1):
    for term in ('"%s"[doi]' % d, '%s[aid]' % d, d):   # 表記を変えて 3 通りまで試す
        try:
            x = curl(BASE + 'esearch.fcgi?db=pubmed&retmode=json&tool=litcheck&term=' + urllib.parse.quote(term))
            ids = json.loads(x)['esearchresult'].get('idlist', [])
        except Exception as ex:
            ids = []
        time.sleep(0.4)
        if len(ids) == 1:
            d2p[d] = ids
            break
    else:
        d2p.setdefault(d, [])
json.dump(d2p, open(d2p_path, 'w'))

# 3) まとめて取得
recs_path = os.path.join(WORK, 'records.json')
recs = json.load(open(recs_path, encoding='utf-8')) if os.path.exists(recs_path) else {}
pmids = set()
for it in items.values():
    if it['pmid']:
        pmids.add(it['pmid'])
    elif it['doi']:
        ids = [x for x in d2p.get(it['doi'].lower(), []) if x.isdigit()]
        if len(ids) == 1:
            it['pmid_from_doi'] = ids[0]
            pmids.add(ids[0])
todo = sorted(p for p in pmids if p not in recs)
for s in range(0, len(todo), 100):
    chunk = todo[s:s + 100]
    x = curl(BASE + 'efetch.fcgi', data='db=pubmed&rettype=abstract&retmode=xml&tool=litcheck&id=' + ','.join(chunk))
    try:
        root = ET.fromstring(x)
    except Exception as ex:
        print('XML の解析に失敗', str(ex)[:100])
        continue
    for art in root.findall('.//PubmedArticle'):
        mc = art.find('MedlineCitation')
        pmid = mc.findtext('PMID')
        a = mc.find('Article')
        title = ''.join(a.find('ArticleTitle').itertext()) if a.find('ArticleTitle') is not None else ''
        abst = []
        for t in a.findall('Abstract/AbstractText'):
            lab = t.get('Label')
            abst.append((lab + ': ' if lab else '') + ''.join(t.itertext()).strip())
        authors = [(au.findtext('LastName') or au.findtext('CollectiveName') or '') for au in a.findall('AuthorList/Author')]
        j = a.find('Journal')
        doi = ''
        for e in a.findall('ELocationID'):
            if e.get('EIdType') == 'doi':
                doi = (e.text or '').strip()
        for e in art.findall('PubmedData/ArticleIdList/ArticleId'):
            if e.get('IdType') == 'doi' and not doi:
                doi = (e.text or '').strip()
        notes = [c.get('RefType') for c in mc.findall('CommentsCorrectionsList/CommentsCorrections')
                 if c.get('RefType') in ('RetractionIn', 'ExpressionOfConcernIn')]
        recs[pmid] = dict(title=title, abstract='\n'.join(abst), authors=authors, iso=j.findtext('ISOAbbreviation') or '',
                          journal=j.findtext('Title') or '', year=j.findtext('JournalIssue/PubDate/Year') or (j.findtext('JournalIssue/PubDate/MedlineDate') or '')[:4],
                          eyear=a.findtext('ArticleDate/Year') or '', doi=doi, notes=notes,
                          ptypes=[p.text for p in a.findall('PublicationTypeList/PublicationType')])
    json.dump(recs, open(recs_path, 'w', encoding='utf-8'), ensure_ascii=False)
    time.sleep(0.5)
print('PubMed の記録', len(recs))

# 4) 照合
UNITS = {'zero': 0, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10, 'eleven': 11, 'twelve': 12,
         'thirteen': 13, 'fourteen': 14, 'fifteen': 15, 'sixteen': 16, 'seventeen': 17, 'eighteen': 18, 'nineteen': 19}
TENS = {'twenty': 20, 'thirty': 30, 'forty': 40, 'fifty': 50, 'sixty': 60, 'seventy': 70, 'eighty': 80, 'ninety': 90}


def words_to_digits(t):
    def rep(m):
        v = 0
        for x in m.group(0).lower().replace('-', ' ').split():
            v += TENS.get(x, 0) + UNITS.get(x, 0)
        return ' %d ' % v
    pat = r'\b(?:(?:' + '|'.join(TENS) + r')(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|' + '|'.join(sorted(UNITS, key=len, reverse=True)) + r')\b'
    return re.sub(pat, rep, t, flags=re.I)


def nums(text, english=False):
    t = re.sub(r'[₀-₉²³¹⁰-⁹]', '', text or '')
    t = re.sub(r'(CO|O|H|N|SpO|SaO|SvO|ScvO|PaO|PAO|PvO|PaCO|EtCO|FiO|DO|VO|PCO|PO|PIO|PACO|CaO|CvO)2\b', r'\1', t)
    t = re.sub(r'\b2,3-DPG\b|\bP50\b|\bP0\.1\b|\bV0\b|\bIL-\d+\b|\bGLP-1\b|\bCOVID-19\b', ' ', t)
    t = unicodedata.normalize('NFKC', t)
    if english:
        t = words_to_digits(t)
    t = t.replace('·', '.')
    t = re.sub(r'(?<=\d),(?=\d{3}\b)', '', t)
    t = re.sub(r'(?<![\d.])\.(\d)', r'0.\1', t)
    return [m.group(0) for m in re.finditer(r'\d+(?:\.\d+)?', t)]


def norm(s):
    s = unicodedata.normalize('NFKD', s or '')
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9 ]', ' ', s.lower()).strip()


out = {}
for k, it in items.items():
    r = dict(cite=it['cite'], given_pmid=it['pmid'], given_doi=it['doi'], units=it['units'], support=it['support'], flags=[], pmid='', doi='', title='', journal='', year='')
    pmid = it['pmid'] or it.get('pmid_from_doi') or ''
    rec = recs.get(pmid)
    if not rec:
        r['status'] = 'none' if not (it['pmid'] or it['doi']) else 'notfound'
        out[k] = r
        continue
    r.update(pmid=pmid, doi=rec['doi'], title=rec['title'], journal=rec['iso'], year=rec['year'] or rec['eyear'])
    if it['doi'] and rec['doi'] and it['doi'].lower() != rec['doi'].lower():
        r['flags'].append('DOI が PubMed の記録と違う（記載 %s）' % it['doi'])
    src = unicodedata.normalize('NFKC', it['cite'])
    m = re.search(r'(19|20)\d{2}', src)
    if m:
        year, au, jr = m.group(0), src[:m.start()].strip(), re.split(r'[（(]|\d', src[m.end():].strip())[0].strip()
        ys = [y for y in (rec['year'], rec['eyear']) if y]
        if year not in ys and not any(y.isdigit() and abs(int(y) - int(year)) <= 1 for y in ys):
            r['flags'].append('年が違う（記載 %s、PubMed %s）' % (year, '・'.join(ys)))
        na, allau, nt = norm(au), [norm(a) for a in rec['authors']], norm(rec['title'])
        toks = [t for t in na.split() if len(t) > 2 and t not in ('investigators', 'group', 'trial', 'study', 'the', 'collaborative', 'network', 'society', 'committee', 'force', 'task', 'writing')]
        ok = bool(na) and (any(na == a or (a and (a in na or na in a)) for a in allau) or any(any(t in a for a in allau) or t in nt for t in toks))
        if not ok and re.search(r'[A-Za-z]', au):
            r['flags'].append('著者が違う（記載 %s、PubMed 筆頭 %s）' % (au, rec['authors'][0] if rec['authors'] else '?'))
        nj, ni, njt = norm(jr), norm(rec['iso']), norm(rec['journal'])
        if nj and not (ni.startswith(nj) or nj.startswith(ni) or njt.startswith(nj) or nj in ni or nj in njt):
            r['flags'].append('雑誌が違う（記載 %s、PubMed %s）' % (jr, rec['iso']))
    if rec.get('notes'):
        r['flags'].append('撤回または懸念の表明あり')
    an = set(nums(rec['title'] + ' ' + rec['abstract'], english=True)) | {rec['year'], rec['eyear']}
    anf = set()
    for s in an:
        try:
            anf.add(float(s))
        except Exception:
            pass
    missing, total = [], 0
    for c in it['claims']:
        for s in nums(c):
            total += 1
            try:
                fv = float(s)
            except Exception:
                continue
            if s in an or fv in anf or any(abs(fv * q - a) < 1e-9 for a in anf for q in (100, 0.01)):
                continue
            missing.append(s)
    r['n_nums'], r['missing'], r['no_abstract'] = total, missing, not rec['abstract']
    r['status'] = 'flag' if r['flags'] else ('noabs' if not rec['abstract'] else ('num' if missing else 'ok'))
    out[k] = r
json.dump(out, open(os.path.join(HERE, 'src', 'round2_pubmed.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
from collections import Counter
print(Counter(r['status'] for r in out.values()))
for k, r in out.items():
    if r['status'] in ('flag', 'notfound'):
        print(' ', r['status'], '|', r['cite'], '|', r['given_pmid'], r['given_doi'], '|', '；'.join(r['flags']), '|', '・'.join(r['units']))
