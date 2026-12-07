import {
  CATEGORY_META,
  TRIP_CATEGORY_META,
  type CategoryBreakdownItem,
  type CumulativeCostPerKmPoint,
  type DashboardFilters,
  type Expense,
  type ExpenseType,
  type FuelEconomyPoint,
  type KpiSummary,
  type MaintenancePlanItemStatus,
  type MonthlyCostPoint,
  type TireEvent,
  type TireSet,
  type Trip,
  type TripSummaryStats,
  type Vehicle,
  type VehicleComparisonRow,
} from '../types';
import {
  addMonths,
  compareExpensesAsc,
  computeDistanceForVehicle,
  escapeCsvCell,
  getDateRangeBounds,
  isBaselineInBounds,
  parseUtcDateMs,
} from './shared';
import {
  calculateFuelEconomySeries,
  getEffectivePricePerLitre,
  lPer100KmToMpgUs,
} from './fuel';
import { calculateTireSetStats } from './tires';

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
