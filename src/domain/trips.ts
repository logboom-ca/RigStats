import type {
  CurrencyCode,
  Expense,
  FuelEconomyPoint,
  SuggestedTrip,
  TireEvent,
  TrailerMileageSummary,
  Trip,
  TripSummaryStats,
  TripWaypoint,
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

  if (
    distanceKm === 0 &&
    typeof trip.distanceKm === 'number' &&
    Number.isFinite(trip.distanceKm) &&
    trip.distanceKm > 0
  ) {
    distanceKm = Math.round(trip.distanceKm);
    distanceSource = 'manual_estimate';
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
 * Zero-migration marker persisted in `trips.external_ref` (unconstrained TEXT column
 * synced via `/api/sync` and `/api/trips`) to identify bulk / annual period mileage
 * estimate records without violating `trips.category` CHECK constraints or polluting
 * `waypoints_json` or user-visible `notes`.
 */
export const BULK_MILEAGE_ESTIMATE_REF = 'rigstats:bulk_estimate';

export function isBulkMileageEstimateTrip(
  trip: Pick<Trip, 'externalRef'> | null | undefined
): boolean {
  if (!trip?.externalRef) return false;
  return trip.externalRef.trim().startsWith(BULK_MILEAGE_ESTIMATE_REF);
}

/**
 * Formats a concise human-readable period label for bulk reconciliation subtext
 * (e.g. `2018` for full calendar year `2018-01-01` -> `2018-12-31`, or `start – end`).
 */
export function formatBulkPeriodLabel(
  windowStartDate?: string,
  windowEndDate?: string
): string {
  const start = (windowStartDate || '').trim();
  const end = (windowEndDate || '').trim();
  const fullYearStart = /^(\d{4})-01-01$/.exec(start);
  const fullYearEnd = /^(\d{4})-12-31$/.exec(end);
  if (fullYearStart && fullYearEnd && fullYearStart[1] === fullYearEnd[1]) {
    return fullYearStart[1];
  }
  if (start && end && start !== end) {
    return `${start} – ${end}`;
  }
  return start || end || 'period';
}

export type TrailerMileageSourceType = 'baseline' | 'trip' | 'fuel' | 'bulk_estimate';

export interface TrailerMileageLeg {
  id: string;
  date: string;
  time?: string;
  distanceKm: number;
  isOffRoad: boolean;
  sourceId: string;
  sourceType: TrailerMileageSourceType;
  sourceKind: TrailerMileageSourceType;
  label: string;
  towVehicleId?: string;
  towVehicleName?: string;
  startOdometer?: number;
  endOdometer?: number;
  notes?: string;
  /** Audit fields populated for `sourceType === 'bulk_estimate'` legs */
  grossEstimateKm?: number;
  deductedKm?: number;
  windowStartDate?: string;
  windowEndDate?: string;
  cumulativeOdometer: number;
}

export type TrailerBaselineRef = Pick<
  Vehicle,
  'id' | 'initialOdometer' | 'initialOdometerDate'
> &
  Partial<Pick<Vehicle, 'purchaseDate'>>;

export interface BuildTrailerMileageTimelineOptions {
  includeBaseline?: boolean;
}

function compareDateTimeAsc(
  dateA: string,
  timeA: string | undefined,
  dateB: string,
  timeB: string | undefined
): number {
  const dateCmp = (dateA || '').localeCompare(dateB || '');
  if (dateCmp !== 0) return dateCmp;
  return (timeA || '').localeCompare(timeB || '');
}

function getSourceSortRank(sourceType: TrailerMileageSourceType): number {
  if (sourceType === 'baseline') return 0;
  if (sourceType === 'fuel') return 1;
  if (sourceType === 'trip') return 2;
  return 3; // bulk_estimate reconciles at the end of its anchor date
}

function computeTrailerPass1DetailedLegs(
  trailer: TrailerBaselineRef,
  trips: Trip[],
  allExpenses: Expense[],
  vehicles: Vehicle[] = []
): Array<Omit<TrailerMileageLeg, 'cumulativeOdometer'>> {
  const trailerId = trailer.id;
  const baseOdo = Math.max(0, Math.round(trailer.initialOdometer || 0));
  const baselineDate = baseOdo > 0 && trailer.initialOdometerDate ? trailer.initialOdometerDate : null;
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));

  const pass1Legs: Array<Omit<TrailerMileageLeg, 'cumulativeOdometer'>> = [];
  const fallbackTripWindows: Array<{ startDate: string; endDate: string; vehicleId: string }> = [];

  // Pass 1B (Pre-check): Non-bulk trips without tagged towing fuel fall back to trip distance
  const nonBulkTrailerTrips = trips.filter(
    (t) => !t.deletedAt && t.trailerId === trailerId && !isBulkMileageEstimateTrip(t)
  );

  for (const trip of nonBulkTrailerTrips) {
    const hasTaggedTowingFuel = allExpenses.some(
      (e) =>
        !e.deletedAt &&
        !e.isDraft &&
        e.type === 'fuel' &&
        e.tripId === trip.id &&
        Boolean(e.towing) &&
        e.trailerId === trailerId
    );
    if (hasTaggedTowingFuel) {
      // Individual towing fuel legs represent the towed portion of this trip
      continue;
    }

    let dist = 0;
    let startOdo: number | undefined;
    let endOdo: number | undefined;

    if (
      typeof trip.startOdometer === 'number' &&
      typeof trip.endOdometer === 'number' &&
      trip.endOdometer > trip.startOdometer
    ) {
      dist = trip.endOdometer - trip.startOdometer;
      startOdo = Math.round(trip.startOdometer);
      endOdo = Math.round(trip.endOdometer);
    } else if (typeof trip.distanceKm === 'number' && trip.distanceKm > 0) {
      dist = trip.distanceKm;
      if (typeof trip.startOdometer === 'number' && trip.startOdometer >= 0) {
        startOdo = Math.round(trip.startOdometer);
      }
      if (typeof trip.endOdometer === 'number' && trip.endOdometer > 0) {
        endOdo = Math.round(trip.endOdometer);
      }
    } else {
      const stats = calculateTripStats(trip, allExpenses, vehicleMap.get(trip.vehicleId));
      dist = stats.distanceKm;
      if (stats.anchorOdometer !== null) startOdo = Math.round(stats.anchorOdometer);
      if (stats.endOdometerUsed !== null) endOdo = Math.round(stats.endOdometerUsed);
    }

    const anchorDate = trip.endDate || trip.startDate;
    if (!anchorDate || dist <= 0) continue;
    if (baselineDate && anchorDate < baselineDate) continue;

    fallbackTripWindows.push({
      startDate: trip.startDate || anchorDate,
      endDate: anchorDate,
      vehicleId: trip.vehicleId,
    });

    const towVeh = vehicleMap.get(trip.vehicleId);
    pass1Legs.push({
      id: `trip:${trip.id}`,
      date: anchorDate,
      distanceKm: Math.round(dist),
      isOffRoad: Boolean(trip.isOffRoad),
      sourceId: trip.id,
      sourceType: 'trip',
      sourceKind: 'trip',
      label: trip.name?.trim() || 'Linked Trip',
      ...(trip.vehicleId ? { towVehicleId: trip.vehicleId } : {}),
      ...(towVeh?.name ? { towVehicleName: towVeh.name } : {}),
      ...(startOdo !== undefined ? { startOdometer: startOdo } : {}),
      ...(endOdo !== undefined ? { endOdometer: endOdo } : {}),
      ...(trip.notes?.trim() ? { notes: trip.notes.trim() } : {}),
    });
  }

  // Pass 1A (Primary): Every non-deleted, non-draft towing fuel leg for this trailer
  // (INCLUDING trip-linked fuel fill-ups; unhitched legs with towing !== true are excluded)
  const towingFuelLogs = allExpenses.filter(
    (e) =>
      !e.deletedAt &&
      !e.isDraft &&
      e.type === 'fuel' &&
      Boolean(e.towing) &&
      e.trailerId === trailerId &&
      e.odometer > 0 &&
      !e.odometerEstimated &&
      !e.missedFillUp
  );

  for (const exp of towingFuelLogs) {
    if (!exp.date) continue;
    if (baselineDate && exp.date < baselineDate) continue;

    // If this fill-up is NOT linked to any trip, avoid double-counting against an active
    // fallback trip window on the same tow vehicle.
    if (!exp.tripId) {
      const overlapsFallbackTrip = fallbackTripWindows.some(
        (win) =>
          win.vehicleId === exp.vehicleId &&
          exp.date >= win.startDate &&
          exp.date <= win.endDate
      );
      if (overlapsFallbackTrip) continue;
    }

    // Previous valid non-estimated, non-draft fuel or service odometer reading on the tow vehicle
    const prev = allExpenses
      .filter((other) => {
        if (other.id === exp.id || other.deletedAt || other.isDraft) return false;
        if (other.vehicleId !== exp.vehicleId) return false;
        if (other.type !== 'fuel' && other.type !== 'maintenance') return false;
        if (!other.odometer || other.odometer <= 0 || other.odometerEstimated) return false;
        if (other.odometer >= exp.odometer) return false;
        const dtCmp = compareDateTimeAsc(other.date, other.time, exp.date, exp.time);
        return dtCmp <= 0;
      })
      .sort((a, b) => {
        if (b.odometer !== a.odometer) return b.odometer - a.odometer;
        return compareDateTimeAsc(b.date, b.time, a.date, a.time);
      })[0];

    const towVeh = vehicleMap.get(exp.vehicleId);
    let prevOdo: number | null = prev ? prev.odometer : null;
    if (
      prevOdo === null &&
      towVeh &&
      typeof towVeh.initialOdometer === 'number' &&
      towVeh.initialOdometer > 0 &&
      towVeh.initialOdometer < exp.odometer &&
      (!towVeh.initialOdometerDate || towVeh.initialOdometerDate <= exp.date)
    ) {
      prevOdo = towVeh.initialOdometer;
    }

    if (prevOdo === null) continue;
    const delta = Math.max(0, exp.odometer - prevOdo);
    if (delta > 0 && delta <= 2500) {
      const stationLabel = [exp.brand?.trim(), exp.vendor?.trim()]
        .filter((s, idx, arr) => Boolean(s) && arr.indexOf(s) === idx)
        .join(' — ');
      pass1Legs.push({
        id: `fuel:${exp.id}`,
        date: exp.date,
        ...(exp.time ? { time: exp.time } : {}),
        distanceKm: Math.round(delta),
        isOffRoad: Boolean(exp.isOffRoad),
        sourceId: exp.id,
        sourceType: 'fuel',
        sourceKind: 'fuel',
        label: stationLabel || 'Towing Fuel Fill-Up',
        ...(exp.vehicleId ? { towVehicleId: exp.vehicleId } : {}),
        ...(towVeh?.name ? { towVehicleName: towVeh.name } : {}),
        startOdometer: Math.round(prevOdo),
        endOdometer: Math.round(exp.odometer),
        ...(exp.notes?.trim() ? { notes: exp.notes.trim() } : {}),
      });
    }
  }

  return pass1Legs;
}

export interface BulkWindowPreviewResult {
  loggedInWindowKm: number;
  loggedLegCount: number;
  overlappingBulkTrips: Trip[];
}

/**
 * Computes Pass 1 logged mileage falling inside `[startDate, endDate]` and detects
 * overlapping existing bulk period estimates for the live deduction preview modal.
 */
export function previewTrailerBulkWindow(
  trailer: TrailerBaselineRef,
  startDate: string,
  endDate: string,
  trips: Trip[],
  allExpenses: Expense[],
  vehicles: Vehicle[] = [],
  excludeTripId?: string
): BulkWindowPreviewResult {
  const safeStart = startDate.trim();
  const safeEnd = (endDate || startDate).trim();
  if (!safeStart || !safeEnd || safeEnd < safeStart) {
    return { loggedInWindowKm: 0, loggedLegCount: 0, overlappingBulkTrips: [] };
  }

  const pass1Legs = computeTrailerPass1DetailedLegs(trailer, trips, allExpenses, vehicles);
  let loggedInWindowKm = 0;
  let loggedLegCount = 0;
  for (const leg of pass1Legs) {
    if (leg.date >= safeStart && leg.date <= safeEnd) {
      loggedInWindowKm += leg.distanceKm;
      loggedLegCount += 1;
    }
  }

  const overlappingBulkTrips = trips.filter((t) => {
    if (t.deletedAt || t.trailerId !== trailer.id) return false;
    if (excludeTripId && t.id === excludeTripId) return false;
    if (!isBulkMileageEstimateTrip(t)) return false;
    const tStart = t.startDate || t.endDate || '';
    const tEnd = t.endDate || t.startDate || '';
    if (!tStart || !tEnd) return false;
    return tStart <= safeEnd && tEnd >= safeStart;
  });

  return {
    loggedInWindowKm: Math.round(loggedInWindowKm),
    loggedLegCount,
    overlappingBulkTrips,
  };
}

/**
 * Builds a chronologically sorted array of dated distance legs for a trailer in two passes:
 *
 * Pass 1 — Detailed Legs (Towing-Fuel-First with Trip Fallback):
 * - Primary: Every non-deleted, non-draft fuel fill-up where `type === 'fuel' && towing && trailerId === trailer.id`
 *   (including trip-linked fill-ups), computing `Math.max(0, curr.odometer - prev.odometer)`.
 * - Smart Fallback: Non-deleted, non-bulk trips with `trailerId === trailer.id` that have ZERO linked
 *   towing fuel legs (`e.tripId === trip.id && e.towing && e.trailerId === trailer.id`), falling back to
 *   `endOdometer - startOdometer`, `trip.distanceKm`, or `calculateTripStats`.
 *
 * Pass 2 — Bulk / Period Mileage Estimates (With Automatic Deduction):
 * - For each bulk estimate trip (`isBulkMileageEstimateTrip(trip)`), deducts all Pass 1 legs whose date
 *   falls inclusively inside `[startDate, endDate]` (deducting each detailed leg at most once across
 *   multiple bulk windows), clamping `netDistanceKm = Math.max(0, grossKm - loggedInWindowKm)` and
 *   retaining even `0 km` rows for a complete audit trail.
 *
 * Running `cumulativeOdometer` starts from `trailer.initialOdometer || 0`.
 * Pass `{ includeBaseline: true }` to prepend a 0-distance audit row for `initialOdometer > 0`.
 */
export function buildTrailerMileageTimeline(
  trailer: TrailerBaselineRef,
  trips: Trip[],
  allExpenses: Expense[],
  vehicles: Vehicle[] = [],
  options?: BuildTrailerMileageTimelineOptions
): TrailerMileageLeg[] {
  const trailerId = trailer.id;
  const baseOdo = Math.max(0, Math.round(trailer.initialOdometer || 0));
  const baselineDate = baseOdo > 0 && trailer.initialOdometerDate ? trailer.initialOdometerDate : null;

  // Pass 1: Detailed legs (towing fuel + non-bulk fallback trips)
  const pass1Legs = computeTrailerPass1DetailedLegs(trailer, trips, allExpenses, vehicles);

  // Pass 2: Bulk / period mileage estimates with automatic single-deduction reconciliation
  const bulkTrips = trips
    .filter((t) => !t.deletedAt && t.trailerId === trailerId && isBulkMileageEstimateTrip(t))
    .sort((a, b) => {
      const startCmp = (a.startDate || '').localeCompare(b.startDate || '');
      if (startCmp !== 0) return startCmp;
      const endCmp = (a.endDate || a.startDate || '').localeCompare(b.endDate || b.startDate || '');
      if (endCmp !== 0) return endCmp;
      return a.id.localeCompare(b.id);
    });

  const deductedPass1LegIds = new Set<string>();
  const pass2Legs: Array<Omit<TrailerMileageLeg, 'cumulativeOdometer'>> = [];

  for (const trip of bulkTrips) {
    const windowStartDate = trip.startDate || trip.endDate || '';
    const windowEndDate = trip.endDate || trip.startDate || '';
    const anchorDate = windowEndDate || windowStartDate;
    if (!anchorDate) continue;
    if (baselineDate && anchorDate < baselineDate) continue;

    let grossKm = 0;
    if (
      typeof trip.startOdometer === 'number' &&
      typeof trip.endOdometer === 'number' &&
      trip.endOdometer > trip.startOdometer
    ) {
      grossKm = trip.endOdometer - trip.startOdometer;
    } else if (typeof trip.distanceKm === 'number' && trip.distanceKm > 0) {
      grossKm = trip.distanceKm;
    }
    if (grossKm <= 0) continue;

    let loggedInWindowKm = 0;
    for (const leg of pass1Legs) {
      if (deductedPass1LegIds.has(leg.id)) continue;
      if (leg.date >= windowStartDate && leg.date <= windowEndDate) {
        loggedInWindowKm += leg.distanceKm;
        deductedPass1LegIds.add(leg.id);
      }
    }

    const roundedGross = Math.round(grossKm);
    const roundedDeducted = Math.round(loggedInWindowKm);
    const netDistanceKm = Math.max(0, roundedGross - roundedDeducted);

    pass2Legs.push({
      id: `bulk:${trip.id}`,
      date: anchorDate,
      distanceKm: netDistanceKm,
      isOffRoad: Boolean(trip.isOffRoad),
      sourceId: trip.id,
      sourceType: 'bulk_estimate',
      sourceKind: 'bulk_estimate',
      label: trip.name?.trim() || `${formatBulkPeriodLabel(windowStartDate, windowEndDate)} Estimate`,
      grossEstimateKm: roundedGross,
      deductedKm: roundedDeducted,
      windowStartDate,
      windowEndDate,
      ...(trip.notes?.trim() ? { notes: trip.notes.trim() } : {}),
    });
  }

  const rawLegs = [...pass1Legs, ...pass2Legs];

  rawLegs.sort((a, b) => {
    const dtCmp = compareDateTimeAsc(a.date, a.time, b.date, b.time);
    if (dtCmp !== 0) return dtCmp;
    const rankCmp = getSourceSortRank(a.sourceType) - getSourceSortRank(b.sourceType);
    if (rankCmp !== 0) return rankCmp;
    return a.sourceId.localeCompare(b.sourceId);
  });

  let running = baseOdo;
  const computedLegs: TrailerMileageLeg[] = rawLegs.map((leg) => {
    running += leg.distanceKm;
    return {
      ...leg,
      cumulativeOdometer: Math.round(running),
    };
  });

  if (options?.includeBaseline && baseOdo > 0) {
    return [
      {
        id: `baseline:${trailerId}`,
        date: trailer.initialOdometerDate || trailer.purchaseDate || '',
        distanceKm: 0,
        isOffRoad: false,
        sourceId: trailerId,
        sourceType: 'baseline',
        sourceKind: 'baseline',
        label: 'Initial Odometer Baseline',
        endOdometer: baseOdo,
        cumulativeOdometer: baseOdo,
      },
      ...computedLegs,
    ];
  }

  return computedLegs;
}

/**
 * Returns the trailer's computed cumulative odometer as of `targetDate` (and optional `targetTime`):
 * `trailer.initialOdometer` plus all dated trailer legs chronologically on or before the target.
 */
export function getTrailerOdometerAtDate(
  trailer: TrailerBaselineRef,
  targetDate: string,
  trips: Trip[],
  allExpenses: Expense[],
  targetTime?: string,
  vehicles: Vehicle[] = []
): number {
  const baseOdo = Math.max(0, Math.round(trailer.initialOdometer || 0));
  if (!targetDate) return baseOdo;

  const timeline = buildTrailerMileageTimeline(trailer, trips, allExpenses, vehicles);
  let cumulative = baseOdo;
  for (const leg of timeline) {
    if (leg.sourceType === 'baseline') continue;
    if (leg.date > targetDate) break;
    if (
      leg.date === targetDate &&
      targetTime &&
      leg.time &&
      leg.time > targetTime
    ) {
      continue;
    }
    cumulative += leg.distanceKm;
  }
  return Math.round(cumulative);
}

/**
 * Returns total towed distance (km) accumulated by a trailer for dated legs
 * falling within `[startDate, endDate]` (inclusive; open-ended if `endDate` is omitted).
 */
export function getTrailerDistanceBetweenDates(
  trailer: TrailerBaselineRef,
  startDate: string,
  endDate: string | null | undefined,
  trips: Trip[],
  allExpenses: Expense[],
  vehicles: Vehicle[] = []
): number {
  if (!startDate) return 0;
  const timeline = buildTrailerMileageTimeline(trailer, trips, allExpenses, vehicles);
  let sum = 0;
  for (const leg of timeline) {
    if (leg.sourceType === 'baseline') continue;
    if (leg.date < startDate) continue;
    if (endDate && leg.date > endDate) break;
    sum += leg.distanceKm;
  }
  return Math.round(sum);
}

/**
 * Non-duplicated cumulative mileage rollup for a Trailer asset backed by the
 * date-ordered `buildTrailerMileageTimeline` engine.
 */
export function calculateTrailerMileage(
  trailerId: string,
  trips: Trip[],
  allExpenses: Expense[],
  vehicles: Vehicle[] = [],
  trailerOverride?: Vehicle
): TrailerMileageSummary {
  const trailerRef: TrailerBaselineRef = trailerOverride ||
    vehicles.find((v) => v.id === trailerId) || {
      id: trailerId,
      initialOdometer: 0,
    };

  const timeline = buildTrailerMileageTimeline(trailerRef, trips, allExpenses, vehicles);

  let tripKm = 0;
  let standaloneFuelKm = 0;
  let bulkEstimateKm = 0;
  let offRoadDistanceKm = 0;
  let tripCount = 0;
  let standaloneFuelCount = 0;
  let bulkEstimateCount = 0;

  for (const leg of timeline) {
    if (leg.sourceType === 'baseline') continue;
    if (leg.sourceKind === 'trip') {
      tripKm += leg.distanceKm;
      tripCount += 1;
    } else if (leg.sourceKind === 'bulk_estimate') {
      bulkEstimateKm += leg.distanceKm;
      bulkEstimateCount += 1;
    } else {
      standaloneFuelKm += leg.distanceKm;
      standaloneFuelCount += 1;
    }
    if (leg.isOffRoad) {
      // Uses deducted netDistanceKm for bulk_estimate rows
      offRoadDistanceKm += leg.distanceKm;
    }
  }

  return {
    trailerId,
    totalKm: Math.round(tripKm + standaloneFuelKm + bulkEstimateKm),
    tripKm: Math.round(tripKm),
    standaloneFuelKm: Math.round(standaloneFuelKm),
    bulkEstimateKm: Math.round(bulkEstimateKm),
    offRoadDistanceKm: Math.round(offRoadDistanceKm),
    tripCount,
    standaloneFuelCount,
    bulkEstimateCount,
  };
}

/**
 * Returns the effective current odometer (in km) for either a motorized vehicle or a trailer.
 * For trailers, combines `initialOdometer` + date-ordered cumulative towed distance and takes
 * the max against any manually recorded trailer expense or tire event odometer.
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
    // Trailer historical bulk estimates attach to a motorized vehicle only to satisfy D1 FK
    if (isBulkMileageEstimateTrip(trip)) continue;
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

  // Existing non-deleted trip date ranges for this vehicle (excluding trailer bulk estimates)
  const existingTripRanges = trips
    .filter(
      (t) =>
        t.vehicleId === vehicle.id &&
        !t.deletedAt &&
        !isBulkMileageEstimateTrip(t) &&
        /^\d{4}-\d{2}-\d{2}$/.test(t.startDate)
    )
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
// Route Distance (Offline Haversine), Coordinate Hashing & GPX 1.1 Export
// ============================================================================

export interface RouteCoord {
  lat: number;
  lng: number;
}

export interface RouteLegDistance {
  fromIndex: number;
  toIndex: number;
  distanceKm: number;
}

export interface HaversineRouteSummary {
  legs: RouteLegDistance[];
  totalDistanceKm: number;
}

export interface RoadRouteLeg {
  distanceKm: number;
  durationMinutes: number;
}

export interface RoadRouteResult {
  totalDistanceKm: number;
  totalDurationMinutes: number;
  legs: RoadRouteLeg[];
  /** Ordered track points in [lat, lng] tuple order. */
  geometry: Array<[number, number]>;
}

export interface GpxWaypointInput {
  name: string;
  lat: number;
  lng: number;
  time?: string;
  desc?: string;
  type?: 'waypoint' | 'fuel';
}

export interface BuildTripGpxOptions {
  tripName: string;
  tripDescription?: string;
  waypoints: GpxWaypointInput[];
  /** Optional road-routed track points in [lat, lng] order. Falls back to waypoints when omitted/empty. */
  trackPoints?: Array<[number, number]>;
  generatedAtIso?: string;
}

const EARTH_RADIUS_KM = 6371.0088;

export function isValidRouteCoord(coord: Partial<RouteCoord> | null | undefined): coord is RouteCoord {
  if (!coord) return false;
  return (
    typeof coord.lat === 'number' &&
    typeof coord.lng === 'number' &&
    Number.isFinite(coord.lat) &&
    Number.isFinite(coord.lng) &&
    coord.lat >= -90 &&
    coord.lat <= 90 &&
    coord.lng >= -180 &&
    coord.lng <= 180
  );
}

/**
 * Great-circle Haversine distance in kilometres between two WGS84 coordinates.
 */
export function calculateHaversineKm(a: RouteCoord, b: RouteCoord): number {
  if (!isValidRouteCoord(a) || !isValidRouteCoord(b)) return 0;
  if (a.lat === b.lat && a.lng === b.lng) return 0;

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(Math.min(1, h)), Math.sqrt(Math.max(0, 1 - h)));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

/**
 * Computes consecutive straight-line Haversine leg distances (km) and total distance
 * across an ordered sequence of geocoded stops.
 */
export function calculateConsecutiveHaversineDistances(
  coords: RouteCoord[]
): HaversineRouteSummary {
  if (coords.length < 2) {
    return { legs: [], totalDistanceKm: 0 };
  }

  const legs: RouteLegDistance[] = [];
  let sum = 0;

  for (let i = 1; i < coords.length; i += 1) {
    const dist = calculateHaversineKm(coords[i - 1], coords[i]);
    legs.push({
      fromIndex: i - 1,
      toIndex: i,
      distanceKm: Number(dist.toFixed(1)),
    });
    sum += dist;
  }

  return {
    legs,
    totalDistanceKm: Number(sum.toFixed(1)),
  };
}

/**
 * Produces a deterministic short hash key for an ordered sequence of coordinates
 * (used to cache on-demand road routes in localStorage).
 */
export function hashRouteCoordinates(coords: RouteCoord[]): string {
  const canonical = coords
    .filter(isValidRouteCoord)
    .map((c) => `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`)
    .join(';');

  // 32-bit FNV-1a hash
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `r${coords.length}_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Formats a duration in minutes into a compact human-readable string (e.g. "6h 15m" or "42m").
 */
export function formatDriveDuration(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return '0m';
  const rounded = Math.round(totalMinutes);
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

/**
 * Escapes XML special characters and strips invalid XML 1.0 control characters.
 */
export function escapeXml(value: string): string {
  // Strip control characters invalid in XML 1.0 (keeping \t, \n, \r)
  let cleaned = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code !== 0xfffe && code !== 0xffff)
    ) {
      cleaned += value[i];
    }
  }
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeGpxTime(raw?: string): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T12:00:00Z`;
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed.replace(' ', 'T')}:00Z`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/**
 * Builds a standards-compliant GPX 1.1 XML string purely client-side with zero dependencies.
 * Writes `<wpt>` pins for all valid geocoded stops and `<trk><trkseg>` using road-routed
 * track points when available (falling back to straight-line stop coordinates otherwise).
 */
export function buildTripGpxXml(options: BuildTripGpxOptions): string {
  const safeName = (options.tripName || 'RigStats Trip').trim() || 'RigStats Trip';
  const safeDesc = options.tripDescription?.trim() || '';
  const timestamp = options.generatedAtIso || new Date().toISOString();
  const validWaypoints = options.waypoints.filter((w) =>
    isValidRouteCoord({ lat: w.lat, lng: w.lng })
  );

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="RigStats" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${escapeXml(safeName)}</name>`,
  ];

  if (safeDesc) {
    lines.push(`    <desc>${escapeXml(safeDesc)}</desc>`);
  }
  lines.push(`    <time>${escapeXml(timestamp)}</time>`);
  lines.push('  </metadata>');

  for (const wp of validWaypoints) {
    const latStr = wp.lat.toFixed(6);
    const lonStr = wp.lng.toFixed(6);
    lines.push(`  <wpt lat="${latStr}" lon="${lonStr}">`);
    lines.push(`    <name>${escapeXml(wp.name.trim() || 'Stop')}</name>`);
    if (wp.desc && wp.desc.trim()) {
      lines.push(`    <desc>${escapeXml(wp.desc.trim())}</desc>`);
    }
    const isoTime = normalizeGpxTime(wp.time);
    if (isoTime) {
      lines.push(`    <time>${escapeXml(isoTime)}</time>`);
    }
    const sym = wp.type === 'fuel' ? 'Gas Station' : 'Flag, Red';
    lines.push(`    <sym>${sym}</sym>`);
    if (wp.type) {
      lines.push(`    <type>${wp.type === 'fuel' ? 'Fuel Stop' : 'Waypoint'}</type>`);
    }
    lines.push('  </wpt>');
  }

  const validTrackCoords: Array<[number, number]> =
    options.trackPoints && options.trackPoints.length >= 2
      ? options.trackPoints.filter(
          (pt): pt is [number, number] =>
            Array.isArray(pt) &&
            pt.length >= 2 &&
            isValidRouteCoord({ lat: pt[0], lng: pt[1] })
        )
      : validWaypoints.map((wp) => [wp.lat, wp.lng]);

  if (validTrackCoords.length >= 2) {
    lines.push('  <trk>');
    lines.push(`    <name>${escapeXml(safeName)}</name>`);
    lines.push('    <trkseg>');
    for (const [lat, lng] of validTrackCoords) {
      lines.push(`      <trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}" />`);
    }
    lines.push('    </trkseg>');
    lines.push('  </trk>');
  }

  lines.push('</gpx>');
  return lines.join('\n');
}

// ============================================================================
// Unified Spliced Trip Timeline & Drag-Drop Reordering (Zero Schema Changes)
// ============================================================================

export interface UnifiedTripTimelineEntry {
  /** Stable stop ID matching map pins: `wp:<waypoint.id>` or `fuel:<expense.id>` */
  id: string;
  /** Raw backing ID (`waypoint.id` or `expense.id`) */
  entityId: string;
  kind: 'waypoint' | 'fuel';
  name: string;
  date?: string;
  time?: string;
  lat?: number;
  lng?: number;
  odometer?: number;
  litres?: number;
  totalCost?: number;
  currency?: CurrencyCode;
  notes?: string;
  /** Original index inside `waypoints` (for waypoints) or sorted fuel list (for fuel stops) */
  sourceIndex: number;
  waypoint?: TripWaypoint;
  expense?: Expense;
}

const VALID_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function normalizeTime24(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  return VALID_TIME_RE.test(trimmed) ? trimmed : undefined;
}

function getFuelStopDisplayName(exp: Expense): string {
  const brand = exp.brand?.trim() || '';
  const vendor = exp.vendor?.trim() || '';
  if (brand && vendor && brand.toLowerCase() !== vendor.toLowerCase()) {
    return `${brand} — ${vendor}`;
  }
  return vendor || brand || 'Fuel Stop';
}

function buildWaypointTimelineEntry(
  wp: TripWaypoint,
  sourceIndex: number
): UnifiedTripTimelineEntry {
  const hasCoords = isValidRouteCoord({ lat: wp.lat, lng: wp.lng });
  return {
    id: `wp:${wp.id}`,
    entityId: wp.id,
    kind: 'waypoint',
    name: wp.name,
    ...(wp.date ? { date: wp.date } : {}),
    ...(normalizeTime24(wp.time) ? { time: normalizeTime24(wp.time) } : {}),
    ...(hasCoords ? { lat: wp.lat, lng: wp.lng } : {}),
    ...(typeof wp.odometer === 'number' && Number.isFinite(wp.odometer)
      ? { odometer: wp.odometer }
      : {}),
    ...(wp.notes ? { notes: wp.notes } : {}),
    sourceIndex,
    waypoint: wp,
  };
}

function buildFuelTimelineEntry(
  exp: Expense,
  sourceIndex: number
): UnifiedTripTimelineEntry {
  const hasCoords = isValidRouteCoord({ lat: exp.latitude, lng: exp.longitude });
  return {
    id: `fuel:${exp.id}`,
    entityId: exp.id,
    kind: 'fuel',
    name: getFuelStopDisplayName(exp),
    date: exp.date,
    ...(normalizeTime24(exp.time) ? { time: normalizeTime24(exp.time) } : {}),
    ...(hasCoords ? { lat: exp.latitude, lng: exp.longitude } : {}),
    ...(exp.odometer > 0 ? { odometer: exp.odometer } : {}),
    ...(typeof exp.litres === 'number' && Number.isFinite(exp.litres) ? { litres: exp.litres } : {}),
    totalCost: exp.totalCost,
    currency: exp.currency || 'CAD',
    ...(exp.notes ? { notes: exp.notes } : {}),
    sourceIndex,
    expense: exp,
  };
}

/**
 * Splices waypoints and linked fuel stops into a single chronologically ordered
 * Unified Trip Timeline.
 *
 * Rules:
 * 1. Fixed fuel stops are sorted by `(date, time || '12:00', odometer, id)`.
 * 2. Unanchored dated waypoints sort by `(date, effectiveTime, arrayOrder)`, where
 *    explicit `time` splices directly, and dated-but-timeless waypoints default to
 *    `'00:00'` for the first waypoint (departure) and `'23:59'` otherwise (arrival/camp).
 * 3. Undated unanchored waypoints preserve their relative order cleanly.
 * 4. Anchored waypoints (`anchorExpenseId` matching a linked fuel stop) splice directly
 *    `'before'` or `'after'` that target fuel stop in relative waypoint array order,
 *    falling back gracefully to chronological order if that fuel stop is later unassigned.
 */
export function buildUnifiedTripTimeline(
  _trip: Pick<Trip, 'id' | 'startDate' | 'endDate'> | null | undefined,
  waypoints: TripWaypoint[],
  linkedFuelStops: Expense[]
): UnifiedTripTimelineEntry[] {
  // 1. Sort fixed fuel stops chronologically
  const sortedFuel = [...linkedFuelStops]
    .filter((exp) => exp.type === 'fuel')
    .sort((a, b) => {
      const dateCmp = (a.date || '').localeCompare(b.date || '');
      if (dateCmp !== 0) return dateCmp;
      const timeCmp = (normalizeTime24(a.time) || '12:00').localeCompare(
        normalizeTime24(b.time) || '12:00'
      );
      if (timeCmp !== 0) return timeCmp;
      const odoCmp = (a.odometer || 0) - (b.odometer || 0);
      if (odoCmp !== 0) return odoCmp;
      return a.id.localeCompare(b.id);
    });

  const linkedFuelIdSet = new Set(sortedFuel.map((f) => f.id));

  // 2. Partition waypoints into validly anchored vs unanchored
  const anchoredBeforeMap = new Map<string, Array<{ wp: TripWaypoint; arrayOrder: number }>>();
  const anchoredAfterMap = new Map<string, Array<{ wp: TripWaypoint; arrayOrder: number }>>();
  const datedUnanchored: Array<{ wp: TripWaypoint; arrayOrder: number; effectiveTime: string }> = [];
  const undatedUnanchored: Array<{ wp: TripWaypoint; arrayOrder: number }> = [];

  waypoints.forEach((wp, arrayOrder) => {
    const anchorId = wp.anchorExpenseId?.trim();
    const anchorPos = wp.anchorPosition;
    if (anchorId && linkedFuelIdSet.has(anchorId) && (anchorPos === 'before' || anchorPos === 'after')) {
      const bucketMap = anchorPos === 'before' ? anchoredBeforeMap : anchoredAfterMap;
      const existing = bucketMap.get(anchorId) || [];
      existing.push({ wp, arrayOrder });
      bucketMap.set(anchorId, existing);
      return;
    }

    const trimmedDate = wp.date?.trim();
    if (trimmedDate) {
      const explicitTime = normalizeTime24(wp.time);
      const effectiveTime = explicitTime ?? (arrayOrder === 0 ? '00:00' : '23:59');
      datedUnanchored.push({ wp, arrayOrder, effectiveTime });
    } else {
      undatedUnanchored.push({ wp, arrayOrder });
    }
  });

  // 3. Merge fuel stops and dated unanchored waypoints chronologically
  type BaseSortableItem =
    | {
        kind: 'fuel';
        date: string;
        effectiveTime: string;
        order: number;
        exp: Expense;
      }
    | {
        kind: 'waypoint';
        date: string;
        effectiveTime: string;
        order: number;
        wp: TripWaypoint;
      };

  const baseDated: BaseSortableItem[] = [
    ...sortedFuel.map((exp, idx) => ({
      kind: 'fuel' as const,
      date: exp.date || '',
      effectiveTime: normalizeTime24(exp.time) || '12:00',
      order: idx,
      exp,
    })),
    ...datedUnanchored.map(({ wp, arrayOrder, effectiveTime }) => ({
      kind: 'waypoint' as const,
      date: wp.date!.trim(),
      effectiveTime,
      order: arrayOrder,
      wp,
    })),
  ];

  baseDated.sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    const timeCmp = a.effectiveTime.localeCompare(b.effectiveTime);
    if (timeCmp !== 0) return timeCmp;
    if (a.kind === b.kind) {
      return a.order - b.order;
    }
    // Same date & exact same effectiveTime: departure waypoint (order 0) precedes fuel; otherwise fuel precedes waypoint
    if (a.kind === 'waypoint' && a.order === 0) return -1;
    if (b.kind === 'waypoint' && b.order === 0) return 1;
    return a.kind === 'fuel' ? -1 : 1;
  });

  // 4. Splice anchored waypoints around their target fuel stops
  const result: UnifiedTripTimelineEntry[] = [];

  for (const item of baseDated) {
    if (item.kind === 'fuel') {
      const beforeList = anchoredBeforeMap.get(item.exp.id);
      if (beforeList) {
        for (const entry of beforeList) {
          result.push(buildWaypointTimelineEntry(entry.wp, entry.arrayOrder));
        }
      }

      result.push(buildFuelTimelineEntry(item.exp, item.order));

      const afterList = anchoredAfterMap.get(item.exp.id);
      if (afterList) {
        for (const entry of afterList) {
          result.push(buildWaypointTimelineEntry(entry.wp, entry.arrayOrder));
        }
      }
    } else {
      result.push(buildWaypointTimelineEntry(item.wp, item.order));
    }
  }

  // 5. Append undated unanchored waypoints in their preserved relative array order
  for (const { wp, arrayOrder } of undatedUnanchored) {
    result.push(buildWaypointTimelineEntry(wp, arrayOrder));
  }

  return result;
}

/**
 * Strips drag-drop fuel anchor fields whenever a user manually changes a waypoint's
 * date or time so explicit timestamps always take precedence.
 */
export function applyWaypointDateTimeEdit(
  waypoint: TripWaypoint,
  nextDate: string | undefined,
  nextTime: string | undefined
): TripWaypoint {
  const cleanDate = nextDate?.trim() || undefined;
  const cleanTime = normalizeTime24(nextTime);
  const prevDate = waypoint.date?.trim() || undefined;
  const prevTime = normalizeTime24(waypoint.time);
  const timestampChanged = cleanDate !== prevDate || cleanTime !== prevTime;

  const updated: TripWaypoint = { ...waypoint };
  if (cleanDate) updated.date = cleanDate;
  else delete updated.date;

  if (cleanTime) updated.time = cleanTime;
  else delete updated.time;

  if (timestampChanged) {
    delete updated.anchorExpenseId;
    delete updated.anchorPosition;
  }

  return updated;
}

/**
 * Pure drag-and-drop / Move Up-Down helper for reordering a waypoint within the
 * Unified Trip Timeline without ever mutating fixed fuel expense records.
 *
 * `targetInsertIndex` is the gap index in the current `timeline` (`0 .. timeline.length`),
 * representing insertion before `timeline[targetInsertIndex]`.
 */
export function reorderWaypointInTimeline(
  timeline: UnifiedTripTimelineEntry[],
  waypoints: TripWaypoint[],
  draggedWaypointId: string,
  targetInsertIndex: number
): TripWaypoint[] {
  const normalizedTargetId = draggedWaypointId.startsWith('wp:')
    ? draggedWaypointId.slice(3)
    : draggedWaypointId;

  const currentIndex = timeline.findIndex(
    (entry) => entry.kind === 'waypoint' && entry.entityId === normalizedTargetId
  );
  if (currentIndex === -1) return waypoints;

  const clampedTarget = Math.max(0, Math.min(timeline.length, targetInsertIndex));
  if (clampedTarget === currentIndex || clampedTarget === currentIndex + 1) {
    return waypoints;
  }

  const draggedEntry = timeline[currentIndex];
  const baseWaypoint =
    waypoints.find((w) => w.id === normalizedTargetId) || draggedEntry.waypoint;
  if (!baseWaypoint) return waypoints;

  const remaining = timeline.filter((_, idx) => idx !== currentIndex);
  const insertIdx = currentIndex < clampedTarget ? clampedTarget - 1 : clampedTarget;
  const prevItem = insertIdx > 0 ? remaining[insertIdx - 1] : undefined;
  const nextItem = insertIdx < remaining.length ? remaining[insertIdx] : undefined;

  const movedWp: TripWaypoint = { ...baseWaypoint };
  const prevDate = prevItem?.date?.trim() || undefined;
  const nextDate = nextItem?.date?.trim() || undefined;
  const currentDate = movedWp.date?.trim() || undefined;

  // Determine whether the waypoint crossed a day boundary or needs date alignment
  const alignDateForNeighbor = (preferredDate?: string) => {
    if (!preferredDate) return;
    if (!currentDate) {
      movedWp.date = preferredDate;
      return;
    }
    const beforeLowerBound = Boolean(prevDate && currentDate < prevDate);
    const afterUpperBound = Boolean(nextDate && currentDate > nextDate);
    if (beforeLowerBound || afterUpperBound) {
      movedWp.date = preferredDate;
      delete movedWp.time;
    }
  };

  if (prevItem?.kind === 'fuel') {
    movedWp.anchorExpenseId = prevItem.entityId;
    movedWp.anchorPosition = 'after';
    alignDateForNeighbor(prevDate);
  } else if (nextItem?.kind === 'fuel') {
    movedWp.anchorExpenseId = nextItem.entityId;
    movedWp.anchorPosition = 'before';
    alignDateForNeighbor(nextDate);
  } else if (
    prevItem?.kind === 'waypoint' &&
    prevItem.waypoint?.anchorExpenseId &&
    prevItem.waypoint?.anchorPosition
  ) {
    movedWp.anchorExpenseId = prevItem.waypoint.anchorExpenseId;
    movedWp.anchorPosition = prevItem.waypoint.anchorPosition;
    alignDateForNeighbor(prevDate || nextDate);
  } else if (
    nextItem?.kind === 'waypoint' &&
    nextItem.waypoint?.anchorExpenseId &&
    nextItem.waypoint?.anchorPosition
  ) {
    movedWp.anchorExpenseId = nextItem.waypoint.anchorExpenseId;
    movedWp.anchorPosition = nextItem.waypoint.anchorPosition;
    alignDateForNeighbor(nextDate || prevDate);
  } else {
    delete movedWp.anchorExpenseId;
    delete movedWp.anchorPosition;
    const preferredDate =
      prevDate && currentDate && currentDate < prevDate
        ? prevDate
        : nextDate && currentDate && currentDate > nextDate
          ? nextDate
          : !currentDate
            ? prevDate || nextDate
            : undefined;
    if (preferredDate && preferredDate !== currentDate) {
      movedWp.date = preferredDate;
      delete movedWp.time;
    }

    // Clear explicit time if it contradicts same-day neighboring waypoint times
    if (movedWp.time && movedWp.date) {
      const prevTime =
        prevItem?.kind === 'waypoint' && prevItem.date === movedWp.date
          ? normalizeTime24(prevItem.time)
          : undefined;
      const nextTime =
        nextItem?.kind === 'waypoint' && nextItem.date === movedWp.date
          ? normalizeTime24(nextItem.time)
          : undefined;
      if ((prevTime && movedWp.time < prevTime) || (nextTime && movedWp.time > nextTime)) {
        delete movedWp.time;
      }
    }
  }

  // Construct the desired timeline order and extract waypoints in that exact visual order
  const desiredTimeline: UnifiedTripTimelineEntry[] = [
    ...remaining.slice(0, insertIdx),
    {
      ...draggedEntry,
      date: movedWp.date,
      time: movedWp.time,
      waypoint: movedWp,
    },
    ...remaining.slice(insertIdx),
  ];

  // Ensure unanchored same-day departure/arrival waypoints adjacent to a fuel stop
  // don't jump across that fuel stop when waypoint array index 0 changes.
  const waypointMap = new Map<string, TripWaypoint>();
  for (const wp of waypoints) {
    waypointMap.set(wp.id, wp.id === movedWp.id ? movedWp : { ...wp });
  }

  const orderedWaypointIds: string[] = [];
  desiredTimeline.forEach((entry, timelineIdx) => {
    if (entry.kind !== 'waypoint') return;
    const wp = waypointMap.get(entry.entityId);
    if (!wp) return;
    const wpPos = orderedWaypointIds.length;
    orderedWaypointIds.push(wp.id);

    if (wp.anchorExpenseId && wp.anchorPosition) return;
    const wpDate = wp.date?.trim();
    if (!wpDate) return;

    const effectiveTime = normalizeTime24(wp.time) ?? (wpPos === 0 ? '00:00' : '23:59');

    // Check if there is a fuel stop on the same day AFTER this waypoint whose time <= effectiveTime
    for (let j = timelineIdx + 1; j < desiredTimeline.length; j += 1) {
      const later = desiredTimeline[j];
      if (later.kind !== 'fuel') continue;
      if (later.date === wpDate) {
        const fuelTime = normalizeTime24(later.time) || '12:00';
        if (effectiveTime >= fuelTime) {
          wp.anchorExpenseId = later.entityId;
          wp.anchorPosition = 'before';
        }
      }
      break;
    }

    if (wp.anchorExpenseId && wp.anchorPosition) return;

    // Check if there is a fuel stop on the same day BEFORE this waypoint whose time >= effectiveTime
    for (let j = timelineIdx - 1; j >= 0; j -= 1) {
      const earlier = desiredTimeline[j];
      if (earlier.kind !== 'fuel') continue;
      if (earlier.date === wpDate) {
        const fuelTime = normalizeTime24(earlier.time) || '12:00';
        if (effectiveTime <= fuelTime) {
          wp.anchorExpenseId = earlier.entityId;
          wp.anchorPosition = 'after';
        }
      }
      break;
    }
  });

  // Preserve any waypoint that might not have appeared in timeline defensively
  const seenIds = new Set(orderedWaypointIds);
  for (const wp of waypoints) {
    if (!seenIds.has(wp.id)) {
      orderedWaypointIds.push(wp.id);
    }
  }

  return orderedWaypointIds
    .map((id) => waypointMap.get(id))
    .filter((wp): wp is TripWaypoint => Boolean(wp));
}


