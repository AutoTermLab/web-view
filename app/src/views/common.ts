// Small DOM helpers shared by the views.
import { CONTACT_NAME, contactEmail } from "../contact";
import { PAPER_URL } from "../download";

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** Replace `root` with a message and a retry button. */
export function showError(root: HTMLElement, error: unknown, retry: () => void) {
  console.error(error);
  root.replaceChildren(el("div", { className: "message" },
    el("p", {}, `Could not load the data: ${error instanceof Error ? error.message : String(error)}`),
    el("button", { onclick: retry }, "Retry")));
}

/** Who to write to: the developer for the website (see ../contact.ts for why the address is built here), the dataset's
 *  authors for the data and the research. */
export function contact(): HTMLElement {
  const email = contactEmail();
  return el("address", { className: "contact" },
    el("p", {}, "This website:", el("br"), `${CONTACT_NAME} (developer)`, el("br"), el("a", { href: `mailto:${email}` }, email)),
    el("p", {}, "The data and research:", el("br"),
      el("a", { href: PAPER_URL, target: "_blank", rel: "noopener" }, "Zhang et al., 2023")));
}
