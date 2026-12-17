// tools/collect-druginfo.mjs — 식약처 「의약품 제품 허가정보」 전체를 한 번에 받아
// "바코드 → 품목기준코드 → 성분·함량/용법용량" 자료(data/druginfo/)를 만드는 스크립트
//
// 언제 실행되나?
//   Vercel이 운영(Production) 배포를 만들 때 자동으로 실행된다 (vercel.json 의 buildCommand).
//   인증키는 Vercel 환경변수 DATA_GO_KR_KEY 에서 읽으므로 코드·저장소에는 키가 없다.
//   키가 없거나 미리보기(Preview) 배포면 아무것도 하지 않고 끝난다 → 앱은 실시간 조회(/api/drug)로 동작.
//
// 만들어지는 파일
//   data/druginfo/meta.json      기준일, 품목 수, 바코드 수
//   data/druginfo/b/00~99.json   { "바코드13자리": "품목기준코드" }  (바코드 끝 두 자리로 나눔)
//   data/druginfo/i/00~99.json   { "품목기준코드": [제품명, 업체, 성분목록, 총량, 용법용량, 취소여부, 포장단위, 전문/일반, 영문주성분] }
//   → 앱은 스캔한 바코드에 해당하는 조각 파일 두 개만 받으면 된다.

import { mkdir, writeFile, rm } from 'node:fs/promises';
import { docToText, parseMaterials } from '../api/drug.js';
import { splitEng, parseMainKo, buildEngDict, assignEnglish } from './ingr-english.mjs';

const BASE = process.env.DRUGINFO_API || 'https://apis.data.go.kr/1471000/DrugPrdtPrmsnInfoService08/getDrugPrdtPrmsnDtlInq08';
const OUT = new URL('../data/druginfo/', import.meta.url);
const ROWS = 100; // 한 번에 받을 품목 수
const PARALLEL = 6; // 동시에 보내는 요청 수
const key = (process.env.DATA_GO_KR_KEY || '').trim().replace(/^["']|["']$/g, '');

if (!key) {
  console.log('[druginfo] DATA_GO_KR_KEY 없음 → 수집 건너뜀');
  process.exit(0);
}
if (process.env.VERCEL && process.env.VERCEL_ENV !== 'production') {
  console.log(`[druginfo] ${process.env.VERCEL_ENV} 배포 → 수집 건너뜀 (운영 배포에서만 수집)`);
  process.exit(0);
}

const serviceKey = /%[0-9A-F]{2}/i.test(key) ? key : encodeURIComponent(key);

async function getPage(pageNo) {
  const url = `${BASE}?serviceKey=${serviceKey}&type=json&numOfRows=${ROWS}&pageNo=${pageNo}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      const text = await r.text();
      const data = JSON.parse(text);
      if (data.OpenAPI_ServiceResponse) {
        const h = data.OpenAPI_ServiceResponse.cmmMsgHeader || {};
        throw new Error(h.returnAuthMsg || h.errMsg || 'API 오류');
      }
      const body = data.body ?? data.response?.body ?? {};
      let items = body.items ?? [];
      if (items && !Array.isArray(items)) items = items.item ? [].concat(items.item) : [items];
      return { total: Number(body.totalCount) || 0, items };
    } catch (err) {
      if (attempt >= 4) throw new Error(`${pageNo}쪽 실패: ${err.message}`);
      await new Promise((ok) => setTimeout(ok, 2000 * attempt));
    }
  }
}

/** "8806521...,8806521..." → 13자리 바코드 목록 (14자리 GTIN은 앞의 0을 떼어 13자리로) */
function barcodes(v) {
  return [...new Set(String(v || '').split(/[^0-9]+/)
    .map((c) => (c.length === 14 && c[0] === '0' ? c.slice(1) : c))
    .filter((c) => c.length === 13))];
}

const shard = (s) => s.slice(-2).padStart(2, '0');

const t0 = Date.now();
const first = await getPage(1);
const pages = Math.ceil(first.total / ROWS);
console.log(`[druginfo] 전체 ${first.total}품목, ${pages}쪽 수집 시작`);
if (first.items[0]) console.log('[druginfo] 응답 항목 이름:', Object.keys(first.items[0]).join(', '));

const byCode = {}; // 바코드 → 품목기준코드
const bySeq = {}; // 품목기준코드 → 정보
let failed = 0;
const engRows = []; // 영문 성분 사전용 (바코드 없는 품목도 포함)
const engBySeq = new Map();

function take(items) {
  for (const it of items) {
    const seq = String(it.ITEM_SEQ || '');
    const ingr = parseMaterials(it.MATERIAL_NAME);
    const er = { mainKo: parseMainKo(it.MAIN_ITEM_INGR), eng: splitEng(it.MAIN_INGR_ENG), materials: ingr.map((x) => x.name) };
    if (er.eng.length) engRows.push(er);
    const codes = barcodes(it.BAR_CODE);
    if (!seq || !codes.length) continue; // 바코드가 없는 품목(원료의약품 등)은 스캔할 일이 없으므로 제외
    engBySeq.set(seq, er);
    const cancel = it.CANCEL_NAME && it.CANCEL_NAME !== '정상' ? String(it.CANCEL_NAME) : '';
    bySeq[seq] = [
      String(it.ITEM_NAME || ''),
      String(it.ENTP_NAME || ''),
      ingr.map((x) => [x.name, x.amount, x.unit]),
      ingr[0]?.total || '',
      docToText(it.UD_DOC_DATA),
      cancel,
      String(it.PACK_UNIT || ''),
      String(it.ETC_OTC_CODE || ''),
      String(it.MAIN_INGR_ENG || ''),
    ];
    // 같은 바코드가 여러 품목에 있으면 취소되지 않은 품목을 우선
    for (const c of codes) if (!byCode[c] || !cancel) byCode[c] = seq;
  }
}

take(first.items);
let next = 2;
let done = 1;
async function worker() {
  while (next <= pages) {
    const p = next++;
    try {
      take((await getPage(p)).items);
    } catch (err) {
      failed++;
      console.log('[druginfo]', err.message);
    }
    if (++done % 50 === 0) console.log(`[druginfo] ${done}/${pages}쪽 (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
  }
}
await Promise.all(Array.from({ length: PARALLEL }, worker));

// 한글 성분 → 영문 성분 짝짓기 (성분 목록 [한글, 분량, 단위] 뒤에 영문을 붙임)
const dict = buildEngDict(engRows);
let nIngr = 0, nEng = 0;
for (const [seq, er] of engBySeq) {
  const rec = bySeq[seq];
  const eng = assignEnglish(er.materials, er.mainKo, er.eng, dict);
  rec[2] = rec[2].map((t, i) => { nIngr++; if (eng[i]) nEng++; return eng[i] ? [...t, eng[i]] : t; });
}
console.log(`[druginfo] 영문 성분명: 사전 ${dict.code.size}코드, 성분 ${nEng}/${nIngr}개에 영문명 연결`);

const nSeq = Object.keys(bySeq).length;
const nCode = Object.keys(byCode).length;
if (!nSeq || failed > pages * 0.2) {
  // 너무 많이 실패하면 반쪽짜리 자료를 내보내지 않는다 → 앱은 실시간 조회로 동작
  console.log(`[druginfo] 수집 실패가 많아(실패 ${failed}/${pages}쪽) 자료를 만들지 않음`);
  process.exit(0);
}

await rm(OUT, { recursive: true, force: true });
await mkdir(new URL('b/', OUT), { recursive: true });
await mkdir(new URL('i/', OUT), { recursive: true });
const bShards = {};
const iShards = {};
for (const [c, s] of Object.entries(byCode)) (bShards[shard(c)] ??= {})[c] = s;
for (const [s, v] of Object.entries(bySeq)) (iShards[shard(s)] ??= {})[s] = v;
let bytes = 0;
for (let n = 0; n < 100; n++) {
  const k = String(n).padStart(2, '0');
  const b = JSON.stringify(bShards[k] || {});
  const i = JSON.stringify(iShards[k] || {});
  bytes += b.length + i.length;
  await writeFile(new URL(`b/${k}.json`, OUT), b);
  await writeFile(new URL(`i/${k}.json`, OUT), i);
}
const version = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
await writeFile(new URL('meta.json', OUT), JSON.stringify({
  version,
  items: nSeq,
  codes: nCode,
  failedPages: failed,
  source: '식품의약품안전처 의약품 제품 허가정보(공공데이터포털)',
}));
console.log(`[druginfo] 완료: 품목 ${nSeq}, 바코드 ${nCode}, 약 ${(bytes / 1e6).toFixed(1)}MB, 실패 ${failed}쪽, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
