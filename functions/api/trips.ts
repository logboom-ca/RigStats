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

const ENDPOINT = '/api/trips';

interface TripRow {
  id: string;
  household_id: string;
  vehicle_id: string;
  trailer_id: string | null;
  name: string;
  category: string;
  status: string;
  start_date: string;
  end_date: string | null;
  start_odometer: number | null;
  end_odometer: number | null;
  distance_km: number | null;
  towing: number;
  is_off_road: number;
  waypoints_json: string | null;
  external_ref: string | null;
  notes: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

const VALID_CATEGORIES = new Set(['road_trip', 'business', 'towing', 'personal']);
const VALID_STATUSES = new Set(['planned', 'active', 'completed']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

function sanitizeWaypointsJson(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  let parsed: unknown;
  if (typeof raw === 'string') {
    if (raw.length > 32_000) return null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  } else if (Array.isArray(raw)) {
    parsed = raw;
  } else {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const cleaned = parsed.slice(0, 60).map((wp, idx) => {
    const obj = (wp && typeof wp === 'object' ? wp : {}) as Record<string, unknown>;
    const lat = obj.lat !== undefined && obj.lat !== null && obj.lat !== '' ? Number(obj.lat) : NaN;
    const lng = obj.lng !== undefined && obj.lng !== null && obj.lng !== '' ? Number(obj.lng) : NaN;
    const hasCoords =
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180;
    const odo =
      obj.odometer !== undefined && obj.odometer !== null && obj.odometer !== ''
        ? Number(obj.odometer)
        : NaN;
    const rawTime = typeof obj.time === 'string' ? obj.time.trim() : '';
    const hasTime = TIME_RE.test(rawTime);
    const rawAnchorId = typeof obj.anchorExpenseId === 'string' ? obj.anchorExpenseId.trim() : '';
    const rawAnchorPos = obj.anchorPosition;
    const hasAnchor =
      isValidId(rawAnchorId) && (rawAnchorPos === 'before' || rawAnchorPos === 'after');
    return {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : `wp-${idx + 1}`,
      name: String(obj.name || `Stop ${idx + 1}`).trim().slice(0, 120),
      ...(hasCoords ? { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) } : {}),
      ...(typeof obj.date === 'string' && ISO_DATE_RE.test(obj.date.trim())
        ? { date: obj.date.trim() }
        : {}),
      ...(hasTime ? { time: rawTime } : {}),
      ...(Number.isFinite(odo) && odo >= 0 ? { odometer: Math.round(odo) } : {}),
      ...(typeof obj.notes === 'string' && obj.notes.trim()
        ? { notes: obj.notes.trim().slice(0, 200) }
        : {}),
      ...(hasAnchor
        ? {
            anchorExpenseId: rawAnchorId,
            anchorPosition: rawAnchorPos as 'before' | 'after',
          }
        : {}),
    };
  });
  return cleaned.length > 0 ? JSON.stringify(cleaned) : null;
}

function mapTripRow(row: TripRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleId: row.vehicle_id,
    ...(row.trailer_id ? { trailerId: row.trailer_id } : {}),
    name: row.name,
    category: VALID_CATEGORIES.has(row.category) ? row.category : 'road_trip',
    status: VALID_STATUSES.has(row.status) ? row.status : 'active',
    startDate: row.start_date,
    ...(row.end_date ? { endDate: row.end_date } : {}),
    ...(row.start_odometer !== null && row.start_odometer !== undefined
      ? { startOdometer: Number(row.start_odometer) }
      : {}),
    ...(row.end_odometer !== null && row.end_odometer !== undefined
      ? { endOdometer: Number(row.end_odometer) }
      : {}),
    ...(row.distance_km !== null && row.distance_km !== undefined
      ? { distanceKm: Number(row.distance_km) }
      : {}),
    towing: Number(row.towing) === 1,
    isOffRoad: Number(row.is_off_road) === 1,
    ...(row.waypoints_json ? { waypointsJson: row.waypoints_json } : {}),
    ...(row.external_ref ? { externalRef: row.external_ref } : {}),
    notes: row.notes || '',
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
            'SELECT * FROM trips WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY start_date DESC, created_at DESC'
          ),
          auth.household.householdId,
          updatedAfterCheck.value,
          updatedAfterCheck.value
        )
      : bindValues(
          db.prepare('SELECT * FROM trips WHERE household_id = ? ORDER BY start_date DESC, created_at DESC'),
          auth.household.householdId
        );

    const { results } = await stmt.all<TripRow>();

    const records = [];
    const deletedIds: string[] = [];

    for (const row of results || []) {
      if (row.deleted_at) {
        deletedIds.push(row.id);
      } else {
        records.push(mapTripRow(row));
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
          error: 'Batch limit exceeded (max 50 trips per request).',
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
      db.prepare('SELECT * FROM trips WHERE household_id = ?'),
      householdId
    ).all<TripRow>();
    const existingById = new Map<string, TripRow>();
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
          { error: 'Each trip record must be an object.', code: 'INVALID_RECORD', endpoint: ENDPOINT },
          400
        );
      }
      const t = item as Record<string, unknown>;
      if (!isValidId(t.id) || !isValidId(t.vehicleId)) {
        return jsonResponse(
          { error: 'Each trip requires valid id and vehicleId.', code: 'INVALID_ID', endpoint: ENDPOINT },
          400
        );
      }

      const name = String(t.name || '').trim().slice(0, 100);
      const startDate = String(t.startDate || '').trim();
      if (!name || !ISO_DATE_RE.test(startDate)) {
        return jsonResponse(
          {
            error: 'Trip name and YYYY-MM-DD startDate are required.',
            code: 'INVALID_TRIP_FIELDS',
            endpoint: ENDPOINT,
          },
          400
        );
      }

      const existing = existingById.get(t.id);
      const clientVersion = Math.max(1, Math.round(Number(t.version) || 1));
      if (existing && !existing.deleted_at && !forceOverwrite.has(t.id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion < serverVersion) {
          conflicts.push({
            id: t.id,
            entityType: 'trip',
            localVersion: clientVersion,
            serverVersion,
            localRecord: t,
            serverRecord: mapTripRow(existing),
          });
          continue;
        }
      }

      const nextVersion = existing
        ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      const category = VALID_CATEGORIES.has(String(t.category)) ? String(t.category) : 'road_trip';
      const status = VALID_STATUSES.has(String(t.status)) ? String(t.status) : 'active';
      const endDate =
        typeof t.endDate === 'string' && ISO_DATE_RE.test(t.endDate) ? t.endDate : null;
      const startOdometer =
        t.startOdometer !== undefined &&
        t.startOdometer !== null &&
        t.startOdometer !== '' &&
        Number.isFinite(Number(t.startOdometer))
          ? Math.max(0, Math.round(Number(t.startOdometer)))
          : null;
      const endOdometer =
        t.endOdometer !== undefined &&
        t.endOdometer !== null &&
        t.endOdometer !== '' &&
        Number.isFinite(Number(t.endOdometer))
          ? Math.max(0, Math.round(Number(t.endOdometer)))
          : null;
      const distanceKmRaw =
        t.distanceKm !== undefined &&
        t.distanceKm !== null &&
        t.distanceKm !== '' &&
        Number.isFinite(Number(t.distanceKm))
          ? Math.max(0, Math.round(Number(t.distanceKm)))
          : startOdometer !== null && endOdometer !== null && endOdometer >= startOdometer
          ? endOdometer - startOdometer
          : null;
      const towing: 0 | 1 = t.towing === true || t.towing === 1 || category === 'towing' ? 1 : 0;
      const trailerId = towing === 1 && isValidId(t.trailerId) ? t.trailerId : null;
      const isOffRoad: 0 | 1 = t.isOffRoad === true || t.isOffRoad === 1 ? 1 : 0;
      const waypointsJson = sanitizeWaypointsJson(t.waypointsJson);
      const externalRef =
        typeof t.externalRef === 'string' && t.externalRef.trim()
          ? t.externalRef.trim().slice(0, 120)
          : null;
      const notes = String(t.notes || '').trim().slice(0, 1500);
      const createdAt = typeof t.createdAt === 'string' && t.createdAt ? t.createdAt : now;
      const updatedAt = typeof t.updatedAt === 'string' && t.updatedAt ? t.updatedAt : now;

      statements.push(
        bindValues(
          db.prepare(
            `INSERT INTO trips (
              id, household_id, vehicle_id, trailer_id, name, category, status,
              start_date, end_date, start_odometer, end_odometer, distance_km, towing, is_off_road,
              waypoints_json, external_ref, notes, version, deleted_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              vehicle_id = excluded.vehicle_id,
              trailer_id = excluded.trailer_id,
              name = excluded.name,
              category = excluded.category,
              status = excluded.status,
              start_date = excluded.start_date,
              end_date = excluded.end_date,
              start_odometer = excluded.start_odometer,
              end_odometer = excluded.end_odometer,
              distance_km = excluded.distance_km,
              towing = excluded.towing,
              is_off_road = excluded.is_off_road,
              waypoints_json = excluded.waypoints_json,
              external_ref = excluded.external_ref,
              notes = excluded.notes,
              version = excluded.version,
              deleted_at = NULL,
              updated_at = excluded.updated_at
            WHERE trips.household_id = excluded.household_id`
          ),
          t.id,
          householdId,
          t.vehicleId,
          trailerId ?? null,
          name,
          category,
          status,
          startDate,
          endDate ?? null,
          startOdometer ?? null,
          endOdometer ?? null,
          distanceKmRaw ?? null,
          towing,
          isOffRoad,
          waypointsJson ?? null,
          externalRef ?? null,
          notes,
          nextVersion,
          createdAt,
          updatedAt
        )
      );
      syncedIds.push(t.id);
      updatedVersions[t.id] = nextVersion;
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
        { error: 'Valid trip id is required.', code: 'INVALID_ID', endpoint: ENDPOINT },
        400
      );
    }

    const now = new Date().toISOString();
    const householdId = auth.household.householdId;

    await db.batch([
      bindValues(
        db.prepare(
          'UPDATE expenses SET trip_id = NULL, updated_at = ? WHERE trip_id = ? AND household_id = ?'
        ),
        now,
        id,
        householdId
      ),
      bindValues(
        db.prepare(
          'UPDATE trips SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
        ),
        now,
        now,
        id,
        householdId
      ),
      bindValues(
        db.prepare(
          "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'trip' AND entity_id = ? AND household_id = ?"
        ),
        now,
        id,
        householdId
      ),
    ]);

    return jsonResponse({ deletedId: id });
  }
);
