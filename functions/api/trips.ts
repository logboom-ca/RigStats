import { isValidId, jsonResponse, requireHouseholdAuth } from './_auth';
import type { PagesContext } from './_types';

interface TripRow {
  id: string;
  householdId: string;
  vehicleId: string;
  name: string;
  category: string;
  status: string;
  startDate: string;
  endDate: string | null;
  startOdometer: number | null;
  endOdometer: number | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

const VALID_CATEGORIES = new Set(['road_trip', 'business', 'towing', 'personal']);
const VALID_STATUSES = new Set(['active', 'completed']);

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const { results } = await context.env.DB.prepare(
    'SELECT * FROM trips WHERE householdId = ? ORDER BY startDate DESC, createdAt DESC'
  )
    .bind(auth.household.householdId)
    .all<TripRow>();

  const records = (results || []).map((row) => ({
    id: row.id,
    householdId: row.householdId,
    vehicleId: row.vehicleId,
    name: row.name,
    category: VALID_CATEGORIES.has(row.category) ? row.category : 'road_trip',
    status: VALID_STATUSES.has(row.status) ? row.status : 'active',
    startDate: row.startDate,
    ...(row.endDate ? { endDate: row.endDate } : {}),
    ...(row.startOdometer !== null && row.startOdometer !== undefined
      ? { startOdometer: Number(row.startOdometer) }
      : {}),
    ...(row.endOdometer !== null && row.endOdometer !== undefined
      ? { endOdometer: Number(row.endOdometer) }
      : {}),
    notes: row.notes || '',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    syncStatus: 'synced' as const,
  }));

  return jsonResponse({ records });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  let body: { records?: unknown[] } | Record<string, unknown>;
  try {
    body = (await context.request.json()) as { records?: unknown[] } | Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const rawList = Array.isArray((body as { records?: unknown[] }).records)
    ? (body as { records: unknown[] }).records
    : [body];

  if (rawList.length === 0) {
    return jsonResponse({ syncedIds: [] });
  }
  if (rawList.length > 50) {
    return jsonResponse({ error: 'Batch limit exceeded (max 50 trips per request).' }, 400);
  }

  const now = new Date().toISOString();
  const householdId = auth.household.householdId;
  const statements = [];
  const syncedIds: string[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') {
      return jsonResponse({ error: 'Each trip record must be an object.' }, 400);
    }
    const t = item as Record<string, unknown>;
    if (!isValidId(t.id) || !isValidId(t.vehicleId)) {
      return jsonResponse({ error: 'Each trip requires valid id and vehicleId.' }, 400);
    }

    const name = String(t.name || '').trim().slice(0, 100);
    const startDate = String(t.startDate || '').trim();
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      return jsonResponse({ error: 'Trip name and YYYY-MM-DD startDate are required.' }, 400);
    }

    const category = VALID_CATEGORIES.has(String(t.category)) ? String(t.category) : 'road_trip';
    const status = VALID_STATUSES.has(String(t.status)) ? String(t.status) : 'active';
    const endDate =
      typeof t.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.endDate) ? t.endDate : null;
    const startOdometer =
      t.startOdometer !== undefined && t.startOdometer !== null && Number.isFinite(Number(t.startOdometer))
        ? Math.max(0, Math.round(Number(t.startOdometer)))
        : null;
    const endOdometer =
      t.endOdometer !== undefined && t.endOdometer !== null && Number.isFinite(Number(t.endOdometer))
        ? Math.max(0, Math.round(Number(t.endOdometer)))
        : null;
    const notes = String(t.notes || '').trim().slice(0, 500);
    const createdAt = typeof t.createdAt === 'string' && t.createdAt ? t.createdAt : now;
    const updatedAt = typeof t.updatedAt === 'string' && t.updatedAt ? t.updatedAt : now;

    statements.push(
      context.env.DB.prepare(
        `INSERT INTO trips (
          id, householdId, vehicleId, name, category, status,
          startDate, endDate, startOdometer, endOdometer, notes, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          vehicleId = excluded.vehicleId,
          name = excluded.name,
          category = excluded.category,
          status = excluded.status,
          startDate = excluded.startDate,
          endDate = excluded.endDate,
          startOdometer = excluded.startOdometer,
          endOdometer = excluded.endOdometer,
          notes = excluded.notes,
          updatedAt = excluded.updatedAt
        WHERE trips.householdId = excluded.householdId`
      ).bind(
        t.id,
        householdId,
        t.vehicleId,
        name,
        category,
        status,
        startDate,
        endDate,
        startOdometer,
        endOdometer,
        notes,
        createdAt,
        updatedAt
      )
    );
    syncedIds.push(t.id);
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
    return jsonResponse({ error: 'Valid trip id is required.' }, 400);
  }

  await context.env.DB.batch([
    context.env.DB.prepare(
      'UPDATE expenses SET tripId = NULL WHERE tripId = ? AND householdId = ?'
    ).bind(id, auth.household.householdId),
    context.env.DB.prepare('DELETE FROM trips WHERE id = ? AND householdId = ?').bind(
      id,
      auth.household.householdId
    ),
  ]);

  return jsonResponse({ deletedId: id });
}
