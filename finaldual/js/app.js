// 트리플 듀얼 화면 흐름 (1단계: 로비, 방 연결, 점수 띠, 연결 테스트)

import { loadSession, saveSession, clearSession } from "./storage.js";
import { api, makeSeed, RoomLink, splitLog } from "./net.js";

const $ = (id) => document.getElementById(id);
const TEAM = { host: "파랑 팀", guest: "빨강 팀" };

let link = null; // 지금 연결된 방 (RoomLink)

// ---------- 화면 전환 ----------
function show(screen) {
  $("screen-home").hidden = screen !== "home";
  $("screen-room").hidden = screen !== "room";
  $("scorebar").hidden = screen !== "room";
  window.scrollTo(0, 0);
}

function showError(where, message) {
  const box = $(where + "-error");
  box.textContent = message || "";
  box.hidden = !message;
}

// 확인 버튼이 있는 알림 창 (PRD 5.1 결과 알림). 여러 개면 하나씩 차례로 보여 준다.
const noticeQueue = [];
export function notice(title, text) {
  noticeQueue.push({ title, text });
  if (!$("notice").open) nextNotice();
}
function nextNotice() {
  const item = noticeQueue.shift();
  if (!item) return;
  $("notice-title").textContent = item.title;
  $("notice-text").textContent = item.text;
  $("notice").showModal();
}
$("notice").addEventListener("close", nextNotice);

// ---------- 첫 화면 ----------
function renderHome() {
  const s = loadSession();
  $("resume-card").hidden = !s;
  if (s) {
    $("resume-text").textContent =
      "방 " + s.code + " · " + TEAM[s.role] + (s.role === "host" ? " (방장)" : " (참가자)");
  }
  showError("home", "");
  show("home");
}

$("opt-timer").addEventListener("change", (e) => {
  $("opt-timer-text").textContent = e.target.checked ? "켬" : "끔";
});

// 이미 하던 대국이 있으면 새로 시작하기 전에 묻는다
function okToReplace() {
  return !loadSession() || confirm("이 기기에서 하던 대국 기록이 지워집니다. 계속할까요?");
}

async function withBusy(button, job) {
  button.disabled = true;
  try {
    await job();
  } finally {
    button.disabled = false;
  }
}

$("btn-create").addEventListener("click", (e) =>
  withBusy(e.currentTarget, async () => {
    if (!okToReplace()) return;
    try {
      const res = await api.create($("opt-timer").checked, makeSeed());
      enterRoom({ ...res, log: "" });
    } catch (err) {
      showError("home", err.message);
    }
  })
);

$("join-code").addEventListener("input", (e) => {
  e.target.value = e.target.value.replace(/[^0-9]/g, "").slice(0, 4); // 숫자 4자리만
});

$("join-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const code = $("join-code").value;
  if (!/^[0-9]{4}$/.test(code)) {
    showError("home", "방 코드는 숫자 4자리입니다.");
    return;
  }
  withBusy(e.submitter || $("join-form").querySelector("button"), async () => {
    if (!okToReplace()) return;
    try {
      const res = await api.join(code);
      enterRoom({ ...res, log: "" });
    } catch (err) {
      showError("home", err.message);
    }
  });
});

$("btn-resume").addEventListener("click", () => {
  const s = loadSession();
  if (s) enterRoom(s);
});

$("btn-clear").addEventListener("click", () => {
  if (confirm("이 기기의 대국 기록을 지울까요? 지우면 그 방으로 돌아갈 수 없습니다.")) {
    clearSession();
    renderHome();
  }
});

// ---------- 방 화면 ----------
function enterRoom(session) {
  saveSession(session);
  document.body.classList.remove("team-host", "team-guest");
  document.body.classList.add("team-" + session.role);

  $("sb-code").textContent = session.code;
  $("sb-me-label").textContent = "나";
  $("sb-opp-label").textContent = "상대";
  $("sb-score").textContent = "0 : 0"; // 2단계부터 기록 재생 결과로 계산
  $("sb-stage").textContent = "1국 · 카드 진격";
  $("wait-code").textContent = session.code;
  $("wait-timer").textContent = "시간 제한: " + (session.settings.timer ? "켬" : "끔");
  $("wait-card").hidden = session.role !== "host";
  $("log-me-title").textContent = "내 기록 (" + TEAM[session.role] + ")";
  $("log-opp-title").textContent = "상대 기록 (" + TEAM[session.role === "host" ? "guest" : "host"] + ")";
  renderLogs(session.log, "", true);
  showError("room", "");
  setOnline(false);
  show("room");

  if (link) link.stop();
  link = new RoomLink(session, onRoomUpdate, onRoomError);
  link.start();
  api.status().then(
    (r) => ($("store-name").textContent = "저장소: " + (r.store === "upstash" ? "Upstash Redis" : "시험용 메모리")),
    () => {}
  );
}

let wasJoined = false;
function onRoomUpdate({ room, oppLog, oppOnline, syncError, pending }) {
  showError("room", syncError);
  setOnline(oppOnline);
  if (link.session.role === "host") {
    $("wait-card").hidden = room.guestJoined;
    if (room.guestJoined && !wasJoined) notice("상대가 들어왔습니다", "빨강 팀이 참가했습니다. 연결 테스트를 해 보세요.");
    wasJoined = room.guestJoined;
  }
  renderLogs(link.session.log, oppLog, pending);
  // 확인 코드는 '서버에 저장된' 두 기록으로 만든다. 두 화면에서 같아야 정상.
  $("check-code").textContent = checkCode(room.seed, room.logs.host, room.logs.guest);
}

function onRoomError(err) {
  if (err.status === 403 || err.status === 404) {
    link.stop();
    showError("room", err.message + " 방이 하루가 지나 지워졌을 수 있습니다. 로비로 나가 기록을 지워 주세요.");
  } else {
    showError("room", err.message);
  }
}

function setOnline(on) {
  $("sb-dot").classList.toggle("on", on);
  $("sb-online").textContent = on ? "상대 접속" : "상대 미접속";
}

function renderLogs(myLog, oppLog, pending) {
  const short = (log) => {
    const items = splitLog(log);
    if (!items.length) return "(비어 있음)";
    const tail = items.slice(-12).join(", ");
    return (items.length > 12 ? "… " : "") + tail + "  [" + items.length + "개]";
  };
  $("log-me").textContent = short(myLog);
  $("log-opp").textContent = short(oppLog);
  $("log-me-state").textContent = pending ? "전송 중…" : "서버에 저장됨";
}

// 두 기록이 같은지 눈으로 비교하기 쉽게 6자리 확인 코드로 줄인다 (FNV-1a 해시)
function checkCode(seed, hostLog, guestLog) {
  const text = seed + "|" + hostLog + "|" + guestLog;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0").slice(0, 6).toUpperCase();
}

$("btn-ping").addEventListener("click", () => {
  const n = splitLog(link.session.log).length + 1;
  link.append("p" + n);
  renderLogs(link.session.log, link.oppLog, true);
});

$("btn-copy").addEventListener("click", async () => {
  const code = link ? link.session.code : "";
  try {
    await navigator.clipboard.writeText(code);
    $("btn-copy").textContent = "복사했습니다";
  } catch {
    $("btn-copy").textContent = "코드: " + code;
  }
  setTimeout(() => ($("btn-copy").textContent = "코드 복사"), 1500);
});

$("btn-leave").addEventListener("click", () => {
  if (link) link.stop();
  link = null;
  wasJoined = false;
  renderHome(); // 기록은 남겨 두므로 '이어하기'로 돌아올 수 있다
});

// ---------- 시작 ----------
renderHome();
