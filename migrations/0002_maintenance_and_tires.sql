-- RigStats Incremental Migration 0002
-- Adds optional maintenance interval & warranty columns to expenses
-- and creates seasonal tire tracking tables (tire_sets, tire_events).
--
-- Apply remotely with:
--   npx wrangler d1 migrations apply rigstats-db --remote

-- 1. Maintenance Interval & Warranty Tracking columns on expenses
ALTER TABLE expenses ADD COLUMN nextDueOdometer INTEGER;
ALTER TABLE expenses ADD COLUMN nextDueDate TEXT;
ALTER TABLE expenses ADD COLUMN warrantyExpires TEXT;

-- 2. Seasonal Tire Sets (All-Season, Winter, All-Terrain, Summer)
CREATE TABLE IF NOT EXISTS tire_sets (
  id TEXT PRIMARY KEY,
  householdId TEXT NOT NULL,
  vehicleId TEXT NOT NULL,
  name TEXT NOT NULL,
  season TEXT NOT NULL DEFAULT 'all_season',
  brand TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  dotCode TEXT,
  purchaseDate TEXT,
  purchaseCost REAL,
  warrantyKm INTEGER,
  rotationIntervalKm INTEGER NOT NULL DEFAULT 10000,
  initialTreadDepthMm REAL,
  status TEXT NOT NULL DEFAULT 'stored',
  notes TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_tire_sets_household ON tire_sets(householdId, vehicleId);

-- 3. Tire Mount / Removal / Rotation / Inspection Events (with Date & Time)
CREATE TABLE IF NOT EXISTS tire_events (
  id TEXT PRIMARY KEY,
  householdId TEXT NOT NULL,
  vehicleId TEXT NOT NULL,
  tireSetId TEXT NOT NULL,
  eventType TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT,
  odometer INTEGER NOT NULL DEFAULT 0,
  treadDepthFL REAL,
  treadDepthFR REAL,
  treadDepthRL REAL,
  treadDepthRR REAL,
  rotationPattern TEXT,
  notes TEXT NOT NULL DEFAULT '',
  submittedBy TEXT NOT NULL DEFAULT 'Driver',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_tire_events_household_date ON tire_events(householdId, date DESC, time DESC);
CREATE INDEX IF NOT EXISTS idx_tire_events_set ON tire_events(householdId, tireSetId);
