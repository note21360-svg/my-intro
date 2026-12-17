import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitEng, parseMainKo, buildEngDict, assignEnglish } from '../tools/ingr-english.mjs';

// 실제 허가정보 형식(빌드 로그 표본)을 본뜬 자료
const row = (main, eng, materials) => ({ mainKo: parseMainKo(main), eng: splitEng(eng), materials });
const rows = [
  row('[M040702]포도당', 'Glucose', ['포도당']),
  row('[M040426]염화나트륨', 'Sodium Chloride', ['염화나트륨']),
  row('[M223258]티아민염산염', 'Thiamine Hydrochloride', ['티아민염산염']),
  row('[M040133]리보플라빈', 'Riboflavin', ['리보플라빈']),
  // 성분 셋 중 둘은 사전에 있고 하나(피리독신)는 소거법으로 알게 됨
  row('[M204304]피리독신염산염|[M040133]리보플라빈|[M223258]티아민염산염', 'Pyridoxine Hydrochloride/Riboflavin/Thiamine Hydrochloride',
    ['티아민염산염', '리보플라빈', '피리독신염산염']),
];
const dict = buildEngDict(rows);

test('알파벳순 영문을 한글 순서에 맞게 짝지음', () => {
  const r = rows[4];
  assert.deepEqual(assignEnglish(r.materials, r.mainKo, r.eng, dict), ['Thiamine Hydrochloride', 'Riboflavin', 'Pyridoxine Hydrochloride']);
  const g = row('[M040702]포도당|[M040426]염화나트륨', 'Glucose/Sodium Chloride', ['염화나트륨', '포도당']);
  assert.deepEqual(assignEnglish(g.materials, g.mainKo, g.eng, dict), ['Sodium Chloride', 'Glucose']);
});

test('모르는 성분은 비워 둠(짐작하지 않음)', () => {
  const r = row('[M999001]가성분|[M999002]나성분', 'Alpha/Beta', ['가성분', '나성분']);
  assert.deepEqual(assignEnglish(r.materials, r.mainKo, r.eng, dict), ['', '']);
});

test('사전 값이 그 품목 영문 목록에 없으면 쓰지 않음', () => {
  const r = row('[M040702]포도당|[M999003]다성분', 'Dextrose Hydrate/Gamma', ['포도당', '다성분']);
  assert.deepEqual(assignEnglish(r.materials, r.mainKo, r.eng, dict), ['', '']);
});
