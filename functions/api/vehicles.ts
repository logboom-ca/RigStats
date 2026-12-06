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
  household_id: string;
  asset_type: string;
  trailer_type: string | null;
  name: string;
  year: number;
  make: string;
  model: string;
  fuel_type: string;
  fuel_tank_capacity_l: number | null;
  color: string;
  initial_odometer: number;
  initial_odometer_date: string | null;
  initial_nights: number | null;
  purchase_date: string | null;
  purchase_price: number | null;
  purchase_currency: string | null;
  purchase_dealer: string | null;
  vin: string | null;
  license_plate: string | null;
  specs_json: string | null;
  notes: string | null;
  is_active: number;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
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
  const vehicleType = VALID_VEHICLE_TYPES.has(row.asset_type) ? row.asset_type : 'vehicle';
  const trailerType =
    vehicleType === 'trailer'
      ? row.trailer_type && VALID_TRAILER_TYPES.has(row.trailer_type)
        ? row.trailer_type
        : 'travel'
      : undefined;
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleType,
    ...(trailerType ? { trailerType } : {}),
    name: row.name,
    year: Number(row.year) || new Date().getFullYear(),
    make: row.make || '',
    model: row.model || '',
    fuelType: VALID_FUEL_GRADES.has(row.fuel_type) ? row.fuel_type : 'Regular',
    ...(row.fuel_tank_capacity_l !== null &&
    row.fuel_tank_capacity_l !== undefined &&
    Number.isFinite(Number(row.fuel_tank_capacity_l)) &&
    Number(row.fuel_tank_capacity_l) > 0
      ? { fuelTankCapacityLitres: Number(Number(row.fuel_tank_capacity_l).toFixed(1)) }
      : {}),
    color: row.color || '#87968D',
    initialOdometer: Number(row.initial_odometer) || 0,
    ...(row.initial_odometer_date ? { initialOdometerDate: row.initial_odometer_date } : {}),
    ...(row.initial_nights !== null &&
    row.initial_nights !== undefined &&
    Number(row.initial_nights) > 0
      ? { initialNights: Math.round(Number(row.initial_nights)) }
      : {}),
    ...(row.purchase_date ? { purchaseDate: row.purchase_date } : {}),
    ...(row.purchase_price !== null &&
    row.purchase_price !== undefined &&
    Number.isFinite(Number(row.purchase_price))
      ? { purchasePrice: Number(Number(row.purchase_price).toFixed(2)) }
      : {}),
    ...(row.purchase_currency && VALID_CURRENCIES.has(row.purchase_currency)
      ? { purchaseCurrency: row.purchase_currency }
      : {}),
    ...(row.purchase_dealer ? { purchaseDealer: row.purchase_dealer } : {}),
    ...(row.vin ? { vin: row.vin } : {}),
    ...(row.license_plate ? { licensePlate: row.license_plate } : {}),
    ...(row.specs_json ? { specsJson: row.specs_json } : {}),
    notes: typeof row.notes === 'string' ? row.notes : '',
    isActive: row.is_active !== 0,
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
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
            'SELECT * FROM vehicles WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY asset_type ASC, name ASC'
          ),
          auth.household.householdId,
          updatedAfterCheck.value,
          updatedAfterCheck.value
        )
      : bindValues(
          db.prepare('SELECT * FROM vehicles WHERE household_id = ? ORDER BY asset_type ASC, name ASC'),
          auth.household.householdId
        );

    const { results } = await stmt.all<VehicleRow>();

    const records = [];
    const deletedIds: string[] = [];

    for (const row of results || []) {
      if (row.deleted_at) {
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
      db.prepare('SELECT * FROM vehicles WHERE household_id = ?'),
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
      if (existing && !existing.deleted_at && !forceOverwrite.has(v.id)) {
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

      const rawAssetType = String(v.vehicleType ?? v.assetType ?? 'vehicle');
      const assetType = VALID_VEHICLE_TYPES.has(rawAssetType) ? rawAssetType : 'vehicle';
      const trailerType =
        assetType === 'trailer'
          ? VALID_TRAILER_TYPES.has(String(v.trailerType))
            ? String(v.trailerType)
            : 'travel'
          : null;
      const year = Math.min(2035, Math.max(1950, Number(v.year) || new Date().getFullYear()));
      const make = String(v.make || '').trim().slice(0, 50);
      const model = String(v.model || '').trim().slice(0, 60);
      const fuelType = VALID_FUEL_GRADES.has(String(v.fuelType)) ? String(v.fuelType) : 'Regular';
      const rawTankInput = v.fuelTankCapacityLitres ?? v.fuelTankCapacityL;
      const rawTank =
        rawTankInput !== undefined && rawTankInput !== null && rawTankInput !== ''
          ? Number(rawTankInput)
          : NaN;
      const fuelTankCapacityL =
        assetType === 'vehicle' && Number.isFinite(rawTank) && rawTank >= 5 && rawTank <= 1500
          ? Number(rawTank.toFixed(1))
          : null;
      const color =
        typeof v.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v.color) ? v.color : '#87968D';
      const initialOdometer = Math.max(0, Math.round(Number(v.initialOdometer) || 0));
      const initialOdometerDate =
        typeof v.initialOdometerDate === 'string' && ISO_DATE_RE.test(v.initialOdometerDate.trim())
          ? v.initialOdometerDate.trim()
          : null;
      const initialNights = Math.max(0, Math.min(100_000, Math.round(Number(v.initialNights) || 0)));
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
      const isActive: 0 | 1 = v.isActive === false || v.isActive === 0 ? 0 : 1;
      const createdAt = typeof v.createdAt === 'string' && v.createdAt ? v.createdAt : now;
      const updatedAt = typeof v.updatedAt === 'string' && v.updatedAt ? v.updatedAt : now;

      statements.push(
        bindValues(
          db.prepare(
            `INSERT INTO vehicles (
              id, household_id, asset_type, trailer_type, name, year, make, model, fuel_type,
              fuel_tank_capacity_l, color, initial_odometer, initial_odometer_date, initial_nights,
              purchase_date, purchase_price, purchase_currency, purchase_dealer, vin, license_plate,
              specs_json, notes, is_active, version, deleted_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              asset_type = excluded.asset_type,
              trailer_type = excluded.trailer_type,
              name = excluded.name,
              year = excluded.year,
              make = excluded.make,
              model = excluded.model,
              fuel_type = excluded.fuel_type,
              fuel_tank_capacity_l = excluded.fuel_tank_capacity_l,
              color = excluded.color,
              initial_odometer = excluded.initial_odometer,
              initial_odometer_date = excluded.initial_odometer_date,
              initial_nights = excluded.initial_nights,
              purchase_date = excluded.purchase_date,
              purchase_price = excluded.purchase_price,
              purchase_currency = excluded.purchase_currency,
              purchase_dealer = excluded.purchase_dealer,
              vin = excluded.vin,
              license_plate = excluded.license_plate,
              specs_json = excluded.specs_json,
              notes = excluded.notes,
              is_active = excluded.is_active,
              version = excluded.version,
              deleted_at = NULL,
              updated_at = excluded.updated_at
            WHERE vehicles.household_id = excluded.household_id`
          ),
          v.id,
          householdId,
          assetType,
          trailerType ?? null,
          name,
          year,
          make,
          model,
          fuelType,
          fuelTankCapacityL ?? null,
          color,
          initialOdometer,
          initialOdometerDate ?? null,
          initialNights,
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
      db.prepare('SELECT id, asset_type FROM vehicles WHERE id = ? AND household_id = ?'),
      id,
      householdId
    ).first<{ id: string; asset_type: string }>();

    if (!target) {
      return jsonResponse({ deletedId: id });
    }

    if (target.asset_type === 'trailer') {
      await db.batch([
        bindValues(
          db.prepare(
            'UPDATE trips SET trailer_id = NULL, updated_at = ? WHERE trailer_id = ? AND household_id = ?'
          ),
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            `UPDATE fuel_entries SET trailer_id = NULL
             WHERE trailer_id = ? AND expense_id IN (SELECT id FROM expenses WHERE household_id = ?)`
          ),
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE vehicles SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE vehicle_issues SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_runs SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_templates SET vehicle_id = NULL, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'vehicle' AND entity_id = ? AND household_id = ?"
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
            'UPDATE vehicles SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE trips SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE expenses SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE tire_sets SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE tire_events SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE maintenance_plans SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE vehicle_issues SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_runs SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_templates SET vehicle_id = NULL, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'vehicle' AND entity_id = ? AND household_id = ?"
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
