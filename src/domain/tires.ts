import type {
  Expense,
  MaintenancePlanItem,
  TireEvent,
  TireSet,
  TireSetComputedStats,
} from '../types';
import { compareExpensesAsc, compareTireEventsAsc } from './shared';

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
