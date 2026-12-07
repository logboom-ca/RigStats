import type {
  Expense,
  MaintenancePlanItem,
  TireEvent,
  TireSet,
  TireSetComputedStats,
  Trip,
  Vehicle,
} from '../types';
import { compareExpensesAsc, compareTireEventsAsc } from './shared';
import { getTrailerDistanceBetweenDates } from './trips';
import { calculateWearProjection, type WearReading } from './wear';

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
