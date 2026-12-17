// store.js — 기기 안 저장소
//  - 제품 목록(products): IndexedDB. 의약품 표준코드 CSV를 가져와 채운다(수만 건 가능).
//  - 스캔 기록(history): localStorage. CSV로 내보낸다.

const DB_NAME = 'med-barcode';
const DB_VERSION = 1;
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('products')) db.createObjectStore('products', { keyPath: 'code' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction('products', mode);
        const store = t.objectStore('products');
        let out;
        Promise.resolve(fn(store)).then((v) => (out = v));
        t.oncomplete = () => resolve(out);
        t.onerror = () => reject(t.error);
      })
  );
}

function reqP(r) {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

/** 코드(13자리 또는 14자리)로 제품 찾기 */
export async function findProduct(...codes) {
  for (const code of codes.filter(Boolean)) {
    const p = await tx('readonly', (s) => reqP(s.get(code)));
    if (p) return p;
  }
  return null;
}

export function putProduct(p) {
  return tx('readwrite', (s) => s.put(p));
}

export function countProducts() {
  return tx('readonly', (s) => reqP(s.count()));
}

export function clearProducts() {
  return tx('readwrite', (s) => s.clear());
}

export function putProducts(list) {
  return tx('readwrite', (s) => {
    for (const p of list) s.put(p);
  });
}

// ---------- CSV ----------

/** 따옴표를 지원하는 간단한 CSV 파서 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** 파일 바이트 → 문자열. UTF-8이 아니면 EUC-KR(CP949)로 다시 읽음 (엑셀에서 저장한 CSV 대응) */
export function decodeBytes(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('euc-kr').decode(buf);
  }
}

// 열 이름 후보 (앞에 있는 것을 우선). exact=정확히 일치할 때만
const COLUMN_RULES = {
  code: ['표준코드', '바코드', 'GTIN', '상품코드'],
  name: ['한글상품명', '제품명', '상품명', '품목명'],
  company: ['업체명', '제조사', '제조업체명', '회사명'],
  category: ['전문일반', '전문/일반', '전문일반구분', '의약품구분'],
  ingredient: ['일반명', '주성분명', '주성분', '성분명'],
  spec: ['약품규격', '규격'],
  qty: ['제품총수량', '총수량', '포장수량', '포장단위', '포장량'],
  packType: ['포장형태', '포장단위형태', '포장종류'],
  cancel: ['취소일자', '표준코드취소일자', '취소일'],
  itemSeq: ['품목기준코드', '품목일련번호'],
};

/** 머리줄에서 각 항목이 몇 번째 열인지 찾기 */
export function detectColumns(header) {
  const h = header.map((x) => x.replace(/\s/g, ''));
  const map = {};
  for (const [key, cands] of Object.entries(COLUMN_RULES)) {
    let idx = -1;
    for (const c of cands) {
      idx = h.indexOf(c);
      if (idx !== -1) break;
    }
    if (idx === -1) {
      for (const c of cands) {
        idx = h.findIndex((x) => x.includes(c) && !x.startsWith('영문'));
        if (idx !== -1) break;
      }
    }
    if (idx !== -1) map[key] = idx;
  }
  return map;
}

/** CSV 텍스트 → 제품 배열 */
export function csvToProducts(text) {
  return rowsToProducts(parseCsv(text));
}

/** 포장단위 표시 글자: 제품총수량 + 포장형태 (예: '30 · PTP', '1 · 병') */
export function packText(qty, type) {
  const parts = [qty, type].map((x) => (x || '').trim()).filter((x) => x && x !== '0');
  return [...new Set(parts)].join(' · ');
}

/** 표(행 배열) → 제품 배열. CSV·엑셀 공통 */
export function rowsToProducts(allRows) {
  const rows = allRows.map((r) => r.map((x) => (x == null ? '' : String(x)))).filter((r) => r.some((x) => x.trim()));
  // 머리줄: '표준코드' 같은 열 이름이 있는 첫 줄 (위에 제목 줄이 있는 파일 대응)
  const headerIdx = rows.slice(0, 30).findIndex((r) => {
    const c = detectColumns(r);
    return c.code !== undefined && c.name !== undefined && c.code !== c.name;
  });
  if (headerIdx === -1) throw new Error('"표준코드"와 "제품명(한글상품명)" 열이 함께 있는 머리줄을 찾지 못했습니다.');
  const cols = detectColumns(rows[headerIdx]);

  const out = [];
  for (const r of rows.slice(headerIdx + 1)) {
    const code = (r[cols.code] || '').replace(/\D/g, '');
    if (code.length !== 13 && code.length !== 14) continue;
    const get = (k) => (cols[k] !== undefined ? (r[cols[k]] || '').trim() : '');
    out.push({
      code,
      name: get('name'),
      company: get('company'),
      category: get('category'),
      ingredient: get('ingredient'),
      spec: get('spec'),
      pack: packText(get('qty'), get('packType')),
      cancel: get('cancel'),
      itemSeq: get('itemSeq').replace(/\D/g, ''),
      source: 'csv',
    });
  }
  return { products: out, columns: Object.fromEntries(Object.entries(cols).map(([k, i]) => [k, rows[headerIdx][i]])) };
}

// ---------- 엑셀(.xlsx) ----------
// .xlsx 는 ZIP 안에 XML 파일들이 든 형식. 브라우저 내장 압축 해제(DecompressionStream)로 직접 읽는다.

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

/** ZIP → { 파일이름: 압축 해제 함수 } */
function readZipEntries(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('엑셀(.xlsx) 파일 형식이 아닙니다. (오래된 .xls 는 엑셀에서 .xlsx 또는 CSV로 저장해 주세요)');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries = {};
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    entries[name] = async () => {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = u8.subarray(start, start + csize);
      const raw = method === 0 ? data : await inflateRaw(data);
      return dec.decode(raw);
    };
    p += 46 + nlen + elen + clen;
  }
  return entries;
}

function xmlText(s) {
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function colIndex(ref) {
  let n = 0;
  for (const ch of ref.replace(/\d/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** 시트 XML → 행 배열 */
function sheetRows(xml, shared) {
  const rows = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m;
  while ((m = rowRe.exec(xml))) {
    const row = [];
    let c, auto = 0;
    cellRe.lastIndex = 0;
    while ((c = cellRe.exec(m[1]))) {
      const attrs = c[1], body = c[2] || '';
      const r = /\br="([A-Z]+\d*)"/.exec(attrs);
      const idx = r ? colIndex(r[1]) : auto;
      auto = idx + 1;
      const t = (/\bt="(\w+)"/.exec(attrs) || [])[1];
      let v = '';
      if (t === 'inlineStr') v = xmlText((/<is>([\s\S]*?)<\/is>/.exec(body) || [])[1] || '');
      else {
        const vv = (/<v>([\s\S]*?)<\/v>/.exec(body) || [])[1];
        if (vv != null) {
          if (t === 's') v = shared[+vv] ?? '';
          else if (t === 'str' || t === 'e' || t === 'b') v = xmlText(vv);
          else v = /e\+/i.test(vv) ? String(Math.round(Number(vv))) : xmlText(vv); // 8.806418058013E+12 → 8806418058013
        }
      }
      row[idx] = v;
    }
    rows.push(Array.from(row, (x) => x ?? ''));
  }
  return rows;
}

/** .xlsx 파일 → 제품 배열 (표준코드 머리줄이 있는 첫 시트 사용) */
export async function xlsxToProducts(buf) {
  const z = readZipEntries(buf);
  const shared = [];
  if (z['xl/sharedStrings.xml']) {
    const xml = await z['xl/sharedStrings.xml']();
    const re = /<si>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = re.exec(xml))) shared.push(xmlText(m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')));
  }
  const sheets = Object.keys(z)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
  if (!sheets.length) throw new Error('엑셀 파일에서 시트를 찾지 못했습니다.');
  let lastErr;
  for (const name of sheets) {
    try {
      return rowsToProducts(sheetRows(await z[name](), shared));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

// ---------- 스캔 기록 ----------

const HKEY = 'med-barcode-history';

export function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(HKEY)) || [];
  } catch {
    return [];
  }
}

export function saveHistory(list) {
  localStorage.setItem(HKEY, JSON.stringify(list));
}

function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function historyToCsv(list) {
  const head = ['스캔시각', '종류', '표준코드', 'GTIN', '제품명', '업체', '전문/일반', '포장단위', '유효기한', '유효기한입력방식', '제조번호', '일련번호', '원문'];
  const lines = [head.join(',')];
  for (const h of list) {
    lines.push(
      [
        h.time, h.kind === '2d' ? '2D' : '1D', h.code13, h.gtin, h.name, h.company, h.category, h.pack,
        h.expiry, h.expiry ? (h.expiryManual ? (h.expirySource === 'ocr' ? 'OCR(확인)' : '직접입력') : '바코드') : '', h.lot, h.serial,
        (h.raw || '').replace(/\u001d/g, '<GS>'),
      ]
        // 엑셀이 긴 숫자를 지수(8.8E+12)로 바꾸지 않도록 코드 열은 ="..." 형식으로 저장
        .map((v, i) => csvCell((i === 2 || i === 3) && v ? `="${v}"` : v))
        .join(',')
    );
  }
  return '﻿' + lines.join('\r\n'); // BOM: 엑셀에서 한글 깨짐 방지
}

// ---------- 설정 ----------
const SKEY = 'med-barcode-settings';
export function loadSettings() {
  return { soonDays: 90, continuous: false, beep: true, ...JSON.parse(localStorage.getItem(SKEY) || '{}') };
}
export function saveSettings(s) {
  localStorage.setItem(SKEY, JSON.stringify(s));
}
