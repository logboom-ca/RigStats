-- RigStats Consolidated Cloudflare D1 Schema (v1 Pre-Release Baseline)
-- Retains full multi-household isolation (households & household_id) and multi-driver (submitted_by / uploaded_by) attribution.

PRAGMA foreign_keys = ON;

-- 1. Households (Multi-Tenant Isolation Root)
CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pin_hash TEXT NOT NULL UNIQUE,
  default_currency TEXT NOT NULL DEFAULT 'CAD' CHECK (default_currency IN ('CAD', 'USD')),
  distance_unit TEXT NOT NULL DEFAULT 'km' CHECK (distance_unit IN ('km', 'mi')),
  volume_unit TEXT NOT NULL DEFAULT 'L' CHECK (volume_unit IN ('L', 'gal')),
  created_at TEXT NOT NULL,
  updated_at TEXT
);

-- 2. Vehicles & Trailers (Fleet Assets)
CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  asset_type TEXT NOT NULL DEFAULT 'vehicle' CHECK (asset_type IN ('vehicle', 'trailer')),
  trailer_type TEXT CHECK (trailer_type IS NULL OR trailer_type IN ('travel', 'utility', 'flatbed', 'boat', 'cargo', 'other')),
  name TEXT NOT NULL,
  year INTEGER NOT NULL,
  make TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  fuel_type TEXT NOT NULL DEFAULT 'Regular' CHECK (fuel_type IN ('Regular', 'Mid', 'Premium', 'Diesel')),
  fuel_tank_capacity_l REAL CHECK (fuel_tank_capacity_l IS NULL OR fuel_tank_capacity_l > 0),
  color TEXT NOT NULL DEFAULT '#87968D',
  initial_odometer INTEGER NOT NULL DEFAULT 0 CHECK (initial_odometer >= 0),
  initial_odometer_date TEXT,
  initial_nights INTEGER NOT NULL DEFAULT 0 CHECK (initial_nights >= 0),
  purchase_date TEXT,
  purchase_price REAL CHECK (purchase_price IS NULL OR purchase_price >= 0),
  purchase_currency TEXT NOT NULL DEFAULT 'CAD' CHECK (purchase_currency IN ('CAD', 'USD')),
  purchase_dealer TEXT,
  vin TEXT,
  license_plate TEXT,
  specs_json TEXT,
  notes TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vehicles_household_active
  ON vehicles (household_id, deleted_at, asset_type, name);
CREATE INDEX IF NOT EXISTS idx_vehicles_household_updated
  ON vehicles (household_id, updated_at);

-- 3. Trips & Road Logs
CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  trailer_id TEXT REFERENCES vehicles(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'road_trip' CHECK (category IN ('road_trip', 'business', 'towing', 'personal')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('planned', 'active', 'completed')),
  start_date TEXT NOT NULL,
  end_date TEXT,
  start_odometer INTEGER CHECK (start_odometer IS NULL OR start_odometer >= 0),
  end_odometer INTEGER CHECK (end_odometer IS NULL OR end_odometer >= 0),
  distance_km INTEGER CHECK (distance_km IS NULL OR distance_km >= 0),
  towing INTEGER NOT NULL DEFAULT 0 CHECK (towing IN (0, 1)),
  is_off_road INTEGER NOT NULL DEFAULT 0 CHECK (is_off_road IN (0, 1)),
  waypoints_json TEXT,
  external_ref TEXT,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trips_household_active
  ON trips (household_id, deleted_at, vehicle_id, start_date DESC);
CREATE INDEX IF NOT EXISTS idx_trips_household_updated
  ON trips (household_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_trips_trailer
  ON trips (household_id, trailer_id);

-- 4. Expenses (Core Ledger Table)
CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  trip_id TEXT REFERENCES trips(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  time TEXT,
  type TEXT NOT NULL CHECK (type IN ('fuel', 'maintenance', 'insurance', 'operating')),
  sub_category TEXT,
  odometer INTEGER NOT NULL DEFAULT 0 CHECK (odometer >= 0),
  is_odometer_estimated INTEGER NOT NULL DEFAULT 0 CHECK (is_odometer_estimated IN (0, 1)),
  is_draft INTEGER NOT NULL DEFAULT 0 CHECK (is_draft IN (0, 1)),
  total_cost REAL NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
  currency TEXT NOT NULL DEFAULT 'CAD' CHECK (currency IN ('CAD', 'USD')),
  original_total_cost REAL CHECK (original_total_cost IS NULL OR original_total_cost >= 0),
  exchange_rate_to_cad REAL CHECK (exchange_rate_to_cad IS NULL OR exchange_rate_to_cad > 0),
  vendor TEXT NOT NULL DEFAULT '',
  brand TEXT,
  latitude REAL CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
  longitude REAL CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
  coverage_months INTEGER CHECK (coverage_months IS NULL OR coverage_months >= 1),
  next_due_odometer INTEGER CHECK (next_due_odometer IS NULL OR next_due_odometer >= 1),
  next_due_date TEXT,
  warranty_expires TEXT,
  maintenance_plan_ids_json TEXT,
  line_items_json TEXT,
  notes TEXT NOT NULL DEFAULT '',
  submitted_by TEXT NOT NULL DEFAULT 'Driver',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expenses_household_active
  ON expenses (household_id, deleted_at, vehicle_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_household_updated
  ON expenses (household_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_expenses_trip
  ON expenses (household_id, trip_id);

-- 5. Fuel Entries (1:1 Extension of Expenses for Fuel Fill-Ups)
CREATE TABLE IF NOT EXISTS fuel_entries (
  expense_id TEXT PRIMARY KEY REFERENCES expenses(id) ON DELETE CASCADE,
  trailer_id TEXT REFERENCES vehicles(id) ON DELETE SET NULL,
  litres REAL NOT NULL DEFAULT 0 CHECK (litres >= 0),
  price_per_litre REAL NOT NULL DEFAULT 0 CHECK (price_per_litre >= 0),
  pump_discount_per_litre REAL NOT NULL DEFAULT 0 CHECK (pump_discount_per_litre >= 0),
  original_volume REAL CHECK (original_volume IS NULL OR original_volume >= 0),
  original_volume_unit TEXT NOT NULL DEFAULT 'L' CHECK (original_volume_unit IN ('L', 'gal', 'kWh', 'kg')),
  fuel_grade TEXT NOT NULL DEFAULT 'Regular' CHECK (fuel_grade IN ('Regular', 'Mid', 'Premium', 'Diesel')),
  is_full_tank INTEGER NOT NULL DEFAULT 1 CHECK (is_full_tank IN (0, 1)),
  missed_fill_up INTEGER NOT NULL DEFAULT 0 CHECK (missed_fill_up IN (0, 1)),
  towing INTEGER NOT NULL DEFAULT 0 CHECK (towing IN (0, 1)),
  is_off_road INTEGER NOT NULL DEFAULT 0 CHECK (is_off_road IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_fuel_entries_trailer
  ON fuel_entries (trailer_id);

-- 6. Maintenance Plans
CREATE TABLE IF NOT EXISTS maintenance_plans (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  preset_id TEXT,
  title TEXT NOT NULL,
  sub_category TEXT NOT NULL DEFAULT 'Scheduled Service',
  trigger_mode TEXT NOT NULL DEFAULT 'whichever_first' CHECK (trigger_mode IN ('distance_only', 'time_only', 'whichever_first')),
  interval_km INTEGER CHECK (interval_km IS NULL OR interval_km >= 1),
  interval_months INTEGER CHECK (interval_months IS NULL OR interval_months >= 1),
  last_done_odometer INTEGER CHECK (last_done_odometer IS NULL OR last_done_odometer >= 0),
  last_done_date TEXT,
  override_next_due_odometer INTEGER CHECK (override_next_due_odometer IS NULL OR override_next_due_odometer >= 1),
  override_next_due_date TEXT,
  match_keywords TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  snoozed_until TEXT
);

CREATE INDEX IF NOT EXISTS idx_maintenance_plans_household_active
  ON maintenance_plans (household_id, deleted_at, vehicle_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_maintenance_plans_household_updated
  ON maintenance_plans (household_id, updated_at);

-- 7. Tire Sets
CREATE TABLE IF NOT EXISTS tire_sets (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  season TEXT NOT NULL DEFAULT 'all_season' CHECK (season IN ('all_season', 'winter', 'all_terrain', 'summer')),
  brand TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  dot_code TEXT,
  purchase_date TEXT,
  purchase_cost REAL CHECK (purchase_cost IS NULL OR purchase_cost >= 0),
  warranty_km INTEGER CHECK (warranty_km IS NULL OR warranty_km >= 0),
  rotation_interval_km INTEGER NOT NULL DEFAULT 10000 CHECK (rotation_interval_km >= 1000),
  initial_tread_depth_mm REAL CHECK (initial_tread_depth_mm IS NULL OR (initial_tread_depth_mm >= 0 AND initial_tread_depth_mm <= 30)),
  installed_date TEXT,
  installed_time TEXT,
  installed_odometer INTEGER CHECK (installed_odometer IS NULL OR installed_odometer >= 0),
  status TEXT NOT NULL DEFAULT 'stored' CHECK (status IN ('mounted', 'stored', 'retired')),
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  starting_tread_depth REAL,
  min_tread_depth REAL,
  tread_unit TEXT NOT NULL DEFAULT 'mm' CHECK (tread_unit IN ('mm', '32nds'))
);

CREATE INDEX IF NOT EXISTS idx_tire_sets_household_active
  ON tire_sets (household_id, deleted_at, vehicle_id, name);
CREATE INDEX IF NOT EXISTS idx_tire_sets_household_updated
  ON tire_sets (household_id, updated_at);

-- 8. Tire Events
CREATE TABLE IF NOT EXISTS tire_events (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  tire_set_id TEXT NOT NULL REFERENCES tire_sets(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('mount', 'remove', 'rotate', 'inspect')),
  date TEXT NOT NULL,
  time TEXT,
  odometer INTEGER NOT NULL DEFAULT 0 CHECK (odometer >= 0),
  tread_depth_fl REAL CHECK (tread_depth_fl IS NULL OR (tread_depth_fl >= 0 AND tread_depth_fl <= 30)),
  tread_depth_fr REAL CHECK (tread_depth_fr IS NULL OR (tread_depth_fr >= 0 AND tread_depth_fr <= 30)),
  tread_depth_rl REAL CHECK (tread_depth_rl IS NULL OR (tread_depth_rl >= 0 AND tread_depth_rl <= 30)),
  tread_depth_rr REAL CHECK (tread_depth_rr IS NULL OR (tread_depth_rr >= 0 AND tread_depth_rr <= 30)),
  rotation_pattern TEXT,
  notes TEXT NOT NULL DEFAULT '',
  submitted_by TEXT NOT NULL DEFAULT 'Driver',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tire_events_household_active
  ON tire_events (household_id, deleted_at, vehicle_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_tire_events_household_updated
  ON tire_events (household_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_tire_events_set
  ON tire_events (household_id, tire_set_id);

-- 9. Inspection Checklist Templates
CREATE TABLE IF NOT EXISTS checklist_templates (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  vehicle_id TEXT REFERENCES vehicles(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'seasonal' CHECK (category IN ('seasonal', 'pre_trip', 'battery', 'safety', 'maintenance', 'other')),
  asset_scope TEXT NOT NULL DEFAULT 'all' CHECK (asset_scope IN ('all', 'vehicle', 'trailer')),
  interval_months INTEGER CHECK (interval_months IS NULL OR interval_months >= 1),
  interval_km INTEGER CHECK (interval_km IS NULL OR interval_km >= 1),
  due_month INTEGER CHECK (due_month IS NULL OR (due_month >= 1 AND due_month <= 12)),
  items_json TEXT NOT NULL DEFAULT '[]',
  is_preset INTEGER NOT NULL DEFAULT 0 CHECK (is_preset IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  snoozed_until TEXT
);

CREATE INDEX IF NOT EXISTS idx_checklist_templates_household_active
  ON checklist_templates (household_id, deleted_at, title);
CREATE INDEX IF NOT EXISTS idx_checklist_templates_household_updated
  ON checklist_templates (household_id, updated_at);

-- 10. Inspection Checklist Runs
CREATE TABLE IF NOT EXISTS checklist_runs (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL REFERENCES checklist_templates(id) ON DELETE CASCADE,
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  started_date TEXT NOT NULL,
  completed_date TEXT,
  odometer INTEGER CHECK (odometer IS NULL OR odometer >= 0),
  results_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  submitted_by TEXT NOT NULL DEFAULT 'Driver',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checklist_runs_household_active
  ON checklist_runs (household_id, deleted_at, vehicle_id, started_date DESC);
CREATE INDEX IF NOT EXISTS idx_checklist_runs_household_updated
  ON checklist_runs (household_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_checklist_runs_template
  ON checklist_runs (household_id, template_id);

-- 11. Vehicle & Trailer Issues / Snag Tracker
CREATE TABLE IF NOT EXISTS vehicle_issues (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  trip_id TEXT REFERENCES trips(id) ON DELETE SET NULL,
  checklist_run_id TEXT REFERENCES checklist_runs(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'mechanical' CHECK (category IN ('mechanical', 'body_seals', 'electrical', 'hvac', 'suspension_tires', 'plumbing_camper', 'interior', 'other')),
  severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'monitoring', 'parts_ordered', 'resolved')),
  reported_date TEXT NOT NULL,
  reported_odometer INTEGER CHECK (reported_odometer IS NULL OR reported_odometer >= 0),
  symptoms TEXT NOT NULL DEFAULT '',
  troubleshooting_notes TEXT NOT NULL DEFAULT '',
  resolved_date TEXT,
  resolved_odometer INTEGER CHECK (resolved_odometer IS NULL OR resolved_odometer >= 0),
  resolved_expense_id TEXT REFERENCES expenses(id) ON DELETE SET NULL,
  submitted_by TEXT NOT NULL DEFAULT 'Driver',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vehicle_issues_household_active
  ON vehicle_issues (household_id, deleted_at, vehicle_id, status);
CREATE INDEX IF NOT EXISTS idx_vehicle_issues_household_updated
  ON vehicle_issues (household_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_vehicle_issues_checklist_run
  ON vehicle_issues (household_id, checklist_run_id);

-- 12. Polymorphic Media Attachments (R2-backed receipts, photos, snag clips)
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('expense', 'vehicle', 'trip', 'tire_set', 'issue', 'checklist_run')),
  entity_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size INTEGER CHECK (byte_size IS NULL OR byte_size >= 0),
  uploaded_by TEXT NOT NULL DEFAULT 'Driver',
  deleted_at TEXT,
  r2_purged_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attachments_household_active
  ON attachments (household_id, deleted_at, entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_attachments_household_created
  ON attachments (household_id, created_at);

-- 13. Wear Items (Brakes & Consumables Wear Tracker)
CREATE TABLE IF NOT EXISTS wear_items (
  id TEXT PRIMARY KEY NOT NULL,
  household_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'brakes',
  position TEXT NOT NULL DEFAULT 'All',
  unit TEXT NOT NULL DEFAULT 'mm' CHECK (unit IN ('mm', '32nds', '%')),
  starting_value REAL NOT NULL,
  min_threshold REAL NOT NULL,
  installed_date TEXT,
  installed_odometer INTEGER,
  readings_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_wear_items_household_updated
  ON wear_items(household_id, updated_at);

-- 14. DIY Parts & Supplies Shelf
CREATE TABLE IF NOT EXISTS parts_inventory (
  id TEXT PRIMARY KEY NOT NULL,
  household_id TEXT NOT NULL,
  vehicle_id TEXT,
  name TEXT NOT NULL,
  part_number TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'filters',
  quantity_on_hand REAL NOT NULL DEFAULT 0,
  unit_cost REAL,
  currency TEXT NOT NULL DEFAULT 'CAD',
  vendor TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_parts_inventory_household_updated
  ON parts_inventory(household_id, updated_at);

