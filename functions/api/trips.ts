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
  householdId: string;
  vehicleId: string;
  trailerId: string | null;
  name: string;
  category: string;
  status: string;
  startDate: string;
  endDate: string | null;
  startOdometer: number | null;
  endOdometer: number | null;
  towing: number;
  isOffRoad: number;
  waypointsJson: string | null;
  notes: string;
  version: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const VALID_CATEGORIES = new Set(['road_trip', 'business', 'towing', 'personal']);
const VALID_STATUSES = new Set(['planned', 'active', 'completed']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
    return {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : `wp-${idx + 1}`,
      name: String(obj.name || `Stop ${idx + 1}`).trim().slice(0, 120),
      ...(hasCoords ? { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) } : {}),
      ...(typeof obj.date === 'string' && ISO_DATE_RE.test(obj.date.trim())
        ? { date: obj.date.trim() }
        : {}),
      ...(Number.isFinite(odo) && odo >= 0 ? { odometer: Math.round(odo) } : {}),
      ...(typeof obj.notes === 'string' && obj.notes.trim()
        ? { notes: obj.notes.trim().slice(0, 200) }
        : {}),
    };
  });
  return cleaned.length > 0 ? JSON.stringify(cleaned) : null;
}

function mapTripRow(row: TripRow) {
  return {
    id: row.id,
    householdId: row.householdId,
    vehicleId: row.vehicleId,
    ...(row.trailerId ? { trailerId: row.trailerId } : {}),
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
    towing: Number(row.towing) === 1,
    isOffRoad: Number(row.isOffRoad) === 1,
    ...(row.waypointsJson ? { waypointsJson: row.waypointsJson } : {}),
    notes: row.notes || '',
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
            'SELECT * FROM trips WHERE householdId = ? AND (updatedAt > ? OR (deletedAt IS NOT NULL AND deletedAt > ?)) ORDER BY startDate DESC, createdAt DESC'
          ),
          auth.household.householdId,
          updatedAfterCheck.value,
          updatedAfterCheck.value
        )
      : bindValues(
          db.prepare('SELECT * FROM trips WHERE householdId = ? ORDER BY startDate DESC, createdAt DESC'),
          auth.household.householdId
        );

    const { results } = await stmt.all<TripRow>();

    const records = [];
    const deletedIds: string[] = [];

    for (const row of results || []) {
      if (row.deletedAt) {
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
      db.prepare('SELECT * FROM trips WHERE householdId = ?'),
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
      if (existing && !existing.deletedAt && !forceOverwrite.has(t.id)) {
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
      const towing = t.towing === true || t.towing === 1 || category === 'towing' ? 1 : 0;
      const trailerId = towing === 1 && isValidId(t.trailerId) ? t.trailerId : null;
      const isOffRoad = t.isOffRoad === true || t.isOffRoad === 1 ? 1 : 0;
      const waypointsJson = sanitizeWaypointsJson(t.waypointsJson);
      const notes = String(t.notes || '').trim().slice(0, 1500);
      const createdAt = typeof t.createdAt === 'string' && t.createdAt ? t.createdAt : now;
      const updatedAt = typeof t.updatedAt === 'string' && t.updatedAt ? t.updatedAt : now;

      statements.push(
        bindValues(
          db.prepare(
            `INSERT INTO trips (
              id, householdId, vehicleId, trailerId, name, category, status,
              startDate, endDate, startOdometer, endOdometer, towing, isOffRoad,
              waypointsJson, notes, version, deletedAt, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              vehicleId = excluded.vehicleId,
              trailerId = excluded.trailerId,
              name = excluded.name,
              category = excluded.category,
              status = excluded.status,
              startDate = excluded.startDate,
              endDate = excluded.endDate,
              startOdometer = excluded.startOdometer,
              endOdometer = excluded.endOdometer,
              towing = excluded.towing,
              isOffRoad = excluded.isOffRoad,
              waypointsJson = excluded.waypointsJson,
              notes = excluded.notes,
              version = excluded.version,
              deletedAt = NULL,
              updatedAt = excluded.updatedAt
            WHERE trips.householdId = excluded.householdId`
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
          towing,
          isOffRoad,
          waypointsJson ?? null,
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
        db.prepare('UPDATE expenses SET tripId = NULL, updatedAt = ? WHERE tripId = ? AND householdId = ?'),
        now,
        id,
        householdId
      ),
      bindValues(
        db.prepare(
          'UPDATE trips SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
        ),
        now,
        now,
        id,
        householdId
      ),
      bindValues(
        db.prepare(
          "UPDATE attachments SET deletedAt = ? WHERE entityType = 'trip' AND entityId = ? AND householdId = ?"
        ),
        now,
        id,
        householdId
      ),
    ]);

    return jsonResponse({ deletedId: id });
  }
);
