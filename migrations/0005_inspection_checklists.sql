-- Additive migration: Inspection Checklists & Recurring Seasonal Reports
-- Preserves all existing tables, rows, and indexes without resetting the database.

CREATE TABLE IF NOT EXISTS checklist_templates (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  vehicleId TEXT,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'seasonal',
  assetScope TEXT NOT NULL DEFAULT 'all' CHECK (assetScope IN ('all', 'vehicle', 'trailer')),
  intervalMonths INTEGER,
  intervalKm INTEGER,
  dueMonth INTEGER,
  itemsJson TEXT NOT NULL DEFAULT '[]',
  isPreset INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  deletedAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE,
  FOREIGN KEY (vehicleId) REFERENCES vehicles(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS checklist_runs (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  templateId TEXT NOT NULL,
  vehicleId TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  startedDate TEXT NOT NULL,
  completedDate TEXT,
  odometer INTEGER,
  resultsJson TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  completedBy TEXT NOT NULL DEFAULT 'Driver',
  version INTEGER NOT NULL DEFAULT 1,
  deletedAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE,
  FOREIGN KEY (templateId) REFERENCES checklist_templates(id) ON DELETE CASCADE,
  FOREIGN KEY (vehicleId) REFERENCES vehicles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_checklist_templates_household
  ON checklist_templates(householdId, deletedAt);

CREATE INDEX IF NOT EXISTS idx_checklist_runs_household
  ON checklist_runs(householdId, deletedAt, vehicleId, startedDate DESC);
