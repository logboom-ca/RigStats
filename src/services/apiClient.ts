import type {
  Attachment,
  AttachmentEntityType,
  ChecklistRun,
  ChecklistTemplate,
  Expense,
  MaintenancePlanItem,
  RemoteFetchResult,
  RemoteUpsertResult,
  ScannedReceiptData,
  SyncConflict,
  TireEvent,
  TireSet,
  Trip,
  Vehicle,
  VehicleIssue,
} from '../types';

export class ApiError extends Error {
  status: number;
  conflicts?: SyncConflict[];
  constructor(message: string, status: number, conflicts?: SyncConflict[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.conflicts = conflicts;
  }
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // non-json response
  }
  if (!res.ok) {
    const msg =
      (body && typeof body.error === 'string' && body.error) ||
      `Request failed with status ${res.status}`;
    const conflicts =
      body && Array.isArray(body.conflicts) ? (body.conflicts as SyncConflict[]) : undefined;
    throw new ApiError(msg, res.status, conflicts);
  }
  return (body ?? {}) as T;
}

/**
 * Parses upsert responses that may legitimately return HTTP 200 or HTTP 409 Conflict
 * when one or more rows have a stale optimistic-concurrency `version`.
 */
async function parseUpsertResponse(res: Response): Promise<RemoteUpsertResult> {
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // non-json
  }
  if (!res.ok && res.status !== 409) {
    const msg =
      (body && typeof body.error === 'string' && body.error) ||
      `Request failed with status ${res.status}`;
    throw new ApiError(msg, res.status);
  }
  return {
    syncedIds: Array.isArray(body?.syncedIds) ? (body!.syncedIds as string[]) : [],
    updatedVersions:
      body?.updatedVersions && typeof body.updatedVersions === 'object'
        ? (body.updatedVersions as Record<string, number>)
        : {},
    conflicts: Array.isArray(body?.conflicts) ? (body!.conflicts as SyncConflict[]) : [],
  };
}

function pinHeaders(pin: string, extra?: Record<string, string>): HeadersInit {
  return {
    'X-Household-Pin': pin.trim(),
    ...(extra || {}),
  };
}

export interface VerifiedHouseholdInfo {
  householdId: string;
  householdName: string;
  defaultCurrency?: 'CAD' | 'USD';
  distanceUnit?: 'km' | 'mi';
  volumeUnit?: 'L' | 'gal';
}

export async function verifyHouseholdPin(pin: string): Promise<VerifiedHouseholdInfo> {
  const res = await fetch('/api/auth/verify', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  return parseJsonOrThrow<VerifiedHouseholdInfo>(res);
}

export async function updateHouseholdPreferencesRemote(
  pin: string,
  prefs: {
    defaultCurrency?: 'CAD' | 'USD';
    distanceUnit?: 'km' | 'mi';
    volumeUnit?: 'L' | 'gal';
  }
): Promise<VerifiedHouseholdInfo> {
  const res = await fetch('/api/auth/verify', {
    method: 'PATCH',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(prefs),
  });
  return parseJsonOrThrow<VerifiedHouseholdInfo>(res);
}

export async function checkLocalBootstrapStatus(): Promise<{
  supported: boolean;
  hasHouseholds: boolean;
}> {
  try {
    const res = await fetch('/api/auth/bootstrap-status', { method: 'GET' });
    if (!res.ok) return { supported: false, hasHouseholds: true };
    const data = (await res.json()) as { supported?: boolean; hasHouseholds?: boolean };
    return {
      supported: Boolean(data.supported),
      hasHouseholds: Boolean(data.hasHouseholds),
    };
  } catch {
    return { supported: false, hasHouseholds: true };
  }
}

export async function createLocalPreviewHousehold(
  householdName: string,
  pin: string
): Promise<{ householdId: string; householdName: string }> {
  const res = await fetch('/api/auth/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ householdName, pin }),
  });
  return parseJsonOrThrow<{ householdId: string; householdName: string }>(res);
}

// --- Vehicles (Motorized Vehicles & Trailers) ---
export async function fetchVehiclesRemote(pin: string): Promise<RemoteFetchResult<Vehicle>> {
  const res = await fetch('/api/vehicles', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{ records?: Vehicle[]; deletedIds?: string[] }>(res);
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
  };
}

export async function upsertVehiclesRemote(
  pin: string,
  records: Vehicle[],
  forceOverwriteIds?: string[]
): Promise<RemoteUpsertResult> {
  if (records.length === 0) return { syncedIds: [], updatedVersions: {}, conflicts: [] };
  const res = await fetch('/api/vehicles', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records, forceOverwriteIds }),
  });
  return parseUpsertResponse(res);
}

export async function deleteVehicleRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/vehicles?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- Trips ---
export async function fetchTripsRemote(pin: string): Promise<RemoteFetchResult<Trip>> {
  const res = await fetch('/api/trips', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{ records?: Trip[]; deletedIds?: string[] }>(res);
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
  };
}

export async function upsertTripsRemote(
  pin: string,
  records: Trip[],
  forceOverwriteIds?: string[]
): Promise<RemoteUpsertResult> {
  if (records.length === 0) return { syncedIds: [], updatedVersions: {}, conflicts: [] };
  const res = await fetch('/api/trips', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records, forceOverwriteIds }),
  });
  return parseUpsertResponse(res);
}

export async function deleteTripRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/trips?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- Expenses (joined with fuel_details) ---
export async function fetchExpensesRemote(pin: string): Promise<RemoteFetchResult<Expense>> {
  const res = await fetch('/api/expenses', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{ records?: Expense[]; deletedIds?: string[] }>(res);
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
  };
}

export async function upsertExpensesRemote(
  pin: string,
  records: Expense[],
  forceOverwriteIds?: string[]
): Promise<RemoteUpsertResult> {
  if (records.length === 0) return { syncedIds: [], updatedVersions: {}, conflicts: [] };
  const res = await fetch('/api/expenses', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records, forceOverwriteIds }),
  });
  return parseUpsertResponse(res);
}

export async function deleteExpenseRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/expenses?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- Tires (Sets & Mount/Remove/Rotation Events) ---
export async function fetchTiresRemote(pin: string): Promise<{
  tireSets: TireSet[];
  tireEvents: TireEvent[];
  deletedTireSetIds: string[];
  deletedTireEventIds: string[];
}> {
  const res = await fetch('/api/tires', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    tireSets?: TireSet[];
    tireEvents?: TireEvent[];
    deletedTireSetIds?: string[];
    deletedTireEventIds?: string[];
  }>(res);
  return {
    tireSets: Array.isArray(data.tireSets) ? data.tireSets : [],
    tireEvents: Array.isArray(data.tireEvents) ? data.tireEvents : [],
    deletedTireSetIds: Array.isArray(data.deletedTireSetIds) ? data.deletedTireSetIds : [],
    deletedTireEventIds: Array.isArray(data.deletedTireEventIds) ? data.deletedTireEventIds : [],
  };
}

export async function upsertTiresRemote(
  pin: string,
  payload: { tireSets?: TireSet[]; tireEvents?: TireEvent[]; forceOverwriteIds?: string[] }
): Promise<{
  syncedSetIds: string[];
  syncedEventIds: string[];
  updatedSetVersions: Record<string, number>;
  updatedEventVersions: Record<string, number>;
  conflicts: SyncConflict[];
}> {
  const sets = payload.tireSets || [];
  const events = payload.tireEvents || [];
  if (sets.length === 0 && events.length === 0) {
    return {
      syncedSetIds: [],
      syncedEventIds: [],
      updatedSetVersions: {},
      updatedEventVersions: {},
      conflicts: [],
    };
  }
  const res = await fetch('/api/tires', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      tireSets: sets,
      tireEvents: events,
      forceOverwriteIds: payload.forceOverwriteIds,
    }),
  });
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // non-json
  }
  if (!res.ok && res.status !== 409) {
    const msg =
      (body && typeof body.error === 'string' && body.error) ||
      `Request failed with status ${res.status}`;
    throw new ApiError(msg, res.status);
  }
  return {
    syncedSetIds: Array.isArray(body?.syncedSetIds) ? (body!.syncedSetIds as string[]) : [],
    syncedEventIds: Array.isArray(body?.syncedEventIds) ? (body!.syncedEventIds as string[]) : [],
    updatedSetVersions:
      body?.updatedSetVersions && typeof body.updatedSetVersions === 'object'
        ? (body.updatedSetVersions as Record<string, number>)
        : {},
    updatedEventVersions:
      body?.updatedEventVersions && typeof body.updatedEventVersions === 'object'
        ? (body.updatedEventVersions as Record<string, number>)
        : {},
    conflicts: Array.isArray(body?.conflicts) ? (body!.conflicts as SyncConflict[]) : [],
  };
}

export async function deleteTireSetRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/tires?kind=set&id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

export async function deleteTireEventRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/tires?kind=event&id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- Manufacturer Maintenance Plans ---
export async function fetchMaintenancePlansRemote(
  pin: string
): Promise<RemoteFetchResult<MaintenancePlanItem>> {
  const res = await fetch('/api/maintenance-plans', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    records?: MaintenancePlanItem[];
    deletedIds?: string[];
  }>(res);
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
  };
}

export async function upsertMaintenancePlansRemote(
  pin: string,
  records: MaintenancePlanItem[],
  forceOverwriteIds?: string[]
): Promise<RemoteUpsertResult> {
  if (records.length === 0) return { syncedIds: [], updatedVersions: {}, conflicts: [] };
  const res = await fetch('/api/maintenance-plans', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records, forceOverwriteIds }),
  });
  return parseUpsertResponse(res);
}

export async function deleteMaintenancePlanRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/maintenance-plans?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- Vehicle & Trailer Issues / Snag Tracking ---
export async function fetchVehicleIssuesRemote(
  pin: string
): Promise<RemoteFetchResult<VehicleIssue>> {
  const res = await fetch('/api/issues', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    records?: VehicleIssue[];
    deletedIds?: string[];
  }>(res);
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
  };
}

export async function upsertVehicleIssuesRemote(
  pin: string,
  records: VehicleIssue[],
  forceOverwriteIds?: string[]
): Promise<RemoteUpsertResult> {
  if (records.length === 0) return { syncedIds: [], updatedVersions: {}, conflicts: [] };
  const res = await fetch('/api/issues', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records, forceOverwriteIds }),
  });
  return parseUpsertResponse(res);
}

export async function deleteVehicleIssueRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/issues?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- Inspection Checklists & Seasonal Reports ---
export async function fetchChecklistsRemote(pin: string): Promise<{
  templates: ChecklistTemplate[];
  runs: ChecklistRun[];
  deletedTemplateIds: string[];
  deletedRunIds: string[];
}> {
  const res = await fetch('/api/checklists', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    templates?: ChecklistTemplate[];
    runs?: ChecklistRun[];
    deletedTemplateIds?: string[];
    deletedRunIds?: string[];
  }>(res);
  return {
    templates: Array.isArray(data.templates) ? data.templates : [],
    runs: Array.isArray(data.runs) ? data.runs : [],
    deletedTemplateIds: Array.isArray(data.deletedTemplateIds) ? data.deletedTemplateIds : [],
    deletedRunIds: Array.isArray(data.deletedRunIds) ? data.deletedRunIds : [],
  };
}

export async function upsertChecklistsRemote(
  pin: string,
  payload: {
    templates?: ChecklistTemplate[];
    runs?: ChecklistRun[];
    forceOverwriteIds?: string[];
  }
): Promise<{
  syncedTemplateIds: string[];
  syncedRunIds: string[];
  updatedTemplateVersions: Record<string, number>;
  updatedRunVersions: Record<string, number>;
  conflicts: SyncConflict[];
}> {
  const templates = payload.templates || [];
  const runs = payload.runs || [];
  if (templates.length === 0 && runs.length === 0) {
    return {
      syncedTemplateIds: [],
      syncedRunIds: [],
      updatedTemplateVersions: {},
      updatedRunVersions: {},
      conflicts: [],
    };
  }
  const res = await fetch('/api/checklists', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      templates,
      runs,
      forceOverwriteIds: payload.forceOverwriteIds,
    }),
  });
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // non-json
  }
  if (!res.ok && res.status !== 409) {
    const msg =
      (body && typeof body.error === 'string' && body.error) ||
      `Request failed with status ${res.status}`;
    throw new ApiError(msg, res.status);
  }
  return {
    syncedTemplateIds: Array.isArray(body?.syncedTemplateIds)
      ? (body!.syncedTemplateIds as string[])
      : [],
    syncedRunIds: Array.isArray(body?.syncedRunIds) ? (body!.syncedRunIds as string[]) : [],
    updatedTemplateVersions:
      body?.updatedTemplateVersions && typeof body.updatedTemplateVersions === 'object'
        ? (body.updatedTemplateVersions as Record<string, number>)
        : {},
    updatedRunVersions:
      body?.updatedRunVersions && typeof body.updatedRunVersions === 'object'
        ? (body.updatedRunVersions as Record<string, number>)
        : {},
    conflicts: Array.isArray(body?.conflicts) ? (body!.conflicts as SyncConflict[]) : [],
  };
}

export async function deleteChecklistRemote(
  pin: string,
  kind: 'template' | 'run',
  id: string
): Promise<void> {
  const res = await fetch(`/api/checklists?kind=${kind}&id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- AI Receipt Scanning & Polymorphic R2 Attachments ---
export async function scanReceiptRemote(
  pin: string,
  file: File
): Promise<ScannedReceiptData> {
  const form = new FormData();
  form.append('file', file, file.name);
  const res = await fetch('/api/scan-receipt', {
    method: 'POST',
    headers: pinHeaders(pin),
    body: form,
  });
  const data = await parseJsonOrThrow<{ extracted: ScannedReceiptData }>(res);
  return data.extracted;
}

export async function fetchAttachmentsRemote(
  pin: string,
  filter?: { entityType?: AttachmentEntityType; entityId?: string }
): Promise<RemoteFetchResult<Attachment>> {
  const params = new URLSearchParams({ list: '1' });
  if (filter?.entityType) params.set('entityType', filter.entityType);
  if (filter?.entityId) params.set('entityId', filter.entityId);
  const res = await fetch(`/api/receipts?${params.toString()}`, {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{ records?: Attachment[]; deletedIds?: string[] }>(res);
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
  };
}

export async function uploadAttachmentRemote(
  pin: string,
  entityType: AttachmentEntityType,
  entityId: string,
  file: Blob,
  fileName: string,
  date?: string,
  attachmentId?: string
): Promise<Attachment> {
  const form = new FormData();
  form.append('file', file, fileName);
  form.append('entityType', entityType);
  form.append('entityId', entityId);
  if (date) form.append('date', date);
  if (attachmentId) form.append('attachmentId', attachmentId);

  const res = await fetch('/api/receipts', {
    method: 'POST',
    headers: pinHeaders(pin),
    body: form,
  });
  const data = await parseJsonOrThrow<{ attachment: Attachment }>(res);
  return data.attachment;
}

export async function fetchAttachmentBlobRemote(
  pin: string,
  attachmentId: string
): Promise<{ blob: Blob; contentType: string }> {
  const res = await fetch(`/api/receipts?attachmentId=${encodeURIComponent(attachmentId)}`, {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  if (!res.ok) {
    await parseJsonOrThrow(res);
  }
  const blob = await res.blob();
  const contentType = res.headers.get('Content-Type') || blob.type || 'application/octet-stream';
  return { blob, contentType };
}

export async function deleteAttachmentRemote(pin: string, attachmentId: string): Promise<void> {
  const res = await fetch(`/api/receipts?id=${encodeURIComponent(attachmentId)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// Legacy single-receipt wrappers routed through polymorphic /api/receipts
export async function uploadReceiptRemote(
  pin: string,
  expenseId: string,
  file: Blob,
  fileName: string,
  date?: string
): Promise<{ receiptKey: string; receiptMimeType: string; attachment?: Attachment }> {
  const att = await uploadAttachmentRemote(pin, 'expense', expenseId, file, fileName, date);
  return {
    receiptKey: att.r2Key,
    receiptMimeType: att.mimeType,
    attachment: att,
  };
}

export async function fetchReceiptRemote(
  pin: string,
  expenseId: string
): Promise<{ blob: Blob; contentType: string }> {
  const res = await fetch(`/api/receipts?expenseId=${encodeURIComponent(expenseId)}`, {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  if (!res.ok) {
    await parseJsonOrThrow(res);
  }
  const blob = await res.blob();
  const contentType = res.headers.get('Content-Type') || blob.type || 'application/octet-stream';
  return { blob, contentType };
}
