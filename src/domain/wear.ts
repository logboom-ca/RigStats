import type {
  Expense,
  TrailerType,
  Trip,
  Vehicle,
  WearItem,
  WearItemCategory,
  WearItemReadingEntry,
} from '../types';
import { getTrailerOdometerAtDate } from './trips';
import { addMonthsToIsoDate, daysBetweenIsoDates } from './shared';

export type WearUnit = 'mm' | '32nds' | '%';

export type WearStatus = 'ok' | 'low' | 'replace';

export interface WearReading {
  date: string;
  odometer: number;
  value: number;
}

export interface WearProjectionInput {
  startingValue: number;
  minThreshold: number;
  unit: WearUnit;
  readings: WearReading[];
}

export interface WearProjectionResult {
  unit: WearUnit;
  startingValue: number;
  minThreshold: number;
  currentValue: number | null;
  usableLifeRemainingPct: number | null;
  wearRatePer10kKm: number | null;
  projectedRemainingKm: number | null;
  status: WearStatus;
  hasEnoughData: boolean;
  spanKm: number;
  readingCount: number;
}

export const MIN_WEAR_PROJECTION_SPAN_KM = 1000;
export const LOW_WEAR_PCT_THRESHOLD = 20;
export const LOW_WEAR_REMAINING_KM_THRESHOLD = 5000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Pure, reusable wear projection engine supporting thickness (`mm`, `32nds`)
 * and percentage (`%`) wear measurements (tires, brake pads, batteries, etc.).
 *
 * - Clamps `usableLifeRemainingPct` to `[0, 100]`.
 * - Requires at least 2 valid readings separated by `>= 1,000 km` to compute
 *   `wearRatePer10kKm` and `projectedRemainingKm`.
 * - Status:
 *   - `'replace'`: `currentValue <= minThreshold`
 *   - `'low'`: `usableLifeRemainingPct <= 20` or `projectedRemainingKm <= 5,000`
 *   - `'ok'`: otherwise
 */
export function calculateWearProjection(input: WearProjectionInput): WearProjectionResult {
  const { startingValue, minThreshold, unit } = input;

  const sortedReadings = (input.readings || [])
    .filter(
      (r) =>
        Number.isFinite(r.value) &&
        r.value >= 0 &&
        Number.isFinite(r.odometer) &&
        r.odometer >= 0
    )
    .sort((a, b) => {
      const dateCmp = (a.date || '').localeCompare(b.date || '');
      if (dateCmp !== 0) return dateCmp;
      return a.odometer - b.odometer;
    });

  if (sortedReadings.length === 0) {
    return {
      unit,
      startingValue,
      minThreshold,
      currentValue: null,
      usableLifeRemainingPct: null,
      wearRatePer10kKm: null,
      projectedRemainingKm: null,
      status: 'ok',
      hasEnoughData: false,
      spanKm: 0,
      readingCount: 0,
    };
  }

  const first = sortedReadings[0];
  const last = sortedReadings[sortedReadings.length - 1];
  const currentValue = Number(last.value.toFixed(2));
  const effectiveStart = Math.max(startingValue, first.value);

  let usableLifeRemainingPct: number;
  if (currentValue <= minThreshold) {
    usableLifeRemainingPct = 0;
  } else if (effectiveStart <= minThreshold) {
    usableLifeRemainingPct = 100;
  } else {
    const rawPct = ((currentValue - minThreshold) / (effectiveStart - minThreshold)) * 100;
    usableLifeRemainingPct = Math.round(clamp(rawPct, 0, 100));
  }

  const spanKm = Math.max(0, Math.round(last.odometer - first.odometer));
  const hasEnoughData = sortedReadings.length >= 2 && spanKm >= MIN_WEAR_PROJECTION_SPAN_KM;

  let wearRatePer10kKm: number | null = null;
  let projectedRemainingKm: number | null = null;

  if (currentValue <= minThreshold) {
    projectedRemainingKm = 0;
  }

  if (hasEnoughData) {
    const wearDelta = first.value - last.value;
    if (wearDelta > 0) {
      wearRatePer10kKm = Number(((wearDelta / spanKm) * 10000).toFixed(2));
      const remainingUsable = Math.max(0, last.value - minThreshold);
      projectedRemainingKm = Math.round((remainingUsable / wearDelta) * spanKm);
    } else {
      wearRatePer10kKm = 0;
      if (currentValue > minThreshold) {
        projectedRemainingKm = null;
      }
    }
  }

  let status: WearStatus = 'ok';
  if (currentValue <= minThreshold) {
    status = 'replace';
  } else if (
    usableLifeRemainingPct <= LOW_WEAR_PCT_THRESHOLD ||
    (projectedRemainingKm !== null && projectedRemainingKm <= LOW_WEAR_REMAINING_KM_THRESHOLD)
  ) {
    status = 'low';
  }

  return {
    unit,
    startingValue: Number(effectiveStart.toFixed(2)),
    minThreshold,
    currentValue,
    usableLifeRemainingPct,
    wearRatePer10kKm,
    projectedRemainingKm,
    status,
    hasEnoughData,
    spanKm,
    readingCount: sortedReadings.length,
  };
}

export interface WearItemStarterPreset {
  id: string;
  name: string;
  category: WearItemCategory;
  position: string;
  unit: WearUnit;
  startingValue: number;
  minThreshold: number;
  assetScope: 'vehicle' | 'trailer' | 'all';
  trailerTypes?: TrailerType[];
  expectedLifespanYears?: number;
  description: string;
}

export const WEAR_ITEM_STARTER_PRESETS: WearItemStarterPreset[] = [
  {
    id: 'front-brake-pads-mm',
    name: 'Front Brake Pads',
    category: 'brakes',
    position: 'Front',
    unit: 'mm',
    startingValue: 12,
    minThreshold: 3,
    assetScope: 'vehicle',
    description: '12 mm new → 3 mm replace',
  },
  {
    id: 'rear-brake-pads-mm',
    name: 'Rear Brake Pads',
    category: 'brakes',
    position: 'Rear',
    unit: 'mm',
    startingValue: 10,
    minThreshold: 3,
    assetScope: 'vehicle',
    description: '10 mm new → 3 mm replace',
  },
  {
    id: 'front-brake-pads-pct',
    name: 'Front Brake Pads (%)',
    category: 'brakes',
    position: 'Front',
    unit: '%',
    startingValue: 100,
    minThreshold: 20,
    assetScope: 'vehicle',
    description: '100% new → 20% replace',
  },
  {
    id: 'rear-brake-pads-pct',
    name: 'Rear Brake Pads (%)',
    category: 'brakes',
    position: 'Rear',
    unit: '%',
    startingValue: 100,
    minThreshold: 20,
    assetScope: 'vehicle',
    description: '100% new → 20% replace',
  },
  {
    id: 'vehicle-12v-starter-battery',
    name: '12V Starter Battery',
    category: 'battery',
    position: 'Engine Bay · 5 yr',
    unit: '%',
    startingValue: 100,
    minThreshold: 50,
    assetScope: 'vehicle',
    expectedLifespanYears: 5,
    description: '5 yr life · 100% → 50%',
  },
  {
    id: 'trailer-electric-brake-shoes',
    name: 'Electric Brake Shoes (Left / Right)',
    category: 'trailer_brakes',
    position: 'Left / Right',
    unit: 'mm',
    startingValue: 5.5,
    minThreshold: 1.5,
    assetScope: 'trailer',
    description: '5.5 mm new → 1.5 mm replace',
  },
  {
    id: 'trailer-electric-brake-shoes-pct',
    name: 'Electric Brake Shoes (%)',
    category: 'trailer_brakes',
    position: 'Left / Right',
    unit: '%',
    startingValue: 100,
    minThreshold: 20,
    assetScope: 'trailer',
    description: '100% new → 20% replace',
  },
  {
    id: 'trailer-water-heater-anode',
    name: 'Water Heater Anode Rod',
    category: 'consumable',
    position: 'Water Heater',
    unit: '%',
    startingValue: 100,
    minThreshold: 25,
    assetScope: 'trailer',
    trailerTypes: ['travel'],
    description: '100% new → 25% replace',
  },
  {
    id: 'trailer-house-agm-battery',
    name: 'House / AGM Battery',
    category: 'battery',
    position: 'House Bank · 5 yr',
    unit: '%',
    startingValue: 100,
    minThreshold: 50,
    assetScope: 'trailer',
    expectedLifespanYears: 5,
    description: '5 yr life · 100% → 50%',
  },
  {
    id: 'trailer-lifepo4-house-battery',
    name: 'LiFePO4 House Battery',
    category: 'battery',
    position: 'House Bank · 10 yr',
    unit: '%',
    startingValue: 100,
    minThreshold: 50,
    assetScope: 'trailer',
    expectedLifespanYears: 10,
    description: '10 yr life · 100% → 50%',
  },
  {
    id: 'trailer-breakaway-battery',
    name: 'Breakaway Battery',
    category: 'battery',
    position: 'Tongue · 3 yr',
    unit: '%',
    startingValue: 100,
    minThreshold: 50,
    assetScope: 'trailer',
    expectedLifespanYears: 3,
    description: '3 yr life · 100% → 50%',
  },
];

export function getWearStarterPresetsForVehicle(
  vehicle?: Vehicle | null
): WearItemStarterPreset[] {
  const isTrailer = vehicle?.vehicleType === 'trailer';
  const tType = vehicle?.trailerType ?? 'travel';
  return WEAR_ITEM_STARTER_PRESETS.filter((preset) => {
    if (isTrailer) {
      if (preset.assetScope !== 'trailer' && preset.assetScope !== 'all') return false;
      if (preset.trailerTypes && !preset.trailerTypes.includes(tType)) return false;
      return true;
    }
    return preset.assetScope === 'vehicle' || preset.assetScope === 'all';
  });
}

export interface AgeExpectancyStatus {
  installDate: string;
  ageYears: number;
  maxAgeYears: number;
  remainingYears: number;
  remainingPct: number;
  replaceByDate: string;
  daysUntilReplace: number;
  status: WearStatus;
}

export const AGE_LOW_WARNING_MONTHS = 6;

/**
 * Computes age-based life expectancy anchored to an ISO install date (`YYYY-MM-DD`).
 * Flags `'low'` within 6 months of `replaceByDate` and `'replace'` once at or past `replaceByDate`.
 */
export function calculateAgeExpectancyStatus(
  installDate: string | null | undefined,
  maxAgeYears: number,
  todayIso: string = new Date().toISOString().slice(0, 10)
): AgeExpectancyStatus | null {
  if (!installDate || !/^\d{4}-\d{2}-\d{2}$/.test(installDate)) return null;
  if (!Number.isFinite(maxAgeYears) || maxAgeYears <= 0) return null;

  const totalMonths = Math.max(1, Math.round(maxAgeYears * 12));
  const replaceByDate = addMonthsToIsoDate(installDate, totalMonths);
  if (!replaceByDate) return null;

  const elapsedDaysRaw = daysBetweenIsoDates(installDate, todayIso);
  const daysUntilReplaceRaw = daysBetweenIsoDates(todayIso, replaceByDate);
  if (elapsedDaysRaw === null || daysUntilReplaceRaw === null) return null;

  const elapsedDays = Math.max(0, elapsedDaysRaw);
  const ageYears = Number((elapsedDays / 365.25).toFixed(1));
  const remainingYears = Number((maxAgeYears - ageYears).toFixed(1));
  const totalSpanDays = Math.max(1, daysBetweenIsoDates(installDate, replaceByDate) ?? totalMonths * 30.4375);
  const remainingPct = Math.round(
    clamp(((totalSpanDays - elapsedDays) / totalSpanDays) * 100, 0, 100)
  );

  const lowThresholdDate = addMonthsToIsoDate(replaceByDate, -AGE_LOW_WARNING_MONTHS);
  let status: WearStatus = 'ok';
  if (todayIso >= replaceByDate || daysUntilReplaceRaw <= 0) {
    status = 'replace';
  } else if (
    (lowThresholdDate && todayIso >= lowThresholdDate) ||
    daysUntilReplaceRaw <= 183
  ) {
    status = 'low';
  }

  return {
    installDate,
    ageYears,
    maxAgeYears: Number(maxAgeYears.toFixed(1)),
    remainingYears,
    remainingPct,
    replaceByDate,
    daysUntilReplace: daysUntilReplaceRaw,
    status,
  };
}

export function isBatteryWearItem(item: Pick<WearItem, 'category' | 'name'>): boolean {
  return item.category === 'battery' || /\bbattery\b/i.test(item.name || '');
}

export function inferDefaultBatteryLifespanYears(name?: string | null): number {
  const lower = (name || '').toLowerCase();
  if (lower.includes('lifepo4') || lower.includes('lithium') || lower.includes('lfp')) {
    return 10;
  }
  if (lower.includes('breakaway')) {
    return 3;
  }
  return 5;
}

/**
 * Parses editable battery lifespan metadata stored inside `wear_items.position`
 * (e.g. `"Engine Bay · 5 yr"` or `"House Bank · 10 yr"`) with zero D1 migrations.
 */
export function parseBatteryPositionMetadata(
  position?: string | null,
  name?: string | null
): { location: string; expectedLifespanYears: number } {
  const raw = (position || '').trim();
  const match = raw.match(/^(.*?)(?:\s*[·|•\-]\s*|\s*\(\s*|^)(\d+(?:\.\d+)?)\s*(?:yrs?|years?|y)\)?$/i);
  if (match) {
    const loc = match[1].replace(/[·|•\-(\s]+$/, '').trim();
    const parsedYears = parseFloat(match[2]);
    if (Number.isFinite(parsedYears) && parsedYears >= 1 && parsedYears <= 30) {
      return {
        location: loc || 'Battery',
        expectedLifespanYears: Number(parsedYears.toFixed(1)),
      };
    }
  }
  return {
    location: raw || 'Battery',
    expectedLifespanYears: inferDefaultBatteryLifespanYears(name),
  };
}

export function formatBatteryPositionMetadata(
  location: string,
  expectedLifespanYears: number
): string {
  const cleanYears = clamp(
    Number.isFinite(expectedLifespanYears) ? expectedLifespanYears : 5,
    1,
    30
  );
  const yearsStr = Number.isInteger(cleanYears)
    ? String(cleanYears)
    : cleanYears.toFixed(1).replace(/\.0$/, '');
  const strippedLoc = (location || '')
    .replace(/\s*[·|•\-]\s*\d+(?:\.\d+)?\s*(?:yrs?|years?|y)\s*$/i, '')
    .replace(/\s*\(\s*\d+(?:\.\d+)?\s*(?:yrs?|years?|y)\s*\)\s*$/i, '')
    .trim();
  const suffix = `${yearsStr} yr`;
  if (!strippedLoc) return suffix;
  const maxLocLen = Math.max(4, 40 - suffix.length - 3);
  return `${strippedLoc.slice(0, maxLocLen).trim()} · ${suffix}`;
}

export function calculateBatteryAgeStatus(
  item: WearItem,
  todayIso: string = new Date().toISOString().slice(0, 10)
): AgeExpectancyStatus | null {
  if (!isBatteryWearItem(item)) return null;
  const parsedReadings = parseWearReadings(item.readingsJson);
  const baseDate =
    (item.installedDate && /^\d{4}-\d{2}-\d{2}$/.test(item.installedDate)
      ? item.installedDate
      : parsedReadings[0]?.date) || '';
  if (!baseDate) return null;
  const { expectedLifespanYears } = parseBatteryPositionMetadata(item.position, item.name);
  return calculateAgeExpectancyStatus(baseDate, expectedLifespanYears, todayIso);
}

export function formatWearValue(value: number | null | undefined, unit: WearUnit): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const rounded = Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, '');
  if (unit === '32nds') return `${rounded}/32"`;
  if (unit === '%') return `${rounded}%`;
  return `${rounded} mm`;
}

export function parseWearReadings(rawJson?: string | null): WearItemReadingEntry[] {
  if (!rawJson || typeof rawJson !== 'string') return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const cleaned: WearItemReadingEntry[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const date = typeof obj.date === 'string' ? obj.date.trim() : '';
      const odometer = Number(obj.odometer);
      const value = Number(obj.value);
      if (!date || !Number.isFinite(value) || value < 0) continue;
      cleaned.push({
        date,
        odometer: Number.isFinite(odometer) && odometer >= 0 ? Math.round(odometer) : 0,
        value: Number(value.toFixed(2)),
        ...(typeof obj.expenseId === 'string' && obj.expenseId.trim()
          ? { expenseId: obj.expenseId.trim() }
          : {}),
        ...(typeof obj.notes === 'string' && obj.notes.trim()
          ? { notes: obj.notes.trim().slice(0, 200) }
          : {}),
      });
    }
    return cleaned.sort((a, b) => {
      const cmp = a.date.localeCompare(b.date);
      if (cmp !== 0) return cmp;
      return a.odometer - b.odometer;
    });
  } catch {
    return [];
  }
}

export function serializeWearReadings(readings: WearItemReadingEntry[]): string {
  const sorted = [...readings].sort((a, b) => {
    const cmp = a.date.localeCompare(b.date);
    if (cmp !== 0) return cmp;
    return a.odometer - b.odometer;
  });
  return JSON.stringify(sorted);
}

export function appendWearReadingToJson(
  existingJson: string | undefined,
  entry: WearItemReadingEntry
): string {
  const current = parseWearReadings(existingJson);
  const cleanedEntry: WearItemReadingEntry = {
    date: entry.date,
    odometer: Number.isFinite(entry.odometer) && entry.odometer >= 0 ? Math.round(entry.odometer) : 0,
    value: Number(Number(entry.value).toFixed(2)),
    ...(entry.expenseId?.trim() ? { expenseId: entry.expenseId.trim() } : {}),
    ...(entry.notes?.trim() ? { notes: entry.notes.trim().slice(0, 200) } : {}),
  };
  return serializeWearReadings([...current, cleanedEntry]);
}

export interface WearItemProjectionContext {
  vehicle?: Vehicle | null;
  trips?: Trip[];
  expenses?: Expense[];
  todayIso?: string;
}

export interface WearItemProjectionSummary {
  projection: WearProjectionResult;
  readings: WearItemReadingEntry[];
  latestReading: WearItemReadingEntry | null;
  batteryAge: AgeExpectancyStatus | null;
}

/**
 * Computes wear projection for a user-defined `WearItem` (brake pads, electric brake shoes, etc.).
 * Automatically seeds an initial baseline reading at `(installedDate, installedOdometer)` when
 * available, and resolves missing/zero odometer readings for trailers using the date-ordered
 * trailer mileage timeline (`getTrailerOdometerAtDate`).
 */
export function calculateWearItemProjection(
  item: WearItem,
  context?: WearItemProjectionContext
): WearItemProjectionSummary {
  const parsedReadings = parseWearReadings(item.readingsJson);
  const isTrailer = context?.vehicle?.vehicleType === 'trailer';
  const trips = context?.trips ?? [];
  const expenses = context?.expenses ?? [];

  const resolveOdometerForDate = (date: string, explicitOdo?: number): number => {
    if (typeof explicitOdo === 'number' && Number.isFinite(explicitOdo) && explicitOdo > 0) {
      return Math.round(explicitOdo);
    }
    if (isTrailer && context?.vehicle && date) {
      return getTrailerOdometerAtDate(context.vehicle, date, trips, expenses);
    }
    return typeof explicitOdo === 'number' && Number.isFinite(explicitOdo) && explicitOdo >= 0
      ? Math.round(explicitOdo)
      : 0;
  };

  const readingPoints: WearReading[] = [];

  if (item.installedDate) {
    const installedOdo = resolveOdometerForDate(item.installedDate, item.installedOdometer);
    const hasSameBaseline = parsedReadings.some(
      (r) =>
        r.date === item.installedDate &&
        Math.abs(resolveOdometerForDate(r.date, r.odometer) - installedOdo) <= 10
    );
    if (!hasSameBaseline) {
      readingPoints.push({
        date: item.installedDate,
        odometer: installedOdo,
        value: item.startingValue,
      });
    }
  } else if (
    typeof item.installedOdometer === 'number' &&
    Number.isFinite(item.installedOdometer) &&
    item.installedOdometer >= 0 &&
    parsedReadings.length > 0
  ) {
    const firstReading = parsedReadings[0];
    if (item.installedOdometer < firstReading.odometer) {
      readingPoints.push({
        date: item.createdAt?.slice(0, 10) || firstReading.date,
        odometer: Math.round(item.installedOdometer),
        value: item.startingValue,
      });
    }
  }

  for (const r of parsedReadings) {
    readingPoints.push({
      date: r.date,
      odometer: resolveOdometerForDate(r.date, r.odometer),
      value: r.value,
    });
  }

  const projection = calculateWearProjection({
    startingValue: item.startingValue,
    minThreshold: item.minThreshold,
    unit: item.unit,
    readings: readingPoints,
  });

  const latestReading =
    parsedReadings.length > 0 ? parsedReadings[parsedReadings.length - 1] : null;
  const batteryAge = calculateBatteryAgeStatus(item, context?.todayIso);

  return {
    projection,
    readings: parsedReadings,
    latestReading,
    batteryAge,
  };
}

