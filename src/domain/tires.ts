import type {
  Expense,
  MaintenancePlanItem,
  TireEvent,
  TireSet,
  TireSetComputedStats,
  Trip,
  Vehicle,
} from '../types';
import { compareExpensesAsc, compareTireEventsAsc, getLatestOdometer } from './shared';
import {
  buildTrailerMileageTimeline,
  getTrailerDistanceBetweenDates,
  isBulkMileageEstimateTrip,
} from './trips';
import {
  calculateAgeExpectancyStatus,
  calculateWearProjection,
  type AgeExpectancyStatus,
  type WearReading,
} from './wear';

export interface TrailerTireMileageContext {
  trailer: Vehicle;
  trips: Trip[];
  vehicles?: Vehicle[];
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
 * and wear projection for a tire set.
 * - For motorized vehicles: uses odometer stint diffs and honors editable `installedOdometer`.
 * - For trailers (when `trailerContext` is provided): computes stint & lifetime mileage strictly
 *   from date-ordered towing legs (`getTrailerDistanceBetweenDates`) within each mounted window.
 * - Wires tread-depth readings into the shared wear projection engine (`calculateWearProjection`).
 */
export function calculateTireSetStats(
  tireSet: TireSet,
  allTireEvents: TireEvent[],
  latestVehicleOdometer: number,
  expenses: Expense[] = [],
  maintenancePlans: MaintenancePlanItem[] = [],
  trailerContext?: TrailerTireMileageContext
): TireSetComputedStats {
  const isTrailerDateScoped = trailerContext?.trailer?.vehicleType === 'trailer';
  const trailer = trailerContext?.trailer;
  const trips = trailerContext?.trips || [];
  const fleetVehicles = trailerContext?.vehicles || [];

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
  const wearReadings: WearReading[] = [];

  // Track baseline mount point so initialTreadDepthMm can serve as reading #1 when no mount event has tread depth
  let firstBaselineDate: string | null = tireSet.installedDate || null;
  let firstBaselineSetKm = 0;
  let hasMountBaselineTread = false;

  const computeTrailerSpan = (startDate: string, endDate?: string | null): number => {
    if (!trailer || !startDate) return 0;
    return getTrailerDistanceBetweenDates(
      trailer,
      startDate,
      endDate,
      trips,
      expenses,
      fleetVehicles
    );
  };

  for (const ev of events) {
    if (ev.eventType === 'mount') {
      activeMountOdo = ev.odometer;
      activeMountDate = ev.date || null;
      lastMountEvent = ev;
      mountCount += 1;
      if (!firstBaselineDate && ev.date) {
        firstBaselineDate = ev.date;
      }
      if (ev.rotationPattern) {
        lastRotationEvent = ev;
      }
    } else if (ev.eventType === 'rotate') {
      lastRotationEvent = ev;
    }

    // Compute cumulative km driven on THIS tire set as of this event (for accurate wear rate across swaps)
    let stintKmAtEvent = 0;
    if (isTrailerDateScoped) {
      const stintStart = activeMountDate || tireSet.installedDate || null;
      if (stintStart && ev.date && ev.date >= stintStart) {
        stintKmAtEvent = computeTrailerSpan(stintStart, ev.date);
      }
    } else if (activeMountOdo !== null && ev.odometer >= activeMountOdo) {
      stintKmAtEvent = ev.odometer - activeMountOdo;
    } else if (
      activeMountOdo === null &&
      typeof tireSet.installedOdometer === 'number' &&
      ev.odometer >= tireSet.installedOdometer
    ) {
      stintKmAtEvent = ev.odometer - tireSet.installedOdometer;
    }

    const cumulativeSetKmAtEvent = Math.round(totalKm + stintKmAtEvent);

    const corners = [ev.treadDepthFL, ev.treadDepthFR, ev.treadDepthRL, ev.treadDepthRR].filter(
      (v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
    );
    if (corners.length > 0) {
      const avg = corners.reduce((sum, v) => sum + v, 0) / corners.length;
      const min = Math.min(...corners);
      latestTreadAvgMm = Number(avg.toFixed(1));
      latestTreadMinMm = Number(min.toFixed(1));
      if (cumulativeSetKmAtEvent === 0) {
        hasMountBaselineTread = true;
      }
      wearReadings.push({
        date: ev.date,
        odometer: cumulativeSetKmAtEvent,
        value: Number(avg.toFixed(2)),
      });
    }

    if (ev.eventType === 'remove') {
      lastRemoveEvent = ev;
      if (isTrailerDateScoped) {
        const stintStart = activeMountDate || tireSet.installedDate || null;
        if (stintStart && ev.date && ev.date >= stintStart) {
          totalKm += computeTrailerSpan(stintStart, ev.date);
        } else if (activeMountOdo !== null && ev.odometer >= activeMountOdo) {
          totalKm += ev.odometer - activeMountOdo;
        }
      } else if (activeMountOdo !== null && ev.odometer >= activeMountOdo) {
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
  if (tireSet.status === 'mounted') {
    if (isTrailerDateScoped) {
      // For trailers, installedDate (when explicitly edited) takes precedence over an older mount event date
      if (tireSet.installedDate) {
        if (!activeMountDate || (lastMountEvent && lastMountEvent.date !== tireSet.installedDate)) {
          activeMountDate = tireSet.installedDate;
          mountCount = Math.max(1, mountCount);
        }
      }
      if (typeof tireSet.installedOdometer === 'number') {
        if (activeMountOdo === null || (lastMountEvent && lastMountEvent.odometer !== tireSet.installedOdometer)) {
          activeMountOdo = tireSet.installedOdometer;
        }
      }
    } else if (typeof tireSet.installedOdometer === 'number') {
      if (activeMountOdo === null) {
        activeMountOdo = tireSet.installedOdometer;
        activeMountDate = tireSet.installedDate || null;
        mountCount = Math.max(1, mountCount);
      } else if (lastMountEvent && lastMountEvent.odometer !== tireSet.installedOdometer) {
        activeMountOdo = tireSet.installedOdometer;
        activeMountDate = tireSet.installedDate || lastMountEvent.date || null;
      }
    } else if (!activeMountDate && tireSet.installedDate) {
      activeMountDate = tireSet.installedDate;
    }
  }

  let currentStintKm = 0;
  if (tireSet.status === 'mounted') {
    if (isTrailerDateScoped && activeMountDate) {
      currentStintKm = computeTrailerSpan(activeMountDate, undefined);
      totalKm += currentStintKm;
    } else if (activeMountOdo !== null) {
      const effectiveOdo = Math.max(latestVehicleOdometer, activeMountOdo);
      currentStintKm = Math.max(0, effectiveOdo - activeMountOdo);
      totalKm += currentStintKm;
    }
  }

  // Prepend starting tread depth baseline at set km = 0 when provided and not already captured at km 0
  const effectiveStartingTread =
    typeof tireSet.startingTreadDepth === 'number' &&
    Number.isFinite(tireSet.startingTreadDepth) &&
    tireSet.startingTreadDepth > 0
      ? tireSet.startingTreadDepth
      : typeof tireSet.initialTreadDepthMm === 'number' &&
        Number.isFinite(tireSet.initialTreadDepthMm) &&
        tireSet.initialTreadDepthMm > 0
      ? tireSet.initialTreadDepthMm
      : undefined;

  if (effectiveStartingTread !== undefined && !hasMountBaselineTread) {
    const baselineDate = firstBaselineDate || activeMountDate || tireSet.purchaseDate || '';
    wearReadings.unshift({
      date: baselineDate,
      odometer: firstBaselineSetKm,
      value: effectiveStartingTread,
    });
    if (latestTreadAvgMm === null) {
      latestTreadAvgMm = Number(effectiveStartingTread.toFixed(1));
      latestTreadMinMm = Number(effectiveStartingTread.toFixed(1));
    }
  }

  // Find the highest valid rotation at or after the active mount baseline,
  // checking both explicit 'rotate' tire_events and matched tire-rotation maintenance expenses.
  let lastRotationOdometer: number | null = null;
  let lastRotationDate: string | null = null;
  let lastRotationSource: 'tire_event' | 'service_expense' | null = null;
  let lastRotationExpense: Expense | null = null;
  let bestRotationEvent: TireEvent | null = null;

  if (tireSet.status === 'mounted') {
    const occursAtOrAfterMount = (odo: number, date: string): boolean => {
      if (isTrailerDateScoped) {
        return !activeMountDate || !date || date >= activeMountDate;
      }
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
      const isNewer = isTrailerDateScoped
        ? !lastRotationDate || (ev.date || '') >= lastRotationDate
        : lastRotationOdometer === null ||
          ev.odometer > lastRotationOdometer ||
          (ev.odometer === lastRotationOdometer && (ev.date || '') >= (lastRotationDate || ''));
      if (isNewer) {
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
      if (!isTrailerDateScoped && (!exp.odometer || exp.odometer <= 0)) continue;
      if (!isTireRotationExpense(exp, maintenancePlans)) continue;
      if (!occursAtOrAfterMount(exp.odometer, exp.date)) continue;

      const isNewer = isTrailerDateScoped
        ? !lastRotationDate || (exp.date || '') > lastRotationDate
        : lastRotationOdometer === null || exp.odometer > lastRotationOdometer;

      if (isNewer) {
        lastRotationOdometer = exp.odometer;
        lastRotationDate = exp.date || null;
        lastRotationSource = 'service_expense';
        lastRotationExpense = exp;
      } else if (
        (!isTrailerDateScoped && exp.odometer === lastRotationOdometer) ||
        (isTrailerDateScoped && exp.date === lastRotationDate)
      ) {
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
    if (isTrailerDateScoped) {
      const anchorDate = lastRotationDate || activeMountDate;
      if (anchorDate) {
        kmSinceLastRotation = computeTrailerSpan(anchorDate, undefined);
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
    } else {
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
  }

  // Shared Wear Projection Engine:
  // Honors user-defined treadUnit ('mm' | '32nds'), startingTreadDepth, and minTreadDepth.
  // Defaults: Winter / 3PMSF sets 4.0 mm (5/32"); all-season, AT, summer, and trailer sets 2.5 mm (3/32").
  const treadUnit = tireSet.treadUnit === '32nds' ? '32nds' : 'mm';
  const defaultMinThreshold =
    treadUnit === '32nds'
      ? !isTrailerDateScoped && tireSet.season === 'winter'
        ? 5
        : 3
      : !isTrailerDateScoped && tireSet.season === 'winter'
      ? 4.0
      : 2.5;
  const minThresholdVal =
    typeof tireSet.minTreadDepth === 'number' &&
    Number.isFinite(tireSet.minTreadDepth) &&
    tireSet.minTreadDepth >= 0
      ? tireSet.minTreadDepth
      : defaultMinThreshold;
  const defaultStartingTread =
    treadUnit === '32nds'
      ? tireSet.season === 'winter'
        ? 12
        : 10
      : tireSet.season === 'winter'
      ? 9.5
      : 8.5;
  const startingTreadVal =
    effectiveStartingTread ?? wearReadings[0]?.value ?? defaultStartingTread;

  const wearProjection = calculateWearProjection({
    startingValue: startingTreadVal,
    minThreshold: minThresholdVal,
    unit: treadUnit,
    readings: wearReadings,
  });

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
    activeMountDate,
    isTrailerDateScoped,
    latestTreadAvgMm,
    latestTreadMinMm,
    wearRateMmPer10kKm: wearProjection.wearRatePer10kKm,
    wearProjection,
    remainingWarrantyKm: remainingWarrantyKm !== null ? Math.round(remainingWarrantyKm) : null,
    mountCount,
  };
}

// ============================================================================
// Tire Age Expectancy (5 yrs Trailer / 10 yrs Motorized Vehicle)
// ============================================================================

export const TRAILER_TIRE_MAX_AGE_YEARS = 5;
export const VEHICLE_TIRE_MAX_AGE_YEARS = 10;

/**
 * Computes age-based life expectancy for a tire set.
 * Anchors primarily to `tireSet.installedDate`, falling back to the earliest `mount`
 * `TireEvent.date` if `installedDate` is blank.
 * - Trailer tires (`vehicleType === 'trailer'`): 5 years
 * - Motorized vehicle tires (`vehicleType === 'vehicle'`): 10 years
 * Flags `'low'` within 6 months of `replaceByDate` and `'replace'` at/past `replaceByDate`.
 */
export function calculateTireAgeStatus(
  tireSet: TireSet,
  tireEvents: TireEvent[],
  vehicle?: Pick<Vehicle, 'vehicleType'> | null,
  todayIso: string = new Date().toISOString().slice(0, 10)
): AgeExpectancyStatus | null {
  const isIso = (val?: string | null): val is string =>
    typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());

  let anchorDate: string | null = isIso(tireSet.installedDate)
    ? tireSet.installedDate.trim()
    : null;

  if (!anchorDate) {
    const earliestMount = tireEvents
      .filter(
        (ev) => ev.tireSetId === tireSet.id && ev.eventType === 'mount' && isIso(ev.date)
      )
      .sort(compareTireEventsAsc)[0];
    if (earliestMount) {
      anchorDate = earliestMount.date.trim();
    }
  }

  if (!anchorDate) return null;

  const maxAgeYears =
    vehicle?.vehicleType === 'trailer'
      ? TRAILER_TIRE_MAX_AGE_YEARS
      : VEHICLE_TIRE_MAX_AGE_YEARS;

  return calculateAgeExpectancyStatus(anchorDate, maxAgeYears, todayIso);
}

// ============================================================================
// Tire Set Mileage Audit Trail ("Transactions" Breakdown)
// ============================================================================

export type TireMileageTransactionKind =
  | 'mount'
  | 'remove'
  | 'rotate'
  | 'inspect'
  | 'trip'
  | 'fuel'
  | 'bulk_estimate'
  | 'service'
  | 'current';

export interface TireMileageTransaction {
  id: string;
  date: string;
  time?: string;
  kind: TireMileageTransactionKind;
  label: string;
  detail?: string;
  sourceId?: string;
  startOdometer?: number;
  endOdometer?: number;
  deltaKm: number;
  stintCumulativeKm: number;
  isOffRoad?: boolean;
  grossEstimateKm?: number;
  deductedKm?: number;
  windowStartDate?: string;
  windowEndDate?: string;
}

export interface TireMileageStintBreakdown {
  stintIndex: number;
  mountDate: string | null;
  removeDate: string | null;
  isCurrent: boolean;
  mountOdometer: number | null;
  endOdometer: number | null;
  stintKm: number;
  transactions: TireMileageTransaction[];
}

export interface TireSetMileageBreakdown {
  tireSetId: string;
  isTrailer: boolean;
  totalKm: number;
  stints: TireMileageStintBreakdown[];
  transactionCount: number;
}

/**
 * Returns a transparent stint-by-stint & transaction-level audit breakdown showing
 * exactly how a tire set's lifetime and stint mileage was computed:
 * - Trailers: each mounted date window lists the exact dated towing legs (trips & standalone
 *   towing fill-ups) from `buildTrailerMileageTimeline` inside `[mountDate, removeDate]`.
 * - Motorized vehicles: each mounted stint lists Mount baseline, chronological fuel/service/trip
 *   odometer checkpoints & rotation/tread events within the stint, and Removal or Current Odometer.
 */
export function getTireSetMileageBreakdown(
  tireSet: TireSet,
  allTireEvents: TireEvent[],
  vehicle: Vehicle | null | undefined,
  trips: Trip[],
  expenses: Expense[],
  vehicles: Vehicle[] = [],
  latestVehicleOdometerOverride?: number
): TireSetMileageBreakdown {
  const isTrailer = vehicle?.vehicleType === 'trailer';
  const events = allTireEvents
    .filter((ev) => ev.tireSetId === tireSet.id)
    .sort(compareTireEventsAsc);

  interface RawStint {
    mountDate: string | null;
    mountTime?: string;
    removeDate: string | null;
    removeTime?: string;
    mountOdo: number | null;
    removeOdo: number | null;
    isCurrent: boolean;
    mountEvent?: TireEvent;
    removeEvent?: TireEvent;
    midEvents: TireEvent[];
  }

  const rawStints: RawStint[] = [];
  let activeMountOdo: number | null = null;
  let activeMountDate: string | null = null;
  let activeMountTime: string | undefined;
  let activeMountEvent: TireEvent | undefined;
  let activeMidEvents: TireEvent[] = [];
  let lastMountEvent: TireEvent | null = null;

  for (const ev of events) {
    if (ev.eventType === 'mount') {
      activeMountOdo = ev.odometer;
      activeMountDate = ev.date || null;
      activeMountTime = ev.time;
      activeMountEvent = ev;
      lastMountEvent = ev;
      activeMidEvents = [];
    } else if (ev.eventType === 'remove') {
      const startOdo =
        activeMountOdo !== null
          ? activeMountOdo
          : typeof tireSet.installedOdometer === 'number'
          ? tireSet.installedOdometer
          : null;
      const startDate = activeMountDate || tireSet.installedDate || null;
      if (startOdo !== null || (isTrailer && startDate)) {
        rawStints.push({
          mountDate: startDate,
          mountTime: activeMountTime,
          removeDate: ev.date || null,
          removeTime: ev.time,
          mountOdo: startOdo,
          removeOdo: ev.odometer,
          isCurrent: false,
          mountEvent: activeMountEvent,
          removeEvent: ev,
          midEvents: activeMidEvents,
        });
      }
      activeMountOdo = null;
      activeMountDate = null;
      activeMountTime = undefined;
      activeMountEvent = undefined;
      activeMidEvents = [];
    } else {
      activeMidEvents.push(ev);
    }
  }

  if (tireSet.status === 'mounted') {
    if (isTrailer) {
      if (tireSet.installedDate) {
        if (!activeMountDate || (lastMountEvent && lastMountEvent.date !== tireSet.installedDate)) {
          activeMountDate = tireSet.installedDate;
          activeMountTime = tireSet.installedTime;
        }
      }
      if (typeof tireSet.installedOdometer === 'number') {
        if (
          activeMountOdo === null ||
          (lastMountEvent && lastMountEvent.odometer !== tireSet.installedOdometer)
        ) {
          activeMountOdo = tireSet.installedOdometer;
        }
      }
      if (activeMountDate || activeMountOdo !== null) {
        rawStints.push({
          mountDate: activeMountDate,
          mountTime: activeMountTime,
          removeDate: null,
          mountOdo: activeMountOdo,
          removeOdo: null,
          isCurrent: true,
          mountEvent: activeMountEvent,
          midEvents: activeMidEvents,
        });
      }
    } else {
      if (typeof tireSet.installedOdometer === 'number') {
        if (activeMountOdo === null) {
          activeMountOdo = tireSet.installedOdometer;
          activeMountDate = tireSet.installedDate || null;
          activeMountTime = tireSet.installedTime;
        } else if (lastMountEvent && lastMountEvent.odometer !== tireSet.installedOdometer) {
          activeMountOdo = tireSet.installedOdometer;
          activeMountDate = tireSet.installedDate || lastMountEvent.date || null;
          activeMountTime = tireSet.installedTime || lastMountEvent.time;
        }
      } else if (!activeMountDate && tireSet.installedDate) {
        activeMountDate = tireSet.installedDate;
      }
      if (activeMountOdo !== null) {
        rawStints.push({
          mountDate: activeMountDate,
          mountTime: activeMountTime,
          removeDate: null,
          mountOdo: activeMountOdo,
          removeOdo: null,
          isCurrent: true,
          mountEvent: activeMountEvent,
          midEvents: activeMidEvents,
        });
      }
    }
  }

  const trailerTimeline =
    isTrailer && vehicle
      ? buildTrailerMileageTimeline(vehicle, trips, expenses, vehicles)
      : [];

  const latestVehicleOdo =
    typeof latestVehicleOdometerOverride === 'number'
      ? latestVehicleOdometerOverride
      : getLatestOdometer(
          expenses,
          vehicle?.id || tireSet.vehicleId,
          vehicle?.initialOdometer || 0,
          allTireEvents
        );

  const stints: TireMileageStintBreakdown[] = rawStints.map((stint, idx) => {
    const transactions: TireMileageTransaction[] = [];

    if (isTrailer && vehicle && stint.mountDate) {
      const mountStart = stint.mountDate;
      const removeEnd = stint.removeDate;

      transactions.push({
        id: `stint-${idx}-mount`,
        date: mountStart,
        ...(stint.mountTime ? { time: stint.mountTime } : {}),
        kind: 'mount',
        label: 'Mounted on Trailer',
        ...(stint.mountOdo !== null ? { endOdometer: stint.mountOdo } : {}),
        deltaKm: 0,
        stintCumulativeKm: 0,
      });

      let runningStintKm = 0;
      const matchingLegs = trailerTimeline.filter((leg) => {
        if (leg.sourceType === 'baseline') return false;
        if (leg.date < mountStart) return false;
        if (removeEnd && leg.date > removeEnd) return false;
        return true;
      });

      for (const leg of matchingLegs) {
        runningStintKm += leg.distanceKm;
        const detailParts: string[] = [];
        if (leg.towVehicleName) detailParts.push(leg.towVehicleName);
        if (leg.isOffRoad) detailParts.push('Off-Road');
        const txKind: TireMileageTransactionKind =
          leg.sourceType === 'bulk_estimate'
            ? 'bulk_estimate'
            : leg.sourceType === 'trip'
            ? 'trip'
            : 'fuel';
        transactions.push({
          id: `stint-${idx}-${leg.id}`,
          date: leg.date,
          ...(leg.time ? { time: leg.time } : {}),
          kind: txKind,
          label: leg.label,
          ...(detailParts.length > 0 ? { detail: detailParts.join(' · ') } : {}),
          sourceId: leg.sourceId,
          ...(leg.startOdometer !== undefined ? { startOdometer: leg.startOdometer } : {}),
          endOdometer: leg.cumulativeOdometer,
          deltaKm: leg.distanceKm,
          stintCumulativeKm: Math.round(runningStintKm),
          isOffRoad: leg.isOffRoad,
          ...(leg.grossEstimateKm !== undefined ? { grossEstimateKm: leg.grossEstimateKm } : {}),
          ...(leg.deductedKm !== undefined ? { deductedKm: leg.deductedKm } : {}),
          ...(leg.windowStartDate ? { windowStartDate: leg.windowStartDate } : {}),
          ...(leg.windowEndDate ? { windowEndDate: leg.windowEndDate } : {}),
        });
      }

      if (removeEnd) {
        transactions.push({
          id: `stint-${idx}-remove`,
          date: removeEnd,
          ...(stint.removeTime ? { time: stint.removeTime } : {}),
          kind: 'remove',
          label: 'Removed / Stored',
          ...(stint.removeOdo !== null ? { endOdometer: stint.removeOdo } : {}),
          deltaKm: 0,
          stintCumulativeKm: Math.round(runningStintKm),
        });
      }

      return {
        stintIndex: idx + 1,
        mountDate: mountStart,
        removeDate: removeEnd,
        isCurrent: stint.isCurrent,
        mountOdometer: stint.mountOdo,
        endOdometer: stint.removeOdo,
        stintKm: Math.round(runningStintKm),
        transactions,
      };
    }

    // Motorized vehicle (or trailer fallback without mountDate)
    const mountOdo = stint.mountOdo ?? 0;
    const endOdo =
      stint.removeOdo !== null
        ? Math.max(mountOdo, stint.removeOdo)
        : Math.max(mountOdo, latestVehicleOdo);
    const stintKm = Math.max(0, Math.round(endOdo - mountOdo));

    transactions.push({
      id: `stint-${idx}-mount`,
      date: stint.mountDate || '',
      ...(stint.mountTime ? { time: stint.mountTime } : {}),
      kind: 'mount',
      label: 'Mounted / Installed',
      endOdometer: Math.round(mountOdo),
      deltaKm: 0,
      stintCumulativeKm: 0,
    });

    interface OdoCheckpoint {
      id: string;
      date: string;
      time?: string;
      odometer: number;
      kind: TireMileageTransactionKind;
      label: string;
      detail?: string;
      sourceId?: string;
      isOffRoad?: boolean;
    }

    const checkpoints: OdoCheckpoint[] = [];

    // 1. Mid-stint tire events (rotations / tread checks)
    for (const ev of stint.midEvents) {
      if (ev.odometer > mountOdo && ev.odometer <= endOdo) {
        checkpoints.push({
          id: `ev-${ev.id}`,
          date: ev.date,
          time: ev.time,
          odometer: Math.round(ev.odometer),
          kind: ev.eventType === 'rotate' ? 'rotate' : 'inspect',
          label: ev.eventType === 'rotate' ? 'Tire Rotation' : 'Tread Check',
          detail: ev.rotationPattern || ev.notes || undefined,
          sourceId: ev.id,
        });
      }
    }

    // 2. Logged fuel & maintenance odometer checkpoints within this stint
    const stintExpenses = expenses.filter(
      (e) =>
        !e.deletedAt &&
        e.vehicleId === tireSet.vehicleId &&
        (e.type === 'fuel' || e.type === 'maintenance') &&
        !e.odometerEstimated &&
        e.odometer > mountOdo &&
        e.odometer <= endOdo &&
        (!stint.mountDate || !e.date || e.date >= stint.mountDate) &&
        (!stint.removeDate || !e.date || e.date <= stint.removeDate)
    );

    for (const exp of stintExpenses) {
      const stationOrSub =
        exp.type === 'fuel'
          ? [exp.brand?.trim(), exp.vendor?.trim()]
              .filter((s, i, arr) => Boolean(s) && arr.indexOf(s) === i)
              .join(' — ') || 'Fuel Fill-Up'
          : exp.subCategory?.trim() || 'Maintenance Service';
      checkpoints.push({
        id: `exp-${exp.id}`,
        date: exp.date,
        time: exp.time,
        odometer: Math.round(exp.odometer),
        kind: exp.type === 'fuel' ? 'fuel' : 'service',
        label: stationOrSub,
        detail: exp.type === 'maintenance' ? exp.vendor || undefined : undefined,
        sourceId: exp.id,
        isOffRoad: Boolean(exp.isOffRoad),
      });
    }

    // 3. Vehicle trips with explicit endOdometer inside this stint
    const stintTrips = trips.filter(
      (t) =>
        !t.deletedAt &&
        !isBulkMileageEstimateTrip(t) &&
        t.vehicleId === tireSet.vehicleId &&
        typeof t.endOdometer === 'number' &&
        t.endOdometer > mountOdo &&
        t.endOdometer <= endOdo &&
        (!stint.mountDate || (t.endDate || t.startDate) >= stint.mountDate) &&
        (!stint.removeDate || (t.endDate || t.startDate) <= stint.removeDate)
    );
    for (const trip of stintTrips) {
      checkpoints.push({
        id: `trip-${trip.id}`,
        date: trip.endDate || trip.startDate,
        odometer: Math.round(trip.endOdometer!),
        kind: 'trip',
        label: trip.name?.trim() || 'Logged Trip',
        sourceId: trip.id,
        isOffRoad: Boolean(trip.isOffRoad),
      });
    }

    checkpoints.sort((a, b) => {
      if (a.odometer !== b.odometer) return a.odometer - b.odometer;
      const dCmp = (a.date || '').localeCompare(b.date || '');
      if (dCmp !== 0) return dCmp;
      return (a.time || '').localeCompare(b.time || '');
    });

    let prevOdo = Math.round(mountOdo);
    for (const cp of checkpoints) {
      if (cp.odometer < prevOdo) continue;
      const delta = Math.max(0, cp.odometer - prevOdo);
      // Skip zero-delta duplicate checkpoints unless they are explicit tire events or trips
      if (delta === 0 && cp.kind !== 'rotate' && cp.kind !== 'inspect' && cp.kind !== 'trip') {
        continue;
      }
      transactions.push({
        id: `stint-${idx}-${cp.id}`,
        date: cp.date,
        ...(cp.time ? { time: cp.time } : {}),
        kind: cp.kind,
        label: cp.label,
        ...(cp.detail ? { detail: cp.detail } : {}),
        ...(cp.sourceId ? { sourceId: cp.sourceId } : {}),
        startOdometer: prevOdo,
        endOdometer: cp.odometer,
        deltaKm: delta,
        stintCumulativeKm: Math.max(0, cp.odometer - Math.round(mountOdo)),
        isOffRoad: cp.isOffRoad,
      });
      prevOdo = cp.odometer;
    }

    if (!stint.isCurrent && stint.removeOdo !== null) {
      const remDelta = Math.max(0, Math.round(endOdo) - prevOdo);
      transactions.push({
        id: `stint-${idx}-remove`,
        date: stint.removeDate || '',
        ...(stint.removeTime ? { time: stint.removeTime } : {}),
        kind: 'remove',
        label: 'Removed / Stored',
        startOdometer: prevOdo,
        endOdometer: Math.round(endOdo),
        deltaKm: remDelta,
        stintCumulativeKm: stintKm,
      });
    } else if (stint.isCurrent && (endOdo > prevOdo || transactions.length === 1)) {
      const remDelta = Math.max(0, Math.round(endOdo) - prevOdo);
      transactions.push({
        id: `stint-${idx}-current`,
        date: '',
        kind: 'current',
        label: 'Current Vehicle Odometer',
        startOdometer: prevOdo,
        endOdometer: Math.round(endOdo),
        deltaKm: remDelta,
        stintCumulativeKm: stintKm,
      });
    }

    return {
      stintIndex: idx + 1,
      mountDate: stint.mountDate,
      removeDate: stint.removeDate,
      isCurrent: stint.isCurrent,
      mountOdometer: Math.round(mountOdo),
      endOdometer: Math.round(endOdo),
      stintKm,
      transactions,
    };
  });

  const totalKm = Math.round(stints.reduce((sum, s) => sum + s.stintKm, 0));
  const transactionCount = stints.reduce((sum, s) => sum + s.transactions.length, 0);

  return {
    tireSetId: tireSet.id,
    isTrailer,
    totalKm,
    stints,
    transactionCount,
  };
}
