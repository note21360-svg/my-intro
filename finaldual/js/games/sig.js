// 3국 넘버 시그널 규칙 (PRD 5.5). 화면과 상관없는 순수한 규칙만 담는다.
//
// 기록에 쓰는 행동:
//   c<해시64>        수식을 정했다는 약속 (수식+소금의 SHA-256). 수식 자체는 숨긴다
//   q<9글자> / q-    이번 회차 추측 / 시간 안에 못 냄
//   a<9글자> / a-    상대 추측에 대한 신호 (g초록 y노랑 r빨강) / 신호 없음
//   v<수식>:<소금>   게임이 끝난 뒤 내 수식 공개 (약속과 맞는지 검증)
// 수식 기호는 기록에서 * / 로 쓰고 화면에서는 × ÷ 로 보여 준다.

import { bad, other, randomInt } from "../lib/util.js";
import { sha256 } from "../lib/sha256.js";

export const LEN = 9;
export const DIGITS = "0123456789";
export const OPS = "+-*/^=";
export const ALL_GREEN = "g".repeat(LEN);
const MAX_EXPONENT = 2000n; // 너무 큰 거듭제곱은 계산하지 않는다

export const pretty = (eq) => eq.replace(/\*/g, "×").replace(/\//g, "÷").replace(/-/g, "−");

// ---------- 분수 계산 ----------
function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a;
}
function frac(n, d = 1n) {
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}
const add = (x, y) => frac(x.n * y.d + y.n * x.d, x.d * y.d);
const sub = (x, y) => frac(x.n * y.d - y.n * x.d, x.d * y.d);
const mul = (x, y) => frac(x.n * y.n, x.d * y.d);
const div = (x, y) => frac(x.n * y.d, x.d * y.n);
const same = (x, y) => x.n === y.n && x.d === y.d;
const show = (x) => {
  const t = x.d === 1n ? x.n.toString() : x.n + "/" + x.d;
  return t.length > 24 ? t.slice(0, 20) + "…" : t;
};

class EqError extends Error {}

// 숫자와 기호 목록으로 한쪽 변을 계산한다
function evalSide(tokens) {
  // 1) ^ 먼저, 오른쪽부터: 숫자 ^ 숫자 ^ 숫자 → 숫자 ^ (숫자 ^ 숫자)
  const terms = []; // [수, 기호, 수, 기호 ...] (^ 처리 후)
  let i = 0;
  while (i < tokens.length) {
    let j = i;
    while (j + 2 < tokens.length && tokens[j + 1] === "^") j += 2;
    let value = BigInt(tokens[j]);
    for (let k = j - 2; k >= i; k -= 2) {
      const base = BigInt(tokens[k]);
      if (base === 0n && value === 0n) throw new EqError("0^0은 쓸 수 없습니다.");
      if (value > MAX_EXPONENT) throw new EqError("거듭제곱 수가 너무 큽니다.");
      value = base ** value;
    }
    terms.push(frac(value));
    if (j + 1 < tokens.length) terms.push(tokens[j + 1]);
    i = j + 2;
  }
  // 2) × ÷ 왼쪽부터
  const sums = [terms[0]];
  for (let k = 1; k < terms.length; k += 2) {
    const op = terms[k];
    const v = terms[k + 1];
    if (op === "*") sums[sums.length - 1] = mul(sums[sums.length - 1], v);
    else if (op === "/") {
      if (v.n === 0n) throw new EqError("0으로 나눌 수 없습니다.");
      sums[sums.length - 1] = div(sums[sums.length - 1], v);
    } else sums.push(op, v);
  }
  // 3) + − 왼쪽부터
  let result = sums[0];
  for (let k = 1; k < sums.length; k += 2) {
    result = sums[k] === "+" ? add(result, sums[k + 1]) : sub(result, sums[k + 1]);
  }
  return result;
}

// 수식이 규칙에 맞고 수학적으로 참인지 검사한다. { ok, msg }
export function checkEquation(eq) {
  if (typeof eq !== "string" || eq.length !== LEN) return { ok: false, msg: LEN + "칸을 모두 채워 주세요." };
  for (const ch of eq) if (!DIGITS.includes(ch) && !OPS.includes(ch)) return { ok: false, msg: "쓸 수 없는 글자가 있습니다." };
  if (!DIGITS.includes(eq[0]) || !DIGITS.includes(eq[LEN - 1])) return { ok: false, msg: "처음과 끝 칸은 숫자여야 합니다." };
  for (let i = 1; i < LEN; i++) {
    if (OPS.includes(eq[i]) && OPS.includes(eq[i - 1])) return { ok: false, msg: "기호끼리 붙을 수 없습니다." };
  }
  if (eq.split("=").length !== 2) return { ok: false, msg: "=는 정확히 하나여야 합니다." };
  const tokens = eq.match(/[0-9]+|[-+*/^=]/g);
  for (const t of tokens) {
    if (t.length > 1 && t[0] === "0") return { ok: false, msg: "여러 자리 수는 0으로 시작할 수 없습니다." };
  }
  const eqAt = tokens.indexOf("=");
  try {
    const left = evalSide(tokens.slice(0, eqAt));
    const right = evalSide(tokens.slice(eqAt + 1));
    if (!same(left, right)) {
      return { ok: false, msg: "양변이 다릅니다 (왼쪽 " + show(left) + ", 오른쪽 " + show(right) + ")" };
    }
  } catch (err) {
    if (err instanceof EqError) return { ok: false, msg: err.message };
    throw err;
  }
  return { ok: true, msg: "맞는 수식입니다." };
}

// 워들 방식 신호: 초록을 먼저 매기고, 남은 개수만큼만 노랑
export function signalFor(secret, guess) {
  const result = new Array(LEN).fill("r");
  const left = {};
  for (let i = 0; i < LEN; i++) {
    if (guess[i] === secret[i]) result[i] = "g";
    else left[secret[i]] = (left[secret[i]] || 0) + 1;
  }
  for (let i = 0; i < LEN; i++) {
    if (result[i] === "g") continue;
    if (left[guess[i]] > 0) {
      result[i] = "y";
      left[guess[i]] -= 1;
    }
  }
  return result.join("");
}

export function commitHash(eq, salt) {
  return sha256(eq + ":" + salt);
}

// 시간 초과 때 대신 만들어 주는 수식 (예: 57+68=125)
export function randomEquation() {
  const a = 50 + randomInt(50);
  const b = 50 + randomInt(50);
  return a + "+" + b + "=" + (a + b);
}

function newAttempt(g) {
  g.phase = "make";
  g.commits = { host: null, guest: null };
  g.turnNo = 1;
  g.guesses = { host: [], guest: [] };
  g.received = { host: [], guest: [] }; // received[역할] = 그 역할의 추측에 대해 받은 신호
  g.reveals = { host: null, guest: null };
  g.tie = false;
}

export function newSigGame() {
  const g = { attempt: 1, winner: null, attempts: [] };
  newAttempt(g);
  return g;
}

export function applySig(g, role, a, events) {
  const kind = a[0];
  const opp = other(role);

  if (kind === "c") {
    if (!/^c[0-9a-f]{64}$/.test(a)) bad("넘버 시그널: 약속 기록 형식 오류");
    if (g.phase !== "make" || g.commits[role]) return false;
    g.commits[role] = a.slice(1);
    if (g.commits.host && g.commits.guest) g.phase = "guess";
    return true;
  }

  if (kind === "q") {
    const guess = a.slice(1);
    if (guess !== "-" && !new RegExp("^[0-9+\\-*/^=]{" + LEN + "}$").test(guess)) bad("넘버 시그널: 추측 형식 오류");
    if (g.phase !== "guess" || g.guesses[role].length !== g.turnNo - 1) return false;
    g.guesses[role].push(guess);
    return true;
  }

  if (kind === "a") {
    const sig = a.slice(1);
    if (g.phase !== "guess") return false;
    // 신호는 내 추측을 낸 뒤, 상대 추측이 나온 뒤에만 보낼 수 있다
    if (g.guesses[role].length !== g.turnNo || g.guesses[opp].length !== g.turnNo) return false;
    if (g.received[opp].length !== g.turnNo - 1) return false;
    const oppGuess = g.guesses[opp][g.turnNo - 1];
    if (oppGuess === "-" ? sig !== "-" : !/^[gyr]{9}$/.test(sig)) bad("넘버 시그널: 신호 형식 오류");
    g.received[opp].push(sig);
    if (g.received.host.length === g.turnNo && g.received.guest.length === g.turnNo) resolveTurn(g, events);
    return true;
  }

  if (kind === "v") {
    const m = /^v([0-9+\-*/^=]{9}):([0-9a-f]{8,64})$/.exec(a);
    if (!m) bad("넘버 시그널: 공개 기록 형식 오류");
    if (g.phase !== "reveal" || g.reveals[role]) return false;
    const [, eq, salt] = m;
    // 검증: 약속과 같은 수식인지, 맞는 수식인지, 보낸 신호가 모두 이 수식과 맞는지
    const promised = commitHash(eq, salt) === g.commits[role];
    const valid = checkEquation(eq).ok;
    const honest = g.received[opp].every((sig, i) => {
      const guess = g.guesses[opp][i];
      return guess === "-" ? sig === "-" : sig === signalFor(eq, guess);
    });
    g.reveals[role] = { eq, verified: promised && valid && honest };
    if (g.reveals.host && g.reveals.guest) {
      g.attempts.push({ attempt: g.attempt, tie: g.tie, reveals: { ...g.reveals }, turns: g.turnNo });
      events.push({ type: "sigReveal", attempt: g.attempt, reveals: { ...g.reveals } });
      if (g.tie) {
        g.attempt += 1;
        newAttempt(g);
      } else {
        g.phase = "over";
      }
    }
    return true;
  }

  bad("넘버 시그널: 알 수 없는 기록 " + a);
}

function resolveTurn(g, events) {
  const hostWin = g.received.host[g.turnNo - 1] === ALL_GREEN;
  const guestWin = g.received.guest[g.turnNo - 1] === ALL_GREEN;
  if (hostWin && guestWin) {
    g.tie = true;
    g.phase = "reveal";
    events.push({ type: "sigTie", attempt: g.attempt, turnNo: g.turnNo });
  } else if (hostWin || guestWin) {
    g.winner = hostWin ? "host" : "guest";
    g.phase = "reveal";
    g.winTurn = g.turnNo;
  } else {
    g.turnNo += 1;
  }
}
