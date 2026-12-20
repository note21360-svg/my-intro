"""수집 원자료(raw/)로 품목별 상세 CSV, 상품명별 요약 CSV, 미발견 목록 CSV를 만든다.
API 결과(raw/api_items.json)가 있으면 우선 사용하고, 없거나 미발견인 상품명은 약학정보원 값으로 채운다."""
import json, re, csv, os
from collections import defaultdict
from select_hk import select

D = os.path.dirname(os.path.abspath(__file__))
brands = json.load(open(f'{D}/brands.json'))
kind = {b: k for k, bs in brands.items() for b in bs}
order = [b for k in ('단일제', '복합제') for b in brands[k]]

ING = re.compile(r'^(?P<ko>.*?) \((?P<en>.*)\) (?P<amt>[\d.]+)(?P<unit>mg/[\d.]+mL|mg|g|μg|mcg|mL)(?: \((?P<conv>.*)\))?$')
CONV = re.compile(r'^(?P<base>.+?)(?:으로서|로서) (?P<amt>[\d.]+)\s*(?P<unit>mg|g|μg|mcg)')
STR = re.compile(r'(\d+(?:\.\d+)?(?:mg)?(?:/\d+(?:\.\d+)?(?:mg)?)+)')   # 복합제 함량표기 예: 5/50, 5mg/10mg
SSTR = re.compile(r'(\d+(?:\.\d+)?)\s*(?:mg)?\)?$')                      # 단일제 품목명 끝 함량 예: 노바스크정10mg, 핀테정(20mg)
MAXN = 4

def parse_ing(s):
    m = ING.match(s)
    if not m: return {'ko': s, 'en': '', 'amt': '', 'unit': '', 'conv': '', 'conv_amt': ''}
    d = m.groupdict(); d['conv'] = d['conv'] or ''; d['conv_amt'] = ''
    c = CONV.match(d['conv'])
    if c: d['conv_amt'] = c['amt']
    return d

def num(x):
    f = float(x); return str(int(f)) if f == int(f) else ('%g' % f)

def hk_rows():
    search = json.load(open(f'{D}/raw/hk_search.json'))
    detail = json.load(open(f'{D}/raw/hk_detail.json'))
    sel, rejected = select(search)
    rows, excluded = [], []
    for b in order:
        for it in sel.get(b, []):
            dt = detail[it['drug_code']]
            name = it['drug_name']
            permit = dt['허가일줄']
            if re.search(r'취소|취하', permit):
                excluded.append((b, name, it['upso_name_kfda'], dt['품목기준코드'], '허가 취소·취하: ' + permit)); continue
            if '수출' in name:
                excluded.append((b, name, it['upso_name_kfda'], dt['품목기준코드'], '수출용')); continue
            ings = [parse_ing(s) for s in dt['성분함량']]
            r = {'구분': kind[b], '상품명': b, '품목명': name, '업체명': dt['업체'] or it['upso_name_kfda'],
                 '제형': dt['제형'], '복합제_함량표기': '', '성분수': len(ings),
                 '허가일': permit[:10], '품목기준코드': dt['품목기준코드'], '대조약여부': dt['대조생동'],
                 '출처': '약학정보원(health.kr) 상세화면', '출처URL': dt['url'], '비고': ''}
            if kind[b] == '복합제':
                m = STR.search(name)
                r['복합제_함량표기'] = m.group(1) if m else ''
                if not m: r['비고'] = '품목명에 함량 표기 없음'
            for k in range(MAXN):
                g = ings[k] if k < len(ings) else None
                r[f'성분{k+1}_성분명'] = g['ko'] if g else ''
                r[f'성분{k+1}_영문명'] = g['en'] if g else ''
                r[f'성분{k+1}_함량'] = g['amt'] if g else ''
                r[f'성분{k+1}_단위'] = g['unit'] if g else ''
                r[f'성분{k+1}_환산(○○으로서)'] = g['conv'] if g else ''
            if len(ings) > MAXN: r['비고'] += ' 성분 5개 이상(주성분_전체 참조)'
            r['주성분_전체'] = '; '.join(f"{g['ko']} {g['amt']}{g['unit']}" + (f" ({g['conv']})" if g['conv'] else '') for g in ings)
            r['_ings'] = ings
            rows.append(r)
    for r in rows:
        for g in r['_ings']:
            if not g['conv'] and any(h['ko'] == g['ko'] and h['conv'] for o in rows if o['상품명'] == r['상품명'] for h in o['_ings']):
                r['_noconv'] = True
                r['비고'] = (r['비고'] + ' / ' if r['비고'] else '') + f"원자료에 {g['ko']} 환산량 미기재"
    return rows, excluded, rejected

def rep_strength(r):
    """요약용 대표 함량: 단일제는 품목명 표기 → 환산량 → 표시량 순. 복합제는 품목명 함량표기 → 성분 함량 조합."""
    ings = r['_ings']
    if r['구분'] == '복합제':
        if r['복합제_함량표기']: return r['복합제_함량표기'].replace('mg', ''), '품목명 표기'
        gs = sorted(ings, key=lambda g: -float(g['conv_amt'] or g['amt']))
        return '/'.join(num(g['conv_amt'] or g['amt']) for g in gs), f"성분 함량 조합({'/'.join(g['ko'] for g in gs)} 순)"
    m = SSTR.search(r['품목명'])
    if m: return num(m.group(1)), '품목명 표기'
    g = ings[0]
    if g['conv_amt']: return num(g['conv_amt']), '환산량'
    return num(g['amt']) + ('' if g['unit'] == 'mg' else g['unit']), '표시량'

def sortkey(s):
    return [float(x) if re.match(r'^[\d.]+$', x) else 0 for x in re.split(r'[/ ]', s.split(' ')[0])]

def main():
    rows, excluded, rejected = hk_rows()
    cols = ['구분', '상품명', '품목명', '업체명', '제형', '복합제_함량표기', '성분수'] + \
           [f'성분{k+1}_{c}' for k in range(MAXN) for c in ('성분명', '영문명', '함량', '단위', '환산(○○으로서)')] + \
           ['주성분_전체', '허가일', '품목기준코드', '대조약여부', '출처', '출처URL', '비고']
    with open(f'{D}/고혈압약_품목별_상세.csv', 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.DictWriter(f, cols, extrasaction='ignore'); w.writeheader(); w.writerows(rows)

    by = defaultdict(list)
    for r in rows: by[r['상품명']].append(r)
    exc_by = defaultdict(list)
    for e in excluded: exc_by[e[0]].append(e)
    summ, missing = [], []
    for b in order:
        rs = by.get(b, [])
        if not rs:
            reason = '모든 품목 허가 취소·취하' if exc_by.get(b) else 'API·약학정보원 검색에서 해당 상품명 품목 없음'
            missing.append({'구분': kind[b], '상품명': b, '사유': reason,
                            '참고(제외된 품목)': ' | '.join(f'{e[1]}({e[3]}, {e[4]})' for e in exc_by.get(b, []))})
            summ.append({'구분': kind[b], '상품명': b, '상태': '미발견', '비고': reason}); continue
        comps = defaultdict(list)
        for r in rs:
            key = '' if r['구분'] == '복합제' else r['_ings'][0]['ko'].replace('(미분화)', '')
            comps[(key, r['제형'])].append(r)
        multi_form = len({r['제형'] for r in rs}) > 1
        parts, basis = [], set()
        for (key, form), grp in comps.items():
            vals = []
            for r in grp:
                v, bs = rep_strength(r); basis.add(bs)
                if v not in vals: vals.append(v)
            vals.sort(key=sortkey)
            label = []
            if len({k for k, _ in comps}) > 1: label.append(key)
            if multi_form: label.append(form)
            parts.append((f"[{' · '.join(label)}] " if label else '') + ', '.join(vals))
        note = []
        if exc_by.get(b): note.append('제외(취소·취하/수출용): ' + ', '.join(f'{e[1]}({e[3]})' for e in exc_by[b]))
        lack = [r['품목명'] for r in rs if r.get('_noconv')]
        if lack: note.append('원자료에 염 환산량 미기재: ' + ', '.join(lack))
        summ.append({'구분': kind[b], '상품명': b, '상태': '확인', '업체명': ', '.join(sorted({r['업체명'] for r in rs})),
                     '주성분': ' / '.join(sorted({' + '.join(g['ko'] for g in r['_ings']) for r in rs})),
                     '함량목록(mg)': ' ; '.join(parts), '함량기준': ', '.join(sorted(basis)), '품목수': len(rs),
                     '품목명목록': ', '.join(r['품목명'] for r in rs), '품목기준코드목록': ', '.join(r['품목기준코드'] for r in rs),
                     '출처': ', '.join(sorted({r['출처'] for r in rs})), '비고': ' / '.join(note)})
    scols = ['구분', '상품명', '상태', '업체명', '주성분', '함량목록(mg)', '함량기준', '품목수', '품목명목록', '품목기준코드목록', '출처', '비고']
    with open(f'{D}/고혈압약_상품명별_요약.csv', 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.DictWriter(f, scols); w.writeheader(); w.writerows(summ)
    with open(f'{D}/미발견_목록.csv', 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.DictWriter(f, ['구분', '상품명', '사유', '참고(제외된 품목)']); w.writeheader(); w.writerows(missing)
    with open(f'{D}/raw/선별제외_로그.csv', 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f); w.writerow(['상품명', '품목명', '업체명', '사유']); w.writerows(rejected)
        w.writerows([(e[0], e[1], e[2], e[4]) for e in excluded])
    print(len(rows), 'rows;', len(summ), 'brands;', len(missing), 'missing')

if __name__ == '__main__': main()
