// "Report a problem with this trace": a small form under the scene details (docs/feedback-plan.md §2).
import { APP_VERSION, FEEDBACK_URL, loadTurnstile, PRIVACY_NOTE, REASONS, reportBody, reportProblem, sendReport,
         TURNSTILE_SITEKEY, type Turnstile } from "../feedback";
import { el } from "./common";

const reported = new Set<string>(); // traces reported during this visit

/** The report box. `show` is called on every panel update, with the selected trace and the scene on the map. */
export function reportForm(dataVersion: string) {
  let traceId: string | undefined, sceneId: string | undefined;
  let turnstile: Turnstile | undefined, widget: string | undefined, token: string | undefined;

  const open = el("button", { type: "button", className: "report-open", onclick: () => openForm() },
    "Report a problem with this trace");
  const boxes = REASONS.map((r) => el("label", {}, el("input", { type: "checkbox", value: r.code }), r.label));
  const comment = el("textarea", { maxLength: 500, rows: 3 });
  const counter = el("span", { className: "counter" }, "0 / 500");
  comment.oninput = () => { counter.textContent = `${comment.value.length} / 500`; };
  const check = el("div", { className: "turnstile" });
  const send = el("button", { type: "submit" }, "Send report");
  const status = el("p", { className: "status", role: "status" });
  const form = el("form", { className: "report-form", hidden: true },
    el("fieldset", {}, el("legend", {}, "What's wrong with this trace?"), ...boxes),
    el("label", { className: "comment" }, "Comment (needed for “Something else”)", comment, counter),
    check,
    el("div", { className: "report-buttons" }, send, el("button", { type: "button", onclick: () => closeForm() }, "Cancel")),
    el("p", { className: "hint" }, PRIVACY_NOTE));
  form.onsubmit = (e) => { e.preventDefault(); submit(); };
  const element = el("section", { className: "report" }, open, form, status);

  async function openForm() {
    open.hidden = true;
    form.hidden = false;
    status.textContent = "";
    boxes[0].querySelector("input")!.focus();
    try {
      turnstile ??= await loadTurnstile();
      if (form.hidden || widget) return; // closed while loading, or already shown
      widget = turnstile.render(check, {
        sitekey: TURNSTILE_SITEKEY, action: "report",
        callback: (t) => { token = t; },
        "expired-callback": () => { token = undefined; },
        "error-callback": () => { token = undefined; },
      });
    } catch {
      status.textContent = "Couldn't load the check that stops spam, so the report can't be sent. Please try again later.";
    }
  }

  function closeForm(focus = true) {
    if (widget) turnstile!.remove(widget);
    widget = token = undefined;
    form.hidden = true;
    form.reset();
    counter.textContent = "0 / 500";
    send.disabled = false;
    open.hidden = false;
    if (focus) open.focus();
  }

  async function submit() {
    const reasons = boxes.map((b) => b.querySelector("input")!).filter((b) => b.checked).map((b) => b.value);
    const problem = reportProblem(reasons, comment.value);
    if (problem) return void (status.textContent = problem);
    if (!token) return void (status.textContent = "Please wait for the check above to finish, then send again.");
    const id = traceId!;
    send.disabled = true;
    status.textContent = "Sending…";
    const result = await sendReport(FEEDBACK_URL, reportBody({ traceId: id, reasons, comment: comment.value, sceneId,
      dataVersion, appVersion: APP_VERSION, token }));
    if (id !== traceId) return; // another trace was selected meanwhile; that cleared the form
    if (result === "ok") {
      reported.add(id);
      closeForm();
      markReported();
      status.textContent = "Thanks, your report was recorded.";
      return;
    }
    status.textContent = result === "rate_limit"
      ? "Too many reports in a short time. Please wait a minute and send again."
      : "Couldn't send the report. Please try again later.";
    send.disabled = false;
    token = undefined; // a token works once
    if (widget) turnstile!.reset(widget);
  }

  function markReported() {
    const done = reported.has(traceId!);
    open.disabled = done;
    open.textContent = done ? "Reported: thank you" : "Report a problem with this trace";
  }

  function show(trace: string | undefined, scene: string | undefined) {
    sceneId = scene;
    if (trace === traceId) return;
    traceId = trace;
    element.hidden = !trace;
    if (!form.hidden) closeForm(false);
    status.textContent = "";
    markReported();
  }

  return { element, show };
}
