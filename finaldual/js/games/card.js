// 1국 카드 진격 규칙 (PRD 5.3). 화면과 상관없는 순수한 규칙만 담는다.
//
// 판: 가로 5 × 세로 6. 칸 번호 = 줄*5 + 칸 (0~29).
//   파랑(host)은 0번 줄이 맨 뒷줄, 빨강(guest)은 5번 줄이 맨 뒷줄.
// 기록에 쓰는 행동:
//   k        카드 순서 정함 (순서 자체는 기록하지 않음)
//   r<카드>   다음 카드 공개 (예: rS)
//   m<출발><도착>  공개된 카드로 말 이동. 칸 번호는 36진수 한 글자 (예: m27)
//   x        둘 수 없어 카드만 소모

import { bad, other } from "../lib/util.js";

export const W = 5;
export const H = 6;
export const CARD_IDS = ["S", "O", "D", "J", "L"];
export const CARD_INFO = {
  S: { name: "십자", desc: "상하좌우 1칸" },
  O: { name: "팔방", desc: "주변 8칸 중 1칸" },
  D: { name: "대각 질주", desc: "대각선으로 막힐 때까지. 상대 말은 잡고 멈춤" },
  J: { name: "두 칸 도약", desc: "상하좌우 정확히 2칸, 뛰어넘음" },
  L: { name: "L자 도약", desc: "2칸 + 옆 1칸, 뛰어넘음" },
};
export const MOVE_LIMIT = 60;
export const KING_START = { host: 2, guest: 27 };

const STEPS = {
  S: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  O: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]],
  J: [[2, 0], [-2, 0], [0, 2], [0, -2]],
  L: [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]],
};
const SLIDES = { D: [[1, 1], [1, -1], [-1, 1], [-1, -1]] };

export const cellRow = (i) => Math.floor(i / W);
export const cellCol = (i) => i % W;
export const enc = (i) => i.toString(36);
const dec = (ch) => {
  const n = parseInt(ch, 36);
  return Number.isInteger(n) && n >= 0 && n < W * H ? n : -1;
};

// 카드 그림(5×5)에 쓸 모양. type: move(한 번에 가는 칸) / slide(계속 갈 수 있는 칸)
export function cardPattern(card) {
  if (STEPS[card]) return STEPS[card].map(([dc, dr]) => ({ dc, dr, type: "move" }));
  const cells = [];
  for (const [dc, dr] of SLIDES[card]) {
    cells.push({ dc, dr, type: "move" });
    cells.push({ dc: dc * 2, dr: dr * 2, type: "slide" });
  }
  return cells;
}

// from 칸의 말이 card로 갈 수 있는 칸 목록
export function targets(board, from, card) {
  const piece = board[from];
  if (!piece) return [];
  const r0 = cellRow(from);
  const c0 = cellCol(from);
  const inside = (r, c) => r >= 0 && r < H && c >= 0 && c < W;
  const result = [];
  if (STEPS[card]) {
    for (const [dc, dr] of STEPS[card]) {
      const r = r0 + dr;
      const c = c0 + dc;
      if (!inside(r, c)) continue;
      const t = board[r * W + c];
      if (!t || t.o !== piece.o) result.push(r * W + c);
    }
  } else {
    for (const [dc, dr] of SLIDES[card]) {
      let r = r0 + dr;
      let c = c0 + dc;
      while (inside(r, c)) {
        const t = board[r * W + c];
        if (!t) result.push(r * W + c);
        else {
          if (t.o !== piece.o) result.push(r * W + c); // 상대 말은 잡고 멈춤
          break; // 내 말 앞에서 멈춤
        }
        r += dr;
        c += dc;
      }
    }
  }
  return result;
}

// 이 역할이 지금 공개 카드로 둘 수 있는 모든 수 [{from, to}]
export function legalMoves(g, role) {
  const card = g.revealed[role];
  if (!card) return [];
  const moves = [];
  g.board.forEach((p, from) => {
    if (p && p.o === role) for (const to of targets(g.board, from, card)) moves.push({ from, to });
  });
  return moves;
}

export function countPieces(board, role) {
  return board.filter((p) => p && p.o === role).length;
}

function setupBoard() {
  const board = new Array(W * H).fill(null);
  board[2] = { o: "host", k: true };
  for (const i of [6, 7, 8]) board[i] = { o: "host", k: false };
  board[27] = { o: "guest", k: true };
  for (const i of [21, 22, 23]) board[i] = { o: "guest", k: false };
  return board;
}

function startRound(g) {
  const second = other(g.first);
  g.board = setupBoard();
  g.phase = "arrange";
  g.ready = { host: false, guest: false };
  g.revealed = { host: null, guest: null };
  g.used = { host: [], guest: [] };          // 이번 묶음에서 쓴 카드
  g.usedAll = { host: [], guest: [] };       // 이번 라운드에서 쓴 카드 전체 (화면용)
  g.bundleSize = { [g.first]: 5, [second]: 4 }; // 첫 묶음: 선공 5장, 후공 4장
  g.bundleNo = { host: 1, guest: 1 };
  g.needReveal = { host: false, guest: false };
  g.turn = g.first;
  g.moves = 0;
  g.lastMove = null;
}

export function newCardGame(first) {
  const g = { round: 1, wins: { host: 0, guest: 0 }, first, winner: null, rounds: [] };
  startRound(g);
  return g;
}

// 내 이번 묶음이 다 쓰였는지 (다음 공개 전에 5장을 다시 배열해야 하는지)
export function bundleDone(g, role) {
  return g.used[role].length >= g.bundleSize[role];
}

function endRound(g, winner, reason, events) {
  g.rounds.push({ round: g.round, winner, reason });
  events.push({ type: "cardRound", round: g.round, winner, reason });
  if (winner) {
    g.wins[winner] += 1;
    if (g.wins[winner] >= 2) {
      g.winner = winner;
      g.phase = "over";
      return;
    }
    g.first = other(g.first); // 라운드마다 선공이 바뀐다
  }
  // 무승부면 선공을 그대로 두고 다시 한다
  g.round += 1;
  startRound(g);
}

// 행동 하나를 적용한다. 지금 적용할 때가 아니면 false(기다림), 규칙 위반이면 오류.
export function applyCard(g, role, a, events) {
  if (g.phase === "over") return false;
  const kind = a[0];

  if (kind === "k") {
    if (a !== "k") bad("카드 진격: 잘못된 준비 기록");
    if (g.phase !== "arrange" || g.ready[role]) return false;
    g.ready[role] = true;
    return true;
  }

  if (kind === "r") {
    const card = a.slice(1);
    if (!CARD_IDS.includes(card)) bad("카드 진격: 없는 카드 " + card);
    if (g.phase === "arrange") {
      if (!g.ready.host || !g.ready.guest || g.revealed[role]) return false;
      g.revealed[role] = card;
      if (g.revealed.host && g.revealed.guest) g.phase = "play";
      return true;
    }
    if (g.phase !== "play" || !g.needReveal[role]) return false;
    if (bundleDone(g, role)) {
      g.used[role] = [];
      g.bundleSize[role] = 5;
      g.bundleNo[role] += 1;
    }
    if (g.used[role].includes(card)) bad("카드 진격: 이번 묶음에서 이미 쓴 카드를 공개함");
    g.revealed[role] = card;
    g.needReveal[role] = false;
    g.turn = other(role);
    return true;
  }

  if (kind === "m" || kind === "x") {
    if (g.phase !== "play" || g.turn !== role || g.needReveal[role] || !g.revealed[role]) return false;
    const card = g.revealed[role];
    const options = legalMoves(g, role);
    if (kind === "x") {
      if (a !== "x") bad("카드 진격: 잘못된 기록");
      if (options.length) bad("카드 진격: 둘 수 있는데 차례를 넘김");
      g.lastMove = { role, card, pass: true };
    } else {
      const from = dec(a[1]);
      const to = dec(a[2]);
      if (a.length !== 3 || !options.some((m) => m.from === from && m.to === to)) {
        bad("카드 진격: 규칙에 맞지 않는 이동");
      }
      const captured = g.board[to];
      g.board[to] = g.board[from];
      g.board[from] = null;
      g.lastMove = { role, card, from, to, captured: !!captured };
      if (captured && captured.k) {
        finishMove(g, role, card);
        endRound(g, role, "king", events);
        return true;
      }
      if (g.board[to].k && to === KING_START[other(role)]) {
        finishMove(g, role, card);
        endRound(g, role, "goal", events);
        return true;
      }
    }
    finishMove(g, role, card);
    if (g.moves >= MOVE_LIMIT) {
      const mine = countPieces(g.board, "host");
      const theirs = countPieces(g.board, "guest");
      const winner = mine === theirs ? null : mine > theirs ? "host" : "guest";
      endRound(g, winner, winner ? "count" : "draw", events);
      return true;
    }
    g.needReveal[role] = true;
    return true;
  }

  bad("카드 진격: 알 수 없는 기록 " + a);
}

function finishMove(g, role, card) {
  g.used[role].push(card);
  g.usedAll[role].push(card);
  g.revealed[role] = null;
  g.moves += 1;
}

// 이번 묶음에서 상대가 아직 쓰지 않은 카드 후보 (공개 카드 제외)
export function remainingCandidates(g, role) {
  if (bundleDone(g, role)) return CARD_IDS.slice();
  return CARD_IDS.filter((c) => !g.used[role].includes(c) && c !== g.revealed[role]);
}
