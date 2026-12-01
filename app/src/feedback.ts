// Reporting a problem with a trace to the feedback Worker (docs/feedback-plan.md §2; the Worker is in feedback/).
// The form is shown only when both build variables are set, so builds without them behave as before.

export const FEEDBACK_URL: string = import.meta.env.VITE_FEEDBACK_URL || "";
export const TURNSTILE_SITEKEY: string = import.meta.env.VITE_TURNSTILE_SITEKEY || "";
export const APP_VERSION: string = import.meta.env.VITE_APP_COMMIT || "dev";
export const FEEDBACK_ENABLED = Boolean(FEEDBACK_URL && TURNSTILE_SITEKEY);

// In the form's order. The codes must match the Worker's list (feedback/src/validate.ts; checked by a test).
export const REASONS = [
  { code: "offset", label: "Offset: the trace is shifted (translated) from the terminus" },
  { code: "fjord_wall_deviation", label: "Deviates at the fjord wall" },
  { code: "short_of_fjord_wall", label: "Doesn't reach the fjord wall" },
  { code: "past_glacier_edge", label: "Extends past the glacier's edge (onto rock or a neighbouring glacier)" },
  { code: "cloud", label: "Terminus obscured by cloud" },
  { code: "melange", label: "Terminus obscured by mélange" },
  { code: "image_mismatch", label: "The image doesn't match the trace (wrong scene or misaligned image)" },
  { code: "other", label: "Something else (please describe)" },
];

export const PRIVACY_NOTE = "Sent to our server on Cloudflare. We store your report and a one-way code made from your " +
  "IP address, nothing else.";

/** What's wrong with the form as filled in, or null if it can be sent. The Worker checks the same rules. */
export function reportProblem(reasons: string[], comment: string): string | null {
  if (!reasons.length) return "Choose at least one problem.";
  if (reasons.includes("other") && !comment.trim()) return "Describe the problem in the comment.";
  if (comment.trim().length > 500) return "The comment is limited to 500 characters.";
  return null;
}

export function reportBody(o: { traceId: string; reasons: string[]; comment: string; sceneId: string | undefined;
                                dataVersion: string; appVersion: string; token: string }) {
  const comment = o.comment.trim();
  return {
    trace_id: o.traceId,
    reasons: REASONS.map((r) => r.code).filter((code) => o.reasons.includes(code)),
    ...(comment ? { comment } : {}),
    ...(o.sceneId ? { scene_id: o.sceneId } : {}),
    data_version: o.dataVersion,
    app_version: o.appVersion,
    token: o.token,
  };
}

export async function sendReport(url: string, body: ReturnType<typeof reportBody>): Promise<"ok" | "rate_limit" | "error"> {
  try {
    const response = await fetch(`${url}/reports`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    return response.ok ? "ok" : response.status === 429 ? "rate_limit" : "error";
  } catch {
    return "error"; // offline, blocked, or the Worker unreachable
  }
}

// --- Turnstile, Cloudflare's check that a person is sending the report. Loaded only when the form is first opened.

export type Turnstile = {
  render(container: HTMLElement, options: { sitekey: string; action: string; callback: (token: string) => void;
    "expired-callback": () => void; "error-callback": () => void }): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
};

let loading: Promise<Turnstile> | undefined;

export function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = Object.assign(document.createElement("script"), {
      src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async: true,
    });
    script.onload = () => resolve((window as unknown as { turnstile: Turnstile }).turnstile);
    script.onerror = () => { script.remove(); loading = undefined; reject(new Error("Turnstile didn't load")); };
    document.head.append(script);
  });
  return loading;
}
