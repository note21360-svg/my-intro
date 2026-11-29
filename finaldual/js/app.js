// 트리플 듀얼 화면 흐름: 로비 → 방 → (코인 · 1국 · 코인 · 2국 · 3국) → 우승
//
// 핵심 흐름 (PRD 6.1 행동 기록 재생):
//   1) 내가 무언가 하면 내 기록 끝에 행동 하나를 덧붙이고 서버에 올린다.
//   2) 1초마다 상대 기록을 받아 온다.
//   3) 바뀔 때마다 두 기록을 처음부터 재생해 지금 상태를 만들고 화면을 다시 그린다.

import { loadSession, saveSession, clearSession } from "./storage.js";
import { api, makeSeed, RoomLink } from "./net.js";
import { replay, GAME_NAMES, splitLog, other } from "./match.js";
import { TEAM, who } from "./ui/common.js";
import * as coinUI from "./ui/coin-ui.js";
import * as cardUI from "./ui/card-ui.js";
import * as linkUI from "./ui/link-ui.js";
import * as sigUI from "./ui/sig-ui.js";
import * as doneUI from "./ui/done-ui.js";

const $ = (id) => document.getElementById(id);
const VIEWS = { coin: coinUI, card: cardUI, link: linkUI, sig: sigUI, done: doneUI };

let link = null;     // 서버 연결 (RoomLink)
let room = null;     // 마지막으로 읽은 방 정보
let state = null;    // 마지막 재생 결과 { m, error }
let view = null;     // 지금 보이는 게임 화면 { phase, api }
let lastKey = null;  // 마지막으로 재생한 두 기록 (바뀌었을 때만 다시 그림)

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

// 확인 버튼이 있는 알림 창 (PRD 5.1). 여러 개면 하나씩 차례로 보여 준다.
const noticeQueue = [];
function notice(title, text) {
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

function newSession(res) {
  return { ...res, log: "", secret: {}, seen: 0, clock: null };
}

$("btn-create").addEventListener("click", (e) =>
  withBusy(e.currentTarget, async () => {
    if (!okToReplace()) return;
    try {
      enterRoom(newSession(await api.create($("opt-timer").checked, makeSeed())));
    } catch (err) {
      showError("home", err.message);
    }
  })
);

$("join-code").addEventListener("input", (e) => {
  e.target.value = e.target.value.replace(/[^0-9]/g, "").slice(0, 4);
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
      enterRoom(newSession(await api.join(code)));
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
  session.secret = session.secret || {};
  session.seen = session.seen || 0;
  saveSession(session);
  document.body.classList.remove("team-host", "team-guest");
  document.body.classList.add("team-" + session.role);

  $("sb-code").textContent = session.code;
  $("wait-code").textContent = session.code;
  $("wait-timer").textContent = "시간 제한: " + (session.settings.timer ? "켬" : "끔");
  $("wait-card").hidden = session.role !== "host";
  $("game").replaceChildren();
  view = null;
  lastKey = null;
  room = null;
  state = null;
  showError("room", "");
  setOnline(false);
  show("room");

  if (link) link.stop();
  link = new RoomLink(session, onRoomUpdate, onRoomError);
  link.start();
  refresh();
}

function onRoomUpdate(update) {
  room = update.room;
  setOnline(update.oppOnline);
  if (link.session.role === "host") $("wait-card").hidden = room.guestJoined;
  showError("room", update.syncError);
  refresh();
  if (state) renderFooter(state.m, { [link.session.role]: link.session.log, [other(link.session.role)]: link.oppLog });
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

// 화면이 쓰는 도구 묶음
function makeCtx() {
  const s = link.session;
  return {
    role: s.role,
    opp: other(s.role),
    act,
    secret: (name) => s.secret[name] || null,
    setSecret: (name, value) => {
      s.secret[name] = value;
      saveSession(s);
    },
    guestJoined: () => !!(room && room.guestJoined) || s.role === "guest",
  };
}

// 내 행동 하나를 기록에 덧붙인다. 규칙에 맞지 않으면 덧붙이지 않는다.
function act(action) {
  if (!link) return false;
  const s = link.session;
  const logs = { [s.role]: s.log ? s.log + "," + action : action, [other(s.role)]: link.oppLog };
  const test = replay(s.seed, s.settings, logs);
  if (test.error || test.waiting[s.role] > 0) {
    showError("room", "지금은 할 수 없는 행동입니다." + (test.error ? " (" + test.error + ")" : ""));
    return false;
  }
  link.append(action);
  refresh();
  return true;
}

// 두 기록을 재생해 화면을 새로 그린다
function refresh() {
  if (!link) return;
  const s = link.session;
  const key = s.log + "|" + link.oppLog + "|" + (room ? room.guestJoined : "");
  if (key === lastKey) return;
  lastKey = key;
  const logs = { [s.role]: s.log, [other(s.role)]: link.oppLog };
  state = replay(s.seed, s.settings, logs);
  if (state.error) showError("room", "동기화 오류: " + state.error);
  const m = state.m;
  renderScorebar(m);
  renderView(m);
  showNotices(m);
  renderFooter(m, logs);
  runAuto(m);
  tick();
}

function renderScorebar(m) {
  const me = link.session.role;
  const opp = other(me);
  $("sb-stage").textContent = m.phase === "done" ? "경기 종료" : m.game + "국 · " + GAME_NAMES[m.game];
  $("sb-score").textContent = m.score[me] + " : " + m.score[opp];
}

function renderView(m) {
  const phase = m.phase;
  if (!view || view.phase !== phase) {
    const root = $("game");
    root.replaceChildren();
    root.className = "panel game-" + phase;
    view = { phase, api: VIEWS[phase].mount(root, makeCtx()) };
  }
  view.api.update(m);
}

// 자동 행동: 사람이 고를 것이 없는 행동(카드 공개, 신호 계산 등)은 바로 덧붙인다
let autoBusy = false;
function runAuto(m) {
  if (autoBusy || state.error) return;
  const ctx = makeCtx();
  let a = VIEWS[m.phase].auto(m, ctx);
  if (!a && m.phase === "done" && m.sig) a = sigUI.auto(m, ctx); // 3국 끝난 뒤 수식 공개
  if (!a) return;
  autoBusy = true;
  setTimeout(() => {
    autoBusy = false;
    act(a);
  }, 250);
}

// 알림 창: 아직 안 본 일들을 차례로 보여 준다
function showNotices(m) {
  const s = link.session;
  const ctx = makeCtx();
  while (s.seen < m.events.length) {
    const ev = m.events[s.seen];
    s.seen += 1;
    const text = eventText(ev, ctx);
    if (text) notice(text[0], text[1]);
  }
  saveSession(s);
}

const REASONS = {
  king: "상대 왕을 잡았습니다",
  goal: "왕이 상대 왕의 시작 칸에 도착했습니다",
  count: "60수가 지나 남은 말이 더 많습니다",
};

function eventText(ev, ctx) {
  const name = (role) => who(ctx, role) + "(" + TEAM[role] + ")";
  switch (ev.type) {
    case "coin":
      return ["코인 결과", ev.game + "국 " + GAME_NAMES[ev.game] + ": 방장이 " + (ev.choice === "b" ? "흑" : "백") + "을 골랐고 코인 윗면은 " + (ev.face === "b" ? "흑" : "백") + "입니다. " + name(ev.first) + " 선공!"];
    case "cardRound":
      return ev.winner
        ? ["카드 진격 " + ev.round + "라운드", name(ev.winner) + " 승리 — " + REASONS[ev.reason] + "."]
        : ["카드 진격 " + ev.round + "라운드", "남은 말 수가 같아 무승부입니다. 같은 선공으로 다시 합니다."];
    case "linkDeclare":
      return ["불가능 선언", "선언: " + name(ev.declarer) + "\n증명할 사람: " + name(other(ev.declarer)) + " (5분 안에 모든 색을 이어야 합니다)"];
    case "linkRound": {
      const how = { proved: "증명 성공", gaveup: "증명 실패", timeout: "시간 초과" }[ev.reason];
      return ["색실 잇기 " + ev.round + "라운드", how + " — " + name(ev.winner) + " 1점."];
    }
    case "linkChoose":
      return ["선·후 선택", name(ev.chooser) + " 선택: " + (ev.first === ev.chooser ? "선공" : "후공")];
    case "sigTie":
      return ["동시 정답!", "같은 회차에 둘 다 맞혔습니다. 수식을 공개한 뒤 새 수식으로 다시 합니다."];
    case "game": {
      const [hs, gs] = ev.detail.includes(":") ? ev.detail.split(":") : [null, null];
      const score = hs === null ? ev.detail + "에 맞힘" : (ctx.role === "host" ? hs + " : " + gs : gs + " : " + hs) + " (나 : 상대)";
      return [ev.game + "국 " + GAME_NAMES[ev.game] + " 종료", name(ev.winner) + " 승리 · " + score];
    }
    case "champion":
      return ["우승", "트리플 듀얼 챔피언: " + name(ev.winner)];
    default:
      return null;
  }
}

// 화면 아래 작은 줄: 두 화면이 같은지 비교하는 확인 코드
function renderFooter(m, logs) {
  const n = splitLog(logs.host).length + splitLog(logs.guest).length;
  $("sync-line").textContent = "기록 " + n + "개 · 확인 코드 " + checkCode(m) + (link.isPending() ? " · 전송 중" : "");
}

function checkCode(m) {
  const text = JSON.stringify([m.phase, m.game, m.score, m.card && m.card.board, m.link && m.link.cells, m.sig && m.sig.guesses]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0").slice(0, 6).toUpperCase();
}

// ---------- 시간 제한 (자기 차례인 사람의 기기만 잰다, PRD 6.1) ----------
function tick() {
  if (!link || !state || !view) return;
  const s = link.session;
  const m = state.m;
  const d = VIEWS[m.phase].duty(m, makeCtx());
  if (!d) {
    view.api.tick(null);
    return;
  }
  if (!s.clock || s.clock.key !== d.key) {
    s.clock = { key: d.key, start: Date.now() };
    saveSession(s);
  }
  if (!s.settings.timer) {
    view.api.tick(null);
    return;
  }
  const left = d.limit - (Date.now() - s.clock.start) / 1000;
  view.api.tick(left);
  if (left <= 0 && !state.error) {
    s.clock = { key: d.key + "-done", start: Date.now() };
    for (const a of d.timeout()) act(a);
  }
}
setInterval(tick, 1000);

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
  view = null;
  renderHome(); // 기록은 남겨 두므로 '이어하기'로 돌아올 수 있다
});

// 자동 시험(브라우저 시험)에서 지금 상태를 읽을 수 있게 열어 둔다. 게임에는 영향 없음.
window.__tripleDuel = {
  get m() {
    return state && state.m;
  },
  get error() {
    return state && state.error;
  },
  get role() {
    return link && link.session.role;
  },
};

renderHome();
