// api/drug.js — 식약처 「의약품 제품 허가정보」(공공데이터포털)에서 성분·함량, 용법용량을 가져오는 중계 함수 (Vercel 서버 함수)
//
// 왜 서버 함수가 필요한가?
//  1) 공공데이터포털 인증키를 앱(휴대폰)에 넣으면 누구나 볼 수 있으므로, 키는 Vercel 환경변수 DATA_GO_KR_KEY 에만 둔다.
//  2) 공공데이터포털 API는 브라우저에서 바로 부를 수 없는 경우가 많다(CORS).
//
// 사용: GET /api/drug?seq=품목기준코드  또는  /api/drug?name=제품명&code=표준코드
// 응답: { itemSeq, itemName, entp, ingredients: [{name, amount, unit}], ingredientsText, dosage, source }

const BASE = 'https://apis.data.go.kr/1471000/DrugPrdtPrmsnInfoService08/getDrugPrdtPrmsnDtlInq08';

/** 허가정보 문서 XML(UD_DOC_DATA 등) → 읽기 쉬운 글자 */
export function docToText(xml) {
  if (!xml) return '';
  let s = String(xml)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<ARTICLE[^>]*title="([^"]+)"[^>]*>/g, '\n■ $1\n')
    .replace(/<(PARAGRAPH|ARTICLE|SECTION|DOC|p|tr|br)\b[^>]*>/gi, '\n')
    .replace(/<\/?(td|th)\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  s = decodeEntities(decodeEntities(s)); // 문서 안에 &amp;lt; 처럼 두 번 감싸진 경우가 있음
  s = s.replace(/<[^>]+>/g, ''); // 엔티티를 풀고 나서 생긴 태그 제거
  return s
    .split('\n')
    .map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** 원료성분(MATERIAL_NAME) → [{name, amount, unit}]
 *  예) "총량 : 1정 중|성분명 : 아세트아미노펜|분량 : 500|단위 : 밀리그램|규격 : KP|성분정보 : |비고 : ;" */
export function parseMaterials(text) {
  if (!text) return [];
  const out = [];
  for (const part of String(text).split(';')) {
    const f = {};
    for (const kv of part.split('|')) {
      const i = kv.indexOf(':');
      if (i > 0) f[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
    }
    if (f['성분명']) out.push({ name: f['성분명'], amount: f['분량'] || '', unit: f['단위'] || '', total: f['총량'] || '' });
  }
  return out;
}

function pickItem(items, code, name) {
  if (!items.length) return null;
  if (code) {
    const hit = items.find((it) => String(it.BAR_CODE || '').includes(code));
    if (hit) return hit;
  }
  if (name) {
    const n = name.replace(/\s/g, '');
    const hit = items.find((it) => String(it.ITEM_NAME || '').replace(/\s/g, '') === n);
    if (hit) return hit;
  }
  return items[0];
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const seq = (url.searchParams.get('seq') || '').replace(/\D/g, '');
  const name = (url.searchParams.get('name') || '').trim().slice(0, 100);
  const code = (url.searchParams.get('code') || '').replace(/\D/g, '');
  const key = (process.env.DATA_GO_KR_KEY || '').trim().replace(/^["']|["']$/g, ''); // 붙여넣을 때 들어간 공백·따옴표 제거

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!key) {
    res.statusCode = 503;
    return res.end(JSON.stringify({ error: 'no_key', message: '서버에 공공데이터포털 인증키(DATA_GO_KR_KEY)가 설정되지 않았습니다.' }));
  }
  if (!seq && !name) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'bad_request', message: 'seq(품목기준코드) 또는 name(제품명)이 필요합니다.' }));
  }

  const q = new URLSearchParams({ type: 'json', pageNo: '1', numOfRows: seq ? '1' : '20' });
  if (seq) q.set('item_seq', seq);
  else q.set('item_name', name.replace(/\(.*$/, '')); // 괄호 뒤 성분명은 빼고 검색
  // 인증키는 이미 인코딩된 형태(Encoding 키)일 수 있으므로 그대로 붙인다
  const apiUrl = `${BASE}?serviceKey=${/%[0-9A-F]{2}/i.test(key) ? key : encodeURIComponent(key)}&${q}`;

  try {
    const r = await fetch(apiUrl, { headers: { Accept: 'application/json' } });
    const text = await r.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('공공데이터포털 응답을 읽지 못했습니다: ' + text.slice(0, 120));
    }
    if (data.OpenAPI_ServiceResponse) {
      const h = data.OpenAPI_ServiceResponse.cmmMsgHeader || {};
      throw new Error(`공공데이터포털 오류: ${h.returnAuthMsg || h.errMsg || '알 수 없음'}`);
    }
    let items = data?.body?.items ?? data?.response?.body?.items ?? [];
    if (items && !Array.isArray(items)) items = items.item ? [].concat(items.item) : [items];
    const it = pickItem(items, code, name);
    if (!it) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ error: 'not_found', message: '허가정보에서 이 제품을 찾지 못했습니다.' }));
    }
    const ingredients = parseMaterials(it.MATERIAL_NAME);
    const body = {
      itemSeq: it.ITEM_SEQ || '',
      itemName: it.ITEM_NAME || '',
      entp: it.ENTP_NAME || '',
      ingredients,
      ingredientsText: ingredients.length ? '' : String(it.MAIN_ITEM_INGR || it.MATERIAL_NAME || ''),
      dosage: docToText(it.UD_DOC_DATA),
      pack: String(it.PACK_UNIT || ''),
      etcOtc: String(it.ETC_OTC_CODE || ''),
      eng: String(it.MAIN_INGR_ENG || ''),
      cancel: it.CANCEL_NAME && it.CANCEL_NAME !== '정상' ? String(it.CANCEL_NAME) : '',
      matchedBy: seq ? 'item_seq' : code && String(it.BAR_CODE || '').includes(code) ? 'bar_code' : 'item_name',
      source: '식품의약품안전처 의약품 제품 허가정보(공공데이터포털)',
    };
    // 같은 질의는 하루 동안 Vercel이 캐시 → 공공데이터포털 호출 횟수 절약
    res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
    return res.end(JSON.stringify(body));
  } catch (err) {
    res.statusCode = 502;
    return res.end(JSON.stringify({ error: 'upstream', message: err.message }));
  }
}
