-- Additive migration: Tier 1 Pre-Multi-User Database Hardening
-- 1. Adds optimistic concurrency version column to tire_events
-- 2. Adds household-level default preferences (currency, distanceUnit, volumeUnit, updatedAt)
-- 3. Adds composite (householdId, updatedAt) delta-sync indexes across all synced tables
-- 4. Rebuilds attachments in-place to allow 'checklist_run', track R2 object purge (r2PurgedAt), and add listing index
-- Preserves all existing tables, rows, and indexes without resetting the database.

PRAGMA foreign_keys = OFF;

-- 1. Optimistic concurrency on tire_events
ALTER TABLE tire_events ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

-- 2. Household-level default preferences
ALTER TABLE households ADD COLUMN defaultCurrency TEXT NOT NULL DEFAULT 'CAD' CHECK (defaultCurrency IN ('CAD', 'USD'));
ALTER TABLE households ADD COLUMN distanceUnit TEXT NOT NULL DEFAULT 'km' CHECK (distanceUnit IN ('km', 'mi'));
ALTER TABLE households ADD COLUMN volumeUnit TEXT NOT NULL DEFAULT 'L' CHECK (volumeUnit IN ('L', 'gal'));
ALTER TABLE households ADD COLUMN updatedAt TEXT;

-- 3. Composite delta-sync indexes for multi-device / multi-user sync
CREATE INDEX IF NOT EXISTS idx_vehicles_household_updated
  ON vehicles(householdId, updatedAt);
CREATE INDEX IF NOT EXISTS idx_trips_household_updated
  ON trips(householdId, updatedAt);
CREATE INDEX IF NOT EXISTS idx_expenses_household_updated
  ON expenses(householdId, updatedAt);
CREATE INDEX IF NOT EXISTS idx_tire_sets_household_updated
  ON tire_sets(householdId, updatedAt);
CREATE INDEX IF NOT EXISTS idx_tire_events_household_updated
  ON tire_events(householdId, updatedAt);
CREATE INDEX IF NOT EXISTS idx_maintenance_plans_household_updated
  ON maintenance_plans(householdId, updatedAt);
CREATE INDEX IF NOT EXISTS idx_vehicle_issues_household_updated
  ON vehicle_issues(householdId, updatedAt);
CREATE INDEX IF NOT EXISTS idx_checklist_templates_household_updated
  ON checklist_templates(householdId, updatedAt);
CREATE INDEX IF NOT EXISTS idx_checklist_runs_household_updated
  ON checklist_runs(householdId, updatedAt);

-- 4. Rebuild attachments in-place to support 'checklist_run', track R2 purge, and index listing queries
CREATE TABLE attachments_new (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  entityType TEXT NOT NULL CHECK (entityType IN ('expense', 'vehicle', 'trip', 'tire_set', 'issue', 'checklist_run')),
  entityId TEXT NOT NULL,
  r2Key TEXT NOT NULL,
  fileName TEXT NOT NULL,
  mimeType TEXT NOT NULL,
  byteSize INTEGER,
  deletedAt TEXT,
  r2PurgedAt TEXT,
  createdAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE
);

INSERT INTO attachments_new (
  id, householdId, entityType, entityId, r2Key, fileName, mimeType, byteSize, deletedAt, r2PurgedAt, createdAt
)
SELECT
  id, householdId, entityType, entityId, r2Key, fileName, mimeType, byteSize, deletedAt, NULL, createdAt
FROM attachments;

DROP TABLE attachments;
ALTER TABLE attachments_new RENAME TO attachments;
CREATE INDEX idx_attachments_entity ON attachments(householdId, entityType, entityId);
CREATE INDEX idx_attachments_household_list ON attachments(householdId, deletedAt, createdAt DESC);

PRAGMA foreign_keys = ON;
