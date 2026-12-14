import {
  MONTH_NAMES_SHORT,
  type ChecklistDueItem,
  type ChecklistDueState,
  type ChecklistRun,
  type ChecklistRunItemResult,
  type ChecklistTemplate,
  type Expense,
  type TireEvent,
  type Trip,
  type Vehicle,
} from '../types';
import { addMonthsToIsoDate } from '../domain/shared';
import { getEffectiveAssetOdometer } from '../domain/trips';
import { isReminderSnoozed } from '../domain/maintenance';

export function parseChecklistResults(resultsJson?: string | null): ChecklistRunItemResult[] {
  if (!resultsJson) return [];
  try {
    const parsed = JSON.parse(resultsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
      .map((entry, idx) => {
        const st = String(entry.status || 'pending');
        const status: ChecklistRunItemResult['status'] =
          st === 'pass' || st === 'flagged' || st === 'na' ? st : 'pending';
        return {
          itemId:
            typeof entry.itemId === 'string' && entry.itemId.trim()
              ? entry.itemId.trim()
              : `item-${idx + 1}`,
          label: typeof entry.label === 'string' ? entry.label.trim() : '',
          ...(typeof entry.section === 'string' && entry.section.trim()
            ? { section: entry.section.trim() }
            : {}),
          ...(typeof entry.readingLabel === 'string' && entry.readingLabel.trim()
            ? { readingLabel: entry.readingLabel.trim() }
            : {}),
          ...(typeof entry.readingUnit === 'string' && entry.readingUnit.trim()
            ? { readingUnit: entry.readingUnit.trim() }
            : {}),
          ...(typeof entry.guidance === 'string' && entry.guidance.trim()
            ? { guidance: entry.guidance.trim() }
            : {}),
          status,
          ...(typeof entry.reading === 'string' && entry.reading.trim()
            ? { reading: entry.reading.trim() }
            : {}),
          ...(typeof entry.notes === 'string' && entry.notes.trim()
            ? { notes: entry.notes.trim() }
            : {}),
          ...(typeof entry.linkedIssueId === 'string' && entry.linkedIssueId.trim()
            ? { linkedIssueId: entry.linkedIssueId.trim() }
            : {}),
        };
      })
      .filter((item) => Boolean(item.label));
  } catch {
    return [];
  }
}

export function summarizeRunResults(results: ChecklistRunItemResult[]): {
  total: number;
  checked: number;
  pass: number;
  flagged: number;
  na: number;
  pending: number;
  linkedIssues: number;
} {
  let pass = 0;
  let flagged = 0;
  let na = 0;
  let pending = 0;
  let linkedIssues = 0;
  for (const r of results) {
    if (r.status === 'pass') pass += 1;
    else if (r.status === 'flagged') flagged += 1;
    else if (r.status === 'na') na += 1;
    else pending += 1;
    if (r.linkedIssueId) linkedIssues += 1;
  }
  const total = results.length;
  return {
    total,
    checked: total - pending,
    pass,
    flagged,
    na,
    pending,
    linkedIssues,
  };
}

export function templateAppliesToVehicle(template: ChecklistTemplate, vehicle: Vehicle): boolean {
  if (template.vehicleId) {
    return template.vehicleId === vehicle.id;
  }
  const vType = vehicle.vehicleType === 'trailer' ? 'trailer' : 'vehicle';
  if (template.assetScope === 'all') return true;
  return template.assetScope === vType;
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/**
 * Evaluates all recurring & on-demand checklists against matching fleet assets
 * to determine overdue, due soon, completed-this-cycle, or on-demand status.
 */
export function calculateChecklistDueItems(
  templates: ChecklistTemplate[],
  runs: ChecklistRun[],
  vehicles: Vehicle[],
  expenses: Expense[],
  tireEvents: TireEvent[],
  referenceDateIso: string = new Date().toISOString().slice(0, 10),
  trips: Trip[] = [],
  allVehicles?: Vehicle[]
): ChecklistDueItem[] {
  const refYear = Number(referenceDateIso.slice(0, 4)) || new Date().getFullYear();
  const refMonth = Number(referenceDateIso.slice(5, 7)) || new Date().getMonth() + 1;

  const fleetForCalc = allVehicles && allVehicles.length > 0 ? allVehicles : vehicles;
  const odoByVehicle = new Map<string, number>();
  for (const v of vehicles) {
    odoByVehicle.set(
      v.id,
      getEffectiveAssetOdometer(v, trips, expenses, fleetForCalc, tireEvents)
    );
  }

  const out: ChecklistDueItem[] = [];

  for (const template of templates) {
    for (const vehicle of vehicles) {
      if (!templateAppliesToVehicle(template, vehicle)) continue;

      const matchingRuns = runs.filter(
        (r) => r.templateId === template.id && r.vehicleId === vehicle.id
      );

      const activeRun =
        matchingRuns
          .filter((r) => r.status === 'in_progress')
          .sort((a, b) => b.startedDate.localeCompare(a.startedDate))[0] || null;

      const lastCompletedRun =
        matchingRuns
          .filter((r) => r.status === 'completed')
          .sort((a, b) =>
            (b.completedDate || b.startedDate).localeCompare(a.completedDate || a.startedDate)
          )[0] || null;

      const lastDoneDate = lastCompletedRun
        ? lastCompletedRun.completedDate || lastCompletedRun.startedDate
        : null;

      const hasDueMonth =
        typeof template.dueMonth === 'number' && template.dueMonth >= 1 && template.dueMonth <= 12;
      const hasIntervalMonths =
        typeof template.intervalMonths === 'number' && template.intervalMonths >= 1;
      const hasIntervalKm =
        typeof template.intervalKm === 'number' &&
        template.intervalKm >= 100;

      const templateSnoozed = isReminderSnoozed(template.snoozedUntil, referenceDateIso);

      if (!hasDueMonth && !hasIntervalMonths && !hasIntervalKm) {
        out.push({
          key: `${template.id}:${vehicle.id}`,
          template,
          vehicle,
          dueState: 'on_demand',
          reasonText: lastDoneDate ? `Last run ${lastDoneDate}` : 'Ready anytime',
          lastCompletedRun,
          activeRun,
          nextDueDate: null,
          nextDueOdometer: null,
          daysUntilDue: null,
          kmRemaining: null,
          snoozedUntil: template.snoozedUntil ?? null,
          isSnoozed: templateSnoozed,
        });
        continue;
      }

      let dateState: ChecklistDueState = 'ok';
      let nextDueDate: string | null = null;
      let daysUntilDue: number | null = null;
      let dateReason = '';

      if (hasDueMonth) {
        const dueM = template.dueMonth!;
        const targetYear =
          dueM < refMonth - 2 ? refYear + 1 : dueM > refMonth + 9 ? refYear - 1 : refYear;
        const cycleAnchor = `${targetYear}-${String(dueM).padStart(2, '0')}-15`;
        const completedForCycle =
          lastDoneDate !== null && Math.abs(daysBetweenIso(lastDoneDate, cycleAnchor)) <= 75;

        if (completedForCycle) {
          const nextCycle = `${targetYear + 1}-${String(dueM).padStart(2, '0')}-15`;
          nextDueDate = nextCycle;
          daysUntilDue = daysBetweenIso(referenceDateIso, nextCycle);
          dateState = 'ok';
          dateReason = `Done ${lastDoneDate} · Next ${MONTH_NAMES_SHORT[dueM - 1]} ${targetYear + 1}`;
        } else {
          nextDueDate = cycleAnchor;
          daysUntilDue = daysBetweenIso(referenceDateIso, cycleAnchor);
          if (daysUntilDue <= 0) {
            dateState = 'overdue';
            dateReason = `Due ${MONTH_NAMES_SHORT[dueM - 1]} ${targetYear}`;
          } else if (daysUntilDue <= 35) {
            dateState = 'due_soon';
            dateReason = `Due in ${daysUntilDue}d (${MONTH_NAMES_SHORT[dueM - 1]})`;
          } else {
            dateState = 'ok';
            dateReason = `Next ${MONTH_NAMES_SHORT[dueM - 1]} ${targetYear}`;
          }
        }
      } else if (hasIntervalMonths) {
        if (!lastDoneDate) {
          dateState = 'due_soon';
          dateReason = `Not run yet (every ${template.intervalMonths} mos)`;
        } else {
          const computedNext = addMonthsToIsoDate(lastDoneDate, template.intervalMonths!);
          if (computedNext) {
            nextDueDate = computedNext;
            daysUntilDue = daysBetweenIso(referenceDateIso, computedNext);
            if (daysUntilDue <= 0) {
              dateState = 'overdue';
              dateReason = `Overdue by ${Math.abs(daysUntilDue)}d (last ${lastDoneDate})`;
            } else if (daysUntilDue <= 30) {
              dateState = 'due_soon';
              dateReason = `Due in ${daysUntilDue}d (${computedNext})`;
            } else {
              dateState = 'ok';
              dateReason = `Next ${computedNext}`;
            }
          }
        }
      }

      let kmState: ChecklistDueState = 'ok';
      let nextDueOdometer: number | null = null;
      let kmRemaining: number | null = null;
      let kmReason = '';

      if (hasIntervalKm) {
        const latestOdo = odoByVehicle.get(vehicle.id) || 0;
        const baseOdo =
          typeof lastCompletedRun?.odometer === 'number'
            ? lastCompletedRun.odometer
            : vehicle.initialOdometer || 0;
        nextDueOdometer = baseOdo + template.intervalKm!;
        kmRemaining = nextDueOdometer - latestOdo;
        if (kmRemaining <= 0) {
          kmState = 'overdue';
          kmReason = `Overdue by ${Math.abs(kmRemaining).toLocaleString()} km`;
        } else if (kmRemaining <= 1000) {
          kmState = 'due_soon';
          kmReason = `Due in ${kmRemaining.toLocaleString()} km`;
        } else {
          kmState = 'ok';
          kmReason = `Next at ${nextDueOdometer.toLocaleString()} km`;
        }
      }

      const rank = (s: ChecklistDueState) =>
        s === 'overdue' ? 0 : s === 'due_soon' ? 1 : s === 'ok' ? 2 : 3;

      const finalState: ChecklistDueState =
        rank(kmState) < rank(dateState) ? kmState : dateState;
      const reasonText =
        rank(kmState) < rank(dateState)
          ? kmReason || dateReason
          : dateReason || kmReason || 'Scheduled';

      out.push({
        key: `${template.id}:${vehicle.id}`,
        template,
        vehicle,
        dueState: finalState,
        reasonText,
        lastCompletedRun,
        activeRun,
        nextDueDate,
        nextDueOdometer,
        daysUntilDue,
        kmRemaining,
        snoozedUntil: template.snoozedUntil ?? null,
        isSnoozed: templateSnoozed,
      });
    }
  }

  const stateRank = (item: ChecklistDueItem) => {
    if (item.activeRun) return 0;
    if (item.dueState === 'overdue') return 1;
    if (item.dueState === 'due_soon') return 2;
    if (item.dueState === 'ok') return 3;
    return 4;
  };

  return out.sort((a, b) => {
    const rDiff = stateRank(a) - stateRank(b);
    if (rDiff !== 0) return rDiff;
    const tCmp = a.template.title.localeCompare(b.template.title);
    return tCmp !== 0 ? tCmp : a.vehicle.name.localeCompare(b.vehicle.name);
  });
}
