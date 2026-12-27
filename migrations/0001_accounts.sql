-- Accounts and operations tables (not synced). Synced household tables arrive in Phase 2.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  removed_at INTEGER
);

CREATE TABLE households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 0,
  sync_version TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE memberships (
  household_id TEXT NOT NULL REFERENCES households(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (household_id, user_id)
);
CREATE INDEX memberships_user ON memberships(user_id);

CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  household_ids TEXT NOT NULL, -- JSON array of household ids
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  cancelled_at INTEGER,
  redeem_id TEXT -- random id of the request that used the code; ties memberships and session to that one request
);
CREATE INDEX invites_user ON invites(user_id);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  device_label TEXT NOT NULL,
  build_number INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE applied_operations (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);

CREATE TABLE rate_limits (
  key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (key, window_start)
);

CREATE TABLE app_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  minimum_build INTEGER NOT NULL DEFAULT 0,
  current_build INTEGER NOT NULL DEFAULT 0,
  clock_offset_ms INTEGER NOT NULL DEFAULT 0 -- test clock; only read or written by development builds
);
INSERT INTO app_config (id) VALUES (1);

CREATE TABLE logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  session_id TEXT,
  build_number INTEGER,
  level TEXT NOT NULL,
  event TEXT NOT NULL,
  details TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX logs_created ON logs(created_at);
