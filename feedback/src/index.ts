// The trace report Worker: accepts POST /reports from the viewer and stores each report in D1.
// The checks run cheapest first (docs/feedback-plan.md §1, "The request, check by check"). There is no read endpoint.

import { reporterHash } from "./reporter";
import { validate } from "./validate";

export type Verify = (token: string, ip: string, secret: string) =>
  Promise<{ success: boolean; hostname?: string; action?: string }>;

const MAX_BODY = 2048;

export default {
  fetch: (request, env) => handle(request, env),
} satisfies ExportedHandler<Env>;

export async function handle(request: Request, env: Env, verify: Verify = siteverify): Promise<Response> {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = env.ALLOWED_ORIGINS.split(",").map((o) => o.trim()).includes(origin);
  const reply = (status: number, body?: object) => respond(status, body, allowed ? origin : null);
  try {
    if (new URL(request.url).pathname !== "/reports") return reply(404, { error: "not_found" });
    if (request.method !== "POST" && request.method !== "OPTIONS") return reply(405, { error: "method" });
    if (!allowed) return reply(403, { error: "origin" });
    if (request.method === "OPTIONS") return preflight(origin);

    const type = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
    if (type !== "application/json") return reply(415, { error: "content_type" });
    const text = await readCapped(request, MAX_BODY);
    if (text === null) return reply(413, { error: "too_large" });
    let body: unknown;
    try { body = JSON.parse(text); } catch { return reply(400, { error: "invalid_json" }); }
    const result = validate(body);
    if ("error" in result) return reply(400, result);
    const report = result.report;

    const ip = request.headers.get("CF-Connecting-IP") ?? "";
    const reporter = await reporterHash(ip, env.REPORTER_SALT);
    if (!(await env.LIMITER.limit({ key: reporter })).success) return reply(429, { error: "rate_limit" });

    let check;
    try { check = await verify(report.token, ip, env.TURNSTILE_SECRET); }
    catch { return reply(503, { error: "turnstile_unavailable" }); }
    if (!check.success || check.hostname !== env.EXPECTED_HOSTNAME || (check.action ?? "") !== env.EXPECTED_ACTION) {
      return reply(403, { error: "turnstile" });
    }

    const recent = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM reports WHERE created_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 day')",
    ).first<number>("n");
    if ((recent ?? 0) >= Number(env.DAILY_CAP)) return reply(503, { error: "daily_cap" });

    // A repeat report of the same trace by the same reporter is dropped, and still answered 201,
    // so the response doesn't reveal what's stored.
    await env.DB.prepare(
      `INSERT INTO reports (trace_id, reasons, comment, scene_id, data_version, app_version, reporter)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (trace_id, reporter) DO NOTHING`,
    ).bind(report.trace_id, JSON.stringify(report.reasons), report.comment, report.scene_id, report.data_version,
      report.app_version, reporter).run();
    return reply(201, { ok: true });
  } catch (error) {
    console.error(error); // visible in `wrangler tail`; the client gets no detail
    return reply(500, { error: "internal" });
  }
}

export async function siteverify(token: string, ip: string, secret: string) {
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret, response: token, remoteip: ip }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`siteverify ${response.status}`);
  return response.json<{ success: boolean; hostname?: string; action?: string }>();
}

function respond(status: number, body: object | undefined, origin: string | null): Response {
  const headers = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", Vary: "Origin" });
  if (origin) headers.set("Access-Control-Allow-Origin", origin);
  if (body) headers.set("Content-Type", "application/json");
  return new Response(body ? JSON.stringify(body) : null, { status, headers });
}

function preflight(origin: string): Response {
  const response = respond(204, undefined, origin);
  response.headers.set("Access-Control-Allow-Methods", "POST");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type");
  response.headers.set("Access-Control-Max-Age", "86400");
  return response;
}

// The body as text, or null if it's over `max` bytes. Reads the stream rather than trusting Content-Length.
async function readCapped(request: Request, max: number): Promise<string | null> {
  if (Number(request.headers.get("Content-Length") ?? 0) > max) return null;
  if (!request.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > max) return null;
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}
