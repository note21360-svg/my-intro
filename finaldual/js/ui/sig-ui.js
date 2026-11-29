// 3국 넘버 시그널 화면

import { LEN, checkEquation, signalFor, commitHash, randomEquation, pretty } from "../games/sig.js";
import { randomHex } from "../lib/util.js";
import { h, setTimer, rulesBox } from "./common.js";

const MAKE_SEC = 300;
const GUESS_SEC = 300;
const KEYS = ["7", "8", "9", "/", "4", "5", "6", "*", "1", "2", "3", "-", "0", "^", "=", "+"];

// ---------- 비밀 수식 (이 기기에만 저장) ----------
function getSecret(ctx, attempt) {
  const s = ctx.secret("sig");
  return s && s.attempt === attempt ? s : null;
}
function commitNew(ctx, g, eq) {
  const salt = randomHex(16);
  ctx.setSecret("sig", { attempt: g.attempt, eq, salt });
  return "c" + commitHash(eq, salt);
}

export function auto(m, ctx) {
  const g = m.sig;
  const me = ctx.role;
  const opp = ctx.opp;
  const secret = getSecret(ctx, g.attempt);
  if (g.phase === "guess" && secret) {
    // 둘 다 추측을 냈으면 상대 추측에 대한 신호를 계산해 보낸다 (내 추측을 낸 뒤에만)
    if (g.guesses[me].length === g.turnNo && g.guesses[opp].length === g.turnNo && g.received[opp].length < g.turnNo) {
      const guess = g.guesses[opp][g.turnNo - 1];
      return "a" + (guess === "-" ? "-" : signalFor(secret.eq, guess));
    }
  }
  if (g.phase === "reveal" && !g.reveals[me] && secret) return "v" + secret.eq + ":" + secret.salt;
  return null;
}

export function duty(m, ctx) {
  const g = m.sig;
  const me = ctx.role;
  if (g.phase === "make" && !g.commits[me]) {
    return { key: "sig-" + g.attempt + "-make", limit: MAKE_SEC, timeout: () => [commitNew(ctx, g, randomEquation())] };
  }
  if (g.phase === "guess" && g.guesses[me].length < g.turnNo) {
    return { key: "sig-" + g.attempt + "-t" + g.turnNo, limit: GUESS_SEC, timeout: () => ["q-"] };
  }
  return null;
}

function tiles(text, signal) {
  const row = h("div", { class: "tiles" });
  for (let i = 0; i < LEN; i++) {
    const ch = text && text !== "-" ? text[i] || "" : "";
    row.append(h("span", { class: "tile" + (signal && signal !== "-" ? " s-" + signal[i] : "") }, ch ? pretty(ch) : ""));
  }
  return row;
}

export function mount(root, ctx) {
  const me = ctx.role;
  const opp = ctx.opp;
  let current = null;
  let input = "";
  let inputKey = null;

  const el = {
    title: h("div", { class: "g-title" }),
    timer: h("div", { class: "timer", hidden: true }),
    status: h("p", { class: "g-status" }),
    mine: h("p", { class: "my-eq" }),
    history: h("div", { class: "sig-history" }),
    input: h("div", { class: "sig-input" }),
    msg: h("p", { class: "muted small", role: "status" }),
    keypad: h("div", { class: "keypad" }),
    actions: h("div", { class: "row actions" }),
    reveal: h("div", { class: "sig-reveal" }),
  };
  root.append(
    h("div", { class: "g-head" }, el.title, el.timer),
    el.status,
    el.mine,
    el.history,
    el.input,
    el.msg,
    el.keypad,
    el.actions,
    el.reveal,
    rulesBox("넘버 시그널", [
      "숫자 0–9와 + − × ÷ ^ = 로 9칸짜리 맞는 수식을 만듭니다(5분). 같은 글자를 여러 번 써도 됩니다.",
      "기호끼리 붙을 수 없고, 처음과 끝은 숫자, =는 하나, 여러 자리 수는 0으로 시작할 수 없습니다.",
      "계산 순서: ^ 먼저(오른쪽부터) → × ÷ → + −. 분수 결과 인정, 0으로 나누기와 0^0 금지.",
      "회차마다 상대 수식을 추측합니다(5분). 둘 다 내면 동시에 공개됩니다. 추측은 맞는 수식이 아니어도 됩니다.",
      "초록: 자리까지 맞음 · 노랑: 수식에 있지만 다른 자리 · 빨강: 수식에 없음 (중복은 워들 방식).",
      "먼저 맞히면 승리. 같은 회차에 둘 다 맞히면 새 수식으로 다시 합니다.",
      "끝나면 서로의 수식을 공개하고, 받은 신호가 모두 그 수식과 맞는지 검증합니다.",
    ])
  );

  // 키패드
  for (const k of KEYS) {
    el.keypad.append(h("button", { class: "key", "data-key": k, onclick: () => press(k) }, pretty(k)));
  }
  el.keypad.append(h("button", { class: "key key-wide", onclick: () => press("back") }, "⌫ 지우기"));

  function canType() {
    const g = current;
    if (!g) return false;
    if (g.phase === "make") return !g.commits[me];
    if (g.phase === "guess") return g.guesses[me].length < g.turnNo;
    return false;
  }

  function press(k) {
    if (!canType()) return;
    if (k === "back") input = input.slice(0, -1);
    else if (input.length < LEN) input += k;
    render();
  }

  function submit() {
    const g = current;
    if (g.phase === "make") {
      const check = checkEquation(input);
      if (!check.ok) return;
      const a = commitNew(ctx, g, input);
      input = "";
      ctx.act(a);
    } else if (g.phase === "guess" && input.length === LEN) {
      const a = "q" + input;
      input = "";
      ctx.act(a);
    }
  }

  // 받은 신호로 키 색칠: 초록 > 노랑 > 빨강. 빨강만 받은 키는 회색에 줄
  function colorKeys(g) {
    const best = {};
    const rank = { g: 3, y: 2, r: 1 };
    g.guesses[me].forEach((guess, t) => {
      const sig = g.received[me][t];
      if (!sig || sig === "-" || guess === "-") return;
      for (let i = 0; i < LEN; i++) {
        const ch = guess[i];
        if (!best[ch] || rank[sig[i]] > rank[best[ch]]) best[ch] = sig[i];
      }
    });
    for (const key of el.keypad.querySelectorAll("[data-key]")) {
      const s = best[key.dataset.key];
      key.className = "key" + (s === "g" ? " k-g" : s === "y" ? " k-y" : s === "r" ? " k-none" : "");
    }
  }

  function render() {
    const g = current;
    const secret = getSecret(ctx, g.attempt);
    el.mine.textContent = secret && g.commits[me] ? "내 수식: " + pretty(secret.eq) : "";

    // 지난 회차 기록
    const rows = [];
    const turns = Math.max(g.guesses[me].length, g.guesses[opp].length);
    for (let t = 0; t < turns; t++) {
      const bothIn = g.guesses[me].length > t && g.guesses[opp].length > t;
      if (!bothIn) continue; // 둘 다 내야 동시에 공개
      rows.push(
        h("div", { class: "sig-row" },
          h("span", { class: "turn-no" }, t + 1 + "회"),
          h("div", { class: "sig-col" }, h("small", {}, "내 추측"), g.guesses[me][t] === "-" ? h("small", { class: "muted" }, "시간 초과") : tiles(g.guesses[me][t], g.received[me][t])),
          h("div", { class: "sig-col" }, h("small", {}, "상대 추측"), g.guesses[opp][t] === "-" ? h("small", { class: "muted" }, "시간 초과") : tiles(g.guesses[opp][t], g.received[opp][t])))
      );
    }
    el.history.replaceChildren(...rows);

    const typing = canType();
    el.input.hidden = !typing;
    el.keypad.hidden = !typing;
    el.input.replaceChildren(tiles(input.padEnd(LEN, " ").trimEnd(), null));
    let buttons = [];
    if (typing) {
      if (g.phase === "make") {
        const check = input.length === LEN ? checkEquation(input) : null;
        el.msg.textContent = check ? check.msg : "9칸을 채우면 바로 검사합니다.";
        el.msg.classList.toggle("bad", !!check && !check.ok);
        buttons = [h("button", { class: "btn btn-gold btn-wide", disabled: !check || !check.ok, onclick: submit }, "이 수식으로 정하기")];
      } else {
        el.msg.textContent = "추측은 맞는 수식이 아니어도 됩니다.";
        el.msg.classList.remove("bad");
        buttons = [h("button", { class: "btn btn-blue btn-wide", disabled: input.length !== LEN, onclick: submit }, g.turnNo + "회차 추측 내기")];
      }
      colorKeys(g);
    } else {
      el.msg.textContent = "";
    }
    el.actions.replaceChildren(...buttons);

    // 공개와 검증
    const done = g.attempts.filter((x) => x.reveals.host && x.reveals.guest);
    const blocks = done.map((x) =>
      h("div", { class: "reveal-box" },
        h("h3", {}, (done.length > 1 ? x.attempt + "번째 경기 " : "") + "수식 공개" + (x.tie ? " (동시 정답 → 재경기)" : "")),
        revealLine("내 수식", x.reveals[me]),
        revealLine("상대 수식", x.reveals[opp]))
    );
    if (g.phase === "reveal" || (g.phase === "over" && !done.length)) {
      blocks.push(h("p", { class: "muted" }, g.reveals[opp] ? "" : "상대 수식 공개를 기다리는 중입니다."));
    }
    el.reveal.replaceChildren(...blocks);
  }

  function revealLine(label, r) {
    return h("p", { class: "reveal-line" },
      label + ": ", h("b", {}, pretty(r.eq)), " ",
      h("span", { class: "badge " + (r.verified ? "ok" : "bad") }, r.verified ? "검증 완료" : "불일치"));
  }

  function statusText(g) {
    if (g.phase === "make") return g.commits[me] ? "상대가 수식을 만드는 중입니다." : (g.attempt > 1 ? "재경기! " : "") + "상대가 맞힐 9칸 수식을 만드세요.";
    if (g.phase === "guess") {
      if (g.guesses[me].length < g.turnNo) return g.turnNo + "회차: 상대 수식을 추측하세요.";
      if (g.guesses[opp].length < g.turnNo) return "상대 추측을 기다립니다. 둘 다 내면 동시에 공개됩니다.";
      return "신호를 주고받는 중입니다…";
    }
    if (g.phase === "reveal") return g.tie ? "둘 다 맞혔습니다! 수식을 공개하고 새 수식으로 다시 합니다." : "경기가 끝났습니다. 수식을 공개합니다.";
    return "경기가 끝났습니다.";
  }

  return {
    update(m) {
      const g = m.sig;
      current = g;
      el.title.textContent = "3국 넘버 시그널" + (g.attempt > 1 ? " · 재경기 " + (g.attempt - 1) : "") + (g.phase === "guess" ? " · " + g.turnNo + "회차" : "");
      el.status.textContent = statusText(g);
      const key = g.attempt + g.phase + g.turnNo;
      if (key !== inputKey) {
        inputKey = key;
        input = "";
      }
      render();
    },
    tick(sec) {
      setTimer(el.timer, sec);
    },
  };
}
