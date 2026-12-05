import Papa from 'papaparse';
import {
  US_GALLON_TO_LITRES,
  type CurrencyCode,
  type Expense,
  type ExpenseDraft,
  type ExpenseType,
  type FuelGrade,
  type Vehicle,
  type VolumeUnit,
} from '../types';
import { estimateMissingOdometer, getVehicleMedianLPer100Km } from './calculations';

export type CsvMappableField =
  | 'date'
  | 'time'
  | 'vehicle'
  | 'type'
  | 'subCategory'
  | 'odometer'
  | 'totalCost'
  | 'currency'
  | 'exchangeRateToCad'
  | 'litres'
  | 'volumeUnit'
  | 'pricePerLitre'
  | 'pumpDiscountPerLitre'
  | 'isFullTank'
  | 'missedFillUp'
  | 'fuelGrade'
  | 'towing'
  | 'isOffRoad'
  | 'coverageMonths'
  | 'nextDueOdometer'
  | 'nextDueDate'
  | 'warrantyExpires'
  | 'vendor'
  | 'brand'
  | 'latitude'
  | 'longitude'
  | 'notes'
  | 'submittedBy';

export type ColumnMapping = Record<CsvMappableField, string>;

export interface DetectedBaselineAnchor {
  date: string;
  odometer: number;
  sourceRowNumber: number;
}

export interface ParsedCsvResult {
  headers: string[];
  rows: Record<string, string>[];
  fileName: string;
  headerRowNumber: number;
  detectedVehicleHint: string | null;
  detectedBaseline: DetectedBaselineAnchor | null;
  skippedEmptyRows: number;
  ignoredComputedHeaders: string[];
}

export interface DuplicateMatchInfo {
  source: 'existing' | 'csv';
  reason: string;
  existingExpense?: Expense;
  csvRowIndex?: number;
}

export interface ValidatedCsvRow {
  rowIndex: number;
  raw: Record<string, string>;
  draft: ExpenseDraft | null;
  status: 'valid' | 'warning' | 'error';
  messages: string[];
  include: boolean;
  duplicateMatch?: DuplicateMatchInfo;
}

/**
 * Columns representing pre-calculated / derived spreadsheet metrics that RigStats
 * intentionally ignores in favor of dynamic runtime calculations from raw odometer,
 * volume, and total cost.
 */
const IGNORED_COMPUTED_COLUMN_PATTERNS: RegExp[] = [
  /^distance$/i,
  /^trip.*km$/i,
  /^interval.*km$/i,
  /l\/100\s*km/i,
  /l_per_100/i,
  /^mpg$/i,
  /km\/l/i,
  /cost.*\/.*km/i,
  /cost.*per.*km/i,
  /fuel.*economy/i,
  /^efficiency$/i,
];

export function isIgnoredComputedColumn(header: string): boolean {
  return IGNORED_COMPUTED_COLUMN_PATTERNS.some((p) => p.test(header.trim()));
}

const FIELD_HEADER_PATTERNS: Record<CsvMappableField, RegExp[]> = {
  date: [/^date$/i, /trans.*date/i, /fill.*date/i, /timestamp/i, /day/i],
  time: [/^time$/i, /fill.*time/i, /clock/i, /hh[:.]?mm/i],
  vehicle: [/^vehicle$/i, /^car$/i, /^truck$/i, /^rig$/i, /unit/i, /auto/i],
  type: [/^type$/i, /^category$/i, /^transaction$/i, /expense.*type/i, /kind/i, /class/i],
  subCategory: [/sub.*cat/i, /service.*type/i, /detail/i, /item/i],
  odometer: [/odo/i, /^km$/i, /kilomet/i, /mileage/i, /miles/i, /reading/i],
  totalCost: [/fill.*cost/i, /total.*cost/i, /^cost$/i, /^amount$/i, /^total$/i, /^price$/i, /spent/i],
  currency: [/^cur$/i, /currency/i, /^ccy$/i],
  exchangeRateToCad: [/exchange.*rate/i, /^fx$/i, /cad.*rate/i, /rate.*to.*cad/i],
  litres: [/litre/i, /liter/i, /^vol/i, /^qty$/i, /fuel.*amt/i, /gallon/i, /^gal$/i],
  volumeUnit: [/vol.*unit/i, /volume.*unit/i, /^unit$/i],
  pricePerLitre: [
    /price.*per.*l/i,
    /price.*\/.*l/i,
    /price.*litre/i,
    /price.*liter/i,
    /unit.*price/i,
    /ppl/i,
  ],
  pumpDiscountPerLitre: [/discount/i, /rebate/i, /cents.*off/i, /savings.*\/.*l/i],
  isFullTank: [/full.*tank/i, /^full$/i, /partial/i, /fill.*type/i],
  missedFillUp: [/missed/i, /skip.*calc/i, /reset.*econ/i],
  fuelGrade: [/grade/i, /octane/i, /fuel.*type/i],
  towing: [/tow/i, /trailer/i, /haul/i],
  isOffRoad: [/off[\s_-]?road/i, /gravel/i, /4x4/i, /trail/i],
  coverageMonths: [/month/i, /coverage/i, /term/i, /amort/i],
  nextDueOdometer: [/next.*due.*odo/i, /next.*service.*odo/i, /due.*km/i, /next.*km/i],
  nextDueDate: [/next.*due.*date/i, /next.*service.*date/i, /service.*due/i, /expir/i, /renewal/i],
  warrantyExpires: [/warranty.*exp/i, /warranty.*until/i, /warranty.*date/i, /^warranty$/i],
  vendor: [/vendor/i, /station/i, /shop/i, /merchant/i, /location/i, /store/i, /payee/i],
  brand: [/^brand$/i, /chain/i, /fuel.*brand/i],
  latitude: [/^lat$/i, /latitude/i],
  longitude: [/^lon$/i, /^lng$/i, /longitude/i],
  notes: [/note/i, /memo/i, /comment/i, /desc/i],
  submittedBy: [/driver/i, /submit/i, /user/i, /person/i, /who/i, /logged.*by/i],
};

const SEQUENCE_COLUMN_PATTERN = /^(#|no\.?|row|idx|index|seq)$/i;

const SUMMARY_LABEL_IGNORE_PATTERN =
  /^(average|minimum|maximum|total|avg|not towing|towing|cost per|fuel cost|km per|litres|fill ups|days|summary|l\/100km|l\/km)/i;

export function isPartialColumnHeader(headerName: string | undefined): boolean {
  return Boolean(headerName && /partial/i.test(headerName));
}

export function autoDetectColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {
    date: '',
    time: '',
    vehicle: '',
    type: '',
    subCategory: '',
    odometer: '',
    totalCost: '',
    currency: '',
    exchangeRateToCad: '',
    litres: '',
    volumeUnit: '',
    pricePerLitre: '',
    pumpDiscountPerLitre: '',
    isFullTank: '',
    missedFillUp: '',
    fuelGrade: '',
    towing: '',
    isOffRoad: '',
    coverageMonths: '',
    nextDueOdometer: '',
    nextDueDate: '',
    warrantyExpires: '',
    vendor: '',
    brand: '',
    latitude: '',
    longitude: '',
    notes: '',
    submittedBy: '',
  };

  const usedHeaders = new Set<string>();
  const candidateHeaders = headers.filter((h) => !isIgnoredComputedColumn(h));

  for (const field of Object.keys(FIELD_HEADER_PATTERNS) as CsvMappableField[]) {
    const patterns = FIELD_HEADER_PATTERNS[field];
    for (const pattern of patterns) {
      const match = candidateHeaders.find((h) => !usedHeaders.has(h) && pattern.test(h));
      if (match) {
        mapping[field] = match;
        usedHeaders.add(match);
        break;
      }
    }
  }

  return mapping;
}

function detectHeaderRowIndex(matrix: string[][]): number {
  const limit = Math.min(matrix.length, 30);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < limit; i++) {
    const cells = matrix[i].map((c) => (c ?? '').trim()).filter(Boolean);
    if (cells.length < 3) continue;

    const hasDateCol = cells.some((c) => FIELD_HEADER_PATTERNS.date.some((p) => p.test(c)));
    if (!hasDateCol) continue;

    const mapping = autoDetectColumnMapping(cells);
    const matchedFields = Object.values(mapping).filter(Boolean).length;

    if (matchedFields >= 3 && matchedFields > bestScore) {
      bestScore = matchedFields;
      bestIdx = i;
    }
  }

  return bestIdx;
}

function extractVehicleHint(preHeaderRows: string[][]): string | null {
  for (const row of preHeaderRows) {
    for (const rawCell of row) {
      const cell = (rawCell ?? '').trim();
      if (!cell || cell.length < 3 || cell.length > 80) continue;
      if (/^[\d$,.\-%\s]+$/.test(cell)) continue;
      if (SUMMARY_LABEL_IGNORE_PATTERN.test(cell)) continue;
      if (/\b(19|20)\d{2}\b/.test(cell) || /^[A-Za-z0-9\s\-']+$/i.test(cell)) {
        return cell;
      }
    }
  }
  return null;
}

function parseFlexibleDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  const slashMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (slashMatch) {
    let p1 = Number(slashMatch[1]);
    let p2 = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += 2000;
    if (p1 > 12 && p2 <= 12) {
      [p1, p2] = [p2, p1];
    }
    if (p1 >= 1 && p1 <= 12 && p2 >= 1 && p2 <= 31) {
      return `${y}-${String(p1).padStart(2, '0')}-${String(p2).padStart(2, '0')}`;
    }
  }

  const parsed = new Date(trimmed);
  if (
    !Number.isNaN(parsed.getTime()) &&
    parsed.getFullYear() >= 1980 &&
    parsed.getFullYear() <= 2035
  ) {
    return parsed.toISOString().slice(0, 10);
  }

  return null;
}

export function parseFlexibleTime(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/i);
  if (!match) return undefined;

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toLowerCase();

  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;

  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return undefined;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function parseNumeric(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[$,\sCADUSDkmLgal]/gi, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseCoordinate(raw: string | undefined, min: number, max: number): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim();
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  return Number(n.toFixed(6));
}

function normalizeCurrency(raw: string | undefined): CurrencyCode | undefined {
  if (!raw || !raw.trim()) return undefined;
  const upper = raw.trim().toUpperCase();
  if (upper === 'USD' || upper.includes('US')) return 'USD';
  if (upper === 'CAD' || upper.includes('CA')) return 'CAD';
  return undefined;
}

function normalizeVolumeUnit(raw: string | undefined, columnHeader?: string): VolumeUnit {
  const val = (raw || '').trim().toLowerCase();
  if (val.includes('gal')) return 'gal';
  if (val.includes('kwh')) return 'kWh';
  if (val === 'kg') return 'kg';
  if (val === 'l' || val.includes('lit')) return 'L';
  if (columnHeader && /gal/i.test(columnHeader)) return 'gal';
  return 'L';
}

function parseBoolean(raw: string | undefined, defaultVal: boolean): boolean {
  if (!raw || !raw.trim()) return defaultVal;
  const lower = raw.trim().toLowerCase();
  if (['false', 'no', 'n', '0'].includes(lower)) return false;
  if (['true', 'yes', 'y', '1'].includes(lower)) return true;
  if (lower === 'partial') return false;
  if (lower === 'full') return true;
  return defaultVal;
}

function daysApart(dateA: string, dateB: string): number {
  const msA = Date.parse(`${dateA}T00:00:00Z`);
  const msB = Date.parse(`${dateB}T00:00:00Z`);
  if (Number.isNaN(msA) || Number.isNaN(msB)) return 999;
  return Math.abs(Math.round((msA - msB) / 86_400_000));
}

function isDuplicateMatch(
  a: Pick<ExpenseDraft, 'vehicleId' | 'date' | 'odometer' | 'totalCost' | 'litres'>,
  b: Pick<Expense, 'vehicleId' | 'date' | 'odometer' | 'totalCost' | 'litres'>
): string | null {
  if (a.vehicleId !== b.vehicleId) return null;
  if (a.date === b.date && a.odometer > 0 && b.odometer > 0 && a.odometer === b.odometer) {
    return 'Same vehicle, date & odometer';
  }
  if (
    daysApart(a.date, b.date) <= 1 &&
    Math.abs(a.totalCost - b.totalCost) <= 0.02 &&
    ((typeof a.litres === 'number' &&
      typeof b.litres === 'number' &&
      Math.abs(a.litres - b.litres) <= 0.05) ||
      (a.litres === undefined && b.litres === undefined && a.date === b.date))
  ) {
    return 'Matching date (±1d), total cost & volume';
  }
  return null;
}

export function parseCsvText(text: string, fileName: string): ParsedCsvResult {
  const results = Papa.parse<string[]>(text, {
    header: false,
    skipEmptyLines: false,
  });

  const matrix = results.data || [];
  if (results.errors.length > 0 && matrix.length === 0) {
    throw new Error(results.errors[0].message || 'Could not parse CSV file.');
  }

  const headerRowIndex = detectHeaderRowIndex(matrix);
  const rawHeaderRow = matrix[headerRowIndex] || [];

  const columnDefs: { colIdx: number; name: string }[] = [];
  const seenNames = new Map<string, number>();

  rawHeaderRow.forEach((rawCell, colIdx) => {
    const trimmed = (rawCell ?? '').trim();
    if (!trimmed) return;
    const count = seenNames.get(trimmed) || 0;
    seenNames.set(trimmed, count + 1);
    const uniqueName = count === 0 ? trimmed : `${trimmed} (${count + 1})`;
    columnDefs.push({ colIdx, name: uniqueName });
  });

  const headers = columnDefs.map((c) => c.name);
  const ignoredComputedHeaders = headers.filter((h) => isIgnoredComputedColumn(h));
  const detectedVehicleHint =
    headerRowIndex > 0 ? extractVehicleHint(matrix.slice(0, headerRowIndex)) : null;

  const autoMap = autoDetectColumnMapping(headers);
  const substantiveColNames = headers.filter((h) => !SEQUENCE_COLUMN_PATTERN.test(h));
  const seqColName = headers.find((h) => SEQUENCE_COLUMN_PATTERN.test(h));

  const dataRows: Record<string, string>[] = [];
  let skippedEmptyRows = 0;
  let detectedBaseline: DetectedBaselineAnchor | null = null;

  for (let r = headerRowIndex + 1; r < matrix.length; r++) {
    const rawRow = matrix[r];
    if (!rawRow) continue;

    const record: Record<string, string> = {};
    for (const col of columnDefs) {
      record[col.name] = (rawRow[col.colIdx] ?? '').trim();
    }

    const hasSubstantiveValue = substantiveColNames.some((colName) => record[colName] !== '');
    if (!hasSubstantiveValue) {
      if (rawRow.some((cell) => (cell ?? '').trim() !== '')) {
        skippedEmptyRows += 1;
      }
      continue;
    }

    if (!detectedBaseline && dataRows.length === 0 && autoMap.date && autoMap.odometer) {
      const parsedDate = parseFlexibleDate(record[autoMap.date] || '');
      const parsedOdo = parseNumeric(record[autoMap.odometer]);
      const hasCost = Boolean(
        autoMap.totalCost && parseNumeric(record[autoMap.totalCost]) !== null
      );
      const hasLitres = Boolean(autoMap.litres && parseNumeric(record[autoMap.litres]) !== null);
      const hasType = Boolean(autoMap.type && (record[autoMap.type] || '').trim() !== '');
      const seqVal = seqColName ? (record[seqColName] || '').trim() : '';

      if (
        parsedDate &&
        parsedOdo !== null &&
        parsedOdo >= 0 &&
        !hasCost &&
        !hasLitres &&
        (!hasType || seqVal === '0')
      ) {
        detectedBaseline = {
          date: parsedDate,
          odometer: Math.round(parsedOdo),
          sourceRowNumber: r + 1,
        };
        continue;
      }
    }

    dataRows.push(record);
  }

  return {
    headers,
    rows: dataRows,
    fileName,
    headerRowNumber: headerRowIndex + 1,
    detectedVehicleHint,
    detectedBaseline,
    skippedEmptyRows,
    ignoredComputedHeaders,
  };
}

export async function parseCsvFile(file: File): Promise<ParsedCsvResult> {
  const text = await file.text();
  return parseCsvText(text, file.name);
}

export function extractDistinctVehicleNames(
  rows: Record<string, string>[],
  vehicleColumn: string
): string[] {
  if (!vehicleColumn) return [];
  const names = new Set<string>();
  for (const row of rows) {
    const val = (row[vehicleColumn] || '').trim();
    if (val) names.add(val);
  }
  return Array.from(names).sort();
}

export function matchVehicleByHint(hint: string | null, vehicles: Vehicle[]): string {
  const motorized = vehicles.filter((v) => v.vehicleType !== 'trailer');
  const pool = motorized.length > 0 ? motorized : vehicles;
  if (!hint || pool.length === 0) return pool[0]?.id || '';
  const lower = hint.toLowerCase();
  const exact = pool.find((v) => v.name.toLowerCase() === lower);
  if (exact) return exact.id;
  const partial = pool.find(
    (v) =>
      v.name.toLowerCase().includes(lower) ||
      lower.includes(v.name.toLowerCase()) ||
      (v.model && lower.includes(v.model.toLowerCase()))
  );
  return partial ? partial.id : pool[0]?.id || '';
}

export function suggestVehicleValueMap(
  distinctNames: string[],
  vehicles: Vehicle[]
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const rawName of distinctNames) {
    map[rawName] = matchVehicleByHint(rawName, vehicles);
  }
  return map;
}

function normalizeExpenseType(
  rawType: string | undefined,
  litres: number | null
): { type: ExpenseType | null; inferredSubCategory?: string } {
  const lower = (rawType || '').trim().toLowerCase();
  if (!lower) {
    return litres && litres > 0 ? { type: 'fuel' } : { type: null };
  }
  if (/fuel|gas|diesel|petrol|fill/.test(lower)) return { type: 'fuel' };
  if (/insur/.test(lower)) return { type: 'insurance', inferredSubCategory: 'Insurance' };
  if (/oil|tire|tyre|brake|maint|repair|service|inspect|part|diy|fluid|filter/.test(lower)) {
    const sub = /oil/.test(lower)
      ? 'Oil Change'
      : /tire|tyre/.test(lower)
      ? 'Tires'
      : /brake/.test(lower)
      ? 'Brakes'
      : /inspect/.test(lower)
      ? 'Inspection'
      : /part|diy/.test(lower)
      ? 'Parts/DIY'
      : /repair/.test(lower)
      ? 'Repairs'
      : /service/.test(lower)
      ? 'Scheduled Service'
      : 'Other';
    return { type: 'maintenance', inferredSubCategory: sub };
  }
  if (/operat|regis|licen|park|toll|wash|access|upgrade|misc/.test(lower)) {
    const sub = /regis|licen/.test(lower)
      ? 'Registration/Licensing'
      : /park|toll/.test(lower)
      ? 'Parking/Tolls'
      : /wash/.test(lower)
      ? 'Car Wash'
      : /access|upgrade/.test(lower)
      ? 'Accessories/Upgrades'
      : 'Other';
    return { type: 'operating', inferredSubCategory: sub };
  }
  return { type: null };
}

function normalizeFuelGrade(raw: string | undefined): FuelGrade {
  const lower = (raw || '').trim().toLowerCase();
  if (/diesel/.test(lower)) return 'Diesel';
  if (/prem|91|93|94|super/.test(lower)) return 'Premium';
  if (/mid|89|plus/.test(lower)) return 'Mid';
  return 'Regular';
}

export function validateCsvRows(
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  vehicleValueMap: Record<string, string>,
  defaultVehicleId: string,
  defaultDriverName: string,
  existingExpenses: Expense[] = [],
  vehicles: Vehicle[] = []
): ValidatedCsvRow[] {
  const partialPolarity = isPartialColumnHeader(mapping.isFullTank);
  const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
  const seenInCsv: { rowIndex: number; draft: ExpenseDraft }[] = [];
  const blankFuelOdoIndices = new Set<number>();

  const results: ValidatedCsvRow[] = rows.map((raw, idx) => {
    const errors: string[] = [];
    const warnings: string[] = [];

    const rawDate = mapping.date ? raw[mapping.date] || '' : '';
    const date = parseFlexibleDate(rawDate);
    if (!date) {
      errors.push(`Invalid or missing date ("${rawDate || 'empty'}")`);
    }

    const time = mapping.time ? parseFlexibleTime(raw[mapping.time]) : undefined;

    const rawVehicle = mapping.vehicle ? (raw[mapping.vehicle] || '').trim() : '';
    const vehicleId = rawVehicle ? vehicleValueMap[rawVehicle] || '' : defaultVehicleId;
    if (!vehicleId) {
      errors.push(`Unmapped vehicle ("${rawVehicle || 'none'}")`);
    }

    const rawVol = mapping.litres ? parseNumeric(raw[mapping.litres]) : null;
    const volumeUnit = normalizeVolumeUnit(
      mapping.volumeUnit ? raw[mapping.volumeUnit] : undefined,
      mapping.litres
    );
    const litres =
      rawVol !== null
        ? volumeUnit === 'gal'
          ? Number((rawVol * US_GALLON_TO_LITRES).toFixed(3))
          : Number(rawVol.toFixed(3))
        : null;

    const pricePerLitre = mapping.pricePerLitre ? parseNumeric(raw[mapping.pricePerLitre]) : null;
    const pumpDiscountPerLitre = mapping.pumpDiscountPerLitre
      ? parseNumeric(raw[mapping.pumpDiscountPerLitre])
      : null;
    const currency = mapping.currency ? normalizeCurrency(raw[mapping.currency]) : undefined;
    const fxRate = mapping.exchangeRateToCad
      ? parseNumeric(raw[mapping.exchangeRateToCad])
      : null;

    let rawTotalCost = mapping.totalCost ? parseNumeric(raw[mapping.totalCost]) : null;
    if (rawTotalCost === null && litres !== null && pricePerLitre !== null) {
      rawTotalCost = Number((litres * pricePerLitre).toFixed(2));
      warnings.push('Auto-computed Total Cost from Volume × Price');
    }

    if (rawTotalCost === null || rawTotalCost < 0) {
      errors.push(
        `Invalid or missing Total Cost ("${mapping.totalCost ? raw[mapping.totalCost] : ''}")`
      );
    }

    let totalCostCad = rawTotalCost;
    let originalTotalCost: number | undefined;
    let exchangeRateToCad: number | undefined;
    if (currency === 'USD' && rawTotalCost !== null) {
      originalTotalCost = Number(rawTotalCost.toFixed(2));
      exchangeRateToCad = fxRate && fxRate > 0 ? Number(fxRate.toFixed(4)) : 1.38;
      totalCostCad = Number((rawTotalCost * exchangeRateToCad).toFixed(2));
    }

    const rawOdoStr = mapping.odometer ? (raw[mapping.odometer] || '').trim() : '';
    const odometer = mapping.odometer ? parseNumeric(raw[mapping.odometer]) : 0;
    if (mapping.odometer && rawOdoStr && (odometer === null || odometer < 0)) {
      errors.push(`Invalid odometer reading ("${raw[mapping.odometer]}")`);
    }
    const isBlankOdometer = !mapping.odometer || !rawOdoStr || odometer === 0;

    const rawType = mapping.type ? raw[mapping.type] : '';
    const { type, inferredSubCategory } = normalizeExpenseType(rawType, litres);
    let resolvedType: ExpenseType = type || 'operating';
    if (!type) {
      if (rawType?.trim()) {
        warnings.push(`Unrecognized category "${rawType}" — defaulted to Operating`);
      } else {
        warnings.push('No category mapped — defaulted to Operating');
      }
      resolvedType = 'operating';
    }

    let resolvedLitres = litres ?? undefined;
    let resolvedPricePerLitre = pricePerLitre ?? undefined;
    if (resolvedType === 'fuel') {
      if (
        resolvedLitres &&
        resolvedLitres > 0 &&
        !resolvedPricePerLitre &&
        totalCostCad &&
        totalCostCad > 0
      ) {
        resolvedPricePerLitre = Number((totalCostCad / resolvedLitres).toFixed(3));
      } else if (
        resolvedPricePerLitre &&
        resolvedPricePerLitre > 0 &&
        !resolvedLitres &&
        totalCostCad &&
        totalCostCad > 0
      ) {
        resolvedLitres = Number((totalCostCad / resolvedPricePerLitre).toFixed(3));
      }
      if (!resolvedLitres || resolvedLitres <= 0) {
        warnings.push('Fuel entry missing Volume (won’t count toward L/100km)');
      } else {
        const vehicle = vehicleById.get(vehicleId);
        if (
          vehicle?.fuelTankCapacityLitres &&
          resolvedLitres > vehicle.fuelTankCapacityLitres * 1.05
        ) {
          warnings.push(
            `Volume (${resolvedLitres.toFixed(1)} L) exceeds ${vehicle.name} tank capacity (${vehicle.fuelTankCapacityLitres} L)`
          );
        }
      }
    }

    const brand = (mapping.brand ? raw[mapping.brand]?.trim() : '')?.slice(0, 60) || undefined;
    const latitude = mapping.latitude ? parseCoordinate(raw[mapping.latitude], -90, 90) : undefined;
    const longitude = mapping.longitude
      ? parseCoordinate(raw[mapping.longitude], -180, 180)
      : undefined;

    const subCategory =
      (mapping.subCategory ? raw[mapping.subCategory]?.trim() : '') ||
      inferredSubCategory ||
      undefined;

    const coverageMonthsRaw = mapping.coverageMonths
      ? parseNumeric(raw[mapping.coverageMonths])
      : null;
    const coverageMonths =
      coverageMonthsRaw && coverageMonthsRaw >= 1 && coverageMonthsRaw <= 60
        ? Math.round(coverageMonthsRaw)
        : undefined;

    const nextDueOdoRaw =
      resolvedType === 'maintenance' && mapping.nextDueOdometer
        ? parseNumeric(raw[mapping.nextDueOdometer])
        : null;
    const nextDueOdometer =
      nextDueOdoRaw !== null && nextDueOdoRaw >= 1 ? Math.round(nextDueOdoRaw) : undefined;
    const nextDueDate =
      resolvedType !== 'fuel' && mapping.nextDueDate && raw[mapping.nextDueDate]?.trim()
        ? parseFlexibleDate(raw[mapping.nextDueDate]) || undefined
        : undefined;
    const warrantyExpires =
      resolvedType === 'maintenance' &&
      mapping.warrantyExpires &&
      raw[mapping.warrantyExpires]?.trim()
        ? parseFlexibleDate(raw[mapping.warrantyExpires]) || undefined
        : undefined;

    const vendor = (mapping.vendor ? raw[mapping.vendor]?.trim() : '')?.slice(0, 120) || '';
    const notes = (mapping.notes ? raw[mapping.notes]?.trim() : '')?.slice(0, 500) || '';
    const submittedBy =
      (mapping.submittedBy ? raw[mapping.submittedBy]?.trim() : '')?.slice(0, 80) ||
      defaultDriverName.slice(0, 80) ||
      'Imported';

    let isFullTank = true;
    if (mapping.isFullTank) {
      const rawTankVal = raw[mapping.isFullTank];
      if (partialPolarity) {
        const isPartial = parseBoolean(rawTankVal, false);
        isFullTank = !isPartial;
      } else {
        isFullTank = parseBoolean(rawTankVal, true);
      }
    }

    const missedFillUp = parseBoolean(
      mapping.missedFillUp ? raw[mapping.missedFillUp] : undefined,
      false
    );
    const isOffRoad = parseBoolean(mapping.isOffRoad ? raw[mapping.isOffRoad] : undefined, false);

    const draft: ExpenseDraft | null =
      errors.length === 0 && date && vehicleId && totalCostCad !== null
        ? {
            vehicleId,
            date,
            ...(time ? { time } : {}),
            type: resolvedType,
            odometer: odometer !== null ? Math.round(odometer) : 0,
            totalCost: Number(totalCostCad.toFixed(2)),
            ...(currency ? { currency } : {}),
            ...(originalTotalCost !== undefined ? { originalTotalCost } : {}),
            ...(exchangeRateToCad !== undefined ? { exchangeRateToCad } : {}),
            vendor,
            ...(brand ? { brand } : {}),
            ...(latitude !== undefined ? { latitude } : {}),
            ...(longitude !== undefined ? { longitude } : {}),
            notes,
            submittedBy,
            ...(resolvedType === 'fuel'
              ? {
                  litres: resolvedLitres,
                  ...(rawVol !== null && volumeUnit !== 'L'
                    ? { originalVolume: Number(rawVol.toFixed(3)) }
                    : {}),
                  originalVolumeUnit: volumeUnit,
                  pricePerLitre: resolvedPricePerLitre,
                  ...(pumpDiscountPerLitre && pumpDiscountPerLitre > 0
                    ? { pumpDiscountPerLitre: Number(pumpDiscountPerLitre.toFixed(4)) }
                    : {}),
                  isFullTank,
                  missedFillUp,
                  fuelGrade: normalizeFuelGrade(
                    mapping.fuelGrade ? raw[mapping.fuelGrade] : undefined
                  ),
                  towing: parseBoolean(mapping.towing ? raw[mapping.towing] : undefined, false),
                  isOffRoad,
                }
              : {
                  subCategory: subCategory?.slice(0, 60),
                  ...((resolvedType === 'insurance' || resolvedType === 'operating') &&
                  coverageMonths
                    ? { coverageMonths }
                    : {}),
                  ...(resolvedType === 'maintenance' && nextDueOdometer
                    ? { nextDueOdometer }
                    : {}),
                  ...(nextDueDate ? { nextDueDate } : {}),
                  ...(resolvedType === 'maintenance' && warrantyExpires
                    ? { warrantyExpires }
                    : {}),
                }),
          }
        : null;

    // Duplicate detection against existing household expenses and earlier rows in this CSV
    let duplicateMatch: DuplicateMatchInfo | undefined;
    if (draft) {
      for (const existing of existingExpenses) {
        const reason = isDuplicateMatch(draft, existing);
        if (reason) {
          duplicateMatch = {
            source: 'existing',
            reason,
            existingExpense: existing,
          };
          warnings.push(`Duplicate of existing entry (${reason})`);
          break;
        }
      }
      if (!duplicateMatch) {
        for (const prior of seenInCsv) {
          const reason = isDuplicateMatch(draft, prior.draft as Expense);
          if (reason) {
            duplicateMatch = {
              source: 'csv',
              reason,
              csvRowIndex: prior.rowIndex,
            };
            warnings.push(`Duplicate of CSV row #${prior.rowIndex} (${reason})`);
            break;
          }
        }
      }
      if (!duplicateMatch) {
        seenInCsv.push({ rowIndex: idx + 1, draft });
      }
    }

    if (draft && resolvedType === 'fuel' && isBlankOdometer) {
      blankFuelOdoIndices.add(idx + 1);
    }

    const status: ValidatedCsvRow['status'] =
      errors.length > 0 ? 'error' : warnings.length > 0 ? 'warning' : 'valid';

    return {
      rowIndex: idx + 1,
      raw,
      draft,
      status,
      messages: [...errors, ...warnings],
      // Default duplicates to unchecked (skip) so user must explicitly override
      include: errors.length === 0 && !duplicateMatch,
      ...(duplicateMatch ? { duplicateMatch } : {}),
    };
  });

  // Second pass: estimate missing odometers on valid Fuel rows using combined existing + CSV history
  if (blankFuelOdoIndices.size > 0) {
    const combinedRealHistory: Expense[] = [
      ...existingExpenses.filter((e) => !e.deletedAt),
    ];
    for (const row of results) {
      if (
        row.draft &&
        row.draft.odometer > 0 &&
        !blankFuelOdoIndices.has(row.rowIndex) &&
        !row.duplicateMatch
      ) {
        combinedRealHistory.push({
          ...row.draft,
          id: `csv-seed-${row.rowIndex}`,
          createdAt: '',
          updatedAt: '',
          syncStatus: 'pending',
        });
      }
    }

    const medianByVehicle = new Map<string, number | null>();

    for (const row of results) {
      if (!blankFuelOdoIndices.has(row.rowIndex) || !row.draft) continue;
      const vid = row.draft.vehicleId;
      let median = medianByVehicle.get(vid);
      if (median === undefined) {
        median = getVehicleMedianLPer100Km(combinedRealHistory, vehicles, vid);
        medianByVehicle.set(vid, median);
      }

      const vehHistory = combinedRealHistory.filter((e) => e.vehicleId === vid);
      const estimated = estimateMissingOdometer(
        row.draft.date,
        row.draft.litres || 0,
        vehHistory,
        median
      );

      row.draft.odometerEstimated = true;
      if (estimated !== null && estimated > 0) {
        row.draft.odometer = estimated;
        row.messages.push(
          `Estimated odometer (~${estimated.toLocaleString()} km) — review or override before importing`
        );
      } else {
        row.messages.push(
          'Blank odometer (no neighboring real readings to estimate) — enter actual reading or refine later'
        );
      }
      if (row.status === 'valid') {
        row.status = 'warning';
      }
    }
  }

  return results;
}
