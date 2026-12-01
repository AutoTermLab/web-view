import { afterEach, describe, expect, it, vi } from "vitest";
import { REASONS as WORKER_REASONS } from "../../feedback/src/validate";
import { REASONS, reportBody, reportProblem, sendReport } from "./feedback";

const trace = "GID262_20130818_L8_2";

afterEach(() => vi.unstubAllGlobals());

describe("REASONS", () => {
  it("has the Worker's codes, in the same order", () => {
    expect(REASONS.map((r) => r.code)).toEqual([...WORKER_REASONS]);
  });
});

describe("reportProblem", () => {
  it("needs at least one reason", () => {
    expect(reportProblem([], "")).toBe("Choose at least one problem.");
    expect(reportProblem(["cloud"], "")).toBeNull();
  });

  it("needs a comment with 'Something else'", () => {
    expect(reportProblem(["other"], "  ")).toBe("Describe the problem in the comment.");
    expect(reportProblem(["other"], "Two termini")).toBeNull();
  });

  it("limits the comment to 500 characters", () => {
    expect(reportProblem(["cloud"], "x".repeat(500))).toBeNull();
    expect(reportProblem(["cloud"], "x".repeat(501))).toBe("The comment is limited to 500 characters.");
  });
});

describe("reportBody", () => {
  const base = { traceId: trace, dataVersion: "v1", appVersion: "dev", token: "tok" };

  it("puts the reasons in list order, trims the comment and includes the scene", () => {
    expect(reportBody({ ...base, reasons: ["cloud", "offset"], comment: "  Cloud, north half \n", sceneId: "LC08_008011_20130818" }))
      .toEqual({ trace_id: trace, reasons: ["offset", "cloud"], comment: "Cloud, north half", scene_id: "LC08_008011_20130818",
                 data_version: "v1", app_version: "dev", token: "tok" });
  });

  it("leaves out an empty comment and a missing scene", () => {
    expect(reportBody({ ...base, reasons: ["melange"], comment: "   ", sceneId: undefined }))
      .toEqual({ trace_id: trace, reasons: ["melange"], data_version: "v1", app_version: "dev", token: "tok" });
  });
});

describe("sendReport", () => {
  const body = reportBody({ traceId: trace, reasons: ["offset"], comment: "", sceneId: undefined, dataVersion: "v1",
                            appVersion: "dev", token: "tok" });

  it("posts JSON to <url>/reports", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    expect(await sendReport("http://localhost:8787", body)).toBe("ok");
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("http://localhost:8787/reports");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(init.body)).toEqual(body);
  });

  it("tells a rate limit apart from other failures", async () => {
    for (const [status, result] of [[429, "rate_limit"], [400, "error"], [403, "error"], [503, "error"]] as const) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status })));
      expect(await sendReport("http://x", body)).toBe(result);
    }
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    expect(await sendReport("http://x", body)).toBe("error");
  });
});
