-- Cloudflare D1 schema for the morning briefing worker.
-- Apply once per environment:
--   wrangler d1 execute morning-briefing --remote --file=./schema.sql
--   wrangler d1 execute morning-briefing --local   --file=./schema.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS feeds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  topic TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  ai_allowed INTEGER NOT NULL DEFAULT 0 CHECK (ai_allowed IN (0, 1)),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  last_status TEXT NOT NULL DEFAULT 'never'
    CHECK (last_status IN ('never', 'ok', 'partial', 'error', 'skipped')),
  last_collected_at TEXT,
  last_attempt_at TEXT,
  last_error TEXT,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_feeds_enabled_status
  ON feeds (enabled, last_status);
CREATE INDEX IF NOT EXISTS idx_feeds_last_collected
  ON feeds (last_collected_at);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  feed_id TEXT NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
  guid TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL,
  collected_at TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  undated INTEGER NOT NULL DEFAULT 0 CHECK (undated IN (0, 1)),
  UNIQUE (feed_id, guid)
);

CREATE INDEX IF NOT EXISTS idx_posts_feed_published
  ON posts (feed_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_published
  ON posts (published_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_hash
  ON posts (content_hash);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('daily', 'preview')),
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok', 'partial', 'error', 'empty')),
  note TEXT NOT NULL DEFAULT '',
  cutoff TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  visible_at TEXT NOT NULL,
  items TEXT NOT NULL,
  signature TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  schema_version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_reports_date ON reports (date DESC);
CREATE INDEX IF NOT EXISTS idx_reports_visible ON reports (visible_at);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status);

CREATE TABLE IF NOT EXISTS feed_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  hour INTEGER NOT NULL,
  feed_id TEXT NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 8),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'success', 'failed', 'skipped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  last_error TEXT,
  UNIQUE (day, hour, feed_id)
);

CREATE INDEX IF NOT EXISTS idx_feed_jobs_due
  ON feed_jobs (status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_feed_jobs_hour
  ON feed_jobs (day, hour, slot);

CREATE TABLE IF NOT EXISTS collection_runs (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'ok', 'error', 'skipped')),
  trigger TEXT NOT NULL DEFAULT 'cron',
  note TEXT
);

CREATE TABLE IF NOT EXISTS item_edits (
  fingerprint TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  evidence TEXT NOT NULL,
  warning TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_item_edits_created
  ON item_edits (created_at);

CREATE TABLE IF NOT EXISTS solar_usage (
  day TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('idle', 'running', 'ok', 'failed', 'skipped')),
  started_at TEXT,
  finished_at TEXT,
  request_items INTEGER NOT NULL DEFAULT 0,
  response_items INTEGER NOT NULL DEFAULT 0,
  model TEXT,
  error TEXT
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);