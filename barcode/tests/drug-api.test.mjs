// api/drug.js 테스트 — 실제 공공데이터포털 대신 가짜 응답(fetch 대체)으로 동작 확인
import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { docToText, parseMaterials } from '../api/drug.js';

function call(query, fakeFetch) {
  const realFetch = globalThis.fetch;
  if (fakeFetch) globalThis.fetch = fakeFetch;
  return new Promise((resolve) => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      end(body) { globalThis.fetch = realFetch; resolve({ status: this.statusCode, headers: this.headers, body: JSON.parse(body) }); },
    };
    handler({ url: '/api/drug?' + query }, res);
  });
}

test('원료성분 문자열 → 성분·함량 목록', () => {
  const r = parseMaterials('총량 : 1정 중|성분명 : 가상성분A|분량 : 500|단위 : 밀리그램|규격 : KP|성분정보 : |비고 : ;총량 : 1정 중|성분명 : 가상성분B|분량 : 10|단위 : 밀리그램|규격 : |성분정보 : |비고 : ');
  assert.deepEqual(r.map((x) => `${x.name} ${x.amount}${x.unit}`), ['가상성분A 500밀리그램', '가상성분B 10밀리그램']);
  assert.equal(r[0].total, '1정 중');
});

test('허가문서 XML → 글자 (CDATA, 엔티티, 표 정리)', () => {
  const xml = '<DOC title="용법용량" type="UD"><SECTION title=""><ARTICLE title="성인"><PARAGRAPH tagName="p"><![CDATA[1회 1정, 1일 3회 &lt;b&gt;식후&lt;/b&gt; 복용]]></PARAGRAPH></ARTICLE><ARTICLE title=""><PARAGRAPH><![CDATA[연령, 증상에 따라 적절히 증감한다.]]></PARAGRAPH></ARTICLE></SECTION></DOC>';
  assert.equal(docToText(xml), '■ 성인\n1회 1정, 1일 3회 식후 복용\n연령, 증상에 따라 적절히 증감한다.');
});

test('인증키가 없으면 503 no_key', async () => {
  delete process.env.DATA_GO_KR_KEY;
  const r = await call('seq=123');
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'no_key');
});

test('품목기준코드로 조회 → 성분·용법용량 반환, 키는 주소에만 사용', async () => {
  process.env.DATA_GO_KR_KEY = 'TEST/KEY+=';
  let calledUrl = '';
  const fake = async (u) => {
    calledUrl = u;
    return { text: async () => JSON.stringify({ header: { resultCode: '00' }, body: { items: [{
      ITEM_SEQ: '200000001', ITEM_NAME: '가상정500밀리그램', ENTP_NAME: '가상제약',
      MATERIAL_NAME: '총량 : 1정 중|성분명 : 가상성분A|분량 : 500|단위 : 밀리그램|규격 : |성분정보 : |비고 : ',
      UD_DOC_DATA: '<DOC><SECTION><ARTICLE title=""><PARAGRAPH><![CDATA[1회 1정]]></PARAGRAPH></ARTICLE></SECTION></DOC>',
    }] } }) };
  };
  const r = await call('seq=200000001&code=8800000000017', fake);
  assert.equal(r.status, 200);
  assert.match(calledUrl, /item_seq=200000001/);
  assert.match(calledUrl, /serviceKey=TEST%2FKEY%2B%3D/);
  assert.equal(r.body.ingredients[0].name, '가상성분A');
  assert.equal(r.body.dosage, '1회 1정');
  assert.equal(r.body.matchedBy, 'item_seq');
  assert.ok(!JSON.stringify(r.body).includes('TEST'), '응답에 키가 들어가면 안 됨');
  assert.match(r.headers['Cache-Control'], /s-maxage/);
});

test('제품명 검색 시 표준코드가 일치하는 품목을 고름', async () => {
  process.env.DATA_GO_KR_KEY = 'k';
  const fake = async () => ({ text: async () => JSON.stringify({ body: { items: [
    { ITEM_SEQ: '1', ITEM_NAME: '가상정', BAR_CODE: '8800000000099' },
    { ITEM_SEQ: '2', ITEM_NAME: '가상정', BAR_CODE: '8800000000017,8800000000024' },
  ] } }) });
  const r = await call('name=가상정&code=8800000000024', fake);
  assert.equal(r.body.itemSeq, '2');
  assert.equal(r.body.matchedBy, 'bar_code');
});

test('공공데이터포털 오류 메시지 전달 (502)', async () => {
  process.env.DATA_GO_KR_KEY = 'k';
  const fake = async () => ({ text: async () => JSON.stringify({ OpenAPI_ServiceResponse: { cmmMsgHeader: { errMsg: 'SERVICE_KEY_IS_NOT_REGISTERED_ERROR', returnAuthMsg: '등록되지 않은 서비스키' } } }) });
  const r = await call('seq=1', fake);
  assert.equal(r.status, 502);
  assert.match(r.body.message, /등록되지 않은 서비스키/);
});
