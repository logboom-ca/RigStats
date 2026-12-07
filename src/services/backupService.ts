import { normalizeWheelPositions } from '../data/expenseTaxonomy';
import {
  PART_CATEGORIES,
  WEAR_ITEM_CATEGORIES,
  resolveMaintenanceTriggerMode,
  type Attachment,
  type ChecklistRun,
  type ChecklistTemplate,
  type DataMode,
  type Expense,
  type IssueCategory,
  type IssueSeverity,
  type IssueStatus,
  type MaintenancePlanItem,
  type PartCategory,
  type PartInventoryItem,
  type TireEvent,
  type TireSet,
  type Trip,
  type Vehicle,
  type VehicleIssue,
  type WearItem,
  type WearItemCategory,
} from '../types';
import {
  sortChecklistRunsDesc,
  sortChecklistTemplates,
  sortExpensesDesc,
  sortMaintenancePlans,
  sortPartsInventory,
  sortTireEventsDesc,
  sortTripsDesc,
  sortVehicleIssuesDesc,
  sortWearItems,
} from './localDb';

export const DEMO_HOUSEHOLD_ID = 'demo-household';

export interface BackupImportResult {
  vehicles: number;
  trips: number;
  expenses: number;
  tireSets: number;
  tireEvents: number;
  maintenancePlans: number;
  vehicleIssues: number;
  checklistTemplates: number;
  checklistRuns: number;
  attachments: number;
  wearItems: number;
  partsInventory: number;
}

export interface HouseholdDataBundle {
  vehicles: Vehicle[];
  trips: Trip[];
  expenses: Expense[];
  tireSets: TireSet[];
  tireEvents: TireEvent[];
  maintenancePlans: MaintenancePlanItem[];
  vehicleIssues: VehicleIssue[];
  checklistTemplates: ChecklistTemplate[];
  checklistRuns: ChecklistRun[];
  attachments: Attachment[];
  wearItems: WearItem[];
  partsInventory: PartInventoryItem[];
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

export function normalizeTrailerType(
  vehicleType: 'vehicle' | 'trailer' | undefined,
  raw?: string
): Vehicle['trailerType'] {
  if (vehicleType !== 'trailer') return undefined;
  if (
    raw === 'travel' ||
    raw === 'utility' ||
    raw === 'flatbed' ||
    raw === 'boat' ||
    raw === 'cargo' ||
    raw === 'other'
  ) {
    return raw;
  }
  return 'travel';
}

// --- Lazy-Loaded Demo Mode Seed Hydration ---
type DemoSeedModule = typeof import('../data/demoSeed');
let demoSeedPromise: Promise<DemoSeedModule> | null = null;

export function loadDemoSeedModule(): Promise<DemoSeedModule> {
  if (!demoSeedPromise) {
    demoSeedPromise = import('../data/demoSeed');
  }
  return demoSeedPromise;
}

export async function loadDemoBundle(): Promise<HouseholdDataBundle> {
  const mod = await loadDemoSeedModule();
  const state = mod.loadDemoState();
  return {
    vehicles: state.vehicles,
    expenses: sortExpensesDesc(state.expenses),
    trips: sortTripsDesc(state.trips),
    tireSets: state.tireSets,
    tireEvents: sortTireEventsDesc(state.tireEvents),
    maintenancePlans: sortMaintenancePlans(state.maintenancePlans),
    vehicleIssues: sortVehicleIssuesDesc(state.vehicleIssues || []),
    checklistTemplates: sortChecklistTemplates(state.checklistTemplates || []),
    checklistRuns: sortChecklistRunsDesc(state.checklistRuns || []),
    attachments: state.attachments || [],
    wearItems: sortWearItems(state.wearItems || []),
    partsInventory: sortPartsInventory(state.partsInventory || []),
  };
}

export async function persistDemoBundleToStorage(bundle: HouseholdDataBundle): Promise<void> {
  const mod = await loadDemoSeedModule();
  mod.saveDemoState(
    bundle.vehicles,
    bundle.expenses,
    bundle.trips,
    bundle.tireSets,
    bundle.tireEvents,
    bundle.maintenancePlans,
    bundle.attachments,
    bundle.vehicleIssues,
    bundle.checklistTemplates,
    bundle.checklistRuns,
    bundle.wearItems,
    bundle.partsInventory
  );
}

export async function clearDemoHistoryBundle(current: HouseholdDataBundle): Promise<{
  expenses: Expense[];
  trips: Trip[];
  vehicleIssues: VehicleIssue[];
}> {
  const mod = await loadDemoSeedModule();
  const empty = mod.clearDemoExpensesOnly(
    current.vehicles,
    current.tireSets,
    current.tireEvents,
    current.maintenancePlans,
    current.attachments,
    current.vehicleIssues,
    current.checklistTemplates,
    current.checklistRuns,
    current.wearItems,
    current.partsInventory
  );
  return {
    expenses: empty.expenses,
    trips: empty.trips,
    vehicleIssues: sortVehicleIssuesDesc(empty.vehicleIssues),
  };
}

export async function resetDemoBundle(): Promise<HouseholdDataBundle> {
  const mod = await loadDemoSeedModule();
  const fresh = mod.resetDemoToSampleData();
  return {
    vehicles: fresh.vehicles,
    expenses: sortExpensesDesc(fresh.expenses),
    trips: sortTripsDesc(fresh.trips),
    tireSets: fresh.tireSets,
    tireEvents: sortTireEventsDesc(fresh.tireEvents),
    maintenancePlans: sortMaintenancePlans(fresh.maintenancePlans),
    vehicleIssues: sortVehicleIssuesDesc(fresh.vehicleIssues),
    checklistTemplates: sortChecklistTemplates(fresh.checklistTemplates),
    checklistRuns: sortChecklistRunsDesc(fresh.checklistRuns),
    attachments: fresh.attachments,
    wearItems: sortWearItems(fresh.wearItems),
    partsInventory: sortPartsInventory(fresh.partsInventory),
  };
}

// --- JSON Backup Export & Legacy v1 -> v2 Normalization ---
export function buildHouseholdBackupJson(input: {
  mode: DataMode;
  householdName?: string;
  bundle: HouseholdDataBundle;
  exportedAt?: string;
}): string {
  const payload = {
    schemaVersion: 2,
    exportedAt: input.exportedAt || new Date().toISOString(),
    mode: input.mode,
    householdName: input.householdName || 'RigStats Demo',
    vehicles: input.bundle.vehicles,
    trips: input.bundle.trips,
    expenses: input.bundle.expenses,
    tireSets: input.bundle.tireSets,
    tireEvents: input.bundle.tireEvents,
    maintenancePlans: input.bundle.maintenancePlans,
    vehicleIssues: input.bundle.vehicleIssues,
    checklistTemplates: input.bundle.checklistTemplates,
    checklistRuns: input.bundle.checklistRuns,
    attachments: input.bundle.attachments,
    wearItems: input.bundle.wearItems,
    partsInventory: input.bundle.partsInventory,
  };
  return JSON.stringify(payload, null, 2);
}

interface LegacyFuelExtension {
  litres?: number;
  pricePerLitre?: number;
  pumpDiscountPerLitre?: number;
  originalVolume?: number;
  originalVolumeUnit?: Expense['originalVolumeUnit'];
  fuelGrade?: Expense['fuelGrade'];
  isFullTank?: boolean;
  missedFillUp?: boolean;
  towing?: boolean;
  isOffRoad?: boolean;
  trailerId?: string;
}

interface LegacyExpenseInput extends Partial<Expense> {
  fuel_details?: LegacyFuelExtension;
  fuel_entries?: LegacyFuelExtension;
}

export function parseAndNormalizeHouseholdBackup(
  rawJson: string,
  options: {
    targetHouseholdId: string;
    targetSyncStatus: 'synced' | 'pending';
    driverDisplayName: string;
    now?: string;
    generateId?: () => string;
  }
): { bundle: HouseholdDataBundle; counts: BackupImportResult } {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson) as Record<string, unknown>;
  } catch {
    throw new Error('Invalid JSON file. Please choose a valid RigStats backup file.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid JSON file. Please choose a valid RigStats backup file.');
  }

  const now = options.now || new Date().toISOString();
  const makeId = options.generateId || generateUuid;
  const { targetHouseholdId, targetSyncStatus, driverDisplayName } = options;

  const rawVehicles = Array.isArray(parsed.vehicles) ? (parsed.vehicles as Partial<Vehicle>[]) : [];
  const rawTrips = Array.isArray(parsed.trips) ? (parsed.trips as Partial<Trip>[]) : [];
  const rawExpenses = Array.isArray(parsed.expenses)
    ? (parsed.expenses as LegacyExpenseInput[])
    : [];
  const rawTireSets = Array.isArray(parsed.tireSets) ? (parsed.tireSets as Partial<TireSet>[]) : [];
  const rawTireEvents = Array.isArray(parsed.tireEvents)
    ? (parsed.tireEvents as Partial<TireEvent>[])
    : [];
  const rawPlans = Array.isArray(parsed.maintenancePlans)
    ? (parsed.maintenancePlans as Partial<MaintenancePlanItem>[])
    : [];
  const rawIssues = Array.isArray(parsed.vehicleIssues)
    ? (parsed.vehicleIssues as Partial<VehicleIssue>[])
    : [];
  const rawChecklistTemplates = Array.isArray(parsed.checklistTemplates)
    ? (parsed.checklistTemplates as Partial<ChecklistTemplate>[])
    : [];
  const rawChecklistRuns = Array.isArray(parsed.checklistRuns)
    ? (parsed.checklistRuns as Partial<ChecklistRun>[])
    : [];
  const rawAttachments = Array.isArray(parsed.attachments)
    ? (parsed.attachments as Partial<Attachment>[])
    : [];
  const rawWearItems = Array.isArray(parsed.wearItems)
    ? (parsed.wearItems as Partial<WearItem>[])
    : [];
  const rawPartsInventory = Array.isArray(parsed.partsInventory)
    ? (parsed.partsInventory as Partial<PartInventoryItem>[])
    : [];

  const migratedVehicles: Vehicle[] = rawVehicles
    .filter((v) => v && typeof v.name === 'string')
    .map((v) => {
      const vType: 'vehicle' | 'trailer' = v.vehicleType === 'trailer' ? 'trailer' : 'vehicle';
      const tType = normalizeTrailerType(vType, v.trailerType);
      return {
        id: v.id || makeId(),
        householdId: targetHouseholdId,
        vehicleType: vType,
        ...(tType ? { trailerType: tType } : {}),
        name: v.name!,
        year: Number(v.year) || new Date().getFullYear(),
        make: v.make || '',
        model: v.model || '',
        fuelType: v.fuelType || 'Regular',
        fuelTankCapacityLitres:
          typeof v.fuelTankCapacityLitres === 'number' ? v.fuelTankCapacityLitres : undefined,
        color: v.color || '#87968D',
        initialOdometer: Number(v.initialOdometer) || 0,
        initialOdometerDate: v.initialOdometerDate,
        ...(typeof v.initialNights === 'number' && Number.isFinite(v.initialNights)
          ? { initialNights: Math.max(0, Math.round(v.initialNights)) }
          : {}),
        purchaseDate: v.purchaseDate,
        purchasePrice: typeof v.purchasePrice === 'number' ? v.purchasePrice : undefined,
        purchaseCurrency: v.purchaseCurrency === 'USD' ? 'USD' : 'CAD',
        purchaseDealer: v.purchaseDealer,
        vin: v.vin,
        licensePlate: v.licensePlate,
        ...(typeof v.specsJson === 'string' && v.specsJson.trim()
          ? { specsJson: v.specsJson }
          : {}),
        notes: typeof v.notes === 'string' ? v.notes : '',
        isActive: v.isActive !== false,
        version: Number(v.version) || 1,
        syncStatus: targetSyncStatus,
        createdAt: v.createdAt || now,
        updatedAt: now,
      };
    });

  const migratedTrips: Trip[] = rawTrips
    .filter((t) => t && typeof t.name === 'string' && typeof t.vehicleId === 'string')
    .map((t) => ({
      id: t.id || makeId(),
      householdId: targetHouseholdId,
      vehicleId: t.vehicleId!,
      trailerId: t.trailerId,
      name: t.name!,
      category: t.category || 'road_trip',
      status: t.status === 'planned' || t.status === 'completed' ? t.status : 'active',
      startDate: t.startDate || now.slice(0, 10),
      endDate: t.endDate,
      startOdometer: typeof t.startOdometer === 'number' ? t.startOdometer : undefined,
      endOdometer: typeof t.endOdometer === 'number' ? t.endOdometer : undefined,
      ...(typeof t.distanceKm === 'number' && Number.isFinite(t.distanceKm)
        ? { distanceKm: Math.max(0, Math.round(t.distanceKm)) }
        : {}),
      towing: Boolean(t.towing),
      isOffRoad: Boolean(t.isOffRoad),
      waypointsJson: t.waypointsJson,
      ...(typeof t.externalRef === 'string' && t.externalRef.trim()
        ? { externalRef: t.externalRef.trim() }
        : {}),
      notes: t.notes || '',
      version: Number(t.version) || 1,
      syncStatus: targetSyncStatus,
      createdAt: t.createdAt || now,
      updatedAt: now,
    }));

  const migratedExpenses: Expense[] = rawExpenses
    .filter((e) => e && typeof e.vehicleId === 'string' && typeof e.date === 'string')
    .map((e) => {
      const fd = e.fuel_entries || e.fuel_details;
      const litres =
        typeof e.litres === 'number'
          ? e.litres
          : typeof fd?.litres === 'number'
          ? fd.litres
          : undefined;
      const pricePerLitre =
        typeof e.pricePerLitre === 'number'
          ? e.pricePerLitre
          : typeof fd?.pricePerLitre === 'number'
          ? fd.pricePerLitre
          : undefined;
      const pumpDiscountPerLitre =
        typeof e.pumpDiscountPerLitre === 'number'
          ? e.pumpDiscountPerLitre
          : typeof fd?.pumpDiscountPerLitre === 'number'
          ? fd.pumpDiscountPerLitre
          : 0;
      const originalVolume =
        typeof e.originalVolume === 'number'
          ? e.originalVolume
          : typeof fd?.originalVolume === 'number'
          ? fd.originalVolume
          : undefined;
      const originalVolumeUnit = e.originalVolumeUnit || fd?.originalVolumeUnit || 'L';
      const fuelGrade = e.fuelGrade || fd?.fuelGrade;
      const isFullTank =
        e.isFullTank !== undefined
          ? e.isFullTank !== false
          : fd?.isFullTank !== undefined
          ? fd.isFullTank !== false
          : true;
      const missedFillUp = Boolean(e.missedFillUp ?? fd?.missedFillUp);
      const towing = Boolean(e.towing ?? fd?.towing);
      const isOffRoad = Boolean(e.isOffRoad ?? fd?.isOffRoad);
      const trailerId = e.trailerId ?? fd?.trailerId;

      const expType: Expense['type'] =
        e.type === 'maintenance' || e.type === 'insurance' || e.type === 'operating'
          ? e.type
          : 'fuel';
      const rawLineItems =
        expType !== 'fuel' && Array.isArray(e.lineItems)
          ? e.lineItems
              .filter((li) => li && typeof li.label === 'string' && li.label.trim().length > 0)
              .map((li, idx) => {
                const liPositions =
                  expType === 'maintenance' ? normalizeWheelPositions(li.positions) : [];
                return {
                  id: li.id || `li-${idx + 1}`,
                  label: li.label.trim().slice(0, 120),
                  amount: Number.isFinite(Number(li.amount))
                    ? Math.max(0, Number(Number(li.amount).toFixed(2)))
                    : 0,
                  ...(li.subCategory?.trim() ? { subCategory: li.subCategory.trim().slice(0, 60) } : {}),
                  ...(liPositions.length > 0 ? { positions: liPositions } : {}),
                  ...(expType === 'maintenance' && li.maintenancePlanId?.trim()
                    ? { maintenancePlanId: li.maintenancePlanId.trim() }
                    : {}),
                  ...(li.notes?.trim() ? { notes: li.notes.trim().slice(0, 250) } : {}),
                };
              })
          : [];
      const expensePositions =
        expType === 'maintenance' ? normalizeWheelPositions(e.positions) : [];

      return {
        id: e.id || makeId(),
        householdId: targetHouseholdId,
        vehicleId: e.vehicleId!,
        tripId: e.tripId,
        date: e.date!,
        time: e.time,
        type: expType,
        subCategory: e.subCategory,
        ...(expensePositions.length > 0 ? { positions: expensePositions } : {}),
        odometer: Number(e.odometer) || 0,
        ...(e.odometerEstimated === true || (e.odometerEstimated as unknown) === 1
          ? { odometerEstimated: true }
          : {}),
        ...(expType === 'fuel' && (e.isDraft === true || (e.isDraft as unknown) === 1)
          ? { isDraft: true }
          : {}),
        totalCost: Number(e.totalCost) || 0,
        currency: e.currency === 'USD' ? 'USD' : 'CAD',
        originalTotalCost:
          typeof e.originalTotalCost === 'number' ? e.originalTotalCost : undefined,
        exchangeRateToCad:
          typeof e.exchangeRateToCad === 'number' ? e.exchangeRateToCad : undefined,
        vendor: e.vendor || '',
        brand: e.brand,
        latitude: typeof e.latitude === 'number' ? e.latitude : undefined,
        longitude: typeof e.longitude === 'number' ? e.longitude : undefined,
        coverageMonths: typeof e.coverageMonths === 'number' ? e.coverageMonths : undefined,
        nextDueOdometer: typeof e.nextDueOdometer === 'number' ? e.nextDueOdometer : undefined,
        nextDueDate: e.nextDueDate,
        warrantyExpires: e.warrantyExpires,
        maintenancePlanIds: Array.isArray(e.maintenancePlanIds) ? e.maintenancePlanIds : undefined,
        ...(rawLineItems.length > 0 ? { lineItems: rawLineItems } : {}),
        litres,
        pricePerLitre,
        pumpDiscountPerLitre,
        originalVolume,
        originalVolumeUnit,
        fuelGrade,
        isFullTank,
        missedFillUp,
        towing,
        isOffRoad,
        trailerId,
        notes: e.notes || '',
        submittedBy: e.submittedBy || driverDisplayName,
        version: Number(e.version) || 1,
        syncStatus: targetSyncStatus,
        createdAt: e.createdAt || now,
        updatedAt: now,
      };
    });

  const migratedTireSets: TireSet[] = rawTireSets
    .filter((s) => s && typeof s.vehicleId === 'string' && typeof s.name === 'string')
    .map((s) => ({
      id: s.id || makeId(),
      householdId: targetHouseholdId,
      vehicleId: s.vehicleId!,
      name: s.name!,
      season: s.season || 'all_season',
      brand: s.brand || '',
      model: s.model || '',
      size: s.size || '',
      dotCode: s.dotCode,
      purchaseDate: s.purchaseDate,
      purchaseCost: typeof s.purchaseCost === 'number' ? s.purchaseCost : undefined,
      warrantyKm: typeof s.warrantyKm === 'number' ? s.warrantyKm : undefined,
      rotationIntervalKm: Number(s.rotationIntervalKm) || 10000,
      initialTreadDepthMm:
        typeof s.initialTreadDepthMm === 'number' ? s.initialTreadDepthMm : undefined,
      startingTreadDepth:
        typeof s.startingTreadDepth === 'number' ? s.startingTreadDepth : undefined,
      minTreadDepth: typeof s.minTreadDepth === 'number' ? s.minTreadDepth : undefined,
      treadUnit: s.treadUnit === '32nds' ? '32nds' : 'mm',
      installedDate: s.installedDate,
      installedTime: s.installedTime,
      installedOdometer:
        typeof s.installedOdometer === 'number' ? s.installedOdometer : undefined,
      status: s.status === 'mounted' || s.status === 'retired' ? s.status : 'stored',
      notes: s.notes || '',
      version: Number(s.version) || 1,
      syncStatus: targetSyncStatus,
      createdAt: s.createdAt || now,
      updatedAt: now,
    }));

  const migratedTireEvents: TireEvent[] = rawTireEvents
    .filter((ev) => ev && typeof ev.vehicleId === 'string' && typeof ev.tireSetId === 'string')
    .map((ev) => ({
      id: ev.id || makeId(),
      householdId: targetHouseholdId,
      vehicleId: ev.vehicleId!,
      tireSetId: ev.tireSetId!,
      eventType: ev.eventType || 'inspect',
      date: ev.date || now.slice(0, 10),
      time: ev.time,
      odometer: Number(ev.odometer) || 0,
      treadDepthFL: typeof ev.treadDepthFL === 'number' ? ev.treadDepthFL : undefined,
      treadDepthFR: typeof ev.treadDepthFR === 'number' ? ev.treadDepthFR : undefined,
      treadDepthRL: typeof ev.treadDepthRL === 'number' ? ev.treadDepthRL : undefined,
      treadDepthRR: typeof ev.treadDepthRR === 'number' ? ev.treadDepthRR : undefined,
      rotationPattern: ev.rotationPattern,
      notes: ev.notes || '',
      submittedBy: ev.submittedBy || driverDisplayName,
      syncStatus: targetSyncStatus,
      createdAt: ev.createdAt || now,
      updatedAt: now,
    }));

  const migratedPlans: MaintenancePlanItem[] = rawPlans
    .filter((p) => p && typeof p.vehicleId === 'string' && typeof p.title === 'string')
    .map((p, idx) => ({
      id: p.id || makeId(),
      householdId: targetHouseholdId,
      vehicleId: p.vehicleId!,
      presetId: p.presetId,
      title: p.title!,
      subCategory: p.subCategory || 'General Service',
      intervalKm: typeof p.intervalKm === 'number' ? p.intervalKm : undefined,
      intervalMonths: typeof p.intervalMonths === 'number' ? p.intervalMonths : undefined,
      triggerMode: resolveMaintenanceTriggerMode({
        triggerMode: p.triggerMode,
        intervalKm: typeof p.intervalKm === 'number' ? p.intervalKm : undefined,
        intervalMonths: typeof p.intervalMonths === 'number' ? p.intervalMonths : undefined,
      }),
      matchKeywords: p.matchKeywords || '',
      notes: p.notes || '',
      isEnabled: p.isEnabled !== false,
      lastDoneOdometer: typeof p.lastDoneOdometer === 'number' ? p.lastDoneOdometer : undefined,
      lastDoneDate: p.lastDoneDate,
      overrideNextDueOdometer:
        typeof p.overrideNextDueOdometer === 'number' ? p.overrideNextDueOdometer : undefined,
      overrideNextDueDate: p.overrideNextDueDate,
      ...(typeof p.snoozedUntil === 'string' && p.snoozedUntil.trim()
        ? { snoozedUntil: p.snoozedUntil.trim() }
        : {}),
      sortOrder: typeof p.sortOrder === 'number' ? p.sortOrder : idx,
      version: Number(p.version) || 1,
      syncStatus: targetSyncStatus,
      createdAt: p.createdAt || now,
      updatedAt: now,
    }));

  const validCategories = new Set<IssueCategory>([
    'mechanical',
    'body_seals',
    'electrical',
    'hvac',
    'suspension_tires',
    'plumbing_camper',
    'interior',
    'other',
  ]);
  const validSeverities = new Set<IssueSeverity>(['low', 'medium', 'high', 'critical']);
  const validStatuses = new Set<IssueStatus>(['open', 'monitoring', 'parts_ordered', 'resolved']);

  const migratedIssues: VehicleIssue[] = rawIssues
    .filter((i) => i && typeof i.vehicleId === 'string' && typeof i.title === 'string')
    .map((i) => ({
      id: i.id || makeId(),
      householdId: targetHouseholdId,
      vehicleId: i.vehicleId!,
      tripId: i.tripId || undefined,
      ...(typeof i.checklistRunId === 'string' && i.checklistRunId.trim()
        ? { checklistRunId: i.checklistRunId.trim() }
        : {}),
      title: i.title!.trim(),
      category: i.category && validCategories.has(i.category) ? i.category : 'mechanical',
      severity: i.severity && validSeverities.has(i.severity) ? i.severity : 'medium',
      status: i.status && validStatuses.has(i.status) ? i.status : 'open',
      reportedDate: i.reportedDate || now.slice(0, 10),
      reportedOdometer:
        typeof i.reportedOdometer === 'number' ? Math.round(i.reportedOdometer) : undefined,
      symptoms: i.symptoms || '',
      troubleshootingNotes: i.troubleshootingNotes || '',
      resolvedDate: i.resolvedDate || undefined,
      resolvedOdometer:
        typeof i.resolvedOdometer === 'number' ? Math.round(i.resolvedOdometer) : undefined,
      resolvedExpenseId: i.resolvedExpenseId || undefined,
      reportedBy: i.reportedBy || driverDisplayName,
      version: Number(i.version) || 1,
      syncStatus: targetSyncStatus,
      createdAt: i.createdAt || now,
      updatedAt: now,
    }));

  const migratedAttachments: Attachment[] = rawAttachments
    .filter((a) => a && typeof a.entityId === 'string' && typeof a.r2Key === 'string')
    .map((a) => ({
      id: a.id || makeId(),
      householdId: targetHouseholdId,
      entityType:
        a.entityType === 'vehicle' ||
        a.entityType === 'trip' ||
        a.entityType === 'tire_set' ||
        a.entityType === 'issue' ||
        a.entityType === 'checklist_run'
          ? a.entityType
          : 'expense',
      entityId: a.entityId!,
      r2Key: a.r2Key!,
      fileName: a.fileName || a.r2Key!.split('/').pop() || 'attachment',
      mimeType: a.mimeType || 'image/jpeg',
      byteSize: typeof a.byteSize === 'number' ? a.byteSize : 0,
      ...(typeof a.uploadedBy === 'string' && a.uploadedBy.trim()
        ? { uploadedBy: a.uploadedBy.trim() }
        : {}),
      createdAt: a.createdAt || now,
      syncStatus: targetSyncStatus,
    }));

  // Migrate legacy v1 flat expense receiptKey / receiptMimeType fields into v2 polymorphic attachments
  const existingAttKeys = new Set(
    migratedAttachments.map((a) => `${a.entityType}:${a.entityId}:${a.r2Key}`)
  );
  for (let i = 0; i < rawExpenses.length; i += 1) {
    const rawExp = rawExpenses[i];
    const legacyKey = typeof rawExp?.receiptKey === 'string' ? rawExp.receiptKey.trim() : '';
    if (!legacyKey) continue;
    const matchedExpense = migratedExpenses.find(
      (e) =>
        (rawExp.id && e.id === rawExp.id) ||
        (e.vehicleId === rawExp.vehicleId &&
          e.date === rawExp.date &&
          e.odometer === (Number(rawExp.odometer) || 0))
    );
    if (!matchedExpense) continue;
    const dedupeKey = `expense:${matchedExpense.id}:${legacyKey}`;
    if (existingAttKeys.has(dedupeKey)) continue;
    existingAttKeys.add(dedupeKey);
    migratedAttachments.push({
      id: makeId(),
      householdId: targetHouseholdId,
      entityType: 'expense',
      entityId: matchedExpense.id,
      r2Key: legacyKey,
      fileName: legacyKey.split('/').pop() || 'receipt',
      mimeType:
        typeof rawExp.receiptMimeType === 'string' && rawExp.receiptMimeType
          ? rawExp.receiptMimeType
          : 'image/jpeg',
      byteSize: 0,
      createdAt: matchedExpense.createdAt || now,
      syncStatus: targetSyncStatus,
    });
  }

  const migratedChecklistTemplates: ChecklistTemplate[] = rawChecklistTemplates
    .filter((t) => t && typeof t.title === 'string' && t.title.trim())
    .map((t) => ({
      id: t.id || makeId(),
      householdId: targetHouseholdId,
      ...(t.vehicleId ? { vehicleId: t.vehicleId } : {}),
      title: t.title!.trim(),
      category:
        t.category === 'seasonal' ||
        t.category === 'pre_trip' ||
        t.category === 'battery' ||
        t.category === 'safety' ||
        t.category === 'maintenance' ||
        t.category === 'other'
          ? t.category
          : 'seasonal',
      assetScope:
        t.assetScope === 'vehicle' || t.assetScope === 'trailer' ? t.assetScope : 'all',
      ...(typeof t.intervalMonths === 'number' && t.intervalMonths > 0
        ? { intervalMonths: Math.round(t.intervalMonths) }
        : {}),
      ...(typeof t.intervalKm === 'number' && t.intervalKm > 0
        ? { intervalKm: Math.round(t.intervalKm) }
        : {}),
      ...(typeof t.dueMonth === 'number' && t.dueMonth >= 1 && t.dueMonth <= 12
        ? { dueMonth: Math.round(t.dueMonth) }
        : {}),
      itemsJson: typeof t.itemsJson === 'string' ? t.itemsJson : '[]',
      isPreset: Boolean(t.isPreset),
      ...(typeof t.snoozedUntil === 'string' && t.snoozedUntil.trim()
        ? { snoozedUntil: t.snoozedUntil.trim() }
        : {}),
      version: Number(t.version) || 1,
      syncStatus: targetSyncStatus,
      createdAt: t.createdAt || now,
      updatedAt: now,
    }));

  const migratedChecklistRuns: ChecklistRun[] = rawChecklistRuns
    .filter(
      (r) =>
        r &&
        typeof r.templateId === 'string' &&
        typeof r.vehicleId === 'string' &&
        typeof r.title === 'string'
    )
    .map((r) => ({
      id: r.id || makeId(),
      householdId: targetHouseholdId,
      templateId: r.templateId!,
      vehicleId: r.vehicleId!,
      title: r.title!.trim() || 'Inspection Checklist',
      status: r.status === 'completed' ? 'completed' : 'in_progress',
      startedDate: r.startedDate || now.slice(0, 10),
      ...(r.completedDate ? { completedDate: r.completedDate } : {}),
      ...(typeof r.odometer === 'number' && Number.isFinite(r.odometer)
        ? { odometer: Math.round(r.odometer) }
        : {}),
      resultsJson: typeof r.resultsJson === 'string' ? r.resultsJson : '[]',
      notes: typeof r.notes === 'string' ? r.notes : '',
      completedBy: r.completedBy || driverDisplayName,
      version: Number(r.version) || 1,
      syncStatus: targetSyncStatus,
      createdAt: r.createdAt || now,
      updatedAt: now,
    }));

  const validWearCategories = new Set<string>(WEAR_ITEM_CATEGORIES.map((c) => c.id));

  const migratedWearItems: WearItem[] = rawWearItems
    .filter((w) => w && typeof w.vehicleId === 'string' && typeof w.name === 'string' && w.name.trim())
    .map((w) => ({
      id: w.id || makeId(),
      householdId: targetHouseholdId,
      vehicleId: w.vehicleId!,
      name: w.name!.trim().slice(0, 100),
      category:
        typeof w.category === 'string' && validWearCategories.has(w.category)
          ? (w.category as WearItemCategory)
          : 'brakes',
      position: typeof w.position === 'string' && w.position.trim() ? w.position.trim() : 'All',
      unit: w.unit === '32nds' || w.unit === '%' ? w.unit : 'mm',
      startingValue:
        typeof w.startingValue === 'number' && Number.isFinite(w.startingValue)
          ? Math.max(0, w.startingValue)
          : 12,
      minThreshold:
        typeof w.minThreshold === 'number' && Number.isFinite(w.minThreshold)
          ? Math.max(0, w.minThreshold)
          : 3,
      ...(typeof w.installedDate === 'string' && w.installedDate.trim()
        ? { installedDate: w.installedDate.trim() }
        : {}),
      ...(typeof w.installedOdometer === 'number' && Number.isFinite(w.installedOdometer)
        ? { installedOdometer: Math.max(0, Math.round(w.installedOdometer)) }
        : {}),
      readingsJson: typeof w.readingsJson === 'string' && w.readingsJson.trim() ? w.readingsJson : '[]',
      isActive: w.isActive !== false,
      version: Number(w.version) || 1,
      syncStatus: targetSyncStatus,
      createdAt: w.createdAt || now,
      updatedAt: now,
    }));

  const validPartCategories = new Set<string>(PART_CATEGORIES.map((c) => c.id));

  const migratedPartsInventory: PartInventoryItem[] = rawPartsInventory
    .filter((p) => p && typeof p.name === 'string' && p.name.trim())
    .map((p) => ({
      id: p.id || makeId(),
      householdId: targetHouseholdId,
      ...(typeof p.vehicleId === 'string' && p.vehicleId.trim()
        ? { vehicleId: p.vehicleId.trim() }
        : {}),
      name: p.name!.trim().slice(0, 120),
      partNumber: typeof p.partNumber === 'string' ? p.partNumber.trim().slice(0, 80) : '',
      category:
        typeof p.category === 'string' && validPartCategories.has(p.category)
          ? (p.category as PartCategory)
          : 'filters',
      quantityOnHand:
        typeof p.quantityOnHand === 'number' && Number.isFinite(p.quantityOnHand)
          ? Math.max(0, Number(p.quantityOnHand.toFixed(2)))
          : 0,
      ...(typeof p.unitCost === 'number' && Number.isFinite(p.unitCost) && p.unitCost >= 0
        ? { unitCost: Number(p.unitCost.toFixed(2)) }
        : {}),
      currency: p.currency === 'USD' ? 'USD' : 'CAD',
      vendor: typeof p.vendor === 'string' ? p.vendor.trim().slice(0, 100) : '',
      notes: typeof p.notes === 'string' ? p.notes.trim().slice(0, 500) : '',
      version: Number(p.version) || 1,
      syncStatus: targetSyncStatus,
      createdAt: p.createdAt || now,
      updatedAt: now,
    }));

  const bundle: HouseholdDataBundle = {
    vehicles: migratedVehicles,
    trips: migratedTrips,
    expenses: migratedExpenses,
    tireSets: migratedTireSets,
    tireEvents: migratedTireEvents,
    maintenancePlans: migratedPlans,
    vehicleIssues: migratedIssues,
    checklistTemplates: migratedChecklistTemplates,
    checklistRuns: migratedChecklistRuns,
    attachments: migratedAttachments,
    wearItems: migratedWearItems,
    partsInventory: migratedPartsInventory,
  };

  const counts: BackupImportResult = {
    vehicles: migratedVehicles.length,
    trips: migratedTrips.length,
    expenses: migratedExpenses.length,
    tireSets: migratedTireSets.length,
    tireEvents: migratedTireEvents.length,
    maintenancePlans: migratedPlans.length,
    vehicleIssues: migratedIssues.length,
    checklistTemplates: migratedChecklistTemplates.length,
    checklistRuns: migratedChecklistRuns.length,
    attachments: migratedAttachments.length,
    wearItems: migratedWearItems.length,
    partsInventory: migratedPartsInventory.length,
  };

  return { bundle, counts };
}

export function mergeBundlesById(
  prev: HouseholdDataBundle,
  incoming: HouseholdDataBundle
): HouseholdDataBundle {
  const mergeById = <T extends { id: string }>(a: T[] = [], b: T[] = []): T[] => {
    const map = new Map((a || []).map((x) => [x.id, x]));
    for (const item of b || []) map.set(item.id, item);
    return Array.from(map.values());
  };

  return {
    vehicles: mergeById(prev.vehicles, incoming.vehicles),
    trips: sortTripsDesc(mergeById(prev.trips, incoming.trips)),
    expenses: sortExpensesDesc(mergeById(prev.expenses, incoming.expenses)),
    tireSets: mergeById(prev.tireSets, incoming.tireSets),
    tireEvents: sortTireEventsDesc(mergeById(prev.tireEvents, incoming.tireEvents)),
    maintenancePlans: sortMaintenancePlans(
      mergeById(prev.maintenancePlans, incoming.maintenancePlans)
    ),
    vehicleIssues: sortVehicleIssuesDesc(mergeById(prev.vehicleIssues, incoming.vehicleIssues)),
    checklistTemplates: sortChecklistTemplates(
      mergeById(prev.checklistTemplates, incoming.checklistTemplates)
    ),
    checklistRuns: sortChecklistRunsDesc(mergeById(prev.checklistRuns, incoming.checklistRuns)),
    attachments: mergeById(prev.attachments, incoming.attachments),
    wearItems: sortWearItems(mergeById(prev.wearItems, incoming.wearItems)),
    partsInventory: sortPartsInventory(mergeById(prev.partsInventory, incoming.partsInventory)),
  };
}
