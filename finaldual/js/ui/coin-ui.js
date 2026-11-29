// 흑백 코인 화면 (PRD 5.2). 방장이 흑/백 중 하나를 고르면, 공유 시드로 정해진 윗면과 비교해 선공을 정한다.

import { GAME_NAMES } from "../match.js";
import { h } from "./common.js";

export function auto() {
  return null;
}
export function duty() {
  return null;
}

export function mount(root, ctx) {
  const title = h("div", { class: "g-title" });
  const text = h("p", { class: "g-status" });
  const buttons = h("div", { class: "coin-row" });
  root.append(title, text, buttons);
  return {
    update(m) {
      title.textContent = m.game + "국 " + GAME_NAMES[m.game] + " · 선공 정하기";
      buttons.replaceChildren();
      if (ctx.role === "host") {
        text.textContent = ctx.guestJoined()
          ? "흑과 백 중 하나를 고르세요. 코인 윗면이 고른 색이면 내가 선공입니다."
          : "친구가 들어오면 코인 색을 고를 수 있습니다.";
        for (const [code, name] of [["b", "흑"], ["w", "백"]]) {
          buttons.append(
            h("button", { class: "coin coin-" + code, disabled: !ctx.guestJoined(), onclick: () => ctx.act("c" + code) },
              h("span", {}, name))
          );
        }
      } else {
        text.textContent = "방장이 코인 색을 고르는 중입니다. 코인 윗면이 방장이 고른 색이면 방장이 선공입니다.";
      }
    },
    tick() {},
  };
}
