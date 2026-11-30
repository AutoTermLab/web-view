-- One row per report. Reports are only ever added; see docs/feedback-plan.md §1.
CREATE TABLE reports (
  id           INTEGER PRIMARY KEY,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  trace_id     TEXT NOT NULL,
  reasons      TEXT NOT NULL,           -- JSON array of codes in list order, e.g. ["offset","cloud"]
  comment      TEXT,                    -- plain text, never rendered as HTML
  scene_id     TEXT,                    -- the scene shown when reporting
  data_version TEXT NOT NULL,
  app_version  TEXT NOT NULL,
  reporter     TEXT NOT NULL,           -- salted hash of the IP (src/reporter.ts); never the IP itself
  UNIQUE (trace_id, reporter)
);
CREATE INDEX reports_created_at ON reports (created_at);
