// ocr.js — 사진에서 글자 읽기 (Tesseract.js, 기기 안에서만 실행: 사진이 서버로 가지 않음)
// 엔진·언어 파일(약 9MB)은 처음 OCR을 쓸 때 한 번만 내려받고, 이후에는 캐시에서 씁니다.

const BASE = new URL('vendor/tesseract/', location.href).href;
let workerPromise = null;
let progressCb = () => {};

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('OCR 엔진 파일을 불러오지 못했습니다. 인터넷 연결을 확인하세요.'));
    document.head.appendChild(s);
  });
}

// WebAssembly SIMD 지원 여부 (지원하면 더 빠른 엔진 파일 사용)
function hasSimd() {
  try {
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch {
    return false;
  }
}

function getWorker() {
  if (workerPromise) return workerPromise;
  workerPromise = (async () => {
    await loadScript(BASE + 'tesseract.min.js');
    const T = window.Tesseract;
    const worker = await T.createWorker(['kor', 'eng'], T.OEM.LSTM_ONLY, {
      workerPath: BASE + 'worker.min.js',
      corePath: BASE + 'core/' + (hasSimd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
      langPath: BASE + 'lang',
      gzip: true,
      logger: (m) => progressCb(m),
    });
    return worker;
  })();
  workerPromise.catch(() => (workerPromise = null)); // 실패하면 다음에 다시 시도
  return workerPromise;
}

/**
 * 사진 파일 → 가로세로 최대 maxSide 픽셀의 흑백 캔버스 (너무 큰 사진은 느리므로 줄임)
 * invert=true면 색을 뒤집음 (어두운 바탕에 흰 글씨 대응)
 */
async function prepareImage(file, invert = false, maxSide = 1800) {
  const bmp = await createImageBitmap(file); // 휴대폰 사진의 회전(EXIF) 정보는 브라우저가 반영
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.filter = `grayscale(1) contrast(1.3)${invert ? ' invert(1)' : ''}`;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return c;
}

/**
 * 사진에서 글자 읽기
 * @param {File|Blob} file
 * @param {(msg:string)=>void} onProgress 진행 상황 문구
 * @param {(text:string)=>Promise<boolean>|boolean} accept 첫 결과가 쓸 만한지 판단 (아니면 다른 방식으로 재시도)
 * @returns {Promise<string>} 읽은 글자
 */
export async function recognize(file, onProgress = () => {}, accept = async () => true) {
  progressCb = (m) => {
    if (m.status === 'recognizing text') onProgress(`글자 읽는 중… ${Math.round(m.progress * 100)}%`);
    else if (/load|initializ/.test(m.status)) onProgress('OCR 준비 중… (처음 한 번은 시간이 걸립니다)');
  };
  onProgress('OCR 준비 중…');
  const worker = await getWorker();
  // 순서대로 시도하다가 날짜를 찾으면 멈춤
  //  3 = 자동 배치 분석(기본), 11 = 흩어진 글자 찾기, 마지막은 색 반전(어두운 바탕 흰 글씨)
  const tries = [
    { psm: '3', invert: false },
    { psm: '11', invert: false },
    { psm: '3', invert: true },
  ];
  const texts = [];
  for (const [i, t] of tries.entries()) {
    if (i > 0) onProgress(`다른 방식으로 다시 읽는 중… (${i + 1}/${tries.length})`);
    await worker.setParameters({ tessedit_pageseg_mode: t.psm });
    const { data } = await worker.recognize(await prepareImage(file, t.invert));
    const text = data.text || '';
    texts.push(text);
    const all = texts.filter((x) => x.trim()).join('\n');
    if (await accept(all)) return all;
  }
  return texts.filter((x) => x.trim()).join('\n');
}

