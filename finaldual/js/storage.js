// 이 기기(브라우저)에만 저장하는 이어하기 정보.
// 내 기록과 비밀 정보는 여기에만 두고, 서버에는 '올려도 되는 기록'만 보낸다.
// 사생활 보호 창 등에서는 저장이 안 될 수 있어서 모두 try로 감쌌다.

const KEY = "finaldual.session";

export function loadSession() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  try {
    localStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // 저장이 안 돼도 게임은 계속할 수 있다 (이어하기만 안 됨)
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 무시
  }
}
