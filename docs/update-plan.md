# Viewer update plan: overview map, season filter, coverage chart, downloads

Status: decisions taken 2026-11-04 (see the end); ready to build. Builds on `main` at `54a6302` (trace imagery viewer, Positron basemap).

Five features. Each gets its own branch, is reviewed, and is merged into `main` with `--no-ff`, in the order below. They cover parts of milestones M3 and M4 (`docs/implementation-plan.md` §10). When one merges, update that table.

## Summary

| # | Feature | Branch | Complexity | Confidence | New dependency |
|---|---|---|---|---|---|
| 0 | Serve the data from the custom domain instead of `r2.dev` (**done**) | `feature/custom-domain` | Low | High | None |
| 1 | Overview map as the index page; table kept at `#/list` (**done**) | `feature/overview-map` | Low–medium | High | None |
| 2 | Season filter in the glacier view, plus coloring the traces by season (**done**) | `feature/season-filter` | Low | High | None |
| 3 | Trace coverage over time (year × month), plus a resizable panel (**done**) | `feature/coverage-chart` | Medium | High | None (hand-drawn SVG) |
| 4 | Download the traces as a zipped shapefile (**done**) | `feature/trace-download` | Medium | High | None (own zip and shapefile writers) |
| 5 | Download the scene previews as a zip (**dropped** 2026-11-05: unlikely to be used) | `feature/image-download` | Medium–high | Medium | None (reuses the zip writer from 4) |

**Complexity** is the amount of new code and moving parts. **Confidence** is how sure I am that it works as described, first time, without surprises.

**Order:**
- 0 can go in any time once the domain is live; it must come before 5 is shared.
- 1 is independent.
- 2 comes before 3 so that the chart can follow the season filter.
- 4 builds the zip writer that 5 reuses.
- 5 goes last because it carries the most risk: the rate limit and memory use on large glaciers.

---

## 0. Custom domain (`feature/custom-domain`)

**Developer steps (Cloudflare dashboard):** connect a subdomain to the bucket under R2 → Settings → Custom Domains; add a Cache Rule for it; set the repo variable `DATA_BASE_URL`; allow the host in the sandbox firewall.

**Code (this branch):**
- Change the default `DATA_BASE_URL` in `app/src/data.ts`.
- Update the URL in `CLAUDE.md` and in plan §2, §7 and §12.

**Checks:**
- From the new host: headers, gzip pass-through, CORS for both origins, and `cf-cache-status` reading `HIT` on a second request.
- Browser probe on `#/` and a glacier.

Disable the `r2.dev` URL only after the deployed site has been switched over.

---

## 1. Overview map (`feature/overview-map`)

**What:** `#/` becomes a map of Greenland with one marker per glacier at its `lat`/`lon`. People recognise glaciers by where they are, not by their GID.
- Hovering a marker shows its name and GID.
- Clicking a marker opens the glacier view.
- The current table moves to `#/list`, unchanged. It stays the keyboard and screen-reader route.
- A visible "List of glaciers" link on the map page leads to the table, and the table links back.

**How:**
- One GeoJSON source is built from `glaciers.json`, which is already loaded, so no new requests are needed. All 295 glaciers have coordinates.
- The markers are a MapLibre `circle` layer, sized by trace count, with name labels at higher zoom.
- The map uses the same Positron basemap as the glacier view.
- `route.ts` gains `{view: "list"}` at `#/list`, and `#/` becomes `{view: "overview"}`. Old `#/` bookmarks still land on a page of glaciers.

**Kept out of scope:**
- **Colouring by length-change trend.** The plan calls for it, but the sign is unconfirmed (plan §11 Q9). The markers stay one neutral colour until then.
- **Map and table filters (M3).** They get a branch of their own later.

**Tests:**
- Vitest: the route round-trip for `#/`, `#/list` and the glacier route; the GeoJSON builder (count, coordinates, properties).
- Browser: a screenshot of `#/` and `#/list`, and a console probe.

**Risks:**
- In Web Mercator, north Greenland looks very large and glaciers on the coast overlap at low zoom. Circle layers handle this, with smaller radii at low zoom.
- Confidence is high: it reuses the map code already in `glacier.ts`.

---

## 2. Season filter (`feature/season-filter`)

**What:**
- Season chips (DJF, MAM, JJA, SON) in the glacier panel, next to the sensor chips.
- They filter the "other traces" layer, stepping through traces (previous and next) and the trace count.
- The selection goes in the URL (`?season=JJA`), so a view can be shared.

**How:**
- Every trace already has `season`, using meteorological seasons (plan §6.3), so no data change is needed.
- `visibleTraces(traces, sensors)` in `scenes.ts` gains a seasons argument.
- The map layer uses the same filter expression as the sensor filter.

**Caveat to show in the UI.** This is a data limit, not a code limit: 98% of winter (DJF) traces are from 2015 or later, and 88% are Sentinel-1. Before 2015 there are 493 DJF traces across all 295 glaciers. Optical sensors see nothing during the polar night. Comparing summer with winter therefore means comparing 2015 onward, and largely radar against optical. A short note under the chips says so.

**Tests:**
- Vitest: `visibleTraces` with seasons; the URL round-trip.
- Browser: GID85 with `season=DJF`, checking the count and that the console is clean.

**Added during the build (2026-11-05):** a switch between the Sensors and Seasons boxes colors the other traces by season instead of by sensor (`?color=season`). The seasons have their own palette, sharing no color with the sensors (`app/src/colors.ts`), and the swatches beside whichever boxes match the current coloring act as the legend.

**Decided:** the four meteorological seasons only. A custom month range (for example a May–September melt season, plan §11 Q2) may come later; it is a filter on the month of `date`, so this design leaves room for it.

---

## 3. Coverage over time (`feature/coverage-chart`)

**What:**
- A compact year × month grid in the glacier panel, covering 1984–2022.
- Each cell is shaded by the number of traces in that month.
- Empty cells are visibly empty, so the gaps stand out: the thin Landsat-only years before 2013 (about 1,000–3,000 traces a year across all glaciers, against 20,000–30,000 from 2016), the polar-night winters and the start of Sentinel-1 in 2015.
- Hovering a cell gives its count by sensor. Clicking a cell selects the first trace in that month.
- The grid follows the sensor and season filters. Months filtered out by season are dimmed rather than hidden, so the seasonal pattern stays readable.

**How:**
- The grid is computed from the `traces.geojson` already in memory, as a pure function `coverage(traces) → counts[year][month][sensor]`.
- It's drawn as plain SVG: 39 × 12 cells, about 100 lines.
- Plan §2 lists Observable Plot, but it isn't installed. A grid this simple doesn't need it, so no dependency is proposed.

**Tests:**
- Vitest: `coverage()` on a small fixture, including December assignment and filtered counts.
- Browser: GID85 and GID278 screenshots.

**Risks:** a few, all manageable.
- **Colour scale:** a sequential scale on a log or square-root count, since counts per month range from 1 to more than 100. It needs a colour-vision check (plan §8.3).
- **Phone width:** 39 columns become about 8 px wide in a 22 rem panel. That's readable, and the grid scrolls sideways if needed.

**As built (2026-11-05):**
- Five shades, doubling per step (1 | 2–3 | 4–7 | 8–15 | 16+), from one blue ramp checked against the panel in light and dark mode. In v1 the median glacier-month has 2 traces, 99% have at most 20 and the maximum is 32.
- The SVG scales with the panel instead of scrolling. The selected trace's month is outlined. The hover uses the SVG `<title>` tooltip (no touch or keyboard access yet; M5).
- **Resizable panel:** a divider with a grip between the map and the panel; drag it, or focus it and press ← →. The panel stays at least 288 px and the map at least 320 px. The width is remembered in the browser (`localStorage`); the divider is hidden at phone width.

---

## 4. Trace download as a zipped shapefile (`feature/trace-download`)

**What:**
- A "Download traces (shapefile, .zip)" button in the glacier panel.
- Next to it, a direct link to the full-resolution GeoPackage, which is already in the bucket (`files.download_traces`) but not yet linked from the app.

**Decided: option A** (the viewer's geometry, built in the browser). The other options are kept for reference.

| Option | Geometry | Storage | Work | Confidence |
|---|---|---|---|---|
| **A (recommended)** Built in the browser from the loaded `traces.geojson` | Simplified display geometry, within 6 m of the original (plan §6.2) | None | Shapefile writer (`.shp`, `.shx`, `.dbf`, `.prj`, `.cpg`) and a zip writer, about 200 lines in total | High |
| B Built in the browser from the GeoPackage | Full resolution | None | Needs `sql.js` (about 1 MB WebAssembly), a new dependency, plus GeoPackage geometry parsing | Medium |
| C Pre-built by `prep/` and uploaded | Full resolution | Roughly +1–3 GB, past the 10 GB free tier (now 9.97 GB), about $0.015 per GB-month over | Prep step, upload, and a path not listed in the immutable `glaciers.json`, so the app has to build it by convention | High, but costs storage and an upload |

**Why A:**
- It downloads nothing extra and is instant.
- Full resolution stays one click away as the GeoPackage, which QGIS and ArcGIS Pro open directly.
- A small exclamation icon next to the button shows, on hover: "Simplified display geometry, within 6 m of the original. For full resolution, download the GeoPackage." The icon is also focusable, so the message shows on keyboard focus and on tap (a hover-only tooltip would hide it from keyboard and touch users).
- The zip includes the same message as a `README.txt`, so it travels with the file.

**Shapefile details:**
- Geometry type PolyLine, in EPSG:4326, with a `.prj` (WGS84 WKT) and a `.cpg` (UTF-8).
- DBF fields, which are limited to 10 characters: `trace_id`, `date` (D), `sensor`, `season`, `uncert_m`, `status`.
- The download follows the current sensor and season filters, so the file name records them (for example, `GID85_traces_S1-S2_DJF.zip`).
- The zip uses the store method (no compression) with CRC-32. `CompressionStream("deflate-raw")` can shrink it later if needed.

**Tests:**
- Vitest: the zip writer's CRC-32 against known values; the shapefile header and record lengths on a two-trace fixture.
- Round trip: a test script reads the zip with `pyogrio` (`uv run`), which is already a prep dependency. It checks the count, the fields and that every vertex matches.
- Browser: click the button and check that a file is produced (the probe captures the blob size).

**Risks:**
- The largest glacier's display traces are 3.1 MB gzipped, about 20–30 MB as a shapefile, which is fine in memory.
- The shapefile format itself is well documented. The format's own limits (2 GB, 10-character field names) don't apply here.

**As built (2026-11-05):**
- `app/src/zip.ts` (stored entries, CRC-32, returns a Blob so feature 5 can reuse it), `app/src/shapefile.ts`, `app/src/download.ts` (file name, `README.txt` with the note, filters, data version, field meanings and the citation). Under a "Download" heading, the button reads "N traces (shapefile)" and follows the filters.
- **Round trip checked**, with one-off scripts that were not kept: the zip from the real button, captured in the browser, read with GDAL (`pyogrio`) and compared with `traces.geojson`. GID85 filtered to DJF (37 traces), GID278 with all traces (982) and GID278 filtered to MAM (274): the CRCs are valid, GDAL reads EPSG:4326 lines in UTF-8, `date` comes through as a date and `uncert_m` as a float, and every attribute and every vertex matches exactly. A wrong filter was caught (274 traces against 384 expected).
- **Size and speed:** GID85, the largest trace file, gives an 8.5 MB zip in 133 ms; GID112, the most traces (1,547), 1.7 MB in 48 ms.
- Not checked: opening the files in QGIS or ArcGIS by eye.

---

## 5. Scene preview download as a zip (`feature/image-download`)

**Dropped (2026-11-05):** the developer judged it unlikely to be used. It was mostly built, then discarded unmerged. What the attempt found, for a later try:
- **World files don't work for AVIF.** GDAL 3.11.4's AVIF driver ignores a `.wld` (also `.avifw`, `.afw`, `.aw`) and a `.prj` next to the image, so QGIS would not place it. A GDAL sidecar `<image>.avif.aux.xml` with `<SRS>EPSG:326zz</SRS>` and a `<GeoTransform>` does work.
- **Checked on GID278 (DJF, 114 scenes)** with GDAL: every preview opened with its `.aux.xml`, the image size read from the AVIF `ispe` box matched GDAL's, and the corners landed within 0.56 m of `images.json` (which rounds them to about 1 m).
- **Speed:** about 19 previews a second from the custom domain with 4 requests at a time, so GID278's 1,145 take about a minute. 156 of 295 glaciers have more than 1,000 scenes; GID91 has 7,633 (593 MB). The GID91 run was stopped before it finished, so memory use at that size is untested.

The original plan follows.

**What:** a "Download scenes (.zip)" button for the previews of the currently filtered traces.

**Contents of the zip:**
- **The AVIF previews, unchanged,** so the zip holds the same images the viewer shows.
- **A world file (`.wld`) and a `.prj` for each image,** in the scene's own UTM zone. Both come from the corners, using the `inferZone` and `toUtm` already in `warp.ts`, so GIS software can place the image.
- **A `scenes.csv`** with scene id, date, sensor, UTM zone, corners and linked trace ids.

**Scale:**

| Per glacier | Median | 90th percentile | Max (GID91) |
|---|---|---|---|
| Previews | 1,028 | 1,677 | 7,633 |
| Size | 8 MB | 37 MB | 675 MB |

**Rate limit:** each preview is a separate request. `r2.dev` returned HTTP 429 at 16 parallel requests (plan §12), so the download fetches 2–4 at a time and backs off on 429.

**Time:** at roughly 10 files per second:

| Case | Time |
|---|---|
| Median glacier | about 2 minutes |
| Largest glacier | about 13 minutes |

**UI:**
- A progress bar and a Cancel button.
- A warning above roughly 1,000 scenes, suggesting a narrower filter.

**Memory:** the zip is built from `Blob` parts, which browsers can spill to disk. 675 MB works in desktop Chrome and Firefox. It may fail on phones, so the button is hidden at phone width.

**Decided: A,** in the browser, as above, sized by the filters. It needs no storage and no upload. For reference, the rejected alternative:
- **(B)** Pre-built zips, one per glacier, in R2. That's +6.5 GB, so the total reaches about 16.5 GB, about $0.10 a month over the free tier. Each one is a single request and fast, but it's a large upload and doesn't follow the filters.

**Confidence is medium,** for three reasons:
- **Rate limit:** `r2.dev` limits aren't published. The move to the custom domain (feature 0) removes the concern and comes before this is shared.
- **GIS support for AVIF:** QGIS reads AVIF only when its GDAL build has the AVIF driver. That's true in recent QGIS on Windows and macOS, uncertain on Linux distribution builds. Fallback: convert to PNG in the browser through a canvas. That's lossless from the decoded preview, but files are several times larger and it takes longer.
- **World files:** they need checking in GDAL/QGIS. A `.wld` is recognised generically, but I'll verify that GDAL picks it up for `.avif` and that the placement matches the trace.

**Tests:**
- Vitest:
  - the world-file maths against a UTM rectangle (reusing the `warp.test.ts` fixture);
  - the CSV rows;
  - the backoff logic with a stubbed `fetch` returning 429.
- Manual check: open one downloaded scene and its traces in QGIS and confirm they line up. I can check placement with GDAL in the sandbox, but not visually in QGIS.
- Browser: download from a small glacier (GID278) and check the zip's entry count.

---

## 6. More downloads and a link to the view (`feature/view-export`)

Asked for 2026-12-01: everything that was easy to add, grouped by scope in the Download tab. All built in the browser from loaded data except the last two links.

| Group | Files |
|---|---|
| This view (camera and link icons under the glacier's heading, on every tab) | Map image (PNG): the map at 2× or the screen's density, with a caption (glacier, date, sensor, trace, scene, image credit, data version, basemap credit), a key (selected trace, plus the sensors or seasons when the other traces are shown) and a scale bar. Copy link |
| Selected trace | GeoJSON, shapefile, scene image as PNG (the stored AVIF doesn't open in PowerPoint), scene image georeferenced (zip: PNG in Web Mercator, `.pgw`, `.prj`, README) |
| Shown traces | Shapefile (as before), GeoJSON, list as CSV (one row per trace, with its scenes). The simplified-geometry note is a line of text under them (it was a "!" icon) |
| Traces per month chart | SVG and PNG, with a title naming the filters and the key, in the light theme |
| All traces, full resolution | GeoPackage (as before), length-change time series as CSV (already in the bucket, not linked before), with a note that the sign is unconfirmed (plan §11.9) |
| Cite this data | The paper, data version, site and date, with a copy button |

- **The link holds the whole view:** the URL now also records the sensors (`sensor=`, repeated), the other traces (`others=1`) and the map position (`lon`, `lat`, `zoom`), and follows the map as it moves. Copying falls back to a selected text field where the clipboard is blocked.
- **Not done:** an animated time-lapse (needs an encoder library).
- **Checked:** 10 new tests (55 in `app/`). In headless Chrome every button produced its file; GDAL read the georeferenced scene's world file (GID278, 169 m pixels, top-left corner at 50.09° W, 69.27° N); a link with sensors, a season, the other traces and a position reopened as it was.

## 7. Filters tab shows how many are off (`feature/filter-count`)

Asked for 2026-12-01. The Filters tab reads "Filters (N off)", N being the unchecked sensor and season boxes, so a narrowed view shows from the other tabs too; plain "Filters" when none are off. Tab names stay on one line (slightly narrower padding, so "Filters (5 off)" fits the panel while selected). Checked: a new test (56 in `app/`); in headless Chrome the count follows the boxes and a link with filters.

## 8. Contact details (`feature/contact`)

Asked for 2026-12-01: the developer's name and email under "List of all glaciers" on the overview (with space above) and at the bottom left of the glacier panel (after the content when the panel scrolls). Worded so that only questions about the website come to the developer (option C of a brainstorm): "This website:" over "<name> (developer)" and the email, then "The data and research:" over "Zhang et al., 2023", linking to the paper (`PAPER_URL`, also used in the citation). To keep the address from scrapers it is never written out whole: `app/src/contact.ts` joins its two parts when the page runs, so neither the repo (public) nor the built files hold it, and a test scans every source file for an email-shaped string. A scraper that runs the page's JavaScript can still read it; nothing short of a click-to-reveal or a contact form stops that.

## Before the final merge of each branch

Run the full suite:
- `uv run pytest` (prep);
- `npm test` and `npm run build` (app);
- the browser probe and screenshots on `#/`, `#/list`, GID278 and GID85.

## Decisions (2026-11-04)

1. **Shapefile geometry:** A, the viewer's simplified geometry, built in the browser. A hover/focus icon explains it (§4).
2. **Image zip:** A, built in the browser and limited by the filters (§5).
3. **Seasons:** the four meteorological seasons only, for now. Custom months may come later (§2).
4. **Custom domain:** yes, before feature 5 is shared (§0).

## Decisions (2026-12-01)

1. **The site is live** at `https://autotermlab.github.io/web-view/` (the developer). Next: the `r2.dev` URL can be disabled once the live site is confirmed to read from `autoterm.bandicoots.net`. That's the default in `app/src/data.ts` unless the repo variable `DATA_BASE_URL` overrides it. The sandbox can't reach `autotermlab.github.io` to check.
2. **Coloring by season shows the other traces:** turning on "Color the traces by season" also turns on "Show the other traces", including when the page opens with `?color=season`. This answers the question left open when feature 2 was built (2026-11-05). Turning the switch off leaves the box as it is. Built on `feature/season-shows-others`: `parseRoute` reads `color=season` as also `others=1`, and the switch ticks the box.
3. **Still open, explained to the developer:**
   - recording each scene's Landsat tier (and the data version) in `images.json`, for the Tier 2 label (`docs/implementation-plan.md` §5.6, §8);
   - an `--images` mode for `prep/upload.sh`, to script the manual preview upload (`docs/imagery-procedure.md`, step 8).
4. **Deferred:** the questions for the dataset authors (`docs/implementation-plan.md` §11, items 4, 8 and 9).
