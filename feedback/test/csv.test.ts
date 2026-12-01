import { describe, expect, it } from "vitest";
import { cell, splitTraceId, toCsv } from "../csv.mjs";

describe("splitTraceId", () => {
  it("gives the glacier, date and sensor, including _2 suffixes", () => {
    expect(splitTraceId("GID278_19850610_L5")).toEqual({ glacier: "GID278", date: "1985-06-10", sensor: "L5" });
    expect(splitTraceId("GID262_20130818_L8_2")).toEqual({ glacier: "GID262", date: "2013-08-18", sensor: "L8" });
    expect(splitTraceId("GID28a_20100101_S2")).toEqual({ glacier: "GID28a", date: "2010-01-01", sensor: "S2" });
  });
});

describe("cell", () => {
  it("leaves plain values alone and writes null as empty", () => {
    expect(cell("GID278_19850610_L5")).toBe("GID278_19850610_L5");
    expect(cell(7)).toBe("7");
    expect(cell(null)).toBe("");
    expect(cell("mélange")).toBe("mélange");
  });

  it("quotes commas, quotes and line breaks (RFC 4180)", () => {
    expect(cell("a, b")).toBe('"a, b"');
    expect(cell('say "hi"')).toBe('"say ""hi"""');
    expect(cell("two\nlines")).toBe('"two\nlines"');
  });

  it("stops spreadsheets running formulas", () => {
    for (const start of ["=", "+", "-", "@", "\t", "\r"]) expect(cell(`${start}1+1`)).toMatch(/^"?'/);
    expect(cell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(cell("a=b")).toBe("a=b");
  });
});

describe("toCsv", () => {
  it("writes a header and one line per report, with a byte-order mark for Excel", () => {
    const csv = toCsv([{
      id: 1, created_at: "2026-11-30T20:45:21Z", trace_id: "GID262_20130818_L8_2", reasons: '["offset","cloud"]',
      comment: "Cloud, north half", scene_id: null, data_version: "v1", app_version: "dev", reporter: "b8de0b9d5c6415c6",
    }]);
    expect(csv).toBe("﻿"
      + "id,created_at,glacier,trace_id,date,sensor,reasons,comment,scene_id,data_version,app_version\r\n"
      + '1,2026-11-30T20:45:21Z,GID262,GID262_20130818_L8_2,2013-08-18,L8,offset;cloud,"Cloud, north half",,v1,dev\r\n');
    expect(csv).not.toContain("b8de0b9d5c6415c6");
  });

  it("writes only the header when there are no reports", () => {
    expect(toCsv([])).toBe("﻿id,created_at,glacier,trace_id,date,sensor,reasons,comment,scene_id,data_version,app_version\r\n");
  });
});
