import {
  CATEGORY_META,
  TRIP_CATEGORY_META,
  US_GALLON_TO_LITRES,
  resolveMaintenanceTriggerMode,
  type CategoryBreakdownItem,
  type CumulativeCostPerKmPoint,
  type CurrencyCode,
  type DashboardFilters,
  type Expense,
  type ExpenseBatchRowPatch,
  type ExpenseBulkEditPatch,
  type ExpenseReviewFlag,
  type ExpenseType,
  type FuelAnomaly,
  type FuelEconomyPoint,
  type FuelGrade,
  type FuelPricePeriodSummary,
  type FuelPricePoint,
  type FuelPriceTimePeriod,
  type KpiSummary,
  type MaintenanceAlertItem,
  type MaintenanceAlertStatus,
  type MaintenancePlanItem,
  type MaintenancePlanItemStatus,
  type MonthlyCostPoint,
  type SuggestedTrip,
  type SyncStatus,
  type TireEvent,
  type TireSet,
  type TireSetComputedStats,
  type TrailerMileageSummary,
  type Trip,
  type TripSummaryStats,
  type TripWaypoint,
  type Vehicle,
  type VehicleComparisonRow,
  type VehicleMileageBreakdown,
  type VehicleScope,
  type VolumeUnit,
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

export function lPer100KmToMpgUs(lPer100Km: number): number {
  if (!Number.isFinite(lPer100Km) || lPer100Km <= 0) return 0;
  return Number((235.214583 / lPer100Km).toFixed(1));
}

export function getEffectivePricePerLitre(
  exp: Pick<Expense, 'pricePerLitre' | 'pumpDiscountPerLitre' | 'totalCost' | 'litres'>
): number | null {
  const discount =
    typeof exp.pumpDiscountPerLitre === 'number' && exp.pumpDiscountPerLitre > 0
      ? exp.pumpDiscountPerLitre
      : 0;
  if (typeof exp.pricePerLitre === 'number' && exp.pricePerLitre > 0) {
    return Math.max(0, Number((exp.pricePerLitre - discount).toFixed(4)));
  }
  if (typeof exp.litres === 'number' && exp.litres > 0 && exp.totalCost >= 0) {
    return Number((exp.totalCost / exp.litres).toFixed(4));
  }
  return null;
}

/**
 * Converts a canonical CAD $/L pump discount into the equivalent discount per unit
 * of the user's current input volume unit and currency.
 */
export function getPumpDiscountInInputUnit(
  discountPerLitreCad: number,
  volumeUnit: VolumeUnit = 'L',
  currency: CurrencyCode = 'CAD',
  exchangeRateToCad = 1
): number {
  if (!Number.isFinite(discountPerLitreCad) || discountPerLitreCad <= 0) return 0;
  const litresPerUnit = volumeUnit === 'gal' ? US_GALLON_TO_LITRES : 1;
  const fx =
    currency === 'USD' && Number.isFinite(exchangeRateToCad) && exchangeRateToCad > 0
      ? exchangeRateToCad
      : 1;
  return (discountPerLitreCad * litresPerUnit) / fx;
}

export interface FuelTriFieldInput {
  litres: string;
  pricePerLitre: string;
  totalCost: string;
  pumpDiscountPerLitre: string;
  volumeUnit: VolumeUnit;
  currency: CurrencyCode;
  exchangeRateToCad: string;
  target: 'litres' | 'pricePerLitre' | 'totalCost';
}

export interface FuelTriFieldResult {
  litres: string;
  pricePerLitre: string;
  totalCost: string;
}

/**
 * Computes the target field among Volume, posted Price/unit, and net Total Amount paid
 * while applying any optional per-litre CAD pump discount to the net total paid.
 */
export function calculateFuelTriFields(input: FuelTriFieldInput): FuelTriFieldResult {
  const {
    litres,
    pricePerLitre,
    totalCost,
    pumpDiscountPerLitre,
    volumeUnit,
    currency,
    exchangeRateToCad,
    target,
  } = input;

  const lNum = parseFloat(litres);
  const pNum = parseFloat(pricePerLitre);
  const tNum = parseFloat(totalCost);
  const dNum = parseFloat(pumpDiscountPerLitre);
  const fxNum = parseFloat(exchangeRateToCad);

  const discountInInputUnit = getPumpDiscountInInputUnit(
    Number.isFinite(dNum) && dNum > 0 ? dNum : 0,
    volumeUnit,
    currency,
    Number.isFinite(fxNum) && fxNum > 0 ? fxNum : 1.38
  );

  if (
    target === 'totalCost' &&
    Number.isFinite(lNum) &&
    Number.isFinite(pNum) &&
    lNum >= 0 &&
    pNum >= 0
  ) {
    const netUnitPrice = Math.max(0, pNum - discountInInputUnit);
    return { litres, pricePerLitre, totalCost: (lNum * netUnitPrice).toFixed(2) };
  }

  if (
    target === 'pricePerLitre' &&
    Number.isFinite(tNum) &&
    Number.isFinite(lNum) &&
    lNum > 0 &&
    tNum >= 0
  ) {
    return {
      litres,
      pricePerLitre: (tNum / lNum + discountInInputUnit).toFixed(3),
      totalCost,
    };
  }

  if (
    target === 'litres' &&
    Number.isFinite(tNum) &&
    Number.isFinite(pNum) &&
    tNum >= 0
  ) {
    const netUnitPrice = Math.max(0, pNum - discountInInputUnit);
    if (netUnitPrice > 0) {
      return { litres: (tNum / netUnitPrice).toFixed(3), pricePerLitre, totalCost };
    }
  }

  return { litres, pricePerLitre, totalCost };
}

export function parseTripWaypoints(waypointsJson?: string): TripWaypoint[] {
  if (!waypointsJson) return [];
  try {
    const parsed = JSON.parse(waypointsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((wp): wp is Record<string, unknown> => Boolean(wp && typeof wp === 'object'))
      .map((wp, idx) => ({
        id: typeof wp.id === 'string' && wp.id ? wp.id : `wp-${idx + 1}`,
        name: String(wp.name || `Stop ${idx + 1}`),
        ...(typeof wp.lat === 'number' && Number.isFinite(wp.lat) ? { lat: wp.lat } : {}),
        ...(typeof wp.lng === 'number' && Number.isFinite(wp.lng) ? { lng: wp.lng } : {}),
        ...(typeof wp.date === 'string' && wp.date ? { date: wp.date } : {}),
        ...(typeof wp.odometer === 'number' && Number.isFinite(wp.odometer)
          ? { odometer: wp.odometer }
          : {}),
        ...(typeof wp.notes === 'string' && wp.notes ? { notes: wp.notes } : {}),
      }));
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

function parseUtcDateMs(isoDate: string): number | null {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function compareExpensesAsc(a: Expense, b: Expense): number {
  const dateCmp = a.date.localeCompare(b.date);
  if (dateCmp !== 0) return dateCmp;
  const timeCmp = (a.time || '').localeCompare(b.time || '');
  if (timeCmp !== 0) return timeCmp;
  return a.odometer - b.odometer;
}

function computeMedian(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

/**
 * Estimates a missing odometer reading for an expense using surrounding real
 * (`!odometerEstimated && odometer > 0`) readings for the same vehicle:
 * - If both preceding and following real readings exist:
 *   - With `targetLitres > 0`, estimates from fuel volume (proportionally splitting the span
 *     by litres when the next entry is also fuel, or using `vehicleMedianLPer100Km || 15`),
 *     clamped strictly between `prevOdometer + 1` and `nextOdometer - 1`.
 *   - Otherwise falls back to date-based linear interpolation between neighbors.
 * - If only a preceding real reading exists and `targetLitres > 0`, extrapolates forward
 *   using `vehicleMedianLPer100Km || 15`.
 */
export function estimateMissingOdometer(
  targetDate: string,
  targetLitres: number | undefined | null,
  vehicleExpenses: Expense[],
  vehicleMedianLPer100Km?: number | null
): number | null {
  const realReadings = vehicleExpenses
    .filter((e) => !e.deletedAt && !e.odometerEstimated && e.odometer > 0)
    .sort(compareExpensesAsc);

  if (realReadings.length === 0) return null;

  let prev: Expense | null = null;
  let next: Expense | null = null;
  for (const entry of realReadings) {
    if (entry.date <= targetDate) {
      prev = entry;
    } else {
      next = entry;
      break;
    }
  }

  const consumption =
    typeof vehicleMedianLPer100Km === 'number' &&
    Number.isFinite(vehicleMedianLPer100Km) &&
    vehicleMedianLPer100Km > 0
      ? vehicleMedianLPer100Km
      : 15;
  const litres =
    typeof targetLitres === 'number' && Number.isFinite(targetLitres) && targetLitres > 0
      ? targetLitres
      : 0;

  if (prev && next && next.odometer > prev.odometer) {
    const span = next.odometer - prev.odometer;
    if (span <= 1) return prev.odometer;

    let rawEstimate: number;
    if (litres > 0) {
      if (next.type === 'fuel' && typeof next.litres === 'number' && next.litres > 0) {
        rawEstimate = prev.odometer + Math.round(span * (litres / (litres + next.litres)));
      } else {
        rawEstimate = prev.odometer + Math.round((litres / consumption) * 100);
      }
    } else {
      const prevMs = parseUtcDateMs(prev.date);
      const nextMs = parseUtcDateMs(next.date);
      const targetMs = parseUtcDateMs(targetDate);
      if (prevMs !== null && nextMs !== null && targetMs !== null && nextMs > prevMs) {
        const ratio = Math.min(1, Math.max(0, (targetMs - prevMs) / (nextMs - prevMs)));
        rawEstimate = prev.odometer + Math.round(span * ratio);
      } else {
        rawEstimate = Math.round((prev.odometer + next.odometer) / 2);
      }
    }

    return Math.min(next.odometer - 1, Math.max(prev.odometer + 1, rawEstimate));
  }

  if (prev && litres > 0) {
    return prev.odometer + Math.max(1, Math.round((litres / consumption) * 100));
  }

  if (!prev && next && litres > 0) {
    const est = next.odometer - Math.max(1, Math.round((litres / consumption) * 100));
    return est > 0 ? est : null;
  }

  return null;
}

/**
 * Computes a vehicle's median L/100km across valid full-tank intervals
 * (excluding estimated-odometer legs) for missing-odometer estimation.
 */
export function getVehicleMedianLPer100Km(
  allExpenses: Expense[],
  vehicles: Vehicle[],
  vehicleId: string
): number | null {
  if (!vehicleId) return null;
  const scoped = allExpenses.filter((e) => !e.deletedAt && e.vehicleId === vehicleId);
  const points = calculateFuelEconomySeries(scoped, vehicles);
  return computeMedian(points.map((p) => p.lPer100Km));
}

const HARD_MIN_PRICE_PER_LITRE = 0.4;
const HARD_MAX_PRICE_PER_LITRE = 3.5;

/**
 * Dynamic runtime anomaly & suspicious transaction detector across a household's ledger:
 * - Fuel Economy Outliers (`l100km_low` / `l100km_high`, separate towing vs. unladen medians when >= 5 towing fills)
 * - Unit Price Outliers (`price_low` / `price_high`, ±30% vs. 10-nearest rolling median + hard $0.40–$3.50/L bounds)
 * - Estimated Odometer (`odometer_estimated`)
 * - Tank Capacity (`over_tank_capacity`), Zero Volume (`zero_volume`), and Odometer Regression (`odometer_regression`)
 */
export function detectFuelAnomalies(
  expenses: Expense[],
  vehicles: Vehicle[]
): Map<string, FuelAnomaly[]> {
  const anomalyMap = new Map<string, FuelAnomaly[]>();
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));

  const pushAnomaly = (expenseId: string, anomaly: FuelAnomaly) => {
    const list = anomalyMap.get(expenseId) || [];
    list.push(anomaly);
    anomalyMap.set(expenseId, list);
  };

  // Group non-deleted expenses by vehicle
  const byVehicle = new Map<string, Expense[]>();
  for (const exp of expenses) {
    if (exp.deletedAt) continue;
    const list = byVehicle.get(exp.vehicleId) || [];
    list.push(exp);
    byVehicle.set(exp.vehicleId, list);
  }

  for (const [vehicleId, vExpenses] of byVehicle.entries()) {
    const vehicle = vehicleMap.get(vehicleId);

    // 1. Estimated odometer, zero volume, and over-tank-capacity checks
    for (const exp of vExpenses) {
      if (exp.odometerEstimated === true) {
        const reason = 'Odometer reading is estimated — verify or enter actual reading';
        pushAnomaly(exp.id, {
          code: 'odometer_estimated',
          severity: 'warning',
          label: 'Est. odometer',
          reason,
          detail: reason,
        });
      }

      if (exp.type === 'fuel') {
        if (exp.isDraft === true) {
          const reason = 'Draft receipt — add volume and cost to complete';
          pushAnomaly(exp.id, {
            code: 'draft_receipt',
            severity: 'warning',
            label: 'Draft',
            reason,
            detail: reason,
          });
        } else if (!exp.litres || exp.litres <= 0) {
          const reason = 'Fuel volume must be greater than 0 L to calculate fuel economy.';
          pushAnomaly(exp.id, {
            code: 'zero_volume',
            severity: 'error',
            label: 'Missing volume',
            reason,
            detail: reason,
          });
        } else if (
          vehicle?.fuelTankCapacityLitres &&
          vehicle.fuelTankCapacityLitres > 0 &&
          exp.litres > vehicle.fuelTankCapacityLitres * 1.05
        ) {
          const reason = `${exp.litres.toFixed(1)} L exceeds ${vehicle.name} tank capacity (${vehicle.fuelTankCapacityLitres} L + 5% tolerance).`;
          pushAnomaly(exp.id, {
            code: 'over_tank_capacity',
            severity: 'warning',
            label: 'Over tank cap',
            reason,
            detail: reason,
          });
        }
      }
    }

    // 2. Chronological odometer regression check (grouped by exact date+time slot)
    const odoEntries = vExpenses
      .filter((e) => e.odometer > 0)
      .sort((a, b) => {
        const dCmp = a.date.localeCompare(b.date);
        if (dCmp !== 0) return dCmp;
        return (a.time || '').localeCompare(b.time || '');
      });

    let maxEarlierOdo = 0;
    let slotIdx = 0;
    while (slotIdx < odoEntries.length) {
      const slotDate = odoEntries[slotIdx].date;
      const slotTime = odoEntries[slotIdx].time || '';
      let slotEnd = slotIdx;
      while (
        slotEnd < odoEntries.length &&
        odoEntries[slotEnd].date === slotDate &&
        (odoEntries[slotEnd].time || '') === slotTime
      ) {
        slotEnd += 1;
      }

      let slotMax = maxEarlierOdo;
      for (let k = slotIdx; k < slotEnd; k += 1) {
        const exp = odoEntries[k];
        if (maxEarlierOdo > exp.odometer) {
          const reason = `Odometer ${formatNumber(exp.odometer)} km is lower than earlier logged ${formatNumber(maxEarlierOdo)} km.`;
          pushAnomaly(exp.id, {
            code: 'odometer_regression',
            severity: 'warning',
            label: 'Odometer drop',
            reason,
            detail: reason,
          });
        }
        if (exp.odometer > slotMax) slotMax = exp.odometer;
      }
      maxEarlierOdo = slotMax;
      slotIdx = slotEnd;
    }

    // 3. Unit Price Outlier check (`price_low` / `price_high`)
    interface PricedFuelEntry {
      exp: Expense;
      netPpl: number;
      dateMs: number;
    }
    const pricedEntries: PricedFuelEntry[] = vExpenses
      .filter((e) => e.type === 'fuel' && e.isDraft !== true)
      .sort(compareExpensesAsc)
      .map((exp) => {
        const netPpl =
          getEffectivePricePerLitre(exp) ??
          (typeof exp.litres === 'number' && exp.litres > 0 && exp.totalCost > 0
            ? exp.totalCost / exp.litres
            : null);
        return {
          exp,
          netPpl: netPpl !== null && Number.isFinite(netPpl) && netPpl > 0 ? netPpl : 0,
          dateMs: parseUtcDateMs(exp.date) ?? 0,
        };
      })
      .filter((item) => item.netPpl > 0);

    for (let i = 0; i < pricedEntries.length; i += 1) {
      const current = pricedEntries[i];
      if (current.netPpl < HARD_MIN_PRICE_PER_LITRE) {
        const reason = `$${current.netPpl.toFixed(3)}/L is below sanity bound ($${HARD_MIN_PRICE_PER_LITRE.toFixed(2)}/L) — check total cost, volume, or decimal typo`;
        pushAnomaly(current.exp.id, {
          code: 'price_low',
          severity: 'error',
          label: 'Low $/L',
          reason,
          detail: reason,
        });
        continue;
      }
      if (current.netPpl > HARD_MAX_PRICE_PER_LITRE) {
        const reason = `$${current.netPpl.toFixed(3)}/L exceeds sanity bound ($${HARD_MAX_PRICE_PER_LITRE.toFixed(2)}/L) — check gal/L unit mismatch or decimal typo`;
        pushAnomaly(current.exp.id, {
          code: 'price_high',
          severity: 'error',
          label: 'High $/L',
          reason,
          detail: reason,
        });
        continue;
      }

      // Need at least 3 peer fuel entries to evaluate rolling median ±30%
      if (pricedEntries.length < 4) continue;

      const peers = pricedEntries
        .map((candidate, idx) => ({
          idx,
          netPpl: candidate.netPpl,
          timeDiff: Math.abs(candidate.dateMs - current.dateMs),
          indexDiff: Math.abs(idx - i),
        }))
        .filter((p) => p.idx !== i)
        .sort((a, b) => a.timeDiff - b.timeDiff || a.indexDiff - b.indexDiff)
        .slice(0, 10);

      const rollingMedian = computeMedian(peers.map((p) => p.netPpl));
      if (!rollingMedian || rollingMedian <= 0) continue;

      const baselineLabel = peers.length >= 10 ? 'rolling median' : 'lifetime median';
      if (current.netPpl < rollingMedian * 0.7) {
        const pct = Math.round((1 - current.netPpl / rollingMedian) * 100);
        const reason = `$${current.netPpl.toFixed(3)}/L is ${pct}% below ${baselineLabel} ($${rollingMedian.toFixed(3)}/L) — check total cost, volume, or currency`;
        pushAnomaly(current.exp.id, {
          code: 'price_low',
          severity: 'warning',
          label: 'Low $/L',
          reason,
          detail: reason,
        });
      } else if (current.netPpl > rollingMedian * 1.3) {
        const pct = Math.round((current.netPpl / rollingMedian - 1) * 100);
        const reason = `$${current.netPpl.toFixed(3)}/L is ${pct}% above ${baselineLabel} ($${rollingMedian.toFixed(3)}/L) — check gal/L unit mismatch, currency, or typo`;
        pushAnomaly(current.exp.id, {
          code: 'price_high',
          severity: 'warning',
          label: 'High $/L',
          reason,
          detail: reason,
        });
      }
    }

    // 4. Fuel Economy Outlier check (`l100km_low` / `l100km_high`)
    // Include isDraft entries in the chronological chain so they break L/100km spans cleanly
    const fuelLogs = vExpenses
      .filter(
        (e) =>
          e.type === 'fuel' &&
          (e.isDraft === true || (Boolean(e.litres && e.litres > 0) && e.odometer > 0))
      )
      .sort((a, b) => {
        if (a.odometer > 0 && b.odometer > 0 && a.odometer !== b.odometer) {
          return a.odometer - b.odometer;
        }
        const dateCmp = a.date.localeCompare(b.date);
        if (dateCmp !== 0) return dateCmp;
        return (a.time || '').localeCompare(b.time || '');
      });

    const firstNonDraftFuel = fuelLogs.find((e) => e.isDraft !== true && e.odometer > 0);
    const hasExplicitBaseline =
      Boolean(vehicle?.initialOdometerDate) &&
      typeof vehicle?.initialOdometer === 'number' &&
      vehicle.initialOdometer >= 0 &&
      Boolean(firstNonDraftFuel) &&
      firstNonDraftFuel!.date >= (vehicle?.initialOdometerDate || '') &&
      firstNonDraftFuel!.odometer > (vehicle?.initialOdometer ?? 0);

    let lastFullOdometer: number | null = hasExplicitBaseline ? vehicle!.initialOdometer : null;
    let lastFullEstimated = false;
    let accumulatedLitres = 0;
    let accumulatedTowing = false;

    interface ValidInterval {
      expenseId: string;
      lPer100Km: number;
      isTowing: boolean;
    }
    const validIntervals: ValidInterval[] = [];

    for (const entry of fuelLogs) {
      // Draft fuel entries break the chain and clear the anchor so both this row and the next fill-up skip L/100km
      if (entry.isDraft === true) {
        lastFullOdometer = null;
        lastFullEstimated = false;
        accumulatedLitres = 0;
        accumulatedTowing = false;
        continue;
      }

      const isFull = entry.isFullTank !== false;
      const litres = entry.litres || 0;

      if (entry.missedFillUp) {
        lastFullOdometer = isFull ? entry.odometer : null;
        lastFullEstimated = isFull ? Boolean(entry.odometerEstimated) : false;
        accumulatedLitres = 0;
        accumulatedTowing = false;
        continue;
      }

      if (lastFullOdometer === null) {
        if (isFull) {
          lastFullOdometer = entry.odometer;
          lastFullEstimated = Boolean(entry.odometerEstimated);
          accumulatedLitres = 0;
          accumulatedTowing = false;
        }
        continue;
      }

      if (!isFull) {
        accumulatedLitres += litres;
        if (entry.towing) accumulatedTowing = true;
        continue;
      }

      const distanceKm = entry.odometer - lastFullOdometer;
      const totalLitres = accumulatedLitres + litres;
      const isTowing = Boolean(entry.towing || accumulatedTowing);

      if (!lastFullEstimated && !entry.odometerEstimated && distanceKm > 5 && totalLitres > 0) {
        const lPer100Km = (totalLitres / distanceKm) * 100;
        if (Number.isFinite(lPer100Km) && lPer100Km > 0) {
          validIntervals.push({
            expenseId: entry.id,
            lPer100Km,
            isTowing,
          });
        }
      }

      lastFullOdometer = entry.odometer;
      lastFullEstimated = Boolean(entry.odometerEstimated);
      accumulatedLitres = 0;
      accumulatedTowing = false;
    }

    if (validIntervals.length >= 5) {
      const overallMedian = computeMedian(validIntervals.map((iv) => iv.lPer100Km));
      if (overallMedian && overallMedian > 0) {
        const towingIntervals = validIntervals.filter((iv) => iv.isTowing);
        const unladenIntervals = validIntervals.filter((iv) => !iv.isTowing);
        const useSeparateTowing = towingIntervals.length >= 5;
        const towingMedian = useSeparateTowing
          ? computeMedian(towingIntervals.map((iv) => iv.lPer100Km)) || overallMedian
          : overallMedian;
        const unladenMedian =
          useSeparateTowing && unladenIntervals.length >= 5
            ? computeMedian(unladenIntervals.map((iv) => iv.lPer100Km)) || overallMedian
            : overallMedian;

        for (const iv of validIntervals) {
          const baselineMedian = iv.isTowing ? towingMedian : unladenMedian;
          const scopeLabel = useSeparateTowing
            ? iv.isTowing
              ? 'towing'
              : 'unladen'
            : 'lifetime';

          if (iv.lPer100Km < baselineMedian * 0.65) {
            const pct = Math.round((1 - iv.lPer100Km / baselineMedian) * 100);
            const reason = `${iv.lPer100Km.toFixed(2)} L/100km is ${pct}% below ${scopeLabel} median (${baselineMedian.toFixed(2)}) — check for missed fill-up, partial tank, or gal/L unit mismatch`;
            pushAnomaly(iv.expenseId, {
              code: 'l100km_low',
              severity: iv.lPer100Km < baselineMedian * 0.45 ? 'error' : 'warning',
              label: 'Low L/100km',
              reason,
              detail: reason,
            });
          } else if (iv.lPer100Km > baselineMedian * 1.45) {
            const pct = Math.round((iv.lPer100Km / baselineMedian - 1) * 100);
            const reason = `${iv.lPer100Km.toFixed(2)} L/100km is ${pct}% above ${scopeLabel} median (${baselineMedian.toFixed(2)}) — check for missed fill-up, partial tank, or gal/L unit mismatch`;
            pushAnomaly(iv.expenseId, {
              code: 'l100km_high',
              severity: iv.lPer100Km > baselineMedian * 2.0 ? 'error' : 'warning',
              label: 'High L/100km',
              reason,
              detail: reason,
            });
          }
        }
      }
    }
  }

  return anomalyMap;
}

/**
 * Validates an expense against dynamic fuel anomaly rules, tank capacity (+5% tolerance),
 * estimated odometer status, and chronological odometer ordering for Ledger "Review" badges.
 */
export function getExpenseReviewFlags(
  exp: Expense,
  allExpenses: Expense[],
  vehicles: Vehicle[]
): ExpenseReviewFlag[] {
  const hasTarget = allExpenses.some((e) => e.id === exp.id);
  const pool = hasTarget ? allExpenses : [...allExpenses, exp];
  return detectFuelAnomalies(pool, vehicles).get(exp.id) || [];
}

/**
 * Dynamic full-tank fuel economy math:
 * - Sorts each vehicle's fuel logs chronologically.
 * - Rolls partial fill-ups (`isFullTank === false`) forward until the next full tank.
 * - Respects `missedFillUp === true`: skips computing a distorted economy point, discards
 *   unclosed prior partials, and resets the baseline anchor on this fill-up's odometer.
 * - Excludes legs whose start or end odometer has `odometerEstimated === true`.
 * - Tracks Towing and Off-Road segments separately so paved unladen L/100km stays pure.
 */
export function calculateFuelEconomySeries(
  allExpenses: Expense[],
  vehicles: Vehicle[],
  dateBounds?: { start: string | null; end: string | null }
): FuelEconomyPoint[] {
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));
  const fuelByVehicle = new Map<string, Expense[]>();

  for (const exp of allExpenses) {
    if (exp.deletedAt) continue;
    if (exp.type !== 'fuel') continue;
    // Keep isDraft entries in the sequence so they break L/100km chains cleanly
    if (exp.isDraft !== true && (!exp.litres || exp.litres <= 0 || exp.odometer <= 0)) continue;
    const list = fuelByVehicle.get(exp.vehicleId) || [];
    list.push(exp);
    fuelByVehicle.set(exp.vehicleId, list);
  }

  const points: FuelEconomyPoint[] = [];

  for (const [vehicleId, fuelLogs] of fuelByVehicle.entries()) {
    const vehicle = vehicleMap.get(vehicleId);
    const sorted = [...fuelLogs].sort((a, b) => {
      if (a.odometer > 0 && b.odometer > 0 && a.odometer !== b.odometer) {
        return a.odometer - b.odometer;
      }
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return (a.time || '').localeCompare(b.time || '');
    });

    const firstNonDraft = sorted.find((e) => e.isDraft !== true && e.odometer > 0);
    const hasExplicitBaseline =
      Boolean(vehicle?.initialOdometerDate) &&
      typeof vehicle?.initialOdometer === 'number' &&
      vehicle.initialOdometer >= 0 &&
      Boolean(firstNonDraft) &&
      firstNonDraft!.date >= (vehicle?.initialOdometerDate || '') &&
      firstNonDraft!.odometer > (vehicle?.initialOdometer ?? 0);

    let lastFullOdometer: number | null = hasExplicitBaseline
      ? vehicle!.initialOdometer
      : null;
    let lastFullEstimated = false;
    let accumulatedLitres = 0;
    let accumulatedPartials = false;
    let accumulatedTowing = false;
    let accumulatedOffRoad = false;

    for (const entry of sorted) {
      // Draft fuel-up: break chain completely so both this entry and the immediately following fill-up skip L/100km
      if (entry.isDraft === true) {
        lastFullOdometer = null;
        lastFullEstimated = false;
        accumulatedLitres = 0;
        accumulatedPartials = false;
        accumulatedTowing = false;
        accumulatedOffRoad = false;
        continue;
      }

      const isFull = entry.isFullTank !== false;
      const litres = entry.litres || 0;

      // Missed previous fill-up: discard pending partials, skip interval, reset baseline anchor
      if (entry.missedFillUp) {
        lastFullOdometer = isFull ? entry.odometer : null;
        lastFullEstimated = isFull ? Boolean(entry.odometerEstimated) : false;
        accumulatedLitres = 0;
        accumulatedPartials = false;
        accumulatedTowing = false;
        accumulatedOffRoad = false;
        continue;
      }

      if (lastFullOdometer === null) {
        if (isFull) {
          lastFullOdometer = entry.odometer;
          lastFullEstimated = Boolean(entry.odometerEstimated);
          accumulatedLitres = 0;
          accumulatedPartials = false;
          accumulatedTowing = false;
          accumulatedOffRoad = false;
        }
        continue;
      }

      if (!isFull) {
        accumulatedLitres += litres;
        accumulatedPartials = true;
        if (entry.towing) accumulatedTowing = true;
        if (entry.isOffRoad) accumulatedOffRoad = true;
        continue;
      }

      const distanceKm = entry.odometer - lastFullOdometer;
      const totalLitres = accumulatedLitres + litres;
      const isTowing = Boolean(entry.towing || accumulatedTowing);
      const isOffRoad = Boolean(entry.isOffRoad || accumulatedOffRoad);

      // Exclude legs whose start or end odometer is estimated from per-tank L/100km
      if (!lastFullEstimated && !entry.odometerEstimated && distanceKm > 5 && totalLitres > 0) {
        const lPer100Km = (totalLitres / distanceKm) * 100;
        if (lPer100Km >= 2 && lPer100Km <= 60) {
          const inDateBounds =
            (!dateBounds?.start || entry.date >= dateBounds.start) &&
            (!dateBounds?.end || entry.date <= dateBounds.end);

          if (inDateBounds) {
            const grossPpl =
              entry.pricePerLitre && entry.pricePerLitre > 0
                ? entry.pricePerLitre
                : Number((entry.totalCost / litres).toFixed(4));
            const effPpl = getEffectivePricePerLitre(entry) ?? grossPpl;
            points.push({
              expenseId: entry.id,
              vehicleId,
              vehicleName: vehicle?.name || 'Unknown Vehicle',
              date: entry.date,
              time: entry.time,
              odometer: entry.odometer,
              distanceKm,
              litresUsed: totalLitres,
              lPer100Km: Number(lPer100Km.toFixed(2)),
              mpgUs: lPer100KmToMpgUs(lPer100Km),
              towing: isTowing,
              isOffRoad,
              hadPartialFillUps: accumulatedPartials,
              costPerLitre: Number(grossPpl.toFixed(3)),
              effectivePricePerLitre: Number(effPpl.toFixed(3)),
            });
          }
        }
      }

      lastFullOdometer = entry.odometer;
      lastFullEstimated = Boolean(entry.odometerEstimated);
      accumulatedLitres = 0;
      accumulatedPartials = false;
      accumulatedTowing = false;
      accumulatedOffRoad = false;
    }
  }

  return points.sort((a, b) => {
    const dCmp = a.date.localeCompare(b.date);
    if (dCmp !== 0) return dCmp;
    const tCmp = (a.time || '').localeCompare(b.time || '');
    if (tCmp !== 0) return tCmp;
    return a.odometer - b.odometer;
  });
}

function isBaselineInBounds(
  vehicle: Vehicle | undefined,
  dateBounds?: { start: string | null; end: string | null }
): boolean {
  if (!vehicle?.initialOdometerDate) return false;
  if (dateBounds?.start && vehicle.initialOdometerDate < dateBounds.start) return false;
  if (dateBounds?.end && vehicle.initialOdometerDate > dateBounds.end) return false;
  return true;
}

function computeDistanceForVehicle(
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

export function calculateKpis(
  filteredExpenses: Expense[],
  allExpenses: Expense[],
  vehicles: Vehicle[],
  filters: DashboardFilters
): KpiSummary {
  const dateBounds = getDateRangeBounds(filters.dateRange, filters.specificYear);
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));
  const scopedAllExpenses =
    filters.vehicleScope !== 'all' && filters.vehicleScope !== 'compare'
      ? allExpenses.filter((e) => e.vehicleId === filters.vehicleScope)
      : allExpenses;

  const economyPoints = calculateFuelEconomySeries(scopedAllExpenses, vehicles, dateBounds);

  let fuelSpend = 0;
  let maintenanceSpend = 0;
  let insuranceSpend = 0;
  let operatingSpend = 0;
  let totalLitres = 0;
  let fillUpCount = 0;
  let weightedEffPplNum = 0;
  let weightedEffPplDen = 0;

  const byVehicle = new Map<string, Expense[]>();
  const dateTimestamps: number[] = [];

  for (const exp of filteredExpenses) {
    if (exp.type === 'fuel') {
      if (exp.isDraft === true) {
        continue;
      }
      fuelSpend += exp.totalCost;
      fillUpCount += 1;
      if (typeof exp.litres === 'number' && exp.litres > 0) {
        totalLitres += exp.litres;
        const effPpl = getEffectivePricePerLitre(exp);
        if (effPpl !== null) {
          weightedEffPplNum += effPpl * exp.litres;
          weightedEffPplDen += exp.litres;
        }
      }
    } else if (exp.type === 'maintenance') {
      maintenanceSpend += exp.totalCost;
    } else if (exp.type === 'insurance') {
      insuranceSpend += exp.totalCost;
    } else {
      operatingSpend += exp.totalCost;
    }

    const list = byVehicle.get(exp.vehicleId) || [];
    list.push(exp);
    byVehicle.set(exp.vehicleId, list);

    const ts = parseUtcDateMs(exp.date);
    if (ts !== null) dateTimestamps.push(ts);
  }

  const totalSpend = fuelSpend + maintenanceSpend + insuranceSpend + operatingSpend;

  let totalDistanceKm = 0;
  for (const [vehicleId, list] of byVehicle.entries()) {
    const vehicle = vehicleMap.get(vehicleId);
    totalDistanceKm += computeDistanceForVehicle(list, vehicle, dateBounds);
    if (vehicle && isBaselineInBounds(vehicle, dateBounds) && vehicle.initialOdometerDate) {
      const baseTs = parseUtcDateMs(vehicle.initialOdometerDate);
      if (baseTs !== null) dateTimestamps.push(baseTs);
    }
  }

  let trackedDays = 0;
  if (dateTimestamps.length >= 2) {
    const minTs = Math.min(...dateTimestamps);
    const maxTs = Math.max(...dateTimestamps);
    trackedDays = Math.max(0, Math.round((maxTs - minTs) / 86_400_000));
  }

  const weightedAvg = (pts: FuelEconomyPoint[]): number | null => {
    if (pts.length === 0) return null;
    const dist = pts.reduce((acc, p) => acc + p.distanceKm, 0);
    const litres = pts.reduce((acc, p) => acc + p.litresUsed, 0);
    if (dist <= 0) return null;
    return Number(((litres / dist) * 100).toFixed(2));
  };

  // Separate paved unladen, towing, and off-road economy
  const unloadedPts = economyPoints.filter((p) => !p.towing && !p.isOffRoad);
  const towingPts = economyPoints.filter((p) => p.towing);
  const offRoadPts = economyPoints.filter((p) => p.isOffRoad && !p.towing);

  const avgLPer100Km = weightedAvg(economyPoints);
  const avgMpgUs = avgLPer100Km !== null ? lPer100KmToMpgUs(avgLPer100Km) : null;
  const avgEffectivePricePerLitre =
    weightedEffPplDen > 0 ? Number((weightedEffPplNum / weightedEffPplDen).toFixed(3)) : null;

  const unloadedLPer100Km = weightedAvg(unloadedPts);
  const unloadedMinLPer100Km =
    unloadedPts.length > 0 ? Math.min(...unloadedPts.map((p) => p.lPer100Km)) : null;
  const unloadedMaxLPer100Km =
    unloadedPts.length > 0 ? Math.max(...unloadedPts.map((p) => p.lPer100Km)) : null;

  const towingLPer100Km = weightedAvg(towingPts);
  const towingMinLPer100Km =
    towingPts.length > 0 ? Math.min(...towingPts.map((p) => p.lPer100Km)) : null;
  const towingMaxLPer100Km =
    towingPts.length > 0 ? Math.max(...towingPts.map((p) => p.lPer100Km)) : null;

  const offRoadLPer100Km = weightedAvg(offRoadPts);
  const offRoadMinLPer100Km =
    offRoadPts.length > 0 ? Math.min(...offRoadPts.map((p) => p.lPer100Km)) : null;
  const offRoadMaxLPer100Km =
    offRoadPts.length > 0 ? Math.max(...offRoadPts.map((p) => p.lPer100Km)) : null;

  const fuelCostPerKm = totalDistanceKm > 0 ? fuelSpend / totalDistanceKm : null;
  const totalCostPerKm = totalDistanceKm > 0 ? totalSpend / totalDistanceKm : null;
  const avgCostPerFillUp = fillUpCount > 0 ? fuelSpend / fillUpCount : null;
  const fuelCostPerDay = trackedDays > 0 && fuelSpend > 0 ? fuelSpend / trackedDays : null;
  const kmPerDay = trackedDays > 0 && totalDistanceKm > 0 ? totalDistanceKm / trackedDays : null;

  return {
    totalSpend,
    fuelSpend,
    maintenanceSpend,
    insuranceSpend,
    operatingSpend,
    avgLPer100Km,
    avgMpgUs,
    avgEffectivePricePerLitre,
    unloadedLPer100Km,
    unloadedMinLPer100Km,
    unloadedMaxLPer100Km,
    unloadedSpanCount: unloadedPts.length,
    towingLPer100Km,
    towingMinLPer100Km,
    towingMaxLPer100Km,
    towingSpanCount: towingPts.length,
    offRoadLPer100Km,
    offRoadMinLPer100Km,
    offRoadMaxLPer100Km,
    offRoadSpanCount: offRoadPts.length,
    fuelCostPerKm,
    totalCostPerKm,
    totalDistanceKm,
    totalLitres: Number(totalLitres.toFixed(2)),
    fillUpCount,
    avgCostPerFillUp,
    trackedDays,
    fuelCostPerDay,
    kmPerDay,
    entryCount: filteredExpenses.length,
    fuelEconomyPointsCount: economyPoints.length,
  };
}

/**
 * Cumulative cost per km trend over time for the active vehicle (Dashboard Chart Switcher).
 */
export function calculateCumulativeCostPerKmSeries(
  filteredExpenses: Expense[],
  vehicle?: Vehicle
): CumulativeCostPerKmPoint[] {
  const sorted = [...filteredExpenses]
    .filter((e) => e.odometer > 0)
    .sort(compareExpensesAsc);
  if (sorted.length === 0) return [];

  const startOdo =
    vehicle &&
    typeof vehicle.initialOdometer === 'number' &&
    vehicle.initialOdometer >= 0 &&
    vehicle.initialOdometer < sorted[0].odometer
      ? vehicle.initialOdometer
      : sorted[0].odometer;

  let cumTotal = 0;
  let cumFuel = 0;
  let maxOdoSeen = startOdo;
  const series: CumulativeCostPerKmPoint[] = [];

  for (const exp of sorted) {
    cumTotal += exp.totalCost;
    if (exp.type === 'fuel') cumFuel += exp.totalCost;
    if (exp.odometer > maxOdoSeen) maxOdoSeen = exp.odometer;
    const dist = maxOdoSeen - startOdo;
    if (dist >= 50) {
      series.push({
        date: exp.date,
        label: exp.date.slice(5),
        odometer: maxOdoSeen,
        cumulativeSpend: Number(cumTotal.toFixed(2)),
        cumulativeDistanceKm: dist,
        cumulativeCostPerKm: Number((cumTotal / dist).toFixed(3)),
        fuelOnlyCostPerKm: Number((cumFuel / dist).toFixed(3)),
      });
    }
  }

  return series;
}

/**
 * Non-duplicated cumulative mileage rollup for a Trailer asset:
 * 1. Sums distance of all trips explicitly linked to `trailerId`.
 * 2. Adds ONLY standalone fuel spans where `!expense.tripId && expense.trailerId === trailerId`
 *    (so fuel entries inside a linked trip are never double-counted).
 */
export function calculateTrailerMileage(
  trailerId: string,
  trips: Trip[],
  allExpenses: Expense[],
  vehicles: Vehicle[] = [],
  _trailerOverride?: Vehicle
): TrailerMileageSummary {
  const linkedTrips = trips.filter((t) => t.trailerId === trailerId);
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));

  let tripKm = 0;
  let offRoadDistanceKm = 0;
  for (const trip of linkedTrips) {
    let dist = 0;
    if (
      typeof trip.startOdometer === 'number' &&
      typeof trip.endOdometer === 'number' &&
      trip.endOdometer > trip.startOdometer
    ) {
      dist = trip.endOdometer - trip.startOdometer;
    } else {
      const stats = calculateTripStats(trip, allExpenses, vehicleMap.get(trip.vehicleId));
      dist = stats.distanceKm;
    }
    tripKm += dist;
    if (trip.isOffRoad) {
      offRoadDistanceKm += dist;
    }
  }

  // Standalone fuel logs with trailerId and NO tripId
  const standaloneLogs = allExpenses.filter(
    (e) =>
      e.type === 'fuel' &&
      !e.tripId &&
      e.trailerId === trailerId &&
      e.odometer > 0 &&
      !e.missedFillUp
  );

  let standaloneFuelKm = 0;
  for (const exp of standaloneLogs) {
    const prev = allExpenses
      .filter(
        (other) =>
          other.id !== exp.id &&
          other.vehicleId === exp.vehicleId &&
          other.type === 'fuel' &&
          other.odometer > 0 &&
          other.odometer < exp.odometer &&
          other.date <= exp.date
      )
      .sort((a, b) => b.odometer - a.odometer)[0];

    if (prev) {
      const delta = exp.odometer - prev.odometer;
      if (delta > 5 && delta <= 2500) {
        standaloneFuelKm += delta;
        if (exp.isOffRoad) {
          offRoadDistanceKm += delta;
        }
      }
    }
  }

  return {
    trailerId,
    totalKm: Math.round(tripKm + standaloneFuelKm),
    tripKm: Math.round(tripKm),
    standaloneFuelKm: Math.round(standaloneFuelKm),
    offRoadDistanceKm: Math.round(offRoadDistanceKm),
    tripCount: linkedTrips.length,
    standaloneFuelCount: standaloneLogs.length,
  };
}

/**
 * Cumulative total, towing, off-road, and paved unladen mileage breakdown for a motorized vehicle.
 */
export function calculateVehicleMileageBreakdown(
  vehicle: Vehicle,
  trips: Trip[],
  allExpenses: Expense[]
): VehicleMileageBreakdown {
  const vehicleExpenses = allExpenses.filter((e) => e.vehicleId === vehicle.id);
  const totalTrackedKm = computeDistanceForVehicle(vehicleExpenses, vehicle);
  const vehicleTrips = trips.filter((t) => t.vehicleId === vehicle.id);

  let towingKm = 0;
  let offRoadKm = 0;

  for (const trip of vehicleTrips) {
    const stats = calculateTripStats(trip, allExpenses, vehicle);
    if (trip.towing || trip.category === 'towing' || Boolean(trip.trailerId)) {
      towingKm += stats.distanceKm;
    }
    if (trip.isOffRoad) {
      offRoadKm += stats.distanceKm;
    }
  }

  // Add standalone fuel spans (not attached to any trip) marked towing or off-road
  const economyPts = calculateFuelEconomySeries(vehicleExpenses, [vehicle]);
  const expById = new Map(vehicleExpenses.map((e) => [e.id, e]));
  for (const pt of economyPts) {
    const exp = expById.get(pt.expenseId);
    if (exp?.tripId) continue; // Already counted via trip span
    if (pt.towing) towingKm += pt.distanceKm;
    if (pt.isOffRoad) offRoadKm += pt.distanceKm;
  }

  const pavedUnladenKm = Math.max(0, totalTrackedKm - Math.max(towingKm, offRoadKm));

  return {
    vehicleId: vehicle.id,
    totalTrackedKm: Math.round(totalTrackedKm),
    towingKm: Math.round(towingKm),
    offRoadKm: Math.round(offRoadKm),
    pavedUnladenKm: Math.round(pavedUnladenKm),
  };
}

function addMonths(yearMonth: string, offset: number): string {
  const [yStr, mStr] = yearMonth.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + offset, 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatMonthLabel(monthKey: string): string {
  return monthKey;
}

export function calculateMonthlyOperatingCosts(
  allExpenses: Expense[],
  filters: DashboardFilters
): MonthlyCostPoint[] {
  const { start, end } = getDateRangeBounds(filters.dateRange, filters.specificYear);
  const startMonth = start ? start.slice(0, 7) : null;
  const endMonth = end ? end.slice(0, 7) : null;

  const buckets = new Map<string, MonthlyCostPoint>();

  const ensureBucket = (monthKey: string) => {
    let bucket = buckets.get(monthKey);
    if (!bucket) {
      bucket = {
        monthKey,
        label: formatMonthLabel(monthKey),
        fuel: 0,
        maintenance: 0,
        insurance: 0,
        operating: 0,
        total: 0,
      };
      buckets.set(monthKey, bucket);
    }
    return bucket;
  };

  for (const exp of allExpenses) {
    if (!filters.categories[exp.type]) continue;
    if (filters.vehicleScope !== 'all' && filters.vehicleScope !== 'compare') {
      if (exp.vehicleId !== filters.vehicleScope) continue;
    }

    const baseMonth = exp.date.slice(0, 7);
    const shouldAmortize =
      filters.amortizeCoverage &&
      (exp.type === 'insurance' || exp.type === 'operating') &&
      exp.coverageMonths &&
      exp.coverageMonths > 1;

    if (shouldAmortize && exp.coverageMonths) {
      const monthlyAmount = exp.totalCost / exp.coverageMonths;
      for (let i = 0; i < exp.coverageMonths; i++) {
        const mKey = addMonths(baseMonth, i);
        if (startMonth && mKey < startMonth) continue;
        if (endMonth && mKey > endMonth) continue;
        const b = ensureBucket(mKey);
        b[exp.type] += monthlyAmount;
        b.total += monthlyAmount;
      }
    } else {
      if (start && exp.date < start) continue;
      if (end && exp.date > end) continue;
      const b = ensureBucket(baseMonth);
      b[exp.type] += exp.totalCost;
      b.total += exp.totalCost;
    }
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map((b) => ({
      ...b,
      fuel: Number(b.fuel.toFixed(2)),
      maintenance: Number(b.maintenance.toFixed(2)),
      insurance: Number(b.insurance.toFixed(2)),
      operating: Number(b.operating.toFixed(2)),
      total: Number(b.total.toFixed(2)),
    }));
}

export function calculateCategoryBreakdown(expenses: Expense[]): CategoryBreakdownItem[] {
  const totals: Record<ExpenseType, number> = {
    fuel: 0,
    maintenance: 0,
    insurance: 0,
    operating: 0,
  };

  for (const exp of expenses) {
    totals[exp.type] += exp.totalCost;
  }

  const grandTotal = Object.values(totals).reduce((sum, v) => sum + v, 0);

  return (Object.keys(totals) as ExpenseType[])
    .map((type) => ({
      type,
      label: CATEGORY_META[type].label,
      value: Number(totals[type].toFixed(2)),
      percentage: grandTotal > 0 ? Number(((totals[type] / grandTotal) * 100).toFixed(1)) : 0,
      color: CATEGORY_META[type].color,
    }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value);
}

export function calculateVehicleComparison(
  allExpenses: Expense[],
  vehicles: Vehicle[],
  filters: DashboardFilters
): VehicleComparisonRow[] {
  const dateBounds = getDateRangeBounds(filters.dateRange, filters.specificYear);

  return vehicles
    .filter((v) => v.vehicleType !== 'trailer')
    .map((vehicle) => {
      const vehicleAll = allExpenses.filter((e) => e.vehicleId === vehicle.id);
      const vehicleFiltered = vehicleAll.filter((e) => {
        if (!filters.categories[e.type]) return false;
        if (dateBounds.start && e.date < dateBounds.start) return false;
        if (dateBounds.end && e.date > dateBounds.end) return false;
        return true;
      });

      const economyPts = calculateFuelEconomySeries(vehicleAll, [vehicle], dateBounds);

      const fuelSpend = vehicleFiltered
        .filter((e) => e.type === 'fuel')
        .reduce((s, e) => s + e.totalCost, 0);
      const maintenanceSpend = vehicleFiltered
        .filter((e) => e.type === 'maintenance')
        .reduce((s, e) => s + e.totalCost, 0);
      const totalSpend = vehicleFiltered.reduce((s, e) => s + e.totalCost, 0);
      const distanceKm = computeDistanceForVehicle(vehicleFiltered, vehicle, dateBounds);

      let annualizedCost = totalSpend;
      const dateMs = vehicleFiltered
        .map((e) => parseUtcDateMs(e.date))
        .filter((t): t is number => t !== null);
      if (isBaselineInBounds(vehicle, dateBounds) && vehicle.initialOdometerDate) {
        const baseMs = parseUtcDateMs(vehicle.initialOdometerDate);
        if (baseMs !== null) dateMs.push(baseMs);
      }
      if (dateMs.length >= 2) {
        const spanDays = Math.max(30, (Math.max(...dateMs) - Math.min(...dateMs)) / 86_400_000);
        annualizedCost = (totalSpend / spanDays) * 365;
      }

      const weightedAvg = (pts: FuelEconomyPoint[]): number | null => {
        if (pts.length === 0) return null;
        const d = pts.reduce((a, p) => a + p.distanceKm, 0);
        const l = pts.reduce((a, p) => a + p.litresUsed, 0);
        return d > 0 ? Number(((l / d) * 100).toFixed(2)) : null;
      };

      return {
        vehicleId: vehicle.id,
        vehicleName: vehicle.name,
        color: vehicle.color,
        totalSpend,
        annualizedCost,
        distanceKm,
        avgLPer100Km: weightedAvg(economyPts),
        unloadedLPer100Km: weightedAvg(economyPts.filter((p) => !p.towing && !p.isOffRoad)),
        towingLPer100Km: weightedAvg(economyPts.filter((p) => p.towing)),
        fuelCostPerKm: distanceKm > 0 ? fuelSpend / distanceKm : null,
        maintenanceCostPerKm: distanceKm > 0 ? maintenanceSpend / distanceKm : null,
        totalCostPerKm: distanceKm > 0 ? totalSpend / distanceKm : null,
        entryCount: vehicleFiltered.length,
      };
    });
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

function compareTireEventsAsc(a: TireEvent, b: TireEvent): number {
  const dCmp = a.date.localeCompare(b.date);
  if (dCmp !== 0) return dCmp;
  const tCmp = (a.time || '').localeCompare(b.time || '');
  if (tCmp !== 0) return tCmp;
  if (a.odometer !== b.odometer) return a.odometer - b.odometer;
  return a.createdAt.localeCompare(b.createdAt);
}

export const TIRE_ROTATION_KEYWORD_RE =
  /tire\s*rotat|rotate\s*(?:the\s*)?tire|rotat(?:e|ed|ing|ion)\s*(?:&|and)?\s*(?:torque|balance|tires?|wheels?)|wheel\s*rotat/i;

/**
 * Deterministic ID for a `tire_events` row auto-synced from a maintenance service expense.
 * Passes `/api/tires` ID validation (`^[a-zA-Z0-9_-]{3,64}$`) with zero schema changes.
 */
export function getServiceRotationEventId(expenseId: string): string {
  return `svcrot-${expenseId}`.slice(0, 64);
}

export function isServiceSyncedRotationEventId(eventId: string): boolean {
  return eventId.startsWith('svcrot-');
}

export function isTireRotationPlanTitleMatch(item: MaintenancePlanItem): boolean {
  const text = `${item.title} ${item.matchKeywords}`.toLowerCase();
  return text.includes('rotat');
}

/**
 * Returns true when a maintenance expense represents or includes a tire rotation,
 * either through a linked tire-rotation MaintenancePlanItem or matching keywords
 * in `subCategory` / `notes`.
 */
export function isTireRotationExpense(
  exp: Expense,
  maintenancePlans: MaintenancePlanItem[] = []
): boolean {
  if (exp.type !== 'maintenance') return false;

  if (
    Array.isArray(exp.maintenancePlanIds) &&
    exp.maintenancePlanIds.length > 0 &&
    maintenancePlans.length > 0
  ) {
    const linkedIds = new Set(exp.maintenancePlanIds);
    const matchedPlan = maintenancePlans.some(
      (item) => linkedIds.has(item.id) && isTireRotationPlanTitleMatch(item)
    );
    if (matchedPlan) return true;
  }

  const sub = (exp.subCategory || '').trim();
  const notes = (exp.notes || '').trim();
  const combined = `${sub} ${notes}`;
  if (TIRE_ROTATION_KEYWORD_RE.test(combined)) return true;
  if (sub.toLowerCase() === 'tires' && /\brotat/i.test(notes)) return true;

  return false;
}

export interface MatchedServiceRotationEntry {
  expense: Expense;
  tireSetId: string;
}

function getTireSetMountedStints(
  tireSet: TireSet,
  allTireEvents: TireEvent[]
): Array<{ startOdo: number; startDate: string | null; endOdo: number | null }> {
  const events = allTireEvents
    .filter((ev) => ev.tireSetId === tireSet.id)
    .sort(compareTireEventsAsc);

  const stints: Array<{ startOdo: number; startDate: string | null; endOdo: number | null }> = [];
  let currentStartOdo: number | null = null;
  let currentStartDate: string | null = null;
  let lastMountEvent: TireEvent | null = null;

  for (const ev of events) {
    if (ev.eventType === 'mount') {
      currentStartOdo = ev.odometer;
      currentStartDate = ev.date || null;
      lastMountEvent = ev;
    } else if (ev.eventType === 'remove') {
      const startOdo =
        currentStartOdo !== null
          ? currentStartOdo
          : typeof tireSet.installedOdometer === 'number'
          ? tireSet.installedOdometer
          : null;
      if (startOdo !== null) {
        stints.push({ startOdo, startDate: currentStartDate, endOdo: ev.odometer });
      }
      currentStartOdo = null;
      currentStartDate = null;
    }
  }

  if (tireSet.status === 'mounted') {
    let activeStartOdo = currentStartOdo;
    let activeStartDate = currentStartDate;
    if (typeof tireSet.installedOdometer === 'number') {
      if (activeStartOdo === null) {
        activeStartOdo = tireSet.installedOdometer;
        activeStartDate = tireSet.installedDate || null;
      } else if (lastMountEvent && lastMountEvent.odometer !== tireSet.installedOdometer) {
        activeStartOdo = tireSet.installedOdometer;
        activeStartDate = tireSet.installedDate || lastMountEvent.date || null;
      }
    }
    if (activeStartOdo !== null) {
      stints.push({ startOdo: activeStartOdo, startDate: activeStartDate, endOdo: null });
    }
  }

  return stints;
}

/**
 * Finds historical/existing tire-rotation maintenance expenses for a vehicle that do not yet
 * have a matching explicit `rotate` TireEvent, attributing each to the tire set mounted at
 * that odometer so TiresView can display them immediately in the history timeline.
 */
export function getUnlinkedServiceRotationsForVehicle(
  vehicleId: string,
  vehicleTireSets: TireSet[],
  vehicleTireEvents: TireEvent[],
  expenses: Expense[],
  maintenancePlans: MaintenancePlanItem[] = []
): MatchedServiceRotationEntry[] {
  if (!vehicleId || vehicleTireSets.length === 0) return [];

  const stintsBySet = new Map<
    string,
    Array<{ startOdo: number; startDate: string | null; endOdo: number | null }>
  >();
  for (const set of vehicleTireSets) {
    stintsBySet.set(set.id, getTireSetMountedStints(set, vehicleTireEvents));
  }

  const mountedSet = vehicleTireSets.find((s) => s.status === 'mounted') || null;
  const rotationEvents = vehicleTireEvents.filter(
    (ev) => ev.vehicleId === vehicleId && ev.eventType === 'rotate'
  );
  const rotationEventIds = new Set(rotationEvents.map((ev) => ev.id));

  const matchedExpenses = expenses
    .filter(
      (exp) =>
        exp.vehicleId === vehicleId &&
        exp.odometer > 0 &&
        isTireRotationExpense(exp, maintenancePlans)
    )
    .sort(compareExpensesAsc);

  const results: MatchedServiceRotationEntry[] = [];

  for (const exp of matchedExpenses) {
    if (rotationEventIds.has(getServiceRotationEventId(exp.id))) {
      continue;
    }

    // Match to the tire set whose mounted odometer stint contains this service visit
    let matchedSetId: string | null = null;
    for (const set of vehicleTireSets) {
      const stints = stintsBySet.get(set.id) || [];
      const inStint = stints.some((stint) => {
        if (exp.odometer < stint.startOdo) return false;
        if (stint.endOdo !== null && exp.odometer > stint.endOdo) return false;
        return true;
      });
      if (inStint) {
        matchedSetId = set.id;
        if (set.status === 'mounted') break;
      }
    }

    if (!matchedSetId && mountedSet && typeof mountedSet.installedOdometer !== 'number') {
      matchedSetId = mountedSet.id;
    }
    if (!matchedSetId) continue;

    // Skip if a manual rotate TireEvent already exists on that set at the same date & odometer
    const alreadyLogged = rotationEvents.some(
      (ev) =>
        ev.tireSetId === matchedSetId &&
        ev.date === exp.date &&
        Math.abs(ev.odometer - exp.odometer) <= 5
    );
    if (alreadyLogged) continue;

    results.push({ expense: exp, tireSetId: matchedSetId });
  }

  return results;
}

/**
 * Computes lifetime km driven, current mounted stint km, rotation interval tracking,
 * and corner tread wear summary for a seasonal tire set.
 * Honors editable `tireSet.installedOdometer` / `installedDate` / `installedTime`
 * when no mount events exist or when the current mount baseline is edited directly,
 * and incorporates matched tire-rotation maintenance expenses occurring at or after
 * the active mount baseline.
 */
export function calculateTireSetStats(
  tireSet: TireSet,
  allTireEvents: TireEvent[],
  latestVehicleOdometer: number,
  expenses: Expense[] = [],
  maintenancePlans: MaintenancePlanItem[] = []
): TireSetComputedStats {
  const events = allTireEvents
    .filter((ev) => ev.tireSetId === tireSet.id)
    .sort(compareTireEventsAsc);

  let totalKm = 0;
  let activeMountOdo: number | null = null;
  let activeMountDate: string | null = null;
  let lastMountEvent: TireEvent | null = null;
  let lastRemoveEvent: TireEvent | null = null;
  let lastRotationEvent: TireEvent | null = null;
  let mountCount = 0;

  let latestTreadAvgMm: number | null = null;
  let latestTreadMinMm: number | null = null;
  let earliestTreadAvgMm: number | null = tireSet.initialTreadDepthMm ?? null;

  for (const ev of events) {
    const corners = [ev.treadDepthFL, ev.treadDepthFR, ev.treadDepthRL, ev.treadDepthRR].filter(
      (v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
    );
    if (corners.length > 0) {
      const avg = corners.reduce((sum, v) => sum + v, 0) / corners.length;
      const min = Math.min(...corners);
      latestTreadAvgMm = Number(avg.toFixed(1));
      latestTreadMinMm = Number(min.toFixed(1));
      if (earliestTreadAvgMm === null) {
        earliestTreadAvgMm = latestTreadAvgMm;
      }
    }

    if (ev.eventType === 'mount') {
      activeMountOdo = ev.odometer;
      activeMountDate = ev.date || null;
      lastMountEvent = ev;
      mountCount += 1;
      if (ev.rotationPattern) {
        lastRotationEvent = ev;
      }
    } else if (ev.eventType === 'rotate') {
      lastRotationEvent = ev;
    } else if (ev.eventType === 'remove') {
      lastRemoveEvent = ev;
      if (activeMountOdo !== null && ev.odometer >= activeMountOdo) {
        totalKm += ev.odometer - activeMountOdo;
      } else if (
        activeMountOdo === null &&
        typeof tireSet.installedOdometer === 'number' &&
        ev.odometer >= tireSet.installedOdometer
      ) {
        totalKm += ev.odometer - tireSet.installedOdometer;
      }
      activeMountOdo = null;
      activeMountDate = null;
    }
  }

  // Honor editable installedOdometer / installedDate on currently mounted sets
  if (tireSet.status === 'mounted' && typeof tireSet.installedOdometer === 'number') {
    if (activeMountOdo === null) {
      activeMountOdo = tireSet.installedOdometer;
      activeMountDate = tireSet.installedDate || null;
      mountCount = Math.max(1, mountCount);
    } else if (lastMountEvent && lastMountEvent.odometer !== tireSet.installedOdometer) {
      activeMountOdo = tireSet.installedOdometer;
      activeMountDate = tireSet.installedDate || lastMountEvent.date || null;
    }
  } else if (tireSet.status === 'mounted' && !activeMountDate && tireSet.installedDate) {
    activeMountDate = tireSet.installedDate;
  }

  let currentStintKm = 0;
  if (tireSet.status === 'mounted' && activeMountOdo !== null) {
    const effectiveOdo = Math.max(latestVehicleOdometer, activeMountOdo);
    currentStintKm = Math.max(0, effectiveOdo - activeMountOdo);
    totalKm += currentStintKm;
  }

  // Find the highest valid rotation odometer at or after the active mount baseline,
  // checking both explicit 'rotate' tire_events and matched tire-rotation maintenance expenses.
  let lastRotationOdometer: number | null = null;
  let lastRotationDate: string | null = null;
  let lastRotationSource: 'tire_event' | 'service_expense' | null = null;
  let lastRotationExpense: Expense | null = null;
  let bestRotationEvent: TireEvent | null = null;

  if (tireSet.status === 'mounted') {
    const occursAtOrAfterMount = (odo: number, date: string): boolean => {
      if (activeMountOdo !== null) {
        if (odo > activeMountOdo) return true;
        if (odo < activeMountOdo) return false;
        return !activeMountDate || !date || date >= activeMountDate;
      }
      return !activeMountDate || !date || date >= activeMountDate;
    };

    // 1. Explicit 'rotate' tire_events on this tireSetId
    for (const ev of events) {
      if (ev.eventType !== 'rotate') continue;
      if (!occursAtOrAfterMount(ev.odometer, ev.date)) continue;
      if (
        lastRotationOdometer === null ||
        ev.odometer > lastRotationOdometer ||
        (ev.odometer === lastRotationOdometer && (ev.date || '') >= (lastRotationDate || ''))
      ) {
        lastRotationOdometer = ev.odometer;
        lastRotationDate = ev.date || null;
        lastRotationSource = isServiceSyncedRotationEventId(ev.id)
          ? 'service_expense'
          : 'tire_event';
        bestRotationEvent = ev;
      }
    }

    // 2. Matched tire-rotation maintenance expenses on this vehicleId
    for (const exp of expenses) {
      if (exp.vehicleId !== tireSet.vehicleId) continue;
      if (!exp.odometer || exp.odometer <= 0) continue;
      if (!isTireRotationExpense(exp, maintenancePlans)) continue;
      if (!occursAtOrAfterMount(exp.odometer, exp.date)) continue;

      if (lastRotationOdometer === null || exp.odometer > lastRotationOdometer) {
        lastRotationOdometer = exp.odometer;
        lastRotationDate = exp.date || null;
        lastRotationSource = 'service_expense';
        lastRotationExpense = exp;
      } else if (exp.odometer === lastRotationOdometer) {
        // Attach expense reference for context when an auto-synced event shares this odometer
        if (!lastRotationExpense || (exp.date || '') >= (lastRotationExpense.date || '')) {
          lastRotationExpense = exp;
        }
      }
    }
  }

  if (bestRotationEvent) {
    lastRotationEvent = bestRotationEvent;
  }

  const rotationInterval = Math.max(1000, tireSet.rotationIntervalKm || 10000);
  let kmSinceLastRotation = 0;
  let rotationDueInKm: number | null = null;
  let rotationStatus: TireSetComputedStats['rotationStatus'] = 'stored';

  if (tireSet.status === 'mounted') {
    const anchorOdo = lastRotationOdometer ?? activeMountOdo;
    if (anchorOdo !== null) {
      kmSinceLastRotation = Math.max(0, latestVehicleOdometer - anchorOdo);
      rotationDueInKm = rotationInterval - kmSinceLastRotation;
      if (rotationDueInKm <= 0) {
        rotationStatus = 'overdue';
      } else if (rotationDueInKm <= 1000) {
        rotationStatus = 'due_soon';
      } else {
        rotationStatus = 'ok';
      }
    } else {
      rotationStatus = 'ok';
    }
  }

  let wearRateMmPer10kKm: number | null = null;
  if (
    earliestTreadAvgMm !== null &&
    latestTreadAvgMm !== null &&
    earliestTreadAvgMm > latestTreadAvgMm &&
    totalKm >= 500
  ) {
    const mmLost = earliestTreadAvgMm - latestTreadAvgMm;
    wearRateMmPer10kKm = Number(((mmLost / totalKm) * 10000).toFixed(2));
  }

  const remainingWarrantyKm =
    typeof tireSet.warrantyKm === 'number' && tireSet.warrantyKm > 0
      ? tireSet.warrantyKm - totalKm
      : null;

  return {
    tireSetId: tireSet.id,
    totalKm: Math.round(totalKm),
    currentStintKm: Math.round(currentStintKm),
    kmSinceLastRotation: Math.round(kmSinceLastRotation),
    rotationDueInKm: rotationDueInKm !== null ? Math.round(rotationDueInKm) : null,
    rotationStatus,
    lastMountEvent,
    lastRemoveEvent,
    lastRotationEvent,
    lastRotationExpense,
    lastRotationOdometer: lastRotationOdometer !== null ? Math.round(lastRotationOdometer) : null,
    lastRotationDate,
    lastRotationSource,
    activeMountOdometer: activeMountOdo !== null ? Math.round(activeMountOdo) : null,
    latestTreadAvgMm,
    latestTreadMinMm,
    wearRateMmPer10kKm,
    remainingWarrantyKm: remainingWarrantyKm !== null ? Math.round(remainingWarrantyKm) : null,
    mountCount,
  };
}

function daysBetweenIsoDates(fromIso: string, toIso: string): number | null {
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

export function estimateVehicleKmPerDay(
  vehicle: Vehicle,
  expenses: Expense[],
  tireEvents: TireEvent[] = []
): number | null {
  const readings: { dateMs: number; odo: number }[] = [];

  if (vehicle.initialOdometerDate && vehicle.initialOdometer >= 0) {
    const ms = parseUtcDateMs(vehicle.initialOdometerDate);
    if (ms !== null) readings.push({ dateMs: ms, odo: vehicle.initialOdometer });
  }
  for (const exp of expenses) {
    if (exp.vehicleId !== vehicle.id || exp.odometer <= 0) continue;
    const ms = parseUtcDateMs(exp.date);
    if (ms !== null) readings.push({ dateMs: ms, odo: exp.odometer });
  }
  for (const ev of tireEvents) {
    if (ev.vehicleId !== vehicle.id || ev.odometer <= 0) continue;
    const ms = parseUtcDateMs(ev.date);
    if (ms !== null) readings.push({ dateMs: ms, odo: ev.odometer });
  }

  if (readings.length < 2) return null;
  readings.sort((a, b) => a.dateMs - b.dateMs);

  const latest = readings[readings.length - 1];
  const yearAgoMs = latest.dateMs - 365 * 86_400_000;
  const recentAnchor = readings.find((r) => r.dateMs >= yearAgoMs) || readings[0];
  const anchor = latest.dateMs - recentAnchor.dateMs >= 14 * 86_400_000 ? recentAnchor : readings[0];

  const days = (latest.dateMs - anchor.dateMs) / 86_400_000;
  const km = latest.odo - anchor.odo;
  if (days < 14 || km <= 0) return null;
  return Number((km / days).toFixed(2));
}

function matchesMaintenancePlanItemFallback(item: MaintenancePlanItem, exp: Expense): boolean {
  const keywords = item.matchKeywords
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 2);
  const lineItemsText = Array.isArray(exp.lineItems)
    ? exp.lineItems
        .map((li) => `${li.label || ''} ${li.subCategory || ''} ${li.notes || ''}`)
        .join(' ')
    : '';
  const haystack =
    `${exp.subCategory || ''} ${exp.notes || ''} ${exp.vendor || ''} ${lineItemsText}`.toLowerCase();

  if (keywords.length > 0) {
    if (keywords.some((kw) => haystack.includes(kw))) {
      return true;
    }
    const subLower = (exp.subCategory || '').toLowerCase();
    const itemSubLower = (item.subCategory || '').toLowerCase();
    if (
      itemSubLower !== 'scheduled service' &&
      itemSubLower !== 'other' &&
      itemSubLower !== 'parts/diy' &&
      subLower === itemSubLower
    ) {
      return true;
    }
    return false;
  }

  // Fallback on title tokens when no explicit matchKeywords are defined
  const titleLower = item.title.trim().toLowerCase();
  if (titleLower.length >= 4 && haystack.includes(titleLower)) {
    return true;
  }

  return (exp.subCategory || '').toLowerCase() === (item.subCategory || '').toLowerCase();
}

function hasExplicitMaintenancePlanLink(item: MaintenancePlanItem, exp: Expense): boolean {
  if (Array.isArray(exp.maintenancePlanIds) && exp.maintenancePlanIds.includes(item.id)) {
    return true;
  }
  if (
    Array.isArray(exp.lineItems) &&
    exp.lineItems.some((li) => li.maintenancePlanId === item.id)
  ) {
    return true;
  }
  return false;
}

function matchesMaintenancePlanItem(
  item: MaintenancePlanItem,
  exp: Expense,
  excludedFallbackIds?: ReadonlySet<string>
): boolean {
  // Explicit multi-select plan item link or split line-item link takes highest priority
  if (hasExplicitMaintenancePlanLink(item, exp)) {
    return true;
  }
  if (excludedFallbackIds?.has(exp.id)) {
    return false;
  }
  return matchesMaintenancePlanItemFallback(item, exp);
}

function isTireRotationPlanItem(item: MaintenancePlanItem): boolean {
  const text = `${item.title} ${item.subCategory} ${item.matchKeywords}`.toLowerCase();
  return text.includes('rotat') || item.subCategory.toLowerCase() === 'tires';
}

/**
 * Evaluates every manufacturer-recommended maintenance schedule item for a single vehicle,
 * calculating exact distance & time remaining to the next service.
 * Status tiers:
 * - overdue: <= 0 km or < 0 days
 * - due_soon: <= 1,000 km or <= 30 days
 * - upcoming: <= 2,500 km or <= 60 days
 * - ok: further out
 */
export function calculateVehicleMaintenancePlanStatuses(
  vehicle: Vehicle,
  planItems: MaintenancePlanItem[],
  expenses: Expense[],
  tireEvents: TireEvent[] = [],
  todayIso: string = new Date().toISOString().slice(0, 10),
  excludedFallbackByPlanId?: Record<string, string[]>
): MaintenancePlanItemStatus[] {
  const latestOdo = getLatestOdometer(expenses, vehicle.id, vehicle.initialOdometer, tireEvents);
  const kmPerDay = estimateVehicleKmPerDay(vehicle, expenses, tireEvents);

  const vehicleMaintExpenses = expenses
    .filter((e) => e.vehicleId === vehicle.id && e.type === 'maintenance' && !e.deletedAt)
    .sort(compareExpensesAsc);

  const vehicleRotationEvents = tireEvents
    .filter(
      (ev) =>
        ev.vehicleId === vehicle.id &&
        (ev.eventType === 'rotate' || (ev.eventType === 'mount' && Boolean(ev.rotationPattern)))
    )
    .sort(compareTireEventsAsc);

  const itemsForVehicle = planItems
    .filter((p) => p.vehicleId === vehicle.id)
    .sort((a, b) =>
      a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.title.localeCompare(b.title)
    );

  return itemsForVehicle.map((item) => {
    const excludedSet = excludedFallbackByPlanId?.[item.id]
      ? new Set(excludedFallbackByPlanId[item.id])
      : undefined;
    let latestExp: Expense | null = null;
    for (const exp of vehicleMaintExpenses) {
      if (matchesMaintenancePlanItem(item, exp, excludedSet)) {
        latestExp = exp;
      }
    }

    const latestTireRot: TireEvent | null =
      isTireRotationPlanItem(item) && vehicleRotationEvents.length > 0
        ? vehicleRotationEvents[vehicleRotationEvents.length - 1]
        : null;

    type Candidate = {
      source: MaintenancePlanItemStatus['lastSource'];
      odo: number | null;
      date: string | null;
      expenseId: string | null;
      vendor: string | null;
      explicitNextOdo?: number;
      explicitNextDate?: string;
    };

    const candidates: Candidate[] = [];
    if (latestExp) {
      candidates.push({
        source: 'expense',
        odo: latestExp.odometer > 0 ? latestExp.odometer : null,
        date: latestExp.date || null,
        expenseId: latestExp.id,
        vendor: latestExp.vendor || null,
        explicitNextOdo: latestExp.nextDueOdometer,
        explicitNextDate: latestExp.nextDueDate,
      });
    }
    if (latestTireRot) {
      candidates.push({
        source: 'tire_event',
        odo: latestTireRot.odometer > 0 ? latestTireRot.odometer : null,
        date: latestTireRot.date || null,
        expenseId: null,
        vendor: latestTireRot.rotationPattern || 'Tire Rotation',
      });
    }
    if (
      (typeof item.lastDoneOdometer === 'number' && item.lastDoneOdometer >= 0) ||
      Boolean(item.lastDoneDate)
    ) {
      candidates.push({
        source: 'manual_baseline',
        odo: typeof item.lastDoneOdometer === 'number' ? item.lastDoneOdometer : null,
        date: item.lastDoneDate || null,
        expenseId: null,
        vendor: null,
      });
    }

    candidates.sort((a, b) => {
      if (a.odo !== null && b.odo !== null && a.odo !== b.odo) return b.odo - a.odo;
      if (a.date && b.date && a.date !== b.date) return b.date.localeCompare(a.date);
      return 0;
    });

    const winner = candidates[0] || null;
    const lastSource: MaintenancePlanItemStatus['lastSource'] = winner
      ? winner.source
      : 'factory_milestone';
    const lastDoneOdometer = winner ? winner.odo : null;
    const lastDoneDate = winner ? winner.date : null;

    const triggerMode = resolveMaintenanceTriggerMode(item);
    const evaluateDistance = triggerMode !== 'time_only';
    const evaluateTime = triggerMode !== 'distance_only';

    const hasOdoOverride =
      typeof item.overrideNextDueOdometer === 'number' &&
      Number.isFinite(item.overrideNextDueOdometer) &&
      item.overrideNextDueOdometer >= 1;
    let nextDueOdometer: number | null = null;
    if (evaluateDistance) {
      if (hasOdoOverride) {
        nextDueOdometer = Math.round(item.overrideNextDueOdometer!);
      } else if (winner?.explicitNextOdo && winner.explicitNextOdo >= 1) {
        nextDueOdometer = Math.round(winner.explicitNextOdo);
      } else if (item.intervalKm && item.intervalKm >= 1) {
        if (lastDoneOdometer !== null) {
          nextDueOdometer = Math.round(lastDoneOdometer + item.intervalKm);
        } else {
          const anchor = Math.max(0, latestOdo);
          if (anchor === 0) {
            nextDueOdometer = item.intervalKm;
          } else {
            const nextMilestone = Math.ceil(anchor / item.intervalKm) * item.intervalKm;
            nextDueOdometer = nextMilestone === anchor ? anchor + item.intervalKm : nextMilestone;
          }
        }
      }
    }

    const kmRemaining =
      evaluateDistance && nextDueOdometer !== null ? Math.round(nextDueOdometer - latestOdo) : null;

    const isIsoDate = (val?: string | null): val is string =>
      typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());

    const hasDateOverride = isIsoDate(item.overrideNextDueDate);
    let nextDueDate: string | null = null;
    if (evaluateTime) {
      if (hasDateOverride) {
        nextDueDate = item.overrideNextDueDate!.trim();
      } else if (isIsoDate(winner?.explicitNextDate)) {
        nextDueDate = winner!.explicitNextDate!.trim();
      } else if (item.intervalMonths && item.intervalMonths >= 1) {
        // Only anchor calendar intervals on a real service, baseline odometer, or purchase date — never createdAt
        const dateAnchor = isIsoDate(lastDoneDate)
          ? lastDoneDate.trim()
          : isIsoDate(vehicle.initialOdometerDate)
          ? vehicle.initialOdometerDate.trim()
          : isIsoDate(vehicle.purchaseDate)
          ? vehicle.purchaseDate.trim()
          : null;
        if (dateAnchor) {
          nextDueDate = addMonthsToIsoDate(dateAnchor, item.intervalMonths);
        }
      }
    }

    const daysRemaining =
      evaluateTime && nextDueDate ? daysBetweenIsoDates(todayIso, nextDueDate) : null;

    let estimatedDateByUsage: string | null = null;
    if (evaluateDistance && kmRemaining !== null && kmRemaining > 0 && kmPerDay && kmPerDay > 1) {
      const estDays = Math.min(3650, Math.round(kmRemaining / kmPerDay));
      estimatedDateByUsage = addDaysToIsoDate(todayIso, estDays);
    }

    let kmPct = 0;
    if (evaluateDistance && item.intervalKm && item.intervalKm > 0 && kmRemaining !== null) {
      const usedKm = item.intervalKm - kmRemaining;
      kmPct = Math.max(0, Math.min(120, Math.round((usedKm / item.intervalKm) * 100)));
    }
    let timePct = 0;
    if (evaluateTime && item.intervalMonths && item.intervalMonths > 0 && daysRemaining !== null) {
      const totalDays = item.intervalMonths * 30.4375;
      const usedDays = totalDays - daysRemaining;
      timePct = Math.max(0, Math.min(120, Math.round((usedDays / totalDays) * 100)));
    }
    const progressPct =
      triggerMode === 'distance_only'
        ? kmPct
        : triggerMode === 'time_only'
        ? timePct
        : Math.max(kmPct, timePct);

    let status: MaintenancePlanItemStatus['status'] = 'ok';
    const isKmOverdue = evaluateDistance && kmRemaining !== null && kmRemaining <= 0;
    const isTimeOverdue = evaluateTime && daysRemaining !== null && daysRemaining < 0;
    const isKmDueSoon = evaluateDistance && kmRemaining !== null && kmRemaining <= 1000;
    const isTimeDueSoon = evaluateTime && daysRemaining !== null && daysRemaining <= 30;
    const isKmUpcoming = evaluateDistance && kmRemaining !== null && kmRemaining <= 2500;
    const isTimeUpcoming = evaluateTime && daysRemaining !== null && daysRemaining <= 60;

    if (isKmOverdue || isTimeOverdue) {
      status = 'overdue';
    } else if (isKmDueSoon || isTimeDueSoon) {
      status = 'due_soon';
    } else if (isKmUpcoming || isTimeUpcoming) {
      status = 'upcoming';
    }

    return {
      item,
      triggerMode,
      vehicleId: vehicle.id,
      vehicleName: vehicle.name,
      vehicleColor: vehicle.color,
      latestOdometer: latestOdo,
      lastDoneOdometer,
      lastDoneDate,
      lastExpenseId: winner?.expenseId ?? null,
      lastVendor: winner?.vendor ?? null,
      lastSource,
      nextDueOdometer,
      kmRemaining,
      nextDueDate,
      daysRemaining,
      estimatedDateByUsage,
      progressPct,
      status,
      hasDueOverride: (evaluateDistance && hasOdoOverride) || (evaluateTime && hasDateOverride),
    };
  });
}

/**
 * Unified upcoming maintenance alerts shared by Dashboard and Browser Notifications.
 * Uses identical baseline fallback logic to `calculateVehicleMaintenancePlanStatuses`
 * and surfaces `overdue`, `due_soon`, and `upcoming` plan milestones.
 */
export function isInsuranceRenewalExpense(exp: Pick<Expense, 'type' | 'subCategory'>): boolean {
  if (exp.type === 'insurance') return true;
  if (exp.type === 'operating' && (exp.subCategory || '').trim().toLowerCase() === 'insurance') {
    return true;
  }
  return false;
}

export function isRegistrationRenewalExpense(exp: Pick<Expense, 'type' | 'subCategory'>): boolean {
  return (
    exp.type === 'operating' &&
    /registration|licen[cs]ing|plate|permit/i.test(exp.subCategory || '')
  );
}

/**
 * Resolves the effective expiry / renewal date for an insurance or operating expense.
 * Prefers an explicit `nextDueDate`; falls back to `date + coverageMonths` on
 * insurance & registration entries so previously logged policies automatically get reminders.
 */
export function getEffectiveRenewalExpiryDate(
  exp: Pick<Expense, 'type' | 'subCategory' | 'date' | 'nextDueDate' | 'coverageMonths'>
): { expiryDate: string; isEstimated: boolean } | null {
  if (exp.type !== 'insurance' && exp.type !== 'operating') return null;

  if (exp.nextDueDate && /^\d{4}-\d{2}-\d{2}$/.test(exp.nextDueDate.trim())) {
    return { expiryDate: exp.nextDueDate.trim(), isEstimated: false };
  }

  if (
    (isInsuranceRenewalExpense(exp) || isRegistrationRenewalExpense(exp)) &&
    typeof exp.coverageMonths === 'number' &&
    Number.isFinite(exp.coverageMonths) &&
    exp.coverageMonths >= 1
  ) {
    const computed = addMonthsToIsoDate(exp.date, Math.round(exp.coverageMonths));
    if (computed) {
      return { expiryDate: computed, isEstimated: true };
    }
  }

  return null;
}

export interface VehicleInsuranceExpirySummary {
  expiryDate: string;
  daysLeft: number | null;
  status: MaintenanceAlertStatus;
  isEstimated: boolean;
  vendor: string;
  expense: Expense;
}

/**
 * Returns the latest insurance policy expiry summary for a given vehicle or trailer.
 */
export function getVehicleInsuranceExpiry(
  vehicleId: string,
  expenses: Expense[],
  todayIso: string = new Date().toISOString().slice(0, 10)
): VehicleInsuranceExpirySummary | null {
  const insuranceEntries = expenses
    .filter((e) => e.vehicleId === vehicleId && isInsuranceRenewalExpense(e))
    .sort(compareExpensesAsc);

  if (insuranceEntries.length === 0) return null;

  const latest = insuranceEntries[insuranceEntries.length - 1];
  const resolved = getEffectiveRenewalExpiryDate(latest);
  if (!resolved) return null;

  const daysLeft = daysBetweenIsoDates(todayIso, resolved.expiryDate);
  let status: MaintenanceAlertStatus = 'upcoming';
  if (daysLeft !== null && daysLeft < 0) {
    status = 'overdue';
  } else if (daysLeft !== null && daysLeft <= 30) {
    status = 'due_soon';
  }

  return {
    expiryDate: resolved.expiryDate,
    daysLeft,
    status,
    isEstimated: resolved.isEstimated,
    vendor: latest.vendor || '',
    expense: latest,
  };
}

export function calculateUpcomingMaintenanceAlerts(
  vehicles: Vehicle[],
  expenses: Expense[],
  tireSets: TireSet[] = [],
  tireEvents: TireEvent[] = [],
  vehicleScope: VehicleScope = 'all',
  todayIso: string = new Date().toISOString().slice(0, 10),
  maintenancePlans: MaintenancePlanItem[] = []
): MaintenanceAlertItem[] {
  const scopedVehicles = vehicles.filter((v) => {
    if (v.isActive === false) return false;
    if (vehicleScope !== 'all' && vehicleScope !== 'compare') {
      return v.id === vehicleScope;
    }
    return true;
  });

  const alerts: MaintenanceAlertItem[] = [];

  for (const vehicle of scopedVehicles) {
    const isTrailer = vehicle.vehicleType === 'trailer';
    const latestOdo = isTrailer
      ? 0
      : getLatestOdometer(expenses, vehicle.id, vehicle.initialOdometer, tireEvents);
    const vehicleMaint = expenses
      .filter((e) => e.vehicleId === vehicle.id && e.type === 'maintenance')
      .sort(compareExpensesAsc);

    const latestServiceBySubCat = new Map<string, Expense>();
    for (const exp of vehicleMaint) {
      const key = (exp.subCategory || 'Other').toLowerCase();
      latestServiceBySubCat.set(key, exp);
    }

    for (const exp of vehicleMaint) {
      const subCatKey = (exp.subCategory || 'Other').toLowerCase();
      const newestForSubCat = latestServiceBySubCat.get(subCatKey);
      const isSupersededRecurring =
        Boolean(newestForSubCat) &&
        newestForSubCat!.id !== exp.id &&
        (newestForSubCat!.date > exp.date ||
          (newestForSubCat!.date === exp.date && newestForSubCat!.odometer > exp.odometer));

      const hasServiceInterval =
        !isSupersededRecurring &&
        ((typeof exp.nextDueOdometer === 'number' && exp.nextDueOdometer >= 1) ||
          Boolean(exp.nextDueDate));

      if (hasServiceInterval) {
        const kmRemaining =
          typeof exp.nextDueOdometer === 'number' && exp.nextDueOdometer >= 1
            ? exp.nextDueOdometer - latestOdo
            : undefined;
        const daysUntilDue = exp.nextDueDate
          ? daysBetweenIsoDates(todayIso, exp.nextDueDate) ?? undefined
          : undefined;

        let status: MaintenanceAlertStatus = 'upcoming';
        if (
          (kmRemaining !== undefined && kmRemaining <= 0) ||
          (daysUntilDue !== undefined && daysUntilDue < 0)
        ) {
          status = 'overdue';
        } else if (
          (kmRemaining !== undefined && kmRemaining <= 1000) ||
          (daysUntilDue !== undefined && daysUntilDue <= 30)
        ) {
          status = 'due_soon';
        }

        alerts.push({
          id: `service:${exp.id}`,
          vehicleId: vehicle.id,
          vehicleName: vehicle.name,
          vehicleColor: vehicle.color,
          source: 'service',
          title: exp.subCategory || 'Maintenance Service',
          subtitle: exp.vendor || exp.notes || undefined,
          status,
          expenseId: exp.id,
          serviceDate: exp.date,
          latestOdometer: latestOdo,
          nextDueOdometer: exp.nextDueOdometer,
          kmRemaining,
          nextDueDate: exp.nextDueDate,
          daysUntilDue,
        });
      }

      if (exp.warrantyExpires) {
        const daysLeft = daysBetweenIsoDates(todayIso, exp.warrantyExpires);
        if (daysLeft !== null) {
          let status: MaintenanceAlertStatus = 'upcoming';
          if (daysLeft < 0) {
            status = 'overdue';
          } else if (daysLeft <= 30) {
            status = 'due_soon';
          }

          alerts.push({
            id: `warranty:${exp.id}`,
            vehicleId: vehicle.id,
            vehicleName: vehicle.name,
            vehicleColor: vehicle.color,
            source: 'warranty',
            title: `${exp.subCategory || 'Service'} Warranty`,
            subtitle: exp.vendor || exp.notes || undefined,
            status,
            expenseId: exp.id,
            serviceDate: exp.date,
            latestOdometer: latestOdo,
            warrantyExpires: exp.warrantyExpires,
            daysUntilWarrantyExpires: daysLeft,
          });
        }
      }
    }

    const mountedSets = tireSets.filter(
      (s) => s.vehicleId === vehicle.id && s.status === 'mounted'
    );
    for (const set of mountedSets) {
      const stats = calculateTireSetStats(set, tireEvents, latestOdo, expenses, maintenancePlans);
      if (
        stats.rotationDueInKm !== null &&
        (stats.rotationStatus === 'overdue' ||
          stats.rotationStatus === 'due_soon' ||
          stats.rotationDueInKm <= 2500)
      ) {
        alerts.push({
          id: `tire-rot:${set.id}`,
          vehicleId: vehicle.id,
          vehicleName: vehicle.name,
          vehicleColor: vehicle.color,
          source: 'tire_rotation',
          title: `Tire Rotation · ${set.name}`,
          subtitle: `Every ${formatNumber(set.rotationIntervalKm)} km`,
          status:
            stats.rotationStatus === 'overdue'
              ? 'overdue'
              : stats.rotationStatus === 'due_soon'
              ? 'due_soon'
              : 'upcoming',
          tireSetId: set.id,
          latestOdometer: latestOdo,
          nextDueOdometer: latestOdo + stats.rotationDueInKm,
          kmRemaining: stats.rotationDueInKm,
        });
      }
    }

    // Manufacturer maintenance plan reminders (overdue, due_soon, AND upcoming)
    const vehiclePlanItems = maintenancePlans.filter(
      (p) => p.vehicleId === vehicle.id && p.isEnabled !== false
    );
    if (vehiclePlanItems.length > 0) {
      const existingExpenseIds = new Set(
        alerts
          .filter((a) => a.vehicleId === vehicle.id && a.source === 'service' && a.expenseId)
          .map((a) => a.expenseId!)
      );
      const hasTireAlert = alerts.some(
        (a) => a.vehicleId === vehicle.id && a.source === 'tire_rotation'
      );

      const planStatuses = calculateVehicleMaintenancePlanStatuses(
        vehicle,
        vehiclePlanItems,
        expenses,
        tireEvents,
        todayIso
      );

      for (const ps of planStatuses) {
        if (ps.status === 'ok') continue;
        if (ps.lastExpenseId && existingExpenseIds.has(ps.lastExpenseId)) continue;
        if (isTireRotationPlanItem(ps.item) && hasTireAlert) continue;

        alerts.push({
          id: `plan:${ps.item.id}`,
          vehicleId: vehicle.id,
          vehicleName: vehicle.name,
          vehicleColor: vehicle.color,
          source: 'plan',
          title: ps.item.title,
          subtitle:
            ps.lastSource === 'factory_milestone'
              ? 'Manufacturer Plan (milestone estimate)'
              : 'Manufacturer Maintenance Plan',
          status: ps.status,
          planItemId: ps.item.id,
          serviceDate: ps.lastDoneDate ?? undefined,
          latestOdometer: latestOdo,
          nextDueOdometer: ps.nextDueOdometer ?? undefined,
          kmRemaining: ps.kmRemaining ?? undefined,
          nextDueDate: ps.nextDueDate ?? undefined,
          daysUntilDue: ps.daysRemaining ?? undefined,
          estimatedDateByUsage: ps.estimatedDateByUsage ?? undefined,
          triggerMode: ps.triggerMode,
        });
      }
    }

    // Insurance & Registration / Licensing Renewal Reminders (vehicles & trailers)
    const vehicleRenewals = expenses
      .filter((e) => e.vehicleId === vehicle.id && (e.type === 'insurance' || e.type === 'operating'))
      .sort(compareExpensesAsc);

    const latestByRenewalTrack = new Map<
      string,
      { exp: Expense; source: 'insurance' | 'registration'; defaultTitle: string }
    >();

    for (const exp of vehicleRenewals) {
      if (isInsuranceRenewalExpense(exp)) {
        latestByRenewalTrack.set('insurance', {
          exp,
          source: 'insurance',
          defaultTitle: 'Insurance Renewal',
        });
      } else if (isRegistrationRenewalExpense(exp)) {
        latestByRenewalTrack.set('registration', {
          exp,
          source: 'registration',
          defaultTitle: 'Registration & Licensing Renewal',
        });
      } else if (exp.nextDueDate && /^\d{4}-\d{2}-\d{2}$/.test(exp.nextDueDate.trim())) {
        const subKey = (exp.subCategory || 'Operating').trim().toLowerCase();
        latestByRenewalTrack.set(`other:${subKey}`, {
          exp,
          source: 'registration',
          defaultTitle: exp.subCategory ? `${exp.subCategory} Renewal` : 'Policy / Permit Renewal',
        });
      }
    }

    for (const { exp, source, defaultTitle } of latestByRenewalTrack.values()) {
      const resolved = getEffectiveRenewalExpiryDate(exp);
      if (!resolved) continue;
      const daysLeft = daysBetweenIsoDates(todayIso, resolved.expiryDate);
      if (daysLeft === null) continue;

      let status: MaintenanceAlertStatus = 'upcoming';
      if (daysLeft < 0) {
        status = 'overdue';
      } else if (daysLeft <= 30) {
        status = 'due_soon';
      }

      const subtitleParts: string[] = [];
      if (exp.vendor) subtitleParts.push(exp.vendor);
      if (resolved.isEstimated && exp.coverageMonths) {
        subtitleParts.push(`Est. from ${exp.coverageMonths} mo term`);
      }

      alerts.push({
        id: `${source}:${exp.id}`,
        vehicleId: vehicle.id,
        vehicleName: vehicle.name,
        vehicleColor: vehicle.color,
        isTrailer,
        source,
        title: defaultTitle,
        subtitle: subtitleParts.length > 0 ? subtitleParts.join(' · ') : undefined,
        status,
        expenseId: exp.id,
        serviceDate: exp.date,
        latestOdometer: latestOdo,
        nextDueDate: resolved.expiryDate,
        daysUntilDue: daysLeft,
        isEstimatedExpiry: resolved.isEstimated,
      });
    }
  }

  const priorityRank: Record<MaintenanceAlertStatus, number> = {
    overdue: 0,
    due_soon: 1,
    upcoming: 2,
  };

  return alerts.sort((a, b) => {
    if (priorityRank[a.status] !== priorityRank[b.status]) {
      return priorityRank[a.status] - priorityRank[b.status];
    }
    const aDays = a.daysUntilDue ?? a.daysUntilWarrantyExpires ?? 99999;
    const bDays = b.daysUntilDue ?? b.daysUntilWarrantyExpires ?? 99999;
    if (aDays !== bDays) return aDays - bDays;
    return (a.kmRemaining ?? 999999) - (b.kmRemaining ?? 999999);
  });
}

export function findDateRangeCandidateExpenses(
  trip: Pick<Trip, 'vehicleId'>,
  allExpenses: Expense[],
  startDate: string,
  endDate: string
): Expense[] {
  const safeStart = startDate.trim();
  const safeEnd = endDate.trim();
  return allExpenses
    .filter((exp) => {
      if (exp.vehicleId !== trip.vehicleId) return false;
      if (exp.type !== 'fuel' && exp.type !== 'operating') return false;
      if (safeStart && exp.date < safeStart) return false;
      if (safeEnd && exp.date > safeEnd) return false;
      return true;
    })
    .sort(compareExpensesAsc);
}

export function calculateTripStats(
  trip: Trip,
  allExpenses: Expense[],
  vehicle?: Vehicle
): TripSummaryStats {
  const assigned = allExpenses
    .filter((e) => e.tripId === trip.id && (e.type === 'fuel' || e.type === 'operating'))
    .sort(compareExpensesAsc);

  const tripFuel = assigned
    .filter((e) => e.type === 'fuel' && e.litres && e.litres > 0 && e.odometer > 0)
    .sort((a, b) => {
      if (a.odometer !== b.odometer) return a.odometer - b.odometer;
      return compareExpensesAsc(a, b);
    });

  let fuelSpend = 0;
  let operatingSpend = 0;
  let totalLitres = 0;
  let fillUpCount = 0;
  let operatingCount = 0;

  for (const exp of assigned) {
    if (exp.type === 'fuel') {
      fuelSpend += exp.totalCost;
      fillUpCount += 1;
      if (typeof exp.litres === 'number' && exp.litres > 0) {
        totalLitres += exp.litres;
      }
    } else if (exp.type === 'operating') {
      operatingSpend += exp.totalCost;
      operatingCount += 1;
    }
  }

  const totalSpend = fuelSpend + operatingSpend;

  const firstTripFuel = tripFuel[0];
  let anchorOdometer: number | null = null;
  let hasExplicitStart = false;

  if (
    typeof trip.startOdometer === 'number' &&
    Number.isFinite(trip.startOdometer) &&
    trip.startOdometer >= 0
  ) {
    anchorOdometer = trip.startOdometer;
    hasExplicitStart = true;
  } else if (firstTripFuel) {
    const priorFullFuel = allExpenses
      .filter(
        (e) =>
          e.vehicleId === trip.vehicleId &&
          e.tripId !== trip.id &&
          e.type === 'fuel' &&
          e.isFullTank !== false &&
          e.odometer > 0 &&
          e.odometer < firstTripFuel.odometer &&
          e.date <= firstTripFuel.date
      )
      .sort((a, b) => b.odometer - a.odometer)[0];

    if (priorFullFuel) {
      anchorOdometer = priorFullFuel.odometer;
    } else if (
      vehicle?.initialOdometerDate &&
      typeof vehicle.initialOdometer === 'number' &&
      vehicle.initialOdometer >= 0 &&
      vehicle.initialOdometer < firstTripFuel.odometer &&
      vehicle.initialOdometerDate <= firstTripFuel.date
    ) {
      anchorOdometer = vehicle.initialOdometer;
    }
  }

  const economyPoints: FuelEconomyPoint[] = [];
  const economyByExpenseId: Record<string, FuelEconomyPoint> = {};

  let lastFullOdometer: number | null =
    anchorOdometer !== null && firstTripFuel && firstTripFuel.odometer > anchorOdometer
      ? anchorOdometer
      : null;
  let accumulatedLitres = 0;
  let accumulatedPartials = false;
  let accumulatedTowing = false;
  let accumulatedOffRoad = false;

  for (const entry of tripFuel) {
    const isFull = entry.isFullTank !== false;
    const litres = entry.litres || 0;

    if (entry.missedFillUp) {
      lastFullOdometer = isFull ? entry.odometer : null;
      accumulatedLitres = 0;
      accumulatedPartials = false;
      accumulatedTowing = false;
      accumulatedOffRoad = false;
      continue;
    }

    if (lastFullOdometer === null) {
      if (isFull) {
        lastFullOdometer = entry.odometer;
        accumulatedLitres = 0;
        accumulatedPartials = false;
        accumulatedTowing = false;
        accumulatedOffRoad = false;
      }
      continue;
    }

    if (!isFull) {
      accumulatedLitres += litres;
      accumulatedPartials = true;
      if (entry.towing) accumulatedTowing = true;
      if (entry.isOffRoad) accumulatedOffRoad = true;
      continue;
    }

    const distanceKm = entry.odometer - lastFullOdometer;
    const litresUsed = accumulatedLitres + litres;
    const isTowing = Boolean(entry.towing || accumulatedTowing || trip.towing);
    const isOffRoad = Boolean(entry.isOffRoad || accumulatedOffRoad || trip.isOffRoad);

    if (distanceKm > 5 && litresUsed > 0) {
      const lPer100Km = (litresUsed / distanceKm) * 100;
      if (lPer100Km >= 2 && lPer100Km <= 60) {
        const grossPpl =
          entry.pricePerLitre && entry.pricePerLitre > 0
            ? entry.pricePerLitre
            : Number((entry.totalCost / litres).toFixed(4));
        const effPpl = getEffectivePricePerLitre(entry) ?? grossPpl;
        const pt: FuelEconomyPoint = {
          expenseId: entry.id,
          vehicleId: trip.vehicleId,
          vehicleName: vehicle?.name || 'Vehicle',
          date: entry.date,
          time: entry.time,
          odometer: entry.odometer,
          distanceKm,
          litresUsed,
          lPer100Km: Number(lPer100Km.toFixed(2)),
          mpgUs: lPer100KmToMpgUs(lPer100Km),
          towing: isTowing,
          isOffRoad,
          hadPartialFillUps: accumulatedPartials,
          costPerLitre: Number(grossPpl.toFixed(3)),
          effectivePricePerLitre: Number(effPpl.toFixed(3)),
        };
        economyPoints.push(pt);
        economyByExpenseId[entry.id] = pt;
      }
    }

    lastFullOdometer = entry.odometer;
    accumulatedLitres = 0;
    accumulatedPartials = false;
    accumulatedTowing = false;
    accumulatedOffRoad = false;
  }

  const positiveAssignedOdos = assigned
    .map((e) => e.odometer)
    .filter((o) => typeof o === 'number' && o > 0);
  const hasExplicitEnd =
    typeof trip.endOdometer === 'number' &&
    Number.isFinite(trip.endOdometer) &&
    trip.endOdometer > 0;

  let distanceKm = 0;
  let distanceSource: TripSummaryStats['distanceSource'] = 'none';
  let endOdometerUsed: number | null = null;

  if (hasExplicitStart && hasExplicitEnd && trip.endOdometer! > trip.startOdometer!) {
    distanceKm = trip.endOdometer! - trip.startOdometer!;
    distanceSource = 'odometer_bounds';
    endOdometerUsed = trip.endOdometer!;
  } else {
    const candidateEnds = [
      ...positiveAssignedOdos,
      ...(hasExplicitEnd ? [trip.endOdometer!] : []),
    ];
    const maxEnd = candidateEnds.length > 0 ? Math.max(...candidateEnds) : null;

    if (anchorOdometer !== null && maxEnd !== null && maxEnd > anchorOdometer) {
      distanceKm = maxEnd - anchorOdometer;
      distanceSource = 'fillups_with_anchor';
      endOdometerUsed = maxEnd;
    } else if (candidateEnds.length >= 2) {
      const minOdo = Math.min(...candidateEnds);
      const maxOdo = Math.max(...candidateEnds);
      if (maxOdo > minOdo) {
        distanceKm = maxOdo - minOdo;
        distanceSource = 'fillups_span';
        anchorOdometer = minOdo;
        endOdometerUsed = maxOdo;
      }
    }
  }

  const weightedAvg = (pts: FuelEconomyPoint[]): number | null => {
    if (pts.length === 0) return null;
    const dist = pts.reduce((acc, p) => acc + p.distanceKm, 0);
    const l = pts.reduce((acc, p) => acc + p.litresUsed, 0);
    if (dist <= 0) return null;
    return Number(((l / dist) * 100).toFixed(2));
  };

  let avgLPer100Km = weightedAvg(economyPoints);
  if (avgLPer100Km === null && distanceKm > 5 && totalLitres > 0) {
    const fallbackRatio = (totalLitres / distanceKm) * 100;
    if (fallbackRatio >= 2 && fallbackRatio <= 60) {
      avgLPer100Km = Number(fallbackRatio.toFixed(2));
    }
  }

  const unloadedPts = economyPoints.filter((p) => !p.towing && !p.isOffRoad);
  const towingPts = economyPoints.filter((p) => p.towing);
  const offRoadPts = economyPoints.filter((p) => p.isOffRoad && !p.towing);

  const unloadedLPer100Km = weightedAvg(unloadedPts);
  const unloadedMinLPer100Km =
    unloadedPts.length > 0 ? Math.min(...unloadedPts.map((p) => p.lPer100Km)) : null;
  const unloadedMaxLPer100Km =
    unloadedPts.length > 0 ? Math.max(...unloadedPts.map((p) => p.lPer100Km)) : null;

  const towingLPer100Km = weightedAvg(towingPts);
  const towingMinLPer100Km =
    towingPts.length > 0 ? Math.min(...towingPts.map((p) => p.lPer100Km)) : null;
  const towingMaxLPer100Km =
    towingPts.length > 0 ? Math.max(...towingPts.map((p) => p.lPer100Km)) : null;

  const offRoadLPer100Km = weightedAvg(offRoadPts);
  const offRoadMinLPer100Km =
    offRoadPts.length > 0 ? Math.min(...offRoadPts.map((p) => p.lPer100Km)) : null;
  const offRoadMaxLPer100Km =
    offRoadPts.length > 0 ? Math.max(...offRoadPts.map((p) => p.lPer100Km)) : null;

  const startMs = parseUtcDateMs(trip.startDate);
  const latestAssignedDate = assigned.length > 0 ? assigned[assigned.length - 1].date : null;
  const effectiveEndDate =
    trip.endDate ||
    (latestAssignedDate && latestAssignedDate >= trip.startDate
      ? latestAssignedDate
      : trip.startDate);
  const endMs = parseUtcDateMs(effectiveEndDate);

  let tripDays = 1;
  if (startMs !== null && endMs !== null && endMs >= startMs) {
    tripDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
  }

  const fuelCostPerKm = distanceKm > 0 ? fuelSpend / distanceKm : null;
  const totalCostPerKm = distanceKm > 0 ? totalSpend / distanceKm : null;
  const avgCostPerFillUp = fillUpCount > 0 ? fuelSpend / fillUpCount : null;
  const costPerDay = tripDays > 0 && totalSpend > 0 ? totalSpend / tripDays : null;
  const kmPerDay = tripDays > 0 && distanceKm > 0 ? distanceKm / tripDays : null;

  return {
    tripId: trip.id,
    distanceKm,
    distanceSource,
    anchorOdometer,
    endOdometerUsed,
    fuelSpend,
    operatingSpend,
    totalSpend,
    totalLitres: Number(totalLitres.toFixed(2)),
    fillUpCount,
    operatingCount,
    stopCount: assigned.length,
    avgLPer100Km,
    unloadedLPer100Km,
    unloadedMinLPer100Km,
    unloadedMaxLPer100Km,
    unloadedSpanCount: unloadedPts.length,
    towingLPer100Km,
    towingMinLPer100Km,
    towingMaxLPer100Km,
    towingSpanCount: towingPts.length,
    offRoadLPer100Km,
    offRoadMinLPer100Km,
    offRoadMaxLPer100Km,
    offRoadSpanCount: offRoadPts.length,
    fuelCostPerKm,
    totalCostPerKm,
    avgCostPerFillUp,
    tripDays,
    costPerDay,
    kmPerDay,
    economyPoints,
    economyByExpenseId,
  };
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

export function exportExpensesToCsv(
  expenses: Expense[],
  vehicles: Vehicle[],
  trips: Trip[] = []
): string {
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v.name]));
  const tripMap = new Map(trips.map((t) => [t.id, t.name]));
  const headers = [
    'Date',
    'Time',
    'Vehicle',
    'Trailer',
    'Trip',
    'Type',
    'SubCategory',
    'Odometer_km',
    'TotalCost_CAD',
    'EntryCurrency',
    'OriginalTotalCost',
    'ExchangeRateToCAD',
    'Litres',
    'OriginalVolume',
    'OriginalVolumeUnit',
    'PricePerLitre',
    'PumpDiscountPerLitre',
    'FullTank',
    'MissedFillUp',
    'FuelGrade',
    'Towing',
    'OffRoad',
    'CoverageMonths',
    'NextDueOdometer_km',
    'NextDueDate',
    'WarrantyExpires',
    'Vendor',
    'Brand',
    'Latitude',
    'Longitude',
    'Notes',
    'SubmittedBy',
  ];

  const lines = [
    headers.join(','),
    ...expenses.map((e) =>
      [
        e.date,
        e.time || '',
        vehicleMap.get(e.vehicleId) || e.vehicleId,
        e.trailerId ? vehicleMap.get(e.trailerId) || e.trailerId : '',
        e.tripId ? tripMap.get(e.tripId) || e.tripId : '',
        e.type,
        e.subCategory || '',
        e.odometer,
        e.totalCost.toFixed(2),
        e.currency || 'CAD',
        e.originalTotalCost !== undefined ? e.originalTotalCost.toFixed(2) : '',
        e.exchangeRateToCad ?? '',
        e.litres ?? '',
        e.originalVolume ?? '',
        e.originalVolumeUnit || '',
        e.pricePerLitre !== undefined ? e.pricePerLitre.toFixed(3) : '',
        e.pumpDiscountPerLitre !== undefined ? e.pumpDiscountPerLitre.toFixed(3) : '',
        e.type === 'fuel' ? (e.isFullTank !== false ? 'Yes' : 'No') : '',
        e.type === 'fuel' ? (e.missedFillUp ? 'Yes' : 'No') : '',
        e.fuelGrade || '',
        e.type === 'fuel' ? (e.towing ? 'Yes' : 'No') : '',
        e.type === 'fuel' ? (e.isOffRoad ? 'Yes' : 'No') : '',
        e.coverageMonths ?? '',
        e.type === 'maintenance' ? e.nextDueOdometer ?? '' : '',
        e.type !== 'fuel' ? e.nextDueDate || '' : '',
        e.type === 'maintenance' ? e.warrantyExpires || '' : '',
        e.vendor,
        e.brand || '',
        e.latitude ?? '',
        e.longitude ?? '',
        e.notes,
        e.submittedBy,
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];

  return lines.join('\n');
}

export function exportTripReportToCsv(
  trip: Trip,
  stats: TripSummaryStats,
  tripExpenses: Expense[],
  vehicle?: Vehicle
): string {
  const summaryRows = [
    ['Trip Report', trip.name],
    ['Vehicle', vehicle?.name || trip.vehicleId],
    ['Category', TRIP_CATEGORY_META[trip.category].label],
    ['Status', trip.status],
    ['Towing', trip.towing ? 'Yes' : 'No'],
    ['Off-Road', trip.isOffRoad ? 'Yes' : 'No'],
    ['Dates', `${trip.startDate} to ${trip.endDate || 'Ongoing'}`],
    ['Trip Distance (km)', stats.distanceKm],
    ['Total Trip Cost', stats.totalSpend.toFixed(2)],
    ['Fuel Cost', stats.fuelSpend.toFixed(2)],
    ['Operating Cost', stats.operatingSpend.toFixed(2)],
    ['Total Litres (L)', stats.totalLitres.toFixed(2)],
    ['Trip Avg L/100km', stats.avgLPer100Km !== null ? stats.avgLPer100Km.toFixed(2) : ''],
    ['Cost per km', stats.totalCostPerKm !== null ? stats.totalCostPerKm.toFixed(3) : ''],
    ['Trip Days', stats.tripDays],
    ['Notes', trip.notes],
    [],
  ];

  const headers = [
    'Date',
    'Time',
    'Type',
    'SubCategory',
    'Odometer_km',
    'Interval_km',
    'Litres',
    'PricePerLitre',
    'L_per_100km',
    'TotalCost',
    'Currency',
    'FullTank',
    'Towing',
    'OffRoad',
    'Vendor',
    'Brand',
    'Latitude',
    'Longitude',
    'Notes',
  ];

  const sorted = [...tripExpenses].sort(compareExpensesAsc);

  const lines = [
    ...summaryRows.map((row) => row.map(escapeCsvCell).join(',')),
    headers.join(','),
    ...sorted.map((e) => {
      const pt = stats.economyByExpenseId[e.id];
      return [
        e.date,
        e.time || '',
        e.type,
        e.subCategory || '',
        e.odometer,
        pt ? pt.distanceKm : '',
        e.litres ?? '',
        e.pricePerLitre !== undefined ? e.pricePerLitre.toFixed(3) : '',
        pt ? pt.lPer100Km.toFixed(2) : '',
        e.totalCost.toFixed(2),
        e.currency || 'CAD',
        e.type === 'fuel' ? (e.isFullTank !== false ? 'Yes' : 'No') : '',
        e.type === 'fuel' ? (e.towing ? 'Yes' : 'No') : '',
        e.type === 'fuel' ? (e.isOffRoad ? 'Yes' : 'No') : '',
        e.vendor,
        e.brand || '',
        e.latitude ?? '',
        e.longitude ?? '',
        e.notes,
      ]
        .map(escapeCsvCell)
        .join(',');
    }),
  ];

  return lines.join('\n');
}

export function exportVehicleReportToCsv(
  vehicle: Vehicle,
  latestOdometer: number,
  kpis: KpiSummary,
  planStatuses: MaintenancePlanItemStatus[],
  maintenanceExpenses: Expense[],
  tireSets: TireSet[],
  tireEvents: TireEvent[],
  accessoriesExpenses: Expense[] = []
): string {
  const reportDate = new Date().toISOString().slice(0, 10);
  const accessoriesTotal = accessoriesExpenses.reduce((sum, e) => sum + e.totalCost, 0);
  const summaryRows: (string | number)[][] = [
    ['RigStats Vehicle Health & Maintenance Report'],
    ['Generated On', reportDate],
    ['Vehicle', vehicle.name],
    ['Year / Make / Model', `${vehicle.year} ${vehicle.make} ${vehicle.model}`],
    ['Tank Capacity (L)', vehicle.fuelTankCapacityLitres ?? ''],
    ['Purchase Date', vehicle.purchaseDate || ''],
    [
      'Purchase Price',
      typeof vehicle.purchasePrice === 'number'
        ? `${vehicle.purchasePrice.toFixed(2)} ${vehicle.purchaseCurrency || 'CAD'}`
        : '',
    ],
    ['Dealer / Seller', vehicle.purchaseDealer || ''],
    ['Purchase / Starting Odometer (km)', vehicle.initialOdometer],
    ['Current Odometer (km)', latestOdometer],
    ['Distance Driven Since Purchase (km)', Math.max(0, latestOdometer - vehicle.initialOdometer)],
    ['VIN', vehicle.vin || ''],
    ['License Plate', vehicle.licensePlate || ''],
    ['Fuel Type', vehicle.fuelType],
    ['Tracked Distance (km)', Math.round(kpis.totalDistanceKm)],
    ['Lifetime Operating Spend', kpis.totalSpend.toFixed(2)],
    ['Maintenance & Consumables Spend', kpis.maintenanceSpend.toFixed(2)],
    ['Accessories & Upgrades Spend', accessoriesTotal.toFixed(2)],
    ['Fuel Spend', kpis.fuelSpend.toFixed(2)],
    ['Avg Fuel Economy (L/100km)', kpis.avgLPer100Km !== null ? kpis.avgLPer100Km.toFixed(2) : ''],
    ['Total Cost per km', kpis.totalCostPerKm !== null ? kpis.totalCostPerKm.toFixed(3) : ''],
    [],
    ['MANUFACTURER MAINTENANCE PLAN'],
    [
      'Service Item',
      'Category',
      'Status',
      'User_Override',
      'Interval_km',
      'Interval_Months',
      'Last_Done_Date',
      'Last_Done_Odometer_km',
      'Next_Due_Odometer_km',
      'Km_Remaining',
      'Next_Due_Date',
      'Days_Remaining',
      'Est_Due_Date_By_Pace',
      'Notes',
    ],
    ...planStatuses
      .filter((s) => s.item.isEnabled)
      .map((s) => [
        s.item.title,
        s.item.subCategory,
        s.status === 'overdue'
          ? 'Overdue'
          : s.status === 'due_soon'
          ? 'Due Soon'
          : s.status === 'upcoming'
          ? 'Upcoming'
          : 'On Track',
        s.hasDueOverride ? 'Yes' : 'No',
        s.item.intervalKm ?? '',
        s.item.intervalMonths ?? '',
        s.lastDoneDate ?? '',
        s.lastDoneOdometer ?? '',
        s.nextDueOdometer ?? '',
        s.kmRemaining ?? '',
        s.nextDueDate ?? '',
        s.daysRemaining ?? '',
        s.estimatedDateByUsage ?? '',
        s.item.notes,
      ]),
    [],
    ['ACCESSORIES & UPGRADES'],
    ['Date', 'Odometer_km', 'Vendor', 'Brand', 'Cost', 'Currency', 'Notes'],
    ...[...accessoriesExpenses]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((e) => [
        e.date,
        e.odometer,
        e.vendor,
        e.brand || '',
        e.totalCost.toFixed(2),
        e.currency || 'CAD',
        e.notes,
      ]),
    [],
    ['TIRE SETS'],
    ['Name', 'Season', 'Status', 'Size', 'Lifetime_km', 'Current_Stint_km', 'Latest_Avg_Tread_mm'],
    ...tireSets
      .filter((t) => t.vehicleId === vehicle.id)
      .map((t) => {
        const stats = calculateTireSetStats(
          t,
          tireEvents,
          latestOdometer,
          maintenanceExpenses,
          planStatuses.map((s) => s.item)
        );
        return [
          t.name,
          t.season,
          t.status,
          t.size,
          stats.totalKm,
          stats.currentStintKm,
          stats.latestTreadAvgMm ?? '',
        ];
      }),
    [],
    ['MAINTENANCE & CONSUMABLES HISTORY'],
    [
      'Date',
      'Odometer_km',
      'Category',
      'Vendor',
      'Cost',
      'Currency',
      'NextDueOdometer_km',
      'NextDueDate',
      'WarrantyExpires',
      'Notes',
    ],
    ...[...maintenanceExpenses]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((e) => [
        e.date,
        e.odometer,
        e.subCategory || 'Maintenance',
        e.vendor,
        e.totalCost.toFixed(2),
        e.currency || 'CAD',
        e.nextDueOdometer ?? '',
        e.nextDueDate ?? '',
        e.warrantyExpires ?? '',
        e.notes,
      ]),
  ];

  return summaryRows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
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
 * Resolves inclusive YYYY-MM-DD start/end bounds for the Dashboard Historical Fuel Prices chart.
 */
export function getFuelPricePeriodBounds(
  period: FuelPriceTimePeriod,
  referenceDate: Date = new Date()
): { start: string | null; end: string | null } {
  const end = referenceDate.toISOString().slice(0, 10);
  if (period === 'all') {
    return { start: null, end: null };
  }
  if (period === 'ytd') {
    return { start: `${referenceDate.getFullYear()}-01-01`, end };
  }
  const startDate = new Date(referenceDate.getTime());
  if (period === '30d') {
    startDate.setDate(startDate.getDate() - 30);
  } else if (period === '90d') {
    startDate.setDate(startDate.getDate() - 90);
  } else if (period === '6m') {
    startDate.setMonth(startDate.getMonth() - 6);
  } else {
    startDate.setFullYear(startDate.getFullYear() - 1);
  }
  return { start: startDate.toISOString().slice(0, 10), end };
}

/**
 * Builds the chronological fuel price per litre history (net CAD/L after pump discounts)
 * along with a 5-fill trailing rolling average and period summary statistics.
 */
export function calculateFuelPriceHistory(
  expenses: Expense[],
  vehicles: Vehicle[],
  options: {
    period?: FuelPriceTimePeriod;
    fuelGrade?: FuelGrade | 'all';
    referenceDate?: Date;
    resolveLocationLabel?: (lat: number, lon: number) => string | undefined;
  } = {}
): FuelPricePeriodSummary {
  const { period = '12m', fuelGrade = 'all', referenceDate, resolveLocationLabel } = options;
  const { start, end } = getFuelPricePeriodBounds(period, referenceDate);
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));

  const fuelEntries = expenses
    .filter((exp) => {
      if (exp.type !== 'fuel' || exp.isDraft === true) return false;
      if (fuelGrade !== 'all' && (exp.fuelGrade || 'Regular') !== fuelGrade) return false;
      if (start && exp.date < start) return false;
      if (end && exp.date > end) return false;
      const eff = getEffectivePricePerLitre(exp);
      return eff !== null && eff > 0;
    })
    .sort(compareExpensesAsc);

  const points: FuelPricePoint[] = [];
  let weightedSum = 0;
  let totalLitres = 0;
  let arithmeticSum = 0;
  let totalDiscountSaved = 0;
  let minPoint: FuelPricePoint | null = null;
  let maxPoint: FuelPricePoint | null = null;

  for (let i = 0; i < fuelEntries.length; i += 1) {
    const exp = fuelEntries[i];
    const effective = getEffectivePricePerLitre(exp)!;
    const discount =
      typeof exp.pumpDiscountPerLitre === 'number' && exp.pumpDiscountPerLitre > 0
        ? exp.pumpDiscountPerLitre
        : 0;
    const posted =
      typeof exp.pricePerLitre === 'number' && exp.pricePerLitre > 0
        ? exp.pricePerLitre
        : Number((effective + discount).toFixed(4));

    const windowStart = Math.max(0, i - 4);
    let windowSum = effective;
    for (let j = windowStart; j < i; j += 1) {
      windowSum += points[j].effectivePricePerLitre;
    }
    const rollingAvg = Number((windowSum / (i - windowStart + 1)).toFixed(4));

    const veh = vehicleMap.get(exp.vehicleId);
    const locationLabel =
      typeof exp.latitude === 'number' &&
      typeof exp.longitude === 'number' &&
      resolveLocationLabel
        ? resolveLocationLabel(exp.latitude, exp.longitude)
        : undefined;

    const pt: FuelPricePoint = {
      expenseId: exp.id,
      date: exp.date,
      time: exp.time,
      vehicleId: exp.vehicleId,
      vehicleName: veh?.name || 'Vehicle',
      vehicleColor: veh?.color || '#C96F43',
      postedPricePerLitre: posted,
      effectivePricePerLitre: effective,
      pumpDiscountPerLitre: discount,
      rollingAvgPricePerLitre: rollingAvg,
      litres: exp.litres,
      totalCost: exp.totalCost,
      fuelGrade: exp.fuelGrade || 'Regular',
      vendor: exp.vendor,
      brand: exp.brand,
      locationLabel,
      currency: exp.currency,
    };

    points.push(pt);
    arithmeticSum += effective;
    if (typeof exp.litres === 'number' && exp.litres > 0) {
      weightedSum += effective * exp.litres;
      totalLitres += exp.litres;
      if (discount > 0) {
        totalDiscountSaved += discount * exp.litres;
      }
    }

    if (!minPoint || effective < minPoint.effectivePricePerLitre) {
      minPoint = pt;
    }
    if (!maxPoint || effective > maxPoint.effectivePricePerLitre) {
      maxPoint = pt;
    }
  }

  if (points.length === 0) {
    return {
      points: [],
      startDate: start,
      endDate: end,
      latestPrice: null,
      latestPoint: null,
      averagePrice: null,
      minPrice: null,
      minPoint: null,
      maxPrice: null,
      maxPoint: null,
      deltaFromStart: null,
      deltaPct: null,
      totalDiscountSaved: 0,
    };
  }

  const firstPoint = points[0];
  const latestPoint = points[points.length - 1];
  const averagePrice =
    totalLitres > 0
      ? Number((weightedSum / totalLitres).toFixed(4))
      : Number((arithmeticSum / points.length).toFixed(4));
  const deltaFromStart =
    points.length >= 2
      ? Number((latestPoint.effectivePricePerLitre - firstPoint.effectivePricePerLitre).toFixed(4))
      : null;
  const deltaPct =
    deltaFromStart !== null && firstPoint.effectivePricePerLitre > 0
      ? Number(((deltaFromStart / firstPoint.effectivePricePerLitre) * 100).toFixed(1))
      : null;

  return {
    points,
    startDate: start,
    endDate: end,
    latestPrice: latestPoint.effectivePricePerLitre,
    latestPoint,
    averagePrice,
    minPrice: minPoint?.effectivePricePerLitre ?? null,
    minPoint,
    maxPrice: maxPoint?.effectivePricePerLitre ?? null,
    maxPoint,
    deltaFromStart,
    deltaPct,
    totalDiscountSaved: Number(totalDiscountSaved.toFixed(2)),
  };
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
    }
  }

  return next;
}

// ============================================================================
// Dynamic Auto Trip Detection
// ============================================================================

const SHORT_MONTHS = [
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

function formatSuggestedTripName(startDate: string, hasUsd: boolean): string {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(startDate);
  if (!match) return hasUsd ? 'US Road Trip' : 'Road Trip';
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const mon = SHORT_MONTHS[monthIdx] || 'Road';
  return hasUsd ? `${mon} ${year} US Road Trip` : `${mon} ${year} Road Trip`;
}

function computeNumericMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface DetectSuggestedTripsOptions {
  dismissedKeys?: Iterable<string>;
  fallbackBaselineKmPerDay?: number;
  maxClusterGapDays?: number;
}

export interface SuggestedTripsDetectionResult {
  baselineKmPerDay: number;
  suggestions: SuggestedTrip[];
}

/**
 * Dynamically detects likely road trips from unlinked fuel history for a vehicle:
 * - Step A: Computes vehicle baseline daily driving pace (median km/day over >= 5 real intervals, fallback 50 km/day).
 * - Step B: Flags unlinked, non-overlapping fuel legs with high pace, rapid long legs, USD currency, towing, or off-road.
 * - Step C: Clusters consecutive flagged legs within <= 4 days and retains trips >= 400 km or >= 2 fuel stops.
 */
export function detectSuggestedTripsWithMeta(
  expenses: Expense[],
  trips: Trip[],
  vehicle: Pick<Vehicle, 'id'> | null | undefined,
  options?: DetectSuggestedTripsOptions
): SuggestedTripsDetectionResult {
  const fallbackBaseline = options?.fallbackBaselineKmPerDay ?? 50;
  const maxGapDays = options?.maxClusterGapDays ?? 4;
  if (!vehicle?.id) {
    return { baselineKmPerDay: fallbackBaseline, suggestions: [] };
  }

  const dismissedSet = new Set<string>(options?.dismissedKeys ?? []);

  // Step A: Real, non-deleted fuel expenses with verified odometer > 0
  const fuelEntries = expenses
    .filter(
      (e) =>
        e.vehicleId === vehicle.id &&
        e.type === 'fuel' &&
        !e.deletedAt &&
        e.isDraft !== true &&
        typeof e.odometer === 'number' &&
        e.odometer > 0 &&
        !e.odometerEstimated &&
        /^\d{4}-\d{2}-\d{2}$/.test(e.date)
    )
    .sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      if (a.odometer !== b.odometer) return a.odometer - b.odometer;
      return (a.time || '').localeCompare(b.time || '');
    });

  const paceSamples: number[] = [];
  for (let i = 1; i < fuelEntries.length; i++) {
    const prev = fuelEntries[i - 1];
    const curr = fuelEntries[i];
    if (curr.missedFillUp === true) continue;
    const dist = curr.odometer - prev.odometer;
    if (dist <= 0) continue;
    const days = Math.max(1, daysBetweenIsoDates(prev.date, curr.date) ?? 1);
    paceSamples.push(dist / days);
  }

  const baselineKmPerDay =
    paceSamples.length >= 5
      ? Math.max(1, Number(computeNumericMedian(paceSamples).toFixed(1)))
      : fallbackBaseline;

  // Existing non-deleted trip date ranges for this vehicle
  const existingTripRanges = trips
    .filter((t) => t.vehicleId === vehicle.id && !t.deletedAt && /^\d{4}-\d{2}-\d{2}$/.test(t.startDate))
    .map((t) => ({
      startDate: t.startDate,
      endDate: t.endDate && /^\d{4}-\d{2}-\d{2}$/.test(t.endDate) ? t.endDate : t.startDate,
    }));

  const isInsideExistingTrip = (dateStr: string): boolean =>
    existingTripRanges.some((r) => dateStr >= r.startDate && dateStr <= r.endDate);

  // Step B: Flag unlinked, non-overlapping travel legs
  interface FlaggedLeg {
    expense: Expense;
    prevOdometer: number | null;
    distanceKm: number;
    kmPerDay: number;
    highPace: boolean;
    longLeg: boolean;
  }

  const flaggedLegs: FlaggedLeg[] = [];
  const highPaceThreshold = Math.max(baselineKmPerDay * 2.5, 150);

  for (let i = 0; i < fuelEntries.length; i++) {
    const curr = fuelEntries[i];
    if (curr.tripId || isInsideExistingTrip(curr.date)) continue;

    const prev = i > 0 ? fuelEntries[i - 1] : null;
    const rawDist =
      prev && !curr.missedFillUp && curr.odometer > prev.odometer
        ? curr.odometer - prev.odometer
        : 0;
    const calendarDays = prev ? Math.max(1, daysBetweenIsoDates(prev.date, curr.date) ?? 1) : 1;
    const kmPerDay = rawDist > 0 ? rawDist / calendarDays : 0;

    const highPace = kmPerDay >= highPaceThreshold;
    const longLeg = calendarDays <= 2 && rawDist >= 250;
    const isUsd = curr.currency === 'USD';
    const isTow = curr.towing === true;
    const isOffRoad = curr.isOffRoad === true;

    if (highPace || longLeg || isUsd || isTow || isOffRoad) {
      flaggedLegs.push({
        expense: curr,
        prevOdometer: prev && prev.odometer < curr.odometer ? prev.odometer : null,
        distanceKm: rawDist,
        kmPerDay,
        highPace,
        longLeg,
      });
    }
  }

  // Step C: Cluster consecutive flagged legs within <= 4 days
  const clusters: FlaggedLeg[][] = [];
  for (const leg of flaggedLegs) {
    const activeCluster = clusters[clusters.length - 1];
    if (!activeCluster) {
      clusters.push([leg]);
      continue;
    }
    const prevLeg = activeCluster[activeCluster.length - 1];
    const gapDays = daysBetweenIsoDates(prevLeg.expense.date, leg.expense.date);
    if (gapDays !== null && gapDays >= 0 && gapDays <= maxGapDays) {
      activeCluster.push(leg);
    } else {
      clusters.push([leg]);
    }
  }

  const suggestions: SuggestedTrip[] = [];
  for (const cluster of clusters) {
    const first = cluster[0];
    const last = cluster[cluster.length - 1];
    const startDate = first.expense.date;
    const endDate = last.expense.date;
    const key = `${vehicle.id}:${startDate}:${endDate}`;
    if (dismissedSet.has(key)) continue;

    const startOdometer = first.prevOdometer ?? first.expense.odometer;
    const endOdometer = last.expense.odometer;
    const odoSpan =
      startOdometer !== null && endOdometer !== null && endOdometer > startOdometer
        ? endOdometer - startOdometer
        : 0;
    const legSum = cluster.reduce((sum, l) => sum + l.distanceKm, 0);
    const distanceKm = Math.round(Math.max(odoSpan, legSum));
    const fuelStopCount = cluster.length;

    if (distanceKm < 400 && fuelStopCount < 2) continue;

    const spanDays = Math.max(1, (daysBetweenIsoDates(startDate, endDate) ?? 0) + 1);
    const avgKmPerDay = Number((distanceKm / spanDays).toFixed(1));
    const totalFuelCost = Number(
      cluster.reduce((sum, l) => sum + (Number.isFinite(l.expense.totalCost) ? l.expense.totalCost : 0), 0).toFixed(2)
    );
    const hasUsd = cluster.some((l) => l.expense.currency === 'USD');
    const hasTowing = cluster.some((l) => l.expense.towing === true);
    const hasOffRoad = cluster.some((l) => l.expense.isOffRoad === true);
    const suggestedName = formatSuggestedTripName(startDate, hasUsd);

    const reasons: string[] = [];
    if (baselineKmPerDay > 0 && avgKmPerDay >= baselineKmPerDay * 1.5) {
      reasons.push(
        `${Math.round(avgKmPerDay)} km/day (${(avgKmPerDay / baselineKmPerDay).toFixed(1)}× normal)`
      );
    } else if (distanceKm >= 400) {
      reasons.push(`${formatNumber(distanceKm)} km span`);
    }
    if (fuelStopCount >= 2) reasons.push(`${fuelStopCount} fuel stops`);
    if (hasUsd) reasons.push('US fuel stops');
    if (hasTowing) reasons.push('towing logged');
    if (hasOffRoad) reasons.push('off-road logged');

    suggestions.push({
      key,
      vehicleId: vehicle.id,
      startDate,
      endDate,
      startOdometer,
      endOdometer,
      distanceKm,
      days: spanDays,
      avgKmPerDay,
      baselineKmPerDay,
      expenseIds: cluster.map((l) => l.expense.id),
      fuelStopCount,
      totalFuelCost,
      hasUsd,
      hasTowing,
      hasOffRoad,
      suggestedName,
      reason: reasons.join(' · ') || 'High-distance travel cluster',
    });
  }

  suggestions.sort((a, b) => b.startDate.localeCompare(a.startDate));
  return { baselineKmPerDay, suggestions };
}

export function detectSuggestedTrips(
  expenses: Expense[],
  trips: Trip[],
  vehicle: Pick<Vehicle, 'id'> | null | undefined,
  options?: DetectSuggestedTripsOptions
): SuggestedTrip[] {
  return detectSuggestedTripsWithMeta(expenses, trips, vehicle, options).suggestions;
}

// ============================================================================
// Maintenance Item Transaction History Helpers
// ============================================================================

export const MAINTENANCE_EXCLUDED_MATCHES_STORAGE_KEY =
  'rigstats_maint_excluded_fallback_matches_v1';

export interface MaintenanceItemMatchedTransaction {
  expense: Expense;
  matchKind: 'explicit' | 'fallback';
}

export function loadExcludedMaintenanceMatches(): Record<string, string[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MAINTENANCE_EXCLUDED_MATCHES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, string[]> = {};
    for (const [planId, ids] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(ids)) {
        result[planId] = ids.filter((id): id is string => typeof id === 'string' && id.length > 0);
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveExcludedMaintenanceMatches(map: Record<string, string[]>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MAINTENANCE_EXCLUDED_MATCHES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getMaintenanceItemMatchedTransactions(
  item: MaintenancePlanItem,
  expenses: Expense[],
  excludedFallbackIds?: ReadonlySet<string> | string[]
): MaintenanceItemMatchedTransaction[] {
  const excludedSet =
    excludedFallbackIds instanceof Set
      ? excludedFallbackIds
      : Array.isArray(excludedFallbackIds)
      ? new Set(excludedFallbackIds)
      : undefined;

  const matches: MaintenanceItemMatchedTransaction[] = [];
  for (const exp of expenses) {
    if (exp.deletedAt) continue;
    if (exp.vehicleId !== item.vehicleId) continue;
    if (exp.type !== 'maintenance') continue;

    if (hasExplicitMaintenancePlanLink(item, exp)) {
      matches.push({ expense: exp, matchKind: 'explicit' });
    } else if (!excludedSet?.has(exp.id) && matchesMaintenancePlanItemFallback(item, exp)) {
      matches.push({ expense: exp, matchKind: 'fallback' });
    }
  }

  return matches.sort(
    (a, b) =>
      b.expense.date.localeCompare(a.expense.date) ||
      (b.expense.odometer || 0) - (a.expense.odometer || 0)
  );
}

/**
 * Returns split line items on an expense that specifically correspond to a maintenance plan item
 * (preferring explicit maintenancePlanId links, falling back to keyword/title matches on line labels).
 */
export function getMatchedLineItemsForMaintenanceItem(
  expense: Expense,
  item: MaintenancePlanItem | null
): { lineItems: NonNullable<Expense['lineItems']>; matchedAmount: number } | null {
  if (!item || !Array.isArray(expense.lineItems) || expense.lineItems.length === 0) {
    return null;
  }
  const explicit = expense.lineItems.filter((li) => li.maintenancePlanId === item.id);
  if (explicit.length > 0) {
    const matchedAmount = Number(
      explicit.reduce((sum, li) => sum + (Number.isFinite(li.amount) ? li.amount : 0), 0).toFixed(2)
    );
    return { lineItems: explicit, matchedAmount };
  }

  const keywords = item.matchKeywords
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 2);
  const titleLower = item.title.trim().toLowerCase();

  const keywordMatched = expense.lineItems.filter((li) => {
    const text = `${li.label || ''} ${li.subCategory || ''} ${li.notes || ''}`.toLowerCase();
    if (keywords.length > 0 && keywords.some((kw) => text.includes(kw))) return true;
    if (titleLower.length >= 4 && text.includes(titleLower)) return true;
    return false;
  });

  if (keywordMatched.length > 0 && keywordMatched.length < expense.lineItems.length) {
    const matchedAmount = Number(
      keywordMatched
        .reduce((sum, li) => sum + (Number.isFinite(li.amount) ? li.amount : 0), 0)
        .toFixed(2)
    );
    return { lineItems: keywordMatched, matchedAmount };
  }
  return null;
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



