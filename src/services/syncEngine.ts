import {
  ApiError,
  deleteAttachmentRemote,
  deleteChecklistRemote,
  deleteExpenseRemote,
  deleteMaintenancePlanRemote,
  deleteTireEventRemote,
  deleteTireSetRemote,
  deleteTripRemote,
  deleteVehicleIssueRemote,
  deleteVehicleRemote,
  fetchAttachmentsRemote,
  fetchChecklistsRemote,
  fetchExpensesRemote,
  fetchMaintenancePlansRemote,
  fetchTiresRemote,
  fetchTripsRemote,
  fetchVehicleIssuesRemote,
  fetchVehiclesRemote,
  formatApiErrorMessage,
  syncBatchRemote,
  uploadAttachmentRemote,
  uploadReceiptRemote,
  upsertChecklistsRemote,
  upsertExpensesRemote,
  upsertMaintenancePlansRemote,
  upsertTiresRemote,
  upsertTripsRemote,
  upsertVehicleIssuesRemote,
  upsertVehiclesRemote,
  verifyHouseholdPin,
  type SyncBatchBucketKey,
  type SyncBatchDeltas,
  type SyncBatchPayload,
  type VerifiedHouseholdInfo,
} from './apiClient';
import {
  CURRENT_SYNC_SCHEMA_VERSION,
  clearExpenseReferencesLocal,
  clearTrailerReferencesLocal,
  clearTripReferencesLocal,
  deleteAttachmentLocal,
  deleteChecklistRunLocal,
  deleteChecklistRunsForTemplateLocal,
  deleteChecklistRunsForVehicleLocal,
  deleteChecklistTemplateLocal,
  deleteExpenseLocal,
  deleteMaintenancePlanLocal,
  deletePartInventoryLocal,
  deletePendingAttachmentBlobLocal,
  deleteReceiptBlobLocal,
  deleteTireEventLocal,
  deleteTireSetLocal,
  deleteTripLocal,
  deleteVehicleIssueLocal,
  deleteVehicleIssuesForVehicleLocal,
  deleteVehicleLocal,
  deleteWearItemLocal,
  deleteWearItemsForVehicleLocal,
  getAllAttachmentsLocal,
  getAllChecklistRunsLocal,
  getAllChecklistTemplatesLocal,
  getAllExpensesLocal,
  getAllMaintenancePlansLocal,
  getAllPartsInventoryLocal,
  getAllPendingAttachmentBlobsLocal,
  getAllPendingDeletesLocal,
  getAllReceiptBlobsLocal,
  getAllTireEventsLocal,
  getAllTireSetsLocal,
  getAllTripsLocal,
  getAllVehicleIssuesLocal,
  getAllVehiclesLocal,
  getAllWearItemsLocal,
  getSyncWatermarkLocal,
  putAttachmentLocal,
  putAttachmentsBulkLocal,
  putChecklistRunLocal,
  putChecklistRunsBulkLocal,
  putChecklistTemplateLocal,
  putChecklistTemplatesBulkLocal,
  putExpenseLocal,
  putExpensesBulkLocal,
  putMaintenancePlanLocal,
  putMaintenancePlansBulkLocal,
  putPartInventoryLocal,
  putPartsInventoryBulkLocal,
  putPendingAttachmentBlobLocal,
  putReceiptBlobLocal,
  putTireEventLocal,
  putTireEventsBulkLocal,
  putTireSetLocal,
  putTireSetsBulkLocal,
  putTripLocal,
  putTripsBulkLocal,
  putVehicleIssueLocal,
  putVehicleIssuesBulkLocal,
  putVehicleLocal,
  putVehiclesBulkLocal,
  putWearItemLocal,
  putWearItemsBulkLocal,
  removePendingDeleteLocal,
  setSyncWatermarkLocal,
  sortChecklistRunsDesc,
  sortChecklistTemplates,
  sortExpensesDesc,
  sortMaintenancePlans,
  sortPartsInventory,
  sortTireEventsDesc,
  sortTripsDesc,
  sortVehicleIssuesDesc,
  sortWearItems,
  unbindChecklistTemplatesForVehicleLocal,
  unbindPartsForVehicleLocal,
  type SyncWatermark,
} from './localDb';
import type {
  Attachment,
  ChecklistRun,
  ChecklistTemplate,
  Expense,
  MaintenancePlanItem,
  PartInventoryItem,
  SyncConflict,
  TireEvent,
  TireSet,
  Trip,
  Vehicle,
  VehicleIssue,
  WearItem,
} from '../types';

export const BATCH_CHUNK_SIZE = 50;
export const WATERMARK_SKEW_BUFFER_MS = 1000;

export interface HydratedLocalSnapshot {
  vehicles: Vehicle[];
  expenses: Expense[];
  trips: Trip[];
  tireSets: TireSet[];
  tireEvents: TireEvent[];
  maintenancePlans: MaintenancePlanItem[];
  vehicleIssues: VehicleIssue[];
  checklistTemplates: ChecklistTemplate[];
  checklistRuns: ChecklistRun[];
  wearItems: WearItem[];
  partsInventory: PartInventoryItem[];
  attachments: Attachment[];
  pendingCount: number;
}

export interface SyncApiDeps {
  verifyHouseholdPin: typeof verifyHouseholdPin;
  deleteExpenseRemote: typeof deleteExpenseRemote;
  deleteTripRemote: typeof deleteTripRemote;
  deleteVehicleRemote: typeof deleteVehicleRemote;
  deleteTireSetRemote: typeof deleteTireSetRemote;
  deleteTireEventRemote: typeof deleteTireEventRemote;
  deleteMaintenancePlanRemote: typeof deleteMaintenancePlanRemote;
  deleteVehicleIssueRemote: typeof deleteVehicleIssueRemote;
  deleteChecklistRemote: typeof deleteChecklistRemote;
  deleteAttachmentRemote: typeof deleteAttachmentRemote;
  upsertVehiclesRemote: typeof upsertVehiclesRemote;
  upsertTripsRemote: typeof upsertTripsRemote;
  upsertExpensesRemote: typeof upsertExpensesRemote;
  upsertTiresRemote: typeof upsertTiresRemote;
  upsertMaintenancePlansRemote: typeof upsertMaintenancePlansRemote;
  upsertVehicleIssuesRemote: typeof upsertVehicleIssuesRemote;
  upsertChecklistsRemote: typeof upsertChecklistsRemote;
  uploadAttachmentRemote: typeof uploadAttachmentRemote;
  uploadReceiptRemote: typeof uploadReceiptRemote;
  syncBatchRemote?: typeof syncBatchRemote;
  fetchVehiclesRemote: typeof fetchVehiclesRemote;
  fetchTripsRemote: typeof fetchTripsRemote;
  fetchExpensesRemote: typeof fetchExpensesRemote;
  fetchTiresRemote: typeof fetchTiresRemote;
  fetchMaintenancePlansRemote: typeof fetchMaintenancePlansRemote;
  fetchVehicleIssuesRemote: typeof fetchVehicleIssuesRemote;
  fetchChecklistsRemote: typeof fetchChecklistsRemote;
  fetchAttachmentsRemote: typeof fetchAttachmentsRemote;
}

export interface SyncLocalDeps {
  getAllVehiclesLocal: typeof getAllVehiclesLocal;
  putVehicleLocal: typeof putVehicleLocal;
  putVehiclesBulkLocal: typeof putVehiclesBulkLocal;
  deleteVehicleLocal: typeof deleteVehicleLocal;
  getAllTripsLocal: typeof getAllTripsLocal;
  putTripLocal: typeof putTripLocal;
  putTripsBulkLocal: typeof putTripsBulkLocal;
  deleteTripLocal: typeof deleteTripLocal;
  getAllExpensesLocal: typeof getAllExpensesLocal;
  putExpenseLocal: typeof putExpenseLocal;
  putExpensesBulkLocal: typeof putExpensesBulkLocal;
  deleteExpenseLocal: typeof deleteExpenseLocal;
  getAllTireSetsLocal: typeof getAllTireSetsLocal;
  putTireSetLocal: typeof putTireSetLocal;
  putTireSetsBulkLocal: typeof putTireSetsBulkLocal;
  deleteTireSetLocal: typeof deleteTireSetLocal;
  getAllTireEventsLocal: typeof getAllTireEventsLocal;
  putTireEventLocal: typeof putTireEventLocal;
  putTireEventsBulkLocal: typeof putTireEventsBulkLocal;
  deleteTireEventLocal: typeof deleteTireEventLocal;
  getAllMaintenancePlansLocal: typeof getAllMaintenancePlansLocal;
  putMaintenancePlanLocal: typeof putMaintenancePlanLocal;
  putMaintenancePlansBulkLocal: typeof putMaintenancePlansBulkLocal;
  deleteMaintenancePlanLocal: typeof deleteMaintenancePlanLocal;
  getAllVehicleIssuesLocal: typeof getAllVehicleIssuesLocal;
  putVehicleIssueLocal: typeof putVehicleIssueLocal;
  putVehicleIssuesBulkLocal: typeof putVehicleIssuesBulkLocal;
  deleteVehicleIssueLocal: typeof deleteVehicleIssueLocal;
  getAllChecklistTemplatesLocal: typeof getAllChecklistTemplatesLocal;
  putChecklistTemplateLocal: typeof putChecklistTemplateLocal;
  putChecklistTemplatesBulkLocal: typeof putChecklistTemplatesBulkLocal;
  deleteChecklistTemplateLocal: typeof deleteChecklistTemplateLocal;
  getAllChecklistRunsLocal: typeof getAllChecklistRunsLocal;
  putChecklistRunLocal: typeof putChecklistRunLocal;
  putChecklistRunsBulkLocal: typeof putChecklistRunsBulkLocal;
  deleteChecklistRunLocal: typeof deleteChecklistRunLocal;
  getAllWearItemsLocal: typeof getAllWearItemsLocal;
  putWearItemLocal: typeof putWearItemLocal;
  putWearItemsBulkLocal: typeof putWearItemsBulkLocal;
  deleteWearItemLocal: typeof deleteWearItemLocal;
  getAllPartsInventoryLocal: typeof getAllPartsInventoryLocal;
  putPartInventoryLocal: typeof putPartInventoryLocal;
  putPartsInventoryBulkLocal: typeof putPartsInventoryBulkLocal;
  deletePartInventoryLocal: typeof deletePartInventoryLocal;
  getAllAttachmentsLocal: typeof getAllAttachmentsLocal;
  putAttachmentLocal: typeof putAttachmentLocal;
  putAttachmentsBulkLocal: typeof putAttachmentsBulkLocal;
  deleteAttachmentLocal: typeof deleteAttachmentLocal;
  getAllReceiptBlobsLocal: typeof getAllReceiptBlobsLocal;
  putReceiptBlobLocal?: typeof putReceiptBlobLocal;
  deleteReceiptBlobLocal: typeof deleteReceiptBlobLocal;
  getAllPendingAttachmentBlobsLocal: typeof getAllPendingAttachmentBlobsLocal;
  putPendingAttachmentBlobLocal?: typeof putPendingAttachmentBlobLocal;
  deletePendingAttachmentBlobLocal: typeof deletePendingAttachmentBlobLocal;
  getAllPendingDeletesLocal: typeof getAllPendingDeletesLocal;
  removePendingDeleteLocal: typeof removePendingDeleteLocal;
  clearTrailerReferencesLocal: typeof clearTrailerReferencesLocal;
  clearTripReferencesLocal: typeof clearTripReferencesLocal;
  clearExpenseReferencesLocal: typeof clearExpenseReferencesLocal;
  deleteVehicleIssuesForVehicleLocal: typeof deleteVehicleIssuesForVehicleLocal;
  deleteChecklistRunsForVehicleLocal: typeof deleteChecklistRunsForVehicleLocal;
  unbindChecklistTemplatesForVehicleLocal: typeof unbindChecklistTemplatesForVehicleLocal;
  deleteChecklistRunsForTemplateLocal: typeof deleteChecklistRunsForTemplateLocal;
  deleteWearItemsForVehicleLocal: typeof deleteWearItemsForVehicleLocal;
  unbindPartsForVehicleLocal: typeof unbindPartsForVehicleLocal;
  getSyncWatermarkLocal: typeof getSyncWatermarkLocal;
  setSyncWatermarkLocal: typeof setSyncWatermarkLocal;
}

export interface SyncEngineDeps {
  api: SyncApiDeps;
  local: SyncLocalDeps;
  now: () => string;
  schemaVersion: number;
  skewBufferMs: number;
}

const DEFAULT_API_DEPS: SyncApiDeps = {
  verifyHouseholdPin,
  deleteExpenseRemote,
  deleteTripRemote,
  deleteVehicleRemote,
  deleteTireSetRemote,
  deleteTireEventRemote,
  deleteMaintenancePlanRemote,
  deleteVehicleIssueRemote,
  deleteChecklistRemote,
  deleteAttachmentRemote,
  upsertVehiclesRemote,
  upsertTripsRemote,
  upsertExpensesRemote,
  upsertTiresRemote,
  upsertMaintenancePlansRemote,
  upsertVehicleIssuesRemote,
  upsertChecklistsRemote,
  uploadAttachmentRemote,
  uploadReceiptRemote,
  syncBatchRemote,
  fetchVehiclesRemote,
  fetchTripsRemote,
  fetchExpensesRemote,
  fetchTiresRemote,
  fetchMaintenancePlansRemote,
  fetchVehicleIssuesRemote,
  fetchChecklistsRemote,
  fetchAttachmentsRemote,
};

const DEFAULT_LOCAL_DEPS: SyncLocalDeps = {
  getAllVehiclesLocal,
  putVehicleLocal,
  putVehiclesBulkLocal,
  deleteVehicleLocal,
  getAllTripsLocal,
  putTripLocal,
  putTripsBulkLocal,
  deleteTripLocal,
  getAllExpensesLocal,
  putExpenseLocal,
  putExpensesBulkLocal,
  deleteExpenseLocal,
  getAllTireSetsLocal,
  putTireSetLocal,
  putTireSetsBulkLocal,
  deleteTireSetLocal,
  getAllTireEventsLocal,
  putTireEventLocal,
  putTireEventsBulkLocal,
  deleteTireEventLocal,
  getAllMaintenancePlansLocal,
  putMaintenancePlanLocal,
  putMaintenancePlansBulkLocal,
  deleteMaintenancePlanLocal,
  getAllVehicleIssuesLocal,
  putVehicleIssueLocal,
  putVehicleIssuesBulkLocal,
  deleteVehicleIssueLocal,
  getAllChecklistTemplatesLocal,
  putChecklistTemplateLocal,
  putChecklistTemplatesBulkLocal,
  deleteChecklistTemplateLocal,
  getAllChecklistRunsLocal,
  putChecklistRunLocal,
  putChecklistRunsBulkLocal,
  deleteChecklistRunLocal,
  getAllWearItemsLocal,
  putWearItemLocal,
  putWearItemsBulkLocal,
  deleteWearItemLocal,
  getAllPartsInventoryLocal,
  putPartInventoryLocal,
  putPartsInventoryBulkLocal,
  deletePartInventoryLocal,
  getAllAttachmentsLocal,
  putAttachmentLocal,
  putAttachmentsBulkLocal,
  deleteAttachmentLocal,
  getAllReceiptBlobsLocal,
  putReceiptBlobLocal,
  deleteReceiptBlobLocal,
  getAllPendingAttachmentBlobsLocal,
  putPendingAttachmentBlobLocal,
  deletePendingAttachmentBlobLocal,
  getAllPendingDeletesLocal,
  removePendingDeleteLocal,
  clearTrailerReferencesLocal,
  clearTripReferencesLocal,
  clearExpenseReferencesLocal,
  deleteVehicleIssuesForVehicleLocal,
  deleteChecklistRunsForVehicleLocal,
  unbindChecklistTemplatesForVehicleLocal,
  deleteChecklistRunsForTemplateLocal,
  deleteWearItemsForVehicleLocal,
  unbindPartsForVehicleLocal,
  getSyncWatermarkLocal,
  setSyncWatermarkLocal,
};

function resolveDeps(overrides?: {
  api?: Partial<SyncApiDeps>;
  local?: Partial<SyncLocalDeps>;
  now?: () => string;
  schemaVersion?: number;
  skewBufferMs?: number;
}): SyncEngineDeps {
  const mergedApi: SyncApiDeps = { ...DEFAULT_API_DEPS, ...(overrides?.api || {}) };
  // If a caller/test injects per-entity mock overrides without specifying `syncBatchRemote`,
  // preserve legacy per-entity test harnesses unless `syncBatchRemote` is explicitly provided.
  if (
    overrides?.api &&
    !Object.prototype.hasOwnProperty.call(overrides.api, 'syncBatchRemote') &&
    Object.keys(overrides.api).some((k) => k !== 'verifyHouseholdPin')
  ) {
    mergedApi.syncBatchRemote = undefined;
  }
  return {
    api: mergedApi,
    local: { ...DEFAULT_LOCAL_DEPS, ...(overrides?.local || {}) },
    now: overrides?.now || (() => new Date().toISOString()),
    schemaVersion: overrides?.schemaVersion ?? CURRENT_SYNC_SCHEMA_VERSION,
    skewBufferMs: overrides?.skewBufferMs ?? WATERMARK_SKEW_BUFFER_MS,
  };
}

export function conflictKey(c: Pick<SyncConflict, 'entityType' | 'id'>): string {
  return `${c.entityType}:${c.id}`;
}

export function mergeConflicts(
  existing: SyncConflict[],
  incoming: SyncConflict[]
): SyncConflict[] {
  if (incoming.length === 0) return existing;
  const map = new Map(existing.map((c) => [conflictKey(c), c]));
  for (const c of incoming) {
    map.set(conflictKey(c), c);
  }
  return Array.from(map.values());
}

/**
 * Determines whether the pull phase can run an incremental delta query (`?updatedAfter=`)
 * or must fall back to a full canonical snapshot pull.
 */
export function resolveSyncPullMode(
  watermark: SyncWatermark | null,
  options: { householdId: string; forceFull?: boolean; schemaVersion?: number }
): { isFullSync: boolean; updatedAfter?: string } {
  const expectedSchema = options.schemaVersion ?? CURRENT_SYNC_SCHEMA_VERSION;
  if (options.forceFull) {
    return { isFullSync: true };
  }
  if (!watermark) {
    return { isFullSync: true };
  }
  if (watermark.householdId !== options.householdId) {
    return { isFullSync: true };
  }
  if (watermark.dbSchemaVersion !== expectedSchema) {
    return { isFullSync: true };
  }
  const trimmed = watermark.lastSyncedAt.trim();
  if (!trimmed || Number.isNaN(Date.parse(trimmed))) {
    return { isFullSync: true };
  }
  return { isFullSync: false, updatedAfter: trimmed };
}

/**
 * Computes the next safe incremental watermark from all returned `serverTime` timestamps.
 * Uses the earliest valid server timestamp minus a small clock-skew safety buffer so parallel
 * Cloudflare edge isolates never drop an in-flight update between endpoints.
 */
export function computeNextWatermark(
  serverTimes: Array<string | undefined>,
  fallbackIso: string,
  skewBufferMs: number = WATERMARK_SKEW_BUFFER_MS
): string {
  const parsedMs = serverTimes
    .map((ts) => (typeof ts === 'string' && ts.trim() ? Date.parse(ts) : Number.NaN))
    .filter((ms) => Number.isFinite(ms));

  const fallbackMs = Date.parse(fallbackIso);
  const baseMs =
    parsedMs.length > 0
      ? Math.min(...parsedMs)
      : Number.isFinite(fallbackMs)
      ? fallbackMs
      : Date.now();

  const adjustedMs = Math.max(0, baseMs - Math.max(0, skewBufferMs));
  return new Date(adjustedMs).toISOString();
}

/**
 * Loads all local IndexedDB stores, normalizes derived flags (`hasLocalBlob`, `hasLocalReceipt`),
 * sorts arrays deterministically, and computes the exact offline pending badge count.
 */
export async function loadHydratedLocalSnapshot(
  localOverrides?: Partial<SyncLocalDeps>
): Promise<HydratedLocalSnapshot> {
  const local = { ...DEFAULT_LOCAL_DEPS, ...(localOverrides || {}) };
  const [
    localVehicles,
    localExpenses,
    localTrips,
    localTireSets,
    localTireEvents,
    localPlans,
    localIssues,
    localChecklistTemplates,
    localChecklistRuns,
    localWearItems,
    localPartsInventory,
    localAttachments,
    localBlobs,
    localPendingAttBlobs,
    localDeletes,
  ] = await Promise.all([
    local.getAllVehiclesLocal(),
    local.getAllExpensesLocal(),
    local.getAllTripsLocal(),
    local.getAllTireSetsLocal(),
    local.getAllTireEventsLocal(),
    local.getAllMaintenancePlansLocal(),
    local.getAllVehicleIssuesLocal(),
    local.getAllChecklistTemplatesLocal(),
    local.getAllChecklistRunsLocal(),
    local.getAllWearItemsLocal(),
    local.getAllPartsInventoryLocal(),
    local.getAllAttachmentsLocal(),
    local.getAllReceiptBlobsLocal(),
    local.getAllPendingAttachmentBlobsLocal(),
    local.getAllPendingDeletesLocal(),
  ]);

  const blobExpenseIds = new Set(localBlobs.map((b) => b.expenseId));
  const activeLegacyBlobs = localBlobs.filter((b) => !b.quarantinedAt);
  const pendingAttBlobById = new Map(localPendingAttBlobs.map((b) => [b.attachmentId, b]));
  const activePendingAttBlobs = localPendingAttBlobs.filter((b) => !b.quarantinedAt);

  const hydratedAttachments = [...localAttachments]
    .map((a) => {
      const pendingBlob = pendingAttBlobById.get(a.id);
      const uploadError = pendingBlob?.uploadError ?? a.uploadError;
      if (uploadError) {
        return { ...a, hasLocalBlob: Boolean(pendingBlob), uploadError };
      }
      return { ...a, hasLocalBlob: Boolean(pendingBlob) };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const expenseAttCounts = new Set(
    hydratedAttachments.filter((a) => a.entityType === 'expense').map((a) => a.entityId)
  );

  const hydratedExpenses = sortExpensesDesc(
    localExpenses.map((e) => ({
      ...e,
      hasLocalReceipt: blobExpenseIds.has(e.id) || expenseAttCounts.has(e.id),
    }))
  );

  const normalizedVehicles = localVehicles.map((v) => ({
    ...v,
    vehicleType: v.vehicleType || ('vehicle' as const),
  }));

  const pendingVehCount = normalizedVehicles.filter((v) => v.syncStatus === 'pending').length;
  const pendingTripCount = localTrips.filter((t) => t.syncStatus === 'pending').length;
  const pendingTireSetCount = localTireSets.filter((s) => s.syncStatus === 'pending').length;
  const pendingTireEventCount = localTireEvents.filter((ev) => ev.syncStatus === 'pending').length;
  const pendingPlanCount = localPlans.filter((p) => p.syncStatus === 'pending').length;
  const pendingIssueCount = localIssues.filter((i) => i.syncStatus === 'pending').length;
  const pendingTemplateCount = localChecklistTemplates.filter(
    (t) => t.syncStatus === 'pending'
  ).length;
  const pendingRunCount = localChecklistRuns.filter((r) => r.syncStatus === 'pending').length;
  const pendingWearItemCount = localWearItems.filter((w) => w.syncStatus === 'pending').length;
  const pendingPartCount = localPartsInventory.filter((p) => p.syncStatus === 'pending').length;
  const pendingExpIds = new Set(
    hydratedExpenses.filter((e) => e.syncStatus === 'pending').map((e) => e.id)
  );
  const extraBlobCount = activeLegacyBlobs.filter((b) => !pendingExpIds.has(b.expenseId)).length;
  const pendingCount =
    pendingVehCount +
    pendingTripCount +
    pendingTireSetCount +
    pendingTireEventCount +
    pendingPlanCount +
    pendingIssueCount +
    pendingTemplateCount +
    pendingRunCount +
    pendingWearItemCount +
    pendingPartCount +
    pendingExpIds.size +
    extraBlobCount +
    activePendingAttBlobs.length +
    localDeletes.length;

  return {
    vehicles: normalizedVehicles,
    expenses: hydratedExpenses,
    trips: sortTripsDesc(localTrips),
    tireSets: localTireSets,
    tireEvents: sortTireEventsDesc(localTireEvents),
    maintenancePlans: sortMaintenancePlans(localPlans),
    vehicleIssues: sortVehicleIssuesDesc(localIssues),
    checklistTemplates: sortChecklistTemplates(localChecklistTemplates),
    checklistRuns: sortChecklistRunsDesc(localChecklistRuns),
    wearItems: sortWearItems(localWearItems),
    partsInventory: sortPartsInventory(localPartsInventory),
    attachments: hydratedAttachments,
    pendingCount,
  };
}

export interface SyncCycleParams {
  explicitPin?: string;
  forceFull?: boolean;
}

export interface RejectedAttachmentUpload {
  attachmentId?: string;
  entityType: Attachment['entityType'];
  entityId: string;
  fileName: string;
  status: number;
  reason: string;
}

export interface SyncCycleResult {
  verified: VerifiedHouseholdInfo;
  conflicts: SyncConflict[];
  rejectedAttachments: RejectedAttachmentUpload[];
  isFullSync: boolean;
  hadLocalChanges: boolean;
  lastSyncedAt: string;
  nextWatermark: string;
  snapshot?: HydratedLocalSnapshot;
}

function isPermanentUploadRejection(err: unknown): err is ApiError {
  return err instanceof ApiError && (err.status === 400 || err.status === 413 || err.status === 415);
}

/**
 * Pure, dependency-injectable Push-Before-Pull Sync Engine with:
 * - Cookie-first auth (falling back to explicit PIN only when needed)
 * - 50-row batched upserts with HTTP 409 conflict preservation (never clobbering local pending edits)
 * - Incremental `?updatedAfter=` delta pulls + soft-delete tombstone reconciliation
 * - Automatic full-sync fallback when watermark is absent, schema upgraded, or `forceFull` is set
 */
export async function executeSyncCycle(
  params: SyncCycleParams,
  depOverrides?: {
    api?: Partial<SyncApiDeps>;
    local?: Partial<SyncLocalDeps>;
    now?: () => string;
    schemaVersion?: number;
    skewBufferMs?: number;
  }
): Promise<SyncCycleResult> {
  const { api, local, now, schemaVersion, skewBufferMs } = resolveDeps(depOverrides);
  const explicitPin = (params.explicitPin || '').trim();
  const detectedConflicts: SyncConflict[] = [];
  let hadLocalChanges = false;

  // 0. Verify active HttpOnly session cookie (or upgrade legacy PIN to cookie session)
  const verified = await api.verifyHouseholdPin(explicitPin || undefined);
  const pin = verified.sessionActive ? '' : explicitPin;

  // Determine Full vs Incremental Delta pull mode from per-household watermark up front
  const existingWatermark = await local.getSyncWatermarkLocal(verified.householdId);
  const { isFullSync, updatedAfter } = resolveSyncPullMode(existingWatermark, {
    householdId: verified.householdId,
    forceFull: params.forceFull,
    schemaVersion,
  });

  const pullStartedAt = now();
  let unifiedDeltas: SyncBatchDeltas | null = null;
  let serverTimes: Array<string | undefined> = [];
  let usedAtomicBatchSync = false;

  // Try single atomic batch sync (POST /api/sync) first; fall back gracefully on 404/405
  if (api.syncBatchRemote) {
    const [
      pendingDeletes,
      localVehicles,
      localTrips,
      localExpenses,
      localTireSets,
      localTireEvents,
      localPlans,
      localIssues,
      localChecklistTemplates,
      localChecklistRuns,
      localWearItems,
      localPartsInventory,
    ] = await Promise.all([
      local.getAllPendingDeletesLocal(),
      local.getAllVehiclesLocal(),
      local.getAllTripsLocal(),
      local.getAllExpensesLocal(),
      local.getAllTireSetsLocal(),
      local.getAllTireEventsLocal(),
      local.getAllMaintenancePlansLocal(),
      local.getAllVehicleIssuesLocal(),
      local.getAllChecklistTemplatesLocal(),
      local.getAllChecklistRunsLocal(),
      local.getAllWearItemsLocal(),
      local.getAllPartsInventoryLocal(),
    ]);

    const pendingVehicles = localVehicles.filter((v) => v.syncStatus === 'pending');
    const pendingTrips = localTrips.filter((t) => t.syncStatus === 'pending');
    const pendingExpenses = localExpenses.filter((e) => e.syncStatus === 'pending');
    const pendingPlans = localPlans.filter((p) => p.syncStatus === 'pending');
    const pendingTireSets = localTireSets.filter((s) => s.syncStatus === 'pending');
    const pendingTireEvents = localTireEvents.filter((ev) => ev.syncStatus === 'pending');
    const pendingTemplates = localChecklistTemplates.filter((t) => t.syncStatus === 'pending');
    const pendingRuns = localChecklistRuns.filter((r) => r.syncStatus === 'pending');
    const pendingIssues = localIssues.filter((i) => i.syncStatus === 'pending');
    const pendingWearItems = localWearItems.filter((w) => w.syncStatus === 'pending');
    const pendingParts = localPartsInventory.filter((p) => p.syncStatus === 'pending');

    const deletesByBucket: Partial<Record<SyncBatchBucketKey | 'attachments', string[]>> = {};
    const deleteKeyByBucketId = new Map<string, string>();
    const mapPendingDeleteType = (
      entityType: string
    ): SyncBatchBucketKey | 'attachments' | null => {
      switch (entityType) {
        case 'vehicle':
          return 'vehicles';
        case 'trip':
          return 'trips';
        case 'expense':
          return 'expenses';
        case 'maintenancePlan':
          return 'maintenancePlans';
        case 'tireSet':
          return 'tireSets';
        case 'tireEvent':
          return 'tireEvents';
        case 'checklistTemplate':
          return 'checklistTemplates';
        case 'checklistRun':
          return 'checklistRuns';
        case 'vehicleIssue':
          return 'vehicleIssues';
        case 'wearItem':
          return 'wearItems';
        case 'partInventory':
          return 'partsInventory';
        case 'attachment':
          return 'attachments';
        default:
          return null;
      }
    };
    for (const del of pendingDeletes) {
      const bucket = mapPendingDeleteType(del.entityType);
      if (!bucket) continue;
      if (!deletesByBucket[bucket]) deletesByBucket[bucket] = [];
      deletesByBucket[bucket]!.push(del.id);
      deleteKeyByBucketId.set(`${bucket}:${del.id}`, del.key);
    }

    const totalQueuedMutations =
      pendingDeletes.length +
      pendingVehicles.length +
      pendingTrips.length +
      pendingExpenses.length +
      pendingPlans.length +
      pendingTireSets.length +
      pendingTireEvents.length +
      pendingTemplates.length +
      pendingRuns.length +
      pendingIssues.length +
      pendingWearItems.length +
      pendingParts.length;

    const batchPayload: SyncBatchPayload = {
      ...(updatedAfter ? { updatedAfter } : {}),
      includeDeltas: true,
      ...(totalQueuedMutations > 0
        ? {
            changes: {
              ...(pendingVehicles.length > 0 ? { vehicles: pendingVehicles } : {}),
              ...(pendingTrips.length > 0 ? { trips: pendingTrips } : {}),
              ...(pendingExpenses.length > 0 ? { expenses: pendingExpenses } : {}),
              ...(pendingPlans.length > 0 ? { maintenancePlans: pendingPlans } : {}),
              ...(pendingTireSets.length > 0 ? { tireSets: pendingTireSets } : {}),
              ...(pendingTireEvents.length > 0 ? { tireEvents: pendingTireEvents } : {}),
              ...(pendingTemplates.length > 0 ? { checklistTemplates: pendingTemplates } : {}),
              ...(pendingRuns.length > 0 ? { checklistRuns: pendingRuns } : {}),
              ...(pendingIssues.length > 0 ? { vehicleIssues: pendingIssues } : {}),
              ...(pendingWearItems.length > 0 ? { wearItems: pendingWearItems } : {}),
              ...(pendingParts.length > 0 ? { partsInventory: pendingParts } : {}),
            },
            ...(pendingDeletes.length > 0 ? { deletes: deletesByBucket } : {}),
          }
        : {}),
    };

    // Only attempt single-shot batch when within per-request cap; otherwise fall back to chunked endpoints
    const maxSingleBucket = Math.max(
      pendingVehicles.length,
      pendingTrips.length,
      pendingExpenses.length,
      pendingPlans.length,
      pendingTireSets.length,
      pendingTireEvents.length,
      pendingTemplates.length,
      pendingRuns.length,
      pendingIssues.length,
      pendingWearItems.length,
      pendingParts.length,
      pendingDeletes.length
    );

    if (totalQueuedMutations <= 500 && maxSingleBucket <= 200) {
      try {
        const batchRes = await api.syncBatchRemote(pin, batchPayload);
        usedAtomicBatchSync = true;
        unifiedDeltas = batchRes.deltas;
        serverTimes = [batchRes.serverTimestamp];

        // Clear acknowledged pending deletes locally
        for (const [bucket, ids] of Object.entries(batchRes.deleted)) {
          for (const id of ids || []) {
            const key = deleteKeyByBucketId.get(`${bucket}:${id}`);
            if (key) {
              await local.removePendingDeleteLocal(key);
              hadLocalChanges = true;
            }
          }
        }

        // Persist synced versions locally so subsequent merges preserve them cleanly
        const persistSynced = async <T extends { id: string; version?: number }>(
          pending: T[],
          syncedIds: string[],
          versions: Record<string, number>,
          putBulk: (items: T[]) => Promise<void>
        ) => {
          if (syncedIds.length === 0) return;
          const syncedSet = new Set(syncedIds);
          const updated = pending
            .filter((item) => syncedSet.has(item.id))
            .map((item) => ({
              ...item,
              householdId: verified.householdId,
              version: versions[item.id] ?? item.version ?? 1,
              syncStatus: 'synced' as const,
            }));
          if (updated.length > 0) {
            await putBulk(updated);
            hadLocalChanges = true;
          }
        };

        await Promise.all([
          persistSynced(
            pendingVehicles,
            batchRes.synced.vehicles,
            batchRes.updatedVersions.vehicles,
            local.putVehiclesBulkLocal
          ),
          persistSynced(
            pendingTrips,
            batchRes.synced.trips,
            batchRes.updatedVersions.trips,
            local.putTripsBulkLocal
          ),
          persistSynced(
            pendingExpenses,
            batchRes.synced.expenses,
            batchRes.updatedVersions.expenses,
            local.putExpensesBulkLocal
          ),
          persistSynced(
            pendingPlans,
            batchRes.synced.maintenancePlans,
            batchRes.updatedVersions.maintenancePlans,
            local.putMaintenancePlansBulkLocal
          ),
          persistSynced(
            pendingTireSets,
            batchRes.synced.tireSets,
            batchRes.updatedVersions.tireSets,
            local.putTireSetsBulkLocal
          ),
          persistSynced(
            pendingTireEvents,
            batchRes.synced.tireEvents,
            batchRes.updatedVersions.tireEvents,
            local.putTireEventsBulkLocal
          ),
          persistSynced(
            pendingTemplates,
            batchRes.synced.checklistTemplates,
            batchRes.updatedVersions.checklistTemplates,
            local.putChecklistTemplatesBulkLocal
          ),
          persistSynced(
            pendingRuns,
            batchRes.synced.checklistRuns,
            batchRes.updatedVersions.checklistRuns,
            local.putChecklistRunsBulkLocal
          ),
          persistSynced(
            pendingIssues,
            batchRes.synced.vehicleIssues,
            batchRes.updatedVersions.vehicleIssues,
            local.putVehicleIssuesBulkLocal
          ),
          persistSynced(
            pendingWearItems,
            batchRes.synced.wearItems,
            batchRes.updatedVersions.wearItems,
            local.putWearItemsBulkLocal
          ),
          persistSynced(
            pendingParts,
            batchRes.synced.partsInventory,
            batchRes.updatedVersions.partsInventory,
            local.putPartsInventoryBulkLocal
          ),
        ]);

        // Attach localRecord context to any returned conflicts for ConflictResolutionModal
        const localRecordLookup = new Map<string, Record<string, unknown>>();
        for (const v of pendingVehicles)
          localRecordLookup.set(`vehicle:${v.id}`, v as unknown as Record<string, unknown>);
        for (const t of pendingTrips)
          localRecordLookup.set(`trip:${t.id}`, t as unknown as Record<string, unknown>);
        for (const e of pendingExpenses)
          localRecordLookup.set(`expense:${e.id}`, e as unknown as Record<string, unknown>);
        for (const p of pendingPlans)
          localRecordLookup.set(`maintenancePlan:${p.id}`, p as unknown as Record<string, unknown>);
        for (const s of pendingTireSets)
          localRecordLookup.set(`tireSet:${s.id}`, s as unknown as Record<string, unknown>);
        for (const ev of pendingTireEvents)
          localRecordLookup.set(`tireEvent:${ev.id}`, ev as unknown as Record<string, unknown>);
        for (const tpl of pendingTemplates)
          localRecordLookup.set(
            `checklistTemplate:${tpl.id}`,
            tpl as unknown as Record<string, unknown>
          );
        for (const w of pendingWearItems)
          localRecordLookup.set(`wearItem:${w.id}`, w as unknown as Record<string, unknown>);
        for (const pt of pendingParts)
          localRecordLookup.set(`partInventory:${pt.id}`, pt as unknown as Record<string, unknown>);
        for (const run of pendingRuns)
          localRecordLookup.set(`checklistRun:${run.id}`, run as unknown as Record<string, unknown>);
        for (const iss of pendingIssues)
          localRecordLookup.set(
            `vehicleIssue:${iss.id}`,
            iss as unknown as Record<string, unknown>
          );

        for (const c of batchRes.conflicts) {
          const localRec = localRecordLookup.get(`${c.entityType}:${c.id}`);
          detectedConflicts.push({
            ...c,
            localRecord: localRec || c.localRecord,
          });
        }
      } catch (err) {
        if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
          // Endpoint not yet deployed on this environment — fall back seamlessly to per-entity endpoints
          usedAtomicBatchSync = false;
        } else {
          throw err;
        }
      }
    }
  }

  if (!usedAtomicBatchSync) {
    // Fallback path: chunked per-entity deletes & upserts
    const pendingDeletes = await local.getAllPendingDeletesLocal();
    for (const item of pendingDeletes) {
      try {
        if (item.entityType === 'expense') {
          await api.deleteExpenseRemote(pin, item.id);
        } else if (item.entityType === 'trip') {
          await api.deleteTripRemote(pin, item.id);
        } else if (item.entityType === 'vehicle') {
          await api.deleteVehicleRemote(pin, item.id);
        } else if (item.entityType === 'tireSet') {
          await api.deleteTireSetRemote(pin, item.id);
        } else if (item.entityType === 'tireEvent') {
          await api.deleteTireEventRemote(pin, item.id);
        } else if (item.entityType === 'maintenancePlan') {
          await api.deleteMaintenancePlanRemote(pin, item.id);
        } else if (item.entityType === 'vehicleIssue') {
          await api.deleteVehicleIssueRemote(pin, item.id);
        } else if (item.entityType === 'checklistTemplate') {
          await api.deleteChecklistRemote(pin, 'template', item.id);
        } else if (item.entityType === 'checklistRun') {
          await api.deleteChecklistRemote(pin, 'run', item.id);
        } else if (item.entityType === 'attachment') {
          await api.deleteAttachmentRemote(pin, item.id);
        }
        await local.removePendingDeleteLocal(item.key);
        hadLocalChanges = true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          await local.removePendingDeleteLocal(item.key);
          hadLocalChanges = true;
        } else {
          throw err;
        }
      }
    }

    const localVehicles = await local.getAllVehiclesLocal();
    const pendingVehicles = localVehicles.filter((v) => v.syncStatus === 'pending');
    for (let i = 0; i < pendingVehicles.length; i += BATCH_CHUNK_SIZE) {
      const chunk = pendingVehicles.slice(i, i + BATCH_CHUNK_SIZE);
      const res = await api.upsertVehiclesRemote(pin, chunk);
      const syncedSet = new Set(res.syncedIds);
      const syncedChunk = chunk
        .filter((v) => syncedSet.has(v.id))
        .map((v) => ({
          ...v,
          householdId: verified.householdId,
          version: res.updatedVersions[v.id] ?? v.version ?? 1,
          syncStatus: 'synced' as const,
        }));
      if (syncedChunk.length > 0) {
        await local.putVehiclesBulkLocal(syncedChunk);
        hadLocalChanges = true;
      }
      for (const c of res.conflicts) {
        const localRec = chunk.find((v) => v.id === c.id);
        detectedConflicts.push({
          ...c,
          localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
        });
      }
    }

    const localTrips = await local.getAllTripsLocal();
    const pendingTrips = localTrips.filter((t) => t.syncStatus === 'pending');
    for (let i = 0; i < pendingTrips.length; i += BATCH_CHUNK_SIZE) {
      const chunk = pendingTrips.slice(i, i + BATCH_CHUNK_SIZE);
      const res = await api.upsertTripsRemote(pin, chunk);
      const syncedSet = new Set(res.syncedIds);
      const syncedChunk = chunk
        .filter((t) => syncedSet.has(t.id))
        .map((t) => ({
          ...t,
          householdId: verified.householdId,
          version: res.updatedVersions[t.id] ?? t.version ?? 1,
          syncStatus: 'synced' as const,
        }));
      if (syncedChunk.length > 0) {
        await local.putTripsBulkLocal(syncedChunk);
        hadLocalChanges = true;
      }
      for (const c of res.conflicts) {
        const localRec = chunk.find((t) => t.id === c.id);
        detectedConflicts.push({
          ...c,
          localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
        });
      }
    }

    const localExpenses = await local.getAllExpensesLocal();
    const pendingExpenses = localExpenses.filter((e) => e.syncStatus === 'pending');
    for (let i = 0; i < pendingExpenses.length; i += BATCH_CHUNK_SIZE) {
      const chunk = pendingExpenses.slice(i, i + BATCH_CHUNK_SIZE);
      const res = await api.upsertExpensesRemote(pin, chunk);
      const syncedSet = new Set(res.syncedIds);
      const syncedChunk = chunk
        .filter((e) => syncedSet.has(e.id))
        .map((e) => ({
          ...e,
          householdId: verified.householdId,
          version: res.updatedVersions[e.id] ?? e.version ?? 1,
          syncStatus: 'synced' as const,
        }));
      if (syncedChunk.length > 0) {
        await local.putExpensesBulkLocal(syncedChunk);
        hadLocalChanges = true;
      }
      for (const c of res.conflicts) {
        const localRec = chunk.find((e) => e.id === c.id);
        detectedConflicts.push({
          ...c,
          localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
        });
      }
    }

    const localTireSets = await local.getAllTireSetsLocal();
    const pendingTireSets = localTireSets.filter((s) => s.syncStatus === 'pending');
    for (let i = 0; i < pendingTireSets.length; i += BATCH_CHUNK_SIZE) {
      const chunk = pendingTireSets.slice(i, i + BATCH_CHUNK_SIZE);
      const res = await api.upsertTiresRemote(pin, { tireSets: chunk });
      const syncedSet = new Set(res.syncedSetIds);
      const syncedChunk = chunk
        .filter((s) => syncedSet.has(s.id))
        .map((s) => ({
          ...s,
          householdId: verified.householdId,
          version: res.updatedSetVersions[s.id] ?? s.version ?? 1,
          syncStatus: 'synced' as const,
        }));
      if (syncedChunk.length > 0) {
        await local.putTireSetsBulkLocal(syncedChunk);
        hadLocalChanges = true;
      }
      for (const c of res.conflicts) {
        const localRec = chunk.find((s) => s.id === c.id);
        detectedConflicts.push({
          ...c,
          localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
        });
      }
    }

    const localTireEvents = await local.getAllTireEventsLocal();
    const pendingTireEvents = localTireEvents.filter((ev) => ev.syncStatus === 'pending');
    for (let i = 0; i < pendingTireEvents.length; i += BATCH_CHUNK_SIZE) {
      const chunk = pendingTireEvents.slice(i, i + BATCH_CHUNK_SIZE);
      const res = await api.upsertTiresRemote(pin, { tireEvents: chunk });
      const syncedSet = new Set(res.syncedEventIds);
      const syncedChunk = chunk
        .filter((ev) => syncedSet.has(ev.id))
        .map((ev) => ({
          ...ev,
          householdId: verified.householdId,
          version: res.updatedEventVersions[ev.id] ?? ev.version ?? 1,
          syncStatus: 'synced' as const,
        }));
      if (syncedChunk.length > 0) {
        await local.putTireEventsBulkLocal(syncedChunk);
        hadLocalChanges = true;
      }
      for (const c of res.conflicts) {
        const localRec = chunk.find((ev) => ev.id === c.id);
        detectedConflicts.push({
          ...c,
          localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
        });
      }
    }

    const localPlans = await local.getAllMaintenancePlansLocal();
    const pendingPlans = localPlans.filter((p) => p.syncStatus === 'pending');
    for (let i = 0; i < pendingPlans.length; i += BATCH_CHUNK_SIZE) {
      const chunk = pendingPlans.slice(i, i + BATCH_CHUNK_SIZE);
      const res = await api.upsertMaintenancePlansRemote(pin, chunk);
      const syncedSet = new Set(res.syncedIds);
      const syncedChunk = chunk
        .filter((p) => syncedSet.has(p.id))
        .map((p) => ({
          ...p,
          householdId: verified.householdId,
          version: res.updatedVersions[p.id] ?? p.version ?? 1,
          syncStatus: 'synced' as const,
        }));
      if (syncedChunk.length > 0) {
        await local.putMaintenancePlansBulkLocal(syncedChunk);
        hadLocalChanges = true;
      }
      for (const c of res.conflicts) {
        const localRec = chunk.find((p) => p.id === c.id);
        detectedConflicts.push({
          ...c,
          localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
        });
      }
    }

    const localIssues = await local.getAllVehicleIssuesLocal();
    const pendingIssues = localIssues.filter((i) => i.syncStatus === 'pending');
    for (let i = 0; i < pendingIssues.length; i += BATCH_CHUNK_SIZE) {
      const chunk = pendingIssues.slice(i, i + BATCH_CHUNK_SIZE);
      const res = await api.upsertVehicleIssuesRemote(pin, chunk);
      const syncedSet = new Set(res.syncedIds);
      const syncedChunk = chunk
        .filter((item) => syncedSet.has(item.id))
        .map((item) => ({
          ...item,
          householdId: verified.householdId,
          version: res.updatedVersions[item.id] ?? item.version ?? 1,
          syncStatus: 'synced' as const,
        }));
      if (syncedChunk.length > 0) {
        await local.putVehicleIssuesBulkLocal(syncedChunk);
        hadLocalChanges = true;
      }
      for (const c of res.conflicts) {
        const localRec = chunk.find((item) => item.id === c.id);
        detectedConflicts.push({
          ...c,
          localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
        });
      }
    }

    const [localChecklistTemplates, localChecklistRuns] = await Promise.all([
      local.getAllChecklistTemplatesLocal(),
      local.getAllChecklistRunsLocal(),
    ]);
    const pendingChecklistTemplates = localChecklistTemplates.filter(
      (t) => t.syncStatus === 'pending'
    );
    for (let i = 0; i < pendingChecklistTemplates.length; i += BATCH_CHUNK_SIZE) {
      const chunk = pendingChecklistTemplates.slice(i, i + BATCH_CHUNK_SIZE);
      const res = await api.upsertChecklistsRemote(pin, { templates: chunk });
      const syncedTplSet = new Set(res.syncedTemplateIds);
      const syncedTpls = chunk
        .filter((t) => syncedTplSet.has(t.id))
        .map((t) => ({
          ...t,
          householdId: verified.householdId,
          version: res.updatedTemplateVersions[t.id] ?? t.version ?? 1,
          syncStatus: 'synced' as const,
        }));
      if (syncedTpls.length > 0) {
        await local.putChecklistTemplatesBulkLocal(syncedTpls);
        hadLocalChanges = true;
      }
      for (const c of res.conflicts) {
        const localRec = chunk.find((t) => t.id === c.id);
        detectedConflicts.push({
          ...c,
          localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
        });
      }
    }

    const pendingChecklistRuns = localChecklistRuns.filter((r) => r.syncStatus === 'pending');
    for (let i = 0; i < pendingChecklistRuns.length; i += BATCH_CHUNK_SIZE) {
      const chunk = pendingChecklistRuns.slice(i, i + BATCH_CHUNK_SIZE);
      const res = await api.upsertChecklistsRemote(pin, { runs: chunk });
      const syncedRunSet = new Set(res.syncedRunIds);
      const syncedRuns = chunk
        .filter((r) => syncedRunSet.has(r.id))
        .map((r) => ({
          ...r,
          householdId: verified.householdId,
          version: res.updatedRunVersions[r.id] ?? r.version ?? 1,
          syncStatus: 'synced' as const,
        }));
      if (syncedRuns.length > 0) {
        await local.putChecklistRunsBulkLocal(syncedRuns);
        hadLocalChanges = true;
      }
      for (const c of res.conflicts) {
        const localRec = chunk.find((r) => r.id === c.id);
        detectedConflicts.push({
          ...c,
          localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
        });
      }
    }
  }

  // Upload pending polymorphic attachment blobs (parents now exist on server)
  const uploadedAttachmentsThisCycle: Attachment[] = [];
  const rejectedAttachments: RejectedAttachmentUpload[] = [];
  const pendingAttBlobs = await local.getAllPendingAttachmentBlobsLocal();
  for (const rec of pendingAttBlobs) {
    if (rec.quarantinedAt) {
      continue;
    }
    try {
      const uploaded = await api.uploadAttachmentRemote(
        pin,
        rec.entityType,
        rec.entityId,
        rec.blob,
        rec.fileName,
        rec.date,
        rec.attachmentId
      );
      const normalizedAtt: Attachment = {
        ...uploaded,
        hasLocalBlob: false,
        syncStatus: 'synced',
      };
      await local.putAttachmentLocal(normalizedAtt);
      uploadedAttachmentsThisCycle.push(normalizedAtt);
      await local.deletePendingAttachmentBlobLocal(rec.attachmentId);
      hadLocalChanges = true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        await local.deleteAttachmentLocal(rec.attachmentId);
        hadLocalChanges = true;
      } else if (isPermanentUploadRejection(err)) {
        const reason = formatApiErrorMessage(err, `Upload rejected (HTTP ${err.status}).`);
        const quarantinedAt = now();
        await local.putPendingAttachmentBlobLocal?.({
          ...rec,
          uploadError: reason,
          uploadErrorStatus: err.status,
          quarantinedAt,
        });
        const existingAttachments = await local.getAllAttachmentsLocal();
        const existingAtt = existingAttachments.find((a) => a.id === rec.attachmentId);
        if (existingAtt) {
          await local.putAttachmentLocal({
            ...existingAtt,
            hasLocalBlob: true,
            uploadError: reason,
          });
        }
        rejectedAttachments.push({
          attachmentId: rec.attachmentId,
          entityType: rec.entityType,
          entityId: rec.entityId,
          fileName: rec.fileName,
          status: err.status,
          reason,
        });
        hadLocalChanges = true;
      } else {
        throw err;
      }
    }
  }

  // Upload any legacy receiptBlobs queued from v1
  const legacyBlobs = await local.getAllReceiptBlobsLocal();
  if (legacyBlobs.length > 0) {
    const currentExpenses = await local.getAllExpensesLocal();
    const expById = new Map(currentExpenses.map((e) => [e.id, e]));
    for (const rec of legacyBlobs) {
      if (rec.quarantinedAt) {
        continue;
      }
      const linkedExp = expById.get(rec.expenseId);
      if (!linkedExp) {
        await local.deleteReceiptBlobLocal(rec.expenseId);
        hadLocalChanges = true;
        continue;
      }
      try {
        const uploaded = await api.uploadReceiptRemote(
          pin,
          rec.expenseId,
          rec.blob,
          rec.fileName,
          linkedExp.date
        );
        if (uploaded.attachment) {
          const normalizedAtt: Attachment = {
            ...uploaded.attachment,
            hasLocalBlob: false,
            syncStatus: 'synced',
          };
          await local.putAttachmentLocal(normalizedAtt);
          uploadedAttachmentsThisCycle.push(normalizedAtt);
        }
        await local.deleteReceiptBlobLocal(rec.expenseId);
        hadLocalChanges = true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          await local.deleteReceiptBlobLocal(rec.expenseId);
          hadLocalChanges = true;
        } else if (isPermanentUploadRejection(err)) {
          const reason = formatApiErrorMessage(err, `Upload rejected (HTTP ${err.status}).`);
          await local.putReceiptBlobLocal?.({
            ...rec,
            uploadError: reason,
            uploadErrorStatus: err.status,
            quarantinedAt: now(),
          });
          rejectedAttachments.push({
            entityType: 'expense',
            entityId: rec.expenseId,
            fileName: rec.fileName,
            status: err.status,
            reason,
          });
          hadLocalChanges = true;
        } else {
          throw err;
        }
      }
    }
  }

  // If we used the fallback path, pull all 8 entity families in parallel now
  if (!unifiedDeltas) {
    const [
      remoteVehiclesRes,
      remoteTripsRes,
      remoteExpensesRes,
      remoteTiresRes,
      remotePlansRes,
      remoteIssuesRes,
      remoteChecklistsRes,
      remoteAttachmentsRes,
    ] = await Promise.all([
      api.fetchVehiclesRemote(pin, updatedAfter),
      api.fetchTripsRemote(pin, updatedAfter),
      api.fetchExpensesRemote(pin, updatedAfter),
      api.fetchTiresRemote(pin, updatedAfter),
      api.fetchMaintenancePlansRemote(pin, updatedAfter),
      api.fetchVehicleIssuesRemote(pin, updatedAfter),
      api.fetchChecklistsRemote(pin, updatedAfter),
      api.fetchAttachmentsRemote(pin, updatedAfter ? { updatedAfter } : undefined),
    ]);

    unifiedDeltas = {
      vehicles: { records: remoteVehiclesRes.records, deletedIds: remoteVehiclesRes.deletedIds },
      trips: { records: remoteTripsRes.records, deletedIds: remoteTripsRes.deletedIds },
      expenses: { records: remoteExpensesRes.records, deletedIds: remoteExpensesRes.deletedIds },
      maintenancePlans: { records: remotePlansRes.records, deletedIds: remotePlansRes.deletedIds },
      tireSets: { records: remoteTiresRes.tireSets, deletedIds: remoteTiresRes.deletedTireSetIds },
      tireEvents: {
        records: remoteTiresRes.tireEvents,
        deletedIds: remoteTiresRes.deletedTireEventIds,
      },
      checklistTemplates: {
        records: remoteChecklistsRes.templates,
        deletedIds: remoteChecklistsRes.deletedTemplateIds,
      },
      checklistRuns: {
        records: remoteChecklistsRes.runs,
        deletedIds: remoteChecklistsRes.deletedRunIds,
      },
      vehicleIssues: { records: remoteIssuesRes.records, deletedIds: remoteIssuesRes.deletedIds },
      wearItems: { records: [], deletedIds: [] },
      partsInventory: { records: [], deletedIds: [] },
      attachments: {
        records: remoteAttachmentsRes.records,
        deletedIds: remoteAttachmentsRes.deletedIds,
      },
    };
    serverTimes = [
      remoteVehiclesRes.serverTime,
      remoteTripsRes.serverTime,
      remoteExpensesRes.serverTime,
      remoteTiresRes.serverTime,
      remotePlansRes.serverTime,
      remoteIssuesRes.serverTime,
      remoteChecklistsRes.serverTime,
      remoteAttachmentsRes.serverTime,
    ];
  } else if (uploadedAttachmentsThisCycle.length > 0) {
    // Ensure newly uploaded R2 attachments are included in full-sync reconciliation set
    const existingAttIds = new Set(unifiedDeltas.attachments.records.map((a) => a.id));
    for (const att of uploadedAttachmentsThisCycle) {
      if (!existingAttIds.has(att.id)) {
        unifiedDeltas.attachments.records.push(att);
      }
    }
  }

  const remoteVehiclesRes = unifiedDeltas.vehicles;
  const remoteTripsRes = unifiedDeltas.trips;
  const remoteExpensesRes = unifiedDeltas.expenses;
  const remoteTiresRes = {
    tireSets: unifiedDeltas.tireSets.records,
    tireEvents: unifiedDeltas.tireEvents.records,
    deletedTireSetIds: unifiedDeltas.tireSets.deletedIds,
    deletedTireEventIds: unifiedDeltas.tireEvents.deletedIds,
  };
  const remotePlansRes = unifiedDeltas.maintenancePlans;
  const remoteIssuesRes = unifiedDeltas.vehicleIssues;
  const remoteChecklistsRes = {
    templates: unifiedDeltas.checklistTemplates.records,
    runs: unifiedDeltas.checklistRuns.records,
    deletedTemplateIds: unifiedDeltas.checklistTemplates.deletedIds,
    deletedRunIds: unifiedDeltas.checklistRuns.deletedIds,
  };
  const remoteWearItemsRes = unifiedDeltas.wearItems || { records: [], deletedIds: [] };
  const remotePartsRes = unifiedDeltas.partsInventory || { records: [], deletedIds: [] };
  const remoteAttachmentsRes = unifiedDeltas.attachments;

  const [
    afterVehicles,
    afterTrips,
    afterExpenses,
    afterTireSets,
    afterTireEvents,
    afterPlans,
    afterIssues,
    afterChecklistTemplates,
    afterChecklistRuns,
    afterWearItems,
    afterPartsInventory,
    afterAttachments,
    remainingDeletes,
    remainingBlobs,
    remainingAttBlobs,
  ] = await Promise.all([
    local.getAllVehiclesLocal(),
    local.getAllTripsLocal(),
    local.getAllExpensesLocal(),
    local.getAllTireSetsLocal(),
    local.getAllTireEventsLocal(),
    local.getAllMaintenancePlansLocal(),
    local.getAllVehicleIssuesLocal(),
    local.getAllChecklistTemplatesLocal(),
    local.getAllChecklistRunsLocal(),
    local.getAllWearItemsLocal(),
    local.getAllPartsInventoryLocal(),
    local.getAllAttachmentsLocal(),
    local.getAllPendingDeletesLocal(),
    local.getAllReceiptBlobsLocal(),
    local.getAllPendingAttachmentBlobsLocal(),
  ]);

  const deleteKeys = new Set(remainingDeletes.map((d) => d.key));
  const blobSet = new Set(remainingBlobs.map((b) => b.expenseId));
  const pendingAttBlobIds = new Set(remainingAttBlobs.map((b) => b.attachmentId));

  // 9. Honor remote soft-delete tombstones + cascade local trailer/trip/expense references
  for (const vid of remoteVehiclesRes.deletedIds) {
    const localMatch = afterVehicles.find((v) => v.id === vid);
    if (localMatch?.vehicleType === 'trailer') {
      await local.clearTrailerReferencesLocal(vid);
    }
    await local.deleteVehicleIssuesForVehicleLocal(vid);
    await local.deleteChecklistRunsForVehicleLocal(vid);
    await local.unbindChecklistTemplatesForVehicleLocal(vid);
    await local.deleteWearItemsForVehicleLocal(vid);
    await local.unbindPartsForVehicleLocal(vid);
    await local.deleteVehicleLocal(vid);
    if (localMatch) hadLocalChanges = true;
  }

  for (const tid of remoteTripsRes.deletedIds) {
    const existed = afterTrips.some((t) => t.id === tid);
    await local.clearTripReferencesLocal(tid);
    await local.deleteTripLocal(tid);
    if (existed) hadLocalChanges = true;
  }

  for (const eid of remoteExpensesRes.deletedIds) {
    const existed = afterExpenses.some((e) => e.id === eid);
    await local.clearExpenseReferencesLocal(eid);
    await local.deleteExpenseLocal(eid);
    if (existed) hadLocalChanges = true;
  }

  for (const sid of remoteTiresRes.deletedTireSetIds) {
    if (afterTireSets.some((s) => s.id === sid)) hadLocalChanges = true;
    await local.deleteTireSetLocal(sid);
  }

  for (const evId of remoteTiresRes.deletedTireEventIds) {
    if (afterTireEvents.some((ev) => ev.id === evId)) hadLocalChanges = true;
    await local.deleteTireEventLocal(evId);
  }

  for (const pid of remotePlansRes.deletedIds) {
    if (afterPlans.some((p) => p.id === pid)) hadLocalChanges = true;
    await local.deleteMaintenancePlanLocal(pid);
  }

  for (const iid of remoteIssuesRes.deletedIds) {
    if (afterIssues.some((i) => i.id === iid)) hadLocalChanges = true;
    await local.deleteVehicleIssueLocal(iid);
  }

  for (const tplId of remoteChecklistsRes.deletedTemplateIds) {
    if (afterChecklistTemplates.some((t) => t.id === tplId)) hadLocalChanges = true;
    await local.deleteChecklistRunsForTemplateLocal(tplId);
    await local.deleteChecklistTemplateLocal(tplId);
  }

  for (const runId of remoteChecklistsRes.deletedRunIds) {
    if (afterChecklistRuns.some((r) => r.id === runId)) hadLocalChanges = true;
    await local.deleteChecklistRunLocal(runId);
  }

  for (const wid of remoteWearItemsRes.deletedIds) {
    if (afterWearItems.some((w) => w.id === wid)) hadLocalChanges = true;
    await local.deleteWearItemLocal(wid);
  }

  for (const partId of remotePartsRes.deletedIds) {
    if (afterPartsInventory.some((p) => p.id === partId)) hadLocalChanges = true;
    await local.deletePartInventoryLocal(partId);
  }

  for (const aid of remoteAttachmentsRes.deletedIds) {
    if (afterAttachments.some((a) => a.id === aid)) hadLocalChanges = true;
    await local.deleteAttachmentLocal(aid);
  }

  // 10. Merge remote records (pruning absent synced rows ONLY during Full Sync)

  // Vehicles
  const remoteVehicles = remoteVehiclesRes.records;
  const remoteVehicleIds = new Set(remoteVehicles.map((v) => v.id));
  const pendingVehicleIds = new Set(
    afterVehicles.filter((v) => v.syncStatus === 'pending').map((v) => v.id)
  );
  if (isFullSync) {
    for (const lv of afterVehicles) {
      if (lv.syncStatus === 'synced' && !remoteVehicleIds.has(lv.id)) {
        if (lv.vehicleType === 'trailer') await local.clearTrailerReferencesLocal(lv.id);
        await local.deleteVehicleLocal(lv.id);
        hadLocalChanges = true;
      }
    }
  }
  const vehiclesToWrite = remoteVehicles
    .filter((rv) => !pendingVehicleIds.has(rv.id) && !deleteKeys.has(`vehicle:${rv.id}`))
    .map((rv) => ({
      ...rv,
      vehicleType: rv.vehicleType || ('vehicle' as const),
      syncStatus: 'synced' as const,
    }));
  if (vehiclesToWrite.length > 0) {
    await local.putVehiclesBulkLocal(vehiclesToWrite);
    hadLocalChanges = true;
  }

  // Trips
  const remoteTrips = remoteTripsRes.records;
  const remoteTripIds = new Set(remoteTrips.map((t) => t.id));
  const pendingTripIds = new Set(
    afterTrips.filter((t) => t.syncStatus === 'pending').map((t) => t.id)
  );
  if (isFullSync) {
    for (const lt of afterTrips) {
      if (lt.syncStatus === 'synced' && !remoteTripIds.has(lt.id)) {
        await local.clearTripReferencesLocal(lt.id);
        await local.deleteTripLocal(lt.id);
        hadLocalChanges = true;
      }
    }
  }
  const tripsToWrite = remoteTrips
    .filter((rt) => !pendingTripIds.has(rt.id) && !deleteKeys.has(`trip:${rt.id}`))
    .map((rt) => ({ ...rt, syncStatus: 'synced' as const }));
  if (tripsToWrite.length > 0) {
    await local.putTripsBulkLocal(tripsToWrite);
    hadLocalChanges = true;
  }

  // Expenses
  const remoteExpenses = remoteExpensesRes.records;
  const remoteExpenseIds = new Set(remoteExpenses.map((e) => e.id));
  const pendingExpenseIds = new Set(
    afterExpenses.filter((e) => e.syncStatus === 'pending').map((e) => e.id)
  );
  if (isFullSync) {
    for (const le of afterExpenses) {
      if (le.syncStatus === 'synced' && !remoteExpenseIds.has(le.id)) {
        await local.deleteExpenseLocal(le.id);
        hadLocalChanges = true;
      }
    }
  }
  const expensesToWrite = remoteExpenses
    .filter((re) => !pendingExpenseIds.has(re.id) && !deleteKeys.has(`expense:${re.id}`))
    .map((re) => ({
      ...re,
      hasLocalReceipt: blobSet.has(re.id),
      syncStatus: 'synced' as const,
    }));
  if (expensesToWrite.length > 0) {
    await local.putExpensesBulkLocal(expensesToWrite);
    hadLocalChanges = true;
  }

  // Tire sets
  const remoteTireSetIds = new Set(remoteTiresRes.tireSets.map((s) => s.id));
  const pendingTireSetIds = new Set(
    afterTireSets.filter((s) => s.syncStatus === 'pending').map((s) => s.id)
  );
  if (isFullSync) {
    for (const ls of afterTireSets) {
      if (ls.syncStatus === 'synced' && !remoteTireSetIds.has(ls.id)) {
        await local.deleteTireSetLocal(ls.id);
        hadLocalChanges = true;
      }
    }
  }
  const tireSetsToWrite = remoteTiresRes.tireSets
    .filter((rs) => !pendingTireSetIds.has(rs.id) && !deleteKeys.has(`tireSet:${rs.id}`))
    .map((rs) => ({ ...rs, syncStatus: 'synced' as const }));
  if (tireSetsToWrite.length > 0) {
    await local.putTireSetsBulkLocal(tireSetsToWrite);
    hadLocalChanges = true;
  }

  // Tire events
  const remoteTireEventIds = new Set(remoteTiresRes.tireEvents.map((ev) => ev.id));
  const pendingTireEventIds = new Set(
    afterTireEvents.filter((ev) => ev.syncStatus === 'pending').map((ev) => ev.id)
  );
  if (isFullSync) {
    for (const le of afterTireEvents) {
      if (le.syncStatus === 'synced' && !remoteTireEventIds.has(le.id)) {
        await local.deleteTireEventLocal(le.id);
        hadLocalChanges = true;
      }
    }
  }
  const tireEventsToWrite = remoteTiresRes.tireEvents
    .filter((re) => !pendingTireEventIds.has(re.id) && !deleteKeys.has(`tireEvent:${re.id}`))
    .map((re) => ({ ...re, syncStatus: 'synced' as const }));
  if (tireEventsToWrite.length > 0) {
    await local.putTireEventsBulkLocal(tireEventsToWrite);
    hadLocalChanges = true;
  }

  // Maintenance plans
  const remotePlans = remotePlansRes.records;
  const remotePlanIds = new Set(remotePlans.map((p) => p.id));
  const pendingPlanIds = new Set(
    afterPlans.filter((p) => p.syncStatus === 'pending').map((p) => p.id)
  );
  if (isFullSync) {
    for (const lp of afterPlans) {
      if (lp.syncStatus === 'synced' && !remotePlanIds.has(lp.id)) {
        await local.deleteMaintenancePlanLocal(lp.id);
        hadLocalChanges = true;
      }
    }
  }
  const plansToWrite = remotePlans
    .filter((rp) => !pendingPlanIds.has(rp.id) && !deleteKeys.has(`maintenancePlan:${rp.id}`))
    .map((rp) => ({ ...rp, syncStatus: 'synced' as const }));
  if (plansToWrite.length > 0) {
    await local.putMaintenancePlansBulkLocal(plansToWrite);
    hadLocalChanges = true;
  }

  // Vehicle issues
  const remoteIssues = remoteIssuesRes.records;
  const remoteIssueIds = new Set(remoteIssues.map((i) => i.id));
  const pendingIssueIds = new Set(
    afterIssues.filter((i) => i.syncStatus === 'pending').map((i) => i.id)
  );
  if (isFullSync) {
    for (const li of afterIssues) {
      if (li.syncStatus === 'synced' && !remoteIssueIds.has(li.id)) {
        await local.deleteVehicleIssueLocal(li.id);
        hadLocalChanges = true;
      }
    }
  }
  const issuesToWrite = remoteIssues
    .filter((ri) => !pendingIssueIds.has(ri.id) && !deleteKeys.has(`vehicleIssue:${ri.id}`))
    .map((ri) => ({ ...ri, syncStatus: 'synced' as const }));
  if (issuesToWrite.length > 0) {
    await local.putVehicleIssuesBulkLocal(issuesToWrite);
    hadLocalChanges = true;
  }

  // Checklist templates
  const remoteTemplates = remoteChecklistsRes.templates;
  const remoteTemplateIds = new Set(remoteTemplates.map((t) => t.id));
  const pendingTemplateIds = new Set(
    afterChecklistTemplates.filter((t) => t.syncStatus === 'pending').map((t) => t.id)
  );
  if (isFullSync) {
    for (const lt of afterChecklistTemplates) {
      if (lt.syncStatus === 'synced' && !remoteTemplateIds.has(lt.id)) {
        await local.deleteChecklistTemplateLocal(lt.id);
        hadLocalChanges = true;
      }
    }
  }
  const templatesToWrite = remoteTemplates
    .filter(
      (rt) => !pendingTemplateIds.has(rt.id) && !deleteKeys.has(`checklistTemplate:${rt.id}`)
    )
    .map((rt) => ({ ...rt, syncStatus: 'synced' as const }));
  if (templatesToWrite.length > 0) {
    await local.putChecklistTemplatesBulkLocal(templatesToWrite);
    hadLocalChanges = true;
  }

  // Checklist runs
  const remoteRuns = remoteChecklistsRes.runs;
  const remoteRunIds = new Set(remoteRuns.map((r) => r.id));
  const pendingRunIds = new Set(
    afterChecklistRuns.filter((r) => r.syncStatus === 'pending').map((r) => r.id)
  );
  if (isFullSync) {
    for (const lr of afterChecklistRuns) {
      if (lr.syncStatus === 'synced' && !remoteRunIds.has(lr.id)) {
        await local.deleteChecklistRunLocal(lr.id);
        hadLocalChanges = true;
      }
    }
  }
  const runsToWrite = remoteRuns
    .filter((rr) => !pendingRunIds.has(rr.id) && !deleteKeys.has(`checklistRun:${rr.id}`))
    .map((rr) => ({ ...rr, syncStatus: 'synced' as const }));
  if (runsToWrite.length > 0) {
    await local.putChecklistRunsBulkLocal(runsToWrite);
    hadLocalChanges = true;
  }

  // Wear items (Brakes & Consumables)
  const remoteWearItems = remoteWearItemsRes.records;
  const remoteWearItemIds = new Set(remoteWearItems.map((w) => w.id));
  const pendingWearIds = new Set(
    afterWearItems.filter((w) => w.syncStatus === 'pending').map((w) => w.id)
  );
  if (isFullSync && usedAtomicBatchSync) {
    for (const lw of afterWearItems) {
      if (lw.syncStatus === 'synced' && !remoteWearItemIds.has(lw.id)) {
        await local.deleteWearItemLocal(lw.id);
        hadLocalChanges = true;
      }
    }
  }
  const wearItemsToWrite = remoteWearItems
    .filter((rw) => !pendingWearIds.has(rw.id) && !deleteKeys.has(`wearItem:${rw.id}`))
    .map((rw) => ({ ...rw, syncStatus: 'synced' as const }));
  if (wearItemsToWrite.length > 0) {
    await local.putWearItemsBulkLocal(wearItemsToWrite);
    hadLocalChanges = true;
  }

  // DIY Parts & Supplies Shelf
  const remoteParts = remotePartsRes.records;
  const remotePartIds = new Set(remoteParts.map((p) => p.id));
  const pendingPartIds = new Set(
    afterPartsInventory.filter((p) => p.syncStatus === 'pending').map((p) => p.id)
  );
  if (isFullSync && usedAtomicBatchSync) {
    for (const lp of afterPartsInventory) {
      if (lp.syncStatus === 'synced' && !remotePartIds.has(lp.id)) {
        await local.deletePartInventoryLocal(lp.id);
        hadLocalChanges = true;
      }
    }
  }
  const partsToWrite = remoteParts
    .filter((rp) => !pendingPartIds.has(rp.id) && !deleteKeys.has(`partInventory:${rp.id}`))
    .map((rp) => ({ ...rp, syncStatus: 'synced' as const }));
  if (partsToWrite.length > 0) {
    await local.putPartsInventoryBulkLocal(partsToWrite);
    hadLocalChanges = true;
  }

  // Polymorphic attachments
  const remoteAttachments = remoteAttachmentsRes.records;
  const remoteAttIds = new Set(remoteAttachments.map((a) => a.id));
  if (isFullSync) {
    for (const la of afterAttachments) {
      if (
        la.syncStatus === 'synced' &&
        !pendingAttBlobIds.has(la.id) &&
        !remoteAttIds.has(la.id)
      ) {
        await local.deleteAttachmentLocal(la.id);
        hadLocalChanges = true;
      }
    }
  }
  const attachmentsToWrite = remoteAttachments
    .filter((ra) => !pendingAttBlobIds.has(ra.id) && !deleteKeys.has(`attachment:${ra.id}`))
    .map((ra) => ({
      ...ra,
      hasLocalBlob: false,
      syncStatus: 'synced' as const,
    }));
  if (attachmentsToWrite.length > 0) {
    await local.putAttachmentsBulkLocal(attachmentsToWrite);
    hadLocalChanges = true;
  }

  // 11. Persist updated per-household watermark (only reached if sync succeeded)
  const completedAt = now();
  const nextWatermark = computeNextWatermark(serverTimes, pullStartedAt, skewBufferMs);

  await local.setSyncWatermarkLocal({
    householdId: verified.householdId,
    lastSyncedAt: nextWatermark,
    dbSchemaVersion: schemaVersion,
    updatedAt: completedAt,
  });

  // Only re-hydrate React entity arrays when local IndexedDB actually changed or on a full sync
  const snapshot =
    hadLocalChanges || isFullSync ? await loadHydratedLocalSnapshot(local) : undefined;

  return {
    verified,
    conflicts: detectedConflicts,
    rejectedAttachments,
    isFullSync,
    hadLocalChanges,
    lastSyncedAt: completedAt,
    nextWatermark,
    snapshot,
  };
}

export interface ResolveConflictParams {
  conflict: SyncConflict;
  resolution: 'keep_local' | 'use_server';
  pin: string;
  isConnected: boolean;
  getLocalRecord: (entityType: SyncConflict['entityType'], id: string) => unknown;
}

export interface ResolveConflictResult {
  resolved: boolean;
  message: string;
  variant: 'success' | 'info' | 'error';
  snapshot?: HydratedLocalSnapshot;
}

/**
 * Pure conflict resolver handling both `use_server` (adopt canonical D1 record locally)
 * and `keep_local` (force-overwrite remote record using `forceOverwriteIds`).
 */
export async function resolveSyncConflictRecord(
  params: ResolveConflictParams,
  depOverrides?: {
    api?: Partial<SyncApiDeps>;
    local?: Partial<SyncLocalDeps>;
  }
): Promise<ResolveConflictResult> {
  const { api, local } = resolveDeps(depOverrides);
  const { conflict, resolution, pin, isConnected, getLocalRecord } = params;

  if (resolution === 'use_server') {
    const serverRec = conflict.serverRecord;
    if (conflict.entityType === 'vehicle') {
      await local.putVehicleLocal({ ...(serverRec as unknown as Vehicle), syncStatus: 'synced' });
    } else if (conflict.entityType === 'trip') {
      await local.putTripLocal({ ...(serverRec as unknown as Trip), syncStatus: 'synced' });
    } else if (conflict.entityType === 'expense') {
      await local.putExpenseLocal({ ...(serverRec as unknown as Expense), syncStatus: 'synced' });
    } else if (conflict.entityType === 'tireSet') {
      await local.putTireSetLocal({ ...(serverRec as unknown as TireSet), syncStatus: 'synced' });
    } else if (conflict.entityType === 'tireEvent') {
      await local.putTireEventLocal({
        ...(serverRec as unknown as TireEvent),
        syncStatus: 'synced',
      });
    } else if (conflict.entityType === 'maintenancePlan') {
      await local.putMaintenancePlanLocal({
        ...(serverRec as unknown as MaintenancePlanItem),
        syncStatus: 'synced',
      });
    } else if (conflict.entityType === 'vehicleIssue') {
      await local.putVehicleIssueLocal({
        ...(serverRec as unknown as VehicleIssue),
        syncStatus: 'synced',
      });
    } else if (conflict.entityType === 'checklistTemplate') {
      await local.putChecklistTemplateLocal({
        ...(serverRec as unknown as ChecklistTemplate),
        syncStatus: 'synced',
      });
    } else if (conflict.entityType === 'checklistRun') {
      await local.putChecklistRunLocal({
        ...(serverRec as unknown as ChecklistRun),
        syncStatus: 'synced',
      });
    } else if (conflict.entityType === 'wearItem') {
      await local.putWearItemLocal({
        ...(serverRec as unknown as WearItem),
        syncStatus: 'synced',
      });
    } else if (conflict.entityType === 'partInventory') {
      await local.putPartInventoryLocal({
        ...(serverRec as unknown as PartInventoryItem),
        syncStatus: 'synced',
      });
    }

    const snapshot = await loadHydratedLocalSnapshot(local);
    return {
      resolved: true,
      message: 'Kept latest server version.',
      variant: 'info',
      snapshot,
    };
  }

  if (!isConnected) {
    return {
      resolved: false,
      message: 'Connect Household PIN before overwriting server version.',
      variant: 'error',
    };
  }

  const localRec = getLocalRecord(conflict.entityType, conflict.id);
  if (conflict.entityType === 'vehicle' && localRec) {
    const typed = localRec as Vehicle;
    const res = await api.upsertVehiclesRemote(pin, [typed], [conflict.id]);
    await local.putVehicleLocal({
      ...typed,
      version: res.updatedVersions[typed.id] ?? conflict.serverVersion + 1,
      syncStatus: 'synced',
    });
  } else if (conflict.entityType === 'trip' && localRec) {
    const typed = localRec as Trip;
    const res = await api.upsertTripsRemote(pin, [typed], [conflict.id]);
    await local.putTripLocal({
      ...typed,
      version: res.updatedVersions[typed.id] ?? conflict.serverVersion + 1,
      syncStatus: 'synced',
    });
  } else if (conflict.entityType === 'expense' && localRec) {
    const typed = localRec as Expense;
    const res = await api.upsertExpensesRemote(pin, [typed], [conflict.id]);
    await local.putExpenseLocal({
      ...typed,
      version: res.updatedVersions[typed.id] ?? conflict.serverVersion + 1,
      syncStatus: 'synced',
    });
  } else if (conflict.entityType === 'tireSet' && localRec) {
    const typed = localRec as TireSet;
    const res = await api.upsertTiresRemote(pin, {
      tireSets: [typed],
      forceOverwriteIds: [conflict.id],
    });
    await local.putTireSetLocal({
      ...typed,
      version: res.updatedSetVersions[typed.id] ?? conflict.serverVersion + 1,
      syncStatus: 'synced',
    });
  } else if (conflict.entityType === 'tireEvent' && localRec) {
    const typed = localRec as TireEvent;
    const res = await api.upsertTiresRemote(pin, {
      tireEvents: [typed],
      forceOverwriteIds: [conflict.id],
    });
    await local.putTireEventLocal({
      ...typed,
      version: res.updatedEventVersions[typed.id] ?? conflict.serverVersion + 1,
      syncStatus: 'synced',
    });
  } else if (conflict.entityType === 'maintenancePlan' && localRec) {
    const typed = localRec as MaintenancePlanItem;
    const res = await api.upsertMaintenancePlansRemote(pin, [typed], [conflict.id]);
    await local.putMaintenancePlanLocal({
      ...typed,
      version: res.updatedVersions[typed.id] ?? conflict.serverVersion + 1,
      syncStatus: 'synced',
    });
  } else if (conflict.entityType === 'vehicleIssue' && localRec) {
    const typed = localRec as VehicleIssue;
    const res = await api.upsertVehicleIssuesRemote(pin, [typed], [conflict.id]);
    await local.putVehicleIssueLocal({
      ...typed,
      version: res.updatedVersions[typed.id] ?? conflict.serverVersion + 1,
      syncStatus: 'synced',
    });
  } else if (conflict.entityType === 'checklistTemplate' && localRec) {
    const typed = localRec as ChecklistTemplate;
    const res = await api.upsertChecklistsRemote(pin, {
      templates: [typed],
      forceOverwriteIds: [conflict.id],
    });
    await local.putChecklistTemplateLocal({
      ...typed,
      version: res.updatedTemplateVersions[typed.id] ?? conflict.serverVersion + 1,
      syncStatus: 'synced',
    });
  } else if (conflict.entityType === 'checklistRun' && localRec) {
    const typed = localRec as ChecklistRun;
    const res = await api.upsertChecklistsRemote(pin, {
      runs: [typed],
      forceOverwriteIds: [conflict.id],
    });
    await local.putChecklistRunLocal({
      ...typed,
      version: res.updatedRunVersions[typed.id] ?? conflict.serverVersion + 1,
      syncStatus: 'synced',
    });
  } else if (conflict.entityType === 'wearItem' && localRec && api.syncBatchRemote) {
    const typed = localRec as WearItem;
    const res = await api.syncBatchRemote(pin, {
      includeDeltas: false,
      changes: { wearItems: [typed] },
      forceOverwriteIds: { wearItems: [conflict.id] },
    });
    await local.putWearItemLocal({
      ...typed,
      version: res.updatedVersions.wearItems[typed.id] ?? conflict.serverVersion + 1,
      syncStatus: 'synced',
    });
  } else if (conflict.entityType === 'partInventory' && localRec && api.syncBatchRemote) {
    const typed = localRec as PartInventoryItem;
    const res = await api.syncBatchRemote(pin, {
      includeDeltas: false,
      changes: { partsInventory: [typed] },
      forceOverwriteIds: { partsInventory: [conflict.id] },
    });
    await local.putPartInventoryLocal({
      ...typed,
      version: res.updatedVersions.partsInventory[typed.id] ?? conflict.serverVersion + 1,
      syncStatus: 'synced',
    });
  }

  const snapshot = await loadHydratedLocalSnapshot(local);
  return {
    resolved: true,
    message: 'Saved your local version to the server.',
    variant: 'success',
    snapshot,
  };
}
