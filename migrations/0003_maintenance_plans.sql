-- RigStats Incremental Migration 0003
-- Creates manufacturer-recommended per-vehicle maintenance plans table
-- for interval tracking (distance & time to next oil change, fluids, brakes, etc.).
--
-- Apply remotely with:
--   npx wrangler d1 migrations apply rigstats-db --remote

CREATE TABLE IF NOT EXISTS maintenance_plans (
  id TEXT PRIMARY KEY,
  householdId TEXT NOT NULL,
  vehicleId TEXT NOT NULL,
  presetId TEXT,
  title TEXT NOT NULL,
  subCategory TEXT NOT NULL DEFAULT 'Scheduled Service',
  intervalKm INTEGER,
  intervalMonths INTEGER,
  lastDoneOdometer INTEGER,
  lastDoneDate TEXT,
  overrideNextDueOdometer INTEGER,
  overrideNextDueDate TEXT,
  matchKeywords TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  isEnabled INTEGER NOT NULL DEFAULT 1,
  sortOrder INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_maintenance_plans_household
  ON maintenance_plans(householdId, vehicleId, sortOrder ASC);
