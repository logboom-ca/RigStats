import { isValidId, jsonResponse, parseUpdatedAfterParam, requireHouseholdAuth } from './_auth';
import type { PagesContext, SyncConflictRecord } from './_types';

interface MaintenancePlanRow {
  id: string;
  householdId: string;
  vehicleId: string;
  presetId: string | null;
  title: string;
  subCategory: string;
  intervalKm: number | null;
  intervalMonths: number | null;
  triggerMode: string | null;
  lastDoneOdometer: number | null;
  lastDoneDate: string | null;
  overrideNextDueOdometer: number | null;
  overrideNextDueDate: string | null;
  matchKeywords: string;
  notes: string;
  isEnabled: number;
  sortOrder: number;
  version: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_TRIGGER_MODES = new Set(['distance_only', 'time_only', 'whichever_first']);

function normalizeTriggerMode(
  raw: unknown,
  intervalKm: number | null,
  intervalMonths: number | null
): 'distance_only' | 'time_only' | 'whichever_first' {
  if (typeof raw === 'string' && VALID_TRIGGER_MODES.has(raw)) {
    return raw as 'distance_only' | 'time_only' | 'whichever_first';
  }
  if (intervalMonths === null && intervalKm !== null) return 'distance_only';
  if (intervalKm === null && intervalMonths !== null) return 'time_only';
  return 'whichever_first';
}

function parseOptionalPositiveInt(val: unknown, max: number): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.min(max, Math.round(n));
}

function parseOptionalNonNegInt(val: unknown, max: number): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(max, Math.round(n));
}

function mapMaintenancePlanRow(row: MaintenancePlanRow) {
  const intervalKm =
    row.intervalKm !== null && row.intervalKm !== undefined && Number(row.intervalKm) >= 1
      ? Math.round(Number(row.intervalKm))
      : null;
  const intervalMonths =
    row.intervalMonths !== null &&
    row.intervalMonths !== undefined &&
    Number(row.intervalMonths) >= 1
      ? Math.round(Number(row.intervalMonths))
      : null;
  const triggerMode = normalizeTriggerMode(row.triggerMode, intervalKm, intervalMonths);

  return {
    id: row.id,
    householdId: row.householdId,
    vehicleId: row.vehicleId,
    ...(row.presetId ? { presetId: row.presetId } : {}),
    title: row.title,
    subCategory: row.subCategory || 'Scheduled Service',
    ...(intervalKm !== null ? { intervalKm } : {}),
    ...(intervalMonths !== null ? { intervalMonths } : {}),
    triggerMode,
    ...(row.lastDoneOdometer !== null &&
    row.lastDoneOdometer !== undefined &&
    Number(row.lastDoneOdometer) >= 0
      ? { lastDoneOdometer: Math.round(Number(row.lastDoneOdometer)) }
      : {}),
    ...(row.lastDoneDate && ISO_DATE_RE.test(row.lastDoneDate)
      ? { lastDoneDate: row.lastDoneDate }
      : {}),
    ...(row.overrideNextDueOdometer !== null &&
    row.overrideNextDueOdometer !== undefined &&
    Number(row.overrideNextDueOdometer) >= 1
      ? { overrideNextDueOdometer: Math.round(Number(row.overrideNextDueOdometer)) }
      : {}),
    ...(row.overrideNextDueDate && ISO_DATE_RE.test(row.overrideNextDueDate)
      ? { overrideNextDueDate: row.overrideNextDueDate }
      : {}),
    matchKeywords: row.matchKeywords || '',
    notes: row.notes || '',
    isEnabled: Number(row.isEnabled) !== 0,
    sortOrder: Math.round(Number(row.sortOrder) || 0),
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    syncStatus: 'synced' as const,
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const url = new URL(context.request.url);
  const updatedAfterCheck = parseUpdatedAfterParam(url.searchParams.get('updatedAfter'));
  if (!updatedAfterCheck.valid) {
    return jsonResponse({ error: updatedAfterCheck.error }, 400);
  }

  const serverTime = new Date().toISOString();
  const stmt = updatedAfterCheck.value
    ? context.env.DB.prepare(
        'SELECT * FROM maintenance_plans WHERE householdId = ? AND (updatedAt > ? OR (deletedAt IS NOT NULL AND deletedAt > ?)) ORDER BY sortOrder ASC, title ASC'
      ).bind(auth.household.householdId, updatedAfterCheck.value, updatedAfterCheck.value)
    : context.env.DB.prepare(
        'SELECT * FROM maintenance_plans WHERE householdId = ? ORDER BY sortOrder ASC, title ASC'
      ).bind(auth.household.householdId);

  const { results } = await stmt.all<MaintenancePlanRow>();

  const records = [];
  const deletedIds: string[] = [];

  for (const row of results || []) {
    if (row.deletedAt) deletedIds.push(row.id);
    else records.push(mapMaintenancePlanRow(row));
  }

  return jsonResponse({ records, deletedIds, serverTime });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  let body: { records?: unknown[]; forceOverwriteIds?: unknown[] };
  try {
    body = (await context.request.json()) as {
      records?: unknown[];
      forceOverwriteIds?: unknown[];
    };
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const rawRecords = Array.isArray(body?.records) ? body.records : [];
  if (rawRecords.length === 0) {
    return jsonResponse({ syncedIds: [], updatedVersions: {}, conflicts: [] });
  }
  if (rawRecords.length > 50) {
    return jsonResponse(
      { error: 'Batch limit exceeded (max 50 maintenance plan items per request).' },
      400
    );
  }

  const forceOverwrite = new Set(
    Array.isArray(body.forceOverwriteIds)
      ? (body.forceOverwriteIds.filter(isValidId) as string[])
      : []
  );

  const householdId = auth.household.householdId;
  const now = new Date().toISOString();

  const existingRes = await context.env.DB.prepare(
    'SELECT * FROM maintenance_plans WHERE householdId = ?'
  )
    .bind(householdId)
    .all<MaintenancePlanRow>();
  const existingById = new Map<string, MaintenancePlanRow>();
  for (const r of existingRes.results || []) {
    existingById.set(r.id, r);
  }

  const statements = [];
  const syncedIds: string[] = [];
  const updatedVersions: Record<string, number> = {};
  const conflicts: SyncConflictRecord[] = [];

  for (const item of rawRecords) {
    if (!item || typeof item !== 'object') {
      return jsonResponse({ error: 'Each maintenance plan item must be an object.' }, 400);
    }
    const r = item as Record<string, unknown>;
    if (!isValidId(r.id) || !isValidId(r.vehicleId)) {
      return jsonResponse(
        { error: 'Each maintenance plan item requires valid id and vehicleId.' },
        400
      );
    }

    const title = String(r.title || '').trim().slice(0, 100);
    if (!title) {
      return jsonResponse({ error: 'Maintenance item title is required.' }, 400);
    }

    const existing = existingById.get(r.id);
    const clientVersion = Math.max(1, Math.round(Number(r.version) || 1));
    if (existing && !existing.deletedAt && !forceOverwrite.has(r.id)) {
      const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
      if (clientVersion < serverVersion) {
        conflicts.push({
          id: r.id,
          entityType: 'maintenancePlan',
          localVersion: clientVersion,
          serverVersion,
          localRecord: r,
          serverRecord: mapMaintenancePlanRow(existing),
        });
        continue;
      }
    }

    const nextVersion = existing
      ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
      : 1;

    const presetId =
      typeof r.presetId === 'string' && r.presetId.trim()
        ? r.presetId.trim().slice(0, 60)
        : null;
    const subCategory =
      String(r.subCategory || 'Scheduled Service').trim().slice(0, 60) || 'Scheduled Service';
    const intervalKm = parseOptionalPositiveInt(r.intervalKm, 500_000);
    const intervalMonths = parseOptionalPositiveInt(r.intervalMonths, 240);
    if (intervalKm === null && intervalMonths === null) {
      return jsonResponse(
        { error: `Maintenance item "${title}" requires an interval in km or months.` },
        400
      );
    }
    const triggerMode = normalizeTriggerMode(r.triggerMode, intervalKm, intervalMonths);

    const lastDoneOdometer = parseOptionalNonNegInt(r.lastDoneOdometer, 5_000_000);
    const lastDoneDate =
      typeof r.lastDoneDate === 'string' && ISO_DATE_RE.test(r.lastDoneDate.trim())
        ? r.lastDoneDate.trim()
        : null;
    const overrideNextDueOdometer = parseOptionalPositiveInt(
      r.overrideNextDueOdometer,
      10_000_000
    );
    const overrideNextDueDate =
      typeof r.overrideNextDueDate === 'string' && ISO_DATE_RE.test(r.overrideNextDueDate.trim())
        ? r.overrideNextDueDate.trim()
        : null;
    const matchKeywords = String(r.matchKeywords || '').trim().slice(0, 240);
    const notes = String(r.notes || '').trim().slice(0, 500);
    const isEnabled = r.isEnabled === false || r.isEnabled === 0 ? 0 : 1;
    const sortOrder = Math.max(0, Math.min(999, Math.round(Number(r.sortOrder) || 0)));
    const createdAt = typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : now;
    const updatedAt = typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : now;

    statements.push(
      context.env.DB.prepare(
        `INSERT INTO maintenance_plans (
          id, householdId, vehicleId, presetId, title, subCategory,
          intervalKm, intervalMonths, triggerMode, lastDoneOdometer, lastDoneDate,
          overrideNextDueOdometer, overrideNextDueDate,
          matchKeywords, notes, isEnabled, sortOrder, version, deletedAt, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          vehicleId = excluded.vehicleId,
          presetId = excluded.presetId,
          title = excluded.title,
          subCategory = excluded.subCategory,
          intervalKm = excluded.intervalKm,
          intervalMonths = excluded.intervalMonths,
          triggerMode = excluded.triggerMode,
          lastDoneOdometer = excluded.lastDoneOdometer,
          lastDoneDate = excluded.lastDoneDate,
          overrideNextDueOdometer = excluded.overrideNextDueOdometer,
          overrideNextDueDate = excluded.overrideNextDueDate,
          matchKeywords = excluded.matchKeywords,
          notes = excluded.notes,
          isEnabled = excluded.isEnabled,
          sortOrder = excluded.sortOrder,
          version = excluded.version,
          deletedAt = NULL,
          updatedAt = excluded.updatedAt
        WHERE maintenance_plans.householdId = excluded.householdId`
      ).bind(
        r.id,
        householdId,
        r.vehicleId,
        presetId ?? null,
        title,
        subCategory,
        intervalKm ?? null,
        intervalMonths ?? null,
        triggerMode,
        lastDoneOdometer ?? null,
        lastDoneDate ?? null,
        overrideNextDueOdometer ?? null,
        overrideNextDueDate ?? null,
        matchKeywords,
        notes,
        isEnabled,
        sortOrder,
        nextVersion,
        createdAt,
        updatedAt
      )
    );
    syncedIds.push(r.id);
    updatedVersions[r.id] = nextVersion;
  }

  if (statements.length > 0) {
    await context.env.DB.batch(statements);
  }

  return jsonResponse(
    { syncedIds, updatedVersions, conflicts },
    conflicts.length > 0 ? 409 : 200
  );
}

export async function onRequestDelete(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const url = new URL(context.request.url);
  let id = url.searchParams.get('id');
  if (!id) {
    try {
      const body = (await context.request.json()) as { id?: string };
      id = body?.id || null;
    } catch {
      // ignore empty body
    }
  }

  if (!isValidId(id)) {
    return jsonResponse({ error: 'Valid maintenance plan item id is required.' }, 400);
  }

  const now = new Date().toISOString();
  await context.env.DB.prepare(
    'UPDATE maintenance_plans SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
  )
    .bind(now, now, id, auth.household.householdId)
    .run();

  return jsonResponse({ deletedId: id });
}
