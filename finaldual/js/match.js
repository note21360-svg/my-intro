// 전체 경기 진행 (행동 기록 재생 방식, PRD 6.1)
//
// 두 사람의 기록을 받아 처음부터 다시 재생해 지금 상태를 만든다.
// 같은 시드와 같은 두 기록이면 어느 기기에서 재생해도 결과가 똑같다.
//
// 경기 순서: 코인 → 1국 카드 진격 → 코인 → 2국 색실 잇기 → (1:1이면) 3국 넘버 시그널

import { bad, other, seededRandom, SyncError } from "./lib/util.js";
import { applyCard, newCardGame } from "./games/card.js";
import { applyLink, newLinkGame } from "./games/link.js";
import { applySig, newSigGame } from "./games/sig.js";

export const GAME_NAMES = { 1: "카드 진격", 2: "색실 잇기", 3: "넘버 시그널" };

function newMatch(seed, settings) {
  return {
    seed,
    settings,
    phase: "coin",   // coin | card | link | sig | done
    game: 1,
    coin: null,
    score: { host: 0, guest: 0 },
    history: [],     // 끝난 게임들
    events: [],      // 알림으로 보여 줄 일들 (차례대로 쌓인다)
    card: null,
    link: null,
    sig: null,
    champion: null,
  };
}

function startGame(m, first) {
  if (m.game === 1) {
    m.phase = "card";
    m.card = newCardGame(first);
  } else if (m.game === 2) {
    m.phase = "link";
    m.link = newLinkGame(first, m.seed);
  } else {
    m.phase = "sig";
    m.sig = newSigGame();
  }
}

function finishGame(m, winner, detail) {
  m.score[winner] += 1;
  m.history.push({ game: m.game, name: GAME_NAMES[m.game], winner, detail });
  m.events.push({ type: "game", game: m.game, winner, detail });
  if (m.score[winner] >= 2) {
    m.champion = winner;
    m.phase = "done";
    m.events.push({ type: "champion", winner });
    return;
  }
  m.game += 1;
  if (m.game === 3) startGame(m, null);
  else m.phase = "coin";
}

// 행동의 첫 글자로 어느 게임의 행동인지 알아낸다.
// 게임마다 쓰는 글자가 겹치지 않게 정했다.
//   코인 cb/cw · 1국 k r m x · 2국 f p d t s g · 3국 c q a v
function actionGame(a) {
  if (a === "cb" || a === "cw") return "coin";
  const k = a[0];
  if ("krmx".includes(k)) return 1;
  if ("fpdtsg".includes(k)) return 2;
  if ("cqav".includes(k)) return 3;
  bad("알 수 없는 기록: " + a);
}

function applyAction(m, role, a) {
  if (!a) bad("빈 기록");
  const game = actionGame(a);
  // 다음 게임의 행동이 먼저 와 있으면, 지금 게임이 끝날 때까지 기다린다
  if (game === "coin") {
    if (m.phase !== "coin") return false;
  } else {
    if (m.phase === "coin" || game > m.game) return false;
    if (game < m.game) bad("이미 끝난 게임의 기록: " + a);
  }

  if (m.phase === "coin") {
    if (role !== "host") return false;
    const face = seededRandom(m.seed, "coin-" + m.game)() < 0.5 ? "b" : "w";
    const first = face === a[1] ? "host" : "guest";
    m.coin = { game: m.game, choice: a[1], face, first };
    m.events.push({ type: "coin", ...m.coin });
    startGame(m, first);
    return true;
  }
  if (m.phase === "card") {
    const ok = applyCard(m.card, role, a, m.events);
    if (ok && m.card.winner) finishGame(m, m.card.winner, m.card.wins.host + ":" + m.card.wins.guest);
    return ok;
  }
  if (m.phase === "link") {
    const ok = applyLink(m.link, role, a, m.events);
    if (ok && m.link.winner) finishGame(m, m.link.winner, m.link.points.host + ":" + m.link.points.guest);
    return ok;
  }
  if (m.phase === "sig" || (m.phase === "done" && m.sig)) {
    // 3국은 승자가 정해진 뒤에도 수식 공개(v)를 받는다
    const ok = applySig(m.sig, role, a, m.events);
    if (ok && m.phase === "sig" && m.sig.winner) {
      finishGame(m, m.sig.winner, m.sig.winTurn + "회차");
    }
    return ok;
  }
  return false;
}

export function splitLog(log) {
  return log ? log.split(",") : [];
}

// 두 기록을 재생한다. 결과: { m, error, waiting: {host, guest} }
// waiting = 아직 적용하지 못하고 기다리는 행동 수
export function replay(seed, settings, logs) {
  const m = newMatch(seed, settings);
  const queues = { host: splitLog(logs.host), guest: splitLog(logs.guest) };
  const pos = { host: 0, guest: 0 };
  let error = null;
  try {
    let progress = true;
    while (progress) {
      progress = false;
      for (const role of ["host", "guest"]) {
        while (pos[role] < queues[role].length && applyAction(m, role, queues[role][pos[role]])) {
          pos[role] += 1;
          progress = true;
        }
      }
    }
  } catch (err) {
    if (!(err instanceof SyncError)) throw err;
    error = err.message;
  }
  return {
    m,
    error,
    waiting: { host: queues.host.length - pos.host, guest: queues.guest.length - pos.guest },
  };
}

export { other };
