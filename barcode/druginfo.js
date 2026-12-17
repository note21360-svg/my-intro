// druginfo.js — 허가정보 글자를 화면용으로 정리하는 함수들 (앱과 테스트에서 함께 사용)
//  - summarizeDosage: 긴 용법·용량 글을 [연령, 1회 용량, 횟수, 참고] 표로 요약 (규칙 기반 자동 추출)
//  - withEnglish: 한글 성분 목록에 영문 성분명(MAIN_INGR_ENG)을 붙임
//  - shortUnit: 밀리그램 → mg 처럼 단위를 짧게

const UNIT_MAP = [
  [/마이크로그램/g, 'μg'], [/밀리그램/g, 'mg'], [/밀리그람/g, 'mg'], [/킬로그램/g, 'kg'], [/그램/g, 'g'], [/그람/g, 'g'],
  [/밀리리터/g, 'mL'], [/리터/g, 'L'], [/국제단위/g, 'IU'],
];
export function shortUnit(s) {
  let out = String(s ?? '');
  for (const [re, to] of UNIT_MAP) out = out.replace(re, to);
  return out;
}

/** 성분 목록(이미 eng가 붙어 있을 수 있음) + 영문 주성분 문자열 → {list, extra}
 *  영문 주성분은 알파벳순이라 한글 순서와 다르므로 순서로 짝짓지 않는다.
 *  (짝짓기는 수집 단계에서 성분 사전으로 함) 성분이 하나뿐일 때만 바로 짝짓는다.
 *  extra: 어느 성분에도 붙지 않은 영문명 목록 */
export function withEnglish(ingredients, engRaw) {
  const list = (ingredients || []).map((x) => ({ ...x }));
  const eng = String(engRaw || '').split('/').map((x) => x.trim()).filter(Boolean);
  if (list.length === 1 && eng.length === 1 && !list[0].eng) list[0].eng = eng[0];
  const used = new Set(list.map((x) => (x.eng || '').toLowerCase()).filter(Boolean));
  const extra = eng.filter((e) => !used.has(e.toLowerCase()));
  return { list, extra: list.every((x) => x.eng) ? '' : extra.join(', ') };
}

const AGE_WORD = /(만\s*)?\d+\s*(개월|세)|성인|소아|어린이|청소년|고령자|노인|영아|유아|신생아|임부|체중/;
const AGE_PHRASE = /((만\s*)?\d+\s*(?:[~∼\-]\s*\d+\s*)?(?:개월|세)(?:\s*(?:이상|이하|미만|초과))?(?:\s*(?:의|인)?\s*(?:소아|어린이|청소년|성인|환자))?(?:\s*(?:및|과|와)\s*(?:성인|소아|청소년))?|성인|소아|어린이|청소년|고령자|노인|영아|유아|신생아)/;
const TIMING = ['식후', '식전', '식간', '취침 전', '취침전', '필요시', '필요 시', '공복', '아침', '저녁', '증상에 따라', '연령, 증상에 따라'];

function clean(s) {
  return shortUnit(s).replace(/\s+/g, ' ').replace(/\s*([~∼])\s*/g, '~').trim();
}

/** 용법·용량 글 → [{age, dose, freq, note}] (찾지 못하면 빈 배열) */
export function summarizeDosage(text) {
  if (!text) return [];
  const lines = String(text)
    .split(/\n|(?<=다\.)\s+/) // 줄바꿈 또는 "~다." 문장 끝으로 나눔
    .map((l) => l.replace(/^(?:[■\-·•*]|\(?\d+[.)]|[가-하][.)])\s*/, '').trim()) // 글머리표 "■", "1)", "가." 제거
    .filter(Boolean);
  const rows = [];
  let ctxAge = '';
  for (let line of lines) {
    let age = '';
    // "만 12세 이상 소아 및 성인:" 같은 머리말, 또는 "성인: 1회 1정" 처럼 콜론 앞 연령
    const colon = line.match(/^([^:：]{1,40})[:：]\s*(.*)$/);
    if (colon && AGE_WORD.test(colon[1])) {
      age = colon[1].trim();
      line = colon[2];
      if (!line) { ctxAge = age; continue; }
    }
    const dose = (line.match(/1\s*회\s*(?:에\s*)?([^,;\n]{1,30}?\d[^,;\n]{0,20}?)(?=\s*(?:씩|을|를|,|;|\.|1\s*일|하루|$))/) || [])[1] ||
      (line.match(/(1\s*일\s*(?:량\s*)?[\d.,]+\s*(?:[~∼\-]\s*[\d.,]+\s*)?(?:mg|밀리그램|밀리그람|g|그램|μg|마이크로그램|mL|밀리리터|정|캡슐|포|단위|IU|국제단위))/) || [])[1] || '';
    const freqParts = [];
    const perDay = line.match(/(?:1\s*일|하루)\s*(\d+\s*(?:[~∼\-]\s*\d+\s*)?)회/);
    if (perDay) freqParts.push(`1일 ${perDay[1].trim()}회`);
    const split = line.match(/(\d+\s*(?:[~∼\-]\s*\d+\s*)?)회\s*(?:로\s*)?(?:나누어|분할)/);
    if (split && !perDay) freqParts.push(`${split[1].trim()}회 분할`);
    const interval = line.match(/(\d+\s*(?:[~∼\-]\s*\d+\s*)?)\s*시간\s*(?:마다|간격)/);
    if (interval) freqParts.push(`${interval[1].trim()}시간마다`);
    const maxDose = (line.match(/1\s*일\s*최대\s*(?:량\s*)?([^,;.\n(]{1,20})/) || [])[1];
    const notes = TIMING.filter((t) => line.includes(t)).map((t) => t.replace(' 시', '시').replace('취침전', '취침 전'));
    if (maxDose) notes.push(`1일 최대 ${maxDose.replace(/을|를|까지|를\s*초과.*|을\s*초과.*/g, '').trim()}`);

    if (!dose && !freqParts.length) {
      // 용량이 없는 줄: 최대량·복용 시점만 있으면 바로 앞 줄에 덧붙임, 연령만 있으면 다음 줄의 연령으로 기억
      if (notes.length && rows.length) rows[rows.length - 1].note = clean([...new Set([rows[rows.length - 1].note, ...notes].filter(Boolean))].join(' · '));
      else if (line.length <= 40 && AGE_WORD.test(line)) ctxAge = line.replace(/[:：]$/, '').trim();
      continue;
    }
    if (!age) {
      const before = dose ? line.slice(0, line.search(/1\s*회|1\s*일/)) : line;
      age = (before.match(AGE_PHRASE) || [])[0] || ctxAge;
    }
    const row = {
      age: clean(age) || '-',
      dose: clean(dose.replace(/(을|를|씩)$/, '')) || '-',
      freq: clean(freqParts.join(' ')) || '-',
      note: clean([...new Set(notes)].join(' · ')),
    };
    if (!rows.some((r) => r.age === row.age && r.dose === row.dose && r.freq === row.freq)) rows.push(row);
    if (rows.length >= 6) break;
  }
  return rows;
}
