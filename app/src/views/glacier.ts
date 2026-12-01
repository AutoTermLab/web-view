// #/glacier/GID278?trace=…&scene=… (and the filters, coloring and map position, src/route.ts): the glacier's traces over
// the scene the selected trace was drawn on (plan §8.2).
import { Map as MapLibre, NavigationControl, ScaleControl, type ImageSource, type StyleSpecification } from "maplibre-gl";
import { SEASON_COLORS, SENSOR_COLORS, traceColor } from "../colors";
import { coverage } from "../coverage";
import { DATA_BASE_URL, imageUrl, loadGlacier, loadGlaciers, versionUrl, type Glacier, type Traces } from "../data";
import { saveBlob, SIMPLIFIED_NOTE, traceDownloadName, traceReadme, tracesZip } from "../download";
import { citation, mapCaption, tracesCsv, tracesGeoJson } from "../export";
import { FEEDBACK_ENABLED } from "../feedback";
import { formatRoute, type Route } from "../route";
import { filtersLabel, nearest, rankScenes, scenesByTrace, step, visibleTraces, type Scene, type Trace } from "../scenes";
import { inferZone, warpToMercator } from "../warp";
import { loadBasemap } from "./basemap";
import { contact, el, showError } from "./common";
import { coverageChart } from "./coverage";
import { busy, chartSvg, copyButton, loadPixels, mapImage, sceneGeoZip, scenePng, svgToPng, type Key } from "./downloads";
import { panelResizer } from "./resizer";
import { reportForm } from "./report";
import { tabs } from "./tabs";

const SENSORS = ["L5", "L7", "L8", "S1", "S2"];
const SENSOR_NAMES: Record<string, string> = {
  L5: "Landsat 5", L7: "Landsat 7", L8: "Landsat 8", S1: "Sentinel-1", S2: "Sentinel-2",
};
const SEASONS = ["DJF", "MAM", "JJA", "SON"]; // meteorological (plan §6.3)
const SEASON_MONTHS: Record<string, string> = {
  DJF: "December–February", MAM: "March–May", JJA: "June–August", SON: "September–November",
};
const SELECTED_COLOR = "#ff3b30";
// 24 × 24 line icons, drawn in the text color
const CAMERA = '<path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>';
const LINK = '<path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5"/>';
const icon = (paths: string) => el("span", { className: "icon", ariaHidden: "true", innerHTML: `<svg viewBox="0 0 24 24" ` +
  `fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>` });

type GlacierRoute = Extract<Route, { view: "glacier" }>;

export function renderGlacier(root: HTMLElement, route: GlacierRoute): () => void {
  root.className = "glacier";
  root.replaceChildren(el("p", { className: "message" }, `Loading ${route.id}…`));
  let cleanup = () => {}, closed = false;
  // The map starts on its basemap as soon as the glacier's box is known (glaciers.json, usually cached), while the
  // traces and scene index download: basemap tiles are often the slowest part (plan §12).
  const data = loadGlacier(route.id);
  data.catch(() => {}); // handled below; this only stops an unhandled-rejection warning if glaciers.json fails first
  Promise.all([loadGlaciers(), loadBasemap()]).then(async ([{ version, glaciers }, style]) => {
    if (closed) return; // left before the basemap arrived
    const glacier = glaciers.find((g) => g.id === route.id);
    if (!glacier) return void await data; // rejects with "No glacier …"
    const mapBox = el("div", { className: "map" });
    const panel = el("aside", { className: "panel" }, el("p", { className: "message" }, `Loading ${route.id}…`));
    root.replaceChildren(mapBox, panelResizer(root), panel);
    const map = createMap(mapBox, glacier, style, route.at);
    cleanup = () => map.remove();
    const { traces, scenes } = await data;
    if (!closed) cleanup = mount(map, panel, route, version, glacier, traces.features, scenes);
  }).catch((error) => {
    if (closed) return;
    cleanup();
    cleanup = () => {};
    showError(root, error, () => { cleanup = renderGlacier(root, route); });
  });
  return () => { closed = true; cleanup(); };
}

function createMap(container: HTMLElement, glacier: Glacier, style: StyleSpecification, at?: [number, number, number]) {
  const map = new MapLibre({ container, style, attributionControl: { compact: true },
    ...(at ? { center: [at[0], at[1]] as [number, number], zoom: at[2] } : { bounds: glacier.bbox, fitBoundsOptions: { padding: 40 } }) });
  map.addControl(new NavigationControl({ showCompass: false }));
  map.addControl(new ScaleControl({ unit: "metric" }));
  if (import.meta.env.DEV) Object.assign(window, { map }); // for the browser checks
  return map;
}

/** Run `fn` once the style is parsed, which is all addLayer needs: the "load" event also waits for every basemap
 *  tile on screen, which held back the traces and the scene by seconds on a cold tile cache. */
function onStyle(map: MapLibre, fn: () => void) {
  if (map.style?._loaded) fn();
  else map.once("style.load", fn);
}

function mount(map: MapLibre, panel: HTMLElement, route: GlacierRoute, version: string, glacier: Glacier,
               features: Traces["features"], allScenes: Scene[]): () => void {
  const traces = features.map((f) => f.properties);
  const geometry = new Map(features.map((f) => [f.properties.trace_id, f.geometry.coordinates as [number, number][]]));
  const byId = new Map(traces.map((t) => [t.trace_id, t]));
  const sceneIndex = scenesByTrace(allScenes);
  const featureById = new Map(features.map((f) => [f.properties.trace_id, f]));
  const available = SENSORS.filter((s) => glacier.counts.by_sensor[s]);
  const sensors = new Set(available.filter((s) => route.sensors?.includes(s)));
  if (!sensors.size) available.forEach((s) => sensors.add(s));
  const linked = SEASONS.filter((s) => route.seasons?.includes(s));
  const seasons = new Set(linked.length ? linked : SEASONS);
  let list = visibleTraces(traces, sensors, seasons);
  let selected = list.some((t) => t.trace_id === route.trace) ? route.trace : list[0]?.trace_id;
  let sceneId = route.scene;

  // --- panel
  const swatch = (color: string) => {
    const span = el("span", { className: "swatch" });
    span.style.background = color;
    return span;
  };
  const sensorBoxes = available.map((s) => {
    const box = el("input", { type: "checkbox", checked: sensors.has(s), value: s });
    box.onchange = () => { box.checked ? sensors.add(s) : sensors.delete(s); refilter(); };
    return el("label", { className: "sensor" }, box, swatch(SENSOR_COLORS[s]),
      `${SENSOR_NAMES[s]} (${glacier.counts.by_sensor[s].toLocaleString()})`);
  });
  const seasonBoxes = SEASONS.map((s) => {
    const box = el("input", { type: "checkbox", checked: seasons.has(s), value: s });
    box.onchange = () => { box.checked ? seasons.add(s) : seasons.delete(s); refilter(); };
    const count = traces.filter((t) => t.season === s).length;
    return el("label", { className: "season", title: SEASON_MONTHS[s] }, box, swatch(SEASON_COLORS[s]),
      `${s} (${count.toLocaleString()})`);
  });
  const chart = coverageChart(SENSOR_NAMES, (month) => select(list.find((t) => t.date.startsWith(month))?.trace_id));
  chart.draw(coverage(traces, sensors), seasons);
  const slider = el("input", { type: "range", min: "0", step: "1", ariaLabel: "Trace, by date" });
  slider.oninput = () => select(list[+slider.value]?.trace_id);
  const prev = el("button", { title: "Previous trace (←)", onclick: () => move(-1) }, "‹");
  const next = el("button", { title: "Next trace (→)", onclick: () => move(1) }, "›");
  const position = el("span", { className: "position" });
  const filtersTab = el("span", {}, "Filters"); // the tab's name, with how many filters are off
  const line = el("span", { className: "selected-line" }); // the selected trace's line on the map, as the card's marker
  line.style.background = SELECTED_COLOR;
  const traceInfo = el("dl", { className: "info" });
  const sceneInfo = el("div", { className: "scene" });
  const report = FEEDBACK_ENABLED ? reportForm(version) : undefined; // hidden unless the feedback Worker is configured
  const opacity = el("input", { type: "range", min: "0", max: "1", step: "0.05", value: "1" });
  opacity.oninput = () => map.setPaintProperty("scene", "raster-opacity", +opacity.value);
  const others = el("input", { type: "checkbox", checked: !!route.others });
  others.onchange = () => { map.setLayoutProperty("traces", "visibility", others.checked ? "visible" : "none"); writeUrl(); };
  // The swatches beside the sensor or the season boxes are the legend; CSS shows the set that matches.
  const bySeason = el("input", { type: "checkbox", role: "switch", checked: route.color === "season" });
  bySeason.onchange = () => {
    if (bySeason.checked && !others.checked) others.click(); // the colors are the other traces': show them
    panel.dataset.colorBy = bySeason.checked ? "season" : "sensor";
    map.setPaintProperty("traces", "line-color", traceColor(bySeason.checked ? "season" : "sensor") as never);
    update();
  };
  panel.dataset.colorBy = bySeason.checked ? "season" : "sensor";

  // --- downloads (the Download tab): this view, the selected trace and its scene, the shown traces, the chart, all traces.
  // Everything but the last two links is built here from the loaded data.
  let scene: Scene | undefined; // the scene on the map, set by update()
  const glacierName = [glacier.id, glacier.name].filter(Boolean).join(" ");
  const site = location.origin + location.pathname, today = () => new Date().toISOString().slice(0, 10);
  const chosen = () => ({ sensors: available.filter((s) => sensors.has(s)), seasons: SEASONS.filter((s) => seasons.has(s)) });
  const stem = () => traceDownloadName(glacier.id, chosen().sensors, available, chosen().seasons);
  const filters = () => [chosen().sensors.length < available.length ? `sensors ${chosen().sensors.join(", ")}` : "all sensors",
                         chosen().seasons.length < SEASONS.length ? `seasons ${chosen().seasons.join(", ")}` : "all seasons"].join(", ");
  const geopackage = versionUrl(DATA_BASE_URL, version, glacier.files.download_traces);
  const readme = (count: number, filters: string, stem: string) => traceReadme({ glacier: glacierName, version, count, filters, stem,
    geopackage, site, date: today() });
  const shown = () => list.map((t) => featureById.get(t.trace_id)!);
  const one = () => [featureById.get(selected!)!];
  const file = (label: string, make: () => Blob | Promise<Blob>, name: () => string) => {
    const button: HTMLButtonElement = el("button", { type: "button",
      onclick: () => busy(button, async () => saveBlob(await make(), name())) }, label);
    return button;
  };
  const json = (text: string) => new Blob([text], { type: "application/geo+json" });

  const caption = () => {
    const trace = byId.get(selected!)!;
    return mapCaption({ glacier: glacierName, traceId: trace.trace_id, date: trace.date, sensor: SENSOR_NAMES[trace.sensor],
      sceneId: scene?.id, credit: scene && credit(scene), version,
      basemap: map.getContainer().querySelector(".maplibregl-ctrl-attrib-inner")?.textContent?.trim() || undefined });
  };
  const keys = (): Key[] => [{ color: SELECTED_COLOR, label: "Selected trace", casing: true },
    ...(!others.checked ? [] : bySeason.checked
      ? chosen().seasons.map((s) => ({ color: SEASON_COLORS[s], label: s }))
      : chosen().sensors.map((s) => ({ color: SENSOR_COLORS[s], label: SENSOR_NAMES[s] })))];
  // under the heading, on every tab: the map as an image for slides, and a link to this view
  const mapPng = file("", () => mapImage(map, caption(), keys()), () => `${selected ?? glacier.id}_map.png`);
  mapPng.className = "icon-button";
  mapPng.title = mapPng.ariaLabel = "Save the map as an image (PNG)";
  mapPng.append(icon(CAMERA));
  const link = copyButton(icon(LINK), "Copy a link to this view", () => location.href);

  const traceJson = file("GeoJSON", () => json(tracesGeoJson(one())), () => `${selected}.geojson`);
  const traceShp = file("Shapefile", () => tracesZip(selected!, one(), readme(1, "the selected trace", selected!)), () => `${selected}.zip`);
  const scenePlain = file("Scene image (PNG)", () => scenePng(imageUrl(DATA_BASE_URL, scene!.image)), () => `${scene!.id}.png`);
  const sceneGeo = file("Scene image, georeferenced (zip)",
    () => sceneGeoZip(imageUrl(DATA_BASE_URL, scene!.image), scene!.id, scene!.corners, credit(scene!)),
    () => `${scene!.id}_georeferenced.zip`);

  const shownShp = file("Shapefile", () => tracesZip(stem(), shown(), readme(list.length, filters(), stem())), () => `${stem()}.zip`);
  const shownJson = file("GeoJSON", () => json(tracesGeoJson(shown())), () => `${stem()}.geojson`);
  const shownCsv = file("List (CSV)", () => new Blob([tracesCsv(list, (id) => (sceneIndex.get(id) ?? []).map((s) => s.id))],
    { type: "text/csv" }), () => `${stem()}.csv`);

  const chartTitle = () => `${glacierName}: traces per month (${filters()})`;
  const chartName = () => stem().replace("_traces", "_traces_per_month");
  const chartSvgFile = file("SVG", () => new Blob([chartSvg(chart.element, chartTitle())], { type: "image/svg+xml" }),
    () => `${chartName()}.svg`);
  const chartPngFile = file("PNG", () => svgToPng(chartSvg(chart.element, chartTitle())), () => `${chartName()}.png`);

  const selectedHeading = el("h3", {}), shownHeading = el("h3", {});
  const group = (heading: string | HTMLElement, items: Node[], ...after: Node[]) => el("section", { className: "download-group" },
    typeof heading === "string" ? el("h3", {}, heading) : heading, el("div", { className: "download-row" }, ...items), ...after);

  panel.replaceChildren(
    el("a", { href: formatRoute({ view: "overview" }) }, "← All glaciers"),
    el("h1", {}, glacier.id, glacier.name ? el("small", {}, ` ${glacier.name}`) : ""),
    el("div", { className: "view-actions" }, mapPng, link),
    tabs("glacier-tabs", [
      ["Traces", [
        el("section", { className: "coverage-box" }, el("h2", {}, "Traces per month"), chart.element,
          el("p", { className: "legend" }, ...["none", "1", "2–3", "4–7", "8–15", "16+"].flatMap((label, i) =>
            [el("span", { className: `c${i}` }), `${label} `]))),
        el("div", { className: "stepper" }, prev, slider, next),
        // the selected trace's own details and controls, set apart from the filters and downloads for all the shown traces
        el("section", { className: "trace-card", ariaLabel: "Selected trace" },
          el("h2", {}, line, "Selected trace", position),
          traceInfo, sceneInfo,
          el("label", { className: "row" }, "Image opacity", opacity),
          report?.element ?? ""),
        el("label", { className: "row" }, others, "Show the other traces"),
        el("p", { className: "hint" }, "Step through the traces by date with ← and →, or show the other traces and click one on the map.")]],
      [filtersTab, [
        el("fieldset", {}, el("legend", {}, "Sensors"), ...sensorBoxes),
        el("label", { className: "row" }, bySeason, "Color the traces by season"),
        el("fieldset", {}, el("legend", {}, "Seasons"), el("div", { className: "seasons" }, ...seasonBoxes),
          el("p", { className: "hint" }, "Winter (DJF) traces are nearly all from 2015 on, and mostly Sentinel-1 radar: optical " +
            "sensors see nothing in the polar night. Comparing seasons mostly compares recent years."))]],
      ["Download", [
        group(selectedHeading, [traceJson, traceShp, scenePlain, sceneGeo]),
        group(shownHeading, [shownShp, shownJson, shownCsv], el("p", { className: "hint" }, `Trace files: ${SIMPLIFIED_NOTE}`)),
        group("Traces per month chart", [chartSvgFile, chartPngFile]),
        el("section", { className: "download-group" }, el("h3", {}, "All traces, full resolution"),
          el("a", { href: geopackage, download: "" }, "Traces (GeoPackage)"),
          el("a", { href: versionUrl(DATA_BASE_URL, version, glacier.files.download_timeseries), download: "" },
            "Terminus length change over time (CSV)"),
          el("p", { className: "hint" }, "Whether a positive length change means advance or retreat is still to be confirmed " +
            "with the dataset's authors.")),
        el("section", { className: "download-group" }, el("h3", {}, "Cite this data"),
          el("p", { className: "citation" }, citation(version, site, today())),
          copyButton("Copy citation", "Copy the citation", () => citation(version, site, today())))]],
    ]),
    contact(),
  );

  // --- map
  onStyle(map, () => {
    map.addSource("traces", { type: "geojson", data: { type: "FeatureCollection", features } as never, promoteId: "trace_id" });
    map.addLayer({ id: "traces", type: "line", source: "traces", layout: { visibility: others.checked ? "visible" : "none" },
      paint: { "line-color": traceColor(bySeason.checked ? "season" : "sensor") as never, "line-width": 1, "line-opacity": 0.55 } });
    map.addLayer({ id: "selected-casing", type: "line", source: "traces", paint: { "line-color": "#000", "line-width": 4.5, "line-opacity": 0.7 } });
    map.addLayer({ id: "selected", type: "line", source: "traces", paint: { "line-color": SELECTED_COLOR, "line-width": 2 } });
    update();
  });
  // The trace layers exist only once the style has loaded and the data has arrived; the pointer can be over the map before that.
  map.on("click", (e) => {
    if (!map.getLayer("traces")) return;
    const { x, y } = e.point;
    const hit = map.queryRenderedFeatures([[x - 5, y - 5], [x + 5, y + 5]], { layers: ["traces", "selected"] })[0];
    if (hit) select(hit.properties.trace_id);
  });
  map.on("moveend", () => writeUrl());
  map.on("mousemove", (e) => {
    if (!map.getLayer("traces")) return;
    const { x, y } = e.point;
    const hit = map.queryRenderedFeatures([[x - 5, y - 5], [x + 5, y + 5]], { layers: ["traces"] }).length > 0;
    map.getCanvas().style.cursor = hit ? "pointer" : "";
  });

  /** Apply the sensor and season choices; keep the selected trace if it is still shown, else the nearest by date. */
  function refilter() {
    list = visibleTraces(traces, sensors, seasons);
    chart.draw(coverage(traces, sensors), seasons);
    if (!list.some((t) => t.trace_id === selected)) select(nearest(list, byId.get(selected!)?.date ?? ""));
    else update();
  }
  function move(delta: number) { if (selected) select(step(list, selected, delta)); }
  function select(id: string | undefined) { selected = id; sceneId = undefined; update(); }

  function update() {
    const trace = selected ? byId.get(selected) : undefined;
    const ranked = trace ? rankScenes(sceneIndex.get(trace.trace_id) ?? [], geometry.get(trace.trace_id)!) : [];
    const scenes = ranked.map((r) => r.scene);
    scene = scenes.find((s) => s.id === sceneId) ?? scenes[0];
    sceneId = scene?.id;
    writeUrl();

    chart.select(trace?.date.slice(0, 7));
    const i = list.findIndex((t) => t.trace_id === selected);
    slider.max = String(Math.max(list.length - 1, 0));
    slider.value = String(Math.max(i, 0));
    prev.disabled = i <= 0;
    next.disabled = i < 0 || i >= list.length - 1;
    selectedHeading.textContent = trace ? `Selected trace · ${trace.trace_id}` : "Selected trace";
    shownHeading.textContent = `Shown traces (${list.length.toLocaleString()})`;
    for (const b of [mapPng, traceJson, traceShp]) b.disabled = !trace;
    for (const b of [scenePlain, sceneGeo]) b.disabled = !scene;
    for (const b of [shownShp, shownJson, shownCsv]) b.disabled = !list.length;
    filtersTab.textContent = filtersLabel(available.length - sensors.size + SEASONS.length - seasons.size);
    position.textContent = list.length ? `${i + 1} of ${list.length.toLocaleString()}` : "No traces for these sensors and seasons";

    traceInfo.replaceChildren(...(trace ? [
      ["Date", trace.date], ["Sensor", SENSOR_NAMES[trace.sensor]], ["Season", trace.season],
      ["Uncertainty", trace.uncertainty_m == null ? "—" : `±${trace.uncertainty_m.toFixed(1)} m`], ["Trace", trace.trace_id],
    ].flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]) : []));
    renderSceneInfo(sceneInfo, trace, ranked, scene, (id) => { sceneId = id; update(); });
    report?.show(trace?.trace_id, scene?.id);

    if (!map.getLayer("traces")) return; // onStyle above calls update() again
    map.setFilter("traces", ["all", ["in", ["get", "sensor"], ["literal", [...sensors]]],
      ["in", ["get", "season"], ["literal", [...seasons]]]]);
    for (const layer of ["selected", "selected-casing"]) map.setFilter(layer, ["==", ["get", "trace_id"], selected ?? ""]);
    showScene(map, scene).then(
      () => map.once("idle", () => { window.ready = true; }),
      (error) => console.error(`Could not show scene ${scene?.id}:`, error));
  }

  /** Keep the address bar on this view, so a reload or a copied link opens it as it is. */
  function writeUrl() {
    const { lng, lat } = map.getCenter();
    history.replaceState(null, "", formatRoute({ view: "glacier", id: glacier.id, trace: selected, scene: sceneId,
      sensors: sensors.size < available.length ? chosen().sensors : undefined,
      seasons: seasons.size < SEASONS.length ? chosen().seasons : undefined,
      color: bySeason.checked ? "season" : undefined, others: others.checked || undefined, at: [lng, lat, map.getZoom()] }));
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement && e.target.type !== "checkbox") return; // sliders handle their own arrows
    if (e.target instanceof HTMLTextAreaElement) return; // the report comment: arrows move the cursor
    if (e.key === "ArrowLeft") move(-1);
    if (e.key === "ArrowRight") move(1);
  };
  addEventListener("keydown", onKey);
  update();
  return () => { removeEventListener("keydown", onKey); map.remove(); };
}

let shown: string | undefined; // the scene on the map, or being loaded for it
type Corners = [[number, number], [number, number], [number, number], [number, number]];

/** Fetch the preview, warp it into Web Mercator (src/warp.ts) and show it under the traces. */
async function showScene(map: MapLibre, scene: Scene | undefined) {
  if (shown === scene?.id && map.getLayer("scene")) return;
  shown = scene?.id;
  if (map.getLayer("scene")) map.setLayoutProperty("scene", "visibility", "none"); // never show a stale scene
  if (!scene) return;

  const warped = warpToMercator(await loadPixels(imageUrl(DATA_BASE_URL, scene.image)), scene.corners, inferZone(scene.corners));
  if (shown !== scene.id || !map.style) return; // another scene was picked, or the view closed, meanwhile

  const image = new ImageData(warped.image.data as Uint8ClampedArray<ArrayBuffer>, warped.image.width, warped.image.height);
  const coordinates = warped.corners as Corners;
  const source = map.getSource<ImageSource>("scene");
  if (source) source.updateImage({ image, coordinates });
  else {
    map.addSource("scene", { type: "image", coordinates });
    map.getSource<ImageSource>("scene")!.updateImage({ image, coordinates });
    map.addLayer({ id: "scene", type: "raster", source: "scene", paint: { "raster-fade-duration": 0 } }, "traces");
  }
  map.setLayoutProperty("scene", "visibility", "visible");
}

function renderSceneInfo(box: HTMLElement, trace: Trace | undefined, ranked: { scene: Scene; share: number }[],
                         scene: Scene | undefined, choose: (id: string) => void) {
  if (!trace) return box.replaceChildren();
  if (!scene) return box.replaceChildren(el("p", { className: "note" }, "No scene available for this date."));
  const scenes = ranked.map((r) => r.scene);
  const k = scenes.indexOf(scene);
  const share = Math.round(ranked[k].share * 100);
  const pick = (d: number) => () => choose(scenes[(k + d + scenes.length) % scenes.length].id);
  box.replaceChildren(
    scenes.length > 1
      ? el("div", { className: "stepper" },
          el("button", { title: "Previous scene", onclick: pick(-1) }, "‹"),
          el("span", {}, `Scene ${k + 1} of ${scenes.length} on this date`),
          el("button", { title: "Next scene", onclick: pick(1) }, "›"))
      : el("p", {}, "Scene"),
    el("p", { className: "scene-id" }, scene.id),
    el("p", { className: share < 99 ? "note" : "" }, share >= 99 ? "Holds the whole trace." : `Holds ${share}% of the trace.`),
    el("p", { className: "credit" }, credit(scene)),
  );
}

function credit(scene: Scene) {
  return scene.sensor.startsWith("S")
    ? `Contains modified Copernicus Sentinel data ${scene.date.slice(0, 4)}, processed in Google Earth Engine.`
    : "Landsat imagery courtesy of the U.S. Geological Survey, processed in Google Earth Engine.";
}
