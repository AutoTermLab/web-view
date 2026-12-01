// The Download tab's other files: the citation, the traces as GeoJSON or a CSV list, a world file for a scene image,
// and the caption and scale bar drawn under a map image.
import { CITATION } from "./download";
import type { TraceFeature } from "./shapefile";
import type { Trace } from "./scenes";
import { toMercator } from "./warp";

export function citation(version: string, site: string, date: string): string {
  return `${CITATION} Data version ${version}, viewed ${date} at ${site}.`;
}

export function tracesGeoJson(features: TraceFeature[]): string {
  return JSON.stringify({ type: "FeatureCollection", features: features.map((f) => (
    { type: "Feature", geometry: { type: "LineString", coordinates: f.geometry.coordinates }, properties: f.properties })) });
}

/** One row per trace, with the scenes it was drawn on. A BOM and CRLF so that Excel reads it as UTF-8. */
export function tracesCsv(traces: Trace[], scenes: (traceId: string) => string[]): string {
  const rows = [["trace_id", "date", "sensor", "season", "uncertainty_m", "status", "scenes"],
    ...traces.map((t) => [t.trace_id, t.date, t.sensor, t.season, t.uncertainty_m?.toString() ?? "", t.status,
                          scenes(t.trace_id).join(" ")])];
  return "﻿" + rows.map((r) => r.join(",") + "\r\n").join(""); // the values hold no commas, quotes or newlines
}

/** An ESRI world file for an image in Web Mercator, from its corners (lon/lat: top-left, top-right, bottom-right, …). */
export function worldFile(corners: [number, number][], width: number, height: number): string {
  const [left, top] = toMercator(...corners[0]), [right, bottom] = toMercator(...corners[2]);
  const x = (right - left) / width, y = (bottom - top) / height;
  return [x, 0, 0, y, left + x / 2, top + y / 2].map((v) => `${+v.toFixed(6)}\r\n`).join("");
}

export const MERCATOR_PRJ = 'PROJCS["WGS_1984_Web_Mercator_Auxiliary_Sphere",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",' +
  'SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],' +
  'PROJECTION["Mercator_Auxiliary_Sphere"],PARAMETER["False_Easting",0.0],PARAMETER["False_Northing",0.0],' +
  'PARAMETER["Central_Meridian",0.0],PARAMETER["Standard_Parallel_1",0.0],PARAMETER["Auxiliary_Sphere_Type",0.0],' +
  'UNIT["Meter",1.0]]';

/** Ground metres per CSS pixel on a MapLibre map (512 px tiles) at a latitude and zoom. */
export function metresPerPixel(lat: number, zoom: number): number {
  return 40075016.686 * Math.cos(lat * Math.PI / 180) / (512 * 2 ** zoom);
}

/** The longest 1, 2 or 5 × 10ⁿ metres that fits in `maxPixels`. */
export function scaleBar(metresPerPx: number, maxPixels: number): { pixels: number; label: string } {
  const max = metresPerPx * maxPixels, power = 10 ** Math.floor(Math.log10(max));
  const metres = [5, 2, 1].map((k) => k * power).find((m) => m <= max)!;
  return { pixels: metres / metresPerPx, label: metres >= 1000 ? `${metres / 1000} km` : `${metres} m` };
}

export function mapCaption(o: { glacier: string; traceId: string; date: string; sensor: string; sceneId?: string; credit?: string;
                                version: string; basemap?: string }): string[] {
  return [
    `${o.glacier} · ${o.date} · ${o.sensor} · trace ${o.traceId}`,
    o.sceneId ? `Scene ${o.sceneId}. ${o.credit}` : "No scene for this date.",
    `Traces: AutoTerm (Zhang et al., 2023), data ${o.version}.${o.basemap ? ` Basemap: ${o.basemap}` : ""}`,
  ];
}
