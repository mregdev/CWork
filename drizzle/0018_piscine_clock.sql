CREATE TABLE piscine_clock (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
  started_at TEXT,
  ends_at TEXT,
  duration_days INTEGER CHECK (duration_days IS NULL OR duration_days > 0),
  updated_at TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL
);

INSERT INTO piscine_clock (
  id, active, started_at, ends_at, duration_days, updated_at, updated_by
) VALUES (1, 0, NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), NULL);

CREATE TABLE piscine_time_adjustments (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  extra_days INTEGER NOT NULL DEFAULT 0 CHECK (extra_days BETWEEN -3650 AND 3650),
  updated_at TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL
);

PRAGMA optimize;
