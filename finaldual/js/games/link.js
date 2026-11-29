// 2국 색실 잇기 규칙 (PRD 5.4). 화면과 상관없는 순수한 규칙만 담는다.
//
// 판: 7×7. 칸 번호 = 줄*7 + 칸 (0~48), 기록에는 두 자리 숫자로 쓴다.
// 기록에 쓰는 행동:
//   p<색><칸>[<색><칸>]  구슬 놓기 (예: pA03B40)
//   d                  불가능 선언
//   s<색><칸들>.<색><칸들>...  증명 (각 색의 길: 구슬 칸부터 끝 칸까지)
//   g                  증명 포기 (증명 시간 초과도 이것)
//   t                  놓는 차례 시간 초과 → 그 라운드 패배
//   f1 / f2            직전 라운드 패자가 선공(1)/후공(2) 선택

import { bad, other, seededRandom } from "../lib/util.js";

export const N = 7;
export const COLORS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "X", "Y"];
export const MIN_PATH = 6;
export const WIN_POINTS = 3;

const enc2 = (i) => String(i).padStart(2, "0");
export const encCell = enc2;
const rowOf = (i) => Math.floor(i / N);
const colOf = (i) => i % N;
export function neighbors(i) {
  const r = rowOf(i);
  const c = colOf(i);
  const list = [];
  if (r > 0) list.push(i - N);
  if (r < N - 1) list.push(i + N);
  if (c > 0) list.push(i - 1);
  if (c < N - 1) list.push(i + 1);
  return list;
}
const adjacent = (a, b) => neighbors(a).includes(b);

export function countColor(cells, color) {
  return cells.filter((c) => c === color).length;
}

// 아직 놓을 수 있는 구슬이 남은 색
export function colorsWithSupply(cells) {
  return COLORS.filter((c) => countColor(cells, c) < 2);
}

// 이번 차례에 놓아야 하는 구슬 수
export function placeCount(g) {
  const base = g.placements === 0 && g.turn === g.first ? 1 : 2;
  return Math.min(base, colorsWithSupply(g.cells).length);
}

// 라운드 시작 배치 (공유 시드로 무작위 위치를 정한다)
function layout(seed, round) {
  const cells = new Array(N * N).fill(null);
  const rand = seededRandom(seed, "link-round-" + round);
  if (round === 1) {
    const a = Math.floor(rand() * N * N);
    let b = Math.floor(rand() * (N * N - 1));
    if (b >= a) b += 1;
    cells[a] = "X";
    cells[b] = "Y";
  } else if (round === 3) {
    const row = Math.floor(rand() * N);
    cells[row * N] = "X";
    cells[row * N + N - 1] = "X";
  }
  return cells;
}

function startRound(g, first) {
  g.first = first;
  g.turn = first;
  g.cells = layout(g.seed, g.round);
  g.placements = 0;
  g.lastPlacer = null;
  g.declarer = null;
  g.prover = null;
  g.chooser = null;
  g.phase = "place";
}

export function newLinkGame(first, seed) {
  const g = { seed, round: 1, points: { host: 0, guest: 0 }, winner: null, rounds: [] };
  startRound(g, first);
  return g;
}

// 길 목록이 규칙에 맞는지 검사한다. 맞으면 null, 틀리면 이유 문장.
// paths: { 색: [칸, 칸, ...] }  (구슬 칸에서 시작)
export function checkPaths(cells, paths) {
  const used = new Set();
  const onBoard = COLORS.filter((c) => countColor(cells, c) > 0);
  for (const color of Object.keys(paths)) {
    if (!onBoard.includes(color)) return color + " 색은 판에 없습니다.";
  }
  for (const color of onBoard) {
    const path = paths[color];
    if (!path) return color + " 색을 아직 잇지 않았습니다.";
    const marbles = cells.map((c, i) => (c === color ? i : -1)).filter((i) => i >= 0);
    if (path.length < MIN_PATH) return color + " 색 길이 " + MIN_PATH + "칸보다 짧습니다.";
    if (!marbles.includes(path[0])) return color + " 색 길이 구슬에서 시작하지 않습니다.";
    const end = path[path.length - 1];
    if (marbles.length === 2) {
      if (end !== marbles.find((m) => m !== path[0])) return color + " 색 길이 짝 구슬에 닿지 않았습니다.";
    } else if (cells[end] !== null) {
      return color + " 색의 짝을 놓을 칸이 비어 있지 않습니다.";
    }
    for (let k = 0; k < path.length; k++) {
      const cell = path[k];
      if (!Number.isInteger(cell) || cell < 0 || cell >= N * N) return "칸 번호가 올바르지 않습니다.";
      if (used.has(cell)) return "길끼리 겹칩니다.";
      used.add(cell);
      if (k > 0 && !adjacent(path[k - 1], cell)) return color + " 색 길이 끊어졌습니다.";
      const isEnd = k === 0 || k === path.length - 1;
      if (!isEnd && cells[cell] !== null) return color + " 색 길이 다른 구슬을 지납니다.";
    }
  }
  return null;
}

export function encodePaths(paths) {
  return Object.keys(paths)
    .sort()
    .map((c) => c + paths[c].map(enc2).join(""))
    .join(".");
}

function decodePaths(text) {
  const paths = {};
  for (const part of text.split(".")) {
    const color = part[0];
    const digits = part.slice(1);
    if (!COLORS.includes(color) || digits.length % 2 || paths[color]) bad("색실 잇기: 증명 기록 형식 오류");
    paths[color] = [];
    for (let i = 0; i < digits.length; i += 2) paths[color].push(Number(digits.slice(i, i + 2)));
  }
  return paths;
}

function endRound(g, winner, reason, events, extra) {
  g.points[winner] += 1;
  const record = {
    round: g.round,
    winner,
    reason,
    declarer: g.declarer,
    prover: g.prover,
    cells: g.cells.slice(),
    ...extra,
  };
  g.rounds.push(record);
  events.push({ type: "linkRound", ...record });
  if (g.points[winner] >= WIN_POINTS) {
    g.winner = winner;
    g.phase = "over";
    return;
  }
  g.round += 1;
  g.phase = "choose";
  g.chooser = other(winner); // 패자가 선·후를 고른다
}

export function applyLink(g, role, a, events) {
  if (g.phase === "over") return false;
  const kind = a[0];

  if (kind === "f") {
    if (a !== "f1" && a !== "f2") bad("색실 잇기: 잘못된 선택 기록");
    if (g.phase !== "choose" || g.chooser !== role) return false;
    startRound(g, a === "f1" ? role : other(role));
    events.push({ type: "linkChoose", round: g.round, chooser: role, first: g.first });
    return true;
  }

  if (kind === "p") {
    if (g.phase !== "place" || g.turn !== role) return false;
    const body = a.slice(1);
    if (body.length % 3) bad("색실 잇기: 놓기 기록 형식 오류");
    const items = [];
    for (let i = 0; i < body.length; i += 3) {
      items.push({ color: body[i], cell: Number(body.slice(i + 1, i + 3)) });
    }
    if (items.length !== placeCount(g) || items.length === 0) bad("색실 잇기: 놓는 구슬 수가 맞지 않음");
    if (items.length === 2 && (items[0].color === items[1].color || items[0].cell === items[1].cell)) {
      bad("색실 잇기: 같은 색이나 같은 칸에 두 개를 놓음");
    }
    for (const { color, cell } of items) {
      if (!COLORS.includes(color)) bad("색실 잇기: 없는 색");
      if (!(cell >= 0 && cell < N * N) || g.cells[cell] !== null) bad("색실 잇기: 빈칸이 아님");
      if (countColor(g.cells, color) >= 2) bad("색실 잇기: 남은 구슬이 없는 색");
    }
    for (const { color, cell } of items) g.cells[cell] = color;
    g.placements += 1;
    g.lastPlacer = role;
    g.lastPlaced = items.map((x) => x.cell);
    g.turn = other(role);
    return true;
  }

  if (kind === "d") {
    if (a !== "d") bad("색실 잇기: 잘못된 선언 기록");
    if (g.phase !== "place" || g.turn !== role) return false;
    if (!g.lastPlacer || g.lastPlacer === role) bad("색실 잇기: 직전에 놓은 상대가 없음");
    g.phase = "prove";
    g.declarer = role;
    g.prover = g.lastPlacer;
    events.push({ type: "linkDeclare", round: g.round, declarer: role });
    return true;
  }

  if (kind === "t") {
    if (a !== "t") bad("색실 잇기: 잘못된 기록");
    if (g.phase !== "place" || g.turn !== role) return false;
    endRound(g, other(role), "timeout", events, {});
    return true;
  }

  if (kind === "s") {
    if (g.phase !== "prove" || g.prover !== role) return false;
    const paths = decodePaths(a.slice(1));
    const problem = checkPaths(g.cells, paths);
    if (problem) bad("색실 잇기: 증명이 규칙에 맞지 않음 (" + problem + ")");
    endRound(g, role, "proved", events, { paths });
    return true;
  }

  if (kind === "g") {
    if (a !== "g") bad("색실 잇기: 잘못된 기록");
    if (g.phase !== "prove" || g.prover !== role) return false;
    endRound(g, g.declarer, "gaveup", events, {});
    return true;
  }

  bad("색실 잇기: 알 수 없는 기록 " + a);
}

// ------------------------------------------------------------------
// 정답 길 찾기 (화면 표시용, 재생에는 쓰지 않는다 — PRD 6.1)
// 결과: { status: "found", paths } | { status: "impossible" } | { status: "unknown" }
// ------------------------------------------------------------------
export function solve(cells, timeLimitMs = 1500) {
  const deadline = Date.now() + timeLimitMs;
  let steps = 0;
  let timedOut = false;
  const occupied = cells.map((c) => c !== null);
  const jobs = [];
  for (const color of COLORS) {
    const marbles = cells.map((c, i) => (c === color ? i : -1)).filter((i) => i >= 0);
    if (marbles.length === 2) jobs.push({ color, start: marbles[0], target: marbles[1] });
    if (marbles.length === 1) jobs.push({ color, start: marbles[0], target: null });
  }
  // 짝이 있는 색을 먼저, 그중 가까운 것부터 (길 후보가 적다)
  const dist = (a, b) => Math.abs(rowOf(a) - rowOf(b)) + Math.abs(colOf(a) - colOf(b));
  jobs.sort((x, y) => (x.target === null) - (y.target === null) || (x.target !== null ? dist(x.start, x.target) - dist(y.start, y.target) : 0));
  const paths = {};

  // 남은 색들이 아직 이어질 가능성이 있는지 빠르게 확인
  function feasible(from) {
    for (let j = from; j < jobs.length; j++) {
      const { start, target } = jobs[j];
      const seen = new Set([start]);
      const queue = [start];
      let reached = false;
      while (queue.length) {
        const cur = queue.shift();
        for (const n of neighbors(cur)) {
          if (n === target) reached = true;
          if (!seen.has(n) && !occupied[n]) {
            seen.add(n);
            queue.push(n);
          }
        }
      }
      if (target !== null && !reached) return false;
      if (target === null && seen.size < MIN_PATH) return false;
    }
    return true;
  }

  function solveJob(j) {
    if (j === jobs.length) return true;
    const { color, start, target } = jobs[j];
    const path = [start];
    function extend(cur) {
      if (++steps % 2000 === 0 && Date.now() > deadline) timedOut = true;
      if (timedOut) return false;
      // 짝 없는 색: 6칸 이상이면 지금 칸을 짝 자리로 써 본다
      if (target === null && path.length >= MIN_PATH) {
        paths[color] = path.slice();
        if (feasible(j + 1) && solveJob(j + 1)) return true;
        delete paths[color];
      }
      for (const n of neighbors(cur)) {
        if (n === target) {
          if (path.length + 1 >= MIN_PATH) {
            paths[color] = [...path, n];
            if (feasible(j + 1) && solveJob(j + 1)) return true;
            delete paths[color];
          }
          continue;
        }
        if (occupied[n]) continue;
        occupied[n] = true;
        path.push(n);
        if (extend(n)) return true;
        path.pop();
        occupied[n] = false;
        if (timedOut) return false;
      }
      return false;
    }
    return extend(start);
  }

  if (feasible(0) && solveJob(0)) return { status: "found", paths };
  return { status: timedOut ? "unknown" : "impossible" };
}
