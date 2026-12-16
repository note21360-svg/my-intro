// ocr-date.js — OCR로 읽은 글자에서 유효기한 날짜 후보를 찾는 순수 함수 (테스트 가능)
//
// 지원 형식 (국내 포장에 흔한 '연도 먼저' 형식 위주)
//   2027.05.31 / 2027-05-31 / 2027/05/31 / 2027. 5. 31 / 2027년 5월 31일 / 20270531
//   2027.05 (월까지만 표시 → 그 달 마지막 날로 계산, 'month'로 표시)
//   31/05/2027 처럼 일이 먼저인 형식은 앞 숫자가 13 이상일 때만 (월/일 순서가 헷갈리지 않을 때만)

import { formatDate } from './gs1.js';

const EXP_WORDS = /(기한|까지|EXP|USE\s*BY|BEST\s*BEFORE)/i;
const MFG_WORDS = /(제조(?!\s*번호)|생산|MFG|MFD|PROD)/i;

/** OCR에서 자주 헷갈리는 글자를 숫자 옆에서만 숫자로 바꿈 (O→0, I·l·|→1) */
export function normalizeOcrText(text) {
  let s = String(text).replace(/[，。]/g, '.');
  for (let k = 0; k < 2; k++) {
    s = s
      .replace(/(\d)[Oo]|[Oo](?=\d)/g, (m) => m.replace(/[Oo]/, '0'))
      .replace(/(\d)[Il|]|[Il|](?=\d)/g, (m) => m.replace(/[Il|]/, '1'));
  }
  return s;
}

function makeDate(y, m, d) {
  if (m < 1 || m > 12) return null;
  const last = new Date(y, m, 0).getDate();
  if (d < 1 || d > last) return null;
  return new Date(y, m - 1, d);
}

/**
 * @returns {{date:string, raw:string, monthOnly:boolean, hint:'exp'|'mfg'|null}[]} 가능성 높은 순
 */
export function extractExpiryCandidates(text, today = new Date()) {
  const s = normalizeOcrText(text);
  const minY = today.getFullYear() - 5;
  const maxY = today.getFullYear() + 15;
  const found = [];

  const add = (index, raw, y, m, d, monthOnly) => {
    if (y < minY || y > maxY) return;
    const dt = monthOnly ? makeDate(y, m, new Date(y, m, 0).getDate()) : makeDate(y, m, d);
    if (!dt) return;
    // 날짜 바로 앞(같은 줄 25자 이내)의 단어로 사용기한/제조일자 구분
    // 앞에 다른 날짜가 있으면 그 날짜 뒤부터만 봄 (앞 날짜의 'MFG' 표시를 잘못 가져오지 않게)
    const before = s.slice(Math.max(0, index - 25), index).split('\n').pop().split(/20\d{2}\D{0,3}\d{1,2}(?:\D{0,3}\d{1,2})?/).pop();
    const hint = EXP_WORDS.test(before) ? 'exp' : MFG_WORDS.test(before) ? 'mfg' : null;
    found.push({ date: formatDate(dt), raw: raw.trim(), monthOnly, hint, index });
  };

  const SEP = '\\s*(?:[.\\-/·]|년)\\s*';
  // 1) 연.월.일
  const full = new RegExp(`(20\\d{2})${SEP}(\\d{1,2})\\s*(?:[.\\-/·]|월)\\s*(\\d{1,2})(?!\\d)\\s*일?`, 'g');
  const used = []; // 이미 잡힌 범위 (월까지 형식과 겹치지 않게)
  for (const m of s.matchAll(full)) {
    add(m.index, m[0], +m[1], +m[2], +m[3], false);
    used.push([m.index, m.index + m[0].length]);
  }
  // 2) 붙여 쓴 8자리 20270531
  for (const m of s.matchAll(/(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)/g)) {
    add(m.index, m[0], +m[1], +m[2], +m[3], false);
    used.push([m.index, m.index + m[0].length]);
  }
  // 3) 일/월/연 (앞 숫자 13 이상일 때만)
  for (const m of s.matchAll(/(?<!\d)(\d{1,2})\s*[./\-]\s*(\d{1,2})\s*[./\-]\s*(20\d{2})(?!\d)/g)) {
    if (+m[1] > 12) add(m.index, m[0], +m[3], +m[2], +m[1], false);
    used.push([m.index, m.index + m[0].length]);
  }
  // 4) 연.월 (월까지만)
  for (const m of s.matchAll(/(20\d{2})\s*(?:[.\-/·]|년)\s*(\d{1,2})(?!\d)\s*월?/g)) {
    if (used.some(([a, b]) => m.index >= a && m.index < b)) continue;
    add(m.index, m[0], +m[1], +m[2], 0, true);
  }

  // 같은 날짜 중복 제거 (표시가 붙은 쪽을 남김: 사용기한 > 제조일자 > 표시 없음)
  const keep = { exp: 0, mfg: 1, null: 2 };
  const byDate = new Map();
  for (const c of found) {
    const prev = byDate.get(c.date);
    if (!prev || keep[c.hint] < keep[prev.hint]) byDate.set(c.date, c);
  }
  // 순서: 사용기한 표시 > 표시 없음 > 제조일자 표시, 같은 등급이면 늦은 날짜 먼저
  // (한 상자에 제조일자와 사용기한이 같이 있으면 사용기한이 더 늦은 날짜이므로)
  const rank = { exp: 0, null: 1, mfg: 2 };
  return [...byDate.values()]
    .sort((a, b) => rank[a.hint] - rank[b.hint] || (a.monthOnly - b.monthOnly) || b.date.localeCompare(a.date))
    .map(({ index, ...rest }) => rest);
}
