// 화면 공통 도구

export const TEAM = { host: "파랑 팀", guest: "빨강 팀" };

// 작은 요소 만들기 도우미: h("div", {class: "x"}, "글자", 자식...)
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") el.className = value;
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "text") el.textContent = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

// "나" 또는 "상대"
export function who(ctx, role) {
  return role === ctx.role ? "나" : "상대";
}

export function whoTeam(ctx, role) {
  return (role === ctx.role ? "나" : "상대") + "(" + TEAM[role] + ")";
}

export function formatTime(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

// 남은 시간 표시 (sec이 null이면 숨김)
export function setTimer(el, sec) {
  if (sec === null || sec === undefined) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.textContent = "남은 시간 " + formatTime(sec);
  el.classList.toggle("urgent", sec <= 15);
}

// 규칙 요약 (접고 펼치기)
export function rulesBox(title, lines) {
  return h("details", { class: "rules" }, h("summary", {}, title + " 규칙 요약"), h("ul", {}, lines.map((l) => h("li", {}, l))));
}
