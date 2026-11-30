-- 0001_init — applied to production on 2026-11-02 (go-live).

CREATE TYPE flight_type AS ENUM ('arrival', 'departure', 'towing');

CREATE TABLE aircrafts (
  id TEXT PRIMARY KEY,
  registration TEXT NOT NULL UNIQUE,
  wake_category TEXT NOT NULL
);

CREATE TABLE stands (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  parent_stand_id TEXT REFERENCES stands(id),
  max_wake_category TEXT NOT NULL
);

-- All timestamps are stored as UTC wall-clock (timestamp without time zone).
CREATE TABLE flights (
  id TEXT PRIMARY KEY,
  flight_number TEXT NOT NULL,
  flight_type flight_type NOT NULL,
  aircraft_id TEXT NOT NULL REFERENCES aircrafts(id),
  stand_id TEXT NOT NULL REFERENCES stands(id),
  block_start TIMESTAMP NOT NULL,
  block_end TIMESTAMP NOT NULL,
  deleted_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX flights_stand_block_idx ON flights (stand_id, block_start, block_end);

-- Planned stand closures. Maintained by the airport maintenance system, which
-- writes to this table directly; this service only reads it.
CREATE TABLE stand_unavailability (
  id TEXT PRIMARY KEY,
  stand_id TEXT NOT NULL REFERENCES stands(id),
  start_at TIMESTAMP NOT NULL,
  end_at TIMESTAMP NOT NULL,
  reason TEXT NOT NULL
);

CREATE INDEX stand_unavailability_stand_window_idx
  ON stand_unavailability (stand_id, start_at, end_at);
