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

const ENDPOINT = '/api/checklists';

interface ChecklistTemplateRow {
  id: string;
  household_id: string;
  vehicle_id: string | null;
  title: string;
  category: string;
  asset_scope: string;
  interval_months: number | null;
  interval_km: number | null;
  due_month: number | null;
  items_json: string;
  is_preset: number;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ChecklistRunRow {
  id: string;
  household_id: string;
  template_id: string;
  vehicle_id: string;
  title: string;
  status: string;
  started_date: string;
  completed_date: string | null;
  odometer: number | null;
  results_json: string;
  notes: string;
  submitted_by: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_CATEGORIES = new Set(['seasonal', 'pre_trip', 'battery', 'safety', 'maintenance', 'other']);
const VALID_ASSET_SCOPES = new Set(['all', 'vehicle', 'trailer']);
const VALID_RUN_STATUSES = new Set(['in_progress', 'completed']);
const VALID_ITEM_STATUSES = new Set(['pending', 'pass', 'flagged', 'na']);

function parseOptionalIntRange(val: unknown, min: number, max: number): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) return null;
  return rounded;
}

function sanitizeItemsJson(raw: unknown): string {
  let parsed: unknown;
  if (typeof raw === 'string') {
    if (raw.length > 32_000) return '[]';
    try {
      parsed = JSON.parse(raw);
    } catch {
      return '[]';
    }
  } else if (Array.isArray(raw)) {
    parsed = raw;
  } else {
    return '[]';
  }
  if (!Array.isArray(parsed)) return '[]';
  const cleaned = parsed
    .slice(0, 80)
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') return null;
      const obj = entry as Record<string, unknown>;
      const label = String(obj.label || '').trim().slice(0, 160);
      if (!label) return null;
      const section = String(obj.section || '').trim().slice(0, 60);
      const readingLabel = String(obj.readingLabel || '').trim().slice(0, 40);
      const readingUnit = String(obj.readingUnit || '').trim().slice(0, 20);
      const guidance = String(obj.guidance || '').trim().slice(0, 240);
      return {
        id:
          typeof obj.id === 'string' && obj.id.trim()
            ? obj.id.trim().slice(0, 64)
            : `item-${idx + 1}`,
        label,
        ...(section ? { section } : {}),
        ...(readingLabel ? { readingLabel } : {}),
        ...(readingUnit ? { readingUnit } : {}),
        ...(guidance ? { guidance } : {}),
      };
    })
    .filter(Boolean);
  const serialized = JSON.stringify(cleaned);
  return serialized.length <= 32_000 ? serialized : '[]';
}

function sanitizeResultsJson(raw: unknown): string {
  let parsed: unknown;
  if (typeof raw === 'string') {
    if (raw.length > 32_000) return '[]';
    try {
      parsed = JSON.parse(raw);
    } catch {
      return '[]';
    }
  } else if (Array.isArray(raw)) {
    parsed = raw;
  } else {
    return '[]';
  }
  if (!Array.isArray(parsed)) return '[]';
  const cleaned = parsed
    .slice(0, 80)
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') return null;
      const obj = entry as Record<string, unknown>;
      const label = String(obj.label || '').trim().slice(0, 160);
      if (!label) return null;
      const section = String(obj.section || '').trim().slice(0, 60);
      const readingLabel = String(obj.readingLabel || '').trim().slice(0, 40);
      const readingUnit = String(obj.readingUnit || '').trim().slice(0, 20);
      const guidance = String(obj.guidance || '').trim().slice(0, 240);
      const status = VALID_ITEM_STATUSES.has(String(obj.status)) ? String(obj.status) : 'pending';
      const reading = String(obj.reading || '').trim().slice(0, 60);
      const notes = String(obj.notes || '').trim().slice(0, 300);
      const linkedIssueId = isValidId(obj.linkedIssueId) ? obj.linkedIssueId : undefined;
      return {
        itemId:
          typeof obj.itemId === 'string' && obj.itemId.trim()
            ? obj.itemId.trim().slice(0, 64)
            : `item-${idx + 1}`,
        label,
        ...(section ? { section } : {}),
        ...(readingLabel ? { readingLabel } : {}),
        ...(readingUnit ? { readingUnit } : {}),
        ...(guidance ? { guidance } : {}),
        status,
        ...(reading ? { reading } : {}),
        ...(notes ? { notes } : {}),
        ...(linkedIssueId ? { linkedIssueId } : {}),
      };
    })
    .filter(Boolean);
  const serialized = JSON.stringify(cleaned);
  return serialized.length <= 32_000 ? serialized : '[]';
}

function mapTemplateRow(row: ChecklistTemplateRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    ...(row.vehicle_id ? { vehicleId: row.vehicle_id } : {}),
    title: row.title,
    category: VALID_CATEGORIES.has(row.category) ? row.category : 'seasonal',
    assetScope: VALID_ASSET_SCOPES.has(row.asset_scope) ? row.asset_scope : 'all',
    ...(row.interval_months !== null &&
    row.interval_months !== undefined &&
    Number(row.interval_months) >= 1
      ? { intervalMonths: Math.round(Number(row.interval_months)) }
      : {}),
    ...(row.interval_km !== null && row.interval_km !== undefined && Number(row.interval_km) >= 1
      ? { intervalKm: Math.round(Number(row.interval_km)) }
      : {}),
    ...(row.due_month !== null &&
    row.due_month !== undefined &&
    Number(row.due_month) >= 1 &&
    Number(row.due_month) <= 12
      ? { dueMonth: Math.round(Number(row.due_month)) }
      : {}),
    itemsJson: row.items_json || '[]',
    isPreset: row.is_preset === 1,
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapRunRow(row: ChecklistRunRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    templateId: row.template_id,
    vehicleId: row.vehicle_id,
    title: row.title,
    status: VALID_RUN_STATUSES.has(row.status) ? row.status : 'in_progress',
    startedDate: row.started_date,
    ...(row.completed_date && ISO_DATE_RE.test(row.completed_date)
      ? { completedDate: row.completed_date }
      : {}),
    ...(row.odometer !== null && row.odometer !== undefined && Number(row.odometer) >= 0
      ? { odometer: Math.round(Number(row.odometer)) }
      : {}),
    resultsJson: row.results_json || '[]',
    notes: row.notes || '',
    completedBy: row.submitted_by || 'Driver',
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

    const [tplRes, runRes] = await Promise.all([
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM checklist_templates WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY title ASC'
            ),
            householdId,
            after,
            after
          ).all<ChecklistTemplateRow>()
        : bindValues(
            db.prepare('SELECT * FROM checklist_templates WHERE household_id = ? ORDER BY title ASC'),
            householdId
          ).all<ChecklistTemplateRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM checklist_runs WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY started_date DESC, created_at DESC'
            ),
            householdId,
            after,
            after
          ).all<ChecklistRunRow>()
        : bindValues(
            db.prepare(
              'SELECT * FROM checklist_runs WHERE household_id = ? ORDER BY started_date DESC, created_at DESC'
            ),
            householdId
          ).all<ChecklistRunRow>(),
    ]);

    const templates = [];
    const deletedTemplateIds: string[] = [];
    for (const row of tplRes.results || []) {
      if (row.deleted_at) deletedTemplateIds.push(row.id);
      else templates.push(mapTemplateRow(row));
    }

    const runs = [];
    const deletedRunIds: string[] = [];
    for (const row of runRes.results || []) {
      if (row.deleted_at) deletedRunIds.push(row.id);
      else runs.push(mapRunRow(row));
    }

    return jsonResponse({ templates, runs, deletedTemplateIds, deletedRunIds, serverTime });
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
      templates?: unknown[];
      runs?: unknown[];
      forceOverwriteIds?: unknown[];
    }>(context.request, ENDPOINT);
    if ('response' in parsed) return parsed.response;
    const body = parsed.data;

    const rawTemplates = Array.isArray(body.templates) ? body.templates : [];
    const rawRuns = Array.isArray(body.runs) ? body.runs : [];

    if (rawTemplates.length + rawRuns.length === 0) {
      return jsonResponse({
        syncedTemplateIds: [],
        syncedRunIds: [],
        updatedTemplateVersions: {},
        updatedRunVersions: {},
        conflicts: [],
      });
    }
    if (rawTemplates.length + rawRuns.length > 60) {
      return jsonResponse(
        {
          error: 'Batch limit exceeded (max 60 checklist records per request).',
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

    const [existingTplsRes, existingRunsRes, vehiclesRes] = await Promise.all([
      bindValues(
        db.prepare('SELECT * FROM checklist_templates WHERE household_id = ?'),
        householdId
      ).all<ChecklistTemplateRow>(),
      bindValues(
        db.prepare('SELECT * FROM checklist_runs WHERE household_id = ?'),
        householdId
      ).all<ChecklistRunRow>(),
      bindValues(
        db.prepare('SELECT id FROM vehicles WHERE household_id = ?'),
        householdId
      ).all<{ id: string }>(),
    ]);

    const existingTplById = new Map<string, ChecklistTemplateRow>();
    const knownTemplateIds = new Set<string>();
    for (const r of existingTplsRes.results || []) {
      existingTplById.set(r.id, r);
      knownTemplateIds.add(r.id);
    }

    const existingRunById = new Map<string, ChecklistRunRow>();
    for (const r of existingRunsRes.results || []) {
      existingRunById.set(r.id, r);
    }

    const householdVehicleIds = new Set((vehiclesRes.results || []).map((v) => v.id));

    const statements = [];
    const syncedTemplateIds: string[] = [];
    const syncedRunIds: string[] = [];
    const updatedTemplateVersions: Record<string, number> = {};
    const updatedRunVersions: Record<string, number> = {};
    const conflicts: SyncConflictRecord[] = [];

    for (const item of rawTemplates) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return jsonResponse(
          { error: 'Each checklist template must be an object.', code: 'INVALID_RECORD', endpoint: ENDPOINT },
          400
        );
      }
      const t = item as Record<string, unknown>;
      if (!isValidId(t.id)) {
        return jsonResponse(
          { error: 'Each checklist template requires a valid id.', code: 'INVALID_ID', endpoint: ENDPOINT },
          400
        );
      }
      const title = String(t.title || '').trim().slice(0, 120);
      if (!title) {
        return jsonResponse(
          { error: 'Checklist template title is required.', code: 'MISSING_TITLE', endpoint: ENDPOINT },
          400
        );
      }

      const existing = existingTplById.get(t.id);
      const clientVersion = Math.max(1, Math.round(Number(t.version) || 1));
      if (existing && !existing.deleted_at && !forceOverwrite.has(t.id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion < serverVersion) {
          conflicts.push({
            id: t.id,
            entityType: 'checklistTemplate',
            localVersion: clientVersion,
            serverVersion,
            localRecord: t,
            serverRecord: mapTemplateRow(existing),
          });
          continue;
        }
      }

      const nextVersion = existing
        ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      const rawVehicleId = isValidId(t.vehicleId) ? t.vehicleId : null;
      const vehicleId = rawVehicleId && householdVehicleIds.has(rawVehicleId) ? rawVehicleId : null;
      const category = VALID_CATEGORIES.has(String(t.category)) ? String(t.category) : 'seasonal';
      const assetScope = VALID_ASSET_SCOPES.has(String(t.assetScope)) ? String(t.assetScope) : 'all';
      const intervalMonths = parseOptionalIntRange(t.intervalMonths, 1, 120);
      const intervalKm = parseOptionalIntRange(t.intervalKm, 100, 1_000_000);
      const dueMonth = parseOptionalIntRange(t.dueMonth, 1, 12);
      const itemsJson = sanitizeItemsJson(t.itemsJson);
      const isPreset: 0 | 1 = t.isPreset === true || t.isPreset === 1 ? 1 : 0;
      const createdAt = typeof t.createdAt === 'string' && t.createdAt ? t.createdAt : now;
      const updatedAt = typeof t.updatedAt === 'string' && t.updatedAt ? t.updatedAt : now;

      statements.push(
        bindValues(
          db.prepare(
            `INSERT INTO checklist_templates (
              id, household_id, vehicle_id, title, category, asset_scope,
              interval_months, interval_km, due_month, items_json, is_preset,
              version, deleted_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              vehicle_id = excluded.vehicle_id,
              title = excluded.title,
              category = excluded.category,
              asset_scope = excluded.asset_scope,
              interval_months = excluded.interval_months,
              interval_km = excluded.interval_km,
              due_month = excluded.due_month,
              items_json = excluded.items_json,
              is_preset = excluded.is_preset,
              version = excluded.version,
              deleted_at = NULL,
              updated_at = excluded.updated_at
            WHERE checklist_templates.household_id = excluded.household_id`
          ),
          t.id,
          householdId,
          vehicleId ?? null,
          title,
          category,
          assetScope,
          intervalMonths ?? null,
          intervalKm ?? null,
          dueMonth ?? null,
          itemsJson,
          isPreset,
          nextVersion,
          createdAt,
          updatedAt
        )
      );
      syncedTemplateIds.push(t.id);
      knownTemplateIds.add(t.id);
      updatedTemplateVersions[t.id] = nextVersion;
    }

    for (const item of rawRuns) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return jsonResponse(
          { error: 'Each checklist run must be an object.', code: 'INVALID_RECORD', endpoint: ENDPOINT },
          400
        );
      }
      const r = item as Record<string, unknown>;
      if (!isValidId(r.id) || !isValidId(r.templateId) || !isValidId(r.vehicleId)) {
        return jsonResponse(
          {
            error: 'Each checklist run requires valid id, templateId, and vehicleId.',
            code: 'INVALID_ID',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      if (!householdVehicleIds.has(r.vehicleId)) {
        return jsonResponse(
          {
            error: 'Referenced vehicle or trailer was not found in this household.',
            code: 'MISSING_PARENT_VEHICLE',
            hint: 'Sync vehicles first, then retry checklist sync.',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      if (!knownTemplateIds.has(r.templateId)) {
        return jsonResponse(
          {
            error: 'Referenced checklist template was not found in this household.',
            code: 'MISSING_PARENT_TEMPLATE',
            hint: 'Sync checklist templates first, then retry.',
            endpoint: ENDPOINT,
          },
          400
        );
      }

      const title = String(r.title || '').trim().slice(0, 120);
      if (!title) {
        return jsonResponse(
          { error: 'Checklist run title is required.', code: 'MISSING_TITLE', endpoint: ENDPOINT },
          400
        );
      }
      const startedDate = String(r.startedDate || '').trim();
      if (!ISO_DATE_RE.test(startedDate)) {
        return jsonResponse(
          {
            error: `Invalid YYYY-MM-DD startedDate on run ${r.id}.`,
            code: 'INVALID_DATE',
            endpoint: ENDPOINT,
          },
          400
        );
      }

      const existing = existingRunById.get(r.id);
      const clientVersion = Math.max(1, Math.round(Number(r.version) || 1));
      if (existing && !existing.deleted_at && !forceOverwrite.has(r.id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion < serverVersion) {
          conflicts.push({
            id: r.id,
            entityType: 'checklistRun',
            localVersion: clientVersion,
            serverVersion,
            localRecord: r,
            serverRecord: mapRunRow(existing),
          });
          continue;
        }
      }

      const nextVersion = existing
        ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      const status = VALID_RUN_STATUSES.has(String(r.status)) ? String(r.status) : 'in_progress';
      const completedDate =
        status === 'completed'
          ? typeof r.completedDate === 'string' && ISO_DATE_RE.test(r.completedDate.trim())
            ? r.completedDate.trim()
            : startedDate
          : null;
      const odometer = parseOptionalIntRange(r.odometer, 0, 10_000_000);
      const resultsJson = sanitizeResultsJson(r.resultsJson);
      const notes = String(r.notes || '').trim().slice(0, 4000);
      const submittedBy =
        String(r.completedBy || r.submittedBy || defaultDriver).trim().slice(0, 80) ||
        defaultDriver;
      const createdAt = typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : now;
      const updatedAt = typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : now;

      statements.push(
        bindValues(
          db.prepare(
            `INSERT INTO checklist_runs (
              id, household_id, template_id, vehicle_id, title, status,
              started_date, completed_date, odometer, results_json, notes, submitted_by,
              version, deleted_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              template_id = excluded.template_id,
              vehicle_id = excluded.vehicle_id,
              title = excluded.title,
              status = excluded.status,
              started_date = excluded.started_date,
              completed_date = excluded.completed_date,
              odometer = excluded.odometer,
              results_json = excluded.results_json,
              notes = excluded.notes,
              submitted_by = excluded.submitted_by,
              version = excluded.version,
              deleted_at = NULL,
              updated_at = excluded.updated_at
            WHERE checklist_runs.household_id = excluded.household_id`
          ),
          r.id,
          householdId,
          r.templateId,
          r.vehicleId,
          title,
          status,
          startedDate,
          completedDate ?? null,
          odometer ?? null,
          resultsJson,
          notes,
          submittedBy,
          nextVersion,
          createdAt,
          updatedAt
        )
      );
      syncedRunIds.push(r.id);
      updatedRunVersions[r.id] = nextVersion;
    }

    if (statements.length > 0) {
      await db.batch(statements);
    }

    return jsonResponse(
      {
        syncedTemplateIds,
        syncedRunIds,
        updatedTemplateVersions,
        updatedRunVersions,
        conflicts,
      },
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

    let kind = url.searchParams.get('kind');
    let id = url.searchParams.get('id');

    if (!id || !kind) {
      const parsed = await parseJsonBody<{ kind?: string; id?: string }>(context.request, ENDPOINT);
      if ('data' in parsed) {
        kind = kind || (typeof parsed.data.kind === 'string' ? parsed.data.kind : null);
        id = id || (typeof parsed.data.id === 'string' ? parsed.data.id : null);
      }
    }

    if (!isValidId(id) || (kind !== 'template' && kind !== 'run')) {
      return jsonResponse(
        {
          error: 'Valid kind (template|run) and id are required.',
          code: 'INVALID_DELETE_PARAMS',
          endpoint: ENDPOINT,
        },
        400
      );
    }

    const householdId = auth.household.householdId;
    const now = new Date().toISOString();

    if (kind === 'template') {
      await db.batch([
        bindValues(
          db.prepare(
            'UPDATE checklist_templates SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'checklist_run' AND household_id = ? AND entity_id IN (SELECT id FROM checklist_runs WHERE template_id = ? AND household_id = ?)"
          ),
          now,
          householdId,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_runs SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE template_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          id,
          householdId
        ),
      ]);
    } else {
      await db.batch([
        bindValues(
          db.prepare(
            'UPDATE checklist_runs SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          id,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'checklist_run' AND entity_id = ? AND household_id = ?"
          ),
          now,
          id,
          householdId
        ),
      ]);
    }

    return jsonResponse({ deletedKind: kind, deletedId: id });
  }
);
