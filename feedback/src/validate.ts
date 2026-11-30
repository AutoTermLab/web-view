// Checks a report body field by field (docs/feedback-plan.md §1, "Body and validation rules").

// In the form's order. Codes are only ever added, never renamed, so stored reports stay countable.
// The same list is in app/src/feedback.ts.
export const REASONS = ["offset", "fjord_wall_deviation", "short_of_fjord_wall", "past_glacier_edge",
  "cloud", "melange", "image_mismatch", "other"] as const;

export type Report = {
  trace_id: string;
  reasons: string[];
  comment: string | null;
  scene_id: string | null;
  data_version: string;
  app_version: string;
  token: string;
};

const FIELDS = ["trace_id", "reasons", "comment", "scene_id", "data_version", "app_version", "token"];
const TRACE_ID = /^GID\d{1,3}[a-z]?_\d{8}_(L5|L7|L8|S1|S2)(_\d{1,2})?$/;
const SCENE_ID = /^[A-Za-z0-9_]{1,100}$/;
const DATA_VERSION = /^v\d{1,3}$/;
const APP_VERSION = /^([0-9a-f]{7,40}|dev)$/;
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/; // every control character except newline

const matches = (value: unknown, pattern: RegExp): value is string => typeof value === "string" && pattern.test(value);

export function validate(body: unknown): { report: Report } | { error: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { error: "invalid_body" };
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some((key) => !FIELDS.includes(key))) return { error: "unknown_field" };

  if (!matches(b.trace_id, TRACE_ID)) return { error: "invalid_trace_id" };

  const reasons = b.reasons;
  if (!Array.isArray(reasons) || reasons.length === 0 || new Set(reasons).size !== reasons.length
    || !reasons.every((r) => (REASONS as readonly unknown[]).includes(r))) return { error: "invalid_reasons" };

  let comment: string | null = null;
  if (b.comment !== undefined && b.comment !== null) {
    if (typeof b.comment !== "string") return { error: "invalid_comment" };
    comment = b.comment.trim() || null;
    if (comment && (comment.length > 500 || CONTROL.test(comment))) return { error: "invalid_comment" };
  }
  if (reasons.includes("other") && !comment) return { error: "invalid_comment" };

  const scene_id = b.scene_id ?? null;
  if (scene_id !== null && !matches(scene_id, SCENE_ID)) return { error: "invalid_scene_id" };
  if (!matches(b.data_version, DATA_VERSION)) return { error: "invalid_data_version" };
  if (!matches(b.app_version, APP_VERSION)) return { error: "invalid_app_version" };
  if (typeof b.token !== "string" || b.token.length === 0 || b.token.length > 2048) return { error: "invalid_token" };

  return {
    report: {
      trace_id: b.trace_id,
      reasons: REASONS.filter((r) => reasons.includes(r)),
      comment,
      scene_id,
      data_version: b.data_version,
      app_version: b.app_version,
      token: b.token,
    },
  };
}
