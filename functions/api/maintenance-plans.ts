import { isValidId, jsonResponse, requireHouseholdAuth } from './_auth';
import type { PagesContext } from './_types';

interface MaintenancePlanRow {
  id: string;
  householdId: string;
  vehicleId: string;
  presetId: string | null;
  title: string;
  subCategory: string;
  intervalKm: number | null;
  intervalMonths: number | null;
  lastDoneOdometer: number | null;
  lastDoneDate: string | null;
  overrideNextDueOdometer: number | null;
  overrideNextDueDate: string | null;
  matchKeywords: string;
  notes: string;
  isEnabled: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const { results } = await context.env.DB.prepare(
    'SELECT * FROM maintenance_plans WHERE householdId = ? ORDER BY sortOrder ASC, title ASC'
  )
    .bind(auth.household.householdId)
    .all<MaintenancePlanRow>();

  const records = (results || []).map((row) => ({
    id: row.id,
    householdId: row.householdId,
    vehicleId: row.vehicleId,
    ...(row.presetId ? { presetId: row.presetId } : {}),
    title: row.title,
    subCategory: row.subCategory || 'Scheduled Service',
    ...(row.intervalKm !== null && row.intervalKm !== undefined && Number(row.intervalKm) >= 1
      ? { intervalKm: Math.round(Number(row.intervalKm)) }
      : {}),
    ...(row.intervalMonths !== null &&
    row.intervalMonths !== undefined &&
    Number(row.intervalMonths) >= 1
      ? { intervalMonths: Math.round(Number(row.intervalMonths)) }
      : {}),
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
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    syncStatus: 'synced' as const,
  }));

  return jsonResponse({ records });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  let body: { records?: unknown[] };
  try {
    body = (await context.request.json()) as { records?: unknown[] };
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const rawRecords = Array.isArray(body?.records) ? body.records : [];
  if (rawRecords.length === 0) {
    return jsonResponse({ syncedIds: [] });
  }
  if (rawRecords.length > 50) {
    return jsonResponse(
      { error: 'Batch limit exceeded (max 50 maintenance plan items per request).' },
      400
    );
  }

  const householdId = auth.household.householdId;
  const now = new Date().toISOString();
  const statements = [];
  const syncedIds: string[] = [];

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
          intervalKm, intervalMonths, lastDoneOdometer, lastDoneDate,
          overrideNextDueOdometer, overrideNextDueDate,
          matchKeywords, notes, isEnabled, sortOrder, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          vehicleId = excluded.vehicleId,
          presetId = excluded.presetId,
          title = excluded.title,
          subCategory = excluded.subCategory,
          intervalKm = excluded.intervalKm,
          intervalMonths = excluded.intervalMonths,
          lastDoneOdometer = excluded.lastDoneOdometer,
          lastDoneDate = excluded.lastDoneDate,
          overrideNextDueOdometer = excluded.overrideNextDueOdometer,
          overrideNextDueDate = excluded.overrideNextDueDate,
          matchKeywords = excluded.matchKeywords,
          notes = excluded.notes,
          isEnabled = excluded.isEnabled,
          sortOrder = excluded.sortOrder,
          updatedAt = excluded.updatedAt
        WHERE maintenance_plans.householdId = excluded.householdId`
      ).bind(
        r.id,
        householdId,
        r.vehicleId,
        presetId,
        title,
        subCategory,
        intervalKm,
        intervalMonths,
        lastDoneOdometer,
        lastDoneDate,
        overrideNextDueOdometer,
        overrideNextDueDate,
        matchKeywords,
        notes,
        isEnabled,
        sortOrder,
        createdAt,
        updatedAt
      )
    );
    syncedIds.push(r.id);
  }

  await context.env.DB.batch(statements);
  return jsonResponse({ syncedIds });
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

  await context.env.DB.prepare('DELETE FROM maintenance_plans WHERE id = ? AND householdId = ?')
    .bind(id, auth.household.householdId)
    .run();

  return jsonResponse({ deletedId: id });
}
