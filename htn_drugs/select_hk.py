"""약학정보원 검색 결과에서 상품명별 '해당 업체(오리지널·대조약) 품목'만 고르는 규칙.
품목명 = [업체접두어] + 상품명 + [허용 수식어] + 제형/함량 으로 시작해야 하며, 대조약 표시가 있는 업체만 남긴다."""
import json, re, sys
FORM = r'(정|필름코팅정|서방정|서방캡슐|캡슐|연질캡슐|지속정|주사|주|액|시럽|건조시럽|산|과립|\d|\()'
PREFIX = ['', '현대', '유한']          # 업체명이 붙은 오리지널 품목명 (현대제스트릴, 유한스프렌딜, 현대테놀민)
MODS = {'코자플러스': ['', '프로', '에프'], '아서틸': ['', '아르기닌'], '트리테이스': ['', '프로텍트']}
ALIAS = {'에스-듀오액틴': '에스듀오액틴', '세비카HCT': '세비카에이치씨티'}

def brand_match(brand, name):
    b = ALIAS.get(brand, brand)
    mods = MODS.get(brand, [''])
    pat = '^(' + '|'.join(map(re.escape, PREFIX)) + ')' + re.escape(b) + '(' + '|'.join(map(re.escape, mods)) + ')' + FORM
    return re.match(pat, name) is not None

def select(search):
    res, rejected = {}, []
    for brand, items in search.items():
        m = [i for i in items if brand_match(brand, i['drug_name'])]
        for i in items:
            if i not in m: rejected.append((brand, i['drug_name'], i['upso_name_kfda'], '상품명 불일치(유사명/타 상품)'))
        ref = {i['upso_name_kfda'] for i in m if i.get('etc') == '대조약'}
        if not ref and m:
            from collections import Counter
            ref = {Counter(i['upso_name_kfda'] for i in m).most_common(1)[0][0]}
        keep = [i for i in m if i['upso_name_kfda'] in ref]
        for i in m:
            if i not in keep: rejected.append((brand, i['drug_name'], i['upso_name_kfda'], '오리지널·대조약 업체 아님'))
        res[brand] = keep
    return res, rejected

if __name__ == '__main__':
    s = json.load(open(sys.argv[1]))
    r, rej = select(s)
    for b, its in r.items(): print(b, len(its), [i['drug_name'] for i in its])
