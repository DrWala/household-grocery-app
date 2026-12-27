-- Synced household tables. Entries, ticks and category positions arrive with Phase 3.
-- `ft` is a JSON map of field name to the time that field was last edited (field-level last-writer-wins).

CREATE TABLE places (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  position TEXT NOT NULL DEFAULT '',
  show_at_home INTEGER NOT NULL DEFAULT 0,
  hidden_at INTEGER,
  household_id TEXT NOT NULL REFERENCES households(id),
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at INTEGER,
  ft TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX places_household_rev ON places(household_id, rev);

CREATE TABLE shops (
  id TEXT PRIMARY KEY,
  place_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  position TEXT NOT NULL DEFAULT '',
  hidden_at INTEGER,
  household_id TEXT NOT NULL REFERENCES households(id),
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at INTEGER,
  ft TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX shops_household_rev ON shops(household_id, rev);

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  household_id TEXT NOT NULL REFERENCES households(id),
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at INTEGER,
  ft TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX categories_household_rev ON categories(household_id, rev);

CREATE TABLE items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  category_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  at_home TEXT NOT NULL DEFAULT '',
  at_home_updated_at INTEGER,
  hidden_at INTEGER,
  household_id TEXT NOT NULL REFERENCES households(id),
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at INTEGER,
  ft TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX items_household_rev ON items(household_id, rev);

CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  place_id TEXT NOT NULL,
  shop_id TEXT NOT NULL DEFAULT '', -- '' means any shop (NULLs are distinct in unique indexes)
  position TEXT NOT NULL DEFAULT '',
  household_id TEXT NOT NULL REFERENCES households(id),
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at INTEGER,
  ft TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX sources_household_rev ON sources(household_id, rev);
CREATE UNIQUE INDEX sources_unique ON sources(household_id, item_id, place_id, shop_id);

-- Lets the apply batch prove that the revision bump it made is its own (see src/server/sync/apply.ts).
ALTER TABLE households ADD COLUMN batch_id TEXT;

-- Daily per-session limit and cleanup of old rows (src/server/logs.ts).
CREATE INDEX logs_session_created ON logs(session_id, created_at);
