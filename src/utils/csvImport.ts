import Papa from 'papaparse';
import type { CurrencyCode, ExpenseDraft, ExpenseType, FuelGrade, Vehicle } from '../types';

export type CsvMappableField =
  | 'date'
  | 'time'
  | 'vehicle'
  | 'type'
  | 'subCategory'
  | 'odometer'
  | 'totalCost'
  | 'currency'
  | 'litres'
  | 'pricePerLitre'
  | 'isFullTank'
  | 'fuelGrade'
  | 'towing'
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
  sourceRowNumber: number; // 1-indexed line in original CSV
}

export interface ParsedCsvResult {
  headers: string[];
  rows: Record<string, string>[];
  fileName: string;
  headerRowNumber: number; // 1-indexed row where table headers were detected
  detectedVehicleHint: string | null;
  detectedBaseline: DetectedBaselineAnchor | null;
  skippedEmptyRows: number;
}

export interface ValidatedCsvRow {
  rowIndex: number;
  raw: Record<string, string>;
  draft: ExpenseDraft | null;
  status: 'valid' | 'warning' | 'error';
  messages: string[];
  include: boolean;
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
  litres: [/litre/i, /liter/i, /^vol/i, /^qty$/i, /fuel.*amt/i, /gallons/i],
  pricePerLitre: [
    /price.*per.*l/i,
    /price.*\/.*l/i,
    /price.*litre/i,
    /price.*liter/i,
    /unit.*price/i,
    /rate/i,
    /ppl/i,
  ],
  isFullTank: [/full.*tank/i, /^full$/i, /partial/i, /fill.*type/i],
  fuelGrade: [/grade/i, /octane/i, /fuel.*type/i],
  towing: [/tow/i, /trailer/i, /haul/i],
  coverageMonths: [/month/i, /coverage/i, /term/i, /amort/i],
  nextDueOdometer: [/next.*due.*odo/i, /next.*service.*odo/i, /due.*km/i, /next.*km/i],
  nextDueDate: [/next.*due.*date/i, /next.*service.*date/i, /service.*due/i],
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

/**
 * Returns true when a mapped column header uses inverted "Partial" polarity
 * (e.g., `Partial = No` means Full Tank, `Partial = Yes` means Partial Fill-Up).
 */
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
    litres: '',
    pricePerLitre: '',
    isFullTank: '',
    fuelGrade: '',
    towing: '',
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

  for (const field of Object.keys(FIELD_HEADER_PATTERNS) as CsvMappableField[]) {
    const patterns = FIELD_HEADER_PATTERNS[field];
    for (const pattern of patterns) {
      const match = headers.find((h) => !usedHeaders.has(h) && pattern.test(h));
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
      // Prefer values that look like a vehicle name (e.g., "2026 Toyota Tundra")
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

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // MM/DD/YYYY or DD/MM/YYYY (US/CA spreadsheet default: MM/DD/YYYY unless first > 12)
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

  // Fallback native JS Date parsing (e.g. "Nov 14, 2025")
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 1980 && parsed.getFullYear() <= 2035) {
    return parsed.toISOString().slice(0, 10);
  }

  return null;
}

export function parseFlexibleTime(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // Match 12-hour or 24-hour clock formats (e.g. 9:07, 15:45, 15:45:00, 3:45 PM)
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
  const cleaned = raw.replace(/[$,\sCADUSDkmL]/gi, '').trim();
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

function parseBoolean(raw: string | undefined, defaultVal: boolean): boolean {
  if (!raw || !raw.trim()) return defaultVal;
  const lower = raw.trim().toLowerCase();
  if (['false', 'no', 'n', '0'].includes(lower)) return false;
  if (['true', 'yes', 'y', '1'].includes(lower)) return true;
  if (lower === 'partial') return false;
  if (lower === 'full') return true;
  return defaultVal;
}

/**
 * Pure CSV text parser supporting both standard flat CSVs and multi-section
 * spreadsheets (summary header blocks above the table, spacer columns,
 * Row #0 baseline anchors, and trailing blank numbered template rows).
 */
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

    // Check if row has any real content outside a sequence number column (# = 35..50)
    const hasSubstantiveValue = substantiveColNames.some((colName) => record[colName] !== '');
    if (!hasSubstantiveValue) {
      // Only count as skipped template row if the line wasn't completely blank (e.g. had #35)
      if (rawRow.some((cell) => (cell ?? '').trim() !== '')) {
        skippedEmptyRows += 1;
      }
      continue;
    }

    // Detect baseline odometer anchor row (e.g., Row #0: Date + Odometer, no Cost/Litres/Transaction)
    if (!detectedBaseline && dataRows.length === 0 && autoMap.date && autoMap.odometer) {
      const parsedDate = parseFlexibleDate(record[autoMap.date] || '');
      const parsedOdo = parseNumeric(record[autoMap.odometer]);
      const hasCost = Boolean(autoMap.totalCost && parseNumeric(record[autoMap.totalCost]) !== null);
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
  if (!hint || vehicles.length === 0) return vehicles[0]?.id || '';
  const lower = hint.toLowerCase();
  const exact = vehicles.find((v) => v.name.toLowerCase() === lower);
  if (exact) return exact.id;
  const partial = vehicles.find(
    (v) =>
      v.name.toLowerCase().includes(lower) ||
      lower.includes(v.name.toLowerCase()) ||
      (v.model && lower.includes(v.model.toLowerCase()))
  );
  return partial ? partial.id : vehicles[0]?.id || '';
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
  defaultDriverName: string
): ValidatedCsvRow[] {
  const partialPolarity = isPartialColumnHeader(mapping.isFullTank);

  return rows.map((raw, idx) => {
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

    const litres = mapping.litres ? parseNumeric(raw[mapping.litres]) : null;
    const pricePerLitre = mapping.pricePerLitre ? parseNumeric(raw[mapping.pricePerLitre]) : null;
    let totalCost = mapping.totalCost ? parseNumeric(raw[mapping.totalCost]) : null;

    if (totalCost === null && litres !== null && pricePerLitre !== null) {
      totalCost = Number((litres * pricePerLitre).toFixed(2));
      warnings.push('Auto-computed Total Cost from Litres × Price/L');
    }

    if (totalCost === null || totalCost < 0) {
      errors.push(
        `Invalid or missing Total Cost ("${mapping.totalCost ? raw[mapping.totalCost] : ''}")`
      );
    }

    const odometer = mapping.odometer ? parseNumeric(raw[mapping.odometer]) : 0;
    if (mapping.odometer && raw[mapping.odometer]?.trim() && (odometer === null || odometer < 0)) {
      errors.push(`Invalid odometer reading ("${raw[mapping.odometer]}")`);
    }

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
      if (resolvedLitres && resolvedLitres > 0 && !resolvedPricePerLitre && totalCost && totalCost > 0) {
        resolvedPricePerLitre = Number((totalCost / resolvedLitres).toFixed(3));
      } else if (
        resolvedPricePerLitre &&
        resolvedPricePerLitre > 0 &&
        !resolvedLitres &&
        totalCost &&
        totalCost > 0
      ) {
        resolvedLitres = Number((totalCost / resolvedPricePerLitre).toFixed(3));
      }
      if (!resolvedLitres || resolvedLitres <= 0) {
        warnings.push('Fuel entry missing Litres (won’t count toward L/100km)');
      }
    }

    const currency = mapping.currency ? normalizeCurrency(raw[mapping.currency]) : undefined;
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
      resolvedType === 'maintenance' && mapping.nextDueDate && raw[mapping.nextDueDate]?.trim()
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
        // Inverted polarity: Partial = Yes -> isFullTank = false; Partial = No -> isFullTank = true
        const isPartial = parseBoolean(rawTankVal, false);
        isFullTank = !isPartial;
      } else {
        isFullTank = parseBoolean(rawTankVal, true);
      }
    }

    const status: ValidatedCsvRow['status'] =
      errors.length > 0 ? 'error' : warnings.length > 0 ? 'warning' : 'valid';

    const draft: ExpenseDraft | null =
      errors.length === 0 && date && vehicleId && totalCost !== null
        ? {
            vehicleId,
            date,
            ...(time ? { time } : {}),
            type: resolvedType,
            odometer: odometer !== null ? Math.round(odometer) : 0,
            totalCost: Number(totalCost.toFixed(2)),
            ...(currency ? { currency } : {}),
            vendor,
            ...(brand ? { brand } : {}),
            ...(latitude !== undefined ? { latitude } : {}),
            ...(longitude !== undefined ? { longitude } : {}),
            notes,
            submittedBy,
            ...(resolvedType === 'fuel'
              ? {
                  litres: resolvedLitres,
                  pricePerLitre: resolvedPricePerLitre,
                  isFullTank,
                  fuelGrade: normalizeFuelGrade(
                    mapping.fuelGrade ? raw[mapping.fuelGrade] : undefined
                  ),
                  towing: parseBoolean(mapping.towing ? raw[mapping.towing] : undefined, false),
                }
              : {
                  subCategory: subCategory?.slice(0, 60),
                  ...((resolvedType === 'insurance' || resolvedType === 'operating') && coverageMonths
                    ? { coverageMonths }
                    : {}),
                  ...(resolvedType === 'maintenance' && nextDueOdometer
                    ? { nextDueOdometer }
                    : {}),
                  ...(resolvedType === 'maintenance' && nextDueDate ? { nextDueDate } : {}),
                  ...(resolvedType === 'maintenance' && warrantyExpires
                    ? { warrantyExpires }
                    : {}),
                }),
          }
        : null;

    return {
      rowIndex: idx + 1,
      raw,
      draft,
      status,
      messages: [...errors, ...warnings],
      include: errors.length === 0,
    };
  });
}
