// gs1.js — 바코드 문자열을 해석하는 순수 함수 모음 (화면과 무관, 테스트 가능)
//
// 근거: GS1 General Specifications (AI 01·10·11·17·21 정의, AI 17의 DD=00 규칙,
//       2자리 연도 해석 규칙), GS1 체크디지트 계산법(Mod 10, 가중치 3·1).

export const GS = '\u001d'; // FNC1 / Group Separator

// 고정 길이 AI (값 길이). 여기 없는 AI는 가변 길이(최대 길이)로 처리
const FIXED = { '00': 18, '01': 14, '02': 14, '11': 6, '12': 6, '13': 6, '15': 6, '16': 6, '17': 6, '20': 2 };
const VARIABLE = { '10': 20, '21': 20, '22': 20, '240': 30, '241': 30, '30': 8, '710': 20, '711': 20, '712': 20, '713': 20, '714': 20 };

export const AI_LABEL = {
  '01': '상품코드(GTIN)',
  '10': '제조번호',
  '11': '제조일자',
  '17': '유효기한',
  '21': '일련번호',
};

/** GS1 체크디지트 계산 (마지막 자리 제외한 숫자열 입력) */
export function gs1CheckDigit(body) {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const d = Number(body[body.length - 1 - i]);
    sum += d * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** 숫자열 전체(체크디지트 포함)가 올바른지 */
export function isValidGtin(code) {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
  return gs1CheckDigit(code.slice(0, -1)) === Number(code.at(-1));
}

/** GTIN-14 → 국내 표준코드(13자리). 앞자리가 0일 때만 변환 가능 */
export function gtinToCode13(gtin) {
  if (gtin.length === 14 && gtin[0] === '0') return gtin.slice(1);
  if (gtin.length === 13) return gtin;
  return null;
}

/**
 * YYMMDD → Date. DD=00이면 그 달의 마지막 날 (GS1 규칙).
 * 연도: GS1 규칙 — 현재 연도와의 차이가 51~99이면 이전 세기, -50~-99면 다음 세기.
 */
export function parseYYMMDD(s, today = new Date()) {
  if (!/^\d{6}$/.test(s)) return null;
  const yy = Number(s.slice(0, 2));
  const mm = Number(s.slice(2, 4));
  const dd = Number(s.slice(4, 6));
  if (mm < 1 || mm > 12) return null;

  const cur = today.getFullYear();
  const curYY = cur % 100;
  let century = Math.floor(cur / 100) * 100;
  const diff = yy - curYY;
  if (diff >= 51) century -= 100;
  else if (diff <= -50) century += 100;
  const year = century + yy;

  const lastDay = new Date(year, mm, 0).getDate();
  const day = dd === 0 ? lastDay : dd;
  if (day > lastDay) return null;
  return new Date(year, mm - 1, day);
}

/** Date → 'YYYY-MM-DD' */
export function formatDate(d) {
  if (!d) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 스캐너마다 다르게 들어오는 구분자/접두어를 정리 */
function normalize(raw) {
  let s = String(raw).replace(/\r|\n/g, '');
  // 스캐너가 GS를 보이는 문자로 바꿔 보내는 흔한 경우
  s = s.replace(/<GS>|\{GS\}|\[GS\]|␝|\\x1d|\\u001d/gi, GS);
  let symbology = null;
  const m = s.match(/^\](d2|C1|e0|Q3)/); // ]d2=GS1 DataMatrix, ]C1=GS1-128 등 (AIM 식별자)
  if (m) {
    symbology = m[1];
    s = s.slice(3);
  }
  if (s.startsWith(GS)) s = s.slice(1); // 맨 앞 FNC1
  return { s, symbology };
}

/** '(01)088...(17)271231(10)AB12' 형식(사람이 읽는 형식) 해석 */
function parseHri(s) {
  const fields = {};
  const re = /\((\d{2,4})\)([^(]*)/g;
  let m;
  while ((m = re.exec(s))) fields[m[1]] = m[2].trim();
  return fields;
}

/** FNC1(GS) 구분 원문 해석. 구분자가 빠졌으면 warnings에 기록 */
function parseRawElementString(s, warnings) {
  const fields = {};
  let i = 0;
  while (i < s.length) {
    if (s[i] === GS) { i++; continue; }
    let ai = null;
    for (const len of [2, 3, 4]) {
      const cand = s.slice(i, i + len);
      if (cand in FIXED || cand in VARIABLE) { ai = cand; break; }
    }
    if (!ai) {
      warnings.push(`알 수 없는 AI 위치: "${s.slice(i, i + 4)}…" (이후 해석 중단)`);
      break;
    }
    i += ai.length;
    if (ai in FIXED) {
      fields[ai] = s.slice(i, i + FIXED[ai]);
      i += FIXED[ai];
    } else {
      const end = s.indexOf(GS, i);
      const stop = end === -1 ? s.length : end;
      let value = s.slice(i, stop);
      if (value.length > VARIABLE[ai]) {
        warnings.push(`${AI_LABEL[ai] || ai} 길이가 규격(최대 ${VARIABLE[ai]}자)을 넘습니다. 구분자(GS)가 빠졌을 수 있습니다.`);
      }
      fields[ai] = value;
      i = stop;
    }
  }
  return fields;
}

/**
 * 바코드 문자열 하나를 해석한다.
 * @param {string} raw 카메라/스캐너가 준 원문
 * @param {string} [format] 카메라 인식 시 바코드 종류 (ean_13, data_matrix 등)
 */
export function parseBarcode(raw, format = '', today = new Date()) {
  const warnings = [];
  const { s, symbology } = normalize(raw);
  const result = {
    raw: String(raw),
    kind: 'unknown', // '1d' | '2d' | 'unknown'
    gtin: null,
    code13: null,
    expiry: null, // 'YYYY-MM-DD'
    expiryRaw: null,
    lot: null,
    serial: null,
    prodDate: null,
    fields: {},
    warnings,
  };

  // 1) 1D: EAN-13 / EAN-8 / UPC (숫자만)
  if (/^\d{13}$/.test(s) || /^\d{8}$/.test(s) || /^\d{12}$/.test(s)) {
    result.kind = '1d';
    result.gtin = s;
    result.code13 = s.length === 13 ? s : null;
    if (!isValidGtin(s)) warnings.push('체크디지트가 맞지 않습니다. 다시 스캔해 보세요.');
    return result;
  }

  // 2) GS1 형식 (2D DataMatrix 또는 GS1-128)
  let fields;
  if (/^\(\d{2,4}\)/.test(s)) fields = parseHri(s);
  else if (/^(01|02)\d{14}/.test(s) || s.includes(GS) || symbology) fields = parseRawElementString(s, warnings);
  else {
    warnings.push('의약품 바코드(EAN-13 또는 GS1) 형식이 아닙니다.');
    return result;
  }

  result.fields = fields;
  if (!s.includes(GS) && !s.startsWith('(') && (!!fields['10'] !== !!fields['21'])) {
    warnings.push('구분자(GS) 없이 읽혔습니다. 제조번호와 일련번호가 한 칸에 합쳐졌을 수 있으니 상자 인쇄 내용과 확인하세요. (핸드스캐너라면 GS 전송 설정 확인)');
  }
  result.kind = format === 'code_128' || symbology === 'C1' ? '1d' : '2d';
  if (fields['01']) {
    result.gtin = fields['01'];
    if (!isValidGtin(result.gtin)) warnings.push('GTIN 체크디지트가 맞지 않습니다.');
    result.code13 = gtinToCode13(result.gtin);
  }
  if (fields['17']) {
    result.expiryRaw = fields['17'];
    const d = parseYYMMDD(fields['17'], today);
    if (d) result.expiry = formatDate(d);
    else warnings.push(`유효기한 형식 오류: ${fields['17']}`);
  }
  if (fields['11']) {
    const d = parseYYMMDD(fields['11'], today);
    if (d) result.prodDate = formatDate(d);
  }
  if (fields['10']) result.lot = fields['10'];
  if (fields['21']) result.serial = fields['21'];
  return result;
}

/**
 * 유효기한 상태. expiry: 'YYYY-MM-DD'
 * @returns {'expired'|'soon'|'ok'|'none'}
 */
export function expiryStatus(expiry, soonDays = 90, today = new Date()) {
  if (!expiry) return 'none';
  const [y, m, d] = expiry.split('-').map(Number);
  const exp = new Date(y, m - 1, d);
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((exp - t0) / 86400000);
  if (days < 0) return 'expired';
  if (days <= soonDays) return 'soon';
  return 'ok';
}

/** 남은 일수 (음수면 지남) */
export function daysLeft(expiry, today = new Date()) {
  if (!expiry) return null;
  const [y, m, d] = expiry.split('-').map(Number);
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((new Date(y, m - 1, d) - t0) / 86400000);
}
