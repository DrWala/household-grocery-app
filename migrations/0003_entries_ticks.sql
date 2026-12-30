-- Shopping entries, ticks and category order (Phase 3). `ft` works as in 0002.

CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  place_id TEXT NOT NULL,
  shop_id TEXT NOT NULL DEFAULT '', -- '' means any shop
  quantity TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'to_buy', -- to_buy | in_basket | cleared | removed
  added_by TEXT NOT NULL DEFAULT '',
  cleared_at INTEGER,
  cleared_by TEXT NOT NULL DEFAULT '',
  clear_reason TEXT NOT NULL DEFAULT '', -- finished | auto
  household_id TEXT NOT NULL REFERENCES households(id),
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at INTEGER,
  ft TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX entries_household_rev ON entries(household_id, rev);
CREATE INDEX entries_status ON entries(household_id, status);

CREATE TABLE ticks (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  bought_note TEXT NOT NULL DEFAULT '',
  ticked_at INTEGER NOT NULL DEFAULT 0,
  unticked_at INTEGER,
  household_id TEXT NOT NULL REFERENCES households(id),
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at INTEGER,
  ft TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX ticks_household_rev ON ticks(household_id, rev);
CREATE INDEX ticks_entry ON ticks(household_id, entry_id);

CREATE TABLE category_positions (
  id TEXT PRIMARY KEY,
  place_id TEXT NOT NULL,
  shop_id TEXT NOT NULL DEFAULT '',
  category_id TEXT NOT NULL,
  position TEXT NOT NULL DEFAULT '',
  household_id TEXT NOT NULL REFERENCES households(id),
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at INTEGER,
  ft TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX category_positions_household_rev ON category_positions(household_id, rev);

-- The 7-day clear runs during sync at most once an hour per household.
ALTER TABLE households ADD COLUMN last_autoclear_at INTEGER;
