import {
  MONTH_NAMES_SHORT,
  type ChecklistAssetScope,
  type ChecklistCategory,
  type ChecklistDueItem,
  type ChecklistDueState,
  type ChecklistRun,
  type ChecklistRunItemResult,
  type ChecklistTemplate,
  type ChecklistTemplateDraft,
  type ChecklistTemplateItem,
  type Expense,
  type IssueCategory,
  type TireEvent,
  type Vehicle,
} from '../types';
import { addMonthsToIsoDate, getLatestOdometer } from '../utils/calculations';

export interface ChecklistPresetSeed {
  key: string;
  title: string;
  category: ChecklistCategory;
  assetScope: ChecklistAssetScope;
  intervalMonths?: number;
  intervalKm?: number;
  dueMonth?: number;
  description: string;
  items: ChecklistTemplateItem[];
}

export const CHECKLIST_STARTER_PRESETS: ChecklistPresetSeed[] = [
  {
    key: 'preset-fall-trailer-winterization',
    title: 'Fall Trailer Winterization',
    category: 'seasonal',
    assetScope: 'trailer',
    intervalMonths: 12,
    dueMonth: 10,
    description:
      'Drain plumbing & water heater, bypass tank, pump RV antifreeze through all lines & traps, and prep batteries/seals for freezing storage.',
    items: [
      {
        id: 'w-1',
        section: 'Plumbing & Water System',
        label: 'Drain fresh, grey, and black holding tanks completely and flush',
        guidance: 'Leave low-point drain valves open until tank drains clear.',
      },
      {
        id: 'w-2',
        section: 'Plumbing & Water System',
        label: 'Drain water heater tank and inspect/remove anode rod',
        guidance: 'Verify heater is OFF and cool; relieve pressure valve before removing plug.',
      },
      {
        id: 'w-3',
        section: 'Plumbing & Water System',
        label: 'Turn water heater bypass valve(s) to BYPASS position',
        guidance: 'Prevents wasting 6+ gallons of RV antifreeze inside the tank.',
      },
      {
        id: 'w-4',
        section: 'Plumbing & Water System',
        label: 'Remove inline / under-sink water filter cartridges',
      },
      {
        id: 'w-5',
        section: 'Plumbing & Water System',
        label: 'Pump non-toxic RV antifreeze (-50°C) through all hot & cold taps, toilet, and outdoor shower',
        readingLabel: 'Antifreeze used',
        readingUnit: 'L',
      },
      {
        id: 'w-6',
        section: 'Plumbing & Water System',
        label: 'Pour 1 cup RV antifreeze into each sink, shower, and toilet P-trap',
      },
      {
        id: 'w-7',
        section: 'Electrical & Propane',
        label: 'Charge house batteries to 100%, disconnect negative / flip main disconnect',
        readingLabel: 'Battery voltage',
        readingUnit: 'V',
      },
      {
        id: 'w-8',
        section: 'Electrical & Propane',
        label: 'Close propane cylinder valves and cover regulator / tongue jack',
      },
      {
        id: 'w-9',
        section: 'Exterior, Tires & Storage',
        label: 'Inspect roof, window, and vent sealant seams for cracks or lifting',
      },
      {
        id: 'w-10',
        section: 'Exterior, Tires & Storage',
        label: 'Inflate trailer tires to cold storage PSI and place wheel chocks / covers',
        readingLabel: 'Cold PSI',
        readingUnit: 'PSI',
      },
      {
        id: 'w-11',
        section: 'Exterior, Tires & Storage',
        label: 'Prop fridge/freezer doors ajar, remove food, and add moisture absorbers',
      },
    ],
  },
  {
    key: 'preset-spring-trailer-prep',
    title: 'Spring Trailer De-Winterization & Shakedown',
    category: 'seasonal',
    assetScope: 'trailer',
    intervalMonths: 12,
    dueMonth: 4,
    description:
      'Flush & sanitize water lines, reinstall anode rod, test propane/12V/brakes, check tire pressures, and inspect seals before first camp.',
    items: [
      {
        id: 'sp-1',
        section: 'Plumbing & Water System',
        label: 'Flush RV antifreeze from all hot/cold lines until water runs completely clear',
      },
      {
        id: 'sp-2',
        section: 'Plumbing & Water System',
        label: 'Sanitize fresh water tank & lines with bleach solution, flush, and install fresh water filter',
      },
      {
        id: 'sp-3',
        section: 'Plumbing & Water System',
        label: 'Install water heater anode rod/plug, return bypass to NORMAL, fill tank before lighting',
      },
      {
        id: 'sp-4',
        section: 'Electrical & Safety',
        label: 'Reconnect house battery, verify charge & converter output',
        readingLabel: 'Resting voltage',
        readingUnit: 'V',
      },
      {
        id: 'sp-5',
        section: 'Electrical & Safety',
        label: 'Test smoke alarm, CO/LP gas detector, and fire extinguisher gauge',
      },
      {
        id: 'sp-6',
        section: 'Electrical & Safety',
        label: 'Test propane stove, furnace, fridge, and water heater ignition & leak-check fittings',
      },
      {
        id: 'sp-7',
        section: 'Running Gear & Exterior',
        label: 'Check trailer tire tread, DOT age code, and cold inflation PSI (including spare)',
        readingLabel: 'Cold PSI',
        readingUnit: 'PSI',
      },
      {
        id: 'sp-8',
        section: 'Running Gear & Exterior',
        label: 'Torque wheel lug nuts to spec and inspect hub grease caps / bearings',
        readingLabel: 'Lug torque',
        readingUnit: 'ft-lb',
      },
      {
        id: 'sp-9',
        section: 'Running Gear & Exterior',
        label: 'Test 7-way running lights, turn signals, brake lights, and breakaway switch lockup',
      },
    ],
  },
  {
    key: 'preset-pre-trip-walkaround',
    title: 'Pre-Trip Walkaround & Hitch Check',
    category: 'pre_trip',
    assetScope: 'all',
    description:
      'Quick safety walkaround before highway travel or towing: tires, lights, fluids, coupler latch, breakaway cable, and brake controller test.',
    items: [
      {
        id: 'pt-1',
        section: 'Tires & Torque',
        label: 'Check cold tire pressures on all corners plus spare',
        readingLabel: 'Tire PSI',
        readingUnit: 'PSI',
      },
      {
        id: 'pt-2',
        section: 'Tires & Torque',
        label: 'Visual check for sidewall bulges, nails, and lug nut tightness',
      },
      {
        id: 'pt-3',
        section: 'Under Hood & Fluids',
        label: 'Check engine oil level, coolant reservoir, and windshield washer fluid',
      },
      {
        id: 'pt-4',
        section: 'Lights & Visibility',
        label: 'Verify headlights, brake lights, turn signals, hazards, and marker lights',
      },
      {
        id: 'pt-5',
        section: 'Hitch & Towing (N/A if unladen)',
        label: 'Verify coupler locked with safety pin, hitch pin clipped, and safety chains crossed',
      },
      {
        id: 'pt-6',
        section: 'Hitch & Towing (N/A if unladen)',
        label: 'Confirm 7-way cord secured with slack, breakaway cable attached, and stabilizer jacks up',
      },
      {
        id: 'pt-7',
        section: 'Hitch & Towing (N/A if unladen)',
        label: 'Perform low-speed manual trailer brake controller tug test',
        readingLabel: 'Brake gain',
      },
      {
        id: 'pt-8',
        section: 'Cabin & Cargo',
        label: 'Confirm exterior hatches, roof vents, awnings, and cargo tie-downs are locked',
      },
    ],
  },
  {
    key: 'preset-battery-health-check',
    title: 'Battery & Charging Health Check',
    category: 'battery',
    assetScope: 'all',
    intervalMonths: 6,
    description:
      'Semi-annual 12V starter / house battery voltage check, alternator charging voltage, terminal corrosion cleaning, and load health check.',
    items: [
      {
        id: 'bat-1',
        section: 'Voltage & Charging',
        label: 'Measure resting open-circuit voltage (engine/charger off ≥ 2 hrs)',
        readingLabel: 'Resting V',
        readingUnit: 'V',
        guidance: 'Healthy lead-acid ~12.6V+; AGM ~12.8V+; LiFePO4 ~13.2–13.4V.',
      },
      {
        id: 'bat-2',
        section: 'Voltage & Charging',
        label: 'Measure charging voltage (engine idling / shore converter active)',
        readingLabel: 'Charging V',
        readingUnit: 'V',
        guidance: 'Typically 13.8–14.5V depending on alternator / smart charger.',
      },
      {
        id: 'bat-3',
        section: 'Voltage & Charging',
        label: 'Check cranking voltage dip or tester SOH / CCA rating',
        readingLabel: 'Measured CCA',
        readingUnit: 'CCA',
      },
      {
        id: 'bat-4',
        section: 'Physical & Connections',
        label: 'Inspect battery terminals & clamps for corrosion, tightness, and dielectric grease',
      },
      {
        id: 'bat-5',
        section: 'Physical & Connections',
        label: 'Check hold-down bracket security, case swelling, and electrolyte level (if flooded)',
      },
      {
        id: 'bat-6',
        section: 'Physical & Connections',
        label: 'Verify breakaway battery or spare key fob batteries if applicable',
      },
    ],
  },
  {
    key: 'preset-winter-vehicle-prep',
    title: 'Winter Vehicle Prep & Cold-Weather Inspection',
    category: 'seasonal',
    assetScope: 'vehicle',
    intervalMonths: 12,
    dueMonth: 11,
    description:
      'Prepare trucks and SUVs for winter mountain passes: winter tires, -40°C washer fluid, coolant freeze point, wipers, battery, and emergency kit.',
    items: [
      {
        id: 'wv-1',
        section: 'Tires & Traction',
        label: 'Verify winter / 3PMSF tires mounted, tread depth checked, and cold PSI adjusted',
        readingLabel: 'Min tread',
        readingUnit: 'mm',
      },
      {
        id: 'wv-2',
        section: 'Tires & Traction',
        label: 'Re-torque wheel lug nuts to factory spec after seasonal swap',
        readingLabel: 'Lug torque',
        readingUnit: 'ft-lb',
      },
      {
        id: 'wv-3',
        section: 'Fluids & Visibility',
        label: 'Top up with -40°C winter windshield washer fluid and inspect wiper blades',
      },
      {
        id: 'wv-4',
        section: 'Fluids & Visibility',
        label: 'Check coolant freeze protection & reservoir level',
        readingLabel: 'Freeze point',
        readingUnit: '°C',
      },
      {
        id: 'wv-5',
        section: 'Electrical & Starting',
        label: 'Check 12V starter battery voltage and test block heater cord (if equipped)',
        readingLabel: 'Battery V',
        readingUnit: 'V',
      },
      {
        id: 'wv-6',
        section: 'Emergency & Recovery Kit',
        label: 'Verify snow brush/scraper, booster pack, tow strap, shovel, headlamp, and blanket onboard',
      },
    ],
  },
];

export function parseChecklistItems(itemsJson?: string | null): ChecklistTemplateItem[] {
  if (!itemsJson) return [];
  try {
    const parsed = JSON.parse(itemsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
      .map((entry, idx) => ({
        id:
          typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : `item-${idx + 1}`,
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
      }))
      .filter((item) => Boolean(item.label));
  } catch {
    return [];
  }
}

export function serializeChecklistItems(items: ChecklistTemplateItem[]): string {
  const cleaned = items
    .slice(0, 80)
    .map((item, idx) => ({
      id: item.id?.trim() || `item-${idx + 1}`,
      label: item.label.trim().slice(0, 160),
      ...(item.section?.trim() ? { section: item.section.trim().slice(0, 60) } : {}),
      ...(item.readingLabel?.trim()
        ? { readingLabel: item.readingLabel.trim().slice(0, 40) }
        : {}),
      ...(item.readingUnit?.trim() ? { readingUnit: item.readingUnit.trim().slice(0, 20) } : {}),
      ...(item.guidance?.trim() ? { guidance: item.guidance.trim().slice(0, 240) } : {}),
    }))
    .filter((item) => Boolean(item.label));
  return JSON.stringify(cleaned);
}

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

export function serializeChecklistResults(results: ChecklistRunItemResult[]): string {
  const cleaned = results.slice(0, 80).map((item, idx) => ({
    itemId: item.itemId?.trim() || `item-${idx + 1}`,
    label: item.label.trim().slice(0, 160),
    ...(item.section?.trim() ? { section: item.section.trim().slice(0, 60) } : {}),
    ...(item.readingLabel?.trim()
      ? { readingLabel: item.readingLabel.trim().slice(0, 40) }
      : {}),
    ...(item.readingUnit?.trim() ? { readingUnit: item.readingUnit.trim().slice(0, 20) } : {}),
    ...(item.guidance?.trim() ? { guidance: item.guidance.trim().slice(0, 240) } : {}),
    status: item.status,
    ...(item.reading?.trim() ? { reading: item.reading.trim().slice(0, 60) } : {}),
    ...(item.notes?.trim() ? { notes: item.notes.trim().slice(0, 300) } : {}),
    ...(item.linkedIssueId?.trim() ? { linkedIssueId: item.linkedIssueId.trim() } : {}),
  }));
  return JSON.stringify(cleaned);
}

export function buildInitialResultsFromTemplate(
  template: ChecklistTemplate
): ChecklistRunItemResult[] {
  return parseChecklistItems(template.itemsJson).map((item) => ({
    itemId: item.id,
    section: item.section,
    label: item.label,
    readingLabel: item.readingLabel,
    readingUnit: item.readingUnit,
    guidance: item.guidance,
    status: 'pending',
  }));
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

export function formatTemplateScheduleLabel(template: ChecklistTemplate): string {
  const parts: string[] = [];
  if (template.dueMonth && template.dueMonth >= 1 && template.dueMonth <= 12) {
    parts.push(`Annual (${MONTH_NAMES_SHORT[template.dueMonth - 1]})`);
  } else if (template.intervalMonths && template.intervalMonths >= 1) {
    parts.push(
      template.intervalMonths === 12
        ? 'Every 12 mos'
        : `Every ${template.intervalMonths} mos`
    );
  }
  if (template.intervalKm && template.intervalKm >= 100) {
    parts.push(`Every ${template.intervalKm.toLocaleString()} km`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'On-demand';
}

export function presetToTemplateDraft(preset: ChecklistPresetSeed): ChecklistTemplateDraft {
  return {
    title: preset.title,
    category: preset.category,
    assetScope: preset.assetScope,
    ...(preset.intervalMonths ? { intervalMonths: preset.intervalMonths } : {}),
    ...(preset.intervalKm ? { intervalKm: preset.intervalKm } : {}),
    ...(preset.dueMonth ? { dueMonth: preset.dueMonth } : {}),
    itemsJson: serializeChecklistItems(preset.items),
    isPreset: true,
  };
}

export function inferIssueCategoryForChecklistItem(
  templateCategory: ChecklistCategory,
  item: ChecklistRunItemResult
): IssueCategory {
  const hay = `${item.section || ''} ${item.label} ${item.notes || ''}`.toLowerCase();
  if (/battery|volt|cca|light|7-way|breakaway|wire|electric|converter|solar|fuse/.test(hay)) {
    return 'electrical';
  }
  if (/water|tank|plumb|antifreeze|anode|propane|fridge|furnace|toilet|sink|shower|heater/.test(hay)) {
    return 'plumbing_camper';
  }
  if (/seal|roof|window|latch|door|vent|awning|hatch|wiper|glass/.test(hay)) {
    return 'body_seals';
  }
  if (/tire|psi|lug|torque|bearing|hub|brake|axle|tread|wheel/.test(hay)) {
    return 'suspension_tires';
  }
  if (templateCategory === 'battery') return 'electrical';
  return 'mechanical';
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
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): ChecklistDueItem[] {
  const refYear = Number(referenceDateIso.slice(0, 4)) || new Date().getFullYear();
  const refMonth = Number(referenceDateIso.slice(5, 7)) || new Date().getMonth() + 1;

  const odoByVehicle = new Map<string, number>();
  for (const v of vehicles) {
    odoByVehicle.set(v.id, getLatestOdometer(expenses, v.id, v.initialOdometer, tireEvents));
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
        template.intervalKm >= 100 &&
        vehicle.vehicleType !== 'trailer';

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
        });
        continue;
      }

      let dateState: ChecklistDueState = 'ok';
      let nextDueDate: string | null = null;
      let daysUntilDue: number | null = null;
      let dateReason = '';

      if (hasDueMonth) {
        const dueM = template.dueMonth!;
        // Anchor target cycle date as the 15th of dueMonth
        // Determine whether this year's seasonal window is relevant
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
