import { isValidId, jsonResponse, requireHouseholdAuth } from './_auth';
import type { PagesContext, SyncConflictRecord } from './_types';

interface VehicleRow {
  id: string;
  householdId: string;
  vehicleType: string;
  trailerType: string | null;
  name: string;
  year: number;
  make: string;
  model: string;
  fuelType: string;
  fuelTankCapacityLitres: number | null;
  color: string;
  initialOdometer: number;
  initialOdometerDate: string | null;
  purchaseDate: string | null;
  purchasePrice: number | null;
  purchaseCurrency: string | null;
  purchaseDealer: string | null;
  vin: string | null;
  licensePlate: string | null;
  isActive: number;
  version: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const VALID_VEHICLE_TYPES = new Set(['vehicle', 'trailer']);
const VALID_TRAILER_TYPES = new Set(['travel', 'utility', 'flatbed', 'boat', 'cargo', 'other']);
const VALID_FUEL_GRADES = new Set(['Regular', 'Mid', 'Premium', 'Diesel']);
const VALID_CURRENCIES = new Set(['CAD', 'USD']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function mapVehicleRow(row: VehicleRow) {
  const vehicleType = VALID_VEHICLE_TYPES.has(row.vehicleType) ? row.vehicleType : 'vehicle';
  const trailerType =
    vehicleType === 'trailer'
      ? row.trailerType && VALID_TRAILER_TYPES.has(row.trailerType)
        ? row.trailerType
        : 'travel'
      : undefined;
  return {
    id: row.id,
    householdId: row.householdId,
    vehicleType,
    ...(trailerType ? { trailerType } : {}),
    name: row.name,
    year: Number(row.year) || new Date().getFullYear(),
    make: row.make || '',
    model: row.model || '',
    fuelType: VALID_FUEL_GRADES.has(row.fuelType) ? row.fuelType : 'Regular',
    ...(row.fuelTankCapacityLitres !== null &&
    row.fuelTankCapacityLitres !== undefined &&
    Number.isFinite(Number(row.fuelTankCapacityLitres)) &&
    Number(row.fuelTankCapacityLitres) > 0
      ? { fuelTankCapacityLitres: Number(Number(row.fuelTankCapacityLitres).toFixed(1)) }
      : {}),
    color: row.color || '#87968D',
    initialOdometer: Number(row.initialOdometer) || 0,
    ...(row.initialOdometerDate ? { initialOdometerDate: row.initialOdometerDate } : {}),
    ...(row.purchaseDate ? { purchaseDate: row.purchaseDate } : {}),
    ...(row.purchasePrice !== null &&
    row.purchasePrice !== undefined &&
    Number.isFinite(Number(row.purchasePrice))
      ? { purchasePrice: Number(Number(row.purchasePrice).toFixed(2)) }
      : {}),
    ...(row.purchaseCurrency && VALID_CURRENCIES.has(row.purchaseCurrency)
      ? { purchaseCurrency: row.purchaseCurrency }
      : {}),
    ...(row.purchaseDealer ? { purchaseDealer: row.purchaseDealer } : {}),
    ...(row.vin ? { vin: row.vin } : {}),
    ...(row.licensePlate ? { licensePlate: row.licensePlate } : {}),
    isActive: row.isActive !== 0,
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    syncStatus: 'synced' as const,
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const { results } = await context.env.DB.prepare(
    'SELECT * FROM vehicles WHERE householdId = ? ORDER BY vehicleType ASC, name ASC'
  )
    .bind(auth.household.householdId)
    .all<VehicleRow>();

  const records = [];
  const deletedIds: string[] = [];

  for (const row of results || []) {
    if (row.deletedAt) {
      deletedIds.push(row.id);
    } else {
      records.push(mapVehicleRow(row));
    }
  }

  return jsonResponse({ records, deletedIds });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  let body: { records?: unknown[]; forceOverwriteIds?: unknown[] } | Record<string, unknown>;
  try {
    body = (await context.request.json()) as {
      records?: unknown[];
      forceOverwriteIds?: unknown[];
    };
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const rawList = Array.isArray((body as { records?: unknown[] }).records)
    ? (body as { records: unknown[] }).records
    : [body];

  if (rawList.length === 0) {
    return jsonResponse({ syncedIds: [], updatedVersions: {}, conflicts: [] });
  }
  if (rawList.length > 50) {
    return jsonResponse({ error: 'Batch limit exceeded (max 50 vehicles per request).' }, 400);
  }

  const forceOverwrite = new Set(
    Array.isArray((body as { forceOverwriteIds?: unknown[] }).forceOverwriteIds)
      ? ((body as { forceOverwriteIds: unknown[] }).forceOverwriteIds.filter(isValidId) as string[])
      : []
  );

  const now = new Date().toISOString();
  const householdId = auth.household.householdId;

  const existingRes = await context.env.DB.prepare(
    'SELECT * FROM vehicles WHERE householdId = ?'
  )
    .bind(householdId)
    .all<VehicleRow>();
  const existingById = new Map<string, VehicleRow>();
  for (const r of existingRes.results || []) {
    existingById.set(r.id, r);
  }

  const statements = [];
  const syncedIds: string[] = [];
  const updatedVersions: Record<string, number> = {};
  const conflicts: SyncConflictRecord[] = [];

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

    const existing = existingById.get(v.id);
    const clientVersion = Math.max(1, Math.round(Number(v.version) || 1));
    if (existing && !existing.deletedAt && !forceOverwrite.has(v.id)) {
      const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
      if (clientVersion < serverVersion) {
        conflicts.push({
          id: v.id,
          entityType: 'vehicle',
          localVersion: clientVersion,
          serverVersion,
          localRecord: v,
          serverRecord: mapVehicleRow(existing),
        });
        continue;
      }
    }

    const nextVersion = existing
      ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
      : 1;

    const vehicleType = VALID_VEHICLE_TYPES.has(String(v.vehicleType))
      ? String(v.vehicleType)
      : 'vehicle';
    const trailerType =
      vehicleType === 'trailer'
        ? VALID_TRAILER_TYPES.has(String(v.trailerType))
          ? String(v.trailerType)
          : 'travel'
        : null;
    const year = Math.min(2035, Math.max(1950, Number(v.year) || new Date().getFullYear()));
    const make = String(v.make || '').trim().slice(0, 50);
    const model = String(v.model || '').trim().slice(0, 60);
    const fuelType = VALID_FUEL_GRADES.has(String(v.fuelType)) ? String(v.fuelType) : 'Regular';
    const rawTank =
      v.fuelTankCapacityLitres !== undefined &&
      v.fuelTankCapacityLitres !== null &&
      v.fuelTankCapacityLitres !== ''
        ? Number(v.fuelTankCapacityLitres)
        : NaN;
    const fuelTankCapacityLitres =
      vehicleType === 'vehicle' && Number.isFinite(rawTank) && rawTank >= 5 && rawTank <= 1500
        ? Number(rawTank.toFixed(1))
        : null;
    const color =
      typeof v.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v.color) ? v.color : '#87968D';
    const initialOdometer = Math.max(0, Math.round(Number(v.initialOdometer) || 0));
    const initialOdometerDate =
      typeof v.initialOdometerDate === 'string' && ISO_DATE_RE.test(v.initialOdometerDate.trim())
        ? v.initialOdometerDate.trim()
        : null;
    const purchaseDate =
      typeof v.purchaseDate === 'string' && ISO_DATE_RE.test(v.purchaseDate.trim())
        ? v.purchaseDate.trim()
        : null;
    const rawPrice =
      v.purchasePrice !== undefined && v.purchasePrice !== null && v.purchasePrice !== ''
        ? Number(v.purchasePrice)
        : NaN;
    const purchasePrice =
      Number.isFinite(rawPrice) && rawPrice >= 0 && rawPrice <= 10_000_000
        ? Number(rawPrice.toFixed(2))
        : null;
    const purchaseCurrency = VALID_CURRENCIES.has(String(v.purchaseCurrency))
      ? String(v.purchaseCurrency)
      : 'CAD';
    const purchaseDealer =
      typeof v.purchaseDealer === 'string' && v.purchaseDealer.trim()
        ? v.purchaseDealer.trim().slice(0, 100)
        : null;
    const vin =
      typeof v.vin === 'string' && v.vin.trim()
        ? v.vin.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24) || null
        : null;
    const licensePlate =
      typeof v.licensePlate === 'string' && v.licensePlate.trim()
        ? v.licensePlate.trim().toUpperCase().slice(0, 20)
        : null;
    const isActive = v.isActive === false || v.isActive === 0 ? 0 : 1;
    const createdAt = typeof v.createdAt === 'string' && v.createdAt ? v.createdAt : now;
    const updatedAt = typeof v.updatedAt === 'string' && v.updatedAt ? v.updatedAt : now;

    statements.push(
      context.env.DB.prepare(
        `INSERT INTO vehicles (
          id, householdId, vehicleType, trailerType, name, year, make, model, fuelType,
          fuelTankCapacityLitres, color, initialOdometer, initialOdometerDate,
          purchaseDate, purchasePrice, purchaseCurrency, purchaseDealer, vin, licensePlate,
          isActive, version, deletedAt, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          vehicleType = excluded.vehicleType,
          trailerType = excluded.trailerType,
          name = excluded.name,
          year = excluded.year,
          make = excluded.make,
          model = excluded.model,
          fuelType = excluded.fuelType,
          fuelTankCapacityLitres = excluded.fuelTankCapacityLitres,
          color = excluded.color,
          initialOdometer = excluded.initialOdometer,
          initialOdometerDate = excluded.initialOdometerDate,
          purchaseDate = excluded.purchaseDate,
          purchasePrice = excluded.purchasePrice,
          purchaseCurrency = excluded.purchaseCurrency,
          purchaseDealer = excluded.purchaseDealer,
          vin = excluded.vin,
          licensePlate = excluded.licensePlate,
          isActive = excluded.isActive,
          version = excluded.version,
          deletedAt = NULL,
          updatedAt = excluded.updatedAt
        WHERE vehicles.householdId = excluded.householdId`
      ).bind(
        v.id,
        householdId,
        vehicleType,
        trailerType ?? null,
        name,
        year,
        make,
        model,
        fuelType,
        fuelTankCapacityLitres ?? null,
        color,
        initialOdometer,
        initialOdometerDate ?? null,
        purchaseDate ?? null,
        purchasePrice ?? null,
        purchaseCurrency,
        purchaseDealer ?? null,
        vin ?? null,
        licensePlate ?? null,
        isActive,
        nextVersion,
        createdAt,
        updatedAt
      )
    );
    syncedIds.push(v.id);
    updatedVersions[v.id] = nextVersion;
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
    return jsonResponse({ error: 'Valid vehicle id is required.' }, 400);
  }

  const householdId = auth.household.householdId;
  const now = new Date().toISOString();

  const target = await context.env.DB.prepare(
    'SELECT id, vehicleType FROM vehicles WHERE id = ? AND householdId = ?'
  )
    .bind(id, householdId)
    .first<{ id: string; vehicleType: string }>();

  if (!target) {
    return jsonResponse({ deletedId: id });
  }

  if (target.vehicleType === 'trailer') {
    await context.env.DB.batch([
      context.env.DB.prepare(
        'UPDATE trips SET trailerId = NULL, updatedAt = ? WHERE trailerId = ? AND householdId = ?'
      ).bind(now, id, householdId),
      context.env.DB.prepare(
        `UPDATE fuel_details SET trailerId = NULL
         WHERE trailerId = ? AND expenseId IN (SELECT id FROM expenses WHERE householdId = ?)`
      ).bind(id, householdId),
      context.env.DB.prepare(
        'UPDATE vehicles SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
      ).bind(now, now, id, householdId),
      context.env.DB.prepare(
        'UPDATE vehicle_issues SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
      ).bind(now, now, id, householdId),
      context.env.DB.prepare(
        "UPDATE attachments SET deletedAt = ? WHERE entityType = 'vehicle' AND entityId = ? AND householdId = ?"
      ).bind(now, id, householdId),
    ]);
  } else {
    await context.env.DB.batch([
      context.env.DB.prepare(
        'UPDATE vehicles SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
      ).bind(now, now, id, householdId),
      context.env.DB.prepare(
        'UPDATE trips SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
      ).bind(now, now, id, householdId),
      context.env.DB.prepare(
        'UPDATE expenses SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
      ).bind(now, now, id, householdId),
      context.env.DB.prepare(
        'UPDATE tire_sets SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
      ).bind(now, now, id, householdId),
      context.env.DB.prepare(
        'UPDATE tire_events SET deletedAt = ?, updatedAt = ? WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
      ).bind(now, now, id, householdId),
      context.env.DB.prepare(
        'UPDATE maintenance_plans SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
      ).bind(now, now, id, householdId),
      context.env.DB.prepare(
        'UPDATE vehicle_issues SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
      ).bind(now, now, id, householdId),
      context.env.DB.prepare(
        "UPDATE attachments SET deletedAt = ? WHERE entityType = 'vehicle' AND entityId = ? AND householdId = ?"
      ).bind(now, id, householdId),
    ]);
  }

  return jsonResponse({ deletedId: id });
}
