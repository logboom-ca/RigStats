import {
  bindValues,
  isValidId,
  jsonResponse,
  parseJsonBody,
  parseRequestUrl,
  parseUpdatedAfterParam,
  requireDbBinding,
  requireHouseholdAuth,
  withApiErrorHandling,
} from './_auth';
import type { PagesContext, SyncConflictRecord } from './_types';

const ENDPOINT = '/api/vehicles';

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
  specsJson: string | null;
  notes: string | null;
  isActive: number;
  version: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function sanitizeSpecsJson(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  let parsed: unknown;
  if (typeof raw === 'string') {
    if (raw.length > 32_000) return null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  } else if (typeof raw === 'object' && !Array.isArray(raw)) {
    parsed = raw;
  } else {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const cleaned: Record<string, unknown> = { schemaVersion: 1 };

  const cleanFieldMap = (src: unknown): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
    const entries = Object.entries(src as Record<string, unknown>).slice(0, 60);
    for (const [k, val] of entries) {
      const key = String(k).trim().slice(0, 64);
      const str = typeof val === 'string' ? val.trim().slice(0, 240) : '';
      if (key && str) out[key] = str;
    }
    return out;
  };

  const fields = cleanFieldMap(obj.fields);
  if (Object.keys(fields).length > 0) {
    cleaned.fields = fields;
  }

  const partNumbers = cleanFieldMap(obj.partNumbers);
  if (Object.keys(partNumbers).length > 0) {
    cleaned.partNumbers = partNumbers;
  }

  if (Array.isArray(obj.customSpecs)) {
    const customSpecs = obj.customSpecs
      .slice(0, 40)
      .map((item, idx) => {
        if (!item || typeof item !== 'object') return null;
        const rec = item as Record<string, unknown>;
        const label = String(rec.label || '').trim().slice(0, 80);
        const value = String(rec.value || '').trim().slice(0, 200);
        const partNumber = String(rec.partNumber || '').trim().slice(0, 80);
        const category = String(rec.category || '').trim().slice(0, 40);
        const notes = String(rec.notes || '').trim().slice(0, 200);
        if (!label && !value && !partNumber) return null;
        return {
          id:
            typeof rec.id === 'string' && rec.id.trim()
              ? rec.id.trim().slice(0, 64)
              : `spec-${idx + 1}`,
          label: label || `Custom Spec ${idx + 1}`,
          value,
          ...(partNumber ? { partNumber } : {}),
          ...(category ? { category } : {}),
          ...(notes ? { notes } : {}),
        };
      })
      .filter(Boolean);
    if (customSpecs.length > 0) {
      cleaned.customSpecs = customSpecs;
    }
  }

  if (!cleaned.fields && !cleaned.partNumbers && !cleaned.customSpecs) {
    return null;
  }

  const serialized = JSON.stringify(cleaned);
  return serialized.length <= 32_000 ? serialized : null;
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
    ...(row.specsJson ? { specsJson: row.specsJson } : {}),
    notes: typeof row.notes === 'string' ? row.notes : '',
    isActive: row.isActive !== 0,
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    syncStatus: 'synced' as const,
  };
}

export const onRequestGet = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;
    const db = dbCheck.db;

    const url = parseRequestUrl(context.request);
    if (!url) {
      return jsonResponse({ error: 'Invalid request URL.', code: 'INVALID_URL', endpoint: ENDPOINT }, 400);
    }

    const updatedAfterCheck = parseUpdatedAfterParam(url.searchParams.get('updatedAfter'));
    if (!updatedAfterCheck.valid) {
      return jsonResponse({ error: updatedAfterCheck.error, code: 'INVALID_QUERY', endpoint: ENDPOINT }, 400);
    }

    const serverTime = new Date().toISOString();
    const stmt = updatedAfterCheck.value
      ? bindValues(
          db.prepare(
            'SELECT * FROM vehicles WHERE householdId = ? AND (updatedAt > ? OR (deletedAt IS NOT NULL AND deletedAt > ?)) ORDER BY vehicleType ASC, name ASC'
          ),
          auth.household.householdId,
          updatedAfterCheck.value,
          updatedAfterCheck.value
        )
      : bindValues(
          db.prepare('SELECT * FROM vehicles WHERE householdId = ? ORDER BY vehicleType ASC, name ASC'),
          auth.household.householdId
        );

    const { results } = await stmt.all<VehicleRow>();

    const records = [];
    const deletedIds: string[] = [];

    for (const row of results || []) {
      if (row.deletedAt) {
        deletedIds.push(row.id);
      } else {
        records.push(mapVehicleRow(row));
      }
    }

    return jsonResponse({ records, deletedIds, serverTime });
  }
);

export const onRequestPost = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;
    const db = dbCheck.db;

    const parsed = await parseJsonBody<Record<string, unknown>>(context.request, ENDPOINT);
    if ('response' in parsed) return parsed.response;
    const body = parsed.data;

    const rawList = Array.isArray(body.records) ? body.records : [body];

    if (rawList.length === 0) {
      return jsonResponse({ syncedIds: [], updatedVersions: {}, conflicts: [] });
    }
    if (rawList.length > 50) {
      return jsonResponse(
        {
          error: 'Batch limit exceeded (max 50 vehicles per request).',
          code: 'BATCH_LIMIT_EXCEEDED',
          endpoint: ENDPOINT,
        },
        400
      );
    }

    const forceOverwrite = new Set(
      Array.isArray(body.forceOverwriteIds)
        ? (body.forceOverwriteIds.filter(isValidId) as string[])
        : []
    );

    const now = new Date().toISOString();
    const householdId = auth.household.householdId;

    const existingRes = await bindValues(
      db.prepare('SELECT * FROM vehicles WHERE householdId = ?'),
      householdId
    ).all<VehicleRow>();
    const existingById = new Map<string, VehicleRow>();
    for (const r of existingRes.results || []) {
      existingById.set(r.id, r);
    }

    const statements = [];
    const syncedIds: string[] = [];
    const updatedVersions: Record<string, number> = {};
    const conflicts: SyncConflictRecord[] = [];

    for (const item of rawList) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return jsonResponse(
          { error: 'Each vehicle record must be an object.', code: 'INVALID_RECORD', endpoint: ENDPOINT },
          400
        );
      }
      const v = item as Record<string, unknown>;
      if (!isValidId(v.id)) {
        return jsonResponse(
          { error: 'Each vehicle must include a valid UUID/ID.', code: 'INVALID_ID', endpoint: ENDPOINT },
          400
        );
      }

      const name = String(v.name || '').trim().slice(0, 80);
      if (!name) {
        return jsonResponse(
          { error: 'Vehicle name is required.', code: 'MISSING_NAME', endpoint: ENDPOINT },
          400
        );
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
      const specsJson = sanitizeSpecsJson(v.specsJson);
      const notes = typeof v.notes === 'string' ? v.notes.trim().slice(0, 4000) : '';
      const isActive = v.isActive === false || v.isActive === 0 ? 0 : 1;
      const createdAt = typeof v.createdAt === 'string' && v.createdAt ? v.createdAt : now;
      const updatedAt = typeof v.updatedAt === 'string' && v.updatedAt ? v.updatedAt : now;

      statements.push(
        bindValues(
          db.prepare(
            `INSERT INTO vehicles (
              id, householdId, vehicleType, trailerType, name, year, make, model, fuelType,
              fuelTankCapacityLitres, color, initialOdometer, initialOdometerDate,
              purchaseDate, purchasePrice, purchaseCurrency, purchaseDealer, vin, licensePlate,
              specsJson, notes, isActive, version, deletedAt, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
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
              specsJson = excluded.specsJson,
              notes = excluded.notes,
              isActive = excluded.isActive,
              version = excluded.version,
              deletedAt = NULL,
              updatedAt = excluded.updatedAt
            WHERE vehicles.householdId = excluded.householdId`
          ),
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
          specsJson ?? null,
          notes,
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
      await db.batch(statements);
    }

    return jsonResponse(
      { syncedIds, updatedVersions, conflicts },
      conflicts.length > 0 ? 409 : 200
    );
  }
);

export const onRequestDelete = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;
    const db = dbCheck.db;

    const url = parseRequestUrl(context.request);
    if (!url) {
      return jsonResponse({ error: 'Invalid request URL.', code: 'INVALID_URL', endpoint: ENDPOINT }, 400);
    }

    let id = url.searchParams.get('id');
    if (!id) {
      const parsed = await parseJsonBody<{ id?: string }>(context.request, ENDPOINT);
      if ('data' in parsed && typeof parsed.data.id === 'string') {
        id = parsed.data.id;
      }
    }

    if (!isValidId(id)) {
      return jsonResponse(
        { error: 'Valid vehicle id is required.', code: 'INVALID_ID', endpoint: ENDPOINT },
        400
      );
    }

    const householdId = auth.household.householdId;
    const now = new Date().toISOString();

    const target = await bindValues(
      db.prepare('SELECT id, vehicleType FROM vehicles WHERE id = ? AND householdId = ?'),
      id,
      householdId
    ).first<{ id: string; vehicleType: string }>();

    if (!target) {
      return jsonResponse({ deletedId: id });
    }

    if (target.vehicleType === 'trailer') {
      await db.batch([
        bindValues(
          db.prepare(
            'UPDATE trips SET trailerId = NULL, updatedAt = ? WHERE trailerId = ? AND householdId = ?'
          ),
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            `UPDATE fuel_details SET trailerId = NULL
             WHERE trailerId = ? AND expenseId IN (SELECT id FROM expenses WHERE householdId = ?)`
          ),
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE vehicles SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE vehicle_issues SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_runs SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_templates SET vehicleId = NULL, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
          ),
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deletedAt = ? WHERE entityType = 'vehicle' AND entityId = ? AND householdId = ?"
          ),
          now,
          id,
          householdId
        ),
      ]);
    } else {
      await db.batch([
        bindValues(
          db.prepare(
            'UPDATE vehicles SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE trips SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE expenses SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE tire_sets SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE tire_events SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE maintenance_plans SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE vehicle_issues SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_runs SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_templates SET vehicleId = NULL, updatedAt = ?, version = version + 1 WHERE vehicleId = ? AND householdId = ? AND deletedAt IS NULL'
          ),
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deletedAt = ? WHERE entityType = 'vehicle' AND entityId = ? AND householdId = ?"
          ),
          now,
          id,
          householdId
        ),
      ]);
    }

    return jsonResponse({ deletedId: id });
  }
);
