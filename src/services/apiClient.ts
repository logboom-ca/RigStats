import type {
  Attachment,
  AttachmentEntityType,
  ChecklistRun,
  ChecklistTemplate,
  Expense,
  MaintenancePlanItem,
  PartInventoryItem,
  RemoteFetchResult,
  RemoteUpsertResult,
  ScannedReceiptData,
  SyncConflict,
  TireEvent,
  TireSet,
  Trip,
  Vehicle,
  VehicleIssue,
  WearItem,
} from '../types';

export interface ApiErrorOptions {
  conflicts?: SyncConflict[];
  retryAfter?: number;
  code?: string;
  hint?: string;
  endpoint?: string;
}

export class ApiError extends Error {
  status: number;
  conflicts?: SyncConflict[];
  retryAfter?: number;
  code?: string;
  hint?: string;
  endpoint?: string;
  constructor(
    message: string,
    status: number,
    conflictsOrOptions?: SyncConflict[] | ApiErrorOptions,
    retryAfter?: number
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    if (Array.isArray(conflictsOrOptions)) {
      this.conflicts = conflictsOrOptions;
      this.retryAfter = retryAfter;
    } else if (conflictsOrOptions && typeof conflictsOrOptions === 'object') {
      this.conflicts = conflictsOrOptions.conflicts;
      this.retryAfter = conflictsOrOptions.retryAfter ?? retryAfter;
      this.code = conflictsOrOptions.code;
      this.hint = conflictsOrOptions.hint;
      this.endpoint = conflictsOrOptions.endpoint;
    } else {
      this.retryAfter = retryAfter;
    }
  }
}

export function formatApiErrorMessage(
  err: unknown,
  fallback = 'Unable to sync with household database.'
): string {
  if (err instanceof ApiError) {
    const base = err.message.trim() || fallback;
    const hint = err.hint?.trim();
    if (hint && !base.includes(hint)) {
      return `${base} ${hint}`;
    }
    return base;
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  return fallback;
}

async function readResponsePayload(
  res: Response
): Promise<{ body: Record<string, unknown> | null; rawText: string }> {
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return { body: null, rawText: '' };
  }
  if (!rawText.trim()) return { body: null, rawText };
  try {
    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { body: parsed as Record<string, unknown>, rawText };
    }
  } catch {
    // non-json response (e.g. Cloudflare Error 1101 HTML page)
  }
  return { body: null, rawText };
}

function buildApiError(
  res: Response,
  body: Record<string, unknown> | null,
  rawText: string,
  endpoint?: string
): ApiError {
  const retryAfterHeader = res.headers.get('Retry-After');
  const retryAfter =
    typeof body?.retryAfter === 'number'
      ? body.retryAfter
      : retryAfterHeader && Number.isFinite(Number(retryAfterHeader))
      ? Number(retryAfterHeader)
      : undefined;
  const conflicts =
    body && Array.isArray(body.conflicts) ? (body.conflicts as SyncConflict[]) : undefined;
  const resolvedEndpoint =
    (body && typeof body.endpoint === 'string' && body.endpoint.trim()) || endpoint;
  let code = body && typeof body.code === 'string' && body.code.trim() ? body.code.trim() : undefined;
  let hint = body && typeof body.hint === 'string' && body.hint.trim() ? body.hint.trim() : undefined;

  let msg: string;
  if (body && typeof body.error === 'string' && body.error.trim()) {
    msg = body.error.trim();
  } else if (/error\s*1101|worker threw exception/i.test(rawText)) {
    const target = resolvedEndpoint ? ` on ${resolvedEndpoint}` : '';
    msg = `Server function failed${target} (Cloudflare Error 1101 / HTTP ${res.status}).`;
    code = code || 'WORKER_EXCEPTION';
    hint =
      hint ||
      'Check Cloudflare Pages Function bindings and verify remote D1 migrations are applied.';
  } else if (res.status === 503) {
    const target = resolvedEndpoint ? ` (${resolvedEndpoint})` : '';
    msg = `Database service temporarily unavailable${target} (HTTP 503).`;
  } else {
    const target = resolvedEndpoint ? ` to ${resolvedEndpoint}` : '';
    msg = `Request${target} failed with status ${res.status}.`;
  }

  return new ApiError(msg, res.status, {
    conflicts,
    retryAfter,
    code,
    hint,
    endpoint: resolvedEndpoint,
  });
}

async function parseJsonOrThrow<T>(res: Response, endpoint?: string): Promise<T> {
  const { body, rawText } = await readResponsePayload(res);
  if (!res.ok) {
    throw buildApiError(res, body, rawText, endpoint);
  }
  return (body ?? {}) as T;
}

/**
 * Parses upsert responses that may legitimately return HTTP 200 or HTTP 409 Conflict
 * when one or more rows have a stale optimistic-concurrency `version`.
 */
async function parseUpsertResponse(res: Response, endpoint?: string): Promise<RemoteUpsertResult> {
  const { body, rawText } = await readResponsePayload(res);
  if (!res.ok && res.status !== 409) {
    throw buildApiError(res, body, rawText, endpoint);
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

/**
 * Builds request headers. When an HttpOnly session cookie is active (`pin` is empty),
 * omits `X-Household-Pin` completely so the raw PIN is never transmitted on routine API calls.
 */
function authHeaders(pin?: string, extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = { ...(extra || {}) };
  const trimmed = (pin || '').trim();
  if (trimmed) {
    headers['X-Household-Pin'] = trimmed;
  }
  return headers;
}

function appendUpdatedAfter(path: string, updatedAfter?: string): string {
  if (!updatedAfter || !updatedAfter.trim()) return path;
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}updatedAfter=${encodeURIComponent(updatedAfter.trim())}`;
}

export interface VerifiedHouseholdInfo {
  householdId: string;
  householdName: string;
  driverName?: string;
  defaultCurrency?: 'CAD' | 'USD';
  distanceUnit?: 'km' | 'mi';
  volumeUnit?: 'L' | 'gal';
  sessionActive?: boolean;
}

/**
 * Authenticates via POST /api/auth/verify when a PIN is provided (issuing an HttpOnly
 * signed session cookie and transparently upgrading legacy SHA-256 hashes to PBKDF2),
 * or validates the active HttpOnly session cookie via GET /api/auth/verify when omitted.
 */
export async function verifyHouseholdPin(
  pin?: string,
  driverName?: string
): Promise<VerifiedHouseholdInfo> {
  const trimmed = (pin || '').trim();
  const trimmedDriver = (driverName || '').trim().slice(0, 80);
  if (trimmed) {
    const res = await fetch('/api/auth/verify', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pin: trimmed,
        ...(trimmedDriver ? { driverName: trimmedDriver } : {}),
      }),
    });
    return parseJsonOrThrow<VerifiedHouseholdInfo>(res, '/api/auth/verify');
  }

  const res = await fetch('/api/auth/verify', {
    method: 'GET',
    credentials: 'include',
  });
  return parseJsonOrThrow<VerifiedHouseholdInfo>(res, '/api/auth/verify');
}

export async function logoutHouseholdSession(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
  });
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
    credentials: 'include',
    headers: authHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(prefs),
  });
  return parseJsonOrThrow<VerifiedHouseholdInfo>(res, '/api/auth/verify');
}

export async function checkLocalBootstrapStatus(): Promise<{
  supported: boolean;
  hasHouseholds: boolean;
}> {
  try {
    const res = await fetch('/api/auth/bootstrap-status', {
      method: 'GET',
      credentials: 'include',
    });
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
): Promise<{ householdId: string; householdName: string; sessionActive?: boolean }> {
  const res = await fetch('/api/auth/bootstrap', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ householdName, pin }),
  });
  return parseJsonOrThrow<{ householdId: string; householdName: string; sessionActive?: boolean }>(
    res,
    '/api/auth/bootstrap'
  );
}

// --- Vehicles (Motorized Vehicles & Trailers) ---
export async function fetchVehiclesRemote(
  pin: string,
  updatedAfter?: string
): Promise<RemoteFetchResult<Vehicle> & { serverTime?: string }> {
  const res = await fetch(appendUpdatedAfter('/api/vehicles', updatedAfter), {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    records?: Vehicle[];
    deletedIds?: string[];
    serverTime?: string;
  }>(res, '/api/vehicles');
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
    serverTime: typeof data.serverTime === 'string' ? data.serverTime : undefined,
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
    credentials: 'include',
    headers: authHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records, forceOverwriteIds }),
  });
  return parseUpsertResponse(res, '/api/vehicles');
}

export async function deleteVehicleRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/vehicles?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  await parseJsonOrThrow(res, '/api/vehicles');
}

// --- Trips ---
export async function fetchTripsRemote(
  pin: string,
  updatedAfter?: string
): Promise<RemoteFetchResult<Trip> & { serverTime?: string }> {
  const res = await fetch(appendUpdatedAfter('/api/trips', updatedAfter), {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    records?: Trip[];
    deletedIds?: string[];
    serverTime?: string;
  }>(res, '/api/trips');
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
    serverTime: typeof data.serverTime === 'string' ? data.serverTime : undefined,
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
    credentials: 'include',
    headers: authHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records, forceOverwriteIds }),
  });
  return parseUpsertResponse(res, '/api/trips');
}

export async function deleteTripRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/trips?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  await parseJsonOrThrow(res, '/api/trips');
}

// --- Expenses (joined with fuel_entries) ---
export async function fetchExpensesRemote(
  pin: string,
  updatedAfter?: string
): Promise<RemoteFetchResult<Expense> & { serverTime?: string }> {
  const res = await fetch(appendUpdatedAfter('/api/expenses', updatedAfter), {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    records?: Expense[];
    deletedIds?: string[];
    serverTime?: string;
  }>(res, '/api/expenses');
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
    serverTime: typeof data.serverTime === 'string' ? data.serverTime : undefined,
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
    credentials: 'include',
    headers: authHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records, forceOverwriteIds }),
  });
  return parseUpsertResponse(res, '/api/expenses');
}

export async function deleteExpenseRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/expenses?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  await parseJsonOrThrow(res, '/api/expenses');
}

// --- Tires (Sets & Mount/Remove/Rotation Events) ---
export async function fetchTiresRemote(
  pin: string,
  updatedAfter?: string
): Promise<{
  tireSets: TireSet[];
  tireEvents: TireEvent[];
  deletedTireSetIds: string[];
  deletedTireEventIds: string[];
  serverTime?: string;
}> {
  const res = await fetch(appendUpdatedAfter('/api/tires', updatedAfter), {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    tireSets?: TireSet[];
    tireEvents?: TireEvent[];
    deletedTireSetIds?: string[];
    deletedTireEventIds?: string[];
    serverTime?: string;
  }>(res, '/api/tires');
  return {
    tireSets: Array.isArray(data.tireSets) ? data.tireSets : [],
    tireEvents: Array.isArray(data.tireEvents) ? data.tireEvents : [],
    deletedTireSetIds: Array.isArray(data.deletedTireSetIds) ? data.deletedTireSetIds : [],
    deletedTireEventIds: Array.isArray(data.deletedTireEventIds) ? data.deletedTireEventIds : [],
    serverTime: typeof data.serverTime === 'string' ? data.serverTime : undefined,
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
    credentials: 'include',
    headers: authHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      tireSets: sets,
      tireEvents: events,
      forceOverwriteIds: payload.forceOverwriteIds,
    }),
  });
  const { body, rawText } = await readResponsePayload(res);
  if (!res.ok && res.status !== 409) {
    throw buildApiError(res, body, rawText, '/api/tires');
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
    credentials: 'include',
    headers: authHeaders(pin),
  });
  await parseJsonOrThrow(res, '/api/tires');
}

export async function deleteTireEventRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/tires?kind=event&id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  await parseJsonOrThrow(res, '/api/tires');
}

// --- Manufacturer Maintenance Plans ---
export async function fetchMaintenancePlansRemote(
  pin: string,
  updatedAfter?: string
): Promise<RemoteFetchResult<MaintenancePlanItem> & { serverTime?: string }> {
  const res = await fetch(appendUpdatedAfter('/api/maintenance-plans', updatedAfter), {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    records?: MaintenancePlanItem[];
    deletedIds?: string[];
    serverTime?: string;
  }>(res, '/api/maintenance-plans');
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
    serverTime: typeof data.serverTime === 'string' ? data.serverTime : undefined,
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
    credentials: 'include',
    headers: authHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records, forceOverwriteIds }),
  });
  return parseUpsertResponse(res, '/api/maintenance-plans');
}

export async function deleteMaintenancePlanRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/maintenance-plans?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  await parseJsonOrThrow(res, '/api/maintenance-plans');
}

// --- Vehicle & Trailer Issues / Snag Tracking ---
export async function fetchVehicleIssuesRemote(
  pin: string,
  updatedAfter?: string
): Promise<RemoteFetchResult<VehicleIssue> & { serverTime?: string }> {
  const res = await fetch(appendUpdatedAfter('/api/issues', updatedAfter), {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    records?: VehicleIssue[];
    deletedIds?: string[];
    serverTime?: string;
  }>(res, '/api/issues');
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
    serverTime: typeof data.serverTime === 'string' ? data.serverTime : undefined,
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
    credentials: 'include',
    headers: authHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records, forceOverwriteIds }),
  });
  return parseUpsertResponse(res, '/api/issues');
}

export async function deleteVehicleIssueRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/issues?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  await parseJsonOrThrow(res, '/api/issues');
}

// --- Inspection Checklists & Seasonal Reports ---
export async function fetchChecklistsRemote(
  pin: string,
  updatedAfter?: string
): Promise<{
  templates: ChecklistTemplate[];
  runs: ChecklistRun[];
  deletedTemplateIds: string[];
  deletedRunIds: string[];
  serverTime?: string;
}> {
  const res = await fetch(appendUpdatedAfter('/api/checklists', updatedAfter), {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    templates?: ChecklistTemplate[];
    runs?: ChecklistRun[];
    deletedTemplateIds?: string[];
    deletedRunIds?: string[];
    serverTime?: string;
  }>(res, '/api/checklists');
  return {
    templates: Array.isArray(data.templates) ? data.templates : [],
    runs: Array.isArray(data.runs) ? data.runs : [],
    deletedTemplateIds: Array.isArray(data.deletedTemplateIds) ? data.deletedTemplateIds : [],
    deletedRunIds: Array.isArray(data.deletedRunIds) ? data.deletedRunIds : [],
    serverTime: typeof data.serverTime === 'string' ? data.serverTime : undefined,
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
    credentials: 'include',
    headers: authHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      templates,
      runs,
      forceOverwriteIds: payload.forceOverwriteIds,
    }),
  });
  const { body, rawText } = await readResponsePayload(res);
  if (!res.ok && res.status !== 409) {
    throw buildApiError(res, body, rawText, '/api/checklists');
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
    credentials: 'include',
    headers: authHeaders(pin),
  });
  await parseJsonOrThrow(res, '/api/checklists');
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
    credentials: 'include',
    headers: authHeaders(pin),
    body: form,
  });
  const data = await parseJsonOrThrow<{ extracted: ScannedReceiptData }>(res, '/api/scan-receipt');
  return data.extracted;
}

export async function fetchAttachmentsRemote(
  pin: string,
  filter?: { entityType?: AttachmentEntityType; entityId?: string; updatedAfter?: string }
): Promise<RemoteFetchResult<Attachment> & { serverTime?: string }> {
  const params = new URLSearchParams({ list: '1' });
  if (filter?.entityType) params.set('entityType', filter.entityType);
  if (filter?.entityId) params.set('entityId', filter.entityId);
  if (filter?.updatedAfter) params.set('updatedAfter', filter.updatedAfter);
  const res = await fetch(`/api/receipts?${params.toString()}`, {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  const data = await parseJsonOrThrow<{
    records?: Attachment[];
    deletedIds?: string[];
    serverTime?: string;
  }>(res, '/api/receipts');
  return {
    records: Array.isArray(data.records) ? data.records : [],
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
    serverTime: typeof data.serverTime === 'string' ? data.serverTime : undefined,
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
    credentials: 'include',
    headers: authHeaders(pin),
    body: form,
  });
  const data = await parseJsonOrThrow<{ attachment: Attachment }>(res, '/api/receipts');
  return data.attachment;
}

export async function fetchAttachmentBlobRemote(
  pin: string,
  attachmentId: string
): Promise<{ blob: Blob; contentType: string }> {
  const res = await fetch(`/api/receipts?attachmentId=${encodeURIComponent(attachmentId)}`, {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  if (!res.ok) {
    await parseJsonOrThrow(res, '/api/receipts');
  }
  const blob = await res.blob();
  const contentType = res.headers.get('Content-Type') || blob.type || 'application/octet-stream';
  return { blob, contentType };
}

export async function deleteAttachmentRemote(pin: string, attachmentId: string): Promise<void> {
  const res = await fetch(`/api/receipts?id=${encodeURIComponent(attachmentId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(pin),
  });
  await parseJsonOrThrow(res, '/api/receipts');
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
    credentials: 'include',
    headers: authHeaders(pin),
  });
  if (!res.ok) {
    await parseJsonOrThrow(res, '/api/receipts');
  }
  const blob = await res.blob();
  const contentType = res.headers.get('Content-Type') || blob.type || 'application/octet-stream';
  return { blob, contentType };
}

// --- Atomic Batch Sync (POST /api/sync) ---
export type SyncBatchBucketKey =
  | 'vehicles'
  | 'trips'
  | 'expenses'
  | 'maintenancePlans'
  | 'tireSets'
  | 'tireEvents'
  | 'checklistTemplates'
  | 'checklistRuns'
  | 'vehicleIssues'
  | 'wearItems'
  | 'partsInventory';

export interface SyncBatchPayload {
  updatedAfter?: string;
  includeDeltas?: boolean;
  changes?: {
    vehicles?: Vehicle[];
    trips?: Trip[];
    expenses?: Expense[];
    maintenancePlans?: MaintenancePlanItem[];
    tireSets?: TireSet[];
    tireEvents?: TireEvent[];
    checklistTemplates?: ChecklistTemplate[];
    checklistRuns?: ChecklistRun[];
    vehicleIssues?: VehicleIssue[];
    wearItems?: WearItem[];
    partsInventory?: PartInventoryItem[];
  };
  deletes?: Partial<Record<SyncBatchBucketKey | 'attachments', string[]>>;
  forceOverwriteIds?: Partial<Record<SyncBatchBucketKey, string[]>>;
}

export interface SyncBatchDeltas {
  vehicles: RemoteFetchResult<Vehicle>;
  trips: RemoteFetchResult<Trip>;
  expenses: RemoteFetchResult<Expense>;
  maintenancePlans: RemoteFetchResult<MaintenancePlanItem>;
  tireSets: RemoteFetchResult<TireSet>;
  tireEvents: RemoteFetchResult<TireEvent>;
  checklistTemplates: RemoteFetchResult<ChecklistTemplate>;
  checklistRuns: RemoteFetchResult<ChecklistRun>;
  vehicleIssues: RemoteFetchResult<VehicleIssue>;
  wearItems: RemoteFetchResult<WearItem>;
  partsInventory: RemoteFetchResult<PartInventoryItem>;
  attachments: RemoteFetchResult<Attachment>;
}

export interface SyncBatchResponse {
  synced: Record<SyncBatchBucketKey, string[]>;
  deleted: Record<SyncBatchBucketKey | 'attachments', string[]>;
  updatedVersions: Record<SyncBatchBucketKey, Record<string, number>>;
  conflicts: SyncConflict[];
  deltas: SyncBatchDeltas | null;
  serverTimestamp: string;
}

function emptyBucketList(): Record<SyncBatchBucketKey, string[]> {
  return {
    vehicles: [],
    trips: [],
    expenses: [],
    maintenancePlans: [],
    tireSets: [],
    tireEvents: [],
    checklistTemplates: [],
    checklistRuns: [],
    vehicleIssues: [],
    wearItems: [],
    partsInventory: [],
  };
}

function emptyVersionMap(): Record<SyncBatchBucketKey, Record<string, number>> {
  return {
    vehicles: {},
    trips: {},
    expenses: {},
    maintenancePlans: {},
    tireSets: {},
    tireEvents: {},
    checklistTemplates: {},
    checklistRuns: {},
    vehicleIssues: {},
    wearItems: {},
    partsInventory: {},
  };
}

function normalizeDeltaSlice<T>(raw: unknown): RemoteFetchResult<T> {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    records: Array.isArray(obj.records) ? (obj.records as T[]) : [],
    deletedIds: Array.isArray(obj.deletedIds) ? (obj.deletedIds as string[]) : [],
  };
}

export async function syncBatchRemote(
  pin: string,
  payload: SyncBatchPayload
): Promise<SyncBatchResponse> {
  const res = await fetch('/api/sync', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const { body, rawText } = await readResponsePayload(res);
  if (!res.ok && res.status !== 409) {
    throw buildApiError(res, body, rawText, '/api/sync');
  }

  const rawSynced =
    body?.synced && typeof body.synced === 'object'
      ? (body.synced as Record<string, unknown>)
      : {};
  const rawDeleted =
    body?.deleted && typeof body.deleted === 'object'
      ? (body.deleted as Record<string, unknown>)
      : {};
  const rawVersions =
    body?.updatedVersions && typeof body.updatedVersions === 'object'
      ? (body.updatedVersions as Record<string, unknown>)
      : {};

  const synced = emptyBucketList();
  const updatedVersions = emptyVersionMap();
  const deleted: Record<SyncBatchBucketKey | 'attachments', string[]> = {
    ...emptyBucketList(),
    attachments: Array.isArray(rawDeleted.attachments)
      ? (rawDeleted.attachments as string[])
      : [],
  };

  for (const key of Object.keys(synced) as SyncBatchBucketKey[]) {
    if (Array.isArray(rawSynced[key])) synced[key] = rawSynced[key] as string[];
    if (Array.isArray(rawDeleted[key])) deleted[key] = rawDeleted[key] as string[];
    if (rawVersions[key] && typeof rawVersions[key] === 'object') {
      updatedVersions[key] = rawVersions[key] as Record<string, number>;
    }
  }

  const rawDeltas =
    body?.deltas && typeof body.deltas === 'object'
      ? (body.deltas as Record<string, unknown>)
      : null;

  const deltas: SyncBatchDeltas | null = rawDeltas
    ? {
        vehicles: normalizeDeltaSlice<Vehicle>(rawDeltas.vehicles),
        trips: normalizeDeltaSlice<Trip>(rawDeltas.trips),
        expenses: normalizeDeltaSlice<Expense>(rawDeltas.expenses),
        maintenancePlans: normalizeDeltaSlice<MaintenancePlanItem>(rawDeltas.maintenancePlans),
        tireSets: normalizeDeltaSlice<TireSet>(rawDeltas.tireSets),
        tireEvents: normalizeDeltaSlice<TireEvent>(rawDeltas.tireEvents),
        checklistTemplates: normalizeDeltaSlice<ChecklistTemplate>(rawDeltas.checklistTemplates),
        checklistRuns: normalizeDeltaSlice<ChecklistRun>(rawDeltas.checklistRuns),
        vehicleIssues: normalizeDeltaSlice<VehicleIssue>(rawDeltas.vehicleIssues),
        wearItems: normalizeDeltaSlice<WearItem>(rawDeltas.wearItems),
        partsInventory: normalizeDeltaSlice<PartInventoryItem>(rawDeltas.partsInventory),
        attachments: normalizeDeltaSlice<Attachment>(rawDeltas.attachments),
      }
    : null;

  return {
    synced,
    deleted,
    updatedVersions,
    conflicts: Array.isArray(body?.conflicts) ? (body.conflicts as SyncConflict[]) : [],
    deltas,
    serverTimestamp:
      typeof body?.serverTimestamp === 'string' && body.serverTimestamp.trim()
        ? body.serverTimestamp.trim()
        : new Date().toISOString(),
  };
}

export interface RemoteRoadRouteLeg {
  distanceKm: number;
  durationMinutes: number;
}

export interface RemoteRoadRouteResponse {
  totalDistanceKm: number;
  totalDurationMinutes: number;
  legs: RemoteRoadRouteLeg[];
  /** Ordered polyline track points in [lat, lng] tuple order. */
  geometry: Array<[number, number]>;
}

/**
 * Fetches an on-demand driving route via the authenticated POST /api/route OSRM proxy.
 */
export async function fetchRoadRouteRemote(
  pin: string,
  coordinates: Array<{ lat: number; lng: number }>,
  signal?: AbortSignal
): Promise<RemoteRoadRouteResponse> {
  const res = await fetch('/api/route', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ coordinates }),
    signal,
  });
  return parseJsonOrThrow<RemoteRoadRouteResponse>(res, '/api/route');
}


