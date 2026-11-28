export type ExpenseType = 'fuel' | 'maintenance' | 'insurance' | 'operating';

export type FuelGrade = 'Regular' | 'Mid' | 'Premium' | 'Diesel';

export type CurrencyCode = 'CAD' | 'USD';

export type SyncStatus = 'pending' | 'synced';

export const CURRENCY_CODES: CurrencyCode[] = ['CAD', 'USD'];

export const FUEL_GRADES: FuelGrade[] = ['Regular', 'Mid', 'Premium', 'Diesel'];

export const MAINTENANCE_SUBCATEGORIES = [
  'Oil Change',
  'Tires',
  'Brakes',
  'Scheduled Service',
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
  name: string;
  year: number;
  make: string;
  model: string;
  fuelType: FuelGrade;
  color: string;
  initialOdometer: number;
  initialOdometerDate?: string; // YYYY-MM-DD baseline anchor
  isActive: boolean;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Expense {
  id: string;
  householdId?: string;
  vehicleId: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM (24-hour local time)
  type: ExpenseType;
  odometer: number; // km
  totalCost: number;
  currency?: CurrencyCode; // Defaults to 'CAD' when omitted
  vendor: string;
  brand?: string;
  latitude?: number;
  longitude?: number;
  notes: string;
  submittedBy: string;
  // Fuel-specific
  litres?: number;
  pricePerLitre?: number;
  isFullTank?: boolean;
  fuelGrade?: FuelGrade;
  towing?: boolean;
  // Maintenance / Insurance / Operating
  subCategory?: string;
  coverageMonths?: number;
  // Optional Trip link (fuel & operating)
  tripId?: string;
  // Receipt archive (R2 key or locally queued blob)
  receiptKey?: string;
  receiptMimeType?: string;
  hasLocalReceipt?: boolean;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ScannedReceiptData {
  date?: string | null;
  type: ExpenseType;
  subCategory?: string | null;
  odometer?: number | null;
  totalCost?: number | null;
  currency?: CurrencyCode | null;
  litres?: number | null;
  pricePerLitre?: number | null;
  fuelGrade?: FuelGrade | null;
  vendor?: string | null;
  brand?: string | null;
  notes?: string | null;
}

export interface PendingReceiptBlob {
  expenseId: string;
  blob: Blob;
  mimeType: string;
  fileName: string;
  year: string;
  createdAt: string;
}

export interface PendingDelete {
  key: string; // `${entityType}:${id}`
  entityType: 'vehicle' | 'expense' | 'trip';
  id: string;
  createdAt: string;
}

export type TripCategory = 'road_trip' | 'business' | 'towing' | 'personal';
export type TripStatus = 'active' | 'completed';

export const TRIP_CATEGORY_META: Record<
  TripCategory,
  { label: string; shortLabel: string; color: string }
> = {
  road_trip: { label: 'Road Trip', shortLabel: 'Road Trip', color: '#87968D' },
  business: { label: 'Business', shortLabel: 'Business', color: '#5C6B63' },
  towing: { label: 'Towing / Camping', shortLabel: 'Towing', color: '#C96F43' },
  personal: { label: 'Personal', shortLabel: 'Personal', color: '#A89F91' },
};

export interface Trip {
  id: string;
  householdId?: string;
  vehicleId: string;
  name: string;
  category: TripCategory;
  status: TripStatus;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  startOdometer?: number; // km
  endOdometer?: number; // km
  notes: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export type TripDraft = Omit<Trip, 'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt'>;

export type ExpenseDraft = Omit<
  Expense,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt'
>;

export type VehicleDraft = Omit<
  Vehicle,
  'id' | 'householdId' | 'syncStatus' | 'createdAt' | 'updatedAt'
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

export type AppView = 'dashboard' | 'entry' | 'trips' | 'ledger' | 'settings';

export type DataMode = 'demo' | 'synced';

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
  towing: boolean;
  hadPartialFillUps: boolean;
  costPerLitre: number;
}

export interface KpiSummary {
  totalSpend: number;
  fuelSpend: number;
  maintenanceSpend: number;
  insuranceSpend: number;
  operatingSpend: number;
  avgLPer100Km: number | null;
  unloadedLPer100Km: number | null;
  unloadedMinLPer100Km: number | null;
  unloadedMaxLPer100Km: number | null;
  unloadedSpanCount: number;
  towingLPer100Km: number | null;
  towingMinLPer100Km: number | null;
  towingMaxLPer100Km: number | null;
  towingSpanCount: number;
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
  distanceSource: 'odometer_bounds' | 'fillups_with_anchor' | 'fillups_span' | 'none';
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
  fuelCostPerKm: number | null;
  totalCostPerKm: number | null;
  avgCostPerFillUp: number | null;
  tripDays: number;
  costPerDay: number | null;
  kmPerDay: number | null;
  economyPoints: FuelEconomyPoint[];
  economyByExpenseId: Record<string, FuelEconomyPoint>;
}
