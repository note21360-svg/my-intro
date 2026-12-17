// 실행: node --test barcode/tests
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBarcode, gs1CheckDigit, isValidGtin, parseYYMMDD, formatDate, expiryStatus, GS } from '../gs1.js';
import { csvToProducts, historyToCsv, parseCsv } from '../store.js';

const TODAY = new Date(2026, 11, 16); // 2026-12-16
// 가상의 국내 코드: 880 + 업체 1234 + 품목 5678 + 포장 9 + 체크디지트
const BODY = '880123456789';
const CODE13 = BODY + gs1CheckDigit(BODY);
const GTIN14 = '0' + CODE13;

test('체크디지트: 알려진 EAN-13 예시', () => {
  assert.equal(isValidGtin('4006381333931'), true);
  assert.equal(isValidGtin('4006381333932'), false);
  assert.equal(isValidGtin(GTIN14), true); // 앞에 0을 붙여도 체크디지트 동일
});

test('1D EAN-13 → 표준코드, 유효기한 없음', () => {
  const r = parseBarcode(CODE13, 'ean_13', TODAY);
  assert.equal(r.kind, '1d');
  assert.equal(r.code13, CODE13);
  assert.equal(r.expiry, null);
  assert.deepEqual(r.warnings, []);
});

test('2D: GS 구분자 원문 (01)(17)(10)(21)', () => {
  const raw = `01${GTIN14}17271231` + `10AB123${GS}21SN0001XYZ`;
  const r = parseBarcode(raw, 'data_matrix', TODAY);
  assert.equal(r.kind, '2d');
  assert.equal(r.gtin, GTIN14);
  assert.equal(r.code13, CODE13);
  assert.equal(r.expiry, '2027-12-31');
  assert.equal(r.lot, 'AB123');
  assert.equal(r.serial, 'SN0001XYZ');
  assert.deepEqual(r.warnings, []);
});

test('2D: 순서가 (01)(21)(17)(10) 이어도 해석', () => {
  const raw = `01${GTIN14}21123456789012${GS}1728063010LOT9`;
  const r = parseBarcode(raw, 'data_matrix', TODAY);
  assert.equal(r.serial, '123456789012');
  assert.equal(r.expiry, '2028-06-30');
  assert.equal(r.lot, 'LOT9');
});

test('2D: 스캐너 접두어 ]d2 와 <GS> 표기 처리', () => {
  const r = parseBarcode(`]d201${GTIN14}17270500<GS>10A1<GS>21S1`, '', TODAY);
  assert.equal(r.expiry, '2027-05-31'); // DD=00 → 그 달 마지막 날
  assert.equal(r.lot, 'A1');
  assert.equal(r.serial, 'S1');
});

test('2D: 괄호 형식 (사람이 읽는 형식)', () => {
  const r = parseBarcode(`(01)${GTIN14}(17)270131(10)B-77(21)X9`, '', TODAY);
  assert.equal(r.expiry, '2027-01-31');
  assert.equal(r.lot, 'B-77');
  assert.equal(r.serial, 'X9');
});

test('GS가 빠진 입력이면 경고', () => {
  const r = parseBarcode(`01${GTIN14}1727123110AB12321SN1`, '', TODAY);
  assert.ok(r.warnings.length > 0);
});

test('날짜: 윤년 2월 DD=00, 잘못된 월', () => {
  assert.equal(formatDate(parseYYMMDD('280200', TODAY)), '2028-02-29');
  assert.equal(parseYYMMDD('271300', TODAY), null);
  assert.equal(parseYYMMDD('270230', TODAY), null);
});

test('유효기한 상태', () => {
  assert.equal(expiryStatus('2026-12-15', 90, TODAY), 'expired');
  assert.equal(expiryStatus('2026-12-16', 90, TODAY), 'soon');
  assert.equal(expiryStatus('2027-03-16', 90, TODAY), 'soon');
  assert.equal(expiryStatus('2027-03-17', 90, TODAY), 'ok');
  assert.equal(expiryStatus(null, 90, TODAY), 'none');
});

test('의약품이 아닌 문자열', () => {
  const r = parseBarcode('https://example.com', 'qr_code', TODAY);
  assert.equal(r.gtin, null);
  assert.ok(r.warnings.length);
});

test('CSV 가져오기: 제목 줄·따옴표·영문상품명 열 무시', () => {
  const csv = [
    '의약품 표준코드 목록,,,,',
    '표준코드,영문상품명,한글상품명,업체명,전문일반',
    `${CODE13},"Test, Tab","테스트정 10mg",테스트제약,전문의약품`,
    'abc,x,y,z,w',
  ].join('\r\n');
  const { products, columns } = csvToProducts(csv);
  assert.equal(products.length, 1);
  assert.equal(products[0].name, '테스트정 10mg');
  assert.equal(products[0].category, '전문의약품');
  assert.equal(columns.name, '한글상품명');
});

test('CSV 파서: 따옴표 안 줄바꿈', () => {
  assert.deepEqual(parseCsv('a,"b\nc"\n1,2'), [['a', 'b\nc'], ['1', '2']]);
});

test('기록 CSV: BOM, 코드 열 엑셀 보호, GS 표기', () => {
  const csv = historyToCsv([{ time: 't', kind: '2d', code13: CODE13, gtin: GTIN14, name: '약, 이름', raw: `a${GS}b` }]);
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.includes(`"=""${CODE13}"""`));
  assert.ok(csv.includes('"약, 이름"'));
  assert.ok(csv.includes('a<GS>b'));
});
