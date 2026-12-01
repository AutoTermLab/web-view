# Trace report Worker

Accepts "Report a problem with this trace" reports from the viewer and stores them in a Cloudflare D1 database. The design, the checks and the security reasoning are in `docs/feedback-plan.md`.

```
src/index.ts       request handling: path, origin, size, validation, rate limit, Turnstile, daily cap, insert
src/validate.ts    the body's fields and the reason codes
src/reporter.ts    the salted IP hash
migrations/        the database schema (used by tests, local dev and Cloudflare alike)
csv.mjs, export.mjs  the CSV export
```

## Local development (no Cloudflare account needed)

```bash
npm ci                     # needs --legacy-peer-deps on npm 9 (its "edgesOut" bug)
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply autoterm-feedback --local   # once, or after deleting .wrangler/
npm test                   # inside workerd, with a local D1 and a fake Turnstile
npm run check              # generate the Worker types, then type-check
npm run dev                # the Worker on http://localhost:8787, with the local D1
npm run export -- --local  # reports.csv from the local D1
```

`.dev.vars` holds Cloudflare's public Turnstile test secret, which always passes and reports the hostname `example.com` with no action; `EXPECTED_HOSTNAME` and `EXPECTED_ACTION` are set to match. To try the form, run the viewer with `VITE_FEEDBACK_URL=http://localhost:8787` and the always-pass test site key (`docs/feedback-plan.md` §2).

## Deploying (developer's machine)

See `docs/feedback-plan.md` §0. In short: `npx wrangler login`; `npx wrangler d1 create autoterm-feedback` and put its id in `wrangler.toml`; `npx wrangler d1 migrations apply autoterm-feedback --remote`; `npx wrangler secret put TURNSTILE_SECRET` and `REPORTER_SALT`; `npx wrangler deploy`.

## Reading the reports

```bash
npm run export                          # reports.csv from Cloudflare: every report, oldest first
npm run export -- --since 2027-01-01
npx wrangler d1 export autoterm-feedback --remote --output reports.sql   # a full backup
```

Comments are untrusted text. The CSV quotes them and prefixes any that start like a formula with `'`, so a spreadsheet shows them as text. Don't paste them into HTML.
