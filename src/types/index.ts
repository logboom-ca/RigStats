export type ExpenseType = 'fuel' | 'maintenance' | 'insurance' | 'operating';

export type WheelPosition = 'FL' | 'FR' | 'RL' | 'RR';

export type FuelGrade = 'Regular' | 'Mid' | 'Premium' | 'Diesel';

export type CurrencyCode = 'CAD' | 'USD';

export type VolumeUnit = 'L' | 'gal' | 'kWh' | 'kg';

export type VehicleType = 'vehicle' | 'trailer';

export type TrailerType = 'travel' | 'utility' | 'flatbed' | 'boat' | 'cargo' | 'other';

export const TRAILER_TYPES: { id: TrailerType; label: string }[] = [
  { id: 'travel', label: 'Travel Trailer' },
  { id: 'utility', label: 'Utility Trailer' },
  { id: 'flatbed', label: 'Flatbed / Equipment' },
  { id: 'boat', label: 'Boat / Marine' },
  { id: 'cargo', label: 'Cargo / Enclosed' },
  { id: 'other', label: 'Other' },
];

export const TRAILER_TYPE_LABELS: Record<TrailerType, string> = {
  travel: 'Travel Trailer',
  utility: 'Utility Trailer',
  flatbed: 'Flatbed / Equipment',
  boat: 'Boat / Marine',
  cargo: 'Cargo / Enclosed',
  other: 'Other',
};

export function getTrailerTypeLabel(trailerType?: TrailerType): string {
  return TRAILER_TYPE_LABELS[trailerType || 'travel'] || 'Travel Trailer';
}

export type AttachmentEntityType =
  | 'expense'
  | 'vehicle'
  | 'trip'
  | 'tire_set'
  | 'issue'
  | 'checklist_run';

export type SyncStatus = 'pending' | 'synced';

export const US_GALLON_TO_LITRES = 3.78541;

export const CURRENCY_CODES: CurrencyCode[] = ['CAD', 'USD'];

export const VOLUME_UNITS: VolumeUnit[] = ['L', 'gal', 'kWh', 'kg'];

export const FUEL_GRADES: FuelGrade[] = ['Regular', 'Mid', 'Premium', 'Diesel'];

export const NORTH_AMERICAN_FUEL_BRANDS = [
  'Petro-Canada',
  'Chevron',
  'Shell',
  'Esso',
  'Costco Gas',
  'Husky / Cenovus',
  'Co-op',
  'Mobil',
  'Love\'s',
  'Pilot',
  'Flying J',
  'Circle K',
  'Irving',
  '76',
  'Sunoco',
  'Marathon',
] as const;

export const MAINTENANCE_SUBCATEGORIES = [
  'Oil Change',
  'Tires',
  'Brakes',
  'Scheduled Service',
  'Consumables',
  'Repairs',
  'Parts/DIY',
  'Inspection',
  'Other',
] as const;

export const INSURANCE_OPERATING_SUBCATEGORIES = [
  'Insurance',
  'Registration/Licensing',
  'Parking/Tolls',
  'Car Wash',
  'Accessories/Upgrades',
  'Other',
] as const;

export const ACCESSORY_ITEM_PRESETS = [
  'All-Weather Floor Mats',
  'Truck Canopy / Camper Shell',
  'Running Boards / Side Steps',
  'Tonneau Cover',
  'Roof Rack / Crossbars',
  'Mud Flaps / Splash Guards',
  'Trailer Hitch / Brake Controller',
  'Dash Cam / Electronics',
] as const;

export const CONSUMABLE_ITEM_PRESETS = [
  'Wiper Blades',
  'Washer Fluid',
  'Headlight / Taillight Bulbs',
  'Cabin Air Filter',
  'Engine Air Filter',
  '12V / Key Fob Battery',
  'DEF / Fuel Additives',
] as const;

export type MaintenanceSubCategory = (typeof MAINTENANCE_SUBCATEGORIES)[number];
export type InsuranceOperatingSubCategory = (typeof INSURANCE_OPERATING_SUBCATEGORIES)[number];

export const CATEGORY_META: Record<
  ExpenseType,
  { label: string; color: string; shortLabel: string }
> = {
  fuel: { label: 'Fuel', shortLabel: 'Fuel', color: '#87968D' },
  maintenance: { label: 'Maintenance', shortLabel: 'Maint.', color: '#C96F43' },
  insurance: { label: 'Insurance', shortLabel: 'Insurance', color: '#A89F91' },
  operating: { label: 'Operating', shortLabel: 'Operating', color: '#5C6B63' },
};

export interface HouseholdProfile {
  driverName: string;
  householdPin: string;
  householdId: string | null;
  householdName: string | null;
  onboardingCompleted: boolean;
}

export interface Vehicle {
  id: string;
  householdId?: string;
  vehicleType?: VehicleType; // Defaults to 'vehicle'
  trailerType?: TrailerType; // Used when vehicleType === 'trailer'
  name: string;
  year: number;
  make: string;
  model: string;
  fuelType: FuelGrade;
  fuelTankCapacityLitres?: number; // e.g., 122 L Tundra, 87 L 4Runner
  color: string;
  initialOdometer: number;
  initialOdometerDate?: string; // YYYY-MM-DD baseline anchor
  initialNights?: number; // Baseline trailer camping nights before RigStats tracking
  purchaseDate?: string; // YYYY-MM-DD acquisition date
  purchasePrice?: number; // Purchase amount paid
  purchaseCurrency?: CurrencyCode; // Defaults to 'CAD'
  purchaseDealer?: string; // Dealership or private seller
  vin?: string; // Vehicle Identification Number
  licensePlate?: string; // Current plate number
  specsJson?: string; // JSON-encoded VehicleSpecsData
  notes?: string; // General rig notes & quick-reference info
  isActive: boolean;
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CustomSpecItem {
  id: string;
  label: string;
  value: string;
  partNumber?: string;
  category?: string;
  notes?: string;
}

export interface VehicleSpecsData {
  schemaVersion: 1;
  fields: Record<string, string>;
  partNumbers: Record<string, string>;
  customSpecs: CustomSpecItem[];
}

export interface SpecFieldDef {
  key: string;
  label: string;
  shortLabel: string;
  placeholder: string;
  supportsPartNumber?: boolean;
  partNumberPlaceholder?: string;
}

export interface SpecGroupDef {
  id: string;
  title: string;
  description: string;
  fields: SpecFieldDef[];
}

export interface VehicleSpecTemplate {
  id: string;
  name: string;
  vehicleType: VehicleType;
  subtitle: string;
  matchKeywords: string[];
  specs: VehicleSpecsData;
  defaultNotes?: string;
}

export interface Attachment {
  id: string;
  householdId?: string;
  entityType: AttachmentEntityType;
  entityId: string;
  r2Key: string;
  fileName: string;
  mimeType: string;
  byteSize?: number;
  uploadedBy?: string;
  deletedAt?: string | null;
  createdAt: string;
  syncStatus?: SyncStatus;
  hasLocalBlob?: boolean;
  uploadError?: string;
}

export interface ExpenseLineItem {
  id: string;
  label: string;
  subCategory?: string;
  positions?: WheelPosition[];
  amount: number;
  maintenancePlanId?: string;
  notes?: string;
}

export interface Expense {
  id: string;
  householdId?: string;
  vehicleId: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM (24-hour local time)
  type: ExpenseType;
  odometer: number; // km
  odometerEstimated?: boolean; // True when odometer was estimated rather than read from dash
  isDraft?: boolean; // True when fuel entry was saved as a finish-later draft at the pump
  totalCost: number; // Canonical CAD total cost
  currency?: CurrencyCode; // Entry currency ('CAD' or 'USD')
  originalTotalCost?: number; // Original amount in entry currency (e.g., USD)
  exchangeRateToCad?: number; // Conversion multiplier applied (e.g., 1.38)
  vendor: string;
  brand?: string;
  latitude?: number;
  longitude?: number;
  notes: string;
  submittedBy: string;
  // Fuel / Energy fill-up extension (1:1 fuel_entries table)
  litres?: number; // Canonical litres
  pricePerLitre?: number; // Gross posted pump price per litre in CAD
  pumpDiscountPerLitre?: number; // Per-litre discount (e.g., 0.03 = 3¢/L off)
  originalVolume?: number; // Raw volume before unit conversion (e.g., US gallons)
  originalVolumeUnit?: VolumeUnit; // 'L' | 'gal' | 'kWh' | 'kg'
  isFullTank?: boolean;
  missedFillUp?: boolean; // Skips economy span and resets baseline anchor
  fuelGrade?: FuelGrade;
  towing?: boolean;
  isOffRoad?: boolean; // Off-road / gravel / 4x4 driving segment
  trailerId?: string; // Linked trailer asset when towing
  // Maintenance / Insurance / Operating
  subCategory?: string;
  positions?: WheelPosition[]; // Optional axle/corner tags for brake, tire/wheel, and suspension work
  coverageMonths?: number;
  // Maintenance interval & warranty tracking (type === 'maintenance' only)
  nextDueOdometer?: number; // positive integer km
  nextDueDate?: string; // YYYY-MM-DD
  warrantyExpires?: string; // YYYY-MM-DD
  maintenancePlanIds?: string[]; // Linked MaintenancePlanItem IDs completed in this service
  lineItems?: ExpenseLineItem[]; // Optional itemized breakdown for multi-item maintenance/operating receipts
  // Optional Trip link (fuel & operating)
  tripId?: string;
  // Legacy receipt pointers (retained for UI badges & v1 backup compatibility)
  receiptKey?: string;
  receiptMimeType?: string;
  hasLocalReceipt?: boolean;
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ScannedReceiptData {
  date?: string | null;
  time?: string | null;
  type: ExpenseType;
  subCategory?: string | null;
  odometer?: number | null;
  totalCost?: number | null;
  currency?: CurrencyCode | null;
  entryCurrency?: CurrencyCode | null;
  originalTotalCost?: number | null;
  originalVolume?: number | null;
  originalVolumeUnit?: VolumeUnit | null;
  pricePerUnit?: number | null;
  litres?: number | null;
  pricePerLitre?: number | null;
  pumpDiscountPerLitre?: number | null;
  totalCostIncludesDiscount?: boolean | null;
  fuelGrade?: FuelGrade | null;
  vendor?: string | null;
  brand?: string | null;
  notes?: string | null;
  nextDueOdometer?: number | null;
  nextDueDate?: string | null;
  warrantyExpires?: string | null;
  lineItems?: Array<{ label: string; amount: number; subCategory?: string }>;
  needsReview?: boolean;
  warnings?: string[];
}

export interface PendingReceiptBlob {
  expenseId: string;
  blob: Blob;
  mimeType: string;
  fileName: string;
  year: string;
  createdAt: string;
  uploadError?: string;
  uploadErrorStatus?: number;
  quarantinedAt?: string;
}

export interface PendingAttachmentBlob {
  attachmentId: string;
  entityType: AttachmentEntityType;
  entityId: string;
  blob: Blob;
  mimeType: string;
  fileName: string;
  date?: string;
  createdAt: string;
  uploadError?: string;
  uploadErrorStatus?: number;
  quarantinedAt?: string;
}

export interface PendingDelete {
  key: string; // `${entityType}:${id}`
  entityType:
    | 'vehicle'
    | 'expense'
    | 'trip'
    | 'tireSet'
    | 'tireEvent'
    | 'maintenancePlan'
    | 'vehicleIssue'
    | 'checklistTemplate'
    | 'checklistRun'
    | 'wearItem'
    | 'partInventory'
    | 'attachment';
  id: string;
  createdAt: string;
}

export type SyncEntityKind =
  | 'vehicle'
  | 'trip'
  | 'expense'
  | 'tireSet'
  | 'tireEvent'
  | 'maintenancePlan'
  | 'vehicleIssue'
  | 'checklistTemplate'
  | 'checklistRun'
  | 'wearItem'
  | 'partInventory';

export interface SyncConflict {
  id: string;
  entityType: SyncEntityKind;
  localVersion: number;
  serverVersion: number;
  localRecord: Record<string, unknown>;
  serverRecord: Record<string, unknown>;
}

export interface RemoteFetchResult<T> {
  records: T[];
  deletedIds: string[];
}

export interface RemoteUpsertResult {
  syncedIds: string[];
  updatedVersions: Record<string, number>;
  conflicts: SyncConflict[];
}

export interface ApiErrorDetails {
  status: number;
  message: string;
  code?: string;
  hint?: string;
  endpoint?: string;
}

export type TripCategory = 'road_trip' | 'business' | 'towing' | 'personal';
export type TripStatus = 'planned' | 'active' | 'completed';

export const TRIP_CATEGORY_META: Record<
  TripCategory,
  { label: string; shortLabel: string; color: string }
> = {
  road_trip: { label: 'Road Trip', shortLabel: 'Road Trip', color: '#87968D' },
  business: { label: 'Business', shortLabel: 'Business', color: '#5C6B63' },
  towing: { label: 'Towing / Camping', shortLabel: 'Towing', color: '#C96F43' },
  personal: { label: 'Personal', shortLabel: 'Personal', color: '#A89F91' },
};

export type WaypointAnchorPosition = 'before' | 'after';

export interface TripWaypoint {
  id: string;
  name: string;
  lat?: number;
  lng?: number;
  date?: string; // YYYY-MM-DD
  time?: string; // HH:MM (24-hour local time)
  odometer?: number;
  notes?: string;
  anchorExpenseId?: string;
  anchorPosition?: WaypointAnchorPosition;
}

export interface Trip {
  id: string;
  householdId?: string;
  vehicleId: string;
  trailerId?: string;
  name: string;
  category: TripCategory;
  status: TripStatus;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  startOdometer?: number; // km
  endOdometer?: number; // km
  distanceKm?: number; // Optional manual/override trip distance in km
  towing?: boolean;
  isOffRoad?: boolean;
  waypointsJson?: string; // JSON-encoded TripWaypoint[]
  externalRef?: string; // Optional external link or booking reference
  notes: string;
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export type TripDraft = Omit<
  Trip,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'
>;

export interface SuggestedTrip {
  key: string; // `${vehicleId}:${startDate}:${endDate}`
  vehicleId: string;
  startDate: string;
  endDate: string;
  startOdometer: number | null;
  endOdometer: number | null;
  distanceKm: number;
  days: number;
  avgKmPerDay: number;
  baselineKmPerDay: number;
  expenseIds: string[];
  fuelStopCount: number;
  totalFuelCost: number;
  hasUsd: boolean;
  hasTowing: boolean;
  hasOffRoad: boolean;
  suggestedName: string;
  reason: string;
}

export type ExpenseDraft = Omit<
  Expense,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'
>;

export type VehicleDraft = Omit<
  Vehicle,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'
>;

export type DateRangePreset = 'ytd' | 'last12' | 'year' | 'all';

export type VehicleScope = 'all' | 'compare' | string; // string = specific vehicleId

export interface DashboardFilters {
  vehicleScope: VehicleScope;
  dateRange: DateRangePreset;
  specificYear: number;
  categories: Record<ExpenseType, boolean>;
  amortizeCoverage: boolean;
}

export type AppView =
  | 'dashboard'
  | 'fleet'
  | 'reports'
  | 'issues'
  | 'checklists'
  | 'parts'
  | 'entry'
  | 'trips'
  | 'ledger'
  | 'settings';
export type VehicleReportTab = 'overview' | 'tires' | 'issues' | 'specs' | 'checklists';

export type DataMode = 'demo' | 'synced';

// --- Maintenance Alerts ---
export type MaintenanceAlertStatus = 'overdue' | 'due_soon' | 'upcoming';
export type MaintenanceAlertSource =
  | 'service'
  | 'warranty'
  | 'tire_rotation'
  | 'tire_wear'
  | 'tire_age'
  | 'wear_item'
  | 'plan'
  | 'insurance'
  | 'registration';

export interface MaintenanceAlertItem {
  id: string;
  vehicleId: string;
  vehicleName: string;
  vehicleColor: string;
  isTrailer?: boolean;
  source: MaintenanceAlertSource;
  title: string;
  subtitle?: string;
  status: MaintenanceAlertStatus;
  expenseId?: string;
  tireSetId?: string;
  wearItemId?: string;
  planItemId?: string;
  snoozedUntil?: string | null;
  serviceDate?: string;
  latestOdometer: number;
  nextDueOdometer?: number;
  kmRemaining?: number; // negative when overdue
  nextDueDate?: string;
  daysUntilDue?: number; // negative when overdue
  isEstimatedExpiry?: boolean;
  estimatedDateByUsage?: string;
  triggerMode?: MaintenanceTriggerMode;
  warrantyExpires?: string;
  daysUntilWarrantyExpires?: number; // negative when expired
}

// --- Manufacturer Maintenance Plans & Vehicle Health Report ---
export type MaintenanceTriggerMode = 'distance_only' | 'time_only' | 'whichever_first';

export const MAINTENANCE_TRIGGER_MODES: ReadonlyArray<{
  id: MaintenanceTriggerMode;
  label: string;
  shortLabel: string;
}> = [
  { id: 'distance_only', label: 'Distance Only (km)', shortLabel: 'Distance only' },
  {
    id: 'whichever_first',
    label: 'Whichever Comes First (km or months)',
    shortLabel: 'Whichever first',
  },
  { id: 'time_only', label: 'Time Only (months)', shortLabel: 'Time only' },
];

export const MAINTENANCE_TRIGGER_MODE_LABELS: Record<MaintenanceTriggerMode, string> = {
  distance_only: 'Distance Only (km)',
  whichever_first: 'Whichever Comes First (km or months)',
  time_only: 'Time Only (months)',
};

export function resolveMaintenanceTriggerMode(item: {
  triggerMode?: MaintenanceTriggerMode | string | null;
  intervalKm?: number | null;
  intervalMonths?: number | null;
}): MaintenanceTriggerMode {
  if (
    item.triggerMode === 'distance_only' ||
    item.triggerMode === 'time_only' ||
    item.triggerMode === 'whichever_first'
  ) {
    return item.triggerMode;
  }
  const hasKm = typeof item.intervalKm === 'number' && Number.isFinite(item.intervalKm) && item.intervalKm >= 1;
  const hasMonths =
    typeof item.intervalMonths === 'number' &&
    Number.isFinite(item.intervalMonths) &&
    item.intervalMonths >= 1;
  if (!hasMonths && hasKm) return 'distance_only';
  if (!hasKm && hasMonths) return 'time_only';
  return 'whichever_first';
}

export interface MaintenancePlanItem {
  id: string;
  householdId?: string;
  vehicleId: string;
  presetId?: string;
  title: string;
  subCategory: string;
  intervalKm?: number;
  intervalMonths?: number;
  triggerMode?: MaintenanceTriggerMode;
  lastDoneOdometer?: number;
  lastDoneDate?: string; // YYYY-MM-DD
  overrideNextDueOdometer?: number; // Explicit user override for next due km
  overrideNextDueDate?: string; // Explicit user override YYYY-MM-DD for next due date
  matchKeywords: string; // comma-separated keywords matched against expense notes/vendor/subCategory
  notes: string;
  isEnabled: boolean;
  sortOrder: number;
  snoozedUntil?: string | null; // YYYY-MM-DD cross-device reminder snooze
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export type MaintenancePlanItemDraft = Omit<
  MaintenancePlanItem,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'
>;

export interface MaintenancePlanPresetItem {
  title: string;
  subCategory: string;
  intervalKm?: number;
  intervalMonths?: number;
  triggerMode?: MaintenanceTriggerMode;
  matchKeywords: string;
  notes: string;
}

export interface MaintenancePlanPreset {
  id: string;
  name: string;
  manufacturer: string;
  dutyProfile: string;
  description: string;
  recommendedMakes: string[];
  assetType?: VehicleType;
  trailerTypes?: TrailerType[];
  items: MaintenancePlanPresetItem[];
}

export interface MaintenancePlanItemStatus {
  item: MaintenancePlanItem;
  triggerMode: MaintenanceTriggerMode;
  vehicleId: string;
  vehicleName: string;
  vehicleColor: string;
  latestOdometer: number;
  lastDoneOdometer: number | null;
  lastDoneDate: string | null;
  lastExpenseId: string | null;
  lastVendor: string | null;
  lastSource: 'expense' | 'tire_event' | 'manual_baseline' | 'factory_milestone';
  nextDueOdometer: number | null;
  kmRemaining: number | null; // negative = overdue
  nextDueDate: string | null;
  daysRemaining: number | null; // negative = overdue
  estimatedDateByUsage: string | null;
  progressPct: number; // 0..100+
  status: 'overdue' | 'due_soon' | 'upcoming' | 'ok';
  hasDueOverride: boolean;
}

// --- Seasonal Tire Tracking (All-Season, Winter, etc.) ---
export type TireSeason = 'all_season' | 'winter' | 'all_terrain' | 'summer';
export type TireSetStatus = 'mounted' | 'stored' | 'retired';
export type TireEventType = 'mount' | 'remove' | 'rotate' | 'inspect';
export type TireTreadUnit = 'mm' | '32nds';

export const TIRE_SEASON_META: Record<
  TireSeason,
  { label: string; shortLabel: string; color: string }
> = {
  all_season: { label: 'All-Season', shortLabel: 'All-Season', color: '#87968D' },
  winter: { label: 'Winter', shortLabel: 'Winter', color: '#4B6B7A' },
  all_terrain: { label: 'All-Terrain', shortLabel: 'All-Terrain', color: '#C96F43' },
  summer: { label: 'Summer / Performance', shortLabel: 'Summer', color: '#A89F91' },
};

export const TIRE_ROTATION_PATTERNS = [
  'Front-to-Rear',
  'Forward Cross',
  'Rearward Cross',
  'X-Pattern',
  '5-Tire Rotation',
  'Seasonal Swap',
] as const;

export interface TireSet {
  id: string;
  householdId?: string;
  vehicleId: string;
  name: string;
  season: TireSeason;
  brand: string;
  model: string;
  size: string;
  dotCode?: string;
  purchaseDate?: string; // YYYY-MM-DD
  purchaseCost?: number;
  warrantyKm?: number;
  rotationIntervalKm: number; // e.g., 10000 km
  initialTreadDepthMm?: number;
  startingTreadDepth?: number;
  minTreadDepth?: number;
  treadUnit?: TireTreadUnit;
  installedDate?: string; // Editable initial/current mount date YYYY-MM-DD
  installedTime?: string; // Editable mount time HH:MM
  installedOdometer?: number; // Editable mount odometer km
  status: TireSetStatus;
  notes: string;
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export type TireSetDraft = Omit<
  TireSet,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'
>;

export interface TireEvent {
  id: string;
  householdId?: string;
  vehicleId: string;
  tireSetId: string;
  eventType: TireEventType;
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM (24-hour local time)
  odometer: number; // km
  treadDepthFL?: number; // mm
  treadDepthFR?: number; // mm
  treadDepthRL?: number; // mm
  treadDepthRR?: number; // mm
  rotationPattern?: string;
  notes: string;
  submittedBy: string;
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export type TireEventDraft = Omit<
  TireEvent,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'
>;

export interface TireSetComputedStats {
  tireSetId: string;
  totalKm: number;
  currentStintKm: number;
  kmSinceLastRotation: number;
  rotationDueInKm: number | null;
  rotationStatus: 'overdue' | 'due_soon' | 'ok' | 'stored';
  lastMountEvent: TireEvent | null;
  lastRemoveEvent: TireEvent | null;
  lastRotationEvent: TireEvent | null;
  lastRotationExpense?: Expense | null;
  lastRotationOdometer?: number | null;
  lastRotationDate?: string | null;
  lastRotationSource?: 'tire_event' | 'service_expense' | null;
  activeMountOdometer?: number | null;
  activeMountDate?: string | null;
  isTrailerDateScoped?: boolean;
  latestTreadAvgMm: number | null;
  latestTreadMinMm: number | null;
  wearRateMmPer10kKm: number | null;
  wearProjection?: {
    unit: 'mm' | '32nds' | '%';
    startingValue: number;
    minThreshold: number;
    currentValue: number | null;
    usableLifeRemainingPct: number | null;
    wearRatePer10kKm: number | null;
    projectedRemainingKm: number | null;
    status: 'ok' | 'low' | 'replace';
    hasEnoughData: boolean;
    spanKm: number;
    readingCount: number;
  };
  remainingWarrantyKm: number | null;
  mountCount: number;
}

export interface FuelEconomyPoint {
  expenseId: string;
  vehicleId: string;
  vehicleName: string;
  date: string;
  time?: string;
  odometer: number;
  distanceKm: number;
  litresUsed: number;
  lPer100Km: number;
  mpgUs: number;
  towing: boolean;
  isOffRoad: boolean;
  hadPartialFillUps: boolean;
  costPerLitre: number;
  effectivePricePerLitre: number;
}

export interface KpiSummary {
  totalSpend: number;
  fuelSpend: number;
  maintenanceSpend: number;
  insuranceSpend: number;
  operatingSpend: number;
  avgLPer100Km: number | null;
  avgMpgUs: number | null;
  avgEffectivePricePerLitre: number | null;
  unloadedLPer100Km: number | null;
  unloadedMinLPer100Km: number | null;
  unloadedMaxLPer100Km: number | null;
  unloadedSpanCount: number;
  towingLPer100Km: number | null;
  towingMinLPer100Km: number | null;
  towingMaxLPer100Km: number | null;
  towingSpanCount: number;
  offRoadLPer100Km: number | null;
  offRoadMinLPer100Km: number | null;
  offRoadMaxLPer100Km: number | null;
  offRoadSpanCount: number;
  fuelCostPerKm: number | null;
  totalCostPerKm: number | null;
  totalDistanceKm: number;
  totalLitres: number;
  fillUpCount: number;
  avgCostPerFillUp: number | null;
  trackedDays: number;
  fuelCostPerDay: number | null;
  kmPerDay: number | null;
  entryCount: number;
  fuelEconomyPointsCount: number;
}

export interface MonthlyCostPoint {
  monthKey: string; // YYYY-MM
  label: string; // e.g., Jan 26
  fuel: number;
  maintenance: number;
  insurance: number;
  operating: number;
  total: number;
}

export interface CumulativeCostPerKmPoint {
  date: string;
  label: string;
  odometer: number;
  cumulativeSpend: number;
  cumulativeDistanceKm: number;
  cumulativeCostPerKm: number;
  fuelOnlyCostPerKm: number;
}

export interface CategoryBreakdownItem {
  type: ExpenseType;
  label: string;
  value: number;
  percentage: number;
  color: string;
}

export interface VehicleComparisonRow {
  vehicleId: string;
  vehicleName: string;
  color: string;
  totalSpend: number;
  annualizedCost: number;
  distanceKm: number;
  avgLPer100Km: number | null;
  unloadedLPer100Km: number | null;
  towingLPer100Km: number | null;
  fuelCostPerKm: number | null;
  maintenanceCostPerKm: number | null;
  totalCostPerKm: number | null;
  entryCount: number;
}

export interface TripSummaryStats {
  tripId: string;
  distanceKm: number;
  distanceSource:
    | 'odometer_bounds'
    | 'fillups_with_anchor'
    | 'fillups_span'
    | 'manual_estimate'
    | 'none';
  anchorOdometer: number | null;
  endOdometerUsed: number | null;
  fuelSpend: number;
  operatingSpend: number;
  totalSpend: number;
  totalLitres: number;
  fillUpCount: number;
  operatingCount: number;
  stopCount: number;
  avgLPer100Km: number | null;
  unloadedLPer100Km: number | null;
  unloadedMinLPer100Km: number | null;
  unloadedMaxLPer100Km: number | null;
  unloadedSpanCount: number;
  towingLPer100Km: number | null;
  towingMinLPer100Km: number | null;
  towingMaxLPer100Km: number | null;
  towingSpanCount: number;
  offRoadLPer100Km: number | null;
  offRoadMinLPer100Km: number | null;
  offRoadMaxLPer100Km: number | null;
  offRoadSpanCount: number;
  fuelCostPerKm: number | null;
  totalCostPerKm: number | null;
  avgCostPerFillUp: number | null;
  tripDays: number;
  costPerDay: number | null;
  kmPerDay: number | null;
  economyPoints: FuelEconomyPoint[];
  economyByExpenseId: Record<string, FuelEconomyPoint>;
}

export type FuelAnomalyCode =
  | 'draft_receipt'
  | 'l100km_low'
  | 'l100km_high'
  | 'price_low'
  | 'price_high'
  | 'odometer_estimated'
  | 'over_tank_capacity'
  | 'zero_volume'
  | 'odometer_regression';

export interface FuelAnomaly {
  code: FuelAnomalyCode;
  severity: 'warning' | 'error';
  label: string;
  reason: string;
  /** Backward-compatible alias for reason */
  detail: string;
}

export type ExpenseReviewFlag = FuelAnomaly;

export interface TrailerMileageSummary {
  trailerId: string;
  totalKm: number;
  tripKm: number;
  standaloneFuelKm: number;
  bulkEstimateKm?: number;
  offRoadDistanceKm: number;
  tripCount: number;
  standaloneFuelCount: number;
  bulkEstimateCount?: number;
}

export interface VehicleMileageBreakdown {
  vehicleId: string;
  totalTrackedKm: number;
  towingKm: number;
  offRoadKm: number;
  pavedUnladenKm: number;
}

// --- Vehicle & Trailer Issues / Snag Tracking ---
export type IssueCategory =
  | 'mechanical'
  | 'body_seals'
  | 'electrical'
  | 'hvac'
  | 'suspension_tires'
  | 'plumbing_camper'
  | 'interior'
  | 'other';

export type IssueSeverity = 'low' | 'medium' | 'high' | 'critical';

export type IssueStatus = 'open' | 'monitoring' | 'parts_ordered' | 'resolved';

export const ISSUE_CATEGORIES: ReadonlyArray<{ id: IssueCategory; label: string }> = [
  { id: 'mechanical', label: 'Mechanical / Drivetrain' },
  { id: 'body_seals', label: 'Body, Glass & Seals' },
  { id: 'electrical', label: 'Electrical / Lighting' },
  { id: 'hvac', label: 'HVAC / Climate' },
  { id: 'suspension_tires', label: 'Suspension & Tires' },
  { id: 'plumbing_camper', label: 'Plumbing & Camper' },
  { id: 'interior', label: 'Interior / Trim' },
  { id: 'other', label: 'Other' },
];

export const ISSUE_CATEGORY_LABELS: Record<IssueCategory, string> = {
  mechanical: 'Mechanical / Drivetrain',
  body_seals: 'Body, Glass & Seals',
  electrical: 'Electrical / Lighting',
  hvac: 'HVAC / Climate',
  suspension_tires: 'Suspension & Tires',
  plumbing_camper: 'Plumbing & Camper',
  interior: 'Interior / Trim',
  other: 'Other',
};

export const ISSUE_SEVERITY_META: Record<
  IssueSeverity,
  { label: string; rank: number; color: string }
> = {
  critical: { label: 'Critical', rank: 0, color: '#B5473A' },
  high: { label: 'High', rank: 1, color: '#C96F43' },
  medium: { label: 'Medium', rank: 2, color: '#A8824A' },
  low: { label: 'Low', rank: 3, color: '#87968D' },
};

export const ISSUE_STATUS_META: Record<
  IssueStatus,
  { label: string; shortLabel: string; rank: number; color: string }
> = {
  open: { label: 'Open', shortLabel: 'Open', rank: 0, color: '#C96F43' },
  parts_ordered: { label: 'Parts Ordered', shortLabel: 'Parts Ordered', rank: 1, color: '#A8824A' },
  monitoring: { label: 'Monitoring', shortLabel: 'Monitoring', rank: 2, color: '#5C6B63' },
  resolved: { label: 'Resolved', shortLabel: 'Resolved', rank: 3, color: '#87968D' },
};

export function isUnresolvedIssueStatus(status: IssueStatus): boolean {
  return status !== 'resolved';
}

export interface VehicleIssue {
  id: string;
  householdId?: string;
  vehicleId: string;
  tripId?: string;
  checklistRunId?: string;
  title: string;
  category: IssueCategory;
  severity: IssueSeverity;
  status: IssueStatus;
  reportedDate: string; // YYYY-MM-DD
  reportedOdometer?: number; // km
  symptoms: string;
  troubleshootingNotes: string;
  resolvedDate?: string; // YYYY-MM-DD
  resolvedOdometer?: number; // km
  resolvedExpenseId?: string;
  reportedBy: string;
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export type VehicleIssueDraft = Omit<
  VehicleIssue,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'
>;

// --- Attachment Media Upload Limits (kept in sync with backend /api/receipts) ---
export const MAX_PHOTO_PDF_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_ISSUE_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB

export const ALLOWED_PHOTO_PDF_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

export const ALLOWED_ISSUE_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
]);

export function isVideoAttachment(mimeType?: string, fileName?: string): boolean {
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('video/')) return true;
  return /\.(mp4|mov|webm)$/i.test(fileName || '');
}

export function validateAttachmentFile(
  file: File,
  entityType: AttachmentEntityType = 'expense'
): string | null {
  if (!file || file.size === 0) {
    return `"${file?.name || 'Selected file'}" is empty.`;
  }
  const allowVideo = entityType === 'issue';
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  const isVideoByMime = ALLOWED_ISSUE_VIDEO_MIME_TYPES.has(mime);
  const isVideoByExt = /\.(mp4|mov|webm)$/i.test(name);
  const isPhotoPdfByMime = ALLOWED_PHOTO_PDF_MIME_TYPES.has(mime);
  const isPhotoPdfByExt = /\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(name);

  if (isVideoByMime || (!mime && isVideoByExt)) {
    if (!allowVideo) {
      return `"${file.name}" is a video file. Videos are only supported on Vehicle Issues; attach a JPEG, PNG, WebP, HEIC, or PDF (max 15 MB).`;
    }
    if (file.size > MAX_ISSUE_VIDEO_BYTES) {
      return `"${file.name}" exceeds the 25 MB maximum size for video clips.`;
    }
    return null;
  }

  if (isPhotoPdfByMime || (!mime && isPhotoPdfByExt)) {
    if (file.size > MAX_PHOTO_PDF_BYTES) {
      return `"${file.name}" exceeds the 15 MB maximum size for photos and PDFs.`;
    }
    return null;
  }

  return allowVideo
    ? `"${file.name}" is not a supported file type. Upload JPEG, PNG, WebP, HEIC, PDF (max 15 MB) or MP4, MOV, WebM video (max 25 MB).`
    : `"${file.name}" is not a supported file type. Upload JPEG, PNG, WebP, HEIC, or PDF (max 15 MB).`;
}

export function validateIssueMediaFile(file: File): string | null {
  return validateAttachmentFile(file, 'issue');
}

// --- Inspection Checklists & Recurring Seasonal Reports ---
export type ChecklistCategory =
  | 'seasonal'
  | 'pre_trip'
  | 'battery'
  | 'safety'
  | 'maintenance'
  | 'other';

export type ChecklistAssetScope = 'all' | 'vehicle' | 'trailer';

export type ChecklistRunStatus = 'in_progress' | 'completed';

export type ChecklistItemResultStatus = 'pending' | 'pass' | 'flagged' | 'na';

export const CHECKLIST_CATEGORIES: ReadonlyArray<{ id: ChecklistCategory; label: string }> = [
  { id: 'seasonal', label: 'Seasonal Prep / Winterization' },
  { id: 'pre_trip', label: 'Pre-Trip Walkaround' },
  { id: 'battery', label: 'Battery & Electrical' },
  { id: 'safety', label: 'Safety & Towing Gear' },
  { id: 'maintenance', label: 'Periodic Inspection' },
  { id: 'other', label: 'Other' },
];

export const CHECKLIST_CATEGORY_LABELS: Record<ChecklistCategory, string> = {
  seasonal: 'Seasonal Prep',
  pre_trip: 'Pre-Trip Walkaround',
  battery: 'Battery & Electrical',
  safety: 'Safety & Towing',
  maintenance: 'Periodic Inspection',
  other: 'Other',
};

export const CHECKLIST_ASSET_SCOPE_LABELS: Record<ChecklistAssetScope, string> = {
  all: 'Vehicles & Trailers',
  vehicle: 'Motorized Vehicles',
  trailer: 'Trailers & Campers',
};

export const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const MONTH_NAMES_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export interface ChecklistTemplateItem {
  id: string;
  section?: string;
  label: string;
  readingLabel?: string;
  readingUnit?: string;
  guidance?: string;
}

export interface ChecklistTemplate {
  id: string;
  householdId?: string;
  vehicleId?: string;
  title: string;
  category: ChecklistCategory;
  assetScope: ChecklistAssetScope;
  intervalMonths?: number;
  intervalKm?: number;
  dueMonth?: number; // 1..12
  itemsJson: string; // JSON-encoded ChecklistTemplateItem[]
  isPreset: boolean;
  snoozedUntil?: string | null; // YYYY-MM-DD cross-device reminder snooze
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export type ChecklistTemplateDraft = Omit<
  ChecklistTemplate,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'
>;

export interface ChecklistRunItemResult {
  itemId: string;
  section?: string;
  label: string;
  readingLabel?: string;
  readingUnit?: string;
  guidance?: string;
  status: ChecklistItemResultStatus;
  reading?: string;
  notes?: string;
  linkedIssueId?: string;
}

export interface ChecklistRun {
  id: string;
  householdId?: string;
  templateId: string;
  vehicleId: string;
  title: string;
  status: ChecklistRunStatus;
  startedDate: string; // YYYY-MM-DD
  completedDate?: string; // YYYY-MM-DD
  odometer?: number;
  resultsJson: string; // JSON-encoded ChecklistRunItemResult[]
  notes: string;
  completedBy: string;
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export type ChecklistRunDraft = Omit<
  ChecklistRun,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'
>;

export type ChecklistDueState = 'overdue' | 'due_soon' | 'ok' | 'on_demand';

export interface ChecklistDueItem {
  key: string;
  template: ChecklistTemplate;
  vehicle: Vehicle;
  dueState: ChecklistDueState;
  reasonText: string;
  lastCompletedRun: ChecklistRun | null;
  activeRun: ChecklistRun | null;
  nextDueDate: string | null;
  nextDueOdometer: number | null;
  daysUntilDue: number | null;
  kmRemaining: number | null;
  snoozedUntil?: string | null;
  isSnoozed?: boolean;
}

// --- Historical Fuel Prices (Dashboard) ---
export type FuelPriceTimePeriod = '30d' | '90d' | '6m' | '12m' | 'ytd' | 'all';

export interface FuelPricePoint {
  expenseId: string;
  date: string;
  time?: string;
  vehicleId: string;
  vehicleName: string;
  vehicleColor: string;
  postedPricePerLitre: number; // Gross CAD/L
  effectivePricePerLitre: number; // Net CAD/L after pump discount
  pumpDiscountPerLitre: number;
  rollingAvgPricePerLitre: number; // Trailing 5-fill average of effective CAD/L
  litres?: number;
  totalCost: number;
  fuelGrade: FuelGrade;
  vendor: string;
  brand?: string;
  locationLabel?: string;
  currency?: CurrencyCode;
}

export interface FuelPricePeriodSummary {
  points: FuelPricePoint[];
  startDate: string | null;
  endDate: string | null;
  latestPrice: number | null;
  latestPoint: FuelPricePoint | null;
  averagePrice: number | null; // Litre-weighted average when litres exist
  minPrice: number | null;
  minPoint: FuelPricePoint | null;
  maxPrice: number | null;
  maxPoint: FuelPricePoint | null;
  deltaFromStart: number | null; // latest - first effective CAD/L
  deltaPct: number | null;
  totalDiscountSaved: number;
}

// --- Expense Ledger Bulk Edit ---
export type ExpenseBulkEditNotesMode = 'replace' | 'append' | 'clear';

export interface ExpenseBulkEditPatch {
  /** Set both latitude & longitude together, or `null` to clear GPS coordinates */
  location?: { latitude: number; longitude: number } | null;
  /** Update Location / Vendor text (empty string clears vendor) */
  vendor?: string;
  /** Update Brand (`null` clears brand) */
  brand?: string | null;
  /** Move records to a different vehicle */
  vehicleId?: string;
  /** Change transaction category */
  type?: ExpenseType;
  /** Set or clear subCategory (`null` clears) */
  subCategory?: string | null;
  /** Assign to a trip or `null` to unassign */
  tripId?: string | null;
  /** Update driver / submittedBy */
  submittedBy?: string;
  /** Fuel-only fields (ignored on non-fuel records) */
  fuelGrade?: FuelGrade;
  towing?: boolean;
  isOffRoad?: boolean;
  isFullTank?: boolean;
  /** Assign trailer on towing fuel entries or `null` to clear */
  trailerId?: string | null;
  /** Update notes via replace, append, or clear */
  notesMode?: ExpenseBulkEditNotesMode;
  notesText?: string;
}

/** Row-level patch produced by the Expense Ledger spreadsheet editor */
export interface ExpenseBatchRowPatch {
  date?: string;
  time?: string | null;
  type?: ExpenseType;
  subCategory?: string | null;
  odometer?: number;
  odometerEstimated?: boolean;
  totalCost?: number;
  litres?: number | null;
  pricePerLitre?: number | null;
  fuelGrade?: FuelGrade;
  isFullTank?: boolean;
  missedFillUp?: boolean;
  towing?: boolean;
  isOffRoad?: boolean;
  trailerId?: string | null;
  tripId?: string | null;
  vendor?: string;
  brand?: string | null;
  location?: { latitude: number; longitude: number } | null;
  submittedBy?: string;
  notes?: string;
}

// --- Wave 2: Unified Brake & Consumable Wear Tracker ---
export type WearMeasurementUnit = 'mm' | '32nds' | '%';

export type WearItemCategory =
  | 'brakes'
  | 'trailer_brakes'
  | 'drivetrain'
  | 'battery'
  | 'suspension'
  | 'consumable'
  | 'other';

export const WEAR_ITEM_CATEGORIES: ReadonlyArray<{ id: WearItemCategory; label: string }> = [
  { id: 'brakes', label: 'Brake Pads / Rotors' },
  { id: 'trailer_brakes', label: 'Trailer Electric Brakes' },
  { id: 'drivetrain', label: 'Clutch / Belts / Drivetrain' },
  { id: 'battery', label: 'Battery Health' },
  { id: 'suspension', label: 'Bushings / Shocks' },
  { id: 'consumable', label: 'Anode / Filter / Consumable' },
  { id: 'other', label: 'Other' },
];

export interface WearItemReadingEntry {
  date: string; // YYYY-MM-DD
  odometer: number; // km (vehicle odometer or cumulative trailer towed km)
  value: number;
  expenseId?: string;
  notes?: string;
}

export interface WearItem {
  id: string;
  householdId?: string;
  vehicleId: string;
  name: string;
  category: string; // e.g. 'brakes', 'trailer_brakes', 'consumable'
  position: string; // e.g. 'Front', 'Rear', 'All', 'FL', 'FR', 'RL', 'RR'
  unit: WearMeasurementUnit;
  startingValue: number;
  minThreshold: number;
  installedDate?: string; // YYYY-MM-DD
  installedOdometer?: number;
  readingsJson: string; // JSON-encoded WearItemReadingEntry[]
  isActive: boolean;
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export type WearItemDraft = Omit<
  WearItem,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'
>;

// --- Wave 2: DIY Parts & Supplies Shelf ---
export type PartCategory =
  | 'filters'
  | 'fluids'
  | 'brakes'
  | 'wipers_bulbs'
  | 'belts_hoses'
  | 'electrical'
  | 'trailer'
  | 'hardware'
  | 'other';

export const PART_CATEGORIES: ReadonlyArray<{ id: PartCategory; label: string }> = [
  { id: 'filters', label: 'Filters (Oil / Air / Cabin)' },
  { id: 'fluids', label: 'Oil & Fluids' },
  { id: 'brakes', label: 'Brakes & Hardware' },
  { id: 'wipers_bulbs', label: 'Wipers & Bulbs' },
  { id: 'belts_hoses', label: 'Belts & Hoses' },
  { id: 'electrical', label: 'Fuses, Bulbs & Electrical' },
  { id: 'trailer', label: 'Trailer & Camper Supplies' },
  { id: 'hardware', label: 'Fasteners, Seals & Shop' },
  { id: 'other', label: 'Other' },
];

export const PART_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  PART_CATEGORIES.map((c) => [c.id, c.label])
);

export interface PartInventoryItem {
  id: string;
  householdId?: string;
  vehicleId?: string | null; // null/undefined = Universal garage stock
  name: string;
  partNumber: string;
  category: string;
  quantityOnHand: number;
  unitCost?: number | null;
  currency: CurrencyCode;
  vendor: string;
  notes: string;
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export type PartInventoryDraft = Omit<
  PartInventoryItem,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'
>;


