import { describe, expect, it } from "vitest";
import { REASONS, validate } from "../src/validate";

const good = {
  trace_id: "GID278_19850610_L5",
  reasons: ["offset"],
  data_version: "v1",
  app_version: "6fad2d3",
  token: "XXXX.DUMMY.TOKEN.XXXX",
};
const without = (key: string) => Object.fromEntries(Object.entries(good).filter(([k]) => k !== key));

describe("REASONS", () => {
  it("is the agreed list, in form order (codes are only ever added)", () => {
    expect(REASONS).toEqual(["offset", "fjord_wall_deviation", "short_of_fjord_wall", "past_glacier_edge",
      "cloud", "melange", "image_mismatch", "other"]);
  });
});

describe("validate", () => {
  it("accepts a minimal report and fills the optional fields with null", () => {
    expect(validate(good)).toEqual({ report: { ...good, comment: null, scene_id: null } });
  });

  it("rejects anything that isn't a plain object", () => {
    for (const body of [null, [], "x", 1, true]) expect(validate(body)).toEqual({ error: "invalid_body" });
  });

  it("rejects unknown fields and missing required ones", () => {
    expect(validate({ ...good, reporter: "x" })).toEqual({ error: "unknown_field" });
    for (const key of ["trace_id", "reasons", "data_version", "app_version", "token"]) {
      expect(validate(without(key))).toEqual({ error: `invalid_${key}` });
    }
  });

  it("accepts live trace ids, including _2 suffixes and tributary keys", () => {
    for (const id of ["GID1_20170209_S1", "GID262_20130818_L8_2", "GID85_20200101_S2", "GID28a_20100101_L7"]) {
      expect(validate({ ...good, trace_id: id })).toHaveProperty("report");
    }
  });

  it("rejects malformed trace ids", () => {
    for (const id of ["GID1_2017029_S1", "GID1_20170209_L9", "gid1_20170209_S1", "GID1234_20170209_S1",
      "GID1_20170209_S1_123", " GID1_20170209_S1", "GID1_20170209_S1\n", 278]) {
      expect(validate({ ...good, trace_id: id })).toEqual({ error: "invalid_trace_id" });
    }
  });

  it("stores reasons in list order, whatever order they come in", () => {
    expect(validate({ ...good, reasons: ["cloud", "offset"] })).toMatchObject({ report: { reasons: ["offset", "cloud"] } });
  });

  it("rejects empty, unknown, repeated or non-array reasons", () => {
    for (const reasons of [[], ["bogus"], ["offset", "offset"], "offset", [1], null]) {
      expect(validate({ ...good, reasons })).toEqual({ error: "invalid_reasons" });
    }
  });

  it("accepts every reason at once", () => {
    expect(validate({ ...good, reasons: [...REASONS], comment: "all" })).toHaveProperty("report");
  });

  it("trims comments, keeps line breaks and treats an empty comment as none", () => {
    expect(validate({ ...good, comment: "  Cloud over\nthe north half  " }))
      .toMatchObject({ report: { comment: "Cloud over\nthe north half" } });
    expect(validate({ ...good, comment: "   " })).toMatchObject({ report: { comment: null } });
    expect(validate({ ...good, comment: null })).toMatchObject({ report: { comment: null } });
  });

  it("limits comments to 500 characters and plain text", () => {
    expect(validate({ ...good, comment: "é".repeat(500) })).toHaveProperty("report");
    for (const comment of ["x".repeat(501), "tab\there", "cr\r\nlf", "nul\u0000", "del\u007f", 5]) {
      expect(validate({ ...good, comment })).toEqual({ error: "invalid_comment" });
    }
  });

  it("keeps hostile text as plain text", () => {
    const comment = "'); DROP TABLE reports; -- <script>alert(1)</script> =HYPERLINK(\"x\")";
    expect(validate({ ...good, comment })).toMatchObject({ report: { comment } });
  });

  it("needs a comment with 'other'", () => {
    expect(validate({ ...good, reasons: ["other"] })).toEqual({ error: "invalid_comment" });
    expect(validate({ ...good, reasons: ["other"], comment: " " })).toEqual({ error: "invalid_comment" });
    expect(validate({ ...good, reasons: ["other"], comment: "Two termini" })).toHaveProperty("report");
  });

  it("accepts live scene ids up to 100 characters", () => {
    for (const scene_id of ["LT05_008011_19850610", "20170812T150759_20170812T150755_T22WEB",
      "S1A_IW_GRDH_1SDH_20170101T101010_20170101T101035_014641_017CC1_ABCD", "a".repeat(100), null]) {
      expect(validate({ ...good, scene_id })).toHaveProperty("report");
    }
    for (const scene_id of ["a".repeat(101), "", "LT05/008011", "x y", 5]) {
      expect(validate({ ...good, scene_id })).toEqual({ error: "invalid_scene_id" });
    }
  });

  it("checks the versions and the token", () => {
    expect(validate({ ...good, app_version: "dev" })).toHaveProperty("report");
    expect(validate({ ...good, data_version: "1" })).toEqual({ error: "invalid_data_version" });
    expect(validate({ ...good, app_version: "6FAD2D3" })).toEqual({ error: "invalid_app_version" });
    expect(validate({ ...good, token: "" })).toEqual({ error: "invalid_token" });
    expect(validate({ ...good, token: "x".repeat(2049) })).toEqual({ error: "invalid_token" });
  });
});
