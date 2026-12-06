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

const ENDPOINT = '/api/issues';

interface VehicleIssueRow {
  id: string;
  household_id: string;
  vehicle_id: string;
  trip_id: string | null;
  checklist_run_id: string | null;
  title: string;
  category: string;
  severity: string;
  status: string;
  reported_date: string;
  reported_odometer: number | null;
  symptoms: string;
  troubleshooting_notes: string;
  resolved_date: string | null;
  resolved_odometer: number | null;
  resolved_expense_id: string | null;
  submitted_by: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);
const VALID_STATUSES = new Set(['open', 'monitoring', 'parts_ordered', 'resolved']);
const VALID_CATEGORIES = new Set([
  'mechanical',
  'body_seals',
  'electrical',
  'hvac',
  'suspension_tires',
  'plumbing_camper',
  'interior',
  'other',
]);

function parseOptionalNonNegInt(val: unknown, max: number): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(max, Math.round(n));
}

function mapVehicleIssueRow(row: VehicleIssueRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleId: row.vehicle_id,
    ...(row.trip_id ? { tripId: row.trip_id } : {}),
    ...(row.checklist_run_id ? { checklistRunId: row.checklist_run_id } : {}),
    title: row.title,
    category: VALID_CATEGORIES.has(row.category) ? row.category : 'mechanical',
    severity: VALID_SEVERITIES.has(row.severity) ? row.severity : 'medium',
    status: VALID_STATUSES.has(row.status) ? row.status : 'open',
    reportedDate: row.reported_date,
    ...(row.reported_odometer !== null &&
    row.reported_odometer !== undefined &&
    Number(row.reported_odometer) >= 0
      ? { reportedOdometer: Math.round(Number(row.reported_odometer)) }
      : {}),
    symptoms: row.symptoms || '',
    troubleshootingNotes: row.troubleshooting_notes || '',
    ...(row.resolved_date && ISO_DATE_RE.test(row.resolved_date)
      ? { resolvedDate: row.resolved_date }
      : {}),
    ...(row.resolved_odometer !== null &&
    row.resolved_odometer !== undefined &&
    Number(row.resolved_odometer) >= 0
      ? { resolvedOdometer: Math.round(Number(row.resolved_odometer)) }
      : {}),
    ...(row.resolved_expense_id ? { resolvedExpenseId: row.resolved_expense_id } : {}),
    reportedBy: row.submitted_by || 'Driver',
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
            'SELECT * FROM vehicle_issues WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY reported_date DESC, created_at DESC'
          ),
          auth.household.householdId,
          updatedAfterCheck.value,
          updatedAfterCheck.value
        )
      : bindValues(
          db.prepare(
            'SELECT * FROM vehicle_issues WHERE household_id = ? ORDER BY reported_date DESC, created_at DESC'
          ),
          auth.household.householdId
        );

    const { results } = await stmt.all<VehicleIssueRow>();

    const records = [];
    const deletedIds: string[] = [];

    for (const row of results || []) {
      if (row.deleted_at) deletedIds.push(row.id);
      else records.push(mapVehicleIssueRow(row));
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

    const parsed = await parseJsonBody<{ records?: unknown[]; forceOverwriteIds?: unknown[] }>(
      context.request,
      ENDPOINT
    );
    if ('response' in parsed) return parsed.response;
    const body = parsed.data;

    const rawRecords = Array.isArray(body.records) ? body.records : [];
    if (rawRecords.length === 0) {
      return jsonResponse({ syncedIds: [], updatedVersions: {}, conflicts: [] });
    }
    if (rawRecords.length > 50) {
      return jsonResponse(
        {
          error: 'Batch limit exceeded (max 50 issues per request).',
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

    const [existingRes, vehiclesRes, tripsRes, expensesRes, runsRes] = await Promise.all([
      bindValues(db.prepare('SELECT * FROM vehicle_issues WHERE household_id = ?'), householdId).all<VehicleIssueRow>(),
      bindValues(db.prepare('SELECT id FROM vehicles WHERE household_id = ?'), householdId).all<{ id: string }>(),
      bindValues(db.prepare('SELECT id FROM trips WHERE household_id = ?'), householdId).all<{ id: string }>(),
      bindValues(db.prepare('SELECT id FROM expenses WHERE household_id = ?'), householdId).all<{ id: string }>(),
      bindValues(db.prepare('SELECT id FROM checklist_runs WHERE household_id = ?'), householdId).all<{ id: string }>(),
    ]);

    const existingById = new Map<string, VehicleIssueRow>();
    for (const r of existingRes.results || []) {
      existingById.set(r.id, r);
    }
    const householdVehicleIds = new Set((vehiclesRes.results || []).map((v) => v.id));
    const householdTripIds = new Set((tripsRes.results || []).map((t) => t.id));
    const householdExpenseIds = new Set((expensesRes.results || []).map((e) => e.id));
    const householdRunIds = new Set((runsRes.results || []).map((r) => r.id));

    const statements = [];
    const syncedIds: string[] = [];
    const updatedVersions: Record<string, number> = {};
    const conflicts: SyncConflictRecord[] = [];

    for (const item of rawRecords) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return jsonResponse(
          { error: 'Each issue must be an object.', code: 'INVALID_RECORD', endpoint: ENDPOINT },
          400
        );
      }
      const r = item as Record<string, unknown>;
      if (!isValidId(r.id) || !isValidId(r.vehicleId)) {
        return jsonResponse(
          { error: 'Each issue requires valid id and vehicleId.', code: 'INVALID_ID', endpoint: ENDPOINT },
          400
        );
      }
      if (!householdVehicleIds.has(r.vehicleId)) {
        return jsonResponse(
          {
            error: 'Referenced vehicle or trailer was not found in this household.',
            code: 'MISSING_PARENT_VEHICLE',
            hint: 'Sync vehicles first, then retry.',
            endpoint: ENDPOINT,
          },
          400
        );
      }

      const title = String(r.title || '').trim().slice(0, 140);
      if (!title) {
        return jsonResponse(
          { error: 'Issue title is required.', code: 'MISSING_TITLE', endpoint: ENDPOINT },
          400
        );
      }

      const reportedDate =
        typeof r.reportedDate === 'string' && ISO_DATE_RE.test(r.reportedDate.trim())
          ? r.reportedDate.trim()
          : null;
      if (!reportedDate) {
        return jsonResponse(
          { error: 'Valid reportedDate (YYYY-MM-DD) is required.', code: 'INVALID_DATE', endpoint: ENDPOINT },
          400
        );
      }

      const existing = existingById.get(r.id);
      const clientVersion = Math.max(1, Math.round(Number(r.version) || 1));
      if (existing && !existing.deleted_at && !forceOverwrite.has(r.id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion < serverVersion) {
          conflicts.push({
            id: r.id,
            entityType: 'vehicleIssue',
            localVersion: clientVersion,
            serverVersion,
            localRecord: r,
            serverRecord: mapVehicleIssueRow(existing),
          });
          continue;
        }
      }

      const nextVersion = existing
        ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      const rawTripId = isValidId(r.tripId) ? r.tripId : null;
      const tripId = rawTripId && householdTripIds.has(rawTripId) ? rawTripId : null;
      const rawRunId = isValidId(r.checklistRunId) ? r.checklistRunId : null;
      const checklistRunId = rawRunId && householdRunIds.has(rawRunId) ? rawRunId : null;
      const rawResolvedExpenseId = isValidId(r.resolvedExpenseId) ? r.resolvedExpenseId : null;
      const resolvedExpenseId =
        rawResolvedExpenseId && householdExpenseIds.has(rawResolvedExpenseId)
          ? rawResolvedExpenseId
          : null;

      const category = VALID_CATEGORIES.has(String(r.category)) ? String(r.category) : 'mechanical';
      const severity = VALID_SEVERITIES.has(String(r.severity)) ? String(r.severity) : 'medium';
      const status = VALID_STATUSES.has(String(r.status)) ? String(r.status) : 'open';
      const reportedOdometer = parseOptionalNonNegInt(r.reportedOdometer, 5_000_000);
      const symptoms = String(r.symptoms || '').trim().slice(0, 2000);
      const troubleshootingNotes = String(r.troubleshootingNotes || '').trim().slice(0, 4000);
      const resolvedDate =
        status === 'resolved' &&
        typeof r.resolvedDate === 'string' &&
        ISO_DATE_RE.test(r.resolvedDate.trim())
          ? r.resolvedDate.trim()
          : null;
      const resolvedOdometer =
        status === 'resolved' ? parseOptionalNonNegInt(r.resolvedOdometer, 5_000_000) : null;
      const submittedBy =
        String(r.reportedBy || r.submittedBy || defaultDriver).trim().slice(0, 80) ||
        defaultDriver;
      const createdAt = typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : now;
      const updatedAt = typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : now;

      statements.push(
        bindValues(
          db.prepare(
            `INSERT INTO vehicle_issues (
              id, household_id, vehicle_id, trip_id, checklist_run_id, title, category, severity, status,
              reported_date, reported_odometer, symptoms, troubleshooting_notes,
              resolved_date, resolved_odometer, resolved_expense_id, submitted_by,
              version, deleted_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              vehicle_id = excluded.vehicle_id,
              trip_id = excluded.trip_id,
              checklist_run_id = excluded.checklist_run_id,
              title = excluded.title,
              category = excluded.category,
              severity = excluded.severity,
              status = excluded.status,
              reported_date = excluded.reported_date,
              reported_odometer = excluded.reported_odometer,
              symptoms = excluded.symptoms,
              troubleshooting_notes = excluded.troubleshooting_notes,
              resolved_date = excluded.resolved_date,
              resolved_odometer = excluded.resolved_odometer,
              resolved_expense_id = excluded.resolved_expense_id,
              submitted_by = excluded.submitted_by,
              version = excluded.version,
              deleted_at = NULL,
              updated_at = excluded.updated_at
            WHERE vehicle_issues.household_id = excluded.household_id`
          ),
          r.id,
          householdId,
          r.vehicleId,
          tripId ?? null,
          checklistRunId ?? null,
          title,
          category,
          severity,
          status,
          reportedDate,
          reportedOdometer ?? null,
          symptoms,
          troubleshootingNotes,
          resolvedDate ?? null,
          resolvedOdometer ?? null,
          (status === 'resolved' ? resolvedExpenseId : null) ?? null,
          submittedBy,
          nextVersion,
          createdAt,
          updatedAt
        )
      );
      syncedIds.push(r.id);
      updatedVersions[r.id] = nextVersion;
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
        { error: 'Valid issue id is required.', code: 'INVALID_ID', endpoint: ENDPOINT },
        400
      );
    }

    const householdId = auth.household.householdId;
    const now = new Date().toISOString();
    await db.batch([
      bindValues(
        db.prepare(
          'UPDATE vehicle_issues SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
        ),
        now,
        now,
        id,
        householdId
      ),
      bindValues(
        db.prepare(
          "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'issue' AND entity_id = ? AND household_id = ?"
        ),
        now,
        id,
        householdId
      ),
    ]);

    return jsonResponse({ deletedId: id });
  }
);
