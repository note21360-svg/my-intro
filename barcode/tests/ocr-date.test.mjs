// 실행: npm test (barcode 폴더에서)
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractExpiryCandidates, normalizeOcrText } from '../ocr-date.js';

const TODAY = new Date(2026, 11, 16);
const dates = (t) => extractExpiryCandidates(t, TODAY).map((c) => c.date);

test('여러 구분자 형식', () => {
  assert.deepEqual(dates('2027.05.31'), ['2027-05-31']);
  assert.deepEqual(dates('2027-05-31'), ['2027-05-31']);
  assert.deepEqual(dates('2027/5/3'), ['2027-05-03']);
  assert.deepEqual(dates('2027. 05. 31'), ['2027-05-31']);
  assert.deepEqual(dates('2027년 5월 31일까지'), ['2027-05-31']);
  assert.deepEqual(dates('EXP 20270531'), ['2027-05-31']);
});

test('제조일자와 사용기한이 같이 있으면 사용기한이 먼저', () => {
  const c = extractExpiryCandidates('제조번호 A123\n제조일자 2025.05.01\n사용기한 2028.04.30', TODAY);
  assert.equal(c[0].date, '2028-04-30');
  assert.equal(c[0].hint, 'exp');
  assert.equal(c[1].hint, 'mfg');
});

test('표시 단어를 못 읽어도 늦은 날짜가 먼저', () => {
  assert.deepEqual(dates('2025.05.01   2028.04.30'), ['2028-04-30', '2025-05-01']);
});

test('제조일자 표시가 붙은 날짜는 뒤로', () => {
  assert.deepEqual(dates('MFG 2029.01.01 / 2028.12.31'), ['2028-12-31', '2029-01-01']);
});

test('월까지만 표시 → 말일, 연월일과 겹치지 않음', () => {
  const c = extractExpiryCandidates('사용기한 2028.02', TODAY);
  assert.equal(c.length, 1);
  assert.equal(c[0].date, '2028-02-29');
  assert.equal(c[0].monthOnly, true);
  assert.deepEqual(dates('2028.02.15'), ['2028-02-15']);
});

test('일/월/연은 순서가 확실할 때만', () => {
  assert.deepEqual(dates('EXP 31/05/2027'), ['2027-05-31']);
  assert.deepEqual(dates('EXP 05/06/2027'), []); // 5월 6일인지 6월 5일인지 알 수 없음
});

test('OCR 오인식 보정: O→0, l→1', () => {
  assert.equal(normalizeOcrText('2O27.O5.3l'), '2027.05.31');
  assert.deepEqual(dates('사용기한 2O27.O5.3l'), ['2027-05-31']);
});

test('있을 수 없는 날짜·범위 밖 연도·바코드 숫자 무시', () => {
  assert.deepEqual(dates('2027.02.30'), []);
  assert.deepEqual(dates('2027.13.01'), []);
  assert.deepEqual(dates('1999.01.01 2099.01.01'), []);
  assert.deepEqual(dates('8801234567893'), []);
});

test('짧은 표시 "제조"·"기한"도 구분, "제조번호"는 제조일자로 보지 않음', () => {
  const c = extractExpiryCandidates('제조 2025.01.05 · 기한 20280104', TODAY);
  assert.deepEqual(c.map((x) => [x.date, x.hint]), [['2028-01-04', 'exp'], ['2025-01-05', 'mfg']]);
  assert.equal(extractExpiryCandidates('제조번호 2027.01.01', TODAY)[0].hint, null);
});

test('같은 날짜가 두 번 읽히면 표시가 붙은 쪽을 남김', () => {
  const c = extractExpiryCandidates('2025.03.12 2028.03.11\n제조일자 2025.03.12 사용기한 2028.03.11', TODAY);
  assert.deepEqual(c.map((x) => x.hint), ['exp', 'mfg']);
});
