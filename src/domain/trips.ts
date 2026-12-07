import type {
  Expense,
  FuelEconomyPoint,
  SuggestedTrip,
  TireEvent,
  TrailerMileageSummary,
  Trip,
  TripSummaryStats,
  Vehicle,
  VehicleMileageBreakdown,
} from '../types';
import {
  compareExpensesAsc,
  computeDistanceForVehicle,
  daysBetweenIsoDates,
  formatNumber,
  getLatestOdometer,
  parseUtcDateMs,
} from './shared';
import {
  calculateFuelEconomySeries,
  getEffectivePricePerLitre,
  lPer100KmToMpgUs,
} from './fuel';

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
 * Returns the effective current odometer (in km) for either a motorized vehicle or a trailer.
 * For trailers, combines `initialOdometer` + cumulative towed distance and takes the max against
 * any manually recorded trailer expense or tire event odometer.
 */
export function getEffectiveAssetOdometer(
  asset: Vehicle | null | undefined,
  trips: Trip[],
  allExpenses: Expense[],
  vehicles: Vehicle[] = [],
  tireEvents: TireEvent[] = []
): number {
  if (!asset) return 0;
  const loggedOdo = getLatestOdometer(allExpenses, asset.id, asset.initialOdometer || 0, tireEvents);
  if (asset.vehicleType !== 'trailer') {
    return loggedOdo;
  }
  const trailerSummary = calculateTrailerMileage(asset.id, trips, allExpenses, vehicles, asset);
  const cumulativeTowed = (asset.initialOdometer || 0) + trailerSummary.totalKm;
  return Math.max(loggedOdo, cumulativeTowed);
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
