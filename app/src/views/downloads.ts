// The Download tab's browser-side files: the map as an image for slides (with a caption, a key and a scale bar), the
// coverage chart as SVG or PNG, a scene preview as PNG (plain or georeferenced), and a copy button (also for the link).
import type { Map as MapLibre } from "maplibre-gl";
import { MERCATOR_PRJ, metresPerPixel, scaleBar, worldFile } from "../export";
import { inferZone, warpToMercator, type Pixels } from "../warp";
import { zip } from "../zip";
import { el } from "./common";

// Exported images use the light theme whatever the page's theme: slides are usually light. Values from styles.css.
const INK = "#1d2127", MUTED = "#5d6673", PAPER = "#ffffff";
const COVERAGE = ["#dfe2e7", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#0d366b"];

export interface Key { color: string; label: string; casing?: boolean }

/** The map as on screen, at least at twice the screen's pixel density, with the caption, a key and a scale bar under it. */
export async function mapImage(map: MapLibre, lines: string[], keys: Key[]): Promise<Blob> {
  const before = map.getPixelRatio(), s = Math.max(before, 2);
  if (s !== before) map.setPixelRatio(s);
  let shot: HTMLCanvasElement;
  try {
    map.triggerRepaint();
    await map.once("idle"); // tiles redrawn at the new density
    shot = await new Promise((resolve) => {
      map.once("render", () => { // the WebGL drawing buffer can only be read during the frame that drew it
        const source = map.getCanvas();
        const copy = Object.assign(document.createElement("canvas"), { width: source.width, height: source.height });
        copy.getContext("2d")!.drawImage(source, 0, 0);
        resolve(copy);
      });
      map.triggerRepaint();
    });
  } finally {
    if (s !== before) map.setPixelRatio(before);
  }

  const canvas = Object.assign(document.createElement("canvas"), { width: shot.width });
  const ctx = canvas.getContext("2d")!;
  const font = (weight: number, size: number) => `${weight} ${size * s}px system-ui, sans-serif`;
  const pad = 12 * s, lineHeight = 17 * s, keyHeight = 22 * s;
  ctx.font = font(400, 12);
  const wrapped = lines.flatMap((line, i) => wrap(ctx, line, shot.width - 2 * pad).map((text) => ({ text, first: i === 0 })));
  canvas.height = shot.height + pad * 2 + wrapped.length * lineHeight + keyHeight;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(shot, 0, 0);

  let y = shot.height + pad;
  ctx.textBaseline = "top";
  for (const { text, first } of wrapped) {
    ctx.font = font(first ? 600 : 400, first ? 13 : 12);
    ctx.fillStyle = first ? INK : MUTED;
    ctx.fillText(text, pad, y);
    y += lineHeight;
  }

  // key, then the scale bar at the right of the same row
  y += keyHeight / 2;
  let x = pad;
  ctx.font = font(400, 12);
  ctx.textBaseline = "middle";
  for (const key of keys) {
    if (key.casing) { ctx.fillStyle = "#000"; ctx.fillRect(x, y - 2.5 * s, 20 * s, 5 * s); }
    ctx.fillStyle = key.color;
    ctx.fillRect(x + (key.casing ? s : 0), y - 1.5 * s, (key.casing ? 18 : 20) * s, 3 * s);
    ctx.fillStyle = INK;
    ctx.fillText(key.label, x + 25 * s, y);
    x += 25 * s + ctx.measureText(key.label).width + 14 * s;
  }
  const bar = scaleBar(metresPerPixel(map.getCenter().lat, map.getZoom()), 120);
  const right = canvas.width - pad, left = right - bar.pixels * s;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  ctx.moveTo(left, y - 4 * s); ctx.lineTo(left, y + 4 * s); ctx.lineTo(right, y + 4 * s); ctx.lineTo(right, y - 4 * s);
  ctx.stroke();
  ctx.textAlign = "right";
  ctx.fillText(bar.label, left - 6 * s, y);

  return new Promise((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error("No PNG")), "image/png"));
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines = [""];
  for (const word of text.split(" ")) {
    const line = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (ctx.measureText(line).width > width && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = line;
  }
  return lines;
}

/** The coverage chart as a standalone SVG: the page's styles written onto each element, plus a title and the key. */
export function chartSvg(chart: SVGSVGElement, title: string): string {
  const copy = chart.cloneNode(true) as SVGSVGElement;
  for (const node of copy.querySelectorAll("text")) {
    Object.entries({ fill: MUTED, "font-size": 7, "font-family": "system-ui, sans-serif", "dominant-baseline": "middle",
                     "text-anchor": node.classList.contains("month") ? "end" : "middle" })
      .forEach(([k, v]) => node.setAttribute(k, String(v)));
  }
  for (const node of copy.querySelectorAll("rect")) {
    const level = [...node.classList].find((c) => /^c\d$/.test(c));
    if (level) node.setAttribute("fill", COVERAGE[+level[1]]);
    if (node.classList.contains("dim")) node.setAttribute("opacity", "0.3");
    if (node.classList.contains("mark")) Object.entries({ fill: "none", stroke: INK, "stroke-width": 1.2 })
      .forEach(([k, v]) => node.setAttribute(k, String(v)));
  }
  const { width, height } = chart.viewBox.baseVal;
  const ns = "http://www.w3.org/2000/svg", top = 14, bottom = 14;
  const out = document.createElementNS(ns, "svg");
  Object.entries({ xmlns: ns, viewBox: `0 0 ${width} ${height + top + bottom}`, width: width * 3, height: (height + top + bottom) * 3 })
    .forEach(([k, v]) => out.setAttribute(k, String(v)));
  const text = (x: number, y: number, content: string, attrs: Record<string, string | number> = {}) => {
    const t = document.createElementNS(ns, "text");
    Object.entries({ x, y, fill: INK, "font-size": 7, "font-family": "system-ui, sans-serif", "dominant-baseline": "middle", ...attrs })
      .forEach(([k, v]) => t.setAttribute(k, String(v)));
    t.textContent = content;
    return t;
  };
  const background = document.createElementNS(ns, "rect");
  Object.entries({ width: "100%", height: "100%", fill: PAPER }).forEach(([k, v]) => background.setAttribute(k, v));
  const body = document.createElementNS(ns, "g");
  body.setAttribute("transform", `translate(0 ${top})`);
  body.append(...copy.childNodes);
  out.append(background, text(1, top / 2, title, { "font-weight": 600 }), body);
  let x = 9;
  ["none", "1", "2–3", "4–7", "8–15", "16+"].forEach((label, i) => {
    const swatch = document.createElementNS(ns, "rect");
    Object.entries({ x, y: top + height + 4, width: 6, height: 6, fill: COVERAGE[i] }).forEach(([k, v]) => swatch.setAttribute(k, String(v)));
    out.append(swatch, text(x + 8, top + height + 7, label, { fill: MUTED, "font-size": 6 }));
    x += 14 + label.length * 3.4;
  });
  return new XMLSerializer().serializeToString(out);
}

/** Draw an SVG onto a canvas at `scale` and return it as PNG. */
export async function svgToPng(svg: string, scale = 2): Promise<Blob> {
  const image = new Image();
  image.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  await image.decode();
  URL.revokeObjectURL(image.src);
  const canvas = new OffscreenCanvas(image.width * scale, image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.convertToBlob({ type: "image/png" });
}

/** Fetch and decode a scene preview. */
export async function loadPixels(url: string): Promise<ImageData> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d")!;
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, bitmap.width, bitmap.height);
}

function pngOf(pixels: Pixels): Promise<Blob> {
  const canvas = new OffscreenCanvas(pixels.width, pixels.height);
  canvas.getContext("2d")!.putImageData(new ImageData(pixels.data as Uint8ClampedArray<ArrayBuffer>, pixels.width, pixels.height), 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

/** The preview as it was stored, as PNG (the stored AVIF doesn't open in PowerPoint). */
export async function scenePng(url: string): Promise<Blob> {
  return pngOf(await loadPixels(url));
}

/** The preview warped to Web Mercator as on the map, as PNG with a world file and .prj, zipped with a README. */
export async function sceneGeoZip(url: string, id: string, corners: [number, number][], credit: string): Promise<Blob> {
  const warped = warpToMercator(await loadPixels(url), corners, inferZone(corners));
  const png = new Uint8Array(await (await pngOf(warped.image)).arrayBuffer());
  const text = (s: string) => new TextEncoder().encode(s);
  return zip([
    { name: `${id}.png`, data: png },
    { name: `${id}.pgw`, data: text(worldFile(warped.corners, warped.image.width, warped.image.height)) },
    { name: `${id}.prj`, data: text(MERCATOR_PRJ) },
    { name: "README.txt", data: text(`Scene preview ${id}, as shown in the AutoTerm viewer.\r\n\r\n` +
      `Web Mercator (EPSG:3857): ${id}.pgw is its world file and ${id}.prj its projection, so GIS software places it ` +
      `on the map. Resampled (nearest neighbour) from the stored preview, which is in the scene's UTM zone.\r\n\r\n${credit}\r\n`) },
  ]);
}

/** A button that copies `text()` and says "Copied" beside it; where the clipboard is blocked, it shows the text selected
 *  instead. `content` is its text or icon; `label` names it for screen readers and the tooltip. */
export function copyButton(content: string | Node, label: string, text: () => string): HTMLElement {
  const field = el("input", { readOnly: true, className: "copy-field", hidden: true, ariaLabel: label });
  const status = el("span", { className: "copy-status", role: "status" });
  const button = el("button", { type: "button", title: label, ariaLabel: label, className: typeof content === "string" ? "" : "icon-button",
                                onclick: async () => {
    try {
      await navigator.clipboard.writeText(text());
      status.textContent = "Copied";
      setTimeout(() => { status.textContent = ""; }, 2000);
    } catch {
      field.value = text();
      field.hidden = false;
      field.select();
    }
  } }, content);
  return el("span", { className: "copy" }, button, status, field);
}

/** Disable `button` and show "Preparing…" while `work` runs; on failure the button says so for a few seconds. */
export async function busy(button: HTMLButtonElement, work: () => Promise<void>) {
  const content = [...button.childNodes]; // text or an icon
  button.disabled = true;
  button.textContent = "Preparing…";
  try {
    await work();
    button.replaceChildren(...content);
  } catch (error) {
    console.error(error);
    button.textContent = "Couldn't make the file";
    setTimeout(() => button.replaceChildren(...content), 3000);
  } finally {
    button.disabled = false;
  }
}
