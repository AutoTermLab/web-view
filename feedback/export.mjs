// npm run export [-- --local] [-- --since YYYY-MM-DD]: writes reports.csv from the D1 database (docs/feedback-plan.md §3).
// Runs on the developer's machine; --remote (the default) needs `wrangler login` once.

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { toCsv } from "./csv.mjs";

const { values } = parseArgs({ options: { local: { type: "boolean" }, since: { type: "string" } } });
if (values.since && !/^\d{4}-\d\d-\d\d$/.test(values.since)) throw new Error("--since takes a date: YYYY-MM-DD");

// The date is checked above, so it's safe to put in the SQL (wrangler d1 execute takes no parameters).
const where = values.since ? ` WHERE created_at >= '${values.since}'` : "";
const output = execFileSync("npx", ["wrangler", "d1", "execute", "autoterm-feedback", values.local ? "--local" : "--remote",
  "--json", "--command", `SELECT * FROM reports${where} ORDER BY id`], { encoding: "utf8", maxBuffer: 1 << 30 });
const rows = JSON.parse(output)[0].results;
writeFileSync("reports.csv", toCsv(rows));
console.log(`reports.csv: ${rows.length} report${rows.length === 1 ? "" : "s"}${values.local ? " (local database)" : ""}`);
