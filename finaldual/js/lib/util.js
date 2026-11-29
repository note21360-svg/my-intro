// 여러 곳에서 쓰는 작은 도구들

// 상대 역할
export function other(role) {
  return role === "host" ? "guest" : "host";
}

// 글자를 32비트 숫자로 바꾸는 간단한 해시 (FNV-1a)
export function hashStr(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// 공유 시드로 만드는 무작위 수 생성기 (mulberry32).
// 같은 seed와 label이면 두 기기에서 항상 같은 수열이 나온다.
export function seededRandom(seed, label) {
  let a = hashStr(seed + "|" + label);
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 기기에서만 쓰는 진짜 무작위 (시간 초과 때 내 수를 대신 고를 때 등)
export function randomInt(n) {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] % n;
}

export function shuffled(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function randomHex(bytes) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

// 규칙에 어긋난 기록을 만나면 던지는 오류
export class SyncError extends Error {}

export function bad(message) {
  throw new SyncError(message);
}
