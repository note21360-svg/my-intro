// 서버(/api/room)와 주고받는 코드.
// 방식: 내 기록 전체를 올리고, 약 1초마다 방을 읽어 상대 기록 전체를 받는다 (PRD 6.1).

import { saveSession } from "./storage.js";

const POLL_MS = 1000;          // 화면을 보고 있을 때 읽기 간격
const POLL_HIDDEN_MS = 4000;   // 다른 탭에 있을 때는 천천히 (저장소 사용량 절약)
const ONLINE_MS = 5000;        // 이 시간 안에 요청이 있었으면 '접속 중'
const ACTION_PATTERN = /^[A-Za-z0-9.:;|_\-+*/^=!?#~]+$/; // 행동 하나 (쉼표는 구분자라 제외)

async function request(method, params) {
  let url = "/api/room";
  const options = { method, headers: {} };
  if (method === "GET") {
    url += "?" + new URLSearchParams(params).toString();
  } else {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(params);
  }
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error("서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.");
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    // 응답이 JSON이 아님
  }
  if (!res.ok) {
    const err = new Error(data.error || "서버 오류가 났습니다 (" + res.status + ").");
    err.status = res.status;
    throw err;
  }
  return data;
}

// 공유 시드: 방장이 만든다. 코인과 시작 배치 같은 무작위 요소에 쓴다.
export function makeSeed() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const api = {
  status: () => request("GET", {}),
  create: (timer, seed) => request("POST", { action: "create", timer, seed }),
  join: (code) => request("POST", { action: "join", code }),
};

// 기록을 행동 목록으로 / 행동 목록을 기록으로
export function splitLog(log) {
  return log ? log.split(",") : [];
}

// 방 하나와의 연결을 맡는 객체
export class RoomLink {
  constructor(session, onUpdate, onError) {
    this.session = session;      // { code, role, token, seed, settings, log }
    this.onUpdate = onUpdate;    // 방을 읽을 때마다 부른다
    this.onError = onError;      // 오류가 나면 부른다
    this.pushed = null;          // 서버에 올라간 것으로 확인된 내 기록
    this.oppLog = "";            // 지금까지 받은 상대 기록
    this.timer = null;
    this.running = false;
    this.busy = false;
  }

  get oppRole() {
    return this.session.role === "host" ? "guest" : "host";
  }

  start() {
    this.running = true;
    this.tick();
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
  }

  // 내 행동을 기록 끝에 덧붙이고 바로 올린다.
  append(action) {
    if (!ACTION_PATTERN.test(action)) throw new Error("기록에 쓸 수 없는 글자입니다: " + action);
    const s = this.session;
    s.log = s.log ? s.log + "," + action : action;
    saveSession(s);
    this.tick();
  }

  isPending() {
    return this.pushed !== this.session.log;
  }

  async tick() {
    clearTimeout(this.timer);
    if (!this.running) return;
    if (this.busy) {
      this.again = true; // 지금 요청이 끝나면 한 번 더
      return;
    }
    this.busy = true;
    try {
      const s = this.session;
      // 1) 아직 안 올라간 내 기록이 있으면 올린다
      if (this.isPending()) {
        const sending = s.log;
        await request("POST", { action: "push", code: s.code, role: s.role, token: s.token, log: sending });
        this.pushed = sending;
      }
      // 2) 방을 읽는다
      const room = await request("GET", { code: s.code, role: s.role, token: s.token });
      this.pushed = room.logs[s.role] === s.log ? s.log : this.pushed;

      // 3) 상대 기록은 뒤에 덧붙기만 해야 한다. 앞부분이 바뀌면 동기화 오류.
      const opp = room.logs[this.oppRole];
      let syncError = null;
      if (!opp.startsWith(this.oppLog)) {
        syncError = "동기화 오류: 상대 기록이 이전과 다릅니다.";
      } else {
        this.oppLog = opp;
      }
      const oppOnline = room.guestJoined || this.oppRole === "host"
        ? room.now - room.seen[this.oppRole] < ONLINE_MS
        : false;
      this.onUpdate({ room, oppLog: this.oppLog, oppOnline, syncError, pending: this.isPending() });
    } catch (err) {
      this.onError(err);
    } finally {
      this.busy = false;
    }
    if (!this.running) return;
    if (this.again) {
      this.again = false;
      this.tick();
      return;
    }
    this.timer = setTimeout(() => this.tick(), document.hidden ? POLL_HIDDEN_MS : POLL_MS);
  }
}
