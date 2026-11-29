-- Incremental migration: Vehicle & Trailer Issues / Snag Tracking + 'issue' polymorphic attachments
-- Preserves all existing v2 tables, rows, and indexes without resetting the database.

PRAGMA foreign_keys = OFF;

-- 1. Create vehicle_issues table
CREATE TABLE IF NOT EXISTS vehicle_issues (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  vehicleId TEXT NOT NULL,
  tripId TEXT,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'mechanical',
  severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'monitoring', 'parts_ordered', 'resolved')),
  reportedDate TEXT NOT NULL,
  reportedOdometer INTEGER,
  symptoms TEXT NOT NULL DEFAULT '',
  troubleshootingNotes TEXT NOT NULL DEFAULT '',
  resolvedDate TEXT,
  resolvedOdometer INTEGER,
  resolvedExpenseId TEXT,
  reportedBy TEXT NOT NULL DEFAULT 'Driver',
  version INTEGER NOT NULL DEFAULT 1,
  deletedAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE,
  FOREIGN KEY (vehicleId) REFERENCES vehicles(id) ON DELETE CASCADE,
  FOREIGN KEY (tripId) REFERENCES trips(id) ON DELETE SET NULL,
  FOREIGN KEY (resolvedExpenseId) REFERENCES expenses(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_vehicle_issues_household
  ON vehicle_issues(householdId, deletedAt, vehicleId, status, reportedDate DESC);

-- 2. Rebuild attachments table in-place to add 'issue' to entityType CHECK constraint
CREATE TABLE attachments_new (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  entityType TEXT NOT NULL CHECK (entityType IN ('expense', 'vehicle', 'trip', 'tire_set', 'issue')),
  entityId TEXT NOT NULL,
  r2Key TEXT NOT NULL,
  fileName TEXT NOT NULL,
  mimeType TEXT NOT NULL,
  byteSize INTEGER,
  deletedAt TEXT,
  createdAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE
);

INSERT INTO attachments_new (
  id, householdId, entityType, entityId, r2Key, fileName, mimeType, byteSize, deletedAt, createdAt
)
SELECT
  id, householdId, entityType, entityId, r2Key, fileName, mimeType, byteSize, deletedAt, createdAt
FROM attachments;

DROP TABLE attachments;
ALTER TABLE attachments_new RENAME TO attachments;
CREATE INDEX idx_attachments_entity ON attachments(householdId, entityType, entityId);

PRAGMA foreign_keys = ON;
