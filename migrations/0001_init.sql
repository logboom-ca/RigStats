PRAGMA foreign_keys = ON;

-- 1. Households
CREATE TABLE households (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  pinHash TEXT NOT NULL UNIQUE,
  createdAt TEXT NOT NULL
);
CREATE INDEX idx_households_pinHash ON households(pinHash);

-- 2. Fleet Assets (Motorized Vehicles & Trailers)
CREATE TABLE vehicles (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  vehicleType TEXT NOT NULL DEFAULT 'vehicle' CHECK (vehicleType IN ('vehicle', 'trailer')),
  trailerType TEXT DEFAULT 'travel' CHECK (trailerType IN ('travel', 'utility', 'flatbed', 'boat', 'cargo', 'other')),
  name TEXT NOT NULL,
  year INTEGER NOT NULL,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  fuelType TEXT NOT NULL DEFAULT 'Regular',
  fuelTankCapacityLitres REAL,
  color TEXT NOT NULL DEFAULT '#87968D',
  initialOdometer INTEGER NOT NULL DEFAULT 0,
  initialOdometerDate TEXT,
  purchaseDate TEXT,
  purchasePrice REAL,
  purchaseCurrency TEXT NOT NULL DEFAULT 'CAD',
  purchaseDealer TEXT,
  vin TEXT,
  licensePlate TEXT,
  specsJson TEXT,
  notes TEXT NOT NULL DEFAULT '',
  isActive INTEGER NOT NULL DEFAULT 1 CHECK (isActive IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1,
  deletedAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE
);
CREATE INDEX idx_vehicles_household ON vehicles(householdId, deletedAt, vehicleType, name);

-- 3. Trips (with Standalone Odometer Span, Towing, Trailer, Off-Road & Route Waypoints)
CREATE TABLE trips (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  vehicleId TEXT NOT NULL,
  trailerId TEXT,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'road_trip',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('planned', 'active', 'completed')),
  startDate TEXT NOT NULL,
  endDate TEXT,
  startOdometer INTEGER,
  endOdometer INTEGER,
  towing INTEGER NOT NULL DEFAULT 0 CHECK (towing IN (0, 1)),
  isOffRoad INTEGER NOT NULL DEFAULT 0 CHECK (isOffRoad IN (0, 1)),
  waypointsJson TEXT,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  deletedAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE,
  FOREIGN KEY (vehicleId) REFERENCES vehicles(id) ON DELETE CASCADE,
  FOREIGN KEY (trailerId) REFERENCES vehicles(id) ON DELETE SET NULL
);
CREATE INDEX idx_trips_household ON trips(householdId, deletedAt, startDate DESC);
CREATE INDEX idx_trips_trailer ON trips(householdId, trailerId);

-- 4. Core Ledger Expenses
CREATE TABLE expenses (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  vehicleId TEXT NOT NULL,
  tripId TEXT,
  date TEXT NOT NULL,
  time TEXT,
  type TEXT NOT NULL CHECK (type IN ('fuel', 'maintenance', 'insurance', 'operating')),
  subCategory TEXT,
  odometer INTEGER NOT NULL DEFAULT 0,
  totalCost REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'CAD',
  originalTotalCost REAL,
  exchangeRateToCad REAL,
  vendor TEXT NOT NULL DEFAULT '',
  brand TEXT,
  latitude REAL,
  longitude REAL,
  coverageMonths INTEGER,
  nextDueOdometer INTEGER,
  nextDueDate TEXT,
  warrantyExpires TEXT,
  maintenancePlanIds TEXT,
  notes TEXT NOT NULL DEFAULT '',
  submittedBy TEXT NOT NULL DEFAULT 'Driver',
  version INTEGER NOT NULL DEFAULT 1,
  deletedAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE,
  FOREIGN KEY (vehicleId) REFERENCES vehicles(id) ON DELETE CASCADE,
  FOREIGN KEY (tripId) REFERENCES trips(id) ON DELETE SET NULL
);
CREATE INDEX idx_expenses_household_date ON expenses(householdId, deletedAt, date DESC, createdAt DESC);
CREATE INDEX idx_expenses_vehicle_odo ON expenses(householdId, vehicleId, date DESC, odometer DESC);
CREATE INDEX idx_expenses_trip ON expenses(householdId, tripId);

-- 5. Fuel / Energy Fill-Up Details (1:1 Extension for Fuel Entries)
CREATE TABLE fuel_details (
  expenseId TEXT PRIMARY KEY NOT NULL,
  trailerId TEXT,
  litres REAL NOT NULL,
  pricePerLitre REAL NOT NULL,
  pumpDiscountPerLitre REAL NOT NULL DEFAULT 0,
  originalVolume REAL,
  originalVolumeUnit TEXT NOT NULL DEFAULT 'L' CHECK (originalVolumeUnit IN ('L', 'gal', 'kWh', 'kg')),
  fuelGrade TEXT,
  isFullTank INTEGER NOT NULL DEFAULT 1 CHECK (isFullTank IN (0, 1)),
  missedFillUp INTEGER NOT NULL DEFAULT 0 CHECK (missedFillUp IN (0, 1)),
  towing INTEGER NOT NULL DEFAULT 0 CHECK (towing IN (0, 1)),
  isOffRoad INTEGER NOT NULL DEFAULT 0 CHECK (isOffRoad IN (0, 1)),
  FOREIGN KEY (expenseId) REFERENCES expenses(id) ON DELETE CASCADE,
  FOREIGN KEY (trailerId) REFERENCES vehicles(id) ON DELETE SET NULL
);
CREATE INDEX idx_fuel_details_trailer ON fuel_details(trailerId);

-- 6. Polymorphic R2 Attachments (Multi-Receipt, Warranty PDFs, Tire & Vehicle Docs)
CREATE TABLE attachments (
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
CREATE INDEX idx_attachments_entity ON attachments(householdId, entityType, entityId);

-- 7. Seasonal Tire Sets
CREATE TABLE tire_sets (
  id TEXT PRIMARY KEY NOT NULL,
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
  installedDate TEXT,
  installedTime TEXT,
  installedOdometer INTEGER,
  status TEXT NOT NULL DEFAULT 'stored' CHECK (status IN ('mounted', 'stored', 'retired')),
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  deletedAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE,
  FOREIGN KEY (vehicleId) REFERENCES vehicles(id) ON DELETE CASCADE
);
CREATE INDEX idx_tire_sets_household ON tire_sets(householdId, deletedAt, vehicleId);

-- 8. Tire Mount, Removal, Rotation & Tread Inspection Events
CREATE TABLE tire_events (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  vehicleId TEXT NOT NULL,
  tireSetId TEXT NOT NULL,
  eventType TEXT NOT NULL CHECK (eventType IN ('mount', 'remove', 'rotate', 'inspect')),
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
  deletedAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE,
  FOREIGN KEY (vehicleId) REFERENCES vehicles(id) ON DELETE CASCADE,
  FOREIGN KEY (tireSetId) REFERENCES tire_sets(id) ON DELETE CASCADE
);
CREATE INDEX idx_tire_events_household_date ON tire_events(householdId, deletedAt, date DESC, time DESC);
CREATE INDEX idx_tire_events_set ON tire_events(householdId, tireSetId);

-- 9. Per-Vehicle Maintenance Schedules
CREATE TABLE maintenance_plans (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  vehicleId TEXT NOT NULL,
  presetId TEXT,
  title TEXT NOT NULL,
  subCategory TEXT NOT NULL DEFAULT 'Scheduled Service',
  intervalKm INTEGER,
  intervalMonths INTEGER,
  triggerMode TEXT NOT NULL DEFAULT 'whichever_first' CHECK (triggerMode IN ('distance_only', 'time_only', 'whichever_first')),
  lastDoneOdometer INTEGER,
  lastDoneDate TEXT,
  overrideNextDueOdometer INTEGER,
  overrideNextDueDate TEXT,
  matchKeywords TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  isEnabled INTEGER NOT NULL DEFAULT 1 CHECK (isEnabled IN (0, 1)),
  sortOrder INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  deletedAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE,
  FOREIGN KEY (vehicleId) REFERENCES vehicles(id) ON DELETE CASCADE
);
CREATE INDEX idx_maintenance_plans_household ON maintenance_plans(householdId, deletedAt, vehicleId, sortOrder ASC);

-- 10. Vehicle & Trailer Issues / Snags
CREATE TABLE vehicle_issues (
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
CREATE INDEX idx_vehicle_issues_household ON vehicle_issues(householdId, deletedAt, vehicleId, status, reportedDate DESC);

-- 11. Inspection Checklist Templates
CREATE TABLE checklist_templates (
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
CREATE INDEX idx_checklist_templates_household ON checklist_templates(householdId, deletedAt);

-- 12. Inspection Checklist Runs & Seasonal Reports
CREATE TABLE checklist_runs (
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
CREATE INDEX idx_checklist_runs_household ON checklist_runs(householdId, deletedAt, vehicleId, startedDate DESC);

