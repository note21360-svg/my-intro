"""공공데이터포털 '식품의약품안전처_의약품 제품 허가정보' API로 상품명별 품목을 조회해 원자료를 저장한다.
인증키는 환경변수 DATA_GO_KR_SERVICE_KEY 에서 읽는다(코드·저장소에 키를 넣지 않음).
출력: raw/api_search.json (상품명 -> 응답 item 목록). 응답 필드 확인 후 build_csv.py 에서 API 값을 우선 사용하도록 연결한다."""
import json, os, sys, time, urllib.parse, urllib.request

BASE = os.environ.get('MFDS_API_BASE', 'https://apis.data.go.kr/1471000/DrugPrdtPrmsnInfoService06')
OP = os.environ.get('MFDS_API_OP', 'getDrugPrdtPrmsnInq06')
KEY = os.environ.get('DATA_GO_KR_SERVICE_KEY')
D = os.path.dirname(os.path.abspath(__file__))
ALIAS = {'에스-듀오액틴': '에스듀오액틴', '세비카HCT': '세비카에이치씨티'}

def call(params):
    q = urllib.parse.urlencode({'serviceKey': KEY, 'type': 'json', **params}, quote_via=urllib.parse.quote)
    with urllib.request.urlopen(f'{BASE}/{OP}?{q}', timeout=30) as r:
        return json.loads(r.read().decode('utf-8'))

def items_of(res):
    body = res.get('body') or res.get('response', {}).get('body', {})
    it = body.get('items') or []
    if isinstance(it, dict): it = it.get('item', [])
    return (it if isinstance(it, list) else [it]), int(body.get('totalCount', 0))

def main():
    if not KEY: sys.exit('환경변수 DATA_GO_KR_SERVICE_KEY 가 없습니다.')
    brands = json.load(open(f'{D}/brands.json'))
    names = sys.argv[1:] or [b for k in brands for b in brands[k]]
    out = {}
    for b in names:
        got, page = [], 1
        while True:
            res = call({'item_name': ALIAS.get(b, b), 'pageNo': page, 'numOfRows': 100})
            its, total = items_of(res); got += its
            if page * 100 >= total or not its: break
            page += 1
        out[b] = got; print(b, len(got)); time.sleep(0.2)
    os.makedirs(f'{D}/raw', exist_ok=True)
    json.dump(out, open(f'{D}/raw/api_search.json', 'w'), ensure_ascii=False, indent=1)

if __name__ == '__main__': main()
