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
  householdId: string;
  vehicleId: string;
  name: string;
  season: string;
  brand: string;
  model: string;
  size: string;
  dotCode: string | null;
  purchaseDate: string | null;
  purchaseCost: number | null;
  warrantyKm: number | null;
  rotationIntervalKm: number;
  initialTreadDepthMm: number | null;
  installedDate: string | null;
  installedTime: string | null;
  installedOdometer: number | null;
  status: string;
  notes: string;
  version: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface TireEventRow {
  id: string;
  householdId: string;
  vehicleId: string;
  tireSetId: string;
  eventType: string;
  date: string;
  time: string | null;
  odometer: number;
  treadDepthFL: number | null;
  treadDepthFR: number | null;
  treadDepthRL: number | null;
  treadDepthRR: number | null;
  rotationPattern: string | null;
  notes: string;
  submittedBy: string;
  version?: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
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
    householdId: row.householdId,
    vehicleId: row.vehicleId,
    name: row.name,
    season: VALID_SEASONS.has(row.season) ? row.season : 'all_season',
    brand: row.brand || '',
    model: row.model || '',
    size: row.size || '',
    ...(row.dotCode ? { dotCode: row.dotCode } : {}),
    ...(row.purchaseDate && ISO_DATE_RE.test(row.purchaseDate)
      ? { purchaseDate: row.purchaseDate }
      : {}),
    ...(row.purchaseCost !== null && row.purchaseCost !== undefined
      ? { purchaseCost: Number(row.purchaseCost) }
      : {}),
    ...(row.warrantyKm !== null && row.warrantyKm !== undefined
      ? { warrantyKm: Math.round(Number(row.warrantyKm)) }
      : {}),
    rotationIntervalKm: Math.max(1000, Math.round(Number(row.rotationIntervalKm) || 10000)),
    ...(row.initialTreadDepthMm !== null && row.initialTreadDepthMm !== undefined
      ? { initialTreadDepthMm: Number(row.initialTreadDepthMm) }
      : {}),
    ...(row.installedDate && ISO_DATE_RE.test(row.installedDate)
      ? { installedDate: row.installedDate }
      : {}),
    ...(row.installedTime && TIME_RE.test(row.installedTime)
      ? { installedTime: row.installedTime }
      : {}),
    ...(row.installedOdometer !== null && row.installedOdometer !== undefined
      ? { installedOdometer: Math.max(0, Math.round(Number(row.installedOdometer))) }
      : {}),
    status: VALID_STATUSES.has(row.status) ? row.status : 'stored',
    notes: row.notes || '',
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    syncStatus: 'synced' as const,
  };
}

function mapTireEventRow(row: TireEventRow) {
  return {
    id: row.id,
    householdId: row.householdId,
    vehicleId: row.vehicleId,
    tireSetId: row.tireSetId,
    eventType: VALID_EVENT_TYPES.has(row.eventType) ? row.eventType : 'inspect',
    date: row.date,
    ...(row.time ? { time: row.time } : {}),
    odometer: Math.max(0, Math.round(Number(row.odometer) || 0)),
    ...(row.treadDepthFL !== null && row.treadDepthFL !== undefined
      ? { treadDepthFL: Number(row.treadDepthFL) }
      : {}),
    ...(row.treadDepthFR !== null && row.treadDepthFR !== undefined
      ? { treadDepthFR: Number(row.treadDepthFR) }
      : {}),
    ...(row.treadDepthRL !== null && row.treadDepthRL !== undefined
      ? { treadDepthRL: Number(row.treadDepthRL) }
      : {}),
    ...(row.treadDepthRR !== null && row.treadDepthRR !== undefined
      ? { treadDepthRR: Number(row.treadDepthRR) }
      : {}),
    ...(row.rotationPattern ? { rotationPattern: row.rotationPattern } : {}),
    notes: row.notes || '',
    submittedBy: row.submittedBy || 'Driver',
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

    const householdId = auth.household.householdId;
    const serverTime = new Date().toISOString();
    const after = updatedAfterCheck.value;

    const [setsRes, eventsRes] = await Promise.all([
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM tire_sets WHERE householdId = ? AND (updatedAt > ? OR (deletedAt IS NOT NULL AND deletedAt > ?)) ORDER BY name ASC'
            ),
            householdId,
            after,
            after
          ).all<TireSetRow>()
        : bindValues(
            db.prepare('SELECT * FROM tire_sets WHERE householdId = ? ORDER BY name ASC'),
            householdId
          ).all<TireSetRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM tire_events WHERE householdId = ? AND (updatedAt > ? OR (deletedAt IS NOT NULL AND deletedAt > ?)) ORDER BY date DESC, time DESC, odometer DESC'
            ),
            householdId,
            after,
            after
          ).all<TireEventRow>()
        : bindValues(
            db.prepare(
              'SELECT * FROM tire_events WHERE householdId = ? ORDER BY date DESC, time DESC, odometer DESC'
            ),
            householdId
          ).all<TireEventRow>(),
    ]);

    const tireSets = [];
    const deletedTireSetIds: string[] = [];
    for (const row of setsRes.results || []) {
      if (row.deletedAt) deletedTireSetIds.push(row.id);
      else tireSets.push(mapTireSetRow(row));
    }

    const tireEvents = [];
    const deletedTireEventIds: string[] = [];
    for (const row of eventsRes.results || []) {
      if (row.deletedAt) deletedTireEventIds.push(row.id);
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
    const now = new Date().toISOString();

    const [existingSetsRes, existingEventsRes] = await Promise.all([
      bindValues(db.prepare('SELECT * FROM tire_sets WHERE householdId = ?'), householdId).all<TireSetRow>(),
      bindValues(db.prepare('SELECT * FROM tire_events WHERE householdId = ?'), householdId).all<TireEventRow>(),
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
      if (existing && !existing.deletedAt && !forceOverwrite.has(s.id)) {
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
              id, householdId, vehicleId, name, season, brand, model, size, dotCode,
              purchaseDate, purchaseCost, warrantyKm, rotationIntervalKm, initialTreadDepthMm,
              installedDate, installedTime, installedOdometer,
              status, notes, version, deletedAt, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              vehicleId = excluded.vehicleId,
              name = excluded.name,
              season = excluded.season,
              brand = excluded.brand,
              model = excluded.model,
              size = excluded.size,
              dotCode = excluded.dotCode,
              purchaseDate = excluded.purchaseDate,
              purchaseCost = excluded.purchaseCost,
              warrantyKm = excluded.warrantyKm,
              rotationIntervalKm = excluded.rotationIntervalKm,
              initialTreadDepthMm = excluded.initialTreadDepthMm,
              installedDate = excluded.installedDate,
              installedTime = excluded.installedTime,
              installedOdometer = excluded.installedOdometer,
              status = excluded.status,
              notes = excluded.notes,
              version = excluded.version,
              deletedAt = NULL,
              updatedAt = excluded.updatedAt
            WHERE tire_sets.householdId = excluded.householdId`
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
      if (existing && !existing.deletedAt && !forceOverwrite.has(ev.id)) {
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
      const submittedBy = String(ev.submittedBy || 'Driver').trim().slice(0, 80) || 'Driver';
      const createdAt = typeof ev.createdAt === 'string' && ev.createdAt ? ev.createdAt : now;
      const updatedAt = typeof ev.updatedAt === 'string' && ev.updatedAt ? ev.updatedAt : now;

      statements.push(
        bindValues(
          db.prepare(
            `INSERT INTO tire_events (
              id, householdId, vehicleId, tireSetId, eventType, date, time, odometer,
              treadDepthFL, treadDepthFR, treadDepthRL, treadDepthRR, rotationPattern,
              notes, submittedBy, version, deletedAt, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              vehicleId = excluded.vehicleId,
              tireSetId = excluded.tireSetId,
              eventType = excluded.eventType,
              date = excluded.date,
              time = excluded.time,
              odometer = excluded.odometer,
              treadDepthFL = excluded.treadDepthFL,
              treadDepthFR = excluded.treadDepthFR,
              treadDepthRL = excluded.treadDepthRL,
              treadDepthRR = excluded.treadDepthRR,
              rotationPattern = excluded.rotationPattern,
              notes = excluded.notes,
              submittedBy = excluded.submittedBy,
              version = excluded.version,
              deletedAt = NULL,
              updatedAt = excluded.updatedAt
            WHERE tire_events.householdId = excluded.householdId`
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
            'UPDATE tire_events SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE tireSetId = ? AND householdId = ?'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE tire_sets SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deletedAt = ? WHERE entityType = 'tire_set' AND entityId = ? AND householdId = ?"
          ),
          now,
          id,
          householdId
        ),
      ]);
    } else {
      await bindValues(
        db.prepare(
          'UPDATE tire_events SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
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
