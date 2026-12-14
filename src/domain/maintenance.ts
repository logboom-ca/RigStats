import {
  resolveMaintenanceTriggerMode,
  type Expense,
  type MaintenanceAlertItem,
  type MaintenanceAlertStatus,
  type MaintenancePlanItem,
  type MaintenancePlanItemStatus,
  type TireEvent,
  type TireSet,
  type Trip,
  type Vehicle,
  type VehicleScope,
  type WearItem,
} from '../types';
import {
  addDaysToIsoDate,
  addMonthsToIsoDate,
  compareExpensesAsc,
  compareTireEventsAsc,
  daysBetweenIsoDates,
  formatNumber,
  parseUtcDateMs,
} from './shared';
import { calculateTireAgeStatus, calculateTireSetStats } from './tires';
import { getEffectiveAssetOdometer } from './trips';
import {
  calculateWearItemProjection,
  formatWearValue,
  parseBatteryPositionMetadata,
} from './wear';

/**
 * Returns true when `snoozedUntil` (YYYY-MM-DD) is strictly in the future relative
 * to `todayIso`. Automatically expires once `todayIso >= snoozedUntil`.
 */
export function isReminderSnoozed(
  snoozedUntil?: string | null,
  todayIso: string = new Date().toISOString().slice(0, 10)
): boolean {
  if (!snoozedUntil || typeof snoozedUntil !== 'string') return false;
  const trimmed = snoozedUntil.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  return trimmed > todayIso;
}

export function computeSnoozeUntilDate(
  todayIso: string = new Date().toISOString().slice(0, 10),
  daysToAdd: number = 7
): string {
  return addDaysToIsoDate(todayIso, Math.max(1, Math.round(daysToAdd))) || todayIso;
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
  excludedFallbackByPlanId?: Record<string, string[]>,
  options?: { trips?: Trip[]; vehicles?: Vehicle[]; effectiveOdometer?: number }
): MaintenancePlanItemStatus[] {
  const latestOdo =
    typeof options?.effectiveOdometer === 'number' && Number.isFinite(options.effectiveOdometer)
      ? Math.max(0, Math.round(options.effectiveOdometer))
      : getEffectiveAssetOdometer(
          vehicle,
          options?.trips ?? [],
          expenses,
          options?.vehicles ?? [],
          tireEvents
        );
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
  maintenancePlans: MaintenancePlanItem[] = [],
  wearItems: WearItem[] = [],
  trips: Trip[] = [],
  options?: { includeSnoozed?: boolean; allVehicles?: Vehicle[] }
): MaintenanceAlertItem[] {
  const fleetVehiclesForCalc =
    options?.allVehicles && options.allVehicles.length > 0 ? options.allVehicles : vehicles;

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
    const latestOdo = getEffectiveAssetOdometer(
      vehicle,
      trips,
      expenses,
      fleetVehiclesForCalc,
      tireEvents
    );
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
          isTrailer,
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
            isTrailer,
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
      const stats = calculateTireSetStats(
        set,
        tireEvents,
        latestOdo,
        expenses,
        maintenancePlans,
        isTrailer ? { trailer: vehicle, trips, vehicles: fleetVehiclesForCalc } : undefined
      );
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
          isTrailer,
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

      // Wave 2: Surface low / replace tread depth projections in Upcoming Maintenance
      const wp = stats.wearProjection;
      if (wp && (wp.status === 'replace' || wp.status === 'low')) {
        const subParts: string[] = [];
        if (wp.currentValue !== null) {
          subParts.push(
            `${formatWearValue(wp.currentValue, wp.unit)} (min ${formatWearValue(
              wp.minThreshold,
              wp.unit
            )})`
          );
        }
        if (wp.usableLifeRemainingPct !== null) {
          subParts.push(`${wp.usableLifeRemainingPct}% usable left`);
        }
        if (wp.projectedRemainingKm !== null && wp.projectedRemainingKm > 0) {
          subParts.push(`~${formatNumber(wp.projectedRemainingKm)} km est. left`);
        }
        alerts.push({
          id: `tire-wear:${set.id}`,
          vehicleId: vehicle.id,
          vehicleName: vehicle.name,
          vehicleColor: vehicle.color,
          isTrailer,
          source: 'tire_wear',
          title: `Tire Tread · ${set.name}`,
          subtitle: subParts.join(' · ') || 'Check tread depth',
          status: wp.status === 'replace' ? 'overdue' : 'due_soon',
          tireSetId: set.id,
          latestOdometer: latestOdo,
          kmRemaining: wp.projectedRemainingKm ?? undefined,
        });
      }

      // Tire Age Expectancy (5 yrs trailer / 10 yrs motorized vehicle)
      const tireAge = calculateTireAgeStatus(set, tireEvents, vehicle, todayIso);
      if (tireAge && (tireAge.status === 'replace' || tireAge.status === 'low')) {
        alerts.push({
          id: `tire-age:${set.id}`,
          vehicleId: vehicle.id,
          vehicleName: vehicle.name,
          vehicleColor: vehicle.color,
          isTrailer,
          source: 'tire_age',
          title: `Tire Age · ${set.name}`,
          subtitle: `Age ${tireAge.ageYears} / ${tireAge.maxAgeYears} yrs · Est. replace ${tireAge.replaceByDate.slice(
            0,
            7
          )}`,
          status: tireAge.status === 'replace' ? 'overdue' : 'due_soon',
          tireSetId: set.id,
          latestOdometer: latestOdo,
          nextDueDate: tireAge.replaceByDate,
          daysUntilDue: tireAge.daysUntilReplace,
        });
      }
    }

    // Wave 2: Active Brake, Battery & Consumable Wear Items flagged as 'low' or 'replace'
    const activeRigWearItems = wearItems.filter((w) => w.vehicleId === vehicle.id && w.isActive);
    for (const wearItem of activeRigWearItems) {
      const { projection, batteryAge } = calculateWearItemProjection(wearItem, {
        vehicle,
        trips,
        expenses,
        todayIso,
      });
      const wearFlagged = projection.status === 'replace' || projection.status === 'low';
      const ageFlagged =
        batteryAge !== null && (batteryAge.status === 'replace' || batteryAge.status === 'low');
      if (!wearFlagged && !ageFlagged) continue;

      const subParts: string[] = [];
      if (ageFlagged && batteryAge) {
        subParts.push(
          `Age ${batteryAge.ageYears} / ${batteryAge.maxAgeYears} yrs · Est. replace ${batteryAge.replaceByDate.slice(
            0,
            7
          )}`
        );
      }
      if (wearFlagged) {
        if (projection.currentValue !== null) {
          subParts.push(
            `${formatWearValue(projection.currentValue, projection.unit)} (min ${formatWearValue(
              projection.minThreshold,
              projection.unit
            )})`
          );
        }
        if (projection.usableLifeRemainingPct !== null) {
          subParts.push(`${projection.usableLifeRemainingPct}% usable left`);
        }
        if (projection.projectedRemainingKm !== null && projection.projectedRemainingKm > 0) {
          subParts.push(`~${formatNumber(projection.projectedRemainingKm)} km est. left`);
        }
      }

      const displayPos = batteryAge
        ? parseBatteryPositionMetadata(wearItem.position, wearItem.name).location
        : wearItem.position;
      const posSuffix =
        displayPos &&
        displayPos !== 'All' &&
        displayPos !== 'Battery' &&
        !wearItem.name.toLowerCase().includes(displayPos.toLowerCase())
          ? ` (${displayPos})`
          : '';

      const combinedStatus: MaintenanceAlertStatus =
        projection.status === 'replace' || batteryAge?.status === 'replace'
          ? 'overdue'
          : 'due_soon';

      alerts.push({
        id: `wear-item:${wearItem.id}`,
        vehicleId: vehicle.id,
        vehicleName: vehicle.name,
        vehicleColor: vehicle.color,
        isTrailer,
        source: 'wear_item',
        title: `${wearItem.name}${posSuffix}`,
        subtitle: subParts.join(' · ') || 'Wear threshold reached',
        status: combinedStatus,
        wearItemId: wearItem.id,
        latestOdometer: latestOdo,
        ...(wearFlagged && projection.projectedRemainingKm !== null
          ? { kmRemaining: projection.projectedRemainingKm }
          : {}),
        ...(ageFlagged && batteryAge
          ? {
              nextDueDate: batteryAge.replaceByDate,
              daysUntilDue: batteryAge.daysUntilReplace,
            }
          : {}),
      });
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
        todayIso,
        undefined,
        { trips, vehicles: fleetVehiclesForCalc, effectiveOdometer: latestOdo }
      );

      for (const ps of planStatuses) {
        if (ps.status === 'ok') continue;
        if (ps.lastExpenseId && existingExpenseIds.has(ps.lastExpenseId)) continue;
        if (isTireRotationPlanItem(ps.item) && hasTireAlert) continue;

        const snoozed = isReminderSnoozed(ps.item.snoozedUntil, todayIso);
        if (snoozed && !options?.includeSnoozed) continue;

        alerts.push({
          id: `plan:${ps.item.id}`,
          vehicleId: vehicle.id,
          vehicleName: vehicle.name,
          vehicleColor: vehicle.color,
          isTrailer,
          source: 'plan',
          title: ps.item.title,
          subtitle:
            ps.lastSource === 'factory_milestone'
              ? 'Manufacturer Plan (milestone estimate)'
              : 'Manufacturer Maintenance Plan',
          status: ps.status,
          planItemId: ps.item.id,
          snoozedUntil: ps.item.snoozedUntil ?? null,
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

export const LOCAL_ALERT_SNOOZES_STORAGE_KEY = 'rigstats_local_alert_snoozes_v1';

export function loadLocalAlertSnoozes(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_ALERT_SNOOZES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
        out[key] = val.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveLocalAlertSnoozes(map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_ALERT_SNOOZES_STORAGE_KEY, JSON.stringify(map));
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
