import { isValidId, jsonResponse, parseUpdatedAfterParam, requireHouseholdAuth } from './_auth';
import type { PagesContext, SyncConflictRecord } from './_types';

interface ChecklistTemplateRow {
  id: string;
  householdId: string;
  vehicleId: string | null;
  title: string;
  category: string;
  assetScope: string;
  intervalMonths: number | null;
  intervalKm: number | null;
  dueMonth: number | null;
  itemsJson: string;
  isPreset: number;
  version: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ChecklistRunRow {
  id: string;
  householdId: string;
  templateId: string;
  vehicleId: string;
  title: string;
  status: string;
  startedDate: string;
  completedDate: string | null;
  odometer: number | null;
  resultsJson: string;
  notes: string;
  completedBy: string;
  version: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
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
    householdId: row.householdId,
    ...(row.vehicleId ? { vehicleId: row.vehicleId } : {}),
    title: row.title,
    category: VALID_CATEGORIES.has(row.category) ? row.category : 'seasonal',
    assetScope: VALID_ASSET_SCOPES.has(row.assetScope) ? row.assetScope : 'all',
    ...(row.intervalMonths !== null && row.intervalMonths !== undefined && Number(row.intervalMonths) >= 1
      ? { intervalMonths: Math.round(Number(row.intervalMonths)) }
      : {}),
    ...(row.intervalKm !== null && row.intervalKm !== undefined && Number(row.intervalKm) >= 1
      ? { intervalKm: Math.round(Number(row.intervalKm)) }
      : {}),
    ...(row.dueMonth !== null &&
    row.dueMonth !== undefined &&
    Number(row.dueMonth) >= 1 &&
    Number(row.dueMonth) <= 12
      ? { dueMonth: Math.round(Number(row.dueMonth)) }
      : {}),
    itemsJson: row.itemsJson || '[]',
    isPreset: row.isPreset === 1,
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    syncStatus: 'synced' as const,
  };
}

function mapRunRow(row: ChecklistRunRow) {
  return {
    id: row.id,
    householdId: row.householdId,
    templateId: row.templateId,
    vehicleId: row.vehicleId,
    title: row.title,
    status: VALID_RUN_STATUSES.has(row.status) ? row.status : 'in_progress',
    startedDate: row.startedDate,
    ...(row.completedDate && ISO_DATE_RE.test(row.completedDate)
      ? { completedDate: row.completedDate }
      : {}),
    ...(row.odometer !== null && row.odometer !== undefined && Number(row.odometer) >= 0
      ? { odometer: Math.round(Number(row.odometer)) }
      : {}),
    resultsJson: row.resultsJson || '[]',
    notes: row.notes || '',
    completedBy: row.completedBy || 'Driver',
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    syncStatus: 'synced' as const,
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const url = new URL(context.request.url);
  const updatedAfterCheck = parseUpdatedAfterParam(url.searchParams.get('updatedAfter'));
  if (!updatedAfterCheck.valid) {
    return jsonResponse({ error: updatedAfterCheck.error }, 400);
  }

  const householdId = auth.household.householdId;
  const serverTime = new Date().toISOString();
  const after = updatedAfterCheck.value;

  const [tplRes, runRes] = await Promise.all([
    after
      ? context.env.DB.prepare(
          'SELECT * FROM checklist_templates WHERE householdId = ? AND (updatedAt > ? OR (deletedAt IS NOT NULL AND deletedAt > ?)) ORDER BY title ASC'
        )
          .bind(householdId, after, after)
          .all<ChecklistTemplateRow>()
      : context.env.DB.prepare(
          'SELECT * FROM checklist_templates WHERE householdId = ? ORDER BY title ASC'
        )
          .bind(householdId)
          .all<ChecklistTemplateRow>(),
    after
      ? context.env.DB.prepare(
          'SELECT * FROM checklist_runs WHERE householdId = ? AND (updatedAt > ? OR (deletedAt IS NOT NULL AND deletedAt > ?)) ORDER BY startedDate DESC, createdAt DESC'
        )
          .bind(householdId, after, after)
          .all<ChecklistRunRow>()
      : context.env.DB.prepare(
          'SELECT * FROM checklist_runs WHERE householdId = ? ORDER BY startedDate DESC, createdAt DESC'
        )
          .bind(householdId)
          .all<ChecklistRunRow>(),
  ]);

  const templates = [];
  const deletedTemplateIds: string[] = [];
  for (const row of tplRes.results || []) {
    if (row.deletedAt) deletedTemplateIds.push(row.id);
    else templates.push(mapTemplateRow(row));
  }

  const runs = [];
  const deletedRunIds: string[] = [];
  for (const row of runRes.results || []) {
    if (row.deletedAt) deletedRunIds.push(row.id);
    else runs.push(mapRunRow(row));
  }

  return jsonResponse({ templates, runs, deletedTemplateIds, deletedRunIds, serverTime });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  let body: {
    templates?: unknown[];
    runs?: unknown[];
    forceOverwriteIds?: unknown[];
  };
  try {
    body = (await context.request.json()) as {
      templates?: unknown[];
      runs?: unknown[];
      forceOverwriteIds?: unknown[];
    };
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const rawTemplates = Array.isArray(body?.templates) ? body.templates : [];
  const rawRuns = Array.isArray(body?.runs) ? body.runs : [];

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
    return jsonResponse({ error: 'Batch limit exceeded (max 60 checklist records per request).' }, 400);
  }

  const forceOverwrite = new Set(
    Array.isArray(body?.forceOverwriteIds)
      ? (body.forceOverwriteIds.filter(isValidId) as string[])
      : []
  );

  const householdId = auth.household.householdId;
  const now = new Date().toISOString();

  const [existingTplsRes, existingRunsRes] = await Promise.all([
    context.env.DB.prepare('SELECT * FROM checklist_templates WHERE householdId = ?')
      .bind(householdId)
      .all<ChecklistTemplateRow>(),
    context.env.DB.prepare('SELECT * FROM checklist_runs WHERE householdId = ?')
      .bind(householdId)
      .all<ChecklistRunRow>(),
  ]);

  const existingTplById = new Map<string, ChecklistTemplateRow>();
  for (const r of existingTplsRes.results || []) existingTplById.set(r.id, r);

  const existingRunById = new Map<string, ChecklistRunRow>();
  for (const r of existingRunsRes.results || []) existingRunById.set(r.id, r);

  const statements = [];
  const syncedTemplateIds: string[] = [];
  const syncedRunIds: string[] = [];
  const updatedTemplateVersions: Record<string, number> = {};
  const updatedRunVersions: Record<string, number> = {};
  const conflicts: SyncConflictRecord[] = [];

  for (const item of rawTemplates) {
    if (!item || typeof item !== 'object') {
      return jsonResponse({ error: 'Each checklist template must be an object.' }, 400);
    }
    const t = item as Record<string, unknown>;
    if (!isValidId(t.id)) {
      return jsonResponse({ error: 'Each checklist template requires a valid id.' }, 400);
    }
    const title = String(t.title || '').trim().slice(0, 120);
    if (!title) {
      return jsonResponse({ error: 'Checklist template title is required.' }, 400);
    }

    const existing = existingTplById.get(t.id);
    const clientVersion = Math.max(1, Math.round(Number(t.version) || 1));
    if (existing && !existing.deletedAt && !forceOverwrite.has(t.id)) {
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

    const vehicleId = isValidId(t.vehicleId) ? t.vehicleId : null;
    const category = VALID_CATEGORIES.has(String(t.category)) ? String(t.category) : 'seasonal';
    const assetScope = VALID_ASSET_SCOPES.has(String(t.assetScope)) ? String(t.assetScope) : 'all';
    const intervalMonths = parseOptionalIntRange(t.intervalMonths, 1, 120);
    const intervalKm = parseOptionalIntRange(t.intervalKm, 100, 1_000_000);
    const dueMonth = parseOptionalIntRange(t.dueMonth, 1, 12);
    const itemsJson = sanitizeItemsJson(t.itemsJson);
    const isPreset = t.isPreset === true || t.isPreset === 1 ? 1 : 0;
    const createdAt = typeof t.createdAt === 'string' && t.createdAt ? t.createdAt : now;
    const updatedAt = typeof t.updatedAt === 'string' && t.updatedAt ? t.updatedAt : now;

    statements.push(
      context.env.DB.prepare(
        `INSERT INTO checklist_templates (
          id, householdId, vehicleId, title, category, assetScope,
          intervalMonths, intervalKm, dueMonth, itemsJson, isPreset,
          version, deletedAt, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          vehicleId = excluded.vehicleId,
          title = excluded.title,
          category = excluded.category,
          assetScope = excluded.assetScope,
          intervalMonths = excluded.intervalMonths,
          intervalKm = excluded.intervalKm,
          dueMonth = excluded.dueMonth,
          itemsJson = excluded.itemsJson,
          isPreset = excluded.isPreset,
          version = excluded.version,
          deletedAt = NULL,
          updatedAt = excluded.updatedAt
        WHERE checklist_templates.householdId = excluded.householdId`
      ).bind(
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
    updatedTemplateVersions[t.id] = nextVersion;
  }

  for (const item of rawRuns) {
    if (!item || typeof item !== 'object') {
      return jsonResponse({ error: 'Each checklist run must be an object.' }, 400);
    }
    const r = item as Record<string, unknown>;
    if (!isValidId(r.id) || !isValidId(r.templateId) || !isValidId(r.vehicleId)) {
      return jsonResponse(
        { error: 'Each checklist run requires valid id, templateId, and vehicleId.' },
        400
      );
    }
    const title = String(r.title || '').trim().slice(0, 120);
    if (!title) {
      return jsonResponse({ error: 'Checklist run title is required.' }, 400);
    }
    const startedDate = String(r.startedDate || '').trim();
    if (!ISO_DATE_RE.test(startedDate)) {
      return jsonResponse({ error: `Invalid YYYY-MM-DD startedDate on run ${r.id}.` }, 400);
    }

    const existing = existingRunById.get(r.id);
    const clientVersion = Math.max(1, Math.round(Number(r.version) || 1));
    if (existing && !existing.deletedAt && !forceOverwrite.has(r.id)) {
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
    const completedBy = String(r.completedBy || 'Driver').trim().slice(0, 80) || 'Driver';
    const createdAt = typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : now;
    const updatedAt = typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : now;

    statements.push(
      context.env.DB.prepare(
        `INSERT INTO checklist_runs (
          id, householdId, templateId, vehicleId, title, status,
          startedDate, completedDate, odometer, resultsJson, notes, completedBy,
          version, deletedAt, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          templateId = excluded.templateId,
          vehicleId = excluded.vehicleId,
          title = excluded.title,
          status = excluded.status,
          startedDate = excluded.startedDate,
          completedDate = excluded.completedDate,
          odometer = excluded.odometer,
          resultsJson = excluded.resultsJson,
          notes = excluded.notes,
          completedBy = excluded.completedBy,
          version = excluded.version,
          deletedAt = NULL,
          updatedAt = excluded.updatedAt
        WHERE checklist_runs.householdId = excluded.householdId`
      ).bind(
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
        completedBy,
        nextVersion,
        createdAt,
        updatedAt
      )
    );
    syncedRunIds.push(r.id);
    updatedRunVersions[r.id] = nextVersion;
  }

  if (statements.length > 0) {
    await context.env.DB.batch(statements);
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

export async function onRequestDelete(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const url = new URL(context.request.url);
  let kind = url.searchParams.get('kind');
  let id = url.searchParams.get('id');

  if (!id || !kind) {
    try {
      const body = (await context.request.json()) as { kind?: string; id?: string };
      kind = kind || body?.kind || null;
      id = id || body?.id || null;
    } catch {
      // ignore empty body
    }
  }

  if (!isValidId(id) || (kind !== 'template' && kind !== 'run')) {
    return jsonResponse({ error: 'Valid kind (template|run) and id are required.' }, 400);
  }

  const householdId = auth.household.householdId;
  const now = new Date().toISOString();

  if (kind === 'template') {
    await context.env.DB.batch([
      context.env.DB.prepare(
        'UPDATE checklist_templates SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
      ).bind(now, now, id, householdId),
      context.env.DB.prepare(
        "UPDATE attachments SET deletedAt = ? WHERE entityType = 'checklist_run' AND householdId = ? AND entityId IN (SELECT id FROM checklist_runs WHERE templateId = ? AND householdId = ?)"
      ).bind(now, householdId, id, householdId),
      context.env.DB.prepare(
        'UPDATE checklist_runs SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE templateId = ? AND householdId = ? AND deletedAt IS NULL'
      ).bind(now, now, id, householdId),
    ]);
  } else {
    await context.env.DB.batch([
      context.env.DB.prepare(
        'UPDATE checklist_runs SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
      ).bind(now, now, id, householdId),
      context.env.DB.prepare(
        "UPDATE attachments SET deletedAt = ? WHERE entityType = 'checklist_run' AND entityId = ? AND householdId = ?"
      ).bind(now, id, householdId),
    ]);
  }

  return jsonResponse({ deletedKind: kind, deletedId: id });
}
