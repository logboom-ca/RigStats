import type {
  DashboardFilters,
  Expense,
  ExpenseBatchRowPatch,
  ExpenseBulkEditPatch,
  SyncStatus,
  TireEvent,
  TripWaypoint,
  Vehicle,
} from '../types';

export function formatCurrency(amount: number, currency: 'CAD' | 'USD' = 'CAD'): string {
  const formatted = new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: 'CAD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return currency === 'USD' ? `US${formatted}` : formatted;
}

/**
 * Consistent 3-decimal fuel price per litre formatter across all views (e.g., "$1.749/L").
 */
export function formatPricePerLitre(
  pricePerLitre: number,
  currency: 'CAD' | 'USD' = 'CAD',
  unitLabel = 'L'
): string {
  const prefix = currency === 'USD' ? 'US$' : '$';
  return `${prefix}${pricePerLitre.toFixed(3)}/${unitLabel}`;
}

export function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat('en-CA', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function parseUtcDateMs(isoDate: string): number | null {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function daysBetweenIsoDates(fromIso: string, toIso: string): number | null {
  const fromMs = parseUtcDateMs(fromIso);
  const toMs = parseUtcDateMs(toIso);
  if (fromMs === null || toMs === null) return null;
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function addMonthsToIsoDate(isoDate: string, months: number): string | null {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1 + Math.round(months);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, monthIdx, day));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

export function addDaysToIsoDate(isoDate: string, days: number): string | null {
  const ms = parseUtcDateMs(isoDate);
  if (ms === null || !Number.isFinite(days)) return null;
  const d = new Date(ms + Math.round(days) * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export function addMonths(yearMonth: string, offset: number): string {
  const [yStr, mStr] = yearMonth.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + offset, 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function computeMedian(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

const TIME_24H_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseTripWaypoints(waypointsJson?: string): TripWaypoint[] {
  if (!waypointsJson) return [];
  try {
    const parsed = JSON.parse(waypointsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((wp): wp is Record<string, unknown> => Boolean(wp && typeof wp === 'object'))
      .map((wp, idx) => {
        const rawTime = typeof wp.time === 'string' ? wp.time.trim() : '';
        const validTime = TIME_24H_RE.test(rawTime) ? rawTime : undefined;
        const rawAnchorId =
          typeof wp.anchorExpenseId === 'string' ? wp.anchorExpenseId.trim() : '';
        const rawAnchorPos =
          wp.anchorPosition === 'before' || wp.anchorPosition === 'after'
            ? wp.anchorPosition
            : undefined;
        const hasValidAnchor = Boolean(rawAnchorId && rawAnchorPos);

        return {
          id: typeof wp.id === 'string' && wp.id ? wp.id : `wp-${idx + 1}`,
          name: String(wp.name || `Stop ${idx + 1}`),
          ...(typeof wp.lat === 'number' && Number.isFinite(wp.lat) ? { lat: wp.lat } : {}),
          ...(typeof wp.lng === 'number' && Number.isFinite(wp.lng) ? { lng: wp.lng } : {}),
          ...(typeof wp.date === 'string' && wp.date ? { date: wp.date } : {}),
          ...(validTime ? { time: validTime } : {}),
          ...(typeof wp.odometer === 'number' && Number.isFinite(wp.odometer)
            ? { odometer: wp.odometer }
            : {}),
          ...(typeof wp.notes === 'string' && wp.notes ? { notes: wp.notes } : {}),
          ...(hasValidAnchor
            ? { anchorExpenseId: rawAnchorId, anchorPosition: rawAnchorPos }
            : {}),
        };
      });
  } catch {
    return [];
  }
}

export function getDateRangeBounds(
  preset: DashboardFilters['dateRange'],
  specificYear: number
): { start: string | null; end: string | null } {
  const now = new Date();
  const currentYear = now.getFullYear();

  if (preset === 'all') {
    return { start: null, end: null };
  }
  if (preset === 'ytd') {
    return {
      start: `${currentYear}-01-01`,
      end: now.toISOString().slice(0, 10),
    };
  }
  if (preset === 'last12') {
    const start = new Date(now);
    start.setMonth(start.getMonth() - 12);
    return {
      start: start.toISOString().slice(0, 10),
      end: now.toISOString().slice(0, 10),
    };
  }
  return {
    start: `${specificYear}-01-01`,
    end: `${specificYear}-12-31`,
  };
}

export function getAvailableYears(expenses: Expense[]): number[] {
  const years = new Set<number>([new Date().getFullYear()]);
  for (const exp of expenses) {
    const y = Number(exp.date.slice(0, 4));
    if (!Number.isNaN(y) && y >= 1980 && y <= 2100) {
      years.add(y);
    }
  }
  return Array.from(years).sort((a, b) => b - a);
}

export function filterExpenses(expenses: Expense[], filters: DashboardFilters): Expense[] {
  const { start, end } = getDateRangeBounds(filters.dateRange, filters.specificYear);

  return expenses.filter((exp) => {
    if (!filters.categories[exp.type]) return false;

    if (filters.vehicleScope !== 'all' && filters.vehicleScope !== 'compare') {
      if (exp.vehicleId !== filters.vehicleScope) return false;
    }

    if (start && exp.date < start) return false;
    if (end && exp.date > end) return false;

    return true;
  });
}

export function compareExpensesAsc(a: Expense, b: Expense): number {
  const dateCmp = a.date.localeCompare(b.date);
  if (dateCmp !== 0) return dateCmp;
  const timeCmp = (a.time || '').localeCompare(b.time || '');
  if (timeCmp !== 0) return timeCmp;
  return a.odometer - b.odometer;
}

export function compareTireEventsAsc(a: TireEvent, b: TireEvent): number {
  const dCmp = a.date.localeCompare(b.date);
  if (dCmp !== 0) return dCmp;
  const tCmp = (a.time || '').localeCompare(b.time || '');
  if (tCmp !== 0) return tCmp;
  if (a.odometer !== b.odometer) return a.odometer - b.odometer;
  return a.createdAt.localeCompare(b.createdAt);
}

export function isBaselineInBounds(
  vehicle: Vehicle | undefined,
  dateBounds?: { start: string | null; end: string | null }
): boolean {
  if (!vehicle?.initialOdometerDate) return false;
  if (dateBounds?.start && vehicle.initialOdometerDate < dateBounds.start) return false;
  if (dateBounds?.end && vehicle.initialOdometerDate > dateBounds.end) return false;
  return true;
}

export function computeDistanceForVehicle(
  vehicleExpenses: Expense[],
  vehicle?: Vehicle,
  dateBounds?: { start: string | null; end: string | null }
): number {
  const realOdoReadings = vehicleExpenses
    .filter((e) => !e.deletedAt && !e.odometerEstimated && typeof e.odometer === 'number' && e.odometer > 0)
    .map((e) => e.odometer);
  const allOdoReadings = vehicleExpenses
    .filter((e) => !e.deletedAt && typeof e.odometer === 'number' && e.odometer > 0)
    .map((e) => e.odometer);

  const odoReadings = realOdoReadings.length >= 2 ? realOdoReadings : allOdoReadings;

  if (
    vehicle &&
    odoReadings.length > 0 &&
    isBaselineInBounds(vehicle, dateBounds) &&
    typeof vehicle.initialOdometer === 'number' &&
    vehicle.initialOdometer >= 0
  ) {
    odoReadings.push(vehicle.initialOdometer);
  }

  if (odoReadings.length < 2) return 0;
  return Math.max(...odoReadings) - Math.min(...odoReadings);
}

export function getLatestOdometer(
  expenses: Expense[],
  vehicleId: string,
  fallback = 0,
  tireEvents: TireEvent[] = []
): number {
  let maxOdo = fallback;
  for (const exp of expenses) {
    if (exp.vehicleId === vehicleId && exp.odometer > maxOdo) {
      maxOdo = exp.odometer;
    }
  }
  for (const ev of tireEvents) {
    if (ev.vehicleId === vehicleId && ev.odometer > maxOdo) {
      maxOdo = ev.odometer;
    }
  }
  return maxOdo;
}

const CSV_FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes CSV formula-injection payloads (cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r`)
 * by prefixing a single quote `'`, then applies RFC 4180 quoting when needed.
 * Pure finite JavaScript numbers (e.g. negative GPS longitudes) are left unprefixed since
 * numeric primitives cannot carry spreadsheet formula payloads.
 */
export function escapeCsvCell(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : '';
  }
  let str = String(val);
  if (CSV_FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Applies an opt-in ExpenseBulkEditPatch to a single Expense record while preserving
 * all untouched fields and sanitizing category-specific attributes cleanly.
 */
export function applyExpenseBulkEditPatch(
  expense: Expense,
  patch: ExpenseBulkEditPatch,
  nowIso: string,
  syncStatus: SyncStatus
): Expense {
  const next: Expense = {
    ...expense,
    syncStatus,
    updatedAt: nowIso,
  };

  if ('location' in patch) {
    if (patch.location === null) {
      delete next.latitude;
      delete next.longitude;
    } else if (
      patch.location &&
      Number.isFinite(patch.location.latitude) &&
      Number.isFinite(patch.location.longitude)
    ) {
      next.latitude = Number(patch.location.latitude.toFixed(6));
      next.longitude = Number(patch.location.longitude.toFixed(6));
    }
  }

  if (patch.vendor !== undefined) {
    next.vendor = patch.vendor.trim();
  }

  if ('brand' in patch) {
    const cleaned = typeof patch.brand === 'string' ? patch.brand.trim() : '';
    if (cleaned) {
      next.brand = cleaned;
    } else {
      delete next.brand;
    }
  }

  if (patch.vehicleId !== undefined && patch.vehicleId.trim()) {
    next.vehicleId = patch.vehicleId.trim();
  }

  if (patch.type !== undefined) {
    next.type = patch.type;
  }

  if ('subCategory' in patch) {
    const cleaned = typeof patch.subCategory === 'string' ? patch.subCategory.trim() : '';
    if (cleaned && next.type !== 'fuel') {
      next.subCategory = cleaned;
    } else {
      delete next.subCategory;
    }
  }

  if ('tripId' in patch) {
    if (patch.tripId && patch.tripId.trim()) {
      next.tripId = patch.tripId.trim();
    } else {
      delete next.tripId;
    }
  }

  if (patch.submittedBy !== undefined && patch.submittedBy.trim()) {
    next.submittedBy = patch.submittedBy.trim();
  }

  if (patch.notesMode === 'clear') {
    next.notes = '';
  } else if (patch.notesMode === 'replace') {
    next.notes = (patch.notesText || '').trim();
  } else if (patch.notesMode === 'append') {
    const addition = (patch.notesText || '').trim();
    if (addition) {
      const existing = next.notes.trim();
      next.notes = existing ? `${existing} · ${addition}` : addition;
    }
  }

  // Apply fuel-specific edits only when resulting category is fuel
  if (next.type === 'fuel') {
    delete next.subCategory;
    delete next.nextDueOdometer;
    delete next.nextDueDate;
    delete next.warrantyExpires;
    delete next.maintenancePlanIds;
    delete next.positions;

    if (patch.fuelGrade !== undefined) {
      next.fuelGrade = patch.fuelGrade;
    }
    if (patch.towing !== undefined) {
      next.towing = patch.towing;
      if (!patch.towing) {
        delete next.trailerId;
      }
    }
    if (patch.isOffRoad !== undefined) {
      next.isOffRoad = patch.isOffRoad;
    }
    if (patch.isFullTank !== undefined) {
      next.isFullTank = patch.isFullTank;
    }
    if ('trailerId' in patch) {
      if (patch.trailerId && patch.trailerId.trim()) {
        next.trailerId = patch.trailerId.trim();
        next.towing = true;
      } else {
        delete next.trailerId;
      }
    }
  } else {
    // Strip fuel-only fields if category was switched away from fuel
    delete next.litres;
    delete next.pricePerLitre;
    delete next.pumpDiscountPerLitre;
    delete next.originalVolume;
    delete next.originalVolumeUnit;
    delete next.fuelGrade;
    delete next.isFullTank;
    delete next.missedFillUp;
    delete next.towing;
    delete next.isOffRoad;
    delete next.trailerId;

    if (next.type !== 'maintenance') {
      delete next.nextDueOdometer;
      delete next.warrantyExpires;
      delete next.maintenancePlanIds;
      delete next.positions;
    }
  }

  return next;
}

/**
 * Applies a row-level spreadsheet edit patch to an existing Expense record,
 * preserving untouched metadata (receipts, maintenance plans, currency FX, etc.)
 * while keeping category-specific fields clean and consistent.
 */
export function applyExpenseRowPatch(
  expense: Expense,
  patch: ExpenseBatchRowPatch,
  nowIso: string,
  syncStatus: SyncStatus
): Expense {
  const next: Expense = {
    ...expense,
    syncStatus,
    updatedAt: nowIso,
  };

  if (patch.date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(patch.date)) {
    next.date = patch.date;
  }

  if ('time' in patch) {
    if (patch.time && /^[0-2][0-9]:[0-5][0-9]$/.test(patch.time)) {
      next.time = patch.time;
    } else {
      delete next.time;
    }
  }

  if (patch.type !== undefined) {
    next.type = patch.type;
  }

  if (patch.odometer !== undefined && Number.isFinite(patch.odometer) && patch.odometer >= 0) {
    next.odometer = Math.round(patch.odometer);
    if (patch.odometerEstimated === undefined) {
      delete next.odometerEstimated;
    }
  }

  if (patch.odometerEstimated !== undefined) {
    if (patch.odometerEstimated) next.odometerEstimated = true;
    else delete next.odometerEstimated;
  }

  if (patch.totalCost !== undefined && Number.isFinite(patch.totalCost) && patch.totalCost >= 0) {
    next.totalCost = Number(patch.totalCost.toFixed(2));
  }

  if (patch.vendor !== undefined) {
    next.vendor = patch.vendor.trim();
  }

  if ('brand' in patch) {
    const cleaned = typeof patch.brand === 'string' ? patch.brand.trim() : '';
    if (cleaned) next.brand = cleaned;
    else delete next.brand;
  }

  if ('location' in patch) {
    if (patch.location === null) {
      delete next.latitude;
      delete next.longitude;
    } else if (
      patch.location &&
      Number.isFinite(patch.location.latitude) &&
      Number.isFinite(patch.location.longitude)
    ) {
      next.latitude = Number(patch.location.latitude.toFixed(6));
      next.longitude = Number(patch.location.longitude.toFixed(6));
    }
  }

  if ('tripId' in patch) {
    if (patch.tripId && patch.tripId.trim()) next.tripId = patch.tripId.trim();
    else delete next.tripId;
  }

  if (patch.submittedBy !== undefined && patch.submittedBy.trim()) {
    next.submittedBy = patch.submittedBy.trim();
  }

  if (patch.notes !== undefined) {
    next.notes = patch.notes.trim();
  }

  if (next.type === 'fuel') {
    delete next.subCategory;
    delete next.nextDueOdometer;
    delete next.nextDueDate;
    delete next.warrantyExpires;
    delete next.maintenancePlanIds;
    delete next.positions;

    if ('litres' in patch) {
      if (typeof patch.litres === 'number' && Number.isFinite(patch.litres) && patch.litres > 0) {
        next.litres = Number(patch.litres.toFixed(3));
      } else {
        delete next.litres;
      }
    }

    if ('pricePerLitre' in patch) {
      if (
        typeof patch.pricePerLitre === 'number' &&
        Number.isFinite(patch.pricePerLitre) &&
        patch.pricePerLitre > 0
      ) {
        next.pricePerLitre = Number(patch.pricePerLitre.toFixed(3));
      } else {
        delete next.pricePerLitre;
      }
    }

    if (patch.fuelGrade !== undefined) next.fuelGrade = patch.fuelGrade;
    if (patch.isFullTank !== undefined) next.isFullTank = patch.isFullTank;
    if (patch.missedFillUp !== undefined) next.missedFillUp = patch.missedFillUp;
    if (patch.towing !== undefined) {
      next.towing = patch.towing;
      if (!patch.towing) delete next.trailerId;
    }
    if (patch.isOffRoad !== undefined) next.isOffRoad = patch.isOffRoad;
    if ('trailerId' in patch) {
      if (patch.trailerId && patch.trailerId.trim()) {
        next.trailerId = patch.trailerId.trim();
        next.towing = true;
      } else {
        delete next.trailerId;
      }
    }
  } else {
    delete next.litres;
    delete next.pricePerLitre;
    delete next.pumpDiscountPerLitre;
    delete next.originalVolume;
    delete next.originalVolumeUnit;
    delete next.fuelGrade;
    delete next.isFullTank;
    delete next.missedFillUp;
    delete next.towing;
    delete next.isOffRoad;
    delete next.trailerId;

    if ('subCategory' in patch) {
      const cleaned = typeof patch.subCategory === 'string' ? patch.subCategory.trim() : '';
      if (cleaned) next.subCategory = cleaned;
      else delete next.subCategory;
    }

    if (next.type !== 'maintenance') {
      delete next.nextDueOdometer;
      delete next.warrantyExpires;
      delete next.maintenancePlanIds;
      delete next.positions;
    }
  }

  return next;
}

/**
 * Formats calendar elapsed time between two ISO dates (YYYY-MM-DD), e.g.,
 * "9 months, 12 days ago", "1 year, 2 months ago", "14 days ago", or "Today".
 */
export function formatElapsedSinceIsoDate(
  fromIso: string,
  todayIso: string = new Date().toISOString().slice(0, 10)
): string {
  const fromMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fromIso);
  const toMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso);
  if (!fromMatch || !toMatch) return '';

  const fromDate = new Date(
    Date.UTC(Number(fromMatch[1]), Number(fromMatch[2]) - 1, Number(fromMatch[3]))
  );
  const toDate = new Date(
    Date.UTC(Number(toMatch[1]), Number(toMatch[2]) - 1, Number(toMatch[3]))
  );
  const diffDays = Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays < 0) {
    const abs = Math.abs(diffDays);
    return `In ${abs} ${abs === 1 ? 'day' : 'days'}`;
  }

  let years = toDate.getUTCFullYear() - fromDate.getUTCFullYear();
  let months = toDate.getUTCMonth() - fromDate.getUTCMonth();
  let days = toDate.getUTCDate() - fromDate.getUTCDate();

  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(
      Date.UTC(toDate.getUTCFullYear(), toDate.getUTCMonth(), 0)
    ).getUTCDate();
    days += prevMonthLastDay;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ${years === 1 ? 'year' : 'years'}`);
  if (months > 0) parts.push(`${months} ${months === 1 ? 'month' : 'months'}`);
  if (days > 0 && years === 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);

  if (parts.length === 0) return 'Today';
  return `${parts.join(', ')} ago`;
}

// ============================================================================
// Quick-Fill Accessory / Consumable Chip Note Helpers
// ============================================================================

export function isQuickFillPresetSelected(notes: string, preset: string): boolean {
  const lowerPreset = preset.trim().toLowerCase();
  if (!lowerPreset) return false;
  const segments = notes
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (segments.includes(lowerPreset)) return true;
  return notes.toLowerCase().includes(lowerPreset);
}

/**
 * Toggles a quick-fill preset chip cleanly in/out of `notes` without disturbing
 * custom text typed manually by the user.
 */
export function toggleQuickFillPresetInNotes(notes: string, preset: string): string {
  const cleanPreset = preset.trim();
  if (!cleanPreset) return notes;
  const lowerPreset = cleanPreset.toLowerCase();

  const segments = notes
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const exactIdx = segments.findIndex((s) => s.toLowerCase() === lowerPreset);
  if (exactIdx !== -1) {
    const remaining = segments.filter((_, idx) => idx !== exactIdx);
    return remaining.join(', ');
  }

  // Fallback: if preset appears inline inside a segment, strip only the matched substring cleanly
  if (notes.toLowerCase().includes(lowerPreset)) {
    const escaped = cleanPreset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stripped = notes
      .replace(new RegExp(`(?:,\\s*)?${escaped}(?:\\s*,)?`, 'ig'), (match, offset, full) => {
        const startsComma = /^\s*,/.test(match);
        const endsComma = /,\s*$/.test(match);
        const before = full.slice(0, offset).trim();
        const after = full.slice(offset + match.length).trim();
        if (startsComma && endsComma && before && after) return ', ';
        return '';
      })
      .replace(/\s*,\s*,\s*/g, ', ')
      .replace(/^\s*,\s*|\s*,\s*$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return stripped;
  }

  if (segments.length === 0) return cleanPreset;
  return [...segments, cleanPreset].join(', ');
}

/**
 * Removes all selected quick-fill presets from `notes` while preserving any
 * custom text manually typed by the user.
 */
export function clearQuickFillPresetsFromNotes(
  notes: string,
  presets: readonly string[]
): string {
  let next = notes;
  for (const preset of presets) {
    if (isQuickFillPresetSelected(next, preset)) {
      next = toggleQuickFillPresetInNotes(next, preset);
    }
  }
  return next;
}
