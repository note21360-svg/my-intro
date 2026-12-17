// app.js — 화면 동작 (카메라, 결과 표시, 기록, 설정)
import { parseBarcode, expiryStatus, daysLeft, GS } from './gs1.js';
import * as store from './store.js';
import { extractExpiryCandidates } from './ocr-date.js';
import { summarizeDosage, withEnglish, shortUnit } from './druginfo.js';

const $ = (id) => document.getElementById(id);
const settings = store.loadSettings();
let history = store.loadHistory();

// ---------------- 탭 ----------------
document.querySelectorAll('.tabs button').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
    if (b.dataset.tab === 'history') renderHistory();
    if (b.dataset.tab === 'compare') renderCompare();
    if (b.dataset.tab !== 'scan') stopCamera();
  })
);

// ---------------- 카메라 ----------------
// 바코드 인식은 ZXing(WebAssembly)을 사용 — 안드로이드·아이폰·PC에서 같은 결과를 내기 위함
const { BarcodeDetector, setZXingModuleOverrides } = window.BarcodeDetectionAPI;
setZXingModuleOverrides({
  locateFile: (path, prefix) => (path.endsWith('.wasm') ? new URL('vendor/zxing_reader.wasm', location.href).href : prefix + path),
});
const detector = new BarcodeDetector({ formats: ['data_matrix', 'ean_13', 'ean_8', 'code_128', 'qr_code'] });

let stream = null;
let track = null; // 카메라 영상 트랙 (초점·확대 조절용)
let caps = {}; // 이 카메라가 지원하는 조절 기능 목록
let scanning = false;
let scanGen = 0; // 카메라를 다시 켤 때 이전 인식 반복을 끝내기 위한 번호
let lastHitAt = 0;
let lastRaw = '';
let lastTime = 0;

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    $('camMsg').textContent = '이 브라우저는 카메라를 지원하지 않습니다 (https 주소인지 확인)';
    return;
  }
  // 작은 2D 바코드를 읽으려면 화소가 많아야 하므로 1920×1080을 요청 (안 되면 기기가 가능한 최대로)
  const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  const video = settings.cameraId ? { deviceId: { exact: settings.cameraId }, ...size } : { facingMode: 'environment', ...size };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
  } catch (e) {
    if (settings.cameraId) {
      // 저장해 둔 렌즈가 없어졌으면 기본 후면 카메라로 다시 시도
      settings.cameraId = '';
      store.saveSettings(settings);
      return startCamera();
    }
    $('camMsg').textContent = e.name === 'NotAllowedError'
      ? '카메라 권한이 거부되었습니다. 브라우저 설정에서 허용해 주세요.'
      : '카메라를 열 수 없습니다: ' + e.name;
    return;
  }
  track = stream.getVideoTracks()[0];
  caps = track.getCapabilities?.() || {};

  // 열린 렌즈에 자동초점이 없으면(갤럭시 광각 렌즈 등) 자동초점 되는 후면 렌즈를 찾아 바꿈.
  // 사용자가 렌즈를 직접 고른 적이 없을 때만, 그리고 한 번 찾아본 뒤에는 다시 찾지 않음
  if (!settings.cameraId && !settings.lensProbed && Array.isArray(caps.focusMode) && !caps.focusMode.includes('continuous')) {
    $('camMsg').textContent = '초점이 되는 렌즈를 찾는 중…';
    const found = await findAutofocusCamera(size);
    settings.lensProbed = true;
    if (found) {
      stream = found;
      settings.cameraId = found.getVideoTracks()[0].getSettings().deviceId || '';
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', ...size }, audio: false });
    }
    store.saveSettings(settings);
    track = stream.getVideoTracks()[0];
    caps = track.getCapabilities?.() || {};
  }

  const v = $('video');
  v.srcObject = stream;
  await v.play();
  // 지원하면 '계속 자동초점'으로 설정
  if (caps.focusMode?.includes('continuous')) await applyCam({ focusMode: 'continuous' });
  setupZoom();
  await setupLensButton();
  showCamInfo();
  $('camTools').hidden = false;
  scanning = true;
  lastHitAt = Date.now();
  $('camBtn').textContent = '■ 카메라 끄기';
  $('camMsg').textContent = '바코드를 네모 안에 맞춰 주세요 · 흐리면 화면을 톡';
  loop(++scanGen);
}

/** 카메라 설정 바꾸기 (지원하지 않는 기기에서는 조용히 무시) */
async function applyCam(c) {
  try {
    await track?.applyConstraints({ advanced: [c] });
    return true;
  } catch {
    return false;
  }
}

/**
 * 초점 다시 맞추기. xn, yn = 화면에서 누른 위치(0~1)
 * 1) 초점 위치 지정 + 한 번 초점(single-shot)을 지원하면 사용 (주로 안드로이드 크롬)
 * 2) 계속 자동초점만 지원하면 잠깐 가까이로 돌렸다가 다시 자동초점 → 초점 잡기를 새로 시작
 * 3) 아무 조절도 안 되면(아이폰 사파리 등) 카메라를 껐다 켜서 초점을 새로 잡게 함
 */
async function refocus(xn = 0.5, yn = 0.5) {
  if (!track) return;
  const modes = caps.focusMode || [];
  const point = caps.pointsOfInterest !== undefined || 'pointsOfInterest' in (track.getSettings?.() || {})
    ? { pointsOfInterest: [{ x: xn, y: yn }] }
    : {};
  lastHitAt = Date.now();
  if (modes.includes('single-shot')) {
    await applyCam({ ...point, focusMode: 'single-shot' });
    if (modes.includes('continuous')) setTimeout(() => applyCam({ focusMode: 'continuous' }), 2500);
  } else if (modes.includes('continuous')) {
    if (modes.includes('manual') && caps.focusDistance) {
      await applyCam({ focusMode: 'manual', focusDistance: caps.focusDistance.min });
      await new Promise((r) => setTimeout(r, 150));
    }
    await applyCam({ ...point, focusMode: 'continuous' });
  } else {
    $('camMsg').textContent = '초점을 다시 잡는 중…';
    const zoom = track.getSettings?.().zoom;
    stream.getTracks().forEach((t) => t.stop());
    scanning = false;
    await startCamera();
    if (zoom && caps.zoom) await setZoom(zoom);
  }
}

// ---- 렌즈 바꾸기: 일부 휴대폰은 기본으로 초점 조절이 없는 광각 렌즈를 열기 때문 ----
let rearCams = [];
async function setupLensButton() {
  const devs = (await navigator.mediaDevices.enumerateDevices?.()) || [];
  const cams = devs.filter((d) => d.kind === 'videoinput');
  // 전면(front/user/전면) 카메라는 빼고, 이름을 모르면 전부 후보로
  const back = cams.filter((d) => !/front|user|facetime|전면/i.test(d.label));
  rearCams = back.length ? back : cams;
  $('lensBtn').hidden = rearCams.length < 2;
}
/**
 * 후면 렌즈를 하나씩 열어 '계속 자동초점'을 지원하는 렌즈를 찾음. 찾으면 그 영상 스트림, 없으면 null.
 * 휴대폰은 카메라 두 개를 동시에 못 여는 경우가 많아 지금 스트림을 먼저 닫고 시도함.
 */
async function findAutofocusCamera(size) {
  const curId = track?.getSettings?.().deviceId;
  stream.getTracks().forEach((t) => t.stop());
  await setupLensButton();
  // 안드로이드에서 'camera2 0'(또는 'camera 0')이 보통 기본(메인) 렌즈라 먼저 시도
  const isMain = (d) => /camera\s?2?\s?0\b|camera 0/i.test(d.label);
  const cands = rearCams.filter((d) => d.deviceId !== curId).sort((a, b) => isMain(b) - isMain(a));
  for (const d of cands) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.deviceId }, ...size }, audio: false });
      const c = s.getVideoTracks()[0].getCapabilities?.() || {};
      if ((c.focusMode || []).includes('continuous')) return s;
      s.getTracks().forEach((t) => t.stop());
    } catch {
      /* 이 렌즈는 열 수 없음 → 다음 렌즈 */
    }
  }
  return null;
}

$('lensBtn').addEventListener('click', async (ev) => {
  ev.stopPropagation();
  if (rearCams.length < 2) return;
  const cur = track?.getSettings?.().deviceId;
  const i = rearCams.findIndex((d) => d.deviceId === cur);
  const next = rearCams[(i + 1) % rearCams.length];
  settings.cameraId = next.deviceId;
  store.saveSettings(settings);
  stream?.getTracks().forEach((t) => t.stop());
  scanning = false;
  await startCamera();
});

/** 화면 아래 작은 글씨로 카메라 정보 표시 (문제 원인 파악용) */
function showCamInfo(extra = '') {
  const v = $('video');
  const st = track?.getSettings?.() || {};
  const idx = rearCams.findIndex((d) => d.deviceId === st.deviceId);
  const lens = rearCams.length > 1 ? `렌즈 ${idx + 1}/${rearCams.length}` : '';
  const label = (track?.label || '').slice(0, 30);
  const af = (caps.focusMode || []).includes('continuous') ? '자동초점 O' : caps.focusMode ? '자동초점 X' : '';
  $('camInfo').textContent = [`${v.videoWidth}×${v.videoHeight}`, lens, af, label, extra].filter(Boolean).join(' · ');
}

// ---- 확대(줌): 너무 가까이 대면 초점이 안 맞으므로, 조금 떨어져서 확대하는 것이 요령 ----
function setupZoom() {
  const box = $('zoomBtns');
  box.innerHTML = '';
  const z = caps.zoom;
  if (!z || !(z.max > z.min)) return;
  const levels = [1, 1.5, 2, 3].filter((x) => x >= z.min && x <= z.max);
  if (levels.length < 2) return;
  for (const lv of levels) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = lv + '×';
    b.dataset.zoom = lv;
    b.addEventListener('click', (e) => { e.stopPropagation(); setZoom(lv); });
    box.appendChild(b);
  }
  markZoom(track.getSettings?.().zoom ?? 1);
}
async function setZoom(lv) {
  if (await applyCam({ zoom: lv })) markZoom(lv);
}
function markZoom(lv) {
  $('zoomBtns').querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.zoom) === lv));
}

/** 화면에서 누른 곳 → 영상 안의 위치(0~1). 영상이 화면에 맞춰 잘려 보이는 것(object-fit: cover)을 반영 */
function tapToVideoPoint(ev) {
  const v = $('video');
  const r = v.getBoundingClientRect();
  const vw = v.videoWidth || r.width;
  const vh = v.videoHeight || r.height;
  const scale = Math.max(r.width / vw, r.height / vh);
  const ox = (r.width - vw * scale) / 2;
  const oy = (r.height - vh * scale) / 2;
  const x = (ev.clientX - r.left - ox) / scale / vw;
  const y = (ev.clientY - r.top - oy) / scale / vh;
  return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)), px: ev.clientX - r.left, py: ev.clientY - r.top };
}

function showFocusRing(px, py) {
  const ring = $('focusRing');
  ring.style.left = px + 'px';
  ring.style.top = py + 'px';
  ring.classList.remove('show');
  void ring.offsetWidth; // 애니메이션을 처음부터 다시 시작
  ring.classList.add('show');
}

$('cameraBox').addEventListener('click', (ev) => {
  if (!stream) return;
  const p = tapToVideoPoint(ev);
  showFocusRing(p.px, p.py);
  refocus(p.x, p.y);
});
$('focusBtn').addEventListener('click', (ev) => {
  ev.stopPropagation();
  const r = $('cameraBox').getBoundingClientRect();
  showFocusRing(r.width / 2, r.height / 2);
  refocus(0.5, 0.5);
});

function stopCamera() {
  scanning = false;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  track = null;
  $('camTools').hidden = true;
  $('camInfo').textContent = '';
  $('video').srcObject = null;
  $('camBtn').textContent = '📷 카메라 켜기';
  $('camMsg').textContent = '카메라를 켜서 바코드를 비추세요';
}

let frameNo = 0;
const cropCanvas = document.createElement('canvas');
/** 영상 가운데(가로·세로 part 비율)를 잘라 키운 그림. 기본은 50%를 2배로, 너무 크면 1600px로 제한 */
function centerCrop(v, part = 0.5) {
  const w = v.videoWidth;
  const h = v.videoHeight;
  const cw = Math.round(w * part);
  const ch = Math.round(h * part);
  const scale = Math.min(1 / part, 1600 / Math.max(cw, ch));
  cropCanvas.width = Math.round(cw * scale);
  cropCanvas.height = Math.round(ch * scale);
  const ctx = cropCanvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(v, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, cropCanvas.width, cropCanvas.height);
  return cropCanvas;
}

async function loop(gen) {
  const v = $('video');
  let hinted = false;
  while (scanning && gen === scanGen) {
    // 5초 넘게 못 읽으면 초점 안내
    if (!hinted && Date.now() - lastHitAt > 5000) {
      $('camMsg').textContent = '잘 안 읽히나요? 화면을 톡 눌러 초점을 맞추거나, 조금 떨어져서 확대해 보세요';
      hinted = true;
    }
    if (v.readyState >= 2) {
      try {
        // 화면 전체와 '가운데 2배 확대'를 번갈아 읽음 (작은 바코드는 확대본에서 더 잘 읽힘)
        frameNo++;
        const t0 = performance.now();
        const found = await detector.detect(frameNo % 2 ? centerCrop(v) : v);
        if (frameNo % 20 === 0) showCamInfo(`인식 ${Math.round(performance.now() - t0)}ms`);
        if (found.length) {
          const b = found[0];
          const now = Date.now();
          // 같은 바코드를 연달아 여러 번 기록하지 않도록 3초간 무시
          if (!(b.rawValue === lastRaw && now - lastTime < 3000)) {
            lastRaw = b.rawValue;
            lastTime = now;
            lastHitAt = now;
            if (hinted) { hinted = false; $('camMsg').textContent = '바코드를 네모 안에 맞춰 주세요 · 흐리면 화면을 톡'; }
            flashHit();
            await handleScan(b.rawValue, b.format);
            if (!settings.continuous) { stopCamera(); break; }
          }
        }
      } catch (e) {
        console.error(e);
      }
    }
    await new Promise((r) => setTimeout(r, 120));
  }
}

function flashHit() {
  const box = $('cameraBox');
  box.classList.add('hit');
  setTimeout(() => box.classList.remove('hit'), 300);
  if (!settings.beep) return;
  navigator.vibrate?.(80);
  try {
    const ctx = (flashHit.ctx ||= new AudioContext());
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 1800;
    g.gain.value = 0.08;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.08);
  } catch {}
}

$('camBtn').addEventListener('click', () => (stream ? stopCamera() : startCamera()));
$('continuous').checked = settings.continuous;
$('continuous').addEventListener('change', (e) => {
  settings.continuous = e.target.checked;
  store.saveSettings(settings);
});

// ---------------- 핸드스캐너 / 직접 입력 ----------------
// USB·블루투스 스캐너는 키보드처럼 글자를 입력하고 Enter를 보낸다.
// GS(구분자)는 보통 Ctrl+] 로 들어오므로 실제 GS 문자로 바꿔 넣는다.
const manual = $('manualInput');
manual.addEventListener('keydown', (e) => {
  if (e.ctrlKey && (e.key === ']' || e.code === 'BracketRight')) {
    e.preventDefault();
    const { selectionStart: s, selectionEnd: en, value } = manual;
    manual.value = value.slice(0, s) + GS + value.slice(en);
    manual.setSelectionRange(s + 1, s + 1);
  }
});
$('manualForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = manual.value.trim();
  if (!text) return;
  manual.value = '';
  await handleScan(text, '');
  manual.focus();
});
// PC에서는 입력칸에 바로 커서를 둬서 스캐너를 바로 쓸 수 있게
if (matchMedia('(pointer: fine)').matches) manual.focus();

// ---------------- 스캔 처리 ----------------
async function handleScan(raw, format) {
  const t0 = performance.now();
  const r = parseBarcode(raw, format);
  const product = await store.findProduct(r.code13, r.gtin);
  const entry = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    time: new Date().toLocaleString('sv-SE').slice(0, 19), // 'YYYY-MM-DD HH:MM:SS'
    raw: r.raw,
    kind: r.kind,
    gtin: r.gtin,
    code13: r.code13,
    name: product?.name || '',
    company: product?.company || '',
    category: product?.category || '',
    ingredient: product?.ingredient || '',
    spec: product?.spec || '',
    pack: product?.pack || '',
    itemSeq: product?.itemSeq || '',
    cancel: product?.cancel || '',
    expiry: r.expiry,
    expiryManual: false,
    lot: r.lot,
    serial: r.serial,
    prodDate: r.prodDate,
    warnings: r.warnings,
  };
  if (r.gtin) {
    history.unshift(entry);
    store.saveHistory(history);
    if (settings.cmpAuto !== false) addCompare(entry);
    updateCounts();
  }
  renderResult(entry, performance.now() - t0);
}

function statusOf(e) {
  return expiryStatus(e.expiry, settings.soonDays);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function categoryTag(cat) {
  if (!cat) return '';
  const cls = cat.includes('전문') ? 'rx' : cat.includes('일반') ? 'otc' : '';
  return `<span class="tag ${cls}">${esc(cat)}</span>`;
}

function expiryText(e) {
  if (!e.expiry) return '';
  const d = daysLeft(e.expiry);
  const st = statusOf(e);
  const label = st === 'expired' ? `경과 ${-d}일` : st === 'soon' ? `임박 D-${d}` : `D-${d}`;
  return `<span class="exp ${st}">${e.expiry} (${label})</span>${e.expiryManual ? ` <span class="muted">${e.expirySource === 'ocr' ? 'OCR' : '직접입력'}</span>` : ''}`;
}

function renderResult(e, ms) {
  const box = $('result');
  if (!e.gtin) {
    box.innerHTML = `<div class="card"><div class="name">읽을 수 없는 코드</div>
      <div class="sub">${esc(e.raw.replace(/\u001d/g, '<GS>'))}</div>
      ${e.warnings.map((w) => `<div class="warn">${esc(w)}</div>`).join('')}</div>`;
    return;
  }
  const st = statusOf(e);
  const known = !!e.name;
  box.innerHTML = `
  <div class="card ${st === 'expired' || st === 'soon' ? st : ''}">
    <div>${categoryTag(e.category)}<span class="tag">${e.kind === '2d' ? '2D' : '1D'}</span></div>
    <div class="name">${known ? esc(e.name) : '미등록 코드'}</div>
    <div class="sub">${esc([e.company, e.spec].filter(Boolean).join(' · '))}</div>
    ${e.ingredient ? `<div class="sub">성분: ${esc(e.ingredient)}</div>` : ''}
    ${e.cancel ? `<div class="warn">표준코드 취소일자: ${esc(e.cancel)} (현재 유통 코드인지 확인 필요)</div>` : ''}
    <dl class="kv">
      <dt>표준코드</dt><dd>${esc(e.code13 || '-')}</dd>
      ${e.pack ? `<dt>포장단위</dt><dd>${esc(e.pack)}</dd>` : ''}
      ${e.kind === '2d' ? `<dt>GTIN</dt><dd>${esc(e.gtin)}</dd>` : ''}
      <dt>유효기한</dt><dd>${e.expiry ? expiryText(e) : '<span class="muted">바코드에 없음</span>'}</dd>
      ${e.lot ? `<dt>제조번호</dt><dd>${esc(e.lot)}</dd>` : ''}
      ${e.serial ? `<dt>일련번호</dt><dd>${esc(e.serial)}</dd>` : ''}
      ${e.prodDate ? `<dt>제조일자</dt><dd>${esc(e.prodDate)}</dd>` : ''}
    </dl>
    ${e.warnings.map((w) => `<div class="warn">⚠ ${esc(w)}</div>`).join('')}
    ${!e.expiry || e.expiryManual ? `
      <form class="inline-form" data-act="expiry">
        <span class="muted">유효기한 입력</span>
        <input type="date" name="exp" value="${e.expiry || ''}" required>
        <button>저장</button>
        <label class="ocr-btn">📷 사진으로 읽기
          <input type="file" accept="image/*" capture="environment" hidden>
        </label>
        <div class="ocr-out"></div>
      </form>` : ''}
    ${!known ? `
      <form class="inline-form" data-act="name">
        <input type="text" name="pname" placeholder="제품명을 입력하면 이 기기에 등록됩니다" required>
        <button>등록</button>
      </form>` : ''}
    ${known || e.code13 ? `<div class="drug-info"><div class="muted">💊 성분·함량 / 용법용량 불러오는 중…</div></div>` : ''}
    <div class="cmp-note">${inCompare(e)
      ? `⚖ 비교 목록 ${compareList.length}개 <button type="button" data-act="goCompare">비교 보기</button>`
      : `<button type="button" data-act="addCompare">⚖ 비교에 담기</button>`}</div>
    <div class="muted" style="margin-top:8px;font-size:12px">${new Date().toLocaleTimeString('ko-KR')} · 조회 ${ms.toFixed(0)}ms</div>
  </div>`;

  loadDrugInfo(e, box.querySelector('.drug-info'), known);
  box.querySelector('.cmp-note')?.addEventListener('click', (ev) => {
    const act = ev.target.dataset?.act;
    if (act === 'addCompare') { addCompare(e); renderResult(e, ms); }
    if (act === 'goCompare') document.querySelector('.tabs button[data-tab="compare"]').click();
  });

  box.querySelectorAll('form').forEach((f) =>
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (f.dataset.act === 'expiry') {
        e.expiry = f.exp.value;
        e.expiryManual = true;
        // OCR 후보를 고른 뒤 고치지 않고 저장했으면 'OCR', 아니면 '직접입력'
        e.expirySource = f.dataset.ocrDate === e.expiry ? 'ocr' : 'manual';
      } else {
        e.name = f.pname.value.trim();
        await store.putProduct({ code: e.code13 || e.gtin, name: e.name, company: '', category: '', ingredient: '', spec: '', source: 'user' });
        updateDbCount();
      }
      const h = history.find((x) => x.id === e.id);
      if (h) Object.assign(h, e);
      store.saveHistory(history);
      renderResult(e, ms);
    })
  );

  const fileInput = box.querySelector('.ocr-btn input');
  if (fileInput) fileInput.addEventListener('change', () => runOcr(fileInput, e));
}

// ---------------- OCR (사진으로 유효기한 읽기) ----------------
async function runOcr(fileInput, e) {
  const file = fileInput.files[0];
  fileInput.value = '';
  if (!file) return;
  const form = fileInput.closest('form');
  const out = form.querySelector('.ocr-out');
  const show = (html) => (out.innerHTML = html);
  try {
    const { recognize } = await import('./ocr.js'); // OCR을 쓸 때만 불러옴
    const t0 = performance.now();
    const text = await recognize(file, (msg) => show(`<span class="muted">${esc(msg)}</span>`), (t) => {
      // 날짜가 하나뿐이거나, 1순위에 '기한' 표시가 붙어 있으면 충분. 아니면 다른 방식으로 더 읽어 합침
      const c = extractExpiryCandidates(t);
      return c.length === 1 || (c.length > 1 && c[0].hint === 'exp');
    });
    const cands = extractExpiryCandidates(text);
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    const textBox = `<details><summary class="muted">읽은 글자 보기 (${sec}초)</summary><pre>${esc(text.trim() || '(없음)')}</pre></details>`;
    if (!cands.length) {
      show(`<div class="warn">날짜를 찾지 못했습니다. 날짜 부분을 화면 가득 가까이, 흔들림 없이 다시 찍거나 직접 입력하세요.</div>${textBox}`);
      return;
    }
    const hintText = (c) => [c.hint === 'exp' ? '기한 표시 옆' : c.hint === 'mfg' ? '제조일자일 수 있음' : '', c.monthOnly ? '월까지만 표시→말일' : ''].filter(Boolean).join(', ');
    show(`<div class="muted">찾은 날짜 — 상자 인쇄와 같은지 확인 후 누르세요</div>
      <div class="ocr-cands">${cands
        .slice(0, 4)
        .map((c, i) => `<button type="button" data-date="${c.date}" class="${i === 0 ? 'best' : ''}">${c.date}${hintText(c) ? `<small>${esc(hintText(c))}</small>` : ''}</button>`)
        .join('')}</div>${textBox}`);
    out.querySelectorAll('.ocr-cands button').forEach((b) =>
      b.addEventListener('click', () => {
        form.exp.value = b.dataset.date;
        form.dataset.ocrDate = b.dataset.date;
        out.querySelectorAll('.ocr-cands button').forEach((x) => x.classList.toggle('picked', x === b));
      })
    );
  } catch (err) {
    console.error(err);
    show(`<div class="warn">OCR 실패: ${esc(err.message || err)}</div>`);
  }
}

// ---------------- 기록 ----------------
function updateCounts() {
  $('histCount').textContent = history.length ? `(${history.length})` : '';
}

function renderHistory() {
  const q = $('histSearch').value.trim().toLowerCase();
  const list = q
    ? history.filter((h) => [h.name, h.code13, h.gtin, h.lot, h.serial, h.company].some((v) => (v || '').toLowerCase().includes(q)))
    : history;
  const counts = { expired: 0, soon: 0 };
  list.forEach((h) => { const s = statusOf(h); if (s in counts) counts[s]++; });
  $('histSummary').innerHTML = `${list.length}건${q ? ' 검색됨' : ''} · <span class="expired-text">경과 ${counts.expired}</span> · <span class="soon-text">임박 ${counts.soon}</span>`;
  $('histList').innerHTML = list
    .slice(0, 500)
    .map(
      (h) => `<li class="${statusOf(h)}" data-id="${h.id}">
      <button class="h-del" title="삭제">✕</button>
      <div class="h-name">${esc(h.name || '미등록 코드')} ${categoryTag(h.category)}</div>
      <div class="h-meta">${esc(h.time)} · ${esc(h.code13 || h.gtin)}</div>
      ${h.pack ? `<div class="h-meta">포장단위 ${esc(h.pack.length > 60 ? h.pack.slice(0, 60) + '…' : h.pack)}${h.packSource === '허가' ? ' <span class="muted">(허가정보)</span>' : ''}</div>` : ''}
      <div class="h-meta">${h.expiry ? '유효기한 ' + expiryText(h) : '유효기한 없음'}
        ${h.lot ? ' · 제조번호 ' + esc(h.lot) : ''}${h.serial ? ' · 일련번호 ' + esc(h.serial) : ''}</div>
    </li>`
    )
    .join('');
}

$('histSearch').addEventListener('input', renderHistory);
$('histList').addEventListener('click', (e) => {
  if (!e.target.classList.contains('h-del')) return;
  const id = e.target.closest('li').dataset.id;
  history = history.filter((h) => h.id !== id);
  store.saveHistory(history);
  updateCounts();
  renderHistory();
});
$('exportBtn').addEventListener('click', () => {
  if (!history.length) return alert('내보낼 기록이 없습니다.');
  const blob = new Blob([store.historyToCsv(history)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `med-scan-${new Date().toLocaleDateString('sv-SE')}.csv`;
  document.body.appendChild(a); // 일부 브라우저는 화면에 붙어 있어야 파일 이름을 적용함
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('clearHistBtn').addEventListener('click', () => {
  if (!confirm('스캔 기록을 모두 지울까요? (먼저 CSV로 내보내기를 권장)')) return;
  history = [];
  store.saveHistory(history);
  updateCounts();
  renderHistory();
});

// ---------------- 설정 ----------------
$('soonDays').value = settings.soonDays;
$('soonDays').addEventListener('change', (e) => {
  settings.soonDays = Math.max(1, Number(e.target.value) || 90);
  store.saveSettings(settings);
});
$('beep').checked = settings.beep;
$('beep').addEventListener('change', (e) => {
  settings.beep = e.target.checked;
  store.saveSettings(settings);
});

async function updateDbCount() {
  const n = await store.countProducts();
  $('dbBadge').textContent = `제품 DB ${n.toLocaleString()}건`;
}

$('csvFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const msg = $('importMsg');
  msg.textContent = '읽는 중…';
  try {
    const buf = await file.arrayBuffer();
    const isZip = new Uint8Array(buf.slice(0, 2)).join() === '80,75'; // 'PK' = .xlsx(ZIP)
    if (!isZip && /\.xls$/i.test(file.name)) throw new Error('오래된 .xls 형식입니다. 엑셀에서 .xlsx 또는 CSV로 저장해 주세요.');
    const { products, columns } = isZip ? await store.xlsxToProducts(buf) : store.csvToProducts(store.decodeBytes(buf));
    if (!products.length) throw new Error('13자리 표준코드가 있는 행이 없습니다.');
    msg.textContent = `${products.length.toLocaleString()}건 저장 중…`;
    for (let i = 0; i < products.length; i += 5000) await store.putProducts(products.slice(i, i + 5000));
    msg.innerHTML = `✅ ${products.length.toLocaleString()}건 가져옴<br>인식한 열: ${Object.entries(columns).map(([k, v]) => `${k}=${esc(v)}`).join(', ')}`;
    updateDbCount();
  } catch (err) {
    msg.textContent = '❌ ' + err.message;
  }
  e.target.value = '';
});
$('clearDbBtn').addEventListener('click', async () => {
  if (!confirm('제품 DB를 비울까요? (스캔 기록은 남습니다)')) return;
  await store.clearProducts();
  settings.bundleVersion = ''; // 다음에 '내장 표준코드 다시 받기'로 다시 채울 수 있게
  store.saveSettings(settings);
  updateDbCount();
});

// ---------------- 성분·함량 / 용법용량 (식약처 허가정보, 서버 함수 /api/drug 경유) ----------------
const INFO_KEY = 'med-barcode-druginfo';
const INFO_TTL = 30 * 24 * 3600 * 1000; // 30일
const INFO_VER = 2; // 저장 형식이 바뀌면 올려서 예전 저장분을 다시 받게 함
function infoCache() {
  try { return JSON.parse(localStorage.getItem(INFO_KEY)) || {}; } catch { return {}; }
}
function saveInfo(k, data) {
  const c = infoCache();
  c[k] = { t: Date.now(), data };
  const keys = Object.keys(c).sort((a, b) => c[b].t - c[a].t);
  for (const old of keys.slice(300)) delete c[old]; // 최근 300개만 보관
  try { localStorage.setItem(INFO_KEY, JSON.stringify(c)); } catch {}
}

function drugLinks(e, seq) {
  const name = (e.name || '').replace(/\(.*$/, '');
  const links = [];
  if (seq) links.push(`<a href="https://nedrug.mfds.go.kr/pbp/CCBBB01/getItemDetail?itemSeq=${encodeURIComponent(seq)}" target="_blank" rel="noopener">의약품안전나라 허가정보</a>`);
  if (name) links.push(`<a href="https://www.health.kr/searchDrug?drugName=${encodeURIComponent(name)}" target="_blank" rel="noopener">약학정보원에서 검색</a>`);
  return links.length ? `<div class="drug-links">${links.join(' · ')}</div>` : '';
}

// 배포 때 미리 수집해 둔 자료(data/druginfo/)에서 찾기 — 바코드 끝 두 자리로 나눈 조각 파일만 받는다
const shardMemo = {};
async function getShard(path) {
  if (!(path in shardMemo)) {
    shardMemo[path] = fetch(path).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  }
  return shardMemo[path];
}
let bundleMetaP;
async function bundledDrugInfo(e) {
  bundleMetaP ??= getShard('data/druginfo/meta.json');
  const meta = await bundleMetaP;
  if (!meta) return null;
  let seq = '';
  let matchedBy = 'item_seq';
  if (e.code13) {
    seq = (await getShard(`data/druginfo/b/${e.code13.slice(-2)}.json`))?.[e.code13] || '';
    matchedBy = 'bar_code';
  }
  if (!seq && e.itemSeq) { seq = e.itemSeq; matchedBy = 'item_seq'; }
  if (!seq) return null;
  const r = (await getShard(`data/druginfo/i/${seq.slice(-2).padStart(2, '0')}.json`))?.[seq];
  if (!r) return null;
  const [itemName, entp, ingr, total, dosage, cancel, pack = '', etcOtc = '', eng = ''] = r;
  return {
    v: INFO_VER, itemSeq: seq, itemName, entp, cancel, dosage, matchedBy, pack, etcOtc, eng,
    ingredients: ingr.map(([name, amount, unit, eng], i) => ({ name, amount, unit, eng: eng || undefined, total: i === 0 ? total : '' })),
    ingredientsText: '',
    source: `${meta.source} · 수집일 ${meta.version}`,
  };
}

/** 성분·용법 자료 찾기: 기기 저장분 → 수집 자료 → 실시간 조회. 실패하면 {error, message} */
async function fetchDrugInfo(e, known = true) {
  const k = e.itemSeq || e.code13 || e.gtin;
  const cached = infoCache()[k];
  if (cached && Date.now() - cached.t < INFO_TTL && cached.data.v === INFO_VER) return cached.data;
  const local = await bundledDrugInfo(e);
  if (local) {
    saveInfo(k, local);
    return local;
  }
  if (!known) return { error: 'not_found' };
  if (!navigator.onLine) return { error: 'offline', message: '오프라인 — 성분·용법용량은 인터넷 연결 시 불러옵니다.' };
  const q = new URLSearchParams();
  if (e.itemSeq) q.set('seq', e.itemSeq);
  else q.set('name', e.name);
  if (e.code13) q.set('code', e.code13);
  try {
    const res = await fetch('api/drug?' + q);
    const data = await res.json().catch(() => ({ error: 'bad', message: '서버 응답 오류' }));
    if (!res.ok || data.error) {
      return { error: data.error || 'bad', message: data.error === 'no_key' ? '허가정보 연결 준비 중(서버 인증키 미설정)' : data.message || '불러오지 못함' };
    }
    data.v = INFO_VER;
    saveInfo(k, data);
    return data;
  } catch {
    return { error: 'network', message: '허가정보를 불러오지 못했습니다.' };
  }
}

/** 제품 DB에 없던 정보(제품명·포장단위 등)를 허가정보로 채워 기록에 저장 */
function enrichEntry(e, d) {
  let changed = false;
  if (!e.name && d.itemName) { e.name = d.itemName; e.company ||= d.entp || ''; e.nameSource = '허가'; changed = true; }
  if (!e.pack && d.pack) { e.pack = d.pack; e.packSource = '허가'; changed = true; }
  if (!e.itemSeq && d.itemSeq) { e.itemSeq = d.itemSeq; changed = true; }
  if (!e.category && d.etcOtc) { e.category = d.etcOtc; changed = true; }
  if (changed && history.includes(e)) store.saveHistory(history);
  return changed;
}

async function loadDrugInfo(e, el, known = true) {
  if (!el) return;
  const hadName = !!e.name;
  const d = await fetchDrugInfo(e, known);
  if (d.error === 'not_found' && !known) { el.remove(); return; } // 제품 DB에도, 수집 자료에도 없는 코드
  if (d.error) {
    el.innerHTML = `<div class="muted">💊 ${esc(d.message || '허가정보에서 찾지 못했습니다.')}</div>${drugLinks(e, e.itemSeq)}`;
    return;
  }
  enrichEntry(e, d);
  if (!hadName && e.name) {
    const card = el.closest('.card');
    const nameEl = card?.querySelector('.name');
    if (nameEl) nameEl.textContent = e.name;
    const sub = card?.querySelector('.sub');
    if (sub && !sub.textContent) sub.textContent = [e.company, '허가정보에서 바코드로 찾음'].filter(Boolean).join(' · ');
  }
  renderDrugInfo(e, el, d);
}

function ingrHtml(d) {
  const { list, extra } = withEnglish(d.ingredients, d.eng);
  if (!list.length) return d.ingredientsText ? `<div>${esc(d.ingredientsText)}</div>` : '<div class="muted">정보 없음</div>';
  const total = list[0].total ? shortUnit(list[0].total).replace(/(정|캡슐|포|병|g|mL)(\d)/, '$1 $2') : '';
  return `<ul class="ingr">${list.map((x) => `<li><b>${esc(x.eng || x.name)}</b>${x.eng ? ` <span class="muted">${esc(x.name)}</span>` : ''} <span class="amt">${esc(shortUnit(`${x.amount} ${x.unit}`).trim())}</span></li>`).join('')}</ul>
    ${extra ? `<div class="muted">영문 주성분: ${esc(extra)}</div>` : ''}
    ${total ? `<div class="muted">기준: ${esc(total)}</div>` : ''}`;
}

function doseHtml(d) {
  if (!d.dosage) return '<div class="muted">정보 없음</div>';
  const rows = summarizeDosage(d.dosage);
  const table = rows.length
    ? `<table class="dose-tbl"><thead><tr><th>연령</th><th>1회 용량</th><th>용법</th></tr></thead><tbody>${rows
        .map((r) => `<tr><td>${esc(r.age)}</td><td>${esc(r.dose)}</td><td>${esc(r.freq)}${r.note ? `<div class="muted">${esc(r.note)}</div>` : ''}</td></tr>`)
        .join('')}</tbody></table><div class="muted small">자동 요약입니다. 원문과 처방을 확인하세요.</div>`
    : `<div>${esc(shortUnit(d.dosage).slice(0, 160))}${d.dosage.length > 160 ? '…' : ''}</div>`;
  return `${table}<details class="orig"><summary>원문 보기</summary><div class="dose">${esc(d.dosage).replace(/\n/g, '<br>')}</div></details>`;
}

function renderDrugInfo(e, el, d) {
  const nameNote = d.matchedBy === 'item_name' && d.itemName && d.itemName !== e.name ? `<div class="warn">제품명으로 찾은 결과입니다: ${esc(d.itemName)} — 제품이 맞는지 확인하세요.</div>` : '';
  const cancel = d.cancel ? `<div class="warn">허가 상태: ${esc(d.cancel)}</div>` : '';
  el.innerHTML = `
    ${cancel}
    <details open><summary>💊 성분·함량</summary>${ingrHtml(d)}</details>
    <details open><summary>📋 용법·용량 요약</summary>${doseHtml(d)}</details>
    ${d.pack && e.packSource === '허가' ? '' : d.pack ? `<div class="muted">허가 포장단위: ${esc(d.pack)}</div>` : ''}
    ${nameNote}
    <div class="muted src">출처: ${esc(d.source)} · 품목기준코드 ${esc(d.itemSeq)}. 최신 허가사항과 처방을 우선하세요.</div>
    ${drugLinks(e, d.itemSeq || e.itemSeq)}`;
}

// ---------------- 비교 ----------------
const CMP_KEY = 'med-barcode-compare';
let compareList = (() => { try { return JSON.parse(localStorage.getItem(CMP_KEY)) || []; } catch { return []; } })();
const cmpKey = (x) => x.code13 || x.gtin;
function saveCompare() {
  try { localStorage.setItem(CMP_KEY, JSON.stringify(compareList)); } catch {}
  $('cmpCount').textContent = compareList.length ? `(${compareList.length})` : '';
}
function inCompare(e) { return compareList.some((x) => cmpKey(x) === cmpKey(e)); }
function addCompare(e) {
  if (!cmpKey(e)) return;
  compareList = compareList.filter((x) => cmpKey(x) !== cmpKey(e));
  compareList.push({ code13: e.code13, gtin: e.gtin, itemSeq: e.itemSeq, name: e.name, pack: e.pack, packSource: e.packSource || '' });
  if (compareList.length > 6) compareList.shift();
  saveCompare();
}

$('cmpAuto').checked = settings.cmpAuto !== false;
$('cmpAuto').addEventListener('change', (ev) => { settings.cmpAuto = ev.target.checked; store.saveSettings(settings); });
$('cmpScanBtn').addEventListener('click', () => document.querySelector('.tabs button[data-tab="scan"]').click());
$('cmpClearBtn').addEventListener('click', () => { compareList = []; saveCompare(); renderCompare(); });
$('cmpOut').addEventListener('click', (ev) => {
  const k = ev.target.dataset?.del;
  if (!k) return;
  compareList = compareList.filter((x) => cmpKey(x) !== k);
  saveCompare();
  renderCompare();
});

const amtText = (x) => shortUnit(`${x.amount}${x.unit}`).replace(/\s+/g, '');
async function renderCompare() {
  const out = $('cmpOut');
  if (!compareList.length) { out.innerHTML = '<p class="muted">아직 담긴 제품이 없습니다. 스캔 탭에서 바코드를 찍어 주세요.</p>'; return; }
  out.innerHTML = '<p class="muted">불러오는 중…</p>';
  const items = await Promise.all(compareList.map(async (x) => {
    const d = await fetchDrugInfo(x, !!x.name);
    return { x, d: d.error ? null : d };
  }));
  for (const it of items) if (it.d && !it.x.name) { it.x.name = it.d.itemName; saveCompare(); }

  // 성분별로 묶기 (영문명 기준, 없으면 한글명)
  const ingrMap = new Map();
  items.forEach((it, col) => {
    if (!it.d) return;
    const { list } = withEnglish(it.d.ingredients, it.d.eng);
    for (const g of list) {
      const key = (g.eng || g.name).toLowerCase().replace(/\s+/g, ' ').trim();
      if (!ingrMap.has(key)) ingrMap.set(key, { label: g.eng || g.name, ko: g.eng ? g.name : '', cells: [] });
      ingrMap.get(key).cells[col] = amtText(g);
    }
  });
  const n = items.length;
  const valid = items.filter((it) => it.d).length;
  const rows = [...ingrMap.values()].map((r) => {
    const vals = r.cells.filter(Boolean);
    const all = vals.length === valid && valid > 1;
    const same = all && new Set(vals).size === 1;
    return { ...r, cls: same ? 'same' : all ? 'diff' : 'partial' };
  });
  rows.sort((a, b) => ['same', 'diff', 'partial'].indexOf(a.cls) - ['same', 'diff', 'partial'].indexOf(b.cls));
  const pick = (c) => rows.filter((r) => r.cls === c).map((r) => esc(r.label));
  const summary = valid >= 2 ? `<div class="cmp-sum">
      ${pick('same').length ? `<div>✅ 같은 성분·같은 함량: ${pick('same').join(', ')}</div>` : ''}
      ${pick('diff').length ? `<div>⚠️ 같은 성분·다른 함량: ${pick('diff').join(', ')}</div>` : ''}
      ${pick('partial').length ? `<div>➖ 일부 제품에만 있는 성분: ${pick('partial').join(', ')}</div>` : ''}
      ${!rows.length ? '<div class="muted">성분 정보가 없습니다.</div>' : ''}
    </div>` : `<p class="muted">${n < 2 ? '바코드를 하나 더 찍으면 비교합니다.' : '허가정보를 찾은 제품이 2개 이상이어야 비교할 수 있습니다.'}</p>`;

  const doseCell = (d) => {
    if (!d?.dosage) return '<span class="muted">-</span>';
    const r = summarizeDosage(d.dosage);
    return r.length ? r.map((x) => `<div><b>${esc(x.age)}</b> ${esc(x.dose)}, ${esc(x.freq)}${x.note ? ` <span class="muted">(${esc(x.note)})</span>` : ''}</div>`).join('')
      : esc(shortUnit(d.dosage).slice(0, 80)) + '…';
  };
  const head = items.map((it) => `<th><div>${esc(it.d?.itemName || it.x.name || it.x.code13)}</div>
      <div class="muted small">${esc(it.d?.entp || '')}${it.d?.etcOtc ? ' · ' + esc(it.d.etcOtc) : ''}</div>
      <button type="button" class="cmp-del" data-del="${esc(cmpKey(it.x))}" title="빼기">✕</button></th>`).join('');
  const body = rows.map((r) => `<tr class="${r.cls}"><th>${esc(r.label)}${r.ko ? `<div class="muted small">${esc(r.ko)}</div>` : ''}</th>${
    items.map((_, i) => `<td>${r.cells[i] ? esc(r.cells[i]) : '<span class="muted">—</span>'}</td>`).join('')}</tr>`).join('');
  const basis = items.map((it) => `<td>${esc(it.d?.ingredients?.[0]?.total ? shortUnit(it.d.ingredients[0].total) : '-')}</td>`).join('');
  const dose = items.map((it) => `<td class="small">${doseCell(it.d)}</td>`).join('');
  const pack = items.map((it) => `<td class="small">${esc(it.x.pack || it.d?.pack || '-')}</td>`).join('');
  out.innerHTML = `${summary}
    <div class="cmp-wrap"><table class="cmp">
      <thead><tr><th>제품</th>${head}</tr></thead>
      <tbody>${body}
        <tr class="sec"><th>기준(총량)</th>${basis}</tr>
        <tr class="sec"><th>용법·용량</th>${dose}</tr>
        <tr class="sec"><th>포장단위</th>${pack}</tr>
        ${items.some((it) => !it.d) ? `<tr><th>비고</th>${items.map((it) => `<td class="small">${it.d ? '' : '허가정보 없음'}</td>`).join('')}</tr>` : ''}
      </tbody></table></div>
    <p class="muted small">함량은 각 제품의 기준(1정, 1캡슐, 1mL 등)당 양입니다. 기준이 다르면 직접 비교할 수 없습니다. 용법은 자동 요약입니다.</p>`;
}

// ---------------- 내장 표준코드 (data/products.json) ----------------
// 앱과 함께 배포된 표준코드 목록을 처음 한 번(또는 버전이 바뀌었을 때만) 받아 기기에 저장합니다.
async function syncBundledProducts(force = false) {
  const msg = $('bundleMsg');
  let meta;
  try {
    const res = await fetch('data/meta.json', { cache: 'no-store' });
    if (!res.ok) throw new Error();
    meta = await res.json();
  } catch {
    msg.textContent = navigator.onLine ? '내장 표준코드 데이터가 아직 없습니다.' : '오프라인 — 내장 데이터 확인을 건너뜀';
    return;
  }
  const info = `내장 데이터: ${meta.source} · 기준일 ${meta.version} · ${Number(meta.count).toLocaleString()}건`;
  if (!force && settings.bundleVersion === meta.version) {
    msg.textContent = info + ' (저장됨)';
    return;
  }
  try {
    msg.textContent = `${info} — 받는 중… (약 ${(meta.bytes / 1e6).toFixed(1)}MB, 처음 한 번만)`;
    const data = await (await fetch('data/products.json', { cache: 'no-store' })).json();
    const f = data.fields;
    const list = data.rows.map((r) => {
      const p = { source: 'bundle' };
      f.forEach((k, i) => (p[k] = r[i] || ''));
      return p;
    });
    for (let i = 0; i < list.length; i += 5000) {
      await store.putProducts(list.slice(i, i + 5000));
      msg.textContent = `${info} — 저장 중 ${Math.min(i + 5000, list.length).toLocaleString()}/${list.length.toLocaleString()}`;
    }
    settings.bundleVersion = meta.version;
    store.saveSettings(settings);
    msg.textContent = info + ' (저장됨)';
    updateDbCount();
  } catch (err) {
    msg.textContent = '❌ 내장 데이터 저장 실패: ' + err.message;
  }
}
$('reloadBundleBtn').addEventListener('click', () => syncBundledProducts(true));

// 네이버·카카오톡 등 앱 안 브라우저는 파일 선택이 막히는 경우가 있어 안내
if (/NAVER\(inapp|KAKAOTALK|Instagram|FBAN|FBAV|Line\/|DaumApps|; wv\)/i.test(navigator.userAgent)) {
  $('inappWarn').hidden = false;
}

// ---------------- 시작 ----------------
updateCounts();
updateDbCount();
saveCompare();
syncBundledProducts();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
