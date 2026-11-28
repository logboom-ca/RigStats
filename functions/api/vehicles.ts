import { isValidId, jsonResponse, requireHouseholdAuth } from './_auth';
import type { PagesContext } from './_types';

interface VehicleRow {
  id: string;
  householdId: string;
  name: string;
  year: number;
  make: string;
  model: string;
  fuelType: string;
  color: string;
  initialOdometer: number;
  initialOdometerDate: string | null;
  isActive: number;
  createdAt: string;
  updatedAt: string;
}

const VALID_FUEL_GRADES = new Set(['Regular', 'Mid', 'Premium', 'Diesel']);

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const { results } = await context.env.DB.prepare(
    'SELECT * FROM vehicles WHERE householdId = ? ORDER BY name ASC'
  )
    .bind(auth.household.householdId)
    .all<VehicleRow>();

  const records = (results || []).map((row) => ({
    id: row.id,
    householdId: row.householdId,
    name: row.name,
    year: Number(row.year) || new Date().getFullYear(),
    make: row.make || '',
    model: row.model || '',
    fuelType: VALID_FUEL_GRADES.has(row.fuelType) ? row.fuelType : 'Regular',
    color: row.color || '#87968D',
    initialOdometer: Number(row.initialOdometer) || 0,
    ...(row.initialOdometerDate ? { initialOdometerDate: row.initialOdometerDate } : {}),
    isActive: row.isActive !== 0,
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
    return jsonResponse({ error: 'Batch limit exceeded (max 50 vehicles per request).' }, 400);
  }

  const now = new Date().toISOString();
  const householdId = auth.household.householdId;
  const statements = [];
  const syncedIds: string[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') {
      return jsonResponse({ error: 'Each vehicle record must be an object.' }, 400);
    }
    const v = item as Record<string, unknown>;
    if (!isValidId(v.id)) {
      return jsonResponse({ error: 'Each vehicle must include a valid UUID/ID.' }, 400);
    }

    const name = String(v.name || '').trim().slice(0, 80);
    if (!name) {
      return jsonResponse({ error: 'Vehicle name is required.' }, 400);
    }

    const year = Math.min(2035, Math.max(1950, Number(v.year) || new Date().getFullYear()));
    const make = String(v.make || '').trim().slice(0, 50);
    const model = String(v.model || '').trim().slice(0, 60);
    const fuelType = VALID_FUEL_GRADES.has(String(v.fuelType)) ? String(v.fuelType) : 'Regular';
    const color =
      typeof v.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v.color) ? v.color : '#87968D';
    const initialOdometer = Math.max(0, Math.round(Number(v.initialOdometer) || 0));
    const initialOdometerDate =
      typeof v.initialOdometerDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.initialOdometerDate)
        ? v.initialOdometerDate
        : null;
    const isActive = v.isActive === false ? 0 : 1;
    const createdAt = typeof v.createdAt === 'string' && v.createdAt ? v.createdAt : now;
    const updatedAt = typeof v.updatedAt === 'string' && v.updatedAt ? v.updatedAt : now;

    statements.push(
      context.env.DB.prepare(
        `INSERT INTO vehicles (
          id, householdId, name, year, make, model, fuelType, color,
          initialOdometer, initialOdometerDate, isActive, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          year = excluded.year,
          make = excluded.make,
          model = excluded.model,
          fuelType = excluded.fuelType,
          color = excluded.color,
          initialOdometer = excluded.initialOdometer,
          initialOdometerDate = excluded.initialOdometerDate,
          isActive = excluded.isActive,
          updatedAt = excluded.updatedAt
        WHERE vehicles.householdId = excluded.householdId`
      ).bind(
        v.id,
        householdId,
        name,
        year,
        make,
        model,
        fuelType,
        color,
        initialOdometer,
        initialOdometerDate,
        isActive,
        createdAt,
        updatedAt
      )
    );
    syncedIds.push(v.id);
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
    return jsonResponse({ error: 'Valid vehicle id is required.' }, 400);
  }

  await context.env.DB.prepare('DELETE FROM vehicles WHERE id = ? AND householdId = ?')
    .bind(id, auth.household.householdId)
    .run();

  return jsonResponse({ deletedId: id });
}
