// 게임 규칙 엔진 시험 (node 내장 시험 도구)
// 실행: finaldual 폴더에서  node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { replay, other } from "../js/match.js";
import { legalMoves, bundleDone, targets, CARD_IDS } from "../js/games/card.js";
import { checkPaths, solve, placeCount, colorsWithSupply, encodePaths, encCell } from "../js/games/link.js";
import { checkEquation, signalFor, commitHash, randomEquation, ALL_GREEN } from "../js/games/sig.js";
import { shuffled, randomInt } from "../js/lib/util.js";

const SEED = "00112233aabbccdd";

// ---------- 넘버 시그널 수식 ----------
test("수식 검사", () => {
  assert.equal(checkEquation("9^0+90=91").ok, true);
  assert.equal(checkEquation("12+34=046").ok, false); // 0으로 시작
  assert.match(checkEquation("9^0+90=92").msg, /왼쪽 91, 오른쪽 92/);
  assert.equal(checkEquation("1/3+1/3=2").ok, false);
  assert.equal(checkEquation("2/3+1/3=1").ok, true); // 분수 인정
  assert.equal(checkEquation("2^3^2=512").ok, true); // ^는 오른쪽부터
  assert.equal(checkEquation("0^0+1=1+0").ok, false);
  assert.equal(checkEquation("1/0+1=1+1").ok, false);
  assert.equal(checkEquation("1+-2=3-4").ok, false); // 기호끼리
  assert.equal(checkEquation("1=1=1+0+0").ok, false);
  assert.equal(checkEquation("9^99=9^99").ok, true);
  assert.equal(checkEquation("9^9^9=1+0").ok, false); // 너무 큼
  assert.equal(checkEquation("2+3*4=014").ok, false);
  assert.equal(checkEquation("2+3*4=7+7").ok, true); // × 먼저
  for (let i = 0; i < 20; i++) assert.equal(checkEquation(randomEquation()).ok, true);
});

test("신호: 중복 처리는 워들 방식", () => {
  assert.equal(signalFor("11+22=033", "11+22=033"), ALL_GREEN);
  // 비밀에 1이 2개, 추측에 1이 4개 → 초록 2개, 남는 1은 빨강. 2는 비밀에 2개라 노랑 2개만
  assert.equal(signalFor("11+22=330", "1111=2222"), "ggrryyyrr");
  // 비밀에 5가 2개라 추측의 5 두 개 모두 노랑
  assert.equal(signalFor("57+68=125", "75+86=152"), "yygyyggyy");
});

// ---------- 색실 잇기 길 검사 ----------
test("색실 잇기: 길 규칙과 정답 찾기", () => {
  const cells = new Array(49).fill(null);
  cells[0] = "A";
  cells[6] = "A";
  assert.equal(checkPaths(cells, { A: [0, 1, 2, 3, 4, 5, 6] }), null);
  assert.match(checkPaths(cells, { A: [0, 1, 2, 3, 4, 6] }), /끊어/);
  cells[10] = "B";
  assert.match(checkPaths(cells, { A: [0, 1, 2, 3, 4, 5, 6] }), /B 색을 아직/);
  assert.equal(checkPaths(cells, { A: [0, 1, 2, 3, 4, 5, 6], B: [10, 17, 24, 31, 38, 45] }), null);
  assert.match(checkPaths(cells, { A: [0, 1, 2, 3, 4, 5, 6], B: [10, 17, 24, 31, 38] }), /짧/);
  const r = solve(cells, 3000);
  assert.equal(r.status, "found");
  assert.equal(checkPaths(cells, r.paths), null);
  // 구석에 갇힌 색: 0번 칸 A, 둘러싼 칸에 다른 구슬 → 불가능
  const stuck = new Array(49).fill(null);
  stuck[0] = "A";
  stuck[1] = "B";
  stuck[7] = "C";
  assert.equal(solve(stuck, 3000).status, "impossible");
});

// ---------- 모의 대전 ----------
// 두 '봇'이 규칙대로 행동을 기록하며 경기를 끝까지 치른다.
function makeBot(role) {
  const bot = { role, order: null, orderKey: null, eq: null, salt: "abcdef0123456789", eqKey: null };
  return bot;
}

function botAction(bot, m, oppBot) {
  const me = bot.role;
  if (m.phase === "coin") return me === "host" ? (randomInt(2) ? "cb" : "cw") : null;
  if (m.phase === "card") {
    const g = m.card;
    const key = g.round + "-" + g.bundleNo[me];
    const newOrder = () => {
      bot.order = shuffled(CARD_IDS);
      bot.orderKey = key;
    };
    if (g.phase === "arrange") {
      if (!g.ready[me]) {
        newOrder();
        return "k";
      }
      if (g.ready.host && g.ready.guest && !g.revealed[me]) return "r" + bot.order[0];
      return null;
    }
    if (g.needReveal[me]) {
      if (bundleDone(g, me)) {
        bot.order = shuffled(CARD_IDS);
        return "r" + bot.order[0];
      }
      return "r" + bot.order[g.used[me].length];
    }
    if (g.turn === me && g.revealed[me]) {
      const moves = legalMoves(g, me);
      if (!moves.length) return "x";
      // 왕을 잡는 수가 있으면 우선 (경기가 빨리 끝나게)
      const kill = moves.find((mv) => g.board[mv.to] && g.board[mv.to].k);
      const mv = kill || moves[randomInt(moves.length)];
      return "m" + mv.from.toString(36) + mv.to.toString(36);
    }
    return null;
  }
  if (m.phase === "link") {
    const g = m.link;
    if (g.phase === "choose") return g.chooser === me ? (randomInt(2) ? "f1" : "f2") : null;
    if (g.phase === "prove") {
      if (g.prover !== me) return null;
      const r = solve(g.cells, 2000);
      return r.status === "found" ? "s" + encodePaths(r.paths) : "g";
    }
    if (g.phase === "place" && g.turn === me) {
      // 판에 구슬이 6개 이상이면 불가능 선언, 아니면 무작위로 놓기
      const placed = g.cells.filter(Boolean).length;
      if (g.lastPlacer && (placed >= 6 || colorsWithSupply(g.cells).length === 0)) return "d";
      const n = placeCount(g);
      const colors = shuffled(colorsWithSupply(g.cells)).slice(0, n);
      const empties = shuffled(g.cells.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0)).slice(0, n);
      return "p" + colors.map((c, i) => c + encCell(empties[i])).join("");
    }
    return null;
  }
  const sigActive = m.phase === "sig" || (m.phase === "done" && m.sig);
  if (sigActive) {
    const g = m.sig;
    const opp = other(me);
    if (g.phase === "make") {
      if (g.commits[me]) return null;
      bot.eq = randomEquation();
      return "c" + commitHash(bot.eq, bot.salt);
    }
    if (g.phase === "guess") {
      if (g.guesses[me].length < g.turnNo) {
        // 정해진 회차부터 상대 수식을 맞힌다 (봇끼리라 상대 봇의 수식을 직접 본다).
        // 첫 경기는 둘 다 3회차에 맞혀 '동시 정답 → 재경기'를 시험하고, 재경기에서는 방장이 먼저 맞힌다.
        const hitTurn = g.attempt === 1 ? 3 : me === "host" ? 2 : 4;
        return "q" + (g.turnNo >= hitTurn ? oppBot.eq : randomEquation());
      }
      if (g.guesses[opp].length === g.turnNo && g.received[opp].length < g.turnNo) {
        const guess = g.guesses[opp][g.turnNo - 1];
        return "a" + (guess === "-" ? "-" : signalFor(bot.eq, guess));
      }
      return null;
    }
    if (g.phase === "reveal" && !g.reveals[me]) return "v" + bot.eq + ":" + bot.salt;
  }
  return null;
}

function playMatch() {
  const logs = { host: "", guest: "" };
  const bots = { host: makeBot("host"), guest: makeBot("guest") };
  const settings = { timer: true };
  for (let step = 0; step < 5000; step++) {
    const { m, error } = replay(SEED, settings, logs);
    assert.equal(error, null, "재생 오류: " + error);
    let acted = false;
    for (const role of ["host", "guest"]) {
      const { m: cur } = replay(SEED, settings, logs);
      const a = botAction(bots[role], cur, bots[other(role)]);
      if (a) {
        logs[role] = logs[role] ? logs[role] + "," + a : a;
        acted = true;
      }
    }
    if (!acted) return { m, logs };
  }
  throw new Error("경기가 끝나지 않음");
}

test("모의 대전 여러 번: 끝까지 오류 없이 진행되고 기록 일부만 받아도 오류가 없다", () => {
  let reachedGame3 = 0;
  for (let n = 0; n < 12; n++) {
    const { m, logs } = playMatch();
    assert.equal(m.phase, "done");
    assert.ok(m.champion);
    if (m.sig) {
      reachedGame3 += 1;
      assert.ok(m.sig.reveals.host && m.sig.reveals.guest);
      assert.equal(m.sig.reveals.host.verified, true);
      assert.equal(m.sig.reveals.guest.verified, true);
      assert.equal(m.sig.attempts.length, 2); // 동시 정답 → 재경기 1번
      assert.equal(m.sig.attempts[0].tie, true);
    }
    // 1국 규칙: 후공의 첫 묶음은 4장
    // 상대 기록이 늦게 도착한 상황(앞부분만 있음)을 재생해도 오류가 없어야 한다
    const h = logs.host.split(",");
    const g = logs.guest.split(",");
    for (let k = 0; k < 15; k++) {
      const cutH = h.slice(0, randomInt(h.length + 1)).join(",");
      const cutG = g.slice(0, randomInt(g.length + 1)).join(",");
      assert.equal(replay(SEED, {}, { host: cutH, guest: logs.guest }).error, null);
      assert.equal(replay(SEED, {}, { host: logs.host, guest: cutG }).error, null);
    }
    // 두 기기에서 재생한 결과가 같다 (같은 입력 → 같은 결과)
    const a = replay(SEED, {}, logs).m;
    const b = replay(SEED, {}, logs).m;
    assert.deepEqual(a.score, b.score);
  }
  console.log("3국까지 간 경기 수:", reachedGame3, "/ 12");
});

test("카드 진격: 후공은 첫 묶음 4장을 쓴 뒤 5장으로 다시 배열한다", () => {
  // 선공 host로 고정되도록 코인을 찾는다
  let logs = { host: "", guest: "" };
  const push = (role, a) => (logs[role] = logs[role] ? logs[role] + "," + a : a);
  for (const choice of ["cb", "cw"]) {
    const { m } = replay(SEED, {}, { host: choice, guest: "" });
    if (m.coin.first === "host") push("host", choice);
  }
  push("host", "k");
  push("guest", "k");
  push("host", "rS");
  push("guest", "rS");
  const order = ["S", "O", "J", "L", "D"];
  // 서로 말 하나를 왔다 갔다 하며 카드만 소모
  for (let t = 0; t < 8; t++) {
    for (const role of ["host", "guest"]) {
      const { m } = replay(SEED, {}, logs);
      const g = m.card;
      if (g.turn !== role) continue;
      const mv = legalMoves(g, role).find((x) => !g.board[x.to]) || legalMoves(g, role)[0];
      push(role, "m" + mv.from.toString(36) + mv.to.toString(36));
      const after = replay(SEED, {}, logs).m.card;
      if (bundleDone(after, role)) {
        if (role === "guest" && after.bundleNo.guest === 1) assert.equal(after.used.guest.length, 4);
        push(role, "r" + order[0]);
      } else {
        push(role, "r" + order[after.used[role].length]);
      }
    }
  }
  const { m, error } = replay(SEED, {}, logs);
  assert.equal(error, null);
  assert.equal(m.card.bundleNo.guest >= 2, true);
});

test("카드 진격: 대각 질주는 내 말 앞에서 멈추고 상대 말은 잡고 멈춘다", () => {
  const board = new Array(30).fill(null);
  board[0] = { o: "host", k: false };
  board[12] = { o: "guest", k: false };
  assert.deepEqual(targets(board, 0, "D").sort((a, b) => a - b), [6, 12]);
  board[6] = { o: "host", k: false };
  assert.deepEqual(targets(board, 0, "D"), []);
});

test("잘못된 기록은 동기화 오류가 된다", () => {
  const { m } = replay(SEED, {}, { host: "cb", guest: "" });
  const first = m.coin.first;
  const logs = { host: "cb,k", guest: "k" };
  logs[first] += ",rS,m29"; // 2번 칸(왕)이 9번 칸으로? 십자로는 불가능
  logs[other(first)] += ",rS";
  assert.match(replay(SEED, {}, logs).error, /규칙에 맞지 않는 이동/);
});
