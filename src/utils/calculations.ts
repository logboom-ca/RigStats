import {
  CATEGORY_META,
  TRIP_CATEGORY_META,
  type CategoryBreakdownItem,
  type DashboardFilters,
  type Expense,
  type ExpenseType,
  type FuelEconomyPoint,
  type KpiSummary,
  type MonthlyCostPoint,
  type Trip,
  type TripSummaryStats,
  type Vehicle,
  type VehicleComparisonRow,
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

export function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat('en-CA', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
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

/**
 * Accurate full-tank fuel economy math:
 * Sorts each vehicle's fuel logs chronologically by odometer (then date, then time).
 * When a vehicle has an explicit `initialOdometerDate` baseline anchor, initializes
 * `lastFullOdometer` from `vehicle.initialOdometer` so the very first fill-up calculates
 * a real L/100km span (e.g., 0 km -> 588 km). Partial fill-ups (`isFullTank === false`)
 * roll their litres forward until the next full tank.
 */
export function calculateFuelEconomySeries(
  allExpenses: Expense[],
  vehicles: Vehicle[],
  dateBounds?: { start: string | null; end: string | null }
): FuelEconomyPoint[] {
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));
  const fuelByVehicle = new Map<string, Expense[]>();

  for (const exp of allExpenses) {
    if (exp.type !== 'fuel' || !exp.litres || exp.litres <= 0 || exp.odometer <= 0) continue;
    const list = fuelByVehicle.get(exp.vehicleId) || [];
    list.push(exp);
    fuelByVehicle.set(exp.vehicleId, list);
  }

  const points: FuelEconomyPoint[] = [];

  for (const [vehicleId, fuelLogs] of fuelByVehicle.entries()) {
    const vehicle = vehicleMap.get(vehicleId);
    const sorted = [...fuelLogs].sort((a, b) => {
      if (a.odometer !== b.odometer) return a.odometer - b.odometer;
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return (a.time || '').localeCompare(b.time || '');
    });

    // Anchor first interval to vehicle starting odometer ONLY when an explicit baseline date is set
    const hasExplicitBaseline =
      Boolean(vehicle?.initialOdometerDate) &&
      typeof vehicle?.initialOdometer === 'number' &&
      vehicle.initialOdometer >= 0 &&
      sorted.length > 0 &&
      sorted[0].date >= (vehicle?.initialOdometerDate || '') &&
      sorted[0].odometer > (vehicle?.initialOdometer ?? 0);

    let lastFullOdometer: number | null = hasExplicitBaseline
      ? vehicle!.initialOdometer
      : null;
    let accumulatedLitres = 0;
    let accumulatedPartials = false;
    let accumulatedTowing = false;

    for (const entry of sorted) {
      const isFull = entry.isFullTank !== false;
      const litres = entry.litres || 0;

      if (lastFullOdometer === null) {
        // Need an anchor full tank before computing consumption
        if (isFull) {
          lastFullOdometer = entry.odometer;
          accumulatedLitres = 0;
          accumulatedPartials = false;
          accumulatedTowing = false;
        }
        continue;
      }

      if (!isFull) {
        accumulatedLitres += litres;
        accumulatedPartials = true;
        if (entry.towing) accumulatedTowing = true;
        continue;
      }

      const distanceKm = entry.odometer - lastFullOdometer;
      const totalLitres = accumulatedLitres + litres;
      const isTowing = Boolean(entry.towing || accumulatedTowing);

      if (distanceKm > 5 && totalLitres > 0) {
        const lPer100Km = (totalLitres / distanceKm) * 100;
        // Guard against wildly corrupt odometer typos while preserving real heavy towing up to 60 L/100km
        if (lPer100Km >= 2 && lPer100Km <= 60) {
          const inDateBounds =
            (!dateBounds?.start || entry.date >= dateBounds.start) &&
            (!dateBounds?.end || entry.date <= dateBounds.end);

          if (inDateBounds) {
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
              towing: isTowing,
              hadPartialFillUps: accumulatedPartials,
              costPerLitre:
                entry.pricePerLitre && entry.pricePerLitre > 0
                  ? entry.pricePerLitre
                  : Number((entry.totalCost / litres).toFixed(3)),
            });
          }
        }
      }

      lastFullOdometer = entry.odometer;
      accumulatedLitres = 0;
      accumulatedPartials = false;
      accumulatedTowing = false;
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
  const odoReadings = vehicleExpenses
    .map((e) => e.odometer)
    .filter((o) => typeof o === 'number' && o > 0);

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

  const byVehicle = new Map<string, Expense[]>();
  const dateTimestamps: number[] = [];

  for (const exp of filteredExpenses) {
    if (exp.type === 'fuel') {
      fuelSpend += exp.totalCost;
      fillUpCount += 1;
      if (typeof exp.litres === 'number' && exp.litres > 0) {
        totalLitres += exp.litres;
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

  // Distance-weighted L/100km average (mathematically superior to unweighted mean of ratios)
  const weightedAvg = (pts: FuelEconomyPoint[]): number | null => {
    if (pts.length === 0) return null;
    const dist = pts.reduce((acc, p) => acc + p.distanceKm, 0);
    const litres = pts.reduce((acc, p) => acc + p.litresUsed, 0);
    if (dist <= 0) return null;
    return Number(((litres / dist) * 100).toFixed(2));
  };

  const unloadedPts = economyPoints.filter((p) => !p.towing);
  const towingPts = economyPoints.filter((p) => p.towing);

  const avgLPer100Km = weightedAvg(economyPoints);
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
    unloadedLPer100Km,
    unloadedMinLPer100Km,
    unloadedMaxLPer100Km,
    unloadedSpanCount: unloadedPts.length,
    towingLPer100Km,
    towingMinLPer100Km,
    towingMaxLPer100Km,
    towingSpanCount: towingPts.length,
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

/**
 * Builds monthly stacked bar chart data. When `amortizeCoverage` is enabled,
 * any Insurance or Operating entry with `coverageMonths > 1` is spread evenly
 * across its covered months, clipped to the active date filter window.
 */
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

  return vehicles.map((vehicle) => {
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

    // Annualize spend based on actual date span inside the filtered window (minimum 30 days to avoid noisy extrapolation)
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
      unloadedLPer100Km: weightedAvg(economyPts.filter((p) => !p.towing)),
      towingLPer100Km: weightedAvg(economyPts.filter((p) => p.towing)),
      fuelCostPerKm: distanceKm > 0 ? fuelSpend / distanceKm : null,
      maintenanceCostPerKm: distanceKm > 0 ? maintenanceSpend / distanceKm : null,
      totalCostPerKm: distanceKm > 0 ? totalSpend / distanceKm : null,
      entryCount: vehicleFiltered.length,
    };
  });
}

export function getLatestOdometer(expenses: Expense[], vehicleId: string, fallback = 0): number {
  let maxOdo = fallback;
  for (const exp of expenses) {
    if (exp.vehicleId === vehicleId && exp.odometer > maxOdo) {
      maxOdo = exp.odometer;
    }
  }
  return maxOdo;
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

/**
 * Isolated Trip analytics:
 * - Combines assigned Fuel and Operating records for a single trip.
 * - Prefers explicit startOdometer/endOdometer bounds when both are set; otherwise anchors
 *   the first trip fill-up to startOdometer or the immediately preceding vehicle odometer reading
 *   so the first tank of a road trip counts accurately toward total distance and L/100km.
 */
export function calculateTripStats(
  trip: Trip,
  allExpenses: Expense[],
  vehicle?: Vehicle
): TripSummaryStats {
  const assigned = allExpenses
    .filter(
      (e) =>
        e.tripId === trip.id &&
        (e.type === 'fuel' || e.type === 'operating')
    )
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

  // Determine natural pre-trip odometer anchor
  const firstTripFuel = tripFuel[0];
  let anchorOdometer: number | null = null;
  let hasExplicitStart = false;

  if (typeof trip.startOdometer === 'number' && Number.isFinite(trip.startOdometer) && trip.startOdometer >= 0) {
    anchorOdometer = trip.startOdometer;
    hasExplicitStart = true;
  } else if (firstTripFuel) {
    // Look for immediately preceding full-tank fuel reading for this vehicle before the first trip fill-up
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

  // Per-stop fuel economy calculation inside the trip
  const economyPoints: FuelEconomyPoint[] = [];
  const economyByExpenseId: Record<string, FuelEconomyPoint> = {};

  let lastFullOdometer: number | null =
    anchorOdometer !== null && firstTripFuel && firstTripFuel.odometer > anchorOdometer
      ? anchorOdometer
      : null;
  let accumulatedLitres = 0;
  let accumulatedPartials = false;
  let accumulatedTowing = false;

  for (const entry of tripFuel) {
    const isFull = entry.isFullTank !== false;
    const litres = entry.litres || 0;

    if (lastFullOdometer === null) {
      if (isFull) {
        lastFullOdometer = entry.odometer;
        accumulatedLitres = 0;
        accumulatedPartials = false;
        accumulatedTowing = false;
      }
      continue;
    }

    if (!isFull) {
      accumulatedLitres += litres;
      accumulatedPartials = true;
      if (entry.towing) accumulatedTowing = true;
      continue;
    }

    const distanceKm = entry.odometer - lastFullOdometer;
    const litresUsed = accumulatedLitres + litres;
    const isTowing = Boolean(entry.towing || accumulatedTowing);

    if (distanceKm > 5 && litresUsed > 0) {
      const lPer100Km = (litresUsed / distanceKm) * 100;
      if (lPer100Km >= 2 && lPer100Km <= 60) {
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
          towing: isTowing,
          hadPartialFillUps: accumulatedPartials,
          costPerLitre:
            entry.pricePerLitre && entry.pricePerLitre > 0
              ? entry.pricePerLitre
              : Number((entry.totalCost / litres).toFixed(3)),
        };
        economyPoints.push(pt);
        economyByExpenseId[entry.id] = pt;
      }
    }

    lastFullOdometer = entry.odometer;
    accumulatedLitres = 0;
    accumulatedPartials = false;
    accumulatedTowing = false;
  }

  // Compute Trip Distance
  const positiveAssignedOdos = assigned
    .map((e) => e.odometer)
    .filter((o) => typeof o === 'number' && o > 0);
  const hasExplicitEnd =
    typeof trip.endOdometer === 'number' && Number.isFinite(trip.endOdometer) && trip.endOdometer > 0;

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

  // Distance-weighted L/100km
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

  const unloadedPts = economyPoints.filter((p) => !p.towing);
  const towingPts = economyPoints.filter((p) => p.towing);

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

  // Trip calendar duration (inclusive days)
  const startMs = parseUtcDateMs(trip.startDate);
  const latestAssignedDate = assigned.length > 0 ? assigned[assigned.length - 1].date : null;
  const effectiveEndDate =
    trip.endDate ||
    (latestAssignedDate && latestAssignedDate >= trip.startDate ? latestAssignedDate : trip.startDate);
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

function escapeCsvCell(val: unknown): string {
  const str = val === undefined || val === null ? '' : String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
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
    'Trip',
    'Type',
    'SubCategory',
    'Odometer_km',
    'TotalCost',
    'Currency',
    'Litres',
    'PricePerLitre',
    'FullTank',
    'FuelGrade',
    'Towing',
    'CoverageMonths',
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
        e.tripId ? tripMap.get(e.tripId) || e.tripId : '',
        e.type,
        e.subCategory || '',
        e.odometer,
        e.totalCost.toFixed(2),
        e.currency || 'CAD',
        e.litres ?? '',
        e.pricePerLitre ?? '',
        e.type === 'fuel' ? (e.isFullTank !== false ? 'Yes' : 'No') : '',
        e.fuelGrade || '',
        e.type === 'fuel' ? (e.towing ? 'Yes' : 'No') : '',
        e.coverageMonths ?? '',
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
    ['Status', trip.status === 'active' ? 'Active' : 'Completed'],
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
        e.pricePerLitre ?? '',
        pt ? pt.lPer100Km.toFixed(2) : '',
        e.totalCost.toFixed(2),
        e.currency || 'CAD',
        e.type === 'fuel' ? (e.isFullTank !== false ? 'Yes' : 'No') : '',
        e.type === 'fuel' ? (e.towing ? 'Yes' : 'No') : '',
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
