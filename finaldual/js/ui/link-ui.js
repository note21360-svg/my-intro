// 2국 색실 잇기 화면

import {
  N, COLORS, MIN_PATH, countColor, colorsWithSupply, placeCount, checkPaths, encodePaths,
  encCell, neighbors, solve,
} from "../games/link.js";
import { h, who, whoTeam, setTimer, rulesBox } from "./common.js";

const PLACE_SEC = 180;
const PROVE_SEC = 300;

// 색 14가지 (글자로도 구분할 수 있다)
export const PALETTE = {
  A: "#ef4444", B: "#f97316", C: "#facc15", D: "#84cc16", E: "#22c55e", F: "#14b8a6", G: "#06b6d4",
  H: "#60a5fa", I: "#818cf8", J: "#c084fc", K: "#f472b6", L: "#f5f5f4", X: "#b45309", Y: "#94a3b8",
};
const DARK_TEXT = new Set(["C", "D", "L", "G", "E", "Y"]);

export function auto() {
  return null;
}

export function duty(m, ctx) {
  const g = m.link;
  const me = ctx.role;
  if (g.phase === "place" && g.turn === me) {
    return { key: "link-" + g.round + "-p" + g.placements, limit: PLACE_SEC, timeout: () => ["t"] };
  }
  if (g.phase === "prove" && g.prover === me) {
    return { key: "link-" + g.round + "-prove", limit: PROVE_SEC, timeout: () => ["g"] };
  }
  return null;
}

// 판 하나 그리기 (구슬 + 길). 정적인 작은 판에도 쓴다.
function drawBoardInto(boardEl, svg, cells, paths, opts = {}) {
  const cellEls = boardEl.querySelectorAll(".cell7");
  cells.forEach((color, i) => {
    const cell = cellEls[i];
    cell.className = "cell7";
    cell.textContent = "";
    if (opts.pending && opts.pending.some((p) => p.cell === i)) {
      const p = opts.pending.find((x) => x.cell === i);
      cell.append(marble(p.color, "pending"));
    } else if (color) {
      cell.append(marble(color, opts.lastPlaced && opts.lastPlaced.includes(i) ? "new" : ""));
    }
    cell.setAttribute("aria-label", "칸 " + (Math.floor(i / N) + 1) + "-" + ((i % N) + 1) + (color ? ": " + color + " 구슬" : ""));
  });
  // 짝 없이 이은 길의 끝에는 흐린 구슬을 보여 준다
  for (const [color, path] of Object.entries(paths || {})) {
    const end = path[path.length - 1];
    if (!cells[end] && path.length > 1) cellEls[end].append(marble(color, "ghost"));
  }
  svg.replaceChildren();
  for (const [color, path] of Object.entries(paths || {})) {
    const pts = path.map((i) => ((i % N) + 0.5) + "," + (Math.floor(i / N) + 0.5)).join(" ");
    const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    line.setAttribute("points", pts);
    line.setAttribute("stroke", PALETTE[color]);
    svg.append(line);
  }
}

function marble(color, extra) {
  return h("span", { class: "marble " + (extra || "") + (DARK_TEXT.has(color) ? " dark" : ""), style: "--c:" + PALETTE[color] }, color);
}

function makeBoard(label) {
  const board = h("div", { class: "board7", role: "grid", "aria-label": label });
  for (let i = 0; i < N * N; i++) board.append(h("div", { class: "cell7", "data-idx": i }));
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 " + N + " " + N);
  svg.setAttribute("class", "paths");
  board.append(svg);
  return { board, svg };
}

export function mount(root, ctx) {
  const me = ctx.role;
  const opp = ctx.opp;
  let current = null;
  let picked = null;       // 고른 색
  let pending = [];        // 놓으려고 고른 구슬 [{color, cell}]
  let paths = {};          // 증명 중 그린 길
  let drawing = null;      // 지금 그리는 길 {color, cells, target}
  let modeKey = null;
  const solved = {};       // 라운드별 정답 찾기 결과 (화면용)

  const main = makeBoard("색실 잇기 판");
  const el = {
    title: h("div", { class: "g-title" }),
    timer: h("div", { class: "timer", hidden: true }),
    status: h("p", { class: "g-status" }),
    palette: h("div", { class: "palette" }),
    actions: h("div", { class: "row actions" }),
    note: h("p", { class: "muted small" }),
    last: h("div", { class: "last-round" }),
  };
  root.append(
    h("div", { class: "g-head" }, el.title, el.timer),
    el.status,
    main.board,
    el.palette,
    el.actions,
    el.note,
    el.last,
    rulesBox("색실 잇기", [
      "판 7×7, 구슬 14색 × 2개. 같은 색 두 구슬을 상하좌우로 잇는 길은 구슬 칸 포함 6칸 이상이어야 합니다.",
      "길은 다른 구슬이나 다른 길을 지날 수 없습니다. 하나만 놓인 색은 짝을 놓아 이을 수 있어야 합니다.",
      "선공은 첫 차례에 1개, 이후 매 차례 서로 다른 색 2개를 놓습니다.",
      "놓는 대신 불가능 선언을 하면, 직전에 놓은 사람이 5분 안에 모든 색을 이어 증명해야 합니다.",
      "증명 성공이면 증명자 1점, 실패·포기면 선언자 1점. 3점 먼저 얻으면 승리.",
      "차례당 3분, 넘기면 그 라운드를 집니다. 2라운드부터는 직전 패자가 선·후를 고릅니다.",
      "증명: 구슬에서 끌어 길을 그립니다. 짝 없는 색은 6칸째 이후 빈칸에서 손을 떼면 짝이 놓입니다. 이은 구슬을 탭하면 길이 지워집니다.",
    ])
  );

  // ---------- 놓기 ----------
  function clickCellPlace(i) {
    const g = current;
    const at = pending.findIndex((p) => p.cell === i);
    if (at >= 0) {
      pending.splice(at, 1); // 놓으려던 구슬을 다시 누르면 취소
    } else if (picked && g.cells[i] === null) {
      const need = placeCount(g);
      if (pending.some((p) => p.color === picked)) pending = pending.filter((p) => p.color !== picked);
      if (pending.length >= need) pending.shift();
      pending.push({ color: picked, cell: i });
      picked = null;
    }
    render();
  }

  // ---------- 증명: 끌어서 길 그리기 ----------
  function cellAt(e) {
    const rect = main.board.getBoundingClientRect();
    const c = Math.floor(((e.clientX - rect.left) / rect.width) * N);
    const r = Math.floor(((e.clientY - rect.top) / rect.height) * N);
    if (r < 0 || r >= N || c < 0 || c >= N) return -1;
    return r * N + c;
  }
  function usedByPaths(exceptColor) {
    const used = new Set();
    for (const [c, p] of Object.entries(paths)) if (c !== exceptColor) p.forEach((x) => used.add(x));
    return used;
  }
  main.board.addEventListener("pointerdown", (e) => {
    const g = current;
    if (!g) return;
    const i = cellAt(e);
    if (i < 0) return;
    if (g.phase === "place" && g.turn === me) {
      clickCellPlace(i);
      return;
    }
    if (!(g.phase === "prove" && g.prover === me)) return;
    const color = g.cells[i];
    // 이미 이은 색의 구슬이나 길 끝을 누르면 그 길을 지운다
    const owner = Object.keys(paths).find((c) => paths[c][0] === i || paths[c][paths[c].length - 1] === i);
    if (owner) {
      drawing = { color: owner, cells: null, erase: true, id: e.pointerId };
      return;
    }
    if (!color) return;
    const marbles = g.cells.map((c, k) => (c === color ? k : -1)).filter((k) => k >= 0);
    drawing = { color, cells: [i], target: marbles.length === 2 ? marbles.find((k) => k !== i) : null, id: e.pointerId };
    main.board.setPointerCapture(e.pointerId);
    render();
  });
  main.board.addEventListener("pointermove", (e) => {
    if (!drawing || drawing.erase || e.pointerId !== drawing.id) return;
    const g = current;
    const i = cellAt(e);
    const cells = drawing.cells;
    const last = cells[cells.length - 1];
    if (i < 0 || i === last) return;
    if (cells.length >= 2 && i === cells[cells.length - 2]) {
      cells.pop(); // 되돌아가면 지운다
    } else if (neighbors(last).includes(i) && !cells.includes(i) && last !== drawing.target) {
      const used = usedByPaths(drawing.color);
      if (used.has(i)) return;
      if (i === drawing.target || g.cells[i] === null) cells.push(i);
    } else return;
    render();
  });
  const finishDraw = (e) => {
    if (!drawing || e.pointerId !== drawing.id) return;
    const d = drawing;
    drawing = null;
    const g = current;
    if (d.erase) {
      delete paths[d.color];
    } else {
      const end = d.cells[d.cells.length - 1];
      const ok = d.cells.length >= MIN_PATH && (d.target !== null ? end === d.target : g.cells[end] === null);
      if (ok) paths[d.color] = d.cells;
      else if (d.cells.length > 1) flash(d.target !== null ? "짝 구슬까지 " + MIN_PATH + "칸 이상으로 이어야 합니다." : MIN_PATH + "칸째 이후 빈칸에서 손을 떼세요.");
    }
    render();
  };
  main.board.addEventListener("pointerup", finishDraw);
  main.board.addEventListener("pointercancel", finishDraw);

  let flashTimer = null;
  function flash(text) {
    el.note.textContent = text;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => render(), 2500);
  }

  // ---------- 그리기 ----------
  function render() {
    const g = current;
    if (!g) return;
    const placing = g.phase === "place" && g.turn === me;
    const proving = g.phase === "prove" && g.prover === me;
    const shownPaths = proving ? { ...paths, ...(drawing && drawing.cells ? { [drawing.color]: drawing.cells } : {}) } : {};
    drawBoardInto(main.board, main.svg, g.cells, shownPaths, { pending: placing ? pending : [], lastPlaced: g.lastPlaced });
    main.board.classList.toggle("drawing", proving);

    // 색 고르기
    el.palette.hidden = !placing;
    if (placing) {
      el.palette.replaceChildren(
        ...COLORS.map((c) => {
          const left = 2 - countColor(g.cells, c) - (pending.some((p) => p.color === c) ? 1 : 0);
          return h("button", {
            class: "pal" + (picked === c ? " on" : "") + (DARK_TEXT.has(c) ? " dark" : ""),
            style: "--c:" + PALETTE[c],
            disabled: left <= 0 && !pending.some((p) => p.color === c),
            "aria-label": c + " 색, 남은 구슬 " + left + "개",
            onclick: () => { picked = picked === c ? null : c; render(); },
          }, h("b", {}, c), h("small", {}, "×" + Math.max(0, left)));
        })
      );
    }

    // 버튼
    const buttons = [];
    if (placing) {
      const need = placeCount(g);
      if (need > 0) {
        buttons.push(h("button", { class: "btn btn-ghost", onclick: () => { pending = []; picked = null; render(); } }, "다시 고르기"));
        buttons.push(h("button", {
          class: "btn btn-blue", disabled: pending.length !== need,
          onclick: () => {
            const a = "p" + pending.map((p) => p.color + encCell(p.cell)).join("");
            pending = [];
            ctx.act(a);
          },
        }, "놓기 (" + pending.length + "/" + need + ")"));
      }
      buttons.push(h("button", {
        class: "btn btn-red", disabled: !g.lastPlacer,
        onclick: () => { if (confirm("불가능 선언을 할까요? 상대가 5분 안에 모든 색을 이어야 합니다.")) ctx.act("d"); },
      }, "불가능 선언"));
    }
    if (proving) {
      const problem = checkPaths(g.cells, paths);
      buttons.push(h("button", { class: "btn btn-ghost", onclick: () => { if (confirm("증명을 포기할까요? 상대가 1점을 얻습니다.")) ctx.act("g"); } }, "포기"));
      buttons.push(h("button", { class: "btn btn-gold", disabled: !!problem, onclick: () => ctx.act("s" + encodePaths(paths)) }, "증명 제출"));
      if (!flashTimer || !el.note.textContent) el.note.textContent = problem ? "남은 일: " + problem : "모든 색을 이었습니다. 제출하세요.";
    }
    if (g.phase === "choose" && g.chooser === me) {
      buttons.push(h("button", { class: "btn btn-blue", onclick: () => ctx.act("f1") }, "내가 선공"));
      buttons.push(h("button", { class: "btn btn-ghost", onclick: () => ctx.act("f2") }, "내가 후공"));
    }
    el.actions.replaceChildren(...buttons);
    if (!proving) el.note.textContent = placing ? "색을 고른 뒤 빈칸을 누르세요. 놓으려던 구슬을 다시 누르면 취소됩니다." : "";
  }

  function statusText(g) {
    if (g.phase === "choose") return g.chooser === me ? "지난 라운드를 졌습니다. 선공과 후공 중 고르세요." : "상대가 선·후를 고르는 중입니다.";
    if (g.phase === "prove") {
      return g.prover === me
        ? "상대가 불가능을 선언했습니다. 5분 안에 모든 색을 이어 증명하세요."
        : "불가능을 선언했습니다. 상대가 증명하는 중입니다.";
    }
    const left = COLORS.reduce((n, c) => n + 2 - countColor(g.cells, c), 0);
    if (g.turn === me) {
      const need = placeCount(g);
      return need === 0 ? "구슬이 다 떨어졌습니다. 불가능 선언만 할 수 있습니다." : "내 차례: 서로 다른 색 " + need + "개를 놓거나 불가능을 선언하세요. (남은 구슬 " + left + "개)";
    }
    return "상대 차례입니다. (남은 구슬 " + left + "개)";
  }

  // 지난 라운드 결과: 증명한 길 또는 컴퓨터가 찾은 정답 길
  function drawLastRound(g) {
    const rec = g.rounds[g.rounds.length - 1];
    if (!rec) {
      el.last.replaceChildren();
      return;
    }
    let text;
    let showPaths = {};
    if (rec.reason === "proved") {
      text = whoTeam(ctx, rec.prover) + "의 증명 성공";
      showPaths = rec.paths;
    } else if (rec.reason === "timeout") {
      text = whoTeam(ctx, rec.winner === me ? opp : me) + " 시간 초과";
    } else {
      if (!solved[rec.round]) solved[rec.round] = solve(rec.cells, 2500);
      const s = solved[rec.round];
      text = whoTeam(ctx, rec.prover) + " 증명 실패 · " +
        (s.status === "found" ? "사실은 이을 수 있었다 (아래는 컴퓨터가 찾은 길)" : s.status === "impossible" ? "실제로 불가능했다" : "컴퓨터도 시간 안에 판단하지 못했습니다");
      if (s.status === "found") showPaths = s.paths;
    }
    const mini = makeBoard("지난 라운드 판");
    mini.board.classList.add("mini");
    drawBoardInto(mini.board, mini.svg, rec.cells, showPaths);
    el.last.replaceChildren(h("h3", {}, rec.round + "라운드 결과: " + who(ctx, rec.winner) + " 1점"), h("p", { class: "muted small" }, text), mini.board);
  }

  return {
    update(m) {
      const g = m.link;
      current = g;
      el.title.textContent = "2국 색실 잇기 · " + g.round + "라운드 · 나 " + g.points[me] + " : " + g.points[opp] + " 상대";
      el.status.textContent = statusText(g);
      const key = g.round + g.phase + g.placements + g.turn;
      if (key !== modeKey) {
        modeKey = key;
        pending = [];
        picked = null;
        if (g.phase !== "prove") paths = {};
      }
      render();
      drawLastRound(g);
    },
    tick(sec) {
      setTimer(el.timer, sec);
    },
  };
}
