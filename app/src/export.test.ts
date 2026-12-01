import { describe, expect, it } from "vitest";
import { CITATION } from "./download";
import { citation, mapCaption, metresPerPixel, scaleBar, tracesCsv, tracesGeoJson, worldFile } from "./export";
import { fromMercator } from "./warp";

const trace = { trace_id: "GID1_19850304_L5", date: "1985-03-04", sensor: "L5", season: "MAM", uncertainty_m: 12.5, status: "passed" };

describe("citation", () => {
  it("cites the paper, then the data version, the site and the date", () => {
    const text = citation("v1", "https://autotermlab.github.io/web-view/", "2026-12-01");
    expect(text.startsWith(CITATION)).toBe(true);
    expect(text).toContain("Data version v1, viewed 2026-12-01 at https://autotermlab.github.io/web-view/.");
  });
});

describe("tracesGeoJson", () => {
  it("writes the traces as a FeatureCollection of LineStrings with their attributes", () => {
    const json = JSON.parse(tracesGeoJson([{ geometry: { coordinates: [[-50, 69], [-49, 69.1]] }, properties: trace }]));
    expect(json).toEqual({ type: "FeatureCollection", features: [
      { type: "Feature", geometry: { type: "LineString", coordinates: [[-50, 69], [-49, 69.1]] }, properties: trace },
    ] });
  });
});

describe("tracesCsv", () => {
  it("lists one trace per row with its scenes, for spreadsheets (BOM, CRLF)", () => {
    const csv = tracesCsv([trace, { ...trace, trace_id: "GID1_19850305_L5", date: "1985-03-05", uncertainty_m: null }],
      (id) => id.endsWith("04_L5") ? ["LT05_a", "LT05_b"] : []);
    expect(csv).toBe("﻿trace_id,date,sensor,season,uncertainty_m,status,scenes\r\n" +
      "GID1_19850304_L5,1985-03-04,L5,MAM,12.5,passed,LT05_a LT05_b\r\n" +
      "GID1_19850305_L5,1985-03-05,L5,MAM,,passed,\r\n");
  });
});

describe("worldFile", () => {
  it("gives the pixel size and the centre of the top-left pixel in Web Mercator metres", () => {
    const [tl, br] = [fromMercator(1000, 2000), fromMercator(1100, 1900)];
    const corners: [number, number][] = [tl, [br[0], tl[1]], br, [tl[0], br[1]]];
    expect(worldFile(corners, 10, 20)).toBe("10\r\n0\r\n0\r\n-5\r\n1005\r\n1997.5\r\n");
  });
});

describe("scale bar", () => {
  it("knows the ground size of a pixel at a latitude and zoom (512 px tiles)", () => {
    expect(metresPerPixel(0, 0)).toBeCloseTo(78271.517, 2);
    expect(metresPerPixel(60, 1)).toBeCloseTo(19567.879, 2);
  });

  it("picks the longest 1, 2 or 5 × 10ⁿ distance that fits", () => {
    expect(scaleBar(10, 150)).toEqual({ pixels: 100, label: "1 km" });
    expect(scaleBar(3, 150)).toEqual({ pixels: 200 / 3, label: "200 m" });
    expect(scaleBar(40, 150)).toEqual({ pixels: 125, label: "5 km" });
  });
});

describe("mapCaption", () => {
  it("names the glacier, trace and scene, and credits the imagery, the traces and the basemap", () => {
    const lines = mapCaption({ glacier: "GID278 Sermeq Kujalleq", traceId: "GID278_19850304_L5", date: "1985-03-04",
      sensor: "Landsat 5", sceneId: "LT05_010011_19850304", credit: "Landsat imagery courtesy of the U.S. Geological Survey.",
      version: "v1", basemap: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" });
    expect(lines).toEqual([
      "GID278 Sermeq Kujalleq · 1985-03-04 · Landsat 5 · trace GID278_19850304_L5",
      "Scene LT05_010011_19850304. Landsat imagery courtesy of the U.S. Geological Survey.",
      "Traces: AutoTerm (Zhang et al., 2023), data v1. Basemap: OpenFreeMap © OpenMapTiles Data from OpenStreetMap",
    ]);
  });

  it("leaves out the scene and basemap when there are none", () => {
    const lines = mapCaption({ glacier: "GID1", traceId: "GID1_19850304_L5", date: "1985-03-04", sensor: "Landsat 5", version: "v1" });
    expect(lines).toEqual(["GID1 · 1985-03-04 · Landsat 5 · trace GID1_19850304_L5", "No scene for this date.",
                           "Traces: AutoTerm (Zhang et al., 2023), data v1."]);
  });
});
