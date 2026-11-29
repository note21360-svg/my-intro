// 1국 카드 진격 화면

import {
  W, H, CARD_IDS, CARD_INFO, KING_START, cardPattern, legalMoves, targets,
  bundleDone, remainingCandidates, countPieces, enc, cellRow, cellCol,
} from "../games/card.js";
import { shuffled, randomInt } from "../lib/util.js";
import { h, who, setTimer, rulesBox } from "./common.js";

const ARRANGE_SEC = 180;
const MOVE_SEC = 90;

// ---------- 비밀 카드 순서 (이 기기에만 저장) ----------
// 순서를 저장할 이름표: "라운드-묶음번호".
// 묶음을 다 쓴 직후 다시 배열하는 순서는 '다음 묶음' 번호로 저장해야 이후 공개에 쓰인다.
function orderKey(g, role) {
  return g.round + "-" + (g.bundleNo[role] + (bundleDone(g, role) ? 1 : 0));
}
function getOrder(ctx, key) {
  const s = ctx.secret("card");
  return s && s.key === key ? s.order : null;
}
function saveOrder(ctx, key, order) {
  ctx.setSecret("card", { key, order });
}

// ---------- 자동 행동 (사람이 고를 것이 없는 행동) ----------
export function auto(m, ctx) {
  const g = m.card;
  const me = ctx.role;
  if (g.phase === "arrange" && g.ready.host && g.ready.guest && !g.revealed[me]) {
    let order = getOrder(ctx, orderKey(g, me));
    if (!order) {
      order = shuffled(CARD_IDS);
      saveOrder(ctx, orderKey(g, me), order);
    }
    return "r" + order[0];
  }
  if (g.phase === "play" && g.needReveal[me] && !bundleDone(g, me)) {
    const order = getOrder(ctx, orderKey(g, me));
    if (order) return "r" + order[g.used[me].length];
    const left = CARD_IDS.filter((c) => !g.used[me].includes(c));
    return "r" + left[randomInt(left.length)];
  }
  if (g.phase === "play" && g.turn === me && !g.needReveal[me] && g.revealed[me] && !legalMoves(g, me).length) {
    return "x"; // 둘 수 없으면 카드만 쓰고 넘긴다
  }
  return null;
}

// ---------- 시간 제한이 걸린 내 할 일 ----------
export function duty(m, ctx) {
  const g = m.card;
  const me = ctx.role;
  if (g.phase === "arrange" && !g.ready[me]) {
    return {
      key: "card-" + g.round + "-arrange",
      limit: ARRANGE_SEC,
      timeout: () => {
        saveOrder(ctx, orderKey(g, me), shuffled(CARD_IDS));
        return ["k"];
      },
    };
  }
  if (g.phase === "play" && g.needReveal[me] && bundleDone(g, me)) {
    return {
      key: "card-" + g.round + "-m" + g.moves + "-rearrange",
      limit: MOVE_SEC,
      timeout: () => {
        const order = shuffled(CARD_IDS);
        saveOrder(ctx, orderKey(g, me), order);
        return ["r" + order[0]];
      },
    };
  }
  if (g.phase === "play" && g.turn === me && !g.needReveal[me] && g.revealed[me]) {
    return {
      key: "card-" + g.round + "-m" + g.moves,
      limit: MOVE_SEC,
      timeout: () => {
        const moves = legalMoves(g, me);
        if (!moves.length) return ["x"];
        const mv = moves[randomInt(moves.length)]; // 시간 초과: 가능한 수 중 무작위
        return ["m" + enc(mv.from) + enc(mv.to)];
      },
    };
  }
  return null;
}

// ---------- 카드 그림 ----------
export function cardView(card, extra = "") {
  const grid = h("div", { class: "mini-grid", "aria-hidden": "true" });
  const pattern = cardPattern(card);
  for (let dr = 2; dr >= -2; dr--) {
    for (let dc = -2; dc <= 2; dc++) {
      const hit = pattern.find((p) => p.dc === dc && p.dr === dr);
      const cls = dc === 0 && dr === 0 ? "me" : hit ? hit.type : "";
      grid.append(h("span", { class: cls }));
    }
  }
  return h(
    "div",
    { class: "card-mini " + extra, "data-card": card, title: CARD_INFO[card].desc },
    h("b", {}, CARD_INFO[card].name),
    grid
  );
}

// ---------- 화면 ----------
export function mount(root, ctx) {
  const me = ctx.role;
  const opp = ctx.opp;
  let selected = null;     // 고른 내 말 칸
  let slots = [null, null, null, null, null]; // 배열 중인 카드 순서
  let arrangeKey = null;
  let current = null;      // 지금 상태 (m.card)

  const el = {
    round: h("div", { class: "g-title" }),
    status: h("p", { class: "g-status" }),
    timer: h("div", { class: "timer", hidden: true }),
    oppCards: h("div", { class: "hand hand-opp" }),
    board: h("div", { class: "board5", role: "grid", "aria-label": "카드 진격 판" }),
    myCards: h("div", { class: "hand hand-me" }),
    arrange: h("div", { class: "arrange", hidden: true }),
  };
  root.append(
    h("div", { class: "g-head" }, el.round, el.timer),
    el.status,
    el.oppCards,
    el.board,
    el.myCards,
    el.arrange,
    rulesBox("카드 진격", [
      "판 5×6, 각자 왕 1개와 졸 3개. 말 종류와 상관없이 공개된 카드대로 움직입니다.",
      "라운드 시작 전 카드 5장의 순서를 비밀로 정합니다(3분).",
      "첫 카드를 동시에 공개하고, 선공부터 번갈아 공개된 카드로 말 하나를 움직인 뒤 다음 카드를 공개합니다.",
      "첫 묶음은 선공 5장, 후공 4장. 묶음을 다 쓰면 바로 5장을 다시 배열합니다.",
      "상대 왕을 잡거나, 내 왕이 상대 왕의 시작 칸(점선 원)에 도착하면 라운드 승리.",
      "양측 합계 60수가 지나면 남은 말이 많은 쪽 승리, 같으면 다시 합니다. 3판 2선승.",
      "한 수당 90초. 넘기면 가능한 수 중 하나를 무작위로 둡니다.",
    ])
  );

  // 판 칸 만들기. 내 말이 아래에 오도록 돌려서 보여 준다.
  const cellEls = [];
  for (let vr = 0; vr < H; vr++) {
    for (let vc = 0; vc < W; vc++) {
      const r = me === "host" ? H - 1 - vr : vr;
      const c = me === "host" ? vc : W - 1 - vc;
      const idx = r * W + c;
      const cell = h("button", { class: "cell5", "data-idx": idx, onclick: () => clickCell(idx) });
      cellEls[idx] = cell;
      el.board.append(cell);
    }
  }

  function myTurnToMove() {
    const g = current;
    return g && g.phase === "play" && g.turn === me && !g.needReveal[me] && g.revealed[me];
  }

  function clickCell(idx) {
    const g = current;
    if (!myTurnToMove()) return;
    const piece = g.board[idx];
    if (piece && piece.o === me) {
      selected = selected === idx ? null : idx;
      drawBoard();
      return;
    }
    if (selected !== null && targets(g.board, selected, g.revealed[me]).includes(idx)) {
      const from = selected;
      selected = null;
      ctx.act("m" + enc(from) + enc(idx));
    }
  }

  function drawBoard() {
    const g = current;
    const goals = { [KING_START[me]]: "goal-mine", [KING_START[opp]]: "goal-target" };
    const canMove = myTurnToMove();
    const tgs = canMove && selected !== null ? targets(g.board, selected, g.revealed[me]) : [];
    g.board.forEach((p, idx) => {
      const cell = cellEls[idx];
      cell.className = "cell5";
      if (goals[idx]) cell.classList.add(goals[idx]);
      if (tgs.includes(idx)) cell.classList.add("target");
      if (g.lastMove && (g.lastMove.from === idx || g.lastMove.to === idx)) cell.classList.add("last");
      cell.textContent = "";
      let label = "칸 " + (cellRow(idx) + 1) + "-" + (cellCol(idx) + 1);
      if (p) {
        const disc = h("span", { class: "disc " + (p.o === me ? "mine" : "theirs") + (p.k ? " king" : "") + (idx === selected ? " selected" : "") });
        if (p.k) disc.append(h("span", { class: "crown", "aria-hidden": "true" }, "♚"));
        cell.append(disc);
        label += ": " + (p.o === me ? "내 " : "상대 ") + (p.k ? "왕" : "졸");
      }
      cell.setAttribute("aria-label", label);
      cell.disabled = !canMove;
    });
  }

  function chips(list, extraFor) {
    if (!list.length) return h("span", { class: "muted" }, "없음");
    return h("span", { class: "chips" }, list.map((c, i) => h("span", { class: "chip " + (extraFor ? extraFor(c, i) : "") }, CARD_INFO[c].name)));
  }

  function drawHands() {
    const g = current;
    // 상대: 쓴 카드와 공개 카드만 보인다
    const oppRevealed = g.revealed[opp];
    el.oppCards.replaceChildren(
      h("div", { class: "hand-label opp" }, "상대"),
      oppRevealed ? cardView(oppRevealed, "revealed theirs") : h("div", { class: "card-mini empty" }, g.phase === "arrange" ? "준비 중" : "공개 전"),
      h(
        "div",
        { class: "hand-info" },
        h("div", {}, "이번 묶음 쓴 카드 ", chips(g.used[opp])),
        h("div", { class: "muted" }, "남은 후보: " + remainingCandidates(g, opp).map((c) => CARD_INFO[c].name).join(", ")),
        h("div", { class: "muted" }, "남은 말 " + countPieces(g.board, opp) + "개")
      )
    );
    // 나: 공개 카드 + 내 비밀 순서
    const order = getOrder(ctx, orderKey(g, me));
    const myRevealed = g.revealed[me];
    el.myCards.replaceChildren(
      h("div", { class: "hand-label me" }, "나"),
      myRevealed ? cardView(myRevealed, "revealed mine") : h("div", { class: "card-mini empty" }, g.phase === "arrange" ? "준비 중" : "공개 전"),
      h(
        "div",
        { class: "hand-info" },
        h("div", {}, "내 순서 ", order
          ? chips(order.slice(0, g.bundleSize[me]), (c, i) => (i < g.used[me].length ? "used" : c === myRevealed && i === g.used[me].length ? "now" : ""))
          : h("span", { class: "muted" }, "아직 정하지 않음")),
        h("div", { class: "muted" }, "남은 말 " + countPieces(g.board, me) + "개 · 합계 " + g.moves + "/60수")
      )
    );
  }

  // ---------- 카드 순서 정하기 (끌어다 놓기 또는 탭) ----------
  function drawArrange(show) {
    el.arrange.hidden = !show;
    if (!show) return;
    const slotRow = h("div", { class: "slots" });
    slots.forEach((card, i) => {
      slotRow.append(
        h("div", { class: "slot" + (card ? " filled" : ""), "data-slot": i },
          h("span", { class: "slot-no" }, i + 1 + "번"),
          card ? cardView(card) : h("span", { class: "muted" }, "빈칸"))
      );
    });
    const pool = h("div", { class: "pool" });
    for (const c of CARD_IDS) if (!slots.includes(c)) pool.append(h("div", { class: "pool-item", "data-pool": c }, cardView(c)));
    const done = slots.every(Boolean);
    const g = current;
    const midTurn = g.phase === "play";
    el.arrange.replaceChildren(
      h("h3", {}, midTurn ? "묶음을 다 썼습니다. 5장을 다시 배열하세요" : "카드 순서를 정하세요 (비밀)"),
      h("p", { class: "muted small" }, "카드를 칸으로 끌어다 놓거나 탭하세요. 놓인 카드를 탭하거나 밖으로 끌면 취소, 칸끼리 끌면 자리가 바뀝니다."),
      slotRow,
      pool,
      h("div", { class: "row" },
        h("button", { class: "btn btn-ghost", onclick: () => { slots = [null, null, null, null, null]; drawArrange(true); } }, "다시 고르기"),
        h("button", { class: "btn btn-gold", disabled: !done, onclick: confirmArrange }, midTurn ? "확정하고 첫 카드 공개" : "순서 확정"))
    );
  }

  function confirmArrange() {
    const g = current;
    if (!slots.every(Boolean)) return;
    const key = orderKey(g, me);
    saveOrder(ctx, key, slots.slice());
    if (g.phase === "arrange") ctx.act("k");
    else ctx.act("r" + slots[0]);
  }

  function placeCard(card, slotIndex) {
    const prev = slots.indexOf(card);
    if (prev >= 0) slots[prev] = null;
    slots[slotIndex] = card;
  }

  // 끌기 처리 (손가락·마우스 공통)
  let drag = null;
  el.arrange.addEventListener("pointerdown", (e) => {
    const src = e.target.closest("[data-pool], .slot.filled");
    if (!src) return;
    const card = src.dataset.pool || slots[Number(src.dataset.slot)];
    drag = { card, fromSlot: src.dataset.slot !== undefined ? Number(src.dataset.slot) : null, x: e.clientX, y: e.clientY, ghost: null, id: e.pointerId };
    el.arrange.setPointerCapture(e.pointerId);
  });
  el.arrange.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.ghost && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) {
      drag.ghost = cardView(drag.card, "ghost");
      document.body.append(drag.ghost);
    }
    if (drag.ghost) {
      drag.ghost.style.left = e.clientX + "px";
      drag.ghost.style.top = e.clientY + "px";
    }
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (d.ghost) {
      d.ghost.remove();
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const slotEl = under && under.closest("[data-slot]");
      if (slotEl) {
        const to = Number(slotEl.dataset.slot);
        if (d.fromSlot !== null) [slots[d.fromSlot], slots[to]] = [slots[to], slots[d.fromSlot]];
        else placeCard(d.card, to);
      } else if (d.fromSlot !== null) {
        slots[d.fromSlot] = null; // 밖으로 끌어내면 취소
      }
    } else if (e.type === "pointerup") {
      // 탭
      if (d.fromSlot !== null) slots[d.fromSlot] = null;
      else {
        const empty = slots.indexOf(null);
        if (empty >= 0) placeCard(d.card, empty);
      }
    }
    drawArrange(true);
  };
  el.arrange.addEventListener("pointerup", endDrag);
  el.arrange.addEventListener("pointercancel", endDrag);

  function statusText(g) {
    if (g.phase === "arrange") {
      if (!g.ready[me]) return "카드 순서를 정하세요.";
      if (!g.ready[opp]) return "상대가 카드 순서를 정하는 중입니다.";
      return "첫 카드를 공개합니다…";
    }
    const first = g.first === me ? "내가 선공" : "상대가 선공";
    if (g.needReveal[me]) return bundleDone(g, me) ? "5장을 다시 배열하세요." : "다음 카드를 공개합니다…";
    if (g.needReveal[opp]) return bundleDone(g, opp) ? "상대가 카드를 다시 배열하는 중입니다." : "상대 카드 공개를 기다립니다.";
    if (g.turn === me) return first + " · 내 차례: 움직일 내 말을 누르세요.";
    return first + " · 상대 차례입니다.";
  }

  return {
    update(m) {
      const g = m.card;
      current = g;
      el.round.textContent = "1국 카드 진격 · " + g.round + "라운드 · 나 " + g.wins[me] + " : " + g.wins[opp] + " 상대";
      el.status.textContent = statusText(g);
      if (selected !== null && (!myTurnToMove() || !g.board[selected] || g.board[selected].o !== me)) selected = null;
      drawBoard();
      drawHands();
      const needArrange = (g.phase === "arrange" && !g.ready[me]) || (g.phase === "play" && g.needReveal[me] && bundleDone(g, me));
      const key = needArrange ? orderKey(g, me) + g.phase : null;
      if (key !== arrangeKey) {
        slots = [null, null, null, null, null];
        arrangeKey = key;
      }
      drawArrange(needArrange);
    },
    tick(sec) {
      setTimer(el.timer, sec);
    },
  };
}
