// 우승 화면

import { h, TEAM, who } from "./common.js";
import { pretty } from "../games/sig.js";

export function auto() {
  return null;
}
export function duty() {
  return null;
}

const TROPHY = `<svg viewBox="0 0 120 120" aria-hidden="true" class="trophy">
  <defs><linearGradient id="tg" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff1c2"/><stop offset=".5" stop-color="#e3b75b"/><stop offset="1" stop-color="#9a6b1f"/></linearGradient></defs>
  <path d="M34 14h52v26c0 16-11.6 29-26 29S34 56 34 40z" fill="url(#tg)"/>
  <path d="M34 22H18c0 16 8 24 18 26M86 22h16c0 16-8 24-18 26" fill="none" stroke="#e3b75b" stroke-width="6"/>
  <rect x="53" y="68" width="14" height="18" fill="#c99a3e"/>
  <rect x="38" y="86" width="44" height="10" rx="3" fill="url(#tg)"/>
  <rect x="30" y="96" width="60" height="12" rx="3" fill="#7a5418"/>
</svg>`;

export function mount(root, ctx) {
  const box = h("div", { class: "champion" });
  root.append(box);
  return {
    update(m) {
      const champ = m.champion;
      const mine = champ === ctx.role;
      const trophy = h("div", { class: "trophy-wrap" });
      trophy.innerHTML = TROPHY;
      const records = m.history.map((x) => {
        const [hs, gs] = x.detail.includes(":") ? x.detail.split(":") : [null, null];
        const score = hs === null ? x.detail : (ctx.role === "host" ? hs + " : " + gs : gs + " : " + hs) + " (나 : 상대)";
        return h("li", {}, h("b", {}, x.game + "국 " + x.name), " — " + who(ctx, x.winner) + " 승리 · " + score);
      });
      const verify = [];
      if (m.sig) {
        const last = m.sig.reveals;
        for (const role of [ctx.role, ctx.opp]) {
          const r = last[role];
          verify.push(h("li", {}, (role === ctx.role ? "내" : "상대") + " 수식: ",
            r ? h("span", {}, h("b", {}, pretty(r.eq)), " ", h("span", { class: "badge " + (r.verified ? "ok" : "bad") }, r.verified ? "검증 완료" : "불일치")) : "공개 대기 중"));
        }
      }
      const parts = [
        trophy,
        h("p", { class: "champ-kicker" }, "TRIPLE DUEL CHAMPION"),
        h("h2", { class: "champ-title" }, "트리플 듀얼 챔피언"),
        h("p", { class: "champ-who " + (champ === "host" ? "blue" : "red") }, TEAM[champ] + (mine ? " (나)" : " (상대)")),
        h("p", { class: "muted" }, mine ? "축하합니다! 두 게임을 먼저 이겼습니다." : "아쉽네요. 다음엔 꼭 이겨 보세요."),
        h("h3", {}, "경기 기록"),
        h("ul", { class: "records" }, records),
        verify.length ? h("h3", {}, "넘버 시그널 검증") : null,
        verify.length ? h("ul", { class: "records" }, verify) : null,
      ];
      box.replaceChildren(...parts.filter(Boolean)); // 빈 자리(null)는 빼고 넣는다
    },
    tick() {},
  };
}
