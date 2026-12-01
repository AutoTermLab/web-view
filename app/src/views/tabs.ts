// Tabs: a row of buttons above one panel at a time (the WAI-ARIA tabs pattern: ← → move between the tabs).
import { el } from "./common";

export function tabs(name: string, items: [label: string | Node, content: Node[]][]): HTMLElement {
  const buttons = items.map(([label], i) => el("button", { type: "button", role: "tab", id: `${name}-tab-${i}`,
                                                          onclick: () => show(i) }, label));
  const panels = items.map(([, content], i) => el("div", { role: "tabpanel", id: `${name}-panel-${i}`, className: "tab-panel" },
                                                 ...content));
  buttons.forEach((b, i) => {
    b.setAttribute("aria-controls", panels[i].id);
    panels[i].setAttribute("aria-labelledby", b.id);
  });
  const list = el("div", { role: "tablist", className: "tabs" }, ...buttons);
  list.onkeydown = (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation(); // the view's own ← → step through the traces
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    show((i + (e.key === "ArrowLeft" ? -1 : 1) + items.length) % items.length);
    buttons[current].focus();
  };

  let current = 0;
  function show(i: number) {
    current = i;
    buttons.forEach((b, j) => {
      b.setAttribute("aria-selected", String(j === i));
      b.tabIndex = j === i ? 0 : -1;
      panels[j].hidden = j !== i;
    });
  }
  show(0);
  return el("div", { className: `tab-box ${name}` }, list, ...panels);
}
