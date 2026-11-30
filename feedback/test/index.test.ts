import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle, siteverify, type Verify } from "../src/index";
import { reporterHash } from "../src/reporter";

const ORIGIN = "https://autotermlab.github.io";
const URL_ = "https://autoterm-feedback.bandicoots.net/reports";
const IP = "203.0.113.7";
const report = {
  trace_id: "GID278_19850610_L5",
  reasons: ["cloud", "offset"],
  comment: "Cloud over the north half",
  scene_id: "LT05_008011_19850610",
  data_version: "v1",
  app_version: "6fad2d3",
  token: "XXXX.DUMMY.TOKEN.XXXX",
};

const pass: Verify = async () => ({ success: true, hostname: "autotermlab.github.io", action: "report" });

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request(URL_, {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": IP, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

// The real local rate limiter counts across tests, so tests use one that always allows; the 429 path has its own test.
const allow = { limit: async () => ({ success: true }) };
const base = { ...env, LIMITER: allow } as unknown as Env;
const withEnv = (overrides: Partial<Env>) => ({ ...base, ...overrides }) as Env;
const rows = async () => (await env.DB.prepare("SELECT * FROM reports").all()).results;

beforeEach(async () => { await env.DB.prepare("DELETE FROM reports").run(); }); // storage persists between tests
afterEach(() => vi.restoreAllMocks());

describe("routing", () => {
  it("answers only /reports", async () => {
    expect((await handle(new Request("https://x/", { headers: { Origin: ORIGIN } }), base, pass)).status).toBe(404);
    expect((await handle(new Request("https://x/reports", { headers: { Origin: ORIGIN } }), base, pass)).status).toBe(405);
  });

  it("is wired up as the Worker's fetch handler", async () => {
    expect((await SELF.fetch("https://x/")).status).toBe(404);
  });
});

describe("origin and CORS", () => {
  it("rejects other origins and requests without one, with no CORS header", async () => {
    for (const origin of ["https://evil.example", "http://localhost:5173", ""]) {
      const response = await handle(post(report, { Origin: origin }), base, pass);
      expect(response.status).toBe(403);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
    expect(await rows()).toHaveLength(0);
  });

  it("answers the preflight for the allowed origin only", async () => {
    const preflight = (origin: string) => new Request(URL_, { method: "OPTIONS", headers: { Origin: origin } });
    const ok = await handle(preflight(ORIGIN), base, pass);
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(ok.headers.get("Access-Control-Allow-Methods")).toBe("POST");
    expect(ok.headers.get("Access-Control-Allow-Headers")).toBe("Content-Type");
    expect(ok.headers.get("Vary")).toBe("Origin");
    const bad = await handle(preflight("https://evil.example"), base, pass);
    expect(bad.status).toBe(403);
    expect(bad.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("allows each origin in a comma-separated list", async () => {
    const two = withEnv({ ALLOWED_ORIGINS: `${ORIGIN}, http://localhost:5173` });
    expect((await handle(post(report, { Origin: "http://localhost:5173" }), two, pass)).status).toBe(201);
  });
});

describe("body", () => {
  it("needs JSON", async () => {
    expect((await handle(post(report, { "Content-Type": "text/plain" }), base, pass)).status).toBe(415);
    expect((await handle(post(report, { "Content-Type": "application/json; charset=utf-8" }), base, pass)).status).toBe(201);
  });

  it("refuses more than 2,048 bytes, with or without an honest Content-Length", async () => {
    const big = { ...report, comment: "x".repeat(3000) };
    expect((await handle(post(big), base, pass)).status).toBe(413);
    const bytes = new TextEncoder().encode(JSON.stringify(big));
    const stream = new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } });
    const request = new Request(URL_, {
      method: "POST", body: stream, headers: { Origin: ORIGIN, "Content-Type": "application/json" },
    });
    expect(request.headers.get("Content-Length")).toBeNull();
    expect((await handle(request, base, pass)).status).toBe(413);
  });

  it("returns a fixed error code for bad JSON and bad fields", async () => {
    const badJson = await handle(post("{not json"), base, pass);
    expect(badJson.status).toBe(400);
    expect(await badJson.json()).toEqual({ error: "invalid_json" });
    const badField = await handle(post({ ...report, reasons: ["bogus"] }), base, pass);
    expect(badField.status).toBe(400);
    expect(await badField.json()).toEqual({ error: "invalid_reasons" });
  });
});

describe("abuse limits", () => {
  it("returns 429 when the rate limit is hit, keyed by the reporter hash", async () => {
    const keys: string[] = [];
    const LIMITER = { limit: async ({ key }: { key: string }) => { keys.push(key); return { success: false }; } };
    const response = await handle(post(report), withEnv({ LIMITER } as Partial<Env>), pass);
    expect(response.status).toBe(429);
    expect(keys).toEqual([await reporterHash(IP, "test-salt")]);
    expect(await rows()).toHaveLength(0);
  });

  it("checks the Turnstile token with the client IP and the secret", async () => {
    const calls: unknown[][] = [];
    const verify: Verify = async (...args) => { calls.push(args); return pass(...args); };
    await handle(post(report), base, verify);
    expect(calls).toEqual([[report.token, IP, "test-secret"]]);
  });

  it("rejects a failed token, the wrong hostname or the wrong action", async () => {
    for (const result of [{ success: false }, { success: true, hostname: "evil.example", action: "report" },
      { success: true, hostname: "autotermlab.github.io", action: "login" }]) {
      const response = await handle(post(report), base, async () => result);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "turnstile" });
    }
    expect(await rows()).toHaveLength(0);
  });

  it("accepts a token without an action when the expected action is empty (Turnstile test keys, local only)", async () => {
    const testKeys = withEnv({ EXPECTED_HOSTNAME: "example.com", EXPECTED_ACTION: "" });
    const answer = async () => ({ success: true, hostname: "example.com" });
    expect((await handle(post(report), testKeys, answer)).status).toBe(201);
    expect((await handle(post(report), base, answer)).status).toBe(403);
  });

  it("returns 503 when Turnstile can't be reached", async () => {
    const response = await handle(post(report), base, async () => { throw new Error("timeout"); });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "turnstile_unavailable" });
  });

  it("stops at the daily cap", async () => {
    const capped = withEnv({ DAILY_CAP: "1" });
    expect((await handle(post(report), capped, pass)).status).toBe(201);
    const response = await handle(post({ ...report, trace_id: "GID278_19850611_L5" }), capped, pass);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "daily_cap" });
    expect(await rows()).toHaveLength(1);
  });
});

describe("storing", () => {
  it("stores a good report with the reporter hash and no IP", async () => {
    const response = await handle(post(report), base, pass);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ok: true });
    const [row] = await rows();
    expect(row).toMatchObject({
      trace_id: report.trace_id, reasons: '["offset","cloud"]', comment: report.comment, scene_id: report.scene_id,
      data_version: "v1", app_version: "6fad2d3", reporter: await reporterHash(IP, "test-salt"),
    });
    expect(row.created_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    expect(JSON.stringify(row)).not.toContain(IP);
    expect(JSON.stringify(row)).not.toContain(report.token);
  });

  it("keeps one row when the same reporter reports a trace again, and still answers 201", async () => {
    expect((await handle(post(report), base, pass)).status).toBe(201);
    expect((await handle(post({ ...report, reasons: ["melange"] }), base, pass)).status).toBe(201);
    expect(await rows()).toHaveLength(1);
    expect((await handle(post(report, { "CF-Connecting-IP": "198.51.100.1" }), base, pass)).status).toBe(201);
    expect(await rows()).toHaveLength(2);
  });

  it("stores hostile text as plain text", async () => {
    const comment = "'); DROP TABLE reports; -- <script>alert(1)</script>";
    expect((await handle(post({ ...report, comment }), base, pass)).status).toBe(201);
    expect((await rows())[0].comment).toBe(comment);
  });
});

describe("responses", () => {
  it("are never cached and carry CORS for the allowed origin", async () => {
    for (const response of [await handle(post(report), base, pass), await handle(post("{"), base, pass)]) {
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
      expect(response.headers.get("Vary")).toBe("Origin");
    }
  });

  it("hide the detail of unexpected errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const DB = { prepare: () => { throw new Error("secret detail"); } };
    const response = await handle(post(report), withEnv({ DB } as unknown as Partial<Env>), pass);
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('{"error":"internal"}');
  });
});

describe("siteverify", () => {
  it("posts the token, secret and IP to Turnstile and returns its answer", async () => {
    const answer = { success: true, hostname: "autotermlab.github.io", action: "report" };
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(answer));
    expect(await siteverify("tok", IP, "sec")).toEqual(answer);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(init?.method).toBe("POST");
    expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({ secret: "sec", response: "tok", remoteip: IP });
  });

  it("throws when Turnstile answers with an error status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 500 }));
    await expect(siteverify("tok", IP, "sec")).rejects.toThrow();
  });
});
