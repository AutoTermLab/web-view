import { describe, expect, it } from "vitest";
import { formatRoute, parseRoute } from "./route";

describe("parseRoute", () => {
  it("defaults to the overview map", () => {
    expect(parseRoute("")).toEqual({ view: "overview" });
    expect(parseRoute("#/")).toEqual({ view: "overview" });
    expect(parseRoute("#/nonsense")).toEqual({ view: "overview" });
  });

  it("reads the glacier list", () => {
    expect(parseRoute("#/list")).toEqual({ view: "list" });
  });

  it("reads a glacier with its selected trace and scene", () => {
    expect(parseRoute("#/glacier/GID278?trace=GID278_19850610_L5&scene=LT05_008011_19850610")).toEqual({
      view: "glacier", id: "GID278", trace: "GID278_19850610_L5", scene: "LT05_008011_19850610",
    });
    expect(parseRoute("#/glacier/GID1")).toEqual({ view: "glacier", id: "GID1" });
  });

  it("reads the chosen seasons", () => {
    expect(parseRoute("#/glacier/GID85?season=DJF")).toEqual({ view: "glacier", id: "GID85", seasons: ["DJF"] });
    expect(parseRoute("#/glacier/GID85?trace=t&season=MAM&season=JJA")).toEqual({
      view: "glacier", id: "GID85", trace: "t", seasons: ["MAM", "JJA"],
    });
  });

  it("reads the chosen sensors, the other traces and the map position", () => {
    expect(parseRoute("#/glacier/GID85?sensor=S1&sensor=S2&others=1&lon=-49.95&lat=69.21&zoom=10.5")).toEqual({
      view: "glacier", id: "GID85", sensors: ["S1", "S2"], others: true, at: [-49.95, 69.21, 10.5],
    });
    // a broken position is ignored, so the map falls back to the glacier's box
    expect(parseRoute("#/glacier/GID85?lon=-49.95&lat=nonsense&zoom=10")).toEqual({ view: "glacier", id: "GID85" });
    expect(parseRoute("#/glacier/GID85?lon=-49.95&lat=69.21")).toEqual({ view: "glacier", id: "GID85" });
    expect(parseRoute("#/glacier/GID85?others=0")).toEqual({ view: "glacier", id: "GID85" });
  });

  it("reads the trace coloring; coloring by season shows the other traces, since the colors are theirs", () => {
    expect(parseRoute("#/glacier/GID85?color=season")).toEqual({ view: "glacier", id: "GID85", color: "season", others: true });
    expect(parseRoute("#/glacier/GID85?color=nonsense")).toEqual({ view: "glacier", id: "GID85" });
  });
});

describe("formatRoute", () => {
  it("round-trips", () => {
    for (const hash of ["#/", "#/list", "#/glacier/GID1", "#/glacier/GID278?trace=GID278_19850610_L5&scene=LT05_008011_19850610",
                        "#/glacier/GID85?trace=t&scene=s&season=DJF&season=JJA&color=season&others=1",
                        "#/glacier/GID85?trace=t&sensor=L8&sensor=S2&others=1&lon=-49.95&lat=69.21&zoom=10.5"]) {
      expect(formatRoute(parseRoute(hash))).toBe(hash);
    }
  });

  it("rounds the map position: about 1 m, and a hundredth of a zoom level", () => {
    expect(formatRoute({ view: "glacier", id: "GID1", at: [-49.123456789, 69.987654321, 10.123456] }))
      .toBe("#/glacier/GID1?lon=-49.12346&lat=69.98765&zoom=10.12");
  });
});
