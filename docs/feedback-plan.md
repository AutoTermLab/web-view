# Trace feedback plan: reporting bad traces from the viewer

Status: draft for review, 2026-11-30. Builds on `main` at `6fad2d3`. Option A from the 2026-11-30 discussion: the static site posts each report to a Cloudflare Worker, which checks it with Turnstile and stores it in D1. Everything stays on Cloudflare's free tier.

Decisions taken 2026-11-30 are at the end of this file: anyone can report without signing in, reports stay private, flags only, the developer's error list, dependencies approved, `autoterm-feedback.bandicoots.net`, several reasons per report, CSV export.

## Summary

| # | Feature | Branch | Complexity | Confidence | New dependency |
|---|---|---|---|---|---|
| 0 | Cloudflare setup: D1 database, Turnstile widget, Worker domain (developer, dashboard) | — | Low | High | None |
| 1 | The Worker: `POST /reports`, validation, Turnstile check, rate limit, D1 insert | `feature/feedback-worker` | Medium | Medium–high | `wrangler`, `@cloudflare/vitest-plugin` (in `feedback/` only; approved 2026-11-30) |
| 2 | "Report this trace" form in the trace inspector | `feature/feedback-form` | Low–medium | High | None (the Turnstile script loads from Cloudflare at runtime) |
| 3 | Reading the reports: `npm run export` writes `reports.csv`; a few saved queries | in 1 | Low | High | None (Node standard library) |

**Complexity** is the amount of new code and moving parts. **Confidence** is how sure I am that it works as described, first time, without surprises.

**Order:** 1 is built and tested locally (Wrangler's local D1, Turnstile test keys) before any Cloudflare setup. Then 0, so the developer can deploy 1. Then 2, which is hidden until its two build variables are set, so it can merge before the Worker is live.

## How it fits together

```
Viewer (GitHub Pages)                      Cloudflare
┌──────────────────────────┐  1. widget   ┌──────────────────────────┐
│ Trace inspector          │─────────────▶│ Turnstile                │
│  "Report this trace"     │◀─────────────│  (gives a one-use token) │
│  reasons, comment        │    token     └────────────▲─────────────┘
└────────────┬─────────────┘                           │ 3. siteverify
             │ 2. POST JSON + token       ┌────────────┴─────────────┐
             └───────────────────────────▶│ Worker                   │
                                          │ autoterm-feedback.       │
                                          │   bandicoots.net         │
                                          │  checks → INSERT         │
                                          └────────────┬─────────────┘
                                                       ▼
                                          ┌──────────────────────────┐
  Developer's machine ◀── wrangler d1 ────│ D1: autoterm-feedback    │
  (export, queries)       export          └──────────────────────────┘
```

- **No read endpoint.** The Worker only accepts new reports. Reports are read with Wrangler from the developer's machine, so there is no admin page, password or token to leak.
- **No secrets in the site.** The Turnstile site key is public by design. The Turnstile secret and the hashing salt are Worker secrets.
- **Separate subdomain.** `autoterm-feedback.bandicoots.net` keeps the Worker away from the data domain's Cache Rule (which makes everything on `autoterm.bandicoots.net` cacheable) and from R2.

---

## Development loop: everything runs locally first

Checked in the sandbox on 2026-11-30 with Wrangler 4.169.1 and a throwaway Worker: `wrangler dev` runs the Worker in Cloudflare's own runtime (`workerd`) on `localhost:8787`, with a local D1 database (a SQLite file under `feedback/.wrangler/state/`, git-ignored). Rows written by the Worker were read back with `wrangler d1 execute --local`; the rate limiting binding was enforced locally (limit 3: the 4th request got 429); and Turnstile's always-pass test secret was accepted by the real `siteverify` (hostname `example.com`). No Cloudflare account or login is needed for any of this.

| Step | Command (from `feedback/` unless noted) | What it uses |
|---|---|---|
| Unit and handler tests | `npm test` | Vitest inside `workerd`; a local D1 built from `migrations/`, emptied before each test; a fake Turnstile and rate limiter |
| Create the local database | `npx wrangler d1 migrations apply autoterm-feedback --local` | Once, or after deleting `.wrangler/` to start clean |
| Run the Worker | `npx wrangler dev` (port 8787) | Local D1, `.dev.vars` (test secret, `localhost:5173` origin) |
| Run the viewer against it | in `app/`: `VITE_FEEDBACK_URL=http://localhost:8787 VITE_TURNSTILE_SITEKEY=<always-pass test key> npm run dev` | The real form and the real Turnstile widget, in test mode |
| Look at what was stored | `npm run export -- --local`, or `npx wrangler d1 execute autoterm-feedback --local --command "SELECT …"` | The local D1 |
| Browser check | `tools/browser/` probe and screenshots, as for the rest of the app | Both servers above |

- **The loop:** write a failing test, change `src/`, `npm test`; then try it by hand in the viewer with `wrangler dev`, which reloads on save.
- **Turnstile test keys** make every step reproducible: an always-pass and an always-fail site key and secret, so both paths can be tried in the real widget. They need `challenges.cloudflare.com`, which the sandbox reaches.
- **What can't be tested locally:** the custom domain and its certificate, the real Turnstile site key's hostname check, and the free-plan limits. They're checked once after deploy (§1, "After deploy").
- **Deploy** is the only step that needs Cloudflare credentials, so it stays with the developer (§0). The same code runs; only `wrangler.toml`'s production values and the secrets differ.

---

## 0. Cloudflare setup (developer, dashboard and Wrangler)

Done once, after feature 1 passes its tests and before it's deployed. Credentials stay on the developer's machine, like the R2 uploads.

**Done 2026-12-01** (steps 1–4 and 6; step 5 not needed, the rate limiting binding deployed). Wrangler ran in a `node:22` container with an API token, so no local Node install is needed. Checked from the sandbox: `GET /` 404; preflight from `https://autotermlab.github.io` 204 with its CORS headers, from another origin 403 with none; `GET /reports` 405; wrong content type 415; broken JSON 400; unknown reason 400; a well-formed report with a fake Turnstile token 403 (so the salt is set, the rate limiter and `siteverify` answer, and nothing was stored). Left: one real report from the live site, then delete it.

1. **D1:** `npx wrangler d1 create autoterm-feedback` (from `feedback/`). Put the printed `database_id` in `feedback/wrangler.toml`. Apply the schema: `npx wrangler d1 migrations apply autoterm-feedback --remote`.
2. **Turnstile:** Dashboard → Turnstile → Add widget. Name "AutoTerm trace reports", hostname `autotermlab.github.io`, mode **Managed**. This gives a site key (public) and a secret key.
3. **Secrets:** `npx wrangler secret put TURNSTILE_SECRET` and `npx wrangler secret put REPORTER_SALT` (a random string, e.g., `openssl rand -hex 32`). Keep a copy of the salt in a password manager: a new salt makes reporters unrecognisable for de-duplication.
4. **Deploy:** `npx wrangler deploy`. The Worker attaches to `autoterm-feedback.bandicoots.net` as a Custom Domain (set in `wrangler.toml`; Cloudflare creates the DNS record and certificate). `workers_dev = false` and `preview_urls = false`, so the custom domain is the only way in.
5. **Rate limit:** if the Workers rate limiting binding isn't available on the free plan (see Risks), add the free plan's one WAF rate limiting rule instead: hostname `autoterm-feedback.bandicoots.net`, 10 requests per 10 s per IP, block for 10 s.
6. **Repo variables** (GitHub → Settings → Secrets and variables → Actions → Variables): `FEEDBACK_URL` = `https://autoterm-feedback.bandicoots.net`, `TURNSTILE_SITEKEY` = the site key from step 2.
7. **Sandbox firewall:** allow `autoterm-feedback.bandicoots.net`, so the checks after deploy can run from the sandbox.

---

## 1. The Worker (`feature/feedback-worker`)

### Files

A new top-level folder, its own npm package, so the app's dependencies don't change:

```
feedback/
  package.json        wrangler 4.163.0, vitest 4.1.12 (same as app/), @cloudflare/vitest-plugin 1.8.3, typescript 7.0.2
  wrangler.toml       name, custom domain, D1 binding, rate limit binding, vars
  migrations/         the reports table (0001_reports.sql), applied the same way in tests, locally and on Cloudflare
  env.d.ts            types for the secrets, which `wrangler types` can't see
  vitest.config.ts    the Workers test plugin, with test secrets
  .dev.vars.example   copied to .dev.vars (local only, git-ignored): Turnstile test secret, a dev salt, localhost origin
  .wrangler/          local only, git-ignored: the local D1 database and Wrangler's cache
  src/index.ts        request handling: the order of checks below
  src/validate.ts     pure functions: parse and check the body
  src/reporter.ts     the salted IP hash
  csv.mjs, export.mjs the CSV export (feature 3), run on the developer's machine
  test/*.test.ts
  README.md           local run, deploy, export (feature 3)
```

### The request, check by check

Each step rejects early, so the costly checks (Turnstile, D1) only run for well-formed requests.

| # | Check | On failure |
|---|---|---|
| 1 | Path is `/reports`. Method is `POST`, or `OPTIONS` for the CORS preflight | 404 / 405 |
| 2 | `Origin` is in `ALLOWED_ORIGINS` (production: `https://autotermlab.github.io` only) | 403 |
| 3 | `Content-Type: application/json`; body at most 2,048 bytes (read with a cap, not trusting `Content-Length`) | 415 / 413 |
| 4 | Body parses and passes `validate()` (rules below). Unknown fields are rejected | 400 with an error code |
| 5 | Rate limit, keyed by the reporter hash: 10 reports per 60 s | 429 |
| 6 | Turnstile `siteverify` with the token and the client IP: `success`, `hostname` equal to `EXPECTED_HOSTNAME`, `action` equal to `EXPECTED_ACTION` (`report`) | 403 (or 503 if siteverify can't be reached) |
| 7 | Daily cap: fewer than `DAILY_CAP` (2,000) reports in the last 24 h. Stops a flood from filling the free D1 write quota | 503 |
| 8 | `INSERT … ON CONFLICT (trace_id, reporter) DO NOTHING`, as a prepared statement | — |
| 9 | 201 `{"ok": true}`. A repeat report of the same trace by the same reporter also returns 201, so the response doesn't reveal what's stored | — |

Every response carries `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and, for allowed origins only, `Access-Control-Allow-Origin: <origin>` with `Vary: Origin`. Error bodies are `{"error": "<code>"}` with fixed codes. Exceptions are caught at the top, logged (`console.error`, visible in `wrangler tail`) and returned as a bare 500 with no detail.

### Body and validation rules

```jsonc
{
  "trace_id": "GID262_20130818_L8_2",   // required
  "reasons": ["offset", "cloud"],       // required: one or more codes from the list below
  "comment": "Cloud over the north half", // optional, ≤ 500 characters
  "scene_id": "LC08_L1TP_008011_…",     // optional: the scene shown when reporting
  "data_version": "v1",                 // required
  "app_version": "6fad2d3",             // required: the commit the site was built from, or "dev"
  "token": "<Turnstile token>"          // required, ≤ 2,048 characters; not stored
}
```

| Field | Rule | Why this rule |
|---|---|---|
| `trace_id` | `^GID\d{1,3}[a-z]?_\d{8}_(L5\|L7\|L8\|S1\|S2)(_\d{1,2})?$` | Matches every live ID (checked 2026-11-30 on GID1, 85, 262, 266, including `_2` suffixes) and the planned tributary keys (`GID28a`, plan §4.1) |
| `reasons` | an array of 1 to 8 codes from the list below, no repeats; stored as JSON in list order (`["offset","cloud"]`), whatever order they were sent in | Fixed list, so reports can be counted. Several at once, because causes and effects go together (cloud cover and an offset trace) |
| `comment` | trimmed; ≤ 500 characters; no control characters except newline; required when `reasons` includes `other` | Stored as plain text, never rendered as HTML |
| `scene_id` | `^[A-Za-z0-9_]{1,100}$` | Live scene IDs are letters, digits and `_`, at most 67 characters |
| `data_version` | `^v\d{1,3}$` | |
| `app_version` | `^([0-9a-f]{7,40}\|dev)$` | |

Not checked: whether the trace exists. The format check is enough to keep junk out, and a lookup would mean fetching the glacier's traces on every report. Reports on unknown IDs are dropped at export (feature 3).

**Reasons:** the developer's six errors (2026-11-30), plus `image_mismatch` and `other`. One list of checkboxes, in this order:

| Code | Label in the form |
|---|---|
| `offset` | Offset: the trace is shifted (translated) from the terminus |
| `fjord_wall_deviation` | Deviates at the fjord wall |
| `short_of_fjord_wall` | Doesn't reach the fjord wall |
| `past_glacier_edge` | Extends past the glacier's edge (onto rock or a neighbouring glacier) |
| `cloud` | Terminus obscured by cloud |
| `melange` | Terminus obscured by mélange |
| `image_mismatch` | The image doesn't match the trace (wrong scene or misaligned image) |
| `other` | Something else (please describe) |

- `image_mismatch` keeps problems with our scene links and the Landsat Tier 2 offsets (`resume.md`: median 30 m on L5 Tier 2) apart from errors in the trace itself, which would otherwise be reported as `offset`.
- `other` makes the comment required. A comment can be added to any report.
- Codes are only ever added, never renamed, so stored reports stay countable. Labels can be reworded at any time. A new code needs a change on both sides (Worker and app).

### Schema (`migrations/0001_reports.sql`)

```sql
CREATE TABLE reports (
  id           INTEGER PRIMARY KEY,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  trace_id     TEXT NOT NULL,
  reasons      TEXT NOT NULL,           -- JSON array of codes, e.g. ["offset","cloud"]
  comment      TEXT,
  scene_id     TEXT,
  data_version TEXT NOT NULL,
  app_version  TEXT NOT NULL,
  reporter     TEXT NOT NULL,           -- salted hash, see below
  UNIQUE (trace_id, reporter)
);
CREATE INDEX reports_created_at ON reports (created_at);
```

The glacier is the start of `trace_id`, so it isn't stored separately.

### The reporter hash (`src/reporter.ts`)

- `reporter` = the first 16 hex characters of HMAC-SHA256(`REPORTER_SALT`, address), using `crypto.subtle` (built in).
- The address is `CF-Connecting-IP`. For IPv6, only the /64 prefix is hashed, since one connection often has a whole /64 and could otherwise rotate through addresses.
- The raw IP is never stored or logged. Without the salt, the hash can't be reversed by trying all IPv4 addresses.
- Used for two things: one report per trace per reporter, and the rate limit key.

### Configuration (`wrangler.toml`)

- `[vars]`: `ALLOWED_ORIGINS = "https://autotermlab.github.io"`, `EXPECTED_HOSTNAME = "autotermlab.github.io"`, `EXPECTED_ACTION = "report"`, `DAILY_CAP = "2000"`.
- Secrets: `TURNSTILE_SECRET`, `REPORTER_SALT`.
- `.dev.vars` (local): Turnstile's always-pass test secret, a dev salt, `ALLOWED_ORIGINS = "http://localhost:5173"`, `EXPECTED_HOSTNAME = "example.com"` and `EXPECTED_ACTION` empty: the test secret returns that hostname and no action (checked 2026-11-30).
- Bindings: `DB` (D1), `LIMITER` (rate limiting, `simple = { limit = 10, period = 60 }`).

### Tests

- **Harness:** `@cloudflare/vitest-plugin` runs the tests inside the Workers runtime with a local D1 built from `migrations/`.
  - It's the new name of `@cloudflare/vitest-pool-workers`, which is deprecated and gets no more updates.
  - Versions are pinned to releases at least two weeks old (2026-11-16): plugin 1.8.3, which itself pins wrangler 4.163.0. It supports vitest `^4.1.0`, matching the app's 4.1.12.
  - Installed with `--legacy-peer-deps`, because of the npm 9 bug (`resume.md`).
  - Two things the tests work around: D1 storage persists between tests in a file, so the table is emptied before each test; the local rate limiter counts across tests, so the tests use a fake that always allows (the 429 path has its own test).
- **Turnstile in tests:** `siteverify` is passed into the handler, so tests use a fake that passes, fails, returns the wrong hostname or action, or throws. No network.
- **Cases:**
  - `validate()`: each field's good and bad values; live IDs (including `GID262_20130818_L8_2` and a 67-character scene ID); unknown fields; `reasons` empty, not an array, with an unknown code, with a repeat, or out of order (stored in list order); `other` without a comment; a 501-character comment; control characters.
  - Handler: wrong path, method, origin, content type; oversized body (with and without an honest `Content-Length`); preflight headers; Turnstile fail / wrong hostname / wrong action / unreachable; rate limit hit; daily cap hit; a good report lands in D1 with the right columns and no IP; a repeat report gives 201 and stays one row; a 500 doesn't leak its message.
  - Reporter hash: stable for one IP; differs with the salt; two IPv6 addresses in one /64 give one hash.
- **Local end-to-end:** `npx wrangler dev` (local D1, test keys) and the viewer on 5173 (feature 2), with a browser check that a report reaches the local D1.
- **After deploy (from the sandbox, once the firewall allows the host):** a preflight from the Pages origin gets the CORS headers; from another origin it doesn't; a POST without a valid token gets 403; `GET /` gets 404. No real reports are sent from the sandbox. The developer sends one real report from the deployed site and deletes it.

### Risks

- **Rate limiting binding on the free plan:** I believe the Workers rate limiting binding is available on all plans, but I couldn't confirm it (`developers.cloudflare.com` is blocked in the sandbox). Fallback: the WAF rule in §0 step 5. Turnstile, the per-trace uniqueness and the daily cap already bound the damage without it.
- **Free tier figures,** from memory and to check in the dashboard: Workers 100,000 requests a day; D1 5 GB, 5 million rows read and 100,000 rows written a day; Turnstile free. At 2,000 reports a day the daily cap's `COUNT` reads at most 2,000 rows per report. On the free Workers plan, going over a limit makes requests fail; it doesn't create a bill.
- **Ballot stuffing:** someone using many IPs and solving Turnstile each time can still add reports. The reports are a pointer for review, not a verdict, and corrections to the data stay with the developer and the authors.

---

## 2. The report form (`feature/feedback-form`)

### Build configuration
- Two new optional build variables: `VITE_FEEDBACK_URL` and `VITE_TURNSTILE_SITEKEY`, read in a new `app/src/feedback.ts`. **When either is empty, the button isn't shown,** so CI, forks and local builds without them behave as today.
- `VITE_APP_COMMIT`: `${{ github.sha }}` in `.github/workflows/pages.yml`; `dev` locally.
- `pages.yml` passes `vars.FEEDBACK_URL` and `vars.TURNSTILE_SITEKEY`, the same way as `DATA_BASE_URL`.

### UI
- In the trace inspector (`renderSceneInfo`, `app/src/views/glacier.ts`), under the scene details: a text button, "Report a problem with this trace".
- Clicking it opens a small form in place: the reasons as one list of checkboxes (at least one needed), an optional comment (`maxlength=500`, with a counter), the Turnstile widget, and Send / Cancel. One line under it: "Sent to our server on Cloudflare. We store your report and a one-way hash of your IP address, nothing else."
- **Turnstile loads only when the form is first opened** (`api.js?render=explicit`), so no third-party script runs for people who never report. The widget is rendered with `action: "report"` and reset after each send, since a token works once.
- After sending: "Thanks, your report was recorded." The button for that trace then reads "Reported", for this visit only. Errors: "Couldn't send the report. Please try again later." (429: "Too many reports in a short time. Please wait a minute.")
- Changing trace closes the form. Native form controls, so it works by keyboard and screen reader; focus moves to the first reason when the form opens and back to the button when it closes.

### Code
- `app/src/feedback.ts`: `REASONS` (codes and labels), `reportBody(trace, reasons, comment, sceneId, version)`, `sendReport(url, body)`, `loadTurnstile()`.
- The code list is in both `app/src/feedback.ts` and `feedback/src/validate.ts`. Two copies of a short list are simpler than a shared package; a test on each side pins the list.

### Tests
- Vitest: `reportBody` (fields, trimming, reasons in list order, scene present or absent, `other` needs a comment); `sendReport` with a stubbed `fetch` for 201, 400, 429 and a network error.
- Browser (`tools/browser/`): with the variables unset, no button; with them set (Turnstile test site key, local `wrangler dev`), open GID278, select a trace, send a report, see the thanks message, and find the row in the local D1.
- Probe: no console errors on `#/`, `#/list`, GID278 and GID85, with and without the variables.

**As built (2026-11-30):**
- `app/src/feedback.ts` (reasons, form rules, request body, sending, Turnstile loader) and `app/src/views/report.ts` (the form). In `glacier.ts` the box sits under the scene details. After the developer's review (2026-12-01) the panel has three tabs (Traces, Filters, Download), and the box sits at the bottom of the "Selected trace" card on the Traces tab, under the image opacity. It is created only when both variables are set.
- **The reason codes aren't copied by hand:** the app's test imports the Worker's list (`feedback/src/validate.ts`) and checks they match, so the two can't drift.
- **Fix found while building:** ← and → stepped to another trace even while typing a comment, which closed the form and lost the text. The key handler now ignores the comment box. Checked in the browser before and after.
- **Checked in headless Chrome** against `wrangler dev`, with Turnstile's always-pass test key:
  - the widget passes in about 2.3 s;
  - a report with two reasons and a comment containing quotes and `=1+1` arrived in the local D1 as sent, with the scene and data version;
  - the button then reads "Reported: thank you";
  - with the Worker stopped, the form stays open with "Couldn't send the report. Please try again later.";
  - at 390 px wide the form, comment, widget and buttons fit.
- Without the variables there's no report element, and the probe finds no console errors on the four pages; with them, none either.
- 8 new tests (45 in `app/`). Not checked: a real screen reader, and the real (non-test) Turnstile key, which only works on `autotermlab.github.io`.

---

## 3. Reading the reports (in `feature/feedback-worker`, documented in `feedback/README.md`)

Reports sit in the D1 database until exported. Everything runs from `feedback/` on the developer's machine, after `npx wrangler login` once.

### CSV export

```bash
npm run export                    # writes reports.csv: every report, oldest first
npm run export -- --since 2027-01-01
npm run export -- --local         # the local database from `wrangler dev`, for testing
```

- `feedback/export.mjs` (Node standard library only, with the CSV writer in `feedback/csv.mjs`) runs `wrangler d1 execute autoterm-feedback --remote --json` with a fixed `SELECT`, then writes the CSV.
- Columns: `id`, `created_at`, `glacier` (taken from `trace_id`), `trace_id`, `date`, `sensor` (both from `trace_id`), `reasons` (joined with `;`, e.g. `offset;cloud`), `comment`, `scene_id`, `data_version`, `app_version`. `reporter` is left out, since a spreadsheet doesn't need it. UTF-8 with a byte-order mark, so Excel shows `mélange` correctly.
- **Quoting:** every field that holds a comma, quote or line break is quoted (RFC 4180), so comments can't break the columns.
- **Formula injection:** a comment starting with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'`, so Excel or Sheets shows it as text instead of running it as a formula.
- **Tests:** vitest on the CSV writer: commas, quotes, line breaks, `mélange`, each formula prefix, an empty comment; and the `trace_id` split, including `_2` suffixes.

### Other commands

```bash
# everything, as SQL (for a backup or to load into SQLite)
npx wrangler d1 export autoterm-feedback --remote --output reports.sql

# counts per trace and reason, as JSON (one report with two reasons counts once under each)
npx wrangler d1 execute autoterm-feedback --remote --json --command \
  "SELECT trace_id, r.value AS reason, COUNT(*) AS n FROM reports, json_each(reports.reasons) AS r GROUP BY trace_id, reason ORDER BY n DESC"

# the last week's comments
npx wrangler d1 execute autoterm-feedback --remote --json --command \
  "SELECT created_at, trace_id, reasons, comment FROM reports WHERE comment IS NOT NULL AND created_at > datetime('now','-7 days') ORDER BY created_at DESC"
```

- Reports on trace IDs that don't exist in the data version they name are dropped when the export is used.
- Treat comments as untrusted text: read them in the CSV or a text tool, not a browser, and never paste them into HTML.
- Deleting a report: `DELETE FROM reports WHERE id = …` through the same command.

---

## Security summary

| Threat | Control | Tested in |
|---|---|---|
| Bots and scripted spam | Turnstile, checked on the server (success, hostname, action) | 1: handler tests |
| Flooding from one source | Rate limit per reporter hash; WAF rule as fallback | 1 |
| Filling the free quota | Daily cap of 2,000; one report per trace per reporter | 1 |
| SQL injection | Prepared statements only | 1: hostile strings in every field land as plain text |
| Stored XSS | Strict formats for every field except `comment`; `comment` is never rendered as HTML (export only) | 1, 3 |
| Formulas in comments run by a spreadsheet | The CSV export prefixes them with `'` | 3 |
| Oversized or malformed input | 2 KB cap read from the stream; JSON only; unknown fields rejected | 1 |
| Calls from other sites in a browser | CORS allows only the Pages origin; Turnstile's hostname check backs it up | 1 |
| Leaked secrets | No secrets in the site or repo; Worker secrets only; `.dev.vars` git-ignored | Review |
| Personal data | No cookies or accounts; salted, truncated IP hash; raw IP never stored or logged; a one-line notice on the form | 1, 2 |
| Data exposure | No read endpoint; reports read with Wrangler by the developer | 1: every other path gets 404 |
| Error detail leaks | Fixed error codes; bare 500 | 1 |
| Unexpected bill | Free Workers plan fails over its limits rather than billing; the billing alert (`docs/temp-data-to-find.md` C) still worth setting | §0 |

## Later

- **Public counts:** publish per-trace report counts as a JSON file with each data version; the inspector shows "Reported by 3 people" and a "hide reported traces" filter.
- **"Looks good" votes,** as a separate report kind, not a reason code, since "good" can't be combined with an error.
- **Review mode:** step through a glacier's traces and press G or B. Needs a session token from the Worker (one Turnstile check per session, not per trace) and a higher rate limit for it.
- **Invite codes** for known reviewers, so their reports can be weighted.
- **"Discuss on GitHub" link** (option B): a prefilled issue form, for longer reports.

## Before the final merge of each branch

- `npm test` in `feedback/`; `npm test` and `npm run build` in `app/`; `uv run pytest` in `prep/`.
- The browser probe and screenshots on `#/`, `#/list`, GID278 and GID85, with and without the feedback variables.

## Decisions (2026-11-30)

1. **Who can report:** anyone, with no sign-in.
2. **Reports are private,** in general. Publishing counts stays under "Later".
3. **Flags only.** "Looks good" votes stay under "Later".
4. **Reasons:** the developer's six errors (offset (translated), deviates at the fjord wall, doesn't reach the fjord wall, extends past the glacier's edge, cloud, mélange), plus `image_mismatch` and `other`, in one list (§1).
5. **Dependencies approved:** `wrangler` and `@cloudflare/vitest-pool-workers` (since renamed `@cloudflare/vitest-plugin`), as dev dependencies of `feedback/`.
6. **Subdomain:** `autoterm-feedback.bandicoots.net`.
7. **Several reasons per report:** yes, as checkboxes.
8. **Comments:** optional on any report, required with `other`.
9. **Daily cap:** 2,000 reports a day.
10. **Export:** a CSV, from `npm run export` (§3).
11. **Glacier edge reason:** "Incorrect glacier boundary" means the trace runs past the glacier's edge. Code `past_glacier_edge`, label "Extends past the glacier's edge (onto rock or a neighbouring glacier)".
