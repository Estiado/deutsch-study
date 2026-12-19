-- Cloudflare D1 schema for cross-device learning progress sync
CREATE TABLE IF NOT EXISTS sync_profiles (
  nick_hash  TEXT PRIMARY KEY,
  pin_hash   TEXT NOT NULL,
  payload    TEXT NOT NULL DEFAULT '{}',
  version    INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sync_profiles_updated_at
  ON sync_profiles(updated_at);
