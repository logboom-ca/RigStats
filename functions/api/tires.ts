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

const ENDPOINT = '/api/tires';

interface TireSetRow {
  id: string;
  household_id: string;
  vehicle_id: string;
  name: string;
  season: string;
  brand: string;
  model: string;
  size: string;
  dot_code: string | null;
  purchase_date: string | null;
  purchase_cost: number | null;
  warranty_km: number | null;
  rotation_interval_km: number;
  initial_tread_depth_mm: number | null;
  installed_date: string | null;
  installed_time: string | null;
  installed_odometer: number | null;
  status: string;
  notes: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface TireEventRow {
  id: string;
  household_id: string;
  vehicle_id: string;
  tire_set_id: string;
  event_type: string;
  date: string;
  time: string | null;
  odometer: number;
  tread_depth_fl: number | null;
  tread_depth_fr: number | null;
  tread_depth_rl: number | null;
  tread_depth_rr: number | null;
  rotation_pattern: string | null;
  notes: string;
  submitted_by: string;
  version?: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

const VALID_SEASONS = new Set(['all_season', 'winter', 'all_terrain', 'summer']);
const VALID_STATUSES = new Set(['mounted', 'stored', 'retired']);
const VALID_EVENT_TYPES = new Set(['mount', 'remove', 'rotate', 'inspect']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

function parseOptionalTread(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 30) return null;
  return Number(n.toFixed(1));
}

function mapTireSetRow(row: TireSetRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleId: row.vehicle_id,
    name: row.name,
    season: VALID_SEASONS.has(row.season) ? row.season : 'all_season',
    brand: row.brand || '',
    model: row.model || '',
    size: row.size || '',
    ...(row.dot_code ? { dotCode: row.dot_code } : {}),
    ...(row.purchase_date && ISO_DATE_RE.test(row.purchase_date)
      ? { purchaseDate: row.purchase_date }
      : {}),
    ...(row.purchase_cost !== null && row.purchase_cost !== undefined
      ? { purchaseCost: Number(row.purchase_cost) }
      : {}),
    ...(row.warranty_km !== null && row.warranty_km !== undefined
      ? { warrantyKm: Math.round(Number(row.warranty_km)) }
      : {}),
    rotationIntervalKm: Math.max(1000, Math.round(Number(row.rotation_interval_km) || 10000)),
    ...(row.initial_tread_depth_mm !== null && row.initial_tread_depth_mm !== undefined
      ? { initialTreadDepthMm: Number(row.initial_tread_depth_mm) }
      : {}),
    ...(row.installed_date && ISO_DATE_RE.test(row.installed_date)
      ? { installedDate: row.installed_date }
      : {}),
    ...(row.installed_time && TIME_RE.test(row.installed_time)
      ? { installedTime: row.installed_time }
      : {}),
    ...(row.installed_odometer !== null && row.installed_odometer !== undefined
      ? { installedOdometer: Math.max(0, Math.round(Number(row.installed_odometer))) }
      : {}),
    status: VALID_STATUSES.has(row.status) ? row.status : 'stored',
    notes: row.notes || '',
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapTireEventRow(row: TireEventRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleId: row.vehicle_id,
    tireSetId: row.tire_set_id,
    eventType: VALID_EVENT_TYPES.has(row.event_type) ? row.event_type : 'inspect',
    date: row.date,
    ...(row.time ? { time: row.time } : {}),
    odometer: Math.max(0, Math.round(Number(row.odometer) || 0)),
    ...(row.tread_depth_fl !== null && row.tread_depth_fl !== undefined
      ? { treadDepthFL: Number(row.tread_depth_fl) }
      : {}),
    ...(row.tread_depth_fr !== null && row.tread_depth_fr !== undefined
      ? { treadDepthFR: Number(row.tread_depth_fr) }
      : {}),
    ...(row.tread_depth_rl !== null && row.tread_depth_rl !== undefined
      ? { treadDepthRL: Number(row.tread_depth_rl) }
      : {}),
    ...(row.tread_depth_rr !== null && row.tread_depth_rr !== undefined
      ? { treadDepthRR: Number(row.tread_depth_rr) }
      : {}),
    ...(row.rotation_pattern ? { rotationPattern: row.rotation_pattern } : {}),
    notes: row.notes || '',
    submittedBy: row.submitted_by || 'Driver',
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

    const householdId = auth.household.householdId;
    const serverTime = new Date().toISOString();
    const after = updatedAfterCheck.value;

    const [setsRes, eventsRes] = await Promise.all([
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM tire_sets WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY name ASC'
            ),
            householdId,
            after,
            after
          ).all<TireSetRow>()
        : bindValues(
            db.prepare('SELECT * FROM tire_sets WHERE household_id = ? ORDER BY name ASC'),
            householdId
          ).all<TireSetRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM tire_events WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY date DESC, time DESC, odometer DESC'
            ),
            householdId,
            after,
            after
          ).all<TireEventRow>()
        : bindValues(
            db.prepare(
              'SELECT * FROM tire_events WHERE household_id = ? ORDER BY date DESC, time DESC, odometer DESC'
            ),
            householdId
          ).all<TireEventRow>(),
    ]);

    const tireSets = [];
    const deletedTireSetIds: string[] = [];
    for (const row of setsRes.results || []) {
      if (row.deleted_at) deletedTireSetIds.push(row.id);
      else tireSets.push(mapTireSetRow(row));
    }

    const tireEvents = [];
    const deletedTireEventIds: string[] = [];
    for (const row of eventsRes.results || []) {
      if (row.deleted_at) deletedTireEventIds.push(row.id);
      else tireEvents.push(mapTireEventRow(row));
    }

    return jsonResponse({ tireSets, tireEvents, deletedTireSetIds, deletedTireEventIds, serverTime });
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

    const parsed = await parseJsonBody<{
      tireSets?: unknown[];
      tireEvents?: unknown[];
      forceOverwriteIds?: unknown[];
    }>(context.request, ENDPOINT);
    if ('response' in parsed) return parsed.response;
    const body = parsed.data;

    const rawSets = Array.isArray(body.tireSets) ? body.tireSets : [];
    const rawEvents = Array.isArray(body.tireEvents) ? body.tireEvents : [];

    if (rawSets.length + rawEvents.length === 0) {
      return jsonResponse({
        syncedSetIds: [],
        syncedEventIds: [],
        updatedSetVersions: {},
        updatedEventVersions: {},
        conflicts: [],
      });
    }
    if (rawSets.length + rawEvents.length > 50) {
      return jsonResponse(
        {
          error: 'Batch limit exceeded (max 50 tire records per request).',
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

    const householdId = auth.household.householdId;
    const defaultDriver = auth.household.driverName || 'Driver';
    const now = new Date().toISOString();

    const [existingSetsRes, existingEventsRes] = await Promise.all([
      bindValues(db.prepare('SELECT * FROM tire_sets WHERE household_id = ?'), householdId).all<TireSetRow>(),
      bindValues(db.prepare('SELECT * FROM tire_events WHERE household_id = ?'), householdId).all<TireEventRow>(),
    ]);
    const existingSetById = new Map<string, TireSetRow>();
    for (const r of existingSetsRes.results || []) {
      existingSetById.set(r.id, r);
    }
    const existingEventById = new Map<string, TireEventRow>();
    for (const r of existingEventsRes.results || []) {
      existingEventById.set(r.id, r);
    }

    const statements = [];
    const syncedSetIds: string[] = [];
    const syncedEventIds: string[] = [];
    const updatedSetVersions: Record<string, number> = {};
    const updatedEventVersions: Record<string, number> = {};
    const conflicts: SyncConflictRecord[] = [];

    for (const item of rawSets) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return jsonResponse(
          { error: 'Each tire set must be an object.', code: 'INVALID_RECORD', endpoint: ENDPOINT },
          400
        );
      }
      const s = item as Record<string, unknown>;
      if (!isValidId(s.id) || !isValidId(s.vehicleId)) {
        return jsonResponse(
          { error: 'Each tire set requires valid id and vehicleId.', code: 'INVALID_ID', endpoint: ENDPOINT },
          400
        );
      }
      const name = String(s.name || '').trim().slice(0, 100);
      if (!name) {
        return jsonResponse(
          { error: 'Tire set name is required.', code: 'MISSING_NAME', endpoint: ENDPOINT },
          400
        );
      }

      const existing = existingSetById.get(s.id);
      const clientVersion = Math.max(1, Math.round(Number(s.version) || 1));
      if (existing && !existing.deleted_at && !forceOverwrite.has(s.id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion < serverVersion) {
          conflicts.push({
            id: s.id,
            entityType: 'tireSet',
            localVersion: clientVersion,
            serverVersion,
            localRecord: s,
            serverRecord: mapTireSetRow(existing),
          });
          continue;
        }
      }

      const nextVersion = existing
        ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      const season = VALID_SEASONS.has(String(s.season)) ? String(s.season) : 'all_season';
      const brand = String(s.brand || '').trim().slice(0, 60);
      const model = String(s.model || '').trim().slice(0, 80);
      const size = String(s.size || '').trim().slice(0, 40);
      const dotCode =
        typeof s.dotCode === 'string' && s.dotCode.trim() ? s.dotCode.trim().slice(0, 32) : null;
      const purchaseDate =
        typeof s.purchaseDate === 'string' && ISO_DATE_RE.test(s.purchaseDate.trim())
          ? s.purchaseDate.trim()
          : null;
      const purchaseCostRaw =
        s.purchaseCost !== undefined && s.purchaseCost !== null && s.purchaseCost !== ''
          ? Number(s.purchaseCost)
          : NaN;
      const purchaseCost =
        Number.isFinite(purchaseCostRaw) && purchaseCostRaw >= 0
          ? Number(purchaseCostRaw.toFixed(2))
          : null;
      const warrantyRaw =
        s.warrantyKm !== undefined && s.warrantyKm !== null && s.warrantyKm !== ''
          ? Number(s.warrantyKm)
          : NaN;
      const warrantyKm =
        Number.isFinite(warrantyRaw) && warrantyRaw >= 1000
          ? Math.min(500_000, Math.round(warrantyRaw))
          : null;
      const rotRaw = Number(s.rotationIntervalKm);
      const rotationIntervalKm =
        Number.isFinite(rotRaw) && rotRaw >= 1000 ? Math.min(100_000, Math.round(rotRaw)) : 10000;
      const initialTreadDepthMm = parseOptionalTread(s.initialTreadDepthMm);
      const installedDate =
        typeof s.installedDate === 'string' && ISO_DATE_RE.test(s.installedDate.trim())
          ? s.installedDate.trim()
          : null;
      const installedTime =
        typeof s.installedTime === 'string' && TIME_RE.test(s.installedTime.trim())
          ? s.installedTime.trim()
          : null;
      const instOdoRaw =
        s.installedOdometer !== undefined && s.installedOdometer !== null && s.installedOdometer !== ''
          ? Number(s.installedOdometer)
          : NaN;
      const installedOdometer =
        Number.isFinite(instOdoRaw) && instOdoRaw >= 0
          ? Math.min(5_000_000, Math.round(instOdoRaw))
          : null;
      const status = VALID_STATUSES.has(String(s.status)) ? String(s.status) : 'stored';
      const notes = String(s.notes || '').trim().slice(0, 500);
      const createdAt = typeof s.createdAt === 'string' && s.createdAt ? s.createdAt : now;
      const updatedAt = typeof s.updatedAt === 'string' && s.updatedAt ? s.updatedAt : now;

      statements.push(
        bindValues(
          db.prepare(
            `INSERT INTO tire_sets (
              id, household_id, vehicle_id, name, season, brand, model, size, dot_code,
              purchase_date, purchase_cost, warranty_km, rotation_interval_km, initial_tread_depth_mm,
              installed_date, installed_time, installed_odometer,
              status, notes, version, deleted_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              vehicle_id = excluded.vehicle_id,
              name = excluded.name,
              season = excluded.season,
              brand = excluded.brand,
              model = excluded.model,
              size = excluded.size,
              dot_code = excluded.dot_code,
              purchase_date = excluded.purchase_date,
              purchase_cost = excluded.purchase_cost,
              warranty_km = excluded.warranty_km,
              rotation_interval_km = excluded.rotation_interval_km,
              initial_tread_depth_mm = excluded.initial_tread_depth_mm,
              installed_date = excluded.installed_date,
              installed_time = excluded.installed_time,
              installed_odometer = excluded.installed_odometer,
              status = excluded.status,
              notes = excluded.notes,
              version = excluded.version,
              deleted_at = NULL,
              updated_at = excluded.updated_at
            WHERE tire_sets.household_id = excluded.household_id`
          ),
          s.id,
          householdId,
          s.vehicleId,
          name,
          season,
          brand,
          model,
          size,
          dotCode ?? null,
          purchaseDate ?? null,
          purchaseCost ?? null,
          warrantyKm ?? null,
          rotationIntervalKm,
          initialTreadDepthMm ?? null,
          installedDate ?? null,
          installedTime ?? null,
          installedOdometer ?? null,
          status,
          notes,
          nextVersion,
          createdAt,
          updatedAt
        )
      );
      syncedSetIds.push(s.id);
      updatedSetVersions[s.id] = nextVersion;
    }

    for (const item of rawEvents) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return jsonResponse(
          { error: 'Each tire event must be an object.', code: 'INVALID_RECORD', endpoint: ENDPOINT },
          400
        );
      }
      const ev = item as Record<string, unknown>;
      if (!isValidId(ev.id) || !isValidId(ev.vehicleId) || !isValidId(ev.tireSetId)) {
        return jsonResponse(
          {
            error: 'Each tire event requires valid id, vehicleId, and tireSetId.',
            code: 'INVALID_ID',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const date = String(ev.date || '').trim();
      if (!ISO_DATE_RE.test(date)) {
        return jsonResponse(
          { error: `Invalid YYYY-MM-DD date on tire event ${ev.id}.`, code: 'INVALID_DATE', endpoint: ENDPOINT },
          400
        );
      }
      const existing = existingEventById.get(ev.id);
      const clientVersion = Math.max(1, Math.round(Number(ev.version) || 1));
      if (existing && !existing.deleted_at && !forceOverwrite.has(ev.id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion < serverVersion) {
          conflicts.push({
            id: ev.id,
            entityType: 'tireEvent',
            localVersion: clientVersion,
            serverVersion,
            localRecord: ev,
            serverRecord: mapTireEventRow(existing),
          });
          continue;
        }
      }

      const nextVersion = existing
        ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      const eventType = VALID_EVENT_TYPES.has(String(ev.eventType))
        ? String(ev.eventType)
        : 'inspect';
      const time =
        typeof ev.time === 'string' && TIME_RE.test(ev.time.trim()) ? ev.time.trim() : null;
      const odometer = Math.max(0, Math.round(Number(ev.odometer) || 0));
      const treadDepthFL = parseOptionalTread(ev.treadDepthFL);
      const treadDepthFR = parseOptionalTread(ev.treadDepthFR);
      const treadDepthRL = parseOptionalTread(ev.treadDepthRL);
      const treadDepthRR = parseOptionalTread(ev.treadDepthRR);
      const rotationPattern =
        typeof ev.rotationPattern === 'string' && ev.rotationPattern.trim()
          ? ev.rotationPattern.trim().slice(0, 60)
          : null;
      const notes = String(ev.notes || '').trim().slice(0, 500);
      const submittedBy =
        String(ev.submittedBy || defaultDriver).trim().slice(0, 80) || defaultDriver;
      const createdAt = typeof ev.createdAt === 'string' && ev.createdAt ? ev.createdAt : now;
      const updatedAt = typeof ev.updatedAt === 'string' && ev.updatedAt ? ev.updatedAt : now;

      statements.push(
        bindValues(
          db.prepare(
            `INSERT INTO tire_events (
              id, household_id, vehicle_id, tire_set_id, event_type, date, time, odometer,
              tread_depth_fl, tread_depth_fr, tread_depth_rl, tread_depth_rr, rotation_pattern,
              notes, submitted_by, version, deleted_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              vehicle_id = excluded.vehicle_id,
              tire_set_id = excluded.tire_set_id,
              event_type = excluded.event_type,
              date = excluded.date,
              time = excluded.time,
              odometer = excluded.odometer,
              tread_depth_fl = excluded.tread_depth_fl,
              tread_depth_fr = excluded.tread_depth_fr,
              tread_depth_rl = excluded.tread_depth_rl,
              tread_depth_rr = excluded.tread_depth_rr,
              rotation_pattern = excluded.rotation_pattern,
              notes = excluded.notes,
              submitted_by = excluded.submitted_by,
              version = excluded.version,
              deleted_at = NULL,
              updated_at = excluded.updated_at
            WHERE tire_events.household_id = excluded.household_id`
          ),
          ev.id,
          householdId,
          ev.vehicleId,
          ev.tireSetId,
          eventType,
          date,
          time ?? null,
          odometer,
          treadDepthFL ?? null,
          treadDepthFR ?? null,
          treadDepthRL ?? null,
          treadDepthRR ?? null,
          rotationPattern ?? null,
          notes,
          submittedBy,
          nextVersion,
          createdAt,
          updatedAt
        )
      );
      syncedEventIds.push(ev.id);
      updatedEventVersions[ev.id] = nextVersion;
    }

    if (statements.length > 0) {
      await db.batch(statements);
    }

    return jsonResponse(
      { syncedSetIds, syncedEventIds, updatedSetVersions, updatedEventVersions, conflicts },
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
    let kind = url.searchParams.get('kind');

    if (!id || !kind) {
      const parsed = await parseJsonBody<{ id?: string; kind?: string }>(context.request, ENDPOINT);
      if ('data' in parsed) {
        id = id || (typeof parsed.data.id === 'string' ? parsed.data.id : null);
        kind = kind || (typeof parsed.data.kind === 'string' ? parsed.data.kind : null);
      }
    }

    if (!isValidId(id) || (kind !== 'set' && kind !== 'event')) {
      return jsonResponse(
        { error: 'Valid id and kind (set|event) are required.', code: 'INVALID_DELETE_PARAMS', endpoint: ENDPOINT },
        400
      );
    }

    const householdId = auth.household.householdId;
    const now = new Date().toISOString();

    if (kind === 'set') {
      await db.batch([
        bindValues(
          db.prepare(
            'UPDATE tire_events SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE tire_set_id = ? AND household_id = ?'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE tire_sets SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'tire_set' AND entity_id = ? AND household_id = ?"
          ),
          now,
          id,
          householdId
        ),
      ]);
    } else {
      await bindValues(
        db.prepare(
          'UPDATE tire_events SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
        ),
        now,
        now,
        id,
        householdId
      ).run();
    }

    return jsonResponse({ deletedId: id, kind });
  }
);
