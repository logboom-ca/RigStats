-- RigStats Cloudflare D1 Schema (Multi-Household Offline-First Architecture)
-- Apply locally:  wrangler d1 migrations apply rigstats-db --local
-- Apply remotely: wrangler d1 migrations apply rigstats-db --remote

CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  pinHash TEXT NOT NULL UNIQUE,
  createdAt TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_households_pinHash ON households(pinHash);

CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  name TEXT NOT NULL,
  year INTEGER NOT NULL,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  fuelType TEXT NOT NULL DEFAULT 'Regular',
  color TEXT NOT NULL DEFAULT '#87968D',
  initialOdometer INTEGER NOT NULL DEFAULT 0,
  initialOdometerDate TEXT,
  purchaseDate TEXT,
  purchasePrice REAL,
  purchaseCurrency TEXT DEFAULT 'CAD',
  purchaseDealer TEXT,
  vin TEXT,
  licensePlate TEXT,
  isActive INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_vehicles_household ON vehicles(householdId, name);

CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  vehicleId TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'road_trip',
  status TEXT NOT NULL DEFAULT 'active',
  startDate TEXT NOT NULL,
  endDate TEXT,
  startOdometer INTEGER,
  endOdometer INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_trips_household ON trips(householdId, startDate DESC);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY NOT NULL,
  householdId TEXT NOT NULL,
  vehicleId TEXT NOT NULL,
  tripId TEXT,
  date TEXT NOT NULL,
  time TEXT,
  type TEXT NOT NULL,
  odometer INTEGER NOT NULL DEFAULT 0,
  totalCost REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'CAD',
  vendor TEXT NOT NULL DEFAULT '',
  brand TEXT,
  latitude REAL,
  longitude REAL,
  notes TEXT NOT NULL DEFAULT '',
  submittedBy TEXT NOT NULL DEFAULT 'Driver',
  litres REAL,
  pricePerLitre REAL,
  isFullTank INTEGER NOT NULL DEFAULT 1,
  fuelGrade TEXT,
  towing INTEGER NOT NULL DEFAULT 0,
  subCategory TEXT,
  coverageMonths INTEGER,
  nextDueOdometer INTEGER,
  nextDueDate TEXT,
  warrantyExpires TEXT,
  receiptKey TEXT,
  receiptMimeType TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  FOREIGN KEY (householdId) REFERENCES households(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_expenses_household_date ON expenses(householdId, date DESC, createdAt DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_vehicle ON expenses(householdId, vehicleId);

-- To provision a household, generate a SHA-256 PIN hash with:
--   npm run hash-pin -- "Sweet Family Garage" "YOUR_SECRET_PIN"
-- Then execute the printed INSERT statement via `wrangler d1 execute rigstats-db --remote --command "..."`.
