// The CSV for `npm run export` (export.mjs). Plain JavaScript so Node runs it as is; tested in test/csv.test.ts.

const COLUMNS = ["id", "created_at", "glacier", "trace_id", "date", "sensor", "reasons", "comment", "scene_id",
  "data_version", "app_version"]; // the reporter hash is left out: a spreadsheet doesn't need it

/** "GID262_20130818_L8_2" → { glacier: "GID262", date: "2013-08-18", sensor: "L8" } */
export function splitTraceId(id) {
  const [glacier, ymd, sensor] = id.split("_");
  return { glacier, date: `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}`, sensor };
}

/** One CSV field: a leading ' stops spreadsheets running formulas; quoted when needed (RFC 4180). */
export function cell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Rows from the reports table → CSV text, with a byte-order mark so Excel reads UTF-8. */
export function toCsv(rows) {
  const lines = rows.map((row) => {
    const values = { ...row, ...splitTraceId(row.trace_id), reasons: JSON.parse(row.reasons).join(";") };
    return COLUMNS.map((column) => cell(values[column])).join(",");
  });
  return `﻿${[COLUMNS.join(","), ...lines].map((line) => `${line}\r\n`).join("")}`;
}
