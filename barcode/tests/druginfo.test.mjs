import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeDosage, withEnglish, shortUnit } from '../druginfo.js';

test('타이레놀 용법 요약', () => {
  const t = '만 12세 이상 소아 및 성인:\n1회 1~2정씩 1일 3-4회 (4-6시간 마다) 필요시 복용한다.\n1일 최대 4그램 (8정)을 초과하여 복용하지 않는다.\n이 약은 가능한 최단기간동안 최소 유효용량으로 복용한다.';
  const r = summarizeDosage(t);
  assert.equal(r.length, 1);
  assert.equal(r[0].age, '만 12세 이상 소아 및 성인');
  assert.equal(r[0].dose, '1~2정');
  assert.equal(r[0].freq, '1일 3-4회 4-6시간마다');
  assert.match(r[0].note, /필요시/);
  assert.match(r[0].note, /1일 최대 4g/);
});

test('연령별 여러 줄', () => {
  const t = '성인: 1회 1캡슐, 1일 3회 식후 복용한다.\n8~15세 소아: 1회 1/2캡슐, 1일 3회 식후 복용한다.';
  const r = summarizeDosage(t);
  assert.equal(r.length, 2);
  assert.deepEqual([r[0].age, r[0].dose, r[0].freq], ['성인', '1캡슐', '1일 3회']);
  assert.equal(r[1].age, '8~15세 소아');
  assert.equal(r[1].dose, '1/2캡슐');
  assert.match(r[1].note, /식후/);
});

test('1일량 분할 투여', () => {
  const r = summarizeDosage('통상 성인은 1일 300밀리그램을 3회 분할 경구투여한다. 연령, 증상에 따라 적절히 증감한다.');
  assert.equal(r[0].age, '성인');
  assert.equal(r[0].dose, '1일 300mg');
  assert.equal(r[0].freq, '3회 분할');
});

test('용량 없는 글은 빈 배열', () => {
  assert.deepEqual(summarizeDosage('의사의 지시에 따른다.'), []);
  assert.deepEqual(summarizeDosage(''), []);
});

test('영문 성분명: 순서로 짝짓지 않음', () => {
  const ing = [{ name: '포도당' }, { name: '염화나트륨' }];
  const r = withEnglish(ing, 'Glucose/Sodium Chloride');
  assert.equal(r.list[0].eng, undefined);
  assert.equal(r.extra, 'Glucose, Sodium Chloride');
  const one = withEnglish([{ name: '아세트아미노펜' }], 'Acetaminophen');
  assert.equal(one.list[0].eng, 'Acetaminophen');
  const pre = withEnglish([{ name: '포도당', eng: 'Glucose' }, { name: '염화나트륨', eng: 'Sodium Chloride' }], 'Glucose/Sodium Chloride');
  assert.equal(pre.extra, '');
});

test('단위 줄이기', () => {
  assert.equal(shortUnit('500밀리그램, 5마이크로그램, 10밀리리터'), '500mg, 5μg, 10mL');
});
